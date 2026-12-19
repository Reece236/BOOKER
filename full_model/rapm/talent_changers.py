"""Who deviates from the next-season forecast, by how much, and how much of it is real?
Priors: docs/research/2026-12-19-talent-changers-priors.md (committed first). Description only.

Panel: feature season t = 2019..2025, players with a BOOKER-PROJ forecast for t+1 and >= 500 minutes
in t and t+1. Deviation r1 = outcome(t+1) - (a + b x forecast), for two yardsticks with independent
noise: pure RAPM and box plus-minus. r2 = the same at t+2 (still against the forecast made after t).
  total SD            sd(r1)
  real lasting SD     sqrt(cov(r1, r2))           (noise independent across seasons)
  same-season real SD sqrt(cov(r1_rapm, r1_box))  (noise independent across yardsticks), in z units
  direction           mean(r1), both yardsticks
All in rating points for RAPM (pure RAPM / slope on the forecast) and in BPM points for box.
Player-cluster bootstrap, 90%.

Run:  python talent_changers.py  -> cache/talent_changers.json, cache/talent_changers_rows.csv
"""
import json

import numpy as np
import pandas as pd

from forecast import player_impacts as pi
from forecast import uncertainty as unc

C = pi.CACHE
RNG = np.random.default_rng(20261219)
NB = 1000


def build():
    data = pi.BookerData(seasons=range(2017, 2027))
    rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv")
    proj = pd.read_csv(C / "booker_proj.csv")
    pure = pd.read_csv(C / "pure_rapm.csv")[["PLAYER_ID", "season", "pure_rapm"]]
    box = pi.load_box(); box["nm"] = box.playerName.map(pi.norm_name)
    bx = box.sort_values("minutesPlayed").drop_duplicates(["nm", "season"], keep="last").set_index(["nm", "season"])
    sq = pd.read_csv(C / "shot_quality.csv").set_index(["PLAYER_ID", "season"])
    ht = pd.read_csv(C / "player_heights.csv").drop_duplicates("PLAYER_ID").set_index("PLAYER_ID").height_in
    dh = pd.read_csv(C / "draft_history.csv"); dh["nm"] = dh.player.map(pi.norm_name); dh = dh.sort_values("draft_year").drop_duplicates("nm")
    pick = dict(zip(dh.nm, dh.pick)); dyear = dict(zip(dh.nm, dh.draft_year))
    mins = {s: data.PLAYERS[s].groupby("PLAYER_ID").MINUTES.sum().to_dict() for s in data.PLAYERS}
    team = {}
    for s in data.PLAYERS:
        ab = dict(zip(data.TEAMS[s].TEAM_ID, data.TEAMS[s].ABBR)); pp = data.PLAYERS[s].sort_values("MINUTES")
        team[s] = {int(p): ab.get(t) for p, t in zip(pp.PLAYER_ID, pp.TEAM_ID)}
    tnet = {s: dict(zip(data.TEAMS[s].ABBR, data.TEAMS[s].ACTUAL_NET)) for s in data.TEAMS}
    pr = pure.set_index(["PLAYER_ID", "season"]).pure_rapm.to_dict()
    rt = rat.set_index(["PLAYER_ID", "season"])
    rows = []
    for t in range(2019, 2026):
        pj = proj[proj.proj_for_season == t + 1]
        g = rat[rat.season == t].set_index("PLAYER_ID")
        for p, f in zip(pj.PLAYER_ID, pj.proj_impact):
            if p not in g.index or mins[t].get(p, 0) < 500 or mins.get(t + 1, {}).get(p, 0) < 500:
                continue
            r = g.loc[p]; nm = pi.norm_name(r.player)
            b0 = bx.loc[(nm, t)] if (nm, t) in bx.index else None
            def bpm(s):
                return float(bx.loc[(nm, s)].box) if (nm, s) in bx.index and bx.loc[(nm, s)].minutesPlayed >= 500 else np.nan
            prev = float(rt.loc[(p, t - 1)].impact_total) if (p, t - 1) in rt.index else np.nan
            m_prev = mins.get(t - 1, {}).get(p, 0.0)
            rows.append({
                "PLAYER_ID": int(p), "player": r.player, "t": t, "proj": float(f), "rating": float(r.impact_total),
                "off": float(r.impact_off), "dfn": float(r.impact_def), "sd": float(np.hypot(r.sd_off, r.sd_def)),
                "min": float(mins[t][p]), "min_prev": float(m_prev), "min_next": float(mins[t + 1][p]),
                "rapm1": pr.get((p, t + 1), np.nan), "rapm2": pr.get((p, t + 2), np.nan) if mins.get(t + 2, {}).get(p, 0) >= 500 else np.nan,
                "box1": bpm(t + 1), "box2": bpm(t + 2), "rating1": float(rt.loc[(p, t + 1)].impact_total) if (p, t + 1) in rt.index else np.nan,
                "d_imp": float(r.impact_total) - prev if prev == prev else np.nan,
                "moved": int(team[t].get(p) != team[t + 1].get(p)),
                "team_net": tnet[t].get(team[t].get(p), np.nan),
                "pick": pick.get(nm, np.nan), "yp": t - dyear[nm] + 1 if nm in dyear else np.nan,       # the season number being FORECAST (t+1)
                "usage": float(b0.usagePercent) if b0 is not None else np.nan,
                "pos": str(b0.position) if b0 is not None else "",
                "three_rate": float(sq.loc[(p, t)].three_rate) if (p, t) in sq.index else np.nan,
                "height": float(ht.get(p, np.nan)),
            })
    P = pd.DataFrame(rows)
    P["age"] = unc.attach_attrs(P[["player"]].assign(season=P.t, minutes=P["min"])).age.values
    P = P.dropna(subset=["age"]).reset_index(drop=True)
    for y in ("rapm", "box"):
        for k in (1, 2):
            d = P.dropna(subset=[f"{y}{k}"]); b, a = np.polyfit(d.proj, d[f"{y}{k}"], 1)
            P[f"r_{y}{k}"] = (P[f"{y}{k}"] - (a + b * P.proj)) / (b if y == "rapm" else 1.0)     # RAPM -> rating points
            P.attrs[f"slope_{y}{k}"] = float(b)
    return P


