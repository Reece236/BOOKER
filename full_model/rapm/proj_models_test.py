"""Pre-registered test: TabM in place of the ridge (arm T) and a per-skill development model (arm D).
Plan: docs/preregistrations/2026-12-20-proj-tabm-and-skill-development.md (frozen at 4c126df).
Run:  python proj_models_test.py [--rebuild] -> docs/research/proj_models_test.json
"""
import json, os, subprocess, sys
from pathlib import Path
import numpy as np, pandas as pd
from scipy.stats import rankdata
from forecast import player_impacts as pi, uncertainty as unc, skill_dev

C = pi.CACHE; TMP = Path("/tmp/pm_arms"); TMP.mkdir(exist_ok=True)
ARMS = {"base": ("0", "ridge"), "T": ("0", "tabm"), "blend": ("0", "blend"), "D": ("1", "ridge"), "D18": ("2", "ridge")}


def arm(name):
    path = TMP / f"{name}.csv"
    if "--rebuild" in sys.argv or not path.exists():
        env = dict(os.environ, BOOKER_PROJ_DEV=ARMS[name][0], BOOKER_PROJ_MODEL=ARMS[name][1])
        subprocess.run([sys.executable, "-c", f"from forecast import booker_projection as b; b.build(out_path=r'{path}')"], env=env, check=True, stdout=subprocess.DEVNULL)
    return pd.read_csv(path).rename(columns={"proj_impact": name})


