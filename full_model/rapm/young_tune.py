"""Tune / validate the sequential filter's young-player prior-mean corrections
(sequential.ROOKIE_SHIFT, sequential.SOPH_TOP10_BUMP).

Finding (young_prior_check.py, cache/young_prior_check.csv): residual = rest-of-season pure RAPM
minus the filter's pre-game o+d, players >= 500 later minutes, after a pooled fit pure~rating:
  - true rookies (debut == s) are rated TOO HIGH (mean residual ~ -0.80 pts/100, pure units);
  - 2nd-year top-10 picks (debut == s-1, draft pick <= 10) are rated TOO LOW (+0.49 at 25%,
    +0.61 at 50%);
  - other sophomores and veterans: ~0.
Residuals are in pure units; the pooled slope pure~rating ~ 0.33 (mid) < 1, so the needed RATING
shift is larger (res/slope). Grid is sized from that.

Metrics per config (box_tune metrics + three extra):
  LL_strict, LL_pregame : game log-loss of a pooled 2-param logistic on the strict / pregame margin.
  rho_mid, rho_late     : Spearman(filter o+d at the cutoff, ROS pure RAPM), players rated through
                          s-1 only (EXCLUDES rookies) -- same as box_tune.
  rho_mid_all, rho_late_all : same Spearman INCLUDING rookies (all players >= 500 later minutes).
  bias_rookie, bias_soph10  : at the MID cutoff, mean residual of rookies / 2nd-year top-10 picks
                          from a POOLED linear fit of ROS pure RAPM on the rating (as
                          young_prior_check.py). Want these toward 0.

Pre-registered gate (SELECTION 2020-2023): grid each knob with the other at 0, pick the best by
LL_pregame no worse by > 0.0005 then best mean(rho_mid_all, rho_late_all); run the combination of
the two best. TEST 2024-2026: baseline (0, 0) vs chosen. Ship only if LL_pregame no worse (within
0.0005) AND rho_mid_all and rho_late_all improve AND the two bias metrics move toward 0.

  python young_tune.py tune_rookie     # ROOKIE_SHIFT grid on 2020-2023 (SOPH_TOP10_BUMP = 0)
  python young_tune.py tune_soph       # SOPH_TOP10_BUMP grid on 2020-2023 (ROOKIE_SHIFT = 0)
  python young_tune.py combo R S       # (0,0) vs (R,S) on 2020-2023
  python young_tune.py test R S        # (0,0) vs (R,S) on 2024-2026
"""
from __future__ import annotations

import sys

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

from forecast import player_impacts as pi
from forecast import minutes_share as ms
from forecast import sequential as sq
import compare_darko as cd

SEL = range(2020, 2024)
TEST = range(2024, 2027)

# Grid sizing (pre-registered, from the finding; do not change after seeing results):
# pooled slope pure~rating ~ 0.33 (mid); rookie residual ~ -0.80, 2nd-year top-10 residual ~ +0.60.
SLOPE = 0.33
ROOKIE_RES = -0.80            # pure-RAPM units
SOPH_RES = 0.60              # pure-RAPM units
_rk_base = round(ROOKIE_RES / SLOPE, 2)   # ~ -2.42 (RATING units)
_sp_base = round(SOPH_RES / SLOPE, 2)     # ~ +1.82 (RATING units)
ROOKIE_GRID = [0.0] + [round(_rk_base * m, 2) for m in (0.5, 1.0, 1.5, 2.0)]  # 0 + 4 negatives
SOPH_GRID = [0.0] + [round(_sp_base * m, 2) for m in (0.5, 1.0, 1.5, 2.0)]    # 0 + 4 positives


def ll(p, y):
    p = np.clip(p, 1e-4, 1 - 1e-4)
    return float(-(y * np.log(p) + (1 - y) * np.log(1 - p)).mean())


