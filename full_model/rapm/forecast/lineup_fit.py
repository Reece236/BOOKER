"""Latent lineup fit (synergy) from player skill profiles -- docs/preregistrations/2026-11-30-latent-lineup-fit.md

  margin/100 = a_H - a_A + hca + F(H) - F(A) + G(H, A)
  F(five) = sum_{i<j} <U x_i, U x_j>                      own-side fit
  G(H, A) = <sum_H P x, sum_A Q x> - <sum_A P x, sum_H Q x>  matchups (antisymmetric)

x_i = the player's standardised skill profile that season, so fit generalises across players.
Walk-forward test: learn U, P, Q on earlier seasons, then in the test season fit the additive ridge
with the predicted fit f as one extra covariate; beta ~ 1 = real, transferable fit; ~ 0 = noise.

    python -m forecast.lineup_fit test           # the pre-registered test
    python -m forecast.lineup_fit fit 2027       # production fit (only if the test passes)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

RAPM = Path(__file__).resolve().parent.parent
CACHE = RAPM / "cache"
K = 4
LAM_A = 2000.0
PRIOR_BASE = -1.0
SEASONS = list(range(2018, 2027))
TEST = list(range(2021, 2027))
FEATS = ["three_rate", "true_3p", "rim_rate", "true_rim", "self_create", "ast36", "reb36", "blk36", "stl36",
         "tov_pct", "fta36", "usage", "height_in", "def_interior", "def_perimeter", "off_gravity"]


# ------------------------------------------------------------------ data
def skills(season):
    def rd(f, cols):
        d = pd.read_csv(CACHE / f, usecols=lambda c: c in ["season", "PLAYER_ID"] + cols)
        if "season" in d.columns:
            d = d[d.season == season].drop(columns="season")
        return d.drop_duplicates("PLAYER_ID").set_index("PLAYER_ID")
    parts = [rd("shot_quality.csv", ["three_rate", "true_3p", "rim_rate", "true_rim", "self_create"]),
             rd("pbp_skills.csv", ["ast36", "reb36", "blk36", "stl36", "tov_pct", "fta36", "minutes"]),
             rd("role_value.csv", ["usage"]), rd("player_heights.csv", ["height_in"]),
             rd("def_zones.csv", ["def_interior", "def_perimeter"]), rd("gravity.csv", ["off_gravity"])]
    S = pd.concat(parts, axis=1)
    S = S[S.minutes.fillna(0) >= 100] if "minutes" in S else S
    Z = pd.DataFrame(index=S.index)
    for f in FEATS:
        v = S[f].astype(float) if f in S else pd.Series(np.nan, index=S.index)
        mu, sd = v.mean(), v.std()
        Z[f] = ((v - mu) / sd).clip(-3, 3).fillna(0.0) if sd and sd > 0 else 0.0
    return Z


def stints(season):
    d = pd.read_parquet(CACHE / f"wowy_stints_{season}.parquet")
    d = d[(d.garb == 0) & (d.POSS > 0.5)].reset_index(drop=True)
    y = 100 * ((d.HOME_PTS - d.l3_home - d.lft_home) - (d.AWAY_PTS - d.l3_away - d.lft_away)) / d.POSS
    H = np.array([list(map(int, s.split(","))) for s in d.H]); A = np.array([list(map(int, s.split(","))) for s in d.A])
    return d.GAME_ID.to_numpy(), H, A, y.to_numpy(float), d.POSS.to_numpy(float)


class Season:
    def __init__(self, s):
        self.s = s
        self.gid, H, A, self.y, self.w = stints(s)
        Z = skills(s - LAG)
        pids = np.unique(np.r_[H.ravel(), A.ravel()])
        self.pids = pids
        ix = {p: i for i, p in enumerate(pids)}
        self.H = np.vectorize(ix.get)(H); self.A = np.vectorize(ix.get)(A)
        X = np.zeros((len(pids), len(FEATS)))           # v2: unprofiled players -> 0 (no fit term)
        for i, p in enumerate(pids):
            if p in Z.index:
                X[i] = Z.loc[p, FEATS].to_numpy(float)
        self.X = X
        # v2: additive prior by minutes on the season (deep bench is below average, not 0)
        mins = np.zeros(len(pids))
        for ss in (s,):
            f = CACHE / f"players_{ss}.csv"
            if f.exists():
                m = pd.read_csv(f, usecols=["PLAYER_ID", "MINUTES"]).groupby("PLAYER_ID").MINUTES.sum()
                mins = np.array([m.get(p, 0.0) for p in pids], float)
        self.prior = np.where(mins < 500, PRIOR_BASE, 0.0)


# ------------------------------------------------------------------ fit terms (numpy)
def fit_col(S, U, V, P, Q):
    u = S.X @ U.T; v = S.X @ V.T; pp = S.X @ P.T; qq = S.X @ Q.T
    def F(idx):                                      # sum_{i<j} x_i' S x_j, S = (U'V + V'U)/2
        return 0.5 * ((u[idx].sum(1) * v[idx].sum(1)).sum(1) - (u[idx] * v[idx]).sum((1, 2)))
    FH, FA = F(S.H), F(S.A)
    G = (pp[S.H].sum(1) * qq[S.A].sum(1)).sum(1) - (pp[S.A].sum(1) * qq[S.H].sum(1)).sum(1)
    return FH - FA, G


# ------------------------------------------------------------------ training (torch)
def train(seasons, lam_u, iters=1500, seed=0):
    import torch
    torch.manual_seed(seed)
    data = [Season(s) if not isinstance(s, Season) else s for s in seasons]
    p = data[0].X.shape[1]
    U = torch.nn.Parameter(0.05 * torch.randn(K, p)); V = torch.nn.Parameter(0.05 * torch.randn(K, p)); P = torch.nn.Parameter(0.05 * torch.randn(K, p)); Q = torch.nn.Parameter(0.05 * torch.randn(K, p))
    T = []
    for S in data:
        a = torch.nn.Parameter(torch.zeros(len(S.pids))); h = torch.nn.Parameter(torch.zeros(1))
        T.append((S, torch.tensor(S.X, dtype=torch.float32), torch.tensor(S.H), torch.tensor(S.A),
                  torch.tensor(S.y, dtype=torch.float32), torch.tensor(S.w, dtype=torch.float32), a, h,
                  torch.tensor(S.prior, dtype=torch.float32)))
    params = [U, V, P, Q] + [t[6] for t in T] + [t[7] for t in T]
    opt = torch.optim.Adam(params, lr=0.03)
    W = sum(float(t[5].sum()) for t in T)
    for it in range(iters):
        opt.zero_grad()
        loss = 0.0
        for S, X, H, A, y, w, a, h, m in T:
            u, v, pp, qq = X @ U.T, X @ V.T, X @ P.T, X @ Q.T
            F = lambda idx: 0.5 * ((u[idx].sum(1) * v[idx].sum(1)).sum(1) - (u[idx] * v[idx]).sum((1, 2)))
            G = (pp[H].sum(1) * qq[A].sum(1)).sum(1) - (pp[A].sum(1) * qq[H].sum(1)).sum(1)
            aa = a + m
            pred = aa[H].sum(1) - aa[A].sum(1) + h + F(H) - F(A) + G
            loss = loss + (w * (y - pred) ** 2).sum() + LAM_A * (a ** 2).sum()
        loss = (loss + lam_u * W * ((U ** 2).sum() + (V ** 2).sum() + (P ** 2).sum() + (Q ** 2).sum())) / W
        loss.backward(); opt.step()
    return U.detach().numpy(), V.detach().numpy(), P.detach().numpy(), Q.detach().numpy()


# ------------------------------------------------------------------ test-season evaluation
def additive_with(S, cols):
    """Weighted ridge: a (penalised) + hca + cols (unpenalised). Returns (a, hca, betas, resid w/o cols)."""
    n = len(S.pids); N = len(S.y)
    from scipy.sparse import csr_matrix
    r = np.repeat(np.arange(N), 5)
    Zp = csr_matrix((np.r_[np.ones(5 * N), -np.ones(5 * N)], (np.r_[r, r], np.r_[S.H.ravel(), S.A.ravel()])), shape=(N, n))
    C = np.c_[np.ones(N), np.column_stack(cols)] if cols else np.ones((N, 1))
    w = S.w
    ZtZ = (Zp.T @ Zp.multiply(w[:, None])).toarray() + LAM_A * np.eye(n)
    ZtC = Zp.T @ (C * w[:, None]); CtC = C.T @ (C * w[:, None])
    M = np.block([[ZtZ, ZtC], [ZtC.T, CtC]])
    y = S.y - Zp @ S.prior                        # ridge toward the minutes prior
    b = np.r_[Zp.T @ (w * y), C.T @ (w * y)]
    th = np.linalg.solve(M, b)
    a, c = th[:n] + S.prior, th[n:]
    base = Zp @ a + c[0]
    return a, c, S.y - base                      # residual still contains the cols' part


def beta_ci(f, r, w, gid, reps=1000, seed=1):
    beta = float((w * f * r).sum() / (w * f * f).sum())
    ug, gi = np.unique(gid, return_inverse=True)
    num = np.bincount(gi, w * f * r); den = np.bincount(gi, w * f * f)
    rng = np.random.default_rng(seed)
    bs = []
    for _ in range(reps):
        k = np.bincount(rng.integers(0, len(ug), len(ug)), minlength=len(ug))
        bs.append((k * num).sum() / (k * den).sum())
    return beta, float(np.percentile(bs, 2.5)), float(np.percentile(bs, 97.5))


def evaluate(S, U, V, P, Q):
    fF, fG = fit_col(S, U, V, P, Q)
    f = fF + fG
    out = {}
    for nm, col in (("total", f), ("own_fit", fF), ("matchup", fG)):
        a, c, r = additive_with(S, [col])
        out[nm] = {"beta_joint": round(float(c[1]), 3)}
        b, lo, hi = beta_ci(col, r, S.w, S.gid)
        out[nm].update({"beta": round(b, 3), "lo": round(lo, 3), "hi": round(hi, 3),
                        "sd": round(float(np.sqrt(np.average((col - np.average(col, weights=S.w)) ** 2, weights=S.w))), 3)})
    return out, (f, fF, fG)


def choose_lam(train_seasons, val):
    best = None
    for lam in (1e-3, 1e-2, 1e-1):
        U, V, P, Q = train(train_seasons, lam, iters=ITERS)
        res, _ = evaluate(val, U, V, P, Q)
        t = res["total"]["beta"] / max((res["total"]["hi"] - res["total"]["lo"]) / 3.92, 1e-6)
        print(f"    lam {lam:g} on {val.s}: beta {res['total']['beta']:+.3f} [{res['total']['lo']:+.3f}, {res['total']['hi']:+.3f}] sd {res['total']['sd']}", flush=True)
        if best is None or t > best[0]:
            best = (t, lam)
    return best[1]


ITERS = 500
import os
LAG = int(os.environ.get("SKILL_LAG", "0"))      # 1 = use the previous season's skill profiles
TAG = "_v2" + (f"_lag{LAG}" if LAG else "")


def run_one(s):
    """One walk-forward test season (parallel-friendly): lam chosen on training seasons only."""
    D = {t: Season(t) for t in SEASONS if t <= s}
    tr = [D[t] for t in SEASONS if t < s]
    lam = choose_lam(tr[:-1], tr[-1]) if len(tr) >= 3 else 1e-2
    U, V, P, Q = train(tr, lam, iters=ITERS)
    r, (f, fF, fG) = evaluate(D[s], U, V, P, Q)
    cols = {}
    for nm, col in (("total", f), ("own_fit", fF), ("matchup", fG)):
        _, _, rr = additive_with(D[s], [col]); cols[nm] = (col, rr)
    np.savez(CACHE / f"lineup_fit_wf{TAG}_{s}.npz", U=U, V=V, P=P, Q=Q, w=D[s].w, gid=D[s].gid,
             **{f"{k}_f": v[0] for k, v in cols.items()}, **{f"{k}_r": v[1] for k, v in cols.items()})
    (CACHE / f"lineup_fit_wf{TAG}_{s}.json").write_text(json.dumps({"lam": lam, **r}))
    print(f"  test {s}: lam {lam:g} {json.dumps(r)}", flush=True)


def pool():
    res = {s: json.loads((CACHE / f"lineup_fit_wf{TAG}_{s}.json").read_text()) for s in TEST}
    out = {}
    for nm in ("total", "own_fit", "matchup"):
        Z = [np.load(CACHE / f"lineup_fit_wf{TAG}_{s}.npz") for s in TEST]
        b, lo, hi = beta_ci(np.concatenate([z[f"{nm}_f"] for z in Z]), np.concatenate([z[f"{nm}_r"] for z in Z]),
                            np.concatenate([z["w"] for z in Z]), np.concatenate([z["gid"] + s * 10 ** 9 for z, s in zip(Z, TEST)]))
        out[nm] = {"beta": round(b, 3), "lo": round(lo, 3), "hi": round(hi, 3)}
    res["pooled"] = out
    (CACHE / f"lineup_fit_test{TAG}.json").write_text(json.dumps(res, indent=1))
    print(json.dumps(res, indent=1))


def test():
    D = {s: Season(s) for s in SEASONS}
    print("loaded", {s: len(D[s].y) for s in D}, flush=True)
    res, pooled = {}, {k: [[], [], [], []] for k in ("total", "own_fit", "matchup")}
    for s in TEST:
        tr = [D[t] for t in SEASONS if t < s]
        lam = choose_lam(tr[:-1], tr[-1]) if len(tr) >= 3 else 1e-2
        U, P, Q = train(tr, lam)
        r, (f, fF, fG) = evaluate(D[s], U, P, Q)
        res[s] = {"lam": lam, **r}
        print(f"  test {s}: {json.dumps(r)}", flush=True)
        for nm, col in (("total", f), ("own_fit", fF), ("matchup", fG)):
            _, _, rr = additive_with(D[s], [col])
            pooled[nm][0].append(col); pooled[nm][1].append(rr); pooled[nm][2].append(D[s].w); pooled[nm][3].append(D[s].gid + s * 10 ** 9)
        np.savez(CACHE / f"lineup_fit_wf{TAG}_{s}.npz", U=U, P=P, Q=Q)
    out = {}
    for nm, (c, r, w, g) in pooled.items():
        b, lo, hi = beta_ci(np.concatenate(c), np.concatenate(r), np.concatenate(w), np.concatenate(g))
        out[nm] = {"beta": round(b, 3), "lo": round(lo, 3), "hi": round(hi, 3)}
    res["pooled"] = out
    print("POOLED", json.dumps(out))
    (CACHE / f"lineup_fit_test{TAG}.json").write_text(json.dumps(res, indent=1))
    return res


BETA_OWN = 0.522        # pooled walk-forward beta of own fit, lag-1 skills (pre-registration v2)
MODEL = Path(__file__).resolve().parent / "lineup_fit_model.json"


def production():
    """Train on every season with previous-season skills; ship the OWN-fit matrix scaled by the
    walk-forward beta (matchups failed the lag-1 test and are dropped)."""
    D = [Season(t) for t in SEASONS]
    U, V, P, Q = train(D, 0.1, iters=ITERS)
    Smat = BETA_OWN * (U.T @ V + V.T @ U) / 2
    MODEL.write_text(json.dumps({"feats": FEATS, "beta": BETA_OWN, "lag": LAG, "seasons": [SEASONS[0], SEASONS[-1]],
                                 "S": np.round(Smat, 5).tolist()}))
    print("wrote", MODEL)


def load_model():
    return json.loads(MODEL.read_text()) if MODEL.exists() else None


def five_fit(X5, Smat):
    """Own fit of a five (rows = skill vectors): sum_{i<j} x_i' S x_j, already scaled (pts / 100)."""
    s = X5.sum(0)
    return 0.5 * (s @ Smat @ s - np.einsum("ij,jk,ik->", X5, Smat, X5))


if __name__ == "__main__":
    if sys.argv[1] == "one":
        run_one(int(sys.argv[2]))
    else:
        {"test": test, "pool": pool, "fit": production}[sys.argv[1]]()
