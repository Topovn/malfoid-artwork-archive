"""Tests for the full-size images folder of tools/serve.py. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import http.client
import json
import sys
import tempfile
import threading
import unittest
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import media_folder  # noqa: E402
from media_folder import MediaIndex, can_ask, choose_folder, clean_dragged, pick_folder, save_folder  # noqa: E402
from unittest import mock  # noqa: E402


def touch(path: Path, body: bytes = b"x") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(body)
    return path


class TempDirTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name).resolve()
        self.root = self.tmp / "images"
        self.root.mkdir()


class CleanDraggedTest(unittest.TestCase):
    def test_mac_drag_unescapes(self):
        self.assertEqual(clean_dragged("/Users/x/My\\ Folder ", windows=False), "/Users/x/My Folder")

    def test_windows_drag_keeps_backslashes(self):
        self.assertEqual(clean_dragged('"C:\\My Folder"', windows=True), "C:\\My Folder")

    def test_quoted_mac_path(self):
        self.assertEqual(clean_dragged("'/Users/x/My Folder'", windows=False), "/Users/x/My Folder")


class MediaIndexTest(TempDirTest):
    def test_exact_path_wins(self):
        top = touch(self.root / "a.jpg")
        sub = touch(self.root / "sub" / "a.jpg")
        index = MediaIndex(self.root)
        self.assertEqual(index.find("sub/a.jpg"), sub)
        self.assertEqual(index.find("a.jpg"), top)
        self.assertEqual(index.duplicates, 1)

    def test_finds_by_name_in_any_layout(self):
        deep = touch(self.root / "x" / "y" / "b.jpg")
        index = MediaIndex(self.root)
        self.assertEqual(index.find("b.jpg"), deep)
        self.assertEqual(index.find("_LostTweets/b.jpg"), deep)
        self.assertEqual(index.files, 1)

    def test_never_escapes_root(self):
        touch(self.tmp / "outside.jpg")
        index = MediaIndex(self.root)
        self.assertIsNone(index.find("../outside.jpg"))
        self.assertIsNone(index.find("x/../../outside.jpg"))
        self.assertIsNone(index.find(str(self.tmp / "outside.jpg")))

    def test_symlink_out_of_root_is_never_served(self):
        touch(self.tmp / "secret.txt", b"secret")
        (self.root / "deep").mkdir()
        (self.root / "deep" / "evil.jpg").symlink_to(self.tmp / "secret.txt")
        index = MediaIndex(self.root)
        self.assertIsNone(index.find("evil.jpg"))
        self.assertIsNone(index.find("deep/evil.jpg"))

    def test_symlink_inside_root_is_served(self):
        real = touch(self.root / "real.jpg")
        (self.root / "sub").mkdir()
        (self.root / "sub" / "alias.jpg").symlink_to(real)
        self.assertEqual(MediaIndex(self.root).find("alias.jpg"), real)

    def test_skips_hidden_folders(self):
        touch(self.root / ".claude" / "c.jpg")
        touch(self.root / ".hidden.jpg")
        index = MediaIndex(self.root)
        self.assertIsNone(index.find("c.jpg"))
        self.assertIsNone(index.find(".hidden.jpg"))
        self.assertEqual(index.files, 0)

    def test_names_lists_every_file_and_rescans(self):
        touch(self.root / "a.jpg")
        touch(self.root / "sub" / "b.jpg")
        touch(self.root / ".hidden" / "c.jpg")
        index = MediaIndex(self.root)
        touch(self.root / "later" / "d.jpg")
        self.assertEqual(index.names(), ["a.jpg", "b.jpg", "d.jpg"])

    def test_miss_rescans_at_most_every_30s(self):
        now = [0.0]
        index = MediaIndex(self.root, clock=lambda: now[0])
        late = touch(self.root / "later" / "d.jpg")
        now[0] = 10.0
        self.assertIsNone(index.find("d.jpg"))
        now[0] = 31.0
        self.assertEqual(index.find("d.jpg"), late)


class ChooseFolderTest(TempDirTest):
    def setUp(self):
        super().setUp()
        self.link = self.tmp / "site" / "media"
        self.link.parent.mkdir()
        self.saved = self.tmp / "private" / "serve_media.json"
        self.said = []

    def write_saved(self, ports):
        self.saved.parent.mkdir(exist_ok=True)
        self.saved.write_text(json.dumps(ports))

    def choose(self, arg=None, answers=None, port=8770):
        asked = []
        if answers is None:
            ask = None
        else:
            it = iter(answers)

            def ask(prompt):
                asked.append(prompt)
                return next(it)
        folder = choose_folder(arg, self.link, self.saved, ask, self.said.append, port=port)
        return folder, asked

    def saved_folder(self, port=8770):
        return json.loads(self.saved.read_text())[str(port)]

    def test_choose_flag_saves(self):
        folder, _ = self.choose(arg=str(self.root))
        self.assertEqual(folder, self.root)
        self.assertEqual(self.saved_folder(), str(self.root))

    def test_choose_flag_not_a_folder_exits(self):
        with self.assertRaises(SystemExit):
            self.choose(arg=str(self.tmp / "missing"))

    def test_choose_empty_flag_exits(self):
        with self.assertRaises(SystemExit):
            self.choose(arg="  ")
        self.assertFalse(self.saved.exists())

    def test_choose_saved_per_port_before_link(self):
        other = self.tmp / "other"
        other.mkdir()
        self.link.symlink_to(self.root, target_is_directory=True)
        self.write_saved({"8771": str(other)})
        self.assertEqual(self.choose(answers=[], port=8771), (other, []))
        self.assertEqual(self.choose(answers=[], port=8770), (self.root, []))

    def test_choose_flag_keeps_other_ports(self):
        other = self.tmp / "other"
        other.mkdir()
        self.write_saved({"8770": str(other)})
        self.choose(arg=str(self.root), port=8771)
        self.assertEqual(self.saved_folder(8770), str(other))
        self.assertEqual(self.saved_folder(8771), str(self.root))

    def test_save_folder_from_many_servers_at_once(self):
        ports = range(8700, 8740)
        errors = []

        def save(port):
            try:
                save_folder(self.saved, port, self.root)
            except Exception as err:  # noqa: BLE001
                errors.append(err)
        threads = [threading.Thread(target=save, args=(port,)) for port in ports]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(errors, [])
        self.assertEqual(sorted(json.loads(self.saved.read_text())), [str(p) for p in ports])

    def test_save_folder_replaces_that_port(self):
        save_folder(self.saved, 8770, self.tmp)
        save_folder(self.saved, 8770, self.root)
        self.assertEqual(json.loads(self.saved.read_text()), {"8770": str(self.root)})

    def test_choose_saved_folder_used(self):
        self.write_saved({"8770": str(self.root)})
        folder, asked = self.choose(answers=[])
        self.assertEqual(folder, self.root)
        self.assertEqual(asked, [])

    def test_choose_saved_moved_asks_again(self):
        gone = self.tmp / "gone"
        self.write_saved({"8770": str(gone)})
        folder, asked = self.choose(answers=[str(self.root)])
        self.assertEqual(folder, self.root)
        self.assertEqual(len(asked), 1)
        self.assertTrue(any(str(gone) in line for line in self.said))
        self.assertEqual(self.saved_folder(), str(self.root))

    def test_choose_enter_skips(self):
        folder, asked = self.choose(answers=[""])
        self.assertIsNone(folder)
        self.assertEqual(len(asked), 1)
        self.assertFalse(self.saved.exists())

    def test_choose_reasks_on_bad_input(self):
        folder, asked = self.choose(answers=[str(self.tmp / "nope"), str(self.root) + " "])
        self.assertEqual(folder, self.root)
        self.assertEqual(len(asked), 2)
        self.assertTrue(any("Not a folder" in line for line in self.said))

    def test_choose_no_terminal(self):
        folder, _ = self.choose(answers=None)
        self.assertIsNone(folder)
        self.assertFalse(self.saved.exists())

    def test_choose_end_of_input_skips(self):
        def ask(prompt):
            raise EOFError
        self.assertIsNone(choose_folder(None, self.link, self.saved, ask, self.said.append, port=8770))


class PickFolderTest(unittest.TestCase):
    def runner(self, returncode, stdout):
        calls = []

        def run(cmd, **kwargs):
            calls.append(cmd)
            return mock.Mock(returncode=returncode, stdout=stdout)
        return run, calls

    def test_mac_uses_the_finder_window(self):
        run, calls = self.runner(0, "/Users/x/My Folder/\n")
        self.assertEqual(pick_folder(Path("/Users/x"), run=run, platform="darwin"), Path("/Users/x/My Folder"))
        self.assertEqual(calls[0][0], "osascript")
        self.assertIn('POSIX file "/Users/x"', " ".join(calls[0]))

    def test_cancel_returns_none(self):
        run, _ = self.runner(1, "")
        self.assertIsNone(pick_folder(None, run=run, platform="darwin"))

    def test_windows_uses_powershell(self):
        run, calls = self.runner(0, "C:\\Pics\r\n")
        self.assertEqual(pick_folder(None, run=run, platform="win32"), Path("C:\\Pics"))
        self.assertEqual(calls[0][0], "powershell")

    def test_quotes_in_start_folder_are_escaped(self):
        run, calls = self.runner(1, "")
        pick_folder(Path('/Users/x/a"b'), run=run, platform="darwin")
        self.assertIn('POSIX file "/Users/x/a\\"b"', " ".join(calls[0]))


class CanAskTest(unittest.TestCase):
    def stdin(self, tty):
        fake = mock.Mock()
        fake.isatty.return_value = tty
        fake.fileno.return_value = 0
        return fake

    def test_not_a_terminal(self):
        self.assertFalse(can_ask(self.stdin(False)))

    @unittest.skipIf(media_folder.os.name == "nt", "job control is POSIX only")
    def test_background_job_does_not_ask(self):
        with mock.patch.object(media_folder.os, "getpgrp", return_value=100), \
                mock.patch.object(media_folder.os, "tcgetpgrp", return_value=200):
            self.assertFalse(can_ask(self.stdin(True)))

    @unittest.skipIf(media_folder.os.name == "nt", "job control is POSIX only")
    def test_foreground_asks(self):
        with mock.patch.object(media_folder.os, "getpgrp", return_value=100), \
                mock.patch.object(media_folder.os, "tcgetpgrp", return_value=100):
            self.assertTrue(can_ask(self.stdin(True)))


class ServeMediaTest(TempDirTest):
    def setUp(self):
        super().setUp()
        import serve
        self.serve = serve
        self.site = self.tmp / "site"
        touch(self.site / "index.html", b"<!doctype html>")
        touch(self.tmp / "secret.txt", b"secret")
        touch(self.root / "deep" / "w.jpg", b"work bytes")
        for name in ("media", "picker"):
            self.addCleanup(setattr, serve.Handler, name, getattr(serve.Handler, name))
        serve.Handler.media = MediaIndex(self.root)
        self.saved = self.tmp / "private" / "serve_media.json"
        patch = mock.patch.object(serve, "MEDIA_CHOICE", self.saved)
        patch.start()
        self.addCleanup(patch.stop)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), partial(serve.Handler, directory=str(self.site)))
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def get(self, path):
        port = self.server.server_address[1]
        conn = http.client.HTTPConnection("127.0.0.1", port)
        self.addCleanup(conn.close)
        conn.request("GET", path, headers={"Host": f"127.0.0.1:{port}"})
        res = conn.getresponse()
        return res.status, res.read()

    def choose(self, origin=None):
        port = self.server.server_address[1]
        conn = http.client.HTTPConnection("127.0.0.1", port)
        self.addCleanup(conn.close)
        headers = {"Host": f"127.0.0.1:{port}", "Content-Type": "application/json", "Content-Length": "2"}
        if origin:
            headers["Origin"] = origin
        conn.request("POST", "/api/media/choose", body=b"{}", headers=headers)
        res = conn.getresponse()
        body = res.read()
        return res.status, json.loads(body) if res.status == 200 else body

    def test_choose_switches_folder_and_remembers_it(self):
        other = self.tmp / "other"
        touch(other / "n.jpg", b"new")
        self.serve.Handler.picker = lambda start: other
        self.assertEqual(self.choose(), (200, {"name": "other"}))
        self.assertEqual(self.get("/media/n.jpg"), (200, b"new"))
        self.assertEqual(self.get("/media/w.jpg")[0], 404)
        port = str(self.server.server_address[1])
        self.assertEqual(json.loads(self.saved.read_text()), {port: str(other)})

    def test_choose_cancelled_keeps_folder(self):
        self.serve.Handler.picker = lambda start: None
        self.assertEqual(self.choose(), (200, {"cancelled": True}))
        self.assertEqual(self.get("/media/w.jpg"), (200, b"work bytes"))
        self.assertFalse(self.saved.exists())

    def test_choose_refuses_other_sites(self):
        self.serve.Handler.picker = lambda start: self.tmp
        self.assertEqual(self.choose(origin="http://evil.example")[0], 403)

    def test_choose_refuses_other_devices(self):
        self.serve.Handler.picker = lambda start: self.tmp
        with mock.patch.object(self.serve, "LOOPBACK", "10.9.9.9"):
            self.assertEqual(self.choose()[0], 403)

    def test_media_found_by_name(self):
        self.assertEqual(self.get("/media/w.jpg"), (200, b"work bytes"))

    def test_media_range_request(self):
        port = self.server.server_address[1]
        conn = http.client.HTTPConnection("127.0.0.1", port)
        self.addCleanup(conn.close)
        conn.request("GET", "/media/w.jpg", headers={"Host": f"127.0.0.1:{port}", "Range": "bytes=2-5"})
        res = conn.getresponse()
        self.assertEqual((res.status, res.read()), (206, b"rk b"))

    def test_media_missing_is_404(self):
        self.assertEqual(self.get("/media/none.jpg")[0], 404)

    def test_media_traversal_is_404(self):
        self.assertEqual(self.get("/media/%2e%2e/%2e%2e/secret.txt")[0], 404)
        self.assertEqual(self.get("/media/..%2f..%2fsecret.txt")[0], 404)

    def test_api_media_local(self):
        self.assertEqual(json.loads(self.get("/api/media")[1]),
                         {"local": True, "files": ["w.jpg"], "name": "images", "h": False, "a": False, "pick": True})

    def test_api_media_marks_h_folder(self):
        touch(self.root / "__H.txt", b"")
        body = json.loads(self.get("/api/media")[1])
        self.assertTrue(body["h"])
        self.assertEqual(body["files"], ["__H.txt", "w.jpg"])

    def test_api_media_marks_activity_folder(self):
        touch(self.root / "___A.txt", b"")
        body = json.loads(self.get("/api/media")[1])
        self.assertEqual((body["a"], body["h"]), (True, False))

    def test_api_31days(self):
        days = self.tmp / "31days"
        with mock.patch.object(self.serve, "DAYS31", days):
            self.assertEqual(json.loads(self.get("/api/31days")[1]), {"scanned": "", "posts": []})
            touch(days / "posts.json", b'{"scanned": "x", "posts": [{"id": "1"}]}')
            touch(days / "thumbs" / "HYb3w-K_u.jpg", b"preview")
            self.assertEqual(json.loads(self.get("/api/31days")[1])["posts"], [{"id": "1"}])
            self.assertEqual(self.get("/api/31days/thumbs/HYb3w-K_u.jpg"), (200, b"preview"))
            self.assertEqual(self.get("/api/31days/thumbs/..%2Fposts.json")[0], 404)
            self.assertEqual(self.get("/api/31days/thumbs/posts.json")[0], 404)

    def test_api_31days_reddit(self):
        days, folder = self.tmp / "31days", self.tmp / "31Days"
        url = "https://www.reddit.com/r/Malfoid/comments/1/gift/"
        touch(days / "reddit.json", json.dumps({"posts": [{"u": "Niilack", "title": "Gift", "url": url}]}).encode())
        for name in ("Gift 10.png", "Gift 02.png", "Gift 01.png", "Other 01.png", "Gift notes.txt"):
            touch(folder / "u:Niilack" / name, b"panel " + name.encode())
        touch(self.tmp / "secret.png", b"secret")
        with mock.patch.object(self.serve, "DAYS31", days), mock.patch.object(self.serve, "DAYS31_FOLDER", folder):
            reddit = json.loads(self.get("/api/31days")[1])["reddit"]
            self.assertEqual(reddit, [{"u": "Niilack", "title": "Gift", "url": url,
                                       "files": ["u:Niilack/Gift 01.png", "u:Niilack/Gift 02.png", "u:Niilack/Gift 10.png"]}])
            self.assertEqual(self.get("/api/31days/files/u%3ANiilack/Gift%2001.png"), (200, b"panel Gift 01.png"))
            self.assertEqual(self.get("/api/31days/files/u%3ANiilack/Gift%20notes.txt")[0], 404)
            self.assertEqual(self.get("/api/31days/files/..%2Fsecret.png")[0], 404)
            self.assertEqual(self.get("/api/31days/files/u%3ANiilack/..%2F..%2Fsecret.png")[0], 404)

    def test_api_settings_ratings(self):
        with mock.patch.object(self.serve, "settings", return_value={"ratings": {"e": "Explicit"}, "h_src": "x"}):
            self.assertEqual(json.loads(self.get("/api/settings")[1]), {"ratings": {"e": "Explicit"}})
        self.assertEqual(self.get("/api/second")[0], 404)

    def test_no_folder_means_online_copy(self):
        self.serve.Handler.media = None
        self.assertEqual(json.loads(self.get("/api/media")[1]), {"local": False, "pick": True})
        self.assertEqual(self.get("/media/w.jpg")[0], 404)


if __name__ == "__main__":
    unittest.main()
