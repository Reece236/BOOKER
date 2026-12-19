# Pre-registration: a flat first-season penalty for team-changers in the preseason engine

Frozen 2026-12-19, committed before the arm is run.

## Evidence read before freezing
Player level: players whose preseason team differs from last season's fall short of BOOKER-PROJ by 0.70
rating points [-1.03, -0.38] (n 491; BPM change -0.31 [-0.44, -0.19]); stayers +0.26; the same on
2026-27 to date (-0.73 [-1.48, +0.03], n 73). Team level: roster continuity predicts beating the
preseason forecast (+0.51 net per SD [+0.12, +0.91]; walk-forward -.037 [-.074, .000]). The earlier
engine arm that only scaled movers' OFFENSE did nothing (+.015 [-.021, +.053]). My probability this arm
passes: 35%.

## Change (arm P; flag `PRESEASON_MOVER_PEN=1`)
In `preseason.team_nets`, both arms: every player whose projected team for season s differs from his
team in s-1 gets delta_s added. delta_s is walk-forward: from player-seasons with outcome season t < s
(>= 500 minutes in t), residual = pure RAPM_t - (a + b x aged prior rating); delta = (mean residual of
movers - mean residual of stayers) / b x n_movers / (n_movers + 100), in rating points, where a mover
is defined the same way (preseason roster for t vs team in t-1). No penalty until three outcome
seasons exist (2018-2020 forecasts unchanged).

## Test and decision
`mover_penalty_test.py`: the engine's walk-forward pipeline, 270 team-seasons 2018-2026, arm P vs
shipped; wins error per 82; paired team-season bootstrap, 2,000 reps, seed 20261219, 90%. Reported:
delta_s by season; per-season differences. Ship only if the interval of RMSE(P) - RMSE(base) lies below 0.
