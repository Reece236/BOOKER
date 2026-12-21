# Pre-registration: TabM in place of the ridge, and a per-skill development model, in BOOKER-PROJ

Frozen 2026-12-20, committed before either arm's code is written or run.

Background. BOOKER-PROJ (walk-forward ridge, then residual calibration, then a linear remap) is level
with DARKO and LEBRON overall and behind DARKO under 25 (.35 vs .40 under 22, .38 vs .43 at 22-24).
Eight feature additions since October were null. Two questions remain: is the ridge leaving signal a
flexible tabular model would find, and does forecasting each skill's development separately (DARKO's
structure) close the gap for the young? These seven forecast seasons have been used for many tests;
anything here is at most "validated on seen seasons; first forward test 2027".

## Common test
Walk-forward exactly as `forecast/booker_projection.build`; forecasts for 2020-2026; players with 1,000+
minutes in both seasons (the 1,342 pairs of the 2026-12-19 tests). Arbiters: Spearman with next-season
pure RAPM and with next-season real +/-. Arm minus base; player-cluster bootstrap, 4,000 reps, seed
20261221; 90% and 95% intervals. Base must reproduce `cache/booker_proj.csv` exactly.

## Arm T: TabM (`BOOKER_PROJ_MODEL=tabm`)
The ridge is replaced by TabM (Gorishniy et al. 2024; `tabm` package, `TabM.make` defaults: 3 blocks,
width 512, dropout 0.1, k = 32), same features, same median fill and standardisation, same target
(standardised within the fold). AdamW, lr 2e-3, weight decay 3e-4, batch 256, loss = mean of the 32
heads' squared errors; early stopping on the most recent training season (patience 16, at most 300
epochs); prediction = mean of heads, averaged over 3 seeds (0, 1, 2). Calibration and remap unchanged.
No tuning: this configuration is run once.
Tail check (trees failed here before): over the test seasons, take each season's 20 highest base
forecasts; the arm's mean forecast for those players must be at least 90% of the base's.
Ship T only if the 95% interval of the difference excludes 0 on both arbiters, it improves in at least 5
of 7 seasons on each, and the tail check passes. A 50/50 blend of ridge and TabM predictions is
reported as description only. Prior that T ships: 10%.

## Arm D: per-skill development (`BOOKER_PROJ_DEV=1`)
New module `forecast/skill_dev.py`. Skills (all available 2015-2026): true_ast36, true_stl36,
true_blk36, true_reb36, true_create36, true_fta36, true_tov_pct, true_ft_pct, true_pf36 (pbp_skills);
shot_making, self_create, rim_rate, three_rate, true_3p, true_rim (shot_quality); box, usage, ts (season
box table).
For each skill and each feature season t, a ridge (alpha 5, standardised) forecasts the skill in t+1
from: its value in t, t-1 and t-2 (missing lags filled with the latest value, with missing flags), log
minutes in t, age-band dummies (<=20, 21, 22, 23, 24, 25-26, 27-29, 30-32, 33+), and age band x the
skill's within-season z-score. It is trained only on pairs whose outcome season is <= t.
`dev_k` = forecast minus current value. The deltas are combined into one number, `dev_value`: weights
from a ridge (alpha 10) of this season's BookerFormer rating on this season's standardised skills,
fitted on seasons <= t; `dev_value` = sum of weight x standardised delta, in rating points.
`dev_value` is added to the PROJ ridge's features (one new feature). Nothing else changes.
Ship D only if the 95% interval excludes 0 on both arbiters overall and it improves in at least 5 of 7
seasons on each. Secondary, reported, not deciding: the under-25 subgroup (the purpose of the arm); the
arm with all 18 deltas as separate features (`BOOKER_PROJ_DEV=2`); how well the skill forecasts
themselves beat "next season = this season" by age band. If only the under-25 read is positive, the
arm stays off and its 2027 forecasts are frozen for the forward test. Prior that D ships: 20%.

## Either way
Both results go in HANDOFF (null graveyard if null). The forecasts for 2026-27 from each arm are saved
beside `docs/proj_2027_forward_arms.csv` for the forward test.
