"""python3 .github/registry/test_home.py"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import home  # noqa: E402

PAGE = '''    <h2>Tools</h2>
    <div class="links" data-section="tools">
      <a href="/tokyo/">
        <div class="ico">T</div>
        <div><b>By hand</b>
        <span>Stays.</span></div>
      </a>
      <a href="https://old.example" data-app="b">
        <div class="ico">?</div>
        <div><b>Old words</b>
        <span>Old.</span></div>
      </a>
      <a href="https://gone.example" data-app="gone">
        <div class="ico">x</div>
        <div><b>Gone</b>
        <span>No longer listed.</span></div>
      </a>
      <a href="https://a.example" data-app="a">
        <div class="ico">A</div>
        <div><b>A</b>
        <span>First in the registry, second on the page.</span></div>
      </a>
    </div>

    <h2>Ops</h2>
    <div class="links" data-section="ops">
      <a href="https://m.example" data-app="moved">
        <div class="ico">M</div>
        <div><b>Moved</b>
        <span>Was here.</span></div>
      </a>
    </div>
'''


def app(slug, section="tools", **more):
    return {"slug": slug, "section": section, "name": slug.upper(), "url": f"https://{slug}.example", "icon": "*",
            "blurb": f"About {slug}.", "nofollow": False, "dot": None, **more}


class Generate(unittest.TestCase):
    def test_rewrites_removes_adds_moves_and_leaves_the_rest(self):
        apps = [app("a"), app("b", blurb="Tom & <Jerry>", nofollow=True, dot="b-watch"), app("new"), app("moved")]
        out = home.generate(PAGE, apps)
        self.assertIn('<a href="/tokyo/">', out)                                   # hand-written: untouched
        self.assertNotIn("Gone", out)                                              # no longer in the registry
        self.assertIn('<a href="https://b.example" data-app="b" rel="nofollow" data-dot="b-watch">', out)
        self.assertIn("<span>Tom &amp; &lt;Jerry&gt;</span>", out)                 # words are text, never markup
        tools, ops = out.split("<h2>Ops</h2>")
        order = [tools.index(f'data-app="{s}"') for s in ("b", "a", "new", "moved")]
        self.assertEqual(order, sorted(order))                                     # page order kept; new ones at the end
        self.assertNotIn("data-app", ops)                                          # moved out of Ops
        self.assertEqual(out.count('data-app="moved"'), 1)
        self.assertEqual(home.generate(out, apps), out)                            # and it settles

    def test_a_section_the_page_lacks_is_an_error(self):
        with self.assertRaises(SystemExit):
            home.generate(PAGE, [app("z", section="daily")])

    def test_public_view_keeps_only_the_listed_apps(self):
        apps = [app("a"), app("b"), app("c")]
        self.assertEqual([a["slug"] for a in home.public_view(apps, ["c", "a"])], ["a", "c"])
        with self.assertRaises(SystemExit):                                        # a typo in public.txt
            home.public_view(apps, ["a", "nope"])

    def test_catalogue_marks_what_is_public(self):
        cat = home.catalogue([app("a"), app("b")], ["b"])
        self.assertEqual([(a["slug"], a["public"]) for a in cat["apps"]], [("a", False), ("b", True)])
        self.assertNotIn("dot", cat["apps"][0])

    def test_the_real_pages_are_as_generated(self):
        root = Path(__file__).resolve().parents[2]
        view = home.registry_view()
        public = home.public_view(view, home.public_slugs())
        for name, apps in (("me/index.html", view), ("index.html", public)):
            page = (root / name).read_text(encoding="utf-8")
            self.assertEqual(home.generate(page, apps), page, name)
            self.assertEqual(page.count("data-app="), len(apps), name)
        page = (root / "me/index.html").read_text(encoding="utf-8")
        for a in view:                                                             # a dot only where the registry allows
            self.assertEqual(f'data-dot="{a["dot"]}"' in page, bool(a["dot"]), a["slug"])
        front = (root / "index.html").read_text(encoding="utf-8")
        for a in view:                                                             # nothing private on the front page
            self.assertEqual(f'data-app="{a["slug"]}"' in front, a in public, a["slug"])
        self.assertNotIn("gate.js", front)                                         # the front page is public

if __name__ == "__main__":
    unittest.main()
