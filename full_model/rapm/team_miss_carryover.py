"""Team-miss research, round 3: the tests the outside-research memo called decisive.
 A. carry-over of last season's residual, weighted by continuity and by coach, with and without the
    market in the regression;
 B. team offensive / defensive residuals (actual team O and D minus the players' prior ratings at the
    minutes they really played): do they persist, and with the coach?
 D. close-game luck within coach.
Run: python team_miss_carryover.py -> cache/team_miss_carryover.json
"""
import json
import numpy as np, pandas as pd
from forecast import arbiters as ar, minutes_share as ms, player_impacts as pi
import team_miss_explore as tme
C = pi.CACHE; RNG = np.random.default_rng(20261219)
T = pd.read_csv(C / "team_miss_rows.csv")
K = pd.read_csv(C / "coaches_by_season.csv")[["season", "team", "new_coach"]]
O = pd.read_csv(C / "odds_preseason_win_totals.csv")[["season", "team", "ou_wins"]]
T = T.merge(K, on=["season", "team"]).merge(O, on=["season", "team"])
T["mkt_net"] = (np.where(T.season == 2021, T.ou_wins * 82 / 72, T.ou_wins) - 41) / 2.7
T["same_coach"] = 1 - T.new_coach

# ---- B: team O / D residuals at realized minutes
data = pi.BookerData(seasons=range(2017, 2027)); rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")
rows = []
for s in range(2018, 2027):
    st = ar._regular(data, s); g = data.GAMES[s]; g = g[g.SEASON_TYPE == "Regular Season"]
    home = dict(zip(g.GAME_ID.astype("int64"), g.HOME)); away = dict(zip(g.GAME_ID.astype("int64"), g.AWAY))
    gid = st.GAME_ID.astype("int64")
    d = pd.DataFrame({"h": gid.map(home), "a": gid.map(away), "hp": st.HOME_PTS.values, "ap": st.AWAY_PTS.values, "poss": st.POSS.values})
    lg = 100 * (d.hp.sum() + d.ap.sum()) / (2 * d.poss.sum())
    sc = pd.concat([d.groupby("h")[["hp", "ap", "poss"]].sum().rename(columns={"hp": "pf", "ap": "pa"}),
                    d.groupby("a")[["ap", "hp", "poss"]].sum().rename(columns={"ap": "pf", "hp": "pa"})]).groupby(level=0).sum()
    r1 = rat[rat.season == s - 1].set_index("PLAYER_ID"); pr = ms.load(s)
    for t, q in pr.groupby("team"):
        if t not in sc.index: continue
        w = q.realized_pres.fillna(0).to_numpy()
        po = float((w * q.PLAYER_ID.map(r1.impact_off).fillna(-0.4).to_numpy()).sum()); pd_ = float((w * q.PLAYER_ID.map(r1.impact_def).fillna(-0.4).to_numpy()).sum())
        rows.append({"season": s, "team": t, "act_o": 100 * sc.pf[t] / sc.poss[t] - lg, "act_d": lg - 100 * sc.pa[t] / sc.poss[t], "pred_o": po, "pred_d": pd_})
B = pd.DataFrame(rows)
for side in ("o", "d"):
    b, a = np.polyfit(B[f"pred_{side}"], B[f"act_{side}"], 1); B[f"res_{side}"] = B[f"act_{side}"] - (a + b * B[f"pred_{side}"])
pv = B[["season", "team", "res_o", "res_d"]].rename(columns={"res_o": "prev_res_o", "res_d": "prev_res_d"}); pv["season"] += 1
B = B.merge(pv, on=["season", "team"], how="left")
T = T.merge(B[["season", "team", "res_o", "res_d", "prev_res_o", "prev_res_d"]], on=["season", "team"], how="left")
pl = T[["season", "team", "luck"]].rename(columns={"luck": "prev_luck2"}); pl["season"] += 1; T = T.merge(pl, on=["season", "team"], how="left")

def rci(d, x, y, n=2000):
    d = d.dropna(subset=[x, y]).reset_index(drop=True)
    if len(d) < 25: return None
    idx = {t: g.index.to_numpy() for t, g in d.groupby("team")}; tm = np.array(list(idx))
    bs = []
    for _ in range(n):
        i = np.concatenate([idx[t] for t in RNG.choice(tm, len(tm))]); bs.append(np.corrcoef(d[x].to_numpy()[i], d[y].to_numpy()[i])[0, 1])
    return [round(float(np.corrcoef(d[x], d[y])[0, 1]), 3), round(float(np.percentile(bs, 5)), 3), round(float(np.percentile(bs, 95)), 3), int(len(d))]
out = {}
out["B_persistence"] = {f"{lab} | {cl}": rci(T if c is None else T[T.same_coach == c], x, y)
                        for lab, x, y in (("defense residual", "prev_res_d", "res_d"), ("offense residual", "prev_res_o", "res_o"), ("close-game luck", "prev_luck2", "luck"))
                        for cl, c in (("all", None), ("same coach", 1), ("new coach", 0))}
# ---- A: carry-over terms in the walk-forward map
T["carry"] = T.prev_miss; T["carry_cont"] = T.prev_miss * T.continuity; T["carry_coach"] = T.prev_miss * T.same_coach
T["dres_coach"] = T.prev_res_d * T.same_coach; T["ores_coach"] = T.prev_res_o * T.same_coach
A = {}
for name, cols in (("last season's miss", ["carry"]), ("x continuity", ["carry_cont"]), ("x same coach", ["carry_coach"]),
                   ("prev defense residual", ["prev_res_d"]), ("prev defense residual x same coach", ["dres_coach"]),
                   ("prev offense residual", ["prev_res_o"]), ("prev O and D residuals", ["prev_res_o", "prev_res_d"]),
                   ("market net (yardstick, not an input)", ["mkt_net"])):
    A[name] = tme.wf_gain(T, cols)
out["A_walk_forward_net_rmse"] = A
# residual carry-over once the market is in the regression
d = T.dropna(subset=["prev_miss"])
def coefs(q): 
    X = np.column_stack([np.ones(len(q)), q.pred_net, q.mkt_net, q.prev_miss]); return np.linalg.lstsq(X, q.act_net, rcond=None)[0]
idx = {t: g.index.to_numpy() for t, g in d.reset_index(drop=True).groupby("team")}; tm = np.array(list(idx)); dd = d.reset_index(drop=True)
bs = np.array([coefs(dd.iloc[np.concatenate([idx[t] for t in RNG.choice(tm, len(tm))])]) for _ in range(1500)])
c0 = coefs(dd)
out["with_market_in_regression"] = {k: [round(float(c0[i]), 3), round(float(np.percentile(bs[:, i], 5)), 3), round(float(np.percentile(bs[:, i], 95)), 3)]
                                    for i, k in ((1, "booker_net"), (2, "market_net"), (3, "last_season_miss"))}
(C / "team_miss_carryover.json").write_text(json.dumps(out, indent=1))
for k, v in out["B_persistence"].items(): print(f"{k:34s} r {v}")
for k, v in A.items(): print(f"{k:40s} dRMSE {v['diff']:+.3f} [{v['ci90'][0]:+.3f}, {v['ci90'][1]:+.3f}] n {v['n']}")
print(out["with_market_in_regression"])
