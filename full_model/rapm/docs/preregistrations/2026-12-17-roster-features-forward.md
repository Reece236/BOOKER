# Roster-building features vs the preseason forecast: exploratory result and a forward test

Written 2026-12-17. Reece: "Are there any good lineup or team building strategies that can explain
under and over performing teams?" (An October session answered this on an older model and backtest;
its one fix, shrinking projected nets toward average, is in the engine. This redoes it on the current
engine.)

## Exploratory result (description only; these seasons' outcomes were read)
`roster_residuals.py` -> `docs/roster_residuals.json`. 270 team-seasons 2018-2026, the production
walk-forward preseason forecast (projected minutes, prior-only ratings).

**Where the wins miss comes from** (RMSE 8.9 wins per 82; shares of its variance):
performance 65% (players and teams playing better or worse than rated, sd 7.5 wins), availability 25%
(who actually played against the projection, at preseason ratings; sd 4.5), close-game luck 10% (sd
3.3). Calibration is no longer a source: actual net moves .95 per forecast point.

**Roster features** (18, all known before the season; coefficient = net-rating miss per 1 SD of the
feature, controlling for the forecast; team-cluster bootstrap 90%; BH-FDR over 54 tests):
- none clears q < .10, and none improves the walk-forward net RMSE (4.01) with an interval below 0;
- the leading candidates, all q .11-.15:
  defense-tilted rosters beat the forecast, +0.71 [+0.30, +1.09] (8 of 9 seasons, +.67 / +.66 in the
  two halves; walk-forward -.042 [-.104, +.021]);
  continuity +0.51 [+0.12, +0.91] (walk-forward -.037 [-.074, .000]);
  value concentrated in one player -0.47 [-0.78, -0.18] (early seasons only: -1.00 vs -.07);
  age -0.64 [-1.14, -0.07] (walk-forward -.037 [-.082, +.007]); teams that beat the forecast last
  year +0.51 [+0.14, +0.87];
- no signal: best player's rating, bench quality (6th-10th man), last season's 3-point luck, young
  minutes, newcomers' value, two high-usage players, last season's close-game luck.
- The October findings do not hold on the current engine: "stars are under-credited" (sign reversed,
  unstable), "good benches are over-credited" (+0.12 [-0.25, +0.49]), "hot 3-point shooting regresses"
  (-0.16 [-0.69, +0.35]). "Older rosters underperform" does hold in sign.
- Player level (1,749 pairs): per rating point, defense predicts next-season on-court +/- more than
  offense (1.14 vs 0.76, difference +.39 [+.19, +.59]); against next-season pure RAPM there is no
  difference (+.03 [-.04, +.10]).

Nothing ships: no feature has a walk-forward gain distinguishable from zero.

## Forward test (frozen now, before 2026-27 team outcomes are scored against these features)
`docs/roster_features_2027.csv` (sha256 1b8e527e34a4a600..., from `python roster_residuals.py freeze
2027`): each team's defense tilt, age and continuity from prior-season ratings and the preseason
projected shares. No 2026-27 outcome was read to build it.
- At the end of the 2026-27 regular season: net miss = actual net - preseason `pred_net`; for each of
  the three features, the standardized coefficient controlling for `pred_net`, with a team bootstrap
  90% interval. Predicted signs: defense tilt +, age -, continuity +.
- One season is 30 teams: the standard error is about 0.7, so only an effect near the size seen for
  defense tilt can clear zero. The planned read is 2026-27 and 2027-28 pooled (60 team-seasons); a
  feature enters the preseason engine only after a pooled interval excludes zero AND a walk-forward
  RMSE gain on all seasons has an interval below zero.

### 2026-12-19 addendum (frozen before any 2026-27 outcome is scored against it)
Two more frozen features for the same forward read: `docs/roster_features_2027_soph.csv` (projected
share of second-year top-10 picks; predicted sign +) and `docs/team_def_residual_2027.csv` (each team's
2025-26 defensive residual: actual team defense minus its players' prior defensive ratings at the
minutes they played, and whether the 2026-27 opening coach is the same; predicted sign + for the
residual, and for residual x same coach). Seen-season basis: `docs/research/2026-12-19-team-miss-results.md`.
An interim look at 2026-27 to date (about 27 games a team) is allowed for these two and is reported as
weak evidence only; the planned read is the full season pooled with 2027-28. Disclosure: the 2026-27
standings had been seen in the live odds before this was written, but never set against these features.
