"""Gate for the BookerFormer offense/defense prior split (forecast/od_prior.py).

Configs (one process runs all; module attributes are set per config):
  share      legacy: prior_off = T*s, prior_def = T*(1-s)
  equal      T/2 each (no split information) -- the "everyone average" split
  gap x k    O = (T + k*G)/2, D = (T - k*G)/2, G = ridge(box rates -> O-RAPM minus D-RAPM)

Step 0: season-held-out CV picks the gap ridge alpha (target: single-season prior-free O-D gap).

Player test (rating THROUGH s, train s-2..s; s = 2017..2025 -> next season s+1), players
>= 1000 min in s and s+1 (benchmarks.py convention):
  total vs next-season pure RAPM, total vs next-season real +/-,
  O part vs next-season O-RAPM, D part vs next-season D-RAPM (prior-free, od_prior.od_rapm),
  corr(own O, own D).
Paired player-cluster bootstrap (1000) of each config minus legacy, pooled over seasons;
90% and 95% intervals. Team test (bf_gate's): train s-3..s-1, held-out season s team net /
wins RMSE, s = 2020..2025.

Decision rule, written before the first run: ship "gap" at the scale with the best pooled
(O rho + D rho) IF (a) its O and D rho are each >= legacy, (b) the total-rating rho vs next
pure RAPM does not fall by more than .01, and (c) team wins RMSE does not rise by more than
0.1. Otherwise keep legacy.

Writes cache/od_gate_results.json.  Run: python od_gate.py
"""
import json
import sys
import time

import numpy as np
import pandas as pd
from scipy.stats import rankdata, spearmanr
from sklearn.linear_model import Ridge

from forecast import bookerformer as bf
from forecast import od_prior as odp
from forecast import player_impacts as pi
import bookerformer_backtest as bb

RNG = np.random.default_rng(1215)
CONFIGS = [("share", "share", 1.0), ("equal", "gap0", 0.0), ("gap x1", "gap", 1.0),
           ("gap x1.5", "gap", 1.5), ("gap x2", "gap", 2.0), ("gap x3", "gap", 3.0)]


def cv_alpha(data):
    od = odp.build_od_rapm(data, range(2015, 2027))
    od = od[od.minutes >= odp.MIN_TRAIN_MIN]
    nm = odp._pid_names(data, 2026)
    tr = od.assign(nm=od.PLAYER_ID.map(nm)).merge(odp._box_rates(), on=["nm", "season"])
    X = tr[odp._FEATS].to_numpy(float); y = (tr.o_rapm - tr.d_rapm).to_numpy(float)
    w = tr.minutes.to_numpy(float)
    res = {}
    for a in (1, 3, 10, 30, 100, 300, 1000):
        p = np.zeros(len(y))
        for s in sorted(tr.season.unique()):
            te = (tr.season == s).to_numpy()
            mu, sd = X[~te].mean(0), X[~te].std(0) + 1e-9
            m = Ridge(alpha=a).fit((X[~te] - mu) / sd, y[~te], sample_weight=w[~te])
            p[te] = m.predict((X[te] - mu) / sd)
        res[a] = float(np.corrcoef(p, y)[0, 1])
    print("gap ridge, season-held-out r(pred, O-D gap):", {k: round(v, 4) for k, v in res.items()},
          f"n={len(y)}", flush=True)
    return res, int(len(y))


def set_cfg(mode, scale):
    bf.OD_PRIOR = "gap" if mode in ("gap", "gap0") else "share"
    bf.OD_GAP_SCALE = 0.0 if mode == "gap0" else scale


def player_rows(data, pure, lc, od):
    rows = []
    for s in range(2017, 2026):
        train = [x for x in range(s - bf.TRAIN_WINDOW + 1, s + 1) if x in data.STINTS]
        post, _ = bf.fit_bookerformer(train, s + 1, data, mc_samples=30)
        m_s = dict(zip(data.PLAYERS[s].PLAYER_ID, data.PLAYERS[s].MINUTES))
        m_n = dict(zip(data.PLAYERS[s + 1].PLAYER_ID, data.PLAYERS[s + 1].MINUTES))
        p = post.assign(season=s, min_s=post.PLAYER_ID.map(m_s), min_n=post.PLAYER_ID.map(m_n))
        rows.append(p[["PLAYER_ID", "season", "impact_off", "impact_def", "impact_total", "min_s", "min_n"]])
    R = pd.concat(rows)
    R = R[(R.min_s >= 1000) & (R.min_n >= 1000)]
    nx = lambda df, cols: df.assign(season=df.season - 1)[["PLAYER_ID", "season"] + cols]
    R = R.merge(nx(pure, ["pure_rapm"]), on=["PLAYER_ID", "season"]).merge(
        nx(lc, ["real_pm"]), on=["PLAYER_ID", "season"]).merge(
        nx(od, ["o_rapm", "d_rapm"]), on=["PLAYER_ID", "season"])
    return R


