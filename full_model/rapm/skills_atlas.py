"""
Skills atlas: the same six questions for every player skill we can measure, 2015-2026.
Priors (written first): docs/research/2026-12-20-skills-and-styles-priors.md. Description only.

  1 stabilization   minutes (and attempts) until half of what you see is real (odd/even games)
  2 persistence     year-to-year correlation
  3 aging           mean change by age, and the cumulative curve
  4 portability     movers vs stayers: how much of the skill carries, and the mean change
  5 value           rating points (pure RAPM, no box prior) per SD with the other skills held fixed
  6 jumps           next season = a + b_old*two seasons ago + b_new*last season: weight on the new level

Run: python skills_atlas.py -> dashboard/data/research_skills.js, docs/research/skills_atlas.json
"""
import json, subprocess
import numpy as np, pandas as pd
from sklearn.linear_model import Ridge
from forecast import player_impacts as pi, booker_projection as bp

C = pi.CACHE; RNG = np.random.default_rng(20261220); NB = 1000
MPP = 48.0 / 99.0            # minutes per on-court possession
QUAL = 2000                  # on-court possessions (about 970 minutes) to qualify a season
# skill: (label, plain, numerator, denominator, scale, side, unit, attempts-denominator label or None)
TRUE_SHOT = "fga + 0.44*fta"
SK = {
 "pts100":   ("Scoring volume", "Points per 100 possessions on the floor.", "pts", "poss", 100, "offense", "per 100", None),
 "usg":      ("Usage", "Share of his team's possessions he ends with a shot, free throws or a turnover.", "fga + 0.44*fta + tov", "poss", 100, "offense", "per 100", None),
 "ts":       ("Scoring efficiency", "Points per shooting possession (true shooting).", "pts", "2*(fga + 0.44*fta)", 100, "offense", "%", "shooting possessions"),
 "fg3a_rate":("3-point attempt rate", "Share of his shots that are threes.", "fg3a", "fga", 100, "offense", "% of shots", "shots"),
 "fg3_pct":  ("3-point accuracy", "Share of his threes that go in.", "fg3m", "fg3a", 100, "offense", "%", "3-point attempts"),
 "fta_rate": ("Free-throw rate", "Free throws attempted per shot attempted.", "fta", "fga", 100, "offense", "per 100 shots", "shots"),
 "ft_pct":   ("Free-throw accuracy", "Share of his free throws that go in.", "ftm", "fta", 100, "offense", "%", "free throws"),
 "ast100":   ("Assists", "Assists per 100 possessions on the floor.", "ast", "poss", 100, "offense", "per 100", None),
 "tov_pct":  ("Turnover rate", "Turnovers per 100 of the possessions he ends.", "tov", "fga + 0.44*fta + tov", 100, "offense", "%", "possessions ended"),
 "oreb100":  ("Offensive rebounds", "Offensive rebounds per 100 possessions on the floor.", "oreb", "poss", 100, "offense", "per 100", None),
 "dreb100":  ("Defensive rebounds", "Defensive rebounds per 100 possessions on the floor.", "dreb", "poss", 100, "defense", "per 100", None),
 "stl100":   ("Steals", "Steals per 100 possessions on the floor.", "stl", "poss", 100, "defense", "per 100", None),
 "blk100":   ("Blocks", "Blocks per 100 possessions on the floor.", "blk", "poss", 100, "defense", "per 100", None),
 "pf100":    ("Fouls", "Personal fouls per 100 possessions on the floor.", "pf", "poss", 100, "defense", "per 100", None),
}
# season-level skills from the shot charts (no game split available here)
SHOT = {"rim_rate": ("Rim rate", "Share of his shots taken at the rim.", "offense", "share"),
        "self_create": ("Self-created shots", "Share of his shots that are pull-ups, step-backs or fadeaways.", "offense", "share"),
        "pts_oe100": ("Shot-making", "Points per 100 shots above what the location and type of his shots usually yield (raw, one season).", "offense", "pts per 100 shots"),
        "raw_rim": ("Rim finishing", "Share of his shots at the rim that go in.", "offense", "share")}
ALL = list(SK) + list(SHOT)
AT_MIN = {"pts_oe100": 300, "raw_rim": 100, "rim_rate": 300, "self_create": 300, "fg3_pct": 100, "ft_pct": 60, "fg3a_rate": 200, "fta_rate": 200, "ts": 200, "tov_pct": 200}     # season attempts to qualify


