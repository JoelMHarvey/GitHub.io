# The home page and the app registry

There are two pages: `me/index.html`, the private area, lists every app with
a `home` block; `index.html`, the public front page, lists only the apps in
`public.txt` (and, live, the ones switched on in the private area: the
showcase service in JoelMHarvey/projects). `me/catalogue.json` is every app,
for those switches.

The app entries on both pages are written from the app registry
(`registry/apps.yaml` in JoelMHarvey/fleet), not typed here. A copy of the
registry is in `fleet/`.

| To | Do |
|---|---|
| Change an app's name, address, icon or words | Change its `home` block in the registry, then `update.sh <fleet clone>` and `generate.sh` here |
| Add an app | Give it a `home` block in the registry (section, icon, blurb), then the same two commands. It appears at the end of its section |
| Take an app off | Remove its `home` block, then the same two commands |
| Show or hide an app on the public page | Use its switch in `/me/`. To make it the default too, add or remove its slug in `public.txt`, then `generate.sh` |
| Reorder | Move the entry in the page. The generator keeps the page's order |
| Add a link that is not an app (a page of this site) | Write it in `index.html` with no `data-app`. The generator leaves it alone |

`generate.sh --check` is what CI runs: it fails when the page is not what
the registry generates.

## Status dots

An entry gets `data-dot` only when the registry says the app is public, live
and checked by the public Watch. The script at the foot of `index.html`
reads https://watch.robinofloxley.com/status.json and draws a dot for those
entries: green answering, amber slow, red not answering. If the feed does
not answer, no dot is drawn. Private and invite-only apps never get one.

## Is the copy current?

The `copy` job in `registry-drift.yml` compares `fleet/` with the fleet repo.
It needs the secret `FLEET_READ_KEY` (the private half of a read-only deploy
key on JoelMHarvey/fleet). Without it the job is skipped and says so.

The workflow also runs every Monday, and by hand from Actions, registry-drift,
Run workflow.
