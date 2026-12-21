# Context-neutral ratings (coach and lineup fit as separate effects): stage 1 result

2026-12-21. Plan: `docs/preregistrations/2026-12-21-context-neutral-ratings.md` (frozen first). Code:
`context_neutral_test.py`; numbers: `docs/research/context_neutral_test.json`. Verdict: **failed**. The
ratings do not change and stage 2 (BookerFormer) is not started.

## What was done
For each season 2020-2025, a lineup regression on that season and the two before it, twice: players
only (standard), and players + one effect per coach + the lineup-fit term (neutral). Then each player's
next season was forecast from the standard rating, the neutral rating (A1), neutral + his next coach's
effect (A2, the primary arm) and A2 + his fit with his next team's top lineup (A3). 1,155 player-seasons
with 1,000+ minutes in both seasons, 197 of them offseason movers. 90% intervals, players resampled.

## Result (Spearman with next season, arm minus standard)

| arm | group | pure RAPM | real +/- |
|---|---|---|---|
| A2 neutral + next coach | movers (197) | -.070 [-.122, -.016] | -.011 [-.061, +.044] |
| A2 | stayers (958) | -.034 [-.053, -.016] | -.036 [-.057, -.016] |
| A1 neutral alone | all | -.038 [-.055, -.021] | -.038 [-.057, -.020] |
| A3 A2 + fit with next team | movers | -.047 [-.136, +.045] | -.048 [-.140, +.047] |
| A3 | all | -.029 [-.057, -.002] | -.020 [-.048, +.009] |

Taking coach and fit out of a rating makes it a worse forecast of the player's next season, for
stayers in all six seasons and for movers too. Changing the coach penalty (1x, 16x) does not help.

## The parts themselves
- Coach effects: SD 0.40 to 0.52 points per 100 across coaches (largest about 1 point), which is 0.08
  rating points per player.
- Fit coefficient 0.81 to 0.95 inside the window; a player's marginal fit on a new top lineup has SD 2.1
  rating points, far too large to be believable as a forecast input (A3 moves ratings a lot and gains
  nothing).
- Neutral and standard ratings correlate .94 to .96; the typical shift is 0.6 rating points.
- Mover-minus-stayer forecast gap: -1.03 [-1.48, -0.56] standard, -0.88 [-1.32, -0.43] under A2. Fifteen
  percent smaller, intervals overlapping almost entirely.

## Reading
What the regression calls "fit" and "coach" is mostly either the player's own value (his skills make
lineups fit, and that goes with him) or noise: splitting one noisy number into three makes each part
noisier. The movers' shortfall is not explained by context that was credited to them.

## Priors scored
A2 passes (15%): no. A2 positive among movers on both arbiters (50%): no, negative on both. Coach SD
under 0.5 (70%): yes in four of six windows. Neutral vs standard above .97 (80%): wrong, .94 to .96.
Mover gap shrinks by a quarter (25%): no, 15%.
