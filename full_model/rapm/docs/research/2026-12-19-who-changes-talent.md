# Who changes level, and what warns of it: outside evidence and hypotheses for BOOKER

2026-12-19. Outside reading only; nothing here was run on our data. 34 sources read (6 of them abstract only), 11 not checked. Raw text of every opened source is in `refs/<Key>.txt`. Keys in brackets point to the bibliography.

## Summary

- Strong evidence: the size of year-to-year change falls with age and with career sample, and the systems that do well on young players build that in. Weak or absent evidence: most named "breakout signals".
- Best-supported leading indicator: joint movement in fast-settling stats (free-throw %, shot mix, usage, assist rate) ahead of slow-settling ones (3-point %, plus-minus).
- Offense depends on lineup context (about 0.25 points per 100 possessions per point of summed usage); defense added up without loss in the one test found.
- Major injuries cut minutes and scoring in the first season back; per-minute defense holds.
- No public system I could open publishes forecast error by age or player type.
- Contract years and coaching hires have small or unidentifiable effects on player level.

## 1. How much more do young players change?

**[PELTON-AGING]** Share of players whose rating rose the next season, SCHOENE database, 1979-80 to 2008-09, 250+ minutes in both seasons: age 20, 69% (n=59); 22, 70% (n=254); 23, 60% (n=630); 25, 52% (n=791); 27, 44% (n=714); 30, 38% (n=543); 33, 33% (n=273); 36, 25% (n=88). Peak 27.1. Pelton's caution: 25 and 26 are "not high enough above 50 percent to be statistically certain". Strength: moderate; survivors only, direction only.

**[BRAHME-FRANKS]** Joint Bayesian career model, 17 metrics, more than 2,000 players, 1997-2026, with a survival model for exits. Most metrics peak between 20 and 25; blocks and offensive rebounds earliest; FT%, 3P% and assists later; 3-point attempt rate rises into the early 30s. Minutes, offensive BPM and games played change most over a career; blocks, defensive rebounds and steals change little. Their Table 3 shows uncertainty by experience: the 95% interval on peak offensive BPM is about 6 points wide after two seasons (McCain −1.0 to 5.2) and about 4 after six (Edwards 2.6 to 6.5). Strength: strong on shapes by stat; box-score metrics only.

**[APBR-RAPM-AGE]** Engelmann's 2013 RAPM with age as an extra regressor, lineup data 2000 to December 2012. Readers put the peak near 28 and the expected gain at 24 near +0.3 points per 100. The author's caveat: the curve is "expected performance IF the coach actually decides to give that player minutes". **[APBR-AGING26]** (1997-2022 rerun): a reader's summary is a rookie-to-peak rise of about 3 points on offense and 1.5 on defense. Strength: weak (forum readings of charts), but it is the only lineup-based curve found, and it says young players' growth is two-thirds offense.

**Survivor bias.** [DARKO-FORGETS]: averaging by age makes 37-year-olds look better than 36-year-olds; DARKO models survival separately from change given survival. [SCHUCKERS] (hockey, simulation): naive curves turn upward after about 33, and curve error is largest at entry ages and after 30. [FTE-CARMELO] admits its minutes forecasts for old players are optimistic for this reason. Our finding that 33+ decline more than our curve is the expected sign if the curve was fit on survivors.

**What systems do about it.** [DARKO-ABOUT]: update size varies "by player and by stat, depending on DARKO's confidence in its prior estimate"; forgetting rates are adjusted by age; the lineup share of the rating is career possessions / (possessions + 10,000) on offense and + 6,000 on defense, so a one-season starter (about 5,000 possessions) is 67% box score on offense. [FTE-PRED]: the prior's weight varies with age and experience. Neither publishes a variance-by-age number.

## 2. Leading indicators of a real change

**Fast stats lead slow stats.** [DARKO-STAB] (637,000 player-game rows, 2000-01 to 2025-26; first version [KMEDVED-STAB]): the league-average padding that best predicts rest of season is 26 attempts for FT%, 263 for 3P%, 128 for 2P%, 4.8 shots for 3-point attempt rate, 76 possessions for usage, 160 for blocks per 100, 671 for steals per 100, 998 for plus-minus per 100. A free-throw change is believable about ten times sooner than a 3-point change. [DARKO-FORGETS]: DARKO tracks the first and second derivative of each stat and believes a 3P% jump sooner when FT% is rising with it (Ingram, 2019-20); the author checks such features with SHAP values and a shuffled-feature test. Strength: strong for settling rates; the breakout claim is a design statement with one example and no published effect size.

