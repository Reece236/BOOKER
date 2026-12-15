"""BOOKER vs the public player metrics (DARKO, LEBRON, EPM) and the RAPM family, in depth.

Writes dashboard/data/benchmarks.js (window.BOOKER_BENCH) for the site's Benchmarks page.

PUBLIC-REPO RULE: the site is public and DARKO / LEBRON / EPM values are third-party data
(cache-exclude.txt keeps them out of the public cache). This file publishes AGGREGATES
ONLY (correlations, error rates, win shares, counts) -- never a player's external value or
rank. Don't add per-player rows for an external metric here.

Contenders (season-level ratings for season t, all point-in-time at the END of t):
  BOOKER      BookerFormer impact_total, row t (trained t-2..t)              [ours]
  PROJ        BOOKER-PROJ, the forecast for t+1 made after season t          [ours]
  ENH_RIDGE   enhanced ridge (box-prior ridge, reconcile=False file)         [ours, older]
  BAYES       PyMC Bayesian (retired)                                        [ours, retired]
  DARKO       season-end DPM (cache/darko_history.csv)                       [public]
  LEBRON      BBall-Index LEBRON (cache/lebron_history.csv)                  [public]
  EPM         Dunks & Threes EPM, IF cache/epm_history.csv exists            [public]
              (player, season, metric, off, def -- same layout as darko_history.csv)
  RAPM        single-season prior-free ridge RAPM, alpha 2800                [baseline]
  RAPM3       3-season prior-free ridge RAPM (t-2..t), alpha 2800            [baseline]
  RAPM_H2     2nd-half-of-season RAPM, box-prior centered                    [baseline]
  BOX         box-score VORP per 1500 min (basketball-reference)              [baseline]

Neutral arbiters (HANDOFF §4): next-season pure RAPM and next-season real on-court +/-,
plus next-season O and D pure RAPM for the O/D split. Pairs: >= 1000 min in t AND t+1.
All headline comparisons use ONE common sample (every core metric present), so the
numbers are like-for-like. Bootstrap CIs resample PLAYERS (cluster bootstrap).

Run:  python benchmarks.py            (~3-5 min; reads the local cache, needs DARKO/LEBRON)
"""
from __future__ import annotations

import datetime as dt
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix, vstack
from scipy.stats import rankdata, spearmanr
from sklearn.linear_model import Ridge

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import metric_eval as me                                    # noqa: E402
from forecast import arbiters as ar                         # noqa: E402
from forecast import player_impacts as pi                   # noqa: E402

CACHE = HERE / "cache"
OUT = HERE / "dashboard" / "data" / "benchmarks.js"
MIN_MIN = 1000
ALPHA = 2800.0
NBOOT = 1000
RNG = np.random.default_rng(20261215)

META = {
    "BOOKER":   ("BOOKER", "ours", "BookerFormer lineup model (Bayesian, box-prior centered, 3 seasons)"),
    "PROJ":     ("BOOKER-PROJ", "ours", "BOOKER's next-season forecast (ridge on impacts, form, skills, age)"),
    "ENH_RIDGE": ("Enhanced ridge", "ours", "older box-prior ridge RAPM (superseded by BookerFormer)"),
    "BAYES":    ("PyMC Bayes", "retired", "retired PyMC model, kept as a reference point"),
    "DARKO":    ("DARKO", "public", "Kostya Medvedovsky's DPM, season-end value"),
    "LEBRON":   ("LEBRON", "public", "BBall-Index LEBRON"),
    "EPM":      ("EPM", "public", "Dunks & Threes Estimated Plus-Minus"),
    "RAPM":     ("RAPM (1 yr)", "baseline", "prior-free ridge RAPM on season t only"),
    "RAPM3":    ("RAPM (3 yr)", "baseline", "prior-free ridge RAPM on seasons t-2..t"),
    "RAPM_H2":  ("RAPM (2nd half)", "baseline", "second-half-of-season RAPM, box-prior centered"),
    "BOX":      ("Box VORP", "baseline", "box-score VORP per 1500 minutes"),
}
CORE = ["BOOKER", "PROJ", "DARKO", "LEBRON", "RAPM", "RAPM3", "RAPM_H2", "BOX", "ENH_RIDGE"]


