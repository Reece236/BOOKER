# Pre-registration: team scheme ratings (shot generation and rebounding beyond personnel)

Frozen 2026-11-12, before any test-season model is fit.

## Question
Do teams have a persistent, measurable "scheme" effect: generating (or allowing) better shots,
and winning more offensive rebounds than their opportunities predict, beyond what the ten players on
the floor explain? If yes, show it on the site as opponent-adjusted team ratings and per-game scores.
If not, the site does not call anything "scheme".

## Data
- Test season: 2025-26 (NBA play-by-play v3 `cache/pbp_2026`, lineup stints `cache/stints_2026*`,
  shot chart `cache/shotdetail_2026.csv`).
- Prior season (player priors only): 2024-25 (stints_2025, shotdetail_2025, public play-by-play
  from shufinskiy/nba_data `nbastats_2024`).
- Events are placed in stints by period and game clock (stint windows rebuilt from stint durations).
  Events at the exact clock of a substitution go to the earlier stint (small, disclosed noise).

## Outcomes (per stint and direction, offense vs defense)
1. **Shot generation (SG):** expected points per possession, with make luck removed:
   sum over FGAs of player-specific walk-forward xFG x shot value (`forecast.player_xfg`; for the
   prior season, the same walk-forward run on that season), plus FTA x prior-season league FT%;
   turnovers count 0. Weight = stint possessions.
2. **Offensive rebounding (RB):** for each missed FG with a following rebound, OREB (1/0) minus
   expected P(OREB) from a prior-season table by shot type (2/3) x distance band (0-3, 4-9, 10-15,
   16-23, 24+ ft). Weight = number of such misses.

## Model (fit separately for SG and RB)
  y = home + off_team + def_team + sum(5 offensive players) + sum(5 defensive players) + e
- Player terms = prior + deviation. Prior = the same model WITHOUT team terms fit on 2024-25
  (ridge, lambda chosen by 5-fold game-grouped CV on 2024-25). Players with no prior get 0.
- In 2025-26, deviations (ridge lambda_p) and team terms (ridge lambda_t) are fit with both
  lambdas picked by 5-fold game-grouped CV on 2025-26 games BEFORE the median game date only.
- off_team = offensive scheme, def_team = defensive scheme (negative = allows less / gives up fewer
  offensive rebounds). Opponent adjustment comes from the opponent's terms in the same model.

## Tests (2025-26), four components: SG-off, SG-def, RB-off, RB-def
- **T1 stability (binding):** fit the full model on odd GAME_IDs and on even GAME_IDs separately.
  Pearson r of the 30 team terms across the halves; 95% CI from a game bootstrap (resample games
  within each half, 500 reps). Pass: CI lower bound > 0.
- **T2 usefulness (binding):** fit on games before the median date; predict stint outcomes after it.
  Players-only model (priors + deviations) vs the same plus team terms. Paired difference in
  weighted squared error, 95% game-bootstrap CI (2000 reps). Pass: CI upper bound < 0.
  T2 is judged per outcome (SG, RB); the component pair (off, def) of an outcome ships only if T1
  passes for that component AND T2 passes for its outcome.
- **T3 (reported, not binding):** same split, predicting second-half ACTUAL points per possession
  (SG) and actual OREB rate (RB). Reported so the metric is checked against real results, not just
  its own future (the deserved-win lesson).

## What ships
- A component that passes is shown on the Teams page as an opponent-adjusted season rating
  ("scheme") and in box scores as a per-game score: the game's actual SG / RB outcome minus what
  the model expects from the lineups and the opponent's terms (excluding the team's own scheme term).
- A component that fails is not labelled scheme anywhere.
- The live season (2026-27, ESPN feed) uses the same model with 2025-26 priors; it is descriptive
  until it has enough games and gets no separate test.

## Falsification
The scheme idea is falsified for a component if T1 fails (it is noise, not a team trait) or T2 fails
(it adds nothing to the players on the floor). Either result is reported here, below the line.

---

### 2026-11-12 — Result: FAIL (T2) for both outcomes. Nothing ships as "scheme".
Data: 2025-26, 1,225 games, 99,272 constant-lineup segments, 239k possessions (98.4% of events
clean 5-on-5); 2024-25 priors from 93,570 segments (99.7% clean). Disclosed fixes made while
building, before any model fit: events are ordered by game clock (EVENTNUM is not always
chronological), technical/ejection events do not count as on-floor evidence, and accented or
duplicate last names in v3 substitutions are resolved by who is off the floor.

| | lambda_p | lambda_t | T1 off r [CI] | T1 def r [CI] | T2 team - players (wtd MSE) [CI] |
|---|---|---|---|---|---|
| SG | 3,000 | 300,000 (grid max) | +.564 [+.150, +.614] | +.394 [-.017, +.496] | +5.3e-8 [-3.0e-7, +4.1e-7] |
| RB | 1,000 | 300,000 (grid max) | +.676 [+.325, +.701] | +.710 [+.280, +.714] | -6.2e-9 [-1.2e-7, +1.1e-7] |

T3 (actual points per possession): -1.4e-7 [-6.4e-7, +3.6e-7]. RB T3 = T2.

Reading: cross-validation drove the team terms to the edge of the grid; fitted team terms have an
SD of about 0.01 points per 100 possessions, so they change no prediction (T2 = 0 to seven
decimals). The small team terms are ordered consistently across odd and even games (T1 passes for
SG-off, RB-off, RB-def), but within a season "scheme" and "personnel" are almost the same
variable: the same players play for the same team, so the player terms absorb whatever is common
to a team. Separating them needs player movement across teams, which one season does not supply.
Bootstrap CIs for T1 sit asymmetrically around the point estimate (resampling games adds noise to
two 30-team fits); reported as computed.
Per the rule above, no component is labelled scheme. The grid was not widened after the fact.
