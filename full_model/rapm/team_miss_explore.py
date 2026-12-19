"""Team-miss research, round 2 (priors: docs/research/2026-12-19-team-miss-priors.md, committed first).
Exploratory on seen seasons; a feature ships only through the rule in that file.

Adds information-type features to roster_residuals' team-season rows and tests H1-H5, H7:
  H1 prev_perf / prev_avail      last season's performance and availability residuals
  H2 dev                         sum share x (BOOKER-PROJ - prior rating)
  H3 lottery_rook / other_rook / soph_top10   projected share of rookies and 2nd-year top-10 picks
  H4 def_stay / def_new / off_stay / off_new  projected value by side, retained vs imported
  H5 lowmin_value                share of positive value from players under 1,000 prior minutes
plus the player-level transfer test for H4.

Run:  python team_miss_explore.py  -> cache/team_miss_explore.json, cache/team_miss_rows.csv
"""
import json

import numpy as np
import pandas as pd

import roster_residuals as rr
from forecast import minutes_share as ms
from forecast import player_impacts as pi

C = pi.CACHE
RNG = np.random.default_rng(20261219)


def extra_features():
    data = pi.BookerData(seasons=range(2016, 2027))
    rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")
    proj_all = pd.read_csv(C / "booker_proj.csv")
    dh = pd.read_csv(C / "draft_history.csv"); dh["nm"] = dh.player.map(pi.norm_name)
    dh = dh.sort_values("draft_year").drop_duplicates("nm")
    pick = dict(zip(dh.nm, dh.pick)); dyear = dict(zip(dh.nm, dh.draft_year))
    rows = []
    for s in rr.SEASONS:
        proj = ms.load(s).copy()
        repl = float(proj.repl.iloc[0])
        r1 = rat[rat.season == s - 1].set_index("PLAYER_ID")
        pj = proj_all[proj_all.proj_for_season == s].set_index("PLAYER_ID").proj_impact
        pabbr = dict(zip(data.TEAMS[s - 1].TEAM_ID, data.TEAMS[s - 1].ABBR))
        pp = data.PLAYERS[s - 1].sort_values("MINUTES")
        prev_team = {int(p): pabbr.get(t) for p, t in zip(pp.PLAYER_ID, pp.TEAM_ID)}
        prev_min = pp.groupby("PLAYER_ID").MINUTES.sum().to_dict()
        nm = proj.name.map(pi.norm_name)
        proj["pick"] = nm.map(pick); proj["dy"] = nm.map(dyear)
        proj["off"] = proj.PLAYER_ID.map(r1.impact_off); proj["dfn"] = proj.PLAYER_ID.map(r1.impact_def)
        proj["pj"] = proj.PLAYER_ID.map(pj)
        proj["same"] = [prev_team.get(int(p)) == t for p, t in zip(proj.PLAYER_ID, proj.team)]
        proj["pmin"] = proj.PLAYER_ID.map(prev_min).fillna(0.0)
        for t, d in proj.groupby("team"):
            w = d.proj_pres.to_numpy(); v = d.rating_prev.fillna(repl).to_numpy()
            pos = np.clip(w * (v - repl), 0, None)
            same = d.same.to_numpy()
            rook = (d.dy == s - 1).to_numpy()
            devi = (d.pj - d.rating_prev).fillna(0.0).to_numpy()
            rows.append({
                "season": s, "team": t,
                "dev": float((w * devi).sum()) if len(pj) else np.nan,
                "lottery_rook": float(w[rook & (d.pick <= 10).to_numpy()].sum()),
                "other_rook": float(w[rook & ~(d.pick <= 10).to_numpy()].sum()),
                "soph_top10": float(w[((d.dy == s - 2) & (d.pick <= 10)).to_numpy()].sum()),
                "def_stay": float((w * d.dfn.fillna(0)).to_numpy()[same].sum()),
                "def_new": float((w * d.dfn.fillna(0)).to_numpy()[~same].sum()),
                "off_stay": float((w * d.off.fillna(0)).to_numpy()[same].sum()),
                "off_new": float((w * d.off.fillna(0)).to_numpy()[~same].sum()),
                "lowmin_value": float(pos[(d.pmin < 1000).to_numpy()].sum() / pos.sum()) if pos.sum() > 0 else 0.0,
            })
    return pd.DataFrame(rows)


