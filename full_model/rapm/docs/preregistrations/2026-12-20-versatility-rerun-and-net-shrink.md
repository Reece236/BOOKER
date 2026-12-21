# Pre-registration: shot-predictability playoff test (corrected re-run) and team-net shrinkage on the current engine

Frozen 2026-12-20, committed before either run on this machine.

Both ideas come from a cloud session that worked on a branch forked from main as of 2026-10-07
(`claude/team-model-minutes-logic-cuez6s`, commits 0659390 and 55cd121, never merged). Its results were
seen before this plan was written, so nothing here is a first look: part 1 is a corrected reproduction,
and part 2 is a first test on the current engine.

## 1. Shot predictability and the playoffs (reproduction with four corrections)
Question: do scorers with a predictable shot profile lose more in the playoffs than their regular
season says? Features are the four the earlier run fixed: `side_bias`, `side_eff_gap`, `diet_entropy`,
`creator_load` (definitions in `forecast/versatility.py`, unchanged).
Corrections to the earlier run:
1. One baseline: the expected-make model is fitted on the regular season and applied to that season's
   playoff shots (the earlier run fitted the playoffs separately, so the two shot-making numbers had
   different baselines).
2. Age is a control in both tests (the earlier plan said so; the code did not).
3. 90% intervals from a bootstrap that resamples players (2,000 reps, seed 20261220), not p-values.
4. Results are written to `docs/research/versatility_test.json`.
Tests: A, career playoff-minus-regular rating gap (dashboard `playoffSplit`) on career-average feature,
controlling for regular rating and age, weighted by playoff games. B, playoff-minus-regular points over
expected per 100 shots on that season's feature, controlling for regular shot-making and age, weighted
by playoff shots.
Decision: a playoff adjustment is considered only if, in test A, a feature with year-to-year r >= .40
has a 90% interval excluding 0, |effect| >= 0.5 rating points per SD, and the same sign with any one
season left out. Otherwise: null, recorded in HANDOFF, no model change, no player-page row. Test B is
description only. Prior that anything passes: 5%.

## 2. Shrinking preseason team nets toward the league mean (current engine)
The earlier session saw actual net move about 0.7 per forecast point on the October engine and shipped
a walk-forward shrink on its branch. On the current engine the slope measured on 2026-12-19 was .95.
Test: for each season s in 2021-2026, slope b_s = regression of actual net on forecast net over seasons
before s (`cache/preseason_all.csv`), clamped to [0.5, 1.0]; arm net = league mean + b_s x (net - mean).
Arbiter: net RMSE, arm minus base, 90% interval resampling team-seasons within season (4,000 reps, seed
20261220). Ship only if the interval lies below 0. Prior: 10%.
