# Pre-registration: coach ratings

Frozen 2026-12-20, committed before any rating is computed.

## What a coach rating is here
For each team-season 2018-2026: the team's actual offense and defense per 100 possessions, minus what
its players' ratings from the season before predict at the minutes they actually played (the "team
residual" of `team_miss_carryover.py`, part B; injuries are therefore not in it). A coach's rating is
the average residual of the teams he opened a season with, shrunk toward zero for how few seasons he
has: offense, defense, and total (their sum), in points per 100, each with a 90% interval.

## What it cannot be (stated before looking)
- Players' ratings already contain what their coach did for them last season. The residual therefore
  measures a team doing better than its players' own recent past, not the coach's whole value. A coach
  who has made the same roster good for years gets little credit.
- A coach and his franchise (front office, roster, health staff, altitude) are tangled whenever he has
  coached one team. Only coaches who moved separate the two, and there are about 22 moves.
- Mid-season changes: a season counts for the coach who opened it, weighted by the share of games he
  coached; seasons where he coached under half the games are dropped.

## Model
y(coach, season) ~ Normal(theta_coach, sigma^2 / weight); theta_coach ~ Normal(0, tau^2). sigma and tau
by maximum likelihood; the rating is the posterior mean, the interval is +/- 1.645 posterior sd. Fitted
separately for offense, defense and total.

## Tests, in order of how much they decide
1. **Walk-forward (primary).** For each season s in 2020-2026, fit the model on seasons before s only,
   and compare each coach's rating with his team's residual in s. Report the slope and correlation with
   90% intervals (teams resampled, 2,000 reps, seed 20261222), for defense, offense and total, for
   (a) all coach-seasons with a prior rating, (b) same team as his last season, (c) his first season
   with a new team.
2. **Variance share.** tau^2 / (tau^2 + sigma^2) with a 90% interval from resampling coaches.
3. **Engine arm.** Add the walk-forward total rating to the preseason net forecast
   (`cache/preseason_all.csv` pred_net; coefficient 1, since the rating is already shrunk) and compare
   net RMSE over 2020-2026; interval from resampling team-seasons within season (4,000 reps).

## Decisions
- The ratings are published on the Research page in every case, with intervals and the limits above.
- Label: "validated on seen seasons; first forward test 2027" for a side only if test 1(a)'s slope has
  a 90% interval above 0 for that side; otherwise "description only".
- "The rating follows the coach, not the franchise" may be said only if test 1(c)'s interval is above 0.
- The preseason engine changes only if test 3's interval lies below 0 (switch `PRESEASON_COACH`,
  default off otherwise).
- Ratings through 2025-26 are frozen to `docs/coach_ratings_2027.csv` for the forward test on 2026-27.

## Priors
Defense passes 1(a): 60%. Offense passes 1(a): 20%. 1(c) point estimate positive for defense: 55%;
interval above 0: 15%. Engine arm ships: 15% (the related defensive-residual input was -0.077 net RMSE
[-0.161, +0.007] on 2026-12-19).
