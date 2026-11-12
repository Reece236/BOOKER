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
- 2026-11-11 (result of the gate above): TEST 2024-26, combined -3.63 / +2.73 vs base: LL_pregame
  .5991 -> .5951; rho_mid_all .4347 -> .4416; rho_late_all .4565 -> .4746; rookie bias -.66 -> +.20;
  2nd-year top-10 bias +.48 -> -.37 (both overshoot). Rated-only rho fell (.4316 -> .4239 mid,
  .4130 -> .4067 late). No CIs. Not shipped.
- 2026-11-11, amendment: this gate was written without reading HANDOFF 0.10 (2026-10-24), which
  rejected lowering the rookie prior on the RATED-player rho criterion. That criterion is the
  binding one; this pre-reg's all-player rho gate is superseded by it.
- 2026-11-11, amendment (stated before any CI is computed): arms vs base on TEST 2024-26 --
  rookie only -3.63; soph only +2.73; both -3.63/+2.73; and at HALF magnitude (both constants
  overshot in opposite directions): rookie only -1.82; soph only +1.37; both -1.82/+1.37.
  Paired CIs: LL_pregame by game; rest-of-season Spearman at mid and late, rated-only and all
  players, by player. An arm ships only if (a) the rated-only rho diff CI does not lie entirely
  below 0 at mid or at late, (b) LL_pregame is no worse than base by more than .0005, and (c) its
  bias metric(s) move toward 0. Among passing arms, the one with the lowest LL_pregame.
- 2026-11-11, paired results (TEST 2024-26; LL n=3,680 games; rated rho n=697 mid / 289 late;
  bias n=87 rookies / 19 2nd-year top-10), diffs vs base [95% CI]:
  rookie -3.63: LL -.0029 [-.0045,-.0013]; rated rho mid -.0075 [-.0131,-.0020] FAIL (a)
  rookie -1.82: LL -.0018 [-.0027,-.0010]; rated rho mid -.0035 [-.0068,-.0002] FAIL (a)
  soph +2.73:   LL -.0011 [-.0020,-.0003]; rated mid -.0015 [-.0116,+.0097], late -.0121 [-.0364,+.0100]; soph bias +.48 -> -.27  PASS
  soph +1.37:   LL -.0006 [-.0011,-.0002]; rated mid +.0000 [-.0055,+.0052], late -.0084 [-.0223,+.0022]; soph bias +.48 -> +.11  PASS
  both full:    LL -.0040 [-.0058,-.0021]; rated mid -.0078 [-.0187,+.0043], late -.0063 [-.0298,+.0193]; biases -.66 -> +.20, +.48 -> -.37  PASS
  both x0.5:    LL -.0025 [-.0034,-.0015]; rated mid -.0034 [-.0094,+.0026], late -.0046 [-.0179,+.0082]; biases -.66 -> -.18, +.48 -> +.04  PASS
  Rule outcome: "both full" (lowest LL among passers). Flag: its rookie component fails alone; "both
  full" passes (a) only through a wider CI, with the worst rated-rho point estimate. Decision
  referred to Reece; settings left at 0 until then.
- 2026-11-11, amendment: the lowest-LL tiebreak does not apply across arms with a failing
  component. "both full" and "both x0.5" contain a rookie shift that fails criterion (a) alone at
  both sizes, so the eligible arms are soph only (+2.73 or +1.37). Recommendation: soph only.
  Settings stay at 0 until Reece decides.
- 2026-11-11, decision (Reece): ship the sophomore bump at half size, SOPH_TOP10_BUMP = +1.37;
  ROOKIE_SHIFT stays 0.
