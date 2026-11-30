"""Luck-adjusted WOWY (with-or-without-you) on/off from real lineups.

For every player-team-season: the team's offense/defense/net per 100 possessions with him
on the floor and with him off it, raw and LUCK-ADJUSTED, plus every teammate pair split
into the four states (both on, A without B, B without A, neither).

Luck adjustment (the standard one: three-point and free-throw shooting are where on/off
noise lives, and a defense has little control over opponents' 3P%/FT%):
  * every 3PA is credited 3 x the SHOOTER's expected 3P% instead of 3 x made,
  * every FTA is credited the shooter's expected FT% instead of made.
The expected % is the shooter's own 3P% / FT% pooled over this season and the two before it,
shrunk toward the league rate (K3 / KFT attempts of league-average shooting). Both sides of
the ball are adjusted, so opponents getting hot from three while a player is on the floor
stops counting against him, and teammates' unsustainable shooting stops counting for him.

Shots are tied to the lineup on the floor:
  2015-2025  shot-chart 3PAs mapped onto stints by game clock (stint START_SEC/END_SEC);
             free-throw attempts per shooter are not in that feed, so FT luck is 0 there.
  2026       NBA play-by-play re-walked event by event (3PA + FTA).
  2027       ESPN play-by-play re-walked event by event (3PA + FTA).
Possessions are the stints' clock-based estimate (seconds / 28.8), the same as RAPM uses.

    python forecast/wowy.py 2027            # live season only (daily CI)
    python forecast/wowy.py all             # 2015-2027 (local; 2026 needs the pbp cache)

Writes dashboard/data/wowy/wowy_{season}.js (window.BOOKER_WOWY[season]) and
cache/wowy_validation.json (year-to-year stability, raw vs luck-adjusted).
"""
from __future__ import annotations

import datetime as dt
import glob
import json
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd

RAPM = Path(__file__).resolve().parent.parent
CACHE = RAPM / "cache"
OUT = RAPM / "dashboard" / "data" / "wowy"
sys.path.insert(0, str(RAPM / "data_ingest"))

K3, KFT = 500.0, 100.0          # shrinkage: attempts of league-average shooting added
PAIR_MIN = {"full": 250.0, "live": 60.0}   # on-court possessions needed to enter pair tables
LIVE = 2027


def _key(s):
    return tuple(sorted(int(x) for x in str(s).split(",") if x.strip()))


def _clock(c):
    """'PT11M36.00S' / '11:36' / '36.4' -> seconds remaining."""
    c = str(c)
    m = re.match(r"PT(\d+)M([\d.]+)S", c)
    if m:
        return int(m.group(1)) * 60 + float(m.group(2))
    m = re.match(r"(\d+):(\d+)", c)
    if m:
        return int(m.group(1)) * 60 + int(m.group(2))
    try:
        return float(c)
    except ValueError:
        return np.nan


def _games(season):
    g = pd.read_csv(CACHE / f"games_{season}.csv")
    g = g[g.SEASON_TYPE == "Regular Season"]
    return g


# ---------------------------------------------------------------- per-season loaders
# each returns (stints, shots):
#   stints: GAME_ID, PERIOD, H (home 5 tuple), A (away 5 tuple), POSS, HOME_PTS, AWAY_PTS
#   shots : GAME_ID, PERIOD, H, A, side ('home'/'away'), shooter, kind ('3'/'FT'), made

