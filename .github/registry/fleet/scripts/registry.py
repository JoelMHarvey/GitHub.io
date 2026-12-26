#!/usr/bin/env python3
"""The app registry's validator and drift check (registry/apps.yaml).

  python3 scripts/registry.py validate
      Check the registry itself: fields, allowed values, unique keys, that
      every `status` and `kb` it names exists here, and that apps.json is
      in step. This is what the fleet repo's own CI runs.

  python3 scripts/registry.py build
      Rewrite registry/apps.json from apps.yaml (the copy other tools read
      without needing a YAML parser).

  python3 scripts/registry.py view <consumer>
      Print what the registry says a consumer's list should hold, as JSON.

  python3 scripts/registry.py check <consumer> <dump.json> [--strict]
      Compare a consumer's own list (dumped to JSON, see registry/README.md)
      with the registry. Exit 1 on any difference that is not already in
      registry/known-drift.json. --strict fails on the known ones too.

  python3 scripts/registry.py learn <consumer> <dump.json>
      Record every difference found now as known (awaiting a ruling).

  python3 scripts/registry.py emit <consumer|router> <file> [--check]
      Write a consumer's generated copy: a .js file gets `export const APPS`,
      a .json file gets the view. With --check, write nothing and exit 1 if
      the file is not what would be written (someone edited it by hand, or
      the registry moved on).

  `emit home <file>` writes the home page's list: every app with a `home`
  block, in registry order, with its section, icon and words.

  `emit deploys <file>` writes Mission Control's Deploys list: a row per
  thing that is deployed (an app's `deploy` block), and the servers.

Consumers: watch, private-watch, mission-control, console.
Needs PyYAML (pip install pyyaml) for everything except `check` and `view`,
which read apps.json when PyYAML is missing.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
YAML = ROOT / "registry" / "apps.yaml"
JSON = ROOT / "registry" / "apps.json"
KNOWN = ROOT / "registry" / "known-drift.json"

GROUPS = {"family", "venture", "personal", "platform"}
TIERS = {"A", "B", "C", "D", None}
STATES = {"live", "offline", "paused", "parked"}
SERVERS = {"apps-01", "lk-01", "cloudflare", "github-pages", "mac", "render"}
VISIBILITY = {"public", "invite", "private"}
DEPTHS = {"database", "app", "gate", "feed"}
CONSUMERS = ("watch", "private-watch", "mission-control", "console")
BLOCKS = {"watch": "watch", "private-watch": "private_watch",
          "mission-control": "mission_control", "console": "console"}
FIELDS = {
    "slug", "name", "url", "site", "group", "tier", "state", "server", "repo", "path",
    "visibility", "health", "deep_health", "support_api", "status", "kb", "owner_door",
    "heartbeats", "watch", "private_watch", "mission_control", "console", "home", "deploy",
}
REQUIRED = ("slug", "name", "url", "group", "tier", "state", "server", "visibility")
BLOCK_KEYS = {
    "watch": {"id", "name", "health", "db", "jobs"},
    "private_watch": {"id", "name", "health", "depth", "key", "fresh", "expect"},
    "mission_control": {"slug", "name", "url", "repo", "repo_path", "health"},
    "console": {"slug", "name", "url", "repo", "family"},
    "home": {"section", "icon", "blurb", "name", "url"},
}
DEPLOY_KEYS = {"name", "route", "mode", "label", "path", "branch"}
DEPLOY_ROUTES = {"merge", "hand", "files", "wrangler", "none"}
DEPLOY_MODES = {"auto", "button"}
SERVER_KEYS = {"name", "role", "runs", "address"}
SERVER_ROLES = {"active", "standby"}
VARIABLE = re.compile(r"^[A-Z][A-Z0-9_]*$")
HOME_SECTIONS = ("ventures", "family", "research", "shin", "daily", "tools", "ops")
SLUG = re.compile(r"^[a-z0-9][a-z0-9.-]*$")
# Things that must never be written here (kb/MAINTAINING.md): addresses and secrets.
FORBIDDEN = re.compile(r"\b\d{1,3}(\.\d{1,3}){3}\b|(sk|pk|rk)_(live|test)_|ghp_|gho_|-----BEGIN")


def document():
    """The whole registry, from apps.yaml when PyYAML is here, else apps.json."""
    try:
        import yaml
    except ImportError:
        yaml = None
    if yaml is None or not YAML.exists():   # a vendored copy carries apps.json only
        if not JSON.exists():
            sys.exit("registry/apps.json is missing, and apps.yaml cannot be read without PyYAML.")
        return json.loads(JSON.read_text(encoding="utf-8"))
    return yaml.safe_load(YAML.read_text(encoding="utf-8"))


def load():
    """The registry's apps."""
    return document()["apps"]


