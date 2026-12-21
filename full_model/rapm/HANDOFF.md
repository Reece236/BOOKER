# BOOKER — Model Improvement Handoff

_Last updated: 2026-07-20 · main @ `e051121` · everything below is live at https://reece236.github.io/BOOKER/_

This is the document to read before touching the model. It records what exists, what's
load-bearing (with the numbers that justify it), every trap we've already stepped in, and —
most importantly — **the null graveyard**: ideas that were tested properly and failed, so you
don't burn a day re-discovering them.

---

## 0. The one-paragraph version

BOOKER is a lineup-based player-impact model (BookerFormer: additive Bayesian random effects
over 5v5 stints, box-prior-centered, with calibrated per-player uncertainty) feeding a stack of
validated downstream products: player scores and per-game 0–10 ratings, a next-season player
forecast (BOOKER-PROJ, at statistical parity with DARKO overall and better on team-changers),
a preseason team engine (Monte-Carlo wins, playoff/title odds), a game win-prob model, and a
FotMob-style static site on GitHub Pages. Every shipped modeling decision passed a walk-forward
out-of-sample gate; everything that failed one is catalogued in §6.

## 0.5 Data/methods audit — 2026-10-05 (read before trusting anything older)

Three stint-construction bugs sat under EVERY model; all fixed from cached raw pbp
(`data_ingest/backfill_stint_points.py`, originals in `cache/_pre_audit_backup/`):

