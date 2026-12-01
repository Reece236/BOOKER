# Pre-registration: latent lineup fit (synergy) from player skill profiles

Frozen 2026-11-30, before any fitting. Reece: "Figure out synergy and lineup fit. Something is there."
"We can make it a latent."

## Why a new test
- Single-pair synergy (WOWY difference in differences vs the 10-player expectation) does not repeat:
  8,083 pairs, next-season r = -0.005 (forecast/wowy.py validate_synergy).
- Hand-built composition thresholds were null except two high-usage players ~ -1/100
  (memory: bible-synergy-triage).
- So: learn the fit structure instead of guessing it, pooled across all players through their
  skill profiles, and test it on seasons it never saw.

## Data
Stints 2018-2026 regular season, competitive only (leverage >= 0.15), target = home luck-adjusted
margin per 100 (3PA at walk-forward player xFG, FTA at shooter FT%; forecast/wowy.py), weight = poss.
Player skill vector x_i (season s, standardised within season, missing -> 0 + a missing flag):
three_rate, true_3p, rim_rate, true_rim, self_create (shot_quality); ast36, reb36, blk36, stl36,
tov_pct, fta36 (pbp_skills); usage (role_value); height_in; def_interior, def_perimeter (def_zones);
off_gravity (gravity).

## Model (latent fit, K = 4 dims)
  margin = a_H - a_A + hca + F(H) - F(A) + G(H, A)
  F(five)  = sum_{i<j in five} <U x_i, U x_j>        (own-side fit, U: K x p)
  G(H, A)  = sum_{i in H, j in A} (<P x_i, Q x_j> - <P x_j, Q x_i>)   (matchups, antisymmetric)
  a_i = player-season additive rating (ridge, lambda 2000 poss).
Fit by weighted least squares (torch, Adam), L2 on U, P, Q chosen on the training seasons'
own last season as validation.

## Test (walk-forward, primary)
For each test season s in 2021..2026: learn U, P, Q on seasons 2018..s-1. In season s, compute the
predicted fit column f = F(H) - F(A) + G(H, A) from season-s skills (no season-s outcomes), then fit
the additive ridge model on season s with f as one extra unpenalised covariate:
  margin = a_H - a_A + hca + beta * f.
Primary: pooled beta over the six test seasons; 95% CI from a game bootstrap (1000 reps, refit beta
with the additive ratings held fixed). Secondary: beta for F alone and G alone; per-season beta;
the spread of f (sd of lineup-level f, possession-weighted) so the size is interpretable.

## Decision
- PASS if pooled beta CI lower > 0. The fit is real and transfers to new seasons.
  Ship: a "fit" score on the WOWY page (expected net = additive + beta * f), lineup builder fit,
  best/worst-fit teammates, trade-machine fit, all labelled with this result.
- If beta CI includes 0: null, recorded here and in memory; nothing ships into ratings.
- If F and G disagree, ship only the component that passes.
Not a gate for the BOOKER ratings themselves (that would need a team-season wins test).

---

### 2026-11-30 — v1 result and amendment (before v2 was run)
v1 passed its rule (pooled beta 0.44 [0.37, 0.51], all six seasons > 0; own fit 0.56 [0.45, 0.66],
matchup 0.36 [0.25, 0.46]), but inspecting the learned matrices showed the biggest terms were the
"unprofiled" flag (players under 100 minutes): an additive-prior artifact (ridge shrinks deep-bench
players to 0, they are below average), not fit. Also F = sum <Ux_i, Ux_j> forces a positive-
semidefinite interaction, so "two of the same type" could not be negative. v1 is not shipped.

v2 (confirmatory, same seasons / test / decision rule):
- no unprofiled flag (unprofiled players have x = 0, no fit contribution);
- additive ridge shrinks players toward a minutes-based prior: PRIOR_BASE (-1.0) under 500 minutes
  on the season, 0 otherwise (in training and in the test-season beta fit);
- signed own fit F = sum_{i<j} x_i' S x_j, S = (U'V + V'U)/2 (indefinite);
- run with same-season skills (lag 0) and previous-season skills (lag 1, the live use case).
Ship only if v2 passes with lag 1 (the version that can run live).
