"""BOOKER vs multi-year (3-season) RAPM as a ranking of next-season value.

Pre-registered: 3yr RAPM = prior-free ridge on REGULAR-season stints of seasons t-2..t,
POSS-weighted, net per 100; primary alpha 2800 (repo standard, forecast.arbiters), also
alpha 1000 / 8000 and a recency-weighted version (1, .6, .36 like BOOKER's decay).
Pairs/targets/bootstrap identical to metric_eval: players >= 1000 min in t and t+1;
targets next-season pure RAPM and next-season real +/-; player-cluster bootstrap.
"""
import numpy as np
import pandas as pd
from scipy.sparse import vstack
from scipy.stats import spearmanr
from sklearn.linear_model import Ridge

import metric_eval as me
from forecast import arbiters as ar
from forecast import player_impacts as pi

data = pi.BookerData(seasons=range(2015, 2027))
VARIANTS = {"RAPM3_a2800": (2800, (1, 1, 1)), "RAPM3_a1000": (1000, (1, 1, 1)),
            "RAPM3_a8000": (8000, (1, 1, 1)), "RAPM3_decay": (2800, (1, .6, .36))}
rows = []
for s in range(2017, 2026):
    parts = [(ar._regular(data, t), w) for t, w in zip((s, s - 1, s - 2), (1, 1, 1)) if t in data.STINTS]
    if len(parts) < 3:
        continue
    st = pd.concat([p for p, _ in parts], ignore_index=True)
    X, ids = ar._design(st)
    age = np.concatenate([np.full(len(p), k) for k, (p, _) in enumerate(parts)])
    for name, (alpha, wts) in VARIANTS.items():
        sw = st.POSS.to_numpy(float) * np.array(wts)[age]
        m = Ridge(alpha=alpha).fit(X, st.Y, sample_weight=sw)
        rows += [{"PLAYER_ID": int(p), "season": s, "var": name, "v": float(c)} for p, c in zip(ids, m.coef_)]
    print("built", s, flush=True)
R = pd.DataFrame(rows).pivot_table(index=["PLAYER_ID", "season"], columns="var", values="v").reset_index()

panel = me.build_panel().merge(R, on=["PLAYER_ID", "season"], how="left")
q = panel[panel.minutes >= 1000]
nxt = panel[["PLAYER_ID", "season", "PURE_RAPM", "real_pm", "team", "minutes"]].rename(
    columns={"PURE_RAPM": "T_rapm", "real_pm": "T_pm", "team": "team_n", "minutes": "min_n"}).copy()
nxt["season"] -= 1
pair = q.merge(nxt, on=["PLAYER_ID", "season"])
pair = pair[pair.min_n >= 1000].copy(); pair["moved"] = pair.team != pair.team_n
rng = np.random.default_rng(9)


def boot(d, a, b, t, n=2000):
    d = d.dropna(subset=[a, b, t]); pids = d.PLAYER_ID.unique(); g = {p: x for p, x in d.groupby("PLAYER_ID")}
    bs = []
    for _ in range(n):
        x = pd.concat([g[p] for p in rng.choice(pids, len(pids))])
        bs.append(spearmanr(x[a], x[t])[0] - spearmanr(x[b], x[t])[0])
    return len(d), spearmanr(d[a], d[t])[0], spearmanr(d[b], d[t])[0], np.percentile(bs, [2.5, 97.5])


print(f"pairs {len(pair)} (seasons {pair.season.min()}-{pair.season.max()}), movers {pair.moved.sum()}")
for t, lab in (("T_rapm", "next-season pure RAPM"), ("T_pm", "next-season real +/-")):
    for sub, nm in ((pair, "all"), (pair[pair.moved], "team-changers")):
        for v in VARIANTS:
            n, a, b, ci = boot(sub, "BOOKER", v, t)
            print(f"{lab:23s} {nm:13s} BOOKER {a:.3f} vs {v:12s} {b:.3f}  diff {a - b:+.3f} [{ci[0]:+.3f}, {ci[1]:+.3f}]  n={n}", flush=True)
nx = panel[["PLAYER_ID", "season", "BOOKER", "RAPM3_a2800"]].copy(); nx["season"] -= 1
yy = q.merge(nx, on=["PLAYER_ID", "season"], suffixes=("", "_n")).dropna()
print("year-over-year: BOOKER", round(spearmanr(yy.BOOKER, yy.BOOKER_n)[0], 3), "| RAPM3", round(spearmanr(yy.RAPM3_a2800, yy.RAPM3_a2800_n)[0], 3))
