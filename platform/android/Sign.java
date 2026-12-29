import com.android.apksig.DefaultApkSignerEngine;
import com.android.apksig.util.DataSource;
import com.android.apksig.util.DataSources;
import java.io.FileInputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.List;

/**
 * Signs an APK for Android 9 and newer without the padding of apksigner, which makes up to 7 KB:
 *
 *     java -cp $ANDROID_HOME/build-tools/VERSION/lib/apksigner.jar Sign.java IN.apk OUT.apk KEYSTORE PASSWORD
 *
 * An APK is entries, signature, directory and end. Only a signature of the whole APK (scheme 3) goes in; a check does not cover
 * the padding inside of its block, so that goes afterwards.
 */
class Sign {
    static final int END = 22, PADDING = 0x42726577; // the bytes of the end without a comment; the block's entry that only fills

    @SuppressWarnings("deprecation")
    public static void main(String[] args) throws Exception {
        ByteBuffer apk = ByteBuffer.wrap(Files.readAllBytes(Path.of(args[0]))).order(ByteOrder.LITTLE_ENDIAN);
        int end = apk.capacity() - END, directory = apk.getInt(end + 16);
        char[] password = args[3].toCharArray();
        KeyStore keys = KeyStore.getInstance("PKCS12");
        try (FileInputStream in = new FileInputStream(args[2])) { keys.load(in, password); }
        String name = keys.aliases().nextElement();
        var signer = new DefaultApkSignerEngine.SignerConfig.Builder(name, (PrivateKey) keys.getKey(name, password),
                List.of((X509Certificate) keys.getCertificate(name))).build();
        byte[] block;
        try (var engine = new DefaultApkSignerEngine.Builder(List.of(signer), 28).setV1SigningEnabled(false).setV2SigningEnabled(false)
                .setV3SigningEnabled(true).setDebuggableApkPermitted(true).build()) {
            engine.outputJarEntries();
            // The other call, outputZipSections2, wants the entries padded too.
            block = small(engine.outputZipSections(part(apk, 0, directory), part(apk, directory, end), part(apk, end, end + END)).getApkSigningBlock());
        }
        apk.putInt(end + 16, directory + block.length);
        try (var out = Files.newOutputStream(Path.of(args[1]))) {
            out.write(apk.array(), 0, directory);
            out.write(block);
            out.write(apk.array(), directory, apk.capacity() - directory);
        }
    }

    static DataSource part(ByteBuffer apk, int from, int to) {
        return DataSources.asDataSource(apk.slice(from, to - from));
    }

    /** The block without padding: its size, entries of size, id and value, the size again and 16 bytes of a mark. */
    static byte[] small(byte[] block) {
        ByteBuffer in = ByteBuffer.wrap(block).order(ByteOrder.LITTLE_ENDIAN), out = ByteBuffer.allocate(block.length).order(ByteOrder.LITTLE_ENDIAN);
        out.putLong(0);
        for (int at = 8, next; at < block.length - 24; at = next) {
            next = at + 8 + (int) in.getLong(at);
            if (in.getInt(at + 8) != PADDING) out.put(block, at, next - at);
        }
        long size = out.position() + 16;
        out.putLong(size).put(block, block.length - 16, 16).putLong(0, size);
        return java.util.Arrays.copyOf(out.array(), out.position());
    }
}
