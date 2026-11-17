# Pre-registration: should the live in-season rating move next-season projections?

Frozen 2026-11-17, before any test data is scored.

## Question
Forward projections (seasons after the current one; they drive draft value, trade and leaderboard
forward rows) are built from the preseason BOOKER-PROJ and aged. They ignore the in-season filter
(forecast.sequential). Does adding the filter's in-season MOVE improve the next-season forecast?

## Arms (current season t, target season t+1)
- A (shipped): BOOKER-PROJ for season t (booker_proj.csv) + the export aging step
  (_curve(age+1) - _curve(age), AGE_RISE -0.047 / AGE_DECL -0.040, age from player_grades season t).
- B: A + w x (filter o+d entering the cut date - filter o+d at opening night) of season t.
Cut date: the median game date of season t (primary); the 25% date (reported).
Players: a BOOKER-PROJ row for t, a filter row before the cut, and the target observed.

## Judges (HANDOFF section 4 neutral arbiters)
Next-season pure RAPM (cache/pure_rapm.csv, minutes >= 500) and next-season real +/- per 100
(cache/lineup_context.csv, poss >= 1000). Spearman rho per season, averaged over seasons.

## Fitting and test
w from {0, .25, .5, .75, 1, 1.5}, chosen on t = 2021-2023 (targets 2022-24) by mean pure-RAPM rho.
Test on t = 2024, 2025 (targets 2025, 2026): rho(B) - rho(A), 95% CI by resampling players within
season (2000 reps).

## Decision
Ship B only if w > 0 AND the pure-RAPM difference has CI lower bound > 0 AND the real +/-
difference is also positive (same sign). Otherwise projections stay as they are.

---

### 2026-11-17 — Result: FAIL (pure-RAPM CI includes 0). Projections unchanged.
w = 1.0 chosen on 2021-23 (train mean pure-RAPM rho .400 at w 0 -> .422 at w 1).
Test 2024-25 (targets 2025-26; ~260 players per season), mid-season cut:
pure RAPM t+1 rho A .380, B .413, diff +.033 [-.007, +.075];
real +/- t+1 rho A .302, B .350, diff +.048 [+.010, +.086].
25% cut: pure +.021 [-.011, +.053]; real +/- +.034 [+.006, +.064].
Both judges point the same way and real +/- clears, but the primary judge's CI includes 0, so
the rule says no. Worth re-running when 2026-27 completes (one more test season).
Script: live_rating_proj_test.py.
