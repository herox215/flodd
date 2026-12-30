import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;

/**
 * Libraries of Android for an app, without Gradle:
 *
 *     java Libraries.java get FOLDER LIST...            the libraries that these files name, and all that they need themselves
 *     java Libraries.java jars GROUP:NAME:VERSION...    prints the class path of a program, such as the compiler of Kotlin
 *     java Libraries.java merge MANIFEST ID PART...     puts the parts of other manifests into that of the app
 *
 * A LIST has a library on each line, as GROUP:NAME:VERSION. `-GROUP:NAME` leaves out one that another asks for, and an https address is a further repository. FOLDER gets jars/, and for
 * each Android library a folder in aars/ with its manifest, resources, rules and native code. Everything is kept in ~/.cache/flodd/maven, so it is
 * loaded once. When two need another version of the same library, the newer one counts, as with Gradle.
 */
class Libraries {
    static final Path STORE = Path.of(System.getenv().getOrDefault("XDG_CACHE_HOME", System.getProperty("user.home") + "/.cache"), "flodd", "maven");
    static final List<String> repositories = new ArrayList<>(List.of("https://dl.google.com/android/maven2/", "https://repo1.maven.org/maven2/"));

    /** What no app of this build gets. */
    static final Set<Name> unwanted = new HashSet<>();

    record Name(String group, String name) {
        @Override public String toString() { return group + ":" + name; }
    }

    /** What a library says of itself in its POM. */
    static final class Pom {
        final Map<String, String> properties = new HashMap<>();
        final Map<Name, Need> managed = new HashMap<>();
        final List<Need> needs = new ArrayList<>();
        String packaging = "jar";
    }

    record Need(Name name, String version, String scope, String type, boolean optional, Set<Name> without) {}

    static final class Problem extends RuntimeException {
        private static final long serialVersionUID = 1;
        Problem(String text) { super(text); }
    }

    public static void main(String[] args) throws Exception {
        try {
            List<String> rest = Arrays.asList(args).subList(1, args.length);
            switch (args[0]) {
                case "get" -> get(Path.of(args[1]), rest.subList(1, rest.size()));
                case "jars" -> {
                    List<String> paths = new ArrayList<>();
                    for (Path file : files(resolve(rest))) paths.add(file.toString());
                    System.out.println(String.join(System.getProperty("path.separator"), paths));
                }
                case "merge" -> merge(Path.of(args[1]), args[2], rest.subList(2, rest.size()));
                default -> throw new Problem("unknown: " + args[0]);
            }
        } catch (Problem e) {
            System.err.println("libraries: " + e.getMessage());
            System.exit(1);
        }
    }

    static void get(Path folder, List<String> lists) throws Exception {
        List<String> wanted = new ArrayList<>();
        for (String list : lists) {
            for (String line : Files.readAllLines(Path.of(list))) {
                String text = line.replaceFirst("(^|\\s)#.*", "").trim();
                if (text.startsWith("https://")) repositories.add(text.endsWith("/") ? text : text + "/");
                else if (text.matches("-[\\w.-]+:[\\w.-]+")) unwanted.add(new Name(text.substring(1).split(":")[0], text.split(":")[1]));
                else if (text.matches("[\\w.-]+:[\\w.-]+:[\\w.+-]+")) wanted.add(text);
                else if (!text.isEmpty()) throw new Problem(list + ": '" + text + "' is no library. Write one as GROUP:NAME:VERSION, such as androidx.biometric:biometric:1.1.0.");
            }
        }
        Files.createDirectories(folder.resolve("jars"));
        Files.createDirectories(folder.resolve("aars"));
        for (Path file : files(resolve(wanted))) {
            String name = file.getFileName().toString();
            if (name.endsWith(".jar")) Files.copy(file, folder.resolve("jars").resolve(name), StandardCopyOption.REPLACE_EXISTING);
            else unpack(file, folder, name.substring(0, name.length() - 4));
        }
    }

