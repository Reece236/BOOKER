# Pre-registration: inputs of the playoff rotation (top-7) adjustment in the live title odds

Frozen 2026-12-17, committed before `playoff_top7_test.py` is written or run. Reece: "The Nuggets' high
champ prob makes no sense."

## What was found (read before freezing; no series outcome was scored)
Live odds 2026-12-14: DEN 13-10, net now +4.0, projected 47.9 wins, title 9.2% (4th; LAL at 18-6 is
8.7%). The title sim plays the bracket on `net_po = net_now + 0.4 x top7 gap`. DEN's gap is +10.6, the
largest in the league (+4.25 to its playoff net; HOU +1.4, SAS +1.35). Two properties of
`preseason.top7_adjust` drive it:
1. **Stale inputs.** It always uses the PRIOR ratings (row season-1) and the PRESEASON projected shares,
   also in the live in-season odds. Jokic enters at 13.95 (prior) and a 0.58 projected share; the
   in-season filter now has him at 10.9 and a 0.70 share.
2. **Uncapped rescale.** The top 7's shares are scaled to fill five slots (x1.7 on average), which puts
   every team's lead player at 0.95-0.99 of the minutes (29 of 30 teams above 0.80). The 0.4 blend damps
   it, but the size of the boost grows with one player's rating x the minutes he was NOT projected for.

## Variants (all with PLAYOFF_TOP7_W = 0.4, SERIES_SD, SERIES_HCA as shipped)
- V0 none (gap = 0).
- V1 current: prior ratings, projected shares, proportional rescale.
- V2 prior ratings, projected shares, rescale with each share capped at 0.80 (38.4 minutes; the excess is
  re-spread over the uncapped players).
- V3 live: the in-season filter's ratings (o + d) and expected shares as of the team's last
  regular-season game, top 7 by share, proportional rescale.
- **V4 live + cap 0.80.**

## Test
Completed best-of-7 playoff series 2018-2026 (pairs of teams in `games_{s}.csv` Playoffs where one side
reaches 4 wins). Base net = the season's real regular-season net rating (`BookerData.TEAMS.ACTUAL_NET`),
the end state of `net_now`. Higher seed = more regular-season wins (tie: net). P(higher seed wins) =
closed-form best-of-7 (`preseason._series_p`) with the per-game probability integrated over the series
shock N(0, SERIES_SD). Metric: series log loss. Paired bootstrap over series, 2,000 reps, seed 20261217,
90% intervals. Sensitivity (reported only): W in {0.2, 0.4, 0.6}; caps 0.75 / 0.85; base = preseason
`pred_net`.

## Decision (stated before the run)
A live forecast should use live inputs unless the evidence says otherwise, and no player can play 47 of
48 minutes. So:
- The LIVE odds (`forecast/live_odds.py`, and the site bracket's `net_po`) switch to **V4** unless V4's
  series log loss is worse than V1's with a 90% interval of (V4 - V1) lying entirely above 0. If the
  interval spans 0 the switch is made on principle and worded "not distinguishable at this sample size".
- If V4 is vetoed, V3 and V2 are judged the same way against V1, in that order; if all are vetoed
  nothing changes and the finding is reported.
- The PRESEASON engine (`forecast/preseason.py`) has no live inputs; it switches to V2 only if V2's log
  loss is not higher than V1's (point). Otherwise unchanged.
- W, SERIES_SD and SERIES_HCA are not retuned here.

---

### 2026-12-17 — Result

`playoff_top7_test.py` (cache/playoff_top7_test.json): 135 series 2018-2026, higher seed won 68.9%.
Series log loss, base = real regular-season net, W 0.4:

| variant | log loss | minus V1 (current) [90%] |
|---|---|---|
| V0 no rotation gap | .5943 | -.0005 [-.015, +.013] |
| V1 current (prior ratings, projected shares) | .5948 | |
| V2 prior + cap .80 | .5995 | +.0047 [-.001, +.011] |
| V3 live | .5907 | -.0040 [-.022, +.015] |
| V4 live + cap .80 | .5963 | +.0015 [-.018, +.022] |

Every difference is not distinguishable at this sample size. By the frozen rule: V4 is not vetoed, so
the LIVE odds switch to V4 on principle; the preseason engine is unchanged (V2's log loss is higher
than V1's). Sensitivity: caps .75 / .85 on live .5960 / .5964; with the preseason net as the base,
live inputs .616-.617 vs current .632 vs none .619.

Two things the test showed that the rule did not ask about (reported, not acted on):
- The cap is slightly worse than no cap for both input sets (V2 > V1, V4 > V3; V3 has the best
  point). The frozen rule ships the cap; a later test may drop it.
- The rotation gap itself does not show a gain here (V1 vs V0 -.0005). HANDOFF's ".601 -> .553" was
  measured on the old version that ranked players by the minutes they actually played; it is not
  reproduced by the shipped prior-based version. Whether to keep PLAYOFF_TOP7_W = 0.4 needs its own
  frozen test.

Effect on the live odds at the 2026-12-14 cutoff (same seed; `cache/playoff_top7_before_after.csv`):
DEN title 9.2% -> 4.2% (playoff net 8.27 -> 5.34); OKC 6.1% -> 2.7%; SAS 9.8% -> 16.6%; HOU 10.0% ->
14.0%; BOS 20.3% -> 20.2%; LAL 8.6% -> 9.0%. For players out for the season the live gap already
drops the minutes the filter no longer expects, so `po_delta` adds only the remaining part
(`live_odds.simulate_from`).