def servers():
    """The registry's servers: [{name, role, runs, address}]."""
    return document().get("servers") or []


def built():
    """apps.json, as `build` writes it."""
    doc = document()
    return json.dumps({"servers": doc.get("servers") or [], "apps": doc["apps"]}, ensure_ascii=False, indent=1) + "\n"


def block(app, key):
    """A consumer block as a dict, or None when the app is not listed there."""
    v = app.get(key)
    if v is None or v is False:
        return None
    return {} if v is True else v


def absolute(app, path):
    if not path:
        return ""
    if path.startswith("http://") or path.startswith("https://"):
        return path
    return app["url"].rstrip("/") + path


# ---------- what each consumer's list should hold ----------

def view_watch(apps):
    out = []
    for a in apps:
        w = block(a, "watch")
        if w is None:
            continue
        health = w.get("health") or a.get("health") or a.get("deep_health")
        row = {"id": w.get("id", a["slug"]), "name": w.get("name", a["name"]),
               "site": a.get("site", a["url"]), "health": absolute(a, health)}
        db = w.get("db") or a.get("deep_health")
        if db and db != health:
            row["db"] = absolute(a, db)
        if w.get("jobs"):
            j = w["jobs"]
            row["jobs"] = {"url": absolute(a, j["path"]), "token": j["token"], "parse": j["parse"]}
        out.append(row)
    return out


def view_private_watch(apps):
    out = []
    for a in apps:
        p = block(a, "private_watch")
        if p is None:
            continue
        key = bool(p.get("key"))
        health = p.get("health") or a.get("deep_health") or a.get("health")
        row = {"id": p.get("id", a["slug"]),
               "name": p.get("name", a["name"] + (" (offline)" if key else "")),
               "depth": p.get("depth", "database" if a.get("deep_health") else "app"),
               "health": absolute(a, health)}
        if key:
            row["key"] = True
        for extra in ("fresh", "expect"):
            if extra in p:
                row[extra] = p[extra]
        out.append(row)
    return out


def view_mission_control(apps):
    out = []
    for a in apps:
        m = block(a, "mission_control")
        if m is None:
            continue
        out.append({"slug": m.get("slug", a["slug"]), "name": m.get("name", a["name"]),
                    "url": m.get("url", a["url"]), "repo": m.get("repo", a.get("repo", "")),
                    "repo_path": m.get("repo_path", a.get("path", "")),
                    "health_path": m.get("health", a.get("deep_health") or a.get("health") or "")})
    return out


def view_console(apps):
    out = []
    for a in apps:
        c = block(a, "console")
        if c is None:
            continue
        w, m = block(a, "watch"), block(a, "mission_control")
        out.append({"slug": c.get("slug", a["slug"]), "name": c.get("name", a["name"]),
                    "url": c.get("url", a["url"]), "repo": c.get("repo", a.get("repo", "")),
                    "watch_id": None if w is None else w.get("id", a["slug"]),
                    "ops_slug": None if m is None else m.get("slug", a["slug"]),
                    "support_api": bool(a.get("support_api")),
                    "family": c.get("family", True)})
    return out


def view_router(apps):
    """Every app, with what the console's alert router needs to place an
    alert: its tier (how loud), its server (what to merge it with), and the
    name each list knows it by, so a signal from any of them finds its app.
    Written only (`emit router <file>`); there is no list to check it against."""
    out = []
    for a in apps:
        ids = {}
        for consumer, key, field in (("watch", "watch", "id"), ("private-watch", "private_watch", "id"),
                                     ("mission-control", "mission_control", "slug"), ("console", "console", "slug")):
            b = block(a, key)
            if b is not None:
                ids[consumer] = b.get(field, a["slug"])
        out.append({"slug": a["slug"], "name": a["name"], "tier": a.get("tier"),
                    "server": a.get("server"), "state": a.get("state"), "ids": ids})
    return out


