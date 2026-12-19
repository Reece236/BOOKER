# Why teams miss the preseason forecast: results against the priors

2026-12-19. Priors: `2026-12-19-team-miss-priors.md` (committed first). Scripts: `team_miss_explore.py`,
`team_miss_market.py`, `team_miss_aging.py`, `soph_preseason_test.py`; result files beside this note.
270 team-seasons 2018-2026. Everything here is on seen seasons; intervals are 90%.

## 1. The yardstick: the betting market is not better than the forecast
Preseason win totals (Basketball-Reference preseason odds pages; kept in `cache/odds_*`, never
published, never a model input) against BOOKER's preseason forecast, wins per 82:

| | RMSE | MAE | rank correlation with actual |
|---|---|---|---|
| BOOKER | 8.88 | 7.13 | .670 |
| market | 8.72 | 6.86 | .707 |

Market minus BOOKER -0.16 [-0.60, +0.26]: not distinguishable at this sample size. The two agree at
r .905. A walk-forward blend scores 8.83 on 2021-26 (BOOKER 9.20, market 8.96; pooled weights .38 / .59).
Description only (engine choices were tuned on these seasons): BOOKER's side of the line won 148-119
(55.4%), 87-61 (58.8%) when the gap was 3+ wins.
**Reading:** about 8.7 wins of preseason error is what the best-informed public forecast also carries.
What is left for any roster "strategy" to explain is a few tenths of a win, not wins.

## 2. Hypotheses, updated

| # | hypothesis | prior | evidence | posterior |
|---|---|---|---|---|
| H1 | persistent team effect (coach / system) | 30% | last year's performance residual: r .09 with this year's; walk-forward -.003 [-.056, +.055]; slope .125 [-.04, +.28] with the same coach (n 192) vs -.03 [-.25, +.20] with a new one (n 48); a new coach by itself +0.11 net [-0.34, +0.49]. The market leans on it (+0.95 wins per SD) and gains nothing measurable | ~10%: if real it is under a tenth of the miss |
| H2 | expected development (PROJ - rating) | 25% | +0.58 net per SD in-sample [+0.04, +1.04] but walk-forward WORSE, +.119 [-.034, +.276] (n 150) | ~10% |
| H3 | rookies priced at one default | 25% | lottery-rookie share -0.45 [-0.93, +0.04] (they are over-rated, as the in-season work found), walk-forward +.039 [-.038, +.111] | ~10% |
| H3b | second-year top-10 picks under-rated | (known at player level) | team feature +0.67 [+0.29, +1.08], walk-forward -.062 [-.108, -.019]; player level +0.42 pure-RAPM points [+0.13, +0.71], n 78, 8 of 9 seasons; the market misses the same teams (+1.1 wins per SD). Engine test below | real, small |
| H4 | defense is a team property | 30% | **refuted, reversed**: defense transfers fully across teams (slope on next-season D-RAPM .53 for movers vs .47 for stayers); OFFENSE loses a third (.30 vs .44; drop +.137 [+.068, +.211]). Team level: retained vs imported value gives no walk-forward gain, -.025 [-.118, +.067] | <5% as stated. New, supported: a player's offense is the context-dependent half |
| H5 | unreliable ratings over-trusted | 20% | low-minute value share -0.02 [-0.38, +0.34]; rating sd -0.39 on the miss but walk-forward +.001 | ~8% |
| H6 | the market knows what we lack | 85% / 50% | it does not beat us (section 1). Its own misses have the same shape: older rosters -1.9 wins per SD [-3.0, -0.8] (ours -1.4), second-year top-10 +1.1, value in one player -1.0, last year's net -1.5 (it over-trusts last season) | market edge ~35%; the shared misses are development and decline nobody prices fully |
| H7 | availability predictable | 10% | last year's availability residual r -.13 with this year's | ~5% |

Also: the engine's band widths do not track the size of the miss (rank correlation .03 [-.07, +.12]);
coverage is 73% for the narrowest third and 81% for the widest (target 80%). Rookie-heavy and
one-star rosters miss by more (rank correlation .13-.15); older rosters by less overall but more on
availability (+.19).

## 3. The one engine test: second-year top-10 bump (frozen plan `2026-12-19-sophomore-top10-preseason.md`)
+1.37 rating points (the in-season filter's constant) to second-year top-10 picks in both arms of the
preseason engine, walk-forward pipeline, 270 team-seasons: wins RMSE 9.185 -> 9.151, **-.034 [-.083,
+.015]**: not distinguishable; no ship by the frozen rule. Better in 7 of 9 seasons. The 82 teams with
such a player were under-projected by 1.97 wins on average (1.27 with the bump). Sensitivity: +0.7 gives
-.022 [-.046, +.004]; +2.0 gives -.039 [-.111, +.034]. The flag `PRESEASON_SOPH_BUMP` stays at 0.
Forward test frozen: `docs/roster_features_2027_soph.csv` (9 teams with a second-year top-10 pick in
2026-27), read with the other frozen features after the season, pooled with 2027-28.

## 4. Aging curve check (`team_miss_aging.py`, description)
Against the engine's quadratic curve: ages 22-23 do better than expected (+0.17 pure-RAPM points
[+0.03, +0.31], about +0.5 rating points), 33+ worse (-0.22 [-0.38, -0.05], about -0.6), second-season
picks 11-30 worse (-0.23 [-0.49, +0.03]), fourth-season top-10 picks better (+0.44 [+0.11, +0.77]).
Each is a few tenths of a rating point on a minority of minutes; none was put through the engine.

