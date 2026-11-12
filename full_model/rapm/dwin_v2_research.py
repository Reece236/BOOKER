"""deserved-to-win v2 research / validation on 2024-25 (season 2025).

Pre-registration: docs/preregistrations/2026-11-12-deserved-win-v2.md (FROZEN).

All models fit on seasons < 2025 only, then walk-forward within 2025:
  xFG   : forecast.player_xfg  (prior from seasons < 2025, walk_forward in 2025)  -- reused, not re-implemented
  P(OREB): game_shots-style hierarchical table on 2023-24 pbp (shufinskiy nbastats_2023) + shotdetail_2024
  FT%   : per shooter, box_games seasons < 2025 (recency-weighted) shrunk to league (K=100) + 2025 earlier games (walk-forward)
  2nd-chance pts: empirical per-OREB points distribution from 2023-24 pbp

Then the pre-registered test: second-half (>= median date) regular-season games, season-to-date team
averages of each measure, one-variable logistic on home-minus-away, fit on the first half of the
second-half games, scored on the rest; game bootstrap 2000 for paired log-loss diffs.

Run: OMP_NUM_THREADS=4 ../../.venv_rapm/bin/python dwin_v2_research.py
"""
from __future__ import annotations

import sys
import numpy as np
import pandas as pd
from pathlib import Path

from forecast import game_shots as gs
from forecast import player_xfg as px

CACHE = gs.CACHE
SEASON = 2025
PRIOR_PBP = CACHE / "_tmp_pbp" / "nbastats_2023.csv"   # 2023-24 play-by-play (shufinskiy year 2023)
PRIOR_SD_SEASON = 2024                                  # shotdetail_2024 == 2023-24 shot chart
K_FT = 100.0
FT_DECAY = 0.7                                          # "weighted toward recent" (pre-reg); value chosen = player_xfg DECAY
SIMS = 20000
SC_CAP = 10                                             # max events scanned past an OREB within a possession is unbounded; period guard only


# ------------------------------------------------------------------ P(OREB) table (seasons < 2025)
def build_oreb_table():
    pbp = pd.read_csv(PRIOR_PBP, usecols=["GAME_ID", "EVENTNUM", "EVENTMSGTYPE", "PERSON1TYPE"])
    pbp = pbp.sort_values(["GAME_ID", "EVENTNUM"])
    side = pbp.PERSON1TYPE.map({2: "H", 4: "H", 3: "A", 5: "A"})
    nxt_type = pbp.groupby("GAME_ID").EVENTMSGTYPE.shift(-1)
    nxt_side = side.groupby(pbp.GAME_ID).shift(-1)
    miss = pbp[(pbp.EVENTMSGTYPE == 2) & (nxt_type == 4) & side.notna() & nxt_side.notna()].copy()
    miss["oreb"] = (side[miss.index] == nxt_side[miss.index]).astype(int)
    sd = gs._shotdetail(PRIOR_SD_SEASON)
    m = miss.merge(sd, left_on=["GAME_ID", "EVENTNUM"], right_on=["GAME_ID", "GAME_EVENT_ID"])
    tab = gs._table([gs.keys(a, b, c, d) + (int(o),)
                     for a, b, c, d, o in zip(m.lx, m.ly, m.is3, m.ACTION_TYPE, m.oreb)], gs.K_OREB)
    print(f"P(OREB) table: {tab['n']:,} rebounded misses (2023-24)")
    return tab


