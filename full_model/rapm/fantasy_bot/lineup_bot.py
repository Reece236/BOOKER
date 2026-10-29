"""ESPN fantasy basketball LINEUP BOT: sets today's best legal starting lineup on ESPN.

Runs on GitHub Actions (.github/workflows/lineup-bot.yml) a few times a day: once in the
morning and again before the early and late tip-offs, so late scratches get benched.

Each run:
  1. reads the league (rosters, lineup slots, each player's ESPN-eligible slots, injury status)
     and today's NBA games from ESPN fantasy's pro schedule (who plays, tip times, which started);
  2. values every rostered player for TODAY: 0 if no game / ruled out (ESPN OUT, or a CBS
     return date in the future, from the site's data.js), else 1 + small per-game category
     value from BOOKER's fantasy projections -- i.e. maximise the number of games started,
     ties broken by quality;
  3. solves the slot assignment EXACTLY (Hungarian algorithm over ESPN's eligible slots);
     players whose game has started (locked) and IR players stay where they are;
  4. sends only the changed slots, as ONE lineup transaction, then re-reads to verify.

SAFE BY DEFAULT: dry run unless LINEUP_BOT_LIVE=1. Never adds, drops, trades or touches IR.

Env:  ESPN_S2, ESPN_SWID (secrets: your ESPN login cookies -- never commit them),
      ESPN_LEAGUE_ID, ESPN_TEAM_ID, ESPN_SEASON (default 2027), LINEUP_BOT_LIVE (1 = submit).
Local: python fantasy_bot/lineup_bot.py   (reads ~/.booker_espn.json for cookies if env unset)
"""
import datetime as dt
import json
import os
import re
import sys
import unicodedata
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
READ = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/fba/seasons/{s}/segments/0/leagues/{l}"
WRITE = "https://lm-api-writes.fantasy.espn.com/apis/v3/games/fba/seasons/{s}/segments/0/leagues/{l}/transactions/"
SCHED = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/fba/seasons/{s}?view=proTeamSchedules_wl"
SLOT = {0: "PG", 1: "SG", 2: "SF", 3: "PF", 4: "C", 5: "G", 6: "F", 7: "SG/SF", 8: "G/F", 9: "PF/C",
        10: "F/C", 11: "UTIL", 12: "BE", 13: "IR"}
BENCH, IR = 12, 13
DATA_JS = Path(__file__).resolve().parent.parent / "dashboard" / "data" / "data.js"


def log(*a):
    print(*a, flush=True)


def norm(n):
    n = unicodedata.normalize("NFD", n or "").encode("ascii", "ignore").decode().lower()
    n = re.sub(r"\b(jr|sr|ii|iii|iv)\b", "", n)
    return re.sub(r"[^a-z]", "", n)


def cookies():
    s2, swid = os.environ.get("ESPN_S2"), os.environ.get("ESPN_SWID")
    if not (s2 and swid):
        p = Path.home() / ".booker_espn.json"
        if p.exists():
            j = json.load(open(p)); s2, swid = j.get("espn_s2"), j.get("SWID")
    if not (s2 and swid):
        if os.environ.get("LINEUP_BOT_LIVE") == "1":
            raise SystemExit("No ESPN cookies: set ESPN_S2 / ESPN_SWID secrets (or ~/.booker_espn.json locally)")
        log("no ESPN cookies: dry run reads the (public) league anonymously")
        return None, None
    return s2, swid


