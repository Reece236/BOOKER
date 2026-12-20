# Team styles atlas: results

2026-12-20. Description only. 270 team-seasons, 2018-2026 regular seasons (named by ending year), 17
styles. Styles are compared to that season's league average, in standard deviations (SD), so league
trends do not count. Intervals are 90% intervals from resampling the 30 franchises 2,000 times. Code:
`styles_atlas.py`; all numbers: `docs/research/styles_atlas.json`.

## Main findings

1. **Shot diet shows almost at once; some defense never does.** Three-point, rim (5 games) and
   mid-range rates and pace are half real within 2 to 5 games. Defensive rebounding takes about 36.
   Opponent three-point percentage would take about 149: after a full season it is two-thirds luck.
2. **The coach owns the defense and the passing; the roster owns the shot diet.** Forcing turnovers
   carries to next season at .65 with the same coach and .08 with a new one. Three-point rate and rim
   rate (.62 either way) barely notice a coaching change.
3. **Coaches bring their three-point habits, not their pace.** Over 22 coach moves, the three-point
   rate his old team took and allowed shows up at his new team in year one. Small sample.
4. **Style does not beat the forecast or the matchup.** Nothing survives allowing for the number of
   looks.

## 1. Games until half of what you see is real

Games split odd/even by date; "first 15" correlates games 1-15 with the rest of that season.

| Style | Games (90% interval) | Odd/even r | First 15 r |
|---|---|---|---|
| Mid-range rate | 2 (2 to 3) | .95 | .81 |
| 3-point rate | 3 (2 to 4) | .94 | .79 |
| Pace | 5 (4 to 6) | .88 | .69 |
| Forcing turnovers | 13 (10 to 16) | .76 | .53 |
| Defensive rebounding | 36 (27 to 50) | .53 | .39 |
| Opponent 3-point % | 149 (100 to 269) | .21 | .15 |

## 2. Carry to next season (correlation)

240 season pairs: 192 same coach, 48 new coach.

| Style | Same coach | New coach | Difference (90% interval) |
|---|---|---|---|
| Forcing turnovers | .65 | .08 | +.58 (+.37 to +.71) |
| Defensive rebounding | .48 | .00 | +.47 (+.22 to +.73) |
| Assist rate | .69 | .27 | +.42 (+.21 to +.60) |
| Pace | .54 | .20 | +.34 (+.12 to +.58) |
| 3-point rate | .64 | .58 | +.06 (-.09 to +.18) |

## 3. Does a coach carry his style (22 moves, 19 coaches)

Weight on the coach's last style with his old team, with the new team's own previous season held fixed.

| Style | Weight (90% interval) |
|---|---|
| Opponent 3-point rate | .72 (.31 to 1.04) |
| 3-point rate | .38 (.13 to .71) |
| Pace | .01 (-.33 to .40) |
| All 17 pooled | .07 (-.06 to .17) |

Four of 17 intervals exclude zero; 1.7 would by chance. A new coach and roster turnover relate about
equally to how far a team's style moves (standardized weights .24 and .25).

## 4. Relation to winning

Net rating is points scored minus allowed per 100 possessions. The last column holds all other styles
fixed (ridge regression, penalty 10, chosen by predicting each franchise from the other 29).

| Style | r with net rating | Net points per SD, others fixed |
|---|---|---|
| Top three's shot share | +.57 (.50 to .63) | +0.8 (0.5 to 1.2) |
| Opponent 3-point % | -.52 (-.59 to -.44) | -1.5 (-1.7 to -1.2) |
| Turnovers | -.43 (-.54 to -.33) | -1.7 (-2.1 to -1.2) |
| Defensive rebounding | +.43 (.32 to .55) | +1.0 (0.6 to 1.3) |
| 3-point rate | +.18 (.03 to .32) | +0.7 (0.3 to 1.1) |

Concentrated shots go with winning because good teams have stars, not because concentrating wins.

## 5. Last season's style vs beating the preseason forecast

240 team-seasons; points of net rating per SD, on the part of the miss not due to injuries. Pace -0.44
(-0.76 to -0.10), mid-range rate -0.37 (-0.63 to -0.12), forcing turnovers +0.44 (0.08 to 0.80); the
other 14 include zero. With 17 looks, 1.7 would exclude zero by chance; none survives an interval
widened for 17 looks.

## 6. Style matchups

9,506 games, 2019-2026. Outcome: actual home margin minus the model's pregame margin. Styles are each
team's previous-season values. Points of margin per SD x SD; intervals resample home team-seasons.

| Matchup | Points (90% interval) |
|---|---|
| 3-point rate vs 3-point rate allowed | +0.21 (+0.03 to +0.38) |
| Offensive vs defensive rebounding | -0.03 (-0.17 to +0.12) |
| Rim rate vs rim rate allowed | -0.08 (-0.28 to +0.12) |
| Turnovers vs forced turnovers | -0.02 (-0.18 to +0.15) |
| Free-throw rate vs fouling | 0.00 (-0.17 to +0.17) |
| Pace gap (absolute) | +0.04 (-0.24 to +0.33) |

## Priors scored

| Prior | Verdict | Evidence |
|---|---|---|
| T1 (85%) | Partly holds (2 of 3 parts) | Pace, 3-point and rim rate: r .88 to .94, half signal by game 5. Opponent 3-point %: 36% signal after a season. But forcing turnovers (13 games) is not among the slowest; defensive rebounding (36) and free-throw rate (18) are. |
| T2 (75%) | Not shown | Pace +.34 (+.12 to +.58) holds; 3-point rate +.06 (-.09 to +.18). Defensive rebounding, expected roster-driven, has a large coach gap (+.47). |
| T3 (50%) | Not shown | Partial r: 3-point rate .39 (.13 to .65); pace .01 (-.37 to .36). |
| T4 (80%) | Holds | Shooting efficiency fixed: 3-point rate vs offense -.07 (-.19 to +.04), rim rate -.13 (-.24 to -.02). Weights on offense: shooting .81, turnovers -.41, offensive rebounds .40, free throws .11. |
| T5 (10%) | Not shown | 3 of 17 at 90%; 0 after widening. |
| T6 (20%) | Not shown | 1 of 6 at 90% (0.6 expected); 0 after widening. |

## Limits

- Player box rows add up to the final score in 96.6% of team-games (91.7% in 2026). Ratings use the
  final score; style counts carry that noise.
- Possessions are estimated from the box score.
- "Self-created" comes from shot descriptions (pull-up, step-back, fadeaway), not tracking. Shot
  contest, drives and defensive scheme are not measured.
- Coach means the coach who opened the season. Five of the 22 moves use an old-team season the coach
  did not finish. The coach-carry findings are leads, not results.
- Question 4 is association only: opponent 3-point % relates to net rating because it is part of the
  score, not because teams control it.
- The style map's two axes explain 34% of the variation: a picture, not a model.