    /** Its classes go to those of the others, which is all that the compilers want to see. */
    static void unpack(Path aar, Path folder, String name) throws IOException {
        Path to = folder.resolve("aars").resolve(name).normalize();
        try (ZipInputStream in = new ZipInputStream(Files.newInputStream(aar))) {
            for (ZipEntry e; (e = in.getNextEntry()) != null; ) {
                if (e.isDirectory()) continue;
                String path = e.getName();
                Path file = path.equals("classes.jar") ? folder.resolve("jars").resolve(name + ".jar")
                        : path.startsWith("libs/") && path.endsWith(".jar") ? folder.resolve("jars").resolve(name + "-" + path.substring(5).replace('/', '-')) : to.resolve(path).normalize();
                if (!file.startsWith(folder)) throw new Problem(aar + " has a file outside of itself: " + path);
                Files.createDirectories(file.getParent());
                Files.copy(in, file, StandardCopyOption.REPLACE_EXISTING);
            }
        }
    }

    // Which libraries

    /** Looks through the needs again until no version changes any more. */
    static Map<Name, String> resolve(List<String> wanted) throws Exception {
        List<Need> first = new ArrayList<>();
        for (String one : wanted) {
            String[] part = one.split(":");
            first.add(new Need(new Name(part[0], part[1]), part[2], "compile", "", false, Set.of()));
        }
        Map<Name, String> chosen = new HashMap<>();
        for (int round = 0; round < 50; round++) {
            Map<Name, String> found = new LinkedHashMap<>();
            boolean changed = false;
            record Step(Need need, Set<Name> without) {}
            ArrayDeque<Step> open = new ArrayDeque<>();
            for (Need n : first) open.add(new Step(n, Set.of()));
            Set<String> seen = new HashSet<>();
            while (!open.isEmpty()) {
                Step step = open.remove();
                Name name = step.need.name;
                String asked = version(name, step.need.version), best = chosen.get(name);
                if (best == null || compare(asked, best) > 0) {
                    changed |= best != null;
                    chosen.put(name, best = asked);
                }
                found.put(name, best);
                Set<Name> without = new HashSet<>(step.without);
                without.addAll(step.need.without);
                if (!seen.add(name + ":" + best + without.stream().map(Name::toString).sorted().toList())) continue;
                for (Need n : pom(name, best).needs) {
                    if (n.optional || !(n.scope.equals("compile") || n.scope.equals("runtime")) || unwanted.contains(n.name) || without.contains(n.name) || without.contains(new Name(n.name.group, "*"))
                            || without.contains(new Name("*", "*"))) continue;
                    open.add(new Step(n, without));
                }
            }
            // Since 1.8 the library of Kotlin has in it what these two had before.
            String kotlin = chosen.get(new Name("org.jetbrains.kotlin", "kotlin-stdlib"));
            for (String old : List.of("kotlin-stdlib-jdk7", "kotlin-stdlib-jdk8")) {
                Name name = new Name("org.jetbrains.kotlin", old);
                if (kotlin != null && found.containsKey(name) && compare(kotlin, "1.8.0") >= 0) found.remove(name);
            }
            if (!changed) return found;
        }
        throw new Problem("the versions of the libraries do not come to rest");
    }

    /** One version for what a library asks for: a range takes its lower end if that belongs to it, and else the newest in it. */
    static String version(Name name, String asked) throws Exception {
        if (asked == null || asked.isEmpty()) throw new Problem("nobody says which version of " + name + " is needed");
        if (!asked.startsWith("[") && !asked.startsWith("(")) return asked;
        String[] ends = asked.substring(1, asked.length() - 1).split(",", -1);
        if (asked.startsWith("[") && !ends[0].isBlank()) return ends[0].trim();
        Element all = read(fetch(folder(name) + "maven-metadata.xml", true));
        String best = null, low = ends[0].trim(), high = ends.length > 1 ? ends[1].trim() : "";
        for (Element versioning : children(all, "versioning")) for (Element versions : children(versioning, "versions")) for (Element v : children(versions, "version")) {
            String one = v.getTextContent().trim();
            if (!low.isEmpty() && compare(one, low) <= 0) continue;
            int over = high.isEmpty() ? -1 : compare(one, high);
            if (over > 0 || over == 0 && asked.endsWith(")")) continue;
            if (best == null || compare(one, best) > 0) best = one;
        }
        if (best == null) throw new Problem("no version of " + name + " fits " + asked);
        return best;
    }

