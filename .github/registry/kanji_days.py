#!/usr/bin/env python3
"""Write japanese/kanji-days.json: the showcase service's kanji, in the order it
shows them, one a day from 1 January 2027 (Tokyo). The front page uses it to roll
back and forth through the kanji of the day.

    python3 .github/registry/kanji_days.py ../projects/infra/apps/showcase/kanji.json

The order is the service's own (JoelMHarvey/projects, infra/apps/showcase/app.py,
kanji_of_the_day): random.Random(1188).shuffle over the list. Run this again
whenever that kanji.json changes, so the page and the service agree."""
import json
import random
import sys
from pathlib import Path

src = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))["kanji"]
order = list(range(len(src)))
random.Random(1188).shuffle(order)
days = [{k: src[i][k] for k in ("kanji", "reading", "meaning", "level")} | {"examples": src[i].get("examples", [])[:2]} for i in order]
out = Path(__file__).resolve().parents[2] / "japanese" / "kanji-days.json"
out.write_text(json.dumps({"start": "2027-01-01", "source": "nihongo/seed/vocab (MIT, Jamie Sinclair)", "days": days},
                          ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"{out}: {len(days)} kanji")