def groups(P):
    young = P.age <= 23
    big = (P.height >= 82) | P.pos.str.contains("C")
    q = lambda c, lo, hi: (P[c] >= P[c].quantile(lo)) & (P[c] <= P[c].quantile(hi))
    return {
        "all": P.age > 0,
        "age <= 21": P.age <= 21, "age 22-23": P.age.between(21.01, 23), "age 24-26": P.age.between(23.01, 26),
        "age 27-29": P.age.between(26.01, 29), "age 30-32": P.age.between(29.01, 32), "age 33+": P.age > 32,
        "forecast for 2nd season": P.yp == 2, "forecast for 3rd season": P.yp == 3, "forecast for 4th season": P.yp == 4,
        "seasons 2-4, top-10 pick": (P.yp <= 4) & (P.pick <= 10), "seasons 2-4, pick 11-30": (P.yp <= 4) & P.pick.between(11, 30),
        "seasons 2-4, pick 31+ / young undrafted": (P.yp <= 4) & ~(P.pick <= 30) | (P.yp.isna() & young),
        "500-999 min": P["min"] < 1000, "1000-1999 min": P["min"].between(1000, 1999.99), "2000+ min": P["min"] >= 2000,
        "stayed": P.moved == 0, "changed teams": P.moved == 1,
        "changed teams, offense top third": (P.moved == 1) & (P.off >= P.off.quantile(2 / 3)),
        "stayed, offense top third": (P.moved == 0) & (P.off >= P.off.quantile(2 / 3)),
        "minutes down 40%+ in t (injury / lost role)": (P.min_prev >= 1200) & (P["min"] <= 0.6 * P.min_prev),
        "minutes up 40%+ in t": (P.min_prev >= 300) & (P["min"] >= 1.4 * P.min_prev) & (P["min"] >= 1000),
        "rating rose 1.5+ in t": P.d_imp >= 1.5, "rating fell 1.5+ in t": P.d_imp <= -1.5,
        "stars (rating top 10%)": P.rating >= P.rating.quantile(0.9), "below replacement (bottom 25%)": P.rating <= P.rating.quantile(0.25),
        "usage 25%+": P.usage >= 25, "usage under 15%": P.usage < 15,
        "bigs": big, "guards": P.pos.str.contains("G") & ~big, "high 3-point rate (top third)": P.three_rate >= P.three_rate.quantile(2 / 3),
        "non-shooters (bottom third 3P rate)": P.three_rate <= P.three_rate.quantile(1 / 3),
        "bottom-5 team": P.team_net <= P.groupby("t").team_net.transform(lambda x: x.quantile(5 / 30)),
        "top-5 team": P.team_net >= P.groupby("t").team_net.transform(lambda x: x.quantile(25 / 30)),
        "rating sd top third": P.sd >= P.sd.quantile(2 / 3), "rating sd bottom third": P.sd <= P.sd.quantile(1 / 3),
    }


def boot_idx(P):
    idx = {p: g.index.to_numpy() for p, g in P.groupby("PLAYER_ID")}; ids = np.array(list(idx))
    return [np.concatenate([idx[p] for p in RNG.choice(ids, len(ids))]) for _ in range(NB)]