def http(url, s2=None, swid=None, body=None, headers=None):
    h = {"User-Agent": "Mozilla/5.0 (BOOKER lineup bot)", **(headers or {})}
    if s2:
        h["Cookie"] = f"espn_s2={s2}; SWID={swid}"
    data = None
    if body is not None:
        data = json.dumps(body).encode(); h["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=h, method="POST" if body is not None else "GET")
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def site_projections():
    """Per-game fantasy projections + CBS return dates from the site's data.js (refreshed daily)."""
    if not DATA_JS.exists():
        return {}, {}
    t = DATA_JS.read_text()
    D = json.loads(t[t.index("{"): t.rindex("}") + 1])
    F = D.get("fantasy") or {}
    proj = {norm(p["n"]): p for p in F.get("players", [])}
    cbs = {}
    for p in F.get("players", []):
        c = (F.get("injCbs") or {}).get(str(p["pid"]))
        if c:
            cbs[norm(p["n"])] = c                   # [status, injury, returnDate|None, outSeason, updated]
    return proj, cbs


def value_fn(proj):
    """1 + 0.1 x per-game category z (8 cats, equal weights; FG%/FT% weighted by attempts)
    against the top-200 projection pool. The 1 makes 'start anyone who plays' dominate."""
    pool = sorted(proj.values(), key=lambda p: -(p.get("pts", 0) + p.get("reb", 0) + p.get("ast", 0)))[:200]
    if not pool:
        return lambda p: 1.0
    cnt = ["pts", "reb", "ast", "stl", "blk", "tpm"]
    mu = {k: sum(p.get(k, 0) for p in pool) / len(pool) for k in cnt}
    sd = {k: (sum((p.get(k, 0) - mu[k]) ** 2 for p in pool) / len(pool)) ** .5 or 1 for k in cnt}
    fg = sum(p.get("fgm", 0) for p in pool) / max(1e-9, sum(p.get("fga", 0) for p in pool))
    ft = sum(p.get("ftm", 0) for p in pool) / max(1e-9, sum(p.get("fta", 0) for p in pool))
    imp = lambda p: (p.get("fgm", 0) - fg * p.get("fga", 0), p.get("ftm", 0) - ft * p.get("fta", 0))
    sfg = (sum(imp(p)[0] ** 2 for p in pool) / len(pool)) ** .5 or 1
    sft = (sum(imp(p)[1] ** 2 for p in pool) / len(pool)) ** .5 or 1

    def v(p):
        if not p:
            return 1.0
        z = sum((p.get(k, 0) - mu[k]) / sd[k] for k in cnt) + imp(p)[0] / sfg + imp(p)[1] / sft
        return 1.0 + 0.1 * z
    return v


def hungarian(cost):
    """Min-cost assignment for an n x m matrix (n <= m). Returns col index per row."""
    n, m = len(cost), len(cost[0])
    INF = float("inf")
    u, v, p, way = [0.0] * (n + 1), [0.0] * (m + 1), [0] * (m + 1), [0] * (m + 1)
    for i in range(1, n + 1):
        p[0] = i; j0 = 0
        minv, used = [INF] * (m + 1), [False] * (m + 1)
        while True:
            used[j0] = True; i0 = p[j0]; delta = INF; j1 = 0
            for j in range(1, m + 1):
                if not used[j]:
                    cur = cost[i0 - 1][j - 1] - u[i0] - v[j]
                    if cur < minv[j]:
                        minv[j] = cur; way[j] = j0
                    if minv[j] < delta:
                        delta = minv[j]; j1 = j
            for j in range(m + 1):
                if used[j]:
                    u[p[j]] += delta; v[j] -= delta
                else:
                    minv[j] -= delta
            j0 = j1
            if p[j0] == 0:
                break
        while True:
            j1 = way[j0]; p[j0] = p[j1]; j0 = j1
            if j0 == 0:
                break
    res = [-1] * n
    for j in range(1, m + 1):
        if p[j]:
            res[p[j] - 1] = j - 1
    return res


def main():
    season = int(os.environ.get("ESPN_SEASON", 2027))
    lid = int(os.environ["ESPN_LEAGUE_ID"]); tid = int(os.environ["ESPN_TEAM_ID"])
    live = os.environ.get("LINEUP_BOT_LIVE") == "1"
    s2, swid = cookies()
    url = READ.format(s=season, l=lid)
    L = http(url + "?view=mSettings&view=mTeam&view=mRoster&view=mStatus", s2, swid)
    sp = int(L.get("scoringPeriodId") or L["status"]["latestScoringPeriod"])
    counts = {int(k): v for k, v in L["settings"]["rosterSettings"]["lineupSlotCounts"].items() if v}
    team = next(t for t in L["teams"] if t["id"] == tid)
    today = dt.datetime.now(ET).date()
    # today's NBA games from ESPN fantasy's own pro schedule (scoring period = day): tip time
    # in epoch ms; a game is LOCKED once it has tipped (ESPN rejects moves for those players)
    PT = http(SCHED.format(s=season), s2, swid)["settings"]["proTeams"]
    abbr = {t["id"]: t["abbrev"] for t in PT}
    now_ms = dt.datetime.now(dt.timezone.utc).timestamp() * 1000
    games = {}                                        # proTeamId -> (state, tip_iso, opp)
    for t in PT:
        for g in (t.get("proGamesByScoringPeriod") or {}).get(str(sp), []):
            opp = g["awayProTeamId"] if g["homeProTeamId"] == t["id"] else g["homeProTeamId"]
            tip = dt.datetime.fromtimestamp(g["date"] / 1000, dt.timezone.utc).isoformat().replace("+00:00", "Z")
            games[t["id"]] = ("pre" if now_ms < g["date"] else "in", tip,
                              ("vs " if g["homeProTeamId"] == t["id"] else "@") + abbr.get(opp, "?"))
    proj, cbs = site_projections()
    val = value_fn(proj)

    players = []
    for e in team["roster"]["entries"]:
        pl = e["playerPoolEntry"]["player"]
        g = games.get(pl.get("proTeamId"))
        nm = norm(pl["fullName"])
        inj = (e.get("injuryStatus") or pl.get("injuryStatus") or "ACTIVE").upper()
        c = cbs.get(nm)
        cbs_out = bool(c and (c[3] or (c[2] and c[2] > today.isoformat())))
        playing = bool(g) and inj != "OUT" and not cbs_out
        locked = bool(g) and g[0] != "pre"
        tip = (dt.datetime.fromisoformat(g[1].replace("Z", "+00:00")).astimezone(ET).strftime("%-I:%M%p ET")
               if g else "")
        reason = ("no game" if not g else "OUT (ESPN)" if inj == "OUT" else
                  f"out until {c[2]} (CBS)" if cbs_out and c and c[2] else "out for season (CBS)" if cbs_out else
                  f"{g[2]} {tip}")
        players.append({"id": pl["id"], "name": pl["fullName"], "slot": e["lineupSlotId"],
                        "elig": [s for s in pl.get("eligibleSlots", []) if s not in (BENCH, IR)] + [BENCH],
                        "v": val(proj.get(nm)) if playing else 0.0, "playing": playing, "locked": locked,
                        "why": reason, "matched": nm in proj})

    # fixed: IR players and anyone whose game already started; they keep their slot
    fixed = [p for p in players if p["slot"] == IR or p["locked"]]
    free = [p for p in players if p not in fixed]
    slots = []
    for sid, n in sorted(counts.items()):
        if sid == IR:
            continue
        taken = sum(1 for p in fixed if p["slot"] == sid)
        slots += [sid] * max(0, n - taken)
    while len(slots) < len(free):
        slots.append(BENCH)
    BIG = 1e6
    cost = [[(-p["v"] if (s in p["elig"] and s != BENCH) else (0.0 if s == BENCH else BIG)) + (0 if s == p["slot"] else 1e-6)
             for s in slots] for p in free]
    asg = hungarian(cost) if free else []
    target = {p["id"]: slots[j] for p, j in zip(free, asg)}

    log(f"{today} scoring period {sp} | team {team.get('name')} | {'LIVE' if live else 'DRY RUN'}")
    moves = []
    for p in sorted(players, key=lambda q: (q["slot"] == IR, -q["v"])):
        to = target.get(p["id"], p["slot"])
        tag = "locked" if p["locked"] else ("IR" if p["slot"] == IR else "")
        log(f"  {SLOT.get(p['slot'], p['slot']):>5} -> {SLOT.get(to, to):<5} {p['name']:<26} {p['why']:<26} "
            f"v={p['v']:.2f} {tag}{'' if p['matched'] else ' (no BOOKER projection)'}")
        if to != p["slot"]:
            moves.append({"playerId": p["id"], "type": "LINEUP", "fromLineupSlotId": p["slot"], "toLineupSlotId": to})
    if not moves:
        log("lineup already optimal: no moves"); return
    log(f"{len(moves)} move(s)")
    if not live:
        log("dry run: nothing submitted (set LINEUP_BOT_LIVE=1 to submit)"); return
    body = {"isLeagueManager": False, "teamId": tid, "type": "ROSTER", "memberId": swid,
            "scoringPeriodId": sp, "executionType": "EXECUTE", "items": moves}
    try:
        r = http(WRITE.format(s=season, l=lid), s2, swid, body=body)
        log("submitted:", r.get("status") or r.get("type") or "ok")
    except urllib.error.HTTPError as e:
        log(f"ESPN rejected the lineup ({e.code}): {e.read()[:300]!r}"); sys.exit(1)
    after = http(url + "?view=mRoster", s2, swid)
    now = {e["playerId"]: e["lineupSlotId"] for t in after["teams"] if t["id"] == tid for e in t["roster"]["entries"]}
    bad = [m for m in moves if now.get(m["playerId"]) != m["toLineupSlotId"]]
    log("verified: lineup matches" if not bad else f"WARNING: {len(bad)} move(s) not reflected: {bad}")
    if bad:
        sys.exit(1)


if __name__ == "__main__":
    main()
