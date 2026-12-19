# Pre-registration: a team-changer's offense in the preseason engine

Frozen 2026-12-19, committed before the engine arm is run.

## Evidence read before freezing
Player level, 1,748 pairs (>= 1,000 min both seasons, rating seasons 2017-25), 478 team-changers
(`team_miss_explore.py` and the control run recorded in the results note):
- next-season O-RAPM per point of offensive rating: .44 for players who stay, .30 for players who move;
  slope change -.137 [-.210, -.066]; with age, age squared, rating x age, minutes and minutes change
  controlled, -.153 [-.225, -.074]. In the season the rating was measured the two groups are alike
  (.57 vs .52), so the rating is not worse for movers; it travels worse.
- it sits in the top third of offense: stayers 2.89 -> 1.56 next season, movers 2.46 -> 0.83; the lower
  two thirds are the same for both groups.
- defense does not show it (+.06 [-.03, +.16]).
Team level (contradicting): projected imported offensive value does not predict the forecast miss
(+0.11 net per SD [-0.32, +0.56]); retained offense is the part that looks over-credited.
My probability that the arm below passes: 20%.

## Change (arm M; flag `PRESEASON_MOVER_OFF=1`)
In `preseason.team_nets`, for every player whose projected team in season s differs from his team in
s-1, add (lambda_s - 1) x impact_off (BookerFormer offense, row s-1) to his value in both arms.
lambda_s = (slope of next-season O-RAPM on offense for movers) / (the same for stayers), from player
pairs whose outcome season is before s, pooled; lambda_s = 1 (no change) until three outcome seasons
exist (so 2018-2020 forecasts are unchanged), and lambda_s is clipped to [0.4, 1.0]. Linear in the
rating, both signs: the top-third pattern is not used, to keep one free quantity.

## Test
`mover_offense_test.py`: the engine's walk-forward pipeline (as `soph_preseason_test.py`), 270
team-seasons 2018-2026, arm M vs the shipped engine; wins error per 82; paired team-season bootstrap,
2,000 reps, seed 20261219, 90%. Reported: lambda_s by season; per-season differences; teams above and
below the median imported offensive value.

## Decision
Ship only if the 90% interval of RMSE(M) - RMSE(base) lies below 0. Otherwise the engine is unchanged
and the player-level result is recorded as a description for the trade tools (a mover's offense, not a
team forecast input).
