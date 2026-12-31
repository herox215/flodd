# Part of build.sh, for apps with code of their own: Java and libraries in the folder android/ of the app and of its packages, or purchases/ here.
# See "Code of your own for a platform" in docs/guide.md. Flodd needs no Kotlin. Only an app that brings files in Kotlin gets their compiler,
# in the version of the library of Kotlin that its own libraries.txt names.
code=$out/code

# Which folders there are, and the classes for w.call: those that implement dev.flodd.Native and are called like their file.
find_code() {
  folders=()
  # The bash of macOS wants the first bracket of a pattern inside $( ).
  for folder in "examples/$name/android" $(for one in $(sh tools/flodd about "$name" packages); do echo "packages/$one/android"; done) $(case " $uses " in (*" purchases "*) echo "$here/purchases" ;; esac); do if [ -d "$folder" ]; then folders+=("$folder"); fi; done
  rm -rf "$code"; mkdir -p "$code/classes" "$code/java" "$code/res"
  java_code=(); kotlin_code=(); lists=(); parts=()
  while IFS= read -r file; do
    case "$file" in
      *.java) java_code+=("$file") ;;
      *.kt) kotlin_code+=("$file") ;;
      */libraries.txt) lists+=("$file") ;;
      */AndroidManifest.xml) parts+=("$file") ;;
      *.pro) rules+=(--pg-conf "$file") ;;
    esac
  done < <([ ${#folders[@]} = 0 ] || find "${folders[@]}" -type f | sort)
  for file in ${java_code[@]+"${java_code[@]}"} ${kotlin_code[@]+"${kotlin_code[@]}"}; do
    class=$(basename "$file"); class=${class%.*}
    if tr '\n' ' ' < "$file" | grep -qE "class +$class\b[^{]*\bNative\b"; then
      CODE="$CODE $(sed -nE 's/^ *package +([A-Za-z0-9_.]+).*/\1./p' "$file" | head -1)$class"
    fi
  done
  twice=$(for one in $CODE; do echo "${one##*.}"; done | sort | uniq -d)
  if [ -n "$twice" ]; then echo "Two classes for w.call have the same name: $twice" >&2; exit 1; fi
  own_code=1
}

# Before the resources are packed: the libraries, and what all these parts add to the manifest.
own_parts() {
  tables=
  if [ ${#lists[@]} -gt 0 ]; then java "$here/Libraries.java" get "$code" "${lists[@]}"; fi
  for library in "$code"/aars/*; do
    [ -d "$library" ] || continue
    if [ -f "$library/AndroidManifest.xml" ]; then
      parts+=("$library/AndroidManifest.xml")
      package=$(sed -nE 's/.*[ "]package="([^"]+)".*/\1/p' "$library/AndroidManifest.xml" | head -1)
      if [ -s "$library/R.txt" ]; then tables="$tables:$package"; fi
    fi
    if [ -n "$(ls "$library/res" 2>/dev/null)" ]; then
      "$tools/aapt2" compile --dir "$library/res" -o "$code/res/$(basename "$library").zip"
      res+=(-R "$code/res/$(basename "$library").zip")
    fi
    if [ -f "$library/proguard.txt" ]; then rules+=(--pg-conf "$library/proguard.txt"); fi
    if [ -d "$library/jni/arm64-v8a" ]; then cp "$library"/jni/arm64-v8a/*.so "$lib/"; fi
    if [ -d "$library/assets" ]; then cp -R "$library/assets/." "$out/assets/"; fi
  done
  for folder in ${folders[@]+"${folders[@]}"}; do
    if [ -d "$folder/res" ]; then
      "$tools/aapt2" compile --dir "$folder/res" -o "$code/res/own-$(echo "$folder" | tr / -).zip"
      res+=(-R "$code/res/own-$(echo "$folder" | tr / -).zip")
    fi
  done
  if [ ${#parts[@]} -gt 0 ]; then java "$here/Libraries.java" merge "$manifest" "$id" "${parts[@]}"; fi
  # Libraries bring texts in eighty languages, and most of it nobody uses. R8 finds what the code can reach, in this form. Flodd looks for its sign by name.
  if [ -z "${DEV:-}" ] && [ ${#res[@]} -gt 0 ]; then
    mkdir -p "$code/keep/raw"
    echo '<resources xmlns:tools="http://schemas.android.com/tools" tools:keep="@drawable/mark" />' > "$code/keep/raw/flodd_keep.xml"
    echo 'drawable/mark#no_collapse' > "$code/names.cfg"
    # And an app that names its languages needs those of the libraries in no other.
    spoken=$(sh tools/flodd about "$name" letters); if [ -n "$spoken" ]; then res+=(-c "$spoken"); fi
    "$tools/aapt2" compile --dir "$code/keep" -o "$code/res/keep.zip"
    res+=(-R "$code/res/keep.zip" --proto-format)
    shrink=(--android-resources "$out/raw.apk" "$code/small.apk")
  fi
  # Classes that only the manifest names stay as well.
  res+=(--auto-add-overlay --java "$code/java" --proguard "$code/manifest.pro")
  # No Java can lie in com.example.new, but Android takes such an id.
  if echo ".$id." | grep -qE '\.(abstract|assert|boolean|break|byte|case|catch|char|class|const|continue|default|do|double|else|enum|extends|false|final|finally|float|for|goto|if|implements|import|instanceof|int|interface|long|native|new|null|package|private|protected|public|return|short|static|strictfp|super|switch|synchronized|this|throw|throws|transient|true|try|void|volatile|while|_)\.'; then res+=(--custom-package dev.flodd.own); fi
  if [ -n "$tables" ]; then res+=(--extra-packages "${tables#:}" --non-final-ids); fi
  rules+=(--pg-conf "$code/manifest.pro")
}

# What libraries carry along for compilers and for people. What their code can look for stays, such as META-INF/services.
leave_out() {
  if [ ${#shrink[@]} -gt 0 ]; then "$tools/aapt2" convert --output-format binary --force-sparse-encoding --collapse-resource-names --resources-config-path "$code/names.cfg" -o "$out/raw.apk" "$code/small.apk"; fi
  rm -rf "$apk/META-INF/maven" "$apk/META-INF/versions" "$apk/META-INF/com.android.tools" "$apk/META-INF/proguard" "$apk"/META-INF/*.json "$apk"/*Main
  find "$apk" -type f \( -name '*.kotlin_*' -o -name '*.version' -o -name 'LICENSE*' -o -name 'NOTICE*' -o -name '*.proto' -o -name '*.properties' -o -name 'DebugProbesKt.bin' \) -delete
}

# After that: the code itself. Kotlin reads the Java beside it, and Java then finds the classes of Kotlin.
own_classes() {
  for jar in "$code"/jars/*.jar; do if [ -f "$jar" ]; then jars="$jars:$jar"; classes+=("$jar"); fi; done
  while IFS= read -r file; do java_code+=("$file"); done < <(find "$code/java" -name R.java)
  if [ ${#kotlin_code[@]} -gt 0 ]; then
    kotlin=$(ls "$code/jars" 2>/dev/null | sed -nE 's/^kotlin-stdlib-([0-9].*)\.jar$/\1/p')
    if [ -z "$kotlin" ]; then echo "${kotlin_code[0]} is Kotlin. Write it in Java, or name the library of Kotlin in android/libraries.txt: org.jetbrains.kotlin:kotlin-stdlib:VERSION" >&2; exit 1; fi
    compiler=$(java "$here/Libraries.java" jars "org.jetbrains.kotlin:kotlin-compiler-embeddable:$kotlin")
    java -cp "$compiler" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -no-jdk -jvm-target 11 -nowarn \
      -cp "$platform$jars" -d "$code/kotlin.jar" "${kotlin_code[@]}" "$here"/java/dev/flodd/*.java "$out/Has.java" ${java_code[@]+"${java_code[@]}"}
    jars="$jars:$code/kotlin.jar"; classes+=("$code/kotlin.jar")
  fi
  sources+=(${java_code[@]+"${java_code[@]}"})
}