## 5. What this says about team building
- No lineup or roster-construction rule explains who beats the forecast. Fit, balance, benches, stars,
  continuity and coaching changes all fail to move a walk-forward forecast, and the market, which
  prices all of them, is no more accurate.
- The misses that repeat are about PLAYERS changing: second-year lottery picks improving, 33-year-olds
  declining, and a mover's offense not travelling. A front office "beats the forecast" by owning the
  players whose ratings are about to move, not by arranging them.

## 6. A team-changer's offense (frozen plan `2026-12-19-mover-offense-preseason.md`)
Player level (description, 1,748 pairs, 478 movers): per point of offensive rating, next-season O-RAPM
is .44 for players who stay and .30 for players who move (slope change -.137 [-.210, -.066]; -.153
[-.225, -.074] with age, minutes and their interactions controlled). In the season it was measured the
rating is equally good for both groups (.57 vs .52). The loss is in the top third of offense (stayers
2.89 -> 1.56, movers 2.46 -> 0.83). Defense travels (+.06 [-.03, +.16]). The walk-forward ratio is
stable: .78, .72, .70, .69, .71, .70 for 2021-2026.
Engine arm (movers get (lambda - 1) x offense in both arms): wins RMSE 9.185 -> 9.200, **+.015 [-.021,
+.053]**: not distinguishable, no ship; the team-level shift is small (sd 0.26 net). `PRESEASON_MOVER_OFF`
stays off. Use: a description for the trade tools (a high-offense player has kept about two thirds of
his offensive rating in his first season on a new team), not a forecast input.

## 7. Outside research (`2026-12-19-why-teams-miss-projections.md`; 44 sources read, 14 not checked)
A separate agent read what is published. Its points that bear on us: in the APBRmetrics contest
scoreboards the Vegas line averaged 8.3 wins RMSE over seven seasons and no named public system beat it
consistently; FiveThirtyEight's last model gave team Elo about 35% weight next to player ratings, scaled
by continuity; four independent sources hold that defense is measured worse than offense at the player
level and belongs partly to the team or coach; no strong published test of continuity or of close-game
persistence was found. Its three hypotheses to test: team carry-over weighted by continuity, defense as
a team or coach property, an age curve too flat at both ends. All three were run:

## 8. The three tests the memo called decisive (`team_miss_carryover.py`, `age_curve_test.py`)
- **Carry-over of last season's miss**: walk-forward net RMSE +.005 [-.044, +.055]; times continuity
  -.001 [-.052, +.047]; times same coach -.002 [-.063, +.058]. With the market in the regression its
  coefficient is .096 [.000, .187]. Null.
- **Team defense beyond the players** (actual team defense minus its players' prior defensive ratings
  at the minutes they played): the residual repeats the next season, r .19 [.08, .28], n 240; **.23
  [.11, .32] when the coach stays (n 192) and .05 [-.18, +.26] when he changes (n 48)**. The offensive
  residual does not repeat (r .03 [-.08, +.13]). So a team-and-coach defensive effect exists that
  player ratings do not hold, while a player's own defensive rating travels with him (section 6).
  As a forecast input: last season's defensive residual lowers walk-forward net RMSE by .077 [-.161,
  +.007] (about 0.2 wins); times same coach -.054 [-.114, +.012]. The intervals reach zero: **not
  distinguishable, no ship**. It is the strongest lead of the whole search (mechanism, coach signature,
  outside support, and it agrees with the defense-tilt pattern).
- **Empirical age correction** (frozen plan `2026-12-19-age-curve-preseason.md`): wins RMSE 9.185 ->
  9.168, -.018 [-.058, +.022]: no ship. Latest corrections: +0.28 rating points at 22-23, -0.39 at 33+.
- Close-game luck: r .13 [.00, .24] year to year; nothing within the same coach (.07).
- The yardstick as an input (never to be used): adding the market's implied net lowers walk-forward
  net RMSE by .181 [-.321, -.044]. That is the size of everything knowable that we lack, and none of
  the features above reaches a third of it with certainty.

## 9. Interim forward look, 2026-27 to date (frozen first: addendum in `2026-12-17-roster-features-forward.md`)
373 games through 2026-12-14 (23-27 a team), miss = point margin per game minus the preseason net,
coefficient per SD with the forecast controlled, 30 teams, 90%: last season's defensive residual -0.91
[-2.62, +0.83] (predicted +); times same coach -1.02 [-2.62, +0.58]; second-year top-10 share -0.28
[-1.66, +0.94] (predicted +); defense tilt +0.03 [-1.92, +1.35]; age -0.58 [-2.14, +0.67] (predicted
-); continuity +0.70 [-0.31, +1.81] (predicted +). A quarter of one season cannot separate any of
them; the defensive-residual lead does not get support from it. The planned read stays the full season
pooled with 2027-28.

## 10. Where this leaves the question
- Probability that some preseason-knowable team-building feature is worth 0.5 wins of RMSE: under 5%.
  Worth 0.2 wins: about 35%, almost all of it on the coach-linked defensive residual.
- The forecast is level with the betting market; the market's edge, if any, is about 0.15-0.5 wins.
- Three engine switches exist, all off: `PRESEASON_SOPH_BUMP`, `PRESEASON_MOVER_OFF`,
  `PRESEASON_AGE_FIX`. Each moved RMSE in the expected direction or not at all, none by an amount
  distinguishable from zero.