**Draft slot and youth.** [FTE-CARMELO]: earlier picks have "a higher ceiling ... even once we control for other variables", an effect that "diminishes after a player's first few NBA seasons". [FTE-RAPTOR]: forecasts use height, age, draft position and All-NBA history because they improved out-of-sample prediction; international rookies from stronger leagues start faster "but do not necessarily show as much improvement" later. [DARKO-ABOUT] uses age, slot and height only before the first game. [COATES] (1987-89 drafts): earlier picks have longer careers. This matches our null on slot outside the first seasons; our second-season top-10 bump (+0.42) sits inside the exception.

**Steals and assists for the very young.** [DARKO-FORGETS]: after nine games Şengün ranked third or fourth in his class on projected peak because of steal and assist rates at 19, while his current rating was −3.2 (29th of 37). One case; the author names Anthony Edwards as a miss of the same early read.

**Not found.** No opened source measures a "third-year leap", second-half improvement, minutes growth, or G-League or college carry-over with an effect size. [BLACKPORT] gives one rule: attempts before and after a role change should not be pooled, so a post-change shift deserves more belief than its sample alone gives.

## 3. What settles fast, what settles slow

From [DARKO-STAB] and [DARKO-ABOUT] (half-lives for a 31-year-old): role (minutes, starting) is forgotten in 1 to 3 games; shot mix and usage in 13 to 17 games; assist rate 24; blocks 41; steal rate 75; turnovers 1.1 seasons; FT% 1.4 seasons; 3P% 1.5 seasons; rim % 2.5 seasons. [BLACKPORT] (split-half reliability): 750 threes for 50% reliability, more than any player's season at the time. [FTE-RAPTOR]: opponents' 3-point makes with a player as nearest defender predicted RAPM in sample and "not at all" out of sample. Team level [DARKO-STAB]: net rating is half signal after 9 games, offense and defense separately after 28 to 32, opponent 3P% after about 9,000 attempts (three seasons).

Who is least reliable follows directly: players whose value rests on 3P% over fewer than about 250 attempts, players whose rating is mostly lineup evidence on under about 5,000 possessions, and defenders whose case rests on opponent shooting. Players defined by shot mix, usage, rebounding and blocks are known quickly.

## 4. Role and context

**[WITUS]** 8,116 lineups, 2007-08 to February 28. Lineup offense minus the usage-weighted sum of its players' individual ratings, regressed on summed usage: 0.24 to 0.27 (SE 0.04 to 0.09), about 0.25 points per 100 possessions for each percentage point of summed usage below 100%. **[APBR-DIMRET]** (2015, larger unspecified sample): lineups with 80-89% summed usage scored 4.0 per 100 below expectation, 110-119% only 1.7 above; under 80%, −7.1; over 120%, +2.8. Asking low-usage players to do more costs more than asking high-usage players to do less gains. The same post found no shortfall on defense: lineups of good defenders "typically perform as expected". Strength: moderate for offense (two lineup studies, same sign and size); weak for defense (one forum post, no error bars).

**Team changers.** [DARKO-ABOUT]: changing teams "has a big impact on some box-score components", and DARKO "gets less confident" about movers and learns faster on them. [FTE-RAPTOR] chose its weights by how well they predicted RAPM for players who changed teams between 2013-16 and 2016-19. Neither publishes a retention figure to set against our 70% for offense.

**Coaches.** [BERRY-FOWLER] (randomization inference, NBA 1947-2017): coaches explain about 30% of the variance in points scored, points allowed, margin and wins. That measures how much coaches differ, not whether a hire can be forecast; their review reports that earlier studies of coaching changes mostly found nothing. [DARKO-FORGETS]: coach RAPM shrinks to zero when its penalty is fit to the data. [GUAN] (2,441 team-games): role similarity predicts who absorbs a missing player's minutes (+0.63 minutes per SD) but did not improve minute forecasts.

## 5. Injuries

