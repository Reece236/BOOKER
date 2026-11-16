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

### 2026-11-16 — Results
**G1 player game ratings: COMP worse -> reverted to all possessions.** 2024-25 + 2025-26, 45,196
next games. Possession-weighted squared error, primary target (next game, all stints): ALL 585.0,
COMP 661.7, COMP - ALL +76.7 [+36.2, +131.0]. Secondary (next game, competitive stints): ALL 645.3,
COMP 699.2, +53.9 [+19.7, +103.7]. Garbage-time possessions carry real information about players
(same direction as HANDOFF B1). Caveat, disclosed: the frozen predictor is an unshrunk mean, which
penalises the arm with fewer possessions; a shrunk version would need its own pre-registration.
`game_ratings.EXCLUDE_GARBAGE = False`; ratings rebuilt and identical to before the change.

**G2 deserved-win %: COMP better -> stays.** 2024-25 harness, 309 scored games (7.8% of FGAs in
garbage time). Log-loss: full 0.62270 (reproduces the v2 record), COMP 0.61351; COMP - full
-0.00919 [-0.01515, -0.00322]. Still worse than actual win % (+0.02661 [+0.00215, +0.04815]).

Not tested here and left as shipped (descriptive): "Shots vs opp" and the team shot ratings.
Script: garbage_time_test.py (G1), garbage_time_g2.py (G2).

### 2026-11-16 — Decision (Reece): keep garbage time excluded from player game ratings
This overrides the G1 decision rule above. Game ratings stay a display of competitive minutes
only (`game_ratings.EXCLUDE_GARBAGE = True`), knowing they predict the next game worse than the
all-possession version. Season ratings and every model input are unaffected (they never used
these game ratings).