# ------------------------------------------------------------------ 2nd-chance points distribution (seasons < 2025)
def second_chance_dist():
    """Per OREB, points scored by the offense on the possession that follows it, until the defense gets the ball."""
    pbp = pd.read_csv(PRIOR_PBP, usecols=["GAME_ID", "EVENTNUM", "EVENTMSGTYPE", "PERSON1TYPE",
                                          "HOMEDESCRIPTION", "VISITORDESCRIPTION"])
    pbp = pbp.sort_values(["GAME_ID", "EVENTNUM"]).reset_index(drop=True)
    side = pbp.PERSON1TYPE.map({2: "H", 4: "H", 3: "A", 5: "A"}).values
    et = pbp.EVENTMSGTYPE.values
    gid = pbp.GAME_ID.values
    hdesc = pbp.HOMEDESCRIPTION.fillna("").values
    vdesc = pbp.VISITORDESCRIPTION.fillna("").values
    n = len(pbp)
    # offensive rebound = rebound (type 4) whose side == side of the immediately preceding miss (type 2)
    out = []
    for i in range(n):
        if et[i] != 4 or side[i] is None or pd.isna(side[i]):
            continue
        # preceding event must be a miss by the same team and same game
        if i == 0 or gid[i - 1] != gid[i] or et[i - 1] != 2 or side[i - 1] != side[i]:
            continue
        T = side[i]
        pts = 0
        j = i + 1
        while j < n and gid[j] == gid[i]:
            s, e = side[j], et[j]
            desc = hdesc[j] if T == "H" else vdesc[j]
            if e == 13:  # end of period
                break
            if e == 1:  # made FG
                if s == T:
                    pts += 3 if "3PT" in desc else 2
                    # possession continues only for a trailing and-1 FT; keep scanning, but opponent ball soon
                else:
                    break
            elif e == 3:  # free throw
                if s == T:
                    if "MISS" not in desc:
                        pts += 1
                else:
                    break
            elif e == 4:  # rebound
                if s != T:
                    break  # defensive rebound -> defense has the ball
            elif e == 5:  # turnover
                if s == T:
                    break
                else:
                    break  # opponent turnover also means ball changed hands
            elif e == 2:  # another miss
                if s != T:
                    break
            j += 1
        out.append(pts)
    arr = np.array(out, dtype=float)
    print(f"2nd-chance pts: {len(arr):,} OREB possessions (2023-24), mean {arr.mean():.3f} pts")
    return arr


# ------------------------------------------------------------------ FT% walk-forward per shooter
def build_ft_rate():
    bx = pd.read_parquet(CACHE / "box_games.parquet")
    prior = bx[bx.season < SEASON]
    lg = prior.ftm.sum() / prior.fta.sum()
    w = FT_DECAY ** (SEASON - 1 - prior.season)
    pm = prior.assign(wftm=prior.ftm * w, wfta=prior.fta * w).groupby("PLAYER_ID")[["wftm", "wfta"]].sum()
    prior_ftm = pm.wftm.to_dict()
    prior_fta = pm.wfta.to_dict()
    cur = bx[bx.season == SEASON].merge(
        pd.read_csv(CACHE / f"games_{SEASON}.csv")[["GAME_ID", "DATE"]], on="GAME_ID", how="left")
    cur = cur.sort_values("DATE")
    print(f"FT%: league {lg:.3f}; {len(prior_ftm):,} shooters with prior-season FTs")

    def rate(pid, date):
        pm_ = prior_ftm.get(pid, 0.0)
        pa_ = prior_fta.get(pid, 0.0)
        c = cur[(cur.PLAYER_ID == pid) & (cur.DATE < date)]
        return (pm_ + c.ftm.sum() + K_FT * lg) / (pa_ + c.fta.sum() + K_FT)

    # precompute per (pid, game-date) to avoid repeated scans
    cache = {}

    def cached_rate(pid, date):
        k = (pid, date)
        if k not in cache:
            cache[k] = rate(pid, date)
        return cache[k]

    return cached_rate, lg


