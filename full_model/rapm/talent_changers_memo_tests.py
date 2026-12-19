"""Tests the outside-research memo (docs/research/2026-12-19-who-changes-talent.md) put first:
 H3 a variance model ranks the size of the miss where our rating sd does not (walk-forward);
 H1/H2 lasting spread by age and by career minutes within age;
 H4 young players whose FT% and 3-point rate both rose beat the forecast;
 H6 second-half form is under-weighted for the young;
 H11 players coming back from a lost season.
Description only. Run: python talent_changers_memo_tests.py -> cache/talent_changers_memo_tests.json
"""
import json
import numpy as np, pandas as pd
from scipy.stats import spearmanr
from sklearn.linear_model import Ridge
from forecast import player_impacts as pi
import talent_changers as tc
C = pi.CACHE; RNG = np.random.default_rng(20261221)
P = pd.read_csv(C / "talent_changers_rows.csv"); P["pos"] = P.pos.fillna("")
data = pi.BookerData(seasons=range(2015, 2027))
cum = {}
tot = {}
for s in sorted(data.PLAYERS):
    for p, m in data.PLAYERS[s].groupby("PLAYER_ID").MINUTES.sum().items():
        tot[p] = tot.get(p, 0.0) + m; cum[(int(p), s)] = tot[p]
P["career_min"] = [cum.get((p, t), np.nan) for p, t in zip(P.PLAYER_ID, P.t)]
sk = pd.read_csv(C / "pbp_skills.csv").set_index(["PLAYER_ID", "season"]); sq = pd.read_csv(C / "shot_quality.csv").set_index(["PLAYER_ID", "season"])
h2 = pd.read_csv(C / "h2_rapm.csv").set_index(["PLAYER_ID", "season"]).h2_impact.to_dict()
g = lambda tab, col, p, t: float(tab.loc[(p, t)][col]) if (p, t) in tab.index else np.nan
P["d_ft"] = [g(sk, "ft_pct", p, t) - g(sk, "ft_pct", p, t - 1) for p, t in zip(P.PLAYER_ID, P.t)]
P["d_3r"] = [g(sq, "three_rate", p, t) - g(sq, "three_rate", p, t - 1) for p, t in zip(P.PLAYER_ID, P.t)]
P["form"] = [h2.get((p, t), np.nan) - r for p, t, r in zip(P.PLAYER_ID, P.t, P.rating)]
idx = {p: gg.index.to_numpy() for p, gg in P.groupby("PLAYER_ID")}; ids = np.array(list(idx))
BS = [np.concatenate([idx[p] for p in RNG.choice(ids, len(ids))]) for _ in range(1000)]
out = {}
# ---- H1 / H2 lasting spread
G = {"age <= 22": P.age <= 22, "age 27-31": P.age.between(26.01, 31),
     "age 23-28, career < 3,000 min": P.age.between(22.01, 28) & (P.career_min < 3000), "age 23-28, career 3,000-7,999 min": P.age.between(22.01, 28) & P.career_min.between(3000, 7999),
     "age 23-28, career 8,000+ min": P.age.between(22.01, 28) & (P.career_min >= 8000)}
out["lasting_spread"] = {k: tc.stats(P, m, BS) for k, m in G.items()}
def ratio(a, b):
    V1, V2 = P.r_rapm1.to_numpy(), P.r_rapm2.to_numpy(); ma, mb = np.asarray(G[a]), np.asarray(G[b])
    def cv(i, m):
        x, y = V1[i][m[i]], V2[i][m[i]]; k = ~np.isnan(x) & ~np.isnan(y); return np.cov(x[k], y[k])[0, 1]
    r = [np.sqrt(max(cv(i, ma), 1e-9) / max(cv(i, mb), 1e-9)) for i in BS]; i0 = np.arange(len(P))
    return [round(float(np.sqrt(max(cv(i0, ma), 1e-9) / max(cv(i0, mb), 1e-9))), 2), round(float(np.percentile(r, 5)), 2), round(float(np.percentile(r, 95)), 2)]
out["H1_ratio_young_vs_27_31"] = ratio("age <= 22", "age 27-31")
out["H2_ratio_low_vs_high_career"] = ratio("age 23-28, career < 3,000 min", "age 23-28, career 8,000+ min")
# ---- direction tests (two yardsticks: RAPM rating points; box needs the change version)
box = pi.load_box(); box["nm"] = box.playerName.map(pi.norm_name)
bx = box.sort_values("minutesPlayed").drop_duplicates(["nm", "season"], keep="last").set_index(["nm", "season"]).box.to_dict()
P["box0"] = [bx.get((pi.norm_name(n), t), np.nan) for n, t in zip(P.player, P.t)]
d = P.dropna(subset=["box1", "box0"]); b = np.linalg.lstsq(np.column_stack([np.ones(len(d)), d.proj, d.box0]), d.box1, rcond=None)[0]
P["r_boxchg"] = P.box1 - (b[0] + b[1] * P.proj + b[2] * P.box0)
def mean_ci(m, col):
    m = np.asarray(m, bool) & P[col].notna().to_numpy(); v = P[col].to_numpy()
    if m.sum() < 25: return [None, None, None, int(m.sum())]
    bs = [np.nanmean(v[i][m[i]]) for i in BS]
    return [round(float(v[m].mean()), 2), round(float(np.percentile(bs, 5)), 2), round(float(np.percentile(bs, 95)), 2), int(m.sum())]