- **ACL.** [DEFRODA]: 26 reconstructions, 2010-2019. 84% returned; PER 19.3% lower in the first season back (p=.006), not different in the second; games played 78.5% → 48.4% → 62.1% of the schedule. [VAUDREUIL]: 35 players, 2000-2015; 91% returned; PER −6.2 for All-Stars, −7 for players paid under $1.5M. [PUBMED-ABSTRACTS] (ElNemer 2025, 67 tears, matched controls): PER 13.1 → 9.9 against 13.2 → 12.9; older age and heavier prior minutes predicted the larger drop.
- **Achilles.** [MAMAN]: 22 ruptures, 2000-2025; 13 of 15 with follow-up returned, at 10.8 months. Minutes −7.6 per game, effective FG% −5.5 points, scoring −3.4 points per 48 minutes; per-48 defensive numbers held. [MEADOWS]: 37 players, 1992-2019; 78% returned; 31% of those were out of the league within three years.
- **Lower leg in general.** [CEASAR]: 255 injuries, 2010-11 to 2018-19; game score 9.82 → 8.75, significant only for players taller and heavier than average; no controls. [BULLOCK]: lower minutes and points for two seasons after severe injury (direction only; I could not confirm the units).
- **History as a predictor.** [PUBMED-ABSTRACTS]: 18 of 51 Achilles ruptures followed a missed game for the same tendon; 34 of 125 ACL tears followed a time-loss injury within 90 days. No rate for uninjured players is given, so these are not risk estimates.
- **Long absences in DARKO.** [DARKO-FORGETS]: regress toward average, then learn faster on return; this "improved the model overall".

Strength: series are small (22 to 67), survivors only, and use PER or game score. The usable pattern: first season back is lower on minutes and offense, defense holds, outcomes are widely spread.

## 6. Old players

[PELTON-AGING]: a third of 33- and 34-year-olds still improve (n=273, 205). [BRAHME-FRANKS]: decline is mostly minutes, availability and offensive impact; minutes fall faster after the peak than they rose before it, the nearest thing to a cliff, while skill stats glide and 2-point % decays slowly. [WAKIM] (Win Shares, players with 8+ seasons entering 1981-82 or later): three aging patterns, related to scoring ability, and "aging pattern is independent of position". [APBR-AGING-TYPE]: of 50 players with 5,000+ minutes after age 35 since 1978, 23 came from the most defense-tilted third of careers and 14 from the most offense-tilted third (descriptive, weak). No quantified shooters-versus-athletes comparison was found.

## 7. What projection systems do

| System | How it treats uncertainty by player type | Publishes error by type? |
|---|---|---|
| DARKO [DARKO-ABOUT] | Per-stat, per-player update size; age-adjusted forgetting; faster learning after team change or long absence; lineup weight grows with possessions | No. Only "beat two DFS sites on every stat but minutes" |
| CARMELO [FTE-CARMELO] | Comparables within half a year of age; 80% interval from the comps (Wall: 4.7 to 12.9 WAR); wider for "young players ... or players coming off injury" | No. Backtest claim of 10% over a simple baseline |
| RAPTOR forecasts [FTE-PRED] | Prior weight by age and experience; no in-season update before 100 minutes, phased in to 1,000; Elo weight 0-55% by roster continuity | Not archived (see not checked) |
| EPM [EPM] | Per-stat decay fit to predict next game; age effect differs by stat | No. Game margin error (9.6 points backtest) and skill error against season-to-date averages (2-5% better on rate stats) |
| LEBRON [LEBRON] | Box prior padded toward the average for the player's offensive role, not the league | No |
| SCHOENE [PELTON-AGING] | Three-year age-adjusted average; separate curves by player type | Not found |

## 8. Teams

The companion memo `2026-12-19-why-teams-miss-projections.md` covers this; I add only what I opened. [FTE-PRED]: summed player talent is multiplied by 0.8 for diminishing returns, and the team's own recent results get up to 55% weight only when the roster is continuous. [APBR-AGE-TEAM]: across 2000-2014 team seasons, year-to-year change in average age correlated .288 with SRS (as I read the post, change against change: teams that got older got better). [APBR-DIMRET]: each year of lineup age advantage was worth 0.94 points per 100. [SOEBBING] (abstract only): betting lines move as if late-season tanking is real. These point to young, high-turnover rosters as the hardest to forecast.

## 9. What does not predict change

