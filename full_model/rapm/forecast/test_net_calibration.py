"""
Checks for the walk-forward predicted-net calibration (shrink toward the mean).
Synthetic data only -- runs without the `cache/` artifacts.

Run from the `full_model/rapm` directory:
    python -m forecast.test_net_calibration
"""
import types

import numpy as np
import pandas as pd

from . import player_impacts as pi
from . import preseason as ps

TEAMS = [f"T{i:02d}" for i in range(30)]


def _season(rng, true_sd=4.0, overconf=1 / 0.7, noise=2.5):
    """One season: an overconfident predictor (pred = true/0.7) plus a noisy outcome."""
    true = rng.normal(0, true_sd, len(TEAMS))
    pred = {t: float(v * overconf) for t, v in zip(TEAMS, true)}
    act = {t: float(v + rng.normal(0, noise)) for t, v in zip(TEAMS, true)}
    return pred, act


def test_recovers_overconfidence_slope():
    rng = np.random.default_rng(0)
    hist = [_season(rng) for _ in range(6)]
    b = pi.fit_net_calibration(hist)
    assert 0.62 < b < 0.78, b
    print(f"[ok] fitted shrink slope {b:.3f} (truth 0.70)")


def test_guards():
    rng = np.random.default_rng(1)
    assert pi.fit_net_calibration([]) == 1.0
    assert pi.fit_net_calibration([_season(rng)]) == 1.0          # 30 pairs < minimum
    # underconfident predictor -> slope would exceed 1; clamped (never stretch)
    hist = [_season(rng, overconf=0.5, noise=0.1) for _ in range(4)]
    assert pi.fit_net_calibration(hist) == 1.0
    # useless predictor -> slope ~0; clamped at the floor
    hist = [({t: float(rng.normal()) for t in TEAMS}, {t: float(rng.normal()) for t in TEAMS})
            for _ in range(4)]
    assert pi.fit_net_calibration(hist) == pi.CALIB_SLOPE_BOUNDS[0]
    print("[ok] no-history -> 1.0; slope clamped to [0.5, 1.0]")


def test_calibrate_keeps_mean_and_order():
    nets = {"A": 9.0, "B": 3.0, "C": -1.0, "D": -11.0}
    out = pi.calibrate_nets(nets, 0.7)
    assert abs(sum(out.values())) < 1e-9
    assert sorted(out, key=out.get) == sorted(nets, key=nets.get)
    assert abs(out["A"] - 0.7 * 9.0) < 1e-9          # mean of input is 0
    print("[ok] calibration keeps league mean 0 and team order")


def test_walk_forward_no_leakage():
    """run_season's slope for season s must depend only on seasons < s."""
    seasons = list(range(2018, 2024))

    def build(perturb_season=None):
        rng = np.random.default_rng(7)
        sims = {s: _season(rng) for s in seasons}
        if perturb_season is not None:           # scramble that season's outcomes
            p, a = sims[perturb_season]
            sims[perturb_season] = (p, {t: -v * 5 for t, v in a.items()})
        teams_df = {s: pd.DataFrame({"TEAM_ID": range(30), "ABBR": TEAMS,
                                     "ACTUAL_NET": [sims[s][1][t] for t in TEAMS]})
                    for s in seasons}
        sched = pd.DataFrame({"HOME": TEAMS[:15], "AWAY": TEAMS[15:],
                              "SEASON_TYPE": "Regular Season"})
        data = types.SimpleNamespace(TEAMS=teams_df, GAMES={s: sched for s in seasons},
                                     ACTUAL_WINS={})
        return data, sims

    def run(perturb_season=None):
        data, sims = build(perturb_season)
        orig = ps.team_nets
        ps.team_nets = lambda d, s: (dict(sims[s][0]), 2.3, 41.0)
        try:
            hist, calib, out = {}, {}, {}
            for s in seasons:
                out[s] = ps.run_season(data, s, hist, calib)
        finally:
            ps.team_nets = orig
        return calib, out

    base, out = run()
    assert base["2018"]["slope"] == 1.0                 # nothing earlier to learn from
    assert base["2023"]["slope"] < 0.85, base["2023"]
    pert, _ = run(perturb_season=2021)
    for s in ("2018", "2019", "2020", "2021"):          # 2021's own slope unaffected
        assert pert[s] == base[s], (s, pert[s], base[s])
    assert pert["2022"] != base["2022"]                 # ...but later seasons see it
    df = out[2023]
    dev = (df.raw_net - df.raw_net.mean()).abs()      # shrinks toward the league mean
    assert (df.pred_net.abs() <= dev + 0.02).all()
    assert abs(df.pred_net.mean()) < 0.02
    print(f"[ok] walk-forward: slopes {[base[str(s)]['slope'] for s in seasons]}, "
          "no target-season leakage")


if __name__ == "__main__":
    test_recovers_overconfidence_slope()
    test_guards()
    test_calibrate_keeps_mean_and_order()
    test_walk_forward_no_leakage()
    print("\nall checks passed")
