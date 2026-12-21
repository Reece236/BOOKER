"""Stage 1 test: player ratings with coach and lineup fit as separate effects.
Plan: docs/preregistrations/2026-12-21-context-neutral-ratings.md (frozen at abfbb36 before this was written).
Run:  SKILL_LAG=1 python context_neutral_test.py -> docs/research/context_neutral_test.json
"""
import json, os
os.environ.setdefault("SKILL_LAG", "1")
import numpy as np, pandas as pd
from scipy.sparse import csr_matrix, hstack
from scipy.stats import rankdata
from sklearn.linear_model import Ridge
from forecast import lineup_fit as lf, minutes_share as ms, player_impacts as pi, booker_projection as bp, arbiters as ar

C = pi.CACHE; LAM = ar.ALPHA; DEC = {0: 1.0, 1: 0.7, 2: 0.5}
K = pd.read_csv(C / "coaches_by_season.csv"); COACH = {(int(r.season), r.team): r.opening_coach for r in K.itertuples()}
_S = {}


def season(s):
    if s not in _S:
        S = lf.Season(s); g = pd.read_csv(C / f"games_{s}.csv"); gi = g.GAME_ID.astype("int64")
        S.home = pd.Series(S.gid).astype("int64").map(dict(zip(gi, g.HOME))).to_numpy(); S.away = pd.Series(S.gid).astype("int64").map(dict(zip(gi, g.AWAY))).to_numpy()
        _S[s] = S
    return _S[s]


def window(t, kc=4.0):
    """Returns base ratings, neutral ratings, coach effects, fit coefficient, and the fit matrices."""
    W = [t, t - 1, t - 2]; D = [season(s) for s in W]; z = np.load(C / f"lineup_fit_wf_v2_lag1_{t + 1}.npz")
    pids = np.unique(np.concatenate([d.pids for d in D])); pc = {p: i for i, p in enumerate(pids)}
    coaches = sorted({COACH[(s, tm)] for s, d in zip(W, D) for tm in set(d.home) | set(d.away) if (s, tm) in COACH}); cc = {c: i for i, c in enumerate(coaches)}
    Xp, Xc, f, y, w = [], [], [], [], []
    for lag, (s, d) in enumerate(zip(W, D)):
        n = len(d.y); g = np.array([pc[p] for p in d.pids]); r = np.repeat(np.arange(n), 5)
        Xp.append(csr_matrix((np.r_[np.ones(5 * n), -np.ones(5 * n)], (np.r_[r, r], np.r_[g[d.H].ravel(), g[d.A].ravel()])), shape=(n, len(pids))))
        hc = np.array([cc.get(COACH.get((s, tm)), -1) for tm in d.home]); ac = np.array([cc.get(COACH.get((s, tm)), -1) for tm in d.away])
        rows = np.r_[np.arange(n)[hc >= 0], np.arange(n)[ac >= 0]]; cols = np.r_[hc[hc >= 0], ac[ac >= 0]]; vals = np.r_[np.ones((hc >= 0).sum()), -np.ones((ac >= 0).sum())]
        Xc.append(csr_matrix((vals, (rows, cols)), shape=(n, len(coaches))))
        f.append(lf.fit_col(d, z["U"], z["V"], z["P"], z["Q"])[0]); y.append(d.y); w.append(d.w * DEC[lag])
    Xp = __import__("scipy.sparse", fromlist=["vstack"]).vstack(Xp).tocsr(); Xc = __import__("scipy.sparse", fromlist=["vstack"]).vstack(Xc).tocsr()
    f = np.concatenate(f); y = np.concatenate(y); w = np.concatenate(w)
    base = Ridge(alpha=LAM).fit(Xp, y, sample_weight=w).coef_
    sc, sf = 1 / np.sqrt(kc), 100.0
    m = Ridge(alpha=LAM).fit(hstack([Xp, Xc * sc, csr_matrix(f[:, None] * sf)]).tocsr(), y, sample_weight=w)
    neutral = m.coef_[:len(pids)]; coach = m.coef_[len(pids):len(pids) + len(coaches)] * sc; beta = float(m.coef_[-1] * sf)
    return dict(zip(pids, base)), dict(zip(pids, neutral)), dict(zip(coaches, coach)), beta, (z["U"], z["V"])


