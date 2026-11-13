# Pre-registration: opponent-adjusted team shot ratings (no personnel split)

Frozen 2026-11-12, before any of these models is fit. Follows the failed scheme test
(2026-11-12-team-scheme.md): rate teams as a whole, and test whether the rating measures team
quality or only describes it.

## Ratings (team-game rows, weighted ridge, lambda by 5-fold game-grouped CV on the fit games)
- **Shot rating (SR):** y = expected points per possession (player-specific walk-forward xFG x value
  over FGAs + FTA x prior-season league FT%; turnovers 0), weight = possessions.
  y = mu + home + off_team + def_team. Offense = off_team, defense = def_team (lower is better).
  Net SR = off - def (per 100 possessions). Offensive rebounds are inside SR already (extra shots).
- **Rebound rating (RB):** y = (OREB - expected OREB) / misses, same design. Descriptive only.
- **Comparator, adjusted net rating (NR):** same design with y = actual points per possession.
- Data: team-game sums of the 2025-26 segments from `forecast.team_scheme` (98.4% clean 5-on-5
  events; the rest dropped, same for every rating).

## Test (2025-26)
Fit SR and NR on games before the median date. For each later game predict the home margin per
100 possessions as  home_term + rating_home - rating_away  (no refitting on the test half).
Metric: squared error vs the actual margin per 100 possessions, paired SR - NR, 95% game-bootstrap
CI (2000 reps). Also reported: the 50/50 average of SR and NR, and win/loss accuracy.

## Decision
- SR CI upper < 0 (SR predicts later results better than actual net rating): SR is shown as a
  team-quality measure.
- Otherwise SR and RB ship as descriptive stats only ("who generated / allowed the better shots"),
  not as a measure of who is better. Per-game scores in box scores are descriptive either way.

---
