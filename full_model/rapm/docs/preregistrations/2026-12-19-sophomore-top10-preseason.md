# Pre-registration: second-year top-10 picks in the preseason engine

Frozen 2026-12-19, committed before the engine change is run. Part of the team-miss research
(`docs/research/2026-12-19-team-miss-priors.md`).

## Evidence read before freezing (so this is a test of the implementation, on seen seasons)
- Team level (`team_miss_explore.py`): projected share of second-year top-10 picks predicts beating the
  preseason forecast, +0.67 net per SD [+0.29, +1.08]; added to the walk-forward map it lowers net RMSE
  by .062 [.019, .108] (n 180). The betting market misses the same teams (+1.1 wins per SD [+0.3, +1.9]),
  so it is a development effect, not a BOOKER quirk.
- Player level (`team_miss_aging.py`): second-season top-10 picks beat the engine's aged rating by +0.42
  pure-RAPM points [+0.13, +0.71], n 78, positive in 8 of 9 seasons; pure RAPM moves .37 per rating
  point, so about +1.1 rating points. Picks 11-30 in their second season: -0.23 [-0.49, +0.03].
- Already shipped elsewhere: the in-season filter adds SOPH_TOP10_BUMP = +1.37 to these players' prior
  (2026-11-11 plan, selected on 2020-23, tested on 2024-26).

## Change
In `forecast/preseason.team_nets`, both arms (ridge and BookerFormer): add **+1.37** rating points (the
constant already shipped in the in-season filter; not re-tuned here) to every player in his second NBA
season who was drafted in the top 10 (draft year = season - 2; `cache/draft_history.csv`, name join as
`sequential._draft_picks`). Nothing else changes; the walk-forward shrink and band calibration run as
usual on the bumped nets.

## Test
`soph_preseason_test.py`: the engine's own walk-forward pipeline (team nets -> walk-forward shrink ->
wins = k x net + c) for 2018-2026 with the bump at 0 and at +1.37; error = projected minus actual
wins, per 82 games. Paired team-season bootstrap of RMSE(bump) - RMSE(0), 2,000 reps, seed 20261219,
90%. Reported only: bumps +0.7 and +2.0; per-season differences; the same on teams with any second-year
top-10 share vs none.

## Decision
Ship +1.37 as the engine default only if the 90% interval lies below 0. Verdict at best "validated on
seen seasons; first forward test 2027" (2026-27 second-year top-10 picks are the 2025 draft; their teams'
frozen shares are in `docs/roster_features_2027.csv` after this change adds the column).
An independent referee re-derives the result before merge.
