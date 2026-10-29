"""Export a real ESPN fantasy basketball league for the site's Fantasy app (LOCAL import).

Run on your own machine; the output is a JSON file you load with the Fantasy page's
"Import ESPN league" button. Nothing is committed or published (the site is public).

    python data_ingest/fetch_espn_league.py 1067532827 --me YourEspnName   # -> ~/Downloads/booker_league_1067532827.json
    python data_ingest/fetch_espn_league.py 1067532827 --out x.json --season 2027

Public leagues need no login. For a PRIVATE league put {"espn_s2": "...", "SWID": "{...}"}
in ~/.booker_espn.json (never in the repo); the cookies are sent only to ESPN.

Uses ESPN's league API directly (lm-api-reads.fantasy.espn.com). The espn-api package
(github.com/cwendt94/espn-api) targets the older fantasy.espn.com host, which now
redirects and makes it raise ESPNAccessDenied even for public leagues.

Output (all ids are ESPN's; the app matches players to its own ids by name + team):
  league {id, season, name, fetched, cats, slots{PG..UTIL, BE, IR}, playoffTeams, currentWeek,
          teams[{id, name, abbrev, owners, record{w,l,t}, roster[{espnId, name, proTeam,
                 positions, slot, injury}]}],
          weeks[{week, start, end, playoff, matchups[{home, away, winner, homeCats{w,l,t},
                 awayCats{w,l,t}}]}]}
"""
import argparse
import datetime as dt
import json
import urllib.request
from pathlib import Path

BASE = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/fba/seasons/{season}/segments/0/leagues/{lid}"
SLOT = {0: "PG", 1: "SG", 2: "SF", 3: "PF", 4: "C", 5: "G", 6: "F", 7: "SG/SF", 8: "G/F", 9: "PF/C",
        10: "F/C", 11: "UTIL", 12: "BE", 13: "IR"}
STAT = {0: "pts", 1: "blk", 2: "stl", 3: "ast", 6: "reb", 17: "tpm", 19: "fg", 20: "ft",
        11: "tov", 13: "fgm", 14: "fga", 15: "ftm", 16: "fta"}
PRO = {1: "ATL", 2: "BOS", 3: "NOP", 4: "CHI", 5: "CLE", 6: "DAL", 7: "DEN", 8: "DET", 9: "GSW", 10: "HOU",
       11: "IND", 12: "LAC", 13: "LAL", 14: "MIA", 15: "MIL", 16: "MIN", 17: "BRK", 18: "NYK", 19: "ORL",
       20: "PHI", 21: "PHO", 22: "POR", 23: "SAC", 24: "SAS", 25: "OKC", 26: "UTA", 27: "WAS", 28: "TOR",
       29: "MEM", 30: "CHO", 0: "FA"}


