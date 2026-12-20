# Referee report: team-changer and young top-10 features in BOOKER-PROJ

Written 2026-12-19T23:42Z by an independent referee who did not produce the result.
Plan under review: `docs/preregistrations/2026-12-19-proj-mover-top10.md` (949345c).
All referee code and outputs are in `docs/research/referee_scratch/`. Nothing was written to `cache/`, and no code was edited.

## Verdict: STANDS WITH FIXES

The frozen rule was met and every reported number reproduces. There is no end-of-season leakage and the walk-forward is intact.

The gain is very small, though, and the write-up must not say more than the evidence does:

- **Size:** about +.003 Spearman on a base of .43 to .46.
- **Significance:** the pure-RAPM interval excludes zero at 90% but not at 95%. Across the seven seasons taken as units, the pure-RAPM gain is not distinguishable from zero.
- **Selection:** the two features were picked on the same seasons they were tested on.
- **Bias removed:** about a quarter of the mover gap and a tenth of the top-10 gap.
- **The `moved` flag:** 22% of the players it marks did not change teams in the offseason.

## Re-derived headline numbers

Arm MT against the shipped forecast, 1,342 pairs, 406 players. Player-cluster bootstrap, seed 77123, 4,000 reps (`ref_main.py`).

| Arbiter | Base | MT | Difference | 90% interval | 95% interval | Share of draws at or below 0 |
|---|---|---|---|---|---|---|
| Pure RAPM, Spearman | .4574 | .4599 | +.0025 | [+.0002, +.0048] | [-.0003, +.0053] | .037 |
| Real +/-, Spearman | .4324 | .4359 | +.0034 | [+.0011, +.0058] | [+.0007, +.0062] | .007 |
| Pure RAPM, Pearson | .5064 | .5086 | +.0021 | [+.0005, +.0039] | [+.0002, +.0043] | .016 |
| Real +/-, Pearson | .4559 | .4580 | +.0021 | [+.0004, +.0039] | [.0000, +.0042] | .023 |

Seed check: twelve more seeds at 4,000 reps each.

- **Pure RAPM:** the 90% lower bound ranged from +.0001 to +.0003, always above zero. The 95% lower bound ranged from -.0003 to -.0002, always below zero.
- **Real +/-:** the 90% lower bound was +.0011 to +.0012 and the 95% lower bound +.0006 to +.0008.

So the pure-RAPM pass does not depend on the seed, but it does depend on the interval level. It passes the frozen 90% rule and would fail a 95% rule.

## Checks

### 1. Leakage: PASS, with two CONCERNS about the definition of `moved`

- **How historical rosters are built.** `minutes_share.opening_roster` uses everyone who plays in the team's first game of t+1, plus returners whose last team in t and first team in t+1 are the same. HANDOFF.md still says "first 10 team games"; the code no longer does that.
- **What `moved = 1` needs from t+1.** Only that the player appeared in his new team's first game. That is known on opening night, not before it, so it is a one-day leak.
- **Absent players.** 23 of the 1,342 test rows are absent from `load(t+1)`. All 23 are offseason movers who missed opening night, and they are coded 0. Dropping them changes nothing: pure RAPM +.0025 [+.0003, +.0049], real +/- +.0035 [+.0011, +.0059].
- **The leaky version, for comparison.** I rebuilt MT with `moved` taken from the team with most minutes in t+1 (`ref_variants.py`). It scores +.0047 [+.0004, +.0091] on pure RAPM and +.0055 [+.0011, +.0100] on real +/-, about twice the shipped gain. The shipped flag is therefore not getting its gain from end-of-season information.
- **`top10_young`.** It uses only draft year and pick from `draft_history.csv`. Nothing from the future.
- **CONCERN A: the flag marks deadline trades as moves.** "Team in season t" is the team with the most minutes in t (`build_all_stints.py`), not the team he finished with. Of the 314 flagged movers, 70 (22%) were traded during season t and opened t+1 with the same team they finished t on (`ref_deadline.py`). Their deviation from the base forecast is +0.29 rating points on pure RAPM, against -0.79 for the 244 real offseason movers. On real +/- it is -0.19 against -0.38.
- **CONCERN B: training and live use different populations.** Historically only movers who played on opening night get the flag, and 16% to 27% of rows are flagged per season. For 2027 the roster is the ESPN list as of 2026-12-14, which includes every rostered mover and in-season trades to date, and 29.1% of rows are flagged (130 of 446). A coefficient learned on the narrow group is being applied to the broad one.

### 2. Walk-forward integrity: PASS