# ------------------------------------------------------------------ RAPM builders
def rapm3(data, s):
    parts = [ar._regular(data, t) for t in (s, s - 1, s - 2) if t in data.STINTS]
    if len(parts) < 3:
        return {}
    st = pd.concat(parts, ignore_index=True)
    X, ids = ar._design(st)
    return dict(zip(ids, Ridge(alpha=ALPHA).fit(X, st.Y, sample_weight=st.POSS).coef_))


def od_rapm(data, s):
    """Prior-free O/D ridge: two rows per stint (each side's offense). Positive = good."""
    st = ar._regular(data, s)
    ids = sorted({p for l in st.home for p in l} | {p for l in st.away for p in l})
    col = {p: i for i, p in enumerate(ids)}
    n = len(ids)

    def block(off, dfn):
        r, c = [], []
        for i, (o, d) in enumerate(zip(off, dfn)):
            for p in o: r.append(i); c.append(col[p])            # offense columns
            for p in d: r.append(i); c.append(n + col[p])        # defense columns
        return csr_matrix((np.ones(len(r)), (r, c)), shape=(len(off), 2 * n))
    X = vstack([block(st.home, st.away), block(st.away, st.home)]).tocsr()
    y = np.concatenate([st.Y_OFF_HOME, st.Y_DEF_HOME])
    w = np.concatenate([st.POSS, st.POSS])
    y = y - np.average(y, weights=w)
    c = Ridge(alpha=ALPHA, fit_intercept=False).fit(X, y, sample_weight=w).coef_
    return {p: (c[col[p]], -c[n + col[p]]) for p in ids}


def _ext(name, f):
    p = CACHE / f
    if not p.exists():
        return None
    e = pd.read_csv(p)
    e["nm"] = e.player.map(pi.norm_name)
    e["season"] = e.season.astype(int)
    e = e.drop_duplicates(["nm", "season"])
    return e[["nm", "season", "metric", "off", "def"]].rename(
        columns={"metric": name, "off": name + "_off", "def": name + "_def"})


# ------------------------------------------------------------------ panel
def build():
    panel = me.build_panel()
    panel = panel.drop(columns=[c for c in ("DARKO", "LEBRON") if c in panel]).rename(
        columns={"PURE_RAPM": "RAPM", "BOX_VORP": "BOX"})
    for name, f in (("DARKO", "darko_history.csv"), ("LEBRON", "lebron_history.csv"),
                    ("EPM", "epm_history.csv")):
        e = _ext(name, f)
        if e is None:
            print(f"  {name}: {f} not in cache -> not evaluated")
            continue
        panel = panel.merge(e, on=["nm", "season"], how="left")
        print(f"  {name}: {panel[name].notna().sum()} player-seasons matched")
    bk = pd.read_csv(HERE / "booker_bookerformer_ratings.csv")
    panel = panel.merge(bk[["PLAYER_ID", "season", "impact_off", "impact_def"]].rename(
        columns={"impact_off": "BOOKER_off", "impact_def": "BOOKER_def"}), on=["PLAYER_ID", "season"], how="left")
    pr = pd.read_csv(CACHE / "booker_proj.csv").rename(columns={"proj_impact": "PROJ"})
    pr["season"] = pr.proj_for_season - 1
    panel = panel.merge(pr[["PLAYER_ID", "season", "PROJ"]], on=["PLAYER_ID", "season"], how="left")
    h2 = pd.read_csv(CACHE / "h2_rapm.csv").rename(columns={"h2_impact": "RAPM_H2"})
    panel = panel.merge(h2, on=["PLAYER_ID", "season"], how="left")

    data = pi.BookerData(seasons=range(2015, 2027))
    r3, od = [], []
    for s in range(2017, 2027):
        if s not in data.STINTS:
            continue
        r3 += [{"PLAYER_ID": int(p), "season": s, "RAPM3": float(v)} for p, v in rapm3(data, s).items()]
        od += [{"PLAYER_ID": int(p), "season": s, "RAPM_off": float(o), "RAPM_def": float(d)}
               for p, (o, d) in od_rapm(data, s).items()]
        print(f"  built RAPM3 + O/D RAPM {s}", flush=True)
    panel = panel.merge(pd.DataFrame(r3), on=["PLAYER_ID", "season"], how="left")
    panel = panel.merge(pd.DataFrame(od), on=["PLAYER_ID", "season"], how="left")
    return panel, data


