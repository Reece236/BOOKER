"""Player-specific expected FG% (shot quality that knows WHO is shooting).

  logit xFG = logit(league xFG for the shot) + a_player + d_player,family

league xFG : zone x distance band x shot type tables fit on the PRIOR season
             (forecast.game_shots), level-corrected per zone (training seasons: that season's
             own zone level; the target season: walk-forward from earlier dates only).
families   : rim, paint, mid, c3 (corner 3), ab3_catch, ab3_self (pull-up / step-back /
             fade-away above-the-break 3); heaves get no player term.
a, d       : hierarchical (empirical-Bayes) shrinkage, a ~ N(0, SA^2), d ~ N(0, SD^2): a
             player with 40 mid-range attempts barely moves, a high-volume shooter moves a lot.

Stage 1 (prior): MAP fit on all shots of seasons < target, weight DECAY^(target-1-season).
Stage 2 (in-season): each (player, family) cell is updated by a Bayesian (Laplace) step from
  the season's shots on EARLIER dates (weekly checkpoints), prior = stage-1 mean / variance.
So a game's expected values never use its own shots or later ones.

  python -m forecast.player_xfg tune       # SA / SD / DECAY on target 2025 (train <= 2024)
  python -m forecast.player_xfg test       # pre-registered test on 2026 (NBA shot chart)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from scipy.sparse import csr_matrix

from . import game_shots as gs
from .shot_quality import SELF_CREATE, _bucket

CACHE = gs.CACHE
FAMS = ["rim", "paint", "mid", "c3", "ab3_catch", "ab3_self"]
FIDX = {f: i for i, f in enumerate(FAMS)}
SA, SD, DECAY = 0.2, 0.2, 0.7
CHECK_DAYS = 7


def family(z, action):
    if z == "HEAVE":
        return None
    if z == "RA":
        return "rim"
    if z == "PAINT":
        return "paint"
    if z == "MID":
        return "mid"
    if z == "CORNER3":
        return "c3"
    return "ab3_self" if _bucket(action) in SELF_CREATE else "ab3_catch"


# ------------------------------------------------------------------ league baseline per season
_TABLES = {}


def league_table(season):
    """xFG table for `season` fit on season-1 (heaves pooled from earlier seasons that have them)."""
    if season in _TABLES:
        return _TABLES[season]
    sd = gs._shotdetail(season - 1)
    hv = gs._heave(sd)
    if hv.sum() < 200:
        sd = sd[~hv]
        extra = [h[gs._heave(h)] for h in (gs._shotdetail(s) for s in (season - 2, season - 3, season - 4)
                                           if (CACHE / f"shotdetail_{s}.csv").exists())]
        sd = pd.concat([sd] + extra, ignore_index=True)
    T = gs._table([gs.keys(a, b, c, d) + (int(m),) for a, b, c, d, m in
                   zip(sd.lx, sd.ly, sd.is3, sd.ACTION_TYPE, sd.SHOT_MADE_FLAG)], gs.K_XFG)
    _TABLES[season] = T
    return T


def _frame(season, lx, ly, is3, action, made, pid, gid, date, T=None):
    T = league_table(season) if T is None else T
    k = [gs.keys(a, b, c, d) for a, b, c, d in zip(lx, ly, is3, action)]
    z = [kk[1].split("|")[0] for kk in k]
    return pd.DataFrame({"season": season, "pid": np.asarray(pid, dtype="int64"), "gid": gid, "date": date,
                         "y": np.asarray(made, dtype=float), "zone": z,
                         "fam": [family(zz, a) for zz, a in zip(z, action)],
                         "p0": np.clip([gs.prob(T, kk) for kk in k], 0.002, 0.998)})


def nba_shots(season):
    sd = pd.read_csv(CACHE / f"shotdetail_{season}.csv",
                     usecols=["GAME_ID", "PLAYER_ID", "GAME_DATE", "ACTION_TYPE", "SHOT_TYPE", "LOC_X", "LOC_Y", "SHOT_MADE_FLAG"])
    date = pd.to_datetime(sd.GAME_DATE.astype(str), format="%Y%m%d").dt.strftime("%Y-%m-%d")
    return _frame(season, sd.LOC_X / 10.0, sd.LOC_Y / 10.0, (sd.SHOT_TYPE == "3PT Field Goal").astype(int),
                  sd.ACTION_TYPE, sd.SHOT_MADE_FLAG, sd.PLAYER_ID, sd.GAME_ID.astype(int), date)


def espn_shots(season):
    """Live-season ESPN shots with BOOKER player ids (name match, as the live ingest does)."""
    import glob
    sys.path.insert(0, str(CACHE.parent / "data_ingest"))
    import fetch_espn_season as fe
    idmap = fe.IdMap(season)
    g = pd.read_csv(CACHE / f"games_{season}.csv"); g = g[g.ESPN_ID.notna()]
    meta = {str(int(e)): (int(a), d) for e, a, d in zip(g.ESPN_ID, g.GAME_ID, g.DATE)}
    rows = []
    for f in glob.glob(str(CACHE / f"espn_games_{season}" / "*.json")):
        eid = Path(f).stem
        if eid not in meta:
            continue
        j = json.loads(Path(f).read_text())
        names = {}
        for t in j.get("boxscore", {}).get("players", []):
            for st in t.get("statistics", []):
                for a in st.get("athletes", []):
                    names[str(a["athlete"]["id"])] = a["athlete"]["displayName"]
        for p in j.get("plays", []):
            if not p.get("shootingPlay") or p.get("pointsAttempted", 0) not in (2, 3):
                continue
            part = p.get("participants") or []
            if not part:
                continue
            aid = str(part[0]["athlete"]["id"])
            c = p.get("coordinate") or {}
            x, y = c.get("x"), c.get("y")
            if x is None or y is None or abs(x) > 1000 or abs(y) > 1000:
                continue
            rows.append((float(x) - gs.HOOP_X, float(y) - gs.HOOP_Y, int(p["pointsAttempted"] == 3), p["type"]["text"],
                         int(bool(p.get("scoringPlay"))), idmap(aid, names.get(aid, aid)), meta[eid][0], meta[eid][1]))
    r = list(zip(*rows))
    return _frame(season, *r)


def level_fix_season(df):
    """Training seasons: per-zone level = that season's own (made / league xFG)."""
    s = df.groupby("zone")[["y", "p0"]].sum(); f = s.y / s.p0
    return np.clip(df.p0 * df.zone.map(f).values, 0.002, 0.998)


