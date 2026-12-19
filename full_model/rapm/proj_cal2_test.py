"""Pre-registered test v2: offseason movers and young top-10 picks in PROJ's calibration step.
Plan: docs/preregistrations/2026-12-19-proj-mover-top10-v2.md (frozen at f29882f before this ran).
Run:  python proj_cal2_test.py   -> cache/proj_cal2_test.json (arm files go to docs/research/referee_scratch-like tmp dir)
"""
import json, os, subprocess, sys, tempfile
import numpy as np, pandas as pd
from scipy.stats import rankdata
from forecast import player_impacts as pi, booker_projection as bp

C = pi.CACHE


def arm(flag, tmp):
    env = dict(os.environ, BOOKER_PROJ_CAL2=flag, BOOKER_PROJ_MOVER="0", BOOKER_PROJ_TOP10="0", BOOKER_PROJ_DRAFT="0", BOOKER_PROJ_YOUNG="0")
    path = os.path.join(tmp, f"arm_{flag}.csv")
    r = subprocess.run([sys.executable, "-c", f"from forecast import booker_projection as b; b.build(out_path=r'{path}')"],
                       env=env, check=True, capture_output=True, text=True)
    return pd.read_csv(path), r.stdout


def main():
    tmp = tempfile.mkdtemp(prefix="cal2_")
    A, _ = arm("0", tmp); B, log = arm("1", tmp)
    prod = pd.read_csv(C / "booker_proj.csv")
    j = A.merge(prod, on=["proj_for_season", "PLAYER_ID"], suffixes=("", "_p"))
    repro = bool(len(j) == len(prod) and np.allclose(j.proj_impact, j.proj_impact_p))
    R = A.rename(columns={"proj_impact": "base"}).merge(B.rename(columns={"proj_impact": "c2"}), on=["proj_for_season", "PLAYER_ID"])
    R["season"] = R.proj_for_season - 1
    live = R[R.proj_for_season == 2027].copy()
    R = R[R.proj_for_season.between(2020, 2026)]
    data = pi.BookerData(seasons=range(2018, 2027))
    mins = {s: data.PLAYERS[s].groupby("PLAYER_ID").MINUTES.sum().to_dict() for s in data.PLAYERS}
    R = R[[mins[s].get(p, 0) >= 1000 and mins[s + 1].get(p, 0) >= 1000 for p, s in zip(R.PLAYER_ID, R.season)]]
    nx = lambda f, c: pd.read_csv(C / f).assign(season=lambda x: x.season - 1)[["PLAYER_ID", "season", c]]
    R = R.merge(nx("pure_rapm.csv", "pure_rapm"), on=["PLAYER_ID", "season"]).merge(nx("lineup_context.csv", "real_pm"), on=["PLAYER_ID", "season"]).reset_index(drop=True)
    rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")[["PLAYER_ID", "season", "player"]]
    F = R[["PLAYER_ID", "season"]].merge(rat, on=["PLAYER_ID", "season"], how="left")
    R["mv"] = bp._moved_off(F).values; R["t10"] = bp._mover_top10(F.copy()).top10_young.values
    rng = np.random.default_rng(20261220)
    idx = {p: g.index.to_numpy() for p, g in R.groupby("PLAYER_ID")}; ids = np.array(list(idx))
    BS = [np.concatenate([idx[p] for p in rng.choice(ids, len(ids))]) for _ in range(4000)]
    sp = lambda x, y: np.corrcoef(rankdata(x), rankdata(y))[0, 1]
    out = {"freeze": "f29882f", "base_reproduces_production": repro, "n": int(len(R)), "offseason_movers": int(R.mv.sum()), "top10_young": int(R.t10.sum()),
           "calibration_coefs_last_folds": [l.strip() for l in log.splitlines() if "proj for" in l][-3:]}
    for y in ("pure_rapm", "real_pm"):
        a, b, t = R.base.to_numpy(), R.c2.to_numpy(), R[y].to_numpy()
        d = np.array([sp(b[i], t[i]) - sp(a[i], t[i]) for i in BS])
        by = {int(s): round(sp(g.c2, g[y]) - sp(g.base, g[y]), 4) for s, g in R.groupby("season")}
        out[y] = {"rho_base": round(sp(a, t), 4), "rho_c2": round(sp(b, t), 4), "diff": round(sp(b, t) - sp(a, t), 4),
                  "ci90": [round(float(np.percentile(d, 5)), 4), round(float(np.percentile(d, 95)), 4)],
                  "ci95": [round(float(np.percentile(d, 2.5)), 4), round(float(np.percentile(d, 97.5)), 4)],
                  "seasons_improved": int(sum(v > 0 for v in by.values())), "by_season": by}
    gaps = {}
    for arm_ in ("base", "c2"):
        b, a = np.polyfit(R[arm_], R.pure_rapm, 1); r = (R.pure_rapm - (a + b * R[arm_])) / b
        gaps[arm_] = {"mover_minus_stayer": round(float(r[R.mv == 1].mean() - r[R.mv == 0].mean()), 3), "top10_young": round(float(r[R.t10 == 1].mean()), 3)}
    out["bias_rating_pts"] = gaps
    out["mover_gap_removed"] = round(1 - gaps["c2"]["mover_minus_stayer"] / gaps["base"]["mover_minus_stayer"], 3)
    ok = (all(out[y]["ci95"][0] > 0 for y in ("pure_rapm", "real_pm")) and all(out[y]["seasons_improved"] >= 5 for y in ("pure_rapm", "real_pm"))
          and out["mover_gap_removed"] >= 0.5)
    out["decision"] = "PASS: ship C2" if ok else "no ship"
    live["chg"] = live.c2 - live.base
    nm = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv"); nm = nm[nm.season == 2026].set_index("PLAYER_ID").player
    live["player"] = live.PLAYER_ID.map(nm)
    out["live_2027"] = {"n": int(len(live)), "max_abs_change": round(float(live.chg.abs().max()), 2),
                        "largest_up": [[r.player, round(r.chg, 2)] for r in live.nlargest(5, "chg").itertuples()],
                        "largest_down": [[r.player, round(r.chg, 2)] for r in live.nsmallest(5, "chg").itertuples()]}
    (C / "proj_cal2_test.json").write_text(json.dumps(out, indent=1))
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
