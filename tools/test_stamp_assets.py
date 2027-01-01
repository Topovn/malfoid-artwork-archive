"""The site's JS and CSS links: one version everywhere, and every file linked."""

import re
import tempfile
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stamp_assets as sa  # noqa: E402


class SiteLinksTest(unittest.TestCase):
    def test_every_link_carries_the_same_version(self):
        self.assertEqual(len(sa.versions(sa.DOCS)), 1)
        for page in sa.pages(sa.DOCS):
            bare = re.findall(r'(?:from|import\(?) ?"\./[\w-]+\.js"|"(?:js|css)/[\w-]+\.(?:js|css)"', page.read_text(encoding="utf-8"))
            self.assertEqual(bare, [], page.name)

    def test_the_page_links_every_file(self):
        html = (sa.DOCS / "index.html").read_text(encoding="utf-8")
        files = [f"js/{p.name}" for p in (sa.DOCS / "js").glob("*.js") if p.name not in ("museum-scene.js", "heatmap-owner.js")]
        files += [f"css/{p.name}" for p in (sa.DOCS / "css").glob("*.css")]
        for f in files:
            self.assertEqual(html.count(f'"{f}?v='), 1, f)


class StampTest(unittest.TestCase):
    def test_a_day_counts_up_and_a_new_day_starts_over(self):
        self.assertEqual(sa.next_version({"20261231-09"}, "20261231"), "20261231-10")
        self.assertEqual(sa.next_version({"20261231-09"}, "20270101"), "20270101-01")

    def test_stamps_links_and_lists_a_new_module(self):
        with tempfile.TemporaryDirectory() as tmp:
            docs = Path(tmp)
            (docs / "js").mkdir()
            (docs / "js/main.js").write_text('import { a } from "./new.js?v=20261231-01";\n')
            (docs / "js/new.js").write_text('import * as T from "../vendor/three.js?v=20261226-02";\n')
            (docs / "index.html").write_text(
                '  <link rel="stylesheet" href="css/base.css?v=20261231-01">\n'
                '  <link rel="modulepreload" href="js/old.js?v=20261231-01">\n'
                '  <script type="module" src="js/main.js?v=20261231-01"></script>\n')
            sa.stamp(docs, "20270101-01")
            self.assertEqual((docs / "js/main.js").read_text(), 'import { a } from "./new.js?v=20270101-01";\n')
            self.assertIn("three.js?v=20261226-02", (docs / "js/new.js").read_text())
            self.assertEqual((docs / "index.html").read_text(),
                '  <link rel="stylesheet" href="css/base.css?v=20270101-01">\n'
                '  <link rel="modulepreload" href="js/new.js?v=20270101-01">\n'
                '  <script type="module" src="js/main.js?v=20270101-01"></script>\n')


if __name__ == "__main__":
    unittest.main()