def view_home(apps):
    """What joelmharvey.com lists: every app with a `home` block, in the
    registry's order. `dot` names the app's entry in the public Watch's feed
    when it may carry a status dot: a public app, live, that the Watch
    checks. Everything else gets none. `nofollow` is every app that is not
    public."""
    out = []
    for a in apps:
        h = block(a, "home")
        if h is None:
            continue
        w = block(a, "watch")
        dot = w.get("id", a["slug"]) if (w is not None and a.get("visibility") == "public"
                                         and a.get("state") == "live") else None
        out.append({"slug": a["slug"], "section": h["section"], "name": h.get("name", a["name"]),
                    "url": h.get("url") or a.get("site") or a["url"], "icon": h.get("icon", ""),
                    "blurb": h["blurb"], "nofollow": a.get("visibility") != "public", "dot": dot})
    return out


def deploys_of(app):
    """An app's deploy entries: `deploy` is one mapping or a list of them."""
    d = app.get("deploy")
    return [] if not d else d if isinstance(d, list) else [d]


def view_deploys(apps):
    """One row per thing that is deployed, for Mission Control's Deploys page:
    its name on the server, the repo, folder and branch it comes from, how it
    gets there and the mode it starts in, and the app's public address (where
    Mission Control looks for the app's icon). Written only, like the router view."""
    out = []
    for a in apps:
        for d in deploys_of(a):
            label = d.get("label", "")
            repo = a.get("repo") or ""
            out.append({"app": d["name"], "slug": a["slug"], "name": a["name"] + (f" ({label})" if label else ""),
                        "repo": repo, "path": d.get("path", a.get("path", "")) or "",
                        "branch": d.get("branch", "master" if repo == "JoelMHarvey/projects" else "main"),
                        "route": d["route"], "mode": d.get("mode", "auto"),
                        "server": a["server"], "state": a["state"], "url": a.get("url") or ""})
    return out


def deploy_errors(apps):
    """What is wrong with the deploy blocks and the servers list."""
    errors, names = [], {}
    for a in apps:
        for d in deploys_of(a):
            if not isinstance(d, dict) or not SLUG.match(str(d.get("name", ""))):
                errors.append(f"{a['slug']}: deploy needs a name (its folder under /srv)")
                continue
            for f in d:
                if f not in DEPLOY_KEYS:
                    errors.append(f"{a['slug']}: unknown key `{f}` in deploy")
            if d.get("route") not in DEPLOY_ROUTES:
                errors.append(f"{a['slug']}: deploy route `{d.get('route')}` is not one of {sorted(DEPLOY_ROUTES)}")
            if d.get("mode", "auto") not in DEPLOY_MODES:
                errors.append(f"{a['slug']}: deploy mode `{d['mode']}` is not one of {sorted(DEPLOY_MODES)}")
            if d["name"] in names:
                errors.append(f"{a['slug']}: deploy name `{d['name']}` is already used by {names[d['name']]}")
            names[d["name"]] = a["slug"]
            if d.get("route") == "merge" and not a.get("repo"):
                errors.append(f"{a['slug']}: deploys on merge but has no repo")
    listed = set()
    for s in servers():
        if not set(s) <= SERVER_KEYS or s.get("role") not in SERVER_ROLES or s.get("name") in listed:
            errors.append(f"servers: `{s.get('name')}` needs a name of its own, a role from {sorted(SERVER_ROLES)}, and only {sorted(SERVER_KEYS)}")
        if s.get("address") and not VARIABLE.match(s["address"]):
            errors.append(f"servers: {s.get('name')}'s address is the NAME of a repository variable, never the address")
        listed.add(s.get("name"))
    for a in apps:
        if deploys_of(a) and a["server"] in ("apps-01", "lk-01") and a["server"] not in listed:
            errors.append(f"{a['slug']}: its server {a['server']} is not in the servers list")
    return errors


VIEWS = {"home": (view_home, "slug"), "watch": (view_watch, "id"), "private-watch": (view_private_watch, "id"),
         "mission-control": (view_mission_control, "slug"), "console": (view_console, "slug"),
         "router": (view_router, "slug"), "deploys": (view_deploys, "app")}


def normalise(consumer, rows):
    """A consumer's dump, cut down to the fields the registry speaks for."""
    if consumer == "mission-control":
        keep = ("slug", "name", "url", "repo", "repo_path", "health_path")
        return [{k: (r.get(k) or "") for k in keep} for r in rows]
    if consumer == "console":
        return [{"slug": r["slug"], "name": r["name"], "url": r.get("url", ""),
                 "repo": r.get("repo", ""), "watch_id": r.get("watch_id"),
                 "ops_slug": r.get("ops_slug"), "support_api": bool(r.get("support_api")),
                 "family": r.get("family", True)} for r in rows]
    return rows