- Each forecast season trains on rows with `season < s` and an observed next-season outcome. The training counts are identical in all four arms (646, 969, 1303, 1651, 1998, 2341, 2684, 3034).
- The target, alpha, recalibration and remap are unchanged. The features for a training row use `load(t'+1)` with t'+1 no later than s.
- My base arm equals `cache/booker_proj.csv` on all 3,381 rows, with a maximum difference of 0.0. My four arms equal the author's four arm files exactly.
- **Order of commits.** The plan (949345c) was committed at 18:33:11. The test script and the edited `booker_projection.py` were written at 18:33:39, the arms ran from 18:33:42, and both were committed in b94e9da at 18:34:49. That is consistent with the claim.
- **What the timestamps cannot show.** The whole chain, from priors to result, ran in six minutes against a shared cache, so git cannot rule out an earlier run somewhere else.
- **Small provenance gap.** `talent_changers.py` was rewritten at 18:33:11, after its output was written at 18:30:46. Re-running the committed scripts gives identical numbers but different labels for six groups. The JSON files in `cache/` were made by a slightly earlier version of the scripts.

### 3. Headline numbers: PASS (reproduced; see the table above)

The result is real under the frozen rule and marginal on pure RAPM.

### 4. Robustness: CONCERN

**Per season, MT minus base, Spearman:**

| Forecast season | Pure RAPM | Real +/- |
|---|---|---|
| 2020 | -.0036 | -.0011 |
| 2021 | +.0076 | +.0062 |
| 2022 | -.0045 | +.0008 |
| 2023 | +.0005 | +.0026 |
| 2024 | +.0041 | +.0026 |
| 2025 | +.0068 | +.0058 |
| 2026 | +.0032 | +.0049 |

- Pure RAPM improves in 5 of 7 seasons and real +/- in 6 of 7.
- The mean within-season difference is +.0020 with a standard error across seasons of .0018 on pure RAPM, and +.0031 with .0010 on real +/-. Treating seasons as the unit, pure RAPM is not distinguishable from zero.

**Other cuts** (90% intervals):

| Cut | Pure RAPM | Real +/- |
|---|---|---|
| MT, 500+ minutes (1,992 pairs) | +.0028 [+.0010, +.0046] | +.0027 [+.0009, +.0045] |
| M alone | +.0014 [-.0006, +.0034] | +.0019 [.0000, +.0039] |
| T alone | +.0009 [-.0003, +.0022] | +.0014 [+.0002, +.0028] |
| MT, movers only (314) | -.0005 [-.0056, +.0046] | +.0008 [-.0048, +.0064] |
| MT, stayers only (1,028) | +.0006 [-.0010, +.0022] | +.0011 [-.0005, +.0028] |

- The 500-minute result is stronger than the headline, and its 95% intervals exclude zero on both arbiters.
- Neither feature passes alone. The pass exists only for the pair.
- The forecast is not better within movers or within stayers. The whole gain comes from moving the two groups relative to each other.

### 5. Forking paths and the forward read: CONCERN

- **How the features were chosen.** `talent_changers.py` reads 36 groups on the same seven seasons and the same pure-RAPM yardstick used in the test. Eight of the 36 have a 90% interval that excludes zero. The two chosen were among the eight directional priors written first, as D1 and D3, but both were changed after the look: "lottery" became "top 10" once picks 11-30 came out negative, and "high-offense movers" became "all movers".
- **Earlier attempts on the same seasons.** A draft-slot arm and a young-weights arm were tested on 2026-12-15, and a mover-offense engine arm earlier today; all were no ship. A comment in `booker_projection.py` records an earlier mover term in the calibration step rejected at p = .09.
- **What that means for the label.** The ridge coefficients are out of sample fold by fold, but the choice of features is not. A nominal .037 on pure RAPM carries no correction for this. "Validated on seen seasons" is the highest label that can be given, and it needs the selection stated next to it.
- **The 2026-27 read is clean of the selection step.** `talent_changers.py` stops at outcomes for 2026, and `pure_rapm.csv` has no 2027 rows. I reproduced section 4 exactly: movers -0.73, stayers +0.28, top-10 picks +2.07 (`ref_forward.py`).
- **But it was read before the plan was frozen.** The plan quotes it. It is supporting evidence and not a test, as the plan itself says.
- **Method limits of the forward read.**
  - It covers about 25 games per team, with a ridge penalty set for a full season, so the slope on the forecast is .305 and dividing by it triples the noise.
  - The author's interval does not redraw the slope. With the slope redrawn: movers -0.73 [-1.42, -0.04], top-10 picks +2.07 [+0.51, +3.65].
  - The mover-minus-stayer gap in raw RAPM units is -0.31, 90% [-0.59, -0.02], 95% [-0.63, +0.04]. With a lighter penalty (alpha 1000 or 500) the mover interval includes zero.
  - The 2027 mover flag includes in-season trades through 2026-12-14.
- **The read that matters more.** Does MT rank 2026-27 to date better than the shipped forecast? On 265 players: .4676 against .4608, a difference of +.0068, 90% [-.0023, +.0159], with 11% of draws at or below zero. Same sign, not distinguishable at this sample size.

