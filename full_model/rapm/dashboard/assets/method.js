/* BOOKER Method page: what the model is, how the pipeline fits together, how it is validated.
 * Fills #method-body. Reads live numbers from window.BOOKER (metrics, baselines, diagnostics,
 * gameMetrics, generatedAt / generated) and falls back to text when a field is missing.
 *   window.renderMethodPage(D)   -> renders the page
 *   window.BOOKER_ACRONYM        -> "Bayesian Optimized On-court Kalman-Estimated Rating"
 */
(function () {
  "use strict";

  const ACRONYM = "Bayesian Optimized On-court Kalman-Estimated Rating";
  window.BOOKER_ACRONYM = ACRONYM;

  const num = (v) => typeof v === "number" && isFinite(v);
  const f = (v, d, alt) => (num(v) ? (+v).toFixed(d) : alt);
  const dec = (v, d, alt) => (num(v) ? (+v).toFixed(d).replace(/^0\./, ".").replace(/^-0\./, "-.") : alt);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const LETTERS = [
    ["B", "Bayesian", "Every player's offense and defense is a Bayesian estimate (BookerFormer) that starts from a box-score prior and comes with a credible interval.", "stage-ratings"],
    ["O", "Optimized", "Every tuning knob was set walk-forward: chosen only on seasons before the one being predicted, and kept only if it beat what it replaced.", "stage-valid"],
    ["O", "On-court", "The raw material is who was actually on the floor: about 33,000 ten-man lineup stints a season, with real points for each side.", "stage-stints"],
    ["K", "Kalman", "During the season a Kalman filter updates every rating after each game date, starting from the BOOKER-PROJ forecast.", "stage-kalman"],
    ["E", "Estimated", "Everything is an estimate with error bars. Uncertainty widens for low-minute players and carries through to team win ranges.", "stage-proj"],
    ["R", "Rating", "The output is a points-per-100 rating that rolls up into the BOOKER score, wins above average, team forecasts and game odds.", "stage-score"],
  ];

  function pooled(arr) {
    return (arr || []).find((m) => m && m.label === "Pooled") || null;
  }

  function fmtBuilt(D) {
    const raw = D.generatedAt || D.generated;
    if (!raw) return "unknown";
    const d = new Date(raw);
    if (isNaN(d)) return esc(raw);
    if (D.generatedAt) return d.toISOString().replace("T", " ").replace(/\.\d+Z$/, "Z").replace(/Z$/, " UTC");
    return esc(raw);
  }

  window.renderMethodPage = function (D) {
    D = D || window.BOOKER || {};
    const host = document.getElementById("method-body");
    if (!host) return;

    const pm = pooled(D.metrics);
    const winsRmse = pm ? pm.winsRmse : null;
    const base41 = D.baselines ? D.baselines.predict41 : null;
    const bt = (D.diagnostics && D.diagnostics.backtest && D.diagnostics.backtest.rows) || [];
    const ridge = bt.find((r) => /ridge/i.test(r.model)) || {};
    const bfAdd = bt.find((r) => /additive/i.test(r.model)) || {};
    const gm = pooled(D.gameMetrics);

    const acro = LETTERS.map(([L, word, line, target]) =>
      `<li><a href="#${target}" class="mx-acro-row"><span class="mx-letter">${L}</span>` +
      `<span class="mx-word">${word}</span><span class="mx-line">${line}</span></a></li>`).join("");

    const STAGES = [
      ["stage-stints", "Lineup stints", "Every stretch of play with the same ten players, with real points scored by each side."],
      ["stage-ratings", "BookerFormer ratings", "Offense and defense per 100 possessions for every player, with credible intervals."],
      ["stage-score", "BOOKER score and WAA", "Total impact per 100, turned into wins above an average player given his minutes."],
      ["stage-proj", "BOOKER-PROJ", "Next-season forecast: skills, recent form, aging and projected minutes."],
      ["stage-kalman", "In-season Kalman filter", "Starts from PROJ and updates after each game date as real games come in."],
      ["stage-products", "Team sims, odds, props", "Roster roll-ups into win totals, playoff and title odds, game win probability, props and fantasy."],
    ];
    const pipe = STAGES.map(([id, t, d], i) =>
      `<li><a href="#${id}"><span class="mx-n">${i + 1}</span><span class="mx-st"><b>${t}</b><span>${d}</span></span></a></li>`).join("");

    host.innerHTML = `
<div class="mx">
  <header class="mx-hero">
    <div class="mx-kicker">Method</div>
    <h2>How BOOKER works</h2>
    <p class="mx-big">BOOKER = <b>${ACRONYM}</b></p>
    <p>BOOKER rates NBA players by what actually happens on the scoreboard while they are on the
    floor, after accounting for the other nine players around them. It doesn't care who took the shots.
    It asks how much better or worse his lineups did than his teammates and opponents would
    predict, keeps an honest error bar on that answer, and updates it game by game. Those player
    ratings then drive everything else on the site: wins above average, next-season projections, team
    win forecasts, game odds, props and fantasy.</p>
    <ol class="mx-acro">${acro}</ol>
  </header>

  <h3>The pipeline</h3>
  <ol class="mx-pipe">${pipe}</ol>

  <h3 id="stage-stints">1 · Lineup stints</h3>
  <p>From public play-by-play (2015 onward, with the current season pulled live) we rebuild the exact
  ten players on the court for every stint, the points each side scored and how many possessions it lasted.
  Substitutions are walked forward so no stretch of clock goes uncredited. Regular-season and playoff stints are kept apart.</p>

  <h3 id="stage-ratings">2 · BookerFormer ratings</h3>
  <p>Each stint is treated as five offensive players against five defensive players, and the model asks
  how many points per 100 possessions the offense should score. Every player gets an <b>offensive</b>
  and a <b>defensive</b> rating, each a Bayesian estimate with a mean and a spread. The prior is centered
  on his box-score profile, so a 200-minute rookie isn't rated off a few lucky lineups. As the minutes
  pile up, the lineup evidence takes over and the credible interval narrows.</p>
  <details class="mx-d"><summary>More detail: why additive, and the uncertainty</summary>
    <ul>
      <li>Ratings for a season use a three-season window, with older seasons weighted down.</li>
      <li>The additive Bayesian model beats classic ridge RAPM out of sample
      (team wins R&sup2; <b>${dec(bfAdd.winsR2, 2, ".61")}</b> vs <b>${dec(ridge.winsR2, 2, ".55")}</b>),
      and its 90% intervals cover about <b>${num(bfAdd.cov90) ? Math.round(bfAdd.cov90 * 100) : 89}%</b> of outcomes.</li>
      <li>A transformer "synergy" layer exists but is switched off. At NBA data scale its extra capacity
      did not predict better out of sample.</li>
      <li>Uncertainty is per player. It is wider for low-minute players and for very young and very old
      players, and narrower for high-minute anchors. Player spread correlates about &minus;0.8 with minutes.</li>
    </ul>
  </details>

  <h3 id="stage-score">3 · BOOKER score and WAA</h3>
  <p>The <b>BOOKER score</b> is offense plus defense, in points per 100 possessions above an average player.
  <b>WAA</b> (wins above average) converts that into wins using his minutes: a +4 player in 2,500 minutes is
  worth far more than a +4 player in 600. Adding up a roster gives a team's expected net rating, and a
  team of league-average players lands at about 41 wins.</p>

  <h3 id="stage-proj">4 · BOOKER-PROJ, the next-season forecast</h3>
  <p>PROJ predicts next season's impact from this season's rating, last season's (two-year memory),
  difficulty-adjusted skills, second-half form, age and projected minutes. Projected minutes come from a
  separate model that knows about injuries and roster changes. A small walk-forward recalibration adds the
  signals that proved to lead future value: steals, on/off reality, form, age, and a correction for lob-finishing bigs.</p>
  <details class="mx-d"><summary>More detail: aging and minutes</summary>
    <ul>
      <li>Aging is fit on prior seasons only: young players get a lift, and the curve turns down in the late twenties and early thirties.</li>
      <li>Minutes use a model trained on three-year history, quality and age, blended with an injury-recovery
      rule. Players coming off a lost season average only about 55&ndash;60% of their old workload the next year.</li>
      <li>Rookies and players with no rating get a replacement-level prior with a wide spread.</li>
    </ul>
  </details>

  <h3 id="stage-kalman">5 · In-season Kalman filter</h3>
  <p>On opening night every player starts from his prior: last season's rating, aged a year and pulled halfway
  toward his BOOKER-PROJ forecast. After each game date a Kalman filter reads every stint played that day and
  moves each rating by an amount that depends on how sure it already was and how many possessions he played.
  Uncertain players move fast and established stars move slowly. Ratings also drift a little between games so the
  filter keeps learning all season. This is the <b>BOOKER now</b> number you see during the season.</p>

  <h3 id="stage-products">6 · Teams, games, props and fantasy</h3>
  <ul>
    <li><b>Win forecast:</b> projected rosters and projected minutes roll up into a team net rating, which is shrunk
    slightly at the extremes and then run through thousands of full-schedule simulations to get win ranges plus
    playoff and title odds. In-season, banked wins are added to the simulated rest of the schedule.</li>
    <li><b>Game odds:</b> home win probability from pre-tip player ratings and expected availability, recent form,
    rest and back-to-backs. It never uses minutes from the game being predicted.</li>
    <li><b>Props and fantasy:</b> per-possession stat rates (Marcel-style, regressed to the mean) times projected
    possessions and pace, with game-to-game variance built in.</li>
  </ul>

  <h3>Game ratings (0&ndash;10)</h3>
  <div class="mx-callout">
    <p><b>Game ratings are lineup-impact ratings, not box-score ratings.</b> A rating measures what his lineups did
    that game beyond what the other nine players on the floor predicted. That one-game number is then shrunk toward his
    pre-game rating by possessions: a short night barely moves it, a full night moves it more.</p>
    <p>So a 43-point game can rate as average if his team didn't outscore expectations while he was on the floor,
    and a quiet 8-point night can rate highly if every lineup he played in won its minutes.</p>
    <p class="mx-tip">Want to see why? Open a player page and <b>hover or tap any game</b> on the match tiles to get the
    per-game breakdown.</p>
  </div>
  <details class="mx-d"><summary>How the 0&ndash;10 scale maps</summary>
    <p>The per-game impact (points per 100) maps onto the scale with a smooth S-curve centered near 6.6 for an
    average night. It stretches near the middle and compresses at the extremes, so one freak game can't hit 15. Roughly:
    <span class="mx-chip mx-r">&lt;6 rough</span> <span class="mx-chip mx-o">6&ndash;7 below par</span>
    <span class="mx-chip mx-g">7&ndash;8 good</span> <span class="mx-chip mx-bg">8&ndash;9 very good</span>
    <span class="mx-chip mx-b">9+ dominant</span>.</p>
  </details>

  <h3>Expected vs actual, and Explore</h3>
  <p>For every player-season the site keeps what the models projected <em>before</em> the season (points and other box
  stats, minutes, BOOKER, WAA), built only from earlier data, next to what actually happened. That gap is the
  "vs xPTS" style column and the actual-vs-expected charts. It shows who outran their projection and who fell short.</p>
  <details class="mx-d"><summary>What you can do on the Explore tab</summary>
    <ul>
      <li><b>Search:</b> filter player-seasons on any metric, including the season before or after
      (e.g. "rose 2+ points from last season").</li>
      <li><b>Chart builder:</b> plot any metric against any other, including actual vs expected.</li>
      <li><b>Progression / regression candidates:</b> players whose underlying numbers point in a different direction than their results.</li>
      <li><b>Props:</b> upcoming player prop projections with their backtest.</li>
      <li>Every search and chart lives in the URL, so you can share exactly what you're looking at.</li>
    </ul>
  </details>

  <h3 id="stage-valid">How it's validated</h3>
  <p>Every number is <b>walk-forward</b>: a forecast for a season uses only data from before it, and every tuning
  choice is made on earlier seasons and then confirmed on later ones it never saw. A change ships only if it
  beats what it replaces on held-out data.</p>
  <div class="mx-board">
    <div class="mx-card"><div class="k">Midseason player ranking vs DARKO</div>
      <div class="v">.432 <small>vs</small> .449</div>
      <div class="s">rank correlation with next-period pure impact. DARKO is slightly ahead, but the confidence interval spans zero.</div></div>
    <div class="mx-card"><div class="k">Opening-night ranking vs DARKO</div>
      <div class="v">.450 <small>vs</small> .451</div>
      <div class="s">parity before a game is played</div></div>
    <div class="mx-card"><div class="k">Preseason team wins error</div>
      <div class="v">${f(winsRmse, 1, "8.9")} <small>RMSE</small></div>
      <div class="s">pooled out of sample, vs ${f(base41, 1, "12.0")} for "everyone wins 41"</div></div>
    ${gm && num(gm.modelLogloss) && num(gm.marketLogloss) ? `<div class="mx-card"><div class="k">Game win probability</div>
      <div class="v">${dec(gm.modelLogloss, 3)} <small>vs market</small> ${dec(gm.marketLogloss, 3)}</div>
      <div class="s">log-loss over ${(gm.games || 0).toLocaleString()} games (lower is better). The gap to the closing line is mostly late injury news.</div></div>` : ""}
  </div>
  <p>Where BOOKER is strongest is <b>players who change teams</b>. Because it isolates a player from his old
  supporting cast, its forecasts for movers beat DARKO's, which is the case that matters for trades and free agency.</p>
  <details class="mx-d"><summary>Things we tested that didn't work</summary>
    <p>Most ideas fail, and we keep a list so they aren't quietly re-tried. A few that were tested properly and
    <em>not</em> shipped:</p>
    <ul>
      <li>A transformer lineup-synergy layer (more capacity, worse out of sample).</li>
      <li>Giving role players credit for "theoretical" upside in a bigger role. Misused players didn't cash it in later.</li>
      <li>Weighting clutch or high-leverage possessions more heavily.</li>
      <li>Predicting who rises or falls in the playoffs from playing style. Nothing beat noise across 893 player-postseasons.</li>
      <li>Style-matchup features for game odds. The apparent gain was leakage.</li>
      <li>A draft-slot prior for rookies. Better game odds, but worse player rankings, so it stays off.</li>
    </ul>
    <p>The rule: if it doesn't beat the current model on seasons it never saw, it doesn't go on the site.</p>
  </details>

  <h3>Glossary</h3>
  <dl class="mx-gloss">
    <dt>BOOKER</dt><dd>Total impact (offense + defense) in points per 100 possessions vs an average player. 0 = average; around +4 or better is roughly top-10 in the league.</dd>
    <dt>WAA</dt><dd>Wins above average: BOOKER scaled by the minutes he actually played.</dd>
    <dt>WAA@32</dt><dd>WAA if he played 32 minutes a game for 82 games, with low-minute seasons shrunk toward the prior. Compares players regardless of role or injuries.</dd>
    <dt>Real +/-</dt><dd>His team's actual net rating per 100 with him on the floor. Descriptive only, because it includes his teammates. Use BOOKER for isolated value.</dd>
    <dt>BOOKER now / &Delta; vs prior</dt><dd>During the season: the preseason prior plus what the Kalman filter has learned from real games. &Delta; vs prior is how far games have moved him.</dd>
    <dt>xPTS</dt><dd>Points per game the projection expected before the season. "vs xPTS" is actual minus expected.</dd>
    <dt>Grade</dt><dd>A letter and 0&ndash;100 grade from his skill profile, sticky, age-curved and independent of team context, weighted toward shot quality and selection.</dd>
    <dt>True Value / Surplus</dt><dd>True Value is a skill-based fair salary (AAV, 2026 dollars) predicted from BOOKER with the market's age penalty removed. Surplus = True Value minus his actual contract.</dd>
    <dt>Credible interval</dt><dd>The range the rating most plausibly lies in given the data: a 95% interval should contain the true value 95% of the time. Fewer minutes means a wider interval.</dd>
  </dl>

  <p class="mx-src">Data: NBA Stats API &amp; shufinskiy/nba_data play-by-play; Basketball-Reference box priors;
  historical closing moneylines (Sportsbook Review archive).<br>Data last built: <b>${fmtBuilt(D)}</b></p>
</div>`;
  };
})();