# ------------------------------------------------------------------ stage 1
def fit_prior(train, sa=SA, sd=SD):
    """MAP of a_p, d_pf on weighted training shots. Returns {(pid, fam): (mean, var)}, {pid: (a, var_a)}."""
    t = train[train.fam.notna()].reset_index(drop=True)
    pids = np.sort(t.pid.unique()); P = len(pids); pi_ = np.searchsorted(pids, t.pid.values)
    fi = t.fam.map(FIDX).values
    cell = pi_ * len(FAMS) + fi
    n = len(t)
    X = csr_matrix((np.ones(2 * n), (np.r_[np.arange(n), np.arange(n)], np.r_[pi_, P + cell])), shape=(n, P + P * len(FAMS)))
    off = np.log(t.base / (1 - t.base)).values; y = t.y.values; w = t.w.values
    pen = np.r_[np.full(P, 1 / sa ** 2), np.full(P * len(FAMS), 1 / sd ** 2)]

    def f(b):
        eta = off + X @ b
        p = 1 / (1 + np.exp(-eta))
        ll = -np.sum(w * (y * np.log(p + 1e-12) + (1 - y) * np.log(1 - p + 1e-12)))
        g = X.T @ (w * (p - y)) + pen * b
        return ll + 0.5 * np.sum(pen * b * b), g
    b = minimize(f, np.zeros(X.shape[1]), jac=True, method="L-BFGS-B", options={"maxiter": 300}).x
    p = 1 / (1 + np.exp(-(off + X @ b)))
    h = X.T @ (w * p * (1 - p))
    va = 1 / (h[:P] + 1 / sa ** 2); vd = 1 / (h[P:] + 1 / sd ** 2)
    a = b[:P]; d = b[P:].reshape(P, len(FAMS))
    out = {}
    for i, pid in enumerate(pids):
        for k, fm in enumerate(FAMS):
            out[(int(pid), fm)] = (float(a[i] + d[i, k]), float(va[i] + vd[i * len(FAMS) + k]))
    return out, {int(pid): (float(a[i]), float(va[i])) for i, pid in enumerate(pids)}