# Priors P1-P7 (docs/research/2026-12-20-skills-and-styles-priors.md), scored by hand against the output.
PRIORS = [
 ["P1", 85, "Volume and role numbers show within 300 minutes; shooting percentages take over 1,000; 3-point accuracy is slowest.",
  "mostly holds", "Usage 26 minutes, 3-point attempt rate 15, assists 34, rebounds about 50; 3-point accuracy 2,155 (slowest). Scoring efficiency needs 626, under the 1,000 I expected."],
 ["P2", 80, "Year-to-year correlation above .80 for attempt rates and rebounding, below .50 for 3-point accuracy; turnover rate under .65.",
  "holds, except turnovers", "3-point attempt rate .93, rebounds .92 to .94, free-throw rate .85; 3-point accuracy .43. Turnover rate is .79, steadier than I expected."],
 ["P3", 75, "Blocks, offensive rebounds and free-throw rate peak by 24; 3-point attempt rate and free-throw accuracy rise into the 30s; steals decline from the early 20s.",
  "partly holds", "Blocks are highest at 19 and offensive rebounds at 21; steals peak at 24; 3-point attempt rate never stops rising. Free-throw rate peaks at 28, not 24, and free-throw accuracy is flat after 26."],
 ["P4", 65, "After a team change, usage, assists and shot creation carry over less than for stayers; rebounds, blocks, steals and free-throw accuracy carry the same.",
  "mostly holds", "Carry-over for movers vs stayers: usage .78 vs .91, assists .87 vs .94, scoring volume .78 vs .90. Self-created shot share is the same (.90 vs .91). Blocks, steals, free-throw accuracy and offensive rebounds carry the same; defensive rebounds do not (.88 vs .96)."],
 ["P5", 60, "With the others held fixed, efficiency and creation are worth the most on offense, steals and blocks on defense; raw scoring volume is worth less than efficiency.",
  "partly holds", "Per SD: assists +0.67, scoring volume +0.67 (with usage fixed at -0.51 this is efficiency at volume), 3-point attempt rate +0.51, steals +0.45. On defense: blocks +0.33, defensive rebounds +0.30, steals +0.26. 3-point accuracy by itself is worth about 0 in one season, because one season of it is mostly noise."],
 ["P6", 70, "At least 60% of a one-season jump in an attempt rate is kept a year later; under 35% for shooting percentages.",
  "holds", "Share of a jump kept, given where he was before: 3-point attempt rate .82, usage .79, free-throw rate .63; 3-point accuracy .32. Free-throw accuracy (.47) and scoring efficiency (.45) sit between."],
 ["P7", 55, "Jumps are kept better by players 24 and under than by players 28 and over, in most skills.",
  "holds in direction", "The new season gets more weight for the young in 16 of 18 skills; the interval excludes zero in 4 (scoring volume, usage, free-throw accuracy, assists)."],
]


def ev(expr, d):
    return eval(expr, {}, {c: d[c] for c in ("pts", "fga", "fg3a", "fg3m", "fta", "ftm", "ast", "oreb", "dreb", "stl", "blk", "tov", "pf", "poss")})


def build():
    g = pd.read_parquet(C / "box_games.parquet"); g = g[g.season.between(2015, 2026)].sort_values(["season", "PLAYER_ID", "GAME_ID"])
    g["half"] = g.groupby(["season", "PLAYER_ID"]).cumcount() % 2
    cols = ["pts", "fga", "fg3a", "fg3m", "fta", "ftm", "ast", "oreb", "dreb", "stl", "blk", "tov", "pf", "poss"]
    S = g.groupby(["season", "PLAYER_ID"])[cols].sum().reset_index()
    H = g.groupby(["season", "PLAYER_ID", "half"])[cols].sum().reset_index()
    for k, v in SK.items():
        S[k] = v[4] * ev(v[2], S) / ev(v[3], S).replace(0, np.nan); S["den_" + k] = ev(v[3], S)
        H[k] = v[4] * ev(v[2], H) / ev(v[3], H).replace(0, np.nan); H["den_" + k] = ev(v[3], H)
    sq = pd.read_csv(C / "shot_quality.csv")[["PLAYER_ID", "season", "player", "shots", "n_rim"] + list(SHOT)]
    for k in SHOT: sq["den_" + k] = sq.n_rim if k == "raw_rim" else sq.shots
    S = S.merge(sq, on=["PLAYER_ID", "season"], how="left")
    nm = pd.concat([pd.read_csv(C / f"players_{s}.csv")[["PLAYER_ID", "NAME"]].assign(season=s) for s in range(2015, 2027)]).drop_duplicates(["PLAYER_ID", "season"])
    S = S.merge(nm, on=["PLAYER_ID", "season"], how="left"); S["player"] = S.player.fillna(S.NAME)
    b = pi.load_box(); b["nm"] = b.playerName.map(pi.norm_name)
    b = b.sort_values("minutesPlayed").drop_duplicates(["nm", "season"], keep="last")[["nm", "season", "age", "position"]]
    S["nm"] = S.player.map(lambda x: pi.norm_name(x) if isinstance(x, str) else None)
    S = S.merge(b, on=["nm", "season"], how="left")
    od = pd.read_csv(C / "od_rapm.csv")[["PLAYER_ID", "season", "o_rapm", "d_rapm"]]
    S = S.merge(od, on=["PLAYER_ID", "season"], how="left"); S["rapm"] = S.o_rapm + S.d_rapm
    S["moved"] = np.nan
    m = S.season.between(2018, 2025); S.loc[m, "moved"] = bp._moved_off(S.loc[m, ["PLAYER_ID", "season"]]).values
    S["q"] = S.poss >= QUAL
    for k in ALL:                                       # a skill qualifies a season only with enough attempts
        ok = S.q & S[k].notna()
        if k in AT_MIN: ok &= S["den_" + k] >= AT_MIN[k]
        S["ok_" + k] = ok
        mu = S[ok].groupby("season")[k].mean(); sd = S[ok].groupby("season")[k].std()
        S["z_" + k] = (S[k] - S.season.map(mu)) / S.season.map(sd)
    return S, H


