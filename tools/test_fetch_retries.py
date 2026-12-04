"""A dropped connection is retried, not fatal. Run: python3 -m unittest discover -s tools -p 'test_*.py'"""

import http.client
import io
import json
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_likes  # noqa: E402


class Reply(io.BytesIO):
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class RetryTest(unittest.TestCase):
    def test_dropped_connection_is_retried(self):
        replies = [http.client.RemoteDisconnected("Remote end closed connection without response"),
                   Reply(json.dumps({"favorite_count": 7}).encode())]

        def urlopen(*args, **kwargs):
            r = replies.pop(0)
            if isinstance(r, Exception):
                raise r
            return r

        with mock.patch("urllib.request.urlopen", urlopen), mock.patch("time.sleep"), mock.patch.object(fetch_likes, "pace"):
            self.assertEqual(fetch_likes.get_json("https://example.invalid/"), (200, {"favorite_count": 7}))


if __name__ == "__main__":
    unittest.main()
