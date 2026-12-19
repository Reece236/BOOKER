# Why NBA teams miss preseason projections: what published work supports

Date: 2026-12-19 (sources fetched 19:07–19:35 UTC). Scope: outside reading only; no BOOKER data was run.
Raw text of every source marked "read" is in `refs/<key>.txt` (44 files).

## Summary

- **The market is the yardstick, and we are about 0.5 wins behind it.** In the APBRmetrics contest threads, the Vegas line's RMSE averaged 8.3 wins over seven seasons (2017-18 to 2024-25, 2021-22 missing). Ours is 8.9 on 2018-2026.
- **"0.5 wins of RMSE" is a high bar for any single factor.** It means removing 8.6 wins² of our 79 wins² error variance (11%). A feature worth 0.7 net-rating points per SD removes about 0.2 wins of RMSE if it holds at full size.
- **No published source I could open shows a preseason-knowable roster feature that beats the market.** The best-supported ideas are team-level carry-over (FiveThirtyEight gave team Elo 35% weight next to player ratings), defense being measured worse than offense, and age curves.
- **Evidence quality is uneven.** Search engines blocked automated queries, so coverage leans on sources reachable by direct URL. Nine sources were read as abstracts only and nine are forum scoreboards. I found no strong published test of continuity or of close-game persistence.

## Calibration used for every prior

| Quantity | Value | Basis |
|---|---|---|
| Our error variance | 8.9² = 79 wins² | project finding |
| Performance vs ratings (65%) | 51 wins², 7.2 wins RMS | project finding |
| Who played (25%) | 20 wins², 4.4 wins RMS | project finding |
| Close-game luck (10%) | 8 wins², 2.8 wins RMS | project finding |
| Wins per net-rating point | 2.7 per 82 games | derived from the 14.3 Pythagorean exponent in [FTE-PRED] |
| Cut RMSE by 0.5 (8.9 → 8.4) | remove 8.6 wins² | needs a captured signal of 1.1 net-rating points SD |
| Cut RMSE by 0.2 (8.9 → 8.7) | remove 3.5 wins² | needs 0.7 net-rating points SD |
| Game-outcome sampling floor | about 4.2 wins RMSE | my arithmetic: √(82 × 0.67 × 0.33), using the 67% figure in [LOPEZ]; check against our game data |

Our four leading features (+0.7, +0.5, −0.6, +0.5 net rating per SD) would together cut RMSE by about 0.57 wins if all were real, independent and full size. At half size, which is what our lineup-fit result did out of sample, the cut is about 0.14 wins.

Priors below are my probability that a **preseason-usable** version of the factor cuts our RMSE by at least 0.5 wins. I add the probability for 0.2 wins because the 0.5 bar puts nearly everything in the same low range.

## 1. Accuracy of preseason projections and Vegas

**[APBR18–APBR26]** Nine APBRmetrics contest threads; I read the final standings in seven. Each scores about 17–22 preseason entries against final wins for 30 teams. Forum scoreboards kept by one poster, fully out of sample. Entry labels (538R, EBPI, DRKO, LEBR, KPel) are decoded by me.

| Season | Vegas RMSE (MAE) | Best entry RMSE | Other systems (RMSE) |
|---|---|---|---|
| 2017-18 | 7.66 (6.08) | 7.07 | 538 7.24 |
| 2018-19 | 8.09 (6.70) | 6.97 | Pelton 7.93, 538 8.42 |
| 2019-20 | 8.76 (7.19) | 8.01 | Pelton 9.16, 538 9.56 (prorated to 82 games) |
| 2020-21 | 7.37 (5.55) | 7.13 | Pelton 8.44, 538 RAPTOR 8.89, ESPN BPI 11.52 (72-game season; scaling not stated) |
| 2022-23 | 7.48 (6.15) | 5.63 | LEBRON 5.97, DARKO 6.15, Pelton 6.34, ESPN BPI 7.05, 538 RAPTOR 7.61 |
| 2023-24 | 7.9 (6.56) | 7.1 | ESPN BPI 9.4, DARKO 9.9, Pelton 10.3, LEBRON 10.3 |
| 2024-25 | 10.7 (8.40) | 9.7 | Pelton 10.0; DARKO 9.15 (self-reported, not entered) |
| 2025-26 | no "vegas" row | 9.41 | DARKO 9.75, Pelton 11.72 |