- **Contract year.** [STIROH] (1980s-90s): better before signing, worse after. [WALD] (3,330 player-seasons): +8.3% of an SD in BPM in a contract year, absent when the team holds an option. [OWSIK-TAN] (2026): no significant contract-year change in four advanced metrics, a significant dip the season after signing. At most about 0.1 SD.
- **Coaching hires as a forecastable effect** (section 4).
- **Position as an aging modifier** [WAKIM].
- **Team results beyond the players.** [FTE-RAPTOR] dropped its team adjustment from forecasts: the gap between a team's margin and its players' stats "may actually be due mostly to luck".
- **Opponent 3-point shooting** [DARKO-STAB], [FTE-RAPTOR].

## Hypotheses for our data

"Miss" = next-season rating minus our calibrated forecast, points per 100 possessions. "Lasting spread" = square root of the covariance between a player's miss in t+1 and in t+2. Prior = my probability the pattern appears at the stated size.

| # | Player or team type | Prediction and size | Prior | Most decisive test |
|---|---|---|---|---|
| H1 | Age 22 and under vs 27-31 | Lasting spread at least 1.5 times larger | 80% | Covariance of t+1 and t+2 misses by age band, bootstrap over players |
| H2 | Under 5,000 career possessions vs 15,000+, same age band | Lasting spread at least 1.3 times larger; experience matters beyond age | 60% | Same statistic within 23-26-year-olds split by career possessions |
| H3 | Any player | A variance model on age, career possessions, team change, last-season minutes and layoff ranks absolute miss at rank correlation .15 or more; our posterior sd stays under .05 | 75% | Walk-forward 2021-2026, Spearman of predicted sd with absolute miss |
| H4 | Age 25 and under, FT% up 4+ points and 3-point attempt rate up 5+ points on the prior two-season average | Offensive miss +0.3 or more | 45% | Flagged vs unflagged at the same age and rating, walk-forward, sign count by season |
| H5 | Under 250 career 3PA | Top vs bottom FT% third differ by 0.25+ in next-season offensive miss | 35% | Group means, bootstrap; check 3P% change as the mechanism |
| H6 | Under 23 vs 26+ | Weight on second-half form at least twice as large for the young, lifting under-25 rank correlation by .02 | 45% | Add an age interaction to the ridge; compare walk-forward rank correlation under 25 |
| H7 | First-round picks in seasons 2-3 | The bump tracks entry age (19-20) and not slot: 0.25+ for young entrants at any slot | 50% | Two-way table of entry age by slot third, mean miss |
| H8 | Age 22 and under, top-quarter steal rate for position | Total miss +0.25 or more | 30% | Group mean vs same-age rest, both yardsticks |
| H9 | Team changers | Offensive retention falls with usage crowding: 0.2 less offense per 5 points of projected summed starter usage above 100, and more below 90 | 40% | Regress mover offensive miss on destination projected summed usage, piecewise |
| H10 | Team changers | Defensive lasting spread no larger than stayers' (ratio under 1.15) while offensive ratio is 1.25+ | 60% | Lasting spread by side, movers vs stayers |
| H11 | Under 500 minutes after 1,500+ the season before | Year-back offense −0.4 or worse, defense within ±0.15, total spread 1.4 times larger, no miss in year two | 50% | Mean and SD of miss by side in t+1 and t+2 vs matched controls |
| H12 | Age 33+ | The extra decline is offense (−0.3 or worse) and minutes; defense within ±0.15 | 50% | Miss by side; realized minus projected minutes |
| H13 | Age 31+, top third 3-point attempt rate and FT% vs top third rim rate | Shooters' miss better by 0.3+ | 35% | Group difference, both yardsticks |
| H14 | Bigs vs guards, age 31+ | Difference of 0.3+ either way | 15% | Height thirds, miss by side |
| H15 | Minutes-weighted team age 24.5 or less; under half of minutes returning | Absolute miss vs Vegas larger by 1.5+ wins | 45% each | Absolute error by group, permutation over seasons |
| H16 | New-coach teams | Player miss spread ratio 1.15+; team absolute error +1 win | 25% | Variance ratio; absolute error |
| H17 | Projected minutes up 30%+ | Miss +0.2 or more | 25% | Group mean, walk-forward |

## Test first