# ------------------------------------------------------------------ per-game shot lists + FT from 2025 pbp
def load_games_shots(xmap, oreb_tab):
    pbp = pd.read_csv(CACHE / f"nbastats_{SEASON}.csv",
                      usecols=["GAME_ID", "EVENTNUM", "EVENTMSGTYPE", "PERSON1TYPE", "PLAYER1_ID",
                               "HOMEDESCRIPTION", "VISITORDESCRIPTION"])
    pbp = pbp[pbp.GAME_ID.astype(str).str.startswith("224")]  # regular season only
    pbp = pbp.sort_values(["GAME_ID", "EVENTNUM"]).reset_index(drop=True)
    sd = pd.read_csv(CACHE / f"shotdetail_{SEASON}.csv",
                     usecols=["GAME_ID", "GAME_EVENT_ID", "ACTION_TYPE", "SHOT_TYPE", "LOC_X", "LOC_Y"])
    sd["lx"], sd["ly"] = sd.LOC_X / 10.0, sd.LOC_Y / 10.0
    sd["is3"] = (sd.SHOT_TYPE == "3PT Field Goal").astype(int)
    sdm = {(int(g), int(e)): (lx, ly, i3, act)
           for g, e, lx, ly, i3, act in zip(sd.GAME_ID, sd.GAME_EVENT_ID, sd.lx, sd.ly, sd.is3, sd.ACTION_TYPE)}

    side_map = {2: "home", 4: "home", 3: "away", 5: "away"}
    games = {}
    gids = pbp.GAME_ID.values
    et = pbp.EVENTMSGTYPE.values
    p1t = pbp.PERSON1TYPE.values
    pid = pbp.PLAYER1_ID.values
    evn = pbp.EVENTNUM.values
    hdesc = pbp.HOMEDESCRIPTION.fillna("").values
    vdesc = pbp.VISITORDESCRIPTION.fillna("").values
    n = len(pbp)

    for g in np.unique(gids):
        sel = np.where(gids == g)[0]
        shots = {"home": [], "away": []}
        ft = {"home": {}, "away": {}}  # pid -> [ftm, fta]
        # walk the possession for second-chance tagging
        oreb_pending = {"home": False, "away": False}
        last_poss = None
        for k in sel:
            s = side_map.get(p1t[k])
            e = et[k]
            if e == 4:  # rebound: offensive if same side as previous miss (handled via pending)
                # determine if this rebound is offensive: previous event a miss by same side
                kk = k - 1
                if kk >= 0 and gids[kk] == g and et[kk] == 2 and side_map.get(p1t[kk]) == s and s is not None:
                    oreb_pending[s] = True
                else:
                    # defensive rebound: clears pending for both
                    oreb_pending = {"home": False, "away": False}
                continue
            if e in (1, 2):  # FGA
                if s is None:
                    continue
                feat = sdm.get((int(g), int(evn[k])))
                if feat is None:
                    continue
                lx, ly, i3, act = feat
                kkey = gs.keys(lx, ly, i3, act)
                xfg = xmap.get((int(g), int(evn[k])))
                if xfg is None:
                    xfg = gs.prob(oreb_tab, kkey)  # fallback (shouldn't happen)
                    xfg = float(np.clip(gs.prob({"p0": {}, "p1": {}, "p2": {}}, kkey), 0.005, 0.995))
                made = (e == 1)
                sc = oreb_pending[s]  # second-chance if an OREB by this team is pending in the possession
                po = float(np.clip(gs.prob(oreb_tab, kkey), 0.0, 1.0))
                shots[s].append((float(xfg), 3 if i3 else 2, bool(made), sc, po))
                # a FGA does not by itself clear pending until the possession ends (made shot -> other ball)
                if made:
                    oreb_pending = {"home": False, "away": False}
            elif e == 3:  # free throw
                if s is None:
                    continue
                d = hdesc[k] if s == "home" else vdesc[k]
                rec = ft[s].setdefault(int(pid[k]), [0, 0])
                rec[1] += 1
                if "MISS" not in d:
                    rec[0] += 1
            elif e == 5:  # turnover clears possession
                oreb_pending = {"home": False, "away": False}
        games[int(g)] = {"shots": shots, "ft": ft}
    print(f"built shot lists for {len(games):,} regular-season games")
    return games


# ------------------------------------------------------------------ simulate v1 and v2
def simulate(games, ft_rate, game_date, sc_dist, sims=SIMS):
    rng_master = np.random.default_rng(12345)
    rows = []
    sc_dist = np.asarray(sc_dist, dtype=float)
    for gid, G in games.items():
        date = game_date.get(gid)
        rng = np.random.default_rng(gid % (2 ** 31))
        res = {}
        for mode in ("v1", "v2"):
            sides = {}
            for s in ("home", "away"):
                shots = G["shots"][s]
                if mode == "v1":
                    use = shots
                else:
                    use = [sh for sh in shots if not sh[3]]  # drop second-chance shots
                if use:
                    p = np.array([sh[0] for sh in use])
                    v = np.array([sh[1] for sh in use])
                    made = rng.random((sims, len(p))) < p
                    pts = made @ v
                    if mode == "v2":
                        po = np.array([sh[4] for sh in use])
                        miss = ~made
                        got = miss & (rng.random((sims, len(p))) < po)
                        idx = rng.integers(0, len(sc_dist), size=(sims, len(p)))
                        pts = pts + np.where(got, sc_dist[idx], 0.0).sum(axis=1)
                else:
                    pts = np.zeros(sims)
                # free throws
                if mode == "v1":
                    ftpts = float(sum(r[0] for r in G["ft"][s].values()))  # actual made FTs
                    pts = pts + ftpts
                else:
                    add = np.zeros(sims)
                    for pidk, (ftm, fta) in G["ft"][s].items():
                        if fta:
                            r = ft_rate(pidk, date)
                            add = add + rng.binomial(fta, r, size=sims)
                    pts = pts + add
                sides[s] = pts
            dwin = float(np.mean(sides["home"] > sides["away"]) + 0.5 * np.mean(sides["home"] == sides["away"]))
            res[mode] = dwin
        # expected points margin (v1-style expected points: all FGA at xFG + actual FTM)
        xp = {}
        for s in ("home", "away"):
            shots = G["shots"][s]
            xp[s] = sum(sh[0] * sh[1] for sh in shots) + float(sum(r[0] for r in G["ft"][s].values()))
        rows.append({"GAME_ID": gid, "dwin_v1": res["v1"], "dwin_v2": res["v2"],
                     "xpts_home": xp["home"], "xpts_away": xp["away"]})
    return pd.DataFrame(rows)


