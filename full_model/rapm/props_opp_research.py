"""Do opponent-adjusted prop lines beat the current (pace-only) lines? Walk-forward test.

Pre-registered (written before running):
  seasons 2026 (2025-26) and 2025 (2024-25); base knobs = the live ones (props_validation.json).
  Tune (OPP_K, OPP_LAM) on the FIRST half of each season by PRA MAE; mean calibration per stat
  fit on the first half for each arm (as the live model does); score the SECOND half.
  Ship if PRA MAE improves with a 95% date-cluster bootstrap CI < 0 in BOTH seasons and no stat
  is significantly worse (CI > 0) in either.
Run: python props_opp_research.py
"""
import json

import numpy as np
import pandas as pd

from forecast import player_impacts as pi
from forecast import props as pr

GRID = [(k, l) for k in (5000, 10000, 20000) for l in (0.0, 0.5, 1.0)]
ALL = pr.STATS + ["pra"]
RNG = np.random.default_rng(11)


def run(season, base):
    data = pi.BookerData()
    B = pd.read_parquet(pr.CACHE / "box_games.parquet")
    B = B[B.season == season].copy()
    B["reb"] = B.oreb + B.dreb
    B = pr.season_games(data, season, B.rename(columns={"fg3m": "tpm"}))
    P = pr._priors(season); ppm = pr._ppm(data, season); lg_prev = pr._league_prev(season)
    prev = pr.opp_prior(data, season)
    dates = sorted(B.date.unique()); mid = dates[len(dates) // 2]
    T = B[B.poss >= 5]
    Y = B.set_index(["GAME_ID", "PLAYER_ID"])[pr.STATS]

    def proj(opp, targets):
        M = pr.project_games(data, season, B, targets, P, ppm, base["k_mult"], base["g_prior"], base["era"], lg_prev,
                             opp=opp, opp_prev=prev)
        M = M.join(Y, on=["GAME_ID", "PLAYER_ID"], rsuffix="_y")
        M["pra_y"] = M.pts_y + M.reb_y + M.ast_y
        return M

    T1 = T[T.date < mid]
    tune = []
    for k, l in GRID:
        M = proj((k, l), T1)
        tune.append((float(np.mean(np.abs(M.pra - M.pra_y))), k, l))
        print(f"  {season} tune K={k} lam={l}: first-half PRA MAE {tune[-1][0]:.4f}", flush=True)
    M0 = proj("off", T1)
    base_mae = float(np.mean(np.abs(M0.pra - M0.pra_y)))
    best = min(tune)
    print(f"  {season} first-half PRA MAE: off {base_mae:.4f} | best K={best[1]} lam={best[2]} {best[0]:.4f}")
    A0, A1 = proj("off", T), proj((best[1], best[2]), T)
    out = {"season": season, "mid": mid, "chosen": [best[1], best[2]], "stats": {}}
    for M in (A0, A1):                                    # mean calibration on the first half, per arm
        h1 = M[M.date < mid]
        for s in pr.STATS:
            M[s] = M[s] * float(h1[s + "_y"].mean() / h1[s].mean())
        M["pra"] = M.pts + M.reb + M.ast
    t0, t1 = A0[A0.date >= mid], A1[A1.date >= mid]
    t = t0.merge(t1[["GAME_ID", "PLAYER_ID"] + ALL], on=["GAME_ID", "PLAYER_ID"], suffixes=("", "_o"))
    days = np.array(sorted(t.date.unique())); by = {d: g for d, g in t.groupby("date")}
    for s in ALL:
        e0, e1 = np.abs(t[s] - t[s + "_y"]), np.abs(t[s + "_o"] - t[s + "_y"])
        diff = []
        for _ in range(1000):
            pick = pd.concat([by[d] for d in RNG.choice(days, len(days))])
            diff.append(float(np.mean(np.abs(pick[s + "_o"] - pick[s + "_y"]) - np.abs(pick[s] - pick[s + "_y"]))))
        out["stats"][s] = {"mae_off": round(float(e0.mean()), 4), "mae_opp": round(float(e1.mean()), 4),
                           "diff": round(float(e1.mean() - e0.mean()), 4), "ci95": [round(x, 4) for x in np.percentile(diff, [2.5, 97.5])],
                           "pct": round(100 * float(e1.mean() / e0.mean() - 1), 2)}
        r = out["stats"][s]
        print(f"  {season} {s:4s} MAE off {r['mae_off']:.4f} opp {r['mae_opp']:.4f} ({r['pct']:+.2f}%) CI {r['ci95']}", flush=True)
    out["n_test"] = int(len(t))
    return out


if __name__ == "__main__":
    base = json.load(open(pr.CACHE / "props_validation.json"))["params"]
    res = {s: run(s, base) for s in (2026, 2025)}
    json.dump(res, open(pr.CACHE / "props_opp_research.json", "w"), indent=1)
