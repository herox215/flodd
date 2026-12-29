"""Puts what Blood repeats at every change of a Vec into functions of their own, for wasm.py. Works on the text of LLVM, where Blood
writes the same lines each time. Where they look different they stay as they are, which only costs size. For Android the assembler's
own outliner finds nearly all of it: there it was 0.5 %."""
import re

VALUE = r"(?:%[^ ,)]+|-?\d+)"
KEPT = r"(?:  %\S+ = getelementptr inbounds [^\n]*\n)?"


def lines(text):
    """The pattern for these lines of LLVM. %name is a value and each time the same one, @name a function, `...` the rest of a line,
    and a line that is only `gep NAME` the address of a part of a Vec, which can also be computed elsewhere."""
    seen = set()

    def part(match):
        name = match[2]
        if name in seen:
            return f"(?P={name})"
        seen.add(name)
        return f"(?P<{name}>{VALUE})" if match[1] == "%" else f"@(?P<{name}>[^ (]+)"

    text = re.escape(text).replace(r"\ ", " ").replace(r"\%", "%")
    text = re.sub(r"([%@])(\w+)", part, text).replace(r"\.\.\.", r"[^\n]*").replace("call ", "(?:tail )?call ")
    text = re.sub(r"gep (\w+)\\\n", lambda m: f"(?P<{m[1]}>{KEPT})", text)
    return re.compile(text.replace("\\\n", r"(?:, ![^\n]*)?\n"))


# Before a change, a Vec that shares its elements gets its own ones, on the stack at first.
COPY = lines("""  store i64 0, ptr %t, align 8
  store ptr %data, ptr %t, align 8
gep part1
  store i64 %n, ptr %len, align 8
gep part2
  store i64 0, ptr %cap, align 8
  %done = call ptr @copy(ptr nocapture nonnull %t, i64 %n, i64 %n, ...
  %x = load ptr, ptr %t, align 8
  %v1 = insertvalue { ptr, i64, i64 } poison, ptr %x, 0
  %y = load i64, ptr %len, align 8
  %v2 = insertvalue { ptr, i64, i64 } %v1, i64 %y, 1
  %z = load i64, ptr %cap, align 8
  %v3 = insertvalue { ptr, i64, i64 } %v2, i64 %z, 2
  store { ptr, i64, i64 } %v3, ptr %vec, align 8
""")
COPIED = """{part1}{part2}  {x} = call ptr @small.{copy}(ptr {vec}, ptr {data}, i64 {n})
  {x}.len = getelementptr inbounds i8, ptr {vec}, i32 8
  {x}.cap = getelementptr inbounds i8, ptr {vec}, i32 16
  {y} = load i64, ptr {x}.len, align 8
  {z} = load i64, ptr {x}.cap, align 8
  {v1} = insertvalue {{ ptr, i64, i64 }} poison, ptr {x}, 0
  {v2} = insertvalue {{ ptr, i64, i64 }} {v1}, i64 {y}, 1
  {v3} = insertvalue {{ ptr, i64, i64 }} {v2}, i64 {z}, 2
"""
COPIES = """
define internal ptr @small.NAME(ptr %vec, ptr %data, i64 %n) noinline minsize optsize nounwind {
  store i64 0, ptr %vec, align 8
  store ptr %data, ptr %vec, align 8
  %len = getelementptr inbounds i8, ptr %vec, i32 8
  store i64 %n, ptr %len, align 8
  %cap = getelementptr inbounds i8, ptr %vec, i32 16
  store i64 0, ptr %cap, align 8
  %done = call ptr @NAME(ptr %vec, i64 %n, i64 %n, ptr null)
  %x = load ptr, ptr %vec, align 8
  ret ptr %x
}
"""

# Where the place on the stack begins and ends to be used. It is not needed any more, and elsewhere LLVM does without these lines.
MARKS = re.compile(r"  call void @llvm\.lifetime\.(?:start|end)\.p0\(i64 24, ptr nonnull %buf_cow_tmp[\w.]*\)(?:, ![^\n]*)?\n")

# A Vec without room for one more gets a larger block. Its address is cut to 32 bits.
GROW = lines("""  %both = call fastcc { i64, i64 } @grow(i64 %data, i64 %n, i64 %c, i64 %size, i64 ptrtoint ...
  %at = extractvalue { i64, i64 } %both, 0
  %room = extractvalue { i64, i64 } %both, 1
  %short = trunc i64 %at to i32
  %new = inttoptr i32 %short to ptr
  store i64 0, ptr %vec, align 8
  store ptr %new, ptr %vec, align 8
  store i64 %room, ptr %cap, align 8
""")
GROWN = """  {new} = call ptr @small.grow(ptr {vec}, ptr {cap}, i64 {data}, i64 {n}, i64 {c}, i64 {size})
  {room} = load i64, ptr {cap}, align 8
  {short} = ptrtoint ptr {new} to i32
  {at} = zext i32 {short} to i64
"""
GROWS = """
define internal ptr @small.grow(ptr %vec, ptr %cap, i64 %data, i64 %n, i64 %c, i64 %size) noinline minsize optsize nounwind {
  %both = call fastcc { i64, i64 } @NAME(i64 %data, i64 %n, i64 %c, i64 %size, i64 0)
  %at = extractvalue { i64, i64 } %both, 0
  %room = extractvalue { i64, i64 } %both, 1
  %new = inttoptr i64 %at to ptr
  store i64 0, ptr %vec, align 8
  store ptr %new, ptr %vec, align 8
  store i64 %room, ptr %cap, align 8
  ret ptr %new
}
"""


def outline(text):
    used = {}

    def once(shape, function, name, start):
        def replace(match):
            if not match[name].startswith(start):
                return match[0]
            used.setdefault(function.replace("NAME", match[name]))
            return shape.format_map(match.groupdict())
        return replace

    text = MARKS.sub("", text)
    text = COPY.sub(once(COPIED, COPIES, "copy", "__blood_buf_cow_"), text)
    text = GROW.sub(once(GROWN, GROWS, "grow", '"blood$std.rt.buf_grow_val'), text)
    return text + "".join(used)
