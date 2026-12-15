"""Offense/defense split of the box-score prior, fitted to what lineups say (2026-12 fix).

THE BUG IT REPLACES. bookerformer.prepare_data used to split the total box prior T by an
offensive share s in [0.22, 0.78] (enhanced_impacts.box_off_def_shares):
    prior_off = T * s,   prior_def = T * (1 - s)
Both halves carry T's sign and size, so every good player got a good-offense AND a
good-defense prior and every below-average player a bad-offense AND bad-defense prior.
The posterior inherited it: corr(impact_off, impact_def) +.46 to +.51, while prior-free
O/D RAPM reads -.24 and DARKO / LEBRON about -.12 (benchmarks.py). It also ran backwards
for negative totals: a below-average creator (T = -3, s = .7) got the MORE negative
offense prior (-2.1) -- the share meant to mark his offense as his strength marked it as
his weakness.

THE FIX. Keep the total prior T (validated; unchanged) and give the split its own
evidence: predict the O-minus-D gap from box rates with a ridge trained on prior-free
single-season O/D RAPM,
    prior_off = (T + G) / 2,   prior_def = (T - G) / 2,   G = shrink * ridge(box rates)
so the sum is untouched and only the split moves. The gap model is a population map (~20
coefficients over ~4,000 player-seasons), trained on seasons strictly before the target
season; features come from the player's latest box season strictly before the target
(the same as-of rule as box_off_def_shares). Unknown players get G = 0.

Public:  gap_prior(data, target_season, pids) -> {pid: G}
         build_od_rapm(data, seasons)        -> DataFrame cached at cache/od_rapm.csv
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix, vstack
from sklearn.linear_model import Ridge

from . import arbiters as ar
from . import enhanced_impacts as ei
from . import player_impacts as pi

CACHE = pi.CACHE
OD_PATH = CACHE / "od_rapm.csv"
ALPHA_RAPM = 2800.0
ALPHA_GAP = 1000.0        # ridge on standardized box rates; season-held-out CV is flat (r .548 at 1..1000, od_gate.py)
MIN_TRAIN_MIN = 500
SHRINK_K = 600.0          # minutes at which the gap prior keeps half its predicted size

_FEATS = ["ast", "tov", "pts", "fga", "fta", "tpa", "orb", "drb", "stl", "blk", "pf",
          "ts", "usg", "ows", "dws", "bpm"]


def od_rapm(data, s):
    """Prior-free O/D ridge RAPM on season s regular-season stints. Positive = good."""
    st = ar._regular(data, s)
    ids = sorted({p for l in st.home for p in l} | {p for l in st.away for p in l})
    col = {p: i for i, p in enumerate(ids)}
    n = len(ids)

    def block(off, dfn):
        r, c = [], []
        for i, (o, d) in enumerate(zip(off, dfn)):
            for p in o:
                r.append(i); c.append(col[p])
            for p in d:
                r.append(i); c.append(n + col[p])
        return csr_matrix((np.ones(len(r)), (r, c)), shape=(len(off), 2 * n))

    X = vstack([block(st.home, st.away), block(st.away, st.home)]).tocsr()
    y = np.concatenate([st.Y_OFF_HOME, st.Y_DEF_HOME])
    w = np.concatenate([st.POSS, st.POSS])
    y = y - np.average(y, weights=w)
    c = Ridge(alpha=ALPHA_RAPM, fit_intercept=False).fit(X, y, sample_weight=w).coef_
    return {p: (float(c[col[p]]), float(-c[n + col[p]])) for p in ids}


def build_od_rapm(data, seasons):
    old = pd.read_csv(OD_PATH) if OD_PATH.exists() else pd.DataFrame(
        columns=["season", "PLAYER_ID", "o_rapm", "d_rapm", "minutes"])
    todo = [s for s in seasons if s in data.STINTS and s not in set(old.season)]
    rows = []
    for s in todo:
        mins = dict(zip(data.PLAYERS[s].PLAYER_ID, data.PLAYERS[s].MINUTES))
        for p, (o, d) in od_rapm(data, s).items():
            rows.append({"season": s, "PLAYER_ID": int(p), "o_rapm": round(o, 3),
                         "d_rapm": round(d, 3), "minutes": float(mins.get(p, 0.0))})
    if rows:
        old = pd.concat([old, pd.DataFrame(rows)], ignore_index=True)
        old.sort_values(["season", "PLAYER_ID"]).to_csv(OD_PATH, index=False)
    return old


def _box_rates():
    bk = ei._load_box_table().copy()
    mp = bk.minutesPlayed.clip(lower=1.0)
    per = lambda c: 36.0 * pd.to_numeric(bk[c], errors="coerce").fillna(0) / mp
    f = pd.DataFrame({
        "nm": bk.nm, "season": bk.season.astype(int), "mp": bk.minutesPlayed.astype(float),
        "ast": per("total_assists"), "tov": per("total_turnovers"), "pts": per("total_points"),
        "fga": per("total_fieldAttempts"), "fta": per("total_ftAttempts"),
        "tpa": per("total_threeAttempts"), "orb": per("total_offensiveRb"),
        "drb": per("total_defensiveRb"), "stl": per("total_steals"), "blk": per("total_blocks"),
        "pf": per("total_personalFouls"),
        "ts": pd.to_numeric(bk.tsPercent, errors="coerce"),
        "usg": pd.to_numeric(bk.usagePercent, errors="coerce"),
        "ows": 48.0 * pd.to_numeric(bk.offensiveWS, errors="coerce") / mp,
        "dws": 48.0 * pd.to_numeric(bk.defensiveWS, errors="coerce") / mp,
        "bpm": pd.to_numeric(bk.box, errors="coerce").clip(-10, 12),
    })
    return f.dropna(subset=_FEATS)


def _pid_names(data, upto):
    out = {}
    for s in data.seasons:
        if s > upto or s not in data.PLAYERS:
            continue
        for pid, nm in zip(data.PLAYERS[s].PLAYER_ID, data.PLAYERS[s].NAME):
            out[int(pid)] = pi.norm_name(nm)
    return out


_CACHE = {}


def _fit_gap(data, target_season):
    """Ridge: box rates (season t) -> O-RAPM minus D-RAPM (season t), t < target_season."""
    key = target_season
    if key in _CACHE:
        return _CACHE[key]
    seasons = [s for s in data.seasons if s < target_season and s in data.STINTS]
    od = build_od_rapm(data, seasons)
    od = od[od.season.isin(seasons) & (od.minutes >= MIN_TRAIN_MIN)]
    names = _pid_names(data, target_season - 1)
    od = od.assign(nm=od.PLAYER_ID.map(names)).dropna(subset=["nm"])
    tr = od.merge(_box_rates(), on=["nm", "season"])
    if len(tr) < 300:
        _CACHE[key] = None
        return None
    X = tr[_FEATS].to_numpy(float)
    mu, sd = X.mean(0), X.std(0) + 1e-9
    y = (tr.o_rapm - tr.d_rapm).to_numpy(float)
    m = Ridge(alpha=ALPHA_GAP).fit((X - mu) / sd, y, sample_weight=tr.minutes.to_numpy(float))
    _CACHE[key] = (m, mu, sd, len(tr))
    return _CACHE[key]


def gap_prior(data, target_season, pids):
    """{pid: G}: prior O-minus-D gap (points/100) from the latest box season < target."""
    fit = _fit_gap(data, target_season)
    if fit is None:
        return {}
    m, mu, sd, _ = fit
    box = _box_rates()
    box = box[box.season < target_season].sort_values("season").groupby("nm").tail(1).set_index("nm")
    names = _pid_names(data, target_season)
    out = {}
    for p in pids:
        nm = names.get(int(p))
        if nm is None or nm not in box.index:
            continue
        r = box.loc[nm]
        g = float(m.predict(((r[_FEATS].to_numpy(float) - mu) / sd)[None, :])[0])
        out[int(p)] = g * float(r.mp) / (float(r.mp) + SHRINK_K)
    return out
