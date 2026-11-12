"""Paired CIs on TEST 2024-26 for the young-player prior knobs, each alone and combined.

Game log-loss (pregame mode; logistic on the net gap, fit per config, as young_tune) bootstrapped by
game; rest-of-season Spearman at mid / late, rated-only (box_tune definition, the HANDOFF 0.10 gate)
and all players (pre-registered gate), bootstrapped by player. n reported for each.
"""
import sys
import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.linear_model import LogisticRegression

import compare_darko as cd
from forecast import minutes_share as ms
from forecast import player_impacts as pi
from forecast import sequential as sq

TEST = range(2024, 2027)
CFG = [("base", 0.0, 0.0), ("rookie only", -3.63, 0.0), ("soph only", 0.0, 2.73), ("both", -3.63, 2.73),
       ("rookie only x0.5", -1.82, 0.0), ("soph only x0.5", 0.0, 1.37), ("both x0.5", -1.82, 1.37)]
data = pi.BookerData(); rat = pd.read_csv(sq.RAPM / "booker_bookerformer_ratings.csv")
allp = ms.load(); panel = sq.availability_panel()
ros, out = {}, {}


def analyze(out):
    rng = np.random.default_rng(12)
    Gb, Pb = out["base"]
    for name in [c[0] for c in CFG[1:]]:
        Gc, Pc = out[name]
        g = Gb.merge(Gc, on="GAME_ID", suffixes=("_b", "_c")); d = (g.loss_c - g.loss_b).values
        bs = [d[rng.integers(0, len(d), len(d))].mean() for _ in range(2000)]
        print(f"\n{name}: LL_pregame {g.loss_b.mean():.4f} -> {g.loss_c.mean():.4f}  diff {d.mean():+.4f} "
              f"[{np.percentile(bs, 2.5):+.4f}, {np.percentile(bs, 97.5):+.4f}]  n={len(d)} games", flush=True)
        M = Pb.merge(Pc[["PLAYER_ID", "season", "lab", "est"]], on=["PLAYER_ID", "season", "lab"], suffixes=("", "_c"))
        for lab in ("mid", "late"):
            for rated, tag in ((True, "rated-only (HANDOFF 0.10 gate)"), (False, "all players (pre-reg gate)")):
                q = M[(M.lab == lab) & (M.rated if rated else True)].reset_index(drop=True)
                seas, est, estc, pure = q.season.values, q.est.values, q.est_c.values, q.pure.values
                groups = [np.where(q.PLAYER_ID.values == p_)[0] for p_ in q.PLAYER_ID.unique()]
                def diff(ix):
                    tot = 0.0; w = 0
                    for s_ in np.unique(seas[ix]):
                        j = ix[seas[ix] == s_]
                        tot += len(j) * (spearmanr(estc[j], pure[j])[0] - spearmanr(est[j], pure[j])[0]); w += len(j)
                    return tot / w
                e = diff(np.arange(len(q)))
                bs = [diff(np.concatenate([groups[k] for k in rng.integers(0, len(groups), len(groups))])) for _ in range(1000)]
                print(f"   rho {lab:4s} {tag:31s} {e:+.4f} [{np.percentile(bs, 2.5):+.4f}, {np.percentile(bs, 97.5):+.4f}]  n={len(q)}", flush=True)


if len(sys.argv) > 1 and sys.argv[1] == "analyze":
    import pickle
    analyze(pickle.load(open(pi.CACHE / "young_ci_runs.pkl", "rb")))
    sys.exit(0)
for name, rk, sp in CFG:
    sq.ROOKIE_SHIFT, sq.SOPH_TOP10_BUMP = rk, sp
    G_all, P_all = [], []
    for s in TEST:
        proj = allp[allp.season == s]
        G, Pf, _ = sq.run_season(data, s, rat, proj, float(proj.repl.iloc[0]), verbose=False, avail_model=sq.fit_availability(panel, s))
        gm = data.GAMES[s]; gm = gm[gm.SEASON_TYPE == "Regular Season"]
        G_all.append(G.merge(gm[["GAME_ID", "HOME_WIN"]], on="GAME_ID"))
        dates = sorted(gm.DATE.unique()); Pf["v"] = Pf.o + Pf.d
        r1 = set(pi.ratings_through(s - 1, rat).PLAYER_ID)
        for lab, cut in (("mid", dates[len(dates) // 2]), ("late", dates[int(len(dates) * 0.75)])):
            if (s, lab) not in ros:
                o = cd.rest_of_season(data, s, cut); ros[(s, lab)] = o[o["min"] >= 500].copy()
            o = ros[(s, lab)].copy()
            o["est"] = o.PLAYER_ID.map(Pf[Pf.date >= cut].sort_values("date").groupby("PLAYER_ID").v.first())
            P_all.append(o.dropna(subset=["est"]).assign(season=s, lab=lab, rated=lambda d: d.PLAYER_ID.isin(r1)))
        print(name, s, flush=True)
    G = pd.concat(G_all, ignore_index=True)
    x = (G.net_home_pregame - G.net_away_pregame).values.reshape(-1, 1)
    p = np.clip(LogisticRegression(C=1e6).fit(x, G.HOME_WIN).predict_proba(x)[:, 1], 1e-4, 1 - 1e-4)
    G["loss"] = -(G.HOME_WIN * np.log(p) + (1 - G.HOME_WIN) * np.log(1 - p))
    out[name] = (G[["GAME_ID", "loss"]], pd.concat(P_all, ignore_index=True))
sq.ROOKIE_SHIFT = sq.SOPH_TOP10_BUMP = 0.0

import pickle
pickle.dump(out, open(pi.CACHE / "young_ci_runs.pkl", "wb"))
analyze(out)