def _get(url, cookies):
    h = {"User-Agent": "Mozilla/5.0 (BOOKER league import)"}
    if cookies:
        h["Cookie"] = f"espn_s2={cookies['espn_s2']}; SWID={cookies['SWID']}"
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=60) as r:
        if r.geturl() != url and "lm-api-reads" not in r.geturl():
            raise SystemExit("ESPN redirected the request: the league is private -- add cookies to ~/.booker_espn.json")
        return json.load(r)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("league_id", type=int)
    ap.add_argument("--season", type=int, default=2027)
    ap.add_argument("--out", default=None)
    ap.add_argument("--me", default=None, help="your ESPN display name: the app opens on your team")
    a = ap.parse_args()
    ck_path = Path.home() / ".booker_espn.json"
    cookies = json.load(open(ck_path)) if ck_path.exists() else None
    url = BASE.format(season=a.season, lid=a.league_id)
    get = lambda views: _get(url + "?" + "&".join(f"view={v}" for v in views), cookies)

    S = get(["mSettings", "mStatus"])
    st, status = S["settings"], S["status"]
    T = get(["mTeam", "mRoster"])
    M = get(["mMatchupScore", "mScoreboard"])

    cats = [STAT.get(i["statId"], str(i["statId"])) for i in st["scoringSettings"]["scoringItems"]]
    counts = {SLOT.get(int(k), k): v for k, v in st["rosterSettings"]["lineupSlotCounts"].items() if v}

    # scoring period (day) -> date: day 1 = the season opener; the league's current
    # scoring period is today. ESPN NBA weeks run Mon-Sun after a short opening week.
    opener = dt.date.fromisoformat(f"{a.season - 1}-10-20")
    sp_now = S.get("scoringPeriodId") or status.get("latestScoringPeriod")
    if sp_now:
        opener = dt.date.today() - dt.timedelta(days=int(sp_now) - 1)
    first_monday = opener + dt.timedelta(days=(7 - opener.weekday()) % 7 or 7)

    def week_days(w):                       # ESPN calendar week -> (start, end) dates
        if w == 1:
            return opener, first_monday - dt.timedelta(days=1)
        s = first_monday + dt.timedelta(days=7 * (w - 2))
        return s, s + dt.timedelta(days=6)

    sched = st["scheduleSettings"]
    reg_weeks = int(sched.get("matchupPeriodCount") or 0)
    by_period = {}
    for x in M.get("schedule", []):
        p = x.get("matchupPeriodId")
        if p is None:
            continue
        by_period.setdefault(p, []).append(x)
    weeks = []
    for p_str, wl in sorted(sched["matchupPeriods"].items(), key=lambda kv: int(kv[0])):
        p = int(p_str)
        s0, _ = week_days(min(wl)); _, e1 = week_days(max(wl))
        side = lambda t: {"w": (t.get("cumulativeScore") or {}).get("wins", 0),
                          "l": (t.get("cumulativeScore") or {}).get("losses", 0),
                          "t": (t.get("cumulativeScore") or {}).get("ties", 0)}
        weeks.append({"week": p, "start": s0.isoformat(), "end": e1.isoformat(), "playoff": p > reg_weeks,
                      "matchups": [{"home": x["home"]["teamId"], "away": (x.get("away") or {}).get("teamId"),
                                    "winner": x.get("winner"), "homeCats": side(x["home"]),
                                    "awayCats": side(x.get("away") or {})} for x in by_period.get(p, [])]})

    members = {m["id"]: m.get("displayName") for m in T.get("members", [])}
    teams = []
    for t in T["teams"]:
        rec = ((t.get("record") or {}).get("overall") or {})
        roster = []
        for e in (t.get("roster") or {}).get("entries", []):
            pl = e["playerPoolEntry"]["player"]
            roster.append({"espnId": pl["id"], "name": pl["fullName"], "proTeam": PRO.get(pl.get("proTeamId"), ""),
                           "positions": ",".join(SLOT[s] for s in sorted(pl.get("eligibleSlots") or []) if s <= 4),
                           "slot": SLOT.get(e.get("lineupSlotId"), "BE"),
                           "injury": e.get("injuryStatus") or pl.get("injuryStatus") or "ACTIVE"})
        teams.append({"id": t["id"], "name": t.get("name") or f"{t.get('location', '')} {t.get('nickname', '')}".strip(),
                      "abbrev": t.get("abbrev"), "owners": [members.get(o, o) for o in t.get("owners", [])],
                      "record": {"w": rec.get("wins", 0), "l": rec.get("losses", 0), "t": rec.get("ties", 0)},
                      "roster": roster})

    out = {"source": "espn", "id": a.league_id, "me": a.me, "season": a.season, "name": st.get("name"),
           "fetched": dt.datetime.now().isoformat(timespec="minutes"), "cats": cats, "slots": counts,
           "playoffTeams": sched.get("playoffTeamCount"), "regularWeeks": reg_weeks,
           "currentWeek": status.get("currentMatchupPeriod"), "teams": teams, "weeks": weeks}
    path = Path(a.out) if a.out else Path.home() / "Downloads" / f"booker_league_{a.league_id}.json"
    path.write_text(json.dumps(out, indent=1))
    print(f"{out['name']}: {len(teams)} teams, {sum(len(t['roster']) for t in teams)} rostered players, "
          f"{len(weeks)} matchup periods (current {out['currentWeek']}); cats {cats}; slots {counts}\n-> {path}")


if __name__ == "__main__":
    main()
