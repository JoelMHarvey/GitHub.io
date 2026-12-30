# joelmharvey.com — how the domain reaches this site

Since 28 December 2026 this site is served by the edge Caddy on `apps-01`, the
server the other apps run on, not by GitHub Pages. It moved so that the sign-in
cookie for `*.joelmharvey.com` reaches no server but that one. The records:

```
A     @      <the server's address>
A     www    <the server's address>
```

There is no AAAA record. `www` answers with a 301 to the apex, and Caddy renews
the certificates by itself.

## How a change goes live

A push to `master` runs the browser tests, and `.github/workflows/deploy.yml`
then publishes the site. If the site does not answer afterwards, the server
goes back to the version before. A push that only changes Markdown publishes
nothing.

Only the paths listed for `homepage` in `infra/apps/_static/apps.tsv`
(JoelMHarvey/projects) are published, so a new page or folder has to be added
there first. `tests/`, this file and `.github/` are not public on the site.

**Do not point the domain back at GitHub Pages** while the sign-in at
`auth.joelmharvey.com` is in use: browsers would send its cookie to GitHub.

The Research Hub goes on `research.joelmharvey.com` separately — see
`mens-health-research/DEPLOY.md` in the projects repo (one CNAME record to
Fly.io; doesn't interact with any of the above).

## Mission Control on `ops.joelmharvey.com`

The **Ops** section on the homepage links to `ops.joelmharvey.com`. That name
is the Mission Control Vercel project (`ops`, generated URL
`ops-theta-black.vercel.app`) with the domain added under **Settings →
Domains** and one record at the DNS provider:

```
CNAME  ops   cname.vercel-dns.com
```

Same shape as every other subdomain here. If the name ever stops resolving, the
generated URL still answers; the Claude Code task-board hook in the projects
repo (`ops/hooks/mc-sync.py`) falls back to it on its own. Nothing else on
this site depends on it.

### Every subdomain this site links to

All of them are Vercel projects in the `projects` repo (except `research`,
which is Fly.io), each one `CNAME <name> → cname.vercel-dns.com` at the DNS
provider *and* the domain added under the Vercel project's **Settings →
Domains**. Both halves are needed; one without the other is a dead link.

| Name | Project | Linked from |
|---|---|---|
| `research` | mens-health-research (Fly.io) | Research & writing |
| `quire` | quire | Research & writing |
| `nihongo` | nihongo | Daily |
| `eigo` | eigo | Daily |
| `tradeflow` | tradeflow | Ventures |
| `ops` | ops | Ops |
| `listen` | listening | Ops |
| `outreach` | outreach | Ops |

Before adding a link to this site, check the name actually resolves:

```bash
getent hosts eigo.joelmharvey.com || echo "no DNS — do not link it yet"
```

The link is `rel="nofollow"`, which asks crawlers not to follow it — it does
not stop them, and it does nothing about anyone reading the page source. This
repo is public, so treat that URL as public knowledge. What actually protects
the dashboard is `OPS_PASSWORD` on the Vercel project; the app refuses to
start without it (`ops/test_auth.py` in the projects repo pins that), so a
misconfigured deployment returns 500 rather than serving the cost model.

## Site layout

- `/` — the public front page: a short introduction, the résumé and links,
  and the apps Joel has chosen to show. No password. Which apps: the
  switches in the private area, or `.github/registry/public.txt` when the
  switches' live list (`/showcase.json`) does not answer.
- `/cv/` — the résumé, public. No contact details, date of birth or
  nationality on purpose.
- `/me/` — the private area: every app, as the homepage used to be, with a
  switch per app for the front page. Behind the sign-in at
  `auth.joelmharvey.com`; the switches are the showcase service
  (`infra/apps/showcase` in JoelMHarvey/projects, whose README says how it
  goes on the server and in which order). Everything under `/me/`, the
  switches included, needs the sign-in. Note this repo is public, so the
  page's files can still be read here on GitHub.
- `/lostphone/` — the lost-phone contact card that used to be the homepage.
  **Note:** if your phone's lock screen prints `www.joelmharvey.com`, a
  finder now lands on the homepage — the "Found my phone?" link at the
  bottom takes them to the card, and the contact email is on the homepage
  anyway. If you'd rather keep the card at the root, don't merge this.
- `/writing/` — the writing catalogue.
- `/italian/` — Forza Italiano!, the A1 grammar drill app. Self-contained
  static page; progress is kept in the visitor's own localStorage, so there is
  no account, no server and nothing to sign in to.
- **Daily** section — the two language-game sites are not hosted here:
  **日本語ゲーム** (`nihongo.joelmharvey.com`, Japanese for English speakers)
  and **英語ゲーム** (`eigo.joelmharvey.com`, its mirror image — English for
  Japanese speakers, interface in Japanese). Both want an account, so both
  links are `rel="nofollow"` like the Ops ones.
- **Ops** section — the private tools, hosted on Vercel, not part of this
  site, each behind its own login: **Mission Control** (see above),
  **Listening Post** (`listen.joelmharvey.com`). Both live in the `projects`
  repo. **Outreach** (`outreach.joelmharvey.com`, MyOwnReach's old address)
  came off the page on 15 Dec 2026: it is paused. The name still resolves,
  for links in mail already sent.
