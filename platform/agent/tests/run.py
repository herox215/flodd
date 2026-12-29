#!/usr/bin/env python3
"""Tests `flodd`: python3 platform/agent/tests/run.py"""
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]


def flodd(tool, *args):
    done = subprocess.run([sys.executable, HERE.parent / f"{tool}.py", *args], capture_output=True, text=True)
    return done.returncode, done.stdout + done.stderr


class Tools(unittest.TestCase):
    def test_steps_change_the_screen_and_a_restart_keeps_what_was_saved(self):
        code, out = flodd("run", "tasks", "tap #new-task", "type Milk", "key Enter", "tap #done-4", "restart", "expect 2 von 4")
        self.assertEqual(code, 0, out)
        self.assertIn('checkbox "Erledigt: Milk" #done-4 on', out)

    def test_a_database_answers_and_a_restart_keeps_it(self):
        code, out = flodd("run", "notes", "tap New note", "type Milk", "key Enter", "tap New note", "type Bread", "tap Add note", "restart", "expect Milk", "expect Bread")
        self.assertEqual(code, 0, out)

    def test_a_step_that_fails_shows_the_screen_and_says_why(self):
        code, out = flodd("run", "hello", "tap Add one", "tap Nothing")
        self.assertEqual(code, 1)
        self.assertIn('text "Count: 1"', out)
        self.assertIn('step 2 `tap Nothing`: nothing on the screen is named "Nothing"', out)

    def test_find_scrolls_a_long_list(self):
        code, out = flodd("run", "tasks", "tap Zeilen", "find Zeile 300", "tap Zeile 300", "expect Zeile 300")
        self.assertEqual(code, 0, out)
        self.assertRegex(out, r'choice "Zeile 300, \d+" on')

    def test_a_role_and_the_start_of_a_name_pick_one_of_several(self):
        code, out = flodd("run", "tasks", "tap #delete-1", "tap button Löschen", "expect 0 von 2")
        self.assertEqual(code, 0, out)
        code, out = flodd("run", "tasks", "tap Element-Baum in Blood", "expect Titel")
        self.assertEqual(code, 0, out)

    def test_time_passes_only_when_told(self):
        code, out = flodd("run", "tasks", "tap Netz", "tap Abrufen", "see", "wait 3000")
        self.assertEqual(code, 0, out)
        self.assertEqual(out.count("> GET "), 2)

    def test_a_shot_is_a_picture(self):
        path = ROOT / "out" / "agent" / "test.png"
        code, out = flodd("run", "hello", f"shot {path}")
        self.assertEqual(code, 0, out)
        self.assertTrue(path.read_bytes().startswith(b"\x89PNG"))

    def test_steps_that_work_become_a_test(self):
        folder = ROOT / "examples" / "hello" / "tests"
        if folder.exists():
            self.fail("examples/hello/tests is in the way")
        try:
            for steps, why in ((["tap Add one"], "needs a step that says"), (["tap Add one", "expect Count: 2"], "step 2"), (["tap Add one", "expect Count: 1"], "")):
                code, out = flodd("run", "hello", "--save", "one", *steps)
                self.assertEqual((code, why in out, folder.exists()), (1 if why else 0, True, not why), out)
            self.assertEqual((folder / "one.steps").read_text(), "tap Add one\nexpect Count: 1\n")
            self.assertIn("is there already", flodd("run", "hello", "--save", "one", "expect Count: 0")[1])
            (folder / "two.steps").write_text("# Two.\ntap Add one\nexpect Count: 2\n")
            code, out = flodd("test", "hello")
            self.assertEqual(code, 1)
            for part in ("passed    examples/hello/tests/one.steps", "FAILED    examples/hello/tests/two.steps:3: `expect Count: 2`", 'text "Count: 1"', "1 of 2 failed"):
                self.assertIn(part, out)
            self.assertEqual(flodd("test", "hello", "one")[0], 0)
            self.assertIn("examples/hello/tests/two.steps:3:", flodd("check", "hello")[1])
        finally:
            shutil.rmtree(folder, ignore_errors=True)

    def test_a_test_answers_requests_and_does_not_wait_for_timers(self):
        folder = ROOT / "examples" / "tasks" / "tests"
        if folder.exists():
            self.fail("examples/tasks/tests is in the way")
        try:
            with tempfile.TemporaryDirectory(dir=ROOT / "examples" / "tasks") as place:
                body = pathlib.Path(place, "body")
                body.write_text("Hello from a file")
                code, out = flodd("run", "tasks", "--reply", f"http={body}", "--save", "net", "tap Netz", "tap Abrufen", "expect Hello from a file")
                self.assertEqual(code, 0, out)
                self.assertTrue((folder / "net.steps").read_text().startswith(f"reply http=../{body.parent.name}/body\n"))
                self.assertEqual(flodd("test", "tasks")[0], 0)
        finally:
            shutil.rmtree(folder, ignore_errors=True)

    def test_tests_on_a_phone_leave_what_the_person_saved(self):
        sys.path.insert(0, str(HERE.parent))
        from live import Phone

        with tempfile.TemporaryDirectory() as home:
            class Here(Phone):
                def adb(self, *command, check=True):
                    if command[1].startswith("run-as"):
                        subprocess.run(command[1].removeprefix("run-as app "), shell=True, cwd=home, check=True)

            phone, mine, prefs = Here({"serial": "", "package": "app"}), pathlib.Path(home, "files", "mine"), pathlib.Path(home, "shared_prefs")
            mine.parent.mkdir()
            mine.write_text("1")
            for _ in range(2):
                phone.restart("test")
                self.assertFalse(mine.exists() or prefs.exists())
                for made in (mine.parent, prefs):
                    made.mkdir()
                    (made / "test").touch()
                phone.restart("")
                self.assertTrue((prefs / "test").exists())
            for _ in range(2):
                phone.restart("own")
                self.assertEqual([p.name for p in sorted(pathlib.Path(home).rglob("*"))], ["files", "mine"])

    def test_api_finds_blocks_types_and_nothing(self):
        self.assertIn("ui.button(label: str, th: Theme, msg: Msg)  // A filled button.", flodd("api")[1])
        self.assertIn("Least(f32)", flodd("api", "Dim")[1])
        self.assertEqual(flodd("api", "nonsense")[0], 1)

    def test_check_finds_each_kind_of_mistake_with_its_place(self):
        app = ROOT / "examples" / "broken"
        if app.exists():
            self.fail("examples/broken is in the way")
        try:
            shutil.copytree(HERE / "broken", app)
            for name in ("embed.blood", "package.blood"):
                (app / name).write_text((ROOT / "examples" / "hello" / name).read_text().replace("hello", "broken"))
            code, out = flodd("check", "broken")
        finally:
            shutil.rmtree(app, ignore_errors=True)
        self.assertEqual(code, 1)
        for part in ("app.blood:28: button after ", "app.blood:32: \"Item ", "too tall for its box", "have the same key", "app.blood:16: the app crashed", "Add `icons: true`, `texts: true`", "\n5 to fix"):
            self.assertIn(part, out)


if __name__ == "__main__":
    unittest.main()