def differences(consumer, theirs):
    view, key = VIEWS[consumer]
    ours = {r[key]: r for r in view(load())}
    theirs = {r[key]: r for r in normalise(consumer, theirs)}
    out = []
    for k in sorted(set(ours) | set(theirs)):
        if k not in theirs:
            out.append({"consumer": consumer, "id": k, "field": "(listed)", "registry": True, "theirs": False})
        elif k not in ours:
            out.append({"consumer": consumer, "id": k, "field": "(listed)", "registry": False, "theirs": True})
        else:
            for f in sorted(set(ours[k]) | set(theirs[k])):
                if ours[k].get(f) != theirs[k].get(f):
                    out.append({"consumer": consumer, "id": k, "field": f,
                                "registry": ours[k].get(f), "theirs": theirs[k].get(f)})
    return out


def known():
    return json.loads(KNOWN.read_text(encoding="utf-8")) if KNOWN.exists() else []


def same(a, b):
    return all(a[k] == b[k] for k in ("consumer", "id", "field", "theirs"))


# ---------- commands ----------

def validate():
    errors = []
    text = YAML.read_text(encoding="utf-8")
    for n, line in enumerate(text.splitlines(), 1):
        if FORBIDDEN.search(line):
            errors.append(f"line {n}: looks like an address or a secret; the registry holds names only")
    apps = load()
    seen = {"slug": {}, "url": {}}
    ids = {c: {} for c in CONSUMERS}
    for a in apps:
        s = a.get("slug", "?")
        for f in REQUIRED:
            if f not in a:
                errors.append(f"{s}: missing `{f}`")
        for f in a:
            if f not in FIELDS:
                errors.append(f"{s}: unknown field `{f}`")
        if not SLUG.match(str(s)):
            errors.append(f"{s}: slug must be lower case letters, digits, dots and hyphens")
        for f, allowed in (("group", GROUPS), ("tier", TIERS), ("state", STATES),
                           ("server", SERVERS), ("visibility", VISIBILITY)):
            if f in a and a[f] not in allowed:
                errors.append(f"{s}: {f} `{a[f]}` is not one of {sorted(x for x in allowed if x)}")
        if not str(a.get("url", "")).startswith("https://"):
            errors.append(f"{s}: url must start with https://")
        for f in ("health", "deep_health"):
            v = a.get(f)
            if v is not None and not (v.startswith("/") or v.startswith("https://")):
                errors.append(f"{s}: {f} must be a path or an https address")
        for f in ("slug", "url"):
            if a.get(f) in seen[f]:
                errors.append(f"{s}: {f} `{a[f]}` is already used by {seen[f][a[f]]}")
            seen[f][a.get(f)] = s
        if a.get("status") and not (ROOT / "projects" / a["status"] / "STATUS.md").exists():
            errors.append(f"{s}: status `{a['status']}` has no projects/{a['status']}/STATUS.md")
        if a.get("kb") and not (ROOT / "kb" / "projects" / f"{a['kb']}.md").exists():
            errors.append(f"{s}: kb `{a['kb']}` has no kb/projects/{a['kb']}.md")
        for key, allowed in BLOCK_KEYS.items():
            b = block(a, key)
            for f in (b or {}):
                if f not in allowed:
                    errors.append(f"{s}: unknown key `{f}` in {key}")
        h = block(a, "home")
        if h is not None:
            if h.get("section") not in HOME_SECTIONS:
                errors.append(f"{s}: home section `{h.get('section')}` is not one of {list(HOME_SECTIONS)}")
            if not str(h.get("blurb", "")).strip():
                errors.append(f"{s}: home needs a blurb (the line under its name on joelmharvey.com)")
            if h.get("url") and not str(h["url"]).startswith("https://"):
                errors.append(f"{s}: home url must start with https://")
        p = block(a, "private_watch")
        if p and p.get("depth") and p["depth"] not in DEPTHS:
            errors.append(f"{s}: private_watch depth `{p['depth']}` is not one of {sorted(DEPTHS)}")
        for c in ("watch", "private-watch"):
            if block(a, BLOCKS[c]) is not None and not (a.get("health") or a.get("deep_health")):
                errors.append(f"{s}: on the {c} but has no health path")
        if block(a, "watch") is not None and a.get("visibility") != "public":
            errors.append(f"{s}: the public Watch prints every site it checks; only public apps go on it")
    for c in CONSUMERS:
        view, key = VIEWS[c]
        for r in view(apps):
            if r[key] in ids[c]:
                errors.append(f"{c}: `{r[key]}` appears twice")
            ids[c][r[key]] = True
    if not JSON.exists() or JSON.read_text(encoding="utf-8") != built():
        errors.append("registry/apps.json is out of step: run `python3 scripts/registry.py build`")
    errors += deploy_errors(apps)
    for k in known():
        if k["consumer"] not in CONSUMERS:
            errors.append(f"known-drift.json: unknown consumer `{k['consumer']}`")
    if errors:
        print("\n".join(errors), file=sys.stderr)
        sys.exit(1)
    print(f"registry ok: {len(apps)} apps; " + ", ".join(f"{c} {len(ids[c])}" for c in CONSUMERS))


