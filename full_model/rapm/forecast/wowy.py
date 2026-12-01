"""Luck-adjusted WOWY / lineup data from real lineups (the site's WOWY + lineup builder).

Output per team-season: every 5-man lineup the team used, split into competitive and garbage
time, with possessions, points for/against, shooting luck for/against, 3P detail and the
BOOKER talent on the floor. The site aggregates these rows for any on/off query: one player's
on/off, a pair's four states, "A and B on, C off", 2- to 5-man combos.

Shooting luck = points above expectation on each shot, by component:
  l3   3PA:  3 x (made - xFG). xFG = forecast.player_xfg: shot location / zone / action (corner vs
       above the break, catch vs pull-up) x the SHOOTER's own walk-forward skill, using only his
       shots on EARLIER dates. 2014-15 / 2015-16 have no xFG (it trains on prior seasons) and fall
       back to the shooter's pooled 3P% (3 seasons, shrunk K3 attempts to the league).
  l2   2PA:  2 x (made - xFG). Stored separately: defenses control 2P% much more than 3P% / FT%,
       so the default adjustment leaves twos alone ("all shots" is an option on the page).
  lft  FTA:  made - shooter's pooled FT% (KFT shrink). 2025-26 onward (the earlier shot feed
       has no free throws).
Garbage time = leverage < 0.15 at the stint's start (forecast.leverage.GARBAGE_LI, the same cut
as the game ratings and replacement level).
Talent on floor: qf / qa = possession-weighted sum of the five BOOKER ratings (net /100) for each
side (season BookerFormer ratings; the live season uses the in-season filter's latest values).

Shots -> lineups:
  2015-2025  shot chart mapped onto stints by game clock (START_SEC / END_SEC)
  2026       NBA play-by-play re-walked; shot chart joined on GAME_EVENT_ID = actionNumber
  2027       ESPN play-by-play re-walked; xFG from ESPN shot coordinates

    python -m forecast.wowy 2027      # live season (daily CI)
    python -m forecast.wowy all       # 2015-2027 (local: needs shot charts and pbp caches)
    python -m forecast.wowy validate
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
sys.path.insert(0, str(RAPM)); sys.path.insert(0, str(RAPM / "data_ingest"))

K3, KFT = 500.0, 100.0
LIVE = 2027
MISSING_Q = -1.5                 # BOOKER for an unrated player (deep bench / two-way)
VALS = ["poss", "pf", "pa", "l3f", "l3a", "l2f", "l2a", "lftf", "lfta",
        "a3f", "m3f", "x3f", "a3a", "m3a", "x3a", "qf", "qa", "hm", "ff", "fa"]
KEY = ["GAME_ID", "PERIOD", "H", "A"]


def _key(s):
    return tuple(sorted(int(x) for x in str(s).split(",") if x.strip()))


def _games(season):
    g = pd.read_csv(CACHE / f"games_{season}.csv")
    return g[g.SEASON_TYPE == "Regular Season"]


def _params():
    return json.load(open(CACHE / "player_xfg_params.json")) if (CACHE / "player_xfg_params.json").exists() \
        else {"sa": 0.2, "sd": 0.2, "decay": 0.7}


# ---------------------------------------------------------------- xFG per shot-chart row
def xfg_shotdetail(season):
    """Walk-forward player xFG for every row of shotdetail_{season}.csv (cached), or None."""
    p = CACHE / f"wowy_xfg_{season}.parquet"
    if p.exists():
        return pd.read_parquet(p).xfg.to_numpy()
    if season < 2017:
        return None
    from forecast import player_xfg as px
    pr = _params()
    test = px.nba_shots(season)
    prior, _ = px.fit_prior(px.training_frame(season, pr["decay"]), pr["sa"], pr["sd"])
    x = px.walk_forward(test, prior, pr["sa"], pr["sd"], use_player=True)
    pd.DataFrame({"xfg": x.astype("float32")}).to_parquet(p)
    print(f"  {season}: xFG fit for {len(x):,} shots")
    return x


# ---------------------------------------------------------------- per-season loaders
# stints: GAME_ID, PERIOD, H, A, POSS, HOME_PTS, AWAY_PTS, DURATION_SECONDS[, START_SEC] (game order)
# shots : GAME_ID, PERIOD, H, A, side, shooter, kind ('3' | '2' | 'FT'), made, xfg (NaN = none)
SHOT_COLS = ["GAME_ID", "PERIOD", "H", "A", "side", "shooter", "kind", "made", "xfg"]


def load_clock_mapped(season):
    st = pd.read_csv(CACHE / f"stints_{season}.csv")
    st = st[st.GAME_ID.isin(_games(season).GAME_ID)].reset_index(drop=True)
    st["H"] = st.HOME_LINEUP.map(_key); st["A"] = st.AWAY_LINEUP.map(_key)
    sh = pd.read_csv(CACHE / f"shotdetail_{season}.csv",
                     usecols=["GAME_ID", "PERIOD", "MINUTES_REMAINING", "SECONDS_REMAINING",
                              "SHOT_TYPE", "SHOT_MADE_FLAG", "PLAYER_ID"])
    x = xfg_shotdetail(season)
    sh["xfg"] = x if x is not None else np.nan
    sh["t"] = sh.MINUTES_REMAINING * 60 + sh.SECONDS_REMAINING
    sh["kind"] = np.where(sh.SHOT_TYPE.str.startswith("3"), "3", "2")
    rows = []
    idx = {k: g for k, g in st.groupby(["GAME_ID", "PERIOD"])}
    for (gid, per), g in sh.groupby(["GAME_ID", "PERIOD"]):
        s = idx.get((gid, per))
        if s is None:
            continue
        start, end, ii = s.START_SEC.to_numpy(float), s.END_SEC.to_numpy(float), s.index.to_numpy()
        for t, made, pid, kind, xf in zip(g.t.to_numpy(float), g.SHOT_MADE_FLAG.to_numpy(), g.PLAYER_ID.to_numpy(),
                                          g.kind.to_numpy(), g.xfg.to_numpy(float)):
            hit = np.where((end <= t) & (t < start))[0]       # shot at a sub's clock -> outgoing lineup
            if not len(hit):
                hit = np.where(t == start)[0]
            if not len(hit):
                continue
            i = ii[hit[0]]
            H, A = st.at[i, "H"], st.at[i, "A"]
            side = "home" if pid in H else "away" if pid in A else None
            if side:
                rows.append((gid, per, H, A, side, int(pid), kind, int(made), xf))
    shots = pd.DataFrame(rows, columns=SHOT_COLS)
    print(f"  {season}: {len(shots):,} of {len(sh):,} FGA tied to a lineup ({len(shots) / max(len(sh), 1):.1%}); "
          f"xFG {'yes' if x is not None else 'no (shooter 3P% fallback)'}")
    return st, shots


def load_nba_pbp_2026():
    import fetch_nba_2026 as F
    import pbpv3
    G = _games(2026)
    sd = pd.read_csv(CACHE / "shotdetail_2026.csv", usecols=["GAME_ID", "GAME_EVENT_ID"])
    x = xfg_shotdetail(2026)
    XF = dict(zip(zip(sd.GAME_ID.astype(int), sd.GAME_EVENT_ID.astype(int)), x)) if x is not None else {}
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
        st_all.append(st)
        raw = raw.assign(EVENTNUM=raw.actionNumber.astype(int))
        fg = raw.isFieldGoal.astype(int) == 1
        isft = raw.actionType.astype(str) == "Free Throw"
        rs = raw[fg | isft]
        ft = isft[rs.index].to_numpy()
        made = np.where(ft, ~rs.description.astype(str).str.upper().str.startswith("MISS"), rs.shotResult.astype(str) == "Made")
        kind = np.where(ft, "FT", np.where(rs.shotValue.astype(int) == 3, "3", "2"))
        xf = [np.nan if f else XF.get((int(r.GAME_ID), int(e)), np.nan) for f, e in zip(ft, rs.EVENTNUM)]
        info = pd.DataFrame({"EVENTNUM": rs.EVENTNUM, "shooter": rs.personId.astype(int), "kind": kind,
                             "made": made.astype(int), "xfg": xf})
        ev = w[["EVENTNUM", "PERIOD", "HOME5", "AWAY5"]].merge(info, on="EVENTNUM")
        for e in ev.itertuples():
            H, A = tuple(sorted(int(v) for v in e.HOME5)), tuple(sorted(int(v) for v in e.AWAY5))
            side = "home" if e.shooter in H else "away" if e.shooter in A else None
            if side and len(H) == 5 and len(A) == 5:
                sh_all.append((int(r.GAME_ID), int(e.PERIOD), H, A, side, int(e.shooter), e.kind, int(e.made), e.xfg))
    shots = pd.DataFrame(sh_all, columns=SHOT_COLS)
    print(f"  2026: {len(st_all)} games re-walked, {len(shots):,} FGA/FTA tied to lineups, "
          f"xFG on {shots[shots.kind != 'FT'].xfg.notna().mean():.1%} of FGA")
    return pd.concat(st_all, ignore_index=True), shots


def load_espn(season):
    import fetch_espn_season as E
    from forecast import player_xfg as px
    from forecast import game_shots as gs
    G = _games(season)
    G = G[G.ESPN_ID.notna()]
    idmap = E.IdMap(season)
    st_all, sh_all, fga = [], [], []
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
        st_all.append(st)
        info = {}
        for k, pl in enumerate(j.get("plays", [])):
            t = pl["type"]["text"]
            made = int(bool(pl.get("scoringPlay")))
            if "Free Throw" in t:
                info[2 * k + 1] = ("FT", made, None)
            elif pl.get("shootingPlay") and pl.get("pointsAttempted") in (2, 3):
                c = pl.get("coordinate") or {}
                xy = (c.get("x"), c.get("y"))
                ok = None not in xy and abs(xy[0]) < 1000 and abs(xy[1]) < 1000
                info[2 * k + 1] = (str(pl["pointsAttempted"]), made,
                                   (float(xy[0]) - gs.HOOP_X, float(xy[1]) - gs.HOOP_Y, t) if ok else None)
        for e in ev[ev.EVENTNUM.isin(list(info))].itertuples():
            kind, made, geo = info[e.EVENTNUM]
            H, A = tuple(sorted(e.HOME5)), tuple(sorted(e.AWAY5))
            side = "home" if e.P1 in H else "away" if e.P1 in A else None
            if side and len(H) == 5 and len(A) == 5:
                sh_all.append([int(r.GAME_ID), int(e.PERIOD), H, A, side, int(e.P1), kind, made, np.nan])
                if geo:
                    fga.append((len(sh_all) - 1, geo[0], geo[1], int(kind == "3"), geo[2], made, int(e.P1), int(r.GAME_ID), r.DATE))
    shots = pd.DataFrame(sh_all, columns=SHOT_COLS)
    prior, pr = px.load_prior(season)
    if prior is not None and fga:
        cols = list(zip(*fga))
        fr = px._frame(season, *cols[1:])
        x = px.walk_forward(fr, prior, pr["sa"], pr["sd"], use_player=True)
        shots.loc[list(cols[0]), "xfg"] = x
    print(f"  {season}: {len(st_all)} games walked, {len(shots):,} FGA/FTA tied to lineups, "
          f"xFG on {shots[shots.kind != 'FT'].xfg.notna().mean():.1%} of FGA")
    return pd.concat(st_all, ignore_index=True), shots


def load(season):
    if season == 2026:
        return load_nba_pbp_2026()
    if season >= 2027:
        return load_espn(season)
    return load_clock_mapped(season)


# ---------------------------------------------------------------- expected shooting
def shooter_totals(shots, season):
    s = shots[shots.kind.isin(["3", "FT"])]
    g = s.groupby(["shooter", "kind"]).made.agg(["sum", "count"]).reset_index()
    g["season"] = season
    return g


def expected_pct(tot, season):
    """Shooter -> pooled 3P% / FT% over season-2..season, shrunk to the league rate."""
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


# ---------------------------------------------------------------- BOOKER talent on floor
def ratings(season):
    if season >= LIVE:
        d = pd.read_parquet(CACHE / f"seq_players_{season}.parquet")
        today = dt.date.today().isoformat()
        d = d[d.date.astype(str) <= today].sort_values("date").groupby("PLAYER_ID").tail(1)
        return {int(p): float(o + dd) for p, o, dd in zip(d.PLAYER_ID, d.o, d.d)}
    b = pd.read_csv(RAPM / "booker_bookerformer_ratings.csv")
    b = b[b.season == season]
    return {int(p): float(v) for p, v in zip(b.PLAYER_ID, b.booker_score)} if len(b) else {}


# ---------------------------------------------------------------- aggregation
def build_season(season, stints, shots, X, names, team_of_game, R):
    from forecast import leverage as lev
    stints = stints.reset_index(drop=True)
    garb = lev.stints_li(stints) < lev.GARBAGE_LI
    stints["garb"] = garb.astype(int)
    shots = shots.copy()
    lg3, d3 = X.get("3", (np.nan, {}))
    lgft, dft = X.get("FT", (np.nan, {}))
    exp = np.where(shots.kind == "FT", [dft.get(s, lgft) for s in shots.shooter],
                   np.where(shots.kind == "3", [d3.get(s, lg3) for s in shots.shooter], np.nan))
    exp = np.where(shots.kind != "FT", np.where(shots.xfg.notna(), shots.xfg, exp), exp)
    shots["exp"] = exp
    val = np.where(shots.kind == "3", 3.0, np.where(shots.kind == "2", 2.0, 1.0))
    shots["luck"] = np.where(np.isfinite(exp), val * (shots.made - exp), 0.0)
    for k, c in (("3", "l3"), ("2", "l2"), ("FT", "lft")):
        shots[c] = np.where(shots.kind == k, shots.luck, 0.0)
    is3 = shots.kind == "3"
    shots["a3"] = is3.astype(float); shots["m3"] = shots.made * is3
    shots["x3"] = np.where(is3 & np.isfinite(exp), exp, 0.0)
    # stint garbage flag onto shots (first stint with that key in the period)
    gk = stints.drop_duplicates(KEY)[KEY + ["garb"]]
    S = stints.groupby(KEY + ["garb"], sort=False)[["POSS", "HOME_PTS", "AWAY_PTS"]].sum().reset_index()
    for side in ("home", "away"):
        a = shots[shots.side == side].groupby(KEY)[["l3", "l2", "lft", "a3", "m3", "x3"]].sum()
        a.columns = [f"{c}_{side}" for c in a.columns]
        a = a.reset_index().merge(gk, on=KEY, how="inner")
        S = S.merge(a, on=KEY + ["garb"], how="left")
    S = S.fillna(0.0)
    try:                                  # stint-level table for research (forecast/lineup_fit.py)
        D_ = S[["GAME_ID", "PERIOD", "garb", "POSS", "HOME_PTS", "AWAY_PTS", "l3_home", "lft_home", "l3_away", "lft_away"]].copy()
        D_["H"] = S.H.map(lambda t: ",".join(map(str, t))); D_["A"] = S.A.map(lambda t: ",".join(map(str, t)))
        D_.to_parquet(CACHE / f"wowy_stints_{season}.parquet")
    except Exception as e:                # noqa: BLE001
        print("  stint dump failed:", e)
    q = lambda five: sum(R.get(p, MISSING_Q) for p in five)
    S["qH"] = S.H.map(q) * S.POSS; S["qA"] = S.A.map(q) * S.POSS
    FX, fitm = fit_vectors(season)              # latent lineup fit (forecast/lineup_fit.py), pts/100
    if fitm is not None:
        from forecast.lineup_fit import five_fit
        Sm = np.array(fitm["S"]); nf = len(fitm["feats"]); zero = np.zeros(nf)
        cache_f = {}
        def ff(five):
            if five not in cache_f:
                cache_f[five] = float(five_fit(np.array([FX.get(p, zero) for p in five]), Sm))
            return cache_f[five]
        S["fH"] = S.H.map(ff) * S.POSS; S["fA"] = S.A.map(ff) * S.POSS
    else:
        S["fH"] = 0.0; S["fA"] = 0.0
    home_t = S.GAME_ID.map(lambda g: team_of_game.get(g, ("?", "?"))[0])
    away_t = S.GAME_ID.map(lambda g: team_of_game.get(g, ("?", "?"))[1])

    def side(me, op, team):
        m, o = ("home", "away") if me == "H" else ("away", "home")
        return pd.DataFrame({"team": team, "five": S[me], "garb": S.garb, "poss": S.POSS,
                             "pf": S["HOME_PTS" if me == "H" else "AWAY_PTS"], "pa": S["AWAY_PTS" if me == "H" else "HOME_PTS"],
                             "l3f": S[f"l3_{m}"], "l3a": S[f"l3_{o}"], "l2f": S[f"l2_{m}"], "l2a": S[f"l2_{o}"],
                             "lftf": S[f"lft_{m}"], "lfta": S[f"lft_{o}"],
                             "a3f": S[f"a3_{m}"], "m3f": S[f"m3_{m}"], "x3f": S[f"x3_{m}"],
                             "a3a": S[f"a3_{o}"], "m3a": S[f"m3_{o}"], "x3a": S[f"x3_{o}"],
                             "qf": S[f"q{me}"], "qa": S[f"q{op}"], "hm": S.POSS * (1.0 if me == "H" else -1.0),
                             "ff": S[f"f{me}"], "fa": S[f"f{op}"]})
    L = pd.concat([side("H", "A", home_t), side("A", "H", away_t)], ignore_index=True)
    L = L[L.team != "?"]
    L = L.groupby(["team", "five", "garb"], sort=False)[VALS].sum().reset_index()
    teams = {}
    for team, g in L.groupby("team"):
        roster = sorted({p for f in g.five for p in f})
        ix = {p: i for i, p in enumerate(roster)}
        rows = [[ix[p] for p in f] + [int(gb)] + [round(float(v), 2 if k.startswith("l") else 1) for k, v in zip(VALS, vv)]
                for f, gb, vv in zip(g.five, g.garb, g[VALS].to_numpy(float))]
        rows.sort(key=lambda r: -r[6])
        teams[team] = {"roster": roster, "lineups": rows}
    pl_names = {str(p): names.get(p, str(p)) for t in teams.values() for p in t["roster"]}
    rat = {str(p): round(R[p], 2) for t in teams.values() for p in t["roster"] if p in R}
    has_x = bool(shots[shots.kind != "FT"].xfg.notna().mean() > 0.5)
    cal = calibrate(teams)
    fit_obj = None
    if fitm is not None:
        roster = {p for t in teams.values() for p in t["roster"]}
        fit_obj = {"feats": fitm["feats"], "beta": fitm["beta"], "S": fitm["S"], "skillSeason": season - 1,
                   "X": {str(p): [round(float(v), 2) for v in FX[p]] for p in roster if p in FX}}
    return {"season": season, "asOf": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "vals": VALS, "xfg": has_x, "ftLuck": "FT" in X,
            "lg3": round(float(lg3), 4) if np.isfinite(lg3) else None,
            "lgFT": round(float(lgft), 4) if np.isfinite(lgft) else None,
            "garbShare": round(float(stints.POSS[garb].sum() / stints.POSS.sum()), 4),
            "names": pl_names, "booker": rat, "cal": cal, "fit": fit_obj, "teams": teams}


# ---------------------------------------------------------------- synergy: calibrated 10-player expectation
def _rows(teams, comp=True):
    """Competitive lineup rows across the league -> (team, matrix of vals, five-index array)."""
    for t, d in teams.items():
        r = np.array([x for x in d["lineups"] if not (comp and x[5])], float)
        if len(r):
            yield t, d, r


def _adj_margin(V):
    i = {k: j for j, k in enumerate(VALS)}
    return (V[:, i["pf"]] - V[:, i["l3f"]] - V[:, i["lftf"]]) - (V[:, i["pa"]] - V[:, i["l3a"]] - V[:, i["lfta"]])


def fit_vectors(season):
    """Previous-season skill vectors (as the lineup-fit model was validated) + the model, or (None, None)."""
    try:
        from forecast import lineup_fit as lf
        m = lf.load_model()
        if m is None:
            return {}, None
        tracked = Path(__file__).resolve().parent / f"lineup_fit_skills_{season - 1}.csv"
        Z = pd.read_csv(tracked, index_col=0) if tracked.exists() else lf.skills(season - 1)
        return {int(p): Z.loc[p, m["feats"]].to_numpy(float) for p in Z.index}, m
    except Exception as e:                      # noqa: BLE001
        print("  lineup fit unavailable:", e)
        return {}, None


def _fit_margin(V):
    i = {k: j for j, k in enumerate(VALS)}
    return (V[:, i["ff"]] - V[:, i["fa"]]) / 100.0 if "ff" in i else 0.0


def calibrate(teams):
    """Expected margin of a lineup row = k x (talent own - opp) + h x home share, fit by possession-weighted
    least squares on competitive luck-adjusted margins (BOOKER ratings are shrunk, so k is not 1).
    Also the noise constant c (var of a row's net /100 ~ tau2 + c/poss) and the true spread of
    lineup and pair synergy (method of moments), used to shrink what the page shows."""
    i = {k: j for j, k in enumerate(VALS)}
    X, Y, P = [], [], []
    for _, _, r in _rows(teams):
        V = r[:, 6:]; p = V[:, i["poss"]]
        X.append(np.c_[(V[:, i["qf"]] - V[:, i["qa"]]) / np.maximum(p, 1e-9), V[:, i["hm"]] / np.maximum(p, 1e-9)])
        Y.append(100 * (_adj_margin(V) - _fit_margin(V)) / np.maximum(p, 1e-9)); P.append(p)
    X, Y, P = np.vstack(X), np.concatenate(Y), np.concatenate(P)
    m = P > 0
    X, Y, P = X[m], Y[m], P[m]
    w = P
    k, h = np.linalg.lstsq(X * np.sqrt(w)[:, None], Y * np.sqrt(w), rcond=None)[0]
    res = Y - X @ np.array([k, h])
    # noise: E[res^2] = tau2 + c / poss  (WLS of res^2 on 1/poss, rows with 5+ poss)
    sel = P >= 5
    A = np.c_[np.ones(sel.sum()), 1 / P[sel]]
    tau2, c = np.linalg.lstsq(A * np.sqrt(P[sel])[:, None], res[sel] ** 2 * np.sqrt(P[sel]), rcond=None)[0]
    c = float(max(c, 1000.0))
    cal = {"k": round(float(k), 4), "hca": round(float(h), 3), "c": round(c, 1), "tau2_row": round(float(max(tau2, 0.0)), 2)}
    # pair synergy (difference in differences of residual rates), its spread across the league
    d_all, se_all = [], []
    for t, d, r in _rows(teams):
        for a, b, did, se, _ in pair_synergy(d, r, cal):
            d_all.append(did); se_all.append(se)
    d_all, se_all = np.array(d_all), np.array(se_all)
    ok = np.isfinite(d_all) & (se_all < 12)
    cal["tau2_pair"] = round(float(max(np.var(d_all[ok]) - np.mean(se_all[ok] ** 2), 0.25)), 2) if ok.sum() > 50 else 1.0
    cal["n_pair"] = int(ok.sum())
    return cal


def pair_synergy(d, r, cal, min_state=40.0):
    """[(a, b, synergy, se, (poss of the 4 states))] for roster pairs with min_state poss in every state."""
    i = {k: j for j, k in enumerate(VALS)}
    V = r[:, 6:]; p = V[:, i["poss"]]
    exp = (cal["k"] * (V[:, i["qf"]] - V[:, i["qa"]]) + cal["hca"] * V[:, i["hm"]]) / 100.0 + _fit_margin(V)
    R = _adj_margin(V) - exp                       # residual points
    n = len(d["roster"])
    M = np.zeros((len(r), n))
    for j in range(5):
        M[np.arange(len(r)), r[:, j].astype(int)] = 1.0
    onP, onR = M.T @ p, M.T @ R
    bP, bR = M.T @ (M * p[:, None]), M.T @ (M * R[:, None])
    TP, TR = p.sum(), R.sum()
    out = []
    for a in range(n):
        for b in range(a + 1, n):
            ps = np.array([bP[a, b], onP[a] - bP[a, b], onP[b] - bP[a, b], TP - onP[a] - onP[b] + bP[a, b]])
            if ps.min() < min_state:
                continue
            rs = np.array([bR[a, b], onR[a] - bR[a, b], onR[b] - bR[a, b], TR - onR[a] - onR[b] + bR[a, b]])
            rate = 100 * rs / ps
            did = rate[0] - rate[1] - rate[2] + rate[3]
            se = float(np.sqrt(np.sum(cal["c"] / ps)))
            out.append((d["roster"][a], d["roster"][b], float(did), se, ps))
    return out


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
    (OUT / f"wowy_{season}.js").write_text(f"(window.BOOKER_WOWY=window.BOOKER_WOWY||{{}})[{season}]={js};\n")
    print(f"  -> wowy_{season}.js ({len(js) / 1e6:.2f} MB, {sum(len(t['lineups']) for t in obj['teams'].values()):,} lineup rows)")


def tot_path():                  # tracked in git (not the cache) so CI's live run has the lookback
    return Path(__file__).resolve().parent / "wowy_shooter_totals.csv"


def run(seasons):
    tp = tot_path()
    TOT = pd.read_csv(tp, dtype={"kind": str}) if tp.exists() else pd.DataFrame(columns=["shooter", "kind", "sum", "count", "season"])
    loaded = {}
    for s in seasons:
        print(f"season {s}", flush=True)
        st, sh = load(s)
        loaded[s] = (st, sh)
        TOT = pd.concat([TOT[TOT.season != s], shooter_totals(sh, s)], ignore_index=True)
    TOT.to_csv(tp, index=False)
    for s in seasons:
        st, sh = loaded.pop(s)
        write(s, build_season(s, st, sh, expected_pct(TOT, s), names_for(s), team_map(s), ratings(s)))
    if len(seasons) > 2:
        validate()


# ---------------------------------------------------------------- validation
def _read(s):
    txt = (OUT / f"wowy_{s}.js").read_text()
    return json.loads(txt[txt.index("=", txt.index("]")) + 1:].rstrip().rstrip(";"))


def player_onoff(obj, comp_only, mode):
    """{pid: (onoff, poss_on, poss_off)} on the player's main team. mode: raw | adj | all."""
    V = obj["vals"]; ix = {k: 5 + 1 + i for i, k in enumerate(V)}
    out = {}
    for t, d in obj["teams"].items():
        rows = np.array([r for r in d["lineups"] if not (comp_only and r[5])], float)
        if not len(rows):
            continue
        def pts(r, side):
            p = r[:, ix["pf" if side == "f" else "pa"]].copy()
            if mode in ("adj", "all"):
                p -= r[:, ix["l3" + side]] + r[:, ix["lft" + side]]
            if mode == "all":
                p -= r[:, ix["l2" + side]]
            return p
        poss, net = rows[:, ix["poss"]], pts(rows, "f") - pts(rows, "a")
        T_p, T_n = poss.sum(), net.sum()
        for i, pid in enumerate(d["roster"]):
            on = (rows[:, :5] == i).any(1)
            po, pf = poss[on].sum(), T_p - poss[on].sum()
            if po <= 0 or pf <= 0:
                continue
            v = 100 * net[on].sum() / po - 100 * (T_n - net[on].sum()) / pf
            if pid not in out or po > out[pid][1]:
                out[pid] = (v, po, pf)
    return out


def validate(min_poss=1500):
    seasons = sorted(int(re.search(r"wowy_(\d{4})", p).group(1)) for p in glob.glob(str(OUT / "wowy_2*.js")))
    seasons = [s for s in seasons if s < LIVE]
    T = {}
    for s in seasons:
        o = _read(s)
        for comp in (False, True):
            for mode in ("raw", "adj", "all"):
                T[(s, comp, mode)] = player_onoff(o, comp, mode)
    res = {"min_poss": min_poss, "seasons": [seasons[0], seasons[-1]], "target": "next season's raw on/off, all possessions"}
    tgt = {s: T[(s, False, "raw")] for s in seasons}
    for comp in (False, True):
        for mode in ("raw", "adj", "all"):
            a = []
            for s in seasons[:-1]:
                X, Y = T[(s, comp, mode)], tgt[s + 1]
                a += [(X[p][0], Y[p][0]) for p in X if p in Y and X[p][1] >= min_poss and X[p][2] >= 500
                      and Y[p][1] >= min_poss and Y[p][2] >= 500]
            a = np.array(a)
            res[f"{'comp' if comp else 'all'}_{mode}"] = {"r": round(float(np.corrcoef(a[:, 0], a[:, 1])[0, 1]), 3), "n": int(len(a))}
    res["synergy"] = validate_synergy(seasons)
    (CACHE / "wowy_validation.json").write_text(json.dumps(res, indent=1))
    (OUT / "wowy_meta.js").write_text("window.BOOKER_WOWY_META=" + json.dumps(
        {"validation": res, "seasons": sorted(seasons + [LIVE]), "k3": K3, "kft": KFT}, separators=(",", ":")) + ";\n")
    print("validation:", json.dumps(res))


def validate_synergy(seasons, min_state=150.0):
    """Does pair synergy repeat? Same two players, same team, consecutive seasons."""
    P = {}
    for s in seasons:
        o = _read(s)
        if "cal" not in o:
            continue
        for t, d, r in _rows(o["teams"]):
            for a, b, did, se, ps in pair_synergy(d, r, o["cal"], min_state):
                P[(s, t, a, b)] = (did, se, o["cal"]["tau2_pair"])
    x = [(v, P[(s + 1, t, a, b)]) for (s, t, a, b), v in P.items() if (s + 1, t, a, b) in P]
    if len(x) < 30:
        return {"n": len(x)}
    A = np.array([[u[0], w[0], u[1], u[2]] for u, w in x])
    r = float(np.corrcoef(A[:, 0], A[:, 1])[0, 1])
    shr = A[:, 0] * A[:, 3] / (A[:, 3] + A[:, 2] ** 2)
    slope = float(np.polyfit(shr, A[:, 1], 1)[0])
    # expected yoy r if the true synergy were fixed: tau2 / sqrt((tau2+se1^2)(tau2+se2^2)) (mean)
    return {"n": int(len(A)), "min_state_poss": min_state, "yoy_r": round(r, 3),
            "shrunk_slope_next": round(slope, 2), "tau2_mean": round(float(A[:, 3].mean()), 2),
            "se_mean": round(float(A[:, 2].mean()), 2)}


if __name__ == "__main__":
    arg = sys.argv[1] if len(sys.argv) > 1 else str(LIVE)
    if arg == "validate":
        validate()
    else:
        run(list(range(2015, LIVE + 1)) if arg == "all" else [int(x) for x in arg.split(",")])
