# Pre-registration: does lineup fit improve the preseason team forecast?

Frozen 2026-12-15, committed before `team_fit_test.py` is run. Reece: "can we better model synergy,
play style and team fit?"

## Why
The latent lineup fit (`forecast/lineup_fit.py`, pre-registration 2026-11-30) passed at the STINT level:
own-fit beta 0.52 [0.46, 0.59] with previous-season skills, positive in 6/6 held-out seasons. It is shown
on the WOWY page but enters no forecast. Its own plan said a team-season test is needed before it can
touch team numbers. This is that test.

## The quantity
For team T in season s, with projected presence shares pi_i (`minutes_share.load(s).proj_pres`, the
production preseason input), previous-season skill vectors x_i (`lineup_fit.skills(s-1)`, lag 1, as
shipped) and the walk-forward fit matrix S_s = (U'V + V'U)/2 from `cache/lineup_fit_wf_v2_lag1_{s}.npz`
(trained on seasons 2018..s-1 only):

- team fit, level:   L_T = sum_{i<j on T} pi_i pi_j x_i' S_s x_j   (expected own-lineup fit, pts/100,
  independence approximation for who shares the floor)
- absorbed fit: each player's rating already contains the fit of the lineups he played in. For
  player i, A_i = possession-weighted mean over his season s-1 competitive stints (garbage time out) of
  F(his five)/5, with the same S_s and x. Team absorbed fit = sum_i pi_i A_i.
- **change in fit (primary)**: D_T = beta_<s x (L_T - sum_i pi_i A_i), where beta_<s is the mean of
  the stint-level own-fit betas of the walk-forward test seasons before s (from
  `cache/lineup_fit_wf_v2_lag1_{t}.json`, t < s). Face value: no team-level fitting of its size.

Players without a season s-1 skill profile have x = 0 (no fit term), as in the shipped model.

## Test
Scored seasons 2022..2026 (2021 has no earlier beta), 30 teams each, n = 150 team-seasons.
Baseline A: win% = a + b * pred_net, where pred_net is the production preseason net
(`cache/preseason_{s}.csv`), a and b fit on scored-and-earlier seasons < s (2021 included as training),
wins per 82 = 82 * win%. Actual win% from BookerData.ACTUAL_WINS (72 games in 2020-21).

- **Primary, B_face:** the same walk-forward map on pred_net + D_T (fit added at face value).
- Secondary, B_free: win% = a + b * pred_net + c * D_T, all walk-forward (c free).
- Secondary, B_level: as B_face with beta_<s x L_T instead of D_T (no absorbed-fit correction).
- Descriptive: sd of D_T and L_T across team-seasons; correlation of D_T with the baseline's
  out-of-sample residual.

Metric: wins RMSE per 82 over the 150 scored team-seasons. Interval: paired bootstrap of
RMSE(B) - RMSE(A) over team-seasons, 2,000 reps, seed 20261215, 90% interval (book ladder).

## Decision
- B_face ships into the preseason engine (`forecast/preseason.py` adds D_T to each team's net) only if
  its 90% interval of RMSE(B_face) - RMSE(A) lies below 0 AND the point gain is at least 0.10 wins
  (stated size that matters). Otherwise nothing ships.
- B_free / B_level are reported, never shipped from this test.
- Verdict words: these preseason outcomes have been read by earlier work, so a pass is "validated on seen
  seasons; first forward test 2027"; a fail is "failed" with both numbers; an interval spanning 0 is
  "not distinguishable at this sample size".

## Not in this test (next, separately planned)
- game odds with the expected rotation's fit (T2); fit-adjusted player ratings (joint additive + fit)
  scored on next-season RAPM for team-changers (T3); saturating lineup composition terms (counts of
  shooters / creators / bigs) against the pairwise form (T4).
