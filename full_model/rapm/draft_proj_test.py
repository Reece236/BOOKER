"""Pre-registered test: draft slot in BOOKER-PROJ.
Plan: docs/preregistrations/2026-12-15-draft-slot-in-proj.md (frozen at fdd234b before this ran).

Run:  python draft_proj_test.py   -> cache/draft_proj_test.json (+ draft_proj_A.csv / _B.csv)
"""
import json
import os
import subprocess
import sys

import numpy as np
import pandas as pd
from scipy.stats import rankdata

from forecast import player_impacts as pi

CACHE = pi.CACHE
FREEZE = "fdd234bf64265d2b23e791f8fdb9483f6bd99ca8"


def run_arm(flag, path):
    env = dict(os.environ, BOOKER_PROJ_DRAFT=flag)
    code = f"from forecast import booker_projection as b; b.build(out_path=r'{path}')"
    subprocess.run([sys.executable, "-c", code], env=env, check=True, stdout=subprocess.DEVNULL)


def paired(R, grp, target, n=2000, seed=20261215):
    d = R[grp].dropna(subset=[target]).reset_index(drop=True)
    rng = np.random.default_rng(seed)
    idx = {p: g.index.to_numpy() for p, g in d.groupby("PLAYER_ID")}; pids = np.array(list(idx))
    a, b, t = d.A.to_numpy(), d.B.to_numpy(), d[target].to_numpy()
    sp = lambda x, y: np.corrcoef(rankdata(x), rankdata(y))[0, 1]
    bs = []
    for _ in range(n):
        i = np.concatenate([idx[p] for p in rng.choice(pids, len(pids))])
        bs.append(sp(b[i], t[i]) - sp(a[i], t[i]))
    return {"n": int(len(d)), "rhoA": round(sp(a, t), 4), "rhoB": round(sp(b, t), 4), "diff": round(sp(b, t) - sp(a, t), 4),
            "ci90": [round(float(np.percentile(bs, 5)), 4), round(float(np.percentile(bs, 95)), 4)]}


def main():
    pa, pb = CACHE / "draft_proj_A.csv", CACHE / "draft_proj_B.csv"
    run_arm("0", pa); run_arm("1", pb)
    A = pd.read_csv(pa).rename(columns={"proj_impact": "A"}); B = pd.read_csv(pb).rename(columns={"proj_impact": "B"})
    prod = pd.read_csv(CACHE / "booker_proj.csv")
    same = A.merge(prod, on=["proj_for_season", "PLAYER_ID"])
    repro = bool(len(same) == len(prod) and np.allclose(same.A, same.proj_impact))
    R = A.merge(B, on=["proj_for_season", "PLAYER_ID"])
    R["season"] = R.proj_for_season - 1
    R = R[R.proj_for_season.between(2020, 2026)]
    data = pi.BookerData(seasons=range(2018, 2027))
    mins = {s: dict(zip(data.PLAYERS[s].PLAYER_ID, data.PLAYERS[s].MINUTES)) for s in data.PLAYERS}
    R["min_s"] = [mins.get(s, {}).get(p, 0) for p, s in zip(R.PLAYER_ID, R.season)]
    R["min_n"] = [mins.get(s + 1, {}).get(p, 0) for p, s in zip(R.PLAYER_ID, R.season)]
    R = R[(R.min_s >= 1000) & (R.min_n >= 1000)]
    nx = lambda df, c: df.assign(season=df.season - 1)[["PLAYER_ID", "season", c]]
    R = R.merge(nx(pd.read_csv(CACHE / "pure_rapm.csv"), "pure_rapm"), on=["PLAYER_ID", "season"], how="left")
    R = R.merge(nx(pd.read_csv(CACHE / "lineup_context.csv"), "real_pm"), on=["PLAYER_ID", "season"], how="left")
    from forecast import uncertainty as unc
    rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")[["PLAYER_ID", "season", "player"]]
    R = R.merge(rat, on=["PLAYER_ID", "season"], how="left")
    R["age"] = unc.attach_attrs(R[["player", "season"]].assign(minutes=R.min_s)).age.values
    from forecast import booker_projection as bp
    df = bp._draft_feats(R[["PLAYER_ID", "season", "player", "age"]].copy())
    R["yp"] = np.where(df.young > 0, df.young_yp, np.nan)
    R = R.reset_index(drop=True)
    groups = {"young (age < 25)": R.age < 25, "all": R.age.notna() | R.age.isna(), "second-year (yp 1 -> 2)": R.yp == 1,
              "age 25+": R.age >= 25}
    res = {"freeze": FREEZE, "armA_reproduces_production": repro, "n_all": int(len(R))}
    for g, m in groups.items():
        res[g] = {t: paired(R, m.to_numpy(), t) for t in ("pure_rapm", "real_pm")}
    y, a = res["young (age < 25)"], res["all"]
    ok = (y["pure_rapm"]["ci90"][0] > 0 and y["real_pm"]["diff"] >= 0
          and a["pure_rapm"]["diff"] >= -0.002 and a["real_pm"]["diff"] >= -0.002)
    res["decision"] = "PASS: ship arm B" if ok else "no ship"
    (CACHE / "draft_proj_test.json").write_text(json.dumps(res, indent=1))
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
