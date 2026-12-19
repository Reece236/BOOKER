"""Team-miss research: the betting market as a yardstick, and coaches (H1, H6).
Diagnostic only: win totals are never a model input and never leave cache/odds_*.
Reads cache/team_miss_rows.csv (team_miss_explore.py), cache/odds_preseason_win_totals.csv,
cache/coaches_by_season.csv.   Run: python team_miss_market.py -> cache/team_miss_market.json
"""
import json
import numpy as np, pandas as pd
from forecast import player_impacts as pi
C = pi.CACHE
RNG = np.random.default_rng(20261219)
T = pd.read_csv(C / "team_miss_rows.csv")
O = pd.read_csv(C / "odds_preseason_win_totals.csv")[["season", "team", "ou_wins"]]
K = pd.read_csv(C / "coaches_by_season.csv")[["season", "team", "new_coach", "seasons_with_team_before", "n_coaches_in_season"]]
T = T.merge(O, on=["season", "team"]).merge(K, on=["season", "team"])
T["mkt82"] = np.where(T.season == 2021, T.ou_wins * 82 / 72, T.ou_wins)
T["mkt82"] = T.mkt82 - (T.groupby("season").mkt82.transform("mean") - 41)      # remove the over-round in the totals
T["e_bk"] = T.pred_w82 - T.act_w82; T["e_mk"] = T.mkt82 - T.act_w82
T["gap"] = T.mkt82 - T.pred_w82                                               # market minus BOOKER (wins)
rm = lambda e: float(np.sqrt(np.mean(np.square(e))))
def bdiff(a, b, n=2000):
    i = [RNG.integers(0, len(a), len(a)) for _ in range(n)]
    d = [rm(a[j]) - rm(b[j]) for j in i]
    return [round(float(np.percentile(d, 5)), 2), round(float(np.percentile(d, 95)), 2)]
out = {"n": int(len(T)), "rmse_booker": round(rm(T.e_bk), 2), "rmse_market": round(rm(T.e_mk), 2),
       "market_minus_booker_ci90": bdiff(T.e_mk.to_numpy(), T.e_bk.to_numpy()),
       "r_booker_market": round(float(np.corrcoef(T.pred_w82, T.mkt82)[0, 1]), 3),
       "by_season": {int(s): [round(rm(g.e_bk), 2), round(rm(g.e_mk), 2)] for s, g in T.groupby("season")}}
# walk-forward blend: act ~ a + b*booker + c*market, fit on earlier seasons
errs = []
for s in range(2021, 2027):
    tr, te = T[T.season < s], T[T.season == s]
    X = np.column_stack([np.ones(len(tr)), tr.pred_w82, tr.mkt82]); b = np.linalg.lstsq(X, tr.act_w82, rcond=None)[0]
    errs.append(pd.DataFrame({"season": s, "e": np.column_stack([np.ones(len(te)), te.pred_w82, te.mkt82]) @ b - te.act_w82, "w_bk": b[1], "w_mk": b[2]}))
E = pd.concat(errs); sub = T[T.season >= 2021]
out["blend_2021_26"] = {"rmse_blend": round(rm(E.e), 2), "rmse_booker": round(rm(sub.e_bk), 2), "rmse_market": round(rm(sub.e_mk), 2),
                        "weights_last_fold": [round(float(E.w_bk.iloc[-1]), 2), round(float(E.w_mk.iloc[-1]), 2)]}
X = np.column_stack([np.ones(len(T)), T.pred_w82, T.mkt82]); b = np.linalg.lstsq(X, T.act_w82, rcond=None)[0]
out["pooled_weights_booker_market"] = [round(float(b[1]), 2), round(float(b[2]), 2)]
# what does the market know? gap ~ features (standardized), and does the gap predict our miss
F = ["soph_top10", "def_tilt", "continuity", "age", "prev_perf", "new_coach", "lottery_rook", "dev", "top1_share", "off_stay", "def_stay", "prev_net", "rating_sd"]
z = lambda x: (x - x.mean()) / x.std()
def coef(d, y, f):
    X = np.column_stack([np.ones(len(d)), d.pred_net, z(d[f])]); return float(np.linalg.lstsq(X, d[y], rcond=None)[0][2])
def boot(d, y, f, n=1500):
    d = d.dropna(subset=[f, y]).reset_index(drop=True)
    idx = {t: g.index.to_numpy() for t, g in d.groupby("team")}; tm = np.array(list(idx))
    bs = [coef(d.iloc[np.concatenate([idx[t] for t in RNG.choice(tm, len(tm))])], y, f) for _ in range(n)]
    return [round(coef(d, y, f), 2), round(float(np.percentile(bs, 5)), 2), round(float(np.percentile(bs, 95)), 2)]
T["miss_w"] = T.act_w82 - T.pred_w82; T["mkt_miss_w"] = T.act_w82 - T.mkt82
out["features_wins_per_sd"] = {f: {"market_minus_booker": boot(T, "gap", f), "booker_miss": boot(T, "miss_w", f), "market_miss": boot(T, "mkt_miss_w", f)} for f in F}
# coaches (H1)
d = T.dropna(subset=["prev_perf", "new_coach"])
def slope(q): return float(np.polyfit(q.prev_perf, q.perf, 1)[0]) if len(q) > 10 else np.nan
def boot_slopes(n=1500):
    idx = {t: g.index.to_numpy() for t, g in d.reset_index(drop=True).groupby("team")}; tm = np.array(list(idx)); dd = d.reset_index(drop=True); r = []
    for _ in range(n):
        q = dd.iloc[np.concatenate([idx[t] for t in RNG.choice(tm, len(tm))])]
        r.append((slope(q[q.new_coach == 0]), slope(q[q.new_coach == 1])))
    return np.array(r)
bs = boot_slopes()
out["coach"] = {"n_same": int((d.new_coach == 0).sum()), "n_new": int((d.new_coach == 1).sum()),
                "persistence_slope_same_coach": [round(slope(d[d.new_coach == 0]), 3), round(float(np.nanpercentile(bs[:, 0], 5)), 3), round(float(np.nanpercentile(bs[:, 0], 95)), 3)],
                "persistence_slope_new_coach": [round(slope(d[d.new_coach == 1]), 3), round(float(np.nanpercentile(bs[:, 1], 5)), 3), round(float(np.nanpercentile(bs[:, 1], 95)), 3)],
                "new_coach_net_miss": boot(T, "net_miss", "new_coach"), "new_coach_perf": boot(T, "perf", "new_coach")}
(C / "team_miss_market.json").write_text(json.dumps(out, indent=1))
print(json.dumps({k: v for k, v in out.items() if k != "features_wins_per_sd"}, indent=0))
print(f"{'feature':13s} {'market - BOOKER':>22s} {'BOOKER miss':>22s} {'market miss':>22s}   (wins per SD, 90%)")
for f, v in out["features_wins_per_sd"].items():
    s = lambda x: f"{x[0]:+.2f} [{x[1]:+.2f},{x[2]:+.2f}]"
    print(f"{f:13s} {s(v['market_minus_booker']):>22s} {s(v['booker_miss']):>22s} {s(v['market_miss']):>22s}")