def rows_for(t, mins, kc=4.0):
    base, neu, coach, beta, (U, V) = window(t, kc)
    Smat = beta * (U.T @ V + V.T @ U) / 2
    Z = lf.skills(t); zx = lambda p: Z.loc[p, lf.FEATS].to_numpy(float) if p in Z.index else np.zeros(len(lf.FEATS))
    pr = ms.load(t + 1); team = dict(zip(pr.PLAYER_ID.astype(int), pr.team))
    top = {tm: g.sort_values("proj_pres", ascending=False).PLAYER_ID.astype(int).tolist() for tm, g in pr.groupby("team")}
    out = []
    for p in base:
        p = int(p)
        if mins[t].get(p, 0) < 1000 or mins[t + 1].get(p, 0) < 1000: continue
        tm = team.get(p); c = coach.get(COACH.get((t + 1, tm)), 0.0) / 5 if tm else 0.0; fm = 0.0
        if tm:
            mates = [q for q in top[tm] if q != p][:4]; X5 = np.array([zx(p)] + [zx(q) for q in mates]); X0 = X5.copy(); X0[0] = 0
            if len(mates) == 4: fm = float(lf.five_fit(X5, Smat) - lf.five_fit(X0, Smat))
        out.append({"PLAYER_ID": p, "season": t, "S": base[p], "A1": neu[p], "A2": neu[p] + c, "A3": neu[p] + c + fm, "coach_part": c, "fit_part": fm, "on_roster": int(tm is not None)})
    return pd.DataFrame(out), coach, beta, base, neu