In 2025-26 the two best rows ("bmgm" 9.41, "Ebet" 9.58) look like sportsbook lines.

- Vegas mean is 8.3 wins RMSE. The best entry averages 7.4, but it is picked after the fact, so that overstates achievable skill.
- No named system beats Vegas consistently. DARKO and LEBRON beat it by 1.3–1.5 in 2022-23 and lost by 2.0–2.4 in 2023-24.
- The market's own RMSE ranges from 7.4 to 10.7 by season, so compare systems season by season.
- A 2017 poster: "Relatively simple models will beat Vegas retrodictively if they can use minute information." No numbers were given.

**[CTG-PREDICT]** Cleaning the Glass probability contest, 2018-19: "Only 73 of the 1,260 participants who answered at least 15 questions ended with a positive score" against the crowd. One season, not win totals.

**[LOPEZ]** State-space model on betting odds for four leagues, 2006–2016. The median probability that the better team wins a neutral-site NBA game is 67%, the highest of the four. Peer reviewed.

Prior: this topic is the benchmark, not a factor. P(blending the Vegas total into our forecast cuts RMSE ≥ 0.5) = 55%; ≥ 0.2 = 80%.
Test: regress actual wins on our forecast and the Vegas total by season. Then regress (Vegas − ours) on the 18 roster features and coach variables to see what the market knows that we do not.

## 2. Roster continuity

**[FTE-PRED]** FiveThirtyEight's final model weights team Elo "by anywhere from 0 to 55 percent, based on the continuity between a team's current projected depth chart and its recent lineups." Continuity is used as a moderator of how much last year's team result carries over. It is not a bonus in itself. Their backtest is described but no numbers are published.

**[SIEWEKE]** (abstract only) NBA panel: team familiarity has a U-shaped relation to coordination errors. No effect size in wins.

**[ANDERSON]** Master's thesis: mid-season trades had "no generalizable effect on team performance." Weak design.

