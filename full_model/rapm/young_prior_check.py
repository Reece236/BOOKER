"""Do in-season BOOKER ratings lag for rookies / sophomores?

At 25 / 50 / 75% of each regular season (2019-2026): filter rating (pre-game o+d, sequential
Kalman) vs rest-of-season pure RAPM (players >= 500 later minutes). Pooled OLS of RoS on the
rating, then mean residual and within-group slope by experience (1st / 2nd / 3rd+ season).
Positive residual or slope > 1 for the young groups = ratings too sticky for them.
Player-cluster bootstrap CIs.
"""
import numpy as np
import pandas as pd

import compare_darko as cd
from forecast import player_impacts as pi
from forecast import sequential as sq

data = pi.BookerData()
debut = sq._debut_season(data)
rows = []
for s in range(2019, 2027):
    seq = pd.read_parquet(pi.CACHE / f"seq_players_{s}.parquet")
    seq["v"] = seq.o + seq.d
    g = data.GAMES[s]; g = g[g.SEASON_TYPE == "Regular Season"]
    dates = sorted(g.DATE.unique())
    open_ = seq.sort_values("date").groupby("PLAYER_ID").v.first()
    for q in (0.25, 0.5, 0.75):
        cut = dates[int(len(dates) * q)]
        ros = cd.rest_of_season(data, s, cut)
        ros = ros[ros["min"] >= 500]
        r = seq[seq.date >= cut].sort_values("date").groupby("PLAYER_ID").v.first()
        d = ros.assign(rating=ros.PLAYER_ID.map(r), opening=ros.PLAYER_ID.map(open_)).dropna(subset=["rating"])
        d["exp"] = [s - debut.get(int(p), s) + 1 for p in d.PLAYER_ID]
        d["season"], d["q"] = s, q
        rows.append(d)
    print("done", s, flush=True)
D = pd.concat(rows, ignore_index=True)
D["grp"] = np.where(D.exp == 1, "rookie", np.where(D.exp == 2, "2nd year", "3rd+"))
rng = np.random.default_rng(4)


def stats(d):
    b = np.polyfit(d.rating, d.pure, 1)                       # pooled fit within this sample
    d = d.assign(res=d.pure - np.polyval(b, d.rating))
    out = {}
    for gname, gg in d.groupby("grp"):
        out[gname] = (gg.res.mean(), np.polyfit(gg.rating, gg.pure, 1)[0] / b[0], (gg.pure - gg.rating).mean())
    return out


for q in (0.25, 0.5, 0.75):
    d = D[D.q == q]
    est = stats(d)
    pids = d.PLAYER_ID.unique(); by = {p: x for p, x in d.groupby("PLAYER_ID")}
    bs = [stats(pd.concat([by[p] for p in rng.choice(pids, len(pids))])) for _ in range(500)]
    print(f"\ncut {int(q * 100)}% of season (n={len(d)})")
    for gname in ("rookie", "2nd year", "3rd+"):
        r = np.array([b[gname][0] for b in bs if gname in b]); sl = np.array([b[gname][1] for b in bs if gname in b])
        n = int((d.grp == gname).sum())
        print(f"  {gname:8s} n={n:4d}  mean residual {est[gname][0]:+.3f} [{np.percentile(r, 2.5):+.3f}, {np.percentile(r, 97.5):+.3f}]"
              f"  | relative slope {est[gname][1]:.2f} [{np.percentile(sl, 2.5):.2f}, {np.percentile(sl, 97.5):.2f}]")
D.to_csv(pi.CACHE / "young_prior_check.csv", index=False)
