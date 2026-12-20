"""
Shot predictability / versatility -- and whether it costs players in the playoffs.

Question: BOOKER's ratings come from on-court results, so a one-dimensional
scorer (e.g. a wing who can't go left) is already charged for what that costs
him in the regular season. What results can't show is a weakness that a
defense only scouts and exploits over a 7-game series. We measure how
predictable each scorer is and test whether that predicts a playoff drop.

No tracking data -> drive direction isn't observable. Proxy: the floor side
(LOC_X) of a player's *directional* shots -- pull-ups, step-backs, fadeaways,
drives, floaters -- taken at least 3 ft off the center line.

Per player-season (regular season, cache/shotdetail_<season>.csv):
  dir_shots      directional shots off-center
  side_bias      |L - R| / (L + R) on those shots       (0 = balanced, 1 = one side only)
  side_eff_gap   points-over-expected per 100 shots, weak side minus strong side
                 (negative = worse going the less-used way)
  diet_entropy   normalized entropy of (zone x action) shot diet (low = predictable)
  self_create    share of FGA that are pull-up / step-back / fadeaway
  pts_oe100      points over expected per 100 shots (league xFG model)

Tests (`python -m forecast.versatility --test`):
  A. career: playoff-minus-regular per-100 rating (dashboard `playoffSplit`)
     on career-average predictability, controlling for the regular rating.
  B. season: playoff-minus-regular shot-making (pts_oe100, playoff shotdetail)
     on that regular season's predictability, controlling for regular shot-making.
Pre-registered features: side_bias, side_eff_gap, diet_entropy, creator_load.
Benjamini-Hochberg FDR across each test's features.

Findings: see docs/research/versatility_test.json, produced by versatility_test.py (the corrected
re-run, plan docs/preregistrations/2026-12-20-versatility-rerun-and-net-shrink.md): one expected-make
baseline for regular season and playoffs, age controlled, 90% intervals with players resampled.
NO model change. 3,252 player-seasons, 2016-2025, 781 with 60+ playoff shots.
  * Floor side is NOT handedness. Jaylen Brown is among the most side-balanced high-volume creators
    (career side_bias 0.04, 10th percentile); the most one-sided are spot-preference players. A
    one-hand driver still finishes on both sides, so this cannot see "can't go left" (needs tracking).
  * Year-to-year r: side_bias .50, diet_entropy .81, creator_load .85, side_eff_gap .01 (noise).
  * A (career playoff rating gap, n 273-343): every 90% interval spans 0, largest |effect| 0.11
    rating points per SD against a 0.5 bar.
  * B (playoff shot-making, description only): side_bias +0.80 pts per 100 shots per SD
    [+0.08, +1.45]; the other three span 0. No sign that predictable scorers get exposed.
The `--test` path below is the first run's version (separate playoff baseline, p-values); kept for
the metric code, superseded by versatility_test.py for results.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from . import shot_quality as sq

HERE = Path(__file__).resolve().parent
RAPM = HERE.parent
CACHE = RAPM / "cache"
OUT = CACHE / "versatility.csv"
DATA_JS = RAPM / "dashboard" / "data" / "data.js"
# optional extra directory holding raw shufinskiy files (shotdetail[_po]_<shuf>.csv,
# shuf year = our season - 1)
SHOTDIR = os.environ.get("BOOKER_SHOTDIR")

DIRECTIONAL = sq.SELF_CREATE | {"driving", "floating"}
OFF_CENTER = 30          # LOC_X units are 0.1 ft -> 3 ft off the center line
MIN_SHOTS = 200
MIN_DIR = 80
FEATURES = ["side_bias", "side_eff_gap", "diet_entropy", "creator_load"]
SHIP_Q = 0.10
SHIP_EFFECT = 0.5        # per-100 rating points per 1 SD of the feature


# --- loading ---------------------------------------------------------------
def load_shots(season, playoffs=False):
    tag = "po_" if playoffs else ""
    cands = [CACHE / f"shotdetail_{tag}{season}.csv"]
    if SHOTDIR:
        cands.append(Path(SHOTDIR) / f"shotdetail_{tag}{season - 1}.csv")
    for p in cands:
        if p.exists():
            return pd.read_csv(p, low_memory=False)
    return None


def _prep(df):
    df = sq._featurize(df)
    df["x"] = pd.to_numeric(df.LOC_X, errors="coerce").fillna(0)
    df["pts_val"] = np.where(df.is3 == 1, 3, 2)
    return df


# --- metrics ---------------------------------------------------------------
def entropy_norm(counts):
    c = np.asarray([v for v in counts if v > 0], float)
    if len(c) <= 1:
        return 0.0
    p = c / c.sum()
    return float(-(p * np.log(p)).sum() / np.log(len(counts)))


def player_metrics(g, cells):
    """Metrics for one player's shots `g` (needs made, xfg, pts_val, x, bucket, zone)."""
    oe = (g.made - g.xfg) * g.pts_val
    d = g[g.bucket.isin(DIRECTIONAL) & (g.x.abs() >= OFF_CENTER)]
    left, right = d[d.x < 0], d[d.x > 0]
    n_dir = len(d)
    row = {
        "shots": int(len(g)),
        "dir_shots": int(n_dir),
        "pts_oe100": float(oe.mean() * 100),
        "self_create": float(g.bucket.isin(sq.SELF_CREATE).mean()),
        "diet_entropy": entropy_norm(
            g.groupby(["zone", "bucket"]).size().reindex(cells, fill_value=0).values),
        "side_bias": np.nan, "side_eff_gap": np.nan, "strong_side": None,
    }
    if n_dir >= MIN_DIR:
        row["side_bias"] = float(abs(len(left) - len(right)) / n_dir)
        strong, weak = (left, right) if len(left) >= len(right) else (right, left)
        row["strong_side"] = "neg_x" if strong is left else "pos_x"
        if len(weak) >= 15:
            oe_s = ((strong.made - strong.xfg) * strong.pts_val).mean()
            oe_w = ((weak.made - weak.xfg) * weak.pts_val).mean()
            row["side_eff_gap"] = float((oe_w - oe_s) * 100)
    return row