def run(seasons, configs):
    """configs: list of (name, rookie_shift, soph_bump). Returns a DataFrame of metrics."""
    data = pi.BookerData()
    rat = pd.read_csv(sq.RAPM / "booker_bookerformer_ratings.csv")
    allp = ms.load()
    panel = sq.availability_panel()
    debut = sq._debut_season(data)
    picks = sq._draft_picks(data)
    ros_all = {}   # (s, lab) -> ROS pure RAPM, players >= 500 later minutes (NO rating filter)
    res = []
    for name, rshift, sbump in configs:
        sq.ROOKIE_SHIFT = float(rshift)
        sq.SOPH_TOP10_BUMP = float(sbump)
        G_all = []
        rho = {"mid": [], "late": [], "mid_all": [], "late_all": []}
        mid_rows = []     # pooled across seasons for the bias fit
        for s in seasons:
            proj = allp[allp.season == s]
            G, Pf, _ = sq.run_season(data, s, rat, proj, float(proj.repl.iloc[0]), verbose=False,
                                     avail_model=sq.fit_availability(panel, s))
            gm = data.GAMES[s]; gm = gm[gm.SEASON_TYPE == "Regular Season"]
            G = G.merge(gm[["GAME_ID", "HOME_WIN"]], on="GAME_ID")
            G_all.append(G)
            dates = sorted(gm.DATE.unique())
            Pf["v"] = Pf.o + Pf.d
            r1 = pi.ratings_through(s - 1, rat).set_index("PLAYER_ID").impact_total
            for lab, cut in (("mid", dates[len(dates) // 2]), ("late", dates[int(len(dates) * 0.75)])):
                if (s, lab) not in ros_all:
                    o = cd.rest_of_season(data, s, cut)
                    ros_all[(s, lab)] = o[o["min"] >= 500].copy()
                o = ros_all[(s, lab)].copy()
                est = Pf[Pf.date >= cut].sort_values("date").groupby("PLAYER_ID").v.first()
                o["est"] = o.PLAYER_ID.map(est)
                o = o.dropna(subset=["est"])
                orated = o[o.PLAYER_ID.isin(r1.index)]           # EXCLUDES rookies (box_tune def.)
                rho[lab].append((spearmanr(orated.est, orated.pure)[0], len(orated)))
                rho[lab + "_all"].append((spearmanr(o.est, o.pure)[0], len(o)))  # INCLUDES rookies
                if lab == "mid":
                    o = o.assign(season=s,
                                 exp=[s - debut.get(int(p), s) + 1 for p in o.PLAYER_ID],
                                 pick=[picks.get(int(p), 999) for p in o.PLAYER_ID])
                    mid_rows.append(o)
        # ---- game log-loss ----
        G = pd.concat(G_all)
        out = {"config": name, "rookie_shift": rshift, "soph_bump": sbump}
        from sklearn.linear_model import LogisticRegression
        for mode in ("strict", "pregame"):
            x = (G[f"net_home_{mode}"] - G[f"net_away_{mode}"]).values.reshape(-1, 1)
            lr = LogisticRegression(C=1e6).fit(x, G.HOME_WIN)
            out[f"LL_{mode}"] = round(ll(lr.predict_proba(x)[:, 1], G.HOME_WIN.values), 4)
        for lab in ("mid", "late", "mid_all", "late_all"):
            out[f"rho_{lab}"] = round(float(np.average([r for r, _ in rho[lab]],
                                                       weights=[n for _, n in rho[lab]])), 4)
        # ---- bias: pooled linear fit pure ~ rating at the MID cutoff, then group residuals ----
        M = pd.concat(mid_rows, ignore_index=True)
        b = np.polyfit(M.est, M.pure, 1)
        M["res"] = M.pure - np.polyval(b, M.est)
        rk = M[M.exp == 1].res
        sp = M[(M.exp == 2) & (M.pick <= 10)].res
        out["bias_rookie"] = round(float(rk.mean()), 4)
        out["bias_soph10"] = round(float(sp.mean()), 4)
        out["n_rk"] = int(len(rk)); out["n_sp10"] = int(len(sp)); out["slope"] = round(float(b[0]), 4)
        print(out, flush=True)
        res.append(out)
    sq.ROOKIE_SHIFT = 0.0; sq.SOPH_TOP10_BUMP = 0.0
    return pd.DataFrame(res)


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "tune_rookie":
        cfg = [(f"rk{v:g}", v, 0.0) for v in ROOKIE_GRID]
        print("ROOKIE_GRID", ROOKIE_GRID)
        print(run(SEL, cfg).to_string(index=False))
    elif cmd == "tune_soph":
        cfg = [(f"sp{v:g}", 0.0, v) for v in SOPH_GRID]
        print("SOPH_GRID", SOPH_GRID)
        print(run(SEL, cfg).to_string(index=False))
    elif cmd == "combo":
        r, s = float(sys.argv[2]), float(sys.argv[3])
        print(run(SEL, [("base", 0.0, 0.0), (f"combo_{r:g}_{s:g}", r, s)]).to_string(index=False))
    elif cmd == "test":
        r, s = float(sys.argv[2]), float(sys.argv[3])
        print(run(TEST, [("base", 0.0, 0.0), (f"chosen_{r:g}_{s:g}", r, s)]).to_string(index=False))
    else:
        raise SystemExit("usage: young_tune.py {tune_rookie|tune_soph|combo R S|test R S}")
