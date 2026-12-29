#!/usr/bin/env python3
"""Tests `flodd`: python3 platform/agent/tests/run.py"""
import contextlib
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import unittest.mock

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]


def flodd(tool, *args):
    done = subprocess.run([sys.executable, HERE.parent / f"{tool}.py", *args], capture_output=True, text=True)
    return done.returncode, done.stdout + done.stderr


@contextlib.contextmanager
def trial(name):
    """An app of this folder among the examples."""
    app = ROOT / "examples" / name
    if app.exists():
        raise SystemExit(f"examples/{name} is in the way")
    try:
        shutil.copytree(HERE / name, app)
        for file in ("embed.blood", "package.blood"):
            (app / file).write_text((ROOT / "examples" / "hello" / file).read_text().replace("hello", name))
        yield
    finally:
        shutil.rmtree(app, ignore_errors=True)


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

    def test_the_system_can_be_dark_large_and_another_language(self):
        code, out = flodd("run", "native", "system dark text 1.5 de-AT", "restart", "see")
        self.assertEqual(code, 0, out)
        code, out = flodd("run", "native", "system bright")
        self.assertEqual(code, 1)
        self.assertIn('not "bright"', out)

    def test_shortcuts_lines_and_the_clipboard_are_played(self):
        code, out = flodd("run", "gear", "key Mod+K", "expect Pressed Mod+K", "tap Call", "expect Open", "tap Say hello", "hear ab c", "expect Heard ab c", "tap Copy", "tap Hang up")
        self.assertEqual(code, 0, out)
        for part in ('copied "Flodd ä 🙂"', 'said "Hello ä"', "said 3 bytes", "closed the line"):
            self.assertIn(part, out)

    def test_secrets_signing_in_and_the_microphone_are_played(self):
        code, out = flodd("run", "vault", "tap Read it", "expect There is none", "tap Keep it", "expect Kept", "tap Read it", "expect The secret is Sesame ä", "tap Forget it", "tap Read it",
                          "expect There is none", "tap Is it me?", "expect It is you", "tap Sign in", "expect Signed in with code, 8 signs to verify, back at app:/signed-in",
                          "tap Record", "expect Recording", "tap Finish", "expect Heard 844 bytes of audio/wav", "tap Record", "tap Throw away", "tap Finish", "expect Thrown away")
        self.assertEqual(code, 0, out)
        for part in ("kept the secret token", 'who they are: "Show the secret"', "code_challenge=challenge", "nothing but silence"):
            self.assertIn(part, out)

    def test_an_answer_in_pieces_can_come_from_a_file(self):
        with tempfile.TemporaryDirectory() as at:
            said = pathlib.Path(at, "said.txt")
            said.write_text('data: "It is "\n\ndata: "**good**"\n\n')
            code, out = flodd("run", "chat", "--reply", f"/chat={said}", "tap #question", "type Hi", "tap Send", "expect It is good")
            self.assertEqual(code, 0, out)
        code, out = flodd("run", "chat", "tap #question", "type Hi", "tap Send", "expect The connection is gone")
        self.assertEqual(code, 0, out)

    def test_links_become_filters_of_android(self):
        sys.path.insert(0, str(ROOT / "tools"))
        import about
        with unittest.mock.patch.object(about, "about", lambda app: {"links": ["greenhouse://", "https://example.org/app/"]}):
            out = about.filters("x")
        self.assertIn('<data android:scheme="greenhouse" />', out)
        self.assertIn('<intent-filter android:autoVerify="true">', out)
        self.assertIn('<data android:scheme="https" android:host="example.org" android:pathPrefix="/app/" />', out)
        for wrong in ("greenhouse", "http://example.org/", "https://example.org/app", 'a" b://'):
            with unittest.mock.patch.object(about, "about", lambda app, wrong=wrong: {"links": [wrong]}), self.assertRaises(SystemExit):
                about.links("x")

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

    def test_api_knows_the_names_of_flutter_and_the_web(self):
        for word, call in (("FilledButton", "ui.button(label"), ("toggle", "ui.switch(on"), ("modal", "ui.dialog(")):
            code, out = flodd("api", word)
            self.assertEqual((code, call in out), (0, True), out)
        self.assertIn("// as in examples/", flodd("api", "switch")[1])
        self.assertIn("flodd.icons: ADD, ", flodd("api", "icons")[1])

    def test_what_lies_far_below_is_there_and_no_news(self):
        with trial("crooked"):
            app = ROOT / "examples" / "crooked" / "app.blood"
            app.write_text(app.read_text().replace('ui.label("Dark mode")', 'ui.box(flodd.Style { h: .Px(5000.0) })\n        ui.label("Dark mode")'))
            self.assertIn("5000.0", app.read_text())
            code, out = flodd("run", "crooked", "expect Dark mode", "tap Dark mode", "expect Dark mode is on")
            self.assertEqual(code, 0, out)
            self.assertNotIn('+ button "Add"', out)
            self.assertEqual(flodd("run", "crooked", "gone Dark mode")[0], 1)
            self.assertIn('"Dark mode" (further away)', flodd("run", "crooked", "--all")[1])

    def test_what_lies_behind_a_dialog_is_not_missing(self):
        code, out = flodd("run", "tasks", "tap #delete-1", "tap Abbrechen")
        self.assertIn("the rest lies behind it", out)
        self.assertNotIn(' heading "Flodd"', out)
        code, out = flodd("run", "tasks", "tap #delete-1", "tap Zeilen")
        self.assertEqual(code, 1)
        self.assertIn("lies behind what is open", out)

    def test_the_app_in_agents_md_works_as_a_project(self):
        app, tests = re.findall(r"```blood\n(.*?)```", (ROOT / "AGENTS.md").read_text(), re.S)[:2]
        with tempfile.TemporaryDirectory() as place:
            command = lambda *words: subprocess.run([ROOT / "flodd", *words], cwd=place, capture_output=True, text=True).stdout
            command("create", "--name", "Shop")
            pathlib.Path(place, "app.blood").write_text(app)
            pathlib.Path(place, "app_tests.blood").write_text(tests)
            out = command("run", "tap New item", "type Milk", "key Enter", "restart", "expect Milk", "tap button Milk", "expect Still to buy")
            self.assertNotIn("\n! ", out)
            self.assertIn('button "Back"', out)
            self.assertIn("ok, 1 passed", command("test"))

    def test_a_compiler_error_comes_with_the_right_names(self):
        with trial("misspelt"):
            code, out = flodd("run", "misspelt")
        self.assertEqual(code, 1)
        for part in ("app.blood:17: there is no `ui.toggle`. There is `ui.switch(on: bool, th: Theme, msg: Msg)`", "`flodd.Style` has no field `spacing`", "app.blood:11: Blood reserves the name `copy`", "there is no `flodd.icons.TRASH`"):
            self.assertIn(part, out)

    def test_check_finds_each_kind_of_mistake_with_its_place(self):
        with trial("broken"):
            code, out = flodd("check", "broken")
        self.assertEqual(code, 1)
        for part in ("app.blood:34: button after ", "app.blood:32: \"Item ", "too tall for its box", "have the same key", "app.blood:16: the app crashed", "Add `icons: true`, `texts: true`", "\n5 to fix"):
            self.assertIn(part, out)

    def test_a_screen_that_looks_wrong_is_found_without_a_picture_and_explained(self):
        with trial("crooked"):
            code, out = flodd("run", "crooked", "tap Dark mode", "tap Add", "tap Not now")
            self.assertEqual(code, 1, out)
            for part in ("state dark: false -> true", '~ switch "Dark mode": off -> on', "state sums[1] added 120", '+ text "$120"',
                         'equally high: "Short" 62, "Long" ', "| examples/crooked/app.blood:21 | fix: `cross: .Stretch`",
                         '"Always on yellow" is hard to read: contrast 1.0', 'the word "$3" breaks in two', '"Not now" cannot be tapped'):
                self.assertIn(part, out)
            self.assertEqual(out.count("\n! "), 3, out)
            self.assertNotIn("    - ", out)
            code, out = flodd("run", "crooked", "why Short", "why $3")
            self.assertEqual(code, 0, out)
            for part in ("grow: 1", "its content needs 38, and 24 are padding", "examples/crooked/app.blood:39", "its text needs"):
                self.assertIn(part, out)
            code, out = flodd("check", "crooked")
            self.assertIn("\n    flodd run crooked 'tap Dark mode'", out)

    def test_a_page_at_the_left_of_a_wide_window_is_found(self):
        with trial("crooked"):
            app = ROOT / "examples" / "crooked" / "app.blood"
            whole = app.read_text()
            page = lambda cross: whole.split("fn view")[0] + """fn view(s: State, mut ui: flodd.Ui<Msg>) {
    let th = flodd.Theme.light()
    ui.column(flodd.Style { w: .Fill, h: .Fill, bg: th.page, cross: .%s }) { mut ui =>
        ui.at_most(500.0) { mut ui => ui.column(flodd.Style { w: .Fill, h: .Fill }) { mut ui => ui.text("Sums: ${s.sums.len()}", th.body()) } }
    }
}
""" % cross
            for cross, said in (("Start", True), ("Center", False)):
                app.write_text(page(cross))
                code, out = flodd("run", "crooked", "size 1280x800")
                self.assertEqual("500 px wide and sits at the left of 1280 px" in out, said, out)
            app.write_text(page("Start").replace("th.body()", "th.with_accent(3)"))
            self.assertIn("api: theme.with_accent(", flodd("run", "crooked")[1])

    def test_wait_counts_from_the_start_of_a_timer(self):
        with trial("crooked"):
            app = ROOT / "examples" / "crooked" / "app.blood"
            app.write_text(app.read_text().replace("mut _w:", "mut w:").replace(".Add => s.sums.push(120)", ".Add => { s.sums.push(120); let _ = w.after(4000.0, .Drop) }"))
            code, out = flodd("run", "crooked", "tap Add", "expect $120", "wait 3990", "expect $120", "wait 10", "gone $120")
            self.assertEqual(code, 0, out)
            self.assertIn("a timer fires with `wait 4000`", flodd("run", "crooked", "tap Add")[1])
            self.assertEqual(flodd("run", "crooked", "tap Add", "wait 4000", "gone $120")[0], 0)

    def test_the_start_of_a_name_comes_before_its_middle(self):
        with trial("crooked"):
            app = ROOT / "examples" / "crooked" / "app.blood"
            app.write_text(app.read_text().replace('"Dark mode"', '"Before Add more"').replace('ui.button("Add"', 'ui.button("Add more of it"'))
            code, out = flodd("run", "crooked", "tap Add m", "expect $120")
            self.assertEqual(code, 0, out)
            self.assertIn("a tap elsewhere takes the focus away", flodd("run", "crooked", "type Milk")[1])

    def test_a_button_half_below_the_window_is_scrolled_in_and_tapped(self):
        with trial("crooked"):
            app = ROOT / "examples" / "crooked" / "app.blood"
            app.write_text(app.read_text().split("fn view")[0] + """fn view(s: State, mut ui: flodd.Ui<Msg>) {
    let th = flodd.Theme.light()
    ui.scroll(flodd.Style { w: .Fill, h: .Fill }) { mut ui =>
        ui.column(flodd.Style { h: .Px(705.0) }) { mut _ui => }
        ui.button("Add", th, .Add)
        ui.text("${s.sums.len()} sums", th.body())
    }
}
""")
            code, out = flodd("run", "crooked", "tap Add", "expect 2 sums")
            self.assertEqual(code, 0, out)

    def test_a_password_in_the_state_is_no_trouble(self):
        code, out = flodd("run", "gallery", "expect state.password is .secret")
        self.assertEqual(code, 0, out)

    def test_expect_knows_states(self):
        with trial("crooked"):
            steps = ["expect Dark mode is off", "tap Dark mode", "expect Dark mode is on", 'expect switch "Dark mode" on', "expect state.dark is true",
                     "expect state.sums.len is 1", "expect state.sums.len() is 1", "expect state.sums[0] is 3", 'expect "Always on yellow"', "gone lways", 'tap "Add"', "gone $12"]
            code, out = flodd("run", "crooked", *steps)
            self.assertEqual(code, 0, out)
            for step, why in (("expect Dark mode is on", 'switch "Dark mode" off is not on'), ("expect state.dark is true", "state.dark is false"),
                              ("expect state.dart is true", "there is no `dart`; it has dark, sums"), ("tap Dark mod3", 'There is switch "Dark mode" off'),
                              ("gone Dark", '"Dark" is on the screen'), ("tab Add", "did you mean `tap`?")):
                code, out = flodd("run", "crooked", step)
                self.assertEqual((code, why in out), (1, True), out)

    def test_json_tells_all_and_cost_counts(self):
        code, out = flodd("run", "hello", "tap Add one", "--json", "--cost")
        self.assertEqual(code, 0, out)
        got = json.loads(out)
        self.assertEqual((got["state"], got["steps"][0]["changes"][0], got["problems"]), ({"count": 1}, "state count: 0 -> 1", []))
        self.assertGreater(got["steps"][0]["cost"]["built"], 0)
        self.assertEqual([i["role"] for i in got["screen"]], ["text", "button"])


if __name__ == "__main__":
    unittest.main()