def load_clock_mapped(season):
    """2015-2025: stints with START_SEC/END_SEC + shot-chart 3PAs mapped by clock."""
    st = pd.read_csv(CACHE / f"stints_{season}.csv")
    st = st[st.GAME_ID.isin(_games(season).GAME_ID)].reset_index(drop=True)
    st["H"] = st.HOME_LINEUP.map(_key)
    st["A"] = st.AWAY_LINEUP.map(_key)
    sh = pd.read_csv(CACHE / f"shotdetail_{season}.csv",
                     usecols=["GAME_ID", "PERIOD", "MINUTES_REMAINING", "SECONDS_REMAINING",
                              "SHOT_TYPE", "SHOT_MADE_FLAG", "PLAYER_ID"])
    sh = sh[sh.SHOT_TYPE.str.startswith("3")].copy()
    sh["t"] = sh.MINUTES_REMAINING * 60 + sh.SECONDS_REMAINING
    rows = []
    idx = {k: g for k, g in st.groupby(["GAME_ID", "PERIOD"])}
    for (gid, per), g in sh.groupby(["GAME_ID", "PERIOD"]):
        s = idx.get((gid, per))
        if s is None:
            continue
        start, end = s.START_SEC.to_numpy(float), s.END_SEC.to_numpy(float)
        for t, made, pid in zip(g.t.to_numpy(float), g.SHOT_MADE_FLAG.to_numpy(), g.PLAYER_ID.to_numpy()):
            # a shot at a sub's clock belongs to the outgoing lineup (subs come after the play)
            hit = np.where((end <= t) & (t < start))[0]
            if not len(hit):
                hit = np.where(t == start)[0]          # period-start clock
            if not len(hit):
                continue
            i = s.index[hit[0]]
            H, A = st.at[i, "H"], st.at[i, "A"]
            side = "home" if pid in H else "away" if pid in A else None
            if side:
                rows.append((gid, per, H, A, side, int(pid), "3", int(made)))
    shots = pd.DataFrame(rows, columns=["GAME_ID", "PERIOD", "H", "A", "side", "shooter", "kind", "made"])
    print(f"  {season}: {len(shots):,} of {len(sh):,} 3PA tied to a lineup ({len(shots) / max(len(sh), 1):.1%})")
    return st[["GAME_ID", "PERIOD", "H", "A", "POSS", "HOME_PTS", "AWAY_PTS"]], shots


def load_nba_pbp_2026():
    """2026: re-walk the NBA play-by-play (the season's stints file mixes two feeds)."""
    import fetch_nba_2026 as F
    import pbpv3
    G = _games(2026)
    st_all, sh_all = [], []
    for r in G.itertuples():
        gid = f"{int(r.GAME_ID):010d}"
        pf, bf = CACHE / "pbp_2026" / f"{gid}.parquet", CACHE / "box_2026" / f"{gid}.parquet"
        if not (pf.exists() and bf.exists()):
            continue
        raw, box = pd.read_parquet(pf), pd.read_parquet(bf)
        try:
            classic = pbpv3.convert(raw)
            classic["GAME_ID"] = classic["GAME_ID"].astype("int64")
            w = F.walk_lineups(classic, box, F.ABBR_TO_ID.get(r.HOME), F.ABBR_TO_ID.get(r.AWAY))
        except Exception as e:                                   # noqa: BLE001
            print("  skip", gid, e); continue
        if w is None:
            continue
        st = F.stints_from_walk(w)
        if st.empty:
            continue
        st["H"] = st.HOME_LINEUP.map(_key); st["A"] = st.AWAY_LINEUP.map(_key)
        st_all.append(st[["GAME_ID", "PERIOD", "H", "A", "POSS", "HOME_PTS", "AWAY_PTS"]])
        # shot attributes from the raw feed (EVENTNUM == actionNumber)
        raw = raw.assign(EVENTNUM=raw.actionNumber.astype(int))
        is3 = (raw.shotValue.astype(int) == 3) & (raw.isFieldGoal.astype(int) == 1)
        isft = raw.actionType.astype(str) == "Free Throw"
        rs = raw[is3 | isft]
        made = np.where(isft[rs.index], ~rs.description.astype(str).str.upper().str.startswith("MISS"),
                        rs.shotResult.astype(str) == "Made")
        info = pd.DataFrame({"EVENTNUM": rs.EVENTNUM, "shooter": rs.personId.astype(int),
                             "kind": np.where(isft[rs.index], "FT", "3"), "made": made.astype(int)})
        ev = w[["EVENTNUM", "PERIOD", "HOME5", "AWAY5"]].merge(info, on="EVENTNUM")
        for e in ev.itertuples():
            H, A = tuple(sorted(int(x) for x in e.HOME5)), tuple(sorted(int(x) for x in e.AWAY5))
            side = "home" if e.shooter in H else "away" if e.shooter in A else None
            if side and len(H) == 5 and len(A) == 5:
                sh_all.append((int(r.GAME_ID), int(e.PERIOD), H, A, side, int(e.shooter), e.kind, int(e.made)))
    shots = pd.DataFrame(sh_all, columns=["GAME_ID", "PERIOD", "H", "A", "side", "shooter", "kind", "made"])
    print(f"  2026: {len(st_all)} games re-walked, {len(shots):,} 3PA/FTA tied to lineups")
    return pd.concat(st_all, ignore_index=True), shots