Prior: P(≥ 0.5) = 7%; P(≥ 0.2) = 30%. Published work treats continuity as a moderator; our own +0.5 is the only direct estimate.
Test: add the interaction (returning-minutes share × last season's forecast residual) and compare it with the continuity main effect, leaving one season out at a time.

## 3. Coaching

**[BERRY-FOWLER]** Randomization inference on coach tenures, NBA 1947–2017. Coach indicators give R² 0.422 for point margin against 0.315 under permuted tenures (p < .001), which the authors convert to 32% of residualized variation. "Coaches explain about 30 percent of the variation in points scored and allowed." Points scored (0.319) and allowed (0.277) are similar. Conference paper. It does not condition on player ratings, so roster eras that coincide with coach tenures can inflate it.

**[BERRI]** (abstract only; details from the summary in [BERRY-FOWLER]) Coach indicators on player performance, 62 coaches, 14 significant. "Most coaches, however, do not have a statistically significant impact on their players or their teams."

**[MARTINEZ]** 192 mid-season coach changes, 1949-50 to 2015-16: 23 significantly improved win percentage; "changing a coach only improved performance in approximately 12% of cases", about 5% worsened, 83% neutral.

**[APBR-COACH]** Forum summary of a coach-as-sixth-player RAPM by Jeremias Engelmann (original not opened): SD across coaches 0.84 points per 100 on offense, 1.91 on defense, 2.21 total. In-sample. A poster shows the implied ranges are not credible and that the coach average is +1.1. At 2.7 wins per point, an SD of 2.2 would be 6 wins, or 45% of our error variance.

Prior: P(≥ 0.5) = 12%; P(≥ 0.2) = 35%. The two designs that control for players find small effects; the one large estimate does not.
Test: coach random effect on forecast residuals, fitted on seasons before t and scored on season t. Run the same test for new-coach seasons separately.

## 4. Team defense versus individual defensive ratings

**[DARKO]** DARKO shifts weight from box score to on/off as possessions/(possessions + 10,000) on offense and possessions/(possessions + 6,000) on defense: "sooner on defense, where the box score sees less."

**[FTE-RAPTOR]** RAPTOR variables were screened on two three-year RAPM windows, 2013-14 to 2018-19. Nearest-defender opponent three-point makes were "highly predictive of in-sample RAPM but not at all predictive of out-of-sample RAPM."

**[FTE-DRAYMOND]** Five seasons of tracking data: opponent shooting by nearest defender is "basically as powerful as all box score defensive statistics combined" for predicting long-run defensive RAPM, and not redundant with them.

**[FRANKS]** Tracking data, 2013-14: defenders differ on two separate things. Hibbert lowers shot efficiency at the rim but faces more shots; Howard lowers shot frequency. Box defense records neither. Peer reviewed.

**[BPM]** Box Plus/Minus adds one constant to every player so the team sums to its rating.

**[APBR-COACH]** Coach SD on defense is about twice that on offense (1.91 against 0.84). [BERRY-FOWLER] does not show that gap.

Prior: P(≥ 0.5) = 12%; P(≥ 0.2) = 45%. The mechanism is well supported and our +0.7 held in 8 of 9 seasons. No source shows the size at the team-season level.
Test: split each team's forecast residual into offense and defense. If the defensive residual persists year to year within coach more than within roster, and the offensive one does not, it is a team or coach property.

## 5. Aging and development

**[WAKIM]** Functional data analysis of 645 NBA careers: mean curve peaks at age 26.3; the steepest gains are at 19–20 and 23–25, the steepest losses at 29–31. Preprint; no correction for who stays in the league.

**[SCHUCKERS]** Simulation plus NHL data: curves fitted only to observed players do not fall enough at older ages "because of selection bias: the only players that are observed at older ages are very good players." Imputing the missing players lowers RMSE. Peer reviewed, not NBA.

**[VACI]** (abstract only) Bayesian model of NBA careers: late decline depends on the player's development phase. No sizes in the abstract.

**[DARKO]** Separate age curve for every stat, with a stated selection-bias correction. No sizes published.

**[APBR-AGING]** A poster reading Engelmann's 1997–2022 RAPM curves: rookie season to peak is about +3 points per 100 on offense and +1.5 on defense. Secondhand.

Prior: P(≥ 0.5) = 10%; P(≥ 0.2) = 40%. Two of our findings point the same way: under-25s ranked worse than DARKO, and older rosters missing by −0.6. A curve that is too flat at both ends would produce both.
Test: player-level calibration by age. Plot realized minus projected rating by age bin, weighted by minutes. Positive under 25 and negative over 31 confirms it.

## 6. Injuries and availability

**[KUPFER]** 848 player-seasons, starters aged 24–30, 1994–2006. Games missed = 6 + 0.17 × last season's + 0.07 × the season before. His conclusion: "games missed last year are not a strong predictor of future games missed." Forum study with a clear method.

**[GUAN]** Injury reports 2023-24 to 2025-26: one of a team's three core players was ruled out for a medical reason in 2,441 of 6,722 team-games (36%). Preprint.

**[HERZOG]** (abstract only) League injury database, 1,233 player-seasons, 2014-15 to 2022-23: games missed for rest rose 125%. Rest did not lower later injury risk (hazard ratio 1.24, 95% CI 0.92–1.65).

**[KRISHNA]** (abstract only) Workload raises injury risk once instrumented with teammate absence. No sizes given.

Prior: availability is 25% of our error variance after the fact. P(a preseason version cuts ≥ 0.5) = 8%; P(≥ 0.2) = 30%.
Test: a player-level games-played model on age, minutes load and three years of games missed; measure how much of the 25% share it removes out of sample. If under a fifth, widen intervals and stop.

## 7. Close-game luck

**[APBR-PYTH]** 150 team-seasons (five seasons to 2018): wins minus Pythagorean wins correlates +0.26 with team age. The poster notes the next season broke the pattern. No year-to-year persistence figure.

**[FTE-PRED]** FiveThirtyEight converts projected points to wins with a fixed exponent of 14.3, so no team-specific close-game skill is carried.

Not found: a published year-to-year correlation of NBA close-game record.

Prior: P(≥ 0.5) = 2%; P(≥ 0.2) = 5%. The whole component is 2.8 wins RMS and nothing I read shows it is predictable.
Test: year-to-year correlation of (wins − Pythagorean wins) within franchise, and within coach.

## 8. Tanking, incentives, deadline

**[TAYLOR]** (abstract only) Three seasons under different lottery rules: "NBA teams are more likely to lose when incentives to lose are present."

**[PRICE]** (abstract only) All games 1977–2007, team and season fixed effects: more late-season losing in seasons with the largest incentive to finish last.

**[SOEBBING]** Point spreads 2003-04 to 2008-09: bettors price tanking for eliminated teams; in actual point differences only two parameters are significant, both in 2006-07.

Prior: P(≥ 0.5) = 8%; P(≥ 0.2) = 30%. The direction is established; no size in wins is reported in what I read.
Test: split each team's forecast error at the trade deadline. If teams forecast under 30 wins miss low only after the deadline, and realized minutes of their top players fall, add a forecast-dependent term.

## 9. Fit, synergy, diminishing returns

**[FTE-PRED]** The summed player rating is "multiplied by a scalar — 0.8 for the regular season and 0.9 for the playoffs — to account for diminishing returns". It is one constant for all teams, not a fit term.

**[APBR-DIMRET-USG]** Lineups with combined usage of 80–89% score 4 points per 100 below expectation; at 110–119% they score 1.7 above. The penalty is steeper for low-usage lineups. Lineup level, in-sample.

**[MARTONOSI]** Classifier for positive-margin lineups trained on 2017-18 and scored on 2018-19: precision 76.9% against a 62.1% base rate. Lineup level only.

**[ZHOU]** 2026 review: synergy measurement is established, but for predicting unseen lineups, "Validation remains sparse and conditioned on lineups coaches used."

Prior: P(≥ 0.5) = 3%; P(≥ 0.2) = 10%. Published work matches our result: real at the lineup level, with no team-level forecast gain shown anywhere.
Test: the slope of actual on forecast net rating. A slope below 1 calls for one scalar, as in [FTE-PRED], and for nothing more.

## 10. Other factors

**Team carry-over.** [FTE-PRED]: "giving Elo about 35 percent weight (and RAPTOR talent 65 percent) produces the best predictive results for future games, on average." This is the closest published match to our finding that teams which beat the forecast do so again (+0.5). Prior: P(≥ 0.5) = 15%; P(≥ 0.2) = 50%.

**Shooting luck.** [DALY]: defender-level opponent three-point percentage "has almost zero correlation year-to-year" (citing Narsu 2017, not opened). [KMEDVED-STAB]: a shooter's three-point percentage needs about 240 attempts of league-average padding. [FTE-RAPTOR] agrees. This fits our null for last year's three-point luck. Prior: P(≥ 0.5) = 4%; P(≥ 0.2) = 15%.

**Rest and travel.** [FTE-PRED]: a 46 Elo-point penalty for the second night of a back-to-back. [CHAREST] (abstract only), 2013–2020: away-then-home back-to-backs are won 54.4% of the time against 36.8% for home-then-away, and "every additional 500 km reduces the likelihood of winning by approximately 4%." [PINZONE] (abstract only) agrees on 2,461 games. These game-level effects largely even out over 82 games. Altitude: nothing opened. Prior: P(≥ 0.5) = 2%; P(≥ 0.2) = 5%.

Test for carry-over: add last season's team residual with a weight that rises with continuity; compare leave-one-season-out RMSE with the 8.9 baseline.

## Priors in one table

| # | Factor | P(cuts ≥ 0.5 wins) | P(cuts ≥ 0.2 wins) |
|---|---|---|---|
| 1 | Blend with Vegas total (benchmark) | 55% | 80% |
| 10a | Team carry-over weighted by continuity | 15% | 50% |
| 4 | Defense as a team or coach property | 12% | 45% |
| 3 | Coach effects | 12% | 35% |
| 5 | Age curve too flat at both ends | 10% | 40% |
| 6 | Availability, preseason-predictable part | 8% | 30% |
| 8 | Tanking and incentives | 8% | 30% |
| 2 | Continuity main effect | 7% | 30% |
| 10b | Shooting-luck regression | 4% | 15% |
| 9 | Lineup fit at team level | 3% | 10% |
| 7 | Close-game luck | 2% | 5% |
| 10c | Rest, travel, altitude | 2% | 5% |

Rows 3, 4, 2 and 10a overlap: a coach, a scheme and a stable roster would all show up as team carry-over. Their probabilities are not additive.

## Three hypotheses most worth testing

1. **Team carry-over weighted by continuity (15% / 50%).** It has the only published out-of-sample backing from a system built like ours, and it would absorb coach, scheme and continuity in one term.
   What would change my mind: leave-one-season-out gain under 0.1 wins, or last season's residual not predicting this season's once Vegas is in the regression.
2. **Defense is under-measured at the player level and partly belongs to the team or coach (12% / 45%).** Four independent sources agree on the mechanism, and it is our most consistent signal.
   What would change my mind: defensive residuals that follow players who change teams and do not stay with the coach; or the defense-tilt effect vanishing on the 2027 season.
3. **Age curve too flat at both ends (10% / 40%).** It is the one place a public system (DARKO) already beats us at the player level, and it would explain two of our findings at once.
   What would change my mind: flat player-level residuals by age after weighting by minutes; or a refit curve that fixes the under-25 ranking and leaves the older-roster effect unchanged.

Run the Vegas regression first in any case. It sets the ceiling for all three.

## Three to drop

1. **Close-game luck (2% / 5%).** What would change my mind: within-coach year-to-year correlation of wins minus Pythagorean wins above 0.25 on our 270 team-seasons.
2. **Lineup fit at the team level (3% / 10%).** What would change my mind: the fit term improving team forecasts for rosters with more than 40% new minutes, where it has the most room to matter.
3. **Shooting-luck regression, rest, travel and altitude (4% / 15% and 2% / 5%).** What would change my mind: last season's opponent three-point percentage, net of shot quality, predicting this season's forecast residual at |r| above 0.15.

Availability stays off the drop list: it is a quarter of the error, and the evidence says to model it as spread.

## Bibliography

Accessed 2026-12-19 for every entry.

[APBR17] Mike G et al. 2017. "2016-17 Team Win Projection Contest / Discussion." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=9188 Status: read (last two pages; no final table found).
[APBR18] Mike G et al. 2018. "2017-18 team win projection contest." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=9403 Status: read.
[APBR19] Mike G et al. 2019. "2018-19 team win projection contest." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=9503 Status: read.
[APBR20] Mike G et al. 2020. "2019-20 team win projection contest." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=9715 Status: read.
[APBR21] Mike G et al. 2021. "2020-21 team win projection contest." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=9842 Status: read.
[APBR23] Mike G et al. 2023. "2022-23 team win projection contest." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=9946 Status: read.
[APBR24] Mike G et al. 2024. "2023-24 team win projection contest." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=10034 Status: read.
[APBR25] Mike G et al. 2025. "2024-25 team win projection contest." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=10146 Status: read.
[APBR26] Mike G et al. 2026. "2025-26 team win projection contest." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=10234 Status: read.
[CTG-PREDICT] Falk, B. 2019. "Learning from Predict: Season 1." Cleaning the Glass. https://cleaningtheglass.com/learning-from-predict-season-1/ Status: read.
[LOPEZ] Lopez, M., Matthews, G., Baumer, B. 2018. "How often does the best team win? A unified approach to understanding randomness in North American sport." Annals of Applied Statistics. https://arxiv.org/pdf/1701.05976 Status: read.
[FTE-PRED] Silver, N., Boice, J., Paine, N., Best, R., Fuong, H. 2022. "How Our NBA Predictions Work." FiveThirtyEight (archived). https://web.archive.org/web/2023/https://fivethirtyeight.com/methodology/how-our-nba-predictions-work/ Status: read.
[FTE-RAPTOR] Silver, N. 2019. "How Our RAPTOR Metric Works." FiveThirtyEight (archived). https://web.archive.org/web/2022/https://fivethirtyeight.com/features/how-our-raptor-metric-works/ Status: read.
[FTE-DRAYMOND] Silver, N. 2019. "A Better Way To Evaluate NBA Defense." FiveThirtyEight (archived). https://web.archive.org/web/2022/https://fivethirtyeight.com/features/a-better-way-to-evaluate-nba-defense/ Status: read.
[BREF-CONT] Sports Reference. n.d. "NBA Roster Continuity." Basketball-Reference. https://www.basketball-reference.com/friv/continuity.html Status: read (data table only).
[SIEWEKE] Sieweke, J., Zhao, B. 2015. "The impact of team familiarity and team leader experience on team coordination errors." Journal of Organizational Behavior. https://doi.org/10.1002/job.1993 Status: read (abstract only).
[ANDERSON] Anderson, N. 2016. "An analysis of the effect of mid-season trades on team performance in the National Basketball Association." MS thesis, University of Texas at Austin. https://repositories.lib.utexas.edu/handle/2152/39426 Status: read.
[BERRY-FOWLER] Berry, C., Fowler, A. 2019. "How Much Do Coaches Matter?" MIT Sloan Sports Analytics Conference. https://cdn.prod.website-files.com/68d6be744d7efccc2207f571/68d6be744d7efccc2207faa9_Do-Coaches-Matter.pdf Status: read.
[BERRI] Berri, D., Leeds, M., Leeds, E., Mondello, M. 2009. "The Role of Managers in Team Performance." International Journal of Sport Finance 4(2). https://ideas.repec.org/a/jsf/intjsf/v4y2009i2p75-93.html Status: read (abstract only).
[MARTINEZ] Martínez, J. 2017. "New approaches of the effect of midseason coaching change on team performance in the history of the NBA." RICYDE. https://doi.org/10.5232/ricyde2017.04901 Status: read.
[APBR-COACH] Crow, schtevie et al. 2024. "Coaching RAPM (& more splits and variations)." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=10074 Status: read (page 1).
[DARKO] Medvedovsky, K. n.d. "About DARKO." https://www.darko.app/about Status: read.
[BPM] Myers, D. 2020. "About Box Plus/Minus (BPM)." Basketball-Reference. https://www.basketball-reference.com/about/bpm2.html Status: read.
[FRANKS] Franks, A., Miller, A., Bornn, L., Goldsberry, K. 2015. "Characterizing the spatial structure of defensive skill in professional basketball." Annals of Applied Statistics. https://arxiv.org/pdf/1405.0231 Status: read.
[DALY] Daly-Grafstein, D., Bornn, L. 2019. "Using In-Game Shot Trajectories to Better Understand Defensive Impact in the NBA." arXiv. https://arxiv.org/pdf/1905.00822 Status: read.
[WAKIM] Wakim, A., Jin, J. 2014. "Functional Data Analysis of Aging Curves in Sports." arXiv. https://arxiv.org/pdf/1403.7548 Status: read.
[SCHUCKERS] Schuckers, M., Lopez, M., Macdonald, B. 2023. "Estimation of player aging curves using regression and imputation." Annals of Operations Research. https://arxiv.org/pdf/2110.14017 Status: read.
[VACI] Vaci, N., Cocić, D., Gula, B., Bilalić, M. 2019. "Large data and Bayesian modeling—aging curves of NBA players." Behavior Research Methods. https://doi.org/10.3758/s13428-018-1183-8 Status: read (abstract only).
[APBR-AGING] J.E., Crow et al. 2022. "26-year RAPM and updates to the aging curve." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=9951 Status: read (page 1).
[KUPFER] Küpfer, E. 2006 (reposted 2011). "Predicting games missed to injuries." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=99 Status: read.
[GUAN] Guan, T., Zhou, Y. 2026. "Who Fills the Gap? Role Similarity and Teammates' Minutes When NBA Players Are Ruled Out." arXiv. https://arxiv.org/pdf/2611.34688 Status: read (abstract and introduction).
[HERZOG] Herzog, M., Brink, A., Gondalia, R., DiFiori, J., Mack, C. 2026. "The Relationship Between Games Missed for Rest or Load Management and Injury in the National Basketball Association, 2014-15 Through 2022-23." Sports Medicine. https://doi.org/10.1007/s40279-026-02457-w Status: read (abstract only).
[KRISHNA] Krishna, K., Lychagin, S., McLean, L. 2026. "Injury, Workload, and the Strategic Response of Coaches in the NBA." NBER Working Paper 35803. https://www.nber.org/papers/w35803 Status: read (abstract only).
[APBR-PYTH] Mike G et al. 2019. "Wins vs Pythagorean Wins." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=9566 Status: read (page 1).
[TAYLOR] Taylor, B., Trogdon, J. 2002. "Losing to Win: Tournament Incentives in the National Basketball Association." Journal of Labor Economics 20(1). https://ideas.repec.org/a/ucp/jlabec/v20y2002i1p23-41.html Status: read (abstract only).
[PRICE] Price, J., Soebbing, B., Berri, D., Humphreys, B. 2010. "Tournament Incentives, League Policy, and NBA Team Performance Revisited." Journal of Sports Economics 11(2). https://ideas.repec.org/a/sae/jospec/v11y2010i2p117-135.html Status: read (abstract only).
[SOEBBING] Soebbing, B., Humphreys, B. 2010. "Do Gamblers Think That Teams Tank? Evidence from the NBA." University of Alberta working paper 2010-13. https://sites.ualberta.ca/~econwps/2010/wp2010-13.pdf Status: read.
[APBR-DIMRET-USG] colts18 et al. 2015. "Proof of Diminishing returns on Rebounds, USG-EFF, and more." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=8844 Status: read (page 1).
[APBR-DIMRET-RAPM] colts18, DSMok1 et al. 2014. "Is there diminishing returns to RAPM?" APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=8650 Status: read.
[MARTONOSI] Martonosi, S., Gonzalez, M., Oshiro, N. 2023. "Predicting elite NBA lineups using individual player order statistics." Journal of Quantitative Analysis in Sports. https://arxiv.org/pdf/2303.04963 Status: read.
[ZHOU] Zhou, Y., Guan, T. 2026. "From Metrics to Decisions in NBA Analytics: A Critical Integrative Review and Decision-Readiness Framework." arXiv. https://arxiv.org/pdf/2609.27245 Status: read (evidence table and synergy sections).
[KMEDVED-STAB] Medvedovsky, K. 2020. "NBA Stabilization Rates and the Padding Approach." https://kmedved.com/2020/08/06/nba-stabilization-rates-and-the-padding-approach/ Status: read.
[CHAREST] Charest, J., Samuels, C., Bastien, C., Lawson, D., Grandner, M. 2021. "Impacts of travel distance and travel direction on back-to-back games in the National Basketball Association." Journal of Clinical Sleep Medicine. https://doi.org/10.5664/jcsm.9446 Status: read (abstract only).
[PINZONE] Pinzone, A., Gant, R., Magee, M., Barkley, J., Jajtner, A. 2026. "Relative Rest Index Influences Team Performance and Game Outcomes in Recent NBA Competition." Journal of Strength and Conditioning Research 40(5). https://doi.org/10.1519/jsc.0000000000005365 Status: read (abstract only).

Not checked (blocked, paywalled or not found; nothing above relies on them):

[BERMAN] Berman, S., Down, J., Hill, C. 2002. "Tacit Knowledge as a Source of Competitive Advantage in the National Basketball Association." Academy of Management Journal. https://doi.org/10.5465/3069282 Status: not checked (paywalled).
[MAYMIN] Maymin, A., Maymin, P., Shen, E. 2013. "NBA Chemistry: Positive and Negative Synergies in Basketball." https://papers.ssrn.com/sol3/papers.cfm?abstract_id=1935972 Status: not checked (SSRN blocked the request).
[WITUS] Witus, E. 2008. "Diminishing Returns for Scoring: Usage vs. Efficiency." Count the Basket. http://www.countthebasket.com/blog/2008/03/06/diminishing-returns-for-scoring-usage-vs-efficiency/ Status: not checked (page gone; archive unavailable).
[ENGELMANN] Engelmann, J. 2022–2024. Coach RAPM post and aging curves. https://xrapm.com/ Status: not checked (page has no readable text; original post not opened).
[NARSU] Narsu, K. 2017. Year-to-year stability of opponent three-point percentage. Nylon Calculus. URL not found. Status: not checked.
[ENTINE] Entine, O., Small, D. 2008. "The Role of Rest in the NBA Home-Court Advantage." Journal of Quantitative Analysis in Sports. https://doi.org/10.2202/1559-0410.1106 Status: not checked (download failed).
[LEBRON] BBall Index. n.d. "LEBRON Introduction." https://www.bball-index.com/lebron-introduction/ Status: not checked (bot check).
[KENPOM] Pomeroy, K. n.d. "Offense vs. Defense: 3-point percentage." https://kenpom.com/blog/offense-vs-defense-3-point-percentage/ Status: not checked (empty response).
[STOTTS] Stotts, J. n.d. In Street Clothes injury database. https://instreetclothes.com/ Status: not checked (home page only; no games-lost analysis found).
[PELTON] Pelton, K. Annual ESPN win projections and reviews. Status: not checked (paywalled; his results appear only through the APBR tables).
[OLIVER] Oliver, D. 2004. Basketball on Paper (skill curves). Status: not checked (book).
[GOLDBERG] Goldberg, M. 2017. "Evaluating Lineups and Complementary Play Styles in the NBA." Harvard senior thesis. http://nrs.harvard.edu/urn-3:HUL.InstRepos:38811515 Status: not checked (download failed).
[FTE-CHECK] FiveThirtyEight. "Checking Our Work: NBA." https://projects.fivethirtyeight.com/checking-our-work/nba/ Status: not checked (not archived).
[EPM] Snarr, T. n.d. "About EPM." https://dunksandthrees.com/about/epm Status: not checked for accuracy claims (page opened; no season win-total results on it).