def build():
    JSON.write_text(built(), encoding="utf-8")
    print(f"wrote {JSON.relative_to(ROOT)}")


def check(consumer, dump, strict=False):
    diffs = differences(consumer, json.loads(Path(dump).read_text(encoding="utf-8")))
    mine = [k for k in known() if k["consumer"] == consumer]
    fresh = [d for d in diffs if not any(same(d, k) for k in mine)]
    waiting = [d for d in diffs if any(same(d, k) for k in mine)]
    settled = [k for k in mine if not any(same(d, k) for d in diffs)]

    def show(d):
        return f"  {d['id']}: {d['field']}: registry {json.dumps(d['registry'], ensure_ascii=False)}, {consumer} {json.dumps(d['theirs'], ensure_ascii=False)}"
    if waiting:
        print(f"{len(waiting)} known, awaiting a ruling (registry/DISAGREEMENTS.md):")
        print("\n".join(show(d) for d in waiting))
    if settled:
        print(f"{len(settled)} in known-drift.json no longer differ; take them out:")
        print("\n".join(show(d) for d in settled))
    if fresh:
        print(f"{len(fresh)} NEW differences between the registry and {consumer}:")
        print("\n".join(show(d) for d in fresh))
        print("Change registry/apps.yaml in the fleet repo, or this list, until they agree.")
    if fresh or (strict and waiting):
        sys.exit(1)
    if not waiting:
        print(f"{consumer}: in step with the registry")


def learn(consumer, dump):
    diffs = differences(consumer, json.loads(Path(dump).read_text(encoding="utf-8")))
    rest = [k for k in known() if k["consumer"] != consumer]
    KNOWN.write_text(json.dumps(rest + diffs, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{consumer}: {len(diffs)} differences recorded as known")


GENERATED = ("GENERATED from the app registry (registry/apps.yaml in JoelMHarvey/fleet). Do not edit.",
             "To change an app: change the registry, copy it here (.github/registry/update.sh),",
             "and run .github/registry/generate.sh.")


def emitted(consumer, path):
    rows = VIEWS[consumer][0](load())
    if str(path).endswith(".js"):
        lines = ["// " + g for g in GENERATED] + ["export const APPS = ["]
        lines += ["  " + json.dumps(r, ensure_ascii=False) + "," for r in rows]
        return "\n".join(lines + ["]"]) + "\n"
    doc = {"generated": " ".join(GENERATED), "apps": rows}
    if consumer == "deploys":
        doc["servers"] = servers()
    return json.dumps(doc, ensure_ascii=False, indent=1) + "\n"


def emit(consumer, path, check_only=False):
    path = Path(path)
    want = emitted(consumer, path)
    if not check_only:
        path.write_text(want, encoding="utf-8")
        return print(f"wrote {path}")
    if not path.exists() or path.read_text(encoding="utf-8") != want:
        print(f"{path} is not what the registry generates. Run .github/registry/generate.sh; never edit it by hand.")
        sys.exit(1)
    print(f"{path}: as generated")


def main(argv):
    if len(argv) >= 1 and argv[0] == "validate":
        return validate()
    if len(argv) >= 1 and argv[0] == "build":
        return build()
    if len(argv) >= 2 and argv[0] == "view" and argv[1] in VIEWS:
        return print(json.dumps(VIEWS[argv[1]][0](load()), ensure_ascii=False, indent=1))
    if len(argv) >= 3 and argv[0] == "check" and argv[1] in VIEWS:
        return check(argv[1], argv[2], strict="--strict" in argv)
    if len(argv) >= 3 and argv[0] == "learn" and argv[1] in VIEWS:
        return learn(argv[1], argv[2])
    if len(argv) >= 3 and argv[0] == "emit" and argv[1] in VIEWS:
        return emit(argv[1], argv[2], check_only="--check" in argv)
    sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
