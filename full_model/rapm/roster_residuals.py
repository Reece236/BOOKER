"""EXPLORATORY (description only; ships nothing): what explains teams that beat or miss BOOKER's
preseason forecast?  270 team-seasons 2018-2026, the production walk-forward preseason forecast
(cache/preseason_{s}.csv: projected minutes, prior-only ratings, walk-forward shrink).

1. Decomposition of the wins miss per team-season (per 82):
     wins miss = k * (availability + performance) + close-game luck
   availability = sum over projected players of (rating - replacement) * (realized presence -
                  projected presence): who actually played (injuries, trades, minutes), at preseason
                  ratings; performance = actual net - forecast net - availability; luck = actual wins -
                  wins implied by the actual net.
2. Roster features, all from information before the season (prior-season ratings, projected shares,
   ages, prior-season shooting), tested against the net miss and its performance part, controlling for
   the forecast net: standardized coefficient, team-cluster bootstrap 90%, BH-FDR across the family.
3. Walk-forward check of each feature (fit on earlier seasons): change in net RMSE.

Run:  python roster_residuals.py   -> cache/roster_residuals.json, cache/roster_residual_rows.csv
"""
import json

import numpy as np
import pandas as pd

from forecast import minutes_share as ms
from forecast import player_impacts as pi
from forecast import uncertainty as unc

C = pi.CACHE
SEASONS = list(range(2018, 2027))
RNG = np.random.default_rng(20261217)


def build(seasons=SEASONS, outcomes=True):
    data = pi.BookerData(seasons=range(2016, max(seasons) + 1))
    rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")
    sq = pd.read_csv(C / "shot_quality.csv")[["season", "PLAYER_ID", "n3", "raw_3p", "true_3p"]]
    box = pi.load_box(); box["nm"] = box.playerName.map(pi.norm_name)
    usg = {(n, int(s)): u for n, s, u in zip(box.nm, box.season, box.usagePercent)}
    rows = []
    for s in seasons:
        proj = ms.load(s).copy()
        pre = pd.read_csv(C / f"preseason_{s}.csv").set_index("team")
        abbr = dict(zip(data.TEAMS[s].TEAM_ID, data.TEAMS[s].ABBR))
        act = {abbr[t]: float(v) for t, v in zip(data.TEAMS[s].TEAM_ID, data.TEAMS[s].ACTUAL_NET)}
        pabbr = dict(zip(data.TEAMS[s - 1].TEAM_ID, data.TEAMS[s - 1].ABBR)) if s - 1 in data.TEAMS else {}
        pact = {pabbr[t]: float(v) for t, v in zip(data.TEAMS[s - 1].TEAM_ID, data.TEAMS[s - 1].ACTUAL_NET)} if pabbr else {}
        g = data.GAMES[s]; g = g[g.SEASON_TYPE == "Regular Season"]
        gp = pd.concat([g.HOME, g.AWAY]).value_counts().to_dict()
        prev_team = {}
        if s - 1 in data.PLAYERS:
            pp = data.PLAYERS[s - 1].sort_values("MINUTES")
            prev_team = {int(p): pabbr.get(t) for p, t in zip(pp.PLAYER_ID, pp.TEAM_ID)}
        r1 = rat[rat.season == s - 1].set_index("PLAYER_ID")
        a = unc.attach_attrs(proj[["name", "season"]].rename(columns={"name": "player"}).assign(season=s - 1, minutes=1000))
        proj["age"] = a.age.values + 1.0
        proj["usg"] = [usg.get((pi.norm_name(n), s - 1), np.nan) for n in proj.name]
        q = sq[sq.season == s - 1].set_index("PLAYER_ID")
        proj["n3"] = proj.PLAYER_ID.map(q.n3).fillna(0.0)
        proj["hot"] = (proj.PLAYER_ID.map(q.raw_3p) - proj.PLAYER_ID.map(q.true_3p)).fillna(0.0)
        proj["off"] = proj.PLAYER_ID.map(r1.impact_off); proj["dfn"] = proj.PLAYER_ID.map(r1.impact_def)
        proj["sd"] = np.hypot(proj.PLAYER_ID.map(r1.sd_off), proj.PLAYER_ID.map(r1.sd_def))
        proj["rated"] = proj.PLAYER_ID.isin(r1.index)
        proj["same"] = [prev_team.get(int(p)) == t for p, t in zip(proj.PLAYER_ID, proj.team)]
        repl = float(proj.repl.iloc[0])
        for t, d in proj.groupby("team"):
            if t not in pre.index or (outcomes and t not in act):
                continue
            d = d.sort_values("proj_pres", ascending=False)
            w = d.proj_pres.to_numpy(); v = d.rating_prev.fillna(repl).to_numpy()
            contrib = w * (v - repl)
            pos = np.clip(contrib, 0, None)
            aw = data.ACTUAL_WINS.get((t, s)) if outcomes else None; n_g = gp.get(t, 82)
            wsum = w.sum()
            rows.append({
                "season": s, "team": t, "pred_net": float(pre.pred_net[t]), "act_net": act[t] if outcomes else np.nan,
                "pred_w82": 82 * float(pre.sim_mean[t]) / (72 if s == 2021 else n_g if s == 2020 else 82),
                "act_w82": 82 * aw / n_g if aw is not None else np.nan,
                "avail": float(((v - repl) * (d.realized_pres.fillna(0).to_numpy() - w)).sum()),
                # ---- preseason-knowable roster features
                "star": float(v[w >= 0.3].max()) if (w >= 0.3).any() else float(v.max()),
                "top1_share": float(pos.max() / pos.sum()) if pos.sum() > 0 else 0.0,
                "top3_share": float(np.sort(pos)[-3:].sum() / pos.sum()) if pos.sum() > 0 else 0.0,
                "depth_6_10": float(np.average(v[5:10], weights=w[5:10])) if w[5:10].sum() > 0 else repl,
                "age": float(np.average(d.age.fillna(26.5), weights=w)),
                "young_share": float(w[(d.age.fillna(26.5) <= 23).to_numpy()].sum() / wsum),
                "old_share": float(w[(d.age.fillna(26.5) >= 32).to_numpy()].sum() / wsum),
                "hot3_prev": float((w * d.n3 * d.hot).sum() / max((w * d.n3).sum(), 1e-9)),
                "continuity": float(w[d.same.to_numpy()].sum() / wsum),
                "newcomer_value": float(contrib[~d.same.to_numpy()].sum()),
                "unrated_share": float(w[~d.rated.to_numpy()].sum() / wsum),
                "rating_sd": float(np.average(d.sd.fillna(d.sd.median()), weights=w)),
                "pres_sum": float(wsum),
                "def_tilt": float((w * (d.dfn.fillna(0) - d.off.fillna(0))).sum()),
                "two_alpha": float((d.usg.to_numpy()[:6] >= 27).sum() >= 2),
                "prev_net": pact.get(t, np.nan),
            })
    T = pd.DataFrame(rows)
    if not outcomes:
        return T.drop(columns=["act_net", "act_w82", "avail"]), None, None, None
    k, c = np.polyfit(T.act_net, T.act_w82, 1)
    T["luck"] = T.act_w82 - (k * T.act_net + c)
    T["net_miss"] = T.act_net - T.pred_net
    # availability is in raw (unshrunk) rating units; scale it the way the forecast scales nets
    b = np.polyfit(T.avail, T.net_miss, 1)[0]
    T["avail_net"] = b * T.avail
    T["perf"] = T.net_miss - T.avail_net
    prev = T[["season", "team", "luck", "net_miss"]].rename(columns={"luck": "prev_luck", "net_miss": "prev_miss"}).assign(season=lambda x: x.season + 1)
    T = T.merge(prev, on=["season", "team"], how="left")
    return T, float(k), float(c), float(b)


