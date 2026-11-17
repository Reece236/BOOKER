"""Test: does the in-season filter move improve next-season projections?
Pre-registration: docs/preregistrations/2026-11-17-live-rating-in-projections.md"""
import json
import numpy as np
import pandas as pd
from scipy.stats import spearmanr

C = "cache/"
proj = pd.read_csv(C + "booker_proj.csv")
pure = pd.read_csv(C + "pure_rapm.csv"); pure = pure[pure.minutes >= 500]
lctx = pd.read_csv(C + "lineup_context.csv"); lctx = lctx[lctx.poss >= 1000]
gr = pd.read_csv(C + "player_grades.csv")[["PLAYER_ID", "season", "age"]]
curve = lambda a: np.where(a - 27 <= 0, -0.047, -0.040) * (a - 27.0) ** 2
GRID = [0, .25, .5, .75, 1.0, 1.5]


def frame(t, frac):
    s = pd.read_parquet(C + f"seq_players_{t}.parquet")
    s["r"] = s.o + s.d
    dates = np.sort(s.date.unique()); cut = dates[int(len(dates) * frac)]
    op = s.sort_values("date").groupby("PLAYER_ID").r.first()
    nw = s[s.date < cut].sort_values("date").groupby("PLAYER_ID").r.last()
    d = proj[proj.proj_for_season == t][["PLAYER_ID", "proj_impact"]].copy()
    d["move"] = d.PLAYER_ID.map(nw - op)
    d = d.dropna(subset=["move"]).merge(gr[gr.season == t], on="PLAYER_ID", how="left")
    d["A"] = d.proj_impact + np.where(d.age.notna(), curve(d.age.fillna(27) + 1) - curve(d.age.fillna(27)), 0.0)
    d["pure"] = d.PLAYER_ID.map(pure[pure.season == t + 1].set_index("PLAYER_ID").pure_rapm)
    d["rpm"] = d.PLAYER_ID.map(lctx[lctx.season == t + 1].set_index("PLAYER_ID").real_pm)
    return d


def rho(d, w, tgt):
    m = d[d[tgt].notna()]
    return spearmanr(m.A + w * m.move, m[tgt])[0]


def run(frac):
    out = {}
    tr = {t: frame(t, frac) for t in (2021, 2022, 2023)}
    sel = {w: np.mean([rho(tr[t], w, "pure") for t in tr]) for w in GRID}
    w = max(GRID, key=lambda k: sel[k])
    out["train_rho_by_w"] = {str(k): round(v, 4) for k, v in sel.items()}; out["w"] = w
    te = {t: frame(t, frac) for t in (2024, 2025)}
    rng = np.random.default_rng(1)
    for tgt in ("pure", "rpm"):
        diffs = [np.mean([rho(te[t], w, tgt) - rho(te[t], 0, tgt) for t in te])]
        bs = []
        for _ in range(2000):
            bt = {t: te[t].iloc[rng.integers(0, len(te[t]), len(te[t]))] for t in te}
            bs.append(np.mean([rho(bt[t], w, tgt) - rho(bt[t], 0, tgt) for t in bt]))
        out[tgt] = {"rho_A": round(float(np.mean([rho(te[t], 0, tgt) for t in te])), 4),
                    "rho_B": round(float(np.mean([rho(te[t], w, tgt) for t in te])), 4),
                    "diff": round(float(diffs[0]), 4), "ci": [round(float(np.percentile(bs, 2.5)), 4), round(float(np.percentile(bs, 97.5)), 4)],
                    "n": {str(t): int(te[t][tgt].notna().sum()) for t in te}}
    return out


if __name__ == "__main__":
    res = {"cut50": run(0.5), "cut25": run(0.25)}
    print(json.dumps(res, indent=1))
    json.dump(res, open(C + "live_rating_proj_test.json", "w"), indent=1)
