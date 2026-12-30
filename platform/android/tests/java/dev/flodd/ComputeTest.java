package dev.flodd;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertNull;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** The app's `compute` on other threads. The app is examples/primes. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, manifest = Config.NONE)
public class ComputeTest {
    static { System.loadLibrary("compute_test"); }

    /** `Task.Primes(100)` as `flodd.Keep` writes it. */
    private static final byte[] BELOW_100 = ("n\6\0\0\0Primes\1\0\0\0" + "0\2\0\0\0ud").getBytes(StandardCharsets.US_ASCII);

    @Test
    public void threadsRunTasksAtTheSameTime() throws Exception {
        ExecutorService threads = Executors.newFixedThreadPool(4);
        List<Future<byte[]>> found = new ArrayList<>();
        for (int i = 0; i < 400; i++) found.add(threads.submit(() -> Jobs.nativeCompute(BELOW_100)));
        for (Future<byte[]> one : found) assertArrayEquals(new byte[] {'u', 25}, one.get());
        threads.shutdown();
    }

    @Test
    public void aTaskOfAnotherTypeIsRefused() {
        assertNull(Jobs.nativeCompute(new byte[0]));
        assertNull(Jobs.nativeCompute(new byte[] {'u', 25}));
    }
}