FEATS = ["star", "top1_share", "top3_share", "depth_6_10", "age", "young_share", "old_share", "hot3_prev",
         "continuity", "newcomer_value", "unrated_share", "rating_sd", "pres_sum", "def_tilt", "two_alpha",
         "prev_net", "prev_luck", "prev_miss"]


def coef(d, y, f):
    X = np.column_stack([np.ones(len(d)), d.pred_net, (d[f] - d[f].mean()) / d[f].std()])
    return float(np.linalg.lstsq(X, d[y], rcond=None)[0][2])


def boot(T, y, f, n=2000):
    d = T.dropna(subset=[f, y]).reset_index(drop=True)
    idx = {t: g.index.to_numpy() for t, g in d.groupby("team")}; teams = np.array(list(idx))
    bs = np.array([coef(d.iloc[np.concatenate([idx[t] for t in RNG.choice(teams, len(teams))])], y, f) for _ in range(n)])
    b = coef(d, y, f)
    p = 2 * min((bs <= 0).mean(), (bs >= 0).mean())
    return {"n": int(len(d)), "coef": round(b, 3), "ci90": [round(float(np.percentile(bs, 5)), 3), round(float(np.percentile(bs, 95)), 3)], "p": float(max(p, 1 / n))}


def walk(T, f=None, first=2021):
    err = []
    for s in range(first, 2027):
        cols = ["pred_net"] + ([f] if f else [])
        tr = T[T.season < s].dropna(subset=cols); te = T[T.season == s].dropna(subset=cols)
        X = np.column_stack([np.ones(len(tr))] + [tr[c] for c in cols])
        bb = np.linalg.lstsq(X, tr.act_net, rcond=None)[0]
        Xt = np.column_stack([np.ones(len(te))] + [te[c] for c in cols])
        err.append(pd.DataFrame({"season": s, "team": te.team.values, "e": Xt @ bb - te.act_net.values}))
    return pd.concat(err)


