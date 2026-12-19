# Pre-registration v2: offseason movers and young top-10 picks, in PROJ's calibration step

Frozen 2026-12-19, committed before the arm is run. Follows the referee's report on v1
(`docs/research/2026-12-19-referee-proj-mover-top10.md`: STANDS WITH FIXES).

## What the referee found (accepted)
- v1 passed its frozen rule but only just: pure RAPM +.0025, 90% [+.0002, +.0048], 95% [-.0003, +.0053];
  real +/- +.0034, 95% [+.0007, +.0062]; not distinguishable with seasons as the unit.
- The v1 `moved` flag compared the preseason team with the team a player had the MOST minutes for the
  year before, so 70 of 314 flagged players (22%) were deadline trades who had not moved in the
  offseason. They deviate +0.29; the 244 real offseason movers deviate -0.79.
- Historical and live rosters flagged different populations.
- The ridge removed only 24% of the mover gap and 9% of the top-10 excess because 40% of its target is
  next season's BookerFormer rating; the calibration step is the direct place for a level correction.
- The two features were chosen after reading 36 groups on these seven seasons: any result here is
  "validated on seen seasons, selected on them". The clean forward test is the 2027-28 forecast.
v1 does not ship.

## Change (arm C2; flag `BOOKER_PROJ_CAL2=1`)
Two indicators added to PROJ's residual-calibration features (CFEATS), nothing added to the ridge:
- `moved_off`: the team of the player's first game-day roster row in season t+1 differs from the team of
  his last roster row in season t (`cache/seq_players_{season}.parquet`), and that first row is within 14
  days of the season's first game; 0 otherwise. The same rule is used for history and for the live
  season, so training and live flag the same population.
- `top10_young`: drafted top 10 and t is one of his first three seasons (as v1).

## Test
As v1 (walk-forward, forecasts 2020-2026, >= 1,000 minutes both seasons, Spearman with next-season pure
RAPM and real +/-), player-cluster bootstrap with 4,000 reps, seed 20261220.

## Decision (stricter than v1, because the seasons are spent)
Ship C2 only if (a) the 95% interval of rho(C2) - rho(base) excludes 0 on both arbiters, (b) it improves
in at least 5 of the 7 forecast seasons on each arbiter, and (c) at least half of the offseason-mover
gap (movers minus stayers, pure-RAPM yardstick) is removed. Otherwise both flags stay off and the two
patterns are frozen for the forward test on the 2027-28 forecast. Whatever the outcome, the write-up
says: selected on these seasons from 36 groups.