    /** `1.10` is newer than `1.9`, and `1.0` newer than `1.0-beta1`. */
    static int compare(String a, String b) {
        String[] x = a.split("[.+-]|(?<=\\d)(?=[a-zA-Z])|(?<=[a-zA-Z])(?=\\d)"), y = b.split("[.+-]|(?<=\\d)(?=[a-zA-Z])|(?<=[a-zA-Z])(?=\\d)");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            String p = i < x.length ? x[i] : "", q = i < y.length ? y[i] : "";
            int c = Long.compare(rank(p), rank(q));
            if (c == 0 && rank(p) < 0) c = p.compareToIgnoreCase(q);
            if (c != 0) return c;
        }
        return 0;
    }

    /** A word stands before a release, and a release before its next number. */
    static long rank(String part) {
        if (part.isEmpty()) return 0;
        if (part.matches("\\d{1,18}")) return Long.parseLong(part);
        return switch (part.toLowerCase(java.util.Locale.ROOT)) { case "alpha" -> -4; case "beta" -> -3; case "rc" -> -2; case "android", "jre", "final" -> 0; default -> -5; };
    }

    static final Map<String, Pom> poms = new HashMap<>();

    static Pom pom(Name name, String version) throws Exception {
        String key = name + ":" + version;
        Pom known = poms.get(key);
        if (known != null) return known;
        Pom pom = new Pom();
        Element project = read(fetch(file(name, version, "pom"), false));
        for (Element parent : children(project, "parent")) {
            Pom above = pom(new Name(text(parent, "groupId", ""), text(parent, "artifactId", "")), text(parent, "version", ""));
            pom.properties.putAll(above.properties);
            pom.managed.putAll(above.managed);
            pom.needs.addAll(above.needs);
        }
        for (Element all : children(project, "properties"))
            for (Node n = all.getFirstChild(); n != null; n = n.getNextSibling()) if (n instanceof Element e) pom.properties.put(e.getTagName(), e.getTextContent().trim());
        for (String prefix : List.of("project.", "pom.", "")) {
            pom.properties.put(prefix + "groupId", name.group);
            pom.properties.put(prefix + "artifactId", name.name);
            pom.properties.put(prefix + "version", version);
        }
        pom.packaging = text(project, "packaging", "jar");
        for (Element management : children(project, "dependencyManagement")) for (Element all : children(management, "dependencies")) for (Element one : children(all, "dependency")) {
            Need n = need(one, pom, false);
            if (n.scope.equals("import")) for (var e : pom(n.name, n.version).managed.entrySet()) pom.managed.putIfAbsent(e.getKey(), e.getValue());
            else pom.managed.put(n.name, n);
        }
        for (Element all : children(project, "dependencies")) for (Element one : children(all, "dependency")) {
            if (!text(one, "classifier", "").isEmpty()) continue;
            pom.needs.add(need(one, pom, true));
        }
        poms.put(key, pom);
        return pom;
    }

    static Need need(Element e, Pom pom, boolean managed) {
        Name name = new Name(filled(text(e, "groupId", ""), pom), filled(text(e, "artifactId", ""), pom));
        Need general = managed ? pom.managed.get(name) : null;
        Set<Name> without = new HashSet<>(general == null ? Set.of() : general.without);
        for (Element all : children(e, "exclusions")) for (Element one : children(all, "exclusion")) without.add(new Name(filled(text(one, "groupId", "*"), pom), filled(text(one, "artifactId", "*"), pom)));
        return new Need(name, filled(text(e, "version", general == null ? "" : general.version), pom), filled(text(e, "scope", general == null ? "compile" : general.scope), pom),
                text(e, "type", ""), filled(text(e, "optional", "false"), pom).equals("true"), without);
    }

    static String filled(String text, Pom pom) {
        for (int i = 0; i < 10 && text.contains("${"); i++) {
            Matcher m = Pattern.compile("\\$\\{([^}]+)}").matcher(text);
            text = m.replaceAll(r -> Matcher.quoteReplacement(pom.properties.getOrDefault(r.group(1), "")));
        }
        return text;
    }

    // Files

    /** The files of the libraries, several at a time. Those that only name others have none. */
    static List<Path> files(Map<Name, String> all) throws Exception {
        return all.entrySet().parallelStream().map(e -> {
            try {
                String kind = pom(e.getKey(), e.getValue()).packaging;
                if (kind.equals("pom")) return List.<Path>of();
                String first = kind.equals("aar") ? "aar" : "jar", second = kind.equals("aar") ? "jar" : "aar";
                Path file = fetchIf(file(e.getKey(), e.getValue(), first), false);
                return List.of(file != null ? file : fetch(file(e.getKey(), e.getValue(), second), false));
            } catch (Exception x) {
                throw x instanceof RuntimeException r ? r : new Problem(e.getKey() + ": " + x);
            }
        }).flatMap(List::stream).collect(Collectors.toList());
    }

    static String folder(Name name) { return name.group.replace('.', '/') + "/" + name.name + "/"; }
    static String file(Name name, String version, String ending) { return folder(name) + version + "/" + name.name + "-" + version + "." + ending; }

    static Path fetch(String path, boolean fresh) throws IOException {
        Path file = fetchIf(path, fresh);
        if (file == null) throw new Problem("there is no " + path + " in " + String.join(" or ", repositories));
        return file;
    }

    /** `fresh` for a file that can change. */
    static Path fetchIf(String path, boolean fresh) throws IOException {
        Path file = STORE.resolve(path).normalize();
        if (!file.startsWith(STORE)) throw new Problem("no path of a library: " + path);
        if (!fresh && Files.exists(file)) return file;
        for (String from : repositories) {
            for (int again = 0; ; again++) {
                int status;
                try {
                    HttpURLConnection c = (HttpURLConnection) URI.create(from + path).toURL().openConnection();
                    c.setConnectTimeout(20000);
                    c.setReadTimeout(60000);
                    c.setRequestProperty("User-Agent", "flodd");
                    status = c.getResponseCode();
                    if (status == 200) {
                        Files.createDirectories(file.getParent());
                        // Renamed when it is complete, because two builds may load it at the same time.
                        Path part = Files.createTempFile(file.getParent(), "part", "");
                        try (InputStream in = c.getInputStream()) { Files.copy(in, part, StandardCopyOption.REPLACE_EXISTING); }
                        Files.move(part, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                        return file;
                    }
                } catch (IOException e) {
                    if (again == 3) throw new Problem("no connection to " + from + ": " + e.getMessage());
                    status = 503;
                }
                if (status == 404 || status == 403) break;
                if (again == 3) throw new Problem(from + path + " answers " + status);
                try { Thread.sleep(1000L << again); } catch (InterruptedException e) { throw new Problem("stopped"); }
            }
        }
        return null;
    }

    static Element read(Path file) throws Exception { return parse(file).getDocumentElement(); }

    static Document parse(Path file) throws Exception {
        DocumentBuilderFactory f = DocumentBuilderFactory.newInstance();
        f.setNamespaceAware(true);
        f.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        return f.newDocumentBuilder().parse(file.toFile());
    }

    static List<Element> children(Element of, String name) {
        List<Element> out = new ArrayList<>();
        for (Node n = of.getFirstChild(); n != null; n = n.getNextSibling()) if (n instanceof Element e && (name.isEmpty() || e.getTagName().equals(name))) out.add(e);
        return out;
    }

    static String text(Element of, String name, String otherwise) {
        List<Element> all = children(of, name);
        return all.isEmpty() ? otherwise : all.get(0).getTextContent().trim();
    }

    // Manifests

    static final String ANDROID = "http://schemas.android.com/apk/res/android", TOOLS = "http://schemas.android.com/tools";

    /**
     * Adds what the parts have and the app has not. The app comes first, then its packages, then the libraries: of two elements with the same name the
     * earlier one stays, and gets from the later one only what stands in it. `tools:node="remove"` in the app takes something of a library away.
     */
    static void merge(Path manifest, String id, List<String> parts) throws Exception {
        Document all = parse(manifest);
        Element root = all.getDocumentElement(), app = children(root, "application").get(0);
        Set<String> removed = new LinkedHashSet<>();
        for (String part : parts) {
            Element from = parse(Path.of(part)).getDocumentElement();
            String own = from.getAttribute("package");
            for (Element e : children(from, "")) {
                if (e.getTagName().equals("uses-sdk")) {
                    String least = e.getAttributeNS(ANDROID, "minSdkVersion"), here = children(root, "uses-sdk").get(0).getAttributeNS(ANDROID, "minSdkVersion");
                    if (least.matches("\\d+") && Integer.parseInt(least) > Integer.parseInt(here)) throw new Problem(part + " needs Android with API " + least + ", but Flodd's apps run from " + here + " on");
                } else if (e.getTagName().equals("application")) {
                    for (int i = 0; i < e.getAttributes().getLength(); i++) {
                        Node a = e.getAttributes().item(i);
                        // Only the app itself may say how the app is; a library brings parts.
                        if (own.isEmpty() && ANDROID.equals(a.getNamespaceURI())) app.setAttributeNS(ANDROID, a.getNodeName(), a.getNodeValue().replace("${applicationId}", id));
                    }
                    for (Element inner : children(e, "")) add(app, inner, id, own, removed);
                } else add(root, e, id, own, removed);
            }
        }
        var out = TransformerFactory.newInstance().newTransformer();
        out.setOutputProperty(OutputKeys.INDENT, "no");
        Files.deleteIfExists(manifest);
        try (var to = Files.newOutputStream(manifest)) { out.transform(new DOMSource(all), new StreamResult(to)); }
    }

    static String key(Element e) { return e.getTagName() + " " + e.getAttributeNS(ANDROID, "name"); }

    static void add(Element to, Element from, String id, String own, Set<String> removed) {
        Element e = (Element) to.getOwnerDocument().importNode(from, true);
        fill(e, id, own);
        String key = key(e), node = e.getAttributeNS(TOOLS, "node");
        if (node.equals("remove")) { removed.add(key); return; }
        if (removed.contains(key)) return;
        clean(e);
        boolean named = !e.getAttributeNS(ANDROID, "name").isEmpty();
        for (Element old : children(to, e.getTagName())) {
            if (!key(old).equals(key) || !named && !e.getTagName().equals("queries")) continue;
            for (Element inner : children(e, "")) if (children(old, inner.getTagName()).stream().noneMatch(o -> o.isEqualNode(inner))) old.appendChild(inner);
            return;
        }
        to.appendChild(e);
    }

    /** A name that begins with a dot is one in the package of the manifest that it stands in. */
    static void fill(Element e, String id, String own) {
        for (int i = 0; i < e.getAttributes().getLength(); i++) {
            Node a = e.getAttributes().item(i);
            String value = a.getNodeValue().replace("${applicationId}", id);
            if (!own.isEmpty() && value.startsWith(".") && ANDROID.equals(a.getNamespaceURI()) && a.getLocalName().equals("name")) value = own + value;
            a.setNodeValue(value);
        }
        for (Element inner : children(e, "")) fill(inner, id, own);
    }

    static void clean(Element e) {
        List<Node> gone = new ArrayList<>();
        for (int i = 0; i < e.getAttributes().getLength(); i++) if (TOOLS.equals(e.getAttributes().item(i).getNamespaceURI())) gone.add(e.getAttributes().item(i));
        for (Node a : gone) e.removeAttributeNode((org.w3c.dom.Attr) a);
        for (Element inner : children(e, "")) clean(inner);
    }
}