def team_rows(data):
    nr, wr = [], []
    for s in range(2020, 2026):
        train = [x for x in range(s - bf.TRAIN_WINDOW, s) if x in data.STINTS]
        post, _ = bf.fit_bookerformer(train, s, data, mc_samples=30)
        a, b, _, _ = bb.team_scores(data, dict(zip(post.PLAYER_ID, post.impact_total)), s, train[-3:])
        nr.append(a); wr.append(b)
    return float(np.mean(nr)), float(np.mean(wr)), [round(x, 3) for x in wr]


TESTS = {"total_vs_rapm": ("impact_total", "pure_rapm"), "total_vs_pm": ("impact_total", "real_pm"),
         "off_vs_orapm": ("impact_off", "o_rapm"), "def_vs_drapm": ("impact_def", "d_rapm")}


def score(R):
    return {k: float(spearmanr(R[a], R[b])[0]) for k, (a, b) in TESTS.items()} | {
        "od_corr": float(spearmanr(R.impact_off, R.impact_def)[0]), "n": int(len(R)),
        "by_season_off": {int(s): round(float(spearmanr(g.impact_off, g.o_rapm)[0]), 4) for s, g in R.groupby("season")},
        "by_season_def": {int(s): round(float(spearmanr(g.impact_def, g.d_rapm)[0]), 4) for s, g in R.groupby("season")}}


def paired(Ra, Rb, n=1000):
    """config minus legacy, player-cluster bootstrap on the shared rows."""
    key = ["PLAYER_ID", "season"]
    J = Ra.merge(Rb[key + ["impact_off", "impact_def", "impact_total"]], on=key, suffixes=("", "_b")).reset_index(drop=True)
    idx = {p: g.index.to_numpy() for p, g in J.groupby("PLAYER_ID")}
    pids = np.array(list(idx))
    out = {k: [] for k in TESTS}
    for _ in range(n):
        ii = np.concatenate([idx[p] for p in RNG.choice(pids, len(pids))])
        for k, (a, b) in TESTS.items():
            t = rankdata(J[b].to_numpy()[ii])
            out[k].append(np.corrcoef(rankdata(J[a].to_numpy()[ii]), t)[0, 1]
                          - np.corrcoef(rankdata(J[a + "_b"].to_numpy()[ii]), t)[0, 1])
    res = {}
    for k, (a, b) in TESTS.items():
        d = np.array(out[k])
        res[k] = {"diff": round(float(spearmanr(J[a], J[b])[0] - spearmanr(J[a + "_b"], J[b])[0]), 4),
                  "ci90": [round(float(np.percentile(d, 5)), 4), round(float(np.percentile(d, 95)), 4)],
                  "ci95": [round(float(np.percentile(d, 2.5)), 4), round(float(np.percentile(d, 97.5)), 4)]}
    return res


def main():
    t0 = time.time()
    data = pi.BookerData(seasons=range(2015, 2028))
    cv, ncv = cv_alpha(data)
    best = max(cv, key=cv.get)
    odp.ALPHA_GAP = float(best); odp._CACHE.clear()
    print(f"gap ridge alpha -> {best}", flush=True)
    pure = pd.read_csv(pi.CACHE / "pure_rapm.csv")
    lc = pd.read_csv(pi.CACHE / "lineup_context.csv")
    od = odp.build_od_rapm(data, range(2015, 2027))
    out = {"cv_alpha": {str(k): round(v, 4) for k, v in cv.items()}, "cv_n": ncv, "alpha": best,
           "shrink_k": odp.SHRINK_K, "configs": {}}
    R0 = None
    for name, mode, scale in CONFIGS:
        set_cfg(mode, scale)
        R = player_rows(data, pure, lc, od)
        sc = score(R)
        sc["team_net_rmse"], sc["team_wins_rmse"], sc["team_wins_by_season"] = team_rows(data)
        if R0 is None:
            R0 = R
        else:
            sc["vs_share"] = paired(R, R0)
        out["configs"][name] = sc
        print(f"{name:9s} n={sc['n']} total {sc['total_vs_rapm']:.4f} / pm {sc['total_vs_pm']:.4f} | "
              f"O {sc['off_vs_orapm']:.4f} D {sc['def_vs_drapm']:.4f} | corr(O,D) {sc['od_corr']:+.3f} | "
              f"team net {sc['team_net_rmse']:.3f} wins {sc['team_wins_rmse']:.3f}  ({time.time() - t0:.0f}s)", flush=True)
        (pi.CACHE / "od_gate_results.json").write_text(json.dumps(out, indent=1))
    set_cfg("share", 1.0)
    print("wrote cache/od_gate_results.json")


if __name__ == "__main__":
    main()