def pairs(panel, horizon=1, min_min=MIN_MIN):
    q = panel[panel.minutes >= min_min]
    nx = panel[["PLAYER_ID", "season", "RAPM", "real_pm", "RAPM_off", "RAPM_def", "team", "minutes"]].rename(
        columns={"RAPM": "T_rapm", "real_pm": "T_pm", "RAPM_off": "T_off", "RAPM_def": "T_def",
                 "team": "team_n", "minutes": "min_n"}).copy()
    nx["season"] -= horizon
    p = q.merge(nx, on=["PLAYER_ID", "season"])
    p = p[p.min_n >= min_min].copy()
    p["moved"] = (p.team != p.team_n).astype(int)
    return p


# ------------------------------------------------------------------ stats helpers
def rho(a, b):
    return float(spearmanr(a, b)[0])


def boot_rhos(d, metrics, target, base="BOOKER", n=NBOOT):
    """Cluster (player) bootstrap: each metric's rho CI and its diff vs `base` CI."""
    d = d.reset_index(drop=True)
    idx = {p: g.index.to_numpy() for p, g in d.groupby("PLAYER_ID")}
    pids = np.array(list(idx))
    M = {m: d[m].to_numpy(float) for m in metrics}
    T = d[target].to_numpy(float)
    draws = {m: [] for m in metrics}
    for _ in range(n):
        ii = np.concatenate([idx[p] for p in RNG.choice(pids, len(pids))])
        rt = rankdata(T[ii])
        for m in metrics:
            draws[m].append(np.corrcoef(rankdata(M[m][ii]), rt)[0, 1])
    out = {}
    for m in metrics:
        a = np.array(draws[m])
        diff = a - np.array(draws[base]) if m != base else np.zeros_like(a)
        out[m] = {"rho": round(rho(M[m], T), 4), "lo": round(float(np.percentile(a, 2.5)), 4),
                  "hi": round(float(np.percentile(a, 97.5)), 4),
                  "dBase": round(rho(M[m], T) - rho(M[base], T), 4),
                  "dLo": round(float(np.percentile(diff, 2.5)), 4),
                  "dHi": round(float(np.percentile(diff, 97.5)), 4),
                  "pBetter": round(float((diff > 0).mean()), 3)}
    return out


def r4(x):
    return None if x is None or not np.isfinite(x) else round(float(x), 4)


# ------------------------------------------------------------------ tests
def t_forward(P, metrics, label):
    targets = {"T_rapm": "next-season pure RAPM", "T_pm": "next-season real on-court +/-"}
    res = {"sample": label, "n": int(len(P)), "players": int(P.PLAYER_ID.nunique()),
           "seasons": [int(P.season.min()), int(P.season.max())], "targets": {}}
    for t, lab in targets.items():
        d = P.dropna(subset=metrics + [t])
        res["targets"][t] = {"label": lab, "n": int(len(d)), "by": boot_rhos(d, metrics, t)}
    return res


def t_subgroups(P, metrics):
    out = []
    groups = [("All", P), ("Stayed on team", P[P.moved == 0]), ("Changed teams", P[P.moved == 1]),
              ("Age < 25", P[P.age < 25]), ("Age 25-29", P[(P.age >= 25) & (P.age < 30)]),
              ("Age 30+", P[P.age >= 30]),
              ("1000-1999 min", P[P.minutes < 2000]), ("2000+ min", P[P.minutes >= 2000])]
    for name, g in groups:
        g = g.dropna(subset=metrics + ["T_rapm", "T_pm"])
        if len(g) < 80:
            continue
        b = boot_rhos(g, metrics, "T_rapm", n=400)
        out.append({"group": name, "n": int(len(g)),
                    "rapm": {m: b[m]["rho"] for m in metrics},
                    "dLo": {m: b[m]["dLo"] for m in metrics}, "dHi": {m: b[m]["dHi"] for m in metrics},
                    "pm": {m: r4(rho(g[m], g.T_pm)) for m in metrics}})
    return out