1. **H3, a variance model.** Every system that handles young players well sizes its update by age, sample, team change and absence. Changes my mind: predicted sd ranks absolute miss below .08 walk-forward.
2. **H1 and H2, spread by age and experience.** They set band widths and say whether to key on age or possessions. Changes my mind: a ratio under 1.2 with an interval excluding 1.5.
3. **H4, joint FT% and shot-mix movement.** The one breakout signal with a mechanism and a system that uses it. Changes my mind: offensive miss under +0.1, or the sign flips in three of six seasons.
4. **H11, return from a lost season.** Clinical series agree on direction and side. Changes my mind: no offensive shortfall and a spread ratio under 1.15.
5. **H6, second-half form by age.** Cheap, and aimed at the under-25 gap to DARKO. Changes my mind: under-25 rank correlation moves by less than .01.

## Do not bother

1. **Contract year.** No contract data, and the effect is at most about 0.1 SD. Changes my mind: a clean contract table and a pre-registered effect of 0.3+.
2. **New coach as a direction** (the mean in H16). Hires cannot be separated from rosters. Changes my mind: a 2+ win gap against Vegas in 8 of 10 seasons.
3. **Position as an aging modifier** (H14). Changes my mind: a 0.3+ gap that survives controlling shot profile.
4. **Draft slot after season three.** Our null matches CARMELO's description. Changes my mind: slot ranking misses in seasons 4-6 at .05+.
5. **Athleticism, wingspan, college or G-League carry-over.** Not in our tables; no effect sizes found for players already rated. Changes my mind: an opened study showing out-of-sample gains for players past their rookie year.

## Limits of this review

Search engines refused scripted requests, so coverage rests on direct links, forum search and archive indexes. Forum sources are readings of charts without error bars. Clinical series use PER and game score, which reward minutes and scoring.

## Bibliography

Accessed 2026-12-19 unless noted.

**Read**