def main():
    R = None
    for a in ARMS:
        d = arm(a); R = d if R is None else R.merge(d, on=["proj_for_season", "PLAYER_ID"])
    prod = pd.read_csv(C / "booker_proj.csv"); j = R.merge(prod, on=["proj_for_season", "PLAYER_ID"])
    out = {"freeze": "4c126df", "base_reproduces_production": bool(len(j) == len(prod) and np.allclose(j.base, j.proj_impact))}
    R["season"] = R.proj_for_season - 1
    R[R.proj_for_season == 2027].drop(columns="season").to_csv("docs/proj_2027_forward_arms_models.csv", index=False)
    ALL = R[R.proj_for_season.between(2020, 2026)].copy()
    # tail check: each season's 20 highest base forecasts
    top = ALL.sort_values("base", ascending=False).groupby("season").head(20)
    out["tail_top20_mean"] = {a: round(float(top[a].mean()), 2) for a in ARMS}
    out["tail_ratio_vs_base"] = {a: round(float(top[a].mean() / top.base.mean()), 3) for a in ARMS if a != "base"}
    out["max_forecast_mean"] = {a: round(float(ALL.groupby("season")[a].max().mean()), 2) for a in ARMS}
    data = pi.BookerData(seasons=range(2018, 2027))
    mins = {s: data.PLAYERS[s].groupby("PLAYER_ID").MINUTES.sum().to_dict() for s in data.PLAYERS}
    R = ALL[[mins[s].get(p, 0) >= 1000 and mins[s + 1].get(p, 0) >= 1000 for p, s in zip(ALL.PLAYER_ID, ALL.season)]]
    nx = lambda f, c: pd.read_csv(C / f).assign(season=lambda x: x.season - 1)[["PLAYER_ID", "season", c]]
    R = R.merge(nx("pure_rapm.csv", "pure_rapm"), on=["PLAYER_ID", "season"]).merge(nx("lineup_context.csv", "real_pm"), on=["PLAYER_ID", "season"]).reset_index(drop=True)
    rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")[["PLAYER_ID", "season", "player"]]
    R = R.merge(rat, on=["PLAYER_ID", "season"], how="left")
    R["age"] = unc.attach_attrs(R[["player", "season"]].assign(minutes=1000)).age.values
    out["n"] = int(len(R)); out["n_under_25"] = int((R.age < 25).sum())
    rng = np.random.default_rng(20261221)
    idx = {p: g.index.to_numpy() for p, g in R.groupby("PLAYER_ID")}; ids = np.array(list(idx))
    BS = [np.concatenate([idx[p] for p in rng.choice(ids, len(ids))]) for _ in range(4000)]
    sp = lambda x, y: np.corrcoef(rankdata(x), rankdata(y))[0, 1]

    def cmp(a, y, mask=None):
        m = np.ones(len(R), bool) if mask is None else np.asarray(mask, bool)
        b0, b1, t = R.base.to_numpy(), R[a].to_numpy(), R[y].to_numpy()
        d = np.array([sp(b1[i][m[i]], t[i][m[i]]) - sp(b0[i][m[i]], t[i][m[i]]) for i in BS])
        by = {int(s): round(sp(g[a], g[y]) - sp(g.base, g[y]), 4) for s, g in R[m].groupby("season")}
        q = lambda p: round(float(np.percentile(d, p)), 4)
        return {"n": int(m.sum()), "rho_base": round(sp(b0[m], t[m]), 4), "rho_arm": round(sp(b1[m], t[m]), 4), "diff": round(sp(b1[m], t[m]) - sp(b0[m], t[m]), 4),
                "ci90": [q(5), q(95)], "ci95": [q(2.5), q(97.5)], "seasons_improved": int(sum(v > 0 for v in by.values())), "by_season": by}
    for a in ("T", "blend", "D", "D18"):
        out[a] = {y: cmp(a, y) for y in ("pure_rapm", "real_pm")}
        out[a]["under_25"] = {y: cmp(a, y, R.age < 25) for y in ("pure_rapm", "real_pm")}
    ok = lambda a: all(out[a][y]["ci95"][0] > 0 and out[a][y]["seasons_improved"] >= 5 for y in ("pure_rapm", "real_pm"))
    out["decision_T"] = "PASS: ship" if ok("T") and out["tail_ratio_vs_base"]["T"] >= .9 else "no ship"
    out["decision_D"] = "PASS: ship" if ok("D") else "no ship"
    # how well the skill forecasts beat "next = this", by age band (outcome seasons 2020-2026, 500+ minutes both)
    S = skill_dev.skill_panel(); F = skill_dev.forecasts(S)
    nxs = S[["PLAYER_ID", "season", "minutes"] + skill_dev.SKILLS].copy(); nxs["season"] -= 1
    E = S.merge(F, on=["PLAYER_ID", "season"]).merge(nxs, on=["PLAYER_ID", "season"], suffixes=("", "_n"))
    E = E[E.season.between(2019, 2025) & (E.minutes >= 500) & (E.minutes_n >= 500)]
    sk = {}
    for lab, m in (("under 23", E.age < 23), ("23-26", E.age.between(23, 26)), ("27+", E.age > 26)):
        g = E[m]; r = []
        for k in skill_dev.SKILLS:
            h = g.dropna(subset=[k, k + "_n", "f_" + k])
            r.append(1 - ((h[k + "_n"] - h["f_" + k]) ** 2).mean() / ((h[k + "_n"] - h[k]) ** 2).mean())
        sk[lab] = {"n": int(len(g)), "median_error_reduction_vs_no_change": round(float(np.median(r)), 3),
                   "box": round(float(r[skill_dev.SKILLS.index("box")]), 3), "true_3p": round(float(r[skill_dev.SKILLS.index("true_3p")]), 3)}
    out["skill_forecast_mse_reduction"] = sk
    open("docs/research/proj_models_test.json", "w").write(json.dumps(out, indent=1))
    for a in ("T", "blend", "D", "D18"):
        for y in ("pure_rapm", "real_pm"):
            v, u = out[a][y], out[a]["under_25"][y]
            print(f"{a:6s} {y:10s} {v['rho_base']:.4f}->{v['rho_arm']:.4f} diff {v['diff']:+.4f} 90% {v['ci90']} 95% {v['ci95']} seasons {v['seasons_improved']}/7 | under25 {u['diff']:+.4f} 90% {u['ci90']}")
    print({k: out[k] for k in ("base_reproduces_production", "n", "n_under_25", "tail_top20_mean", "tail_ratio_vs_base", "max_forecast_mean", "decision_T", "decision_D", "skill_forecast_mse_reduction")})


if __name__ == "__main__":
    main()