def t_by_season(P, metrics):
    out = []
    for s, g in P.groupby("season"):
        g = g.dropna(subset=metrics + ["T_rapm"])
        if len(g) < 60:
            continue
        out.append({"season": int(s), "next": int(s) + 1, "n": int(len(g)),
                    "rapm": {m: r4(rho(g[m], g.T_rapm)) for m in metrics}})
    wins = {m: sum(1 for r in out if r["rapm"][m] == max(r["rapm"].values())) for m in metrics}
    beats = {m: sum(1 for r in out if r["rapm"]["BOOKER"] > r["rapm"][m]) for m in metrics if m != "BOOKER"}
    return {"rows": out, "bestCount": wins, "bookerBeats": beats}


def t_od(P):
    """O/D split: each metric's offense (defense) part vs next-season O (D) pure RAPM."""
    ms = [m for m in ("BOOKER", "DARKO", "LEBRON", "EPM", "RAPM") if m + "_off" in P]
    d = P.dropna(subset=[f"{m}_{k}" for m in ms for k in ("off", "def")] + ["T_off", "T_def"])
    out = {"n": int(len(d)), "metrics": ms, "rows": []}
    for side, t in (("off", "T_off"), ("def", "T_def")):
        dd = d.rename(columns={f"{m}_{side}": m + "__x" for m in ms})
        b = boot_rhos(dd, [m + "__x" for m in ms], t, base="BOOKER__x", n=500)
        out["rows"].append({"side": side, **{m: b[m + "__x"] for m in ms}})
    # within-metric correlation of O and D (a model that can't tell them apart reads high)
    out["odCorr"] = {m: r4(rho(d[m + "_off"], d[m + "_def"])) for m in ms}
    return out


def t_horizon(panel, metrics):
    out = []
    for h in (1, 2, 3):
        P = pairs(panel, h).dropna(subset=metrics + ["T_rapm"])
        if len(P) < 150:
            continue
        out.append({"h": h, "n": int(len(P)), "rapm": {m: r4(rho(P[m], P.T_rapm)) for m in metrics},
                    "pm": {m: r4(rho(P[m], P.T_pm)) for m in metrics if P.T_pm.notna().all()}})
    return out


def t_stickiness(panel, metrics):
    P = pairs(panel)
    out = []
    for m in metrics:
        nxt = panel[["PLAYER_ID", "season", m]].rename(columns={m: m + "_n"}).copy()
        nxt["season"] -= 1
        d = P.merge(nxt, on=["PLAYER_ID", "season"]).dropna(subset=[m, m + "_n", "age"])
        if len(d) < 200:
            continue
        d = d.assign(_r0=me.age_resid(d, m).values,
                     _r1=me.age_resid(d.assign(**{m: d[m + "_n"], "age": d.age + 1}), m).values)
        c = lambda g: r4(rho(g._r0, g._r1)) if len(g) > 30 else None
        a, st, mv = c(d), c(d[d.moved == 0]), c(d[d.moved == 1])
        out.append({"m": m, "n": int(len(d)), "all": a, "stay": st, "move": mv,
                    "penalty": r4(st - mv) if st is not None and mv is not None else None})
    return out


def t_similarity(panel, metrics):
    q = panel[panel.minutes >= MIN_MIN].dropna(subset=metrics)
    return {"n": int(len(q)), "metrics": metrics,
            "m": [[r4(rho(q[a], q[b])) for b in metrics] for a in metrics]}


