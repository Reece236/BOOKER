"""
Synthetic checks for the shot-predictability metrics (no cache needed).

Run from the `full_model/rapm` directory:
    python -m forecast.test_versatility
"""
import numpy as np
import pandas as pd

from . import versatility as vz

CELLS = pd.MultiIndex.from_product([["Mid-Range", "Restricted Area"], ["pullup", "driving", "jump"]])


def _shots(n_left, n_right, make_left=0.5, make_right=0.5, xfg=0.5, seed=0):
    rng = np.random.default_rng(seed)
    rows = []
    for n, side, mk in ((n_left, -1, make_left), (n_right, 1, make_right)):
        for _ in range(n):
            rows.append({"x": side * 120, "bucket": "pullup", "zone": "Mid-Range",
                         "made": int(rng.random() < mk), "xfg": xfg, "pts_val": 2})
    return pd.DataFrame(rows)


def test_side_bias():
    m = vz.player_metrics(_shots(180, 20), CELLS)
    assert abs(m["side_bias"] - 0.8) < 1e-9, m["side_bias"]
    m = vz.player_metrics(_shots(100, 100), CELLS)
    assert m["side_bias"] == 0.0
    m = vz.player_metrics(_shots(30, 20), CELLS)            # < MIN_DIR directional shots
    assert np.isnan(m["side_bias"])
    print("[ok] side_bias: 90/10 split -> 0.8, balanced -> 0, small sample -> NaN")


def test_side_eff_gap_sign():
    # strong side = left (more shots) and he's good there; bad going right
    m = vz.player_metrics(_shots(150, 60, make_left=0.6, make_right=0.3), CELLS)
    assert m["side_eff_gap"] < -30, m["side_eff_gap"]        # ~(0.3-0.6)*2*100 = -60
    m = vz.player_metrics(_shots(150, 60, make_left=0.4, make_right=0.6), CELLS)
    assert m["side_eff_gap"] > 0
    print("[ok] side_eff_gap negative when worse on the weak side")


def test_entropy():
    assert abs(vz.entropy_norm([5] * 6) - 1.0) < 1e-12
    assert vz.entropy_norm([30, 0, 0, 0, 0, 0]) == 0.0
    assert 0 < vz.entropy_norm([20, 5, 1, 0, 0, 0]) < 1
    print("[ok] diet entropy: uniform = 1, single cell = 0")


def test_bh_fdr():
    q = vz.bh_fdr([0.01, 0.04, 0.03, 0.20])
    assert np.allclose(q, [0.04, 0.0533333, 0.0533333, 0.20], atol=1e-6), q
    print("[ok] Benjamini-Hochberg q-values")


if __name__ == "__main__":
    test_side_bias()
    test_side_eff_gap_sign()
    test_entropy()
    test_bh_fdr()
    print("\nall checks passed")
