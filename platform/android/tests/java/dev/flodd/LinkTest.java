package dev.flodd;

import static org.junit.Assert.assertEquals;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** Links to the app. run.sh says what they begin with. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class LinkTest {
    @Test
    public void aLinkLeadsWhereTheSameAddressLeadsInABrowser() {
        assertEquals("notes/5", Jobs.inside("greenhouse://notes/5"));
        assertEquals("notes/5", Jobs.inside("Greenhouse://#notes/5/"));
        assertEquals("notes/5", Jobs.inside("https://example.org/app/notes/5/"));
        assertEquals("notes/5", Jobs.inside("https://example.org/app/#notes/5"));
        assertEquals("", Jobs.inside("https://example.org/app/"));
        assertEquals("notes/Käse a%2Fb", Jobs.inside("greenhouse://notes/K%C3%A4se%20a%2Fb"));
    }

    @Test
    public void aLinkOfSomebodyElseLeadsNowhere() { assertEquals("", Jobs.inside("https://example.org/other/notes/5")); }
}
