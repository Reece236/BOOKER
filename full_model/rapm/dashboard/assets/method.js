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
    ["B", "Bayesian", "stage-ratings"], ["O", "Optimized", "stage-valid"], ["O", "On-court", "stage-stints"],
    ["K", "Kalman", "stage-kalman"], ["E", "Estimated", "stage-proj"], ["R", "Rating", "stage-score"],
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

    const acro = LETTERS.map(([L, word, target]) =>
      `<li><a href="#${target}" class="mx-acro-row"><span class="mx-letter">${L}</span><span class="mx-word">${word.slice(1)}</span></a></li>`).join("");

    const STAGES = [
      ["stage-stints", "Lineup stints"], ["stage-ratings", "Player ratings"], ["stage-score", "BOOKER &amp; WAA"],
      ["stage-proj", "Next-season forecast"], ["stage-kalman", "Game-by-game updates"], ["stage-products", "Teams, odds, props"],
    ];
    const pipe = STAGES.map(([id, t], i) =>
      `<li><a href="#${id}"><span class="mx-n">${i + 1}</span><span class="mx-st"><b>${t}</b></span></a></li>`).join("");

    host.innerHTML = `
<div class="mx">
  <header class="mx-hero">
    <h2>How BOOKER works</h2>
    <p class="mx-big">Points per 100 possessions a player adds, net of the other nine on the floor.</p>
    <ol class="mx-acro">${acro}</ol>
  </header>

  <ol class="mx-pipe">${pipe}</ol>

  <h3 id="stage-stints">1 · Lineup stints</h3>
  <p>Every stretch with the same ten players since 2015, with points for each side. About 33,000 a season.</p>

  <h3 id="stage-ratings">2 · Player ratings</h3>
  <p>Bayesian offense and defense ratings for every player. Each starts from a box-score prior, and the interval narrows with minutes.</p>
  <div class="mx-board">
    <div class="mx-card"><div class="k">Team wins R&sup2;, out of sample</div>
      <div class="v">${dec(bfAdd.winsR2, 2, ".61")} <small>vs ridge RAPM</small> ${dec(ridge.winsR2, 2, ".55")}</div></div>
    <div class="mx-card"><div class="k">90% interval coverage</div>
      <div class="v">${num(bfAdd.cov90) ? Math.round(bfAdd.cov90 * 100) : 89}%</div></div>
  </div>

  <h3 id="stage-score">3 · BOOKER &amp; WAA</h3>
  <p><b>BOOKER</b> = offense + defense, per 100 vs average. <b>WAA</b> = BOOKER &times; minutes, in wins.</p>

  <h3 id="stage-proj">4 · Next-season forecast</h3>
  <p>Current and prior rating, skills, form, age and projected minutes.</p>

  <h3 id="stage-kalman">5 · Game-by-game updates</h3>
  <p>A Kalman filter starts from the forecast and updates every player after each game date. Uncertain players move fast.</p>

  <h3 id="stage-products">6 · Teams, odds, props</h3>
  <p>Ratings &times; projected minutes &rarr; team net &rarr; 4,000 season simulations. The same ratings price games and props.</p>

  <h3>Game ratings (0&ndash;10)</h3>
  <p>What his lineups did beyond what the other nine predicted. Not the box score.
    <span class="mx-chip mx-r">&lt;6</span><span class="mx-chip mx-o">6&ndash;7</span><span class="mx-chip mx-g">7&ndash;8</span><span class="mx-chip mx-bg">8&ndash;9</span><span class="mx-chip mx-b">9+</span></p>

  <h3 id="stage-valid">Validation</h3>
  <p>All out of sample: each season is predicted from earlier seasons only.</p>
  <div class="mx-board">
    <div class="mx-card"><div class="k">Midseason rank corr. vs DARKO</div>
      <div class="v">.432 <small>vs</small> .449</div><div class="s">CI spans zero</div></div>
    <div class="mx-card"><div class="k">Opening-night rank corr. vs DARKO</div>
      <div class="v">.450 <small>vs</small> .451</div></div>
    <div class="mx-card"><div class="k">Preseason wins RMSE</div>
      <div class="v">${f(winsRmse, 1, "8.9")} <small>vs</small> ${f(base41, 1, "12.0")}</div><div class="s">vs "everyone wins 41"</div></div>
    ${gm && num(gm.modelLogloss) && num(gm.marketLogloss) ? `<div class="mx-card"><div class="k">Game log-loss vs closing line</div>
      <div class="v">${dec(gm.modelLogloss, 3)} <small>vs</small> ${dec(gm.marketLogloss, 3)}</div><div class="s">${(gm.games || 0).toLocaleString()} games</div></div>` : ""}
  </div>
  <details class="mx-d"><summary>Tested and rejected</summary>
    <ul>
      <li>Transformer lineup-synergy layer</li>
      <li>Credit for upside in a bigger role</li>
      <li>Extra weight on clutch possessions</li>
      <li>Style-based playoff risers</li>
      <li>Style-matchup game odds (leakage)</li>
      <li>Draft-slot prior for rookies</li>
    </ul>
  </details>

  <h3>Glossary</h3>
  <dl class="mx-gloss">
    <dt>BOOKER</dt><dd>Points per 100 vs average. +4 &asymp; top 10.</dd>
    <dt>WAA</dt><dd>Wins above average.</dd>
    <dt>WAA@32</dt><dd>WAA at 32 min a game for 82 games.</dd>
    <dt>Real +/-</dt><dd>On-court net per 100. Includes teammates.</dd>
    <dt>&Delta; vs prior</dt><dd>In-season change from the preseason rating.</dd>
    <dt>xPTS</dt><dd>Preseason points projection.</dd>
    <dt>Grade</dt><dd>Skill-profile grade, independent of team.</dd>
    <dt>True Value</dt><dd>Fair salary from BOOKER. Surplus = True Value &minus; contract.</dd>
  </dl>

  <p class="mx-src">Data: NBA Stats API, shufinskiy/nba_data, Basketball-Reference, Sportsbook Review. Built ${fmtBuilt(D)}.</p>
</div>`;
  };
})();