def season_metrics(season, playoffs=False, min_shots=MIN_SHOTS):
    raw = load_shots(season, playoffs)
    if raw is None:
        return pd.DataFrame()
    df = _prep(raw)
    df["xfg"] = sq._xfg_model(df)
    cells = pd.MultiIndex.from_product([sorted(df.zone.unique()), sorted(df.bucket.unique())])
    rows = []
    for (pid, name), g in df.groupby(["PLAYER_ID", "PLAYER_NAME"]):
        if len(g) < min_shots:
            continue
        r = player_metrics(g, cells)
        r.update(season=int(season), PLAYER_ID=int(pid), player=name)
        rows.append(r)
    out = pd.DataFrame(rows)
    if not out.empty:
        # creator load: self-created share x volume (z within season)
        vol = out.self_create * out.shots
        out["creator_load"] = (vol - vol.mean()) / (vol.std() or 1.0)
    return out


def build(seasons=range(2016, 2026)):
    frames = []
    for s in seasons:
        reg = season_metrics(s)
        if reg.empty:
            print(f"  {s}: no shotdetail")
            continue
        po = season_metrics(s, playoffs=True, min_shots=60)
        if not po.empty:
            po = po[["PLAYER_ID", "shots", "pts_oe100", "side_bias"]].rename(columns={
                "shots": "po_shots", "pts_oe100": "po_pts_oe100", "side_bias": "po_side_bias"})
            reg = reg.merge(po, on="PLAYER_ID", how="left")
        print(f"  {s}: {len(reg)} players, {reg.get('po_shots', pd.Series()).notna().sum()} with playoff shots")
        frames.append(reg)
    out = pd.concat(frames, ignore_index=True)
    CACHE.mkdir(exist_ok=True)
    out.to_csv(OUT, index=False)
    print(f"wrote {OUT} ({len(out)} player-seasons)")
    return out


# --- stats helpers ---------------------------------------------------------
def bh_fdr(pvals):
    p = np.asarray(pvals, float)
    n = len(p)
    order = np.argsort(p)
    q = np.empty(n)
    prev = 1.0
    for rank, i in reversed(list(enumerate(order, start=1))):
        prev = min(prev, p[i] * n / rank)
        q[i] = prev
    return q


def wls(y, X, w):
    """Weighted least squares -> (beta, se, p) with an intercept prepended."""
    from scipy import stats
    X = np.column_stack([np.ones(len(y)), X])
    W = np.sqrt(w)
    Xw, yw = X * W[:, None], y * W
    beta, *_ = np.linalg.lstsq(Xw, yw, rcond=None)
    resid = yw - Xw @ beta
    dof = max(1, len(y) - X.shape[1])
    s2 = resid @ resid / dof
    cov = s2 * np.linalg.pinv(Xw.T @ Xw)
    se = np.sqrt(np.diag(cov))
    p = 2 * stats.t.sf(np.abs(beta / se), dof)
    return beta, se, p


