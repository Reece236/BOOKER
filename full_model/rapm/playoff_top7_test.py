"""Pre-registered test: inputs of the playoff rotation (top-7) adjustment.
Plan: docs/preregistrations/2026-12-17-playoff-rotation-inputs.md (frozen at 49db092 before this
script existed).

Run:  python playoff_top7_test.py   -> cache/playoff_top7_test.json
"""
import json

import numpy as np
import pandas as pd
from scipy.stats import norm

from forecast import player_impacts as pi
from forecast import preseason as ps

C = pi.CACHE
SEASONS = list(range(2018, 2027))
FREEZE = "49db092"
Z, WZ = np.polynomial.hermite_e.hermegauss(41)
WZ = WZ / WZ.sum()


def series(s):
    g = pd.read_csv(C / f"games_{s}.csv")
    g = g[(g.SEASON_TYPE == "Playoffs") & g.HOME_WIN.notna()]
    out = {}
    for h, a, hw in zip(g.HOME, g.AWAY, g.HOME_WIN):
        k = tuple(sorted((h, a)))
        w = out.setdefault(k, {k[0]: 0, k[1]: 0})
        w[h if hw else a] += 1
    return [(k, w) for k, w in out.items() if max(w.values()) == 4]


def p_series(gap):
    pg = norm.cdf((gap + ps.SERIES_HCA + ps.SERIES_SD * Z) / pi.GAME_MARGIN_SD)
    return float((ps._series_p(pg) * WZ).sum())


def build():
    data = pi.BookerData(seasons=range(2017, 2027))
    rows = []
    for s in SEASONS:
        abbr = dict(zip(data.TEAMS[s].TEAM_ID, data.TEAMS[s].ABBR))
        net = {abbr[t]: float(v) for t, v in zip(data.TEAMS[s].TEAM_ID, data.TEAMS[s].ACTUAL_NET)}
        pre = pd.read_csv(C / f"preseason_{s}.csv").set_index("team").pred_net.to_dict()
        g = pd.read_csv(C / f"games_{s}.csv")
        end = g[g.SEASON_TYPE == "Regular Season"].DATE.max()
        gaps = {"V1": ps.top7_adjust(s, cap=None), "V2": ps.top7_adjust(s, cap=0.80),
                "V3": ps.top7_adjust_live(s, end), "V4": ps.top7_adjust_live(s, end, cap=0.80),
                "V2_75": ps.top7_adjust(s, cap=0.75), "V2_85": ps.top7_adjust(s, cap=0.85),
                "V4_75": ps.top7_adjust_live(s, end, cap=0.75), "V4_85": ps.top7_adjust_live(s, end, cap=0.85)}
        for (a, b), w in series(s):
            wa, wb = data.ACTUAL_WINS.get((a, s), 0), data.ACTUAL_WINS.get((b, s), 0)
            hi, lo = (a, b) if (wa, net.get(a, 0)) >= (wb, net.get(b, 0)) else (b, a)
            r = {"season": s, "hi": hi, "lo": lo, "y": int(w[hi] == 4), "base": net[hi] - net[lo],
                 "base_pre": pre.get(hi, 0.0) - pre.get(lo, 0.0)}
            for k, d in gaps.items():
                r[k] = d.get(hi, 0.0) - d.get(lo, 0.0)
            rows.append(r)
        print(f"  {s}: {sum(x['season'] == s for x in rows)} series", flush=True)
    return pd.DataFrame(rows)


def ll(p, y):
    p = np.clip(p, 1e-9, 1 - 1e-9)
    return -(y * np.log(p) + (1 - y) * np.log(1 - p))


def main():
    S = build()
    rng = np.random.default_rng(20261217)
    y = S.y.to_numpy()
    def probs(v, w=0.4, base="base"):
        add = 0.0 if v == "V0" else w * S[v].to_numpy()
        return np.array([p_series(g) for g in S[base].to_numpy() + add])
    L = {v: ll(probs(v), y) for v in ("V0", "V1", "V2", "V3", "V4")}
    res = {"freeze": FREEZE, "n_series": int(len(S)), "seasons": SEASONS,
           "hi_seed_won": round(float(y.mean()), 3),
           "logloss": {v: round(float(x.mean()), 4) for v, x in L.items()}}
    boot = {}
    idx = [rng.integers(0, len(S), len(S)) for _ in range(2000)]
    for v in ("V0", "V2", "V3", "V4"):
        d = L[v] - L["V1"]
        bs = [d[i].mean() for i in idx]
        boot[v] = {"diff_vs_V1": round(float(d.mean()), 4),
                   "ci90": [round(float(np.percentile(bs, 5)), 4), round(float(np.percentile(bs, 95)), 4)]}
    res["vs_current"] = boot
    res["by_season_V4_minus_V1"] = {int(s): round(float((L["V4"] - L["V1"])[(S.season == s).to_numpy()].mean()), 4) for s in SEASONS}
    res["sensitivity"] = {
        "W": {str(w): {v: round(float(ll(probs(v, w), y).mean()), 4) for v in ("V1", "V2", "V3", "V4")} for w in (0.2, 0.4, 0.6)},
        "caps": {v: round(float(ll(probs(v), y).mean()), 4) for v in ("V2_75", "V2_85", "V4_75", "V4_85")},
        "base_preseason_net": {v: round(float(ll(probs(v, 0.4, "base_pre"), y).mean()), 4) for v in ("V0", "V1", "V2", "V3", "V4")}}
    veto = lambda v: boot[v]["ci90"][0] > 0
    live = next((v for v in ("V4", "V3", "V2") if not veto(v)), None)
    res["decision"] = {"live_odds": live or "unchanged (all vetoed)",
                       "preseason": "V2" if res["logloss"]["V2"] <= res["logloss"]["V1"] else "unchanged"}
    (C / "playoff_top7_test.json").write_text(json.dumps(res, indent=1))
    S.to_csv(C / "playoff_top7_rows.csv", index=False)
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
