"""Pre-registered test: does shot-outcome defense (cache/shot_defense.csv def_rapm) add to BOOKER's
defense rating for next season? Plan: docs/preregistrations/2026-12-15-shot-defense-increment.md
(frozen at 4bdcd9e before this script existed).

Run:  python shot_defense_test.py   -> cache/shot_defense_test.json
"""
import json

import numpy as np
import pandas as pd
from scipy.stats import rankdata

from forecast import arbiters as ar
from forecast import player_impacts as pi

C = pi.CACHE
FREEZE = "4bdcd9e"
SEASONS = list(range(2017, 2026))          # rating season t; target t+1
SCORED = list(range(2019, 2026))
RNG = np.random.default_rng(20261215)


def raw_oncourt_def(data, s):
    st = ar._regular(data, s)
    lg = 100 * (st.HOME_PTS.sum() + st.AWAY_PTS.sum()) / (2 * st.POSS.sum())
    acc = {}
    for h, a, hp, ap, ps in zip(st.home, st.away, st.HOME_PTS, st.AWAY_PTS, st.POSS):
        for p in h: x = acc.setdefault(p, [0.0, 0.0]); x[0] += ap; x[1] += ps
        for p in a: x = acc.setdefault(p, [0.0, 0.0]); x[0] += hp; x[1] += ps
    return {p: lg - 100 * v[0] / v[1] for p, v in acc.items() if v[1] > 0}


def build():
    data = pi.BookerData(seasons=range(2017, 2027))
    rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")[["PLAYER_ID", "season", "impact_def"]]
    sd = pd.read_csv(C / "shot_defense.csv")[["PLAYER_ID", "season", "def_rapm"]]
    od = pd.read_csv(C / "od_rapm.csv")[["PLAYER_ID", "season", "d_rapm"]]
    rows = []
    for s in SEASONS:
        m0 = dict(zip(data.PLAYERS[s].PLAYER_ID, data.PLAYERS[s].MINUTES))
        m1 = dict(zip(data.PLAYERS[s + 1].PLAYER_ID, data.PLAYERS[s + 1].MINUTES))
        oc = raw_oncourt_def(data, s + 1)
        r = rat[rat.season == s]
        for p, v in zip(r.PLAYER_ID, r.impact_def):
            if m0.get(p, 0) >= 1000 and m1.get(p, 0) >= 1000:
                rows.append({"PLAYER_ID": int(p), "season": s, "bk": v, "oc_next": oc.get(p, np.nan)})
    R = pd.DataFrame(rows)
    n_pairs = len(R)
    R = R.merge(sd, on=["PLAYER_ID", "season"], how="inner")
    nx = od.assign(season=od.season - 1).rename(columns={"d_rapm": "d_next"})
    R = R.merge(nx, on=["PLAYER_ID", "season"], how="left")
    for c in ("bk", "def_rapm"):
        R["z_" + c] = R.groupby("season")[c].transform(lambda x: (x - x.mean()) / x.std())
    return R, n_pairs


def walk_forward(R):
    R = R.copy(); R["combo"] = np.nan; coefs = {}
    for s in SCORED:
        tr = R[(R.season + 1 < s + 1) & (R.season < s)].dropna(subset=["d_next"])
        if tr.season.nunique() < 2:
            continue
        X = np.column_stack([np.ones(len(tr)), tr.z_bk, tr.z_def_rapm])
        b, *_ = np.linalg.lstsq(X, tr.d_next, rcond=None)
        m = R.season == s
        R.loc[m, "combo"] = b[1] * R.loc[m, "z_bk"] + b[2] * R.loc[m, "z_def_rapm"]
        coefs[s] = [round(float(b[1]), 4), round(float(b[2]), 4)]
    return R[R.season.isin(SCORED)].reset_index(drop=True), coefs


def sp(x, y):
    return np.corrcoef(rankdata(x), rankdata(y))[0, 1]


def paired(d, target, n=2000):
    d = d.dropna(subset=[target, "combo"]).reset_index(drop=True)
    idx = {p: g.index.to_numpy() for p, g in d.groupby("PLAYER_ID")}; ids = np.array(list(idx))
    a, b, t = d.bk.to_numpy(), d.combo.to_numpy(), d[target].to_numpy()
    bs = []
    for _ in range(n):
        i = np.concatenate([idx[p] for p in RNG.choice(ids, len(ids))])
        bs.append(sp(b[i], t[i]) - sp(a[i], t[i]))
    return {"n": int(len(d)), "rho_booker": round(sp(a, t), 4), "rho_combo": round(sp(b, t), 4),
            "diff": round(sp(b, t) - sp(a, t), 4),
            "ci90": [round(float(np.percentile(bs, 5)), 4), round(float(np.percentile(bs, 95)), 4)]}


def dr2(d, target, n=2000):
    d = d.dropna(subset=[target]).reset_index(drop=True)
    idx = {p: g.index.to_numpy() for p, g in d.groupby("PLAYER_ID")}; ids = np.array(list(idx))
    y = d[target].to_numpy(); A = d.z_bk.to_numpy(); B = d.z_def_rapm.to_numpy()
    def f(i):
        X1 = np.column_stack([np.ones(len(i)), A[i]]); X2 = np.column_stack([X1, B[i]])
        r1 = y[i] - X1 @ np.linalg.lstsq(X1, y[i], rcond=None)[0]
        r2 = y[i] - X2 @ np.linalg.lstsq(X2, y[i], rcond=None)[0]
        tss = ((y[i] - y[i].mean()) ** 2).sum()
        return (r1 @ r1 - r2 @ r2) / tss
    allv = f(np.arange(len(d)))
    bs = [f(np.concatenate([idx[p] for p in RNG.choice(ids, len(ids))])) for _ in range(n)]
    return {"dR2": round(float(allv), 4), "ci90": [round(float(np.percentile(bs, 5)), 4), round(float(np.percentile(bs, 95)), 4)]}


def main():
    R, n_pairs = build()
    S, coefs = walk_forward(R)
    res = {"freeze": FREEZE, "pairs_1000min": n_pairs, "with_shot_defense_row": int(len(R)),
           "scored": int(len(S)), "coefs_bk_defrapm": coefs,
           "primary_d_rapm": paired(S, "d_next"), "onc_raw": paired(S, "oc_next"),
           "dR2_d_rapm": dr2(S, "d_next"), "dR2_onc": dr2(S, "oc_next"),
           "by_season": {int(s): {"booker": round(sp(g.bk, g.d_next), 4), "combo": round(sp(g.combo, g.d_next), 4), "n": int(len(g))}
                         for s, g in S.dropna(subset=["d_next"]).groupby("season")}}
    p, o = res["primary_d_rapm"], res["onc_raw"]
    res["decision"] = "PASS (licenses a PROJ-feature test; ships nothing)" if p["ci90"][0] > 0 and o["diff"] >= 0 else "null"
    (C / "shot_defense_test.json").write_text(json.dumps(res, indent=1))
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
