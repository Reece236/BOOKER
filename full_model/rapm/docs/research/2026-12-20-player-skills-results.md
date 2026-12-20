# Player skills atlas: results

2026-12-20. Priors first: `2026-12-20-skills-and-styles-priors.md` (P1-P7). Code: `skills_atlas.py`.
Data: `docs/research/skills_atlas.json`; the interactive article is `dashboard/research/index.html`.
3,275 player-seasons by 815 players with 2,000+ on-court possessions (about 970 minutes), 2015-2026;
18 skills from game logs and shot charts; every value centered within season; 90% intervals with
players resampled. Description only: no forecast changes.

## Findings
1. **What a player is asked to do shows in days; how well he shoots takes a season or more.** Minutes
   until half of the spread between players is real: 3-point attempt rate 15, usage 26, assists 34,
   rebounds about 50, scoring volume 60, blocks 78, free-throw rate 140, fouls 156, turnover rate 290,
   steals 302, free-throw accuracy 334, scoring efficiency 626 [551, 722], 3-point accuracy 2,155
   [1,790, 2,664] (about 347 attempts).
2. **Year to year:** offensive rebounds .94, 3-point attempt rate .93, defensive rebounds .92, rim rate
   .92, assists .91, blocks .90, usage .87; turnover rate .79, free-throw accuracy .79, steals .77;
   rim finishing .67, scoring efficiency .63, shot-making .63; 3-point accuracy .43.
3. **Each skill has its own age curve.** Highest at: blocks 19, rim rate 20, offensive rebounds 21,
   steals 24, rim finishing 25, scoring, usage, efficiency and free-throw accuracy 26, assists,
   free-throw rate, self-created shots and shot-making 28, 3-point accuracy 29; 3-point attempt rate
   rises at every age. From 19 to 25 scoring volume rises 1.10 SD and shot-making 1.02; from 27 to 33
   scoring volume falls 0.77. Survivors only, so late declines are understated.
4. **A change of team costs role, not skill.** Carry-over (slope of next season on this one), movers vs
   stayers: usage .78 vs .91 (difference -.13 [-.19, -.07]), scoring volume .78 vs .90, free-throw rate
   .78 vs .88, defensive rebounds .88 vs .96, assists .87 vs .94. No difference for 3-point rate,
   shot-making, scoring efficiency, blocks, steals, offensive rebounds, free-throw accuracy, self-created
   share. Movers' usage also falls on average (-.12 SD) and swings 1.3x as much. Rim finishing falls
   0.15 SD [-.27, -.03] for movers. 307 movers, 1,292 stayers, 2018-2026.
5. **When a number jumps, how much is kept** (weight on last season with the season before fixed):
   3-point attempt rate .82, usage .79, scoring volume .78, self-created share .77, assists .70;
   free-throw accuracy .47, scoring efficiency .45, shot-making .44; 3-point accuracy .32 (and the
   season before still counts .27). The newer season gets more weight for players 24 and under than for
   28 and over in 16 of 18 skills; the interval excludes zero in 4 (scoring volume +.20, usage +.14,
   free-throw accuracy +.23, assists +.19).
6. **Worth, per SD with the other 17 fixed** (pure RAPM, same season): assists +0.67 [+0.56, +0.78],
   scoring volume +0.67, 3-point attempt rate +0.51, steals +0.45, scoring efficiency +0.38, turnover
   rate -0.33, usage -0.51 [-0.63, -0.37] (alone: +0.45). On defense: usage -0.41 [-0.52, -0.29], blocks
   +0.33, defensive rebounds +0.30, steals +0.26. One season of 3-point accuracy: +0.02 [-0.03, +0.07].

## Priors scored
P1 mostly holds (scoring efficiency needs 626 minutes, not 1,000+). P2 holds except turnover rate (.79,
I expected under .65). P3 partly: free-throw rate peaks at 28, not by 24; free-throw accuracy is flat
after 26. P4 mostly: self-created share carries the same; defensive rebounds do not. P5 partly. P6
holds. P7 holds in direction (16 of 18; 4 clear).

## Limits
Association within seasons already played; nothing tested forward. No tracking data. Qualifying
seasons only (survivor bias in aging and carry-over). "Worth" is not the effect of changing a skill.
The high-usage defensive cost is the most interesting lead for a later frozen test.
