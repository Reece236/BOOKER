# Who deviates from expectation, and where we fail to see it coming: results

2026-12-19. Priors: `2026-12-19-talent-changers-priors.md` (committed first). Scripts:
`talent_changers.py`, `talent_changers_checks.py`; engine and forecast arms each under a frozen plan.
1,991 player-seasons (558 players), forecasts made after 2019-2025 for the next season; 90% intervals,
players resampled. Expectation = BOOKER-PROJ. Deviations are in rating points (pure-RAPM yardstick) and
as a BPM change (box yardstick, given the forecast and this season's BPM). A direction is only called
real when both yardsticks agree.

## 1. How much of a deviation is real
A player's next-season pure RAPM misses the forecast by 4.2 rating points (SD), in every group (3.96 to
4.43): one season of lineup data is mostly noise. The part that is still there the season after is
**2.1 rating points [1.9, 2.3], 26% of the variance [21%, 31%]**. The two yardsticks agree at r .38 in
the same season. Our stated rating sd does not rank the size of the deviation (rank correlation -.03
RAPM, +.07 box): the bands carry no information about who will move.

## 2. Where the real deviations are largest (lasting SD, rating points; share of the deviation that lasts)

| player type (at forecast time) | n | lasting SD | share that lasts |
|---|---|---|---|
| rating rose 1.5+ last season | 181 | 2.95 [2.23, 3.56] | 49% |
| top-10 picks, forecast for seasons 2-4 | 169 | 2.87 [2.22, 3.38] | 52% |
| forecast for 2nd season | 177 | 2.81 [2.25, 3.33] | 49% |
| usage 25%+ | 368 | 2.67 [2.20, 3.07] | 40% |
| age 21 and under | 292 | 2.61 [2.05, 3.09] | 40% |
| bottom-5 team | 358 | 2.60 [2.06, 3.02] | 37% |
| minutes down 40%+ last season | 134 | 2.53 [1.72, 3.13] | 33% |
| all players | 1,991 | 2.13 [1.89, 2.34] | 26% |
| changed teams | 619 | 1.82 [1.21, 2.25] | 18% |
| high 3-point rate | 664 | 1.59 [0.99, 2.03] | 15% |
| age 30-32 | 259 | 1.59 [-0.30, 2.24] | 13% |
| age 33+ | 142 | about 0 [-1.9, +1.5] | none |

Read: we fail to see changes coming in first- and second-year players, lottery picks through year
four, players already on the rise, and high-usage players. For shooters, team-changers and players over
30 a surprise season is mostly noise and does not last (for 33+, none of it does).
Against the priors: S1 (young larger) holds, 2.6 vs 1.9 for ages 27-29, ratio 1.4; S2 (low-minute
players) is wrong, their deviations are no larger and no less real; S3 (team-changers larger) is wrong,
theirs last LESS; S5 (high usage) holds against my 25%; S6 (bands do not track) holds.

## 3. Where the forecast is wrong on average

| player type | n | RAPM yardstick (rating pts) | BPM change | both agree |
|---|---|---|---|---|
| **changed teams (known before the season)** | 491 | **-0.70 [-1.03, -0.38]** | -0.31 [-0.44, -0.19] | yes |
| stayed | 1,413 | +0.26 [+0.05, +0.45] | +0.13 [+0.04, +0.21] | yes |
| movers 25 and under | 142 | -1.08 [-1.62, -0.48] | +0.02 [-0.24, +0.29] | no |
| movers 30 and over | 152 | -0.96 [-1.60, -0.35] | -0.50 [-0.69, -0.30] | yes |
| **top-10 picks, seasons 2-4** | 169 | **+0.76 [+0.12, +1.38]** | +0.87 [+0.66, +1.08] | yes |
| picks 11-30, seasons 2-4 | 258 | -0.36 [-0.81, +0.06] | +0.23 [+0.04, +0.40] | no |
| stars (rating top 10%) | 201 | +0.68 [+0.07, +1.26] | +0.48 [+0.16, +0.78] | yes |
| age 30-32 | 259 | -0.43 [-0.85, +0.01] | -0.37 [-0.53, -0.21] | yes (RAPM touches 0) |
| age 33+ | 142 | -0.44 [-0.96, +0.09] | -0.40 [-0.67, -0.17] | yes (RAPM touches 0) |
| age 21 and under | 292 | +0.17 [-0.29, +0.59] | +0.68 [+0.51, +0.85] | box only |
| rating rose 1.5+ | 181 | +0.89 [+0.38, +1.41] | -0.11 [-0.39, +0.18] | no |
| rating fell 1.5+ | 81 | +0.83 [+0.02, +1.60] | +0.65 [+0.31, +0.98] | survivor bias (66% play again vs 79%) |

Box-only patterns (bigs, non-shooters, high usage, bottom-5 teams read high; shooters and top-5 teams
low) are the box metric's taste, not a change: the RAPM yardstick does not show them.
Against the priors: D1 (young lottery picks) holds; D2 (33+) holds in sign; D3 holds and is wider than
predicted: ALL team-changers fall short, not only high-offense ones; D4, D7, D8 do not show; D5 is
wrong as written (risers do not fall short); D6 (bigs vs guards) does not show.

**Forward read, 2026-27 to date** (373 games, pure RAPM on this season's stints, never used above):
team-changers -0.73 [-1.48, +0.03] (n 73) against stayers +0.28; top-10 picks in seasons 2-4 +2.07
[+0.53, +3.73] (n 25). Both repeat. Stars -0.2 [-2.0, +1.7] and 30+ +0.2 [-0.8, +1.2] say nothing yet.

## 4. Teams
No type of team is reliably harder to forecast. The size of a team's miss has rank correlation .03 with
our band width, .05 with an uncertainty built from the player types above, and .13-.15 with the share
of minutes going to rookies or one star. Older teams miss by a little less overall but vary more on
availability (+.19). A constant band is as good as anything we can build.