def t_topn(P, metrics, N=25):
    """Of each metric's top-N players in season t, share that are top-N in pure RAPM t+1."""
    out = {m: [] for m in metrics}
    for s, g in P.dropna(subset=metrics + ["T_rapm"]).groupby("season"):
        if len(g) < 3 * N:
            continue
        truth = set(g.nlargest(N, "T_rapm").PLAYER_ID)
        for m in metrics:
            out[m].append(len(set(g.nlargest(N, m).PLAYER_ID) & truth) / N)
    worst = {m: [] for m in metrics}
    for s, g in P.dropna(subset=metrics + ["T_rapm"]).groupby("season"):
        bad = set(g.nsmallest(N, "T_rapm").PLAYER_ID)
        for m in metrics:
            worst[m].append(len(set(g.nsmallest(N, m).PLAYER_ID) & bad) / N)
    return {"N": N, "top": {m: r4(np.mean(v)) for m, v in out.items()},
            "bottom": {m: r4(np.mean(v)) for m, v in worst.items()}, "seasons": len(out["BOOKER"])}


def t_disagree(P, metrics):
    """Top-decile |z gap| BOOKER vs X: share of cases where t+1 RAPM lands on BOOKER's side."""
    z = lambda s: (s - s.mean()) / s.std()
    out = []
    for o in [m for m in metrics if m != "BOOKER"]:
        d = P.dropna(subset=["BOOKER", o, "T_rapm", "T_pm"]).copy()
        d["zb"], d["zo"] = z(d.BOOKER), z(d[o])
        gap = d.zb - d.zo
        top = d[gap.abs() >= gap.abs().quantile(0.9)]
        res = {"vs": o, "n": int(len(top))}
        for t in ("T_rapm", "T_pm"):
            zt = z(d[t]).loc[top.index]
            win = ((top.zb - top.zo) * (zt - (top.zb + top.zo) / 2) > 0).to_numpy()
            pid = top.PLAYER_ID.to_numpy()
            ups = np.unique(pid)
            bs = [win[np.isin(pid, RNG.choice(ups, len(ups)))].mean() for _ in range(500)]
            res[t] = {"win": r4(win.mean()), "lo": r4(np.percentile(bs, 2.5)), "hi": r4(np.percentile(bs, 97.5))}
        # which way the disagreements lean: BOOKER higher vs lower than X
        res["bookerHigher"] = int((top.zb > top.zo).sum())
        out.append(res)
    return out


def t_team(panel, data, metrics):
    """Roll each metric up on next season's real rosters/minutes -> team net rating.
    Walk-forward linear calibration (fit on earlier seasons) so scales compare fairly."""
    rows = []
    for s in range(2018, 2027):
        if s not in data.PLAYERS or s not in data.TEAMS:
            continue
        P = data.PLAYERS[s]
        act = dict(zip(data.TEAMS[s].TEAM_ID, data.TEAMS[s].ACTUAL_NET))
        tmin = P.groupby("TEAM_ID").MINUTES.sum()
        prev = panel[panel.season == s - 1].set_index("PLAYER_ID")
        for m in metrics:
            v = prev[m].dropna()
            if len(v) < 100:
                continue
            fill = float(v.quantile(0.2))           # unrated (rookie / no prior): replacement-ish
            vals = P.PLAYER_ID.map(v).fillna(fill).to_numpy()
            w = P.MINUTES.to_numpy() / (P.TEAM_ID.map(tmin).to_numpy() / 5.0)
            pred = pd.Series(vals * w).groupby(P.TEAM_ID.to_numpy()).sum()
            for tid, pv in pred.items():
                if tid in act and act[tid] == act[tid]:
                    rows.append({"season": s, "m": m, "team": tid, "pred": pv, "act": act[tid]})
    T = pd.DataFrame(rows)
    out = []
    for m in metrics:
        d = T[T.m == m]
        if d.season.nunique() < 4:
            continue
        err = []
        for s in sorted(d.season.unique())[2:]:
            tr, te = d[d.season < s], d[d.season == s]
            b, a = np.polyfit(tr.pred, tr.act, 1)
            err += list(a + b * te.pred - te.act)
        e = np.array(err)
        out.append({"m": m, "n": int(len(e)), "r": r4(np.corrcoef(d.pred, d.act)[0, 1]),
                    "rmse": r4(np.sqrt(np.mean(e ** 2))), "winsRmse": r4(2.7 * np.sqrt(np.mean(e ** 2)))})
    return out