def load_espn(season):
    """2027 (live): re-walk the cached ESPN play-by-play."""
    import fetch_espn_season as E
    G = _games(season)
    G = G[G.ESPN_ID.notna()]
    idmap = E.IdMap(season)
    st_all, sh_all = [], []
    for r in G.itertuples():
        p = CACHE / f"espn_games_{season}" / f"{int(r.ESPN_ID)}.json"
        if not p.exists():
            continue
        j = json.loads(p.read_text())
        if not j["header"]["competitions"][0]["status"]["type"].get("completed"):
            continue
        ev, _, _ = E.parse_game(j, int(r.GAME_ID), idmap)
        if ev is None:
            continue
        st = E.stints(ev, int(r.GAME_ID))
        if st.empty:
            continue
        st["H"] = st.HOME_LINEUP.map(_key); st["A"] = st.AWAY_LINEUP.map(_key)
        st_all.append(st[["GAME_ID", "PERIOD", "H", "A", "POSS", "HOME_PTS", "AWAY_PTS"]])
        info = {}
        for k, pl in enumerate(j.get("plays", [])):
            t = pl["type"]["text"]
            if "Free Throw" in t:
                info[2 * k + 1] = ("FT", int(bool(pl.get("scoringPlay"))))
            elif pl.get("shootingPlay") and pl.get("pointsAttempted") == 3:
                info[2 * k + 1] = ("3", int(bool(pl.get("scoringPlay"))))
        for e in ev[ev.EVENTNUM.isin(list(info))].itertuples():
            kind, made = info[e.EVENTNUM]
            H, A = tuple(sorted(e.HOME5)), tuple(sorted(e.AWAY5))
            side = "home" if e.P1 in H else "away" if e.P1 in A else None
            if side and len(H) == 5 and len(A) == 5:
                sh_all.append((int(r.GAME_ID), int(e.PERIOD), H, A, side, int(e.P1), kind, made))
    shots = pd.DataFrame(sh_all, columns=["GAME_ID", "PERIOD", "H", "A", "side", "shooter", "kind", "made"])
    print(f"  {season}: {len(st_all)} games walked, {len(shots):,} 3PA/FTA tied to lineups")
    return pd.concat(st_all, ignore_index=True), shots


def load(season):
    if season == 2026:
        return load_nba_pbp_2026()
    if season >= 2027:
        return load_espn(season)
    return load_clock_mapped(season)


# ---------------------------------------------------------------- expected shooting
def shooter_totals(shots, season):
    g = shots.groupby(["shooter", "kind"]).made.agg(["sum", "count"]).reset_index()
    g["season"] = season
    return g


def expected_pct(tot, season):
    """Shooter -> expected 3P% / FT%: pooled over season-2..season, shrunk to the league rate."""
    cur = tot[tot.season == season]
    pool = tot[(tot.season <= season) & (tot.season >= season - 2)]
    out = {}
    for kind, k in (("3", K3), ("FT", KFT)):
        c = cur[cur.kind == kind]
        if not len(c):
            continue
        lg = c["sum"].sum() / max(c["count"].sum(), 1)
        p = pool[pool.kind == kind].groupby("shooter")[["sum", "count"]].sum()
        out[kind] = (lg, ((p["sum"] + k * lg) / (p["count"] + k)).to_dict())
    return out