def reliability(v):
    """Year-to-year correlation of each feature for the same player."""
    out = {}
    a = v[["PLAYER_ID", "season"] + FEATURES].copy()
    b = a.copy()
    b["season"] -= 1
    m = a.merge(b, on=["PLAYER_ID", "season"], suffixes=("", "_next"))
    for f in FEATURES:
        ok = m[f].notna() & m[f + "_next"].notna()
        out[f] = (float(np.corrcoef(m.loc[ok, f], m.loc[ok, f + "_next"])[0, 1]), int(ok.sum()))
    return out


def load_playoff_split():
    s = DATA_JS.read_text()
    i = s.index('"playoffSplit":')
    j = s.index("}", i)
    d = json.loads(s[i + len('"playoffSplit":'): j + 1])
    return pd.DataFrame([{"PLAYER_ID": int(k), "reg10": v[0], "po10": v[1],
                          "po_games": v[2], "po_diff": v[3]} for k, v in d.items()])


def _z(s):
    return (s - s.mean()) / (s.std() or 1.0)


def test_career(v):
    """A: career playoff rating differential on career-average predictability."""
    ps = load_playoff_split()
    w = v.copy()
    agg = {}
    for f in FEATURES:
        ok = w[f].notna()
        agg[f] = (w[ok].assign(_w=w.loc[ok, "shots"])
                  .groupby("PLAYER_ID").apply(lambda g: np.average(g[f], weights=g._w),
                                              include_groups=False))
    car = pd.DataFrame(agg).reset_index().merge(ps, on="PLAYER_ID")
    rows = []
    for f in FEATURES:
        d = car[car[f].notna()]
        beta, se, p = wls(d.po_diff.values,
                          np.column_stack([_z(d[f]).values, d.reg10.values]),
                          d.po_games.values.astype(float))
        rows.append({"test": "A career rating", "feature": f, "n": len(d),
                     "effect_per_sd": beta[1], "se": se[1], "p": p[1]})
    res = pd.DataFrame(rows)
    res["q"] = bh_fdr(res.p)
    return res, car


def test_season(v):
    """B: playoff-minus-regular shot-making on that season's predictability."""
    d0 = v[v.po_shots.notna()].copy()
    d0["delta"] = d0.po_pts_oe100 - d0.pts_oe100
    rows, loso = [], {}
    for f in FEATURES:
        d = d0[d0[f].notna()]
        beta, se, p = wls(d.delta.values,
                          np.column_stack([_z(d[f]).values, d.pts_oe100.values]),
                          d.po_shots.values.astype(float))
        signs = []
        for s in sorted(d.season.unique()):
            e = d[d.season != s]
            b, _, _ = wls(e.delta.values, np.column_stack([_z(e[f]).values, e.pts_oe100.values]),
                          e.po_shots.values.astype(float))
            signs.append(np.sign(b[1]) == np.sign(beta[1]))
        rows.append({"test": "B season shot-making", "feature": f, "n": len(d),
                     "effect_per_sd": beta[1], "se": se[1], "p": p[1],
                     "loso_same_sign": f"{sum(signs)}/{len(signs)}"})
    res = pd.DataFrame(rows)
    res["q"] = bh_fdr(res.p)
    return res


def run_tests(v=None):
    if v is None:
        v = pd.read_csv(OUT)
    pd.set_option("display.width", 160)
    print("\n== year-to-year reliability (same player, consecutive seasons)")
    rel = reliability(v)
    for f, (r, n) in rel.items():
        print(f"  {f:14s} r={r:+.2f}  (n={n}){'' if r >= 0.4 else '   <- below 0.4 gate'}")
    a, car = test_career(v)
    b = test_season(v)
    print("\n== A: career playoff rating differential (per 100), WLS by playoff games")
    print(a.round(4).to_string(index=False))
    print("\n== B: playoff - regular shot-making (pts over expected / 100 shots), WLS by playoff shots")
    print(b.round(4).to_string(index=False))
    ship = a[(a.q < SHIP_Q) & (a.effect_per_sd.abs() >= SHIP_EFFECT)
             & a.feature.map(lambda f: rel[f][0] >= 0.4)]
    print("\nship rule (A: q<0.10, |effect|>=0.5/100 per SD, reliable):",
          "PASS " + ", ".join(ship.feature) if len(ship) else "NULL -- no adjustment")
    return rel, a, b, car


if __name__ == "__main__":
    if "--test" in sys.argv:
        run_tests(None if "--build" not in sys.argv else build())
    else:
        build()
