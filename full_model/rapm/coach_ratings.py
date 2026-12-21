"""
Coach ratings: shrunk average of the team residual (actual team offense / defense minus what the
players' prior-season ratings predict at the minutes they really played) over the seasons a coach opened.
Plan: docs/preregistrations/2026-12-20-coach-ratings.md (frozen at d568027 before this was written).
Run: python coach_ratings.py -> docs/research/coach_ratings.json, dashboard/data/research_coaches.js,
     docs/coach_ratings_2027.csv
"""
import json, subprocess
import numpy as np, pandas as pd
from scipy.optimize import minimize
from forecast import arbiters as ar, minutes_share as ms, player_impacts as pi

C = pi.CACHE; SEED = 20261222
ALIAS = {}
SIDES = {"def": "res_d", "off": "res_o", "tot": "res_t"}


def team_residuals():
    """Part B of team_miss_carryover.py: actual team O and D vs league, minus the players' prior-season
    ratings at realized minutes, after a pooled linear calibration."""
    data = pi.BookerData(seasons=range(2017, 2027)); rat = pd.read_csv(pi.RAPM / "booker_bookerformer_ratings.csv"); rows = []
    for s in range(2018, 2027):
        st = ar._regular(data, s); g = data.GAMES[s]; g = g[g.SEASON_TYPE == "Regular Season"]
        home = dict(zip(g.GAME_ID.astype("int64"), g.HOME)); away = dict(zip(g.GAME_ID.astype("int64"), g.AWAY)); gid = st.GAME_ID.astype("int64")
        d = pd.DataFrame({"h": gid.map(home), "a": gid.map(away), "hp": st.HOME_PTS.values, "ap": st.AWAY_PTS.values, "poss": st.POSS.values})
        lg = 100 * (d.hp.sum() + d.ap.sum()) / (2 * d.poss.sum())
        sc = pd.concat([d.groupby("h")[["hp", "ap", "poss"]].sum().rename(columns={"hp": "pf", "ap": "pa"}),
                        d.groupby("a")[["ap", "hp", "poss"]].sum().rename(columns={"ap": "pf", "hp": "pa"})]).groupby(level=0).sum()
        r1 = rat[rat.season == s - 1].set_index("PLAYER_ID"); pr = ms.load(s)
        for t, q in pr.groupby("team"):
            if t not in sc.index: continue
            w = q.realized_pres.fillna(0).to_numpy()
            rows.append({"season": s, "team": t, "act_o": 100 * sc.pf[t] / sc.poss[t] - lg, "act_d": lg - 100 * sc.pa[t] / sc.poss[t],
                         "pred_o": float((w * q.PLAYER_ID.map(r1.impact_off).fillna(-0.4).to_numpy()).sum()), "pred_d": float((w * q.PLAYER_ID.map(r1.impact_def).fillna(-0.4).to_numpy()).sum())})
    B = pd.DataFrame(rows)
    for side in ("o", "d"):
        b, a = np.polyfit(B[f"pred_{side}"], B[f"act_{side}"], 1); B[f"res_{side}"] = B[f"act_{side}"] - (a + b * B[f"pred_{side}"])
    B["res_t"] = B.res_o + B.res_d
    return B


def panel():
    B = team_residuals()
    K = pd.read_csv(C / "coaches_by_season.csv"); K["team"] = K.team.replace(ALIAS)
    ng = {s: (72 if s == 2021 else None) for s in range(2018, 2028)}
    D = B.merge(K[["season", "team", "opening_coach", "games_opening_coach", "n_coaches_in_season", "new_coach"]], on=["season", "team"], how="left")
    assert D.opening_coach.notna().all(), D[D.opening_coach.isna()][["season", "team"]]
    tot = D.groupby("season").games_opening_coach.transform("max")
    D["w"] = (D.games_opening_coach / tot).clip(upper=1.0)
    D = D.rename(columns={"opening_coach": "coach"})
    return D, K


def fit(y, w, g):
    """ML for y_i ~ N(theta_g, s2/w_i), theta ~ N(0, t2). Returns sigma, tau."""
    gi = pd.factorize(g)[0]; G = gi.max() + 1
    def nll(p):
        s2, t2 = np.exp(p[0]), np.exp(p[1]); tot = 0.0
        for k in range(G):
            m = gi == k; v = s2 / w[m]; yy = y[m]
            # marginal: Sigma = diag(v) + t2 * 11'  (Woodbury)
            a = (1 / v).sum(); b = (yy / v).sum()
            logdet = np.log(v).sum() + np.log1p(t2 * a); quad = (yy ** 2 / v).sum() - t2 * b * b / (1 + t2 * a)
            tot += 0.5 * (logdet + quad)
        return tot
    r = minimize(nll, [np.log(np.var(y)), np.log(np.var(y) / 4)], method="Nelder-Mead", options={"xatol": 1e-4, "fatol": 1e-6, "maxiter": 2000})
    return float(np.exp(r.x[0] / 2)), float(np.exp(r.x[1] / 2))