# ---------------------------------------------------------------- aggregation
def build_season(season, stints, shots, X, names, team_of_game):
    shots = shots.copy()
    def xp(r):
        lg, d = X.get(r.kind, (np.nan, {}))
        return d.get(r.shooter, lg)
    shots["x"] = [xp(r) for r in shots.itertuples()] if len(shots) else []
    w = np.where(shots.kind == "3", 3.0, 1.0) if len(shots) else []
    shots["luck"] = w * (shots.made - shots.x) if len(shots) else []
    shots["is3"] = (shots.kind == "3").astype(int) if len(shots) else []
    shots["x3"] = shots.x * shots.is3 if len(shots) else []
    shots["m3"] = shots.made * shots.is3 if len(shots) else []

    key = ["GAME_ID", "PERIOD", "H", "A"]
    S = stints.groupby(key, sort=False)[["POSS", "HOME_PTS", "AWAY_PTS"]].sum().reset_index()
    for side in ("home", "away"):
        a = shots[shots.side == side].groupby(key)[["luck", "is3", "m3", "x3"]].sum()
        a.columns = [f"{c}_{side}" for c in a.columns]
        S = S.merge(a, left_on=key, right_index=True, how="left")
    S = S.fillna(0.0)
    matched = (S[["is3_home", "is3_away"]].sum().sum(), int((shots.kind == "3").sum()))
    # two side-rows per stint: lineup, poss, pts for/against, luck for/against, 3P for/against
    home_t = S.GAME_ID.map(lambda g: team_of_game.get(g, ("?", "?"))[0])
    away_t = S.GAME_ID.map(lambda g: team_of_game.get(g, ("?", "?"))[1])
    def side_rows(me, op, team):
        return pd.DataFrame({
            "team": team, "five": S[me], "poss": S.POSS,
            "pf": S[f"{me_pts[me]}"], "pa": S[f"{me_pts[op]}"],
            "lf": S[f"luck_{lbl[me]}"], "la": S[f"luck_{lbl[op]}"],
            "a3f": S[f"is3_{lbl[me]}"], "m3f": S[f"m3_{lbl[me]}"], "x3f": S[f"x3_{lbl[me]}"],
            "a3a": S[f"is3_{lbl[op]}"], "m3a": S[f"m3_{lbl[op]}"], "x3a": S[f"x3_{lbl[op]}"]})
    me_pts = {"H": "HOME_PTS", "A": "AWAY_PTS"}
    lbl = {"H": "home", "A": "away"}
    R = pd.concat([side_rows("H", "A", home_t), side_rows("A", "H", away_t)], ignore_index=True)
    R = R[R.team != "?"]
    VALS = ["poss", "pf", "pa", "lf", "la", "a3f", "m3f", "x3f", "a3a", "m3a", "x3a"]
    teams, live = {}, season >= LIVE
    pmin = PAIR_MIN["live" if live else "full"]
    for team, g in R.groupby("team"):
        V = g[VALS].to_numpy(float)
        T = V.sum(0)
        pids = sorted({p for f in g.five for p in f})
        col = {p: i for i, p in enumerate(pids)}
        M = np.zeros((len(g), len(pids)), dtype=np.float64)
        for r, f in enumerate(g.five):
            for p in f:
                M[r, col[p]] = 1.0
        ON = M.T @ V                                   # player x VALS, on-court sums
        players = []
        for p, i in col.items():
            on, off = ON[i], T - ON[i]
            players.append([int(p)] + [round(float(v), 1) for v in on] + [round(float(v), 1) for v in off])
        # pairs among regulars
        reg = [p for p in pids if ON[col[p], 0] >= pmin]
        pairs = []
        if len(reg) > 1:
            ri = [col[p] for p in reg]
            Mr = M[:, ri]
            keep = [0, 1, 2, 3, 4]                     # poss, pf, pa, lf, la
            BOTH = np.einsum("ri,rj,rk->ijk", Mr, Mr, V[:, keep])
            for a in range(len(reg)):
                for b in range(a + 1, len(reg)):
                    both = BOTH[a, b]
                    if both[0] < 1:
                        continue
                    ao = ON[ri[a], keep] - both
                    bo = ON[ri[b], keep] - both
                    nn = T[keep] - ON[ri[a], keep] - ON[ri[b], keep] + both
                    pairs.append([int(reg[a]), int(reg[b])] +
                                 [round(float(v), 1) for st4 in (both, ao, bo, nn) for v in st4])
        teams[team] = {"tot": [round(float(v), 1) for v in T], "players": players, "pairs": pairs}
    pl_names = {str(p): names.get(p, str(p)) for t in teams.values() for p in [r[0] for r in t["players"]]}
    return {"season": season, "asOf": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "vals": VALS, "pairVals": ["poss", "pf", "pa", "lf", "la"],
            "states": ["both", "aOnly", "bOnly", "neither"], "pairMin": pmin,
            "lg3": round(X.get("3", (np.nan,))[0], 4), "lgFT": round(X["FT"][0], 4) if "FT" in X else None,
            "ftLuck": "FT" in X, "matched3": [int(matched[0]), matched[1]],
            "names": pl_names, "teams": teams}


def names_for(season):
    out = {}
    for s in range(season, 2014, -1):
        p = CACHE / f"players_{s}.csv"
        if p.exists():
            d = pd.read_csv(p, usecols=["PLAYER_ID", "NAME"])
            for pid, nm in zip(d.PLAYER_ID.astype(int), d.NAME):
                out.setdefault(int(pid), nm)
    return out


def team_map(season):
    g = _games(season)
    return {int(a): (h, w) for a, h, w in zip(g.GAME_ID, g.HOME, g.AWAY)}


