# Pre-registration: separate weights for young players in BOOKER-PROJ

Frozen 2026-12-15, committed before the arm is run. Follows the draft-slot test (no ship) and an
exploratory error check (`young_error_check.py`, cache/young_error_check.json), which READ these
seasons' outcomes: DARKO ranks next-season pure RAPM better than PROJ in every young group (age < 22
.397 vs .350; 22-24 .430 vs .382; young 250-999 min .311 vs .259) and is level or behind from age 25.
Hypothesis: one set of ridge weights for everyone over-trusts a young player's lineup rating and
under-uses the box-score skills that develop.

## Change (arm C; arm A = PROJ as shipped)
Add to PROJ's FEATS: the three draft terms of the previous plan (`young`, `young_lpick`, `young_yp`)
plus `young x f` for f in impact_off, impact_def, imp_prev, h2_impact, shot_making, self_create,
true_create36, true_stl36, true_blk36, true_reb36, true_tov_pct, usage, age. Same ridge (alpha 10,
standardized), target, residual recalibration and remap. Flag `BOOKER_PROJ_YOUNG=1`.

## Test
Walk-forward forecasts 2020-2026, Spearman, paired player-cluster bootstrap, 2,000 reps, seed
20261215, 90%.
- **Primary:** young (age < 25 in season s), >= 250 min in s and >= 500 min in s+1, vs next-season pure
  RAPM.
- Secondary: the same group vs next-season real +/-; young with >= 1000 min both seasons.
- Guard: all players, >= 1000 min both seasons, both arbiters.

## Decision
Ship arm C as PROJ only if the primary 90% interval lies above 0, the young real +/- point is >= 0, and
both guard points are >= -.002. Because the hypothesis came from reading these seasons, a pass is at
most "validated on seen seasons; first forward test 2027", and the forward test on 2026-27 outcomes is
the one that counts.

---

### 2026-12-15 — Result: no ship

`young_proj_test.py` (cache/young_proj_test.json). Arm A reproduces production exactly. rho(C) - rho(A), 90%:

| group | n | vs next pure RAPM | vs next real +/- |
|---|---|---|---|
| young (< 25), >= 250 / 500 min (primary) | 937 | -.0036 [-.0085, +.0015] | -.0026 [-.0075, +.0023] |
| young, >= 1000 both | 534 | -.0040 [-.0115, +.0036] | -.0017 [-.0090, +.0058] |
| all, >= 1000 both (guard) | 1,342 | -.0033 [-.0067, +.0003] | -.0026 [-.0060, +.0009] |

Not distinguishable at this sample size, every point slightly worse: the extra interactions overfit.
Separate young weights do not close the young-player ranking gap to DARKO.