def main():
    data = pi.BookerData(seasons=range(2018, 2027))
    mins = {s: data.PLAYERS[s].groupby("PLAYER_ID").MINUTES.sum().to_dict() for s in data.PLAYERS}
    fr, info = [], {}
    for t in range(2020, 2026):
        d, coach, beta, base, neu = rows_for(t, mins); fr.append(d)
        ids = [p for p in base if mins[t].get(int(p), 0) >= 1000]
        info[t] = {"n": int(len(d)), "fit_coef": round(beta, 3), "coach_sd": round(float(np.std(list(coach.values()))), 3), "coach_max_abs": round(float(np.max(np.abs(list(coach.values())))), 2),
                   "r_neutral_vs_standard": round(float(np.corrcoef([base[p] for p in ids], [neu[p] for p in ids])[0, 1]), 4),
                   "sd_shift": round(float(np.std([neu[p] - base[p] for p in ids])), 3)}
        print(t, info[t], flush=True)
    R = pd.concat(fr, ignore_index=True)
    nx = lambda f, c: pd.read_csv(C / f).assign(season=lambda x: x.season - 1)[["PLAYER_ID", "season", c]]
    R = R.merge(nx("pure_rapm.csv", "pure_rapm"), on=["PLAYER_ID", "season"]).merge(nx("lineup_context.csv", "real_pm"), on=["PLAYER_ID", "season"]).reset_index(drop=True)
    R["mv"] = bp._moved_off(R[["PLAYER_ID", "season"]]).values
    rng = np.random.default_rng(20261223); idx = {p: g.index.to_numpy() for p, g in R.groupby("PLAYER_ID")}; ids = np.array(list(idx))
    BS = [np.concatenate([idx[p] for p in rng.choice(ids, len(ids))]) for _ in range(4000)]
    sp = lambda x, y: np.corrcoef(rankdata(x), rankdata(y))[0, 1]
    def cmp(a, y, m):
        m = np.asarray(m, bool); b0, b1, tt = R.S.to_numpy(), R[a].to_numpy(), R[y].to_numpy()
        d = np.array([sp(b1[i][m[i]], tt[i][m[i]]) - sp(b0[i][m[i]], tt[i][m[i]]) for i in BS]); q = lambda p: round(float(np.percentile(d, p)), 4)
        by = [sp(g[a], g[y]) - sp(g.S, g[y]) for _, g in R[m].groupby("season")]
        return {"n": int(m.sum()), "rho_base": round(sp(b0[m], tt[m]), 4), "rho_arm": round(sp(b1[m], tt[m]), 4), "diff": round(sp(b1[m], tt[m]) - sp(b0[m], tt[m]), 4), "ci90": [q(5), q(95)], "seasons_improved": f"{sum(v > 0 for v in by)}/{len(by)}"}
    G = {"movers": R.mv == 1, "stayers": R.mv == 0, "all": np.ones(len(R), bool)}
    out = {"freeze": "abfbb36", "n": int(len(R)), "movers": int(R.mv.sum()), "by_window": info}
    for a in ("A1", "A2", "A3"):
        out[a] = {g: {y: cmp(a, y, m) for y in ("pure_rapm", "real_pm")} for g, m in G.items()}
    gap = {}
    for a in ("S", "A1", "A2", "A3"):
        b, c0 = np.polyfit(R[a], R.pure_rapm, 1); r = (R.pure_rapm - (c0 + b * R[a])) / b
        gb = [r.to_numpy()[i][R.mv.to_numpy()[i] == 1].mean() - r.to_numpy()[i][R.mv.to_numpy()[i] == 0].mean() for i in BS[:2000]]
        gap[a] = {"mover_minus_stayer": round(float(r[R.mv == 1].mean() - r[R.mv == 0].mean()), 3), "ci90": [round(float(np.percentile(gb, 5)), 3), round(float(np.percentile(gb, 95)), 3)]}
    out["mover_gap_rating_pts"] = gap
    out["context_parts_sd"] = {"coach_part": round(float(R.coach_part.std()), 3), "fit_part": round(float(R.fit_part.std()), 3), "fit_part_abs_p90": round(float(R.fit_part.abs().quantile(.9)), 3)}
    a2 = out["A2"]
    ok = all(a2["movers"][y]["ci90"][0] > 0 for y in ("pure_rapm", "real_pm")) and all(a2["stayers"][y]["ci90"][0] > -.01 for y in ("pure_rapm", "real_pm"))
    out["decision"] = "PASS: go to stage 2" if ok else "null: ratings unchanged; decomposition is description only"
    # sensitivity: coach penalty 1x and 16x (A2 among movers and all)
    sens = {}
    for kc in (1.0, 16.0):
        Q = pd.concat([rows_for(t, mins, kc)[0] for t in range(2020, 2026)], ignore_index=True)[["PLAYER_ID", "season", "A2"]].rename(columns={"A2": "A2k"})
        R2 = R.merge(Q, on=["PLAYER_ID", "season"]); sens[f"coach_penalty_{int(kc)}x"] = {g: {y: round(sp(R2.A2k[m], R2[y][m]) - sp(R2.S[m], R2[y][m]), 4) for y in ("pure_rapm", "real_pm")} for g, m in (("movers", R2.mv == 1), ("all", R2.mv >= 0))}
    out["sensitivity_A2_diff"] = sens
    json.dump(out, open("docs/research/context_neutral_test.json", "w"), indent=1)
    for a in ("A1", "A2", "A3"):
        for g in G:
            for y in ("pure_rapm", "real_pm"):
                v = out[a][g][y]; print(f"{a} {g:8s} {y:9s} n {v['n']:4d} {v['rho_base']:.4f}->{v['rho_arm']:.4f} diff {v['diff']:+.4f} {v['ci90']} seasons {v['seasons_improved']}")
    print(json.dumps({k: out[k] for k in ("mover_gap_rating_pts", "context_parts_sd", "decision", "sensitivity_A2_diff")}, indent=1))


if __name__ == "__main__":
    main()