def post(y, w, g, sigma, tau):
    d = pd.DataFrame({"y": y, "w": w, "g": g}); out = {}
    for k, q in d.groupby("g"):
        prec = q.w.sum() / sigma ** 2 + 1 / max(tau, 1e-6) ** 2
        out[k] = ((q.w * q.y).sum() / sigma ** 2 / prec, prec ** -0.5, float(q.w.sum()), float(np.average(q.y, weights=q.w)))
    return out


def main():
    D, K = panel(); U = D[D.w >= 0.5].reset_index(drop=True); rng = np.random.default_rng(SEED)
    out = {"freeze": "d568027", "team_seasons": int(len(D)), "used": int(len(U)), "n_coaches": int(U.coach.nunique()), "dropped_under_half": int((D.w < 0.5).sum())}
    # ---- ratings through 2026
    R = {}; hyper = {}
    for side, col in SIDES.items():
        s_, t_ = fit(U[col].to_numpy(), U.w.to_numpy(), U.coach.to_numpy()); hyper[side] = (s_, t_); R[side] = post(U[col].to_numpy(), U.w.to_numpy(), U.coach.to_numpy(), s_, t_)
        cs = U.coach.unique(); sh = []
        for _ in range(300):
            pick = rng.choice(cs, len(cs)); parts = [U[U.coach == c].assign(coach=f"{c}#{i}") for i, c in enumerate(pick)]; b = pd.concat(parts)
            sb, tb = fit(b[col].to_numpy(), b.w.to_numpy(), b.coach.to_numpy()); sh.append(tb ** 2 / (tb ** 2 + sb ** 2))
        out[f"variance_{side}"] = {"sigma": round(s_, 2), "tau": round(t_, 2), "coach_share": round(t_ ** 2 / (t_ ** 2 + s_ ** 2), 3), "ci90": [round(float(np.percentile(sh, 5)), 3), round(float(np.percentile(sh, 95)), 3)]}
    # ---- test 1: walk-forward
    wf = []
    for s in range(2020, 2027):
        tr, te = U[U.season < s], U[U.season == s]; last_team = tr.sort_values("season").groupby("coach").team.last().to_dict()
        row = {}
        for side, col in SIDES.items():
            s_, t_ = fit(tr[col].to_numpy(), tr.w.to_numpy(), tr.coach.to_numpy()); row[side] = post(tr[col].to_numpy(), tr.w.to_numpy(), tr.coach.to_numpy(), s_, t_)
        for r in te.itertuples():
            if r.coach in last_team:
                wf.append({"season": s, "team": r.team, "coach": r.coach, "same_team": int(last_team[r.coach] == r.team), **{f"rt_{k}": row[k][r.coach][0] for k in SIDES}, **{f"y_{k}": getattr(r, SIDES[k]) for k in SIDES}})
    WF = pd.DataFrame(wf); out["walk_forward_n"] = {"all": int(len(WF)), "same_team": int(WF.same_team.sum()), "new_team": int((WF.same_team == 0).sum())}
    idx = {t: g.index.to_numpy() for t, g in WF.groupby("team")}; tm = np.array(list(idx)); BS = [np.concatenate([idx[t] for t in rng.choice(tm, len(tm))]) for _ in range(2000)]
    def sl(d, x, y):
        if len(d) < 8 or d[x].std() < 1e-9: return np.nan, np.nan
        return np.polyfit(d[x], d[y], 1)[0], np.corrcoef(d[x], d[y])[0, 1]
    T1 = {}
    for side in SIDES:
        T1[side] = {}
        for lab, m in (("all", None), ("same_team", 1), ("new_team", 0)):
            d = WF if m is None else WF[WF.same_team == m]; e = sl(d, f"rt_{side}", f"y_{side}")
            bs = np.array([sl(WF.iloc[i] if m is None else WF.iloc[i][WF.iloc[i].same_team == m], f"rt_{side}", f"y_{side}") for i in BS])
            T1[side][lab] = {"n": int(len(d)), "slope": round(float(e[0]), 2), "slope_ci90": [round(float(np.nanpercentile(bs[:, 0], 5)), 2), round(float(np.nanpercentile(bs[:, 0], 95)), 2)],
                             "r": round(float(e[1]), 3), "r_ci90": [round(float(np.nanpercentile(bs[:, 1], 5)), 3), round(float(np.nanpercentile(bs[:, 1], 95)), 3)]}
    out["walk_forward"] = T1
    # ---- test 3: engine arm
    P = pd.read_csv(C / "team_miss_rows.csv")[["season", "team", "pred_net", "act_net"]].merge(WF[["season", "team", "rt_tot"]], on=["season", "team"], how="left")
    P = P[P.season.between(2020, 2026)].reset_index(drop=True); P["arm"] = P.pred_net + P.rt_tot.fillna(0.0)
    rm = lambda d, c: float(np.sqrt(((d.act_net - d[c]) ** 2).mean())); gs = [g.index.to_numpy() for _, g in P.groupby("season")]
    bs = []
    for _ in range(4000):
        d = P.iloc[np.concatenate([rng.choice(g, len(g)) for g in gs])]; bs.append(rm(d, "arm") - rm(d, "pred_net"))
    out["engine_arm"] = {"n": int(len(P)), "rmse_base": round(rm(P, "pred_net"), 3), "rmse_arm": round(rm(P, "arm"), 3), "diff": round(rm(P, "arm") - rm(P, "pred_net"), 3),
                         "ci90": [round(float(np.percentile(bs, 5)), 3), round(float(np.percentile(bs, 95)), 3)], "by_season": {int(s): round(rm(g, "arm") - rm(g, "pred_net"), 3) for s, g in P.groupby("season")}}
    out["engine_arm"]["decision"] = "PASS: ship" if out["engine_arm"]["ci90"][1] < 0 else "no ship"
    out["labels"] = {side: ("validated on seen seasons; first forward test 2027" if T1[side]["all"]["slope_ci90"][0] > 0 else "description only") for side in SIDES}
    out["follows_coach_not_franchise"] = {side: bool(T1[side]["new_team"]["slope_ci90"][0] > 0) for side in SIDES}
    # ---- tables
    cur = K[K.season == 2027].set_index("opening_coach").team.to_dict()
    try:
        ST = json.load(open("docs/research/styles_atlas.json")); tz = {(t["team"], t["season"]): t["z"] for t in ST["teams"]}; slab = {x["key"]: x["label"] for x in ST["styles"]}
    except Exception:
        tz, slab = {}, {}
    coaches = []
    for c, q in U.groupby("coach"):
        q = q.sort_values("season"); zs = [tz[(r.team, r.season)] for r in q.itertuples() if (r.team, r.season) in tz]
        style = {k: round(float(np.mean([z[k] for z in zs if z.get(k) is not None])), 2) for k in slab} if zs else {}
        e = {"coach": c, "seasons": int(len(q)), "first": int(q.season.min()), "last": int(q.season.max()), "teams": list(dict.fromkeys(q.team)), "team_2027": cur.get(c),
             "rows": [[int(r.season), r.team, round(r.res_o, 2), round(r.res_d, 2), round(r.w, 2), int(r.new_coach) if r.new_coach == r.new_coach else None] for r in q.itertuples()], "style": style}
        for side in SIDES:
            m, sd, n, raw = R[side][c]; e[side] = [round(m, 2), round(m - 1.645 * sd, 2), round(m + 1.645 * sd, 2), round(raw, 2)]
        coaches.append(e)
    coaches.sort(key=lambda e: -e["tot"][0])
    pd.DataFrame([{"coach": e["coach"], "team_2027": e["team_2027"], "seasons": e["seasons"], **{f"{s}_{k}": e[s][i] for s in SIDES for i, k in enumerate(("rating", "lo", "hi"))}} for e in coaches]).to_csv("docs/coach_ratings_2027.csv", index=False)
    out["generated_utc"] = subprocess.check_output(["date", "-u", "+%Y-%m-%dT%H:%MZ"]).decode().strip()
    json.dump(out, open("docs/research/coach_ratings.json", "w"), indent=1)
    page = dict(out); page["coaches"] = coaches; page["style_labels"] = slab
    open("dashboard/data/research_coaches.js", "w").write("window.BOOKER_RESEARCH_COACHES = " + json.dumps(page, separators=(",", ":")) + ";\n")
    print(json.dumps({k: out[k] for k in out if k != "walk_forward"}, indent=1))
    for side in SIDES:
        for lab, v in T1[side].items(): print(f"{side} {lab:9s} n {v['n']:3d} slope {v['slope']:+.2f} {v['slope_ci90']}  r {v['r']:+.3f} {v['r_ci90']}")
    for e in coaches[:8] + coaches[-5:]: print(f"{e['coach']:22s} {e['seasons']} seasons  total {e['tot'][:3]}  def {e['def'][:3]}  off {e['off'][:3]}  {e['team_2027'] or ''}")


if __name__ == "__main__":
    main()
