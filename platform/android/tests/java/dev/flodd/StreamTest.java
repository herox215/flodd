package dev.flodd;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** Answers in pieces from a server of its own. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class StreamTest {
    private HttpServer server;
    private final CountDownLatch heard = new CountDownLatch(1);
    private volatile boolean inTime;

    @Before
    public void open() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(Executors.newCachedThreadPool());
        server.createContext("/", call -> {
            String path = call.getRequestURI().getPath();
            call.getResponseHeaders().add("X-Said", new String(call.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            call.sendResponseHeaders(path.equals("/busy") ? 429 : 200, 0);
            call.getResponseBody().write("one".getBytes(StandardCharsets.UTF_8));
            call.getResponseBody().flush();
            try {
                // The second piece comes only once the first one is there.
                if (path.equals("/two")) inTime = heard.await(5, TimeUnit.SECONDS);
                if (path.equals("/still")) Thread.sleep(3000);
            } catch (InterruptedException e) { throw new IOException(e); }
            call.getResponseBody().write("two".getBytes(StandardCharsets.UTF_8));
            call.close();
        });
        server.start();
    }

    @After
    public void close() { server.stop(0); }

    private List<String> ask(String path, int ms) throws IOException {
        byte[] body = "Hi".getBytes(StandardCharsets.UTF_8);
        HttpURLConnection c = Jobs.prepare("http://127.0.0.1:" + server.getAddress().getPort() + path, "POST\nContent-Type: text/plain", body, ms);
        List<String> all = new ArrayList<>();
        Jobs.Result last = Jobs.exchange(c, body, piece -> {
            all.add(piece.code + " " + new String(piece.body, StandardCharsets.UTF_8) + (piece.head.toLowerCase().contains("x-said: hi") ? "+" : ""));
            if (piece.code == 100) heard.countDown();
        });
        all.add("" + last.code);
        return all;
    }

    @Test
    public void eachPieceComesAtOnce() throws IOException {
        assertEquals(List.of("200 +", "100 one", "100 two", "0"), ask("/two", 8000));
        assertTrue(inTime);
    }

    @Test
    public void anErrorHasItsTextToo() throws IOException {
        List<String> all = ask("/busy", 8000);
        assertEquals("429 +", all.get(0));
        assertEquals("100 onetwo", "100 " + String.join("", all.subList(1, all.size() - 1)).replace("100 ", ""));
    }

    @Test
    public void silenceEndsIt() throws IOException { assertEquals(List.of("200 +", "100 one", "2"), ask("/still", 300)); }
}
