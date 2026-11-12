# Pre-registration: deserved-to-win v2 (2026-11-12)

Frozen before any v2 code is written or any result is seen.

## Question
Does removing free-throw luck and offensive-rebound luck (on top of field-goal shooting luck) make the
post-game "deserved to win" probability a better measure of team quality than the current v1?

## v1 (current, forecast/game_shots.py)
Every FGA re-made at its player-specific xFG; free throws, offensive rebounds and turnovers as they
happened; P(home > away) over 20,000 simulations.

## v2
- FG: player-specific xFG, as v1.
- FT: every free-throw attempt re-made at the shooter's FT% (prior seasons, weighted toward recent,
  shrunk toward the league rate with K = 100 attempts, updated with the season's earlier games only).
  FT attempts (fouls drawn) stay as they happened.
- Offensive rebounds: shots taken after the team's own offensive rebound in the same possession are
  "second-chance" shots and are removed from the simulated set. Every simulated miss (first-chance)
  is rebounded by the offense with its expected P(OREB) from miss location/type; each simulated
  offensive rebound adds second-chance points drawn from the prior season's empirical distribution of
  points on possessions that follow an offensive rebound.
- Turnovers: as they happened.

## Test (2024-25, NBA play-by-play + shot charts; models fit on seasons before 2024-25 only)
For every regular-season game on or after the season's median date, predict the home result from each
team's season-to-date averages of the measure over its earlier games, via a one-variable logistic
model on the home-minus-away difference, fit on the first half of the second-half games and scored
on the rest (no peeking at the scored games).
Measures compared: actual win %; v1 deserved win; v2 deserved win; (also reported: xPTS margin).
Primary metric: log-loss on the scored games.

## Pass rule
v2 ships only if its log-loss is lower than v1's with a game-bootstrap 95% CI on the paired
difference below 0. Secondary (reported, not gating): v2 vs actual win %.

## Fail
CI includes 0 or v2 is worse: v1 stays.

---
## Amendments and results (below the line; dated)

### 2026-11-12 — Result: FAIL. v2 not shipped; v1 stays. Bigger finding: deserved-win (v1 and v2) predicts the second half WORSE than raw win % (v1 +.036 [+.009, +.061] log-loss), so it is not removing luck -- it removes skill too (FG% over expectation is partly real for good shooting teams). Open question for Reece: whether deserved-win belongs in the model at all. No v3 without a pre-reg naming what would falsify the metric itself.

Blind test run exactly as pre-registered (`dwin_v2_research.py`). Models fit on seasons < 2025 only,
walk-forward within 2025; 20,000 Monte-Carlo sims per game for both v1 and v2.

**Data / parameter notes (disclosed, within the frozen spec):**
- The cache held only `nbastats_2025.csv`. The 2023-24 play-by-play needed for P(OREB) and the
  second-chance-points distribution was fetched from shufinskiy/nba_data (`nba_on_court`,
  nbastats year 2023 = 2023-24) into `cache/_tmp_pbp/nbastats_2023.csv`, joined to `shotdetail_2024`.
  All training data is strictly seasons < 2025.
- xFG: `forecast.player_xfg` reused unchanged — prior fit on 2016-2024, walk-forward in 2025
  (params from `cache/player_xfg_params.json`: sa 0.2, sd 0.1, decay 0.6).
- P(OREB): game_shots-style hierarchical table (K=100) on 2023-24 pbp+shotdetail — 114,547 rebounded
  misses; base 0.325 (2PT miss) / 0.255 (3PT miss).
- Second-chance points: 33,379 OREB possessions (2023-24), mean 1.130 pts per OREB.
- Second-chance FGA tagged in 2024-25: 26,801 / 219,529 = 12.2% of FGA (removed from the v2 sim set).
- FT%: box_games seasons < 2025, recency-weighted ("weighted toward recent" -> decay 0.7, the
  player_xfg DECAY, chosen because the spec names recency but no value), shrunk to league (0.770)
  with K=100, plus 2025 earlier games (walk-forward). 1,416 shooters with prior FTs.
- Caveat: the frozen spec keeps ALL FT attempts (re-made at FT%) **and** adds second-chance points
  from the empirical distribution (which itself includes FT points on those possessions), so FT points
  on real second-chance possessions are double-counted slightly in v2. Followed as frozen; noted here.

**Test setup:** regular-season 2024-25; season median date 2025-01-18; second-half games (>= median)
= 617; fit on the first 308 (by date), scored on the remaining n = 309. One-variable logistic on the
home-minus-away difference of each team's season-to-date average of the measure.

**Log-loss on the 309 scored games:**
| measure | log-loss |
|---|---|
| actual win % | 0.58690 |
| v1 deserved win | 0.62270 |
| v2 deserved win | 0.62596 |
| xPTS margin | 0.62208 |

**Primary (gating):** paired game-bootstrap (2000) v2 - v1 log-loss diff = **+0.00326**,
95% CI **[-0.00879, +0.01589]** (n=309). v2 is not lower and the CI includes 0.
**-> FAIL. Per the pass rule, v1 stays.**

**Secondary (reported, not gating):**
- v2 - actual win %: +0.03906 [+0.01114, +0.06429] (v2 worse than actual).
- v1 - actual win %: +0.03580 [+0.00911, +0.06136] (v1 also worse than actual).
- xPTS margin - v1: -0.00062 [-0.00209, +0.00088] (indistinguishable).

Actual season-to-date win % is the best single predictor here; neither deserved-win variant beats it,
and removing FT + OREB luck does not improve on v1. **Production unchanged:** v2 was NOT added to
`forecast/game_shots.py`; `DWIN_MODEL` was not introduced; v1 remains the shipped measure.

### 2026-11-12 — Decision (Reece)
Keep v1 on the site as a one-game descriptive read, labelled "shot quality, post-game" (who got the
better shots), not as a measure of team quality. It does not feed any model.
