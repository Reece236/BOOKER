"""Pre-registered test: second-year top-10 bump in the preseason engine.
Plan: docs/preregistrations/2026-12-19-sophomore-top10-preseason.md (frozen at 1b4b042).
Run:  python soph_preseason_test.py   -> cache/soph_preseason_test.json   (writes no production file)
"""
import json
import numpy as np, pandas as pd
from forecast import player_impacts as pi, preseason as ps, minutes_share as ms

C = pi.CACHE
SEASONS = list(range(2018, 2027))


def run(data, bump):
    ps.SOPH_TOP10_BUMP = bump; ps._BK_CACHE.clear()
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
    R = {b: run(data, b) for b in (0.0, 1.37, 0.7, 2.0)}
    ps.SOPH_TOP10_BUMP = 0.0
    base = R[0.0]
    share = []
    for s in SEASONS:
        pr = ms.load(s); so = ps.soph_top10(data, s)
        for t, g in pr.groupby("team"):
            share.append({"season": s, "team": t, "soph_share": float(g.proj_pres[g.PLAYER_ID.astype(int).isin(so)].sum())})
    base = base.merge(pd.DataFrame(share), on=["season", "team"])
    rng = np.random.default_rng(20261219)
    idx = [rng.integers(0, len(base), len(base)) for _ in range(2000)]
    rm = lambda e: float(np.sqrt((e ** 2).mean()))
    out = {"freeze": "1b4b042", "n": int(len(base)), "rmse_base": round(rm(base.err.to_numpy()), 3),
           "teams_with_soph_top10": int((base.soph_share > 0).sum())}
    for b in (1.37, 0.7, 2.0):
        j = base.merge(R[b], on=["season", "team"], suffixes=("", "_b"))
        ea, eb = j.err.to_numpy(), j.err_b.to_numpy()
        bs = [rm(eb[i]) - rm(ea[i]) for i in idx]
        has = (j.soph_share > 0).to_numpy()
        out[f"bump_{b}"] = {"rmse": round(rm(eb), 3), "diff": round(rm(eb) - rm(ea), 3),
                            "ci90": [round(float(np.percentile(bs, 5)), 3), round(float(np.percentile(bs, 95)), 3)],
                            "by_season": {int(s): round(rm(g.err_b.to_numpy()) - rm(g.err.to_numpy()), 3) for s, g in j.groupby("season")},
                            "teams_with": [round(rm(ea[has]), 3), round(rm(eb[has]), 3)],
                            "teams_without": [round(rm(ea[~has]), 3), round(rm(eb[~has]), 3)],
                            "mean_err_with": [round(float(ea[has].mean()), 2), round(float(eb[has].mean()), 2)]}
    out["decision"] = "PASS: ship +1.37" if out["bump_1.37"]["ci90"][1] < 0 else "no ship"
    (C / "soph_preseason_test.json").write_text(json.dumps(out, indent=1))
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
