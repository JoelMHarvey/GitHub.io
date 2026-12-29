#!/usr/bin/env python3
"""Write the app entries on the home pages from the app registry.

  python3 .github/registry/home.py <page> [--public] [--check]
  python3 .github/registry/home.py --catalogue <file> [--check]

The registry (registry/apps.yaml in JoelMHarvey/fleet, copied into
.github/registry/fleet/) says which apps exist, in which section, and with
what icon, name, address and words. Two pages are written from it:

- me/index.html, the private area: every app with a `home` block.
- index.html, the public front page, with --public: only the apps listed in
  .github/registry/public.txt.

This rewrites every entry in the page that carries data-app="<slug>", takes
out one whose app is not listed for that page, and adds a new app at the end
of its section. It touches nothing else: the links with no data-app (pages of
this site, Shin's pages) are hand-written and stay where they are, and so
does the order.

--catalogue writes me/catalogue.json: every app with a `home` block and
whether public.txt shows it. The show-or-hide switches in the private area
(the showcase service in JoelMHarvey/projects, infra/apps/showcase) read it.

With --check nothing is written, and the exit code is 1 when the file is not
what would be written.
"""
import html
import importlib.util
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SECTION = re.compile(r'(<div class="links" data-section="([a-z]+)">\n)(.*?)(    </div>)', re.S)
ENTRY = re.compile(r'      <a [^>]*data-app="([^"]+)"[^>]*>.*?</a>\n', re.S)


def registry_view():
    spec = importlib.util.spec_from_file_location("registry", HERE / "fleet" / "scripts" / "registry.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.view_home(module.load())


def public_slugs(path=HERE / "public.txt"):
    lines = (l.split("#", 1)[0].strip() for l in path.read_text(encoding="utf-8").splitlines())
    return [l for l in lines if l]


def public_view(apps, slugs):
    known = {a["slug"] for a in apps}
    unknown = [s for s in slugs if s not in known]
    if unknown:
        raise SystemExit(f"public.txt names apps with no home block in the registry: {', '.join(unknown)}")
    return [a for a in apps if a["slug"] in set(slugs)]


def catalogue(apps, slugs):
    shown = set(slugs)
    keys = ("slug", "section", "name", "url", "icon", "blurb", "nofollow")
    return {"apps": [{**{k: a[k] for k in keys}, "public": a["slug"] in shown} for a in apps]}


def entry(app):
    text = lambda v: html.escape(str(v), quote=False)
    attrs = f'href="{html.escape(app["url"], quote=True)}" data-app="{html.escape(app["slug"], quote=True)}"'
    if app.get("nofollow"):
        attrs += ' rel="nofollow"'
    if app.get("dot"):
        attrs += f' data-dot="{html.escape(app["dot"], quote=True)}"'
    return (f'      <a {attrs}>\n'
            f'        <div class="ico">{text(app["icon"])}</div>\n'
            f'        <div><b>{text(app["name"])}</b>\n'
            f'        <span>{text(app["blurb"])}</span></div>\n'
            f'      </a>\n')


def generate(page, apps):
    by_slug = {a["slug"]: a for a in apps}
    on_page = {m.group(2) for m in SECTION.finditer(page)}
    missing = sorted({a["section"] for a in apps} - on_page)
    if missing:
        raise SystemExit(f"the page has no <div class=\"links\" data-section=\"...\"> for: {', '.join(missing)}")
    # First, which entries stay where they are: listed, and in the section
    # the registry gives. The first one found wins if a slug appears twice.
    kept = set()
    for m in SECTION.finditer(page):
        for e in ENTRY.finditer(m.group(3)):
            app = by_slug.get(e.group(1))
            if app and app["section"] == m.group(2):
                kept.add(app["slug"])
    new = [a for a in apps if a["slug"] not in kept]
    written = set()

    def section(match):
        head, name, body, tail = match.groups()

        def rewrite(m):
            app = by_slug.get(m.group(1))
            if app is None or app["section"] != name or app["slug"] in written:
                return ""
            written.add(app["slug"])
            return entry(app)

        return head + ENTRY.sub(rewrite, body) + "".join(entry(a) for a in new if a["section"] == name) + tail

    return SECTION.sub(section, page)


def write_or_check(path, want, check):
    have = path.read_text(encoding="utf-8") if path.exists() else None
    if check:
        if want != have:
            print(f"{path} is not what the registry generates. Run .github/registry/generate.sh.")
            sys.exit(1)
        return print(f"{path}: as generated")
    path.write_text(want, encoding="utf-8")
    print(f"wrote {path}")


def main(argv):
    if not argv:
        sys.exit(__doc__)
    check = "--check" in argv
    args = [a for a in argv if a != "--check"]
    apps = registry_view()
    if args[0] == "--catalogue":
        want = json.dumps(catalogue(apps, public_slugs()), ensure_ascii=False, indent=1) + "\n"
        return write_or_check(Path(args[1]), want, check)
    path = Path(args[0])
    if "--public" in args:
        apps = public_view(apps, public_slugs())
    write_or_check(path, generate(path.read_text(encoding="utf-8"), apps), check)


if __name__ == "__main__":
    main(sys.argv[1:])
