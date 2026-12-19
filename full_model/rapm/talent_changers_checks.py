"""Checks on talent_changers.py before reading its directions:
 1. survivor rates by group (a group that loses more players before t+1 shows a positive mean among
    the ones who stay);
 2. the box yardstick as a CHANGE (BPM t+1 given the forecast AND BPM t), so a metric that simply
    likes bigs or usage does not read as a deviation;
 3. team-changers defined from what is known before the season (projected team != last team);
 4. forward read on 2026-27 to date (untouched by the analysis): pure RAPM on 2026-27 stints so far,
    deviation from the 2027 forecast, by the groups that mattered.
Run: python talent_changers_checks.py -> cache/talent_changers_checks.json
"""
import json
import numpy as np, pandas as pd
from sklearn.linear_model import Ridge
from forecast import arbiters as ar, minutes_share as ms, player_impacts as pi, uncertainty as unc
import talent_changers as tc
C = pi.CACHE; RNG = np.random.default_rng(20261219)
P = pd.read_csv(C / "talent_changers_rows.csv"); P["pos"] = P.pos.fillna("")
data = pi.BookerData(seasons=range(2017, 2028))
out = {}
# ---- 1. survivors: everyone with a forecast and 500+ min in t, whether or not they played in t+1
rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv"); proj = pd.read_csv(C / "booker_proj.csv")
mins = {s: data.PLAYERS[s].groupby("PLAYER_ID").MINUTES.sum().to_dict() for s in data.PLAYERS}
A = []
for t in range(2019, 2026):
    g = rat[(rat.season == t) & (rat.minutes >= 500)]
    pj = set(proj[proj.proj_for_season == t + 1].PLAYER_ID)
    for p, v, nm in zip(g.PLAYER_ID, g.impact_total, g.player):
        if p in pj:
            A.append({"PLAYER_ID": p, "t": t, "player": nm, "rating": v, "min": mins[t].get(p, 0), "min_prev": mins.get(t - 1, {}).get(p, 0),
                      "surv": int(mins[t + 1].get(p, 0) >= 500)})
A = pd.DataFrame(A); A["age"] = unc.attach_attrs(A[["player"]].assign(season=A.t, minutes=A["min"])).age.values
prev = rat.set_index(["PLAYER_ID", "season"]).impact_total.to_dict()
A["d_imp"] = [v - prev.get((p, t - 1), np.nan) for p, t, v in zip(A.PLAYER_ID, A.t, A.rating)]
sv = lambda m: [round(float(A.surv[m].mean()), 3), int(m.sum())]
out["survival_500min_next"] = {"all": sv(A.age > 0), "age <= 21": sv(A.age <= 21), "age 22-23": sv(A.age.between(21.01, 23)), "age 27-29": sv(A.age.between(26.01, 29)),
    "age 30-32": sv(A.age.between(29.01, 32)), "age 33+": sv(A.age > 32), "500-999 min": sv(A["min"] < 1000), "2000+ min": sv(A["min"] >= 2000),
    "rating rose 1.5+": sv(A.d_imp >= 1.5), "rating fell 1.5+": sv(A.d_imp <= -1.5), "stars (top 10%)": sv(A.rating >= A.rating.quantile(.9)),
    "bottom 25%": sv(A.rating <= A.rating.quantile(.25)), "minutes down 40%+": sv((A.min_prev >= 1200) & (A["min"] <= .6 * A.min_prev))}
# ---- 2. box yardstick as change; 3. preseason-known mover flag
box = pi.load_box(); box["nm"] = box.playerName.map(pi.norm_name)
bx = box.sort_values("minutesPlayed").drop_duplicates(["nm", "season"], keep="last").set_index(["nm", "season"]).box.to_dict()
P["box0"] = [bx.get((pi.norm_name(n), t), np.nan) for n, t in zip(P.player, P.t)]
d = P.dropna(subset=["box1", "box0"]); X = np.column_stack([np.ones(len(d)), d.proj, d.box0]); b = np.linalg.lstsq(X, d.box1, rcond=None)[0]
P["r_boxchg"] = P.box1 - (b[0] + b[1] * P.proj + b[2] * P.box0)
pm = {}
for s in range(2020, 2027):
    pr = ms.load(s); ab = dict(zip(data.TEAMS[s - 1].TEAM_ID, data.TEAMS[s - 1].ABBR)); pp = data.PLAYERS[s - 1].sort_values("MINUTES")
    last = {int(p): ab.get(t) for p, t in zip(pp.PLAYER_ID, pp.TEAM_ID)}
    for p, t in zip(pr.PLAYER_ID.astype(int), pr.team): pm[(p, s - 1)] = int(last.get(p) is not None and last.get(p) != t)
P["moved_pre"] = [pm.get((p, t), np.nan) for p, t in zip(P.PLAYER_ID, P.t)]
idx = {p: g.index.to_numpy() for p, g in P.groupby("PLAYER_ID")}; ids = np.array(list(idx))
BS = [np.concatenate([idx[p] for p in RNG.choice(ids, len(ids))]) for _ in range(1000)]
def mean_ci(m, col):
    m = np.asarray(m, bool) & P[col].notna().to_numpy(); v = P[col].to_numpy()
    bs = [np.nanmean(v[i][m[i]]) for i in BS]
    return [round(float(v[m].mean()), 2), round(float(np.percentile(bs, 5)), 2), round(float(np.percentile(bs, 95)), 2), int(m.sum())]
