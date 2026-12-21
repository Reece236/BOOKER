# Pre-registration: player ratings with coach and lineup fit taken out, then added back (stage 1)

Frozen 2026-12-21, committed before the model is written or run.

## Question
Today a stint's margin is explained as the sum of ten player ratings, so whatever the coach or the
combination of players adds is credited to the players. If part of a rating is really context, a
player who changes teams should be forecast better by a rating with the context removed plus the new
team's context. Team-changers fall about 0.9 rating points short of forecast relative to stayers, and
the skills atlas says the loss is role, not skill. Stage 1 tests the idea in the plain lineup
regression; BookerFormer is touched only if it passes.

## Model (per feature season t; window t-2..t; forecasts for 2021-2026, t = 2020..2025)
Stints and margins as `forecast/lineup_fit.py` uses them (`wowy_stints`, luck-adjusted, garbage time
out, lag-1 skill profiles). Weighted ridge on margin per 100, weight = possessions x (1, 0.7, 0.5) for
seasons t, t-1, t-2.
- **Base S:** players only, penalty 2800 (`arbiters.ALPHA`).
- **Arm N:** players (penalty 2800) + one effect per coach (home minus away; the coach who opened that
  team's season; penalty 4 x 2800, i.e. a prior sd half a player's) + own-side lineup fit (F(home) -
  F(away) from the fit model trained only on seasons <= t, `lineup_fit_wf_v2_lag1_{t+1}.npz`;
  coefficient effectively unpenalised).
Sensitivity, reported, not deciding: coach penalty 1 x and 16 x.

## Forecasts for season t+1 (context known before the opener)
- A1: neutral rating alone.
- **A2 (primary):** neutral rating + (effect of the coach opening t+1 for the player's opening-roster
  team) / 5; 0 if that coach is not in the window.
- A3: A2 + his marginal fit on the new team: fit of (him + the four highest projected-share teammates
  on the opening roster, or the top five if he is one) minus the same five with his skill profile set
  to average, using season-t profiles and the window's fitted fit coefficient.
Players not on an opening roster get no context term.

## Test
Players with 1,000+ minutes in t and t+1. Spearman of forecast with next-season pure RAPM and with
next-season real +/-; arm minus base S; player-cluster bootstrap, 4,000 reps, seed 20261223. Groups:
offseason movers (the `_moved_off` rule), stayers, all.

## Decision
Go to stage 2 (port into BookerFormer and show the three parts on the site) only if, for A2, the 90%
interval of the difference is above 0 on both arbiters among movers, and its lower bound is above -.010
on both arbiters among stayers. Otherwise: null recorded; the decomposition may be shown as a
description-only page, clearly labelled, and the ratings do not change.
Also reported: the mover-minus-stayer forecast gap under S and under each arm; the spread of coach
effects; the fitted fit coefficient; how far neutral ratings sit from standard ones.

## Priors
A2 passes: 15%. A2 point estimate positive among movers on both arbiters: 50%. Coach effects' SD under
0.5 points per 100: 70%. Neutral and standard ratings correlate above .97: 80%. The mover gap shrinks
by a quarter or more under A2: 25%.
