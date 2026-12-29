# What the system and the native half find by name. Everything else may be removed or renamed;
# out/android/mapping.txt turns the names in a crash report back.
-keep public class dev.flodd.FloddActivity { public <init>(); }
-keepclasseswithmembers,includedescriptorclasses class * { native <methods>; }
-allowaccessmodification
-repackageclasses