- [DARKO-ABOUT] Medvedovsky, K. n.d. "What is DARKO?" darko.app. https://www.darko.app/about Status: read.
- [DARKO-FORGETS] Medvedovsky, K. 2026. "How DARKO Forgets." darko.app research. https://www.darko.app/research/how-darko-forgets Status: read.
- [DARKO-STAB] Medvedovsky, K. 2020, updated 2026-11-17. "NBA Stabilization Rates and the Padding Approach." darko.app research. https://www.darko.app/research/stabilization-rates-and-the-padding-approach Status: read.
- [KMEDVED-STAB] Medvedovsky, K. 2020. "NBA Stabilization Rates and the Padding Approach" (original). https://kmedved.com/2020/08/06/nba-stabilization-rates-and-the-padding-approach/ Status: read (table is an image; numbers taken from [DARKO-STAB]).
- [BLACKPORT] Blackport, D. 2014. "How Long Does It Take For Three Point Shooting To Stabilize?" Nylon Calculus (archived). https://web.archive.org/web/2016/http://nyloncalculus.com/2014/08/29/long-take-three-point-shooting-stabilize/ Status: read.
- [PELTON-AGING] Pelton, K. 2009. "On NBA Aging." Basketball Prospectus Unfiltered (archived). https://web.archive.org/web/2012/http://basketballprospectus.com/unfiltered/?p=399 Status: read.
- [BRAHME-FRANKS] Brahme, A., Franks, A. 2026. "Concave Processes for Multi-Task Career Trajectories: Evaluating Aging Across Multiple Measures of NBA Performance." arXiv 2609.33752. https://arxiv.org/pdf/2609.33752 Status: read.
- [WAKIM] Wakim, A., Jin, J. 2014. "Functional Data Analysis of Aging Curves in Sports." arXiv 1403.7548. https://arxiv.org/pdf/1403.7548 Status: read (abstract and NBA section).
- [SCHUCKERS] Schuckers, M., Lopez, M., Macdonald, B. 2023. "Estimation of Player Aging Curves Using Regression and Imputation." arXiv 2110.14017. https://arxiv.org/pdf/2110.14017 Status: read (hockey).
- [APBR-RAPM-AGE] J.E. (Engelmann) et al. 2013. "RAPM aging curve." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=8308 Status: read (page 1; charts not visible).
- [APBR-AGING26] J.E., Crow et al. 2022. "26-year RAPM and updates to the aging curve." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=9951 Status: read (page 1).
- [APBR-AGING-TYPE] Crow, Mike G et al. 2014-15. "Improving aging curves." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=8801 Status: read.
- [APBR-AGE-TEAM] Crow, Mike G. 2014. "Aging curves by team quality tier." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=8679 Status: read.
- [APBR-DIMRET] colts18 et al. 2015. "Proof of Diminishing returns on Rebounds, USG-EFF, and more." APBRmetrics forum. https://www.apbr.org/metrics/viewtopic.php?t=8844 Status: read (page 1).
- [WITUS] Witus, E. 2008. "Diminishing Returns for Scoring - Usage vs. Efficiency." Count the Basket (archived). https://web.archive.org/web/2012/http://www.countthebasket.com/blog/2008/03/06/diminishing-returns-for-scoring-usage-vs-efficiency/ Status: read.
- [FTE-CARMELO] Silver, N. 2015. "We're Predicting The Career Of Every NBA Player. Here's How." FiveThirtyEight (archived). https://web.archive.org/web/2023/https://fivethirtyeight.com/features/how-were-predicting-nba-player-career/ Status: read.
- [FTE-RAPTOR] Silver, N. 2019. "How Our RAPTOR Metric Works." FiveThirtyEight (archived). https://web.archive.org/web/2023/https://fivethirtyeight.com/features/how-our-raptor-metric-works/ Status: read (searched sections).
- [FTE-PRED] FiveThirtyEight. 2022. "How Our NBA Predictions Work." (archived). https://web.archive.org/web/2023/https://fivethirtyeight.com/methodology/how-our-nba-predictions-work/ Status: read.
- [EPM] Snarr, T. 2026. "About EPM." Dunks and Threes. https://dunksandthrees.com/about/epm Status: read (methods sections).
- [LEBRON] BBall Index. n.d. "LEBRON Introduction." (archived). https://web.archive.org/web/2023/https://www.bball-index.com/lebron-introduction/ Status: read.
- [DEFRODA] DeFroda, S., Patel, D., Milner, J., Yang, D., Owens, B. 2021. "Performance After Anterior Cruciate Ligament Reconstruction in National Basketball Association Players." Orthopaedic Journal of Sports Medicine. https://doi.org/10.1177/2325967120981649 Status: read.
- [VAUDREUIL] Vaudreuil, N., van Eck, C., Lombardo, S., Kharrazi, F. 2021. "Economic and Performance Impact of Anterior Cruciate Ligament Injury in National Basketball Association Players." Orthopaedic Journal of Sports Medicine. https://doi.org/10.1177/23259671211026617 Status: read.
- [MAMAN] Maman, Steinfeld, Ginesin, Yonai et al. 2026. "Achilles Tendon Rupture in the NBA: Return to Play, Performance Decline, and Temporal Trends (2000-2025)." Orthopaedic Journal of Sports Medicine. https://doi.org/10.1177/23259671261461403 Status: read.
- [MEADOWS] Meadows, Ye, Qiu, Iyawe et al. 2024. "Economic and Performance Analysis of Achilles Tendon Rupture in the National Basketball Association." Orthopaedic Journal of Sports Medicine. https://doi.org/10.1177/23259671241279388 Status: read.
- [CEASAR] Ceasar, Yeich, Shafeek, Kumar et al. 2024. "The Impact of Knee and Ankle Injuries on National Basketball Association Player Performance Post-injury." Cureus. https://doi.org/10.7759/cureus.58943 Status: read.
- [BULLOCK] Bullock, Ferguson, Arundale, Martin et al. 2022. "Return to performance following severe ankle, knee, and hip injuries in National Basketball Association players." PNAS Nexus. https://doi.org/10.1093/pnasnexus/pgac176 Status: read (results; units of estimates unclear, direction only).
- [WALD] Wald, E. S. 2016. "Gaming the System: Loss Aversion and the Contract Year Effect in the NBA." UC Santa Barbara honors thesis. https://escholarship.org/uc/item/08f7j314 Status: read.
- [BERRY-FOWLER] Berry, C., Fowler, A. 2019. "How Much Do Coaches Matter?" MIT Sloan Sports Analytics Conference. https://cdn.prod.website-files.com/68d6be744d7efccc2207f571/68d6be744d7efccc2207faa9_Do-Coaches-Matter.pdf Status: read.

**Read (abstract only)**

