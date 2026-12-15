/* BOOKER Benchmarks page: BOOKER vs DARKO, LEBRON, EPM and the RAPM family.
 * Data: data/benchmarks.js -> window.BOOKER_BENCH, built by full_model/rapm/benchmarks.py.
 * Aggregates only (correlations, error rates, win shares): no player's external value is published.
 */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const num = (v) => typeof v === "number" && isFinite(v);
  const f3 = (v) => (num(v) ? v.toFixed(3).replace(/^0\./, ".").replace(/^-0\./, "−.") : "—");
  const f2 = (v) => (num(v) ? v.toFixed(2) : "—");
  const pct = (v) => (num(v) ? Math.round(100 * v) + "%" : "—");
  const sg3 = (v) => (num(v) ? (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(v).toFixed(3).replace(/^0\./, ".") : "—");
  const FAM_COL = { ours: "#ed713a", public: "#2f5d8a", baseline: "#8b8b8b", retired: "#c9b8a6" };
  const charts = {};
  let B = null, loading = null;

  function load() {
    if (window.BOOKER_BENCH) return Promise.resolve(window.BOOKER_BENCH);
    if (loading) return loading;
    return (loading = new Promise((res) => {
      const el = document.createElement("script");
      el.src = `data/benchmarks.js?v=${encodeURIComponent((window.BOOKER || {}).generatedAt || "")}`;
      el.onload = () => res(window.BOOKER_BENCH || null); el.onerror = () => res(null);
      document.head.appendChild(el);
    }));
  }
  const L = (m) => (B.meta[m] || { label: m }).label;
  const fam = (m) => (B.meta[m] || {}).family || "baseline";
  const col = (m) => (m === "BOOKER" ? "#ed713a" : m === "PROJ" ? "#f3a27c" : m === "ENH_RIDGE" ? "#b5835f"
    : m === "LEBRON" ? "#5b8fc2" : m === "EPM" ? "#1d3d5c" : FAM_COL[fam(m)]);
  const chip = (m) => `<span class="bm-chip" style="background:${col(m)}"></span>${L(m)}`;
  // verdict for "X minus BOOKER" with a 95% CI
  function verdict(lo, hi, who = "BOOKER") {
    if (!num(lo) || !num(hi)) return "";
    if (lo > 0) return `<span class="neg">ahead of ${who}</span>`;
    if (hi < 0) return `<span class="pos">${who} ahead</span>`;
    return `<span class="bm-tie">tie</span>`;
  }
  const ci = (lo, hi) => `<span class="ci">[${sg3(lo)}, ${sg3(hi)}]</span>`;
  function chart(id, cfg) { if (charts[id]) charts[id].destroy(); charts[id] = new Chart($(id), cfg); }
  const table = (head, rows) => `<div class="table-scroll"><table class="grid"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;

  /* ------------------------------------------------------------ sections */
  function summary() {
    const f = B.forward.targets.T_rapm.by, g = B.forward.targets.T_pm.by;
    const pub = B.core.filter((m) => fam(m) === "public");
    const line = (m) => {
      const a = f[m], b = g[m];
      const read = (x) => (x.dLo > 0 ? `${L(m)} ahead` : x.dHi < 0 ? "BOOKER ahead" : "a tie");
      return `<li><b>${L(m)}</b>: next-season RAPM ${f3(a.rho)} vs BOOKER ${f3(f.BOOKER.rho)} (${read(a)}); ` +
        `next-season on-court +/- ${f3(b.rho)} vs ${f3(g.BOOKER.rho)} (${read(b)}).</li>`;
    };
    const mv = B.subgroups.find((x) => x.group === "Changed teams");
    const stB = B.stickiness.find((x) => x.m === "BOOKER") || {};
    const od = B.od.rows.find((r) => r.side === "off");
    return `<div class="panel"><h3 class="panel-title">The short version</h3><ul class="bm-list">
      ${pub.map(line).join("")}
      <li><b>RAPM baselines</b>: BOOKER beats single-season RAPM clearly (${sg3(-f.RAPM.dBase)}), and is ahead of
        3-season RAPM (${sg3(-f.RAPM3.dBase)}, ${f.RAPM3.dHi < 0 ? "CI excludes 0" : "CI spans 0"}).</li>
      ${mv ? `<li><b>Team-changers</b> (n=${mv.n}): BOOKER ${f3(mv.rapm.BOOKER)} vs DARKO ${f3(mv.rapm.DARKO)} and
        LEBRON ${f3(mv.rapm.LEBRON)}. BOOKER's mover penalty in year-to-year stability is ${f3(stB.penalty)}; DARKO's and LEBRON's are
        ${f3((B.stickiness.find((x) => x.m === "DARKO") || {}).penalty)} and ${f3((B.stickiness.find((x) => x.m === "LEBRON") || {}).penalty)}.</li>` : ""}
      ${od ? odLine(od, B.od.rows.find((r) => r.side === "def")) : ""}
      ${B.epmLoaded ? "" : `<li><b>EPM</b> is not loaded yet (see the notes at the bottom).</li>`}
    </ul></div>`;
  }

  function odLine(o, d) {
    const behind = o.DARKO.dLo > 0 || d.DARKO.dLo > 0;
    const nums = `BOOKER's offense part ranks next-season offensive RAPM at ${f3(o.BOOKER.rho)} vs DARKO ${f3(o.DARKO.rho)}
      (${verdict(o.DARKO.dLo, o.DARKO.dHi)}); defense ${f3(d.BOOKER.rho)} vs ${f3(d.DARKO.rho)} (${verdict(d.DARKO.dLo, d.DARKO.dHi)}).
      BOOKER's own O and D correlate ${f3(B.od.odCorr.BOOKER)}.`;
    return behind
      ? `<li><b>Weak spot: the offense/defense split.</b> ${nums} A measured split reads near or below 0; the total is fine.</li>`
      : `<li><b>Offense/defense split</b> (prior fixed 2026-12-15: it used to split the box prior by a share, which gave every good player a good-defense prior). ${nums}</li>`;
  }

  function scorecard() {
    const f = B.forward.targets.T_rapm.by, g = B.forward.targets.T_pm.by;
    const ms = B.core.slice().sort((a, b) => f[b].rho - f[a].rho);
    const rows = ms.map((m) => `<tr${m === "BOOKER" ? ' class="bm-us"' : ""}><td class="col-text">${chip(m)}</td>
      <td class="col-text bm-fam">${fam(m)}</td>
      <td><b>${f3(f[m].rho)}</b> <span class="ci">[${f3(f[m].lo)}, ${f3(f[m].hi)}]</span></td>
      <td>${m === "BOOKER" ? "—" : sg3(f[m].dBase) + " " + ci(f[m].dLo, f[m].dHi)}</td><td>${m === "BOOKER" ? "" : verdict(f[m].dLo, f[m].dHi)}</td>
      <td><b>${f3(g[m].rho)}</b></td>
      <td>${m === "BOOKER" ? "—" : sg3(g[m].dBase) + " " + ci(g[m].dLo, g[m].dHi)}</td><td>${m === "BOOKER" ? "" : verdict(g[m].dLo, g[m].dHi)}</td></tr>`).join("");
    const F = B.forward;
    return `<div class="panel"><h3 class="panel-title">Scorecard: who ranks next season best?
      <span class="panel-hint">Spearman ρ · ${F.n} player-seasons, ${F.players} players, seasons ${F.seasons[0]}→${F.seasons[1] + 1} · ≥${B.minMinutes} min both years · same rows for every metric</span></h3>
      ${table(`<th class="col-text">Metric</th><th class="col-text">Type</th><th>next-season RAPM [95%]</th><th>minus BOOKER [95%]</th><th></th>
        <th>next-season +/-</th><th>minus BOOKER [95%]</th><th></th>`, rows)}
      <p class="result-note">Next-season pure RAPM is the isolated arbiter; next-season real on-court +/- is the raw one. A real edge shows on both.
      Intervals: player-cluster bootstrap (${1000} draws). "Tie" = the 95% interval of the difference spans 0.</p>
      <div class="breakdown-grid"><div class="panel"><h3 class="panel-title">Difference from BOOKER: next-season RAPM</h3><div class="chart-box"><canvas id="bm-forest-rapm"></canvas></div></div>
      <div class="panel"><h3 class="panel-title">Difference from BOOKER: next-season +/-</h3><div class="chart-box"><canvas id="bm-forest-pm"></canvas></div></div></div></div>`;
  }
  function forest(id, by) {
    const ms = B.core.filter((m) => m !== "BOOKER").sort((a, b) => by[b].dBase - by[a].dBase);
    chart(id, {
      type: "bar",
      data: { labels: ms.map(L), datasets: [
        { label: "95% interval", data: ms.map((m) => [by[m].dLo, by[m].dHi]), backgroundColor: ms.map((m) => col(m) + "55"), barPercentage: .55 },
        { label: "estimate", data: ms.map((m) => [by[m].dBase - .0012, by[m].dBase + .0012]), backgroundColor: ms.map(col), barPercentage: .9, grouped: false },
      ] },
      options: { indexAxis: "y", maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => {
          const m = ms[c.dataIndex]; return `${L(m)} − BOOKER ${sg3(by[m].dBase)} [${sg3(by[m].dLo)}, ${sg3(by[m].dHi)}]`; } } } },
        scales: { x: { title: { display: true, text: "ρ(metric) − ρ(BOOKER)   ·   right of 0 = better than BOOKER" } }, y: { grid: { display: false } } } },
    });
  }

  function headToHead() {
    const rows = B.headToHead.map((r) => `<tr><td class="col-text">${chip(r.m)}</td><td>${r.n}</td><td>${r.seasons[0]}→${r.seasons[1] + 1}</td>
      <td>${f3(r.booker)}</td><td>${f3(r.other)}</td><td>${sg3(r.booker - r.other)} ${ci(r.dLo, r.dHi)}</td>
      <td>${r.dLo > 0 ? '<span class="pos">BOOKER better</span>' : r.dHi < 0 ? `<span class="neg">${L(r.m)} better</span>` : '<span class="bm-tie">tie</span>'}</td></tr>`).join("");
    return `<div class="panel"><h3 class="panel-title">Head to head on the widest shared sample
      <span class="panel-hint">each pairing uses every player-season both metrics rate (more seasons than the common sample)</span></h3>
      ${table(`<th class="col-text">vs</th><th>n</th><th>seasons</th><th>BOOKER</th><th>them</th><th>BOOKER − them [95%]</th><th></th>`, rows)}
      <p class="result-note">Target: next-season pure RAPM. Same player rows for both sides of each pairing.</p></div>`;
  }

  function bySeason() {
    const S = B.bySeason, ms = B.core;
    const beat = ms.filter((m) => m !== "BOOKER").map((m) => `${L(m)} ${S.bookerBeats[m]}/${S.rows.length}`).join(" · ");
    return `<div class="panel"><h3 class="panel-title">Season by season <span class="panel-hint">ρ vs next-season pure RAPM, common sample, ~${Math.round(S.rows.reduce((a, r) => a + r.n, 0) / S.rows.length)} players a season</span></h3>
      <div class="chart-box tall"><canvas id="bm-season"></canvas></div>
      <p class="result-note">Seasons where BOOKER ranks next season better than: ${beat}. One season is ~190 players, so a gap of .03 in a single year is noise.</p></div>`;
  }
  function seasonChart() {
    const S = B.bySeason;
    chart("#bm-season", { type: "line",
      data: { labels: S.rows.map((r) => `${r.season}→${r.next}`), datasets: B.core.map((m) => ({
        label: L(m), data: S.rows.map((r) => r.rapm[m]), borderColor: col(m), backgroundColor: col(m),
        borderWidth: m === "BOOKER" ? 3.5 : fam(m) === "public" ? 2.5 : 1.5, borderDash: fam(m) === "baseline" ? [4, 3] : [],
        pointRadius: m === "BOOKER" ? 3 : 2, tension: 0 })) },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom" } },
        scales: { y: { title: { display: true, text: "Spearman ρ" } }, x: { grid: { display: false } } } } });
  }

  function subgroups() {
    const ms = B.core;
    const all = B.subgroups.flatMap((g) => ms.map((m) => g.rapm[m]));
    const lo = Math.min(...all), hi = Math.max(...all);
    const shade = (v) => `background:rgba(237,113,58,${(0.08 + 0.5 * (v - lo) / (hi - lo || 1)).toFixed(2)})`;
    const rows = B.subgroups.map((g) => `<tr><td class="col-text">${g.group}</td><td>${g.n}</td>${ms.map((m) => {
      const mark = m === "BOOKER" ? "" : g.dLo[m] > 0 ? " ▲" : g.dHi[m] < 0 ? " ▼" : "";
      const best = g.rapm[m] === Math.max(...ms.map((x) => g.rapm[x]));
      return `<td style="${shade(g.rapm[m])}">${best ? "<b>" : ""}${f3(g.rapm[m])}${best ? "</b>" : ""}<span class="bm-mark">${mark}</span></td>`; }).join("")}</tr>`).join("");
    return `<div class="panel"><h3 class="panel-title">Where each metric is strong <span class="panel-hint">ρ vs next-season pure RAPM by player group · bold = best in row</span></h3>
      ${table(`<th class="col-text">Group</th><th>n</th>${ms.map((m) => `<th>${L(m)}</th>`).join("")}`, rows)}
      <p class="result-note">▲ = beats BOOKER in that group (95% interval excludes 0) · ▼ = BOOKER better. Age is the age in season t; minutes are season-t minutes.</p></div>`;
  }

  function horizon() {
    return `<div class="panel"><h3 class="panel-title">How far ahead does it see? <span class="panel-hint">ρ vs pure RAPM 1, 2 and 3 seasons later</span></h3>
      <div class="chart-box"><canvas id="bm-horizon"></canvas></div>
      <p class="result-note">${B.horizon.map((h) => `t+${h.h}: n=${h.n}`).join(" · ")}. Each horizon uses its own common sample (players still playing ≥${B.minMinutes} min), so compare metrics within a horizon, not across.</p></div>`;
  }
  function horizonChart() {
    chart("#bm-horizon", { type: "line",
      data: { labels: B.horizon.map((h) => `t+${h.h}`), datasets: B.core.map((m) => ({ label: L(m), data: B.horizon.map((h) => h.rapm[m]),
        borderColor: col(m), backgroundColor: col(m), borderWidth: m === "BOOKER" ? 3.5 : 1.8, borderDash: fam(m) === "baseline" ? [4, 3] : [], tension: .1 })) },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom" } }, scales: { y: { title: { display: true, text: "Spearman ρ" } }, x: { grid: { display: false } } } } });
  }

  function odSplit() {
    const O = B.od, ms = O.metrics;
    const rows = O.rows.map((r) => `<tr><td class="col-text">${r.side === "off" ? "Offense → next-season O-RAPM" : "Defense → next-season D-RAPM"}</td>${ms.map((m) =>
      `<td>${f3(r[m].rho)}${m === "BOOKER" ? "" : `<div class="ci">${sg3(r[m].dBase)} ${verdict(r[m].dLo, r[m].dHi)}</div>`}</td>`).join("")}</tr>`).join("") +
      `<tr><td class="col-text">corr(own O, own D)</td>${ms.map((m) => `<td>${f3(O.odCorr[m])}</td>`).join("")}</tr>`;
    return `<div class="panel"><h3 class="panel-title">Offense and defense separately <span class="panel-hint">n=${O.n} player-seasons, 2017→2026</span></h3>
      ${table(`<th class="col-text"></th>${ms.map((m) => `<th>${L(m)}</th>`).join("")}`, rows)}
      <p class="result-note">Arbiter: a prior-free O/D ridge RAPM on next season's stints (each side's offense is one observation, α=2800). The last row is each metric's own O vs D correlation:
      a split that is measured should be near 0 or negative (good offensive players tend to be slightly worse defenders); a split driven by the box prior reads positive.</p></div>`;
  }

  /* ---- offense/defense prior fix: full diagnostics (benchmarks.py t_odfix) ---- */
  function odFix() {
    const F = B.odFix;
    if (!F || !F.gate) return "";
    const G = F.gate, cf = G.configs, ship = "gap x2";
    const nm = { "share": "share (old)", "equal": "equal T/2", "gap x1": "gap ×1", "gap x1.5": "gap ×1.5", "gap x2": "gap ×2 (shipped)", "gap x3": "gap ×3" };
    const sweep = cf.map((c) => `<tr${c.name === ship ? ' class="bm-us"' : ""}><td class="col-text">${nm[c.name] || c.name}</td>
      <td>${f3(c.off_vs_orapm)}</td><td>${f3(c.def_vs_drapm)}</td><td>${f3(c.total_vs_rapm)}</td><td>${f3(c.total_vs_pm)}</td>
      <td>${sg3(c.od_corr)}</td><td>${f2(c.team_wins_rmse)}</td></tr>`).join("");
    const lab = { off_vs_orapm: "Offense → next-season O-RAPM", def_vs_drapm: "Defense → next-season D-RAPM", total_vs_rapm: "Total → next-season RAPM", total_vs_pm: "Total → next-season +/-" };
    const vs = (name) => (cf.find((c) => c.name === name) || {}).vs_share || {};
    const diffRows = Object.keys(lab).map((k) => {
      const a = vs(ship)[k] || {}, e = vs("equal")[k] || {};
      const cell = (x) => x.ci90 ? `${sg3(x.diff)} <span class="ci">90% [${sg3(x.ci90[0])}, ${sg3(x.ci90[1])}] · 95% [${sg3(x.ci95[0])}, ${sg3(x.ci95[1])}]</span>` : "—";
      return `<tr><td class="col-text">${lab[k]}</td><td>${cell(a)}</td><td>${cell(e)}</td></tr>`; }).join("");
    const A = F.arbiter, arbRows = A ? ["off", "def"].map((side) => {
      const r = A[side], c = (m) => r[m] ? `${sg3(r[m].booker_minus)} <span class="ci">[${sg3(r[m].ci90[0])}, ${sg3(r[m].ci90[1])}]</span> ${r[m].ci90[0] > 0 ? '<span class="pos">new ahead</span>' : r[m].ci90[1] < 0 ? '<span class="neg">behind</span>' : '<span class="bm-tie">tie</span>'}` : "—";
      return `<tr><td class="col-text">${side === "off" ? "Offense → next-season on-court offense" : "Defense → next-season on-court defense"}</td><td>${f3(r.BOOKER.rho)}</td><td>${c("PRE")}</td><td>${c("DARKO")}</td><td>${c("LEBRON")}</td></tr>`; }).join("") : "";
    const priRows = (F.priors || []).map((r) => `<tr><td class="col-text">${r.season - 1}-${String(r.season).slice(2)}</td><td>${f2(r.oldCorr)}</td><td>${f2(r.newCorr)}</td><td>${pct(r.oldOpp)}</td><td>${pct(r.newOpp)}</td></tr>`).join("");
    const P = F.prePost || {};
    const dn = (F.downstream || []).filter((r) => /BOOKER/.test(r.model)).map((r) => {
      const better = r.metric.includes("logloss") || r.metric.includes("rmse") ? r.new < r.old : r.new > r.old;
      return `<tr><td class="col-text">${r.test}: ${r.model.replace("BOOKER_seq", "BOOKER game-by-game").replace("BookerFormer_prior", "preseason prior")}</td><td class="col-text bm-fam">${r.metric.replace(/_/g, " ")}</td><td>${f3(r.old)}</td><td class="${better ? "pos" : r.new === r.old ? "" : "neg"}">${f3(r.new)}</td><td>${r.n}</td></tr>`; }).join("");
    return `<div class="panel bm-odfix"><h3 class="panel-title">Offense/defense fix: full diagnostics <span class="panel-hint">shipped 2026-12-15 · forecast/od_prior.py · gate: od_gate.py</span></h3>
      <p class="lede" style="font-size:13.5px"><b>The bug.</b> BOOKER's box-score prior split a player's total T as T×s offense and T×(1−s) defense (s between .22 and .78). Both halves took T's sign, so every good player started with a good-offense <i>and</i> a good-defense prior,
      and a below-average playmaker got the <i>more</i> negative offense prior. The old priors' O and D correlate about ${f2(((F.priors || [])[0] || {}).oldCorr)} every season, and the fitted ratings inherited ${sg3(P.odCorrOld)}.
      <b>The fix.</b> Keep T and move only the split: O = (T + G)/2, D = (T − G)/2, with the gap G = 2 × a ridge from 16 box rates to prior-free O-RAPM minus D-RAPM, trained on earlier seasons (held-out season r ${f3(G.cvR && G.cvR["1000"])}, n ${G.cvN}).
      <b>Verdict:</b> the ×2 scale was picked on these seasons, so this is validated on seen seasons; the first forward test is ratings through 2025-26 against 2026-27.</p>
      <div class="panel"><h3 class="panel-title">Gate sweep <span class="panel-hint">${G.n} player-seasons, ratings 2016-17 → 2024-25 vs the next season · Spearman</span></h3>
      ${table(`<th class="col-text">Split</th><th>O</th><th>D</th><th>total vs RAPM</th><th>total vs +/-</th><th>corr(O,D)</th><th>team wins RMSE</th>`, sweep)}
      <p class="result-note">Rule, written before the run: ship the gap scale with the best O + D, if O and D each beat the old split, the total drops ≤ .01 and team wins RMSE rises ≤ 0.1. "equal T/2" is the no-information split.</p></div>
      <div class="breakdown-grid">
      <div class="panel"><h3 class="panel-title">O and D accuracy by split</h3><div class="chart-box"><canvas id="bm-od-sweep"></canvas></div></div>
      <div class="panel"><h3 class="panel-title">Season by season <span class="panel-hint">ρ vs next-season O-RAPM / D-RAPM</span></h3><div class="chart-box"><canvas id="bm-od-season"></canvas></div>
      <p class="result-note">Offense improves in every season; defense in all but one.</p></div></div>
      <div class="panel"><h3 class="panel-title">Change against the old split <span class="panel-hint">paired player-cluster bootstrap, same ${G.n} rows</span></h3>
      ${table(`<th class="col-text">Test</th><th>gap ×2 (shipped) − old</th><th>equal T/2 − old</th>`, diffRows)}
      <p class="result-note">The total is untouched by design; the split carries the whole change. Equal halves (no box information) move offense ${sg3((vs("equal").off_vs_orapm || {}).diff)} and defense ${sg3((vs("equal").def_vs_drapm || {}).diff)}: removing the coupling alone does little, so the gain comes from the box information in G.</p></div>
      ${A ? `<div class="panel"><h3 class="panel-title">Against an arbiter the fix never saw <span class="panel-hint">next-season raw on-court O/D per 100 vs league · n ${A.n} · 90% intervals</span></h3>
      ${table(`<th class="col-text">Test</th><th>new ρ</th><th>new − old</th><th>new − DARKO</th><th>new − LEBRON</th>`, arbRows)}
      <p class="result-note">The gap ridge is trained on prior-free O/D RAPM, the same estimator the gate scores with. Raw on-court numbers are a check it did not see (they carry teammate context of their own).
      <b>Defense holds up; most of the offensive gain does not</b> (not distinguishable here).</p></div>` : ""}
      <div class="breakdown-grid">
      <div class="panel"><h3 class="panel-title">The priors themselves <span class="panel-hint">players ≥${B.minMinutes} min · Spearman of prior O with prior D</span></h3>
      ${table(`<th class="col-text">Rating season</th><th>corr old</th><th>corr new</th><th>opposite signs, old</th><th>new</th>`, priRows)}
      <p class="result-note">"Opposite signs" = share of players whose O and D priors point different ways (old: only via the separate offensive skill nudge).</p></div>
      <div class="panel"><h3 class="panel-title">What moved in the published ratings</h3>
      ${table(`<th class="col-text">Measure</th><th>value</th>`, [["corr(O, D), before", sg3(P.odCorrOld)], ["corr(O, D), after", sg3(P.odCorrNew)], ["totals before vs after, r", f3(P.totalCorr)], ["largest total change (pts/100)", f2(P.maxTotalMove)], ["median offense change (pts/100)", f2(P.medOffMove)]].map(([a, b]) => `<tr><td class="col-text">${a}</td><td>${b}</td></tr>`).join(""))}
      <p class="result-note">Ratings 2016-17 through 2025-26, players ≥${B.minMinutes} min. Totals barely move, so defense moves by about the same amount the other way.</p></div></div>
      <div class="panel"><h3 class="panel-title">Downstream, before and after <span class="panel-hint">compare_darko.py, re-run on the rebuilt ratings</span></h3>
      ${table(`<th class="col-text">Model</th><th class="col-text">metric</th><th>before</th><th>after</th><th>n</th>`, dn)}
      <p class="result-note">Log loss and RMSE: lower is better; Spearman: higher is better. Changes this small are description only (no intervals).</p></div>
      <p class="result-note">Not yet re-tuned under the new split: the low-usage offense prior tightening, the in-season filter's O/D noise, the offensive skill nudge (0.5).</p></div>`;
  }
  function odFixCharts() {
    const F = B.odFix; if (!F || !F.gate) return;
    const cf = F.gate.configs;
    chart("#bm-od-sweep", { type: "line",
      data: { labels: cf.map((c) => c.name.replace("x", "×")), datasets: [
        { label: "offense", data: cf.map((c) => c.off_vs_orapm), borderColor: "#ed713a", backgroundColor: "#ed713a", pointStyle: "circle", pointRadius: 4 },
        { label: "defense", data: cf.map((c) => c.def_vs_drapm), borderColor: "#2f5d8a", backgroundColor: "#2f5d8a", pointStyle: "rect", pointRadius: 4, borderDash: [5, 3] },
        { label: "corr(O, D) (right)", data: cf.map((c) => c.od_corr), borderColor: "#8b8b8b", backgroundColor: "#8b8b8b", borderDash: [2, 3], yAxisID: "y2", pointRadius: 3 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom" } },
        scales: { y: { title: { display: true, text: "Spearman ρ" } }, y2: { position: "right", grid: { display: false }, title: { display: true, text: "corr(O, D)" } }, x: { grid: { display: false } } } } });
    const o = cf.find((c) => c.name === "share"), n = cf.find((c) => c.name === "gap x2");
    const yrs = Object.keys(o.by_season_off);
    chart("#bm-od-season", { type: "line",
      data: { labels: yrs.map((y) => `${y}→${+y + 1}`), datasets: [
        { label: "offense, new", data: yrs.map((y) => n.by_season_off[y]), borderColor: "#ed713a", backgroundColor: "#ed713a", borderWidth: 3 },
        { label: "offense, old", data: yrs.map((y) => o.by_season_off[y]), borderColor: "#ed713a", backgroundColor: "#ed713a", borderDash: [5, 3], borderWidth: 1.5 },
        { label: "defense, new", data: yrs.map((y) => n.by_season_def[y]), borderColor: "#2f5d8a", backgroundColor: "#2f5d8a", borderWidth: 3, pointStyle: "rect" },
        { label: "defense, old", data: yrs.map((y) => o.by_season_def[y]), borderColor: "#2f5d8a", backgroundColor: "#2f5d8a", borderDash: [5, 3], borderWidth: 1.5, pointStyle: "rect" }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom" } }, scales: { y: { title: { display: true, text: "Spearman ρ" } }, x: { grid: { display: false } } } } });
  }

  function stickiness() {
    const rows = B.stickiness.map((r) => `<tr><td class="col-text">${chip(r.m)}</td><td>${r.n}</td><td>${f3(r.all)}</td><td>${f3(r.stay)}</td><td>${f3(r.move)}</td>
      <td class="${r.penalty > .08 ? "neg" : r.penalty < .03 ? "pos" : ""}">${f3(r.penalty)}</td></tr>`).join("");
    return `<div class="panel"><h3 class="panel-title">Year-to-year stability <span class="panel-hint">age-adjusted Spearman of a metric with itself next season</span></h3>
      ${table(`<th class="col-text">Metric</th><th>n</th><th>all</th><th>stayed</th><th>moved</th><th>mover penalty</th>`, rows)}
      <p class="result-note">Stability is not accuracy: a metric that changes slowly (BOOKER and 3-yr RAPM share seasons between years) is stable by construction.
      The useful column is the <b>mover penalty</b>: how much a player's rating changes just because he changed teams. A context-free rating should not care.</p></div>`;
  }

  function team() {
    const rows = B.team.slice().sort((a, b) => a.rmse - b.rmse).map((r) => `<tr${r.m === "BOOKER" ? ' class="bm-us"' : ""}><td class="col-text">${chip(r.m)}</td><td>${r.n}</td>
      <td>${f3(r.r)}</td><td>${f2(r.rmse)}</td><td>${f2(r.winsRmse)}</td></tr>`).join("");
    return `<div class="panel"><h3 class="panel-title">Rolled up to teams <span class="panel-hint">last season's ratings × this season's real minutes → team net rating</span></h3>
      ${table(`<th class="col-text">Metric</th><th>team-seasons</th><th>r</th><th>RMSE (net/100)</th><th>≈ wins RMSE</th>`, rows)}
      <p class="result-note">Minutes are the real ones (an oracle), so this isolates rating quality from minutes forecasting. Unrated players (rookies) get the metric's 20th percentile.
      RMSE uses a walk-forward linear map (fit on earlier seasons) so different scales compare fairly; wins ≈ 2.7 × net. The honest preseason forecast, with projected minutes, is in "Point in time" below.</p></div>`;
  }

  function disagree() {
    const rows = B.disagree.map((r) => `<tr><td class="col-text">${chip(r.vs)}</td><td>${r.n}</td>
      <td>${pct(r.T_rapm.win)} <span class="ci">[${pct(r.T_rapm.lo)}, ${pct(r.T_rapm.hi)}]</span></td>
      <td>${pct(r.T_pm.win)} <span class="ci">[${pct(r.T_pm.lo)}, ${pct(r.T_pm.hi)}]</span></td>
      <td>${r.bookerHigher} / ${r.n - r.bookerHigher}</td></tr>`).join("");
    return `<div class="panel"><h3 class="panel-title">When they disagree, who is right? <span class="panel-hint">top 10% of gaps between BOOKER and each metric (z-scores)</span></h3>
      ${table(`<th class="col-text">BOOKER vs</th><th>cases</th><th>BOOKER's side, next-season RAPM</th><th>BOOKER's side, next-season +/-</th><th>BOOKER higher / lower</th>`, rows)}
      <p class="result-note">"BOOKER's side" = next season lands closer to BOOKER's reading than to the other metric's. 50% = a coin flip. Player names are left out on purpose: the page does not republish other models' player values.</p></div>`;
  }

  function topN() {
    const T = B.topN, ms = B.core;
    const rows = ms.map((m) => `<tr${m === "BOOKER" ? ' class="bm-us"' : ""}><td class="col-text">${chip(m)}</td><td>${pct(T.top[m])}</td><td>${pct(T.bottom[m])}</td></tr>`).join("");
    return `<div class="panel"><h3 class="panel-title">Top ${T.N} and bottom ${T.N} <span class="panel-hint">hit rates, averaged over ${T.seasons} seasons</span></h3>
      ${table(`<th class="col-text">Metric</th><th>top ${T.N} still top ${T.N} next year</th><th>bottom ${T.N} still bottom ${T.N}</th>`, rows)}
      <p class="result-note">Of the ${T.N} players a metric rates best (worst) in season t, the share who are top (bottom) ${T.N} by pure RAPM in t+1. Around 25 ranks from ~190 is a hard target, and a 4-point gap is about one player a season.</p></div>`;
  }

  function similarity() {
    const S = B.similarity, ms = S.metrics;
    const rows = ms.map((a, i) => `<tr><td class="col-text">${L(a)}</td>${ms.map((b, j) => {
      const v = S.m[i][j]; return `<td style="background:rgba(47,93,138,${i === j ? 0 : (0.04 + 0.5 * Math.max(0, (v - 0.4) / 0.6)).toFixed(2)})">${i === j ? "" : f2(v)}</td>`; }).join("")}</tr>`).join("");
    return `<div class="panel"><h3 class="panel-title">How similar are they? <span class="panel-hint">same-season Spearman, n=${S.n} player-seasons ≥${B.minMinutes} min</span></h3>
      ${table(`<th class="col-text"></th>${ms.map((m) => `<th>${L(m)}</th>`).join("")}`, rows)}</div>`;
  }

  function pointInTime() {
    const P = B.pointInTime;
    if (!P) return "";
    const get = (t, m, k) => (P.find((r) => r.test === t && r.model === m && r.metric === k) || {});
    const g = (m, k) => get("games", m, k).value;
    const gamesRows = [["BOOKER strict", "DARKO strict (our shares)", "Expected minutes only"], ["BOOKER actives", "DARKO actives (our shares)", "Who actually played"],
      ["50/50 blend actives", null, "50/50 blend, who played"], ["DARKO native (x_minutes)", null, "DARKO with its own minutes"]].map(([a, b, lab]) =>
      `<tr><td class="col-text">${lab}</td><td>${f3(g(a, "logloss_all"))}</td><td>${b ? f3(g(b, "logloss_all")) : "—"}</td><td>${f3(g(a, "logloss_market_games"))}</td><td>${b ? f3(g(b, "logloss_market_games")) : "—"}</td></tr>`).join("");
    const mk = g("MARKET", "logloss_market_games");
    const nG = get("games", "BOOKER strict", "logloss_all").n;
    const pre = P.filter((r) => r.test === "preseason").map((r) => `<tr><td class="col-text">${r.model}</td><td>${f2(r.value)}</td><td>${r.n}</td></tr>`).join("");
    const pl = (cut, arb) => ["BOOKER_seq", "DARKO", "BookerFormer_prior"].map((m) => f3(get("players", m, `${cut}_vs_${arb}_spearman`).value));
    const plRows = [["opener", "pure", "Season opener → rest-of-season RAPM"], ["opener", "onoff", "Season opener → rest-of-season +/-"],
      ["midseason", "pure", "Midseason → rest-of-season RAPM"], ["midseason", "onoff", "Midseason → rest-of-season +/-"]]
      .map(([c, a, lab]) => `<tr><td class="col-text">${lab}</td>${pl(c, a).map((v) => `<td>${v}</td>`).join("")}<td>${get("players", "DARKO", `${c}_vs_${a}_spearman`).n || ""}</td></tr>`).join("");
    return `<div class="panel"><h3 class="panel-title">Point in time, game by game (BOOKER vs DARKO) <span class="panel-hint">no hindsight for either: each rating is what it said before the game</span></h3>
      <p class="lede" style="font-size:13.5px">DARKO publishes a pre-game rating for every player-game, so it is the one public metric we can test exactly as it stood on the day. Seasons 2020-2026, walk-forward.</p>
      <div class="panel"><h3 class="panel-title">Game win probability <span class="panel-hint">log loss, lower is better · ${nG} games</span></h3>
      ${table(`<th class="col-text">Minutes used</th><th>BOOKER</th><th>DARKO</th><th>BOOKER, market games</th><th>DARKO, market games</th>`, gamesRows)}
      <p class="result-note">Betting market close on the same games: <b>${f3(mk)}</b>. Same win-prob model for both (rating margin + form + rest); only the player ratings change.</p></div>
      <div class="breakdown-grid"><div class="panel"><h3 class="panel-title">Preseason team wins <span class="panel-hint">RMSE per 82 games, lower is better</span></h3>
      ${table(`<th class="col-text">Model</th><th>wins RMSE</th><th>team-seasons</th>`, pre)}
      <p class="result-note">Both use the same projected rosters and minutes; "full sim" is the published BOOKER preseason engine.</p></div></div>
      <div class="panel"><h3 class="panel-title">In-season player ratings <span class="panel-hint">Spearman with what happened after the cutoff, ≥500 later minutes</span></h3>
      ${table(`<th class="col-text">Cutoff → target</th><th>BOOKER (game by game)</th><th>DARKO</th><th>BOOKER, preseason prior only</th><th>n</th>`, plRows)}
      <p class="result-note">This is DARKO's clearest edge: at midseason it has learned more from the first half than BOOKER has, because it also reads the box score game by game and BOOKER's in-season update reads only lineup scoring.</p></div></div>`;
  }

  function notes() {
    const s5 = B.sensitivity500, f = s5.targets.T_rapm.by;
    return `<div class="panel prose bm-notes"><h3>How to read this page</h3>
      <p><b>The question.</b> Each metric rates players at the end of season t. Which one best ranks how those players play in season t+1? Ranking next season is the fair test for
      every metric, ours included: it can't be fit to the answer, and it rewards separating skill from luck and from teammates.</p>
      <p><b>Arbiters.</b> Next-season pure RAPM (a prior-free ridge on next season's lineups: noisy but context-adjusted) and next-season real on-court +/- (raw, includes teammates).
      Neither is a "true" rating; a metric that is right about players should do well on both.</p>
      <p><b>Sample.</b> Players with ≥${B.minMinutes} minutes in both seasons, ${B.forward.seasons[0]}→${B.forward.seasons[1] + 1}; the headline tables use only player-seasons that every metric rates.
      With a ≥500-minute cutoff (n=${s5.n}) the order holds: BOOKER ${f3(f.BOOKER.rho)}, DARKO ${f3((f.DARKO || {}).rho)}, LEBRON ${f3((f.LEBRON || {}).rho)}, 3-yr RAPM ${f3((f.RAPM3 || {}).rho)}.</p>
      <p><b>Leakage.</b> DARKO and LEBRON season values are season-end, so they are leak-free only for predicting t+1 from t, which is all this page does. BOOKER row t is trained on t−2..t.
      BOOKER-PROJ is walk-forward (trained only on earlier seasons).</p>
      <p><b>Not included.</b> ${B.epmLoaded ? "" : "EPM: Dunks &amp; Threes doesn't serve its data to scripts. To add it, save a CSV as <code>full_model/rapm/cache/epm_history.csv</code> with columns <code>player, season, metric, off, def</code> (season = the year the season ends) and rerun <code>python benchmarks.py</code>; every table picks it up. "}
      RAPTOR, BPM 2.0 and RPM aren't in the cache.</p>
      <p><b>Publishing.</b> Only aggregates are shown. Other models' player-level values are third-party data and are never shown here.</p>
      <p class="result-note">Built ${B.generated} by <code>full_model/rapm/benchmarks.py</code>; point-in-time tables from <code>compare_darko.py</code>.</p></div>`;
  }

  /* ------------------------------------------------------------ render */
  window.renderBenchmarks = function () {
    const body = $("#bm-body");
    if (B) return;
    body.innerHTML = `<p class="lede">Loading…</p>`;
    load().then((d) => {
      if (!d) { body.innerHTML = `<p class="lede">Benchmarks unavailable (data/benchmarks.js missing).</p>`; return; }
      B = d;
      body.innerHTML = summary() + scorecard() + headToHead() + bySeason() + subgroups() +
        `<div class="breakdown-grid">${horizon()}${topN()}</div>` + odSplit() + odFix() +
        `<div class="breakdown-grid">${stickiness()}${team()}</div>` + disagree() + similarity() + pointInTime() + notes();
      forest("#bm-forest-rapm", B.forward.targets.T_rapm.by);
      forest("#bm-forest-pm", B.forward.targets.T_pm.by);
      seasonChart(); horizonChart(); odFixCharts();
    });
  };
})();