# ------------------------------------------------------------------ pre-registered test
def run_test(sim_df):
    g = pd.read_csv(CACHE / f"games_{SEASON}.csv")
    g = g[(g.SEASON_TYPE == "Regular Season")].copy()
    g["GAME_ID"] = g.GAME_ID.astype(int)
    df = g.merge(sim_df, on="GAME_ID", how="inner").sort_values("DATE").reset_index(drop=True)
    df["xpts_margin"] = df.xpts_home - df.xpts_away

    # long per-team frame with team-perspective measures
    recs = []
    for _, r in df.iterrows():
        recs.append(dict(GAME_ID=r.GAME_ID, DATE=r.DATE, team=r.HOME, opp=r.AWAY, home=1,
                         won=r.HOME_WIN, act=r.HOME_WIN, v1=r.dwin_v1, v2=r.dwin_v2, xm=r.xpts_margin))
        recs.append(dict(GAME_ID=r.GAME_ID, DATE=r.DATE, team=r.AWAY, opp=r.HOME, home=0,
                         won=1 - r.HOME_WIN, act=1 - r.HOME_WIN, v1=1 - r.dwin_v1, v2=1 - r.dwin_v2, xm=-r.xpts_margin))
    L = pd.DataFrame(recs).sort_values(["team", "DATE"]).reset_index(drop=True)

    # season-to-date average over EARLIER games (strictly before this game's date) per team
    measures = ["act", "v1", "v2", "xm"]
    for m in measures:
        L[f"std_{m}"] = np.nan
    for team, grp in L.groupby("team"):
        gi = grp.index
        for m in measures:
            vals = grp[m].values
            dates = grp.DATE.values
            std = np.full(len(vals), np.nan)
            for i in range(len(vals)):
                mask = dates < dates[i]
                if mask.any():
                    std[i] = vals[mask].mean()
            L.loc[gi, f"std_{m}"] = std

    # home/away std lookups per game
    home = L[L.home == 1].set_index("GAME_ID")
    away = L[L.home == 0].set_index("GAME_ID")
    feat = pd.DataFrame(index=df.GAME_ID)
    feat["DATE"] = df.set_index("GAME_ID").DATE
    feat["y"] = df.set_index("GAME_ID").HOME_WIN
    for m in measures:
        feat[m] = home[f"std_{m}"] - away[f"std_{m}"]
    feat = feat.dropna().sort_values("DATE")

    # second half = games on/after the season's median game date
    ds = np.sort(df.DATE.values)
    median_date = ds[len(ds) // 2]
    sh = feat[feat.DATE >= median_date].sort_values("DATE").reset_index(drop=True)
    half = len(sh) // 2
    fit = sh.iloc[:half]
    score = sh.iloc[half:]
    print(f"\nseason median date {median_date}; second-half games {len(sh)}; fit {len(fit)}; score {len(score)}")

    from sklearn.linear_model import LogisticRegression

    def predict(m):
        lr = LogisticRegression(C=1e6, solver="lbfgs")
        lr.fit(fit[[m]].values, fit.y.values)
        return lr.predict_proba(score[[m]].values)[:, 1]

    def ll(p, y):
        p = np.clip(p, 1e-9, 1 - 1e-9)
        return -(y * np.log(p) + (1 - y) * np.log(1 - p))

    y = score.y.values
    preds = {m: predict(m) for m in measures}
    lls = {m: ll(preds[m], y) for m in measures}
    names = {"act": "actual win %", "v1": "v1 deserved win", "v2": "v2 deserved win", "xm": "xPTS margin"}
    n = len(y)
    print(f"\nscored games n = {n}")
    for m in measures:
        print(f"  {names[m]:18s}: log-loss {lls[m].mean():.5f}")

    # paired game bootstrap 2000 on log-loss differences
    rng = np.random.default_rng(2026)
    def boot(a, b):
        d = a - b
        bs = np.array([d[rng.integers(0, n, n)].mean() for _ in range(2000)])
        return d.mean(), np.percentile(bs, 2.5), np.percentile(bs, 97.5)

    dv, lo, hi = boot(lls["v2"], lls["v1"])
    print(f"\nPRIMARY  paired (v2 - v1) log-loss diff: {dv:+.5f}  95% CI [{lo:+.5f}, {hi:+.5f}]  (n={n})")
    passed = hi < 0 and dv < 0
    print(f"PASS RULE: v2 lower AND CI upper < 0  ->  {'PASS' if passed else 'FAIL'}")

    dva, loa, hia = boot(lls["v2"], lls["act"])
    print(f"SECONDARY paired (v2 - actual win%) log-loss diff: {dva:+.5f}  95% CI [{loa:+.5f}, {hia:+.5f}]")
    dv1a, lo1a, hi1a = boot(lls["v1"], lls["act"])
    print(f"         paired (v1 - actual win%) log-loss diff: {dv1a:+.5f}  95% CI [{lo1a:+.5f}, {hi1a:+.5f}]")
    dxm, loxm, hixm = boot(lls["xm"], lls["v1"])
    print(f"         paired (xPTS margin - v1) log-loss diff: {dxm:+.5f}  95% CI [{loxm:+.5f}, {hixm:+.5f}]")
    return passed, dict(n=n, lls={k: float(v.mean()) for k, v in lls.items()},
                        primary=(dv, lo, hi), sec_v2_act=(dva, loa, hia), sec_v1_act=(dv1a, lo1a, hi1a),
                        xm_v1=(dxm, loxm, hixm), median_date=str(median_date), nsh=len(sh), nfit=len(fit))


def main():
    oreb_tab = build_oreb_table()
    sc_dist = second_chance_dist()
    test = build_xfg_2025_frame()
    xmap = {(int(g), int(e)): float(p) for g, e, p in zip(test["gid"], test["geid"], test["xfg"])}
    ft_rate, lg = build_ft_rate()
    games = load_games_shots(xmap, oreb_tab)
    g = pd.read_csv(CACHE / f"games_{SEASON}.csv")
    game_date = dict(zip(g.GAME_ID.astype(int), g.DATE))
    sim_df = simulate(games, ft_rate, game_date, sc_dist)
    sim_df.to_parquet(CACHE / "dwin_v2_sim_2025.parquet")
    passed, summary = run_test(sim_df)
    import json
    (Path(__file__).resolve().parent / "dwin_v2_summary.json").write_text(json.dumps(summary, indent=2))
    print("\nRESULT:", "PASS" if passed else "FAIL")


def build_xfg_2025_frame():
    import json
    pr = {"sa": px.SA, "sd": px.SD, "decay": px.DECAY}
    p = CACHE / "player_xfg_params.json"
    if p.exists():
        pr.update(json.loads(p.read_text()))
    sd = pd.read_csv(CACHE / f"shotdetail_{SEASON}.csv",
                     usecols=["GAME_ID", "GAME_EVENT_ID", "PLAYER_ID", "GAME_DATE",
                              "ACTION_TYPE", "SHOT_TYPE", "LOC_X", "LOC_Y", "SHOT_MADE_FLAG"])
    date = pd.to_datetime(sd.GAME_DATE.astype(str), format="%Y%m%d").dt.strftime("%Y-%m-%d")
    test = px._frame(SEASON, sd.LOC_X / 10.0, sd.LOC_Y / 10.0,
                     (sd.SHOT_TYPE == "3PT Field Goal").astype(int), sd.ACTION_TYPE,
                     sd.SHOT_MADE_FLAG, sd.PLAYER_ID, sd.GAME_ID.astype(int), date)
    test["geid"] = sd.GAME_EVENT_ID.values
    train = px.training_frame(SEASON, pr["decay"])
    prior, _ = px.fit_prior(train, pr["sa"], pr["sd"])
    p_pl = px.walk_forward(test, prior, pr["sa"], pr["sd"], use_player=True)
    test["xfg"] = np.clip(p_pl, 0.005, 0.995)
    print(f"xFG: player-specific walk-forward on {len(test):,} shots (params {pr})")
    return test


if __name__ == "__main__":
    main()
