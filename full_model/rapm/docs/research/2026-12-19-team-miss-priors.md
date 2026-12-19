# Why teams miss the preseason forecast: hypotheses and priors (written before the tests)

2026-12-19. Reece: "keep looking ... be a good Bayesian." Committed before `team_miss_explore.py` exists.
Known so far (`roster_residuals.py`): wins miss = performance 65% / availability 25% / luck 10%; 18
roster-composition features, none survives. So the search moves from "what kind of roster" to "what
information is missing", where the performance part is the target.

A prior here = my probability that the factor gives a walk-forward net-RMSE gain whose 90% interval
excludes zero on 2021-2026 (the bar for shipping, "validated on seen seasons"). Baseline RMSE 4.01.

| # | hypothesis | mechanism | prior | test (data in hand unless noted) |
|---|---|---|---|---|
| H1 | Teams carry a persistent effect the player ratings do not hold (coaching, system, development) | last year's PERFORMANCE residual (availability and luck removed) predicts this year's, more when the coach stays | 30% | prev_perf in the walk-forward map; split by same / new coach (coach data being collected) |
| H2 | Expected development is left out | the engine ages ratings but BOOKER-PROJ knows more (form, skills, age); team sum of share x (PROJ - rating) | 25% | `dev` feature, forecasts 2021+; PROJ failed as a REPLACEMENT before, never tested as an added delta |
| H3 | Rookies are priced at one default | lottery picks are better than the unrated default, late picks worse | 25% | share-weighted draft-slot expectation minus the default, walk-forward |
| H4 | Defense is partly a team property | a defender's rating transfers less across teams than an offensive rating; retained defense is under-credited, imported defense over-credited | 30% | player level: slope of next-season D-RAPM on defense for stayers vs movers (and the same for offense); team level: retained vs imported defensive value |
| H5 | Unreliable ratings are over-trusted | value held by low-minute / wide-interval players regresses more than the single team-level shrink allows | 20% | share of positive value from players under 1,000 prior minutes; rating-sd-weighted value |
| H6 | The betting market knows what we lack | Vegas win totals beat us and the gap has structure | 85% that the market is more accurate; 50% that the gap is explained by H1-H5 | market vs BOOKER RMSE; regress (market - BOOKER) on the H1-H5 features (win totals being collected; diagnostic only, never an input: odds stay out of the public cache) |
| H7 | Availability is predictable beyond the minutes model | age / injury history | 10% | availability part on age and prior games missed |

Rules for this round:
- Every test is reported, including nulls. A feature ships only if its walk-forward gain has a 90%
  interval below zero AND the mechanism test at the player level (where there is one) agrees in sign.
- Posterior after each test is stated in words with the likelihood I assign, not just a p-value.
- An independent referee (a separate agent) re-derives any result that would change the model before
  it is merged.
