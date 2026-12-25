"""Danbooru artist tags: an artist links to a tag only when its artist page names their X account.

Run: python3 tools/test_booru_artists.py
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_malfoid_gallery as build  # noqa: E402

PAGES = {
    "new_name": {"handles": ["old_handle", "alt_account", "nickname"], "x": ["old_handle", "alt_account"]},
    "other_artist": {"handles": ["other_artist"], "x": ["other_artist"]},
}


class BooruArtists(unittest.TestCase):
    def setUp(self):
        # The owner's manual links in data/aliases.json, replaced so the tests don't depend on the real file.
        patcher = mock.patch.object(build, "aliases", return_value={})
        self.aliases = patcher.start()
        self.addCleanup(patcher.stop)

    def test_most_common_named_tag_wins(self):
        items = [{"a": "Old_Handle", "f": f"Old_Handle-1-0{i}.jpg"} for i in range(1, 4)]
        danbooru = {
            "Old_Handle-1-01.jpg": {"post": 1, "artists": "new_name"},
            "Old_Handle-1-02.jpg": {"post": 2, "artists": "new_name banned_artist"},
            "Old_Handle-1-03.jpg": {},
        }
        self.assertEqual(build.booru_artists(items, danbooru, PAGES), {"old_handle": "new_name"})

    def test_tag_whose_page_does_not_name_the_account_is_skipped(self):
        # A commissioner or animator posting another artist's work.
        items = [{"a": "Commissioner", "f": "Commissioner-1-01.jpg"}]
        danbooru = {"Commissioner-1-01.jpg": {"post": 1, "artists": "other_artist"}}
        self.assertEqual(build.booru_artists(items, danbooru, PAGES), {})

    def test_saved_handle_counts_after_a_rename(self):
        items = [{"a": "Renamed", "o": "alt_account", "f": "alt_account-1-01.jpg"}]
        danbooru = {"alt_account-1-01.jpg": {"post": 1, "artists": "new_name"}}
        self.assertEqual(build.booru_artists(items, danbooru, PAGES), {"renamed": "new_name"})

    def test_tag_without_artist_page_is_skipped(self):
        items = [{"a": "anon", "f": "anon-1-01.jpg"}]
        self.assertEqual(build.booru_artists(items, {"anon-1-01.jpg": {"post": 1, "artists": "no_page"}}, PAGES), {})

    def test_second_account_without_matched_posts_gets_its_artists_tag(self):
        items = [{"a": "Alt_Account", "f": "Alt_Account-1-01.jpg"}]
        self.assertEqual(build.booru_artists(items, {}, PAGES), {"alt_account": "new_name"})

    def test_other_name_alone_does_not_link(self):
        items = [{"a": "Nickname", "f": "Nickname-1-01.jpg"}]
        self.assertEqual(build.booru_artists(items, {}, PAGES), {})

    def test_matched_posts_win_over_another_page_linking_the_account(self):
        pages = {**PAGES, "zz_circle": {"handles": ["old_handle"], "x": ["old_handle"]}}
        items = [{"a": "Old_Handle", "f": "Old_Handle-1-01.jpg"}]
        danbooru = {"Old_Handle-1-01.jpg": {"post": 1, "artists": "new_name"},
                    "x-1-01.jpg": {"post": 2, "artists": "zz_circle"}, "x-2-01.jpg": {"post": 3, "artists": "zz_circle"}}
        self.assertEqual(build.booru_artists(items, danbooru, pages), {"old_handle": "new_name"})

    def test_page_with_most_posts_wins_when_several_link_the_account(self):
        pages = {**PAGES, "zz_circle": {"handles": ["alt_account"], "x": ["alt_account"]}}
        items = [{"a": "alt_account", "f": "alt_account-1-01.jpg"}]
        danbooru = {"old_handle-1-01.jpg": {"post": 1, "artists": "new_name"}}
        self.assertEqual(build.booru_artists(items, danbooru, pages), {"alt_account": "new_name"})

    def test_manual_link_covers_an_artist_without_matched_posts(self):
        self.aliases.return_value = {"danbooru": {"Unmatched": "their_tag"}}
        items = [{"a": "Unmatched", "f": "Unmatched-1-01.jpg"}]
        self.assertEqual(build.booru_artists(items, {}, PAGES), {"unmatched": "their_tag"})


if __name__ == "__main__":
    unittest.main()