def build():
    T, k, c, b = rr.build()
    T = T.merge(extra_features(), on=["season", "team"])
    pv = T[["season", "team", "perf", "avail_net"]].rename(columns={"perf": "prev_perf", "avail_net": "prev_avail"})
    pv["season"] += 1
    return T.merge(pv, on=["season", "team"], how="left"), k


FEATS = ["prev_perf", "prev_avail", "dev", "lottery_rook", "other_rook", "soph_top10",
         "def_stay", "def_new", "off_stay", "off_new", "lowmin_value"]


def wf_multi(T, cols, first):
    """walk-forward net errors of actual_net ~ pred_net (+ cols), seasons first..2026"""
    out = []
    for s in range(first, 2027):
        use = ["pred_net"] + cols
        tr = T[T.season < s].dropna(subset=use); te = T[T.season == s].dropna(subset=use)
        X = np.column_stack([np.ones(len(tr))] + [tr[c] for c in use])
        bb = np.linalg.lstsq(X, tr.act_net, rcond=None)[0]
        Xt = np.column_stack([np.ones(len(te))] + [te[c] for c in use])
        out.append(pd.DataFrame({"season": s, "team": te.team.values, "e": Xt @ bb - te.act_net.values}))
    return pd.concat(out)


def wf_gain(T, cols, first=2021):
    need = T.dropna(subset=cols)
    a = wf_multi(need, [], first); b = wf_multi(need, cols, first)
    j = a.merge(b, on=["season", "team"], suffixes=("_a", "_b"))
    ea, eb = j.e_a.to_numpy(), j.e_b.to_numpy()
    rm = lambda e: float(np.sqrt((e ** 2).mean()))
    bs = [rm(eb[i]) - rm(ea[i]) for i in (RNG.integers(0, len(j), len(j)) for _ in range(2000))]
    by = {int(s): round(rm(g.e_b.to_numpy()) - rm(g.e_a.to_numpy()), 3) for s, g in j.groupby("season")}
    return {"n": int(len(j)), "base": round(rm(ea), 3), "with": round(rm(eb), 3), "diff": round(rm(eb) - rm(ea), 3),
            "ci90": [round(float(np.percentile(bs, 5)), 3), round(float(np.percentile(bs, 95)), 3)], "by_season": by}


