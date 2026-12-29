"""Plays steps in the app that `flodd dev` shows right now, on any platform, and prints what is on its screen.

    flodd dev &                                        # or `flodd dev macos`, linux, android, terminal
    flodd use [OPTION...] [STEP...]
    flodd use 'tap New task' 'type Buy milk' 'key Enter' 'shot out/tasks.png'

The steps are those of `flodd run`, see `flodd run -h`, and so is what it prints. Without a step it prints the screen as it is.
What is different in a running app:

- It goes on from where it is, for the next call too. `restart` starts it again, with what it saved.
- Time is real, and so are its requests and its storage. A name or a text that is not there yet gets a few seconds to come.
- After a change to the code it waits until the app has it. If that does not compile, it uses the app as it was, says so and fails.
- `size`, `open`, `page`, `hear`, `system` and shortcuts of the app do not work, and an app in a terminal gives no picture.
- The steps go into the app itself. They need no permission, and leave the mouse, the keyboard and the clipboard alone.

Options:
    --on PLATFORM       web, macos, linux, android or terminal, when the app runs on several
    --wait SECONDS      how long a name or a text may take to come, 3 by default
    --rects             prints places and sizes
    --all               prints a long screen whole, also what is out of sight
    --save NAME         keeps what was done in the app since it was opened as a test, see `flodd test -h`
"""
import sys

import live
import run
import test
from host import Problem


def main(args):
    if "-h" in args or "--help" in args:
        print(__doc__.strip())
        return 0
    # In a project its name comes first; `-` stands for any app.
    name, *args = args or ["-"]
    wish, rects, whole, patience, steps, app, trouble, keep = None, False, False, 3.0, [], None, "", ""
    try:
        while args:
            word = args.pop(0)
            if word in ("--on", "--wait", "--save"):
                if not args:
                    raise Problem(f"{word} needs a value")
                value = args.pop(0)
                if word == "--on":
                    wish = value
                elif word == "--save":
                    keep = value
                else:
                    patience = run.number(value)
            elif word == "--rects":
                rects = True
            elif word == "--all":
                whole = True
            elif word.startswith("--"):
                raise Problem(f"no option {word}, see `flodd use -h`")
            else:
                steps.append(word)
        app, trouble = live.connect("" if name == "-" else name, wish)
        # One after the other, when several agents use the app.
        with app.turn():
            app.settle()
            for n, step in enumerate(steps):
                before = run.Before(app)
                try:
                    app = live.patiently(run.play, app, step, patience)
                except Problem as p:
                    raise Problem(f"step {n + 1} `{step}`: {p}") from None
                app.done(step)
                run.tell(step, before.changes(app))
                if step.strip() == "see" and n + 1 < len(steps):
                    run.report(app, rects, whole)
                    print()
            run.report(app, rects, whole or not steps)
            if keep:
                if trouble:
                    raise Problem("not saved: the newest code does not compile")
                size = test.WINDOW if app.kind == "android" else (app.w, app.h)
                print(f"> saved {test.save(app.facts['app'], keep, app.all_done(), size)}")
    except (Problem, OSError) as p:
        if app and getattr(app, "list", None) and "crashed" not in str(p):
            run.report(app, rects, whole)
        print(p, file=sys.stderr)
        return 1
    finally:
        if trouble:
            print(f"! the app still has older code, because the newest does not compile:\n{trouble}")
    return 1 if trouble else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