def boot(n_ids, ids):
    return [RNG.choice(n_ids, len(n_ids)) for _ in range(NB)]


def cluster_idx(d):
    idx = {p: g.index.to_numpy() for p, g in d.groupby("PLAYER_ID")}; ids = np.array(list(idx))
    return [np.concatenate([idx[p] for p in RNG.choice(ids, len(ids))]) for _ in range(NB)]


def q90(v):
    return [round(float(np.nanpercentile(v, 5)), 3), round(float(np.nanpercentile(v, 95)), 3)]


def pairs(S, k, lag=1):
    a = S.loc[S["ok_" + k], ["PLAYER_ID", "season", "age", "moved", "z_" + k, k]].rename(columns={"z_" + k: "z0", k: "v0"})
    b = S.loc[S["ok_" + k], ["PLAYER_ID", "season", "z_" + k, k]].rename(columns={"z_" + k: "z1", k: "v1"}); b["season"] -= lag
    return a.merge(b, on=["PLAYER_ID", "season"]).reset_index(drop=True)


def stabilization(S, H, k):
    if k not in SK: return None
    h = H.pivot(index=["season", "PLAYER_ID"], columns="half", values=[k, "den_" + k, "poss"]).dropna()
    h.columns = [f"{a}{b}" for a, b in h.columns]; h = h.reset_index().merge(S[["season", "PLAYER_ID", "ok_" + k]], on=["season", "PLAYER_ID"])
    h = h[h["ok_" + k]].reset_index(drop=True)
    for c in (k + "0", k + "1"): h[c] = h[c] - h.groupby("season")[c].transform("mean")
    def est(d):
        r = np.corrcoef(d[k + "0"], d[k + "1"])[0, 1]; r = max(r, 1e-3)
        n_poss = (d.poss0.mean() + d.poss1.mean()) / 2; n_att = (d["den_" + k + "0"].mean() + d["den_" + k + "1"].mean()) / 2
        return r, n_poss * (1 - r) / r * MPP, n_att * (1 - r) / r
    r, kmin, katt = est(h); bs = np.array([est(h.iloc[i]) for i in cluster_idx(h)])
    full = 2 * r / (1 + r)                              # Spearman-Brown: reliability of the full season
    out = {"n": int(len(h)), "split_half_r": round(float(r), 3), "split_half_r_ci": q90(bs[:, 0]), "season_reliability": round(float(full), 3),
           "half_signal_minutes": round(float(kmin)), "half_signal_minutes_ci": [round(float(np.percentile(bs[:, 1], 5))), round(float(np.percentile(bs[:, 1], 95)))]}
    if SK[k][7]:
        out.update(half_signal_attempts=round(float(katt)), half_signal_attempts_ci=[round(float(np.percentile(bs[:, 2], 5))), round(float(np.percentile(bs[:, 2], 95)))], attempts_label=SK[k][7])
    # the curve: share of the number that is real after m minutes
    out["curve"] = [[m, round(float(m / (m + kmin)), 3)] for m in (100, 250, 500, 1000, 1500, 2000, 2500, 3000)]
    return out


def persistence(P):
    r = np.corrcoef(P.z0, P.z1)[0, 1]; bs = [np.corrcoef(P.z0.to_numpy()[i], P.z1.to_numpy()[i])[0, 1] for i in cluster_idx(P)]
    return {"n": int(len(P)), "r": round(float(r), 3), "ci": q90(bs)}