def training_frame(target, decay=DECAY, first=2016, cache={}):
    parts = []
    for s in range(first, target):
        if s not in cache:
            df = nba_shots(s); df["base"] = level_fix_season(df); cache[s] = df
        d = cache[s].copy(); d["w"] = decay ** (target - 1 - s); parts.append(d)
    return pd.concat(parts, ignore_index=True)


# ------------------------------------------------------------------ stage 2 (walk-forward in season)
def walk_forward(test, prior, sa=SA, sd=SD, use_player=True):
    """test: one season's shots (p0, zone, fam, pid, date, y). Returns xFG per shot using only
    shots on earlier dates: zone level correction (both arms) + player cell update (player arm)."""
    test = test.reset_index(drop=True)
    dates = np.array(sorted(test.date.unique()))
    d0 = pd.Timestamp(str(dates[0]))
    chk = ((pd.to_datetime(test.date) - d0).dt.days // CHECK_DAYS).values
    out = np.zeros(len(test))
    zones = test.zone.values
    cells = list(zip(test.pid.values, test.fam.values))
    m = np.array([prior.get(c, (0.0, sa ** 2 + sd ** 2))[0] if c[1] is not None else 0.0 for c in cells])
    v = np.array([prior.get(c, (0.0, sa ** 2 + sd ** 2))[1] if c[1] is not None else 1e-9 for c in cells])
    cid = pd.factorize(pd.Series([f"{a}|{b}" for a, b in cells]))[0]
    C = cid.max() + 1
    mC = np.zeros(C); vC = np.ones(C)
    mC[cid] = m; vC[cid] = v
    for k in np.unique(chk):
        past, now = chk < k, chk == k
        # zone level correction from earlier shots (K = 1500 shots at 1.0)
        zf = {}
        for z in np.unique(zones[now]):
            sel = past & (zones == z)
            zf[z] = (test.y.values[sel].sum() + gs.K_RECAL_SHOT) / (test.p0.values[sel].sum() + gs.K_RECAL_SHOT)
        base_now = np.clip(test.p0.values[now] * np.array([zf[z] for z in zones[now]]), 0.002, 0.998)
        if not use_player:
            out[now] = base_now; continue
        # cell update: Newton on all cells at once with the earlier shots of the season
        b = mC.copy()
        if past.any():
            zp = np.array([zf.get(z, 1.0) for z in zones[past]])   # current level on past shots too
            bp = np.clip(test.p0.values[past] * zp, 0.002, 0.998)
            o = np.log(bp / (1 - bp)); yy = test.y.values[past]; cc = cid[past]
            for _ in range(6):
                p = 1 / (1 + np.exp(-(o + b[cc])))
                g = np.bincount(cc, p - yy, C) + (b - mC) / vC
                h = np.bincount(cc, p * (1 - p), C) + 1 / vC
                b -= g / h
        pl_term = np.where(pd.isna(test.fam.values[now]), 0.0, b[cid[now]])
        eta = np.log(base_now / (1 - base_now)) + pl_term
        pn = 1 / (1 + np.exp(-eta))
        # amendment 2026-11-11: re-level per zone against the PLAYER-adjusted predictions of
        # earlier shots (volume-weighted player terms are > 0 on average, which the league-level
        # correction cannot see); same K, earlier dates only
        if past.any():
            pp = 1 / (1 + np.exp(-(o + np.where(pd.isna(test.fam.values[past]), 0.0, b[cc]))))
            for z in np.unique(zones[now]):
                sz = zones[past] == z
                r2 = (yy[sz].sum() + gs.K_RECAL_SHOT) / (pp[sz].sum() + gs.K_RECAL_SHOT)
                pn[zones[now] == z] = np.clip(pn[zones[now] == z] * r2, 0.002, 0.998)
        out[now] = pn
    return out


# ------------------------------------------------------------------ production (committed prior)
def build_prior(target):
    """Stage-1 prior for `target` on all seasons < target (needs the shot charts, i.e. run locally)
    -> forecast/player_xfg_prior_{target}.json {pid: {family: [mean, var]}} + params."""
    pr = json.load(open(CACHE / "player_xfg_params.json"))
    prior, _ = fit_prior(training_frame(target, pr["decay"]), pr["sa"], pr["sd"])
    out = {}
    for (pid, fm), (m, v) in prior.items():
        out.setdefault(str(pid), {})[fm] = [round(m, 4), round(v, 5)]
    path = Path(__file__).resolve().parent / f"player_xfg_prior_{target}.json"
    path.write_text(json.dumps({"params": pr, "players": out}))
    print(f"wrote {path.name}: {len(out)} players")


def load_prior(target):
    path = Path(__file__).resolve().parent / f"player_xfg_prior_{target}.json"
    if not path.exists():
        return None, None
    j = json.loads(path.read_text())
    return {(int(p), fm): tuple(mv) for p, d in j["players"].items() for fm, mv in d.items()}, j["params"]


def ll(p, y):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return -(y * np.log(p) + (1 - y) * np.log(1 - p))


def run_target(target, sa, sd, decay, test=None):
    train = training_frame(target, decay)
    prior, _ = fit_prior(train, sa, sd)
    test = nba_shots(target) if test is None else test
    p_lg = walk_forward(test, prior, sa, sd, use_player=False)
    p_pl = walk_forward(test, prior, sa, sd, use_player=True)
    return test, p_lg, p_pl, prior


def tune():
    test = nba_shots(2025)
    res = []
    for decay in (0.6, 0.8):
        for sa in (0.1, 0.2, 0.3):
            for sd in (0.1, 0.2, 0.3):
                _, p_lg, p_pl, _ = run_target(2025, sa, sd, decay, test)
                l0, l1 = ll(p_lg, test.y.values).mean(), ll(p_pl, test.y.values).mean()
                res.append((l1, sa, sd, decay)); print(f"  2025 decay={decay} SA={sa} SD={sd}: league {l0:.5f} player {l1:.5f}", flush=True)
    best = min(res); print("best", best)
    json.dump({"sa": best[1], "sd": best[2], "decay": best[3]}, open(CACHE / "player_xfg_params.json", "w"))


def test2026():
    pr = json.load(open(CACHE / "player_xfg_params.json"))
    test, p_lg, p_pl, prior = run_target(2026, pr["sa"], pr["sd"], pr["decay"])
    y = test.y.values
    d = ll(p_pl, y) - ll(p_lg, y)
    games = test.gid.values; ug = np.unique(games); gi = np.searchsorted(ug, games)
    sums = np.bincount(gi, d); cnt = np.bincount(gi)
    rng = np.random.default_rng(1)
    bs = [sums[ix].sum() / cnt[ix].sum() for ix in (rng.integers(0, len(ug), len(ug)) for _ in range(2000))]
    print(f"2026 ({len(y):,} shots, {len(ug)} games): log-loss league {ll(p_lg, y).mean():.5f} | player {ll(p_pl, y).mean():.5f} | "
          f"diff {d.mean():+.5f} CI [{np.percentile(bs, 2.5):+.5f}, {np.percentile(bs, 97.5):+.5f}]")
    test["p_lg"], test["p_pl"] = p_lg, p_pl
    test["dec"] = pd.qcut(test.p_pl, 10, labels=False, duplicates="drop")
    print(test.groupby("dec").agg(pred=("p_pl", "mean"), act=("y", "mean")).round(3).T.to_string())
    # high-volume shooters: calibration by family for the top 60 by attempts
    top = test.pid.value_counts().index[:60]
    t = test[test.pid.isin(top) & test.fam.notna()]
    g = t.groupby(["pid", "fam"]).agg(n=("y", "size"), act=("y", "mean"), lg=("p_lg", "mean"), pl=("p_pl", "mean"))
    g = g[g.n >= 50]
    print(f"top-60 shooters, {len(g)} player x family cells (50+ shots): MAE of cell make rate  league {np.average(np.abs(g.act - g.lg), weights=g.n):.4f}"
          f" | player {np.average(np.abs(g.act - g.pl), weights=g.n):.4f}")
    test.to_parquet(CACHE / "player_xfg_test2026.parquet")
    return test


if __name__ == "__main__":
    if sys.argv[1] == "prior":
        build_prior(int(sys.argv[2]))
    else:
        {"tune": tune, "test": test2026}[sys.argv[1]]()
