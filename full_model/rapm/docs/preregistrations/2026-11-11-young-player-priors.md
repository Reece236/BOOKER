# Pre-registration: young-player priors in the in-season rating filter (2026-11-11)

Frozen before any tuning or test result for this fix was seen.

## Finding that motivates it (young_prior_check.py)
Rest-of-season pure RAPM minus the filter's pre-game rating, 2019-2026, players >= 500 later minutes:
rookies rated too high in every draft tier (about -0.6 to -1.0 pts/100, not closing by midseason);
second-year top-10 picks rated too low (+0.49 [+0.16, +0.86] at 25% of the season,
+0.61 [+0.30, +0.96] at 50%). 16 subgroup comparisons, so the sophomore result needs this test.

## Change
ROOKIE_SHIFT added to true rookies' prior mean; SOPH_TOP10_BUMP added to the prior mean of
players in their second season drafted top 10. Both default 0 (no change).

## Tuning (selection seasons 2020-2023)
Each knob over 0 and four values sized from residual / pooled slope, the other at 0; then the
two best combined. Choose: LL_pregame no worse than baseline by more than .0005; among those, the
best mean of rho_mid_all and rho_late_all (rest-of-season Spearman INCLUDING rookies).

## Test (2024-2026) and pass rule
Baseline (0, 0) vs the chosen config. Pass only if LL_pregame is no worse (within .0005),
rho_mid_all and rho_late_all both improve, and the rookie and 2nd-year top-10 bias metrics move
toward 0. Report intervals and n beside the pre-fix numbers. Otherwise keep 0 (null result).

---
## Amendments and results (below the line; dated)