def main():
    T, k, c, b = build()
    out = {"n": int(len(T)), "seasons": SEASONS, "wins_per_net": round(k, 3), "avail_scale": round(b, 3)}
    wm = T.act_w82 - T.pred_w82
    parts = {"availability": k * T.avail_net, "performance": k * T.perf, "luck": T.luck,
             "calibration_rest": wm - k * T.net_miss - T.luck}
    out["wins_miss"] = {"rmse": round(float(np.sqrt((wm ** 2).mean())), 2),
                        "sd_parts": {n: round(float(v.std()), 2) for n, v in parts.items()},
                        "share_of_variance": {n: round(float(np.cov(v, wm)[0, 1] / wm.var()), 3) for n, v in parts.items()},
                        "slope_actual_on_pred_net": round(float(np.polyfit(T.pred_net, T.act_net, 1)[0]), 3)}
    res = {}
    for y in ("net_miss", "perf", "avail_net"):
        res[y] = {f: boot(T, y, f) for f in FEATS}
    # BH-FDR across the whole family (features x 3 outcomes)
    allp = sorted(((res[y][f]["p"], y, f) for y in res for f in FEATS))
    m = len(allp); qv = {}; prev = 1.0
    for i in range(m - 1, -1, -1):
        p, y, f = allp[i]; prev = min(prev, p * m / (i + 1)); qv[(y, f)] = prev
    for y in res:
        for f in FEATS:
            res[y][f]["q"] = round(qv[(y, f)], 3)
    out["features"] = res
    base = walk(T)
    wf = {"baseline_rmse": round(float(np.sqrt((base.e ** 2).mean())), 3)}
    for f in FEATS:
        w = walk(T, f); j = base.merge(w, on=["season", "team"], suffixes=("_a", "_b"))
        d = j.e_b ** 2 - j.e_a ** 2
        bs = [np.sqrt((j.e_b.to_numpy()[i] ** 2).mean()) - np.sqrt((j.e_a.to_numpy()[i] ** 2).mean())
              for i in (RNG.integers(0, len(j), len(j)) for _ in range(1000))]
        wf[f] = {"rmse": round(float(np.sqrt((j.e_b ** 2).mean())), 3), "n": int(len(j)),
                 "diff": round(float(np.sqrt((j.e_b ** 2).mean()) - np.sqrt((j.e_a ** 2).mean())), 3),
                 "ci90": [round(float(np.percentile(bs, 5)), 3), round(float(np.percentile(bs, 95)), 3)]}
    out["walk_forward_net_rmse"] = wf
    (C / "roster_residuals.json").write_text(json.dumps(out, indent=1))
    T.to_csv(C / "roster_residual_rows.csv", index=False)
    print(json.dumps(out["wins_miss"], indent=1))
    print(f"{'feature':16s} {'net miss':>26s} {'performance part':>28s} {'availability part':>28s}   walk-fwd dRMSE")
    for f in FEATS:
        s = lambda y: f"{res[y][f]['coef']:+.2f} [{res[y][f]['ci90'][0]:+.2f},{res[y][f]['ci90'][1]:+.2f}] q{res[y][f]['q']:.2f}"
        print(f"{f:16s} {s('net_miss'):>26s} {s('perf'):>28s} {s('avail_net'):>28s}   {wf[f]['diff']:+.3f} [{wf[f]['ci90'][0]:+.3f},{wf[f]['ci90'][1]:+.3f}]")
    print("walk-forward baseline net RMSE", wf["baseline_rmse"])


def freeze_forward(season=2027):
    """Preseason-knowable features for a season in progress, written BEFORE its outcomes are scored
    (docs/roster_features_{season}.csv). No outcome of that season is read."""
    T, *_ = build([season], outcomes=False)
    keep = ["season", "team", "pred_net", "def_tilt", "age", "continuity", "top1_share", "old_share", "rating_sd"]
    out = pi.RAPM / "docs" / f"roster_features_{season}.csv"
    T[keep].round(4).to_csv(out, index=False)
    print("wrote", out, len(T))


if __name__ == "__main__":
    import sys
    freeze_forward(int(sys.argv[2])) if len(sys.argv) > 2 and sys.argv[1] == "freeze" else main()