def aging(P):
    P = P.dropna(subset=["age"]).reset_index(drop=True); P["a"] = P.age.round().clip(19, 37).astype(int); P["d"] = P.z1 - P.z0
    B = cluster_idx(P); ages = list(range(19, 38)); rows = []
    d, a = P.d.to_numpy(), P.a.to_numpy()
    def curve(i):
        return np.array([d[i][a[i] == x].mean() if (a[i] == x).sum() >= 5 else np.nan for x in ages])
    base = curve(np.arange(len(P))); bs = np.array([curve(i) for i in B])
    # smooth the yearly change over a 3-age window before cumulating
    sm = lambda v: np.array([np.nanmean(v[max(0, j - 1): j + 2]) for j in range(len(v))])
    cum = lambda v: np.concatenate([[0.0], np.cumsum(np.nan_to_num(sm(v)))])
    c0 = cum(base); cb = np.array([cum(v) for v in bs]); pk = int(np.argmax(c0))
    c0n = c0 - c0[pk]; cbn = cb - cb[:, [pk]]
    for j, x in enumerate(ages):
        rows.append({"age": x, "n": int((a == x).sum()), "change": None if np.isnan(base[j]) else round(float(base[j]), 3), "change_ci": q90(bs[:, j])})
    lvl = [{"age": 19 + j, "level": round(float(c0n[j]), 3), "ci": q90(cbn[:, j])} for j in range(len(c0n))]
    peak_bs = 19 + np.argmax(cb, axis=1)
    return {"n": int(len(P)), "by_age": rows, "curve": lvl, "peak_age": 19 + pk, "peak_age_ci": [int(np.percentile(peak_bs, 5)), int(np.percentile(peak_bs, 95))],
            "change_19_to_25": round(float(c0[6] - c0[0]), 3), "change_27_to_33": round(float(c0[14] - c0[8]), 3)}


def portability(P):
    P = P.dropna(subset=["moved"]).reset_index(drop=True)
    z0, z1, mv = P.z0.to_numpy(), P.z1.to_numpy(), P.moved.to_numpy() == 1
    def est(i):
        a, b, m = z0[i], z1[i], mv[i]
        sm, ss = np.polyfit(a[m], b[m], 1)[0], np.polyfit(a[~m], b[~m], 1)[0]
        return sm, ss, sm - ss, (b[m] - a[m]).mean() - (b[~m] - a[~m]).mean(), np.abs(b[m] - a[m]).mean() / np.abs(b[~m] - a[~m]).mean()
    e = est(np.arange(len(P))); bs = np.array([est(i) for i in cluster_idx(P)])
    f = lambda j: {"v": round(float(e[j]), 3), "ci": q90(bs[:, j])}
    return {"n_movers": int(mv.sum()), "n_stayers": int((~mv).sum()), "carry_movers": f(0), "carry_stayers": f(1), "carry_diff": f(2), "mean_change_diff_sd": f(3), "volatility_ratio": f(4)}


def jumps(S, k):
    a = pairs(S, k); b = S.loc[S["ok_" + k], ["PLAYER_ID", "season", "z_" + k]].rename(columns={"z_" + k: "z2"}); b["season"] -= 2
    T = a.merge(b, on=["PLAYER_ID", "season"]).dropna(subset=["age"]).reset_index(drop=True)   # z0 = two seasons ago, z1 = last season, z2 = next
    X = T[["z0", "z1", "z2", "age"]].to_numpy()
    def est(i, m=None):
        d = X[i] if m is None else X[i][m[i]]
        c = np.linalg.lstsq(np.column_stack([np.ones(len(d)), d[:, 0], d[:, 1]]), d[:, 2], rcond=None)[0]
        return c[2] / (c[1] + c[2]), c[1], c[2]
    B = cluster_idx(T); i0 = np.arange(len(T)); out = {"n": int(len(T))}
    for lab, m in (("all", None), ("young", (T.age + 1 <= 24).to_numpy()), ("old", (T.age + 1 >= 28).to_numpy())):
        e = est(i0, m); bs = np.array([est(i, m) for i in B])
        out[lab] = {"n": int(len(T) if m is None else m.sum()), "weight_new": round(float(e[0]), 3), "ci": q90(bs[:, 0]), "b_old": round(float(e[1]), 3), "b_new": round(float(e[2]), 3)}
    ym, om = (T.age + 1 <= 24).to_numpy(), (T.age + 1 >= 28).to_numpy()
    d = np.array([est(i, ym)[0] - est(i, om)[0] for i in B]); out["young_minus_old"] = {"v": round(out["young"]["weight_new"] - out["old"]["weight_new"], 3), "ci": q90(d)}
    return out