def t_odfix(panel, data):
    """Full diagnostics of the 2026-12-15 offense/defense prior fix (forecast/od_prior.py).
    Aggregates only. Reads the gate (docs/od_gate_results.json), the independent-arbiter check
    (docs/od_independent_arbiter.json), the pre-fix ratings backup, and recomputes the priors."""
    from forecast import bookerformer as bf
    out = {}
    g = HERE / "docs" / "od_gate_results.json"
    if g.exists():
        G = json.loads(g.read_text())
        out["gate"] = {"n": G["configs"]["share"]["n"], "cvR": G["cv_alpha"], "cvN": G["cv_n"],
                       "configs": [{"name": k, **{x: v.get(x) for x in (
                           "total_vs_rapm", "total_vs_pm", "off_vs_orapm", "def_vs_drapm", "od_corr",
                           "team_net_rmse", "team_wins_rmse", "vs_share", "by_season_off", "by_season_def")}}
                                   for k, v in G["configs"].items()]}
    a = HERE / "docs" / "od_independent_arbiter.json"
    if a.exists():
        out["arbiter"] = json.loads(a.read_text())
    # pre vs post on the benchmark O/D test (same rows, prior-free O/D RAPM next season)
    pre = CACHE / "booker_bookerformer_ratings.pre_odfix.csv"
    if pre.exists():
        r = pd.read_csv(pre)[["PLAYER_ID", "season", "impact_off", "impact_def", "impact_total"]].rename(
            columns={"impact_off": "PRE_off", "impact_def": "PRE_def", "impact_total": "PRE"})
        P = pairs(panel.merge(r, on=["PLAYER_ID", "season"], how="left"))
        d = P.dropna(subset=["BOOKER_off", "BOOKER_def", "PRE_off", "PRE_def", "T_off", "T_def", "T_rapm", "T_pm"])
        rows = {}
        for side, t in (("off", "T_off"), ("def", "T_def")):
            dd = d.rename(columns={f"BOOKER_{side}": "NEW", f"PRE_{side}": "OLD"})
            rows[side] = boot_rhos(dd, ["NEW", "OLD"], t, base="NEW", n=500)
        for t in ("T_rapm", "T_pm"):
            rows[t] = boot_rhos(d.rename(columns={"BOOKER": "NEW", "PRE": "OLD"}), ["NEW", "OLD"], t, base="NEW", n=500)
        q = panel[panel.minutes >= MIN_MIN].merge(r, on=["PLAYER_ID", "season"])
        out["prePost"] = {"n": int(len(d)), "tests": rows,
                          "odCorrOld": r4(rho(q.PRE_off, q.PRE_def)), "odCorrNew": r4(rho(q.BOOKER_off, q.BOOKER_def)),
                          "totalCorr": r4(float(np.corrcoef(q.PRE, q.BOOKER)[0, 1])),
                          "maxTotalMove": r4(float((q.PRE - q.BOOKER).abs().max())),
                          "medOffMove": r4(float((q.BOOKER_off - q.PRE_off).abs().median()))}
    # the priors themselves, old split vs new, for each rating season (players >= 1000 min)
    keep = (bf.OD_PRIOR, bf.OD_GAP_SCALE)
    pri = []
    try:
        for s in range(2018, 2027):
            train = [x for x in range(s - bf.TRAIN_WINDOW + 1, s + 1) if x in data.STINTS]
            mins = dict(zip(data.PLAYERS[s].PLAYER_ID, data.PLAYERS[s].MINUTES))
            res = {"season": s}
            for lab, mode, sc in (("old", "share", 1.0), ("new", "gap", keep[1] if keep[0] == "gap" else 2.0)):
                bf.OD_PRIOR, bf.OD_GAP_SCALE = mode, sc
                fd = bf.prepare_data(data, train, s + 1)
                m = np.array([mins.get(p, 0) >= MIN_MIN for p in fd.pids])
                po, pd_ = fd.prior_off[m], fd.prior_def[m]
                res[lab + "Corr"] = r4(rho(po, pd_))
                res[lab + "Opp"] = r4(float(np.mean(np.sign(po) != np.sign(pd_))))
                res[lab + "Sd"] = [r4(float(np.std(po))), r4(float(np.std(pd_)))]
            pri.append(res)
            print(f"  priors {s}: corr old {res['oldCorr']} new {res['newCorr']}", flush=True)
    finally:
        bf.OD_PRIOR, bf.OD_GAP_SCALE = keep
    out["priors"] = pri
    # downstream: point-in-time scoreboard before / after
    a, b = CACHE / "darko_comparison.csv.pre_odfix", CACHE / "darko_comparison.csv"
    if a.exists() and b.exists():
        A, Bc = pd.read_csv(a), pd.read_csv(b)
        j = A.merge(Bc, on=["test", "model", "metric"], suffixes=("_old", "_new"))
        j = j[j.model.str.contains("BOOKER|blend")]
        out["downstream"] = [{"test": x.test, "model": x.model, "metric": x.metric, "old": r4(x.value_old),
                              "new": r4(x.value_new), "n": int(x.n_new)} for x in j.itertuples()]
    return out


