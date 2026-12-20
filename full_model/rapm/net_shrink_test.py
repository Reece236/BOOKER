"""Walk-forward shrinkage of preseason team nets toward the league mean, current engine.
Plan: docs/preregistrations/2026-12-20-versatility-rerun-and-net-shrink.md (frozen at 5544fb0).
Run:  python net_shrink_test.py -> docs/research/net_shrink_test.json
"""
import json
import numpy as np, pandas as pd
from forecast import player_impacts as pi

T = pd.read_csv(pi.CACHE / "team_miss_rows.csv")[["season", "team", "pred_net", "act_net"]]
rng = np.random.default_rng(20261220); out = {"freeze": "5544fb0", "slopes": {}}
T["arm"] = np.nan
for s in range(2021, 2027):
    tr = T[T.season < s]; x = tr.pred_net - tr.groupby("season").pred_net.transform("mean"); y = tr.act_net - tr.groupby("season").act_net.transform("mean")
    raw = float((x * y).sum() / (x * x).sum()); b = float(np.clip(raw, .5, 1.0)); out["slopes"][s] = [round(raw, 3), round(b, 3)]
    m = T.season == s; mu = T.pred_net[m].mean(); T.loc[m, "arm"] = mu + b * (T.pred_net[m] - mu)
E = T.dropna(subset=["arm"]).reset_index(drop=True)
rm = lambda d, c: float(np.sqrt(((d.act_net - d[c]) ** 2).mean()))
groups = [g.index.to_numpy() for _, g in E.groupby("season")]
bs = []
for _ in range(4000):
    d = E.iloc[np.concatenate([rng.choice(g, len(g)) for g in groups])]; bs.append(rm(d, "arm") - rm(d, "pred_net"))
x = E.pred_net - E.groupby("season").pred_net.transform("mean"); y = E.act_net - E.groupby("season").act_net.transform("mean")
out.update(n=int(len(E)), slope_all_2018_2026=round(float(np.polyfit(T.pred_net, T.act_net, 1)[0]), 3), slope_test_seasons=round(float((x * y).sum() / (x * x).sum()), 3),
           rmse_base=round(rm(E, "pred_net"), 3), rmse_arm=round(rm(E, "arm"), 3), diff=round(rm(E, "arm") - rm(E, "pred_net"), 3),
           ci90=[round(float(np.percentile(bs, 5)), 3), round(float(np.percentile(bs, 95)), 3)],
           by_season={int(s): round(rm(g, "arm") - rm(g, "pred_net"), 3) for s, g in E.groupby("season")})
out["decision"] = "PASS: ship" if out["ci90"][1] < 0 else "no ship"
open("docs/research/net_shrink_test.json", "w").write(json.dumps(out, indent=1)); print(json.dumps(out))
