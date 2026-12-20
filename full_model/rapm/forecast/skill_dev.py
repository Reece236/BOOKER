"""
Per-skill development model (DARKO's structure): forecast each skill's next-season value from its
own history and the player's age, walk-forward, then combine the expected changes into one number in
rating points (`dev_value`). Plan: docs/preregistrations/2026-12-20-proj-tabm-and-skill-development.md.

Leak-free: the forecast made from feature season t trains only on pairs whose outcome season is <= t.
Implementation details fixed before the first run (not in the plan): skill models train on rows with
300+ minutes in both seasons; the box table joins by normalised name.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge

from . import player_impacts as pi

CACHE = pi.CACHE
PBP = ["true_ast36", "true_stl36", "true_blk36", "true_reb36", "true_create36", "true_fta36",
       "true_tov_pct", "true_ft_pct", "true_pf36"]
SHOT = ["shot_making", "self_create", "rim_rate", "three_rate", "true_3p", "true_rim"]
BOX = ["box", "usage", "ts"]
SKILLS = PBP + SHOT + BOX
BANDS = [(0, 20), (21, 21), (22, 22), (23, 23), (24, 24), (25, 26), (27, 29), (30, 32), (33, 99)]
MIN_TRAIN = 300


def skill_panel():
    p = pd.read_csv(CACHE / "pbp_skills.csv")[["PLAYER_ID", "season", "minutes"] + PBP]
    s = pd.read_csv(CACHE / "shot_quality.csv")[["PLAYER_ID", "season", "player"] + SHOT]
    S = p.merge(s, on=["PLAYER_ID", "season"], how="outer")
    b = pi.load_box().rename(columns={"usagePercent": "usage", "tsPercent": "ts"})
    b["nm"] = b.playerName.map(pi.norm_name)
    b = b.sort_values("minutesPlayed").drop_duplicates(["nm", "season"], keep="last")[["nm", "season", "age"] + BOX]
    S["nm"] = S.player.map(lambda x: pi.norm_name(x) if isinstance(x, str) else None)
    S = S.merge(b, on=["nm", "season"], how="left").drop(columns=["nm", "player"])
    return S.drop_duplicates(["PLAYER_ID", "season"]).reset_index(drop=True)


def _design(S, k):
    """Feature frame for skill k (one row per player-season), plus next-season value and minutes."""
    d = S[["PLAYER_ID", "season", "minutes", "age", k]].copy()
    for lag in (1, 2):
        pv = S[["PLAYER_ID", "season", k]].rename(columns={k: f"l{lag}"}).copy(); pv["season"] += lag
        d = d.merge(pv, on=["PLAYER_ID", "season"], how="left")
        d[f"m{lag}"] = d[f"l{lag}"].isna().astype(float); d[f"l{lag}"] = d[f"l{lag}"].fillna(d[k])
    nx = S[["PLAYER_ID", "season", k, "minutes"]].rename(columns={k: "y", "minutes": "min_next"}).copy(); nx["season"] -= 1
    d = d.merge(nx, on=["PLAYER_ID", "season"], how="left")
    d["lmin"] = np.log(d.minutes.fillna(50).clip(lower=50))
    z = d.groupby("season")[k].transform(lambda v: (v - v.mean()) / (v.std() or 1.0))
    cols = [k, "l1", "l2", "m1", "m2", "lmin"]
    for lo, hi in BANDS:
        a = d.age.between(lo, hi).astype(float); d[f"a{lo}"] = a; d[f"az{lo}"] = a * z.fillna(0.0)
        cols += [f"a{lo}", f"az{lo}"]
    return d, cols


def forecasts(S=None, seasons=None):
    """Walk-forward next-season forecast of every skill. Returns S's keys + dev_<k> (forecast - current)
    + the forecast itself as f_<k>."""
    S = skill_panel() if S is None else S
    out = S[["PLAYER_ID", "season"]].copy()
    seasons = sorted(S.season.unique()) if seasons is None else seasons
    for k in SKILLS:
        d, cols = _design(S, k)
        f = pd.Series(np.nan, index=d.index)
        for t in seasons:
            tr = d[(d.season + 1 <= t) & d.y.notna() & d[k].notna() & d.age.notna() & (d.minutes >= MIN_TRAIN) & (d.min_next >= MIN_TRAIN)]
            te = d[(d.season == t) & d[k].notna() & d.age.notna()]
            if len(tr) < 300 or not len(te):
                continue
            mu, sd = tr[cols].mean(), tr[cols].std().replace(0, 1.0)
            m = Ridge(alpha=5.0).fit((tr[cols] - mu) / sd, tr.y)
            f[te.index] = m.predict((te[cols] - mu) / sd)
        out["f_" + k] = f.values; out["dev_" + k] = (f - d[k]).values
    return out


def attach(X, bk):
    """Add dev_<k> and dev_value to the PROJ panel X (keys PLAYER_ID, season). bk = ratings table."""
    S = skill_panel(); F = forecasts(S)
    R = S.merge(bk[["PLAYER_ID", "season", "impact_total", "minutes"]].rename(columns={"minutes": "rmin"}), on=["PLAYER_ID", "season"], how="left")
    F["dev_value"] = np.nan
    for t in sorted(F.season.unique()):
        tr = R[(R.season <= t) & R.impact_total.notna() & (R.rmin >= 500)].dropna(subset=SKILLS)
        if len(tr) < 400:
            continue
        mu, sd = tr[SKILLS].mean(), tr[SKILLS].std().replace(0, 1.0)
        w = Ridge(alpha=10.0).fit((tr[SKILLS] - mu) / sd, tr.impact_total).coef_
        m = F.season == t
        dz = F.loc[m, ["dev_" + k for k in SKILLS]].to_numpy() / sd.to_numpy()
        F.loc[m, "dev_value"] = np.where(np.isnan(dz).all(axis=1), np.nan, np.nansum(dz * w, axis=1))
    return X.merge(F[["PLAYER_ID", "season", "dev_value"] + ["dev_" + k for k in SKILLS]], on=["PLAYER_ID", "season"], how="left")