def point_in_time():
    p = CACHE / "darko_comparison.csv"
    if not p.exists():
        return None
    d = pd.read_csv(p)
    return [{"test": r.test, "model": r.model, "metric": r.metric, "value": r4(r.value), "n": int(r.n)}
            for r in d.itertuples()]


# ------------------------------------------------------------------ main
def main():
    panel, data = build()
    have = [m for m in META if m in panel and panel[m].notna().sum() > 300]
    core = [m for m in CORE if m in have]
    P = pairs(panel)
    C = P.dropna(subset=core + ["T_rapm", "T_pm"])
    print(f"pairs {len(P)} | common sample {len(C)} ({C.season.min()}-{C.season.max()}) | metrics {core}")

    res = {
        "generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "meta": {m: {"label": META[m][0], "family": META[m][1], "desc": META[m][2]} for m in have},
        "core": core, "minMinutes": MIN_MIN, "epmLoaded": "EPM" in have,
        "forward": t_forward(C, core, "common sample"),
        "subgroups": t_subgroups(C, core),
        "bySeason": t_by_season(C, core),
        "od": t_od(P),
        "horizon": t_horizon(panel, core),
        "stickiness": t_stickiness(panel, have),
        "similarity": t_similarity(panel, core),
        "topN": t_topn(C, core),
        "disagree": t_disagree(C, core),
        "team": t_team(panel, data, have),
        "pointInTime": point_in_time(),
        "odFix": t_odfix(panel, data),
    }
    # each metric on its OWN largest sample vs BOOKER (wider n, incl. BAYES / EPM)
    own = []
    for m in [x for x in have if x != "BOOKER"]:
        d = P.dropna(subset=["BOOKER", m, "T_rapm"])
        if len(d) < 150:
            continue
        b = boot_rhos(d, ["BOOKER", m], "T_rapm", n=500)
        own.append({"m": m, "n": int(len(d)), "seasons": [int(d.season.min()), int(d.season.max())],
                    "booker": b["BOOKER"]["rho"], "other": b[m]["rho"],
                    "dLo": -b[m]["dHi"], "dHi": -b[m]["dLo"]})
    res["headToHead"] = own
    res["sensitivity500"] = t_forward(pairs(panel, 1, 500).dropna(subset=core + ["T_rapm", "T_pm"]),
                                      core, ">= 500 min both seasons")
    OUT.write_text("window.BOOKER_BENCH=" + json.dumps(res, separators=(",", ":"), allow_nan=False) + ";\n")
    print(f"wrote {OUT} ({OUT.stat().st_size / 1024:.0f} KB)")
    f = res["forward"]["targets"]["T_rapm"]["by"]
    for m in core:
        print(f"  {m:10s} rho {f[m]['rho']:.3f} [{f[m]['lo']:.3f},{f[m]['hi']:.3f}]  vs BOOKER {f[m]['dBase']:+.3f} "
              f"[{f[m]['dLo']:+.3f},{f[m]['dHi']:+.3f}]")


if __name__ == "__main__":
    main()
