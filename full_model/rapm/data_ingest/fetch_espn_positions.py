"""ESPN fantasy position eligibility -> cache/espn_positions.csv.

ESPN's fantasy game lists every player's eligible lineup slots; the base positions
(PG/SG/SF/PF/C) among them are his fantasy eligibility (e.g. "PG,SG"). The site's own
rosters carry one position per player, which under-counts flexibility.

    espn_id, name, pro_team_id, positions, default_pos, injury_status, pct_owned

Stdlib only (GitHub runner). Run:  python data_ingest/fetch_espn_positions.py [season_end_year]
"""
import csv
import json
import sys
import urllib.request
from pathlib import Path

URL = ("https://lm-api-reads.fantasy.espn.com/apis/v3/games/fba/seasons/{season}"
       "/segments/0/leaguedefaults/3?view=kona_player_info")
OUT = Path(__file__).resolve().parent.parent / "cache" / "espn_positions.csv"
SLOT = {0: "PG", 1: "SG", 2: "SF", 3: "PF", 4: "C"}          # base positions among eligibleSlots
DEFAULT = {1: "PG", 2: "SG", 3: "SF", 4: "PF", 5: "C"}       # defaultPositionId


def main():
    season = int(sys.argv[1]) if len(sys.argv) > 1 else 2027
    filt = {"players": {"limit": 1500, "sortPercOwned": {"sortPriority": 1, "sortAsc": False}}}
    req = urllib.request.Request(URL.format(season=season),
                                 headers={"User-Agent": "Mozilla/5.0 (BOOKER positions)",
                                          "x-fantasy-filter": json.dumps(filt)})
    js = json.load(urllib.request.urlopen(req, timeout=90))
    rows = []
    for e in js.get("players", []):
        p = e.get("player") or {}
        pos = [SLOT[s] for s in sorted(p.get("eligibleSlots") or []) if s in SLOT]
        if not p.get("fullName") or not pos:
            continue
        rows.append({"espn_id": p.get("id"), "name": p["fullName"], "pro_team_id": p.get("proTeamId"),
                     "positions": ",".join(pos), "default_pos": DEFAULT.get(p.get("defaultPositionId"), ""),
                     "injury_status": p.get("injuryStatus", ""),
                     "pct_owned": round(float((p.get("ownership") or {}).get("percentOwned") or 0), 2)})
    if len(rows) < 200:
        raise SystemExit(f"ESPN positions: only {len(rows)} players parsed -- keeping the previous file")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader(); w.writerows(rows)
    multi = sum(1 for r in rows if "," in r["positions"])
    print(f"ESPN positions: {len(rows)} players ({multi} multi-position) -> {OUT}")


if __name__ == "__main__":
    main()