def value(S):
    Z = ["z_" + k for k in ALL]
    d = S[S.q & S.rapm.notna()].copy(); d[Z] = d[Z].fillna(0.0).clip(-3, 3); d = d.reset_index(drop=True)
    X = d[Z].to_numpy(); out = {"n": int(len(d)), "alpha": 50.0, "outcome": "pure RAPM (no box-score prior), same season"}
    B = cluster_idx(d)
    for y in ("rapm", "o_rapm", "d_rapm"):
        t = d[y].to_numpy(); c = Ridge(alpha=50.0).fit(X, t).coef_; bs = np.array([Ridge(alpha=50.0).fit(X[i], t[i]).coef_ for i in B[:400]])
        uni = [float(np.polyfit(X[:, j], t, 1)[0]) for j in range(len(ALL))]
        out[y] = {k: {"joint": round(float(c[j]), 3), "ci": q90(bs[:, j]), "alone": round(uni[j], 3)} for j, k in enumerate(ALL)}
    return out


def main():
    S, H = build(); res = {}
    for k in ALL:
        P = pairs(S, k)
        res[k] = {"stabilization": stabilization(S, H, k), "persistence": persistence(P), "aging": aging(P), "portability": portability(P), "jumps": jumps(S, k)}
        s = res[k]; st = s["stabilization"]
        print(f"{k:11s} half-signal {'n/a' if not st else st['half_signal_minutes']:>5} min  y2y {s['persistence']['r']:.2f}  peak {s['aging']['peak_age']}  carry mover {s['portability']['carry_movers']['v']:.2f} stayer {s['portability']['carry_stayers']['v']:.2f}  new-weight {s['jumps']['all']['weight_new']:.2f} (young {s['jumps']['young']['weight_new']:.2f} old {s['jumps']['old']['weight_new']:.2f})", flush=True)
    val = value(S)
    meta = {k: {"label": v[0], "plain": v[1], "side": v[5], "unit": v[6]} for k, v in SK.items()}
    meta.update({k: {"label": v[0], "plain": v[1], "side": v[2], "unit": v[3]} for k, v in SHOT.items()})
    lg = {k: {int(s): [round(float(g[k].mean()), 3), round(float(g[k].std()), 3)] for s, g in S[S["ok_" + k]].groupby("season")} for k in ALL}
    P = S[S.q].copy()
    players = {}
    for pid, g in P.groupby("PLAYER_ID"):
        g = g.sort_values("season")
        players[int(pid)] = {"name": g.player.iloc[-1], "pos": (g.position.dropna().iloc[-1] if g.position.notna().any() else ""),
                             "rows": [[int(r.season), None if pd.isna(r.age) else int(round(r.age)), int(round(r.poss * MPP))] +
                                      [None if (pd.isna(getattr(r, "z_" + k)) or not getattr(r, "ok_" + k)) else int(round(100 * float(np.clip(getattr(r, "z_" + k), -4, 4)))) for k in ALL] for r in g.itertuples()]}
    out = {"meta": {"generated_utc": subprocess.check_output(["date", "-u", "+%Y-%m-%dT%H:%MZ"]).decode().strip(), "seasons": [2015, 2026],
                    "qualify": f"{QUAL} on-court possessions (about {round(QUAL * MPP)} minutes) in a season, plus enough attempts for rate skills", "player_seasons": int(S.q.sum()),
                    "players": int(P.PLAYER_ID.nunique()), "intervals": "90%, players resampled", "note": "All values are centered within season, so league-wide trends do not count as persistence or aging."},
           "order": ALL, "skills": meta, "results": res, "value": val, "league": lg, "priors": [{"id": p[0], "prior": p[1], "statement": p[2], "verdict": p[3], "evidence": p[4]} for p in PRIORS], "players": players, "player_cols": ["season", "age", "minutes"] + ALL}
    js = json.dumps(out, separators=(",", ":"))
    open("dashboard/data/research_skills.js", "w").write("window.BOOKER_RESEARCH_SKILLS = " + js + ";\n")
    slim = dict(out); slim.pop("players"); open("docs/research/skills_atlas.json", "w").write(json.dumps(slim, indent=1))
    print("wrote", round(len(js) / 1e6, 2), "MB;", out["meta"])
    print("value (pure RAPM per SD, joint):", {k: val["rapm"][k]["joint"] for k in ALL})


if __name__ == "__main__":
    main()
