# Pre-registration: team-changers and young top-10 picks in BOOKER-PROJ

Frozen 2026-12-19, committed before the arms are run. From the talent-changer research
(`talent_changers.py`, `talent_changers_checks.py`).

## Evidence read before freezing (seen seasons; forecasts 2020-2026)
Deviation from BOOKER-PROJ, in rating points on the pure-RAPM yardstick and as a BPM change (two
yardsticks with independent noise), player-cluster bootstrap 90%:
- players whose preseason team differs from last season's: **-0.70 [-1.03, -0.38]** (n 491), BPM change
  -0.31 [-0.44, -0.19]; players who stay +0.26 [+0.05, +0.45]. Young movers -1.08, movers 30+ -0.96,
  top-third offense -0.79, the rest -0.67.
- top-10 picks forecast for their 2nd-4th seasons: **+0.76 [+0.12, +1.38]** (n 169), BPM change +0.87
  [+0.66, +1.08]. Picks 11-30: -0.36 [-0.81, +0.06] / +0.23. (This is why log(pick) failed on
  2026-12-15: the pattern is not monotone in the pick.)
- forward read on 2026-27 to date (373 games, pure RAPM so far, untouched by the analysis): movers
  -0.73 [-1.48, +0.03] (n 73), stayers +0.28; top-10 picks in seasons 2-4 +2.07 [+0.53, +3.73] (n 25).
My probability the primary arm passes: 45%.

## Change
Two features added to PROJ's ridge (same alpha, target, recalibration and remap):
- `moved`: 1 if the player's preseason team for season t+1 (`minutes_share.load(t+1)`, the roster the
  preseason engine uses) differs from his team in season t; 0 otherwise or if he is on no roster.
- `top10_young`: 1 if he was drafted in the top 10 and t is one of his first three seasons.
Flags `BOOKER_PROJ_MOVER`, `BOOKER_PROJ_TOP10`. Arms: MT (both; primary), M, T.

## Test
Walk-forward as PROJ builds itself; forecasts 2020-2026; pairs with >= 1,000 minutes in t and t+1;
Spearman with next-season pure RAPM and with next-season real +/-; paired player-cluster bootstrap,
2,000 reps, seed 20261219, 90%. Reported: arms M and T; movers-only, stayers-only, under-25; mean
deviation of movers and of young top-10 picks before and after.

## Decision
Ship arm MT as PROJ only if the 90% interval of rho(MT) - rho(base) excludes 0 on BOTH arbiters (all
players). If MT fails but M or T passes alone on both arbiters, that arm ships alone. Verdict at best
"validated on seen seasons; first forward test 2027" (the 2026-27 interim read above is recorded as
supporting, not as the test). An independent referee re-derives the result before merge.
