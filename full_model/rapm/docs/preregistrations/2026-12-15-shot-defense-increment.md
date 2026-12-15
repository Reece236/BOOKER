# Pre-registration: does shot-outcome defense add to BOOKER's defense rating?

Frozen 2026-12-15, committed before any script for this test is written or run. Reece asked about a
tracking-based play-type thread; the follow-up is the one tracking-era lead we have.

## Why
The 2025-26 tracking test (`tracking/test_defense.py`, Nov 5; `cache/tracking_2026/results.json`)
FAILED its pre-registered rule: defender geometry added nothing over shot location (M2 - M1 dR2 CI
spans 0). Its side result M0, a shot-level ridge crediting the five on-floor defenders for the actual
points on each shot (shooter controlled), predicted later-season defensive RAPM beyond BOOKER's live
defense: dR2 +.061 [.017, .130], n 213 players, 95%, within one season (Jan-Mar -> Mar-Apr 2026).
M0 does not need tracking: the five defenders come from lineups. `cache/shot_defense.csv` builds the
same kind of rating from play-by-play for 2015-2025 (`def_rapm`, RAPM-adjusted points saved per 100
allowed shots). The related prior nudge (`BF_DEF_NUDGE`) hurt BookerFormer at 1.0 and is off
(2026-10-22); this test asks a different question (an added predictor for next season), with
BOOKER's defense after the 2026-12-15 O/D prior fix as the baseline.

## Data
Player-seasons t = 2017..2025 with >= 1000 minutes in t and t+1 (benchmarks convention).
- Baseline: BOOKER `impact_def`, row t (`booker_bookerformer_ratings.csv`, post-fix).
- Candidate: `def_rapm`, season t (`cache/shot_defense.csv`), as built at its Oct 22 commit; players
  without a row are dropped from the test (reported).
- Targets: next-season prior-free D-RAPM (`cache/od_rapm.csv`, d_rapm t+1; PRIMARY) and next-season
  raw on-court defense (points allowed per 100 while on the floor vs league, as in
  `od_arbiter_check.py`; the gap-ridge-free check).

## Test
1. Combined predictor, walk-forward: for target season t+1, standardize both inputs within season;
   fit target ~ a + b1 z(BOOKER def) + b2 z(def_rapm) on pairs with t+1 < this one; score
   combo = b1 z(BOOKER) + b2 z(def_rapm) on season t. First scored t = 2019 (two training seasons).
2. Primary statistic: Spearman(combo, D-RAPM t+1) - Spearman(BOOKER def, D-RAPM t+1), pooled over
   scored seasons; paired player-cluster bootstrap, 2,000 reps, seed 20261215, 90% interval.
3. Secondary: the same against raw on-court defense t+1; the dR2 of adding z(def_rapm) to
   z(BOOKER def) (OLS, pooled, same bootstrap); per-season differences; b2 by season.

## Decision
- PASS if the primary 90% interval lies above 0 AND the raw on-court point is >= 0. A pass does NOT
  ship anything by itself: it licenses a separate frozen test of def_rapm as a BOOKER-PROJ feature.
- Otherwise: recorded as null; M0's within-season result stays an unreplicated side finding.
- Verdict words: these seasons' defensive outcomes have been read (the DEF_NUDGE re-gate, the O/D fix,
  benchmarks), so a pass is "validated on seen seasons"; the forward test is ratings through 2026 vs
  2026-27 defense, which needs a 2026 `shot_defense.csv` build first (2026 pbp), frozen before any
  2026-27 D-RAPM is computed.

---

### 2026-12-15 — Result: null

`shot_defense_test.py` (cache/shot_defense_test.json). 1,749 pairs (all have a shot_defense row), 1,342
scored (rating seasons 2019-25), walk-forward combo vs BOOKER defense alone, 90%:

| target (next season) | BOOKER | combo | combo - BOOKER |
|---|---|---|---|
| D-RAPM (primary) | .429 | .427 | -.002 [-.008, +.004] |
| raw on-court defense | .370 | .368 | -.002 [-.008, +.004] |

dR2 of adding def_rapm: .0017 [.000, .006] (D-RAPM), .0018 [.000, .007] (on-court). Fitted weight on
def_rapm .06-.14 against .64-.70 on BOOKER, every season. Not distinguishable at this sample size; the
rule fails. Across seasons, shot-outcome defense carries almost nothing BOOKER's post-fix defense does
not already have. The Nov 5 within-season M0 result (dR2 .061, against the pre-fix live defense, one
season split in two) does not carry over to next-season prediction.
