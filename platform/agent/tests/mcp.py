#!/usr/bin/env python3
"""Tests `flodd mcp` as a client uses it: python3 platform/agent/tests/mcp.py"""
import base64
import json
import pathlib
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]


class Mcp(unittest.TestCase):
    def setUp(self):
        self.place = tempfile.TemporaryDirectory()
        self.server = subprocess.Popen([ROOT / "flodd", "mcp", self.place.name], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def tearDown(self):
        self.server.stdin.close()
        self.server.wait(10)
        self.server.stdout.close()
        self.place.cleanup()

    def ask(self, method, **params):
        self.server.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}) + "\n")
        self.server.stdin.flush()
        return json.loads(self.server.stdout.readline())

    def use(self, tool, **given):
        got = self.ask("tools/call", name=tool, arguments=given)["result"]
        return got["content"][0]["text"], got["isError"], got["content"][1:]

    def test_an_app_is_made_changed_used_and_seen(self):
        self.assertEqual(self.ask("initialize", protocolVersion="2025-03-26")["result"]["protocolVersion"], "2025-03-26")
        self.server.stdin.write('{"jsonrpc": "2.0", "method": "notifications/initialized"}\n')
        self.assertIn("run", [t["name"] for t in self.ask("tools/list")["result"]["tools"]])
        self.assertIn("Made Shop", self.use("create", app="shop", name="Shop")[0])
        self.assertIn("app.blood", self.use("files", app="shop")[0])
        self.assertIn('"Count: ', self.use("read", app="shop", file="app.blood")[0])
        self.assertIn("changed app.blood:", self.use("edit", app="shop", file="app.blood", old='"Count: ', new='"Sum: ')[0])
        said, failed, pictures = self.use("run", app="shop", steps=["tap Add one", "expect Sum: 1"], picture="page", save="one")
        self.assertFalse(failed, said)
        self.assertIn("state count: 0 -> 1", said)
        self.assertTrue(base64.b64decode(pictures[0]["data"]).startswith(b"\x89PNG"))
        self.assertTrue(pathlib.Path(self.place.name, "shop", "tests", "one.steps").is_file())
        said, failed, _ = self.use("run", app="shop", steps=["tap Nothing"])
        self.assertTrue(failed)
        self.assertIn('nothing on the screen is named "Nothing"', said)

    def test_it_stays_in_its_folder_and_survives_mistakes(self):
        self.use("create", app=".", name="Here")
        for app, file in (("..", "x"), (".", "../x"), (".", "/etc/hostname"), (".", ".flodd/AGENTS.md")):
            self.assertTrue(self.use("read", app=app, file=file)[1], file)
        self.assertIn("needs app, file", self.use("read")[0])
        self.assertIn("error", self.ask("tools/call", name="rm"))
        self.assertIn("error", self.ask("nonsense"))
        self.server.stdin.write("{\n")
        self.server.stdin.flush()
        self.assertEqual(json.loads(self.server.stdout.readline())["error"]["code"], -32700)
        self.assertIn("## Databases", self.use("guide", topic="databases")[0])
        self.assertIn("tap NAME", self.use("steps")[0])
        self.assertIn("ui.button(", self.use("api", words=["FilledButton"])[0])


if __name__ == "__main__":
    unittest.main()
