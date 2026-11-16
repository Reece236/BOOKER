# Pre-registration: garbage time in per-game scores (shipped first, tested after)

Frozen 2026-11-13. Reece chose to ship first and test after. Shipped: per-game numbers drop
garbage time, defined as leverage < 0.15 (forecast.leverage, the replacement-level cut):
player game ratings (stints), deserved-win %, "Shots vs opp" and team shot ratings (plays).
Box score totals (PTS, xPTS, four factors, per-player xPTS) stay full-game.
Garbage share: 4.6-6.2% of possessions per season 2018-26; 9.3% of 2026-27 FGAs so far.
Live shot-level leverage uses home court only for the pre-game edge (stint leverage uses the
sequential filter's pre-game margin when available).

## G1 player game ratings (2024-25 and 2025-26, regular season)
Per player-game, dev = his lineups' net per 100 minus what the ten players + home court predict
(game_ratings act - exp), computed two ways: all stints (ALL) and competitive stints (COMP).
Predictor: possession-weighted mean dev over his previous 10 games, each way.
Target (primary): next game's dev on ALL stints, possession-weighted squared error.
Secondary (reported): next game's dev on COMP stints.
Paired difference COMP - ALL, 95% CI from a game bootstrap (2000 reps).

## G2 deserved-win % (2024-25, the deserved-win v2 harness)
v1 deserved-win with garbage-time shots and free throws dropped vs v1 full-game, as predictors of
second-half games (same split, logistic fit, log-loss). Paired difference, game bootstrap CI.

## Decision
A component passes if its COMP - ALL difference has CI upper < 0, and stays as shipped.
If the CI includes 0 it stays (it is descriptive and no worse), with the result noted.
If COMP is worse (CI lower > 0) it is reverted to all possessions.

---
