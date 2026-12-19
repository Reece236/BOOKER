"""Team-miss research: is the preseason engine's aging / development curve off, and for whom?
For season s, each player's prior rating (row s-1) aged one year with the engine's quadratic
(AGE_QUAD, AGE_PEAK) vs what he did in s: pure RAPM and real on-court +/- (>= 500 min in s).
Calibrated residual = outcome - (a + b * aged rating), a, b pooled. Mean residual by group, player-
cluster bootstrap 90%. Positive = better than the engine expected.
Run: python team_miss_aging.py -> cache/team_miss_aging.json
"""
import json
import numpy as np, pandas as pd
from forecast import player_impacts as pi, uncertainty as unc
C = pi.CACHE; RNG = np.random.default_rng(20261219)
rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")
pure = pd.read_csv(C / "pure_rapm.csv"); lc = pd.read_csv(C / "lineup_context.csv")
dh = pd.read_csv(C / "draft_history.csv"); dh["nm"] = dh.player.map(pi.norm_name); dh = dh.sort_values("draft_year").drop_duplicates("nm")
pick = dict(zip(dh.nm, dh.pick)); dyear = dict(zip(dh.nm, dh.draft_year))
rows = []
for s in range(2018, 2027):
    g = pi.ratings_through(s - 1, rat)
    a = unc.attach_attrs(g[["player", "season"]].assign(minutes=g.minutes))
    g = g.assign(age=a.age.values + (s - g.season.values))          # age in season s
    g["aged"] = g.impact_total + pi.AGE_QUAD * ((g.age - pi.AGE_PEAK) ** 2 - (g.age - 1 - pi.AGE_PEAK) ** 2)
    g["s"] = s
    rows.append(g[["PLAYER_ID", "player", "s", "age", "aged", "impact_total", "minutes"]])
P = pd.concat(rows).rename(columns={"s": "season"})
P = P.merge(pure[["PLAYER_ID", "season", "pure_rapm", "minutes"]].rename(columns={"minutes": "min_s"}), on=["PLAYER_ID", "season"])
P = P.merge(lc[["PLAYER_ID", "season", "real_pm"]], on=["PLAYER_ID", "season"], how="left")
P = P[(P.min_s >= 500) & P.age.notna()].reset_index(drop=True)
nm = P.player.map(pi.norm_name); P["pick"] = nm.map(pick); P["yp"] = P.season - nm.map(dyear)
for y in ("pure_rapm", "real_pm"):
    d = P.dropna(subset=[y]); b, a0 = np.polyfit(d.aged, d[y], 1)
    P["r_" + y] = P[y] - (a0 + b * P.aged); print(y, "slope on aged rating", round(b, 3))
idx = {p: g.index.to_numpy() for p, g in P.groupby("PLAYER_ID")}; ids = np.array(list(idx))
BS = [np.concatenate([idx[p] for p in RNG.choice(ids, len(ids))]) for _ in range(1500)]
def stat(mask, col):
    m = np.asarray(mask) & P[col].notna().to_numpy(); v = P[col].to_numpy()
    if m.sum() < 25: return None
    bs = [v[i][m[i]].mean() for i in BS]
    return [round(float(v[m].mean()), 2), round(float(np.percentile(bs, 5)), 2), round(float(np.percentile(bs, 95)), 2), int(m.sum())]
G = {"age <= 21": P.age <= 21, "age 22-23": P.age.between(21.01, 23), "age 24-26": P.age.between(23.01, 26), "age 27-29": P.age.between(26.01, 29),
     "age 30-32": P.age.between(29.01, 32), "age 33+": P.age > 32,
     "2nd season, top-10 pick": (P.yp == 2) & (P.pick <= 10), "2nd season, pick 11-30": (P.yp == 2) & P.pick.between(11, 30), "2nd season, pick 31+": (P.yp == 2) & (P.pick > 30),
     "3rd season, top-10 pick": (P.yp == 3) & (P.pick <= 10), "3rd season, pick 11-30": (P.yp == 3) & P.pick.between(11, 30),
     "4th season, top-10 pick": (P.yp == 4) & (P.pick <= 10), "5th-6th season, top-10 pick": P.yp.isin([5, 6]) & (P.pick <= 10)}
out = {"n": int(len(P))}
print(f"{'group':30s} {'vs pure RAPM':>26s} {'vs real +/-':>26s}")
for k, m in G.items():
    out[k] = {"pure": stat(m, "r_pure_rapm"), "real": stat(m, "r_real_pm")}
    f = lambda x: "—" if x is None else f"{x[0]:+.2f} [{x[1]:+.2f},{x[2]:+.2f}] n{x[3]}"
    print(f"{k:30s} {f(out[k]['pure']):>26s} {f(out[k]['real']):>26s}")
# by season for the pre-identified group
m = ((P.yp == 2) & (P.pick <= 10)).to_numpy()
out["soph_top10_by_season"] = {int(s): [round(float(g.r_pure_rapm.mean()), 2), int(len(g))] for s, g in P[m].groupby("season")}
print("2nd-season top-10 by season (mean residual vs pure RAPM, n):", out["soph_top10_by_season"])
(C / "team_miss_aging.json").write_text(json.dumps(out, indent=1))
