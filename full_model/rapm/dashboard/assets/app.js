/* BOOKER WAA dashboard ---------------------------------------------------- */
(function () {
  "use strict";
  const D = window.BOOKER;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const seasonLabel = (s) => `${s - 1}-${String(s).slice(2)}`;
  const fmt = (v, d = 1) => (v == null || isNaN(v) ? "\u2013" : Number(v).toFixed(d));
  const signed = (v, d = 1) => (v > 0 ? "+" : "") + fmt(v, d);
  const money = (v) => {
    if (v == null || isNaN(v)) return "\u2013";
    const n = Math.round(v), sign = n < 0 ? "-" : "", a = Math.abs(n);
    if (a >= 1e6) return sign + "$" + (a / 1e6).toFixed(2) + "M";
    return sign + "$" + a.toLocaleString();
  };
  const teamName = (ab) => D.teamNames[ab] || ab;
  const MAX_TRADE_ASSETS = 6;
  const latest = Math.max.apply(null, D.seasons);
  // last full (non-projection) season -- the leaderboard's default view
  const _fullSeasons = D.players.filter((p) => !p.predictive).map((p) => p.season);
  const lastFull = _fullSeasons.length ? Math.max.apply(null, _fullSeasons) : latest;
  // Every season dropdown defaults to the last *played* season (not a projection
  // year and not "All"). Reads the select's own numeric options; falls back to the
  // max available season if lastFull isn't among them.
  function defaultSeason(sel) {
    const nums = Array.from(sel.options).map((o) => Number(o.value)).filter((n) => !isNaN(n));
    if (!nums.length) return;
    sel.value = String(nums.includes(lastFull) ? lastFull : Math.max.apply(null, nums));
  }
  // Forward-facing pages lead with the UPCOMING season's projection when one
  // exists (the product's headline is the forecast, not the retrospective).
  function defaultProjSeason(sel) {
    const nums = Array.from(sel.options).map((o) => Number(o.value)).filter((n) => !isNaN(n));
    if (!nums.length) return;
    const proj = lastFull + 1;
    sel.value = String(nums.includes(proj) ? proj
      : nums.includes(lastFull) ? lastFull : Math.max.apply(null, nums));
  }

  /* ---- savant-style percentile color + skill / value rendering --------- */
  // diverging ramp: low percentile = cool blue, mid = grey, high = warm red
  function pctColor(p, alpha) {
    p = Math.max(0, Math.min(100, p));
    const lo = [60, 110, 165], mid = [200, 196, 168], hi = [165, 42, 38];
    const lerp = (a, b, t) => Math.round(a + (b - a) * t);
    let c;
    if (p < 50) { const t = p / 50; c = lo.map((v, i) => lerp(v, mid[i], t)); }
    else { const t = (p - 50) / 50; c = mid.map((v, i) => lerp(v, hi[i], t)); }
    return alpha == null ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
  }
  const hasSkills = (p) => !!(p && p.skills && Object.keys(p.skills).length > 0);
  // true-skill value formatting: "pct" skills store a 0-1 rate (shown x100); others a number
  function fmtSkillVal(s) {
    if (s == null || s.val == null) return "—";
    return s.fmt === "pct" ? (s.val * 100).toFixed(1) + "%" : signed(s.val, 1);
  }
  function fmtSkillRaw(s) {
    if (s == null || s.raw == null) return null;
    return s.fmt === "pct" ? (s.raw * 100).toFixed(1) + "%" : fmt(s.raw, 1);
  }
  function skillTitle(s) {
    const r = fmtSkillRaw(s);
    return `${s.pct}th pctile` + (r != null ? ` · raw ${r}` : "");
  }
  function renderSkillProfile(row) {
    const note = $("#skill-season-note");
    if (!hasSkills(row)) {
      if (note) note.textContent = "";
      $("#skill-bars").innerHTML = `<p class="result-note">No true-skill profile for this player-season (needs 500+ minutes).</p>`;
      return;
    }
    if (note) note.textContent = row.predictive ? "projected skills" : "";
    const order = SKILL_ORDER;
    const rows = order.filter((k) => row.skills[k]).map((k) => {
      const s = row.skills[k];
      return `<div class="skill-row" title="${skillTitle(s)}">` +
        `<span class="skill-name">${s.label}</span>` +
        `<span class="skill-track"><span class="skill-fill" style="width:${s.pct}%;background:${pctColor(s.pct)}"></span></span>` +
        `<span class="skill-val">${fmtSkillVal(s)}</span>` +
        `<span class="skill-pct" style="color:${pctColor(s.pct)}">${s.pct}</span>` +
        `</div>`;
    }).join("");
    $("#skill-bars").innerHTML = rows;
  }
  // ---- head-to-head player comparison (full true-skill profile) ----
  const SKILL_ORDER = ["offense", "defense", "def_interior", "def_perimeter", "three_pct", "rim_finish", "efficiency",
    "shot_making", "free_throw", "self_creation", "off_gravity", "on_gravity", "playmaking",
    "creation", "foul_draw", "ball_security", "rebounding", "steals", "rim_protect",
    "discipline", "rim_contest", "perimeter_contest", "rim_deterrence", "make_limiting",
    "shot_difficulty", "usage"];
  // the comparison player's row for the SAME season as the one being viewed (e.g. both
  // 2026-27); if he has no profile that season, his latest REAL season with one
  function profileSeasonFor(pid, season) {
    const ss = D.players.filter((p) => p.pid === pid && hasSkills(p)).sort((a, b) => a.season - b.season);
    if (!ss.length) return null;
    const same = season != null && ss.find((s) => s.season === season);
    if (same) return same;
    const rev = [...ss].reverse();
    return rev.find((s) => !s.predictive && s.skills.playmaking) || rev.find((s) => !s.predictive) || rev[0];
  }
  // shared searchable player-name index (compare box + trajectory adder)
  let _cmpByName = null;
  function ensureNameIndex() {
    if (_cmpByName) return _cmpByName;
    _cmpByName = {};
    const seen = {};
    D.players.forEach((p) => {
      if (!p.player) return;
      _cmpByName[p.player.toLowerCase()] = p.pid;
      seen[p.player] = 1;
    });
    const dl = $("#cmp-datalist");
    if (dl) dl.innerHTML = Object.keys(seen).sort().map((nm) => `<option value="${nm}"></option>`).join("");
    return _cmpByName;
  }
  let cmpInit = false, curProfRow = null;
  function setupCompare(rowA) {
    curProfRow = rowA;
    const sel = $("#skill-compare");
    if (!sel) return;
    if (!cmpInit) {
      cmpInit = true;
      ensureNameIndex();  // searchable input + datalist (a 1100-option select is unusable)
      const go = () => {
        const q = sel.value.trim().toLowerCase();
        if (!q || !curProfRow) { renderSkillProfile(curProfRow); return; }
        const bpid = _cmpByName[q];
        if (bpid == null) return;                       // keep typing
        const rowB = profileSeasonFor(bpid, curProfRow.season);
        rowB ? renderCompareProfile(curProfRow, rowB) : renderSkillProfile(curProfRow);
      };
      sel.addEventListener("change", go);
      sel.addEventListener("search", go);               // clearing the field resets
    }
    sel.value = "";
  }
  function renderCompareProfile(a, b) {
    const note = $("#skill-season-note");
    if (note) note.textContent = `${a.player} (${seasonLabel(a.season)}) vs ${b.player} (${seasonLabel(b.season)}) · true-skill, winner bold`;
    const gradeRow = (a.grade != null && b.grade != null) ?
      `<div class="cmp-row cmp-grade"><span class="cmp-a ${a.grade >= b.grade ? "win" : ""}">${a.gradeLetter} ${a.grade}</span>` +
      `<span class="cmp-lab">GRADE</span><span class="cmp-b ${b.grade >= a.grade ? "win" : ""}">${b.gradeLetter} ${b.grade}</span></div>` : "";
    const rows = SKILL_ORDER.filter((k) => (a.skills && a.skills[k]) || (b.skills && b.skills[k])).map((k) => {
      const sa = a.skills && a.skills[k], sb = b.skills && b.skills[k];
      const lab = (sa || sb).label;
      const pa = sa ? sa.pct : -1, pb = sb ? sb.pct : -1;
      const aw = sa && sb && pa >= pb, bw = sa && sb && pb >= pa;
      return `<div class="cmp-row">` +
        `<span class="cmp-a ${aw ? "win" : ""}" style="color:${sa ? pctColor(pa) : "#bbb"}" title="${sa ? skillTitle(sa) : "—"}">${sa ? fmtSkillVal(sa) : "—"}</span>` +
        `<span class="cmp-lab">${lab}</span>` +
        `<span class="cmp-b ${bw ? "win" : ""}" style="color:${sb ? pctColor(pb) : "#bbb"}" title="${sb ? skillTitle(sb) : "—"}">${sb ? fmtSkillVal(sb) : "—"}</span></div>`;
    }).join("");
    $("#skill-bars").innerHTML =
      `<div class="cmp-head"><span>${a.player}</span><span></span><span>${b.player}</span></div>` + gradeRow + rows;
  }
  function vbar(label, val, max, color, fmtFn) {
    const w = Math.max(0, Math.min(100, (Math.abs(val) / max) * 100));
    return `<div class="vderiv-row"><span class="vderiv-k">${label}</span>` +
      `<span class="vderiv-track"><span class="vderiv-fill" style="width:${w}%;background:${color}"></span></span>` +
      `<span class="vderiv-v">${fmtFn(val)}</span></div>`;
  }
  function renderValueDerivation(row) {
    if (!row) { $("#value-derivation").innerHTML = ""; return; }
    const off = row.waaOff != null ? row.waaOff : 0;
    const def = row.waaDef != null ? row.waaDef : 0;
    const tot = row.waaModel != null ? row.waaModel : row.waa;
    const booker = row.bookerScore;
    const tv = row.trueValue != null ? row.trueValue : row.fairAav2026;
    const mkt = row.marketAav2026;
    const wmax = Math.max(2, Math.abs(off), Math.abs(def), Math.abs(tot));
    let html = `<div class="vderiv-sec">Two-way value (${seasonLabelFull(row.season)})</div>`;
    html += vbar("Offense WAA", off, wmax, pctColor(off >= 0 ? 72 : 28), (v) => signed(v, 1));
    html += vbar("Defense WAA", def, wmax, pctColor(def >= 0 ? 72 : 28), (v) => signed(v, 1));
    html += vbar("Total WAA", tot, wmax, COL.ink, (v) => signed(v, 1));
    if (booker != null) {
      html += `<div class="vderiv-sec">Skill rate &amp; value</div>`;
      html += `<div class="vderiv-line"><span>BOOKER <em>(+/- per 100 poss, avg starting-caliber context, usage → optimum)</em></span><b>${signed(booker, 1)}</b></div>`;
      if (row.projNext != null) {
        const d = row.projNext - (row.bfTot100 != null ? row.bfTot100 : booker);
        html += `<div class="vderiv-line"><span>BOOKER-PROJ <em>(next-season forecast: skills + form + aging)</em></span>` +
          `<b>${signed(row.projNext, 1)} <span class="${d >= 0 ? "pos" : "neg"}" style="font-size:11px">(${signed(d, 1)})</span></b></div>`;
      }
    }
    if (tv != null) {
      html += `<div class="vderiv-line"><span>True Value <em>(skill-based fair AAV)</em></span><b>${money(tv)}</b></div>`;
      if (mkt != null) {
        html += `<div class="vderiv-line"><span>Actual contract</span><b>${money(mkt)}</b></div>`;
        const surp = tv - mkt;
        html += `<div class="vderiv-line"><span>Surplus</span><b class="${surp >= 0 ? "pos" : "neg"}">${money(surp)}</b></div>`;
      }
    }
    if (row.role) {
      const rl = row.role;
      const over = rl.misuse > 1.5, under = rl.misuse < -1.5;
      const verdict = over ? "over-used — worth more in a smaller, more selective role"
        : under ? "under-used — efficient enough to carry more"
        : "used about right";
      html += `<div class="vderiv-sec">Usage fit <em>(skill curve — what he'd be worth used properly)</em></div>`;
      html += `<div class="vderiv-line"><span>Usage now → optimal</span><b>${rl.usage.toFixed(0)}% → ${rl.optUsage.toFixed(0)}%</b></div>`;
      html += `<div class="vderiv-line"><span>TS% at that role</span><b>${(rl.tsNow * 100).toFixed(1)} → ${(rl.tsOpt * 100).toFixed(1)}</b></div>`;
      html += `<div class="vderiv-line"><span class="${over ? "neg" : under ? "pos" : ""}">${verdict}</span>` +
        `<b class="${rl.upside >= 0 ? "pos" : "neg"}">${signed(rl.upside, 1)}/100</b></div>`;
    }
    if (row.clutch) {
      const c = row.clutch, d = 100 * (c.tsC - c.tsN);
      const read = d > 1 ? "rises when it tightens" : d < -5 ? "big efficiency drop under the heaviest defense"
        : "league-typical dip (primary options absorb the hardest shots)";
      html += `<div class="vderiv-sec">Crunch time <em>(last 5 min of a ≤5-pt game, pooled 2018-25)</em></div>`;
      html += `<div class="vderiv-line"><span>Clutch volume</span><b>${c.tsaC} true-shot att</b></div>`;
      html += `<div class="vderiv-line"><span>TS% normal → clutch</span>` +
        `<b>${(100 * c.tsN).toFixed(1)} → ${(100 * c.tsC).toFixed(1)} <span class="${d >= 0 ? "pos" : "neg"}">(${d >= 0 ? "+" : ""}${d.toFixed(1)})</span></b></div>`;
      html += `<div class="vderiv-line"><span>${read}</span><b title="league average clutch TS delta is −1.4; the game itself gets ~5 pts/100 harder">lg −1.4</b></div>`;
    }
    $("#value-derivation").innerHTML = html;
  }
  // skill percentile trajectories across a player's seasons
  const TRAJ_KEYS = [["offense", "Offense", "#7a2820"], ["defense", "Defense", "#2f5d34"],
    ["shot_making", "Shot-Making", "#241c12"], ["efficiency", "True eFG%", "#b8860b"],
    ["three_pct", "True 3P%", "#4a6fa5"], ["playmaking", "Playmaking", "#8a5a44"]];
  function renderSkillTrajectory(seasons) {
    destroy("skilltraj");
    const ws = seasons.filter((s) => hasSkills(s));
    const panel = $("#skill-traj-panel");
    if (ws.length < 2) { if (panel) panel.style.display = "none"; return; }
    if (panel) panel.style.display = "";
    const labels = ws.map((s) => seasonLabelFull(s.season));
    const datasets = TRAJ_KEYS.map(([k, lab, c]) => ({
      label: lab, data: ws.map((s) => (s.skills[k] ? s.skills[k].pct : null)),
      borderColor: c, backgroundColor: c, borderWidth: 2, pointRadius: 2, tension: .25, spanGaps: true,
    }));
    charts.skilltraj = new Chart($("#skill-traj-chart"), {
      type: "line", data: { labels, datasets },
      options: { maintainAspectRatio: false,
        plugins: { legend: { position: "bottom", labels: { boxWidth: 12, usePointStyle: true } } },
        scales: { y: { min: 0, max: 100, title: { display: true, text: "percentile vs league" }, grid: { color: COL.grid } },
          x: { grid: { display: false } } } },
    });
  }

  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 12;
  Chart.defaults.color = "#888888";
  const COL = { ink: "#222222", accent: "#ed713a", pos: "#3d8a3d", neg: "#d0352b",
               grey: "#8b8b8b", grid: "#e1e1e1", paper: "#ffffff" };
  const seasonLabelFull = (s) => `${s - 1}-${String(s).slice(2)}`;

  /* ---- view router ----------------------------------------------------- */
  const charts = {};
  const chartGrid = () => document.body.classList.contains("creme") ? "rgba(0,0,0,.09)" : "rgba(233,237,242,.07)";
  function destroy(id) { if (charts[id]) { charts[id].destroy(); delete charts[id]; } }
  function showView(name) {
    $$(".view").forEach((v) => (v.hidden = v.id !== "view-" + name));
    $$(".tab").forEach((t) => t.classList.toggle("is-active", t.dataset.view === name));
    window.scrollTo({ top: 0 });
  }
  let backView = "leaderboard";        // where the player card's Back button returns to
  /* ---- URL per page: #/view, #/player/<pid>, #/team/<AB>/<tab>, #/match/<id>/<tab>, #/fantasy/<tab>.
     Every page change pushes a history entry, so the browser Back button returns to the last page.
     A child of the current address (#/fantasy -> #/fantasy/draft) replaces instead of stacking. */
  let ROUTING = false;
  function nav(h) {
    if (ROUTING || location.hash === h) return;
    const cur = location.hash, replace = cur && h.startsWith(cur + "/");
    try { history[replace ? "replaceState" : "pushState"](null, "", h); } catch (e) { /* file:// */ }
  }
  window.bookerNav = nav;
  function route() {
    const h = decodeURIComponent(location.hash || "");
    ROUTING = true;
    try {
      if (h.startsWith("#explore=")) { routeView("explore"); return; }
      const p = h.replace(/^#\/?/, "").split("/").filter(Boolean);
      if (!p.length) routeView("matches");
      else if (p[0] === "player") openPlayer(+p[1]);
      else if (p[0] === "team") { openTeam(p[1]); if (p[2] && p[2] !== TS.tab) { TS.tab = p[2]; renderTeamTab(); } }
      else if (p[0] === "match") {
        const gi = FM.games.findIndex((g) => String(g.id) === p[1]);
        if (gi >= 0) { openMatch(gi); if (p[2] && p[2] !== FM.mtab) { FM.mtab = p[2]; renderMatchTabs(); } } else routeView("matches");
      } else if (p[0] === "fantasy") { if (p[1] && window.fxSetView) window.fxSetView(p[1]); routeView("fantasy"); }
      else if ($("#view-" + p[0])) routeView(p[0]);
      else routeView("matches");
    } finally { ROUTING = false; }
  }
  window.addEventListener("popstate", route);
  function routeView(v) {
    backView = v;
    nav("#/" + v);
    showView(v);
    if (v === "matches") renderMatches();
    if (v === "standings") renderStandings();
    if (v === "teams") renderTeamsGrid();
    if (v === "more") renderMore();
    if (v === "forecast") renderForecast();
    if (v === "trade") { renderTrade(); if (window.renderTradeFinder) window.renderTradeFinder(); }
    if (v === "lineup") renderLineup();
    if (v === "trajectory") renderTrajectory();
    if (v === "gameodds") renderGameOdds();
    if (v === "leaders") renderLeaders();
    if (v === "draft") renderDraft();
    if (v === "fantasy" && window.renderFantasy) window.renderFantasy();
    if (v === "explore" && window.renderExplore) window.renderExplore();
    if (v === "wowy" && window.renderWowy) window.renderWowy();
    if (v === "matchups") renderMatchup();
    if (v === "diagnostics") renderDiagnostics();
    if (v === "benchmarks" && window.renderBenchmarks) window.renderBenchmarks();
    if (v === "method") renderMethod();
  }
  $("#tabs").addEventListener("click", (e) => {
    const t = e.target.closest(".tab"); if (!t) return;
    routeView(t.dataset.view);
  });

  /* ===================================================================== *
   *  LEADERBOARD
   * ===================================================================== */
  // BOOKER cell with a VISIBLE credible band: scale the rating's sd (impact/100) into
  // BOOKER units (+/- per 100) via the shared scale constant, so a low-minute, prior-
  // driven estimate (wide band) reads differently from a rock-solid one. Flags rows whose
  // band exceeds half their value as LOW CONFIDENCE (e.g. a 651-min Gafford vs Jokic).
  let _bkScale = null;
  function bookerScale() {
    if (_bkScale != null) return _bkScale;
    const rs = D.players.filter((p) => p.bookerScore != null && p.bfTot100 != null && Math.abs(p.bfTot100) > 2)
      .map((p) => p.bookerScore / p.bfTot100).sort((a, b) => a - b);
    _bkScale = rs.length ? rs[Math.floor(rs.length / 2)] : 1.0;
    return _bkScale;
  }
  function bookerCell(r) {
    if (r.bookerScore == null) return "—";
    const band = (r.sdOff != null && r.sdDef != null) ? bookerScale() * Math.hypot(r.sdOff, r.sdDef) : null;
    const lo = band != null && band > 0.5 * Math.abs(r.bookerScore);
    const cls = (r.bookerScore >= 0 ? "pos" : "neg") + (lo ? " lo-conf" : "");
    const tip = "BOOKER: predictive +/- per 100 possessions given average starting-caliber teammates & opponents, usage regressed toward optimum."
      + (band != null ? ` ±${band.toFixed(1)} (1σ band, widens with fewer minutes)`
        + (lo ? " — LOW CONFIDENCE, small sample" : "") : "");
    return `<span class="${cls}" title="${tip}">${signed(r.bookerScore, 1)}`
      + (band != null ? `<span class="ci">±${band.toFixed(1)}</span>` : "") + "</span>";
  }
  const LB_COLS = [
    { key: "_waaRank", label: "#", text: true,
      cell: (r) => `<span class="rankcell" title="rank blends value delivered (WAA) with per-minute quality (BOOKER rate), 50/50 by season z-score">${r._waaRank != null ? r._waaRank : "—"}</span>` },
    { key: "player", label: "Player", text: true, cell: (r) => `<span class="namecell">${r.player}</span>` },
    { key: "team", label: "Team", text: true, cell: (r) => `${ttag(r.team)}` },
    { key: "season", label: "Season", cell: (r) => seasonLabel(r.season) },
    { key: "grade", label: "Grade", text: true,
      cell: (r) => r.grade != null ? `<span class="grade grade-${(r.gradeLetter||"").replace("+","p").replace("-","m")}" title="sticky age-curved team-independent grade">${r.gradeLetter} <small>${r.grade}</small></span>` : "\u2014" },
    { key: "min", label: "Min", cell: (r) => r.min.toLocaleString() },
    { key: "bookerScore", label: "BOOKER", cell: (r) => bookerCell(r) },
    { key: "waaModel", label: "WAA", cell: (r) => waaBar(r) },
    { key: "waaOff", label: "Off", cell: (r) => r.waaOff != null
      ? `<span class="${r.waaOff >= 0 ? "pos" : "neg"}" title="Offensive WAA">${signed(r.waaOff, 1)}</span>` : "\u2014" },
    { key: "waaDef", label: "Def", cell: (r) => r.waaDef != null
      ? `<span class="${r.waaDef >= 0 ? "pos" : "neg"}" title="Defensive WAA">${signed(r.waaDef, 1)}</span>` : "\u2014" },
    { key: "real_pm", label: "Real +/-", cell: (r) => {
        if (r.real_pm == null) return "\u2014";
        const ctx = (r.tm_quality != null && r.opp_quality != null)
          ? ` \u2014 teammates ${signed(r.tm_quality, 1)}, opponents ${signed(r.opp_quality, 1)} (avg on-court rating)` : "";
        return `<span class="${r.real_pm >= 0 ? "pos" : "neg"}" title="Actual on-court net /100 (descriptive; for isolated impact use BOOKER)${ctx}">${signed(r.real_pm, 1)}</span>`;
      } },
    { key: "trueValue", label: "True Value", cell: (r) => (r.trueValue != null ? r.trueValue : r.fairAav2026) != null
      ? `<span title="Skill-based fair AAV: predicted from BOOKER score with the market's age penalty removed.">${money(r.trueValue != null ? r.trueValue : r.fairAav2026)}</span>` : "\u2014" },
    { key: "marketAav2026", label: "Contract", cell: (r) => r.marketAav2026 != null ? money(r.marketAav2026) : "\u2014" },
    { key: "surplus", label: "Surplus", cell: (r) => r.surplus != null
      ? `<span class="${r.surplus >= 0 ? "pos" : "neg"}" title="True Value minus actual contract">${money(r.surplus)}</span>` : "\u2014" },
  ];
  // WAA-column value: ACCUMULATED WAA everywhere. Projection rows used to show a
  // per-1500-min rate ("minutes are speculative"), but year-1 minutes now come
  // from actual roster projections, and the rate ranking floated small-sample
  // bench guys (825-min Paul Reed at #6) over stars. Projected value = rate x
  // projected availability.
  function rv(p) {
    return p.waaModel != null ? p.waaModel : (p.waa || 0);
  }
  // Rank (#): blend of value delivered and per-minute quality -- 0.5·z(WAA) +
  // 0.5·z(BOOKER rate) within each season. Pure accumulated WAA turns a partial
  // season into a durability contest (compilers over injured stars: Mitchell over
  // Giannis); pure rate ignores availability. The blend keeps Jokic/SGA on top and
  // restores injured stars (Giannis, Embiid, Curry) without hiding minutes.
  (function () {
    const by = {};
    D.players.forEach((p) => { (by[p.season] || (by[p.season] = [])).push(p); });
    Object.values(by).forEach((list) => {
      const zs = (vals) => {
        const m = vals.reduce((a, b) => a + b, 0) / vals.length;
        const sd = Math.sqrt(vals.reduce((a, b) => a + (b - m) * (b - m), 0) / vals.length) || 1;
        return (v) => (v - m) / sd;
      };
      const zw = zs(list.map(rv));
      const zr = zs(list.map((p) => p.bookerScore != null ? p.bookerScore : 0));
      list.forEach((p) => {
        p._rankScore = 0.5 * zw(rv(p)) + 0.5 * zr(p.bookerScore != null ? p.bookerScore : 0);
      });
      list.slice().sort((a, b) => b._rankScore - a._rankScore)
          .forEach((p, i) => { p._waaRank = i + 1; });
    });
  })();
  let maxWaa = Math.max.apply(null, D.players.map(rv));
  function waaBar(r) {
    const v = rv(r);
    const w = Math.max(0, (v / maxWaa) * 100);
    const c = v >= 0 ? "pos" : "neg";
    const per = r.predictive ? " projected (at projected minutes)" : "";
    const ci = (r.bfOff100 != null && r.sdOff != null)
      ? ` — rating/100 Off ${signed(r.bfOff100, 1)}±${(1.96 * r.sdOff).toFixed(1)}, Def ${signed(r.bfDef100, 1)}±${(1.96 * r.sdDef).toFixed(1)}` : "";
    return `<span class="bar-cell" title="WAA${per}${ci}"><span class="bar" style="width:${w}%"></span>` +
           `<span class="${c}">${signed(v, 1)}</span></span>`;
  }
  // BookerFormer offense/defense rating per 100 with a 95% credible interval.
  function bfCell(r) {
    if (r.bfOff100 == null || r.sdOff == null) return "—";
    const ci = (v, sd) => `${signed(v, 1)}<span class="ci">±${(1.96 * sd).toFixed(1)}</span>`;
    return `<span title="BookerFormer Bayesian offense / defense rating per 100 possessions, with 95% credible interval. Intervals narrow as a player logs more minutes.">` +
           `${ci(r.bfOff100, r.sdOff)} / ${ci(r.bfDef100, r.sdDef)}</span>`;
  }
  // ---- live season board: the in-progress season shows real games, not the projection ----
  const LIVE_SEASON = (() => { const r = D.players.find((p) => p.live); return r ? r.season : null; })();
  const XPTS = {}, XEXP = {};            // pid -> pre-season expected points/game; full expected line (D.xva)
  if (D.xva && LIVE_SEASON) {
    const C = Object.fromEntries(D.xva.cols.map((c, i) => [c, i]));
    D.xva.rows.forEach((r) => {
      if (r[C.season] !== LIVE_SEASON) return;
      if (r[C.e_pts] != null) XPTS[r[C.pid]] = r[C.e_pts];
      XEXP[r[C.pid]] = { g: r[C.e_g], mpg: r[C.e_mpg], pts: r[C.e_pts], reb: r[C.e_reb], ast: r[C.e_ast], tpm: r[C.e_tpm],
                         stl: r[C.e_stl], blk: r[C.e_blk] };
    });
  }
  // team games played so far (live season) -> share of the 82 still to play
  const TEAM_GP = {};
  (D.games || []).forEach((g) => {
    if (g.season !== LIVE_SEASON || g.type !== "R" || g.hPts == null) return;
    TEAM_GP[g.home] = (TEAM_GP[g.home] || 0) + 1; TEAM_GP[g.away] = (TEAM_GP[g.away] || 0) + 1;
  });
  // 82-GAME PROJECTION: real totals so far + the likely rest of the season. Rest-of-season
  // per-game rates blend what he has done with the pre-season expectation, weighted by games
  // (PACE_K pseudo-games of expectation: early on the expectation dominates, by mid-season
  // his own numbers do). Remaining games = his expected availability x the team's games left.
  // WAA adds BOOKER now x the minutes still to come.
  const PACE_K = 10;
  // derived live fields (sortable keys). In-season BOOKER = pre-season BOOKER + the Kalman
  // filter's move since the opener (the filter runs on the model per-100 scale, so the
  // move is added to the displayed score rather than showing the raw filter state).
  // wins per (BOOKER point x minute): recovered from the projection rows (waa = k*min*BOOKER)
  const KPM = (() => {
    const r = D.players.filter((p) => p.predictive && p.projMin > 500 && p.bookerScore != null && Math.abs(p.bookerScore) > 1 && p.waa != null)
      .map((p) => p.waa / (p.projMin * p.bookerScore)).filter((v) => v > 0).sort((a, b) => a - b);
    return r.length ? r[Math.floor(r.length / 2)] : 0.00012;
  })();
  D.players.forEach((p) => {
    const L = p.live; if (!L) return;
    p._lgp = L.gp; p._lmin = L.min != null ? L.min : Math.round(L.gp * L.mpg);
    p._lmpg = L.mpg; p._lpts = L.pts; p._lreb = L.reb; p._last = L.ast; p._ltpm = L.tpm; p._lfg = L.fg;
    p._lpm = L.pm100; p._lpmTot = L.pm; p._lgr = L.gameRating;
    p._ldelta = (L.ratingNow != null && L.ratingOpen != null) ? L.ratingNow - L.ratingOpen : null;
    // live-only rows (rookies/call-ups with no projection): the prior is the filter's own
    // opening value (replacement-level start), the "now" its current state
    p._lpre = p.bookerScore != null ? p.bookerScore : L.ratingOpen;
    p._lnow = p._lpre != null ? p._lpre + (p._ldelta || 0) : null;
    p._lxpts = XPTS[p.pid] != null ? L.pts - XPTS[p.pid] : null;
    // WAA so far = minutes played x BOOKER now; off/def keep the pre-season split, with any
    // gap to BOOKER now (in-season move + rounding of the hybrid parts) shared evenly so
    // Off + Def always equals WAA
    // 82-game projection (see PACE_K)
    {
      const X = XEXP[p.pid] || {}, tgp = Math.max(TEAM_GP[p.team] || 0, L.gp), left = Math.max(0, 82 - tgp) / 82;
      const avail = X.g != null ? X.g / 82 : (tgp ? L.gp / tgp : 1);
      const rg = 82 * left * Math.min(1, avail);
      const bl = (act, ex) => ex == null ? act : (L.gp * act + PACE_K * ex) / (L.gp + PACE_K);
      const fin = (act, ex) => (L.gp * act + rg * bl(act, ex)) / Math.max(1e-9, L.gp + rg);
      p._pgp = L.gp + rg; p._pmpg = fin(L.mpg, X.mpg); p._ppts = fin(L.pts, X.pts); p._preb = fin(L.reb, X.reb);
      p._past = fin(L.ast, X.ast); p._ptpm = fin(L.tpm, X.tpm);
      p._prem = rg * bl(L.mpg, X.mpg);                  // minutes still to come
      p._pxpts = XPTS[p.pid] != null ? p._ppts - XPTS[p.pid] : null;
    }
    if (p._lnow != null) {
      p._lwaa = KPM * p._lmin * p._lnow;
      // exact split: each half moves by the filter's own offense / defense change since the
      // opener (L.nowO/openO, L.nowD/openD); any leftover gap to BOOKER now (rounding of the
      // hybrid parts) is shared evenly so Off + Def still equals WAA
      const has = p.bookerOff != null && p.bookerDef != null;
      const exact = L.nowO != null && L.openO != null && L.nowD != null && L.openD != null;
      let o = has ? p.bookerOff : (exact ? L.openO : 0), d = has ? p.bookerDef : (exact ? L.openD : 0);
      if (exact) { o += L.nowO - L.openO; d += L.nowD - L.openD; }
      const half = (p._lnow - o - d) / 2;
      o += half; d += half;
      p._lsplit = exact ? "exact" : "approx";
      p._loff = o; p._ldef = d;                       // explore.js: live offense / defense now
      p._lwaaO = KPM * p._lmin * o; p._lwaaD = KPM * p._lmin * d;
      p._pwaa = p._lwaa + KPM * p._prem * p._lnow;
      p._pwaaO = p._lwaaO + KPM * p._prem * o; p._pwaaD = p._lwaaD + KPM * p._prem * d;
    }
  });
  const sgn = (v, d) => v == null ? "\u2014" : `<span class="${v >= 0 ? "pos" : "neg"}">${signed(v, d)}</span>`;
  const n1 = (v) => v == null ? "\u2014" : (+v).toFixed(1);
  const LIVE_COLS = [
    { key: "_lrank", label: "#", text: true, cell: (r) => `<span class="rankcell" title="rank by in-season BOOKER">${r._lrank != null ? r._lrank : "\u2014"}</span>` },
    LB_COLS[1], LB_COLS[2],
    { key: "_lgp", label: "GP", cell: (r) => r._lgp },
    { key: "_lmpg", label: "MPG", cell: (r) => n1(r._lmpg) },
    { key: "_lpts", label: "PTS", cell: (r) => n1(r._lpts) },
    { key: "_lxpts", label: "vs xPTS", cell: (r) => r._lxpts == null ? "\u2014"
      : `<span class="${r._lxpts >= 0 ? "pos" : "neg"}" title="points/game minus the pre-season expectation (${n1(XPTS[r.pid])})">${signed(r._lxpts, 1)}</span>` },
    { key: "_lreb", label: "REB", cell: (r) => n1(r._lreb) },
    { key: "_last", label: "AST", cell: (r) => n1(r._last) },
    { key: "_ltpm", label: "3PM", cell: (r) => n1(r._ltpm) },
    { key: "_lfg", label: "FG%", cell: (r) => r._lfg == null ? "\u2014" : (100 * r._lfg).toFixed(1) },
    { key: "_lpm", label: "Real +/-", cell: (r) => r._lpm == null ? "\u2014"
      : `<span class="${r._lpm >= 0 ? "pos" : "neg"}" title="on-court net per 100 possessions this season (descriptive); total ${r._lpmTot != null ? signed(r._lpmTot, 0) : "\u2014"}">${signed(r._lpm, 1)}</span>` },
    { key: "_lgr", label: "Game rtg", cell: (r) => r._lgr != null ? r._lgr.toFixed(1) : "\u2014" },
    { key: "_lpre", label: "Preseason", cell: (r) => r._lpre == null ? "\u2014"
      : `<span title="pre-season BOOKER projection (the prior)">${signed(r._lpre, 1)}</span>` },
    { key: "_lnow", label: "BOOKER now", cell: (r) => r._lnow == null ? "\u2014"
      : `<span class="${r._lnow >= 0 ? "pos" : "neg"}" title="pre-season BOOKER + the in-season filter's move since opening night"><b>${signed(r._lnow, 1)}</b></span>` },
    { key: "_ldelta", label: "\u0394 vs prior", cell: (r) => r._ldelta == null ? "\u2014"
      : `<span class="${r._ldelta >= 0 ? "pos" : "neg"}" title="how far real games have moved him from his pre-season prior">${signed(r._ldelta, 2)}</span>` },
    { key: "_lwaa", label: "WAA", cell: (r) => r._lwaa == null ? "\u2014"
      : `<span class="${r._lwaa >= 0 ? "pos" : "neg"}" title="wins above average so far: minutes played x BOOKER now (full-season projection ${r.waa != null ? signed(r.waa, 1) : "\u2014"})">${signed(r._lwaa, 2)}</span>` },
    { key: "_lwaaO", label: "Off", cell: (r) => r._lwaaO == null ? "\u2014" : `<span class="${r._lwaaO >= 0 ? "pos" : "neg"}" title="offensive WAA so far (${r._lsplit === "exact" ? "in-season offense/defense split" : "pre-season split"})">${signed(r._lwaaO, 2)}</span>` },
    { key: "_lwaaD", label: "Def", cell: (r) => r._lwaaD == null ? "\u2014" : `<span class="${r._lwaaD >= 0 ? "pos" : "neg"}" title="defensive WAA so far (${r._lsplit === "exact" ? "in-season offense/defense split" : "pre-season split"})">${signed(r._lwaaD, 2)}</span>` },
    LB_COLS.find((c) => c.key === "trueValue"), LB_COLS.find((c) => c.key === "marketAav2026"), LB_COLS.find((c) => c.key === "surplus"),
  ];
  // column order: identity, then the model block (Game rtg .. Def), Real +/-, box stats, value
  (function () {
    const order = ["_lrank", "player", "team", "_lgr", "_lpre", "_lnow", "_ldelta", "_lwaa", "_lwaaO", "_lwaaD", "_lpm",
                   "_lgp", "_lmpg", "_lpts", "_lxpts", "_lreb", "_last", "_ltpm", "_lfg", "trueValue", "marketAav2026", "surplus"];
    const by = Object.fromEntries(LIVE_COLS.map((c) => [c.key, c]));
    if (order.length === LIVE_COLS.length && order.every((k) => by[k])) LIVE_COLS.splice(0, LIVE_COLS.length, ...order.map((k) => by[k]));
  })();
  (function () {
    D.players.filter((p) => p._lnow != null).sort((a, b) => b._lnow - a._lnow).forEach((p, i) => { p._lrank = i + 1; });
  })();
  const PACE_SWAP = { _lgp: ["_pgp", "GP", 0], _lmpg: ["_pmpg", "MPG", 1], _lpts: ["_ppts", "PTS", 1], _lreb: ["_preb", "REB", 1],
    _last: ["_past", "AST", 1], _ltpm: ["_ptpm", "3PM", 1] };
  const PACE_COLS = LIVE_COLS.map((c) => {
    const sw = PACE_SWAP[c.key];
    if (sw) return { key: sw[0], label: sw[1], cell: (r) => r[sw[0]] == null ? "\u2014" : (+r[sw[0]]).toFixed(sw[2]) };
    if (c.key === "_lxpts") return { key: "_pxpts", label: "vs xPTS", cell: (r) => r._pxpts == null ? "\u2014"
      : `<span class="${r._pxpts >= 0 ? "pos" : "neg"}" title="projected season points/game minus the pre-season expectation">${signed(r._pxpts, 1)}</span>` };
    if (c.key === "_lwaa" || c.key === "_lwaaO" || c.key === "_lwaaD") {
      const k = c.key.replace("_l", "_p"), lab = c.label;
      return { key: k, label: lab, cell: (r) => r[k] == null ? "\u2014" : `<span class="${r[k] >= 0 ? "pos" : "neg"}" title="projected 82-game total: so far + BOOKER now x minutes still to come">${signed(r[k], 1)}</span>` };
    }
    return c;
  });
  let liveMode = "sofar";                  // "sofar" | "pace"
  const isLiveView = () => LIVE_SEASON != null && +$("#f-season").value === LIVE_SEASON;
  const lbSort = { key: "_waaRank", dir: 1 };   // default: blended value+rate rank (see #)

  function lbFilter() {
    const season = $("#f-season").value;
    const team = $("#f-team").value;
    const q = $("#f-search").value.trim().toLowerCase();
    const mn = +$("#f-minutes").value;
    const live = isLiveView() && liveMode !== "pre";
    let rows = live ? D.players.filter((p) => p.live && p._lmin >= mn)   // real minutes so far
                    : D.players.filter((p) => p.min >= mn && (!isLiveView() || p.modelType !== "live"));
    // season filter always applies (search is scoped to the selected season; pick
    // "All seasons" to search across every year). Team is optional, so search still
    // works with no team selected.
    if (season !== "all") rows = rows.filter((p) => p.season === +season);
    if (team) rows = rows.filter((p) => p.team === team);
    if (q) rows = rows.filter((p) => (p.player || "").toLowerCase().includes(q));
    rows.sort((a, b) => {
      let A = a[lbSort.key], B = b[lbSort.key];
      if (lbSort.key === "waaModel") { A = rv(a); B = rv(b); }   // WAA (rate for projections)
      if (A == null && B == null) return 0;
      if (A == null) return 1;
      if (B == null) return -1;
      const c = typeof A === "string" ? A.localeCompare(B) : A - B;
      return c * lbSort.dir;
    });
    return rows;
  }
  function renderLB() {
    const rows = lbFilter();
    // forward-facing header: make it explicit when the board is a projection
    const sv = +$("#f-season").value;
    const live = isLiveView() && liveMode !== "pre";
    const COLS = live ? (liveMode === "pace" ? PACE_COLS : LIVE_COLS) : LB_COLS;
    const tg = $("#lb-live-toggle");
    if (tg) {
      tg.hidden = !isLiveView();
      tg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.m === liveMode));
    }
    const head = $("#view-leaderboard .page-head");
    if (head) {
      head.textContent = live ? (liveMode === "pace" ? `${seasonLabel(sv)} \u00b7 82-game projection` : `${seasonLabel(sv)} so far \u00b7 real games`)
        : (!isNaN(sv) && sv > lastFull)
        ? (isLiveView() ? `${seasonLabel(sv)} \u00b7 preseason projection (BOOKER-PROJ)` : `Projected Player Value · ${seasonLabel(sv)} (BOOKER-PROJ)`)
        : "Player Wins Above Average";
    }
    const thead = $("#lb-table thead");
    thead.innerHTML = "<tr>" + COLS.map((c) => {
      const arr = lbSort.key === c.key ? `<span class="arrow">${lbSort.dir < 0 ? "\u25BC" : "\u25B2"}</span>` : "";
      return `<th class="${c.text ? "col-text" : ""}" data-key="${c.key}">${c.label}${arr}</th>`;
    }).join("") + "</tr>";
    const tb = $("#lb-table tbody");
    tb.innerHTML = rows.slice(0, 400).map((r) =>
      `<tr class="clickable" data-pid="${r.pid}" data-season="${r.season}">` +
      COLS.map((c) => `<td class="${c.text ? "col-text" : ""}">${c.cell(r)}</td>`).join("") +
      "</tr>").join("");
    $("#lb-note").textContent = `${rows.length.toLocaleString()} ${live ? "players" : "player-seasons"}` +
      (rows.length > 400 ? " \u00b7 top 400" : "");
  }
  $("#lb-table thead").addEventListener("click", (e) => {
    const th = e.target.closest("th"); if (!th) return;
    const k = th.dataset.key;
    if (lbSort.key === k) lbSort.dir *= -1;
    else {
      lbSort.key = k;
      lbSort.dir = (k === "player" || k === "team" || k === "modelType" || k === "_waaRank" || k === "_lrank") ? 1 : -1;
    }
    renderLB();
  });
  $("#lb-table tbody").addEventListener("click", (e) => {
    const tr = e.target.closest("tr"); if (!tr) return;
    openPlayer(+tr.dataset.pid);
  });
  ["#f-team", "#f-search"].forEach((s) =>
    $(s).addEventListener("input", renderLB));
  $("#lb-live-toggle").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    liveMode = b.dataset.m;
    if (liveMode === "pre") {                            // the projection board: its own rank + minutes
      if (!LB_COLS.some((c) => c.key === lbSort.key)) { lbSort.key = "_waaRank"; lbSort.dir = 1; }
      if (+$("#f-minutes").value < 250) { $("#f-minutes").value = 250; $("#f-minutes-val").textContent = "250"; }
      renderLB(); return;
    }
    if (+$("#f-minutes").value > 100) { $("#f-minutes").value = 0; $("#f-minutes-val").textContent = "0"; }
    const keys = (liveMode === "pace" ? PACE_COLS : LIVE_COLS).map((c) => c.key);
    if (!keys.includes(lbSort.key)) {                    // carry the sort across (pts <-> projected pts)
      const pair = Object.entries(PACE_SWAP).find(([l, [pk]]) => l === lbSort.key || pk === lbSort.key);
      const ww = { _lwaa: "_pwaa", _lwaaO: "_pwaaO", _lwaaD: "_pwaaD", _lxpts: "_pxpts" };
      const inv = Object.fromEntries(Object.entries(ww).map(([a, b]) => [b, a]));
      lbSort.key = pair ? (liveMode === "pace" ? pair[1][0] : pair[0]) : (liveMode === "pace" ? ww[lbSort.key] : inv[lbSort.key]) || "_lrank";
    }
    renderLB();
  });
  // the live board and the model boards use different columns: keep the sort key valid
  // and drop the minutes floor to the live default when entering the live season
  $("#f-season").addEventListener("input", () => {
    const live = isLiveView() && liveMode !== "pre", keys = (live ? (liveMode === "pace" ? PACE_COLS : LIVE_COLS) : LB_COLS).map((c) => c.key);
    if (!keys.includes(lbSort.key)) { lbSort.key = live ? "_lrank" : "_waaRank"; lbSort.dir = 1; }
    if (live && +$("#f-minutes").value > 100) { $("#f-minutes").value = 0; $("#f-minutes-val").textContent = "0"; }
    renderLB();
  });
  $("#f-minutes").addEventListener("input", (e) => {
    $("#f-minutes-val").textContent = e.target.value; renderLB();
  });

  function initFilters() {
    $("#f-season").innerHTML = `<option value="all">All seasons</option>` +
      D.seasons.slice().reverse().map((s) => `<option value="${s}">${seasonLabel(s)}</option>`).join("");
    // land on the upcoming season's projections (forward-facing default)
    $("#f-season").value = String(D.seasons.includes(lastFull + 1) ? lastFull + 1 : lastFull);
    if (isLiveView()) {                      // live season: real games, ranked by in-season BOOKER
      lbSort.key = "_lrank"; lbSort.dir = 1;
      $("#f-minutes").value = 0; $("#f-minutes-val").textContent = "0";
    }
    const teams = Array.from(new Set(D.players.map((p) => p.team))).sort();
    $("#f-team").innerHTML = `<option value="">All teams</option>` +
      teams.map((t) => `<option value="${t}">${t} \u2014 ${teamName(t)}</option>`).join("");
  }

  /* ===================================================================== *
   *  PLAYER
   * ===================================================================== */
  $("#player-back").addEventListener("click", () => routeView(backView));
  // Bible-grounded one-line scouting read from the DNA style percentiles.
  const AXIS_STRONG = {
    "Shooting": "elite floor-spacer", "Rim / Interior": "interior anchor",
    "Playmaking": "high-level creator", "Ball Dominance": "primary on-ball engine",
    "Perimeter D": "stout point-of-attack defender", "Efficiency": "efficient finisher",
  };
  const AXIS_WEAK = {
    "Shooting": "limited spacing", "Rim / Interior": "little rim protection",
    "Playmaking": "not a shot-creator", "Ball Dominance": "off-ball role",
    "Perimeter D": "targeted on defense", "Efficiency": "inefficient scoring",
  };
  function scoutNote(axes) {
    if (!axes || !axes.length) return "";
    const sorted = axes.slice().sort((a, b) => b.pct - a.pct);
    const strengths = sorted.filter((a) => a.pct >= 78).slice(0, 2)
      .map((a) => AXIS_STRONG[a.axis]).filter(Boolean);
    let s = strengths.length ? strengths.join(" and ") : "balanced profile, no standout dimension";
    const weak = sorted[sorted.length - 1];
    if (weak && weak.pct <= 22 && AXIS_WEAK[weak.axis]) s += `; ${AXIS_WEAK[weak.axis]}`;
    return s.charAt(0).toUpperCase() + s.slice(1) + ".";
  }

  function renderDNA(row) {
    const panel = $("#comps-panel"), box = $("#player-comps");
    if (!box) return;
    const axes = row && row.styleAxes, cs = row && row.comparables;
    if ((!axes || !axes.length) && (!cs || !cs.length)) { if (panel) panel.hidden = true; return; }
    if (panel) panel.hidden = false;
    let html = "";
    const sn = scoutNote(axes);
    if (sn) html += `<div class="scout-note">${sn}</div>`;
    if (axes && axes.length) {
      html += `<div class="fp-wrap">` + axes.map((a) =>
        `<div class="fp-row"><span class="fp-name">${a.axis}</span>` +
        `<span class="fp-track"><span class="fp-fill" style="width:${a.pct}%;background:${pctColor(a.pct)}"></span></span>` +
        `<span class="fp-val">${a.pct}</span></div>`).join("") + `</div>`;
    }
    if (cs && cs.length) {
      html += `<div class="fp-sub">Most similar players</div><div class="comps-wrap">` + cs.map((c) =>
        `<button class="comp-chip" data-pid="${c.pid}" title="style similarity ${(c.sim * 100).toFixed(0)}%">` +
        `${c.player}<small>'${String(c.season).slice(2)} · ${(c.sim * 100).toFixed(0)}%</small></button>`).join("") + `</div>`;
    }
    box.innerHTML = html;
  }
  const compsBox = $("#player-comps");
  if (compsBox) compsBox.addEventListener("click", (e) => {
    const b = e.target.closest(".comp-chip"); if (b) openPlayer(+b.dataset.pid);
  });
  // "Where he'd fit best": rank teams by STYLE COMPLEMENTARITY -- where the rotation most
  // needs what he provides (spacing / shot creation / rim protection / perimeter D) -- plus
  // the usage a proper role would give him. This is meaningful for every player (unlike a
  // title-lift, which needs a positive-impact star); title-lift lives in the trade screen.
  const AX_TO_FIT = {
    Spacing: (ax) => ax["Shooting"],
    "Shot creation": (ax) => (num(ax["Playmaking"]) + num(ax["Ball Dominance"])) / 2,
    "Rim protection": (ax) => ax["Rim / Interior"],
    "Perimeter D": (ax) => ax["Perimeter D"],
  };
  function renderBestFits(latest) {
    const panel = $("#bestfit-panel"), box = $("#bestfit");
    if (!box) return;
    const st = latest && styleByPid()[latest.pid];
    if (!D.trade || !D.trade.teamNet || !latest || latest.predictive || !st) { panel.hidden = true; return; }
    const prov = {};                                   // what he provides (above-average = >0)
    Object.keys(AX_TO_FIT).forEach((d) => { prov[d] = Math.max(0, num(AX_TO_FIT[d](st.ax)) - 50); });
    const rows = Object.keys(D.trade.teamNet).filter((t) => t !== "FA" && t !== latest.team).map((t) => {
      const tf = teamFit(tradeRoster(t));
      if (!tf) return null;
      let score = 0, best = null;
      tf.forEach((d) => {
        const contrib = (prov[d.name] || 0) * Math.max(0, 50 - d.val) / 100;   // he provides × they need
        score += contrib;
        if (!best || contrib > best.c) best = { name: d.name, c: contrib };
      });
      return { team: t, score, fill: best };
    }).filter(Boolean).sort((a, b) => b.score - a.score);
    const role = latest.role;
    const usageNote = role
      ? `Optimal usage ${Math.round(role.optUsage)}% (now ${Math.round(role.usage)}%)`
      : "";
    box.innerHTML =
      (usageNote ? `<p class="result-note">${usageNote.trim()}</p>` : "") +
      `<div class="bf-list">` + rows.slice(0, 6).map((r, i) =>
        `<div class="bf-row"><span class="bf-rank">${i + 1}</span>` +
        `<span class="bf-team">${tname(r.team)}</span>` +
        `<span class="bf-fill">fills ${r.fill && r.fill.c > 1 ? r.fill.name : "depth"}</span>` +
        `<span class="bf-delta">fit ${Math.round(r.score)}</span></div>`).join("") + `</div>`;
    panel.hidden = false;
  }

  function liveBlock(seasons) {
    const r = seasons.find((s) => s.live);
    if (!r) return "";
    const L = r.live, pct = (v) => (v == null ? "\u2014" : (100 * v).toFixed(1) + "%");
    const mv = L.ratingNow != null && L.ratingOpen != null ? L.ratingNow - L.ratingOpen : null;
    return `<div class="panel" style="margin:10px 0;padding:8px 10px"><b>${seasonLabel(r.season)} so far</b>
      <span class="muted">(real games, ESPN box scores)</span><div class="ph-stat" style="margin-top:6px">
      <div class="s"><div class="k">GP</div><div class="v">${L.gp}</div></div>
      <div class="s"><div class="k">MPG</div><div class="v">${L.mpg}</div></div>
      <div class="s"><div class="k">PTS / REB / AST</div><div class="v">${L.pts} / ${L.reb} / ${L.ast}</div></div>
      <div class="s"><div class="k">STL / BLK / 3PM</div><div class="v">${L.stl} / ${L.blk} / ${L.tpm}</div></div>
      <div class="s"><div class="k">FG / FT</div><div class="v">${pct(L.fg)} / ${pct(L.ft)}</div></div>
      <div class="s"><div class="k">Avg game rating</div><div class="v">${L.gameRating != null ? L.gameRating : "\u2014"}</div></div>
      <div class="s"><div class="k">Real +/-</div><div class="v" title="on-court net per 100 possessions this season">${L.pm100 != null ? `<span class="${L.pm100 >= 0 ? "pos" : "neg"}">${signed(L.pm100, 1)}</span>` : "\u2014"}${L.pm != null ? ` <small class="muted">(${signed(L.pm, 0)} total)</small>` : ""}</div></div>
      <div class="s"><div class="k">BOOKER pre \u2192 now</div><div class="v">${r._lpre != null ? signed(r._lpre, 1) : "\u2014"} \u2192 <b>${r._lnow != null ? signed(r._lnow, 1) : "\u2014"}</b>${mv != null ? ` <small class="${mv >= 0 ? "pos" : "neg"}">(${signed(mv, 2)} vs prior)</small>` : ""}</div></div>
      ${r._lxpts != null ? `<div class="s"><div class="k">PTS vs expected</div><div class="v"><span class="${r._lxpts >= 0 ? "pos" : "neg"}">${signed(r._lxpts, 1)}</span></div></div>` : ""}
      </div></div>`;
  }
  // per-season actual vs expected (pre-season, walk-forward) from D.xva
  function renderPlayerXva(pid) {
    const X = D.xva, panel = $("#player-xva-panel");
    if (!X) { panel.hidden = true; return; }
    const C = Object.fromEntries(X.cols.map((c, i) => [c, i]));
    const rows = X.rows.filter((r) => r[C.pid] === pid).sort((a, b) => a[C.season] - b[C.season]);
    if (!rows.length) { panel.hidden = true; return; }
    panel.hidden = false;
    const f = (v, d) => (v == null ? "\u2014" : (+v).toFixed(d));
    const pair = (r, k, d) => {
      const a = r[C[k]], e = r[C["e_" + k]];
      const g = a != null && e != null && !(k === "min" && r[C.season] === 2027) ? a - e : null;   // season-to-date minutes vs a full-season projection
      return `<td>${f(a, d)}</td><td class="muted">${f(e, d)}</td><td class="${g == null ? "" : g >= 0 ? "pos" : "neg"}">${g == null ? "" : signed(g, d)}</td>`;
    };
    const grp = ["Minutes", "Points / game", "Rebounds / game", "Assists / game", "WAA"];
    $("#player-xva thead").innerHTML = `<tr><th class="col-text" rowspan="2">Season</th>${grp.map((g) => `<th colspan="3" style="text-align:center">${g}</th>`).join("")}</tr>` +
      `<tr>${grp.map(() => "<th>Act</th><th>Exp</th><th>+/-</th>").join("")}</tr>`;
    $("#player-xva tbody").innerHTML = rows.map((r) => `<tr><td class="col-text">${seasonLabel(r[C.season])}${r[C.season] === 2027 ? " <small class=\"muted\">so far</small>" : ""}</td>` +
      pair(r, "min", 0) + pair(r, "pts", 1) + pair(r, "reb", 1) + pair(r, "ast", 1) + pair(r, "waa", 1) + "</tr>").join("");
  }
  // live season: BOOKER after every game (Kalman filter path) + each game's rating
  function renderPlayerLive(seasons) {
    const panel = $("#player-live-panel");
    const r = seasons.find((s) => s.live && s.live.traj && s.live.traj.length);
    destroy("playerLive");
    if (!r) { panel.hidden = true; return; }
    panel.hidden = false;
    const L = r.live, shift = (r._lpre != null && L.ratingOpen != null) ? r._lpre - L.ratingOpen : 0;
    const byId = {}; FM.games.forEach((g, gi) => { byId[g.id] = gi; });
    const pg = {}; (FM.pg[r.pid] || []).forEach((e) => { pg[e[0]] = e[1]; });
    const lab = ["Pre"], line = [r._lpre != null ? r._lpre : (L.ratingOpen || 0)], sds = [L.sdOpen || null], dots = [null];
    L.traj.forEach(([gid, o, d, sd]) => {
      const gi = byId[gid], g = FM.games[gi];
      const opp = g ? (g.home === r.team ? "v " + g.away : "@ " + g.home) : "";
      lab.push(g ? `${g.date.slice(5).replace("-", "/")} ${opp}` : String(gid));
      line.push(o + d + shift); sds.push(sd); dots.push(gi != null && pg[gi] != null ? pg[gi] : null);
    });
    const up = line.map((v, i) => sds[i] != null ? v + sds[i] : null), lo = line.map((v, i) => sds[i] != null ? v - sds[i] : null);
    const prior = line.map(() => line[0]);
    $("#player-live-title").textContent = `${seasonLabel(r.season)} BOOKER, game by game`;
    charts.playerLive = new Chart($("#player-live-chart"), {
      data: { labels: lab, datasets: [
        { type: "line", label: "+1 sd", data: up, borderWidth: 0, pointRadius: 0, fill: false, yAxisID: "y" },
        { type: "line", label: "\u00b11 sd", data: lo, borderWidth: 0, pointRadius: 0, fill: "-1", backgroundColor: "rgba(36,28,18,.08)", yAxisID: "y" },
        { type: "line", label: "BOOKER", data: line, borderColor: COL.ink, backgroundColor: COL.ink, borderWidth: 2, pointRadius: 3, tension: .2, yAxisID: "y" },
        { type: "line", label: "Pre-season prior", data: prior, borderColor: "rgba(36,28,18,.45)", borderDash: [5, 4], borderWidth: 1, pointRadius: 0, yAxisID: "y" },
        { type: "line", label: "Game rating", data: dots, yAxisID: "y2", showLine: false, spanGaps: false,
          pointRadius: 6, pointHoverRadius: 7, pointStyle: "rectRounded",
          pointBackgroundColor: dots.map((v) => v == null ? "transparent" : v >= 7 ? "rgba(47,93,52,.85)" : v >= 6 ? "rgba(180,130,40,.85)" : "rgba(122,40,32,.85)"),
          pointBorderColor: "transparent", backgroundColor: "rgba(180,130,40,.85)" },
      ] },
      options: { maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, usePointStyle: true, filter: (it) => it.text !== "+1 sd" } },
          tooltip: { callbacks: { label: (c) => c.dataset.label === "+1 sd" ? null
            : c.dataset.label === "Game rating" ? (c.raw == null ? null : `game rating ${(+c.raw).toFixed(1)}`)
            : `${c.dataset.label}: ${signed(c.parsed.y, 2)}` } } },
        scales: { y: { title: { display: true, text: "BOOKER" }, grid: { color: COL.grid } },
                  y2: { position: "right", min: 2, max: 10, title: { display: true, text: "game rating" }, grid: { drawOnChartArea: false } },
                  x: { type: "category", grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } } } },
    });
    const last = line[line.length - 1], mv = last - line[0];
    $("#player-live-note").textContent = `${signed(line[0], 1)} \u2192 ${signed(last, 1)} (${signed(mv, 2)})`;
  }
  window.openPlayer = (pid) => openPlayer(pid);      // used by explore.js / fantasy.js
  function openPlayer(pid) {
    const seasons = D.players.filter((p) => p.pid === pid).sort((a, b) => a.season - b.season);
    if (!seasons.length) return;
    fmPlayerMatches(pid);              // FotMob per-game rating strip
    renderPlayerLive(seasons);         // live season BOOKER path
    fmPlayoffSplit(pid);               // playoff vs regular career split
    const name = seasons[seasons.length - 1].player;
    const teams = Array.from(new Set(seasons.map((s) => s.team)));
    const totWaa = seasons.reduce((a, s) => a + s.waa, 0);
    const peak = seasons.reduce((a, s) => (s.waa > a.waa ? s : a));
    const peak32 = seasons.reduce((a, s) => ((s.waa32 != null ? s.waa32 : -999) > (a.waa32 != null ? a.waa32 : -999) ? s : a));
    const ranks = seasons.map((s) => s.rank).filter((r) => r != null && !isNaN(r));
    const bestRank = ranks.length ? Math.min.apply(null, ranks) : null;
    // grade banner uses the last REAL (non-projection) season -- projection rows carry
    // only an overall grade (no off/def/rank), which showed as "undefined"/"#NaN".
    const realSeasons = seasons.filter((s) => !s.predictive);
    const latest = realSeasons.length ? realSeasons[realSeasons.length - 1] : seasons[seasons.length - 1];
    const gradeHero = (latest.grade != null) ?
      `<div class="grade-hero">` +
        `<div class="gh-main"><span class="gh-letter" style="color:${pctColor(latest.grade)}">${latest.gradeLetter}</span>` +
        `<span class="gh-num">${latest.grade}</span><span class="gh-cap">GRADE \u00b7 ${seasonLabel(latest.season)}</span></div>` +
        `<div class="gh-od"><span class="gh-od-i">Off <b style="color:${pctColor(latest.gradeOff)}">${latest.gradeOff}</b></span>` +
        `<span class="gh-od-i">Def <b style="color:${pctColor(latest.gradeDef)}">${latest.gradeDef}</b></span></div>` +
        (latest.gradeProj ? `<div class="gh-proj"><span class="gh-cap">3-YR OUTLOOK</span> ` +
          latest.gradeProj.map((p) => `<span class="gh-pj" title="age ${p.age}">${p.letter}<small>${p.grade}</small></span>`).join("<span class='gh-arr'>\u2192</span>") + `</div>` : "") +
      `</div>` : "";
    $("#player-head").innerHTML =
      `<h2>${name}</h2>` +
      `<span class="ph-meta">${teams.join(", ")} \u00b7 ${seasons.length} season${seasons.length > 1 ? "s" : ""}` +
      ` \u00b7 ${seasonLabel(seasons[0].season)}\u2013${seasonLabel(seasons[seasons.length - 1].season)}` +
      `${latest.scarcityPct != null ? ` \u00b7 <span title="profile rarity vs the league (PCA-space density)">rarity ${latest.scarcityPct}th %ile</span>` : ""}</span>` +
      gradeHero + liveBlock(seasons) +
      `<div class="ph-stat">` +
      `<div class="s"><div class="k">Total WAA</div><div class="v">${signed(totWaa, 1)}</div></div>` +
      `<div class="s"><div class="k">Peak WAA@32</div><div class="v">${peak32.waa32 != null ? signed(peak32.waa32, 1) : "\u2014"}</div></div>` +
      `<div class="s"><div class="k">Peak season</div><div class="v">${signed(peak.waa, 1)}</div></div>` +
      `<div class="s"><div class="k">Best rank</div><div class="v">${bestRank != null ? "#" + bestRank : "—"}</div></div></div>`;

    // profile the most recent season with a true-skill breakdown; PBP rate skills run
    // through 2024-25, shooting through the latest season; fall back to the latest.
    // default to the current season (the live 2026-27 row) when it has a profile, else the
    // last real season; the dropdown switches to any other season (incl. projections)
    const withSk = seasons.filter((s) => hasSkills(s));
    const rev = [...withSk].reverse();
    const profSeason = withSk.find((s) => s.season === (LIVE_SEASON || lastFull + 1)) ||
                       rev.find((s) => !s.predictive && s.skills.playmaking) ||
                       rev.find((s) => !s.predictive) || rev[0] || seasons[seasons.length - 1];
    const ssel = $("#skill-season");
    if (ssel) {
      ssel.hidden = withSk.length < 2;
      ssel.innerHTML = rev.map((s) => `<option value="${s.season}">${seasonLabel(s.season)}${s.predictive && s.season !== LIVE_SEASON ? " (proj)" : ""}</option>`).join("");
      ssel.value = String(profSeason.season);
      ssel.onchange = () => {
        const r = withSk.find((s) => s.season === +ssel.value);
        if (r) { renderSkillProfile(r); setupCompare(r); }
      };
    }
    renderSkillProfile(profSeason);
    setupCompare(profSeason);
    renderValueDerivation(profSeason);
    renderBestFits(latest);
    renderSkillTrajectory(seasons);
    renderDNA(latest);

    const tcols = [
      ["season", "Season", (r) => seasonLabel(r.season), true],
      ["team", "Team", (r) => `${ttag(r.team)}`, true],
      ["rankModel", "Rank", (r) => "#" + (r.rankModel != null ? r.rankModel : r.rank)],
      ["grade", "Grade", (r) => r.grade != null
        ? `<span title="Sticky, age-curved, team-independent grade">${r.gradeLetter} <small>${r.grade}</small></span>` : "\u2014", true],
      ["min", "Min", (r) => r.min.toLocaleString()],
      ["bookerScore", "BOOKER", (r) => r.bookerScore != null
        ? `<span class="${r.bookerScore >= 0 ? "pos" : "neg"}" title="BOOKER: predictive +/- per 100 possessions, avg starting-caliber context, usage regressed toward optimum">${signed(r.bookerScore, 1)}</span>` : "\u2014"],
      ["waaOff", "Off WAA", (r) => r.waaOff != null ? signed(r.waaOff, 1) : "\u2014"],
      ["waaDef", "Def WAA", (r) => r.waaDef != null ? signed(r.waaDef, 1) : "\u2014"],
      ["real_pm", "Real +/-", (r) => r.real_pm != null
        ? `<span class="${r.real_pm >= 0 ? "pos" : "neg"}" title="Actual on-court net rating per 100 possessions (descriptive; for isolated impact use BOOKER)">${signed(r.real_pm, 1)}</span>` : "\u2014"],
      ["tm_quality", "Tm Q", (r) => r.tm_quality != null
        ? `<span title="Avg teammate rating on court with him (impact/100) -- supporting cast">${signed(r.tm_quality, 1)}</span>` : "\u2014"],
      ["opp_quality", "Opp Q", (r) => r.opp_quality != null
        ? `<span title="Avg opponent rating on court against him (impact/100) -- competition faced">${signed(r.opp_quality, 1)}</span>` : "\u2014"],
      ["waaModel", "WAA", (r) => `<span class="${(r.waaModel != null ? r.waaModel : r.waa) >= 0 ? "pos" : "neg"}">${signed(r.waaModel != null ? r.waaModel : r.waa, 1)}</span>`],
      ["waa32", "WAA@32", (r) => r.waa32 != null
        ? `<span class="${r.waa32 >= 0 ? "pos" : "neg"}" title="Bayesian predictive WAA at 32 mpg (82 games); low-minute seasons shrink toward prior">${signed(r.waa32, 1)}</span>`
        : "\u2014"],
      ["bfRating", "BookerFormer O/D \u00b195%", (r) => bfCell(r)],
      ["trueValue", "True Value", (r) => (r.trueValue != null ? r.trueValue : r.fairAav2026) != null
        ? money(r.trueValue != null ? r.trueValue : r.fairAav2026) : "\u2014"],
      ["marketAav2026", "Contract", (r) => r.marketAav2026 != null ? money(r.marketAav2026) : "\u2014"],
      ["surplus", "Surplus", (r) => r.surplus != null ? money(r.surplus) : "\u2014"],
    ];
    $("#player-table thead").innerHTML = "<tr>" +
      tcols.map((c) => `<th class="${c[3] ? "col-text" : ""}">${c[1]}</th>`).join("") + "</tr>";
    $("#player-table tbody").innerHTML = seasons.map((r) =>
      "<tr>" + tcols.map((c) => `<td class="${c[3] ? "col-text" : ""}">${c[2](r)}</td>`).join("") + "</tr>").join("");

    renderPlayerXva(pid);

    destroy("player");
    const ctx = $("#player-chart");
    charts.player = new Chart(ctx, {
      type: "bar",
      data: {
        labels: seasons.map((s) => seasonLabel(s.season)),
        datasets: [
          { type: "bar", label: "WAA wins (actual min)", yAxisID: "y",
            data: seasons.map((s) => s.waa),
            backgroundColor: seasons.map((s) => s.waa >= 0 ? "rgba(47,93,52,.78)" : "rgba(122,40,32,.78)"),
            borderRadius: 2, order: 3 },
          { type: "bar", label: "WAA@32 (Bayesian predictive)", yAxisID: "y",
            data: seasons.map((s) => s.waa32 != null ? s.waa32 : null),
            backgroundColor: seasons.map((s) => (s.waa32 != null && s.waa32 >= 0) ? "rgba(36,28,18,.35)" : "rgba(122,40,32,.35)"),
            borderRadius: 2, order: 2 },
          { type: "line", label: "WAA / 100 poss", yAxisID: "y2",
            data: seasons.map((s) => s.waa100), borderColor: COL.ink, backgroundColor: COL.ink,
            borderWidth: 2, pointRadius: 3, tension: .25, order: 1 },
        ],
      },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 12, usePointStyle: true } } },
        scales: {
          y: { position: "left", title: { display: true, text: "WAA wins" }, grid: { color: COL.grid } },
          y2: { position: "right", title: { display: true, text: "WAA / 100" }, grid: { drawOnChartArea: false } },
          x: { grid: { display: false } },
        },
      },
    });
    nav("#/player/" + pid);
    showView("player");
  }

  /* ===================================================================== *
   *  WIN FORECAST
   * ===================================================================== */
  let forecastReady = false;
  function renderForecast() {
    const pooled = D.metrics.find((m) => m.label === "Pooled");
    const foldYrs = D.metrics.filter((m) => m.season != null);
    const oosSpan = foldYrs.length
      ? `${foldYrs[0].label.split("-")[0]}\u2013${seasonLabel(foldYrs[foldYrs.length - 1].season)}`
      : "out-of-sample";
    $("#forecast-cards").innerHTML = [
      ["Wins RMSE", fmt(pooled.winsRmse, 1), `out-of-sample, ${oosSpan}`],
      ["Wins R\u00b2", fmt(pooled.winsR2, 2), `${D.teamPred.length} team-seasons`],
      ["vs predict-41", fmt(D.baselines.predict41, 1), "naive baseline RMSE"],
      ["vs old box model", fmt(D.baselines.oldBox, 1), "retrodictive RMSE"],
    ].map((c) => `<div class="card"><div class="k">${c[0]}</div><div class="v">${c[1]}</div><div class="d">${c[2]}</div></div>`).join("");

    // team season filter
    const fcSel = $("#f-fc-season");
    if (!fcSel.dataset.init) {
      const yrs = Array.from(new Set(D.teamPred.map((t) => t.season))).sort((a, b) => b - a);
      fcSel.innerHTML = `<option value="all">All seasons</option>` +
        yrs.map((s) => `<option value="${s}">${seasonLabel(s)}</option>`).join("");
      fcSel.addEventListener("change", () => { renderTeamTable(); drawScatter(); });
      defaultSeason(fcSel);
      fcSel.dataset.init = "1";
    }
    renderTeamTable();

    drawScatter();

    drawRmse();
    renderPreseason();
    renderTimeline();
  }
  function drawScatter() {
    destroy("scatter");
    const sv = $("#f-fc-season").value, one = sv !== "all";
    const pts = D.teamPred.filter((t) => !one || t.season === +sv)
      .map((t) => ({ x: t.actualWins, y: t.predWins, s: t.season, team: t.team }));
    charts.scatter = new Chart($("#scatter-chart"), {
      type: "scatter",
      data: { datasets: [
        { label: "team-season", data: pts,
          pointStyle: one ? pts.map((p) => logoImg(p.team, 22)) : "circle",
          pointBackgroundColor: pts.map((p) => teamRGBA(p.team, .65)), pointBorderColor: COL.paper,
          pointRadius: one ? 11 : 4, pointHoverRadius: one ? 13 : 6 },
        { type: "line", label: "perfect", data: [{ x: 12, y: 12 }, { x: 74, y: 74 }],
          borderColor: COL.neg, borderDash: [6, 5], borderWidth: 1.5, pointRadius: 0, fill: false },
      ]},
      options: {
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (c) => c.raw.team ?
            `${c.raw.team} ${seasonLabel(c.raw.s)}: actual ${c.raw.x}, pred ${fmt(c.raw.y,1)}` : "" } },
        },
        scales: {
          x: { min: 12, max: 74, title: { display: true, text: "Actual wins" }, grid: { color: COL.grid } },
          y: { min: 12, max: 74, title: { display: true, text: "Predicted wins" }, grid: { color: COL.grid } },
        },
      },
    });

  }
  function drawRmse() {
    destroy("rmse");
    const folds = D.metrics.filter((m) => m.season != null);
    charts.rmse = new Chart($("#rmse-chart"), {
      type: "bar", plugins: [baselinePlugin()],
      data: {
        labels: folds.map((f) => f.label),
        datasets: [{ label: "WAA out-of-sample", data: folds.map((f) => f.winsRmse),
          backgroundColor: "rgba(0,143,213,.85)", borderRadius: 0 }],
      },
      options: {
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          annotation: false,
          tooltip: { callbacks: { label: (c) => `RMSE ${fmt(c.raw,1)}` } },
        },
        scales: { y: { beginAtZero: true, suggestedMax: Math.ceil((D.baselines.predict41 || 12) + 1.5), title: { display: true, text: "Wins RMSE" }, grid: { color: COL.grid } },
                  x: { grid: { display: false } } },
      },
    });
  }

  /* ---- preseason projection table -------------------------------------- */
  const preSort = { key: "projWins", dir: -1 };
  function renderPreseason() {
    if (!D.preseason || !D.preseason.length) return;
    const sel = $("#f-pre-season");
    if (!sel.dataset.init) {
      const yrs = Array.from(new Set(D.preseason.map((p) => p.season))).sort((a, b) => b - a);
      sel.innerHTML = yrs.map((s) => `<option value="${s}">${seasonLabel(s)}</option>`).join("");
      sel.addEventListener("change", drawPreseason);
      defaultProjSeason(sel);   // the preseason page IS the forecast: open on 2027
      sel.dataset.init = "1";
    }
    drawPreseason();
  }
  const PRE_COLS = [
    ["team", "Team", (r) => `${tname(r.team)}`, true],
    ["predNet", "Pred Net", (r) => signed(r.predNet, 1)],
    ["projWins", "Proj W", (r) => `<b title="schedule-sim mean \u2014 converts net to wins through the real schedule (beats the linear map out-of-sample)">${fmt(pw(r), 1)}</b>`],
    ["range", "Sim range (10\u201390%)", (r) => `${r.p10}\u2013${r.p90}`, true],
    ["pPlayoff", "Playoff", (r) => pctCell(r.pPlayoff)],
    ["pChamp", "Champ", (r) => r.pChamp == null ? "\u2014" : pctCell(r.pChamp)],
    ["actualWins", "Actual W", (r) => r.actualWins == null ? "\u2014" : winCmp(r)],
  ];
  function pw(r) { return r.simMean != null ? r.simMean : r.projWins; }
  function winCmp(r) {
    const err = pw(r) - r.actualWins;
    const cls = Math.abs(err) <= 5 ? "pos" : "neg";
    return `${r.actualWins} <span class="${cls}" style="font-size:11px">(${signed(err, 1)})</span>`;
  }
  function drawPreseason() {
    const yr = +$("#f-pre-season").value;
    let rows = D.preseason.filter((p) => p.season === yr);
    rows.sort((a, b) => {
      if (preSort.key === "range") return (a.p50 - b.p50) * preSort.dir;
      if (preSort.key === "projWins") return (pw(a) - pw(b)) * preSort.dir;
      const A = a[preSort.key], B = b[preSort.key];
      const c = typeof A === "string" ? A.localeCompare(B) : A - B; return c * preSort.dir;
    });
    $("#preseason-table thead").innerHTML = "<tr>" + PRE_COLS.map((c) => {
      const arr = preSort.key === c[0] ? `<span class="arrow">${preSort.dir < 0 ? "\u25BC" : "\u25B2"}</span>` : "";
      return `<th class="${c[3] ? "col-text" : ""}" data-key="${c[0]}">${c[1]}${arr}</th>`;
    }).join("") + "</tr>";
    $("#preseason-table tbody").innerHTML = rows.map((r) =>
      "<tr>" + PRE_COLS.map((c) => `<td class="${c[3] ? "col-text" : ""}">${c[2](r)}</td>`).join("") + "</tr>").join("");
  }
  $("#preseason-table thead").addEventListener("click", (e) => {
    const th = e.target.closest("th"); if (!th) return;
    const k = th.dataset.key;
    if (preSort.key === k) preSort.dir *= -1;
    else { preSort.key = k; preSort.dir = (k === "team" ? 1 : -1); }
    drawPreseason();
  });

  /* ---- in-season trajectory chart -------------------------------------- */
  function renderTimeline() {
    if (!D.timeline || !D.timeline.length) return;
    const sel = $("#f-tl-season");
    if (!sel.dataset.init) {
      const yrs = Array.from(new Set(D.timeline.map((t) => t.season))).sort((a, b) => b - a);
      sel.innerHTML = yrs.map((s) => `<option value="${s}">${seasonLabel(s)}</option>`).join("");
      sel.addEventListener("change", drawTimeline);
      defaultSeason(sel);
      sel.dataset.init = "1";
    }
    drawTimeline();
  }
  function drawTimeline() {
    const yr = +$("#f-tl-season").value;
    const rows = D.timeline.filter((t) => t.season === yr);
    const teams = Array.from(new Set(rows.map((r) => r.team)));
    const datasets = teams.map((t) => {
      const d = rows.filter((r) => r.team === t).sort((a, b) => a.frac - b.frac);
      return { label: t, data: d.map((r) => ({ x: Math.round(r.frac * 100), y: r.projFinal })),
        borderColor: teamRGBA(t, .75), backgroundColor: teamRGBA(t, .75),
        pointStyle: d.map((_, i) => i === d.length - 1 ? logoImg(t, 18) : "circle"),
        pointRadius: d.map((_, i) => i === d.length - 1 ? 9 : 0),
        borderWidth: 1.6, pointHoverRadius: 4, tension: 0.25 };
    });
    destroy("timeline");
    charts.timeline = new Chart($("#timeline-chart"), {
      type: "line",
      data: { datasets },
      options: {
        maintainAspectRatio: false, layout: { padding: { right: 12 } }, clip: false, interaction: { mode: "nearest", intersect: false },
        plugins: { legend: { display: false },
          tooltip: { callbacks: { title: (c) => `${c[0].raw.x}% of season`,
            label: (c) => `${c.dataset.label}: proj ${fmt(c.raw.y, 1)} W` } } },
        scales: {
          x: { type: "linear", min: 0, max: 100, title: { display: true, text: "Season progress (%)" }, grid: { color: COL.grid } },
          y: { title: { display: true, text: "Projected final wins" }, grid: { color: COL.grid } },
        },
      },
    });
    const fin = D.timeline.filter((t) => t.season === yr && t.actualWins != null);
    $("#tl-note").textContent = "";
  }

  /* ===================================================================== *
   *  GAME ODDS
   * ===================================================================== */
  const goSort = { key: "date", dir: 1 };
  function renderGameOdds() {
    const gm = D.gameMetrics || [];
    const pooled = gm.find((m) => m.label === "Pooled") || {};
    const hasMkt = pooled.marketLogloss != null;
    $("#go-lede").textContent = hasMkt ? "Pre-tip model vs the closing line, vig removed, same games." : "";
    const cards = [
      ["Model log-loss", fmt(pooled.modelLogloss, 4), "lower is better"],
      ["Model accuracy", pooled.modelAcc != null ? (pooled.modelAcc * 100).toFixed(1) + "%" : "\u2014", "straight-up picks"],
    ];
    if (hasMkt) {
      cards.push(["Model vs market games", fmt(pooled.modelLoglossMkt, 4), `same ${pooled.marketGames} games as the line`]);
      cards.push(["Market log-loss", fmt(pooled.marketLogloss, 4), `closing line (n=${pooled.marketGames})`]);
      cards.push(["Flat-bet ROI", pooled.roi != null ? signed(pooled.roi * 100, 1) + "%" : "\u2014",
        `value side, ${pooled.nBets} bets`]);
    } else {
      cards.push(["Games scored", String(pooled.games || 0), "regular season"]);
      cards.push(["Brier score", fmt(pooled.modelBrier, 4), "lower is better"]);
    }
    $("#go-cards").innerHTML = cards.map((c) =>
      `<div class="card"><div class="k">${c[0]}</div><div class="v">${c[1]}</div><div class="d">${c[2]}</div></div>`).join("");

    drawCalibration();
    drawGoSeason();
    initGoTable();
  }
  function drawCalibration() {
    const cal = D.calibration || [];
    destroy("calib");
    charts.calib = new Chart($("#calib-chart"), {
      type: "scatter",
      data: { datasets: [
        { label: "BOOKER", data: cal.map((b) => ({ x: b.predMean, y: b.empirical, n: b.count })),
          showLine: true, borderColor: COL.accent, backgroundColor: COL.accent,
          pointRadius: 4, borderWidth: 2, tension: 0.2 },
        { label: "perfect", data: [{ x: 0, y: 0 }, { x: 1, y: 1 }], type: "line",
          borderColor: COL.grey, borderDash: [6, 5], borderWidth: 1.5, pointRadius: 0 },
      ]},
      options: {
        maintainAspectRatio: false,
        plugins: { legend: { display: false },
          tooltip: { callbacks: { label: (c) => c.raw.n
            ? `pred ${(c.raw.x*100).toFixed(0)}% \u2192 actual ${(c.raw.y*100).toFixed(0)}% (n=${c.raw.n})` : "" } } },
        scales: {
          x: { min: 0, max: 1, title: { display: true, text: "Predicted home win prob." }, grid: { color: COL.grid } },
          y: { min: 0, max: 1, title: { display: true, text: "Observed home win rate" }, grid: { color: COL.grid } },
        },
      },
    });
  }
  function drawGoSeason() {
    const folds = (D.gameMetrics || []).filter((m) => m.season != null);
    destroy("goSeason");
    const ds = [{ label: "BOOKER", data: folds.map((f) => f.modelLogloss),
      backgroundColor: "rgba(122,40,32,.8)" }];
    if (folds.some((f) => f.marketLogloss != null)) {
      ds.push({ label: "Market", data: folds.map((f) => f.marketLogloss),
        backgroundColor: "rgba(138,120,90,.75)" });
    }
    charts.goSeason = new Chart($("#go-season-chart"), {
      type: "bar",
      data: { labels: folds.map((f) => f.label), datasets: ds },
      options: {
        maintainAspectRatio: false,
        plugins: { legend: { display: ds.length > 1, labels: { boxWidth: 12 } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmt(c.raw, 4)}` } } },
        scales: { y: { title: { display: true, text: "Log-loss" }, grid: { color: COL.grid } },
                  x: { grid: { display: false } } },
      },
    });
  }
  const GO_COLS = [
    ["date", "Date", (r) => r.date, true],
    ["away", "Away", (r) => `${ttag(r.away)}`, true],
    ["home", "Home", (r) => `${ttag(r.home)}`, true],
    ["modelPHome", "BOOKER P(home), actives", (r) => pctCell(r.modelPHome)],
    ["marketPHome", "Market P(home)", (r) => r.marketPHome == null ? "\u2014" : pctCell(r.marketPHome)],
    ["edge", "Edge", (r) => r.marketPHome == null ? "\u2014" : edgeCell(r)],
    ["homeWin", "Result", (r) => r.homeWin ? `<span class="pos">Home W</span>` : `<span class="neg">Away W</span>`, true],
  ];
  function edgeCell(r) {
    const e = r.modelPHome - r.marketPHome;
    return `<span class="${e >= 0 ? "pos" : "neg"}">${signed(e * 100, 1)}</span>`;
  }
  function initGoTable() {
    const inp = $("#f-go-search");
    if (!inp.dataset.init) { inp.addEventListener("input", drawGoTable); inp.dataset.init = "1"; }
    drawGoTable();
  }
  function drawGoTable() {
    const q = $("#f-go-search").value.trim().toUpperCase();
    let rows = (D.recentGames || []).slice();
    if (q) rows = rows.filter((r) => r.home.includes(q) || r.away.includes(q));
    rows.sort((a, b) => {
      let A = a[goSort.key], B = b[goSort.key];
      if (goSort.key === "edge") { A = (a.modelPHome - (a.marketPHome||0)); B = (b.modelPHome - (b.marketPHome||0)); }
      const c = typeof A === "string" ? A.localeCompare(B) : A - B; return c * goSort.dir;
    });
    rows = rows.slice(0, 400);
    $("#go-table thead").innerHTML = "<tr>" + GO_COLS.map((c) => {
      const arr = goSort.key === c[0] ? `<span class="arrow">${goSort.dir < 0 ? "\u25BC" : "\u25B2"}</span>` : "";
      return `<th class="${c[3] ? "col-text" : ""}" data-key="${c[0]}">${c[1]}${arr}</th>`;
    }).join("") + "</tr>";
    $("#go-table tbody").innerHTML = rows.map((r) =>
      "<tr>" + GO_COLS.map((c) => `<td class="${c[3] ? "col-text" : ""}">${c[2](r)}</td>`).join("") + "</tr>").join("");
  }
  $("#go-table thead").addEventListener("click", (e) => {
    const th = e.target.closest("th"); if (!th) return;
    const k = th.dataset.key;
    if (goSort.key === k) goSort.dir *= -1;
    else { goSort.key = k; goSort.dir = (k === "date" || k === "home" || k === "away" || k === "homeWin") ? 1 : -1; }
    drawGoTable();
  });
  function pctCell(p) {
    const w = Math.max(0, Math.min(100, p * 100));
    return `<span class="prob-bar"><span class="bar-cell"><span class="bar" style="width:${w}%"></span>` +
           `<span>${(p * 100).toFixed(0)}%</span></span></span>`;
  }
  // baseline reference lines for the RMSE chart only (inline plugin, not Chart.register:
  // a global registration drew these lines on every chart created afterwards)
  function baselinePlugin() {
    const refs = [
      { v: D.baselines.predict41, c: COL.neg, t: `predict-41 (${fmt(D.baselines.predict41, 1)})` },
      { v: D.baselines.oldBox, c: COL.grey, t: `old box, retrodictive (${fmt(D.baselines.oldBox, 1)})` },
    ];
    return {
      id: "refs",
      afterDraw(c) {
        const { ctx, chartArea: a, scales: { y } } = c;
        refs.forEach((r) => {
          const yy = y.getPixelForValue(r.v);
          ctx.save();
          ctx.strokeStyle = r.c; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(a.left, yy); ctx.lineTo(a.right, yy); ctx.stroke();
          ctx.setLineDash([]); ctx.fillStyle = r.c; ctx.font = "11px " + Chart.defaults.font.family; ctx.textAlign = "right";
          ctx.fillText(r.t, a.right - 4, yy - 4); ctx.restore();
        });
      },
    };
  }

  const TEAM_COLS = [
    ["season", "Season", (r) => seasonLabel(r.season), true],
    ["team", "Team", (r) => `${tname(r.team)}`, true],
    ["actualWins", "Actual W", (r) => r.actualWins],
    ["predWins", "Pred W", (r) => fmt(r.predWins, 1)],
    ["winErr", "Error", (r) => `<span class="${Math.abs(r.winErr) <= 5 ? "pos" : "neg"}">${signed(r.winErr, 1)}</span>`],
    ["actualNet", "Actual Net", (r) => signed(r.actualNet, 1)],
    ["predNet", "Pred Net", (r) => signed(r.predNet, 1)],
  ];
  const teamSort = { key: "actualWins", dir: -1 };
  function renderTeamTable() {
    const sel = $("#f-fc-season").value;
    let rows = D.teamPred.slice();
    if (sel !== "all") rows = rows.filter((r) => r.season === +sel);
    rows.sort((a, b) => {
      const A = a[teamSort.key], B = b[teamSort.key];
      const c = typeof A === "string" ? A.localeCompare(B) : A - B; return c * teamSort.dir;
    });
    $("#team-table thead").innerHTML = "<tr>" + TEAM_COLS.map((c) => {
      const arr = teamSort.key === c[0] ? `<span class="arrow">${teamSort.dir < 0 ? "\u25BC" : "\u25B2"}</span>` : "";
      return `<th class="${c[3] ? "col-text" : ""}" data-key="${c[0]}">${c[1]}${arr}</th>`;
    }).join("") + "</tr>";
    $("#team-table tbody").innerHTML = rows.map((r) =>
      "<tr>" + TEAM_COLS.map((c) => `<td class="${c[3] ? "col-text" : ""}">${c[2](r)}</td>`).join("") + "</tr>").join("");
  }
  $("#team-table thead").addEventListener("click", (e) => {
    const th = e.target.closest("th"); if (!th) return;
    const k = th.dataset.key;
    if (teamSort.key === k) teamSort.dir *= -1;
    else { teamSort.key = k; teamSort.dir = (k === "team" ? 1 : -1); }
    renderTeamTable();
  });

  /* ===================================================================== *
   *  TRADE MACHINE
   * ===================================================================== */
  let tradeReady = false;

  function selectedTradePids(id) {
    const sel = $(id);
    return Array.from(sel.selectedOptions).slice(0, MAX_TRADE_ASSETS).map((o) => +o.value);
  }

  function limitTradeSelection(e) {
    const sel = e.target;
    if (sel.selectedOptions.length > MAX_TRADE_ASSETS) {
      const keep = Array.from(sel.selectedOptions).slice(0, MAX_TRADE_ASSETS);
      Array.from(sel.options).forEach((o) => { o.selected = keep.includes(o); });
    }
  }

  function salaryMatch(outSal, inSal) {
    const out = outSal.reduce((a, b) => a + b, 0);
    const inn = inSal.reduce((a, b) => a + b, 0);
    if (out <= 0 && inn <= 0) return { ok: true, note: "no salary" };
    if (out <= inn) return { ok: true, note: "incoming covers" };
    const need = 1.25 * out + 250000;
    const ok = inn >= need - 1;
    return { ok, note: ok ? "125%+$250k matched" : `need ${money(need - inn)} more` };
  }

  // ---- Bible-grounded roster fit (descriptive; win delta stays talent-based) ----
  // Maps each player to their latest real-season DNA style axes, then rolls a
  // roster up on the four dimensions that decide half-court games per the
  // Basketball Bible: spacing, rim protection, shot creation, perimeter defense.
  let _styleByPid = null;
  function styleByPid() {
    if (_styleByPid) return _styleByPid;
    _styleByPid = {};
    (D.players || []).forEach((p) => {
      if (!p.styleAxes || p.predictive) return;
      const cur = _styleByPid[p.pid];
      if (!cur || p.season > cur.season) {
        const ax = {};
        p.styleAxes.forEach((a) => { ax[a.axis] = a.pct; });
        _styleByPid[p.pid] = { season: p.season, ax };
      }
    });
    return _styleByPid;
  }
  const FIT_DIMS = [
    ["Spacing", (ax) => ax["Shooting"], "shooting that pulls help out of the paint"],
    ["Rim protection", (ax) => ax["Rim / Interior"], "interior size &amp; rim presence — “protect the rim first”"],
    ["Shot creation", (ax) => (num(ax["Playmaking"]) + num(ax["Ball Dominance"])) / 2, "on-ball creation to beat a set defense"],
    ["Perimeter D", (ax) => ax["Perimeter D"], "on-ball perimeter defense — “stop the ball”"],
  ];
  function num(x) { return typeof x === "number" ? x : 0; }
  function teamFit(roster) {
    const S = styleByPid();
    const rows = roster.map((p) => ({ mn: p.minutes, ax: (S[p.pid] || {}).ax })).filter((r) => r.ax);
    const totMin = rows.reduce((a, r) => a + r.mn, 0);
    if (!totMin || rows.length < 3) return null;
    return FIT_DIMS.map(([name, f, desc]) => ({
      name, desc, val: rows.reduce((a, r) => a + num(f(r.ax)) * r.mn, 0) / totMin,
    }));
  }
  function rosterAfter(team, out, inc) {
    const outIds = new Set(out.map((p) => p.pid));
    return tradeRoster(team).filter((p) => !outIds.has(p.pid)).concat(inc);
  }

  // ---- Lineup balance (descriptive; NOT a model term) ----------------------------
  // Per-player profile from the latest real season: skill percentiles + raw usage %.
  // Usage comes from role.usage (raw USG%, present through the latest season) with a
  // fallback to skills.usage.val (also raw USG%). Thresholds follow our 2026-10-26
  // stint-residual tests (actual net minus additive BookerFormer sum, strict panel):
  //   two players with USG >= 27% together: ~-1.0 pts/100 below additive, 7/7 seasons
  //   2019-25 (t ~ -2.2..-2.5) -- too small to move win projections, so a flag only;
  //   >=1 rim protector: weak +0.4-0.6/100, a second adds nothing;
  //   shooter counts / creator x shooter / second creator: null; TOV + REB: context.
  const LB_ALPHA_USG = 27, LB_SHOOTER_PCT = 60, LB_RIM_PCT = 80, LB_PM_PCT = 70,
    LB_TOV_PCT = 25, LB_REB_PCT = 70, LB_TRADE_TOP = 6;
  let _lbProf = null;
  function lbProfile(pid) {
    if (!_lbProf) {
      _lbProf = {};
      const best = {};
      (D.players || []).forEach((p) => {
        if (p.predictive) return;
        const cur = best[p.pid] || (best[p.pid] = { sk: null, skS: -1, usg: null, usgS: -1 });
        if (p.skills && p.season > cur.skS) { cur.sk = p.skills; cur.skS = p.season; }
        const u = p.role && p.role.usage != null ? p.role.usage
          : (p.skills && p.skills.usage && p.skills.usage.val != null ? p.skills.usage.val : null);
        if (u != null && p.season > cur.usgS) { cur.usg = u; cur.usgS = p.season; }
      });
      Object.keys(best).forEach((k) => {
        const b = best[k], sk = b.sk || {};
        const pc = (key) => (sk[key] && sk[key].pct != null ? sk[key].pct : null);
        const rim = [pc("rim_protect"), pc("rim_deterrence")].filter((v) => v != null);
        _lbProf[k] = {
          usg: b.usg, three: pc("three_pct"), rim: rim.length ? Math.max.apply(null, rim) : null,
          pm: pc("playmaking"), sec: pc("ball_security"), reb: pc("rebounding"), has: !!b.sk,
        };
      });
    }
    return _lbProf[pid] || null;
  }
  const lbIsAlpha = (p) => { const f = lbProfile(p.pid); return !!(f && f.usg != null && f.usg >= LB_ALPHA_USG); };
  function lbTopFive(roster, n) {
    return roster.filter((r) => r.minutes > 0).slice().sort((a, b) => b.minutes - a.minutes).slice(0, n || 5);
  }
  // rough share of team minutes with 2+ alphas on the floor, treating each player's
  // on-court time as independent (minutes / 82*48) -- real staggering lowers this.
  function lbTwoAlphaShare(roster) {
    const qs = roster.filter((r) => r.minutes > 0 && lbIsAlpha(r)).map((r) => Math.min(1, r.minutes / (82 * 48)));
    if (qs.length < 2) return 0;
    let p0 = 1; qs.forEach((q) => { p0 *= 1 - q; });
    let p1 = 0; qs.forEach((q, i) => { let t = q; qs.forEach((r, j) => { if (j !== i) t *= 1 - r; }); p1 += t; });
    return Math.max(0, 1 - p0 - p1);
  }
  const lbNames = (list) => list.map((p) => p.player.split(" ").slice(-1)[0]).join(", ");
  function lineupBalance(roster) {
    const five = lbTopFive(roster);
    if (five.length < 5) return null;
    const P = five.map((r) => ({ r, f: lbProfile(r.pid) || {} }));
    const known = P.filter((x) => x.f.has).length;
    const by = (fn) => P.filter((x) => fn(x.f)).map((x) => x.r);
    const alphas = by((f) => f.usg != null && f.usg >= LB_ALPHA_USG);
    const shooters = by((f) => f.three != null && f.three >= LB_SHOOTER_PCT);
    const rims = by((f) => f.rim != null && f.rim >= LB_RIM_PCT);
    const pms = by((f) => f.pm != null && f.pm >= LB_PM_PCT);
    const loose = by((f) => f.sec != null && f.sec <= LB_TOV_PCT);
    const rebs = by((f) => f.reb != null && f.reb >= LB_REB_PCT);
    const share = lbTwoAlphaShare(roster);
    const items = [];
    items.push({
      st: alphas.length >= 2 ? "bad" : "ok",
      name: "High-usage players",
      val: `${alphas.length} with USG ≥ ${LB_ALPHA_USG}%` + (alphas.length ? ` (${lbNames(alphas)})` : ""),
      why: alphas.length >= 2
        ? "Two-alpha: lineups with two high-usage players ran about 1 pt/100 below their combined ratings. One ball, one primary attacker (Bible: “stop the ball”; spacing, timing and movement over isolation)."
        : "No two-alpha overlap in the starting five. Bible: the ball-handler is the most dangerous player, and two of them share one ball.",
      ev: "−1.0 pts/100 · 7 of 7 seasons", evc: "strong",
      extra: share > 0.005 ? `Rotation-wide: about ${Math.round(share * 100)}% of minutes would have 2+ high-usage players together if their minutes overlapped at random; staggering lowers this.` : "",
    });
    items.push({
      st: rims.length ? "ok" : "warn", name: "Rim protector",
      val: rims.length ? `${rims.length} (${lbNames(rims)})` : "none",
      why: "Bible: “protect the rim first”; the low man is the first line at the rim. One is enough; a second adds nothing measurable.",
      ev: "+0.5 pts/100 · weak", evc: "weak",
    });
    items.push({
      st: shooters.length >= 3 ? "ok" : "warn", name: "Shooters",
      val: `${shooters.length} of 5 at ≥ ${LB_SHOOTER_PCT}th pct 3P`,
      why: "Bible: non-shooters shrink the floor and let help sit in the paint. Shown for context only.",
      ev: "not predictive", evc: "null",
    });
    items.push({
      st: pms.length ? "ok" : "warn", name: "Ball-handling / playmaking",
      val: pms.length ? `${pms.length} (${lbNames(pms)})` : "none ≥ 70th pct",
      why: "Someone has to run offense against a set defense. Shown for context; a second creator is not a bonus.",
      ev: "not predictive", evc: "null",
    });
    items.push({
      st: loose.length >= 2 ? "warn" : "ok", name: "Live-ball turnover risk",
      val: loose.length ? `${loose.length} bottom-quartile ball security (${lbNames(loose)})` : "no bottom-quartile ball handlers",
      why: "Bible: live-ball turnovers are worse than dead-ball ones because they feed the other team's transition.",
      ev: "descriptive context only", evc: "ctx",
    });
    items.push({
      st: rebs.length ? "ok" : "warn", name: "Rebounding",
      val: rebs.length ? `${rebs.length} at ≥ ${LB_REB_PCT}th pct (${lbNames(rebs)})` : `none ≥ ${LB_REB_PCT}th pct`,
      why: "Ending defensive possessions with the board.",
      ev: "descriptive context only", evc: "ctx",
    });
    return { five, items, known, alphas };
  }
  function renderLineupBalance(roster, target) {
    const box = target || document.getElementById("ll-balance");
    if (!box) return;
    const b = lineupBalance(roster);
    if (!b) { box.innerHTML = `<p class="result-note">Needs at least 5 players with minutes.</p>`; return; }
    const ICON = { ok: "✓", warn: "!", bad: "✕" };
    box.innerHTML =
      `<p class="result-note"><b>${b.five.map((r) => r.player).join(", ")}</b></p>`
      + `<div class="lb-list">` + b.items.map((it) =>
        `<div class="lb-item lb-${it.st}"><span class="lb-ic" aria-hidden="true">${ICON[it.st]}</span>`
        + `<div class="lb-body"><div class="lb-head"><span class="lb-name">${it.name}</span><span class="lb-val">${it.val}</span></div>`
        + `<div class="lb-ev lb-ev-${it.evc}">${it.ev}</div></div></div>`).join("") + `</div>`
;
  }
  // two-alpha conflict at the top of a rotation (top 6 by minutes -- starters plus the
  // first man off the bench all share heavy floor time) before/after a trade
  function tradeAlphaTag(team, out, inc) {
    if (team === "FA") return null;
    const before = lbTopFive(tradeRoster(team), LB_TRADE_TOP).filter(lbIsAlpha);
    const after = lbTopFive(rosterAfter(team, out, inc), LB_TRADE_TOP).filter(lbIsAlpha);
    const b2 = before.length >= 2, a2 = after.length >= 2;
    if (!b2 && !a2) return null;
    const kind = a2 && !b2 ? "new" : b2 && !a2 ? "removed" : "kept";
    return { team, kind, before, after };
  }
  function tradeAlphaHtml(tags) {
    const list = tags.filter(Boolean);
    if (!list.length) return "";
    const MSG = "−1 pt/100 when both play (2019–25)";
    return `<div class="lb-trade"><div class="fp-sub">Two-alpha check (top ${LB_TRADE_TOP} in minutes, USG ≥ ${LB_ALPHA_USG}%)</div>` + list.map((t) => {
      const nm = (arr) => arr.map((p) => p.player).join(" + ");
      if (t.kind === "new") return `<div class="lb-item lb-bad"><span class="lb-ic" aria-hidden="true">✕</span><div class="lb-body">`
        + `<div class="lb-head"><span class="lb-name">${ttag(t.team)} two-alpha created</span><span class="lb-val">${nm(t.after)}</span></div>`
        + `<div class="lb-why">${MSG}</div></div></div>`;
      if (t.kind === "removed") return `<div class="lb-item lb-ok"><span class="lb-ic" aria-hidden="true">✓</span><div class="lb-body">`
        + `<div class="lb-head"><span class="lb-name">${ttag(t.team)} two-alpha removed</span><span class="lb-val">was ${nm(t.before)}</span></div>`
        + `<div class="lb-why">${MSG}</div></div></div>`;
      return `<div class="lb-item lb-warn"><span class="lb-ic" aria-hidden="true">!</span><div class="lb-body">`
        + `<div class="lb-head"><span class="lb-name">${ttag(t.team)} two-alpha unchanged</span><span class="lb-val">${nm(t.after)}</span></div>`
        + `<div class="lb-why">${MSG}</div></div></div>`;
    }).join("") + `</div>`;
  }

  // ---- championship-odds model for the trade screen ----
  // Saturating fit of title odds vs team net, calibrated to the season's bracket-sim
  // champ%s, so Δtitle-odds respects diminishing returns: mid-tier contenders gain the
  // most per net point, favorites near the ceiling gain little, lottery teams ~nothing.
  // (A runaway softmax would say a star lifts the best team +40 pts -- it doesn't.)
  let _champFit = null;
  function champCurve() {
    if (_champFit) return _champFit;
    const base = {};
    (D.preseason || []).forEach((r) => {
      if (r.season === D.trade.season && r.pChamp != null) base[r.team] = r.pChamp; });
    const pts = Object.keys(D.trade.teamNet).map((t) => ({ net: D.trade.teamNet[t], ch: base[t] || 0 }));
    const Lmax = Math.max(0.6, Math.max.apply(null, pts.map((p) => p.ch)) * 1.15);
    const xs = [], ys = [];
    pts.forEach((p) => { const f = p.ch / Lmax; if (f > 0.004 && f < 0.98) { xs.push(p.net); ys.push(Math.log(f / (1 - f))); } });
    let b = 0.3, a = -3;
    if (xs.length > 3) {
      const n = xs.length, mx = xs.reduce((s, v) => s + v, 0) / n, my = ys.reduce((s, v) => s + v, 0) / n;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
      b = sxx > 0 ? sxy / sxx : 0.3; a = my - b * mx;
    }
    _champFit = { fn: (net) => Lmax / (1 + Math.exp(-(a + b * net))), base };
    return _champFit;
  }
  function champAfter(team, newNet) {          // title odds after a team's net changes
    const cc = champCurve();
    const b0 = cc.base[team] || 0;
    return Math.max(0, Math.min(0.99, b0 + cc.fn(newNet) - cc.fn(D.trade.teamNet[team])));
  }
  // free agents = rated players NOT on any roster this season (LeBron-style signings)
  let _faPool = null;
  function faPool() {
    if (_faPool) return _faPool;
    const rostered = new Set((D.trade.players || []).map((p) => p.pid));
    const best = {};
    (D.players || []).forEach((p) => {
      if (p.predictive || rostered.has(p.pid) || (p.min || 0) < 500) return;
      const cur = best[p.pid];
      if (!cur || p.season > cur.season) {
        const imp = p.bfTot100 != null ? p.bfTot100 : (p.bfOff100 || 0) + (p.bfDef100 || 0);
        best[p.pid] = {
          pid: p.pid, player: p.player, team: "FA", season: p.season,
          // seed with the projected 2027 workload (gated minutes model), not a flat guess
          minutes: Math.round(p.projMin != null ? p.projMin
                              : Math.min(2200, Math.max(1000, p.min || 1500))),
          impactTotal: imp, waaTotal: p.waa || 0, marketAav2026: p.marketAav2026 || p.fairAav2026 || 0,
          gradeOff: p.gradeOff, gradeDef: p.gradeDef, age: p.age,
        };
      }
    });
    // only players active in the last full season(s) are real free agents (drop retirees)
    _faPool = Object.values(best).filter((f) => f.season >= lastFull - 1)
      .sort((a, b) => b.impactTotal - a.impactTotal);
    return _faPool;
  }

  // ---- Lineup Lab: build a rotation, get projected net -> wins + title odds ----
  let LL = null, llReady = false;
  function llAllPlayers() {
    const m = {};
    (D.trade.players || []).forEach((p) => { m[p.pid] = { pid: p.pid, player: p.player, impactTotal: p.impactTotal }; });
    faPool().forEach((p) => { if (!m[p.pid]) m[p.pid] = { pid: p.pid, player: p.player, impactTotal: p.impactTotal }; });
    return m;
  }
  function renderLineup() {
    if (!D.trade || !D.trade.teamNet) { $("#ll-lede").textContent = "Lineup data unavailable."; return; }
    $("#ll-lede").textContent = seasonLabel(D.trade.season);
    const teams = Object.keys(D.trade.teamNet).sort();
    const sel = $("#ll-team");
    if (!llReady) {
      sel.innerHTML = teams.map((t) => `<option value="${t}">${t} — ${teamName(t)}</option>`).join("");
      sel.value = teams.includes("OKC") ? "OKC" : teams[0];
      sel.addEventListener("change", () => llLoadTeam(sel.value));
      $("#ll-reset").addEventListener("click", () => llLoadTeam(sel.value));
      const all = llAllPlayers();
      $("#ll-datalist").innerHTML = Object.values(all).map((p) => `<option value="${p.player}"></option>`).join("");
      $("#ll-add").addEventListener("change", () => {
        const nm = $("#ll-add").value.trim().toLowerCase();
        const hit = Object.values(all).find((p) => p.player.toLowerCase() === nm);
        if (hit && LL && !LL.roster.some((r) => r.pid === hit.pid)) {
          // seed with the player's projected 2027 minutes (gated model), not 1500 flat
          let pm = null;
          (D.players || []).forEach((p) => {
            if (p.pid === hit.pid && p.projMin != null) pm = p.projMin;
          });
          LL.roster.push({ pid: hit.pid, player: hit.player, impactTotal: hit.impactTotal,
                           minutes: Math.round(pm != null ? pm : 1500) });
          $("#ll-add").value = ""; llRenderRoster(); llRecompute();
        }
      });
      $("#ll-roster").addEventListener("input", (e) => {
        const inp = e.target.closest("input[data-pid]"); if (!inp || !LL) return;
        const r = LL.roster.find((x) => x.pid === +inp.dataset.pid);
        if (r) { r.minutes = Math.max(0, +inp.value || 0); llRecompute(); }
      });
      $("#ll-roster").addEventListener("click", (e) => {
        const b = e.target.closest("button[data-pid]"); if (!b || !LL) return;
        LL.roster = LL.roster.filter((x) => x.pid !== +b.dataset.pid);
        llRenderRoster(); llRecompute();
      });
      llReady = true;
    }
    llLoadTeam(sel.value);
  }
  function llLoadTeam(team) {
    LL = { team, roster: tradeRoster(team).filter((p) => p.minutes > 0)
      .map((p) => ({ pid: p.pid, player: p.player, impactTotal: p.impactTotal, minutes: Math.round(p.minutes) })) };
    llRenderRoster(); llRecompute();
  }
  function llRenderRoster() {
    const tot = LL.roster.reduce((a, r) => a + r.minutes, 0);
    $("#ll-roster").innerHTML = `<div class="ll-tot">${tot.toLocaleString()} total min · ${LL.roster.length} players</div>`
      + LL.roster.slice().sort((a, b) => b.minutes - a.minutes).map((r) =>
        `<div class="ll-row"><span class="ll-name">${r.player}</span>`
        + `<span class="ll-imp ${r.impactTotal >= 0 ? "pos" : "neg"}" title="impact / 100 poss">${signed(r.impactTotal, 1)}</span>`
        + `<input type="number" min="0" step="50" value="${r.minutes}" data-pid="${r.pid}" class="ll-min" />`
        + `<button data-pid="${r.pid}" class="ll-x" title="remove">remove</button></div>`).join("");
  }
  function llRecompute() {
    const rost = LL.roster.filter((r) => r.minutes > 0);
    const filled = rost.reduce((a, r) => a + r.minutes, 0);
    const out = $("#ll-out");
    renderLineupBalance(rost);
    if (filled <= 0 || rost.length < 5) { out.innerHTML = `<p class="result-note">Add at least 5 players with minutes.</p>`; return; }
    // A team must fill a fixed 240-min/game budget. Minutes the roster leaves
    // unfilled go to a replacement-level player rather than renormalizing the
    // survivors upward -- so cutting a garbage-time scrub barely moves the total,
    // while cutting a real rotation player leaves a hole that hurts. (If the user
    // over-allocates past the budget, fall back to renormalizing the 5 slots.)
    const BUDGET = D.trade.teamBudget || (82 * 240);
    const REPL = (D.trade.replacementImpact != null ? D.trade.replacementImpact : -2.5);
    const denom = Math.max(BUDGET, filled) / 5;
    let net = rost.reduce((a, r) => a + r.impactTotal * (r.minutes / denom), 0);
    // The default rotation's unallocated minutes (in-season additions) are charged at
    // the same rating the baseline team net used; only minutes the user frees beyond
    // that go to a replacement-level filler -- so an unedited roster reproduces the
    // baseline exactly instead of showing a phantom delta.
    const BASE_REPL = (D.trade.baselineReplacement != null ? D.trade.baselineReplacement : REPL);
    const baseFill = (D.trade.teamMinutes && D.trade.teamMinutes[LL.team]) || filled;
    const gapBase = Math.max(0, BUDGET - baseFill), gapNow = Math.max(0, BUDGET - filled);
    net += (BASE_REPL * Math.min(gapNow, gapBase) + REPL * Math.max(0, gapNow - gapBase)) / denom;
    const wins = Math.max(5, Math.min(82, D.trade.k * net + D.trade.c));
    const champ = champAfter(LL.team, net);
    const bNet = D.trade.teamNet[LL.team];
    const bWins = (D.trade.teamSimWins && D.trade.teamSimWins[LL.team]) || (D.trade.k * bNet + D.trade.c);
    const bChamp = champCurve().base[LL.team] || 0;
    const dW = wins - bWins, dC = (champ - bChamp) * 100;
    const fit = teamFit(rost);
    out.innerHTML =
      `<div class="ll-hero">`
      + `<div class="ll-hcell"><div class="ll-k">Proj net</div><div class="ll-v">${signed(net, 1)}</div></div>`
      + `<div class="ll-hcell"><div class="ll-k">Proj wins</div><div class="ll-v">${fmt(wins, 1)}<span class="ll-d ${dW >= 0 ? "pos" : "neg"}">${signed(dW, 1)}</span></div></div>`
      + `<div class="ll-hcell"><div class="ll-k">Championship</div><div class="ll-v">${(champ * 100).toFixed(1)}%<span class="ll-d ${dC >= 0 ? "pos" : "neg"}">${dC >= 0 ? "+" : ""}${dC.toFixed(1)}</span></div></div>`
      + `</div>`
      + `<p class="result-note">vs ${LL.team}'s actual rotation — ${fmt(bWins, 0)} wins, ${(bChamp * 100).toFixed(1)}% title. Δ shown in green/red.</p>`
      + (fit ? `<div class="ll-fit"><div class="fp-sub">Rotation balance</div>` + fit.map((d) =>
        `<div class="fp-row"><span class="fp-name">${d.name}</span>`
        + `<span class="fp-track"><span class="fp-fill" style="width:${Math.round(d.val)}%;background:${pctColor(d.val)}"></span></span>`
        + `<span class="fp-val">${Math.round(d.val)}</span></div>`).join("") + `</div>` : "");
  }

  /* ---- TRAJECTORY: career BOOKER curve + projections ------------------- */
  const TJ = { players: [], ready: false };
  const TJ_COLORS = ["#008fd5", "#fc4f30", "#e5ae38", "#6d904f", "#8b8b8b", "#810f7c"];
  const AGE_PEAK_TJ = 27.0, AGE_QUAD_TJ = -0.03;

  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  function tjCareer(pid) {
    // realized seasons only, with the in-season evidence glide: the rating shown at
    // fraction t of season s is prior + (posterior - prior)·t -- the Bayesian update
    // path as games accumulate (prior = last season's rating). Also collects the raw
    // per-game on-court nets (scatter) and a 95% band from each season's rating sd.
    const ss = D.players.filter((p) => p.pid === pid && !p.predictive && p.bookerScore != null)
      .sort((a, b) => a.season - b.season);
    if (!ss.length) return null;
    const pts = [], hi = [], lo = [], dots = [];
    let prev = null;
    ss.forEach((p) => {
      const v = p.bookerScore;
      const start = prev == null ? v : prev;
      const sd = (p.sdOff != null) ? Math.hypot(p.sdOff, p.sdDef) : 1.5;
      for (let t = 0; t <= 1.0001; t += 0.25) {
        const x = p.season - 1 + t;
        const y = start + (v - start) * t;
        pts.push({ x, y: +y.toFixed(2) });
        hi.push({ x, y: +(y + 1.96 * sd).toFixed(2) });
        lo.push({ x, y: +(y - 1.96 * sd).toFixed(2) });
      }
      if (p.gameNets && p.gameNets.length) {
        // rolling FORM: exponentially-weighted moving average of per-game impact
        // (10-game half-life -> ~83% of outings within +-5 of the rating), anchored
        // to the plotted line value and seeded at last season's level, so dots read
        // as "his demonstrated form at that point" -- slumps and heaters visible,
        // single-game noise filtered.
        const A = 1 - Math.pow(0.5, 1 / 10);
        const n = p.gameNets.length;
        const mean = p.gameNets.reduce((a, b) => a + b, 0) / n;
        let f = start;                                  // seed at prior (last season)
        p.gameNets.forEach((g, i) => {
          f = f + A * ((g - mean + v) - f);
          dots.push({ x: p.season - 1 + (i + 0.5) / n, y: +f.toFixed(1) });
        });
      }
      prev = v;
    });
    const last = ss[ss.length - 1];
    return { pts, hi, lo, dots, last, name: last.player, seasons: ss };
  }

  function tjProjection(career, years, optimal) {
    // forward path: year 1 uses BOOKER-PROJ when available (the validated player
    // forecast -- skills + form + aging beat the plain curve OOS); later years age
    // along the curve from there. "optimal usage" adds the FULL role upside as a
    // hypothetical (the rating carries none of it since the re-role credit was
    // retired: OOS, misused players do not cash this -- treat as a what-if).
    const last = career.last;
    let v = last.bookerScore;
    let projStep1 = null;
    if (last.projNext != null) {
      // PROJ is on the model-impact scale; shift by the same offset as the hybrid line
      projStep1 = last.projNext + (last.bookerScore - (last.bfTot100 != null ? last.bfTot100 : last.bookerScore));
    }
    if (optimal && last.role && last.role.upside) {
      v += last.role.upside;
      if (projStep1 != null) projStep1 += last.role.upside;
    }
    let age = (last.gradeProj && last.gradeProj[0] && last.gradeProj[0].age != null)
      ? last.gradeProj[0].age - 1 : null;
    const sd0 = (last.sdOff != null) ? Math.hypot(last.sdOff, last.sdDef) : 1.5;
    const out = [{ x: last.season, y: +v.toFixed(2), lo: v, hi: v }];
    for (let k = 1; k <= years; k++) {
      if (k === 1 && projStep1 != null) {
        v = projStep1;                              // year 1 = BOOKER-PROJ forecast
      } else if (age != null) {
        const a1 = age + k, a0 = age + k - 1;
        v += AGE_QUAD_TJ * ((a1 - AGE_PEAK_TJ) ** 2 - (a0 - AGE_PEAK_TJ) ** 2);
      }
      const sd = 1.96 * sd0 * (1 + 0.25 * k);      // 95% band, widening with horizon
      out.push({ x: last.season + k, y: +v.toFixed(2), lo: +(v - sd).toFixed(2), hi: +(v + sd).toFixed(2) });
    }
    return out;
  }

  function renderTrajectory() {
    if (!TJ.ready) {
      TJ.ready = true;
      ensureNameIndex();
      // metric picker: BOOKER (full machinery) or any true skill's career arc
      const have = {};
      D.players.forEach((p) => {
        if (p.skills) for (const k in p.skills) if (!have[k]) have[k] = p.skills[k].label;
      });
      $("#tj-metric").innerHTML =
        `<option value="booker">BOOKER rating</option>` +
        `<option value="off">Offense rating /100</option>` +
        `<option value="def">Defense rating /100</option>` +
        SKILL_ORDER.filter((k) => have[k] && k !== "offense" && k !== "defense")
          .map((k) => `<option value="${k}">${have[k]}</option>`).join("");
      $("#tj-add").addEventListener("change", () => {
        const q = $("#tj-add").value.trim().toLowerCase();
        const pid = _cmpByName[q];
        if (pid == null) return;
        if (!TJ.players.some((p) => p.pid === pid)) TJ.players.push({ pid });
        $("#tj-add").value = "";
        drawTrajectory();
      });
      ["#tj-metric", "#tj-proj", "#tj-opt", "#tj-band"].forEach((id) =>
        $(id).addEventListener("change", drawTrajectory));
      $("#tj-chips").addEventListener("click", (e) => {
        const b = e.target.closest("[data-rm]");
        if (b) { TJ.players = TJ.players.filter((p) => p.pid !== +b.dataset.rm); drawTrajectory(); }
      });
      if (!TJ.players.length) {
        // seed with the current #1 so the page never opens empty
        const best = D.players.filter((p) => !p.predictive && p._waaRank === 1)
          .sort((a, b) => b.season - a.season)[0];
        if (best) TJ.players.push({ pid: best.pid });
      }
    }
    drawTrajectory();
  }

  // season-level career arc for a non-BOOKER metric: O/D rating (with sd bands)
  // or any true skill (season value + percentile; no glide/dots/projection --
  // those are rating-specific machinery).
  function tjSkillSeries(pid, metric) {
    const ss = D.players.filter((p) => p.pid === pid && !p.predictive)
      .sort((a, b) => a.season - b.season);
    if (!ss.length) return null;
    const pts = [], hi = [], lo = [];
    let fmt = null, label = null;
    ss.forEach((p) => {
      let v = null, sd = null;
      if (metric === "off") { v = p.bfOff100; sd = p.sdOff; label = "Offense rating (/100 poss)"; }
      else if (metric === "def") { v = p.bfDef100; sd = p.sdDef; label = "Defense rating (/100 poss)"; }
      else if (p.skills && p.skills[metric] && p.skills[metric].val != null) {
        const s = p.skills[metric];
        fmt = s.fmt; label = s.label;
        v = s.fmt === "pct" ? s.val * 100 : s.val;
      }
      if (v == null) return;
      pts.push({ x: p.season, y: +(+v).toFixed(2),
                 pct: (p.skills && p.skills[metric]) ? p.skills[metric].pct : null });
      if (sd != null) {
        hi.push({ x: p.season, y: +(v + 1.96 * sd).toFixed(2) });
        lo.push({ x: p.season, y: +(v - 1.96 * sd).toFixed(2) });
      }
    });
    if (!pts.length) return null;
    return { pts, hi, lo, name: ss[ss.length - 1].player, pid, fmt, label };
  }

  function drawSkillTrajectory(metric, band) {
    const series = TJ.players.map((p) => tjSkillSeries(p.pid, metric)).filter(Boolean);
    $("#tj-chips").innerHTML = series.map((c, i) =>
      `<button class="comp-chip" data-rm="${c.pid}" style="border-color:${TJ_COLORS[i % TJ_COLORS.length]}">` +
      `${c.name}<small> remove</small></button>`).join("");
    destroy("tj");
    $("#tj-verdict-panel").hidden = true;
    if (!series.length) {
      $("#tj-note").textContent = "No data (skills need 500+ minutes).";
      return;
    }
    const fmt = series[0].fmt, yLabel = series[0].label + (fmt === "pct" ? " (%)" : "");
    const ds = [];
    series.forEach((c, i) => {
      const col = TJ_COLORS[i % TJ_COLORS.length];
      if (band && c.hi.length) {
        ds.push({ label: "_hi", data: c.hi, borderColor: "transparent", pointRadius: 0, fill: false });
        ds.push({ label: "_lo", data: c.lo, borderColor: "transparent", pointRadius: 0,
                  fill: "-1", backgroundColor: hexA(col, 0.09) });
      }
      ds.push({ label: c.name, data: c.pts, borderColor: col, backgroundColor: col,
                borderWidth: 2.2, pointRadius: 3, pointHitRadius: 8, tension: 0.25 });
    });
    charts.tj = new Chart($("#tj-chart"), {
      type: "line",
      data: { datasets: ds },
      options: {
        maintainAspectRatio: false, animation: false, parsing: false,
        interaction: { mode: "nearest", intersect: false },
        plugins: {
          legend: { labels: { filter: (it) => !it.text.startsWith("_"),
                              font: { family: "Arial, Helvetica, sans-serif", size: 11 } } },
          tooltip: { callbacks: {
            title: (its) => its.length ? seasonLabel(Math.round(its[0].parsed.x)) : "",
            label: (it) => {
              if (it.dataset.label.startsWith("_")) return null;
              const raw = it.raw || {};
              const val = fmt === "pct" ? it.parsed.y.toFixed(1) + "%" : signed(it.parsed.y, 1);
              return `${it.dataset.label}: ${val}` + (raw.pct != null ? ` · ${raw.pct}th pctile` : "");
            },
          } },
        },
        scales: {
          x: { type: "linear", ticks: { stepSize: 1, callback: (v) => Number.isInteger(v) ? seasonLabel(v) : "",
               font: { family: "Arial, Helvetica, sans-serif", size: 10 } }, grid: { color: chartGrid() } },
          y: { title: { display: true, text: yLabel }, grid: { color: chartGrid() } },
        },
      },
    });
    $("#tj-note").textContent = band && series.some((c) => c.hi.length) ? "Band: 95%" : "";
  }

  function drawTrajectory() {
    const years = +$("#tj-proj").value;
    const optimal = +$("#tj-opt").value === 1;
    const band = +$("#tj-band").value === 1;
    const metric = ($("#tj-metric") && $("#tj-metric").value) || "booker";
    if (metric !== "booker") { drawSkillTrajectory(metric, band); return; }
    const careers = TJ.players.map((p) => tjCareer(p.pid)).filter(Boolean);
    $("#tj-chips").innerHTML = careers.map((c, i) =>
      `<button class="comp-chip" data-rm="${c.last.pid}" style="border-color:${TJ_COLORS[i % TJ_COLORS.length]}">` +
      `${c.name}<small> remove</small></button>`).join("");
    destroy("tj");
    if (!careers.length) {
      $("#tj-note").textContent = "Type a name above to add a player.";
      return;
    }
    const ds = [];
    careers.forEach((c, i) => {
      const col = TJ_COLORS[i % TJ_COLORS.length];
      // raw per-game on-court net (the noisy observable the model filters)
      if (c.dots.length) {
        ds.push({ label: "_dots", type: "scatter", data: c.dots,
                  pointBackgroundColor: hexA(col, 0.4), pointBorderColor: "transparent",
                  pointRadius: 2.0, pointHitRadius: 0 });
      }
      // 95% band on the realized rating (every player)
      if (band) {
        ds.push({ label: "_hi", data: c.hi, borderColor: "transparent", pointRadius: 0, fill: false });
        ds.push({ label: "_lo", data: c.lo, borderColor: "transparent", pointRadius: 0,
                  fill: "-1", backgroundColor: hexA(col, 0.09) });
      }
      ds.push({ label: c.name, data: c.pts, borderColor: col, backgroundColor: col,
                borderWidth: 2.2, pointRadius: 0, pointHitRadius: 6, tension: 0.25 });
      if (years > 0) {
        const proj = tjProjection(c, years, optimal);
        if (band) {
          ds.push({ label: "_hi", data: proj.map((p) => ({ x: p.x, y: p.hi })),
                    borderColor: "transparent", pointRadius: 0, fill: false });
          ds.push({ label: "_lo", data: proj.map((p) => ({ x: p.x, y: p.lo })),
                    borderColor: "transparent", pointRadius: 0, fill: "-1",
                    backgroundColor: hexA(col, 0.07) });
        }
        ds.push({ label: `${c.name} (proj)`, data: proj.map((p) => ({ x: p.x, y: p.y })),
                  borderColor: col, borderDash: [6, 5], borderWidth: 1.8, pointRadius: 2.5,
                  pointBackgroundColor: col, fill: false });
      }
    });
    charts.tj = new Chart($("#tj-chart"), {
      type: "line",
      data: { datasets: ds },
      options: {
        maintainAspectRatio: false, animation: false, parsing: false,
        interaction: { mode: "nearest", intersect: false },
        plugins: {
          legend: { labels: { filter: (it) => !it.text.startsWith("_"),
                              font: { family: "Arial, Helvetica, sans-serif", size: 11 } } },
          tooltip: { callbacks: {
            title: (its) => its.length ? seasonLabel(Math.ceil(its[0].parsed.x)) : "",
            label: (it) => it.dataset.label.startsWith("_") ? null
              : `${it.dataset.label}: ${signed(it.parsed.y, 1)} / 100 poss`,
          } },
        },
        scales: {
          x: { type: "linear", ticks: { stepSize: 1, callback: (v) => Number.isInteger(v) ? seasonLabel(v) : "",
               font: { family: "Arial, Helvetica, sans-serif", size: 10 } }, grid: { color: chartGrid() } },
          y: { title: { display: true, text: "BOOKER (+/- per 100 poss)" },
               grid: { color: chartGrid() } },
        },
      },
    });
    $("#tj-note").textContent = "Line: rating · dots: 10-game form · dashed: projection" + (optimal ? " at optimal usage" : "") + (band ? " · band: 95%" : "");
    // decision read
    const vp = $("#tj-verdict-panel");
    if (years > 0 && careers.length >= 1) {
      vp.hidden = false;
      const reads = careers.map((c, i) => {
        const proj = tjProjection(c, years, optimal);
        const avg = proj.slice(1).reduce((a, p) => a + p.y, 0) / years;
        const dir = proj[years].y - proj[0].y;
        const trend = dir > 0.4 ? "ascending" : dir < -0.4 ? "declining" : "flat";
        return { name: c.name, avg, trend, now: proj[0].y, color: TJ_COLORS[i % TJ_COLORS.length] };
      }).sort((a, b) => b.avg - a.avg);
      $("#tj-verdict").innerHTML = reads.map((r, i) =>
        `<div class="tj-verdict-row"><span class="tj-rank">${i + 1}</span>` +
        `<span class="tj-name" style="border-left:3px solid ${r.color};padding-left:8px">${r.name}</span>` +
        `<span>now ${signed(r.now, 1)}</span><span>avg next ${years}y <b>${signed(r.avg, 1)}</b></span>` +
        `<span class="${r.trend === "ascending" ? "pos" : r.trend === "declining" ? "neg" : ""}">${r.trend}</span></div>`).join("");
    } else vp.hidden = true;
  }

  function renderTrade() {
    const T = D.trade;
    if (!T || !T.players) {
      $("#trade-lede").textContent = "Trade data unavailable — re-run export_dashboard_data.py.";
      return;
    }
    const cap = T.capRules || {};
    $("#trade-lede").textContent = seasonLabel(T.season);
    if (cap.cap) {
      $("#trade-cap-hint").textContent =
        `cap ${money(cap.cap)} · tax ${money(cap.tax)} · MLE ${money(cap.mle)}`;
    }

    const teams = Object.keys(T.teamNet).sort();
    const selA = $("#trade-team-a"), selB = $("#trade-team-b");
    if (!tradeReady) {
      selA.innerHTML = teams.map((t) => `<option value="${t}">${t} \u2014 ${teamName(t)}</option>`).join("");
      selB.innerHTML = `<option value="FA">Free agents (sign)</option>`
        + teams.map((t) => `<option value="${t}">${t} \u2014 ${teamName(t)}</option>`).join("");
      selA.value = teams.includes("LAL") ? "LAL" : teams[0];
      selB.value = teams.includes("NOP") ? "NOP" : teams[1] || teams[0];
      selA.addEventListener("change", fillTradePlayers);
      selB.addEventListener("change", fillTradePlayers);
      $("#trade-players-a").addEventListener("change", limitTradeSelection);
      $("#trade-players-b").addEventListener("change", limitTradeSelection);
      $("#trade-run").addEventListener("click", runTrade);
      tradeReady = true;
    }
    fillTradePlayers();
    drawTradeBaseline();
  }

  function tradeRoster(team) {
    if (team === "FA") return faPool();
    return (D.trade.players || [])
      .filter((p) => p.team === team)
      .sort((a, b) => b.minutes - a.minutes);
  }

  function fillTradePlayers() {
    const ta = $("#trade-team-a").value, tb = $("#trade-team-b").value;
    const ra = tradeRoster(ta), rb = tradeRoster(tb);
    const mk = (list, id) => {
      $(id).innerHTML = list.map((p) =>
        `<option value="${p.pid}">${p.player} (${p.minutes} min, ${signed(p.waaTotal, 1)} WAA, ${money(p.marketAav2026)})</option>`).join("");
    };
    mk(ra, "#trade-players-a");
    mk(rb, "#trade-players-b");
  }

  function netContribOnTeam(p, team, minutesOverride) {
    const tm = D.trade.teamMinutes[team] || 1;
    const mn = minutesOverride != null ? minutesOverride : p.minutes;
    const pres = mn / (tm / 5.0);
    return p.impactTotal * pres;
  }

  function playerSalary2026(p) {
    return p.marketAav2026 || p.fairAav2026 || 0;
  }

  function runTrade() {
    const T = D.trade;
    const ta = $("#trade-team-a").value, tb = $("#trade-team-b").value;
    if (ta === tb) return;
    const pidsA = selectedTradePids("#trade-players-a");
    const pidsB = selectedTradePids("#trade-players-b");
    if (!pidsA.length && !pidsB.length) return;

    const findP = (pool, id) => pool.find((p) => p.pid === id) || T.players.find((p) => p.pid === id);
    const outA = pidsA.map((id) => findP(tradeRoster(ta), id)).filter(Boolean);
    const outB = pidsB.map((id) => findP(tradeRoster(tb), id)).filter(Boolean);
    const inA = outB, inB = outA;

    let newNetA = T.teamNet[ta];
    let newNetB = T.teamNet[tb];
    outA.forEach((p) => { newNetA -= netContribOnTeam(p, ta); });
    outB.forEach((p) => { newNetB -= netContribOnTeam(p, tb); });
    inA.forEach((p) => { newNetA += netContribOnTeam(p, ta, p.minutes); });
    inB.forEach((p) => { newNetB += netContribOnTeam(p, tb, p.minutes); });

    const dA = T.k * (newNetA - T.teamNet[ta]);
    const dB = T.k * (newNetB - T.teamNet[tb]);
    const wA0 = T.teamSimWins[ta] || T.teamWins[ta] || 0;
    const wB0 = T.teamSimWins[tb] || T.teamWins[tb] || 0;
    const faB = tb === "FA";
    const chA0 = champCurve().base[ta] || 0, chB0 = champCurve().base[tb] || 0;
    const chA1 = champAfter(ta, newNetA);
    const chB1 = faB ? chB0 : champAfter(tb, newNetB);

    const salInA = inA.map(playerSalary2026);
    const matchA = salaryMatch(outA.map(playerSalary2026), salInA);
    const matchB = salaryMatch(outB.map(playerSalary2026), inB.map(playerSalary2026));

    // biggest rotation-balance shift after the deal (spacing / rim / creation / perim D)
    const fitTag = (team, out, gets) => {
      if (team === "FA") return "";
      const bf = teamFit(tradeRoster(team)), af = teamFit(rosterAfter(team, out, gets));
      if (!bf || !af) return "";
      let best = null;
      bf.forEach((b, i) => { const d = af[i].val - b.val; if (!best || Math.abs(d) > Math.abs(best.d)) best = { name: b.name, d }; });
      if (!best || Math.abs(best.d) < 1) return `<div class="sb-fit">fit \u2248 unchanged</div>`;
      return `<div class="sb-fit ${best.d >= 0 ? "pos" : "neg"}">${best.d >= 0 ? "\u25b2 +" : "\u25bc "}${Math.round(best.d)} ${best.name}</div>`;
    };
    const teamCard = (team, w0, dW, ch0, ch1, out, gets) => {
      const dch = (ch1 - ch0) * 100;
      return `<div class="sb-card">
        <div class="sb-team">${tname(team)}</div>
        <div class="sb-hero">
          <div class="sb-hlbl">Championship odds</div>
          <div class="sb-hval">${(ch0 * 100).toFixed(1)}<span class="sb-to">\u2192</span><b class="${dch >= 0 ? "pos" : "neg"}">${(ch1 * 100).toFixed(1)}%</b></div>
          <div class="sb-hdelta ${dch >= 0 ? "pos" : "neg"}">${dch >= 0 ? "+" : ""}${dch.toFixed(1)} title pts</div>
        </div>
        <div class="sb-row"><span>Projected wins</span><b>${fmt(w0, 1)} \u2192 ${fmt(w0 + dW, 1)} <span class="${dW >= 0 ? "pos" : "neg"}">(${signed(dW, 1)})</span></b></div>
        ${fitTag(team, out, gets)}
        <div class="sb-moves">gets <b>${gets.map((p) => p.player).join(", ") || "\u2014"}</b></div>
        ${out.length ? `<div class="sb-moves out">sends ${out.map((p) => p.player).join(", ")}</div>` : ""}
      </div>`;
    };
    // verdict by championship-odds swing (the hero metric); tie-break on wins
    let verdict, vcls, legal;
    if (faB) {
      const cost = salInA.reduce((a, b) => a + b, 0);
      verdict = `${ta} signs ${inA.map((p) => p.player).join(", ") || "\u2014"}`;
      vcls = "win"; legal = true;
      $("#trade-cards").dataset.faCost = money(cost);
    } else {
      const swA = chA1 - chA0, swB = chB1 - chB0;
      if (Math.abs(swA - swB) < 0.005 && Math.abs(dA - dB) < 1.0) { verdict = "Fair deal \u2014 both sides roughly even"; vcls = "even"; }
      else if (swA > swB || (Math.abs(swA - swB) < 0.005 && dA >= dB)) verdict = `${ta} wins this deal`, vcls = "win";
      else verdict = `${tb} wins this deal`, vcls = "win";
      legal = matchA.ok && matchB.ok;
    }
    const legalHtml = faB
      ? `<span class="sb-legal ok">signs for ${$("#trade-cards").dataset.faCost}/yr</span>`
      : `<span class="sb-legal ${legal ? "ok" : "bad"}">${legal ? "Salary-legal" : "Salary mismatch"}</span>`;
    $("#trade-cards").innerHTML = `<div class="scoreboard">
      <div class="sb-verdict ${vcls}"><span>${verdict}</span>${legalHtml}</div>
      <div class="sb-grid ${faB ? "solo" : ""}">${teamCard(ta, wA0, dA, chA0, chA1, outA, inA)}${faB ? "" : teamCard(tb, wB0, dB, chB0, chB1, outB, inB)}</div>
      ${tradeAlphaHtml([tradeAlphaTag(ta, outA, inA), tradeAlphaTag(tb, outB, inB)])}
    </div>`;

    // --- trade impact breakdown: skill profile, timeline (age), depth (minutes) ---
    const sideAgg = (list) => {
      const mn = list.reduce((a, p) => a + p.minutes, 0);
      const w = (f) => mn ? list.reduce((a, p) => a + (f(p) || 0) * p.minutes, 0) / mn : null;
      return { n: list.length, min: mn, off: w((p) => p.gradeOff), def: w((p) => p.gradeDef), age: w((p) => p.age) };
    };
    const dCell = (ov, nv, dec, invert) => {
      if (ov == null && nv == null) return "—";
      const d = (nv || 0) - (ov || 0);
      const cls = (invert ? -d : d) >= 0 ? "pos" : "neg";
      return `${ov == null ? "—" : ov.toFixed(dec)} → ${nv == null ? "—" : nv.toFixed(dec)} <span class="${cls}">(${d >= 0 ? "+" : ""}${d.toFixed(dec)})</span>`;
    };
    const impactRow = (team, out, inc) => {
      const o = sideAgg(out), i = sideAgg(inc);
      return `<div class="ti-team"><div class="ti-name">${ttag(team)} sends ${out.length}, gets ${inc.length}</div>` +
        `<div class="ti-grid">` +
        `<div><span class="ti-k">Offense skill</span>${dCell(o.off, i.off, 0)}</div>` +
        `<div><span class="ti-k">Defense skill</span>${dCell(o.def, i.def, 0)}</div>` +
        `<div><span class="ti-k">Avg age</span>${dCell(o.age, i.age, 1, true)}</div>` +
        `<div><span class="ti-k">Rotation min in/out</span>${dCell(o.min, i.min, 0)}</div>` +
        `</div></div>`;
    };
    let imp = document.getElementById("trade-impact");
    if (!imp) { imp = document.createElement("div"); imp.id = "trade-impact"; imp.className = "panel"; $("#trade-cards").insertAdjacentElement("afterend", imp); }
    imp.innerHTML = `<h3 class="panel-title">Trade impact — skill, timeline & depth</h3>` +
      impactRow(ta, outA, inA) + impactRow(tb, outB, inB);

    // --- roster fit / balance (Bible-grounded, descriptive) ---
    const fitRow = (team, out, inc) => {
      const before = teamFit(tradeRoster(team)), after = teamFit(rosterAfter(team, out, inc));
      if (!before || !after) {
        return `<div class="ti-team"><div class="ti-name">${ttag(team)} roster fit — insufficient style data</div></div>`;
      }
      const cells = before.map((b, i) => {
        const a = after[i], d = a.val - b.val, cls = d >= 0 ? "pos" : "neg";
        const gap = a.val < 34 ? ` <span class="fit-gap" title="${b.desc}">thin</span>` : "";
        return `<div><span class="ti-k">${b.name}${gap}</span>${Math.round(b.val)} → ${Math.round(a.val)} ` +
          `<span class="${cls}">(${d >= 0 ? "+" : ""}${Math.round(d)})</span></div>`;
      }).join("");
      return `<div class="ti-team"><div class="ti-name">${ttag(team)} rotation balance (percentile)</div><div class="ti-grid">${cells}</div></div>`;
    };
    let fit = document.getElementById("trade-fit");
    if (!fit) { fit = document.createElement("div"); fit.id = "trade-fit"; fit.className = "panel"; imp.insertAdjacentElement("afterend", fit); }
    fit.innerHTML = `<h3 class="panel-title">Roster fit &amp; balance</h3>` +
      fitRow(ta, outA, inA) + fitRow(tb, outB, inB);

    const namesA = outA.map((p) => p.player).join(", ") || "(none)";
    const namesB = outB.map((p) => p.player).join(", ") || "(none)";
    $("#trade-lede").textContent = `${ta} sends ${namesA} for ${namesB}.`;

    const contractRows = [...outA, ...inA, ...outB, ...inB]
      .filter((p, i, arr) => arr.findIndex((x) => x.pid === p.pid) === i);
    $("#trade-contract-table thead").innerHTML =
      "<tr><th class=\"col-text\">Player</th><th>Team</th><th>Age</th><th>WAA</th>" +
      "<th>True Value</th><th>Market AAV</th><th>Surplus</th><th>Tier</th></tr>";
    $("#trade-contract-table tbody").innerHTML = contractRows.map((p) => {
      const tier = p.waaTotal >= 6 ? "max" : p.waaTotal >= 3.5 ? "star" : p.waaTotal >= 1.5 ? "starter" : "MLE band";
      return `<tr><td class="col-text namecell">${p.player}</td><td>${ttag(p.team)}</td>` +
        `<td>${p.age || "\u2014"}</td><td>${signed(p.waaTotal, 1)}</td>` +
        `<td>${money(p.fairAav2026)}</td><td>${money(p.marketAav2026)}${p.isKnownDeal ? "*" : ""}</td>` +
        `<td class="${p.surplus >= 0 ? "pos" : "neg"}">${money(p.surplus)}</td>` +
        `<td>${tier}</td></tr>`;
    }).join("");

    const rows = [
      { team: ta, before: wA0, after: wA0 + dA, netB: T.teamNet[ta], netA: newNetA },
      { team: tb, before: wB0, after: wB0 + dB, netB: T.teamNet[tb], netA: newNetB },
    ];
    $("#trade-table thead").innerHTML =
      "<tr><th>Team</th><th>Proj wins before</th><th>Proj wins after</th><th>Delta</th><th>Net before</th><th>Net after</th></tr>";
    $("#trade-table tbody").innerHTML = rows.map((r) =>
      `<tr><td>${tname(r.team)}</td>` +
      `<td>${fmt(r.before, 1)}</td><td><b>${fmt(r.after, 1)}</b></td>` +
      `<td class="${r.after - r.before >= 0 ? "pos" : "neg"}">${signed(r.after - r.before, 1)}</td>` +
      `<td>${signed(r.netB, 1)}</td><td>${signed(r.netA, 1)}</td></tr>`).join("");
  }

  function drawTradeBaseline() {
    const T = D.trade;
    if (!T) return;
    const pre = (D.preseason || []).filter((p) => p.season === T.season)
      .sort((a, b) => b.projWins - a.projWins);
    if (!pre.length) return;
    $("#trade-table thead").innerHTML =
      "<tr><th>Team</th><th>Preseason proj W</th><th>Pred net</th><th>Playoff %</th></tr>";
    $("#trade-table tbody").innerHTML = pre.map((r) =>
      `<tr><td>${tname(r.team)}</td>` +
      `<td><b>${fmt(r.projWins, 1)}</b></td><td>${signed(r.predNet, 1)}</td>` +
      `<td>${(r.pPlayoff * 100).toFixed(0)}%</td></tr>`).join("");
  }

  /* ===================================================================== *
   *  STAT LEADERS
   * ===================================================================== */
  // one-table true-skill leaders board (key, short header). Values + hover-raw are
  // formatted from each skill's stored `fmt` via fmtSkillVal / skillTitle.
  const LEADER_COLS = [
    ["grade", "Grade"],
    ["bookerScore", "BOOKER"],
    ["offense", "Off"],
    ["defense", "Def"],
    ["def_interior", "IntD"],
    ["def_perimeter", "PerD"],
    ["three_pct", "3P%"],
    ["rim_finish", "Rim%"],
    ["efficiency", "eFG%"],
    ["shot_making", "ShotMk"],
    ["self_creation", "SelfCr"],
    ["playmaking", "AST"],
    ["creation", "Creat"],
    ["foul_draw", "FTDraw"],
    ["free_throw", "FT%"],
    ["ball_security", "BallSec"],
    ["off_gravity", "OffGrav"],
    ["on_gravity", "OnGrav"],
    ["rebounding", "REB"],
    ["steals", "STL"],
    ["rim_protect", "BLK"],
    ["discipline", "Disc"],
    ["rim_contest", "RimCon"],
    ["perimeter_contest", "PerimCon"],
  ];
  let leadersInit = false;
  const ldSort = { key: "grade", dir: -1 };
  function renderLeaders() {
    if (!leadersInit) {
      leadersInit = true;
      const seasons = Array.from(new Set(D.players.filter((p) => hasSkills(p))
        .map((p) => p.season))).sort((a, b) => b - a);
      $("#ld-season").innerHTML = seasons.map((s) => `<option value="${s}">${seasonLabelFull(s)}</option>`).join("");
      defaultSeason($("#ld-season"));
      $("#ld-season").addEventListener("change", drawLeaders);
      $("#ld-min").addEventListener("change", drawLeaders);
      $("#ld-table thead").addEventListener("click", (e) => {
        const th = e.target.closest("th"); if (!th || !th.dataset.key) return;
        const k = th.dataset.key;
        if (ldSort.key === k) ldSort.dir *= -1; else { ldSort.key = k; ldSort.dir = -1; }
        drawLeaders();
      });
    }
    drawLeaders();
  }
  function ldVal(p, key) {
    if (key === "grade") return p.grade;
    if (key === "bookerScore") return p.bookerScore;
    if (key === "min") return p.min;
    if (key === "player") return p.player;
    return p.skills && p.skills[key] ? p.skills[key].val : null;
  }
  function drawLeaders() {
    const season = +$("#ld-season").value, mn = +$("#ld-min").value;
    const pool = D.players.filter((p) => p.season === season && hasSkills(p) && p.min >= mn);
    pool.sort((a, b) => {
      const A = ldVal(a, ldSort.key), B = ldVal(b, ldSort.key);
      if (A == null) return 1; if (B == null) return -1;
      if (typeof A === "string") return A.localeCompare(B) * (ldSort.dir < 0 ? -1 : 1);
      return (A - B) * ldSort.dir;
    });
    const arrow = (k) => ldSort.key === k ? `<span class="arrow">${ldSort.dir < 0 ? "▼" : "▲"}</span>` : "";
    $("#ld-table thead").innerHTML = "<tr>" +
      `<th>#</th><th class="col-text" data-key="player">Player</th><th>Team</th>` +
      `<th data-key="min">Min${arrow("min")}</th>` +
      LEADER_COLS.map(([k, sh]) => `<th data-key="${k}" title="${k}">${sh}${arrow(k)}</th>`).join("") + "</tr>";
    $("#ld-table tbody").innerHTML = pool.slice(0, 200).map((p, i) => {
      const cells = LEADER_COLS.map(([k]) => {
        if (k === "grade") {
          return p.grade != null
            ? `<td style="background:${pctColor(p.grade, 0.5)}" title="sticky age-curved team-independent grade"><b>${p.gradeLetter}</b> <small>${p.grade}</small></td>`
            : "<td>—</td>";
        }
        if (k === "bookerScore") {
          return p.bookerScore != null ? `<td><b>${signed(p.bookerScore, 1)}</b></td>` : "<td>—</td>";
        }
        const s = p.skills[k];
        if (!s) return "<td>—</td>";
        return `<td style="background:${pctColor(s.pct, 0.5)}" title="${skillTitle(s)}">${fmtSkillVal(s)}</td>`;
      }).join("");
      return `<tr class="clickable" data-pid="${p.pid}" data-season="${p.season}">` +
        `<td>${i + 1}</td><td class="col-text">${p.player}</td>` +
        `<td>${ttag(p.team)}</td><td>${p.min.toLocaleString()}</td>${cells}</tr>`;
    }).join("");
    $$("#ld-table tbody tr.clickable").forEach((tr) =>
      tr.addEventListener("click", () => openPlayer(+tr.dataset.pid)));
  }

  /* ===================================================================== *
   *  MATCHUPS  (descriptive scouting view; not a win-prob predictor)
   * ===================================================================== */
  let muInit = false;
  const muSeasons = () => Array.from(new Set(D.players.filter(hasSkills).map((p) => p.season))).sort((a, b) => b - a);
  const muTeams = (s) => Array.from(new Set(D.players.filter((p) => p.season === s && hasSkills(p)).map((p) => p.team)))
    .filter((t) => t && t !== "?").sort();
  function teamProfile(season, team) {
    const roster = D.players.filter((p) => p.season === season && p.team === team && p.min >= 200 && hasSkills(p));
    if (!roster.length) return null;
    const wpct = {}, keys = new Set();
    roster.forEach((p) => Object.keys(p.skills).forEach((k) => keys.add(k)));
    keys.forEach((k) => {
      let num = 0, den = 0;
      roster.forEach((p) => { const s = p.skills[k]; if (s) { num += s.pct * p.min; den += p.min; } });
      if (den) wpct[k] = num / den;
    });
    const wh = (list) => { const t = list.reduce((a, p) => a + p.min, 0); return t ? list.reduce((a, p) => a + (p.heightIn || 0) * p.min, 0) / t : null; };
    const byH = roster.filter((p) => p.heightIn).sort((a, b) => b.heightIn - a.heightIn);
    const n = Math.max(3, Math.round(byH.length * 0.4));
    let gn = 0, gd = 0;
    roster.forEach((p) => { if (p.grade != null) { gn += p.grade * p.min; gd += p.min; } });
    return { wpct, front: wh(byH.slice(0, n)), back: wh(byH.slice(-n)), grade: gd ? gn / gd : null };
  }
  const avgKeys = (prof, ks) => { const v = ks.map((k) => prof.wpct[k]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const ftIn = (inch) => inch == null ? "—" : `${Math.floor(inch / 12)}'${Math.round(inch % 12)}"`;
  const muPct = (v) => v == null ? "—" : `<span class="mu-pct" style="color:${pctColor(v)}">${Math.round(v)}</span>`;
  function muSection(title, sub, rows) {
    let h = `<div class="mu-sec">${title}<small>${sub}</small></div>`;
    rows.forEach(([lab, lv, rv, f]) => {
      const fmt = f || muPct, lWin = lv != null && rv != null && lv >= rv, rWin = lv != null && rv != null && rv > lv;
      h += `<div class="mu-row"><span class="mu-a ${lWin ? "mu-win" : ""}">${fmt(lv)}</span>` +
        `<span class="mu-lab">${lab}</span><span class="mu-b ${rWin ? "mu-win" : ""}">${fmt(rv)}</span></div>`;
    });
    return h;
  }
  function renderMatchup() {
    const seasons = muSeasons();
    if (!seasons.length) { $("#mu-body").innerHTML = "<p class='result-note'>No skill data available.</p>"; return; }
    if (!muInit) {
      muInit = true;
      $("#mu-season").innerHTML = seasons.map((s) => `<option value="${s}">${seasonLabelFull(s)}</option>`).join("");
      defaultSeason($("#mu-season"));
      $("#mu-season").addEventListener("change", () => { fillMuTeams(); drawMatchup(); });
      $("#mu-team-a").addEventListener("change", drawMatchup);
      $("#mu-team-b").addEventListener("change", drawMatchup);
      fillMuTeams();
    }
    drawMatchup();
  }
  function fillMuTeams() {
    const teams = muTeams(+$("#mu-season").value), a = $("#mu-team-a"), b = $("#mu-team-b");
    const opt = teams.map((t) => `<option value="${t}">${t} — ${teamName(t)}</option>`).join("");
    a.innerHTML = opt; b.innerHTML = opt;
    a.value = teams.includes("OKC") ? "OKC" : teams[0];
    b.value = teams.includes("SAS") ? "SAS" : (teams[1] || teams[0]);
  }
  function drawMatchup() {
    const s = +$("#mu-season").value, ta = $("#mu-team-a").value, tb = $("#mu-team-b").value;
    const A = teamProfile(s, ta), B = teamProfile(s, tb);
    if (!A || !B) { $("#mu-body").innerHTML = "<p class='result-note'>Pick two teams with rotation data.</p>"; return; }
    const RIM_ATT = ["rim_finish", "on_gravity"], RIM_PROT = ["rim_protect", "rim_contest"],
      SHOOT = ["three_pct", "off_gravity"], PERIM_D = ["perimeter_contest", "steals"], CREATE = ["playmaking", "creation"];
    let h = `<div class="mu-head"><div class="mu-t">${ta}<small>${teamName(ta)}</small>` +
      `<b style="color:${pctColor(A.grade)}">${A.grade != null ? Math.round(A.grade) : "—"}</b><em>team grade</em></div>` +
      `<div class="mu-vs">vs</div><div class="mu-t">${tb}<small>${teamName(tb)}</small>` +
      `<b style="color:${pctColor(B.grade)}">${B.grade != null ? Math.round(B.grade) : "—"}</b><em>team grade</em></div></div>`;
    h += muSection("Size", `${ta} — ${tb} · minutes-weighted rotation height`, [
      ["Frontcourt height", A.front, B.front, ftIn], ["Backcourt height", A.back, B.back, ftIn]]);
    h += muSection(`When ${ta} attacks`, `${ta} offense — ${tb} defense · percentile vs league`, [
      ["Rim", avgKeys(A, RIM_ATT), avgKeys(B, RIM_PROT)],
      ["Outside shooting", avgKeys(A, SHOOT), avgKeys(B, PERIM_D)],
      ["Playmaking / creation", avgKeys(A, CREATE), avgKeys(B, PERIM_D)]]);
    h += muSection(`When ${tb} attacks`, `${ta} defense — ${tb} offense · percentile vs league`, [
      ["Rim", avgKeys(A, RIM_PROT), avgKeys(B, RIM_ATT)],
      ["Outside shooting", avgKeys(A, PERIM_D), avgKeys(B, SHOOT)],
      ["Playmaking / creation", avgKeys(A, PERIM_D), avgKeys(B, CREATE)]]);
    $("#mu-body").innerHTML = h;
  }

  /* ===================================================================== *
   *  DIAGNOSTICS
   * ===================================================================== */
  let diagReady = false;
  function renderDiagnostics() {
    const d = D.diagnostics;
    if (!d) { $("#diag-intro").textContent = "Diagnostics unavailable."; return; }
    $("#diag-intro").innerHTML = `${d.model} · 95% credible intervals (±1.96·SD).`;

    // backtest table
    const bt = d.backtest;
    $("#diag-backtest thead").innerHTML =
      "<tr><th class='col-text'>Model</th><th>Net RMSE</th><th>Wins R²</th><th>90% cov.</th></tr>";
    $("#diag-backtest tbody").innerHTML = bt.rows.map((r) =>
      `<tr><td class="col-text">${r.model}</td><td>${fmt(r.netRmse, 2)}</td>` +
      `<td>${fmt(r.winsR2, 3)}</td><td>${r.cov90 != null ? fmt(r.cov90, 3) : "—"}</td></tr>`).join("");
    $("#diag-backtest-note").textContent = bt.note;

    // True Value equation
    const tv = d.trueValue;
    $("#diag-tv-eq").innerHTML =
      `monotonic GBM (BOOKER&uarr;, age&darr;), uncapped tail · n=${tv.n} signings · value read at age ${tv.refAge}`;

    // credible intervals table (top players)
    $("#diag-intervals thead").innerHTML =
      "<tr><th class='col-text'>Player</th><th>BOOKER</th><th>Off ±95%</th><th>Def ±95%</th></tr>";
    $("#diag-intervals tbody").innerHTML = d.intervals.map((p) => {
      const ci = (v, sd) => `${signed(v, 1)}<span class="ci">±${(1.96 * sd).toFixed(1)}</span>`;
      return `<tr><td class="col-text">${p.player}</td><td>${signed(p.booker, 1)}</td>` +
        `<td>${ci(p.off, p.offSd)}</td><td>${ci(p.def, p.defSd)}</td></tr>`;
    }).join("");

    if (diagReady) return;   // charts only need building once
    diagReady = true;

    // SD-vs-minutes bars
    const sd = d.sdByMinutes;
    new Chart($("#diag-sd-chart"), {
      type: "bar",
      data: { labels: sd.map((b) => b.bin),
        datasets: [
          { label: "Off SD", data: sd.map((b) => b.sdOff), backgroundColor: "rgba(122,40,32,.75)" },
          { label: "Def SD", data: sd.map((b) => b.sdDef), backgroundColor: "rgba(47,93,52,.7)" },
        ] },
      options: { maintainAspectRatio: false,
        plugins: { legend: { position: "bottom", labels: { boxWidth: 12, usePointStyle: true } } },
        scales: { x: { title: { display: true, text: "minutes played" }, grid: { display: false } },
          y: { title: { display: true, text: "posterior SD (pts/100)" }, grid: { color: COL.grid } } } },
    });

    // FA scatter: BOOKER (prior season) vs signed AAV, with the fitted monotonic
    // True Value curve (young ref age) and an older-age curve (the age penalty).
    const pts = d.faScatter.map((f) => ({ x: f.booker, y: f.aav / 1e6 }));
    const young = tv.curveYoung.map((c) => ({ x: c.booker, y: c.aav / 1e6 }));
    const old = tv.curveOld.map((c) => ({ x: c.booker, y: c.aav / 1e6 }));
    new Chart($("#diag-fa-chart"), {
      type: "scatter",
      data: { datasets: [
        { label: "FA signings", data: pts, backgroundColor: "rgba(36,28,18,.4)", pointRadius: 3 },
        { type: "line", label: `True Value (age ${tv.refAge})`, data: young, borderColor: COL.accent,
          borderWidth: 2.5, pointRadius: 0, fill: false, tension: .2 },
        { type: "line", label: "same skill, age 33", data: old, borderColor: COL.grey,
          borderWidth: 2, borderDash: [5, 4], pointRadius: 0, fill: false, tension: .2 },
      ] },
      options: { maintainAspectRatio: false,
        plugins: { legend: { position: "bottom", labels: { boxWidth: 12, usePointStyle: true } } },
        scales: { x: { title: { display: true, text: "BOOKER score (season before FA)" }, grid: { color: COL.grid } },
          y: { title: { display: true, text: "value ($M, 2026)" }, grid: { color: COL.grid } } } },
    });
  }

  /* ===================================================================== *
   *  METHODOLOGY
   * ===================================================================== */
  function renderMethod() {
    if (window.renderMethodPage) return window.renderMethodPage(D);   // assets/method.js
  }

  /* ===================================================================== *
   *  FOTMOB SHELL \u2014 Matches / Match / Table / Teams / More
   * ===================================================================== */
  const TEAM_COLOR = {
    ATL:"#C8102E", BOS:"#007A33", BRK:"#5c5c66", CHI:"#CE1141", CHO:"#00788C",
    CLE:"#860038", DAL:"#00538C", DEN:"#0E2240", DET:"#C8102E", GSW:"#1D428A",
    HOU:"#CE1141", IND:"#FDBB30", LAC:"#C8102E", LAL:"#552583", MEM:"#5D76A9",
    MIA:"#98002E", MIL:"#00471B", MIN:"#0C2340", NOP:"#0C2340", NYK:"#F58426",
    OKC:"#007AC1", ORL:"#0077C0", PHI:"#006BB6", PHO:"#E56020", POR:"#E03A3E",
    SAC:"#5A2D81", SAS:"#8a8d8f", TOR:"#CE1141", UTA:"#002B5C", WAS:"#002B5C",
  };
  window.BOOKER_TEAM_COLOR = TEAM_COLOR;                 // explore.js (team chart builder)
  const FM = { games: D.games || [], pg: D.playerGames || {}, gameR: null,
               date: null, mtab: "ratings", curGi: null, standMode: null };
  // official NBA logos (data_ingest/fetch_team_logos.py -> assets/logos/{ABBR}.svg)
  const tmono = (ab, cls) => TEAM_COLOR[ab]
    ? `<span class="tm ${cls || ""}"><img src="assets/logos/${ab}.svg" alt="${ab}" title="${teamName(ab)}" loading="lazy"></span>`
    : `<span class="tm tm-txt ${cls || ""}">${ab}</span>`;
  const tname = (ab) => TEAM_COLOR[ab]
    ? `<span class="team-tag team-name"><img src="assets/logos/${ab}.svg" alt="" loading="lazy">${teamName(ab)}</span>` : teamName(ab);
  // table chip: small logo + abbreviation (plain chip for FA / unknown codes)
  function ttag(ab) {
    return TEAM_COLOR[ab]
      ? `<span class="team-tag"><img src="assets/logos/${ab}.svg" alt="" loading="lazy">${ab}</span>`
      : `<span class="team-tag">${ab == null ? "" : ab}</span>`;
  }
  // logo as a Chart.js point marker; charts redraw once the SVG has loaded
  const _logoImg = {};
  function logoImg(ab, px) {
    const k = ab + ":" + px;
    if (_logoImg[k]) return _logoImg[k];
    const im = new Image(px, px);
    im.onload = () => Object.values(charts).forEach((c) => c && c.draw && c.draw());
    im.src = `assets/logos/${ab}.svg`;
    return (_logoImg[k] = im);
  }
  const teamRGBA = (ab, a) => {
    const h = (TEAM_COLOR[ab] || "#888888").slice(1);
    return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
  };
  const rbCls = (r) => r >= 9 ? "rb-blu" : r >= 8 ? "rb-brt" : r >= 7 ? "rb-grn" : r >= 6 ? "rb-org" : "rb-red";
  const rbadge = (r, big) => r == null ? "" :
    `<span class="rb ${big ? "big " : ""}${rbCls(r)}">${Number(r).toFixed(1)}</span>`;
  const score10 = (imp) => Math.max(2, Math.min(10, 6.6 + 1.15 * Math.asinh((imp || 0) / 6)));
  const dHuman = (iso) => {
    const d = new Date(iso + "T12:00:00");
    return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  };
  // latest realized player row per pid (name/team lookups)
  let _rowByPid = null;
  function rowOf(pid) {
    if (!_rowByPid) {
      _rowByPid = {};
      D.players.forEach((p) => {
        if (p.predictive) return;
        const c = _rowByPid[p.pid];
        if (!c || p.season > c.season) _rowByPid[p.pid] = p;
      });
    }
    return _rowByPid[pid];
  }
  function gameRatings(gi) {
    if (!FM.gameR) {
      FM.gameR = {};
      Object.keys(FM.pg).forEach((pid) => {
        FM.pg[pid].forEach((e) => (FM.gameR[e[0]] = FM.gameR[e[0]] || []).push([+pid, e[1], e]));
      });
    }
    return FM.gameR[gi] || [];
  }

  /* ---- Matches ---------------------------------------------------------- */
  function fmDates() {
    if (FM._dates) return FM._dates;
    FM._dates = Array.from(new Set(FM.games.map((g) => g.date))).sort();
    return FM._dates;
  }
  function defaultDate() {
    const played = FM.games.filter((g) => g.hPts != null).map((g) => g.date).sort();
    return played.length ? played[played.length - 1] : fmDates()[0];
  }
  function renderMatches() {
    if (!FM.date) FM.date = defaultDate();
    const dates = fmDates();
    const i = Math.max(0, dates.indexOf(FM.date));
    const win = dates.slice(Math.max(0, i - 2), Math.min(dates.length, i + 3));
    $("#fm-datebar").innerHTML =
      `<button class="db-arrow" data-d="prev">&lsaquo;</button>` +
      win.map((d) => `<button data-d="${d}" class="${d === FM.date ? "on" : ""}">${dHuman(d)}</button>`).join("") +
      `<button class="db-arrow" data-d="next">&rsaquo;</button>`;
    const gs = FM.games.map((g, gi) => ({ ...g, gi })).filter((g) => g.date === FM.date);
    const season = gs.length ? gs[0].season : null;
    $("#fm-matchdays").innerHTML =
      `<div class="league-head">NBA <small>${season ? seasonLabel(season) : ""}${gs.some((g) => g.type === "P") ? " \u00b7 Playoffs" : ""}</small></div>` +
      `<div class="match-list">` + gs.map(matchRowHtml).join("") + `</div>`;
  }
  function matchRowHtml(g) {
    const done = g.hPts != null;
    const hw = done && g.hPts > g.aPts, aw = done && g.aPts > g.hPts;
    const side = done
      ? `<span class="ft">FT</span>${g.type === "P" ? `<span class="po">PLAYOFFS</span>` : ""}`
      : (g.pHome != null
          ? `<span class="when">${g.type === "P" ? "PO" : ""}</span><span class="odds">${Math.round(g.pHome * 100)}% \u00b7 ${Math.round((1 - g.pHome) * 100)}%</span>`
          : `<span class="when">TBD</span>`);
    return `<div class="match-row" data-gi="${g.gi}">
      <div class="mr-teams">
        <div class="mr-t ${done && !hw ? "loser" : ""}">${tmono(g.home)} ${teamName(g.home)}${done ? `<span class="pts">${g.hPts}</span>` : ""}</div>
        <div class="mr-t ${done && !aw ? "loser" : ""}">${tmono(g.away)} ${teamName(g.away)}${done ? `<span class="pts">${g.aPts}</span>` : ""}</div>
      </div>
      <div class="mr-side">${side}</div></div>`;
  }
  $("#fm-datebar").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const dates = fmDates(), i = dates.indexOf(FM.date);
    if (b.dataset.d === "prev") FM.date = dates[Math.max(0, i - 1)];
    else if (b.dataset.d === "next") FM.date = dates[Math.min(dates.length - 1, i + 1)];
    else FM.date = b.dataset.d;
    renderMatches();
  });
  $("#fm-matchdays").addEventListener("click", (e) => {
    const r = e.target.closest(".match-row"); if (r) openMatch(+r.dataset.gi);
  });

  /* ---- Match page -------------------------------------------------------- */
  function openMatch(gi) {
    FM.curGi = gi; FM.mtab = "ratings";
    const g = FM.games[gi];
    const done = g.hPts != null;
    showView("match");
    $("#fm-match-head").innerHTML = `<div class="mh"><div class="mh-row">
      <div class="mh-team" data-t="${g.home}">${tmono(g.home, "xl")}<span>${teamName(g.home)}</span></div>
      <div>${done ? `<div class="mh-score">${g.hPts} \u2013 ${g.aPts}</div><div class="mh-sub">Full time${g.type === "P" ? " \u00b7 Playoffs" : ""}</div>`
                  : `<div class="mh-when">${dHuman(g.date)}</div><div class="mh-sub">${seasonLabel(g.season)}${g.type === "P" ? " \u00b7 Playoffs" : ""}</div>`}</div>
      <div class="mh-team" data-t="${g.away}">${tmono(g.away, "xl")}<span>${teamName(g.away)}</span></div>
    </div>${g.pHome != null || shotsOf(g) ? probBarHtml(g) : ""}</div>`;
    renderMatchTabs();
  }
  // post-game shot-quality layer (forecast/game_shots.py): line score, four factors, xPTS, deserved win %
  const shotsOf = (g) => (g && g.hPts != null && D.gameShots && D.gameShots[String(g.id)]) || null;
  function gameShotsHtml(g) {
    const s = shotsOf(g); if (!s) return "";
    const nq = Math.max(s.q.home.length, s.q.away.length);
    const qh = Array.from({ length: nq }, (_, i) => i < 4 ? `Q${i + 1}` : nq > 5 ? `OT${i - 3}` : "OT");
    const line = (side, ab) => `<tr><td class="col-text">${tname(ab)}</td>${s.q[side].map((v) => `<td>${v}</td>`).join("")}<td><b>${s.pts[side]}</b></td></tr>`;
    const pc = (v) => v == null ? "—" : (100 * v).toFixed(1);
    const x = (v) => `<span class="xg">${v}</span>`;
    const ff = (side, ab) => { const f = s.ff[side];
      return `<tr><td class="col-text">${tname(ab)}</td><td><b>${s.pts[side]}</b></td><td>${x(s.xpts[side].toFixed(1))}</td>
        <td>${pc(f.efg)}</td><td>${x(pc(f.xefg))}</td><td>${pc(f.tov)}</td><td>${pc(f.orb)}</td><td>${x(pc(f.xorb))}</td><td>${pc(f.ftr)}</td>${s.sq ? `<td>${s.sq[side] && s.sq[side][0] != null ? signed(s.sq[side][0], 1) : "—"}</td>` : ""}</tr>`; };
    return `<div class="panel"><div class="table-scroll"><table class="grid gs-line"><thead><tr><th class="col-text"></th>${qh.map((q) => `<th>${q}</th>`).join("")}<th>T</th></tr></thead>
        <tbody>${line("home", g.home)}${line("away", g.away)}</tbody></table></div></div>
      <div class="panel"><h3 class="panel-title">Four factors <span class="panel-hint">x = expected from shot quality and who took the shot</span></h3>
        <div class="table-scroll"><table class="grid gs-ff"><thead><tr><th class="col-text"></th>
          <th title="points">PTS</th><th title="expected points: every shot at its expected make rate, free throws as made">xPTS</th>
          <th title="effective FG%">eFG%</th><th title="expected eFG% from shot location and type">xeFG%</th>
          <th title="turnovers per 100 plays">TOV%</th><th title="offensive rebound % on missed field goals">ORB%</th>
          <th title="expected ORB% from where the misses were">xORB%</th><th title="free throws made per FGA">FT rate</th>${s.sq ? `<th title="expected points per 100 possessions from its shots and FT trips, vs what this opponent usually allows; garbage time excluded">Shots vs opp</th>` : ""}</tr></thead>
          <tbody>${ff("home", g.home)}${ff("away", g.away)}</tbody></table></div></div>`;
  }
  function probBarHtml(g) {
    const p = g.pHome, s = shotsOf(g);
    const bar = (q, lab) => `<div class="probbar"><span class="ph" style="flex:${q}"></span><span class="pa" style="flex:${1 - q}"></span></div>
      <div class="prob-legend"><span>${g.home} ${(q * 100).toFixed(0)}%</span><span>${lab}</span><span>${g.away} ${((1 - q) * 100).toFixed(0)}%</span></div>`;
    return `<div style="max-width:560px;margin:10px auto 0">
      ${p != null ? bar(p, "model pre-game") : ""}${s && s.dwin != null ? `<div style="margin-top:8px">${bar(s.dwin, "shot quality, post-game (excl. garbage time)")}</div>` : ""}
      ${g.mHome != null ? `<div class="prob-legend" style="margin-top:2px"><span>${g.home} ${(g.mHome * 100).toFixed(0)}%</span><span style="color:var(--muted-2)">market close</span><span>${g.away} ${((1 - g.mHome) * 100).toFixed(0)}%</span></div>` : ""}
    </div>`;
  }
  function renderMatchTabs() {
    const g = FM.games[FM.curGi];
    const hasR = gameRatings(FM.curGi).length > 0;
    const tabs = [];
    if (hasR) tabs.push(["ratings", "Player ratings"]);
    if (boxOf(g)) tabs.push(["box", "Box score"]);
    tabs.push(["preview", g.hPts != null ? "Model view" : "Preview"], ["h2h", "H2H"]);
    if (!tabs.some((t) => t[0] === FM.mtab)) FM.mtab = tabs[0][0];
    $("#fm-match-tabs").innerHTML = tabs.map(([k, l]) =>
      `<button data-mt="${k}" class="${FM.mtab === k ? "on" : ""}">${l}</button>`).join("");
    nav(`#/match/${g.id}/${FM.mtab}`);
    const body = $("#fm-match-body");
    if (FM.mtab === "ratings") body.innerHTML = matchRatingsHtml(g);
    else if (FM.mtab === "box") body.innerHTML = matchBoxHtml(g);
    else if (FM.mtab === "preview") body.innerHTML = matchPreviewHtml(g);
    else body.innerHTML = matchH2HHtml(g);
  }
  const boxOf = (g) => (D.box && D.box[String(g.id)]) || null;
  function matchBoxHtml(g) {
    const b = boxOf(g);
    const side = (ab) => {
      const rows = b.filter((r) => r[2] === ab && r[4] > 0).sort((x, y) => y[3] - x[3] || y[4] - x[4]);
      const dnp = b.filter((r) => r[2] === ab && r[4] === 0).map((r) => r[1]);
      const tot = (j) => rows.reduce((s, r) => s + r[j], 0);
      const gsx = shotsOf(g), px = gsx && gsx.pxpts ? gsx.pxpts : null;
      const xcell = (pid) => px ? `<td class="xg">${px[String(pid)] != null ? (+px[String(pid)]).toFixed(1) : "0.0"}</td>` : "";
      return `<h3 class="sub-head">${tmono(ab)} ${teamName(ab)}</h3><div class="table-scroll"><table class="grid"><thead><tr>
        <th class="col-text">Player</th><th>MIN</th><th>PTS</th>${px ? `<th title="expected points: his shots at his own expected make rates (shot location, type, and his shooting by shot type), plus made free throws">xPTS</th>` : ""}<th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>3PM</th><th>FG</th><th>FT</th><th>TO</th></tr></thead><tbody>` +
        rows.map((r) => `<tr class="rl-row" data-pid="${r[0]}"><td class="col-text">${r[1]}${r[3] ? "" : ' <span class="muted">bench</span>'}</td><td>${r[4]}</td><td><b>${r[5]}</b></td>${xcell(r[0])}
          <td>${r[6]}</td><td>${r[7]}</td><td>${r[8]}</td><td>${r[9]}</td><td>${r[10]}</td><td>${r[11]}-${r[12]}</td><td>${r[13]}-${r[14]}</td><td>${r[15]}</td></tr>`).join("") +
        `<tr><td class="col-text"><b>Team</b></td><td></td><td><b>${tot(5)}</b></td>${px ? `<td class="xg">${gsx.xpts[ab === g.home ? "home" : "away"].toFixed(1)}</td>` : ""}<td>${tot(6)}</td><td>${tot(7)}</td><td>${tot(8)}</td><td>${tot(9)}</td><td>${tot(10)}</td>
          <td>${tot(11)}-${tot(12)}</td><td>${tot(13)}-${tot(14)}</td><td>${tot(15)}</td></tr></tbody></table></div>` +
        (dnp.length ? `<p class="result-note">Did not play: ${dnp.join(", ")}</p>` : "");
    };
    return gameShotsHtml(g) + side(g.home) + side(g.away) + `<p class="result-note">Box score: ESPN.</p>`;
  }
  function matchRatingsHtml(g) {
    const rs = gameRatings(FM.curGi).slice().sort((a, b) => b[1] - a[1]);
    if (!rs.length) return `<p class="result-note">No player tracking for this game (partial 2026 stint feed).</p>`;
    const best = rs[0][0];
    const bx = {}; (boxOf(g) || []).forEach((r) => (bx[r[0]] = r));
    const side = (ab) => {
      const rows = rs.filter(([pid]) => (bx[pid] ? bx[pid][2] : (rowOf(pid) || {}).team) === ab);
      return `<div class="rating-list" style="flex:1;min-width:260px">
        <div class="rl-head">${tmono(ab)} ${teamName(ab)}</div>` +
        rows.map(([pid, r, e]) => {
          const p = rowOf(pid), b = bx[pid], w = whyRating(e);
          return `<div class="rl-row" data-pid="${pid}"${w ? ` title="${w.text}"` : ""}><span class="nm">${p ? p.player : (b ? b[1] : pid)}</span>` +
            `${pid === best ? `<span class="motm">MOTM</span>` : ""}<span class="mn">${b ? `${b[4]} min, ${b[5]}-${b[6]}-${b[7]}` : ""}</span>${rbadge(r)}</div>`;
        }).join("") + `</div>`;
    };
    return `<div style="display:flex;gap:12px;flex-wrap:wrap">${side(g.home)}${side(g.away)}</div>
      <p class="result-note">Lineup impact, 0\u201310 \u00b7 6.6 = average game \u00b7 garbage time excluded</p>`;
  }
  /* ---- expected stat lines (game previews) -------------------------------------------
   * 1) the props model's game-specific line (forecast/props.py: rates updated every game,
   *    pace of both teams, injury report; conditional on playing), next ~7 game days;
   * 2) otherwise season rates: per-game numbers so far blended with the preseason line
   *    (PACE_K games of expectation, as the 82-game pace), top 10 in minutes, CBS-listed
   *    absences removed, minutes scaled to 240 with counting stats scaled alongside. */
  const PROP_BY_GID = (() => {
    const P = D.props; if (!P || !P.rows) return {};
    const C = Object.fromEntries(P.cols.map((c, i) => [c, i])), by = {};
    P.rows.forEach((r) => (by[r[C.gid]] = by[r[C.gid]] || []).push({ pid: r[C.pid], name: r[C.name], team: r[C.team],
      min: r[C.min], pts: r[C.pts], reb: r[C.reb], ast: r[C.ast], tpm: r[C.tpm], stl: r[C.stl], blk: r[C.blk], status: r[C.status] || "" }));
    return by;
  })();
  function seasonRateLines(ab, date) {
    const cbs = (D.fantasy && D.fantasy.injCbs) || {};
    const out = (pid) => { const x = cbs[pid]; return !!x && (x[3] === 1 || (x[2] && x[2] > date)); };
    const rows = D.players.filter((p) => p.season === LIVE_SEASON && p.team === ab && !out(p.pid)).map((p) => {
      const L = p.live || {}, X = XEXP[p.pid] || {}, gp = L.gp || 0;
      const bl = (a, e) => (a == null ? e : e == null ? a : (gp * a + PACE_K * e) / (gp + PACE_K));
      return { pid: p.pid, name: p.player, team: ab, min: bl(L.mpg, X.mpg), pts: bl(L.pts, X.pts), reb: bl(L.reb, X.reb),
               ast: bl(L.ast, X.ast), tpm: bl(L.tpm, X.tpm), stl: bl(L.stl, X.stl), blk: bl(L.blk, X.blk), status: "" };
    }).filter((r) => r.min > 0).sort((a, b) => b.min - a.min).slice(0, 10);
    const f = 240 / Math.max(1, rows.reduce((s, r) => s + r.min, 0));
    rows.forEach((r) => ["min", "pts", "reb", "ast", "tpm", "stl", "blk"].forEach((k) => { if (r[k] != null) r[k] *= f; }));
    return rows;
  }
  function expectedLinesHtml(g) {
    if (g.hPts != null || g.season !== LIVE_SEASON) return "";
    const props = PROP_BY_GID[g.id];
    const n1 = (v) => (v == null ? "—" : (+v).toFixed(1));
    const side = (ab) => {
      const rows = (props ? props.filter((r) => r.team === ab) : seasonRateLines(ab, g.date)).sort((a, b) => b.min - a.min);
      if (!rows.length) return "";
      const tot = (k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
      return `<div><h3 class="sub-head">${tmono(ab)} ${teamName(ab)}</h3><div class="table-scroll"><table class="grid xl-table"><thead><tr>
        <th class="col-text">Player</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>3PM</th><th>STL</th><th>BLK</th></tr></thead><tbody>` +
        rows.map((r) => `<tr class="rl-row" data-pid="${r.pid}"><td class="col-text">${r.name}${r.status ? ` <span class="ts-inj gtd" title="injury report">${r.status.toUpperCase().slice(0, 1)}</span>` : ""}</td>
          <td>${Math.round(r.min)}</td><td><b>${n1(r.pts)}</b></td><td>${n1(r.reb)}</td><td>${n1(r.ast)}</td><td>${n1(r.tpm)}</td><td>${n1(r.stl)}</td><td>${n1(r.blk)}</td></tr>`).join("") +
        // totals only for the 240-minute season-rate rotation; "if he plays" lines don't add up to a team
        (props ? `</tbody></table></div></div>` : `<tr class="ts-tot"><td class="col-text">Total</td><td></td><td><b>${Math.round(tot("pts"))}</b></td><td>${Math.round(tot("reb"))}</td><td>${Math.round(tot("ast"))}</td>
          <td>${n1(tot("tpm"))}</td><td>${n1(tot("stl"))}</td><td>${n1(tot("blk"))}</td></tr></tbody></table></div></div>`);
    };
    const h = side(g.home), a = side(g.away);       // home first, as in the match header
    if (!a && !h) return "";
    return `<div class="panel"><h3 class="panel-title">Expected stat lines <span class="panel-hint">${props ? "per game, if he plays" : "season rates"}</span></h3>
      <div class="xl-wrap">${h}${a}</div></div>`;
  }
  function matchPreviewHtml(g) {
    const done = g.hPts != null;
    const rows = [];
    if (g.pHome != null) rows.push(`<div class="vderiv-line"><em>Model home win prob</em><b>${(g.pHome * 100).toFixed(1)}%</b></div>`);
    if (g.mHome != null) rows.push(`<div class="vderiv-line"><em>Market close</em><b>${(g.mHome * 100).toFixed(1)}%</b></div>`);
    if (g.pHome != null && g.mHome != null)
      rows.push(`<div class="vderiv-line"><em>Model \u2212 market edge (home)</em><b class="${g.pHome > g.mHome ? "pos" : "neg"}">${((g.pHome - g.mHome) * 100).toFixed(1)}pp</b></div>`);
    if (done && g.pHome != null) {
      const hit = (g.pHome >= 0.5) === (g.hPts > g.aPts);
      rows.push(`<div class="vderiv-line"><em>Result vs model</em><b class="${hit ? "pos" : "neg"}">${hit ? "model favorite won" : "upset vs model"}</b></div>`);
    }
    return `<div class="panel">${rows.join("") || `<p class="result-note">No model line for this game.</p>`}</div>` + expectedLinesHtml(g);
  }
  function matchH2HHtml(g) {
    const pair = [g.home, g.away];
    const met = FM.games.map((x, gi) => ({ ...x, gi }))
      .filter((x) => pair.includes(x.home) && pair.includes(x.away) && x.hPts != null);
    if (!met.length) return `<p class="result-note">No completed meetings in the data window.</p>`;
    return `<div class="match-list">` + met.map(matchRowHtml).join("") + `</div>`;
  }
  $("#fm-match-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    FM.mtab = b.dataset.mt; renderMatchTabs();
  });
  $("#fm-match-body").addEventListener("click", (e) => {
    const r = e.target.closest(".rl-row"); if (r) { openPlayer(+r.dataset.pid); return; }
    const m = e.target.closest(".match-row"); if (m) openMatch(+m.dataset.gi);
  });
  $("#fm-match-head").addEventListener("click", (e) => {
    const t = e.target.closest(".mh-team"); if (t) openTeam(t.dataset.t);
  });
  $("#match-back").addEventListener("click", () => routeView("matches"));

  /* ---- Table (standings) ------------------------------------------------- */
  const CONF_E = new Set(["ATL","BOS","BRK","CHO","CHI","CLE","DET","IND","MIA","MIL","NYK","ORL","PHI","TOR","WAS"]);
  // live season: actual record so far + projected wins now vs the preseason projection.
  // The in-season timeline (forecast.inseason) runs on its own scale (no preseason tail
  // shrink), so "now" = preseason projection + the timeline's move since its first
  // snapshot -- the change is measured within one model, anchored on the preseason number.
  function standLive() {
    const S = lastFull + 1;
    const tl = (D.timeline || []).filter((z) => z.season === S);
    if (!tl.length) return null;
    const dates = Array.from(new Set(tl.map((z) => z.date))).sort();
    const at = (d) => Object.fromEntries(tl.filter((z) => z.date === d).map((z) => [z.team, z]));
    const t0 = at(dates[0]), t1 = at(dates[dates.length - 1]);
    const rec = {};
    FM.games.forEach((g) => {
      if (g.season !== S || g.type !== "R" || g.hPts == null) return;
      const u = (t, won) => { const a = rec[t] = rec[t] || { w: 0, l: 0 }; a.w += won; a.l += 1 - won; };
      u(g.home, g.hPts > g.aPts ? 1 : 0); u(g.away, g.aPts > g.hPts ? 1 : 0);
    });
    // daily re-simulation (forecast/live_odds.py): real record + remaining schedule
    const LO = D.liveOdds && Object.fromEntries((D.liveOdds.rows || []).map((x) => [x.team, x]));
    return (D.preseason || []).filter((p) => p.season === S).map((p) => {
      const pre = p.projWins != null ? p.projWins : p.simMean;
      const a = t0[p.team], b = t1[p.team];
      const d = a && b ? b.projFinal - a.projFinal : 0;
      const r = rec[p.team] || { w: 0, l: 0 };
      const dn = a && b && a.predNet != null && b.predNet != null ? b.predNet - a.predNet : 0;
      const o = LO && LO[p.team];
      if (o) return { team: p.team, w: r.w, l: r.l, pre, now: o.projWins, d: o.projWins - pre, net: o.net,
                      po: o.pPlayoff, poPre: p.pPlayoff, ch: o.pChamp, chPre: p.pChamp };
      return { team: p.team, w: r.w, l: r.l, pre, now: pre + d, d, net: p.predNet + dn,
               po: p.pPlayoff, poPre: p.pPlayoff, ch: p.pChamp, chPre: p.pChamp };
    });
  }
  function renderStandingsLive() {
    const rows = standLive();
    const pct = (v) => v == null ? "\u2013" : v >= 0.995 ? ">99%" : v > 0 && v < 0.005 ? "<1%" : v === 0 ? "\u2014" : Math.round(100 * v) + "%";
    const conf = (filter) => {
      const rs = rows.filter((r) => filter(r.team)).sort((a, b) => b.now - a.now);
      return `<div class="stand"><div class="st-head st-live"><span>#</span><span>Team</span><span>W</span><span>L</span>` +
        `<span title="projected wins now">PROJ</span><span title="change in projected wins since the preseason projection">\u0394 PRE</span>` +
        `<span class="netcol" title="current model net rating">NET</span><span title="chance to finish top 8 in the conference">PO%</span>` +
        `<span title="chance to win the title">TITLE</span></div>` +
        rs.map((r, i) => `<div class="st-row st-live ${i < 6 ? "q-play" : i < 10 ? "q-pin" : ""}" data-t="${r.team}">
          <span class="pos-n">${i + 1}</span>
          <span class="tnm">${tmono(r.team)} ${teamName(r.team)}</span>
          <span>${r.w}</span><span>${r.l}</span>
          <span title="preseason ${r.pre.toFixed(1)}"><b>${r.now.toFixed(1)}</b></span>
          <span class="${r.d >= 0.05 ? "pos" : r.d <= -0.05 ? "neg" : ""}">${signed(r.d, 1)}</span>
          <span class="netcol">${signed(r.net, 1)}</span>
          <span class="heat" style="${heatCss(r.po)}" title="preseason ${pct(r.poPre)}">${pct(r.po)}</span>
          <span class="heat" style="${heatCss(r.ch)}" title="preseason ${pct(r.chPre)}">${pct(r.ch)}</span></div>`).join("") + `</div>`;
    };
    $("#fm-standings").innerHTML =
      `<div class="section-rule">Western Conference</div>` + conf((t) => !CONF_E.has(t)) +
      `<div class="section-rule">Eastern Conference</div>` + conf((t) => CONF_E.has(t));
  }
  function renderStandings() {
    const hasLive = !!standLive();
    if (FM.standMode == null) FM.standMode = hasLive ? "live" : "proj";
    const hasRounds = !!(D.liveOdds && D.liveOdds.rows && D.liveOdds.rows.length && D.liveOdds.rows[0].pR2 != null);
    const modes = [...(hasLive ? [["live", `${seasonLabel(lastFull + 1)} so far`]] : []),
                   ...(hasRounds ? [["odds", "Playoff odds"]] : []),
                   ["proj", `${seasonLabel(lastFull + 1)} ${hasLive ? "preseason" : "projected"}`], ["final", `${seasonLabel(lastFull)} final`],
                   ["bracket", "Playoffs"]];
    $("#fm-stand-mode").innerHTML = modes.map(([k, l]) =>
      `<button data-m="${k}" class="${FM.standMode === k ? "on" : ""}">${l}</button>`).join("");
    if (FM.standMode === "bracket") { renderBracket(); return; }
    if (FM.standMode === "odds") { renderRoundOdds(); return; }
    if (FM.standMode === "live") { renderStandingsLive(); return; }
    const rows = FM.standMode === "proj" ? standProj() : standFinal();
    const conf = (name, filter) => {
      const rs = rows.filter((r) => filter(r.team));
      rs.sort((a, b) => b.w - a.w || b.net - a.net);
      return `<div class="stand"><div class="st-head"><span>#</span><span>Team</span><span>W</span><span>L</span>` +
        `<span>${FM.standMode === "proj" ? "PO%" : "PCT"}</span><span class="netcol">NET</span>` +
        `<span>${FM.standMode === "proj" ? "TITLE" : "FORM"}</span></div>` +
        rs.map((r, i) => `<div class="st-row ${i < 6 ? "q-play" : i < 10 ? "q-pin" : ""}" data-t="${r.team}">
          <span class="pos-n">${i + 1}</span>
          <span class="tnm">${tmono(r.team)} ${teamName(r.team)}</span>
          <span>${r.w}</span><span>${r.l}</span><span class="${r.midP != null ? "heat" : ""}" style="${heatCss(r.midP)}">${r.mid}</span>
          <span class="netcol">${signed(r.net, 1)}</span>
          <span class="${r.lastP != null ? "heat" : ""}" style="text-align:right;${heatCss(r.lastP)}">${r.last}</span></div>`).join("") + `</div>`;
    };
    $("#fm-standings").innerHTML =
      `<div class="section-rule">Western Conference</div>` + conf("W", (t) => !CONF_E.has(t)) +
      `<div class="section-rule">Eastern Conference</div>` + conf("E", (t) => CONF_E.has(t));
  }
  function standProj() {
    return (D.preseason || []).filter((p) => p.season === lastFull + 1).map((p) => ({
      team: p.team, w: Math.round(p.projWins != null ? p.projWins : p.simMean), net: p.predNet,
      l: 82 - Math.round(p.projWins != null ? p.projWins : p.simMean),
      mid: pctS(p.pPlayoff), last: pctS(p.pChamp), midP: p.pPlayoff, lastP: p.pChamp,
    }));
  }
  function standFinal() {
    const acc = {};
    FM.games.forEach((g) => {
      if (g.season !== lastFull || g.type !== "R" || g.hPts == null) return;
      const upd = (t, pf, pa, won) => {
        const a = acc[t] = acc[t] || { w: 0, l: 0, pf: 0, pa: 0, n: 0, seq: [] };
        a.w += won; a.l += 1 - won; a.pf += pf; a.pa += pa; a.n += 1; a.seq.push(won);
      };
      upd(g.home, g.hPts, g.aPts, g.hPts > g.aPts ? 1 : 0);
      upd(g.away, g.aPts, g.hPts, g.aPts > g.hPts ? 1 : 0);
    });
    return Object.keys(acc).map((t) => {
      const a = acc[t];
      return { team: t, w: a.w, l: a.l, net: (a.pf - a.pa) / a.n,
        mid: (a.w / Math.max(1, a.w + a.l)).toFixed(3).replace(/^0/, ""),
        last: `<span class="form">` + a.seq.slice(-5).map((x) => `<i class="${x ? "w" : "l"}">${x ? "W" : "L"}</i>`).join("") + `</span>` };
    });
  }
  $("#fm-stand-mode").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    FM.standMode = b.dataset.m; renderStandings();
  });
  $("#fm-standings").addEventListener("click", (e) => {
    const b = e.target.closest(".br-season button");
    if (b) { FM.brSeason = +b.dataset.s; renderBracket(); return; }
    const s = e.target.closest(".br-series");
    if (s) { openMatch(+s.dataset.gi); return; }
    const r = e.target.closest(".st-row"); if (r) openTeam(r.dataset.t);
  });

  /* ---- Playoff knockout tree (FotMob-style) -------------------------------- */
  const R_NAMES = ["1st round", "Conf. semis", "Conf. finals", "NBA Finals"];
  function playoffSeriesData(season) {
    const acc = {};
    FM.games.forEach((g, gi) => {
      if (g.season !== season || g.type !== "P" || g.hPts == null) return;
      const sid = String(g.id);
      if (sid[0] !== "4") return;                 // play-in ids start with 5
      const rnd = +sid[5];
      if (!(rnd >= 1 && rnd <= 4)) return;
      const key = rnd + "-" + [g.home, g.away].sort().join("");
      const s = acc[key] = acc[key] || { rnd, sd: +sid[6], teams: {}, last: gi, date: g.date };
      s.teams[g.home] = (s.teams[g.home] || 0) + (g.hPts > g.aPts ? 1 : 0);
      s.teams[g.away] = (s.teams[g.away] || 0) + (g.aPts > g.hPts ? 1 : 0);
      if (g.date >= s.date) { s.date = g.date; s.last = gi; }
      s.sd = Math.min(s.sd, +sid[6]);
    });
    return Object.values(acc);
  }
  function brCard(s) {
    const ts = Object.entries(s.teams).sort((a, b) => b[1] - a[1]);
    const done = ts.length && ts[0][1] === 4;
    return `<div class="br-series ${s.rnd === 4 ? "final" : ""}" data-gi="${s.last}">` +
      ts.map(([t, w], i) =>
        `<div class="br-t ${done ? (i === 0 ? "won" : "lost") : ""}">${tmono(t)} ${t}<span class="wn">${w}</span></div>`).join("") +
      (s.rnd === 4 && done ? `<div class="br-champ">Champion: ${teamName(ts[0][0])}</div>` : "") + `</div>`;
  }
  function renderBracket() {
    const seasons = Array.from(new Set(FM.games.filter((g) => g.type === "P" && g.hPts != null)
      .map((g) => g.season))).sort();
    const pred = D.predBracket;
    if (pred && !seasons.includes(pred.season)) seasons.push(pred.season);
    if (!seasons.length) { $("#fm-standings").innerHTML = `<p class="result-note">No playoff games in the data window.</p>`; return; }
    if (!FM.brSeason || !seasons.includes(FM.brSeason)) FM.brSeason = seasons[seasons.length - 1];
    if (pred && FM.brSeason === pred.season) {
      const lr = D.liveOdds && D.liveOdds.rows;
      if (lr && lr.length && lr[0].netPo != null && D.liveOdds.po) { renderLiveBracket(seasons); return; }
      renderPredBracket(pred, seasons); return;
    }
    const ser = playoffSeriesData(FM.brSeason);
    const confOf = (s) => CONF_E.has(Object.keys(s.teams)[0]) ? "E" : "W";
    const col = (rnd, cf) => ser.filter((s) => s.rnd === rnd && (rnd === 4 || confOf(s) === cf))
      .sort((a, b) => a.sd - b.sd);
    const colHtml = (title, list) =>
      `<div class="br-col"><div class="br-col-h">${title}</div>` + list.map(brCard).join("") + `</div>`;
    $("#fm-standings").innerHTML =
      brSeasonToggle(seasons) +
      `<div class="bracket-wrap"><div class="bracket">` +
      colHtml("West · " + R_NAMES[0], col(1, "W")) +
      colHtml("West · " + R_NAMES[1], col(2, "W")) +
      colHtml("West · " + R_NAMES[2], col(3, "W")) +
      colHtml(R_NAMES[3], col(4)) +
      colHtml("East · " + R_NAMES[2], col(3, "E")) +
      colHtml("East · " + R_NAMES[1], col(2, "E")) +
      colHtml("East · " + R_NAMES[0], col(1, "E")) +
      `</div></div>`;
  }
  function brSeasonToggle(seasons) {
    const pred = D.predBracket;
    return `<div class="br-season">` + seasons.map((s) =>
      `<button data-s="${s}" class="${s === FM.brSeason ? "on" : ""}">${seasonLabel(s)}${pred && s === pred.season ? " · predicted" : ""}</button>`).join("") + `</div>`;
  }
  function renderPredBracket(pred, seasons) {
    const card = (s) => {
      const pHi = s.p, fav = pHi >= 0.5;
      return `<div class="br-series ${s.r === 4 ? "final" : ""}">
        <div class="br-t ${fav ? "won" : "lost"}">${tmono(s.hi)} ${s.hi}<span class="wn">${Math.round(pHi * 100)}%</span></div>
        <div class="br-t ${fav ? "lost" : "won"}">${tmono(s.lo)} ${s.lo}<span class="wn">${Math.round((1 - pHi) * 100)}%</span></div>
        ${s.r === 4 ? `<div class="br-champ">Projected champion: ${teamName(pred.champ)}${pred.pChamp != null ? ` · ${(pred.pChamp * 100).toFixed(0)}% title odds` : ""}</div>` : ""}
      </div>`;
    };
    const col = (rnd, cf) => pred.rounds.filter((s) => s.r === rnd && (rnd === 4 || s.conf === cf));
    const colHtml = (title, list) =>
      `<div class="br-col"><div class="br-col-h">${title}</div>` + list.map(card).join("") + `</div>`;
    $("#fm-standings").innerHTML =
      brSeasonToggle(seasons) +
      `<div class="bracket-wrap"><div class="bracket">` +
      colHtml("West · " + R_NAMES[0], col(1, "W")) +
      colHtml("West · " + R_NAMES[1], col(2, "W")) +
      colHtml("West · " + R_NAMES[2], col(3, "W")) +
      colHtml(R_NAMES[3], col(4)) +
      colHtml("East · " + R_NAMES[2], col(3, "E")) +
      colHtml("East · " + R_NAMES[1], col(2, "E")) +
      colHtml("East · " + R_NAMES[0], col(1, "E")) +
      `</div></div>
      <p class="result-note">Favorite advances \u00b7 % = series win probability</p>`;
  }

  /* ---- Playoff odds by round (538-style), from the daily season simulation --------------------- */
  const RO = { sort: "pChamp", dir: -1, conf: "all" };
  function renderRoundOdds() {
    const L = D.liveOdds, rows = L.rows.slice();
    const pct = (v) => v == null ? "\u2013" : v >= 0.995 ? ">99%" : v > 0 && v < 0.005 ? "<1%" : v <= 0 ? "\u2014" : Math.round(100 * v) + "%";
    const cols = [["pPlayin", "Make play-in", "finish 7th\u201310th in the conference"],
                  ["pPlayoff", "Make playoffs", "top 6, or through the play-in"],
                  ["pR2", "Conf. semis", "win a first-round series"], ["pCF", "Conf. finals", "reach the conference finals"],
                  ["pFinals", "Finals", "reach the NBA Finals"], ["pChamp", "Win title", "win the NBA Finals"]];
    const list = rows.filter((r) => RO.conf === "all" || (RO.conf === "E") === CONF_E.has(r.team));
    const key = (r) => RO.sort === "team" ? teamName(r.team) : RO.sort === "rec" ? r.projWins : r[RO.sort];
    list.sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * RO.dir || b.projWins - a.projWins; });
    const th = (k, l, t, cls) => `<th class="${cls || ""} sortable-h${RO.sort === k ? " on" : ""}" data-k="${k}" ${t ? `title="${t}"` : ""}>${l}${RO.sort === k ? (RO.dir < 0 ? " \u25be" : " \u25b4") : ""}</th>`;
    $("#fm-standings").innerHTML = `<div class="conf-toggle ro-conf">${[["all", "All"], ["W", "West"], ["E", "East"]].map(([k, l]) =>
        `<button data-c="${k}" class="${RO.conf === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="table-scroll"><table class="grid ro-table"><thead><tr>
        ${th("team", "Team", "", "col-text")}<th class="col-text">Conf</th>${th("net", "Net", "model net rating now, per 100")}
        ${th("rec", "Proj. record", "real record so far + simulated rest of the season")}
        ${cols.map(([k, l, t]) => th(k, l, t)).join("")}</tr></thead><tbody>
        ${list.map((r) => `<tr class="clickable" data-t="${r.team}"><td class="col-text">${tmono(r.team)} <b>${teamName(r.team)}</b> <small class="muted">${r.w}\u2013${r.l}</small></td>
          <td class="col-text">${CONF_E.has(r.team) ? "East" : "West"}</td><td>${signed(r.net, 1)}</td>
          <td>${Math.round(r.projWins)}\u2013${82 - Math.round(r.projWins)}</td>
          ${cols.map(([k]) => `<td class="ro-cell" style="${heatCss(r[k])}">${pct(r[k])}</td>`).join("")}</tr>`).join("")}
      </tbody></table></div>
      <p class="result-note">From ${(4000).toLocaleString()} simulations of the rest of the season and the postseason, including the play-in \u00b7 as of ${L.date}</p>`;
    $$(".ro-conf button").forEach((b) => (b.onclick = () => { RO.conf = b.dataset.c; renderRoundOdds(); }));
    $$(".ro-table th[data-k]").forEach((h) => (h.onclick = () => {
      const k = h.dataset.k; RO.dir = RO.sort === k ? -RO.dir : (k === "team" ? 1 : -1); RO.sort = k; renderRoundOdds(); }));
    $$(".ro-table tr[data-t]").forEach((tr) => (tr.onclick = () => openTeam(tr.dataset.t)));
  }

  /* ---- Interactive projected bracket (538-style): seeds from projected wins; every slot shows who
     could reach it and how likely; hover a team to trace its path, click a team to advance it. Odds
     are computed exactly through the bracket with the simulation's own series model. ---- */
  const BK = { forced: {}, hover: null };
  const ncdf = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
  function bkModel() {
    const L = D.liveOdds, P = L.po, R = {}; L.rows.forEach((r) => (R[r.team] = r));
    const seeds = {};
    ["W", "E"].forEach((c) => (seeds[c] = L.rows.filter((r) => (c === "E") === CONF_E.has(r.team))
      .sort((a, b) => b.projWins - a.projWins || b.net - a.net).slice(0, 10).map((r) => r.team)));
    const seedOf = {}; ["W", "E"].forEach((c) => seeds[c].forEach((t, i) => (seedOf[t] = i + 1)));
    const K = 41, shocks = [], wts = []; let ws = 0;
    for (let i = 0; i < K; i++) { const z = -4 + 8 * i / (K - 1); shocks.push(z * P.seriesSd); const w = Math.exp(-z * z / 2); wts.push(w); ws += w; }
    const sp = (pg) => { const q = 1 - pg; return pg ** 4 * (1 + 4 * q + 10 * q * q + 20 * q * q * q); };
    const cache = {};
    const series = (a, b) => {           // P(a beats b), a hosts
      const k = a + b; if (k in cache) return cache[k];
      const gap = R[a].netPo - R[b].netPo + P.seriesHca; let s = 0;
      for (let i = 0; i < K; i++) s += wts[i] * sp(ncdf((gap + shocks[i]) / P.gameSd));
      return (cache[k] = s / ws);
    };
    const game = (h, a) => ncdf((R[h].netPo - R[a].netPo + P.hca) / P.gameSd);
    const better = (a, b) => (seedOf[a] !== seedOf[b] && CONF_E.has(a) === CONF_E.has(b)) ? seedOf[a] < seedOf[b]
      : (R[a].projWins > R[b].projWins || (R[a].projWins === R[b].projWins && R[a].net >= R[b].net));
    return { R, seeds, seedOf, series, game, better };
  }
  function bkCompute(M) {
    const F = BK.forced, S = {}, kids = {};
    const fix = (id, dist) => {          // apply a forced winner if it is still possible
      if (F[id] && dist[F[id]] > 1e-9) return { [F[id]]: 1 };
      if (F[id]) delete F[id];
      return dist;
    };
    const one = (t) => ({ [t]: 1 });
    const meet = (A, B, kind, fixedHome) => {
      const out = {};
      for (const a in A) for (const b in B) {
        const p = A[a] * B[b]; if (!p) continue;
        let w;
        if (kind === "game") w = M.game(a, b);                         // a hosts
        else w = M.better(a, b) ? M.series(a, b) : 1 - M.series(b, a);
        out[a] = (out[a] || 0) + p * w; out[b] = (out[b] || 0) + p * (1 - w);
      }
      return out;
    };
    const loser = (A, B, win) => { const o = {}; for (const t in A) o[t] = A[t] - (win[t] || 0) * (t in A ? 1 : 0);
      for (const t in B) o[t] = (o[t] || 0) + B[t] - (win[t] || 0) * (t in A ? 0 : 1); return o; };
    ["W", "E"].forEach((c) => {
      const s = M.seeds[c];
      const A7 = one(s[6]), A8 = one(s[7]);
      const w78 = fix(c + "s7", meet(A7, A8, "game"));
      const l78 = { [s[6]]: 1 - (w78[s[6]] || 0), [s[7]]: 1 - (w78[s[7]] || 0) };
      const w910 = fix(c + "pi9", meet(one(s[8]), one(s[9]), "game"));
      const w8 = fix(c + "s8", meet(l78, w910, "game"));
      S[c + "s7"] = w78; S[c + "pi9"] = w910; S[c + "s8"] = w8;
      kids[c + "s7"] = [s[6], s[7]]; kids[c + "pi9"] = [s[8], s[9]]; kids[c + "s8"] = [c + "s7", c + "pi9"];
      const seedD = [0, 1, 2, 3, 4, 5].map((i) => one(s[i])).concat([w78, w8]);
      const seedId = [s[0], s[1], s[2], s[3], s[4], s[5], c + "s7", c + "s8"];
      const PAIRS = [[0, 7], [3, 4], [2, 5], [1, 6]];
      const r1 = PAIRS.map(([i, j], k) => { const id = c + "r1" + k; kids[id] = [seedId[i], seedId[j]];
        return (S[id] = fix(id, meet(seedD[i], seedD[j], "series"))); });
      const r2 = [0, 1].map((k) => { const id = c + "r2" + k; kids[id] = [c + "r1" + (2 * k), c + "r1" + (2 * k + 1)];
        return (S[id] = fix(id, meet(r1[2 * k], r1[2 * k + 1], "series"))); });
      kids[c + "cf"] = [c + "r20", c + "r21"];
      S[c + "cf"] = fix(c + "cf", meet(r2[0], r2[1], "series"));
    });
    kids.F = ["Wcf", "Ecf"];
    S.F = fix("F", meet(S.Wcf, S.Ecf, "series"));
    return { S, kids };
  }
  function bkForce(id, t, kids, S) {     // advance t through slot id and every earlier slot on its path
    BK.forced[id] = t;
    if (id.endsWith("s8")) {               // the 8 seed is the 7/8 LOSER or the 9/10 winner
      const c = id[0], pair = kids[c + "s7"];
      if (pair.includes(t)) BK.forced[c + "s7"] = pair.find((x) => x !== t);
      else BK.forced[c + "pi9"] = t;
      return;
    }
    (kids[id] || []).forEach((k) => { if (S[k] && (S[k][t] || 0) > 0) bkForce(k, t, kids, S); });
  }
  function renderLiveBracket(seasons) {
    const M = bkModel(), { S, kids } = bkCompute(M);
    const slot = (id, label, final) => {
      const d = Object.entries(S[id]).filter((x) => x[1] > 0.0005).sort((a, b) => b[1] - a[1]);
      const top = d.slice(0, 3), more = d.length - top.length;
      return `<div class="bk-slot${final ? " final" : ""}" data-id="${id}"><div class="bk-lab">${label}</div>` +
        top.map(([t, p]) => `<div class="bk-team${BK.forced[id] === t ? " forced" : ""}" data-t="${t}" data-id="${id}">
          ${tmono(t)}<span class="bk-ab">${M.seedOf[t] ? `<small>${M.seedOf[t]}</small> ` : ""}${t}</span>
          <span class="bk-p" style="${heatCss(p)}">${p >= 0.995 ? ">99" : p < 0.01 ? "<1" : Math.round(100 * p)}%</span></div>`).join("") +
        (more > 0 ? `<div class="bk-more">+${more} more</div>` : "") + `</div>`;
    };
    const conf = (c) => ({
      pi: `<div class="br-col"><div class="br-col-h">Play-in</div>${slot(c + "s7", "7 seed")}${slot(c + "s8", "8 seed")}</div>`,
      r1: `<div class="br-col"><div class="br-col-h">1st round</div>${["1 v 8", "4 v 5", "3 v 6", "2 v 7"].map((l, k) => slot(c + "r1" + k, l)).join("")}</div>`,
      r2: `<div class="br-col"><div class="br-col-h">Conf. semis</div>${slot(c + "r20", "")}${slot(c + "r21", "")}</div>`,
      cf: `<div class="br-col"><div class="br-col-h">${c === "W" ? "West" : "East"} champion</div>${slot(c + "cf", "")}</div>`,
    });
    const w = conf("W"), e = conf("E");
    const nf = Object.keys(BK.forced).length;
    $("#fm-standings").innerHTML = brSeasonToggle(seasons) +
      `<p class="result-note bk-note">Seeds as projected today. Hover a team to trace its path; click a team to advance it.
        ${nf ? `<button class="link-btn" id="bk-reset">reset ${nf} pick${nf > 1 ? "s" : ""}</button>` : ""}</p>
      <div class="bracket-wrap"><div class="bracket bk${BK.hover ? " hov" : ""}">${w.pi}${w.r1}${w.r2}${w.cf}
        <div class="br-col bk-fcol"><div class="br-col-h">NBA champion</div>${slot("F", "", true)}</div>
        ${e.cf}${e.r2}${e.r1}${e.pi}</div></div>
      <div class="bk-path" id="bk-path">${BK.hover ? bkPath(BK.hover, S, M) : "&nbsp;"}</div>
      <p class="result-note">Play-in: 7 hosts 8, 9 hosts 10, the 7/8 loser hosts the 9/10 winner for the 8 seed. The Playoff odds table also counts seeding uncertainty.</p>`;
    const root = $("#fm-standings");
    if ($("#bk-reset")) $("#bk-reset").onclick = () => { BK.forced = {}; renderLiveBracket(seasons); };
    root.querySelectorAll(".bk-team").forEach((el) => {
      el.onmouseenter = () => { BK.hover = el.dataset.t; root.querySelector(".bk").classList.add("hov");
        root.querySelectorAll(".bk-team").forEach((x) => x.classList.toggle("hl", x.dataset.t === BK.hover));
        $("#bk-path").innerHTML = bkPath(BK.hover, S, M); };
      el.onmouseleave = () => { BK.hover = null; root.querySelector(".bk").classList.remove("hov");
        root.querySelectorAll(".bk-team.hl").forEach((x) => x.classList.remove("hl")); };
      el.onclick = (ev) => { ev.stopPropagation(); const id = el.dataset.id, t = el.dataset.t;
        if (BK.forced[id] === t) delete BK.forced[id]; else bkForce(id, t, kids, S);
        BK.hover = null; renderLiveBracket(seasons); };
    });
  }
  function bkPath(t, S, M) {
    const c = CONF_E.has(t) ? "E" : "W", sd = M.seedOf[t];
    const pIn = sd && sd <= 6 ? 1 : (S[c + "s7"][t] || 0) + (S[c + "s8"][t] || 0);
    const r2 = [0, 1, 2, 3].reduce((s, k) => s + (S[c + "r1" + k][t] || 0), 0);
    const cf = (S[c + "r20"][t] || 0) + (S[c + "r21"][t] || 0);
    const f = (x) => x >= 0.995 ? ">99%" : x > 0 && x < 0.005 ? "<1%" : Math.round(100 * x) + "%";
    return `${tmono(t)} <b>${teamName(t)}</b>${sd ? ` <small class="muted">${sd} seed</small>` : ""} \u00b7 playoffs ${f(pIn)} \u00b7 semis ${f(r2)}
      \u00b7 conf. finals ${f(cf)} \u00b7 Finals ${f(S[c + "cf"][t] || 0)} \u00b7 title <b>${f(S.F[t] || 0)}</b>`;
  }

  /* ---- Teams -------------------------------------------------------------- */
  // Team suite: everything is derived client-side from D (daily re-sim in D.liveOdds,
  // preseason sims, in-season timeline, schedule + model win probs, live player rows,
  // trade-machine rotation, injuries). Computed once per page load for all 30 teams so
  // every number can be ranked against the league.
  const TS = { conf: "all", tab: "overview", sort: { key: "projMin", dir: -1 }, cur: null };
  const TS_SKILLS = ["three_pct", "rim_finish", "efficiency", "self_creation", "playmaking", "ball_security",
    "foul_draw", "rebounding", "rim_protect", "def_interior", "def_perimeter", "steals"];
  const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
  const pctS = (v, d = 0) => v == null ? "–" : (v >= 0.995 && d === 0 ? ">99%" : v > 0 && v < 0.005 && d === 0 ? "<1%" : (100 * v).toFixed(d) + "%");
  // 538-style shaded probability cell: white at 0, deep orange near 1
  function heatCss(v) {
    if (v == null || !(v > 0)) return "";
    const a = Math.min(0.9, 0.06 + 0.84 * Math.pow(Math.min(1, v), 0.75));
    return `background:rgba(237,113,58,${a.toFixed(2)});${a > 0.55 ? "color:#fff;" : ""}`;
  }
  const dShort = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const lastName = (n) => String(n || "").split(" ").slice(-1)[0];
  // rank of each team on a value (1 = highest unless asc)
  function tsRank(T, f, asc) {
    const ks = Object.keys(T).filter((t) => f(T[t]) != null);
    ks.sort((a, b) => asc ? f(T[a]) - f(T[b]) : f(T[b]) - f(T[a]));
    const r = {}; ks.forEach((t, i) => { r[t] = i + 1; }); return r;
  }
  let _ts = null;
  function tsData() {
    if (_ts) return _ts;
    const S = lastFull + 1;
    const today = (D.liveOdds && D.liveOdds.date) || D.generated || null;
    const LO = D.liveOdds ? Object.fromEntries((D.liveOdds.rows || []).map((r) => [r.team, r])) : {};
    const PRE = {}; (D.preseason || []).forEach((p) => { if (p.season === S) PRE[p.team] = p; });
    const teams = Object.keys(PRE).length ? Object.keys(PRE) : Object.keys(D.teamNames);
    const T = {};
    teams.forEach((t) => {
      const pre = PRE[t] || {}, lo = LO[t] || null;
      T[t] = { team: t, conf: CONF_E.has(t) ? "E" : "W", pre, lo, played: [], left: [], w: 0, l: 0, pf: 0, pa: 0,
        hw: 0, hl: 0, aw: 0, al: 0,
        preW: pre.projWins != null ? pre.projWins : pre.simMean,
        nowW: lo ? lo.projWins : (pre.projWins != null ? pre.projWins : pre.simMean),
        net: lo ? lo.net : pre.predNet };
    });
    const oppNet = (t) => T[t] ? T[t].net : null;
    FM.games.forEach((g, gi) => {
      if (g.season !== S || g.type !== "R") return;
      [g.home, g.away].forEach((t) => {
        const o = T[t]; if (!o) return;
        const home = t === g.home, opp = home ? g.away : g.home;
        const e = { gi, g, home, opp, p: g.pHome != null ? (home ? g.pHome : 1 - g.pHome) : null };
        if (g.hPts != null) {
          e.my = home ? g.hPts : g.aPts; e.op = home ? g.aPts : g.hPts; e.won = e.my > e.op;
          if (e.won) { o.w++; home ? o.hw++ : o.aw++; } else { o.l++; home ? o.hl++ : o.al++; }
          o.pf += e.my; o.pa += e.op; o.played.push(e);
        } else o.left.push(e);
      });
    });
    const byDate = (a, b) => a.g.date < b.g.date ? -1 : a.g.date > b.g.date ? 1 : a.g.id - b.g.id;
    const mean = (a) => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
    // live player rows by team (season S)
    const ROWS = {}; D.players.forEach((p) => { if (p.season === S && T[p.team]) (ROWS[p.team] = ROWS[p.team] || []).push(p); });
    const TP = {}; ((D.trade && D.trade.players) || []).forEach((p) => { (TP[p.team] = TP[p.team] || []).push(p); });
    const BUDGET = (D.trade && D.trade.teamBudget) || 82 * 240;
    const SS = styleByPid();
    Object.values(T).forEach((o) => {
      o.played.sort(byDate); o.left.sort(byDate);
      o.gp = o.played.length; o.mov = o.gp ? (o.pf - o.pa) / o.gp : null;
      // streak + last 10
      let k = 0; const last = o.played.length ? o.played[o.played.length - 1].won : null;
      for (let i = o.played.length - 1; i >= 0 && o.played[i].won === last; i--) k++;
      o.streak = last == null ? null : (last ? "W" : "L") + k;
      const l10 = o.played.slice(-10); o.l10w = l10.filter((e) => e.won).length; o.l10l = l10.length - o.l10w;
      // schedule strength (opponent current net) + model win prob
      o.sosLeft = mean(o.left.map((e) => oppNet(e.opp)).filter((v) => v != null));
      o.sosPlayed = mean(o.played.map((e) => oppNet(e.opp)).filter((v) => v != null));
      o.pLeft = mean(o.left.map((e) => e.p).filter((v) => v != null));
      o.xLeft = o.left.reduce((s, e) => s + (e.p != null ? e.p : 0.5), 0);
      o.xPlayed = o.played.reduce((s, e) => s + (e.p != null ? e.p : 0.5), 0);
      o.upW = o.played.filter((e) => e.won && e.p != null && e.p < 0.5).length;
      o.upL = o.played.filter((e) => !e.won && e.p != null && e.p > 0.5).length;
      o.next = o.left.find((e) => !today || e.g.date >= today) || o.left[0] || null;
      // roster
      o.rows = ROWS[o.team] || [];
      const pm = o.rows.reduce((s, p) => s + (p.projMin || 0), 0) || 1;
      o.projMinSum = pm;
      o.rows.forEach((p) => {
        p._tsShare = p.projMin ? p.projMin / pm : null;
        // WAA so far vs what the preseason expected by now (pre rating x expected minutes so far)
        p._tsExp = p.projMin && p._lpre != null ? KPM * p.projMin * (o.gp / 82) * p._lpre : (p._lpre != null ? 0 : null);
        p._tsVs = p._lwaa != null && p._tsExp != null ? p._lwaa - p._tsExp : null;
        const ci = (D.fantasy && D.fantasy.injCbs || {})[p.pid], ei = (D.fantasy && D.fantasy.injuries || {})[p.pid];
        p._tsInj = ci || ei ? { cbs: ci || null, espn: ei || null } : null;
      });
      // off / def contributions on the projected rotation (trade-machine minutes; same as
      // D.trade.teamNet) and the in-season filter's move since opening night
      const tp = TP[o.team] || [];
      const den = BUDGET / 5;
      o.offPre = tp.reduce((s, p) => s + (p.impactOff || 0) * p.minutes, 0) / den;
      o.defPre = tp.reduce((s, p) => s + (p.impactDef || 0) * p.minutes, 0) / den;
      const liveBy = Object.fromEntries(o.rows.map((p) => [p.pid, p]));
      let mo = 0, md = 0;
      tp.forEach((p) => { const L = (liveBy[p.pid] || {}).live;
        if (L && L.nowO != null && L.openO != null) { mo += (L.nowO - L.openO) * p.minutes; md += (L.nowD - L.openD) * p.minutes; } });
      o.offNow = o.offPre + mo / den; o.defNow = o.defPre + md / den;
      o.tp = tp;
      // skill profile (minutes-weighted projected percentiles)
      o.skills = {};
      TS_SKILLS.forEach((key) => {
        let s = 0, w = 0, label = null;
        o.rows.forEach((p) => { const sk = p.skills && p.skills[key]; const m = p.projMin || 0;
          if (sk && sk.pct != null && m > 0) { s += sk.pct * m; w += m; label = label || sk.label; } });
        if (w > 0) o.skills[key] = { val: s / w, label };
      });
      // style axes (latest real season DNA, projected minutes)
      o.axes = {};
      const axw = {};
      o.rows.forEach((p) => { const ax = (SS[p.pid] || {}).ax, m = p.projMin || 0; if (!ax || !m) return;
        Object.keys(ax).forEach((a) => { if (typeof ax[a] !== "number") return;
          axw[a] = axw[a] || [0, 0]; axw[a][0] += ax[a] * m; axw[a][1] += m; }); });
      Object.keys(axw).forEach((a) => { o.axes[a] = axw[a][0] / axw[a][1]; });
      o.fit = teamFit(o.rows.filter((p) => p.projMin > 0).map((p) => ({ pid: p.pid, minutes: p.projMin })));
      // money
      const paid = o.rows.filter((p) => p.marketAav2026 != null);
      o.payroll = paid.reduce((s, p) => s + p.marketAav2026, 0);
      o.surplus = o.rows.reduce((s, p) => s + (p.surplus || 0), 0);
      o.tv = o.rows.reduce((s, p) => s + (p.trueValue != null ? p.trueValue : 0), 0);
      o.nPaid = paid.length;
      // injuries -> games and minutes missed, wins at stake vs replacement level
      const REPL = (D.trade && D.trade.replacementImpact != null) ? D.trade.replacementImpact : -2.5;
      o.inj = o.rows.filter((p) => p._tsInj).map((p) => {
        const c = p._tsInj.cbs, e = p._tsInj.espn;
        const status = c ? c[0] : e[0], what = c ? c[1] : e[1], ret = c ? c[2] : null, outS = c ? !!c[3] : false;
        const gtd = /game time|day-to-day|questionable|probable/i.test(status || "");
        const gm = outS ? o.left.length : ret ? o.left.filter((x) => x.g.date < ret).length : gtd ? 0 : null;
        const perG = p.projMin ? p.projMin / 82 : (p._lmpg || 0);
        const minLost = gm != null ? gm * perG : null;
        const now = p._lnow != null ? p._lnow : p.bookerScore;
        const wins = minLost != null && now != null ? KPM * minLost * (now - REPL) : null;
        return { p, status, what, ret, outS, gtd, gm, minLost, wins, upd: c ? c[4] : (e ? e[2] : null), espn: e };
      }).sort((a, b) => (b.wins || 0) - (a.wins || 0));
      o.injWins = o.inj.reduce((s, x) => s + Math.max(0, x.wins || 0), 0);
      o.injShare = o.inj.filter((x) => !x.gtd).reduce((s, x) => s + (x.p.projMin || 0), 0) / pm;
    });
    // league ranks
    const R = {
      nowW: tsRank(T, (o) => o.nowW), net: tsRank(T, (o) => o.net), mov: tsRank(T, (o) => o.mov),
      sosLeft: tsRank(T, (o) => o.sosLeft), sosPlayed: tsRank(T, (o) => o.sosPlayed), pLeft: tsRank(T, (o) => o.pLeft, true),
      offPre: tsRank(T, (o) => o.offPre), defPre: tsRank(T, (o) => o.defPre),
      offNow: tsRank(T, (o) => o.offNow), defNow: tsRank(T, (o) => o.defNow),
      payroll: tsRank(T, (o) => o.payroll || null), surplus: tsRank(T, (o) => o.surplus), injWins: tsRank(T, (o) => o.injWins),
      skill: {}, axis: {}, fit: {},
    };
    TS_SKILLS.forEach((k) => { R.skill[k] = tsRank(T, (o) => o.skills[k] ? o.skills[k].val : null); });
    const axNames = new Set(); Object.values(T).forEach((o) => Object.keys(o.axes).forEach((a) => axNames.add(a)));
    axNames.forEach((a) => { R.axis[a] = tsRank(T, (o) => o.axes[a]); });
    FIT_DIMS.forEach(([name], i) => { R.fit[name] = tsRank(T, (o) => o.fit ? o.fit[i].val : null); });
    const confRank = {};
    ["E", "W"].forEach((c) => Object.values(T).filter((o) => o.conf === c).sort((a, b) => b.nowW - a.nowW)
      .forEach((o, i) => { confRank[o.team] = i + 1; }));
    const lgAvg = (f) => mean(Object.values(T).map(f).filter((v) => v != null));
    _ts = { S, today, T, R, confRank, lgAvg, n: Object.keys(T).length };
    return _ts;
  }
  const rankTag = (r, n) => r == null ? "" : `<span class="ts-rk ${r <= Math.ceil(n / 3) ? "pos" : r > n - Math.ceil(n / 3) ? "neg" : ""}">${ordinal(r)}</span>`;
  // next game label from a team's perspective
  function tsGameLine(e, today) {
    if (!e) return "";
    const when = today && e.g.date === today ? "Today" : dHuman(e.g.date).split(",")[0] + " " + dShort(e.g.date);
    return `${when} ${e.home ? "vs" : "@"} ${e.opp}${e.p != null ? ` · ${Math.round(e.p * 100)}%` : ""}`;
  }

  /* ---- Teams grid ---- */
  function renderTeamsGrid() {
    const X = tsData();
    const modes = [["all", "League"], ["W", "West"], ["E", "East"]];
    $("#fm-teams-mode").innerHTML = modes.map(([k, l]) => `<button data-m="${k}" class="${TS.conf === k ? "on" : ""}">${l}</button>`).join("");
    const list = Object.values(X.T).filter((o) => TS.conf === "all" || o.conf === TS.conf).sort((a, b) => b.nowW - a.nowW);
    $("#fm-teams").innerHTML = list.map((o, i) => {
      const d = o.nowW != null && o.preW != null ? o.nowW - o.preW : null;
      const lo = o.lo || {};
      return `<button class="team-card ts-card" data-t="${o.team}">
        <span class="ts-card-top"><span class="ts-card-rk">${i + 1}</span>${tmono(o.team, "lg")}<span class="ts-card-rec">${o.w}–${o.l}</span></span>
        <b>${teamName(o.team)}</b>
        <span class="ts-card-proj"><b>${o.nowW != null ? o.nowW.toFixed(1) : "–"}</b> proj W ${d != null ? `<span class="${d >= 0.05 ? "pos" : d <= -0.05 ? "neg" : ""}">${signed(d, 1)}</span>` : ""}</span>
        <small>PO ${pctS(lo.pPlayoff != null ? lo.pPlayoff : o.pre.pPlayoff)} · title ${pctS(lo.pChamp != null ? lo.pChamp : o.pre.pChamp, 1)}</small>
        <small class="ts-card-next">${o.next ? tsGameLine(o.next, X.today) : "season complete"}</small></button>`;
    }).join("");
    $("#fm-teams-note").innerHTML = "";
  }
  $("#fm-teams").addEventListener("click", (e) => {
    const c = e.target.closest(".team-card"); if (c) openTeam(c.dataset.t);
  });
  $("#fm-teams-mode").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return; TS.conf = b.dataset.m; renderTeamsGrid();
  });

  /* ---- Team page ---- */
  const TS_TABS = [["overview", "Overview"], ["schedule", "Schedule"], ["roster", "Roster"],
    ["strengths", "Strengths"], ["value", "Value"], ["injuries", "Injuries"]];
  window.openTeam = (t) => openTeam(t);              // explore.js
  function openTeam(ab) {
    const X = tsData();
    if (!X.T[ab]) return;
    if (TS.cur !== ab) { TS.tab = "overview"; TS.sort = { key: "projMin", dir: -1 }; }
    TS.cur = ab;
    showView("team");
    const o = X.T[ab], lo = o.lo || {}, pre = o.pre, n = X.n;
    const dW = o.nowW != null && o.preW != null ? o.nowW - o.preW : null;
    const dd = (now, was, d) => now == null || was == null ? "" :
      `<small class="${now - was >= 0.0005 ? "pos" : now - was <= -0.0005 ? "neg" : "muted"}">${(now - was >= 0 ? "+" : "") + (100 * (now - was)).toFixed(d || 0)} vs pre</small>`;
    const kpi = (k, v, sub) => `<div class="ts-kpi"><div class="k">${k}</div><div class="v">${v}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
    $("#fm-team-head").innerHTML = `<div class="th-head">${tmono(ab, "xl")}
      <div><h2>${teamName(ab)}</h2><div class="th-sub">${seasonLabel(X.S)} · ${ordinal(X.confRank[ab])} in the ${o.conf === "E" ? "East" : "West"} by projected wins` +
      `${D.liveOdds ? ` · updated daily, as of ${D.liveOdds.date}` : ""}</div></div></div>
      <div class="ts-kpis">
        ${kpi("Record", `${o.w}–${o.l}`, `home ${o.hw}–${o.hl} · away ${o.aw}–${o.al}`)}
        ${kpi("Streak / L10", `${o.streak || "–"}`, o.gp ? `last ${o.l10w + o.l10l}: ${o.l10w}–${o.l10l}` : "no games yet")}
        ${kpi("Proj wins", `${o.nowW != null ? o.nowW.toFixed(1) : "–"}${dW != null ? ` <small class="${dW >= 0.05 ? "pos" : dW <= -0.05 ? "neg" : "muted"}">${signed(dW, 1)}</small>` : ""}`,
          `${lo.p10 != null ? `${lo.p10}–${lo.p90} now` : ""}${pre.p10 != null ? ` · pre ${fmt(o.preW, 1)} (${pre.p10}–${pre.p90})` : ""}`)}
        ${kpi("Net rating", o.net != null ? signed(o.net, 1) : "–", `${rankTag(X.R.net[ab], n)} · pre ${signed(pre.predNet, 1)}${o.mov != null ? ` · MOV ${signed(o.mov, 1)}` : ""}`)}
        ${kpi("Playoffs", pctS(lo.pPlayoff != null ? lo.pPlayoff : pre.pPlayoff), dd(lo.pPlayoff, pre.pPlayoff))}
        ${kpi("Top 6", pctS(lo.pTop6), "avoids the play-in")}
        ${kpi("Title", pctS(lo.pChamp != null ? lo.pChamp : pre.pChamp, 1), dd(lo.pChamp, pre.pChamp, 1))}
      </div>`;
    $("#fm-team-tabs").innerHTML = TS_TABS.map(([k, l]) => `<button data-tt="${k}" class="${TS.tab === k ? "on" : ""}">${l}${k === "injuries" && o.inj.length ? ` <small>${o.inj.length}</small>` : ""}</button>`).join("");
    renderTeamTab();
  }
  function renderTeamTab() {
    const X = tsData(), o = X.T[TS.cur];
    $$("#fm-team-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tt === TS.tab));
    destroy("teamTraj");
    nav(`#/team/${TS.cur}/${TS.tab}`);
    const body = $("#fm-team-body");
    const f = { overview: tsOverview, schedule: tsSchedule, roster: tsRoster, strengths: tsStrengths, value: tsValue, injuries: tsInjuries }[TS.tab];
    body.innerHTML = f(o, X);
    if (TS.tab === "overview") tsTrajChart(o, X);
  }
  $("#fm-team-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return; TS.tab = b.dataset.tt; renderTeamTab();
  });

  // results / fixtures rows (team perspective)
  function tsMotm(e) {
    const rs = gameRatings(e.gi); if (!rs.length) return null;
    const bx = {}; (boxOf(e.g) || []).forEach((r) => (bx[r[0]] = r));
    const side = (t) => rs.filter(([pid]) => (bx[pid] ? bx[pid][2] : (rowOf(pid) || {}).team) === t).sort((a, b) => b[1] - a[1])[0];
    const nm = (x) => x ? { pid: x[0], r: x[1], n: (rowOf(x[0]) || {}).player || (bx[x[0]] || [])[1] || String(x[0]) } : null;
    return { me: nm(side(TS.cur)), op: nm(side(e.opp)) };
  }
  function tsResultsTable(list, X) {
    if (!list.length) return `<p class="result-note">No games played yet.</p>`;
    return `<div class="table-scroll"><table class="grid ts-games"><thead><tr><th class="col-text">Date</th><th class="col-text">Opponent</th>
      <th class="col-text">Result</th><th title="model pre-game win probability for this team">Model</th><th class="col-text">Best player (rating)</th><th class="col-text">Opp best</th></tr></thead><tbody>` +
      list.slice().reverse().map((e) => {
        const up = e.p != null && (e.won ? e.p < 0.5 : e.p > 0.5);
        const m = tsMotm(e);
        const who = (x) => x ? `${lastName(x.n)} ${rbadge(x.r)}` : "—";
        return `<tr class="clickable" data-gi="${e.gi}"><td class="col-text">${dShort(e.g.date)}</td>
          <td class="col-text">${e.home ? "vs" : "@"} ${ttag(e.opp)}</td>
          <td class="col-text"><b class="${e.won ? "pos" : "neg"}">${e.won ? "W" : "L"}</b> ${e.my}–${e.op}${up ? ` <span class="ts-upset" title="${e.won ? "won as the model underdog" : "lost as the model favourite"}">${e.won ? "upset W" : "upset L"}</span>` : ""}</td>
          <td>${e.p != null ? Math.round(e.p * 100) + "%" : "—"}</td>
          <td class="col-text ts-who">${who(m && m.me)}</td><td class="col-text ts-who">${who(m && m.op)}</td></tr>`;
      }).join("") + `</tbody></table></div>`;
  }
  function tsFixturesTable(list, X) {
    if (!list.length) return `<p class="result-note">No games left.</p>`;
    return `<div class="table-scroll"><table class="grid ts-games"><thead><tr><th class="col-text">Date</th><th class="col-text">Opponent</th>
      <th title="model win probability for this team">Win %</th><th title="opponent's current net rating">Opp net</th><th title="opponent's projected wins now">Opp proj W</th></tr></thead><tbody>` +
      list.map((e) => { const op = X.T[e.opp] || {};
        return `<tr class="clickable" data-gi="${e.gi}"><td class="col-text">${dHuman(e.g.date)}</td>
          <td class="col-text">${e.home ? "vs" : "@"} ${ttag(e.opp)}</td>
          <td>${e.p != null ? `<span class="ts-wp" style="background:${pctColor(e.p * 100, 0.28)}">${Math.round(e.p * 100)}%</span>` : "—"}</td>
          <td>${op.net != null ? signed(op.net, 1) : "—"}</td><td>${op.nowW != null ? op.nowW.toFixed(1) : "—"}</td></tr>`;
      }).join("") + `</tbody></table></div>`;
  }
  function tsCarry(o) {
    const rows = o.rows.filter((p) => p._tsVs != null && (p._lmin || 0) > 0);
    if (!rows.length || !o.gp) return "";
    const up = rows.slice().sort((a, b) => b._tsVs - a._tsVs).slice(0, 3).filter((p) => p._tsVs > 0);
    const dn = rows.slice().sort((a, b) => a._tsVs - b._tsVs).slice(0, 3).filter((p) => p._tsVs < 0);
    const li = (p) => `<div class="rl-row" data-pid="${p.pid}"><span class="nm">${p.player}</span>
      <span class="mn">${p._lmin} min · BOOKER ${signed(p._lnow, 1)} (${p._ldelta != null ? signed(p._ldelta, 2) : "–"})</span>
      <b class="${p._tsVs >= 0 ? "pos" : "neg"}">${signed(p._tsVs, 2)}</b></div>`;
    return `<div class="panel"><h3 class="panel-title">Carrying the team / falling short <span class="panel-hint">WAA vs preseason expectation</span></h3>
      <div class="panel-row"><div class="rating-list"><div class="rl-head">Ahead of expectation</div>${up.map(li).join("") || `<div class="rl-row"><span class="mn">nobody yet</span></div>`}</div>
      <div class="rating-list"><div class="rl-head">Behind expectation</div>${dn.map(li).join("") || `<div class="rl-row"><span class="mn">nobody yet</span></div>`}</div></div>
</div>`;
  }
  function tsOverview(o, X) {
    const recent = o.played.slice(-5), nxt = o.left.filter((e) => !X.today || e.g.date >= X.today).slice(0, 5);
    const form = `<span class="form ts-form">` + o.played.slice(-10).map((e) => `<i class="${e.won ? "w" : "l"}" title="${dShort(e.g.date)} ${e.home ? "vs" : "@"} ${e.opp} ${e.my}-${e.op}">${e.won ? "W" : "L"}</i>`).join("") + `</span>`;
    const injOut = o.inj.filter((x) => !x.gtd);
    return `<div class="panel"><h3 class="panel-title">Season trajectory </h3>
        <div class="chart-box ts-chart"><canvas id="ts-traj"></canvas></div>
        <p class="result-note" id="ts-traj-note"></p></div>
      <div class="panel-row">
        <div class="panel"><h3 class="panel-title">Recent form ${o.gp ? form : ""}</h3>
          ${recent.length ? `<div class="match-list">` + recent.slice().reverse().map((e) => matchRowHtml({ ...e.g, gi: e.gi })).join("") + `</div>` : `<p class="result-note">No games yet.</p>`}
          <p class="result-note">${o.w} W vs ${o.xPlayed.toFixed(1)} expected</p></div>
        <div class="panel"><h3 class="panel-title">Next up</h3>
          ${nxt.length ? `<div class="match-list">` + nxt.map((e) => matchRowHtml({ ...e.g, gi: e.gi })).join("") + `</div>` : `<p class="result-note">No games left.</p>`}
          <p class="result-note">Schedule left: ${rankTag(X.R.sosLeft[o.team], X.n)} hardest</p></div>
      </div>
      ${tsCarry(o)}
      ${injOut.length ? `<div class="panel"><h3 class="panel-title">Out right now <span class="panel-hint">${Math.round(o.injShare * 100)}% of projected rotation minutes</span></h3>
        <div class="rating-list">` + injOut.slice(0, 5).map((x) => `<div class="rl-row" data-pid="${x.p.pid}"><span class="nm">${x.p.player}</span>
          <span class="mn">${x.what || ""} · ${x.outS ? "out for season" : x.ret ? "back ~" + dShort(x.ret) : x.status}</span></div>`).join("") + `</div></div>` : ""}`;
  }
  function tsTrajChart(o, X) {
    const tl = (D.timeline || []).filter((z) => z.season === X.S && z.team === o.team).sort((a, b) => a.date < b.date ? -1 : 1);
    const note = $("#ts-traj-note"), cv = $("#ts-traj");
    if (!cv) return;
    const pre = o.preW, p10 = o.pre.p10, p90 = o.pre.p90, lo = o.lo;
    // the in-season timeline runs on its own scale; its day-to-day moves are aligned so
    // the path ends at today's re-simulated number (the headline).
    const end = lo ? lo.projWins : (tl.length ? pre + tl[tl.length - 1].projFinal - tl[0].projFinal : pre);
    const lastTl = tl.length ? tl[tl.length - 1].projFinal : 0;
    let labels = ["Preseason"].concat(tl.map((z) => dShort(z.date)));
    let path = [pre].concat(tl.map((z) => end - (lastTl - z.projFinal)));
    if (lo && (!tl.length || tl[tl.length - 1].date !== lo.date)) { labels.push(dShort(lo.date)); path.push(lo.projWins); }
    let wins = [0].concat(tl.map((z) => z.wtd));
    if (labels.length > wins.length) wins.push(o.w);
    // the REAL daily re-simulation path when its history exists (forecast/live_odds.py)
    const HH = D.liveOddsHistory, hv = HH && HH.season === X.S && HH.teams && HH.teams[o.team];
    let real = null;
    if (hv && hv.filter(Boolean).length >= 2) {
      const idx = HH.dates.map((d, i) => i).filter((i) => hv[i]);
      labels = ["Preseason"].concat(idx.map((i) => dShort(HH.dates[i])));
      path = [pre].concat(idx.map((i) => hv[i][0]));
      real = [null].concat(idx.map((i) => hv[i]));
      const byDate = {}; tl.forEach((z) => { byDate[z.date] = z.wtd; });
      wins = [0].concat(idx.map((i) => byDate[HH.dates[i]] != null ? byDate[HH.dates[i]] : null));
    }
    const N = labels.length;
    const flat = (v) => labels.map(() => v);
    const band = (v) => labels.map((_, i) => i === N - 1 && lo ? v : null);
    charts.teamTraj = new Chart(cv, {
      data: { labels, datasets: [
        { type: "line", label: "pre p90", data: flat(p90), borderWidth: 0, pointRadius: 0, fill: false },
        { type: "line", label: "Preseason 10–90%", data: flat(p10), borderWidth: 0, pointRadius: 0, fill: "-1", backgroundColor: "rgba(20,19,16,.06)" },
        { type: "line", label: "Preseason projection", data: flat(pre), borderColor: "rgba(20,19,16,.45)", borderDash: [5, 4], borderWidth: 1.2, pointRadius: 0 },
        { type: "line", label: "Projected final wins", data: path, borderColor: TEAM_COLOR[o.team] || COL.ink, backgroundColor: TEAM_COLOR[o.team] || COL.ink, borderWidth: 2.2, tension: .2,
          pointStyle: path.map((_, i) => i === path.length - 1 ? logoImg(o.team, 26) : "circle"), pointRadius: path.map((_, i) => i === path.length - 1 ? 13 : 2.5) },
        { type: "line", label: "Today 10–90%", data: band(lo ? lo.p90 : null), showLine: false, pointStyle: "line", pointRadius: 8, pointBorderWidth: 2, borderColor: COL.ink },
        { type: "line", label: "today p10", data: band(lo ? lo.p10 : null), showLine: false, pointStyle: "line", pointRadius: 8, pointBorderWidth: 2, borderColor: COL.ink },
      ] },
      options: { maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, filter: (it) => !/p90|p10/.test(it.text) } },
          tooltip: { callbacks: { label: (c) => {
            const L = c.dataset.label;
            if (L === "Projected final wins") {
              const h = real && real[c.dataIndex];
              if (h) return `Projected final wins: ${h[0].toFixed(1)} (10\u201390% ${h[1]}\u2013${h[2]}) \u00b7 playoffs ${Math.round(100 * h[3])}% \u00b7 title ${(100 * h[4]).toFixed(1)}%`;
              return `Projected final wins: ${(+c.raw).toFixed(1)}${wins[c.dataIndex] != null ? ` (${wins[c.dataIndex]} wins so far)` : ""}`
                + (c.dataIndex === N - 1 && lo ? `, 10\u201390% ${lo.p10}\u2013${lo.p90}` : "");
            }
            if (L === "Preseason projection") return `Preseason: ${(+c.raw).toFixed(1)}${p10 != null ? ` (10\u201390% ${p10}\u2013${p90})` : ""}`;
            return null;
          } } } },
        scales: { y: { title: { display: true, text: "projected wins" }, grid: { color: chartGrid() }, suggestedMin: Math.max(0, Math.min(p10 || pre, lo ? lo.p10 : pre) - 2), suggestedMax: Math.min(82, Math.max(p90 || pre, lo ? lo.p90 : pre) + 2) },
                  x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } } } },
    });
    if (note) note.textContent = `${fmt(pre, 1)} \u2192 ${fmt(end, 1)} (${signed(end - pre, 1)})`;
  }
  function tsSchedule(o, X) {
    const n = X.n, R = X.R;
    const stat = (k, v, sub) => `<div class="ts-kpi"><div class="k">${k}</div><div class="v">${v}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
    const proj = o.w + o.xLeft;
    return `<div class="panel"><h3 class="panel-title">Strength of schedule </h3>
      <div class="ts-kpis ts-kpis-in">
        ${stat("Remaining SOS", o.sosLeft != null ? signed(o.sosLeft, 2) : "–", `${rankTag(R.sosLeft[o.team], n)} hardest · ${o.left.length} games left`)}
        ${stat("Avg win prob left", o.pLeft != null ? Math.round(o.pLeft * 100) + "%" : "–", `${rankTag(R.pLeft[o.team], n)} lowest in the league`)}
        ${stat("Played SOS", o.sosPlayed != null ? signed(o.sosPlayed, 2) : "–", `${rankTag(R.sosPlayed[o.team], n)} hardest so far`)}
        ${stat("Game-by-game wins", proj.toFixed(1), `${o.w} so far + ${o.xLeft.toFixed(1)} from the remaining win probs`)}
      </div>
</div>
      <div class="panel"><h3 class="panel-title">Results <span class="panel-hint">${o.w}–${o.l} · tap a game for the match page</span></h3>${tsResultsTable(o.played, X)}</div>
      <div class="panel"><h3 class="panel-title">Upcoming <span class="panel-hint">model win probability for ${o.team}</span></h3>${tsFixturesTable(o.left.slice(0, 15), X)}
        ${o.left.length > 15 ? `<details class="ts-more"><summary>All ${o.left.length} remaining games</summary>${tsFixturesTable(o.left.slice(15), X)}</details>` : ""}</div>`;
  }
  const TS_COLS = [
    { key: "player", label: "Player", text: true, cell: (p) => `<span class="namecell">${p.player}</span>${p._tsInj ? ` <span class="ts-inj" title="${(p._tsInj.cbs || p._tsInj.espn)[0]}">${/game time|day-to-day|questionable|probable/i.test((p._tsInj.cbs || p._tsInj.espn)[0] || "") ? "GTD" : "OUT"}</span>` : ""}` },
    { key: "age", label: "Age", cell: (p) => p.age != null ? Math.floor(p.age) : "—" },
    { key: "grade", label: "Grade", text: true, cell: (p) => p.grade != null ? `<span class="grade grade-${(p.gradeLetter || "").replace("+", "p").replace("-", "m")}">${p.gradeLetter} <small>${p.grade}</small></span>` : "—" },
    { key: "_lgp", label: "GP", cell: (p) => p._lgp != null ? p._lgp : "—" },
    { key: "_lmin", label: "Min", cell: (p) => p._lmin != null ? p._lmin : "—" },
    { key: "_lmpg", label: "MPG", cell: (p) => n1(p._lmpg) },
    { key: "projMin", label: "Proj min", cell: (p) => p.projMin ? `<span title="${Math.round(100 * p._tsShare)}% of the team's projected minutes">${p.projMin.toLocaleString()} <small class="muted">${Math.round(100 * p._tsShare)}%</small></span>` : "—" },
    { key: "_lnow", label: "BOOKER now", cell: (p) => p._lnow == null ? "—" : `<b class="${p._lnow >= 0 ? "pos" : "neg"}" title="preseason ${signed(p._lpre, 1)}">${signed(p._lnow, 1)}</b>` },
    { key: "_ldelta", label: "Δ prior", cell: (p) => p._ldelta == null ? "—" : sgn(p._ldelta, 2) },
    { key: "_lwaa", label: "WAA", cell: (p) => p._lwaa == null ? "—" : sgn(p._lwaa, 2) },
    { key: "_tsVs", label: "vs exp", cell: (p) => p._tsVs == null ? "—" : `<span class="${p._tsVs >= 0 ? "pos" : "neg"} ${Math.abs(p._tsVs) >= 0.15 ? "ts-hot" : ""}" title="WAA so far minus preseason BOOKER x expected minutes so far">${signed(p._tsVs, 2)}</span>` },
    { key: "_pwaa", label: "WAA 82g", cell: (p) => p._pwaa == null ? "—" : sgn(p._pwaa, 1) },
    { key: "_lpm", label: "Real +/-", cell: (p) => p._lpm == null ? "—" : sgn(p._lpm, 1) },
    { key: "_lpts", label: "PTS", cell: (p) => n1(p._lpts) },
    { key: "_lreb", label: "REB", cell: (p) => n1(p._lreb) },
    { key: "_last", label: "AST", cell: (p) => n1(p._last) },
    { key: "_lgr", label: "Rtg", cell: (p) => p._lgr != null ? rbadge(p._lgr) : "—" },
    { key: "marketAav2026", label: "Salary", cell: (p) => p.marketAav2026 != null ? money(p.marketAav2026) : "—" },
    { key: "trueValue", label: "True Value", cell: (p) => p.trueValue != null ? money(p.trueValue) : "—" },
    { key: "surplus", label: "Surplus", cell: (p) => p.surplus != null ? `<span class="${p.surplus >= 0 ? "pos" : "neg"}">${money(p.surplus)}</span>` : "—" },
  ];
  function tsRoster(o, X) {
    const { key, dir } = TS.sort, col = TS_COLS.find((c) => c.key === key) || {};
    const val = (p) => p[key];
    const rows = o.rows.slice().sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null && y == null) return (b.projMin || 0) - (a.projMin || 0) || (b._lmin || 0) - (a._lmin || 0);
      if (x == null) return 1; if (y == null) return -1;
      return dir * (col.text ? String(x).localeCompare(String(y)) : (x < y ? -1 : x > y ? 1 : 0));
    });
    const tot = (f) => o.rows.reduce((s, p) => s + (f(p) || 0), 0);
    return `<div class="panel"><h3 class="panel-title">Roster and rotation <span class="panel-hint">${seasonLabel(X.S)}</span></h3>
      <div class="table-scroll"><table class="grid ts-roster"><thead><tr>` +
      TS_COLS.map((c) => `<th data-k="${c.key}" class="${c.text ? "col-text" : ""}">${c.label}${c.key === key ? `<span class="arrow">${dir < 0 ? "▼" : "▲"}</span>` : ""}</th>`).join("") +
      `</tr></thead><tbody>` + rows.map((p) => `<tr class="clickable" data-pid="${p.pid}">` +
        TS_COLS.map((c) => `<td class="${c.text ? "col-text" : ""}">${c.cell(p)}</td>`).join("") + `</tr>`).join("") +
      `<tr class="ts-tot"><td class="col-text"><b>Team</b></td><td></td><td></td><td></td><td>${tot((p) => p._lmin)}</td><td></td><td>${Math.round(tot((p) => p.projMin)).toLocaleString()}</td><td></td><td></td>` +
      `<td>${sgn(tot((p) => p._lwaa), 2)}</td><td>${sgn(tot((p) => p._tsVs), 2)}</td><td>${sgn(tot((p) => p._pwaa), 1)}</td><td></td><td></td><td></td><td></td><td></td>` +
      `<td>${money(o.payroll)}</td><td>${money(o.tv)}</td><td>${money(o.surplus)}</td></tr></tbody></table></div>
</div>`;
  }
  function tsBar(label, v, rank, n, sub, valTxt) {
    const pc = rank != null ? 100 * (n - rank) / Math.max(1, n - 1) : 50;
    return `<div class="ts-bar"><span class="ts-bar-l">${label}${sub ? `<small>${sub}</small>` : ""}</span>
      <span class="fp-track"><span class="fp-fill" style="width:${Math.max(2, Math.min(100, v))}%;background:${pctColor(pc)}"></span><span class="ts-bar-mid"></span></span>
      <span class="ts-bar-v">${valTxt != null ? valTxt : Math.round(v)}</span>${rankTag(rank, n)}</div>`;
  }
  function tsStrengths(o, X) {
    const n = X.n, R = X.R, t = o.team;
    const avgO = X.lgAvg((z) => z.offPre), avgD = X.lgAvg((z) => z.defPre);
    const od = (k, pre, now, rp, rn, avg) => `<div class="ts-kpi"><div class="k">${k}</div><div class="v">${signed(now, 1)} ${rankTag(rn, n)}</div>
      <div class="s">preseason ${signed(pre, 1)} (${ordinal(rp)}) · league avg ${signed(avg, 1)}</div></div>`;
    const skills = TS_SKILLS.filter((k) => o.skills[k]);
    const axes = Object.keys(o.axes);
    const bal = `<div id="ts-balance"></div>`;
    // opponent-adjusted shot quality (descriptive: tested, does not predict results better than net rating)
    const TSq = D.teamShots || {}, sq = TSq[t];
    const sqRank = (k, hi) => 1 + Object.values(TSq).filter((z) => hi ? z[k] > sq[k] : z[k] < sq[k]).length;
    const sqK = (k, lab, hi, sub) => `<div class="ts-kpi"><div class="k">${lab}</div><div class="v">${signed(hi ? sq[k] : -sq[k], 1)} ${rankTag(sqRank(k, hi), Object.keys(TSq).length)}</div><div class="s">${sub}</div></div>`;
    const sqHtml = sq ? `<div class="panel"><h3 class="panel-title">Shot quality <span class="panel-hint">opponent-adjusted, per 100 vs average, garbage time excluded</span></h3>
        <div class="ts-kpis ts-kpis-in">
          ${sqK("so", "Shots created", true, "expected pts from its shots and FT trips")}
          ${sqK("sd", "Shots allowed", false, "positive = holds opponents to worse shots")}
          ${sqK("ro", "Off. rebounding", true, "OREB over expected, per 100 misses")}
          ${sqK("rd", "Def. rebounding", false, "opp. OREB under expected")}
        </div><p class="result-note">Describes the shots, not who's better: make luck removed, it predicted results worse than net rating.</p></div>` : "";
    const html = `<div class="panel"><h3 class="panel-title">Offense vs defense <span class="panel-hint">per 100 vs average</span></h3>
        <div class="ts-kpis ts-kpis-in">
          ${od("Offense", o.offPre, o.offNow, R.offPre[t], R.offNow[t], avgO)}
          ${od("Defense", o.defPre, o.defNow, R.defPre[t], R.defNow[t], avgD)}
          <div class="ts-kpi"><div class="k">Top contributors</div><div class="s ts-contrib">${o.tp.slice().sort((a, b) => b.impactTotal * b.minutes - a.impactTotal * a.minutes).slice(0, 4)
            .map((p) => `${lastName(p.player)} <b class="${p.impactTotal >= 0 ? "pos" : "neg"}">${signed(p.impactTotal * p.minutes / (((D.trade && D.trade.teamBudget) || 19680) / 5), 1)}</b>`).join(" · ")}</div></div>
        </div>
</div>
      ${sqHtml}
      <div class="panel-row">
        <div class="panel"><h3 class="panel-title">Skill profile <span class="panel-hint">rank of 30</span></h3>
          ${skills.map((k) => tsBar(o.skills[k].label, o.skills[k].val, R.skill[k][t], n)).join("")}
</div>
        <div class="panel"><h3 class="panel-title">Style and fit </h3>
          ${o.fit ? o.fit.map((d) => tsBar(d.name, d.val, R.fit[d.name][t], n, d.desc)).join("") : `<p class="result-note">Not enough style data.</p>`}
          ${axes.length ? `<div class="fp-sub">Style axes</div>` + axes.map((a) => tsBar(a, o.axes[a], R.axis[a][t], n)).join("") : ""}
</div>
      </div>
      <div class="panel"><h3 class="panel-title">Lineup balance <span class="panel-hint">descriptive</span></h3>${bal}</div>`;
    setTimeout(() => {
      const box = $("#ts-balance"); if (!box) return;
      const out = new Set(o.inj.filter((x) => !x.gtd && (x.gm == null || x.gm > 0)).map((x) => x.p.pid));
      renderLineupBalance(o.tp.filter((p) => !out.has(p.pid)).map((p) => ({ pid: p.pid, player: p.player, minutes: p.minutes })), box);
      const sk = o.tp.filter((p) => out.has(p.pid)).slice(0, 5);
      if (sk.length) box.insertAdjacentHTML("afterbegin", `<p class="result-note">Healthy five: skips ${sk.map((p) => p.player).join(", ")} (injured).</p>`);
    }, 0);
    return html;
  }
  function tsValue(o, X) {
    const n = X.n, R = X.R, t = o.team, cap = (D.trade && D.trade.capRules) || {};
    const paid = o.rows.filter((p) => p.surplus != null);
    const best = paid.slice().sort((a, b) => b.surplus - a.surplus).slice(0, 4);
    const worst = paid.slice().sort((a, b) => a.surplus - b.surplus).slice(0, 4);
    const li = (p) => `<div class="rl-row" data-pid="${p.pid}"><span class="nm">${p.player}</span>
      <span class="mn">${money(p.marketAav2026)} paid · worth ${money(p.trueValue)}</span><b class="${p.surplus >= 0 ? "pos" : "neg"}">${money(p.surplus)}</b></div>`;
    const lines = [["Cap", cap.cap], ["Tax", cap.tax], ["1st apron", cap.apron1], ["2nd apron", cap.apron2]].filter((x) => x[1]).sort((a, b) => a[1] - b[1]);
    const mx = Math.max(o.payroll, ...lines.map((x) => x[1])) * 1.05;
    const status = !cap.cap ? "" : o.payroll >= (cap.apron2 || 1e12) ? "over the 2nd apron" : o.payroll >= (cap.apron1 || 1e12) ? "over the 1st apron"
      : o.payroll >= (cap.tax || 1e12) ? "in the tax" : o.payroll >= cap.cap ? "over the cap, under the tax" : "under the cap";
    const avgPay = X.lgAvg((z) => z.payroll || null);
    return `<div class="panel"><h3 class="panel-title">Payroll <span class="panel-hint">sum of current AAVs on the roster</span></h3>
      <div class="ts-kpis ts-kpis-in">
        <div class="ts-kpi"><div class="k">Payroll</div><div class="v">${money(o.payroll)}</div><div class="s">${rankTag(R.payroll[t], n)} highest · ${status}</div></div>
        <div class="ts-kpi"><div class="k">True Value</div><div class="v">${money(o.tv)}</div><div class="s">skill-based fair pay for this roster</div></div>
        <div class="ts-kpi"><div class="k">Total surplus</div><div class="v ${o.surplus >= 0 ? "pos" : "neg"}">${money(o.surplus)}</div><div class="s">${rankTag(R.surplus[t], n)} in the league</div></div>
      </div>
      ${lines.length ? `<div class="ts-cap"><div class="ts-cap-bar" style="width:${(100 * o.payroll / mx).toFixed(1)}%"></div>` +
        lines.map(([k, v]) => `<span class="ts-cap-line" style="left:${(100 * v / mx).toFixed(1)}%" title="${k} ${money(v)}"><em>${k}</em></span>`).join("") + `</div>` : ""}
      <p class="result-note">${o.nPaid} contracts \u00b7 league avg ${money(avgPay)}</p></div>
      <div class="panel-row">
        <div class="panel"><h3 class="panel-title">Best-value contracts</h3><div class="rating-list">${best.map(li).join("")}</div></div>
        <div class="panel"><h3 class="panel-title">Worst-value contracts</h3><div class="rating-list">${worst.map(li).join("")}</div></div>
      </div>
`;
  }
  function tsInjuries(o, X) {
    if (!o.inj.length) return `<div class="panel"><p class="result-note">No one on the injury report${D.fantasy && D.fantasy.injCbsAsOf ? ` (CBS, as of ${D.fantasy.injCbsAsOf})` : ""}.</p></div>`;
    return `<div class="panel"><h3 class="panel-title">Injury report <span class="panel-hint">${D.fantasy && D.fantasy.injCbsAsOf ? `CBS as of ${D.fantasy.injCbsAsOf}` : ""}</span></h3>
      <div class="ts-kpis ts-kpis-in">
        <div class="ts-kpi"><div class="k">Rotation minutes out</div><div class="v">${Math.round(o.injShare * 100)}%</div><div class="s">of projected minutes (excl. game-time decisions)</div></div>
        <div class="ts-kpi"><div class="k">Wins at stake</div><div class="v">${o.injWins.toFixed(1)}</div><div class="s">${rankTag(X.R.injWins[o.team], X.n)} most in the league</div></div>
      </div>
      <div class="table-scroll"><table class="grid"><thead><tr><th class="col-text">Player</th><th class="col-text">Status</th><th class="col-text">Injury</th><th class="col-text">Return</th>
        <th title="team games before the expected return">Games out</th><th title="projected minutes those games">Min lost</th><th title="BOOKER now vs replacement level x minutes lost">Wins</th><th>BOOKER</th><th class="col-text">Updated</th></tr></thead><tbody>` +
      o.inj.map((x) => `<tr class="clickable" data-pid="${x.p.pid}"><td class="col-text">${x.p.player}</td>
        <td class="col-text"><span class="ts-inj ${x.gtd ? "gtd" : ""}">${x.gtd ? "GTD" : "OUT"}</span> <small>${x.status || ""}</small></td>
        <td class="col-text">${x.what || "—"}</td><td class="col-text">${x.outS ? "season" : x.ret ? dShort(x.ret) : "—"}</td>
        <td>${x.gm != null ? x.gm : "?"}</td><td>${x.minLost != null ? Math.round(x.minLost) : "—"}</td>
        <td>${x.wins != null && x.gm ? sgn(-x.wins, 2) : "—"}</td><td>${x.p._lnow != null ? signed(x.p._lnow, 1) : "—"}</td>
        <td class="col-text"><small>${x.upd || ""}${x.espn ? ` · ESPN: ${x.espn[0]}` : ""}</small></td></tr>`).join("") +
      `</tbody></table></div>
</div>`;
  }
  $("#fm-team-body").addEventListener("click", (e) => {
    const th = e.target.closest(".ts-roster thead th");
    if (th) { const k = th.dataset.k; TS.sort = { key: k, dir: TS.sort.key === k ? -TS.sort.dir : (k === "player" ? 1 : -1) }; renderTeamTab(); return; }
    if (e.target.closest("summary")) return;
    const r = e.target.closest("[data-pid]"); if (r) { openPlayer(+r.dataset.pid); return; }
    const m = e.target.closest("[data-gi]"); if (m) openMatch(+m.dataset.gi);
  });
  $("#team-back").addEventListener("click", () => routeView("teams"));

  /* ---- player match strip (FotMob per-game badges) ------------------------- */
  // "why this rating": e = [gi, r10, act, exp, base, k, poss] (breakdown on recent seasons)
  function whyRating(e) {
    if (!e || e.length < 7) return null;
    const [, r, act, exp, base, k, poss] = e;
    const beyond = act - exp;
    return { r, act, exp, beyond, base, k, poss, g: base + k * beyond,
      text: `His lineups ${signed(act, 1)}/100 vs ${signed(exp, 1)} expected from the ten players + home court ` +
            `= ${signed(beyond, 1)} beyond expectation; one game counts ${Math.round(100 * k)}% (${poss} poss) ` +
            `toward his ${signed(base, 1)} baseline \u2192 ${signed(base + k * beyond, 1)}/100 = ${r.toFixed(1)}. Box score is not an input.` };
  }
  function fmPlayerMatches(pid) {
    const panel = $("#player-matches-panel");
    const entries = FM.pg[pid];
    if (!entries || !entries.length) { panel.hidden = true; return; }
    panel.hidden = false;
    const p = rowOf(pid);
    const sideOf = (g) => { const b = boxOf(g); const me = b && b.find((x) => x[0] === pid);
      return me ? me[2] : (p && p.team); };
    const cells = entries.slice(-30).reverse().map((e) => {
      const [gi, r] = e;
      const g = FM.games[gi]; if (!g) return "";
      const mine = sideOf(g) === g.home;
      const opp = mine ? g.away : g.home;
      const w = whyRating(e);
      return `<div class="pm-cell" data-gi="${gi}"${w ? ` title="${w.text}"` : ""}>
        <div class="opp">${mine ? "vs" : "@"} ${opp}</div>${rbadge(r)}
        <div class="dt">${dHuman(g.date)}</div></div>`;
    }).join("");
    // breakdown table for the most recent games that carry components
    const rec = entries.filter((e) => e.length >= 7).slice(-12).reverse();
    let why = "";
    if (rec.length) {
      why = `<details class="why-rating"${FM.whyOpen ? " open" : ""}><summary>Why these ratings? Breakdown of the last ${rec.length} games</summary>
        <div class="table-scroll"><table class="grid"><thead><tr><th class="col-text">Game</th><th class="col-text">Box</th>
        <th title="his lineups' net per 100">On-court</th><th title="net the ten players + home court predicted">Expected</th>
        <th>Beyond</th><th title="share of the deviation counted (possessions)">Weight</th><th>Baseline</th><th>Rating</th></tr></thead><tbody>` +
        rec.map((e) => {
          const g = FM.games[e[0]]; if (!g) return "";
          const w = whyRating(e), b = (boxOf(g) || []).find((x) => x[0] === pid);
          const mine = sideOf(g) === g.home, opp = mine ? g.away : g.home;
          const res = g.hPts != null ? ((mine ? g.hPts > g.aPts : g.aPts > g.hPts) ? "W " : "L ") +
            (mine ? `${g.hPts}-${g.aPts}` : `${g.aPts}-${g.hPts}`) : "";
          return `<tr><td class="col-text">${dHuman(g.date)} ${mine ? "vs" : "@"} ${opp} <small class="muted">${res}</small></td>` +
            `<td class="col-text">${b ? `${b[4]} min, ${b[5]}-${b[6]}-${b[7]}` : "\u2014"}</td>` +
            `<td class="${w.act >= 0 ? "pos" : "neg"}">${signed(w.act, 1)}</td><td>${signed(w.exp, 1)}</td>` +
            `<td class="${w.beyond >= 0 ? "pos" : "neg"}"><b>${signed(w.beyond, 1)}</b></td>` +
            `<td>${Math.round(100 * w.k)}% <small class="muted">${w.poss}p</small></td><td>${signed(w.base, 1)}</td><td>${rbadge(w.r)}</td></tr>`;
        }).join("") + `</tbody></table></div></details>`;
    }
    $("#player-matches").innerHTML = cells;
    let wb = $("#player-why");
    if (!wb) { wb = document.createElement("div"); wb.id = "player-why"; $("#player-matches").after(wb); }
    wb.innerHTML = why;
    const dt = wb.querySelector("details"); if (dt) dt.addEventListener("toggle", () => { FM.whyOpen = dt.open; });
  }
  $("#player-matches").addEventListener("click", (e) => {
    const c = e.target.closest(".pm-cell"); if (c) openMatch(+c.dataset.gi);
  });

  /* ---- playoff vs regular split (career, descriptive) ----------------------- */
  function fmPlayoffSplit(pid) {
    const panel = $("#player-po-panel");
    const s = (D.playoffSplit || {})[pid];
    if (!s) { panel.hidden = true; return; }
    panel.hidden = false;
    const reg10 = s[0], po10 = s[1], n = s[2], diff = s[3];
    const verdict = Math.abs(diff) < 1.0 ? "Holds his level in the playoffs"
      : diff > 0 ? "Has risen in the playoffs" : "Has dipped in the playoffs";
    $("#player-po").innerHTML =
      `<div style="display:flex;gap:26px;align-items:center;flex-wrap:wrap">
        <div style="text-align:center"><div class="gh-cap">REGULAR</div>${rbadge(reg10, true)}</div>
        <div style="text-align:center"><div class="gh-cap">PLAYOFFS · ${n} GMS</div>${rbadge(po10, true)}</div>
        <div style="flex:1;min-width:220px;font-size:13px;color:var(--ink-2)">
          ${verdict}: <b>${signed(diff, 1)}</b> per 100 possessions vs his regular-season baseline.
          <span style="color:var(--muted)">League context: across 893 player-postseasons no play style
          predicts this differential — playoff rises and falls are matchups and noise, not archetype.</span></div>
      </div>`;
  }

  /* ---- Draft ------------------------------------------------------------------ */
  let drInit = false;
  const DR = () => (D.draft && D.draft.picks) || [];
  const drFmt = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + v.toFixed(1));
  function renderDraft() {
    if (!D.draft) { $("#view-draft .note").textContent = "Draft data not available in this build."; return; }
    if (!drInit) {
      drInit = true;
      // picks whose window hasn't started (this year's rookies) are PENDING:
      // no value yet, so they stay out of surplus totals, steals/misses, rankings and the
      // chart. Link them to their live rows by name (the draft feed has no id for them yet).
      const norm = (x) => (x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
      const liveByName = {}; D.players.forEach((q) => { if (q.live) liveByName[norm(q.player)] = q.pid; });
      DR().forEach((p) => { if (!p.pid && liveByName[norm(p.player)]) p.pid = liveByName[norm(p.player)]; });
      drApplyWindow(D.draft.window || 7);
      $("#dr-win").value = String(D.draft.window || 7);
      $("#dr-win").addEventListener("change", () => {
        drApplyWindow(+$("#dr-win").value);
        const act = $("#view-draft [data-preset].on"); drPreset(act ? act.dataset.preset : "complete");
        drawDraftClass(); drawDraftRank();
      });
      const years = Array.from(new Set(DR().map((p) => p.year))).sort((a, b) => b - a);
      $("#dr-year").innerHTML = `<option value="all">All classes</option>` + years.map((y) => `<option value="${y}">${y}</option>`).join("");
      const dteams = Array.from(new Set(DR().map((p) => p.team))).sort();
      $("#dr-team").innerHTML = `<option value="">All teams</option>` + dteams.map((t) => `<option value="${t}">${t} \u2014 ${teamName(t)}</option>`).join("");
      $("#dr-year").value = String(years.find((y) => y <= D.draft.lastObserved - 1) || years[0]);
      const asc = years.slice().sort((a, b) => a - b);
      $("#dr-from").innerHTML = asc.map((y) => `<option value="${y}">${y}</option>`).join("");
      $("#dr-to").innerHTML = asc.map((y) => `<option value="${y}">${y}</option>`).join("");
      const gms = Array.from(new Set(DR().map((p) => p.gm).filter(Boolean))).sort();
      $("#dr-gm").innerHTML = `<option value="">All</option>` + gms.map((g) => `<option>${g}</option>`).join("");
      drPreset("complete");
      ["#dr-year", "#dr-team", "#dr-round"].forEach((s) => $(s).addEventListener("change", drawDraftClass));
      $("#dr-q").addEventListener("input", drawDraftClass);
      ["#dr-from", "#dr-to", "#dr-group", "#dr-gm", "#dr-proj"].forEach((s) => $(s).addEventListener("change", drawDraftRank));
      $$("#view-draft [data-preset]").forEach((b) => b.addEventListener("click", () => { drPreset(b.dataset.preset); drawDraftRank(); }));
    }
    drawDraftClass(); drawDraftRank();
  }
  // switch the valuation window (4 = rookie scale, 7 = team control) from the per-window block
  function drApplyWindow(W) {
    FM.drW = W;
    DR().forEach((p) => {
      const b = p.byW && p.byW[String(W)];
      if (b) Object.assign(p, b);
      p.pending = p.seasons === 0 && p.year >= D.draft.lastObserved;
      if (p.pending) { p.value = null; p.surplus = null; }
    });
  }
  function drPreset(k) {
    const ys = DR().map((p) => p.year), lo = Math.max(2014, Math.min(...ys)), hi = Math.max(...ys);
    const lastComplete = D.draft.lastObserved - (FM.drW || D.draft.window);
    if (k === "recent") { $("#dr-from").value = 2019; $("#dr-to").value = hi - 1; $("#dr-proj").checked = true; }
    if (k === "complete") { $("#dr-from").value = lo; $("#dr-to").value = lastComplete; $("#dr-proj").checked = false; }
    if (k === "all") { $("#dr-from").value = lo; $("#dr-to").value = hi - 1; $("#dr-proj").checked = true; }
  }
  // generic sortable table: cols = [{k, label, text?, cell(r), val?(r), title?}], st = {key, dir}
  function drTable(sel, cols, rows, st, redraw, empty) {
    const v = (c, r) => (c.val ? c.val(r) : r[c.k]);
    const c0 = cols.find((c) => c.k === st.key) || cols[0];
    const sorted = rows.slice().sort((a, b) => {
      let A = v(c0, a), B = v(c0, b);
      if (A == null && B == null) return 0; if (A == null) return 1; if (B == null) return -1;
      return (typeof A === "string" ? A.localeCompare(B) : A - B) * st.dir;
    });
    $(sel + " thead").innerHTML = "<tr>" + cols.map((c) =>
      `<th class="${c.text ? "col-text" : ""}" data-k="${c.k}"${c.title ? ` title="${c.title}"` : ""}>${c.label}` +
      `${st.key === c.k ? `<span class="arrow">${st.dir < 0 ? "\u25BC" : "\u25B2"}</span>` : ""}</th>`).join("") + "</tr>";
    $(sel + " tbody").innerHTML = sorted.map((r, i) => "<tr>" + cols.map((c) =>
      `<td class="${c.text ? "col-text" : ""}">${c.cell(r, i)}</td>`).join("") + "</tr>").join("") ||
      `<tr><td colspan="${cols.length}">${empty || "No rows."}</td></tr>`;
    const th = $(sel + " thead");
    th.onclick = (e) => {
      const h = e.target.closest("th"); if (!h) return;
      const k = h.dataset.k, c = cols.find((x) => x.k === k);
      if (st.key === k) st.dir *= -1; else { st.key = k; st.dir = c && c.text ? 1 : -1; }
      redraw();
    };
  }
  const drClassSort = { key: "pick", dir: 1 }, drRankSort = { key: "sur", dir: -1 };
  const drLive = () => {                       // pid -> live season block (rookie classes)
    if (FM._drLive) return FM._drLive;
    FM._drLive = {}; D.players.forEach((p) => { if (p.live) FM._drLive[p.pid] = p; });
    return FM._drLive;
  };
  function drClassRows() {
    const y = $("#dr-year").value, team = $("#dr-team").value, rd = $("#dr-round").value;
    const q = $("#dr-q").value.trim().toLowerCase();
    return DR().filter((p) => (y === "all" || p.year === +y) && (!team || p.team === team || p.draftedBy === team) &&
      (!rd || (rd === "1" ? p.pick <= 30 : p.pick > 30)) &&
      (!q || [p.player, p.college, p.gm].some((x) => (x || "").toLowerCase().includes(q))));
  }
  function drawDraftClass() {
    const rows = drClassRows(), all = $("#dr-year").value === "all", L = drLive();
    const anyLive = rows.some((p) => p.pid && L[p.pid]);
    const cols = [
      ...(all ? [{ k: "year", label: "Year", cell: (p) => p.year }] : []),
      { k: "pick", label: "Pick", cell: (p) => p.pick },
      { k: "team", label: "Team", text: true, cell: (p) => `${ttag(p.team)}${p.draftedBy ? ` <small class="muted">(via ${p.draftedBy})</small>` : ""}` },
      { k: "player", label: "Player", text: true, cell: (p) => p.pid ? `<a href="#" data-pid="${p.pid}">${p.player}</a>` : p.player },
      { k: "college", label: "From", text: true, cell: (p) => `<small>${p.college || "\u2014"}</small>` },
      { k: "gm", label: "GM", text: true, cell: (p) => `<small>${p.gm || "\u2014"}</small>` },
      { k: "seasons", label: "Seasons", cell: (p) => p.seasons },
      { k: "value", label: "Value", title: "wins above replacement over the window (see Window)", cell: (p) => p.pending ? `<i class="muted">pending</i>` : `${drFmt(p.value)}${p.projShare > 0 ? ` <i class="muted">proj</i>` : ""}` },
      { k: "expected", label: "Expected", title: "what this slot typically produces", cell: (p) => p.expected.toFixed(1) },
      { k: "surplus", label: "Surplus", cell: (p) => p.surplus == null ? "\u2014" : `<b class="${p.surplus > 0 ? "pos" : p.surplus < 0 ? "neg" : ""}">${drFmt(p.surplus)}</b>` },
      { k: "currentBooker", label: "BOOKER last season", title: "rating in his last completed season", cell: (p) => p.currentBooker == null ? "\u2014" : signed(p.currentBooker, 1) },
      ...(anyLive ? [
        { k: "_lpts", label: "PTS (live)", val: (p) => (L[p.pid] || {})._lpts, cell: (p) => { const r = L[p.pid]; return r ? `${r._lpts.toFixed(1)} <small class="muted">${r._lgp} gp</small>` : "\u2014"; } },
        { k: "_lnow", label: "BOOKER live", val: (p) => (L[p.pid] || {})._lnow, cell: (p) => { const r = L[p.pid]; return r && r._lnow != null ? `<span class="${r._lnow >= 0 ? "pos" : "neg"}">${signed(r._lnow, 1)}</span>` : "\u2014"; } },
      ] : []),
    ];
    drTable("#dr-class", cols, rows, drClassSort, drawDraftClass, "No picks match.");
    $$("#dr-class a[data-pid]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); openPlayer(+a.dataset.pid); }));
    // class summary (scored picks only)
    const sc = rows.filter((p) => !p.pending), nPend = rows.length - sc.length;
    const sum = sc.reduce((a, p) => a + p.surplus, 0), val = sc.reduce((a, p) => a + p.value, 0);
    const best = sc.slice().sort((a, b) => b.surplus - a.surplus)[0], worst = sc.slice().sort((a, b) => a.surplus - b.surplus)[0];
    const top = sc.slice().sort((a, b) => b.value - a.value)[0];
    const chip = (k, p, v) => p ? `<div class="s"><div class="k">${k}</div><div class="v">${p.pid ? `<a href="#" data-pid="${p.pid}">${p.player}</a>` : p.player}
      <small class="muted">${all ? p.year + " " : ""}#${p.pick} ${p.team}, ${v}</small></div></div>` : "";
    const pendNote = nPend ? `<p class="result-note">${nPend} pick${nPend > 1 ? "s" : ""} pending</p>` : "";
    $("#dr-summary").innerHTML = !sc.length ? pendNote : `<div class="ph-stat">
      <div class="s"><div class="k">Picks</div><div class="v">${rows.length}</div></div>
      <div class="s"><div class="k">Total value</div><div class="v">${drFmt(val)}</div></div>
      <div class="s"><div class="k">Surplus vs slot</div><div class="v ${sum >= 0 ? "pos" : "neg"}">${drFmt(sum)}</div></div>
      ${chip("Most value", top, drFmt(top && top.value))}${chip("Biggest steal", best, drFmt(best && best.surplus))}${chip("Biggest miss", worst, drFmt(worst && worst.surplus))}</div>` + pendNote;
    $$("#dr-summary a[data-pid]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); openPlayer(+a.dataset.pid); }));
    drawDraftChart(sc);
  }
  function drawDraftChart(rows) {
    destroy("draft");
    const cv = $("#dr-chart"); if (!cv || !rows.length) return;
    const curve = [];
    const exp = {}; DR().forEach((p) => { exp[p.pick] = p.expected; });
    Object.keys(exp).map(Number).sort((a, b) => a - b).forEach((k) => curve.push({ x: k, y: exp[k] }));
    const pts = rows.map((p) => ({ x: p.pick, y: p.value, p }));
    charts.draft = new Chart(cv, {
      data: { datasets: [
        { type: "scatter", label: "Pick value", data: pts, pointRadius: rows.length > 120 ? 2.5 : 4, pointHoverRadius: 6,
          backgroundColor: pts.map((d) => d.p.surplus >= 0 ? "rgba(47,93,52,.75)" : "rgba(122,40,32,.7)") },
        { type: "line", label: "Expected for the slot", data: curve, borderColor: COL.ink, borderWidth: 1.5, pointRadius: 0, tension: .3 },
      ] },
      options: { maintainAspectRatio: false, animation: false,
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, usePointStyle: true } },
          tooltip: { callbacks: { label: (c) => c.raw.p ? `${c.raw.p.player} (${c.raw.p.year} #${c.raw.p.pick}, ${c.raw.p.team}): value ${drFmt(c.raw.p.value)}, surplus ${drFmt(c.raw.p.surplus)}` : `expected ${c.raw.y.toFixed(1)}` } } },
        scales: { x: { type: "linear", min: 0, max: 61, title: { display: true, text: "Pick" }, grid: { color: COL.grid } },
                  y: { title: { display: true, text: `Value (WAR, first ${FM.drW || 7} seasons)` }, grid: { color: COL.grid } } },
        onClick: (e, els) => { const el = els.find((x) => x.datasetIndex === 0); if (el) { const p = pts[el.index].p; if (p.pid) openPlayer(p.pid); } } },
    });
  }
  function drawDraftRank() {
    const lo = +$("#dr-from").value, hi = +$("#dr-to").value, by = $("#dr-group").value, gm = $("#dr-gm").value;
    const useProj = $("#dr-proj").checked;
    const pool = DR().filter((p) => !p.pending && p.year >= lo && p.year <= hi && (useProj || p.complete) && (!gm || p.gm === gm));
    const groups = {};
    pool.forEach((p) => {
      const k = by === "gm" ? (p.gm || "Unknown") : p.team;
      const g = groups[k] || (groups[k] = { k, n: 0, sur: 0, val: 0, hits: 0, best: null, worst: null, teams: new Set(), gms: new Set() });
      g.n++; g.sur += p.surplus; g.val += p.value; if (p.surplus > 0) g.hits++; g.teams.add(p.team); if (p.gm) g.gms.add(p.gm);
      if (!g.best || p.surplus > g.best.surplus) g.best = p;
      if (!g.worst || p.surplus < g.worst.surplus) g.worst = p;
    });
    const rows = Object.values(groups).filter((g) => g.n >= (by === "gm" ? 4 : 1));
    const rank = {}; rows.slice().sort((a, b) => b.sur - a.sur).forEach((g, i) => { rank[g.k] = i + 1; });
    const pk = (p) => `${p.player} <small class="muted">${p.year} #${p.pick}, ${drFmt(p.surplus)}</small>`;
    const cols = [
      { k: "rank", label: "#", val: (g) => rank[g.k], cell: (g) => rank[g.k] },
      { k: "k", label: by === "gm" ? "GM" : "Team", text: true, cell: (g) => `<b>${g.k}</b>` },
      { k: "other", label: by === "gm" ? "Teams" : "GMs", text: true, val: (g) => Array.from(by === "gm" ? g.teams : g.gms).join(", "),
        cell: (g) => `<small>${Array.from(by === "gm" ? g.teams : g.gms).join(", ")}</small>` },
      { k: "n", label: "Picks", cell: (g) => g.n },
      { k: "val", label: "Total value", cell: (g) => drFmt(g.val) },
      { k: "sur", label: "Total surplus", cell: (g) => `<b class="${g.sur > 0 ? "pos" : "neg"}">${drFmt(g.sur)}</b>` },
      { k: "per", label: "Per pick", val: (g) => g.sur / g.n, cell: (g) => drFmt(g.sur / g.n) },
      { k: "hit", label: "Hit rate", title: "share of picks that beat their slot", val: (g) => g.hits / g.n, cell: (g) => Math.round(100 * g.hits / g.n) + "%" },
      { k: "best", label: "Best pick", text: true, val: (g) => g.best.surplus, cell: (g) => pk(g.best) },
      { k: "worst", label: "Worst pick", text: true, val: (g) => g.worst.surplus, cell: (g) => pk(g.worst) },
    ];
    drTable("#dr-rank", cols, rows, drRankSort, drawDraftRank, "No picks in this range.");
  }

  /* ---- More ------------------------------------------------------------------ */
  const MORE_ITEMS = [
    ["forecast", "Win Forecast", "Preseason sims, in-season trajectory, backtests"],
    ["trade", "Trade Machine", "Multi-asset trades with cap rules and GM verdict"],
    ["lineup", "Lineup Lab", "Build a rotation, see projected wins and title odds"],
    ["trajectory", "Trajectory", "Career arcs, form dots, projections, any skill"],
    ["leaders", "True-Skill Leaders", "Difficulty-adjusted skill leaderboards, incl. projections"],
    ["draft", "Draft", "Draft classes and team / GM drafting skill"],
    ["fantasy", "Fantasy", "H2H category league: auction or snake draft, matchups, moves"],
    ["explore", "Explore", "Custom charts, progression / regression candidates, player props"],
    ["wowy", "WOWY", "Luck-adjusted on/off, teammate with-or-without splits, graphic builder"],
    ["matchups", "Matchups", "Team vs team skill comparison"],
    ["gameodds", "Game Odds", "Model vs market: log-loss, calibration, ROI"],
    ["benchmarks", "Benchmarks", "BOOKER vs DARKO, LEBRON, EPM and RAPM, out of sample"],
    ["research", "Research", "Skills and styles atlas: what is real, what lasts, what travels"],
    ["diagnostics", "Diagnostics", "Calibration and model health"],
    ["method", "Methodology", "How BOOKER works, end to end"],
  ];
  function renderMore() {
    if ($("#fm-more").childElementCount) return;
    $("#fm-more").innerHTML = MORE_ITEMS.map(([v, t, d]) =>
      `<button class="more-item" data-view="${v}"><b>${t}</b></button>`).join("");
  }
  $("#fm-more").addEventListener("click", (e) => {
    const b = e.target.closest(".more-item");
    if (b && b.dataset.view === "research") { location.href = "research/index.html"; return; }
    if (b) routeView(b.dataset.view);
  });

  /* ---- single cream theme ------------------------------------------------------ */
  document.body.classList.add("creme");
  Chart.defaults.color = "#888888";
  // 538 chart look: no axis border, hairline grid, small square legend keys aligned left
  Chart.defaults.scale.grid.color = "#e1e1e1";
  if (Chart.defaults.scale.border) Chart.defaults.scale.border.display = false;
  Chart.defaults.plugins.legend.align = "start";
  Chart.defaults.plugins.legend.labels.boxWidth = 10;
  Chart.defaults.plugins.legend.labels.boxHeight = 10;
  Chart.defaults.elements.line.borderWidth = 2.5;

  /* ---- app-bar global player search ------------------------------------------- */
  $("#ab-search").addEventListener("change", () => {
    ensureNameIndex();
    const pid = _cmpByName[$("#ab-search").value.trim().toLowerCase()];
    if (pid != null) { $("#ab-search").value = ""; openPlayer(pid); }
  });

  /* ---- boot ------------------------------------------------------------ */
  initFilters();
  renderLB();
  renderMethod();
  ensureNameIndex();                 // app-bar search autocomplete from first paint
  renderMatches();
  renderMore();
  // open whatever page the address names (shared links, reload, Back into the site)
  window.addEventListener("load", () => { if (location.hash) route(); else try { history.replaceState(null, "", "#/matches"); } catch (e) { /* file:// */ } });
  // site-wide "last updated" stamp (data build time, shown in the reader's time zone)
  (function () {
    const el = $(".ab-tag"); if (!el) return;
    const t = D.generatedAt ? new Date(D.generatedAt) : null;
    const when = t && !isNaN(t) ? t.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : D.generated;
    el.textContent = `Updated ${when}`;
  })();
})();
