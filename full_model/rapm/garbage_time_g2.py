"""Garbage-time test G2 (docs/preregistrations/2026-11-13-garbage-time.md): deserved-win v1 on
competitive possessions vs full game, 2024-25, scored with the deserved-win v2 harness (run_test)."""
import json
import numpy as np
import pandas as pd
from forecast import team_scheme as ts, leverage as lev
import dwin_v2_research as dw

e = ts.annotate(2025)
e = e[e.team >= ts.TFLOOR].copy()
val = np.where(e.is3.fillna(0) == 1, 3, 2)
pts = np.where(e.kind == "FGA", val * e.made, 0) + np.where(e.kind == "FT", e.made.astype(int), 0)
e["hp"] = np.where(e.team == e.home, pts, 0); e["ap"] = np.where(e.team != e.home, pts, 0)
e["margin"] = e.groupby("GAME_ID").hp.cumsum() - e.hp - (e.groupby("GAME_ID").ap.cumsum() - e.ap)
rem = np.where(e.PERIOD <= 4, (4 - e.PERIOD) * 720.0 + e.sec.fillna(0), e.sec.fillna(0))
e["garb"] = lev.li_state(e.margin.values, rem) < lev.GARBAGE_LI
print(f"garbage share of FGA {e[e.kind == 'FGA'].garb.mean():.3f}")
rows = []
for gid, g in e.groupby("GAME_ID"):
    rng = np.random.default_rng(int(gid) % (2 ** 31))
    res = {}
    for mode in ("full", "comp"):
        sd = {}
        for side, m in (("home", g.team == g.home), ("away", g.team != g.home)):
            x = g[m & (True if mode == "full" else ~g.garb)]
            f = x[x.kind == "FGA"]
            p = np.clip(f.xfg.fillna(np.where(f.is3 == 1, .36, .53).mean()).values, .005, .995)
            v = np.where(f.is3.fillna(0) == 1, 3, 2)
            ftm = int(((x.kind == "FT") & x.made).sum())
            sd[side] = (rng.random((20000, len(p))) < p) @ v + ftm
        res[mode] = float(np.mean(sd["home"] > sd["away"]) + 0.5 * np.mean(sd["home"] == sd["away"]))
    rows.append({"GAME_ID": int(gid), "dwin_v1": res["full"], "dwin_v2": res["comp"], "xpts_home": 0.0, "xpts_away": 0.0})
sim = pd.DataFrame(rows)
print("NOTE: in run_test output, 'v1' = full game, 'v2' = garbage time excluded")
passed, summ = dw.run_test(sim)
json.dump({k: v for k, v in summ.items()}, open(ts.CACHE / "garbage_time_g2.json", "w"), indent=1, default=float)
