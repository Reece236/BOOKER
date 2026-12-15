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

---

### 2026-12-15 — Result of the frozen test: no ship

`team_fit_test.py` at the frozen plan (cache/team_fit_test.json), n 150 team-seasons 2022-2026, wins RMSE
per 82, 90% paired bootstrap of RMSE(B) - RMSE(A):

| model | RMSE | B - A [90%] |
|---|---|---|
| A, baseline (pred_net) | 9.164 | |
| **B_face (primary)** | 9.304 | +0.140 [-0.015, +0.295] |
| B_free (c fitted) | 9.209 | +0.045 [-0.001, +0.097] |
| B_level | 9.226 | +0.061 [-0.106, +0.239] |

Decision rule: no ship. Verdict: not distinguishable at this sample size (the primary interval spans 0;
its point is worse). sd of D 0.475 pts/100; corr(D, baseline residual) -0.036.

### 2026-12-15 — Amendment after seeing the result (post hoc, exploratory)

Flaw found when reading the rows: L sums pi_i pi_j over the projected rotation with shares summing to
~4.4, i.e. ~8.7 expected pairs instead of the 10 a five always has, while the absorbed term sums
pi_i x F/5 (~0.9 F). The two halves of D are on different scales, so D leans negative in proportion to
a team's fit (BOS 2026: L 2.87 vs absorbed 6.61). Amended estimator (run once, reported as post hoc):
pi' = 5 pi / sum(pi); L' = (10 / sum_{i<j} pi'_i pi'_j) x sum_{i<j} pi'_i pi'_j f_ij (expected fit of a
five); absorbed' = sum_i pi'_i A_i; D' = beta_<s (L' - absorbed'). Same models, seasons, bootstrap and
seed. Whatever it shows, it cannot ship from this test (chosen after the outcome was read); a pass would
only justify a new frozen test on 2026-27 outcomes.

### 2026-12-15 — Amended (post hoc) result

`python team_fit_test.py --amend` (cache/team_fit_test_amend.json), same 150 team-seasons:
B_face 9.362, +0.198 [+0.021, +0.375] (worse; the interval excludes 0 on the wrong side); B_free +0.061
[-0.002, +0.139]; B_level +0.144 [-0.053, +0.349]. sd of D' 0.568 pts/100; corr(D', baseline residual)
-0.046. Fixing the scale did not reveal a signal: the change in lineup fit does not predict what the
preseason forecast misses, and adding it at its stint-level size makes season forecasts worse.

Reading (HYPOTHESIS): the stint-level fit is real within seasons but small (~0.5 pts/100 of team-level
change, about 1.4 wins) next to the preseason error (9.2 wins), and a skills-based fit built on last
season's profiles moves with roster change in ways the ratings already price. Nothing ships; the fit
stays a WOWY description.
