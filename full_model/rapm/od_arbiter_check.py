# Run from full_model/rapm:  python od_arbiter_check.py   (~1 min; writes docs/od_independent_arbiter.json)
"""Referee check (ch28 fix 3): score O/D parts against an arbiter the gap ridge never saw:
next-season RAW on-court offense/defense (team pts scored/allowed per 100 poss while on the
floor, vs the league), not prior-free O/D RAPM. Pre-fix vs post-fix BOOKER, DARKO, LEBRON.
Same pairs as benchmarks.t_od (>= 1000 min both seasons). Player-cluster bootstrap, 90%."""
import json, numpy as np, pandas as pd, sys
sys.path.insert(0, ".")
import benchmarks as bm
from forecast import player_impacts as pi, arbiters as ar
from scipy.stats import rankdata
data = pi.BookerData(seasons=range(2017, 2027))
rows = []
for s in range(2018, 2027):
    st = ar._regular(data, s)
    lg = 100 * (st.HOME_PTS.sum() + st.AWAY_PTS.sum()) / (2 * st.POSS.sum())
    acc = {}
    for h, a, hp, ap, ps in zip(st.home, st.away, st.HOME_PTS, st.AWAY_PTS, st.POSS):
        for p in h: x = acc.setdefault(p, [0, 0, 0]); x[0] += hp; x[1] += ap; x[2] += ps
        for p in a: x = acc.setdefault(p, [0, 0, 0]); x[0] += ap; x[1] += hp; x[2] += ps
    rows += [{"PLAYER_ID": p, "season": s, "on_o": 100 * v[0] / v[2] - lg, "on_d": lg - 100 * v[1] / v[2]}
             for p, v in acc.items() if v[2] > 0]
OC = pd.DataFrame(rows)
panel, _ = bm.build()
pre = pd.read_csv("cache/booker_bookerformer_ratings.pre_odfix.csv")[["PLAYER_ID", "season", "impact_off", "impact_def"]]
panel = panel.merge(pre.rename(columns={"impact_off": "PRE_off", "impact_def": "PRE_def"}), on=["PLAYER_ID", "season"], how="left")
P = bm.pairs(panel)
nx = OC.assign(season=OC.season - 1)
P = P.merge(nx, on=["PLAYER_ID", "season"])
ms = ["BOOKER", "PRE", "DARKO", "LEBRON"]
d = P.dropna(subset=[f"{m}_{k}" for m in ms for k in ("off", "def")] + ["on_o", "on_d"]).reset_index(drop=True)
rng = np.random.default_rng(7); idx = {p: g.index.to_numpy() for p, g in d.groupby("PLAYER_ID")}; pids = np.array(list(idx))
out = {"n": int(len(d)), "arbiter": "next-season raw on-court O/D per 100 vs league"}
for side, t in (("off", "on_o"), ("def", "on_d")):
    T = d[t].to_numpy(); M = {m: d[f"{m}_{side}"].to_numpy() for m in ms}
    rho = {m: float(np.corrcoef(rankdata(M[m]), rankdata(T))[0, 1]) for m in ms}
    bs = {m: [] for m in ms}
    for _ in range(1000):
        ii = np.concatenate([idx[p] for p in rng.choice(pids, len(pids))]); rt = rankdata(T[ii])
        for m in ms: bs[m].append(np.corrcoef(rankdata(M[m][ii]), rt)[0, 1])
    res = {}
    for m in ms:
        res[m] = {"rho": round(rho[m], 4)}
        if m != "BOOKER":
            diff = np.array(bs["BOOKER"]) - np.array(bs[m])
            res[m]["booker_minus"] = round(rho["BOOKER"] - rho[m], 4)
            res[m]["ci90"] = [round(float(np.percentile(diff, 5)), 4), round(float(np.percentile(diff, 95)), 4)]
    out[side] = res
json.dump(out, open("docs/od_independent_arbiter.json", "w"), indent=1); print(json.dumps(out, indent=1))