- [PUBMED-ABSTRACTS] Three PubMed abstracts: ElNemer, W. et al. 2025. "Impact of anterior cruciate ligament tears on player efficiency ratings and salary in National Basketball Association over the past 20 years." Physician and Sportsmedicine. https://doi.org/10.1080/00913847.2024.2441108; "Examining prior injury relative to anterior cruciate ligament tears in National Basketball Association players." 2026. Research in Sports Medicine. https://doi.org/10.1080/15438627.2025.2532524; "Examining prior injury relative to Achilles tendon ruptures in National Basketball Association players." 2025. Research in Sports Medicine. https://doi.org/10.1080/15438627.2025.2481894 Status: read (abstract only).
- [STIROH] Stiroh, K. 2006. "Playing for Keeps: Pay and Performance in the NBA." Economic Inquiry. https://doi.org/10.1111/j.1465-7295.2006.00004.x Status: read (abstract only).
- [OWSIK-TAN] Owsik, C., Tan, K. 2026. "The contract year phenomenon: investigating the effect of contract uncertainty on NBA player performance." Applied Economics Letters. https://doi.org/10.1080/13504851.2026.2629455 Status: read (abstract only).
- [COATES] Coates, D., Oguntimein, B. 2010. "The Length and Success of NBA Careers: Does College Production Predict Professional Outcomes?" International Journal of Sport Finance. https://doi.org/10.1177/155862351000500101 Status: read (abstract only).
- [GUAN] Guan, T., Zhou, Y. 2026. "Who Fills the Gap? Role Similarity and Teammates' Minutes When NBA Players Are Ruled Out." arXiv 2611.34688. https://arxiv.org/abs/2611.34688 Status: read (abstract only).
- [SOEBBING] Soebbing, B., Humphreys, B. 2010. "Do Gamblers Think That Teams Tank? Evidence from the NBA." University of Alberta working paper 2010-13. https://sites.ualberta.ca/~econwps/2010/wp2010-13.pdf Status: read (abstract only).

**Opened, nothing used** (text saved as `refs/UNUSED-*.txt`): Falk, B. 2019, "Learning from Predict: Season 1", Cleaning the Glass (no team-type results); Xiao et al. 2025, Frontiers in Sports and Active Living, doi 10.3389/fspor.2025.1693433 (in-sample fit only); Zhou and Guan 2026, arXiv 2609.27245 (framework review); Rubin, B. 2017 and 2019, two draft notes at The Stepien (no effect sizes); APBRmetrics threads t=30, t=9238.

**Not checked**

- Taylor, B. Backpicks portability and scalability essays. thinkingbasketball.net. Status: not checked (requests failed).
- Vaci, N. et al. 2019. "Large data and Bayesian modeling—aging curves of NBA players." Behavior Research Methods. https://doi.org/10.3758/s13428-018-1183-8 Status: not checked (publisher page would not load).
- Pelton, K. SCHOENE and WARP projection articles. ESPN Insider and Basketball Prospectus. Status: not checked (paywalled; the one archived Prospectus article opened was cut off at the paywall).
- FiveThirtyEight. "How Our NBA Player Projections Work" and "Checking Our Work: NBA." Status: not checked (not archived; archive index offline during the search).
- White, M., Sheldon, K. 2014. "The contract year syndrome in the NBA and MLB." Motivation and Emotion. https://doi.org/10.1007/s11031-013-9389-7 Status: not checked (no abstract served).
- Harvard thesis 2015. "Show Me the Money: Examining the Validity of the Contract Year Phenomenon in the NBA." http://nrs.harvard.edu/urn-3:HUL.InstRepos:14398539 Status: not checked (download failed).
- Berri, D. et al. 2009. "The Role of Managers in Team Performance." Status: not checked (known only through [BERRY-FOWLER]'s summary; not relied on).
- Amin, N. et al. 2013. Achilles outcomes in NBA players, American Journal of Sports Medicine. Status: not checked (reference 8 in [BULLOCK]; not opened).
- Engelmann, J. Aging-curve charts at https://xrapm.com/ Status: not checked (charts not retrievable as text).
- Erickson, A. 2016. "The effect of NBA free agency on player utility." South Dakota State thesis. Status: not checked (download returned nothing).
- Myers, D. 2020. "About Box Plus/Minus (BPM)." Basketball-Reference. https://www.basketball-reference.com/about/bpm2.html Status: not checked (downloaded, not read).
