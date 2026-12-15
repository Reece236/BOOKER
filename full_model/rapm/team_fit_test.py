"""Pre-registered test: lineup fit in the preseason team forecast.
Plan: docs/preregistrations/2026-12-15-team-fit-preseason.md (frozen at 57a3b67 before this ran).

Run:  python team_fit_test.py           -> cache/team_fit_test.json        (frozen plan)
      python team_fit_test.py --amend   -> cache/team_fit_test_amend.json  (post-hoc scale fix)
"""
import json

import numpy as np
import pandas as pd

from forecast import lineup_fit as lf
from forecast import minutes_share as ms
from forecast import player_impacts as pi

CACHE = pi.CACHE
SCORED = list(range(2022, 2027))
TRAIN0 = 2021
FEATS = lf.FEATS
import sys
AMEND = "--amend" in sys.argv          # post-hoc amendment (see the plan's amendment section)
TAG = "_amend" if AMEND else ""


def S_mat(s):
    z = np.load(CACHE / f"lineup_fit_wf_v2_lag1_{s}.npz")
    return (z["U"].T @ z["V"] + z["V"].T @ z["U"]) / 2


def beta_before(s):
    b = [json.loads((CACHE / f"lineup_fit_wf_v2_lag1_{t}.json").read_text())["own_fit"]["beta"]
         for t in range(2021, s)]
    return float(np.mean(b)) if b else None


def vecs(s):
    Z = lf.skills(s - 1)
    return {int(p): Z.loc[p, FEATS].to_numpy(float) for p in Z.index}


def absorbed(s, S, X):
    """A_i: possession-weighted mean of F(his five)/5 over his season s-1 competitive stints."""
    d = pd.read_parquet(CACHE / f"wowy_stints_{s - 1}.parquet")
    d = d[(d.garb == 0) & (d.POSS > 0.5)]
    zero = np.zeros(len(FEATS))
    acc, wsum, memo = {}, {}, {}
    for side in ("H", "A"):
        for five, w in zip(d[side], d.POSS):
            f = memo.get(five)
            if f is None:
                ids = [int(x) for x in five.split(",")]
                f = lf.five_fit(np.array([X.get(p, zero) for p in ids]), S) / 5.0
                memo[five] = f
            for p in five.split(","):
                p = int(p)
                acc[p] = acc.get(p, 0.0) + w * f
                wsum[p] = wsum.get(p, 0.0) + w
    return {p: acc[p] / wsum[p] for p in acc}


def team_rows(data):
    rows = []
    for s in [TRAIN0] + SCORED:
        S, X, beta = S_mat(s), vecs(s), beta_before(s)
        A = absorbed(s, S, X)
        proj = ms.load(s)
        pre = pd.read_csv(CACHE / f"preseason_{s}.csv").set_index("team")
        zero = np.zeros(len(FEATS))
        for t, g in proj.groupby("team"):
            pids = g.PLAYER_ID.astype(int).to_numpy(); pres = g.proj_pres.to_numpy(float)
            Xg = np.array([X.get(p, zero) for p in pids])
            M = Xg @ S @ Xg.T
            if AMEND:            # post-hoc amendment: shares scaled to a five, 10 expected pairs
                pres = 5.0 * pres / pres.sum()
                npair = 0.5 * (pres.sum() ** 2 - np.sum(pres ** 2))
                L = (10.0 / npair) * 0.5 * (pres @ M @ pres - np.sum(pres ** 2 * np.diag(M)))
            else:
                L = 0.5 * (pres @ M @ pres - np.sum(pres ** 2 * np.diag(M)))     # sum_{i<j} pi_i pi_j f_ij
            ab = float(np.sum(pres * np.array([A.get(p, 0.0) for p in pids])))
            aw = data.ACTUAL_WINS.get((t, s))
            if aw is None or t not in pre.index:
                continue
            gp = 72 if s == 2021 else 82
            rows.append({"season": s, "team": t, "pred_net": float(pre.pred_net[t]), "L": L, "absorbed": ab,
                         "beta": beta, "pct": aw / gp})
        print(f"  {s}: teams {sum(r['season'] == s for r in rows)}, beta_<s {beta}", flush=True)
    T = pd.DataFrame(rows)
    T["D"] = T.beta.fillna(0) * (T.L - T.absorbed)
    T["Lb"] = T.beta.fillna(0) * T.L
    return T


def walk(T, cols):
    err = pd.Series(np.nan, index=T.index)
    for s in SCORED:
        tr, te = T[T.season < s], T.season == s
        X = np.column_stack([np.ones(len(tr))] + [tr[c] for c in cols])
        b, *_ = np.linalg.lstsq(X, tr.pct, rcond=None)
        Xt = np.column_stack([np.ones(te.sum())] + [T.loc[te, c] for c in cols])
        err[te] = 82 * (Xt @ b - T.loc[te, "pct"])
    return err[T.season.isin(SCORED)]


def main():
    data = pi.BookerData(seasons=range(2020, 2027))
    T = team_rows(data)
    T["net_face"] = T.pred_net + T.D
    T["net_level"] = T.pred_net + T.Lb
    E = {"A": walk(T, ["pred_net"]), "B_face": walk(T, ["net_face"]),
         "B_free": walk(T, ["pred_net", "D"]), "B_level": walk(T, ["net_level"])}
    rm = lambda e: float(np.sqrt(np.mean(e ** 2)))
    rng = np.random.default_rng(20261215)
    n = len(E["A"]); res = {"n": n, "seasons": SCORED, "freeze": "57a3b67766cc28a4bc22b9bbbb1af9f809fc952b"}
    for k in ("B_face", "B_free", "B_level"):
        a, b = E["A"].to_numpy(), E[k].to_numpy()
        bs = []
        for _ in range(2000):
            i = rng.integers(0, n, n)
            bs.append(rm(b[i]) - rm(a[i]))
        res[k] = {"rmse": round(rm(b), 4), "diff": round(rm(b) - rm(a), 4),
                  "ci90": [round(float(np.percentile(bs, 5)), 4), round(float(np.percentile(bs, 95)), 4)]}
    res["A"] = {"rmse": round(rm(E["A"]), 4)}
    sc = T[T.season.isin(SCORED)]
    res["descr"] = {"sd_D": round(float(sc.D.std()), 3), "sd_L_beta": round(float(sc.Lb.std()), 3),
                    "sd_absorbed": round(float(sc.absorbed.std()), 3),
                    "corr_D_residual": round(float(np.corrcoef(sc.D, -E["A"].to_numpy() / 82)[0, 1]), 3),
                    "corr_L_absorbed": round(float(np.corrcoef(sc.L, sc.absorbed)[0, 1]), 3)}
    g = res["B_face"]
    res["decision"] = ("PASS" if g["ci90"][1] < 0 and g["diff"] <= -0.10 else "no ship")
    (CACHE / f"team_fit_test{TAG}.json").write_text(json.dumps(res, indent=1))
    T.to_csv(CACHE / f"team_fit_rows{TAG}.csv", index=False)
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
