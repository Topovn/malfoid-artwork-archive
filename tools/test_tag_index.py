"""Tests for the Gallery's Tags menu (tools/tag_index.py)."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import tag_index  # noqa: E402


def works(n, prefix="w"):
    return [{"f": f"{prefix}{i}.jpg"} for i in range(n)]


class TagIndexTest(unittest.TestCase):
    def test_work_tags_join_wd_from_cutoff_and_danbooru(self):
        tags = tag_index.work_tags({"apple": 0.5, "coat": 0.49}, "robe apple")
        self.assertEqual(tags, {"apple", "robe"})

    def test_lists_tags_on_enough_works_and_numbers_each_work(self):
        items = works(100)
        wd = {it["f"]: {"long_hair": 0.9} for it in items}  # on every work: too common
        for it in items[:50]:
            wd[it["f"]]["apple"] = 0.7
        for it in items[:49]:
            wd[it["f"]]["owl"] = 0.7  # one work short
        menu, ids = tag_index.build(items, wd, {})
        self.assertEqual(menu["list"], [["apple", "objects", 50]])
        self.assertEqual(menu["omitted"], ["long hair"])
        self.assertEqual(ids["w0.jpg"], [0])
        self.assertNotIn("w60.jpg", ids)

    def test_omitted_and_kept_tags(self):
        items = works(60)
        wd = {it["f"]: {"1girl": 0.99, "necktie": 0.99, "slytherin": 0.99} for it in items}
        menu, _ = tag_index.build(items, wd, {})
        self.assertEqual([t for t, *_ in menu["list"]], ["1girl", "necktie"])
        self.assertEqual(menu["omitted"], ["slytherin"])

    def test_dropped_tags_are_neither_listed_nor_noted(self):
        items = works(100)
        wd = {it["f"]: {"twitter_username": 0.9, "hair_ornament": 0.9} for it in items[:50]}
        wd.update({it["f"]: {"smile": 0.9} for it in items[50:]})
        menu, _ = tag_index.build(items, wd, {})
        self.assertEqual([t for t, *_ in menu["list"]], ["hair_ornament", "smile"])
        self.assertNotIn("twitter username", menu["omitted"])

    def test_danbooru_tags_count_without_wd(self):
        items = works(120)
        booru = {it["f"]: {"tags": "apple"} for it in items[:50]}
        wd = {it["f"]: {"smile": 0.9} for it in items[50:]}
        menu, ids = tag_index.build(items, wd, booru)
        self.assertEqual({t for t, *_ in menu["list"]}, {"apple", "smile"})

    def test_scores_follow_each_works_tag_numbers(self):
        items = works(100)
        wd = {it["f"]: {"apple": 0.912, "smile": 0.6} for it in items[:50]}
        booru = {it["f"]: {"tags": "owl"} for it in items[50:]}
        menu, ids = tag_index.build(items, wd, booru)
        names = [t for t, *_ in menu["list"]]
        scores = tag_index.scores(menu, ids, wd)
        self.assertEqual(dict(zip([names[i] for i in ids["w0.jpg"]], scores["w0.jpg"])), {"apple": 0.91, "smile": 0.6})
        self.assertNotIn("w60.jpg", scores)  # Danbooru only: WD never tagged it

    def test_groups(self):
        self.assertEqual(tag_index.group_of("multiple_girls"), "people")
        self.assertEqual(tag_index.group_of("white_background"), "style")
        self.assertEqual(tag_index.group_of("green_eyes"), "body")
        self.assertEqual(tag_index.group_of("holding_wand"), "pose")
        self.assertEqual(tag_index.group_of("zzz"), "other")


if __name__ == "__main__":
    unittest.main()
