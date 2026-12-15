# Pre-registration: fit-adjusted player ratings for next season

Frozen 2026-12-15, committed before `fit_adjusted_test.py` is run. Follows the team-fit test the same
day (no ship). Reece: "you're in charge."

## Idea
An additive rating soaks up the fit of the lineups a player played in. If the fit is real (stint-level
own-fit beta 0.52 [0.46, 0.59], 2026-11-30 plan), a player who leaves a good-fit context should drop and
one who joins a good-fit context should rise. So next season's value should read better as
  rating - (fit he absorbed this season) + (fit he can expect on next season's roster).

## Quantities (rating season s, next season s+1)
- r_i: BOOKER `impact_total`, row s (`booker_bookerformer_ratings.csv`, rating through s).
- S: own-fit matrix (U'V + V'U)/2 from `cache/lineup_fit_wf_v2_lag1_{s+1}.npz` (trained on 2018..s;
  no season s+1 outcomes). beta: mean of the stint-level own-fit betas of walk-forward seasons t <= s
  (`cache/lineup_fit_wf_v2_lag1_{t}.json`).
- A_i (absorbed): possession-weighted mean over his season-s competitive stints of F(his five)/5, with
  skills(s-1) (the lag-1 convention for season-s lineups).
- E_i (expected next season): on his season s+1 projected team (`minutes_share.load(s+1)`, the
  production preseason input; players not in it are dropped), with skills(s): teammates' conditional
  presence q_j = 4 pi_j / sum_{k != i} pi_k; E_i = (1/5) [sum_j q_j f_ij + (6 / sum_{j<k} q_j q_k)
  sum_{j<k} q_j q_k f_jk], i.e. the expected F/5 of a five containing him.
- Arms: A = r_i; B = r_i - beta A_i (context-free); **C = r_i - beta A_i + beta E_i (primary)**.

## Test
Pairs: >= 1000 minutes in s and s+1, rating seasons s = 2021..2025 (S and beta both available), the
benchmarks.py convention. Arbiters (HANDOFF section 4): next-season pure RAPM (`cache/pure_rapm.csv`)
and next-season real +/- (`cache/lineup_context.csv`). Spearman; player-cluster paired bootstrap, 2,000
reps, seed 20261215, 90% intervals of rho(arm) - rho(A). Subgroups reported: team-changers, stayers.

## Decision
- C ships into BOOKER-PROJ (the next-season forecast: add beta (E_i - A_i) to its output) only if the
  90% interval of rho(C) - rho(A) excludes 0 on BOTH arbiters, all players. Otherwise nothing ships.
- B and the subgroup results are reported, never shipped from this test.
- Verdict words: rating seasons 2021-25 vs 2022-26 outcomes have been read by earlier work, so a pass is
  "validated on seen seasons; first forward test 2027"; an interval spanning 0 is "not distinguishable
  at this sample size".
- Size note, stated now: per-player fit terms are small next to rating spread (sd ~2.5), so a null is
  the expected outcome; the movers subgroup is where any effect should show first.

---

### 2026-12-15 — Result: no ship

`fit_adjusted_test.py` (cache/fit_adjusted_test.json): 960 player-season pairs (222 team-changers),
rating seasons 2021-25, Spearman, rho(arm) - rho(A) with 90% player-cluster bootstrap:

| group | arm | vs next pure RAPM | vs next real +/- |
|---|---|---|---|
| all | C (primary) | +.002 [-.003, +.007] | +.001 [-.004, +.006] |
| all | B (context-free) | -.004 [-.008, +.001] | -.011 [-.017, -.005] |
| team-changers | C | +.005 [-.010, +.019] | +.008 [-.004, +.023] |
| stayers | B | -.007 [-.011, -.002] | -.016 [-.023, -.009] |
| stayers | C | -.000 [-.005, +.005] | -.001 [-.006, +.004] |

Decision: no ship (C's interval spans 0 on both arbiters): not distinguishable at this sample size.
The pattern runs the way real fit would (removing absorbed fit hurts players who stay in the same
context; adding the expected new-context fit restores it; team-changers lean positive), but the
adjustment is tiny: sd of beta x (E - A) 0.22 pts/100 against a rating sd of 2.80.
(Bookkeeping fix after the run: the movers count was overwritten in the JSON by the subgroup block;
renamed `n_movers`, re-run, identical results.)
