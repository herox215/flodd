package dev.flodd;

import android.content.Context;
import android.media.MediaRecorder;
import android.util.Log;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;

/** What the microphone hears, for packages/flodd/extras/device/record.blood. */
final class Recording {
    private final MediaRecorder recorder;
    private final File file;

    /** `over` runs when the time is up or the phone cannot go on. */
    @SuppressWarnings("deprecation") // the one with a context needs API 31
    Recording(Context context, long longest, Runnable over) throws IOException {
        file = File.createTempFile("recording", ".m4a", context.getCacheDir());
        recorder = new MediaRecorder();
        try {
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioSamplingRate(44100);
            recorder.setAudioEncodingBitRate(96000);
            recorder.setMaxDuration((int) Math.min(longest, Integer.MAX_VALUE));
            recorder.setOutputFile(file);
            recorder.setOnInfoListener((r, what, extra) -> { if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) over.run(); });
            recorder.setOnErrorListener((r, what, extra) -> over.run());
            recorder.prepare();
            recorder.start();
        } catch (IOException | RuntimeException e) {
            drop();
            throw e;
        }
    }

    void drop() {
        recorder.release();
        if (!file.delete()) Log.w("Flodd", "a recording stays in the cache");
    }

    /** The whole file, or null when nothing was heard. */
    byte[] finish() {
        try {
            recorder.stop(); // fails when it ran for no time at all
            return Files.readAllBytes(file.toPath());
        } catch (IOException | RuntimeException e) {
            Log.w("Flodd", "no recording: " + e);
            return null;
        } finally {
            drop();
        }
    }
}