D = {"H4: age <= 25, FT% up 4+ pts and 3-point rate up 5+ pts": (P.age <= 25) & (P.d_ft >= .04) & (P.d_3r >= .05),
     "H4 comparison: age <= 25, neither": (P.age <= 25) & ~((P.d_ft >= .04) & (P.d_3r >= .05)) & P.d_ft.notna(),
     "age <= 25, FT% up 4+ pts": (P.age <= 25) & (P.d_ft >= .04), "age <= 25, 3-point rate up 5+ pts": (P.age <= 25) & (P.d_3r >= .05),
     "H11: back from a lost season (under 800 min after 1,500+)": (P.min_prev >= 1500) & (P["min"] < 800)}
out["direction"] = {k: {"rapm": mean_ci(m, "r_rapm1"), "bpm_change": mean_ci(m, "r_boxchg")} for k, m in D.items()}
# ---- H6 second-half form by age: slope of the deviation on form
def slope_ci(m):
    m = np.asarray(m, bool) & P.form.notna().to_numpy() & P.r_rapm1.notna().to_numpy(); x, y = P.form.to_numpy(), P.r_rapm1.to_numpy()
    bs = [np.polyfit(x[i][m[i]], y[i][m[i]], 1)[0] for i in BS]
    return [round(float(np.polyfit(x[m], y[m], 1)[0]), 3), round(float(np.percentile(bs, 5)), 3), round(float(np.percentile(bs, 95)), 3), int(m.sum())]
out["H6_deviation_per_point_of_second_half_form"] = {"age <= 23": slope_ci(P.age <= 23), "age 24-26": slope_ci(P.age.between(23.01, 26)), "age 27+": slope_ci(P.age > 26)}
# ---- H3 variance model, walk-forward
P["moved_f"] = P.moved.astype(float); P["layoff"] = ((P.min_prev >= 1200) & (P["min"] <= .6 * P.min_prev)).astype(float)
F = ["age", "career_min", "moved_f", "min", "layoff", "usage", "rating"]
Q = P.dropna(subset=F + ["r_rapm1"]).copy(); Q["lc"] = np.log(Q.career_min.clip(lower=200)); Q["a2"] = (Q.age - 27) ** 2; Q["absr"] = Q.rating.abs()
FX = ["age", "a2", "lc", "moved_f", "min", "layoff", "usage", "absr"]
pred = pd.Series(np.nan, index=Q.index)
for t in range(2022, 2026):
    tr, te = Q[Q.t < t], Q[Q.t == t]
    mu, sd = tr[FX].mean(), tr[FX].std() + 1e-9
    y = 0.5 * (tr.r_rapm1.abs() / tr.r_rapm1.abs().mean() + tr.r_boxchg.abs().fillna(tr.r_boxchg.abs().mean()) / tr.r_boxchg.abs().mean())
    pred[te.index] = Ridge(alpha=30).fit((tr[FX] - mu) / sd, y).predict((te[FX] - mu) / sd)
E = Q[pred.notna()].assign(pred=pred.dropna())
def rc(x, y):
    k = x.notna() & y.notna(); x, y = x[k].to_numpy(), y[k].to_numpy()
    r = [spearmanr(x[i], y[i])[0] for i in (RNG.integers(0, len(x), len(x)) for _ in range(1000))]
    return [round(float(spearmanr(x, y)[0]), 3), round(float(np.percentile(r, 5)), 3), round(float(np.percentile(r, 95)), 3)]
E["lasting"] = np.sign(E.r_rapm1 * E.r_rapm2) * np.sqrt((E.r_rapm1 * E.r_rapm2).abs())        # same-sign two-season miss
out["H3_variance_model_2022_2025"] = {"n": int(len(E)), "model_vs_abs_miss_rapm": rc(E.pred, E.r_rapm1.abs()), "model_vs_abs_miss_bpm_change": rc(E.pred, E.r_boxchg.abs()),
    "our_sd_vs_abs_miss_rapm": rc(E.sd, E.r_rapm1.abs()), "our_sd_vs_abs_miss_bpm_change": rc(E.sd, E.r_boxchg.abs()),
    "model_vs_two_season_product": rc(E.pred, (E.r_rapm1 * E.r_rapm2)), "our_sd_vs_two_season_product": rc(E.sd, (E.r_rapm1 * E.r_rapm2))}
(C / "talent_changers_memo_tests.json").write_text(json.dumps(out, indent=1))
f = lambda v: "n/a" if v[0] is None else f"{v[0]:+.2f} [{v[1]:+.2f},{v[2]:+.2f}]" + (f" n{v[3]}" if len(v) > 3 else "")
for k, s in out["lasting_spread"].items(): print(f"{k:36s} n {s['n']:4d} lasting SD {f(s['real_sd_rapm'])}  share {f(s['real_share_rapm'])}")
print("H1 ratio", out["H1_ratio_young_vs_27_31"], "| H2 ratio", out["H2_ratio_low_vs_high_career"])
for k, v in out["direction"].items(): print(f"{k:58s} RAPM {f(v['rapm'])} | BPM change {f(v['bpm_change'])}")
print("H6", out["H6_deviation_per_point_of_second_half_form"]); print("H3", json.dumps(out["H3_variance_model_2022_2025"]))
