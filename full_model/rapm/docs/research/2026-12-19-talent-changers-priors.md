# Who deviates from expectation, and where we fail to see a change coming: priors (written first)

2026-12-19. Reece: "research where we fail to find talent changers, what types of players/teams deviate
more from expectation." Committed before `talent_changers.py` exists.

## What is being measured
Expectation = BOOKER-PROJ, the next-season forecast made after season t (forecasts for 2020-2026).
Deviation r1 = what the player did in t+1 minus the calibrated forecast, on two independent yardsticks:
next-season pure RAPM (lineups) and next-season box plus-minus (box score). A deviation has three parts:
a real change that lasts, a real one-season change, and measurement noise. To separate them:
- **real, lasting change** in a group = covariance of the t+1 deviation with the t+2 deviation (noise is
  independent across seasons), reported as an SD in rating points and as a share of the deviation;
- **agreement of the two yardsticks** in the same season (their noise is independent);
- **direction**: the mean deviation, required to have the same sign on both yardsticks.
Survivor caveat: a player must play 500+ minutes in t+1 (and t+2 for the lasting part).

## Priors (probability the pattern shows at the stated size)
Spread: where deviations are larger
- S1 players 23 and under have a larger REAL change SD than players 27-31 (ratio >= 1.5): 80%.
- S2 low-minute players (500-999) deviate more in total but less of it is real than for 2,000+: 85%.
- S3 team-changers have a larger real change SD than stayers (ratio >= 1.25): 50%.
- S4 players coming off a lost or shortened season (minutes down 40%+) have a larger real change SD: 50%.
- S5 high-usage creators have a larger real change SD than low-usage players: 25%.
- S6 our stated rating sd does not rank the size of the deviation (rank correlation < .10): 65%.
Direction: where the forecast is wrong on average (|mean| >= 0.3 rating points, same sign on both yardsticks)
- D1 lottery picks in seasons 2-4 beat the forecast: 55%.
- D2 players 33+ fall short: 45%.
- D3 high-offense team-changers fall short: 45%.
- D4 players coming off a shortened season beat the forecast (the rating under-credits them): 35%.
- D5 last year's big risers fall short (the forecast chases the rise): 30%; big fallers beat it: 30%.
- D6 bigs vs guards differ by 0.3+: 15%.
- D7 players from bottom-5 teams fall short ("good stats, bad team"): 20%.
- D8 players whose minutes rose 40%+ last year beat the forecast again: 20%.
Predictability
- P1 a walk-forward model of the deviation on features the forecast does not use ranks the realized
  deviation at rho >= .08: 25%.
Forward check: every pattern that survives is re-read on 2026-27 to date (live rating minus the 2027
forecast), which this analysis has not touched.
