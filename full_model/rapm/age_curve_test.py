"""Pre-registered test: an empirical age correction in the preseason engine.
Plan: docs/preregistrations/2026-12-19-age-curve-preseason.md (frozen before this ran).
Run:  python age_curve_test.py   -> cache/age_curve_test.json   (writes no production file)
"""
import json
import numpy as np, pandas as pd
from forecast import player_impacts as pi, preseason as ps, minutes_share as ms

C = pi.CACHE
SEASONS = list(range(2018, 2027))


def run(data, on):
    ps.AGE_FIX = on; ps.MOVER_OFF = False; ps.SOPH_TOP10_BUMP = 0.0; ps._BK_CACHE.clear()
    cache = {}
    for s in SEASONS:
        nets, k, c = ps.team_nets(data, s)
        sched = data.GAMES[s]; sched = sched[sched.SEASON_TYPE == "Regular Season"]
        cache[s] = (nets, k, c, sched, {ab: data.ACTUAL_WINS.get((ab, s)) for ab in nets})
    ps._shrink_predictions(cache)
    rows = []
    for s, (nets, k, c, sched, actual) in cache.items():
        gp = pd.concat([sched.HOME, sched.AWAY]).value_counts()
        for t, n in nets.items():
            rows.append({"season": s, "team": t, "net": n, "err": (k * n + c) - 82.0 * actual[t] / gp[t]})
    return pd.DataFrame(rows)


def main():
    data = pi.BookerData()
    A, B = run(data, False), run(data, True)
    lam = {s: {k: round(v, 2) for k, v in ps.age_deltas(s).items()} for s in SEASONS}
    imp = []
    for s in SEASONS:
        sh = ps.age_shift(s); pr = ms.load(s)
        for t, g in pr.groupby("team"):
            imp.append({"season": s, "team": t, "shift": float(sum(sh.get(int(p), 0.0) * w for p, w in zip(g.PLAYER_ID, g.proj_pres)))})
    ps.AGE_FIX = False
    j = A.merge(B, on=["season", "team"], suffixes=("", "_b")).merge(pd.DataFrame(imp), on=["season", "team"])
    rng = np.random.default_rng(20261219)
    rm = lambda e: float(np.sqrt((e ** 2).mean()))
    ea, eb = j.err.to_numpy(), j.err_b.to_numpy()
    bs = [rm(eb[i]) - rm(ea[i]) for i in (rng.integers(0, len(j), len(j)) for _ in range(2000))]
    adj = j[j.season >= 2021]; big = (adj["shift"].abs() >= adj["shift"].abs().median()).to_numpy()
    out = {"n": int(len(j)), "delta_by_bucket_and_season": lam, "rmse_base": round(rm(ea), 3), "rmse_arm": round(rm(eb), 3),
           "diff": round(rm(eb) - rm(ea), 3), "ci90": [round(float(np.percentile(bs, 5)), 3), round(float(np.percentile(bs, 95)), 3)],
           "by_season": {int(s): round(rm(g.err_b.to_numpy()) - rm(g.err.to_numpy()), 3) for s, g in j.groupby("season")},
           "sd_team_shift_net": round(float(adj["shift"].std()), 3),
           "big_shift_teams": [round(rm(adj.err.to_numpy()[big]), 3), round(rm(adj.err_b.to_numpy()[big]), 3)],
           "small_shift_teams": [round(rm(adj.err.to_numpy()[~big]), 3), round(rm(adj.err_b.to_numpy()[~big]), 3)]}
    out["decision"] = "PASS: ship" if out["ci90"][1] < 0 else "no ship"
    (C / "age_curve_test.json").write_text(json.dumps(out, indent=1))
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
