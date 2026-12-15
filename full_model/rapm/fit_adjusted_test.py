"""Pre-registered test: fit-adjusted player ratings for next season.
Plan: docs/preregistrations/2026-12-15-fit-adjusted-ratings.md (frozen at 5ab99c1 before this ran).

Run:  python fit_adjusted_test.py   -> cache/fit_adjusted_test.json
"""
import json

import numpy as np
import pandas as pd
from scipy.stats import rankdata

from forecast import lineup_fit as lf
from forecast import minutes_share as ms
from forecast import player_impacts as pi
import team_fit_test as tf

CACHE = pi.CACHE
RATING_SEASONS = list(range(2021, 2026))
FEATS = lf.FEATS


def beta_upto(s):
    return float(np.mean([json.loads((CACHE / f"lineup_fit_wf_v2_lag1_{t}.json").read_text())["own_fit"]["beta"]
                          for t in range(2021, s + 1)]))


def vec(Z):
    return {int(p): Z.loc[p, FEATS].to_numpy(float) for p in Z.index}


def absorbed_season(s, S, X):
    """A_i over season s stints (tf.absorbed reads season (arg - 1), so pass s + 1)."""
    return tf.absorbed(s + 1, S, X)


def expected_next(s, S, X):
    """E_i: expected F/5 of a five containing i on his projected s+1 team."""
    proj = ms.load(s + 1)
    zero = np.zeros(len(FEATS)); out = {}
    for t, g in proj.groupby("team"):
        pids = g.PLAYER_ID.astype(int).to_numpy(); pres = g.proj_pres.to_numpy(float)
        Xg = np.array([X.get(p, zero) for p in pids]); M = Xg @ S @ Xg.T
        for a, p in enumerate(pids):
            o = np.arange(len(pids)) != a
            if pres[o].sum() <= 0:
                continue
            q = 4.0 * pres[o] / pres[o].sum()
            Mo = M[np.ix_(o, o)]
            npair = 0.5 * (q.sum() ** 2 - np.sum(q ** 2))
            pair_others = 0.5 * (q @ Mo @ q - np.sum(q ** 2 * np.diag(Mo)))
            out[int(p)] = (float(q @ M[a, o]) + (6.0 / npair) * pair_others) / 5.0
    return out


def build():
    rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")
    pure = pd.read_csv(CACHE / "pure_rapm.csv"); lc = pd.read_csv(CACHE / "lineup_context.csv")
    data = pi.BookerData(seasons=range(2020, 2027))
    rows = []
    for s in RATING_SEASONS:
        S, beta = tf.S_mat(s + 1), beta_upto(s)
        A = absorbed_season(s, S, vec(lf.skills(s - 1)))
        E = expected_next(s, S, vec(lf.skills(s)))
        m0 = dict(zip(data.PLAYERS[s].PLAYER_ID, data.PLAYERS[s].MINUTES))
        m1 = dict(zip(data.PLAYERS[s + 1].PLAYER_ID, data.PLAYERS[s + 1].MINUTES))
        t0 = dict(zip(data.PLAYERS[s].PLAYER_ID, data.PLAYERS[s].TEAM_ID))
        t1 = dict(zip(data.PLAYERS[s + 1].PLAYER_ID, data.PLAYERS[s + 1].TEAM_ID))
        r = rat[rat.season == s]
        for p, v in zip(r.PLAYER_ID, r.impact_total):
            p = int(p)
            if m0.get(p, 0) < 1000 or m1.get(p, 0) < 1000 or p not in E:
                continue
            rows.append({"season": s, "PLAYER_ID": p, "r": v, "A": A.get(p, 0.0), "E": E[p], "beta": beta,
                         "moved": int(t0.get(p) != t1.get(p))})
        print(f"  {s}: beta {beta:.3f}, pairs {sum(x['season'] == s for x in rows)}", flush=True)
    R = pd.DataFrame(rows)
    nx = lambda df, c: df.assign(season=df.season - 1)[["PLAYER_ID", "season", c]]
    R = R.merge(nx(pure, "pure_rapm"), on=["PLAYER_ID", "season"]).merge(nx(lc, "real_pm"), on=["PLAYER_ID", "season"])
    R["armA"] = R.r
    R["armB"] = R.r - R.beta * R.A
    R["armC"] = R.r - R.beta * R.A + R.beta * R.E
    return R.reset_index(drop=True)


def paired(R, arm, target, n=2000, seed=20261215):
    rng = np.random.default_rng(seed)
    idx = {p: g.index.to_numpy() for p, g in R.groupby("PLAYER_ID")}; pids = np.array(list(idx))
    a, b, t = R.armA.to_numpy(), R[arm].to_numpy(), R[target].to_numpy()
    sp = lambda x, y: np.corrcoef(rankdata(x), rankdata(y))[0, 1]
    bs = []
    for _ in range(n):
        i = np.concatenate([idx[p] for p in rng.choice(pids, len(pids))])
        bs.append(sp(b[i], t[i]) - sp(a[i], t[i]))
    return {"rhoA": round(sp(a, t), 4), "rho": round(sp(b, t), 4), "diff": round(sp(b, t) - sp(a, t), 4),
            "ci90": [round(float(np.percentile(bs, 5)), 4), round(float(np.percentile(bs, 95)), 4)]}


def main():
    R = build()
    res = {"freeze": "5ab99c14ea7b1545a0d25d4d97df88d52f533390", "n": int(len(R)),
           "n_movers": int(R.moved.sum()), "seasons": RATING_SEASONS,
           "sd": {"r": round(float(R.r.std()), 3), "betaA": round(float((R.beta * R.A).std()), 3),
                  "betaE_minus_A": round(float((R.beta * (R.E - R.A)).std()), 3)}}
    for grp, G in (("all", R), ("movers", R[R.moved == 1].reset_index(drop=True)),
                   ("stayers", R[R.moved == 0].reset_index(drop=True))):
        res[grp] = {arm: {t: paired(G, arm, t) for t in ("pure_rapm", "real_pm")} for arm in ("armB", "armC")}
    c = res["all"]["armC"]
    res["decision"] = "PASS" if all(c[t]["ci90"][0] > 0 for t in c) else "no ship"
    (CACHE / "fit_adjusted_test.json").write_text(json.dumps(res, indent=1))
    R.to_csv(CACHE / "fit_adjusted_rows.csv", index=False)
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