def stats(P, m, BS):
    m = np.asarray(m, bool)
    V = {c: P[c].to_numpy() for c in ("r_rapm1", "r_rapm2", "r_box1", "r_box2")}
    zr = (V["r_rapm1"] - np.nanmean(V["r_rapm1"])) / np.nanstd(V["r_rapm1"]); zb = (V["r_box1"] - np.nanmean(V["r_box1"])) / np.nanstd(V["r_box1"])

    def calc(i):
        mm = m[i]
        a1, a2, b1, b2 = (V[c][i][mm] for c in ("r_rapm1", "r_rapm2", "r_box1", "r_box2"))
        o = {}
        ok = ~np.isnan(a1); o["n"] = int(ok.sum())
        o["mean_rapm"] = np.nanmean(a1); o["mean_box"] = np.nanmean(b1)
        o["sd_rapm"] = np.nanstd(a1); o["sd_box"] = np.nanstd(b1)
        k = ~np.isnan(a1) & ~np.isnan(a2)
        c = np.cov(a1[k], a2[k])[0, 1] if k.sum() > 20 else np.nan
        o["real_sd_rapm"] = np.sign(c) * np.sqrt(abs(c)) if c == c else np.nan
        o["real_share_rapm"] = c / np.var(a1[k]) if k.sum() > 20 else np.nan
        k = ~np.isnan(b1) & ~np.isnan(b2)
        c = np.cov(b1[k], b2[k])[0, 1] if k.sum() > 20 else np.nan
        o["real_sd_box"] = np.sign(c) * np.sqrt(abs(c)) if c == c else np.nan
        o["real_share_box"] = c / np.var(b1[k]) if k.sum() > 20 else np.nan
        zz = ~np.isnan(zr[i][mm]) & ~np.isnan(zb[i][mm])
        o["yardsticks_agree_r"] = np.corrcoef(zr[i][mm][zz], zb[i][mm][zz])[0, 1] if zz.sum() > 20 else np.nan
        return o
    pt = calc(np.arange(len(P)))
    bs = pd.DataFrame([calc(i) for i in BS])
    out = {"n": pt["n"], "n_two_season": int((m & ~np.isnan(V["r_rapm1"]) & ~np.isnan(V["r_rapm2"])).sum())}
    for k in pt:
        if k != "n":
            out[k] = [round(float(pt[k]), 3), round(float(bs[k].quantile(.05)), 3), round(float(bs[k].quantile(.95)), 3)]
    return out


def main():
    P = build()
    BS = boot_idx(P)
    G = groups(P)
    out = {"n": int(len(P)), "players": int(P.PLAYER_ID.nunique()), "seasons_t": [int(P.t.min()), int(P.t.max())],
           "slopes": P.attrs, "groups": {}}
    for name, m in G.items():
        if int(np.asarray(m).sum()) >= 40:
            out["groups"][name] = stats(P, m, BS)
    # does the stated rating sd rank the size of the deviation?
    from scipy.stats import spearmanr
    d = P.dropna(subset=["r_rapm1"])
    out["sd_tracks_abs_dev"] = {"rapm": round(float(spearmanr(d.sd, d.r_rapm1.abs())[0]), 3),
                                "box": round(float(spearmanr(P.dropna(subset=["r_box1"]).sd, P.dropna(subset=["r_box1"]).r_box1.abs())[0]), 3),
                                "age_vs_abs_dev_box": round(float(spearmanr(P.dropna(subset=["r_box1"]).age, P.dropna(subset=["r_box1"]).r_box1.abs())[0]), 3),
                                "minutes_vs_abs_dev_rapm": round(float(spearmanr(d["min"], d.r_rapm1.abs())[0]), 3)}
    (C / "talent_changers.json").write_text(json.dumps(out, indent=1))
    P.to_csv(C / "talent_changers_rows.csv", index=False)
    f = lambda v: f"{v[0]:+.2f} [{v[1]:+.2f},{v[2]:+.2f}]"
    print(f"n {out['n']} player-seasons, {out['players']} players; slopes {P.attrs}")
    print(f"{'group':44s} {'n':>5s} {'mean dev (rating pts)':>24s} {'mean dev (BPM)':>22s} {'total SD':>9s} {'real lasting SD':>22s} {'share real':>20s} {'2 yardsticks r':>20s}")
    for name, s in out["groups"].items():
        print(f"{name:44s} {s['n']:5d} {f(s['mean_rapm']):>24s} {f(s['mean_box']):>22s} {s['sd_rapm'][0]:9.2f} {f(s['real_sd_rapm']):>22s} {f(s['real_share_rapm']):>20s} {f(s['yardsticks_agree_r']):>20s}")
    print(out["sd_tracks_abs_dev"])


if __name__ == "__main__":
    main()
