# Pre-registration: draft slot in the next-season forecast (BOOKER-PROJ)

Frozen 2026-12-15, committed before `draft_proj_test.py` is run. Reece: "do we use draft pick number as
a prior? We seem to struggle with young guys still."

## Where we stand (read before freezing)
- Draft slot is in no season rating and not in PROJ. The in-season filter adds +1.37 to second-year
  top-10 picks (2026-11-11 plan, shipped); a draft-slot rookie prior in that filter was rejected
  (HANDOFF 0.10: it shifts stint credit onto rated teammates).
- Benchmarks (players under 25 in season t, n 518, next-season pure RAPM): BOOKER .436, PROJ .425,
  DARKO .459 (every interval spans 0); next-season real +/-: BOOKER .408, PROJ .442, DARKO .463.
- PROJ is a forecast built AFTER the season's ratings, so a draft term there cannot move credit between
  teammates. Draft slot is a known leading indicator of development for young players.

## Change (arm B; arm A = PROJ exactly as shipped)
Add to PROJ's ridge features (FEATS), from `cache/draft_history.csv` (drafts 2012-2026, name join as in
`sequential._draft_picks`):
- `young` = 1 if years in the league yp <= 4 AND age < 26, else 0; yp = season - draft_year for drafted
  players, season - (first BookerData season) + 1 for undrafted ones;
- `young_lpick` = young x log(pick) for drafted players, young x log(61) for undrafted;
- `young_yp` = young x yp.
Nothing else changes (target, ridge alpha, residual recalibration, remap).

## Test
Walk-forward exactly as PROJ builds itself (each feature season s trained on seasons < s). Scored:
forecasts for 2020-2026 (feature seasons 2019-2025). Pairs: >= 1000 minutes in s and s+1 (benchmarks
convention). Spearman of PROJ with next-season pure RAPM (`cache/pure_rapm.csv`) and next-season real
+/- (`cache/lineup_context.csv`). Paired player-cluster bootstrap, 2,000 reps, seed 20261215, 90%.
Groups: **young = age < 25 in season s (primary)**; all players (guard); rookies-to-sophomores (yp = 1)
reported.

## Decision
Ship arm B as PROJ (the new default) only if
1. young: rho(B) - rho(A) vs next-season pure RAPM has a 90% interval above 0, AND its point vs
   next-season real +/- is >= 0;
2. all players: both points >= -.002.
Otherwise PROJ is unchanged. Verdict words: these seasons' outcomes have been read by earlier work, so
a pass is "validated on seen seasons; first forward test 2027"; a fail with a spanning interval is "not
distinguishable at this sample size".
