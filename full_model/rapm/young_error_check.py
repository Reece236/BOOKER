"""Exploratory (cannot ship anything): where does BOOKER-PROJ miss young players?
Forecasts 2020-2026 (production booker_proj.csv) vs next-season pure RAPM, players >= 250 min in s and
>= 500 min in s+1. Calibrated residual = pure_next - (a + b * PROJ) fit on all rows; mean residual by
group (positive = PROJ too low), player-cluster bootstrap 90%. Same for DARKO (season-end DPM, aggregate
only) on the rows it rates. Also within-group Spearman. Writes cache/young_error_check.json."""
import json
import numpy as np, pandas as pd
from scipy.stats import spearmanr
from forecast import player_impacts as pi, uncertainty as unc, booker_projection as bp
import metric_eval as me
C = pi.CACHE
P = pd.read_csv(C / "booker_proj.csv"); P["season"] = P.proj_for_season - 1
P = P[P.proj_for_season.between(2020, 2026)]
data = pi.BookerData(seasons=range(2018, 2027))
mins = {s: dict(zip(data.PLAYERS[s].PLAYER_ID, data.PLAYERS[s].MINUTES)) for s in data.PLAYERS}
P["min_s"] = [mins.get(s, {}).get(p, 0) for p, s in zip(P.PLAYER_ID, P.season)]
P["min_n"] = [mins.get(s + 1, {}).get(p, 0) for p, s in zip(P.PLAYER_ID, P.season)]
P = P[(P.min_s >= 250) & (P.min_n >= 500)]
pr = pd.read_csv(C / "pure_rapm.csv").assign(season=lambda d: d.season - 1)[["PLAYER_ID", "season", "pure_rapm"]]
P = P.merge(pr, on=["PLAYER_ID", "season"])
panel = me.build_panel()[["PLAYER_ID", "season", "player", "DARKO", "age"]]
P = P.merge(panel, on=["PLAYER_ID", "season"], how="left")
P = bp._draft_feats(P.assign(age=P.age.fillna(27)))
dh = pd.read_csv(C / "draft_history.csv"); dh["nm"] = dh.player.map(pi.norm_name)
pk = dict(zip(dh.drop_duplicates("nm").nm, dh.drop_duplicates("nm").pick))
P["pick"] = P.player.map(pi.norm_name).map(pk)
P = P.reset_index(drop=True)
rng = np.random.default_rng(20261215)
def resid(col):
    d = P.dropna(subset=[col]); b, a = np.polyfit(d[col], d.pure_rapm, 1)
    return P.pure_rapm - (a + b * P[col])
P["r_proj"] = resid("proj_impact"); P["r_darko"] = resid("DARKO")
def mean_ci(m, col):
    d = P[m & P[col].notna()]; idx = {p: g.index.to_numpy() for p, g in d.groupby("PLAYER_ID")}; ids = np.array(list(idx))
    if len(d) < 30: return None
    bs = [P.loc[np.concatenate([idx[p] for p in rng.choice(ids, len(ids))]), col].mean() for _ in range(1000)]
    return [round(float(d[col].mean()), 3), round(float(np.percentile(bs, 5)), 3), round(float(np.percentile(bs, 95)), 3), int(len(d))]
G = {"all": P.index >= 0, "age < 22": P.age < 22, "age 22-24": (P.age >= 22) & (P.age < 25), "age 25-29": (P.age >= 25) & (P.age < 30),
     "age 30+": P.age >= 30, "1st season (yp 1)": P.young_yp == 1, "2nd season (yp 2)": P.young_yp == 2, "3rd-4th season": P.young_yp.isin([3, 4]),
     "young, top-10 pick": (P.young > 0) & (P.pick <= 10), "young, pick 11-30": (P.young > 0) & P.pick.between(11, 30),
     "young, 2nd round / undrafted": (P.young > 0) & ~(P.pick <= 30), "young, 250-999 min": (P.young > 0) & (P.min_s < 1000),
     "young, 1000+ min": (P.young > 0) & (P.min_s >= 1000)}
out = {"n": int(len(P)), "note": "positive residual = forecast too LOW (player better next season than forecast)"}
for g, m in G.items():
    m = np.asarray(m)
    sub = P[m]; both = sub.dropna(subset=["DARKO"])
    out[g] = {"proj_bias": mean_ci(m, "r_proj"), "darko_bias": mean_ci(m, "r_darko"),
              "rho_proj": round(float(spearmanr(both.proj_impact, both.pure_rapm)[0]), 3) if len(both) > 30 else None,
              "rho_darko": round(float(spearmanr(both.DARKO, both.pure_rapm)[0]), 3) if len(both) > 30 else None, "n_both": int(len(both))}
(C / "young_error_check.json").write_text(json.dumps(out, indent=1))
for g in G: print(f"{g:30s}", out[g])