def write(season, obj):
    OUT.mkdir(parents=True, exist_ok=True)
    js = json.dumps(obj, separators=(",", ":"))
    (OUT / f"wowy_{season}.js").write_text(
        f"(window.BOOKER_WOWY=window.BOOKER_WOWY||{{}})[{season}]={js};\n")
    print(f"  -> {OUT / f'wowy_{season}.js'} ({len(js) / 1e6:.2f} MB, {len(obj['teams'])} teams)")


def tot_path():                  # tracked in git (not the cache) so CI's live run has the lookback
    return Path(__file__).resolve().parent / "wowy_shooter_totals.csv"


def run(seasons):
    tp = tot_path()
    TOT = pd.read_csv(tp, dtype={"kind": str}) if tp.exists() else pd.DataFrame(columns=["shooter", "kind", "sum", "count", "season"])
    loaded = {}
    for s in seasons:
        print(f"season {s}")
        st, sh = load(s)
        loaded[s] = (st, sh)
        TOT = pd.concat([TOT[TOT.season != s], shooter_totals(sh, s)], ignore_index=True)
    TOT.to_csv(tp, index=False)                   # 2-season lookback for the live season in CI
    for s in seasons:
        st, sh = loaded[s]
        obj = build_season(s, st, sh, expected_pct(TOT, s), names_for(s), team_map(s))
        m = obj["matched3"]
        print(f"  {s}: 3PA matched to stints {m[0]:,}/{m[1]:,}")
        write(s, obj)
        obj = None
    if len(seasons) > 2:
        validate()


# ---------------------------------------------------------------- validation
def _onoff(r, V, adj):
    i = {k: j for j, k in enumerate(V)}
    n = len(V)
    on, off = r[1:1 + n], r[1 + n:1 + 2 * n]
    def net(x):
        if x[i["poss"]] <= 0:
            return np.nan
        pf, pa = x[i["pf"]], x[i["pa"]]
        if adj:
            pf, pa = pf - x[i["lf"]], pa - x[i["la"]]
        return 100 * (pf - pa) / x[i["poss"]]
    return net(on) - net(off), on[i["poss"]], off[i["poss"]]


def validate(min_poss=1500):
    """Year-to-year stability of on/off, raw vs luck-adjusted (same player, any team)."""
    seasons = sorted(int(re.search(r"(\d{4})", p).group(1)) for p in glob.glob(str(OUT / "wowy_*.js")))
    tab = {}
    for s in seasons:
        if s >= LIVE:
            continue
        txt = (OUT / f"wowy_{s}.js").read_text()
        obj = json.loads(txt[txt.index("=", txt.index("]")) + 1:].rstrip().rstrip(";"))
        V = obj["vals"]
        for t, d in obj["teams"].items():
            for r in d["players"]:
                raw, pon, poff = _onoff(r, V, False)
                adj, _, _ = _onoff(r, V, True)
                if pon >= min_poss and poff >= 500:
                    tab.setdefault(s, {})[r[0]] = (raw, adj)       # last team wins for traded players
    pairs = [(tab[s][p], tab[s + 1][p]) for s in tab if s + 1 in tab for p in tab[s] if p in tab[s + 1]]
    if not pairs:
        return
    a = np.array([[x[0][0], x[0][1], x[1][0], x[1][1]] for x in pairs], float)
    a = a[np.isfinite(a).all(1)]
    c = lambda i, j: float(np.corrcoef(a[:, i], a[:, j])[0, 1])
    res = {"n": int(len(a)), "min_poss": min_poss,
           "raw_to_next_raw": round(c(0, 2), 3), "adj_to_next_adj": round(c(1, 3), 3),
           "raw_to_next_raw_target": "how well this season's raw on/off predicts next season's raw on/off",
           "adj_to_next_raw": round(c(1, 2), 3),
           "sd_raw": round(float(a[:, 0].std()), 2), "sd_adj": round(float(a[:, 1].std()), 2)}
    res["seasons"] = [min(tab), max(tab) + 1]
    (CACHE / "wowy_validation.json").write_text(json.dumps(res, indent=1))
    (OUT / "wowy_meta.js").write_text("window.BOOKER_WOWY_META=" + json.dumps(
        {"validation": res, "seasons": seasons, "k3": K3, "kft": KFT}, separators=(",", ":")) + ";\n")
    print("validation:", res)


if __name__ == "__main__":
    arg = sys.argv[1] if len(sys.argv) > 1 else str(LIVE)
    if arg == "validate":
        validate()
    else:
        seasons = list(range(2015, LIVE + 1)) if arg == "all" else [int(x) for x in arg.split(",")]
        run(seasons)
