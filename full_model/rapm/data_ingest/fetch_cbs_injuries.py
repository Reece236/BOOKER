"""CBS Sports NBA injury report -> cache/injuries_cbs.csv (current snapshot).

CBS publishes an expected RETURN DATE ("Expected to be out until at least Nov 20") that the
ESPN feed (fetch_injuries.py) lacks, so fantasy / availability can tell a one-week absence
from a season-ender.

    team, name, pos, updated, injury, status, return_date, out_season

`return_date` is ISO (the season's year inferred from the month: Aug-Dec -> start year,
Jan-Jul -> end year); `out_season` = 1 for "out for the season". Stdlib only (GitHub runner).
Run:  python data_ingest/fetch_cbs_injuries.py [season_end_year]
"""
import csv
import datetime as dt
import html
import re
import sys
import urllib.request
from pathlib import Path

URL = "https://www.cbssports.com/nba/injuries/"
UA = {"User-Agent": "Mozilla/5.0 (BOOKER injury report)"}
OUT = Path(__file__).resolve().parent.parent / "cache" / "injuries_cbs.csv"
MON = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def _txt(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def _date(mon, day, season):
    m = MON.get(mon[:3].lower())
    if not m:
        return None
    y = season - 1 if m >= 8 else season
    try:
        return dt.date(y, m, int(day)).isoformat()
    except ValueError:
        return None


def parse(page, season):
    rows = []
    # one table per team; the team name sits in the TeamName span just before each table
    for blk in re.split(r'<span class="TeamName">', page)[1:]:
        team = _txt(blk.split("</span>", 1)[0])
        for tr in re.findall(r'<tr class="TableBase-bodyTr">(.*?)</tr>', blk, flags=re.S):
            td = re.findall(r"<td[^>]*>(.*?)</td>", tr, flags=re.S)
            if len(td) < 5:
                continue
            long_ = re.search(r'CellPlayerName--long">(.*?)</span></span>', td[0], flags=re.S)
            name = _txt(long_.group(1) if long_ else td[0])
            status = _txt(td[4])
            m = re.search(r"until at least ([A-Za-z]{3,9})\.? (\d{1,2})", status)
            rows.append({"team": team, "name": name, "pos": _txt(td[1]), "updated": _txt(td[2]),
                         "injury": _txt(td[3]), "status": status,
                         "return_date": _date(m.group(1), m.group(2), season) if m else "",
                         "out_season": int(bool(re.search(r"out for (?:the )?season", status, flags=re.I)))})
    return rows


def main():
    season = int(sys.argv[1]) if len(sys.argv) > 1 else 2027
    page = urllib.request.urlopen(urllib.request.Request(URL, headers=UA), timeout=60).read().decode("utf-8", "replace")
    rows = parse(page, season)
    if not rows:
        raise SystemExit("CBS injuries: parsed 0 rows (page layout changed?) -- keeping the previous file")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader(); w.writerows(rows)
    n_ret = sum(1 for r in rows if r["return_date"])
    print(f"CBS injuries: {len(rows)} players ({n_ret} with a return date, "
          f"{sum(r['out_season'] for r in rows)} out for the season) -> {OUT}")


if __name__ == "__main__":
    main()
