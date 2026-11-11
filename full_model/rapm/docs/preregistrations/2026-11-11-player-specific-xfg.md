# Pre-registration: player-specific expected FG% (2026-11-11)

Recorded from the specification in `forecast/player_xfg.py`, written before either test ran.
Tuning on 2024-25 had already run; the 2025-26 test had not.

## Question
Does adding shrunk player terms to the league shot-quality model predict makes better than the
league-only model, out of sample?

## Model
logit xFG = logit(league xFG: zone x distance band x shot type, fit on the prior season)
+ a_player + d_player,family. Families: rim, paint, mid, corner 3, catch-and-shoot above-break 3,
self-created above-break 3. a ~ N(0, SA^2), d ~ N(0, SD^2) (MAP). Prior seasons weighted DECAY^age.
In-season: each player x family cell updated weekly from the season's EARLIER shots only.
Both arms share the same walk-forward zone level correction.

## Tuning
SA, SD, DECAY chosen on target 2024-25 (training seasons <= 2023-24) by shot log-loss.
Grid: SA {0.1, 0.2, 0.3}, SD {0.1, 0.2, 0.3}, DECAY {0.6, 0.8}.

## Tests and pass rule
1. 2025-26 NBA shot chart (all shots), training <= 2024-25 + earlier 2025-26 dates.
2. 2026-27 ESPN shots to date, training <= 2025-26 + earlier 2026-27 dates.
Pass: shot log-loss lower than league-only with a game-clustered bootstrap 95% CI below zero in BOTH
tests, and calibration holds by decile and for high-volume shooters (player x family cells).

## Fail
Either CI includes zero, or calibration worsens for high-volume shooters.

---
## Amendments and results (below the line; dated)
- 2026-11-11: SD hit the grid edge (0.1); SD {0.03, 0.05} checked on the TUNING season only, both
  worse. Chosen: SA 0.2, SD 0.1, DECAY 0.6 (2024-25 log-loss .64190 league -> .63987 player).
- 2026-11-11, test 1 (2025-26, 219,160 shots, 1,230 games): log-loss .64181 league -> .63974 player,
  diff -.00207 [-.00235, -.00179]. Deciles within ~1 pt. Top-60 shooters, 326 cells with 50+ shots:
  cell make-rate MAE .0412 -> .0276. PASS on test 1.
- 2026-11-11, test 2 (2026-27 ESPN shots to date, 28,293 shots, 160 games; 92% of shots by players
  with 2024-26 NBA history, the rest start at the league rate): log-loss .63897 league -> .63732
  player, diff -.00165 [-.00241, -.00088]. Deciles within ~2 pts (same as league-only). Top-60
  shooters, 153 cells with 30+ shots: MAE .0649 -> .0590. PASS on test 2. Both tests pass -> ship.
- 2026-11-11, amendment after both tests: game-level xPTS ran +1.8 pts/team high with player terms
  (league-only +1.0), because the zone level correction was computed against league-only predictions
  and volume-weighted player terms are > 0. Changed: re-level per zone against the player-adjusted
  predictions of earlier shots (same K, earlier dates only). Re-ran both tests: 2025-26 diff
  -.00208 [-.00236, -.00180]; 2026-27 diff -.00168 [-.00245, -.00092]; mean xFG player = league arm
  in both seasons (.4696 vs .4702; .4614 vs .4610). Still PASS.
  Note: this re-run used the same holdouts after their results were seen, so it is a confirmation on
  seen data, not a blind test. The blind results are the two PASS lines above (before the amendment).