| Bug | Effect | Fix / evidence |
|---|---|---|
| `stint_off_def` synthesized HOME/AWAY pts from margin at 1.08 ppp → `Y_OFF−108 ≡ Y/2` | O/D split **not identified**; the summed O+D obs forced off≈def (corr(off,def) .82) | real per-side points from running score; OOS team-DEF r .44→.59, OFF r .57→.61, corr(off,def) .82→.44 |
| stint start = margin/clock AFTER first event; per-period bfill | first event after every sub + first score of each period credited to nobody; ~9% of clock lost (POSS low, per-100 Y inflated, stint minutes −10%) | start = previous stint's end; stint PM vs final margin MAE 5.6→1.6–2.0, 5v5 sec/game 2620→2880, minutes MAE vs box 148→30 |
| 2026 v3 walker never re-seeded period starters (between-period subs aren't logged) | Q2–Q4 38–50% 4/6-man lineups; **the "partial 2026 feed" was this bug**, not missing games | per-period starter inference; 2026 5v5 hours 632→1001, game-margin MAE 8.3→2.6 |

Also fixed: BookerFormer centers each season on its real league offense (98→114/100 over
2015–26; no intercept in the model) and refits on ALL data at the early-stopped epoch
(the latest ~6 weeks used to be held out forever); `pick_alpha` selected on IN-SAMPLE R²
(picked the grid floor 8/10 seasons) → now a true one-season holdout; O/D box shares read
the target season's box (leak) → strictly prior; game-odds debutant weight used that
game's realized minutes → 12-min default; game-odds POOLED compared model-on-all-games
vs market-on-subset → `model_logloss_mkt_games` column; `metric_eval` read DARKO/LEBRON
from an ephemeral /private/tmp scratchpad → `cache/`; `pure_rapm.csv`/`h2_rapm.csv` had
no builder (spec recovered to r≥.998 → `forecast/arbiters.py`).

Post-fix gates (all OOS): preseason wins RMSE 7.37→**7.24** (cov80 80%); game-odds pooled
LL .6068→**.6053** (7/8 seasons better; vs market on the SAME games .6101 vs .6018);
PROJ vs pure-RAPM t+1 .454→.452 (flat; DARKO .467 on identical rows, CI spans 0 → call it
parity, not "beats"); team net r unchanged (.767→.769) with slightly wider spread
(absorbed by the β-shrink).

## 0.6 Labels, projected minutes, game-by-game updating, DARKO — 2026-10-05

**Season labels fixed.** `booker_bookerformer_ratings.csv` row `s` = rating THROUGH s
(train s−2..s; `rating_through` column; seasons 2017–2026, no 2027 row). Row s now tracks
season-s pure RAPM at ρ .65 (was .38). **Any prior-only use for season s reads row s−1**
(preseason, sequential filter, minutes model, PROJ features). PROJ's target is now a real
next-season rating.

**No realized minutes anywhere in a forecast.** `forecast/minutes_share.py` projects
minutes SHARES per team: rosters = opening roster historically (everyone who plays in the team's
first game, plus returners whose last team in s-1 and first team in s match; `minutes_share.opening_roster`;
an earlier version used the first 10 team games),
ESPN for live; ridge on prev/prev2 presence, games share, rating through s−1, roster rank
/ z, position-depth "fit", age, rookie, team change. Walk-forward RMSE 594 min vs 676 for
last-season share. Opening rosters absorb only ~4.5/5 presence historically → shares are
NOT inflated to 5; the rest is filled at a replacement rating (`repl`, ≈ −0.5). Live
rosters keep the top 15 (active-roster limit), with roster-relative features recomputed on
those 15 (two-pass): October ESPN rosters carry camp invites (~21 deep), which otherwise
deflate every share (team sums fell to 3.8 vs the historical 4.5). Preseason, top-7 playoff blend, team bands
and `players_2027.csv` MINUTES all use it. **Honest preseason wins RMSE is 9.0/82
(r .70), not the 7.3–7.4 the oracle-minutes backtest showed** — the gap is injuries/trades,
unknowable preseason. (Side find: preseason's "enhanced ridge" arm never ran — its import
was bundled with PyMC and always failed; plain ridge is what was validated, kept.)

**Updating after every game.** `forecast/sequential.py`: Kalman filter on player O/D
(prior = row s−1 aged, var = sd² + 1²), real per-side stint scoring each game date, daily
drift; minutes shares = projection blended with observed games (K0=4 games, half-life 10,
DNP = 0, trades move players). Feeds `game_odds.py` (default `GAME_ENGINE=sequential`;
`model_p_home` = strict, `model_p_home_actives` = who-suits-up proxy) and `inseason.py`
(old version fell back to full-season realized minutes — leak). In-season final-wins RMSE
improved at every stage (early 8.05→7.71, mid 5.01→4.91).

**DARKO game-by-game** (`data_ingest/fetch_darko_games.py` → `cache/darko_games.parquet`,
632k player-games; row DPM is PRE-game — verified: Δdpm correlates with the player's
previous game r=.26, same game .006). `compare_darko.py`, all point-in-time, 2020–26:

| Test | BOOKER | DARKO | Note |
|---|---|---|---|
| Games LL, strict (same shares) | .6174 | .6184 | CI spans 0 |
| Games LL, actives | .6088 | .6079 | CI spans 0; 50/50 blend .6059; market .6040 |
| Preseason wins RMSE/82 | 9.24 (sim) / 9.71 (raw) | 9.26 | same projected shares |
| Players, opener vs rest-of-season pure | .434 | .450 | CI spans 0 |
| Players, midseason vs rest-of-season pure | .412 | .447 | **DARKO better** (CI excl. 0) |
| PROJ vs DARKO opener → season pure | .446 | .455 | parity; blend .469 |

Read: preseason and game-level parity; DARKO learns faster IN-SEASON at the player level
(our filter sees only stint scoring; DARKO also ingests the box score). Faster filter
settings did not help → next lever is box-score information in the in-season update.

**Still open (not fixed):**
- BookerFormer likelihood is a possession-weighted MEAN NLL with one σ, so data precision
  is inflated ~mean-POSS× (≈3×); model sd is too narrow (masked by `uncertainty.py`
  overlay) and the effective prior is ~τ√3, not τ=2. `uncertainty.A_MIN` etc. were
  calibrated on the −10% stint minutes → recalibrate.
- Rebuild `shot_defense.csv` (its stint windows came from the old builder; feeds DEF_NUDGE).
- Orphans with no builder: `player_game_net.csv` (stale, old stints), `clutch_players.csv`.
- Core model files (booker_projection, game_ratings, grades, uncertainty, arbiters,
  rebuild_rosters_2027 …) are UNTRACKED — the public-repo policy means they have no version
  control at all. Use a private remote.

## 0.7 Market gap work — 2026-10-09

Benchmark = vig-free CLOSING moneylines. **Stacking BOOKER (or DARKO) onto the close adds
nothing OOS** (.5991 vs .5988) -> the close already contains our information; a fancier
game simulator can't help (no new information; win-prob map already calibrated).
Where the gap lives (`market_gap.py`): 2.6x larger when a top-2 rotation player sits;
worst in April. Shipped:
- **Pre-game availability** (sequential `pregame` mode, now the published `model_p_home`):
  P(plays | consecutive games missed, role) walk-forward logistic + fitted redistribution
  (absent minutes ~ c^0.4; same-position term = 0). Captures only ~15% of the
  strict->actives value: day-to-day surprises need real injury reports.
- **Incentives** (`forecast/incentives.py`): eliminated / seed-locked / tanking from
  as-of-morning standings; coef +0.37 logit; April market-game LL .5913 -> .5879.
- Net: OOS LL .6153 -> .6133 (market games .6172 -> .6158; close .6018).
- **Injury reports are now collected** every 30 min by `.github/workflows/collect-injuries.yml`
  -> `data-injuries` branch (`injuries/injury_log.csv`, change log). `forecast/
  injury_availability.py` overrides availability for live seasons with DESIGNATION
  PRIORS -- run `calibrate()` once a season of logs exists, then re-gate game odds.
- **Opening lines** (`opening_lines.py`, 2019-22; archive had game totals keyed into the
  spread fields on ~8% of rows -- filtered): BOOKER has positive CLV (lines move toward
  our side 54.8% vs 34.3%) but close-implied cover is 50.9-52.1% < 52.4% break-even at
  -110. Real but insufficient edge; injury information is the lever.
- Cache release must never carry raw moneylines: game_odds no longer writes them.

## 0.8 Leak fixes, in-season PROJ seed, nudge re-gate -- 2026-10-22

Backups of every overwritten cache/ratings file + edited sources: `cache/_pre_2026-10-22_backup/`.

**Step 0 -- correctness (shipped).**
- `stints_2026.csv` carried 2,566 PLAYOFF stints (GAME_ID `4...`, 7.7k POSS); 2018-25 playoffs live
  in `stints_po_*`. Fixed at the loader: `BookerData.STINTS` is now regular-season only (GAME_ID
  `2...`), playoff rows go to `BookerData.STINTS_PO` -- covers BookerFormer (row 2026 = the 2027
  prior), sequential L/C, minutes_model stint roles, lineup_context real_pm, props pace, game_odds
  rosters, compare_darko. game_ratings / def_zones / leverage read files directly (game_ratings keeps
  playoffs on purpose). `booker_projection` partial-feed hours now count regular season only.
  Effect: row 2026 r .999 vs old (MAE .10; playoff teams deflate: Wemby -0.56, NYK avg -0.16, SAS
  -0.13); 2027 L 113.70 -> 114.16; preseason 2027 NYK -1.7 wins, SAS -1.4, CLE +1.2, DEN +0.9.
  Historical gates unchanged by construction (rows <= 2025 never saw 2026 playoffs).
- `compare_darko.py` B/C now use `pi.ratings_through(s-1)` (carries + short-season fallback) like
  production: BOOKER row s-1 preseason 9.71 -> 9.58; player sample mid n 1801 -> 1840.
- `game_ratings` live mode: unrated players fall back to minutes_share `repl` (~-0.8), not 0.0
  (league average). Currently touches 0 player-games (sequential's universe covers every stint player).

**Step 1 -- in-season Kalman prior seed (shipped: `sequential.PROJ_LAMBDA = 0.5`).** Prior mean =
aged row s-1 + 0.5*(BOOKER-PROJ_s - aged total), delta split O/D by prior variance. Harness
(`seq_harness.py` in the session scratchpad; select 2020-23, confirm 2024-26):

| cfg (lambda / sd src / ETA) | mid vs pure SEL / TEST | mid vs on-off SEL / TEST | opener pure SEL / TEST | games LL strict SEL / TEST | inseason early RMSE SEL / TEST |
|---|---|---|---|---|---|
| 0 / overlay / 1 (old) | .384 / .410 | .373 / .379 | .414 / .432 | .6317 / .5983 | 6.91 / 7.22 |
| **.5 / overlay / 1** | **.397 / .428** | **.392 / .403** | **.422 / .456** | .6318 / .5984 | 6.93 / 7.23 |
| .7 / overlay / 1 | .399 / .432 | .397 / .410 | .422 / .459 | .6320 / .5986 | 6.95 / 7.26 |
| 1 / overlay / 1 | .395 / .431 | .397 / .414 | .415 / .455 | .6325 (fails) / .5991 | -- |

Production after the chain (compare_darko, 2019-26): mid vs pure .411 -> .425, vs on-off .387 ->
.406, opener .433 -> .447 / .392 -> .418; games strict .6165 -> .6167, actives .6076 -> .6071;
game_odds pooled (2019-26) strict .61355 -> .61364, pregame .61262 -> .61228, published .60478 ->
.60433; inseason RMSE early 6.919 -> 6.931 (+.012, the one rise -- PROJ's flatter spread; .7 was
+.034, .3 flat but mid gain .0095 < .01 bar), mid 4.725 -> 4.720, late 2.077 -> 2.069.
Revert = set PROJ_LAMBDA = 0.

**Step 2 -- BookerFormer prior nudges re-gate (shipped: DEF_NUDGE 1 -> 0, SKILL_NUDGE 1 -> 0.5).**
`shot_defense.csv` rebuilt with the fixed stint builder (2015-25; def_rapm r .97 vs old).
bf_gate baseline reproduced (.4237 / 8.83 old shot_defense; .4219 / 8.82 new). Grid
(rho next pure / held-out wins RMSE), TAU_OFF_MIN .45/.7/1 has NO effect (<.001):

| DN \ SK | 0 | .25 | .5 | 1 | 1.5 |
|---|---|---|---|---|---|
| 0 | .437 / 8.11 | .435 / 8.18 | .431 / 8.27 | .423 / 8.54 | .412 / 8.92 |
| .5 | -- | .436 / 8.26 | .432 / 8.37 | .424 / 8.65 | .413 / 9.04 |
| 1 | -- | -- | .431 / 8.52 | .422 / 8.82 | .412 / 9.22 |
| 1.5 | -- | -- | .427 / 8.73 | .419 / 9.04 | .410 / 9.44 |

Both nudges hurt monotonically (post-audit stints identify O/D; the box/shot nudges now just add
spread). Full-rebuild gates, step-1 state -> candidate:
- **0 / .5 (shipped)**: preseason RMSE/82 2019-26 8.912 -> 8.915 (full sim 9.16 -> 9.16, cov80 77%),
  PROJ vs pure 2021-26 .4306 -> .4301, mid vs pure .425 -> .432, on-off .406 -> .415, opener .447 ->
  .450 / .418 -> .423, BookerFormer prior (opener) .427 -> .436; games strict .61364 -> .61381,
  pregame .61228 -> .61223; inseason early 6.931 -> 6.881, mid 4.720 -> 4.727.
- 0 / 0 (NOT shipped, best on players): mid .437, on-off .422, prior .442, PROJ .4325, but preseason
  8.933 (+.02) and strict LL +.0003. Revisit with another season.
Ratings: 2026 r .985 vs pre-session, spread sd 3.06 -> 2.73; rim protectors lose the DEF nudge
(Clingan -2.0, Gobert -1.85, Poeltl -1.7, Wemby -1.6, Gafford -1.6), Jokic 15.5 -> 14.0.

**Step 3 -- uncertainty overlay vs model posterior sd: NULL, overlay kept.** Model sd (refit,
mean 3.0 vs overlay 2.2 total) ranks |next pure - rating| marginally better (Spearman .106 vs .090,
diff CI [-.025, +.059]); as Kalman prior variance it lost (mid +.001, strict LL +.0009). Coverage
gate is fit walk-forward anyway (77%). Model sd IS more informative within <1000-min players
(.108 vs .014) -- a minutes-conditional blend is the only lead.

Final scoreboard vs DARKO (compare_darko, mid vs pure): BOOKER .432 vs .449, CI [-.041, +.008]
(was .411, CI excl. 0); opener .450 vs .451 (parity).

## 0.9 Correctness fixes + gated proposals (round b) -- 2026-10-22

Backups: `cache/_pre_2026-10-22b_backup/` (cache files, ratings CSV, edited sources in `src/`).
Harnesses: `bf_gate.py` (now takes BF_WINDOW / BF_LEV_KAPPA; wins k,c fit on last 3 train seasons),
scratchpad `b22/seq_harness2.py` (seq_harness + RAT=ratings path with PROJ rebuilt from it, SEQ_LEV,
SEQ_UNR, OLDAGE env), `b22/unrated_B.py` (compare_darko B with the unrated default varied),
`b22/pre_run.py` (preseason.py into a temp dir), `b22/box_posthoc.py`. SEL = 2020-23, TEST = 2024-26.

**A1 fallback-row aging (shipped).** `ratings_through` short-season fallback rows (`carried_from`
s-2/s-3) were aged 1 year in `sequential.run_season` and `preseason._booker_aged_nets`; now aged
`s - carried_from` years (`sequential.AGE_CARRY_FIX`). 50-90 such rows/season, mostly fringe vets.
Effect = noise: seq mid vs pure SEL .4047->.4046, TEST .4317 flat; strict LL SEL .63202->.63206;
preseason RMSE/82 8.915->8.919 (+.004; season-level moves <=.02).
**A2 PROJ target guard (shipped).** `booker_projection._panel`: a season with stints but unplayed
regular-season games (`_season_partial`, same rule as BookerData.PARTIAL) is never a y_imp target;
y_real / y_pure nulled when the next season is partial. No current effect (no 2027 ratings row);
booker_proj.csv reproduced.

**B1 leverage-scaled stint weight: NULL.** `cache/stint_leverage.parquet` is row-aligned with
BookerData.STINTS for 2018-26 (GAME_ID/PERIOD/START_SEC identical); 2015-17 and 2027 computed on
the fly (`leverage.stint_li`, same builder, LI_SCALE .01894). c = clip(1+k(LI-1), .5, 1.3), renormed
to poss-weighted mean 1 (`bookerformer.LEV_KAPPA` / `sequential.LEV_KAPPA`, both left at 0).
bf_gate (rho / wins RMSE): base .4314 / 8.274; k=.2 .4330 / 8.337; k=.4 .4332 / 8.392 (wins worse).
Sequential-only (prod ratings): mid vs pure SEL/TEST base .4046/.4317, k=.2 .4073/.4349, k=.4
.4090/.4369 (<+.005 on SEL); strict LL SEL .63206 -> .63233 / .63260 (worse), inseason early SEL
6.90 -> 6.95 / 6.99 (worse). Leverage reweighting does not buy rating signal.
**B2 BookerFormer 4-5 season window: NULL.** bf_gate W=3 .4314 / 8.274; W=4 .4303 / 8.250;
W=5 .4294 / 8.359. Older seasons dilute (rating sd 2.31 -> 2.23).
**B3 walk-forward unrated default (shipped, TEAM side only).** `minutes_share.unrated_default(s)`
= minutes-weighted mean BookerFormer rating THROUGH t of players unrated entering t, pooled t < s
(2019 -1.58 ... 2024 -1.95, 2027 -1.96; old fixed -1.0). Used by `ms.team_nets` + preseason
top-7 adjust (`UNRATED_MODE="wf"`). compare_darko B (row s-1 nets) RMSE/82 2020-26 9.542 -> 9.505
(SEL 8.997 -> 8.974, TEST 10.224 -> 10.170; shrink 1.5 = 9.495, not taken: extrapolation); full
preseason sim 8.919 -> 8.894 (cov80 77.9% -> 77.5%, walk-forward 77.2% flat). DARKO arm of
compare_darko pinned to PRIOR_BASE. Kalman new-player prior (`sequential.UNRATED_PRIOR="wf"`):
games LL better (strict SEL .63206 -> .63161, TEST .59816 -> .59722; actives TEST .58814 -> .58586)
but player metrics worse (mid pure .4046/.4317 -> .4026/.4299, on-off -.005, inseason early TEST
7.14 -> 7.20) -> NOT shipped per the player-metric rule. Lead: the games-LL gain is real-looking;
a rookie-specific prior (draft slot) might keep it without the rho cost.
**B4 box-change channel for >=1500-min vets: NULL (post-hoc).** midseason seq + beta*shrunk
[f(box to date) - f(box_{s-1})], poss shrink K in {500,1500,4000}, beta 0-.75, n=1057 vets:
TEST 2022-26 base .4455 -> best .4497 (+.004 < +.01 bar; DARKO .4759). Not wired.

## 0.10 Rookie-specific Kalman new-player prior: NULL (not shipped) -- 2026-10-24

Question: B3's walk-forward unrated Kalman prior (`UNRATED_PRIOR="wf"`) bought games LL but cost
player rho; was that from lumping true rookies with returners / low-minute vets? Switch added
(default OFF): `sequential.ROOKIE_PRIOR` None | "wf" | "draft", `ROOKIE_SHRINK` (0 = repl default,
1 = full rookie mean), `ROOKIE_SD` (None -> NEW_SD 2.0). True rookie = no minutes in any
BookerData.PLAYERS season < s (~100/season, ~75% of unrated minutes); everyone else unrated keeps
"repl". "wf" = minutes-weighted mean ratings-row-t impact of rookies at t, pooled t < s (-1.77 for
2019 ... -2.10 for 2027). "draft" = same pool, minutes-weighted fit a + b*log(pick) + undrafted level
(cache/draft_history.csv joined by norm_name; ~57 of ~100 rookies get a pick; 2027: #1 -0.86,
#10 -2.0, #30 -2.55, undrafted -1.95; undrafted rookies who play rate like ~#8 picks).
Harness rebuilt in /private/tmp/booker_work (seq_run.py, gates.py, noise.py): games LL = compare_darko
strengths + walk-forward logistic [m, formEW, rest, b2b x2], 2019 train-only. Baseline reproduced
EXACTLY on TEST strict .59816, mid rho .4046/.4317, early RMSE 6.90/7.14, and "wf" reproduces the
round-2 numbers (.59722, .4026/.4299, 7.20); strict SEL is .63159 here vs .63206 in the old harness
(same deltas). SEL = 2020-23 / TEST = 2024-26:

| cfg | LL strict | LL actives | mid rho pure | opener pure | early RMSE | mid RMSE |
|---|---|---|---|---|---|---|
| repl (shipped) | .6316 / .5982 | .6217 / .5881 | .4046 / .4317 | .4294 / .4539 | 6.900 / 7.141 | 4.642 / 5.019 |
| UNRATED wf (B3) | .6311 / .5972 | .6206 / .5858 | .4026 / .4299 | .4293 / .4539 | 6.916 / 7.200 | 4.631 / 4.997 |
| rookie wf | .6312 / .5975 | .6208 / .5864 | .4023 / .4300 | .4293 / .4539 | 6.918 / 7.224 | 4.632 / 5.006 |
| rookie wf x.5 | .6313 / .5978 | .6212 / .5872 | .4035 / .4309 | .4293 / .4539 | 6.907 / 7.182 | 4.634 / 5.010 |
| rookie draft | .6311 / .5972 | .6208 / .5859 | .4024 / .4300 | .4293 / .4539 | 6.911 / 7.201 | 4.627 / 4.998 |
| rookie draft x.5 | .6313 / .5977 | .6211 / .5869 | .4036 / .4306 | .4293 / .4539 | 6.899 / 7.166 | 4.631 / 5.005 |
| draft, sd 1.5 | .6311 / .5974 | .6208 / .5861 | .4029 / .4300 | .4293 / .4539 | 6.903 / 7.215 | 4.631 / 5.002 |
| draft, sd 2.5 | .6311 / .5972 | .6208 / .5858 | .4023 / .4292 | .4293 / .4539 | 6.924 / 7.180 | 4.625 / 4.989 |
| draft, sd 3.0 | .6312 / .5971 | .6210 / .5858 | .4022 / .4283 | .4293 / .4539 | 6.942 / 7.164 | 4.627 / 4.983 |
| draft x.5, sd 2.5 | .6313 / .5976 | .6211 / .5867 | .4032 / .4303 | .4294 / .4539 | 6.915 / 7.151 | 4.630 / 5.000 |

Paired bootstrap vs repl (game / player / team-season resamples). Draft x.5: TEST strict -.00049
[-.00079, -.00019], mid rho -.0011 [-.0024, +.0001], early +.025 [-.033, +.091]; SEL rho -.0010
[-.0020, -.0001]; pooled 2020-26 rho -.0011 [-.0018, -.0005]. Draft sd 1.5 (best SEL LL with SEL
rho CI touching 0): TEST strict -.00078, rho -.0017 [-.0039, +.0003], early +.074 [-.054, +.226];
pooled rho -.0018 [-.0031, -.0005].
Verdict: hypothesis rejected. The rho cost comes from the rookies themselves, not from the
returners/vets: rookies alone carry ~all of B3's LL gain AND ~all of its rho cost. Draft slot, shrink
and sd only move along the same LL-vs-rho frontier (about -.0005 LL per -.001 rho). The mechanism is
credit transfer: a lower rookie mean pushes stint credit onto RATED teammates (rated-sample rho falls)
while ranking the rookies themselves better (rho incl. unrated, mid TEST .433 -> .449). Every
variant's pooled rho cost excludes 0, so this is not shipped. `ROOKIE_PRIOR=None` reproduces
production byte-for-byte, so no caches were regenerated. Backup of the edited source:
`cache/_pre_2026-10-24_backup/src/`.

## 0.11 Offense/defense prior split fixed -- 2026-12-15

**Bug.** `bookerformer.prepare_data` split the decayed box prior T as `T*s` / `T*(1-s)` with
s = `box_off_def_shares` in [0.22, 0.78]. Both halves took T's sign and size: every good
player got a good-O AND good-D prior, and it ran backwards for negative T (a bad creator,
T -3, s .7, got the MORE negative offense prior). Posterior corr(impact_off, impact_def) was
+.46 to +.51 vs prior-free O/D RAPM -.24, DARKO -.12, LEBRON -.12 (`benchmarks.py`), and
BOOKER's O part trailed DARKO on next-season O-RAPM (.382 vs .441, 95% CI of the gap excluded 0).

**Fix** (`forecast/od_prior.py`, `BF_OD_PRIOR=gap`, `BF_OD_GAP_SCALE=2`): keep T, move only the
split: O = (T + G)/2, D = (T - G)/2, G = 2 x ridge(16 box rates of the latest box season < target
-> single-season prior-free O-RAPM minus D-RAPM, trained on seasons < target), shrunk by
minutes/(minutes+600). The gap ridge predicts held-out seasons at r .548 (n 4,300; alpha flat).

**Gate** (`od_gate.py` -> `cache/od_gate_results.json`, copy in `docs/`; rule written in the file before the run:
best pooled O+D rho, O and D each >= legacy, total rho drop <= .01, team wins RMSE rise <= 0.1).
Rating through s vs season s+1, s = 2017-2025, 1,749 player-seasons >= 1000 min both years,
paired player-cluster bootstrap, 90% intervals:

| config | O vs next O-RAPM | D vs next D-RAPM | total vs next RAPM | corr(O,D) | team wins RMSE |
|---|---|---|---|---|---|
| share (legacy) | .379 | .370 | .457 | +.46 | 8.274 |
| equal T/2 | .386 | .360 | .457 | +.50 | 8.269 |
| gap x1 | .421 | .415 | .457 | +.31 | 8.259 |
| gap x1.5 | .432 | .430 | .457 | +.16 | 8.258 |
| **gap x2 (shipped)** | **.439** (+.060 [+.043, +.079]) | **.435** (+.065 [+.045, +.087]) | .457 (-.000 [-.002, +.002]) | +.02 | 8.260 |
| gap x3 | .445 | .426 | .456 | -.24 | 8.263 |

O improves in 9/9 seasons, D in 8/9. The scale was chosen on these seasons: **validated on
seen seasons; first forward test 2027** (rating through 2026, made with the new split, vs 2026-27
O/D RAPM; the gate read ratings through 2025 at the latest).
Ratings rebuilt 2017-2026 (totals r .999 with the old file, max |diff| 1.2; pre-fix copy in
`cache/booker_bookerformer_ratings.pre_odfix.csv`), then the runbook chain
(`cache/odfix_pipeline.sh`). Not yet re-tuned under the new split: `TAU_OFF_MIN` (low-usage
offense tightening), the sequential filter's O/D noise, `SKILL_NUDGE` (0.5, added to the
offense prior after the split) and `DEF_NUDGE` (off).

**Independent-arbiter check** (`od_arbiter_check.py` -> `docs/od_independent_arbiter.json`; referee
point: the gap ridge is trained on the same O/D RAPM code that scores it). Against next-season RAW
on-court offense/defense (pts scored/allowed per 100 while on the floor vs league; the ridge never
saw it), n 1,739, 90% player-cluster bootstrap: DEFENSE post-fix minus pre-fix +.029 [+.005, +.052],
post-fix minus DARKO +.064 [+.035, +.093]; OFFENSE post minus pre +.009 [-.009, +.026], minus DARKO
+.011 [-.011, +.035] (not distinguishable). The defensive gain holds off the training arbiter; most
of the offensive gain does not.

## 0.12 Live title odds: playoff rotation gap from live inputs -- 2026-12-17

Reece: "the Nuggets' high champ prob makes no sense" (13-10, net +4.0, title 9.2%, 4th). Cause: the
bracket is played on `net_now + 0.4 x top7 gap`, and `preseason.top7_adjust` always used PRIOR ratings
(row season-1) and PRESEASON projected shares, rescaled so the top 7 fill five slots (lead players at
0.95-0.99 of the minutes). DEN's gap was +10.6, the league's largest: Jokic at 13.95 (prior; live
10.9) times the minutes he was not projected for (0.58 projected share; live 0.70).
Shipped (`live_odds.playoff_gap`, `TOP7_LIVE`, `TOP7_CAP = 0.80`; plan
`docs/preregistrations/2026-12-17-playoff-rotation-inputs.md`): the live odds and the site bracket take
the gap from the in-season filter's current ratings and expected shares, one player capped at 0.80.
The preseason engine is unchanged. 135 series 2018-26: live+cap .5963 vs current .5948, +.0015
[-.018, +.022] (90%): not distinguishable; switched on principle per the frozen rule. DEN 9.2% -> 4.2%,
OKC 6.1 -> 2.7, SAS 9.8 -> 16.6, HOU 10.0 -> 14.0 at the 12-14 cutoff.
OPEN: the rotation gap itself shows no gain on these series (none .5943 vs current .5948); the
".601 -> .553" in section 3 item 4 was the old realized-minutes version. PLAYOFF_TOP7_W needs its own test.

## 1. Environment & operational gotchas (read first, saves hours)

- **Python**: `OMP_NUM_THREADS=3 /Users/reececalvin/BOOKER/BOOKER/.venv_rapm/bin/python`,
  run from `full_model/rapm/`. The `.venv_rapm` env has torch/numpy/sklearn; plain `.venv` does NOT.
- **stats.nba.com is IP-blocked** here. ESPN APIs work (rosters, scoreboard, per-player season
  totals via `site.api.espn.com` / `site.web.api.espn.com`). Historical pbp comes from
  shufinskiy/nba_data via `nba_on_court` (`seasontype='po'` gets playoffs).
- **Abbreviation trap**: we use basketball-reference codes. Any ESPN ingest must map
  `BKN→BRK, CHA→CHO, PHX→PHO` (+ `GS→GSW, SA→SAS, NY→NYK, NO→NOP, UTAH→UTA, WSH→WAS`).
  Missing this once silently dropped 3 teams from the title sim.
- **Season convention**: end-year (2026 = 2025-26). shufinskiy year = our season − 1.
- **GAME_ID convention**: `4RRSG…` for playoffs — `str[5]` = round 1-4, `str[6]` = series.
  Play-in ids start with `5`. The site's bracket builds itself from these digits.
- **Git/publishing policy**: repo `Reece236/BOOKER` is PUBLIC. Commit ONLY dashboard files
  (`dashboard/index.html`, `dashboard/assets/*`, `dashboard/data/data.js`). Never commit:
  generator code without asking, this file, betting/odds CSVs
  (`oddsData.csv`, `nba_main_lines.csv`, `nba_detailed_odds.csv`), PDFs/PNGs/.rds artifacts.
  Pages deploys only on `dashboard/**` changes (path filter); transient "Deployment failed,
  try again later" errors are fixed by pushing a trivial dashboard touch (no admin rights to
  re-run workflows from this token).
- **Background shells lose cwd** — always use absolute paths in backgrounded commands.
- **data.js is ~17MB**; keep payload additions compact (arrays, not objects).
- **stint `POSS` is DURATION/28.8** — duration-derived, NOT real possessions. Never use it as pace.
  (100 POSS ≈ 48 team-minutes, so league offense per 100 POSS ≈ points per 48.)
- Stints carry REAL `HOME_PTS/AWAY_PTS` (`PTS_SOURCE=pbp`). If a stints file ever shows
  `PTS_SOURCE=synthetic`, the O/D split is unidentified — run `backfill_stint_points.py`.

## 2. Data pipeline & known data debts

Caches in `full_model/rapm/cache/`:

- `stints_{s}.csv` (2015-2026): 5v5 lineup stints, `Y` = home net/100, real per-side points.
  2026 is now COMPLETE for every game with cached pbp (the old "~72% partial feed" was a
  lineup-walker bug, fixed 2026-10-05); only the synthesized-id Finals games lack stints.
  2026 includes its playoffs; 2018-2025 playoffs live in `stints_po_{s}.csv`
  (backfilled 2026-07-20 by `data_ingest/build_playoff_stints.py`).
- `games_{s}.csv`: schedule + scores. The 2026 Finals rows (NYK beat SAS 4-1) were recovered
  from the ESPN scoreboard with synthesized ids `4250040X`. **`games_2027.csv` is a CLONED
  schedule** (real 2026-27 dates release ~August 2026) — matchups/odds real, dates placeholder.
- `players_{s}.csv`: rosters + minutes. 2027 is built by `data_ingest/rebuild_rosters_2027.py`
  (live ESPN rosters + gated minutes model + `minutes_overrides_2027.csv` for news the model
  can't see, e.g. Tatum's Achilles recovery 1345→2200). **Rerun on FA news**, then the regen
  chain (§7). As of 2026-07-20: LeBron unsigned, Jaylen Brown on PHI, PG/Conley on BOS.
- `espn_pbp_2026.csv`: FULL-season 2026 player totals (fills the partial-feed gap for skills
  and minutes history).
- External metric history: `darko_history.csv` (official sheet, 1997-2026, SEASON-END values —
  leak-prone in backtests, see §4), `lebron_history.csv` (BBall-Index via fanspo).
- `player_game_ratings.csv` (220k rows, 2018-2026): per-game leave-one-out impacts, playoff
  games included, **anchored to season rating on regular-season games only** (playoff deviation
  is deliberately unanchored — it's the measurement).
- Skills: `shot_quality.csv`, `shot_difficulty.csv` (diet-adjusted 3P%), `pbp_skills.csv`
  (regular-season only), `gravity.csv`, `role_value.csv`, `lineup_context.csv`
  (`real_pm`, `tm_quality`, `opp_quality`), `h2_rapm.csv` (second-half form), `pure_rapm.csv`
  (unregularized arbiter), `player_heights.csv`.

## 3. The model stack (what's load-bearing, with numbers)

1. **BookerFormer** (`forecast/bookerformer.py`, runner `build_bookerformer_ratings.py`)
   — additive Bayesian scalar random effects per player (O/D), priors centered on decayed
   box priors, 3-season training window per target. Beats ridge RAPM OOS (wins R² .61 vs .55),
   calibrated intervals that narrow with minutes. The Set-Transformer synergy layer exists but
   is **opt-in and OFF** — it hurt OOS at NBA stint scale. Heteroscedastic sd overlay via
   `forecast/uncertainty.py` (player sd correlates −0.80 with minutes).
   Single-season rebuild: `python build_bookerformer_ratings.py 2026` (merge-don't-clobber; row = rating THROUGH that season).
2. **BOOKER score** = `impact_total`, full stop. The usage re-role credit (λ=0.25 toward
   optimal usage) was **retired 2026-07-04**: implied λ from neutral arbiters is −1.3 (t=−2.1)
   — misused role players do NOT cash theoretical upside. Play-finisher (lob) calibration is
   inside PROJ, not the score. The site's `bookerScore` is the MODEL rating
   (BookerFormer `booker_score` + the lob correction). The 50/50 skill blend (`grades.py` hyb*)
   was **retired 2026-11**: ranking next-season pure RAPM it scored .432 vs the model's .461
   (diff −.028 [−.042, −.014]), real +/- .352 vs .395 (−.043 [−.057, −.030]), worse again on
   team-changers; a walk-forward skill weight picked 0 in every season 2020-25. The 0-100
   grade still blends skills (a separate, sticky view). vs 3-year ridge RAPM the model is at
   parity (pure RAPM t+1 +.025 [−.004, +.054]; real +/- −.007 [−.039, +.024]) — its edge over
   single-season RAPM is mostly the extra seasons (`rapm3_compare.py`).
3. **BOOKER-PROJ** (`forecast/booker_projection.py`) — the next-season forecast, current v3:
   walk-forward Ridge(α=10) on impacts + 2-yr memory + skills + age + h2 form, **debiased
   target**, plus a 5-feature residual recalibration (lob, on/off gap, form, steals, age —
   z-clipped ±1.5; team-demeaning the on/off gap HURTS, don't). Scoreline: **beats DARKO
   10/12 eval cells**; Spearman vs pure-RAPM t+1 ≈ .367 (from .316 at v1); movers .33 vs
   DARKO .30. Player-level only — it FAILED the team-engine gate (shrinkage flattens team
   spread; 7.98 vs production 7.37). Displayed as card line + trajectory year-1.
4. **Preseason team engine** (`forecast/preseason.py`) — aged-impact ensemble → predicted nets
   → walk-forward tail shrinkage (β≈0.78, fixes the −7-win bias on 55+-win projections) →
   schedule Monte-Carlo with net shock calibrated to 80% win-band coverage → `title_odds`
   bracket sim with `SERIES_HCA=0.18`, `SERIES_SD=4.2` (validated on 179 real series — the
   log-loss optimum; don't raise it), **top-7 rotation blend `PLAYOFF_TOP7_W=0.4`**
   (series log-loss 0.601→0.553, champion LL 1.97→1.85), record-based home court.
   Wins RMSE ~7.3; champion favorites are currently slightly UNDER-priced if anything
   (favorites won 3/8 vs 29% assigned) — do not soften them further.
5. **Game odds** (`forecast/game_odds.py`) — logistic on player-impact margin + EWMA form
   (hl=7 is the optimum) + rest/b2b, per-game actual actives, **walk-forward calibration**
   (the pooled fit was the pipeline's one leak, fixed). Pooled LL .607 vs market .602 —
   the gap is INFORMATIONAL (injury news/minutes plans/tank intent; worst in April and on
   big disagreements), not modeling. Ten candidate features tested, all null (§6).
6. **Minutes model** (inside `data_ingest/rebuild_rosters_2027.py`) — ridge on 3-yr history +
   quality + age (RMSE 497→461 vs the old rule; young players 541→461), injury class blended
   50/50 with the recovery rule (rules beat ML there), + overrides CSV. Empirical truth:
   players coming off a lost season average only ~55-60% of prior workload next year —
   "he'll obviously be back to full minutes" is usually wrong, hence overrides for known cases.
7. **Per-game ratings** (`forecast/game_ratings.py`) — LOO stint residuals per game,
   possession-shrunk (P0=150), reg-anchored, mapped to the site's 0-10 scale via
   `6.6 + 1.15·asinh(g/6)`.

## 4. Evaluation doctrine (how anything gets shipped)

- **Neutral arbiters** for player-value claims: next-season pure RAPM (isolated) AND
  next-season real +/- (on-court). Require the same sign on both; a real_pm-only effect is
  usually context stickiness, not player value.
- **Walk-forward everything**: features from season t predict t+1; training pairs strictly
  earlier. Same for calibrations (fit on seasons < s).
- **Multiple testing**: BH-FDR q<0.10 when sweeping hypotheses. The audits that produced real
  fixes (lob centers, on/off gap, usage credit) all cleared this bar; sweeps that didn't are in §6.
- **Team gates**: preseason wins RMSE (bar: don't lose to ~7.3) + 80% band coverage; playoff
  changes gate on the 179-series log-loss and round-reach calibration, champion LL as a weak check.
- **Known leak traps (already found, don't re-create)**:
  - `enhanced_impacts.build_enhanced` reconcile shrinks toward TARGET-season actual net —
    any historical evaluation MUST pass `reconcile=False`.
  - DARKO history values are season-end — leak-free only for predicting t+1 from t.
  - 2020/2021 are short seasons — evaluate wins in per-game/percentage terms.
  - Pooled (non-walk-forward) calibration flatters metrics (the game-odds case).
  - GBM/tree models compress superstar tails (Jokić +15.7 forecast as +7.4) — check tail
    fidelity on any tree model before shipping; ridge extrapolates honestly.

## 5. Validated findings you can build on
- (2026-12-20) **Skills and styles atlas (description only; no forecast change).** Interactive article
  `dashboard/research/index.html` (More -> Research); code `skills_atlas.py`, `styles_atlas.py`; data
  `dashboard/data/research_skills.js`, `research_styles.js`; results
  `docs/research/2026-12-20-player-skills-results.md`, `2026-12-20-team-styles-results.md`; priors first
  (`2026-12-20-skills-and-styles-priors.md`). Players (3,275 seasons, 18 skills, 2015-2026): minutes to
  half signal run from 15 (3-point attempt rate) to 2,155 (3-point accuracy); movers keep less of
  usage, scoring volume, free-throw rate, assists and defensive rebounds (usage .78 vs .91) and the
  same of shooting and defensive playmaking; the newer season deserves more weight for the young in 16
  of 18 skills; with other skills fixed, usage goes with worse defense (-0.41 per SD [-0.52, -0.29]):
  the lead to test next under a frozen plan. Teams (270 seasons, 17 styles, 2018-2026): shot diet is
  half real within 5 games, opponent 3P% needs 149; forcing turnovers, defensive rebounding, assist
  rate and pace carry over with the same coach and not with a new one (forcing turnovers .65 vs .08),
  shot diet carries either way; no style predicts beating the preseason forecast (3 of 17 at 90%, 0
  after allowing for 17 looks) or a game beyond ratings (1 of 6, 0 after). Data notes: stint POSS is
  clock-based (cannot measure pace); 2026 box rows are the weakest (91.7% team-game score match).

- BOOKER's differentiator is **context robustness**: zero mover penalty vs DARKO +0.15,
  LEBRON +0.13; movers-only forward prediction BOOKER > all. Trades/FA is our home turf.
- A calibrated dose of **on/off reality adds forward signal** (the lineup model over-isolates
  slightly); it's in PROJ's recalibration. The team-level component is predictive — don't demean.
- **Second-half form** is a real leading indicator (the DARKO trick); in PROJ.
- **Steals** lead future value beyond current impact; in PROJ.
- **Rotation shortening is real**: top-7 nets beat full-roster nets for playoff prediction.
- **Playoff rise/fall is NOT style-predictable** (893 player-postseasons, 18 features + 2
  archetypes, all q>0.96). Jokić −0.5 off a +12.5 base; **Gobert +0.7 (improves)** — the
  discourse is backwards. Descriptive split on player pages; no adjustment made.
- Diet-adjusted 3P% (shot difficulty) shipped and matters for skills/grades.
- Grade composite reweighted toward shot quality/selection (volume dropped) — OOS-validated,
  grades/projections only.

## 6. THE NULL GRAVEYARD — tested properly, failed, do not re-test as-was

Player/skill:
- (2026-12-20) **Shot predictability vs playoff drop: null** (`forecast/versatility.py`,
  `versatility_test.py`, `docs/research/versatility_test.json`; plan
  `docs/preregistrations/2026-12-20-versatility-rerun-and-net-shrink.md`). Asked whether one-dimensional
  scorers (the "can't go left" case) lose more in the playoffs. First run in a cloud session on a stale
  branch; this is the corrected re-run on main (one expected-make baseline, age controlled, players
  resampled). Four features on 3,252 player-seasons 2016-2025: side lopsidedness of self-created and
  driving shots (year-to-year r .50), weak-vs-strong-side efficiency (r .01, noise), shot-diet entropy
  (.81), creator load (.85). Career playoff-minus-regular rating gap: all four 90% intervals span 0,
  largest 0.11 rating pts per SD vs a 0.5 bar. Playoff shot-making: lopsided players hold up slightly
  BETTER (+0.80 pts/100 shots per SD [+0.08, +1.45]), others span 0. The proxy does not see handedness
  (Jaylen Brown is at the 10th percentile for lopsidedness); that needs drive-direction tracking. No
  adjustment, no player-page row. Playoff shot charts: `data_ingest/fetch_shotdetail.py --po`.
- (2026-12-20) **Shrinking preseason team nets toward the league mean: no ship** (`net_shrink_test.py`,
  same plan). The cloud session saw a 0.7 slope on the October engine and built a walk-forward shrink
  (branch commit 0659390, not ported). On the current engine the slope of actual on forecast net is
  .95 over 2018-2026 and 1.06 over the 2021-2026 test seasons; walk-forward slopes .83 to .93; net RMSE
  3.998 -> 4.030, +0.032 [-0.015, +0.081], worse in 5 of 6 seasons. The current forecast is not
  overconfident in spread; do not re-add the shrink.
- (2026-12-20) **A different model class for PROJ: TabM, and a per-skill development model. Both no
  ship** (`proj_models_test.py`, `docs/research/proj_models_test.json`; plan
  `docs/preregistrations/2026-12-20-proj-tabm-and-skill-development.md`, frozen before the code). 1,342
  pairs, forecasts 2020-2026, arm minus the shipped ridge, Spearman, 95% intervals, players resampled.
  **TabM** in place of the ridge (`BOOKER_PROJ_MODEL=tabm`; package defaults, k 32, 3 seeds, early
  stopping on the latest training season, run once, no tuning): pure RAPM -.0026 [-.0097, +.0046], real
  +/- -.0053 [-.0130, +.0026], better in 3 and 2 of 7 seasons. It does NOT flatten the stars (top-20
  forecasts 99.6% of the ridge's), so the old tree failure does not apply; it is simply no better. A
  50/50 blend: .0000 and -.0019. **Per-skill development** (`forecast/skill_dev.py`,
  `BOOKER_PROJ_DEV=1`): 18 skills each forecast walk-forward from three seasons of own history and
  age bands, combined into one rating-point number. The skill forecasts themselves are good (11-16%
  lower squared error than "no change"; BPM 29% lower under 23) but the impact forecast does not move:
  -.0014 [-.0030, +.0003] and +.0008 [-.0008, +.0024]; under 25 -.0037 and -.0010. All 18 deltas as
  separate features (`=2`, secondary): -.0017 pure RAPM, +.0059 [+.0002, +.0119] real +/-: one
  yardstick only, not counted. Reading: the ridge is not leaving signal for a flexible model, and
  knowing how a young player's box skills will grow does not tell you how his lineup impact will.
  The under-25 gap to DARKO is not closed by this structure with these inputs. Do not retry either
  without new inputs (tracking, or game-level rather than season-level skill history). Forward file:
  `docs/proj_2027_forward_arms_models.csv`. `tabm` is an optional install, imported only when the flag
  is set.
- (2026-12-21) **Context-neutral ratings (coach and lineup fit fitted as separate effects, then added
  back): failed, stage 2 not started** (`context_neutral_test.py`,
  `docs/research/2026-12-21-context-neutral-results.md`; plan
  `docs/preregistrations/2026-12-21-context-neutral-ratings.md`). Lineup ridge on 3-season windows,
  players only vs players + coach effects (penalty 4x) + the walk-forward fit term; 1,155 pairs, 197
  offseason movers, forecasts 2021-2026. Neutral + next coach vs standard, Spearman with next season:
  movers -.070 [-.122, -.016] pure RAPM, -.011 [-.061, +.044] real +/-; stayers -.034 [-.053, -.016] and
  -.036 [-.057, -.016], worse in 6 of 6 seasons; adding fit with the next team's top lineup does not
  recover it. Coach effects SD 0.4-0.5 per 100 (0.08 per player); neutral vs standard r .94-.96; mover
  gap -1.03 -> -0.88. Reading: what a lineup regression labels fit and coach is mostly the player's own
  portable value or noise. Do not strip context out of BookerFormer ratings; show fit and coach only as
  separate description, never subtracted.
- (2026-12-20) **Coach ratings: small, not predictive, description only** (`coach_ratings.py`,
  `docs/research/coach_ratings.json`, page `dashboard/research/coaches.html`; plan
  `docs/preregistrations/2026-12-20-coach-ratings.md`, frozen first). Rating = shrunk average of the
  team residual (team O/D minus players' prior-season ratings at realized minutes) over the seasons a
  coach opened; 65 coaches, 256 team-seasons, 2018-2026. Coach share of the residual spread: defense
  6.8% [0, 18.3], offense 0% [0, 4], total 1.8% [0, 9.8]. Walk-forward (rating from earlier seasons vs
  the next season's residual, 170 coach-seasons): defense slope +0.59 [-0.63, +1.53], r .07; offense
  -2.09 [-6.26, +2.13]; total -1.37 [-3.51, +0.65]; first season with a new team (n 22) nothing.
  Engine arm (rating added to preseason net): RMSE +0.004 [-0.004, +0.012], no ship. One coach of 65
  has a defensive interval excluding zero (about 6 expected by chance). Reading: the same-coach
  persistence of the defensive residual (r .23 vs .05) is last-season form, not a career-long coach
  trait; and players' ratings already absorb what a coach did for them, so this design cannot see a
  coach who keeps a roster good. Ratings through 2026 frozen in `docs/coach_ratings_2027.csv` for the
  forward read. Do not put a coach term in the engine on this evidence.
- (2026-12-19) **Talent-changer research** (`docs/research/2026-12-19-talent-changers-results.md`; priors
  first; referee `2026-12-19-referee-proj-mover-top10.md`). 1,991 player-seasons vs BOOKER-PROJ, two
  yardsticks (pure RAPM, BPM change). A deviation is 4.2 rating pts SD, of which 2.1 [1.9, 2.3] (26%)
  is still there a season later; the stated rating sd does not rank it (rho -.03). Lasting SD is largest
  for risers (2.95), top-10 picks in seasons 2-4 (2.87), 2nd-season players (2.81), usage 25%+ (2.67),
  age <= 21 (2.61); smallest for movers (1.82), shooters (1.59), 30-32 (1.59), 33+ (~0). Direction, both
  yardsticks: OFFSEASON MOVERS fall short (-0.70 [-1.03, -0.38] with the v1 flag; movers minus stayers
  -0.92 with the clean flag), top-10 picks in seasons 2-4 exceed (+0.76 [+0.12, +1.38]), stars +0.68,
  30+ about -0.4; both headline patterns repeat on 2026-27 to date (movers -0.73 [-1.48, +0.03], n 73;
  young top-10 +2.07 [+0.53, +3.73], n 25). Selected from 36 groups on these seasons.
  Forecast arms, all frozen first, NONE shipped: v1 ridge features (`BOOKER_PROJ_MOVER/TOP10`) passed
  its 90% rule (+.0025 [+.0001, +.0047] pure RAPM; +.0034 [+.0011, +.0058] real +/-) but the referee
  found the flag counted deadline trades (22%) and a training/live mismatch, and it removed 24% / 9% of
  the bias; v2 calibration-step indicators with a clean offseason flag (`BOOKER_PROJ_CAL2`): +.0014
  [-.0057, +.0088] / +.0039 [-.0036, +.0115] (95%), 4 of 7 seasons (all four with enough history), 46%
  of the mover gap removed: fails its stricter rule. Preseason engine flat mover penalty
  (`PRESEASON_MOVER_PEN`, about -0.5 to -0.6 pts walk-forward): +.018 wins RMSE [-.044, +.075], no ship.
  Forward test frozen: `docs/proj_2027_forward_arms.csv` (base, v1, v2 forecasts for 2026-27) and the
  2027-28 forecast. Teams: no team type is reliably harder to forecast (band width vs |miss| rho .03).
  Outside-research memo (`2026-12-19-who-changes-talent.md`) tests, all null or one-yardstick: a
  walk-forward variance model cannot rank the size of the miss (rho -.05 / +.09); career minutes within
  age; FT% and 3-point-rate risers (+0.98 on RAPM, -0.14 on BPM change); second-half form by age; lost
  seasons (n 35).
- (2026-12-15) **Shot-outcome defense as an added predictor** (`shot_defense_test.py`, plan
  `docs/preregistrations/2026-12-15-shot-defense-increment.md`): shot_defense `def_rapm` with post-fix
  BOOKER defense, walk-forward, next-season D-RAPM -.002 [-.008, +.004], raw on-court -.002 [-.008,
  +.004] (90%, n 1,342, 2019-25); dR2 .002. Null. The Nov 5 tracking-era M0 side result (within-season,
  vs pre-fix defense) does not replicate across seasons. (Also: the 2025-26 tracking test's geometry
  model failed; no 2026-27 tracking is published -- neilball.org's archive is 2025-26 only.)
- (2026-12-15) **Draft slot in BOOKER-PROJ** (`draft_proj_test.py`, plan
  `docs/preregistrations/2026-12-15-draft-slot-in-proj.md`; flag `BOOKER_PROJ_DRAFT`, default off):
  young x log(pick) / years-in-league, players under 25 +.0001 [-.004, +.004] (90%, n 534): no ship.
  Exploratory (`young_error_check.py`): draft tier is a small LEVEL bias both PROJ and DARKO share
  (young top-10 picks +0.26 [+0.05, +0.48] better than forecast, picks 11-30 -0.17 [-0.31, -0.03]);
  the young-player gap to DARKO is RANKING (age < 22 .350 vs .397; 22-24 .382 vs .430).
- (2026-12-15) **Young-specific PROJ weights** (`young_proj_test.py`, plan
  `docs/preregistrations/2026-12-15-young-weights-in-proj.md`; flag `BOOKER_PROJ_YOUNG`, default off):
  young x 13 features + draft terms, primary (young, >= 250/500 min) -.004 [-.009, +.002]: no ship,
  overfits. The in-season filter's draft prior was already rejected (0.10); the sophomore top-10 bump
  (+1.37, 2026-11-11) is the only shipped draft input.
- PyMC Bayesian model (retired: .41 sticky, missed Jokić, lost 64% of disagreements).
- Usage re-role credit (negative forward value, implied λ −1.3). Don't resurrect any λ>0.
- Healthy-norm minutes recovery ("returns to prior workload"): RMSE 831 vs 479 — badly wrong.
- Minutes GBM / durability-interaction features (overfit the n=79 injury class).
- Defender-quality xFG adjustment: wash. Backup-quality/sub-quality bias: null (the lineup
  regression handles it). Necessity/creation-burden value: null (creation volume ≈ zero
  forward value once conversion is controlled).
- WOWY net_impact/expected_net: inflated, removed. Keep real_pm as context only.
- Playoff style differentials: all null (see §5).

- **Leverage x creation (2026-10-08, `forecast/leverage.py` + `leverage_analysis.py`):**
  continuous LI (calibrated WP model, holdout-checked) on the corrected stints. Defense
  tightens ~3 pts/100 per LI unit (t=-17) -- the premise is real -- but CREATION style does
  NOT hold up better (LI x creator +0.00, t=0.0; halves flip sign). The July t=2.0 clutch
  result was the buggy-stint binary flag and does not replicate. What holds up is general
  QUALITY: LI x offense quality +0.5/SD (t=3.5), LI x opponent defense quality -1.2/SD
  (t=-7.5) -> high leverage amplifies talent on both ends. Player-level leverage residual
  reliability r=.05 (noise; Brunson -7.9+-6.7 = league-typical, Brown -12.1+-6.4). Outcome
  check: stronger teams win close-late games a bit more than strength-neutral WP says
  (+0.09 logit/SD, t=1.8, unstable by half). Deployment-LI weighting is narrow (p10-p90
  0.92-1.11) and mostly team context (SGA 0.85: OKC blowouts) -- not a rating input.

- (2026-10-22) In-season filter: prior variance x1.5 (worse everywhere), model posterior sd as
  prior variance (mid +.001, LL +.0009), ETA .5/1.5, NEW_SD 1.5/2.5 (flat), PROJ seed lambda 1
  (strict LL +.0008), spread-matched PROJ seed (inseason early +.1-.17): all null/worse.
- (2026-10-22) BookerFormer SKILL/DEF nudges >= 1 and TAU_OFF_MIN (no effect); model sd overlay swap.
- (2026-10-22b) Leverage-scaled stint weights (LI, k .2/.4) in BookerFormer AND the Kalman H-rows:
  rho +.002 / wins RMSE worse; seq mid +.003-.005 with worse strict LL + early RMSE. BookerFormer
  training window 4/5 seasons (rho .4303/.4294 vs .4314). Box-change channel for >=1500-min vets
  post-hoc (+.004 TEST, bar +.01). Walk-forward unrated default as the KALMAN prior (games LL better,
  player rho worse -- team-side version shipped). See 0.9.
- (2026-10-24) Rookie-specific Kalman new-player prior (true rookies get a walk-forward / draft-slot
  mean, shrink .5/1, sd 1.5-3; non-rookie unrated stay at repl): the same LL-vs-rho frontier as B3.
  The rookies cause the rho cost (credit moves to rated teammates); pooled rho cost CI excludes 0 for
  every variant. Switch `sequential.ROOKIE_PRIOR` left at None. See 0.10.

Team/game:
- (2026-12-19) **Team-miss research, round 2** (`docs/research/2026-12-19-team-miss-results.md`; priors
  written first). Yardstick: preseason Vegas win totals RMSE 8.72 vs BOOKER 8.88, -0.16 [-0.60, +0.26]
  (270 team-seasons, 90%): the market is not better, r .905; win totals stay in `cache/odds_*`, never an
  input. Nulls on walk-forward net RMSE: last year's performance residual (H1; same-coach slope .125
  [-.04, +.28]), new coach, PROJ-minus-rating development sum (worse), rookie shares, retained vs
  imported value, low-minute value, availability persistence. Engine arms, both frozen first, both no
  ship: second-year top-10 picks +1.37 (`PRESEASON_SOPH_BUMP`): -.034 wins RMSE [-.083, +.015], 7/9
  seasons, those 82 teams were under-projected by 2.0 wins; movers' offense x lambda ~.70
  (`PRESEASON_MOVER_OFF`): +.015 [-.021, +.053]. Player-level descriptions that hold: a mover's offense
  travels at ~.70 of a stayer's (slope change -.15 [-.22, -.07], controls in), defense travels fully;
  second-season top-10 picks +0.42 pure-RAPM pts [+0.13, +0.71]; 33+ decline more than the curve (-0.22
  [-0.38, -0.05]). Band widths do not track the miss (rank r .03). Forward: `roster_features_2027_soph.csv`.
  Round 3 (after an outside-research memo, `docs/research/2026-12-19-why-teams-miss-projections.md`):
  carry-over of last season's miss x continuity / x coach: null. **Team defensive residual** (team D
  minus players' prior D ratings at realized minutes) repeats r .19 [.08, .28]; .23 [.11, .32] same
  coach vs .05 new coach; offense residual r .03. As an input: walk-forward net RMSE -.077 [-.161,
  +.007], x same coach -.054 [-.114, +.012]: no ship, strongest lead; frozen for a forward read
  (`docs/team_def_residual_2027.csv`; interim 2026-27 look wrong-signed and uninformative, -0.9 [-2.6,
  +0.8]). Empirical age correction (`PRESEASON_AGE_FIX`): -.018 [-.058, +.022], no ship. The market's
  implied net as an input would give -.181 [-.321, -.044]: the ceiling, never to be used.
- (2026-12-17) **Roster-building features vs the preseason miss** (`roster_residuals.py`,
  `docs/preregistrations/2026-12-17-roster-features-forward.md`, exploratory): 270 team-seasons 2018-26.
  Wins miss = performance 65% / availability 25% / close-game luck 10%; slope of actual on forecast net
  .95 (calibrated). 18 preseason-knowable features: none clears FDR q < .10 or improves walk-forward net
  RMSE. Leading, unproven: defense-tilted rosters +0.71 net per SD [+0.30, +1.09] (8/9 seasons),
  continuity +0.51, age -0.64, one-player concentration -0.47 (early seasons only). Null: best player,
  bench quality, last year's 3P luck, young minutes, two alphas. The October "stars under-credited /
  benches over-credited / hot 3s regress" findings do not hold on the current engine. Forward test
  frozen: `docs/roster_features_2027.csv`, read after 2026-27 and pooled with 2027-28.
- (2026-12-15) **Lineup fit in the preseason team forecast** (`team_fit_test.py`, plan
  `docs/preregistrations/2026-12-15-team-fit-preseason.md`): the stint-level own fit (beta .52) as a
  team-season CHANGE in fit (new rotation's expected fit minus the fit already absorbed in the players'
  ratings), added at face value: wins RMSE 9.164 -> 9.304, +0.140 [-0.015, +0.295] (90%, n 150,
  2022-26): no ship. Post-hoc scale fix: +0.198 [+0.021, +0.375], worse. corr(change in fit, baseline
  residual) -0.04. The fit stays WOWY description only.
- (2026-12-15) **Fit-adjusted player ratings** (`fit_adjusted_test.py`, plan
  `docs/preregistrations/2026-12-15-fit-adjusted-ratings.md`): rating - absorbed fit + expected fit on the
  next roster, vs next-season pure RAPM +.002 [-.003, +.007] and real +/- +.001 [-.004, +.006] (90%,
  n 960, 2021-25): no ship. Direction is right (context-free arm hurts stayers -.007/-.016, movers lean
  +.005/+.008) but the per-player adjustment is sd 0.22 pts/100. Lineup fit is real at stint level and
  too small to move player or team forecasts; don't retry without a much larger fit signal.
- DNA/PCA style-vector matchup features for game odds: NULL leak-free (the apparent win was
  within-season leakage). Size/rebounding edges, 3-point-variance underdog effect (upset rates
  dead flat across dog 3-rate terciles), pace for win-prob, star-defense × heliocentric
  interaction, head-to-head record: all null at game AND series level.
- Star-injury asymmetric playoff tails: actively hurts at every (q, f) tested — favorites
  are already slightly under-priced. Star-concentration playoff mapping: era artifact,
  fails walk-forward. Play-in modeling: immaterial (≤0.2pt champ). Per-game 2-2-1-1-1 HCA
  structure: pre-2021 artifact, no held-out gain.
- Game-odds features: 3-in-4/4-in-6, venue streaks, team-net blend, form-halflife variants,
  early-season decay, per-team HCA, altitude, HCA trend, Platt/isotonic recalibration, margin
  dampening (significantly worse), recent-seasons-only training: ALL null. The market gap
  is information, not modeling — closing it needs injury-report/minutes-plan data.
- Player-level posterior draws for the title sim: mathematically equivalent to the calibrated
  team shock at the wrong scale (55% coverage); the availability-draw variant didn't improve
  champion calibration either.
- SERIES_SD above 4.2, net shrink beyond the fitted β: worse on the 179-series set.

## 7. Runbooks

**Publishing (2026-10-08): code is on `main` now** (pipeline-audit merged with the other
session's healthy-minutes work; `minutes_model.project_minutes` delegates to
`minutes_share` when it covers the roster). The site rebuilds from the GitHub UI:
Actions -> "Regenerate dashboard data.js" -> Run workflow (re-projects minutes shares,
runs the preseason sim, exports data.js, commits, dispatches the Pages deploy). It reads
the SLIM cache release `cache-latest` -- re-upload after any local cache change:
```
cd full_model/rapm
COPYFILE_DISABLE=1 tar -czf cache.tar.gz -X cache-exclude.txt cache   # ~43 MB; no odds/DARKO/LEBRON
gh release upload cache-latest cache.tar.gz --clobber -R Reece236/BOOKER
```
`gh` on this machine is logged in as `reece-atl` (read-only on the repo); git's keychain
credential is `Reece236`. Run `gh auth login` as Reece236 (or pass GH_TOKEN) for releases.
Heavy steps (stint backfills, BookerFormer refits, sequential filter, arbiters, PROJ,
game odds) still run locally -- runners can't reach stats.nba.com.

**FA signing / trade news:**
```
python data_ingest/rebuild_rosters_2027.py --write     # live ESPN rosters + minutes model
# (no ratings refit needed for roster news: 2027 forecasts use row 2026 + projected shares)
python -m forecast.minutes_share                       # projected minutes shares (+ players_2027 MINUTES)
python -m forecast.sequential                          # game-by-game O/D + shares filter (2018-2027)
python -m forecast.arbiters                            # pure_rapm + h2_rapm (after any stint change)
python -m forecast.lineup_context && python -m forecast.game_ratings && python -m forecast.grades
python -m forecast.booker_projection                   # PROJ (proj for 2027 from row 2026)
python -m forecast.preseason                           # nets, wins, title odds (+pred bracket)
python -m forecast.game_odds && python -m forecast.inseason
python compare_darko.py                                # point-in-time BOOKER vs DARKO scoreboard
python export_dashboard_data.py                        # data.js (~20+ min on this machine)
node --check dashboard/data/data.js
git add dashboard/data/data.js && git commit && git push   # Pages auto-deploys
```
Edit `cache/minutes_overrides_2027.csv` (NAME,MINUTES,REASON) for recovery/retirement news first.

**Real 2026-27 schedule releases (August):** replace `cache/games_2027.csv` (keep the column
schema, GAME_ID ints, SEASON_TYPE), rerun `export_dashboard_data.py`. game_odds needs real
dates only once the season starts.

**New season goes live:** extend the stint scrape; after the playoffs run
`data_ingest/build_playoff_stints.py <season>`; `python -m forecast.game_ratings` (full
rebuild ~2 min); an `fetch_espn_2026.py`-style full-season totals pull if the stint feed is
partial again.

**Full metric re-eval vs DARKO/LEBRON:** `metric_eval.py` (panel/join conventions inside;
join external metrics by `pi.norm_name` — accented names differ across sources).

## 8. Ranked opportunities (honest list, best first)

1. **Fix the 2026 stint feed / make ingest robust** — 28% of a season missing degrades
   everything downstream (skills, form, per-game rating coverage on match pages).
2. **In-season updating cadence** — the pipeline supports it but nothing schedules it; a
   weekly runner during the season (ratings → PROJ → odds → export) keeps the site alive.
3. **Beat DARKO outright everywhere** — PROJ v3 wins 10/12 cells; the two losses are
   high-minute veterans' year-over-year ordering. Longer Kalman-style memory (3+ seasons,
   decayed) is the most plausible closer; 2-yr memory already helped.
4. **Injury/availability information for game odds** — the entire market gap lives here. An
   injury-report ingest (ESPN publishes one) with severity → availability-adjusted margins is
   the only identified path to market parity.
5. **Champion-odds tail realism** — favorites slightly under-priced at the top; a small
   favorite-side sharpening (NOT softening) might buy champion log-loss, but n=8 makes any
   gate weak. Revisit after 2027 resolves (one more observation).
6. **Contract/True-Value refresh** — cap smoothing + the 2026 FA class once signings settle.
7. **Mid-season PROJ** ("rest-of-season forecast") — the h2-form machinery generalizes to
   arbitrary cut dates; would power a live "stock up/down" page.
8. **The transformer synergy layer** — retry only when pooled stint data roughly doubles
   (it lost to additive at current scale; that verdict ages as data grows).

## 9. File map (the ones that matter)

```
full_model/rapm/
  build_bookerformer_ratings.py     ratings runner (merge-don't-clobber, ROLE_LAMBDA=0)
  booker_bookerformer_ratings.csv   the ratings table (2018-2027)
  forecast/
    bookerformer.py                 the model
    booker_projection.py            BOOKER-PROJ v3 (+ residual recalibration)
    preseason.py                    team sim, shrinkage, title_odds, top7_adjust
    game_odds.py                    game win-prob (walk-forward calibrated)
    game_ratings.py                 per-game LOO ratings (playoffs, reg-only anchor)
    uncertainty.py                  heteroscedastic sd, team_net_sd, attach_attrs
    enhanced_impacts.py             reconcile=False for any historical target!
    player_impacts.py               BookerData loader, constants (HCA, GAME_MARGIN_SD)
  data_ingest/
    rebuild_rosters_2027.py         ESPN rosters + minutes model + overrides
    build_playoff_stints.py         playoff pbp -> stints_po_{s}.csv
    fetch_espn_2026.py              full-season player totals (partial-feed patch)
  export_dashboard_data.py          data.js builder (games, playerGames, playoffSplit,
                                    predBracket, projMin, projNext, skills, grades...)
  metric_eval.py                    DARKO/LEBRON/RAPM evaluation harness
  dashboard/                        the site (FotMob shell + creme mode); ONLY thing committed
```

Memory files (`~/.claude/.../memory/`) mirror the decisions here with dates and effect sizes —
if this file and memory disagree, trust whichever is dated later, then fix the other.

## Odds backfill + strategy search + external review (claude-fable-5-1)

**Odds:** `data_ingest/fetch_espn_odds.py` (ESPN core odds API). 2022-23 2nd half: real
moneyline consensus (~15 books; r=.9986 vs oddsData on overlap). 2023-24/2024-25: ESPN has NO
pregame moneylines -- the only filled "close" fields are `... - Live Odds` feeds (IN-GAME prices:
94% acc, LL .17 -- excluded). Those seasons use median pregame SPREAD -> P = Phi(-(sp-0.02)/11.72)
(fit 2015-22, holdout 2022-23 LL .6235 vs ML .6231); ROI uses synthetic 4% overround.
2025-26 ESPN coverage ~0 (Pinnacle file covers it).

**Strategy search (`market_strats.py`):** none survives walk-forward. Star-out filter: no help.
Big-edge actives bets beat a dog-matched control by +3.7% (CI +.4/+7.0) at a FIXED in-sample
threshold only -> forward-test with timestamped closes before believing. Pregame-basis big edges
~ -1%. Model trails the market most when a star sits (pregame basis dLL .026 vs .011) = info gap.

**Review fixes (all validated):** (1) `ratings_through` falls back to the latest >=500-min row
of s-1/s-2 for short seasons (Curry 2020-21 was entering at -0.7, share .15); `missed_prev`
threshold .02 -> .10. (3) actives = rotation players (share-when-playing >= .12) who played;
traded-in players keep old-team share (garbage-time participation was in-game info, r=.57 with
|margin|). (4) `attach_attrs` usage season-matched (newest usage leaked into PROJ). (5) historical
opening roster = opener + same-team returners (first-10-games leaked early trades). (7) band
scale walk-forward (honest coverage 76%, was 80% by construction). (8) def_zones boundary
events -> outgoing lineup. Results: preseason RMSE 9.38->9.31; game LL strict .6145->.6136,
pregame .6133->.6126, actives .6055->.6048; BOOKER strict now >= DARKO strict.
**Open (not done):** #2 box-score measurement channel in the Kalman filter (needs per-game box
from PBP; target = midseason player gap .411 vs DARKO .447); #6 BookerFormer likelihood
(poss-weighted mean NLL overstates precision ~2.95x; Y_CLIP asymmetric, -1.55 pts/100 shift)
-> full refit + tau re-tune.

## Round 2 (box channel, draft, fable review #2)

**Box-score Kalman channel: NULL (BOX_ON=False).** `forecast/box_games.py` builds per-player
per-game box lines from both PBP feeds (validated: SGA 2023-24 exact; v3 assister names need
ASCII folding -- Jokic). Final spec: BPM-style ridge map (fit seasons < s), within-team contrast
rows, per-player misfit state initialised at f(box_{s-1}) - prior. Tuned 2019-21 tau 3 / kappa 1;
TEST 2022-26: pregame LL .6134->.6131, mid rho .423->.418, late .385->.367. Reviewer's post-hoc
test (stint state + beta*[f(box to date) - f(box_{s-1})], map fit to pure or impact): best +.002
mid rho. An 11-rate linear box map carries nothing the stint filter lacks; DARKO's midseason edge
needs a richer box model. Gate any retry with that post-hoc test first (needs +.01 on 2022-26).
Earlier specs were harmful: raw rows double-count team shooting luck; zero-mean misfit drags
empty-stats scorers to their box value every season. `box_tune.py` reproduces.

**PROJ target overlap: NULL.** Y_IMP_W 0.4 / 0.2 / 0.0 -> vs pure .430/.428/.423. Keep 0.4.

**BookerFormer likelihood: ADOPTED.** BF_LIK="poss" (per-possession Gaussian, decay-only
weights, no Y_CLIP), TAU_RATING 3.0. `bf_gate.py`: held-out team wins RMSE 9.10->8.83, R2
.349->.390, stint cov90 .855->.944, player rho vs next pure flat (.425->.424). Downstream:
preseason RMSE 9.31->9.26, full sim 9.16 vs DARKO 9.30, PROJ gate .430->.433; ratings r=.994 old.

**Draft value:** one metric for all seasons, kpm*min*max(BF impact+2.5, 0.5) (legacy pre-2017
seasons rescaled x0.92 on the 2017 overlap, classes flagged `legacy`); slot curve power law +
linear-to-zero at #61, fit on classes 2016-22 (all-BF windows): bust cost #19 ~4.0, #45 ~1.4,
#60 ~0.1. Real draft dates for GM attribution (2020-11-18, 2021-07-29). Brooks +0.7 surplus,
Anigbogu -1.2.

**Other round-2 fixes:** minutes cold-start threshold 300 + missed_prev naive rule (Kawhi 2019
share .15->.34, Curry 2021 .15->.36); PROJ lags via ratings_through; attach_attrs prefers 2TM
rows; injury cutoff = tip - 1h (TIP_UTC); forward 2027 game odds from the calibrated model
(game_predictions_2027.csv) instead of Phi(dnet/13.3); def_zones dropna restored.

**Replacement level measured (`forecast/replacement_level.py`):** pooled group level on LI>=.5
stints with the other nine players' ratings as offsets. Fringe (<500 min) -3.9 (se .14);
garbage-time-only -7.4 (se 1.1; selected bottom of bench, ~600 competitive poss/season);
not-on-opening-roster fill-ins -0.76 (se .06; mostly acquisitions -- matches minutes-model fill
~-0.8, forecasts unchanged; recent seasons trend lower, -1.4..-2.2 in 2023-26: test a recency-
weighted fill). Draft DRAFT_REPL 2.5 -> 3.9. pi.REPLACEMENT_IMPACT (-2.5, trade sim / Lineup Lab
unfilled minutes) NOT changed: it is a fill-in question, needs its own test.

## Fantasy page (H2H 8-cat)
`forecast/fantasy_proj.py` -> `cache/fantasy_proj_2027.csv` (run after minutes_share): Marcel 5/4/3
per-minute rates regressed by stat (K minutes: pts 1200, reb/ast/3pm/fga/fta 600, stl/blk 2400;
FG% 1000 att, FT% 400 att), linear age term, x projected minutes; games = minutes / mpg (cap 82).
Walk-forward 2024-26 per-36 RMSE beats last-season rates on every stat (ast 1% .. ft% 38%).
Rookies without NBA stats: position-average x0.85 placeholder, flagged R. Export `build_fantasy`
-> `D.fantasy`. UI `dashboard/assets/fantasy.js`: FX engine (z on totals, volume-weighted FG%/FT%,
auction $ recomputed on the undrafted pool = live inflation, Fit $ with need weights + punts,
Mon-Sun weeks from the 2027 schedule, normal-approx category win probs; sim from the same model),
UI for setup (4-12 teams), auction/snake draft, season sim + standings + playoffs, add/drop, trades,
localStorage + JSON export. Engine unit-checked in node; full flow checked in headless Chrome.

## Live 2026-27 season (real data)
`data_ingest/fetch_espn_season.py 2027`: ESPN game summaries (cached JSON in cache/espn_games_2027/,
EXCLUDED from the public cache -- they carry odds) -> games_2027 scores, stints_2027 (starters +
explicit in/out subs, period re-seeding, synthetic period-start rows, real per-side points,
enrich_season), espn_box_2027 (per player-game). Opening night validated: stint points == final
scores, 48 min/game, all 68 players on projected-roster ids, box vs stint minutes within 0.5.
players_2027.csv is NOT touched (projected roster/minutes for every forecast consumer).
PARTIAL seasons (`BookerData.PARTIAL`: unplayed regular-season games remain): no ACTUAL_WINS,
minutes model stays live (never a target), sequential uses the injury log, preseason no actuals,
inseason cutoffs only through the last result. game_ratings: live season anchored to the pre-game filter state (no season mean); export attach_live -> D.box (match box scores) + p.live season-so-far blocks. `game_odds --live 2027` rescoring without odds
(reproduces the full run to 1e-4). Fantasy: season-to-date ESPN box folded into projections
(W_CUR 6/min, live only), real weekly scoring (finished weeks scored once from real stats; live
week = real + projected rest), injury log OUT -> 0 games this/next week, tags + so-far lines.
Daily CI cron (2am ET; 06+07 UTC with a New-York-hour gate) runs the live chain + export. Locally, after new games:
`python data_ingest/fetch_espn_season.py 2027 && python -m forecast.sequential 2027 &&
python -m forecast.game_odds && python -m forecast.inseason && python -m forecast.fantasy_proj`.