### 6. Does it remove the bias: CONCERN

I reproduce the result file's numbers. On pure RAPM, in rating points:

| Group | Base | MT |
|---|---|---|
| Movers | -0.55 | -0.42 |
| Stayers | +0.17 | +0.13 |
| Young top-10 picks | +1.10 | +1.00 |

- The mover-to-stayer gap goes from 0.72 to 0.55, so 24% is removed. For top-10 picks 9% is removed.
- The forecasts themselves move by -0.12 for movers, +0.04 for stayers and +0.10 for top-10 picks, averaged over the test rows. In the 2027 fold the shifts are -0.21, +0.07 and +0.32.

**Why so little.** It is not the ridge penalty: alpha is 10 on standardized features with 646 to 3,034 rows, which shrinks a coefficient by under 2%. The reasons are:

1. **The target.** 40% of it is next season's BookerFormer rating, which carries the prior rating forward and barely registers the effect. Movers' gap on that rating is -0.19, against -0.72 on the pure-RAPM yardstick.
2. **Units.** The bias is quoted as the RAPM residual divided by a slope of .44. The ridge learns a coefficient of about -0.2 in target units (final fold -0.22 for movers, +0.31 for top-10 picks).
3. **Early folds.** The first fold has the wrong sign for top-10 picks (-0.17) and zero for movers.
4. **A diluted flag.** 22% of flagged movers are deadline trades with no deficit (Concern A).

**A more direct correction the authors did not test.** Put the two indicators in the residual-calibration step (`CFEATS`). That step is fitted walk-forward on the arbiter blend, which is the yardstick the bias was measured on. A walk-forward group intercept would do the same job. I ran no such search.

### 7. Production safety: PASS, with Concern B

With both flags set, `b.build(out_path=<scratch>)` writes 446 forecasts for 2027.

- No missing values. The range is -5.97 to +10.53, against -6.05 to +10.49 in production.
- The change against production has a standard deviation of 0.16 and a maximum of 0.48. The top ten are the same names.
- 130 players have `moved = 1` and 29 have `top10_young = 1`. 37 are absent from `load(2027)`.

Five largest changes for 2027:

| Player | Production | MT | Change | Flag |
|---|---|---|---|---|
| Tre Johnson | -4.80 | -4.32 | +0.48 | top-10 |
| Egor Demin | -0.80 | -0.35 | +0.45 | top-10 |
| Ace Bailey | -4.13 | -3.68 | +0.45 | top-10 |
| Jeremiah Fears | -2.83 | -2.41 | +0.42 | top-10 |
| LeBron James | +1.81 | +1.40 | -0.41 | moved |

## Required fixes, in order

1. **Reword the result.** Report both intervals, and say that pure RAPM excludes zero at 90% only, that 5 of 7 seasons improve on pure RAPM, and that neither feature passes alone. The label is "validated on seen seasons", with a sentence that the features were picked from 36 groups on those same seasons.
2. **Fix the forward-test date.** 2026-27 has already been read at 25 games, so the first fully clean forward test is the forecast for 2027-28. The rest of 2026-27 is a partly seen check.
3. **Do not claim the bias is corrected.** Say that 24% of the mover gap and 9% of the top-10 gap are removed, and give the reason (the target).
4. **Document what `moved` means.** State that it uses the team with most minutes in t against the opening-night roster, that 70 of 314 flagged movers are deadline trades, and that 23 offseason movers who missed opening night are coded 0. Correct the "first 10 team games" line in HANDOFF.md.
5. **Resolve or record the training and live mismatch** (29% flagged for 2027 against 16% to 27% in training) before the flag is turned on by default.
6. **Freeze any follow-up before running it.** A cleaner flag (last team of t; all rostered movers) or the calibration-step correction can only be judged forward, or with a new frozen plan, since these seasons are now spent.
7. **Regenerate the talent-changer JSON files** from the committed scripts so the labels match. The numbers already do.
8. **Describe the 2026-27 read as supporting only.** Add the MT against base comparison: +.0068 [-.0023, +.0159].

## What can honestly be claimed

Adding a team-changer flag and a young top-10-pick flag to the forecast makes it rank next season very slightly better on the seven seasons already seen: about +.003 rank correlation on both yardsticks. On real plus-minus that gain is clear. On pure RAPM it clears the 90% bar set in advance by a hair, does not clear 95%, and does not hold when the seven seasons are treated as the unit.

No future information is used, and the result reproduces exactly. The flags were chosen after looking at these same seasons, so this is a check on seen data and not a forward test. They remove about a quarter of the known shortfall for team-changers and a tenth of the known excess for young top-10 picks. The early 2026-27 data points the same way but cannot yet tell the two forecasts apart.

Shipping is low risk: no 2027 forecast moves by more than half a point. It is also low value until the forecast for 2027-28 can be scored.