def player_transfer():
    """H4 mechanism: does a rating transfer across teams? Slope of next-season O-RAPM on offense and
    D-RAPM on defense, stayers vs movers (>= 1000 min both seasons, rating seasons 2017-2025)."""
    data = pi.BookerData(seasons=range(2017, 2027))
    r = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")
    od = pd.read_csv(C / "od_rapm.csv")
    nx = od.assign(season=od.season - 1)[["PLAYER_ID", "season", "o_rapm", "d_rapm"]]
    rows = []
    for s in range(2017, 2026):
        m0 = dict(zip(data.PLAYERS[s].PLAYER_ID, data.PLAYERS[s].MINUTES)); m1 = dict(zip(data.PLAYERS[s + 1].PLAYER_ID, data.PLAYERS[s + 1].MINUTES))
        t0 = dict(zip(data.PLAYERS[s].PLAYER_ID, data.PLAYERS[s].TEAM_ID)); t1 = dict(zip(data.PLAYERS[s + 1].PLAYER_ID, data.PLAYERS[s + 1].TEAM_ID))
        g = r[r.season == s]
        for p, o, d in zip(g.PLAYER_ID, g.impact_off, g.impact_def):
            if m0.get(p, 0) >= 1000 and m1.get(p, 0) >= 1000:
                rows.append({"PLAYER_ID": int(p), "season": s, "off": o, "dfn": d, "moved": int(t0.get(p) != t1.get(p))})
    P = pd.DataFrame(rows).merge(nx, on=["PLAYER_ID", "season"]).reset_index(drop=True)
    idx = {p: g.index.to_numpy() for p, g in P.groupby("PLAYER_ID")}; ids = np.array(list(idx))

    def slopes(i):
        d = P.iloc[i]
        out = {}
        for side, x, y in (("off", "off", "o_rapm"), ("def", "dfn", "d_rapm")):
            for nm_, mv in (("stay", 0), ("move", 1)):
                q = d[d.moved == mv]
                out[f"{side}_{nm_}"] = float(np.polyfit(q[x], q[y], 1)[0])
        out["def_drop"] = out["def_stay"] - out["def_move"]; out["off_drop"] = out["off_stay"] - out["off_move"]
        out["def_minus_off_drop"] = out["def_drop"] - out["off_drop"]
        return out
    pt = slopes(np.arange(len(P)))
    bs = pd.DataFrame([slopes(np.concatenate([idx[p] for p in RNG.choice(ids, len(ids))])) for _ in range(1500)])
    return {"n": int(len(P)), "movers": int(P.moved.sum()),
            **{k: {"est": round(v, 3), "ci90": [round(float(bs[k].quantile(.05)), 3), round(float(bs[k].quantile(.95)), 3)]} for k, v in pt.items()}}


def main():
    T, k = build()
    out = {"n": int(len(T)), "wins_per_net": round(k, 3)}
    res = {}
    for f in FEATS:
        res[f] = {y: rr.boot(T, y, f, n=1500) for y in ("net_miss", "perf", "avail_net")}
        res[f]["walk_forward"] = wf_gain(T, [f], first=2022 if f == "dev" else 2021)
    out["features"] = res
    out["joint_H4"] = wf_gain(T, ["def_stay", "def_new", "off_stay", "off_new"])
    X = np.column_stack([np.ones(len(T)), T.pred_net] + [T[c] for c in ("def_stay", "def_new", "off_stay", "off_new")])
    out["H4_coefs_net_per_point"] = dict(zip(["def_stay", "def_new", "off_stay", "off_new"],
                                             [round(float(x), 3) for x in np.linalg.lstsq(X, T.net_miss, rcond=None)[0][2:]]))
    d = T.dropna(subset=["prev_perf"])
    out["H1_persistence"] = {"n": int(len(d)), "r_perf_prev_perf": round(float(np.corrcoef(d.perf, d.prev_perf)[0, 1]), 3),
                             "r_miss_prev_perf": round(float(np.corrcoef(d.net_miss, d.prev_perf)[0, 1]), 3),
                             "r_avail_prev_avail": round(float(np.corrcoef(d.avail_net, d.prev_avail)[0, 1]), 3)}
    out["player_transfer"] = player_transfer()
    (C / "team_miss_explore.json").write_text(json.dumps(out, indent=1))
    T.to_csv(C / "team_miss_rows.csv", index=False)
    print(f"{'feature':14s} {'net miss per SD':>26s} {'performance part':>26s}   walk-forward dRMSE (n)")
    for f in FEATS:
        s = lambda y: f"{res[f][y]['coef']:+.2f} [{res[f][y]['ci90'][0]:+.2f},{res[f][y]['ci90'][1]:+.2f}]"
        w = res[f]["walk_forward"]
        print(f"{f:14s} {s('net_miss'):>26s} {s('perf'):>26s}   {w['diff']:+.3f} [{w['ci90'][0]:+.3f},{w['ci90'][1]:+.3f}] ({w['n']})")
    for kx in ("joint_H4", "H4_coefs_net_per_point", "H1_persistence", "player_transfer"):
        print(kx, json.dumps(out[kx]))


if __name__ == "__main__":
    main()