G = tc.groups(P)
G["moved (known preseason)"] = P.moved_pre == 1; G["stayed (known preseason)"] = P.moved_pre == 0
G["moved preseason, offense top third"] = (P.moved_pre == 1) & (P.off >= P.off.quantile(2 / 3))
G["moved preseason, offense lower two thirds"] = (P.moved_pre == 1) & (P.off < P.off.quantile(2 / 3))
G["moved preseason, age <= 25"] = (P.moved_pre == 1) & (P.age <= 25); G["moved preseason, age 30+"] = (P.moved_pre == 1) & (P.age >= 30)
keep = ["age <= 21", "age 22-23", "age 30-32", "age 33+", "forecast for 2nd season", "forecast for 3rd season", "forecast for 4th season", "seasons 2-4, top-10 pick", "seasons 2-4, pick 11-30", "seasons 2-4, pick 31+ / young undrafted",
        "stayed", "changed teams", "moved (known preseason)", "stayed (known preseason)", "moved preseason, offense top third", "moved preseason, offense lower two thirds",
        "moved preseason, age <= 25", "moved preseason, age 30+", "rating rose 1.5+ in t", "rating fell 1.5+ in t", "stars (rating top 10%)", "usage 25%+", "usage under 15%",
        "bigs", "guards", "high 3-point rate (top third)", "non-shooters (bottom third 3P rate)", "bottom-5 team", "top-5 team", "minutes down 40%+ in t (injury / lost role)", "minutes up 40%+ in t"]
out["direction"] = {k: {"rapm_rating_pts": mean_ci(G[k], "r_rapm1"), "bpm_change": mean_ci(G[k], "r_boxchg")} for k in keep}
# ---- 4. forward: 2026-27 to date
st = ar._regular(data, 2027); X, pids = ar._design(st)
rapm = dict(zip(pids, Ridge(alpha=ar.ALPHA).fit(X, st.Y, sample_weight=st.POSS).coef_))
sec = {}
for h, a, du in zip(st.home, st.away, st.DURATION_SECONDS):
    for p in list(h) + list(a): sec[p] = sec.get(p, 0) + du
pj = proj[proj.proj_for_season == 2027].set_index("PLAYER_ID").proj_impact
r26 = rat[rat.season == 2026].set_index("PLAYER_ID")
pr = ms.load(2027); ab = dict(zip(data.TEAMS[2026].TEAM_ID, data.TEAMS[2026].ABBR)); pp = data.PLAYERS[2026].sort_values("MINUTES")
last = {int(p): ab.get(t) for p, t in zip(pp.PLAYER_ID, pp.TEAM_ID)}; now = dict(zip(pr.PLAYER_ID.astype(int), pr.team))
dh = pd.read_csv(C / "draft_history.csv"); dh["nm"] = dh.player.map(pi.norm_name); dh = dh.sort_values("draft_year").drop_duplicates("nm"); pick = dict(zip(dh.nm, dh.pick)); dy = dict(zip(dh.nm, dh.draft_year))
F = pd.DataFrame([{"PLAYER_ID": p, "y": rapm[p], "min": sec[p] / 60, "proj": pj[p], "player": r26.loc[p].player, "off": r26.loc[p].impact_off, "rating": r26.loc[p].impact_total,
                   "moved": int(last.get(p) is not None and now.get(p) is not None and last[p] != now[p])} for p in pids if p in pj.index and p in r26.index and sec[p] / 60 >= 250])
F["age"] = unc.attach_attrs(F[["player"]].assign(season=2026, minutes=1000)).age.values
F["d_imp"] = [v - prev.get((p, 2025), np.nan) for p, v in zip(F.PLAYER_ID, F.rating)]
nmk = F.player.map(pi.norm_name); F["pick"] = nmk.map(pick); F["yp"] = 2026 - nmk.map(dy) + 1
bb, aa = np.polyfit(F.proj, F.y, 1); F["r"] = (F.y - (aa + bb * F.proj)) / bb
def fwd(m):
    v = F.r[m].to_numpy()
    if len(v) < 12: return None
    bs = [v[RNG.integers(0, len(v), len(v))].mean() for _ in range(2000)]
    return [round(float(v.mean()), 2), round(float(np.percentile(bs, 5)), 2), round(float(np.percentile(bs, 95)), 2), int(len(v))]
out["forward_2027_to_date"] = {"n": int(len(F)), "games": int(st.GAME_ID.nunique()), "slope_on_forecast": round(float(bb), 3),
    "moved": fwd(F.moved == 1), "stayed": fwd(F.moved == 0), "moved, offense top third": fwd((F.moved == 1) & (F.off >= F.off.quantile(2 / 3))),
    "young (seasons 2-4), top-10 pick": fwd((F.yp <= 4) & (F.pick <= 10)), "age <= 23": fwd(F.age <= 23), "age 30+": fwd(F.age >= 30),
    "rating rose 1.5+ last season": fwd(F.d_imp >= 1.5), "stars (top 10%)": fwd(F.rating >= F.rating.quantile(.9))}
(C / "talent_changers_checks.json").write_text(json.dumps(out, indent=1))
print("survival to 500+ min next season:", out["survival_500min_next"])
f = lambda v: f"{v[0]:+.2f} [{v[1]:+.2f},{v[2]:+.2f}] n{v[3]}"
print(f"{'group':46s} {'RAPM yardstick (rating pts)':>30s} {'BPM change':>28s}")
for k, v in out["direction"].items(): print(f"{k:46s} {f(v['rapm_rating_pts']):>30s} {f(v['bpm_change']):>28s}")
print("forward 2026-27 to date:", json.dumps(out["forward_2027_to_date"]))
