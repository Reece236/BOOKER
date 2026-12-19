"""Pre-registered test: team-changers and young top-10 picks in BOOKER-PROJ.
Plan: docs/preregistrations/2026-12-19-proj-mover-top10.md (frozen at 949345c before this ran).
Run:  python proj_mover_top10_test.py   -> cache/proj_mover_top10_test.json (writes no production file)
"""
import json, os, subprocess, sys
import numpy as np, pandas as pd
from scipy.stats import rankdata
from forecast import player_impacts as pi, uncertainty as unc

C = pi.CACHE
ARMS = {"base": ("0", "0"), "MT": ("1", "1"), "M": ("1", "0"), "T": ("0", "1")}


def run_arm(name):
    m, t = ARMS[name]
    env = dict(os.environ, BOOKER_PROJ_MOVER=m, BOOKER_PROJ_TOP10=t, BOOKER_PROJ_DRAFT="0", BOOKER_PROJ_YOUNG="0")
    path = C / f"proj_arm_{name}.csv"
    subprocess.run([sys.executable, "-c", f"from forecast import booker_projection as b; b.build(out_path=r'{path}')"],
                   env=env, check=True, stdout=subprocess.DEVNULL)
    return pd.read_csv(path).rename(columns={"proj_impact": name})


def main():
    R = None
    for a in ARMS:
        d = run_arm(a); R = d if R is None else R.merge(d, on=["proj_for_season", "PLAYER_ID"])
    prod = pd.read_csv(C / "booker_proj.csv")
    j = R.merge(prod, on=["proj_for_season", "PLAYER_ID"])
    repro = bool(len(j) == len(prod) and np.allclose(j.base, j.proj_impact))
    R["season"] = R.proj_for_season - 1
    R = R[R.proj_for_season.between(2020, 2026)]
    data = pi.BookerData(seasons=range(2018, 2027))
    mins = {s: data.PLAYERS[s].groupby("PLAYER_ID").MINUTES.sum().to_dict() for s in data.PLAYERS}
    R = R[[mins[s].get(p, 0) >= 1000 and mins[s + 1].get(p, 0) >= 1000 for p, s in zip(R.PLAYER_ID, R.season)]]
    nx = lambda f, c: pd.read_csv(C / f).assign(season=lambda x: x.season - 1)[["PLAYER_ID", "season", c]]
    R = R.merge(nx("pure_rapm.csv", "pure_rapm"), on=["PLAYER_ID", "season"]).merge(nx("lineup_context.csv", "real_pm"), on=["PLAYER_ID", "season"])
    T = pd.read_csv(C / "talent_changers_rows.csv")[["PLAYER_ID", "t", "moved_pre" if False else "moved", "yp", "pick", "age"]].rename(columns={"t": "season"})
    R = R.merge(T, on=["PLAYER_ID", "season"], how="left").reset_index(drop=True)
    from forecast import booker_projection as bp
    rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")[["PLAYER_ID", "season", "player"]]
    F = bp._mover_top10(R[["PLAYER_ID", "season"]].merge(rat, on=["PLAYER_ID", "season"], how="left"))
    R["mv"] = F.moved.values; R["t10"] = F.top10_young.values
    rng = np.random.default_rng(20261219)
    idx = {p: g.index.to_numpy() for p, g in R.groupby("PLAYER_ID")}; ids = np.array(list(idx))
    BS = [np.concatenate([idx[p] for p in rng.choice(ids, len(ids))]) for _ in range(2000)]
    sp = lambda x, y: np.corrcoef(rankdata(x), rankdata(y))[0, 1]

    def cmp(arm, y, mask=None):
        m = np.ones(len(R), bool) if mask is None else np.asarray(mask, bool)
        a, b, t = R.base.to_numpy(), R[arm].to_numpy(), R[y].to_numpy()
        d = [sp(b[i][m[i]], t[i][m[i]]) - sp(a[i][m[i]], t[i][m[i]]) for i in BS]
        return {"n": int(m.sum()), "rho_base": round(sp(a[m], t[m]), 4), "rho_arm": round(sp(b[m], t[m]), 4),
                "diff": round(sp(b[m], t[m]) - sp(a[m], t[m]), 4), "ci90": [round(float(np.percentile(d, 5)), 4), round(float(np.percentile(d, 95)), 4)]}
    out = {"freeze": "949345c", "base_reproduces_production": repro, "n": int(len(R)), "movers": int(R.mv.sum()), "top10_young": int(R.t10.sum())}
    for arm in ("MT", "M", "T"):
        out[arm] = {y: cmp(arm, y) for y in ("pure_rapm", "real_pm")}
        out[arm]["movers_only"] = cmp(arm, "pure_rapm", R.mv == 1); out[arm]["stayers_only"] = cmp(arm, "pure_rapm", R.mv == 0)
        out[arm]["under_25"] = cmp(arm, "pure_rapm", R.age < 25)
    # mean deviation of the two groups before / after (pure RAPM, calibrated on all rows, rating points)
    for arm in ("base", "MT"):
        b, a = np.polyfit(R[arm], R.pure_rapm, 1); r = (R.pure_rapm - (a + b * R[arm])) / b
        out[f"mean_dev_{arm}"] = {"movers": round(float(r[R.mv == 1].mean()), 2), "stayers": round(float(r[R.mv == 0].mean()), 2), "top10_young": round(float(r[R.t10 == 1].mean()), 2)}
    ok = lambda arm: all(out[arm][y]["ci90"][0] > 0 for y in ("pure_rapm", "real_pm"))
    out["decision"] = "PASS: ship MT" if ok("MT") else ("PASS: ship M" if ok("M") else ("PASS: ship T" if ok("T") else "no ship"))
    (C / "proj_mover_top10_test.json").write_text(json.dumps(out, indent=1))
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
