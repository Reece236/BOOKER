# Pre-registration: an empirical age correction in the preseason engine

Frozen 2026-12-19, committed before the arm is run. From the outside-research memo
(`docs/research/2026-12-19-why-teams-miss-projections.md`, hypothesis 3: "age curve too flat at both
ends") and our own description (`team_miss_aging.py`): against the engine's quadratic curve, ages 22-23
did better (+0.17 pure-RAPM points [+0.03, +0.31]) and 33+ worse (-0.22 [-0.38, -0.05]); older rosters
miss low for us (-1.4 wins per SD) and for the market (-1.9). My probability the arm passes: 15%.

## Change (arm A; flag `PRESEASON_AGE_FIX=1`)
For season s, every rated player gets delta(bucket of his age in s) added in both arms. Buckets: <= 21,
22-23, 24-26, 27-29, 30-32, 33+. delta is estimated walk-forward from player-seasons with outcome
season t < s (>= 500 minutes in t): residual = pure RAPM_t - (a + b x aged prior rating), a and b fit on
those rows; delta = (mean residual in the bucket / b) x n / (n + 100), in rating points. No correction
until three outcome seasons exist (2018-2020 forecasts unchanged).

## Test and decision
`age_curve_test.py`: the engine's walk-forward pipeline, 270 team-seasons 2018-2026, arm A vs shipped;
wins error per 82; paired team-season bootstrap, 2,000 reps, seed 20261219, 90%. Reported: delta by
bucket and season; per-season differences; the older-roster coefficient before and after.
Ship only if the interval of RMSE(A) - RMSE(base) lies below 0.
