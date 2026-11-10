/* BOOKER Explore: analytics search, chart builder (incl. actual vs expected), progression /
 * regression candidates, player props.
 * Reads window.BOOKER (players, xva, movers, props); opens player cards via window.openPlayer.
 *
 * Every metric is a function of one player-season. Searches and chart axes can also read a
 * metric from a neighbouring season ("@-1" = the season before, "@+1" = the season after), which
 * is how "last season vs next season's projection" charts and "rose 2+ points" searches work.
 * State lives in the URL hash (#explore=...) so any search or chart can be shared.
 */
(function () {
  "use strict";
  const D = window.BOOKER || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const num = (v) => v != null && typeof v === "number" && isFinite(v);
  const fmt = (v, d = 2) => (num(v) ? (+v).toFixed(d) : "—");
  const sgn = (v, d = 2) => (num(v) ? (v > 0 ? "+" : "") + (+v).toFixed(d) : "—");
  const lab = (s) => `${s - 1}-${String(s).slice(2)}`;
  const PLAYERS = D.players || [];
  const LIVE = 2027;                                     // season in progress (real games so far)
  let view = "search", chart = null;

  /* ================================================================ data join */
  const PL = {};                                          // "pid:season" -> site player row
  PLAYERS.forEach((p) => (PL[p.pid + ":" + p.season] = p));
  const XV = {};                                          // "pid:season" -> expected-vs-actual row
  const XC = (D.xva && D.xva.cols) || [];
  ((D.xva && D.xva.rows) || []).forEach((r) => {
    const o = {}; XC.forEach((c, i) => (o[c] = r[i]));
    XV[o.PLAYER_ID != null ? o.PLAYER_ID + ":" + o.season : o.pid + ":" + o.season] = o;
  });
  const MOV = {}; ((D.movers || {}).rows || []).forEach((m) => (MOV[m.pid + ":" + m.season] = m));
  const NAME = {}, NAME_S = {};               // canonical name = latest real-season spelling
  PLAYERS.forEach((p) => { if (!p.predictive && (NAME_S[p.pid] == null || p.season > NAME_S[p.pid])) { NAME[p.pid] = p.player; NAME_S[p.pid] = p.season; } });
  PLAYERS.forEach((p) => { if (!NAME[p.pid]) NAME[p.pid] = p.player; });
  Object.values(XV).forEach((x) => { const pid = x.PLAYER_ID != null ? x.PLAYER_ID : x.pid; if (!NAME[pid] && x.player) NAME[pid] = x.player; });
  const SEASONS = Array.from(new Set(PLAYERS.map((p) => p.season).concat(Object.values(XV).map((x) => x.season)))).sort((a, b) => a - b);
  // LIVE = season in progress: real games so far (not its preseason projection). Projection
  // seasons are the ones after it.
  const PROJ_FROM = Math.min(...PLAYERS.filter((p) => p.predictive && p.season > LIVE).map((p) => p.season).concat([9999]));
  const LAST_DONE = Math.max(...SEASONS.filter((s) => s < LIVE));
  const LMIN = 150, LG = 5;                               // live-season thresholds (minutes, games)

  // context for one player-season (null if the player has no row of any kind that season)
  function ctx(pid, season) {
    const k = pid + ":" + season, p = PL[k], x = XV[k];
    if (!p && !x) return null;
    const live = season === LIVE;
    return { pid, season, p: p || {}, x: x || {}, live, played: live && !!(p && p.live), proj: !!(p && p.predictive) && !live };
  }
  // age: only forecast rows carry it -> derive from the nearest row of the player that has one
  const AGE = {};
  PLAYERS.forEach((p) => { if (p.age != null) (AGE[p.pid] = AGE[p.pid] || []).push([p.season, p.age]); });
  Object.values(XV).forEach((x) => { const pid = x.PLAYER_ID != null ? x.PLAYER_ID : x.pid; if (x.age != null) (AGE[pid] = AGE[pid] || []).push([x.season, x.age]); });
  function ageOf(c) {
    if (c.p.age != null) return c.p.age;
    if (c.x.age != null) return c.x.age;
    const a = AGE[c.pid]; if (!a) return null;
    const best = a.reduce((m, r) => (Math.abs(r[0] - c.season) < Math.abs(m[0] - c.season) ? r : m));
    return best[1] - (best[0] - c.season);
  }

  /* ================================================================ metric registry */
  // [id, label, group, kind, getter(ctx)]; kind: num | pct (0-1, shown x100) | money ($M) | int
  const actualOnly = (f) => (c) => (c.proj ? null : f(c));
  const xv = (k) => (c) => (num(c.x[k]) ? c.x[k] : null);
  const minAct = (c) => (num(c.x.min) ? c.x.min : c.live ? (c.played ? c.p._lmin : null) : c.proj ? null : c.p.min);
  // live season: the in-season numbers (app.js _l* fields); null for players who have not played
  const lf = (k, f) => (c) => (c.live ? (c.played ? c.p[k] : null) : f(c));
  const ME = [
    ["booker", "BOOKER (net /100)", "Impact", "num", lf("_lnow", (c) => c.p.bookerScore)],
    ["off", "BOOKER offense /100", "Impact", "num", lf("_loff", (c) => c.p.bookerOff)],
    ["def", "BOOKER defense /100", "Impact", "num", lf("_ldef", (c) => c.p.bookerDef)],
    ["waa", "Wins above average", "Impact", "num", lf("_lwaa", (c) => c.p.waa)],
    ["waa_off", "WAA offense", "Impact", "num", lf("_lwaaO", (c) => c.p.waaOff)],
    ["waa_def", "WAA defense", "Impact", "num", lf("_lwaaD", (c) => c.p.waaDef)],
    ["rank", "BOOKER rank", "Impact", "int", (c) => (c.live ? null : c.p.rank)],
    ["real_pm", "Real on-court +/- /100", "Impact", "num", (c) => (c.live ? (c.played ? c.p.live.pm100 : null) : c.p.real_pm)],
    ["unc", "Rating uncertainty (sd)", "Impact", "num", (c) => (num(c.p.sdOff) && num(c.p.sdDef) ? Math.hypot(c.p.sdOff, c.p.sdDef) : null)],
    ["grade", "Grade (0-100)", "Impact", "int", (c) => c.p.grade],
    ["grade_off", "Offensive grade", "Impact", "int", (c) => c.p.gradeOff],
    ["grade_def", "Defensive grade", "Impact", "int", (c) => c.p.gradeDef],
    ["proj_next", "PROJ: BOOKER next season", "Impact", "num", (c) => c.p.projNext],
    ["opp_q", "Opponent quality faced", "Context", "num", (c) => c.p.opp_quality],
    ["tm_q", "Teammate quality", "Context", "num", (c) => c.p.tm_quality],
    ["age", "Age", "Context", "int", ageOf],
    ["min", "Minutes (so far this season, projected for future ones)", "Context", "int", (c) => (c.live ? minAct(c) : c.p.min != null ? c.p.min : c.x.min)],
    ["height", "Height (in)", "Context", "int", (c) => c.p.heightIn],
    ["value", "True value ($M/yr)", "Contract", "money", (c) => c.p.trueValue],
    ["salary", "Market AAV ($M/yr)", "Contract", "money", (c) => c.p.marketAav2026],
    ["surplus", "Contract surplus ($M/yr)", "Contract", "money", (c) => c.p.surplus],
  ];
  // box score: actual (season totals / per game), expected (walk-forward, made before the season)
  const BOX = [["g", "Games", "int"], ["mpg", "Minutes per game", "num"], ["pts", "Points per game", "num"], ["reb", "Rebounds per game", "num"],
    ["ast", "Assists per game", "num"], ["stl", "Steals per game", "num"], ["blk", "Blocks per game", "num"], ["tpm", "3PM per game", "num"],
    ["tov", "Turnovers per game", "num"], ["ts_pct", "True shooting %", "pct"], ["fg3_pct", "3P%", "pct"],
    ["fga", "FGA per game", "num"], ["fg3a", "3PA per game", "num"], ["fta", "FTA per game", "num"], ["oreb", "Offensive rebounds per game", "num"],
    ["dreb", "Defensive rebounds per game", "num"], ["pf", "Fouls per game", "num"], ["ft_pct", "FT%", "pct"],
    ["fg3a_rate", "3PA rate (3PA/FGA)", "pct"], ["ft_rate", "FT rate (FTA/FGA)", "pct"]];
  BOX.forEach(([k, l, kind]) => {
    if (XC.includes(k)) ME.push([k, l, "Box score", kind, xv(k)]);
  });
  if (XC.includes("pts") && XC.includes("mpg")) ME.push(["pts36", "Points per 36", "Box score", "num", (c) => (num(c.x.pts) && c.x.mpg > 0 ? (36 * c.x.pts) / c.x.mpg : null)]);
  if (XC.includes("min")) ME.push(["min_act", "Minutes played (actual / so far)", "Box score", "int", minAct]);
  // expected + over-expected. Actual minutes, BOOKER and WAA for projection seasons don't exist yet.
  const EXP = BOX.concat([["min", "Minutes", "int"], ["booker", "BOOKER", "num"], ["waa", "WAA", "num"]]);
  EXP.forEach(([k, l, kind]) => {
    if (!XC.includes("e_" + k)) return;
    // live season: BOOKER now vs preseason; WAA on 82-game pace vs the full-season expectation;
    // minutes have no fair so-far comparison (use MPG)
    const act = k === "booker" ? actualOnly((c) => (c.live ? (c.played ? c.p._lnow : null) : c.p.bookerScore))
      : k === "waa" ? actualOnly((c) => (c.live ? (c.played ? c.p._pwaa : null) : c.p.waa))
      : k === "min" ? (c) => (c.live ? null : minAct(c)) : xv(k);
    ME.push(["x" + k, `Expected ${l === l.toUpperCase() ? l : l.replace(" per game", "").toLowerCase() + (l.includes("per game") ? " per game" : "")}`, "Expected", kind, xv("e_" + k)]);
    ME.push([k + "_oe", `${l.replace(" per game", "")} over expected`, "Expected", kind, (c) => { const a = act(c), e = c.x["e_" + k]; return num(a) && num(e) ? a - e : null; }]);
  });
  // movers (progression / regression model, latest season only)
  const mv = (k) => (c) => { const m = MOV[c.pid + ":" + c.season]; return m && num(m[k]) ? m[k] : null; };
  if (D.movers) ME.push(
    ["mv_exp", "Movers: expected change next season", "Movers", "num", mv("exp")],
    ["mv_raw", "Movers: projected change (raw)", "Movers", "num", mv("raw")],
    ["mv_p", "Movers: P(improve)", "Movers", "pct", mv("p")],
    ["mv_form", "Second-half form (h2 - season)", "Movers", "num", mv("form")],
    ["mv_onoff", "On/off gap (real +/- - rating)", "Movers", "num", mv("onoff")],
    ["mv_luck3", "3P luck (raw - true 3P%)", "Movers", "pct", mv("luck3")]);
  // live season so far (lives on the projection-season row)
  const lv = (f) => (c) => { const L = c.p.live; return L ? f(L) : null; };
  ME.push(
    ["live_gp", `${lab(LIVE)} so far: games`, "Live", "int", lv((L) => L.gp)],
    ["live_pts", `${lab(LIVE)} so far: points per game`, "Live", "num", lv((L) => L.pts)],
    ["live_gr", `${lab(LIVE)} so far: avg game rating`, "Live", "num", lv((L) => L.gameRating)],
    ["live_dr", `${lab(LIVE)} BOOKER change since preseason`, "Live", "num", (c) => (c.played ? c.p._ldelta : null)],
    ["pre_booker", `${lab(LIVE)} preseason BOOKER (projection)`, "Live", "num", (c) => (c.live ? c.p.bookerScore : null)],
    ["pre_waa", `${lab(LIVE)} preseason WAA (projection)`, "Live", "num", (c) => (c.live ? c.p.waa : null)],
    ["pre_min", `${lab(LIVE)} projected minutes`, "Live", "int", (c) => (c.live ? c.p.projMin : null)],
    ["pace_waa", `${lab(LIVE)} WAA on 82-game pace`, "Live", "num", (c) => (c.played ? c.p._pwaa : null)]);
  // skills (value + percentile)
  const skillKeys = {};
  PLAYERS.forEach((p) => p.skills && Object.entries(p.skills).forEach(([k, v]) => (skillKeys[k] = skillKeys[k] || [v.label || k, v.fmt])));
  Object.entries(skillKeys).forEach(([k, [l, f]]) => ME.push(["sk_" + k, l, "Skills", f === "pct" ? "pct" : "num", (c) => (c.p.skills && c.p.skills[k] && num(c.p.skills[k].val) ? c.p.skills[k].val : null)]));
  Object.entries(skillKeys).forEach(([k, [l]]) => ME.push(["pc_" + k, `${l} (percentile)`, "Skill percentiles", "int", (c) => (c.p.skills && c.p.skills[k] && num(c.p.skills[k].pct) ? c.p.skills[k].pct : null)]));
  const M = Object.fromEntries(ME.map((m) => [m[0], { id: m[0], label: m[1], group: m[2], kind: m[3], get: m[4] }]));
  const GROUPS = Array.from(new Set(ME.map((m) => m[2])));

  const OFFS = [[0, "same season"], [-1, "season before"], [-2, "2 seasons before"], [1, "season after"]];
  const offTag = (o) => (o ? `@${o > 0 ? "+" : ""}${o}` : "");
  const offLab = (o) => (o === 0 ? "" : o === -1 ? " (prev season)" : o === 1 ? " (next season)" : ` (${o > 0 ? "+" : ""}${o} seasons)`);
  function val(id, pid, season, off = 0) {
    const m = M[id]; if (!m) return null;
    const c = ctx(pid, season + off); if (!c) return null;
    const v = m.get(c);
    if (!num(v)) return null;
    return m.kind === "money" ? v / 1e6 : v;
  }
  function show(id, v, signed) {
    const m = M[id]; if (!num(v)) return "—";
    const k = m ? m.kind : "num";
    if (k === "pct") return (signed ? sgn : fmt)(100 * v, 1) + (id.startsWith("mv_luck") || id.endsWith("_oe") ? " pp" : "%");
    if (k === "int") return signed ? sgn(v, 0) : fmt(v, 0);
    if (k === "money") return (signed || v < 0 ? sgn(v, 1) : fmt(v, 1)) + "M";
    return (signed ? sgn : fmt)(v, Math.abs(v) >= 100 ? 0 : 2);
  }
  const mlabel = (id, off) => (M[id] ? M[id].label : id) + offLab(off || 0);
  function metricOptions(sel) {
    return GROUPS.map((g) => `<optgroup label="${esc(g)}">${ME.filter((m) => m[2] === g)
      .map((m) => `<option value="${m[0]}" ${m[0] === sel ? "selected" : ""}>${esc(m[1])}</option>`).join("")}</optgroup>`).join("");
  }
  const offOptions = (sel) => OFFS.map(([o, l]) => `<option value="${o}" ${o === sel ? "selected" : ""}>${l}</option>`).join("");

  // every player-season in a set of seasons (union of site rows and box-score rows)
  function population(seasons) {
    const S = new Set(seasons), seen = new Set(), out = [];
    const add = (pid, s) => { const k = pid + ":" + s; if (!S.has(s) || seen.has(k)) return; seen.add(k); out.push(ctx(pid, s)); };
    PLAYERS.forEach((p) => add(p.pid, p.season));
    Object.values(XV).forEach((x) => add(x.PLAYER_ID != null ? x.PLAYER_ID : x.pid, x.season));
    return out;
  }
  const teamOf = (c) => c.p.team || c.x.team || "";
  const nameOf = (c) => NAME[c.pid] || c.p.player || c.x.player || String(c.pid);

  /* ================================================================ filters + text query */
  // filter = {m: metric id, o: offset, op: ">=" | "<=" | ">" | "<" | "=" | "!=", v: number}
  const OPS = [">=", "<=", ">", "<", "=", "!="];
  function pass(f, c) {
    const v = val(f.m, c.pid, c.season, f.o || 0);
    if (!num(v)) return false;
    const t = M[f.m] && M[f.m].kind === "pct" && Math.abs(f.v) > 1 ? f.v / 100 : f.v;   // "ts_pct>=60" means 60%
    return f.op === ">=" ? v >= t : f.op === "<=" ? v <= t : f.op === ">" ? v > t : f.op === "<" ? v < t
      : f.op === "=" ? Math.abs(v - t) < 1e-9 : Math.abs(v - t) >= 1e-9;
  }
  function seasonsOf(spec) {           // "2026" | "2019-2026" | "all"
    if (spec === "all") return SEASONS.filter((s) => s <= LAST_DONE);      // completed seasons only
    const m = String(spec).match(/^(\d{4})(?:-(\d{4}))?$/);
    if (!m) return [LAST_DONE];
    const a = +m[1], b = m[2] ? +m[2] : a;
    return SEASONS.filter((s) => s >= Math.min(a, b) && s <= Math.max(a, b));
  }
  function serialize(q) {
    const parts = [`season:${q.season}`];
    if (q.team) parts.push(`team:${q.team}`);
    if (q.name) parts.push(`name:${q.name.includes(" ") ? '"' + q.name + '"' : q.name}`);
    q.filters.forEach((f) => parts.push(`${f.m}${offTag(f.o)}${f.op}${f.v}`));
    if (q.sort) parts.push(`sort:${q.desc ? "-" : ""}${q.sort.m}${offTag(q.sort.o)}`);
    parts.push(`cols:${q.cols.map((c) => c.m + offTag(c.o)).join(",")}`);
    return parts.join(" ");
  }
  function parseRef(s) {               // "booker@-1" -> {m, o}
    const m = s.match(/^([a-z0-9_]+)(?:@([+-]?\d))?$/i);
    if (!m || !M[m[1].toLowerCase()]) return null;
    return { m: m[1].toLowerCase(), o: m[2] ? +m[2] : 0 };
  }
  function parse(text, base) {
    const q = { season: base.season, team: "", name: "", filters: [], sort: null, desc: true, cols: base.cols.slice() };
    const errs = [];
    const toks = (text.match(/[^\s"]+(?:"[^"]*")?|"[^"]*"/g) || []).map((t) => t.replace(/"/g, ""));
    toks.forEach((t) => {
      let m;
      if ((m = t.match(/^season:(.+)$/i))) q.season = m[1].toLowerCase();
      else if ((m = t.match(/^team:(.*)$/i))) q.team = m[1].toUpperCase();
      else if ((m = t.match(/^name:(.*)$/i))) q.name = m[1];
      else if ((m = t.match(/^sort:(-?)(.+)$/i))) { const r = parseRef(m[2]); if (r) { q.sort = r; q.desc = m[1] === "-"; } else errs.push(t); }
      else if ((m = t.match(/^cols:(.+)$/i))) { const cs = m[1].split(",").map(parseRef).filter(Boolean); if (cs.length) q.cols = cs; }
      else if ((m = t.match(/^([a-z0-9_]+(?:@[+-]?\d)?)(>=|<=|!=|>|<|=)(-?[\d.]+)$/i))) {
        const r = parseRef(m[1]); if (r) q.filters.push({ m: r.m, o: r.o, op: m[2], v: +m[3] }); else errs.push(t);
      } else if (t.trim()) q.name = (q.name ? q.name + " " : "") + t;     // bare words = name search
    });
    return { q, errs };
  }

  /* ================================================================ URL state */
  const PRESETS_SEARCH = [
    ["Beat their points projection", `season:${LAST_DONE} min>=1000 pts_oe>=3 sort:-pts_oe cols:pts,xpts,pts_oe,booker,booker_oe,age`],
    ["Fell short of their points projection", `season:${LAST_DONE} min>=1000 pts_oe<=-3 sort:pts_oe cols:pts,xpts,pts_oe,booker,booker_oe,age`],
    ["Beat their WAA projection", `season:${LAST_DONE} min>=1000 sort:-waa_oe cols:waa,xwaa,waa_oe,min_act,xmin,booker,age`],
    ["Biggest risers last season", `season:${LAST_DONE} min>=1500 min@-1>=1500 sort:-booker cols:booker@-1,booker,age,off,def`],
    ["Projected risers next season", `season:${PROJ_FROM} min>=1200 pre_min@-1>=1200 sort:-booker cols:booker@-1,booker,waa,age`],
    ["Young and already good", `season:${LAST_DONE} age<=23 booker>=1 min>=1000 sort:-booker cols:age,booker,off,def,waa,proj_next`],
    ["Two-way players", `season:${LAST_DONE} pc_offense>=75 pc_defense>=75 min>=1000 sort:-booker cols:booker,off,def,grade,waa`],
    ["Most underpaid", `season:${LAST_DONE} min>=1000 sort:-surplus cols:value,salary,surplus,booker,age`],
    ["3P luck: due to cool off", `season:${LAST_DONE} min>=1000 mv_luck3>=0.03 sort:-mv_luck3 cols:mv_luck3,sk_three_pct,fg3_pct,mv_exp,booker`],
    ["Hot starts this season", `season:${LIVE} live_gp>=3 sort:-live_dr cols:live_gp,live_pts,live_gr,live_dr,booker,xpts`],
  ];
  const sq = parse(`season:${LIVE} min>=${LMIN} sort:-booker cols:age,min,booker,off,def,waa,pts`, { season: String(LIVE), cols: [] }).q;
  const st = { base: String(LIVE), team: "", x: { m: "off", o: 0 }, y: { m: "def", o: 0 }, c: null, size: null, cmode: "team",
               filters: [{ m: "min", o: 0, op: ">=", v: LMIN }], hl: [], labels: true, trend: false, ident: false, avg: true, useSearch: false };
  function saveHash() {
    const s = view === "search" ? { v: view, q: serialize(sq) } : view === "chart" ? { v: view, mode: cmode, s: cmode === "team" ? stt : st } : { v: view };
    try { history.replaceState(null, "", "#explore=" + encodeURIComponent(JSON.stringify(s))); } catch (e) { /* file:// */ }
  }
  function loadHash() {
    const h = location.hash.match(/^#explore=(.+)$/); if (!h) return false;
    try {
      const s = JSON.parse(decodeURIComponent(h[1]));
      if (s.v) view = s.v;
      if (s.q) Object.assign(sq, parse(s.q, sq).q);
      if (s.mode === "team") { cmode = "team"; if (s.s) Object.assign(stt, s.s); }
      else if (s.s) Object.assign(st, s.s);
      return true;
    } catch (e) { return false; }
  }

  /* ================================================================ shell */
  function nav() {
    const tabs = [["search", "Search"], ["chart", "Chart builder"], ["movers", "Progression / regression"], ["props", "Player props"]];
    return `<div class="controls fx-nav">${tabs.map(([k, t]) => `<button class="link-btn${k === view ? " on" : ""}" data-ex="${k}">${t}</button>`).join(" | ")}</div><div id="ex-body"></div>`;
  }
  function render() {
    const root = $("#ex-root"); if (!root) return;
    root.innerHTML = nav();
    $$("[data-ex]", root).forEach((b) => (b.onclick = () => { view = b.dataset.ex; render(); }));
    if (chart) { chart.destroy(); chart = null; }
    ({ search: renderSearch, chart: renderChart, movers: renderMovers, props: renderProps })[view]();
    saveHash();
  }
  const openP = (pid) => window.openPlayer && window.openPlayer(+pid);

  /* ================================================================ search */
  function runSearch(q) {
    const seasons = seasonsOf(q.season);
    const nm = (q.name || "").toLowerCase();
    let rows = population(seasons).filter((c) => (!q.team || teamOf(c) === q.team) && (!nm || nameOf(c).toLowerCase().includes(nm))
      && q.filters.every((f) => pass(f, c)));
    const s = q.sort || (q.filters[0] ? { m: q.filters[0].m, o: q.filters[0].o || 0 } : { m: "booker", o: 0 });
    const desc = q.sort ? q.desc : true;
    const key = (c) => val(s.m, c.pid, c.season, s.o);
    rows = rows.map((c) => ({ c, k: key(c) })).sort((a, b) => (num(a.k) ? (num(b.k) ? (desc ? b.k - a.k : a.k - b.k) : -1) : num(b.k) ? 1 : 0)).map((r) => r.c);
    return { rows, s, desc, seasons };
  }
  function renderSearch() {
    const teams = Array.from(new Set(PLAYERS.map((p) => p.team).filter((t) => t && t.length === 3))).sort();
    const sOpts = [["all", "All completed seasons"]].concat(SEASONS.slice().reverse().map((s) => [String(s), lab(s) + (s >= PROJ_FROM ? " (projected)" : s === LIVE ? " (so far)" : "")]));
    const isRange = !sOpts.some(([v]) => v === sq.season);
    $("#ex-body").innerHTML = `
      <div class="controls" style="align-items:center">
        <input id="sq-text" type="search" style="flex:1;min-width:280px" value="${esc(serialize(sq))}"
          placeholder="e.g. season:2026 age<=24 booker>=2 min>=1000 sort:-waa cols:booker,waa,pts">
        <button class="link-btn" id="sq-run">Run</button> <button class="link-btn" id="sq-help-b">Syntax</button>
      </div>
      <div class="note" id="sq-help" hidden>
        <b>Filters</b> <code>metric&gt;=value</code> with <code>&gt;= &lt;= &gt; &lt; = !=</code>; add <code>@-1</code> to read the season before (<code>booker@-1&gt;=2</code>) or <code>@+1</code> for the season after.
        Percentages accept either form (<code>ts_pct&gt;=0.6</code> or <code>ts_pct&gt;=60</code>). Money is in $M.
        <b>Scope</b> <code>season:2026</code>, <code>season:2019-2026</code>, <code>season:all</code> (completed seasons), <code>team:OKC</code>, <code>name:"jalen"</code> (bare words also search names).
        <b>Output</b> <code>sort:-waa</code> (minus = descending), <code>cols:booker,waa@-1,pts_oe</code>.
        <b>Metric codes</b>: ${ME.map((m) => `<code title="${esc(m[1])}">${m[0]}</code>`).join(" ")}</div>
      <div class="controls">
        <label>Season <select id="sq-season">${(isRange ? [[sq.season, sq.season]] : []).concat(sOpts).map(([v, l]) => `<option value="${v}" ${v === sq.season ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label>Team <select id="sq-team"><option value="">All</option>${teams.map((t) => `<option ${t === sq.team ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Name <input id="sq-name" type="text" value="${esc(sq.name)}" style="width:130px"></label>
        <span class="presets">Quick searches: <select id="sq-pre"><option value="">choose...</option>${PRESETS_SEARCH.map(([l], i) => `<option value="${i}">${esc(l)}</option>`).join("")}</select></span>
      </div>
      <div id="sq-filters"></div>
      <div class="controls"><button class="link-btn" id="sq-add">+ filter</button>
        <span class="muted" style="font-size:12px">Columns:</span> <span id="sq-cols"></span> <button class="link-btn" id="sq-addc">+ column</button></div>
      <p class="note" id="sq-count"></p>
      <div class="table-scroll"><table class="grid" id="sq-table"><thead></thead><tbody></tbody></table></div>
      <div class="controls"><button class="link-btn" id="sq-more" hidden>show more</button> <button class="link-btn" id="sq-csv">Download CSV</button>
        <button class="link-btn" id="sq-plot">Plot the first two columns</button></div>`;
    const refresh = () => { renderSearch(); saveHash(); };
    $("#sq-text").onkeydown = (e) => { if (e.key === "Enter") apply(); };
    $("#sq-text").addEventListener("search", () => { if (!$("#sq-text").value) apply(); });
    $("#sq-run").onclick = apply;
    function apply() {
      const { q, errs } = parse($("#sq-text").value, sq);
      Object.assign(sq, q); renderSearch(); saveHash();
      if (errs.length) $("#sq-count").insertAdjacentHTML("afterbegin", `<span class="neg">Not understood: ${esc(errs.join(" "))}. </span>`);
    }
    $("#sq-help-b").onclick = () => ($("#sq-help").hidden = !$("#sq-help").hidden);
    $("#sq-season").onchange = (e) => { sq.season = e.target.value; refresh(); };
    $("#sq-team").onchange = (e) => { sq.team = e.target.value; refresh(); };
    $("#sq-name").onchange = (e) => { sq.name = e.target.value.trim(); refresh(); };
    $("#sq-pre").onchange = (e) => { if (e.target.value === "") return; Object.assign(sq, parse(PRESETS_SEARCH[+e.target.value][1], { season: sq.season, cols: sq.cols }).q, { team: "", name: "" }); refresh(); };
    // filter rows
    $("#sq-filters").innerHTML = sq.filters.map((f, i) => `<div class="controls" data-fi="${i}" style="margin-bottom:4px">
        <select class="f-m" style="max-width:260px">${metricOptions(f.m)}</select>
        <select class="f-o">${offOptions(f.o || 0)}</select>
        <select class="f-op">${OPS.map((o) => `<option ${o === f.op ? "selected" : ""}>${o}</option>`).join("")}</select>
        <input class="f-v" type="number" step="any" value="${f.v}" style="width:80px">
        <button class="link-btn f-x">remove</button></div>`).join("");
    $$("[data-fi]").forEach((row) => {
      const f = sq.filters[+row.dataset.fi];
      $(".f-m", row).onchange = (e) => { f.m = e.target.value; refresh(); };
      $(".f-o", row).onchange = (e) => { f.o = +e.target.value; refresh(); };
      $(".f-op", row).onchange = (e) => { f.op = e.target.value; refresh(); };
      $(".f-v", row).onchange = (e) => { f.v = +e.target.value; refresh(); };
      $(".f-x", row).onclick = () => { sq.filters.splice(+row.dataset.fi, 1); refresh(); };
    });
    $("#sq-add").onclick = () => { sq.filters.push({ m: "booker", o: 0, op: ">=", v: 0 }); refresh(); };
    // columns
    $("#sq-cols").innerHTML = sq.cols.map((c, i) => `<span class="sq-col" style="white-space:nowrap;margin-right:8px;font-size:12px">${esc(mlabel(c.m, c.o))}
        <button class="link-btn" data-cx="${i}" title="remove">x</button></span>`).join("");
    $$("[data-cx]").forEach((b) => (b.onclick = () => { sq.cols.splice(+b.dataset.cx, 1); refresh(); }));
    $("#sq-addc").onclick = () => {
      const box = document.createElement("span");
      box.innerHTML = `<select id="sq-nc" style="max-width:240px">${metricOptions("")}</select> <select id="sq-nco">${offOptions(0)}</select> <button class="link-btn" id="sq-ncb">add</button>`;
      $("#sq-addc").replaceWith(box);
      $("#sq-ncb").onclick = () => { sq.cols.push({ m: $("#sq-nc").value, o: +$("#sq-nco").value }); refresh(); };
    };
    // results
    const R = runSearch(sq);
    const multi = R.seasons.length > 1;
    let shown = 100;
    const cols = sq.cols.slice();
    // filter metrics not in the column list are shown too (you want to see what you filtered on)
    sq.filters.forEach((f) => { if (!cols.some((c) => c.m === f.m && (c.o || 0) === (f.o || 0))) cols.push({ m: f.m, o: f.o || 0 }); });
    const isSort = (c) => R.s.m === c.m && (R.s.o || 0) === (c.o || 0);
    $("#sq-table thead").innerHTML = `<tr><th>#</th><th class="col-text">Player</th><th>Team</th>${multi ? "<th>Season</th>" : ""}${cols.map((c, i) =>
      `<th data-sc="${i}" title="${esc(mlabel(c.m, c.o))}" style="cursor:pointer">${esc(short(c))}${isSort(c) ? `<span class="arrow">${R.desc ? "▼" : "▲"}</span>` : ""}</th>`).join("")}</tr>`;
    const body = () => R.rows.slice(0, shown).map((c, i) => `<tr class="clickable" data-pid="${c.pid}"><td>${i + 1}</td>
        <td class="col-text"><b>${esc(nameOf(c))}</b>${c.proj ? ' <small class="muted">proj.</small>' : ""}</td><td>${teamOf(c)}</td>${multi ? `<td>${lab(c.season)}</td>` : ""}
        ${cols.map((k) => { const v = val(k.m, c.pid, c.season, k.o); const oe = k.m.endsWith("_oe") || k.m === "live_dr";
          return `<td class="${oe && num(v) ? (v > 0 ? "pos" : "neg") : ""}">${show(k.m, v, oe)}</td>`; }).join("")}</tr>`).join("");
    const paint = () => {
      $("#sq-table tbody").innerHTML = body();
      $$("#sq-table tbody tr").forEach((tr) => (tr.onclick = () => openP(tr.dataset.pid)));
      $("#sq-more").hidden = R.rows.length <= shown;
    };
    paint();
    $("#sq-more").onclick = () => { shown += 200; paint(); };
    $$("[data-sc]").forEach((th) => (th.onclick = () => {
      const c = cols[+th.dataset.sc];
      sq.desc = isSort(c) ? !R.desc : true; sq.sort = { m: c.m, o: c.o || 0 }; refresh();
    }));
    $("#sq-count").innerHTML = `<b>${R.rows.length.toLocaleString()}</b> player-season${R.rows.length === 1 ? "" : "s"} in ${R.seasons.length > 1 ? lab(R.seasons[0]) + " to " + lab(R.seasons[R.seasons.length - 1]) : lab(R.seasons[0])}. Click a row to open the player.`;
    $("#sq-csv").onclick = () => {
      const head = ["player", "pid", "team", "season"].concat(cols.map((c) => c.m + offTag(c.o)));
      const lines = [head.join(",")].concat(R.rows.map((c) => [`"${nameOf(c).replace(/"/g, '""')}"`, c.pid, teamOf(c), c.season]
        .concat(cols.map((k) => { const v = val(k.m, c.pid, c.season, k.o); return num(v) ? +v.toFixed(4) : ""; })).join(",")));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
      a.download = `booker_search_${String(sq.season).replace(/[^0-9a-z-]/gi, "")}.csv`; a.click();
    };
    $("#sq-plot").onclick = () => {
      const [a, b] = cols.length >= 2 ? cols : [{ m: "off", o: 0 }, { m: "def", o: 0 }];
      Object.assign(st, { x: { m: a.m, o: a.o || 0 }, y: { m: b.m, o: b.o || 0 }, base: R.seasons.length > 1 ? String(sq.season) : String(R.seasons[0]),
                          team: sq.team, useSearch: true, filters: [], hl: [], ident: sameUnit(a.m, b.m) });
      cmode = "player";
      view = "chart"; render();
    };
  }
  const SHORT = { booker: "BOOKER", off: "OFF", def: "DEF", waa: "WAA", waa_off: "WAA off", waa_def: "WAA def", min: "MIN", min_act: "MIN played",
    age: "Age", grade: "Grade", proj_next: "PROJ next", value: "Value $M", salary: "AAV $M", surplus: "Surplus $M", real_pm: "On-court +/-",
    g: "G", mpg: "MPG", pts: "PTS", reb: "REB", ast: "AST", stl: "STL", blk: "BLK", tpm: "3PM", tov: "TOV", ts_pct: "TS%", fg3_pct: "3P%", pts36: "PTS/36",
    fga: "FGA/G", fg3a: "3PA/G", fta: "FTA/G", oreb: "OREB", dreb: "DREB", pf: "PF", ft_pct: "FT%", fg3a_rate: "3PAr", ft_rate: "FTr" };
  function short(c) {
    const m = M[c.m], f = fam(c.m);
    let s = SHORT[c.m];
    if (!s && m && m.group === "Expected") s = c.m.endsWith("_oe") ? `${SHORT[f] || f} OE` : `x${SHORT[f] || f}`;
    if (!s) s = m ? m.label : c.m;
    return s + (c.o ? ` (${c.o > 0 ? "+" : ""}${c.o})` : "");
  }

  /* ================================================================ chart builder */
  // One scatter engine for two populations: player-seasons (registry M) and team-seasons
  // (registry TM: team results + roster aggregates of player metrics). Savant-style controls
  // (axis pickers, stacked filters, highlight chips, colour/size encodings, league-average
  // guides) drawn in the site's 538 look (headline title, hairline grid, source line).
  const fam = (id) => id.replace(/^x(?=[a-z])/, "").replace(/_oe$/, "").replace(/^min_act$/, "min");
  const sameUnit = (a, b) => !!M[a] && !!M[b] && (fam(a) === fam(b) || (M[a].group === "Expected" && fam(a) === b) || (M[b].group === "Expected" && fam(b) === a));
  const TCOL = () => window.BOOKER_TEAM_COLOR || {};
  const TNAME = (t) => (D.teamNames && D.teamNames[t]) || t;

  /* ---------- team registry: team-season contexts built from the player population */
  const TEAM_OK = (t) => !!t && /^[A-Z]{3}$/.test(t) && t !== "TOT";
  const NATIVE = {};
  const nat = (t, s) => (NATIVE[t + ":" + s] = NATIVE[t + ":" + s] || {});
  const setIf = (o, k, v) => { if (num(v)) o[k] = v; };
  (D.teamPred || []).forEach((r) => { const o = nat(r.team, r.season); setIf(o, "wins", r.actualWins); setIf(o, "net", r.actualNet); setIf(o, "predWins", r.predWins); });
  (D.preseason || []).forEach((r) => { const o = nat(r.team, r.season); setIf(o, "preW", num(r.projWins) ? r.projWins : r.simMean);
    setIf(o, "preNet", r.predNet); setIf(o, "pPO", r.pPlayoff); setIf(o, "pCh", r.pChamp); setIf(o, "wins", r.actualWins); });
  ((D.liveOdds && D.liveOdds.rows) || []).forEach((r) => { const o = nat(r.team, LIVE); setIf(o, "nowW", r.projWins); setIf(o, "nowNet", r.net);
    setIf(o, "wins", r.w); setIf(o, "losses", r.l);
    setIf(o, "nowPO", r.pPlayoff); setIf(o, "nowCh", r.pChamp); });
  {                                       // point differential per game from real regular-season scores
    const acc = {};
    (D.games || []).forEach((g) => { if (g.type !== "R" || !num(g.hPts) || !num(g.aPts)) return;
      [[g.home, g.hPts - g.aPts], [g.away, g.aPts - g.hPts]].forEach(([t, d]) => { const k = t + ":" + g.season; (acc[k] = acc[k] || [0, 0]); acc[k][0] += d; acc[k][1]++; }); });
    Object.entries(acc).forEach(([k, [d, n]]) => { const [t, s] = k.split(":"); const o = nat(t, +s); o.mov = d / n; o.gp = n; });
  }
  const _TS = {};
  function teamSeason(season) {
    if (_TS[season]) return _TS[season];
    const out = {};
    population([season]).forEach((c) => { const t = teamOf(c); if (!TEAM_OK(t)) return;
      (out[t] = out[t] || { team: t, season, roster: [], memo: {} }).roster.push(c); });
    Object.values(out).forEach((T) => (T.n = NATIVE[T.team + ":" + season] || {}));
    return (_TS[season] = out);
  }
  const wMin = (c) => (c.live ? (c.played ? minAct(c) || 0 : 0)            // live: minutes actually played
    : num(c.x.min) && c.x.min > 0 ? c.x.min : num(c.p.min) && c.p.min > 0 ? c.p.min : 0);
  function wavg(T, f) {
    let s = 0, w = 0;
    T.roster.forEach((c) => { const v = f(c), m = wMin(c); if (num(v) && m > 0) { s += v * m; w += m; } });
    return w > 0 ? s / w : null;
  }
  function tsum(T, f) { let s = 0, k = 0; T.roster.forEach((c) => { const v = f(c); if (num(v)) { s += v; k++; } }); return k ? s : null; }
  // team per-game total from player per-game rows: sum(stat x games) / team games, where team
  // games = minutes of the same players / 241 (keeps numerator and denominator consistent)
  function perGame(T, k) {
    let tot = 0, mins = 0;
    T.roster.forEach((c) => { const x = c.x; if (num(x[k]) && num(x.g) && num(x.min) && x.min > 0) { tot += x[k] * x.g; mins += x.min; } });
    return mins > 0 ? tot / (mins / 241) : null;
  }
  function ratio(T, a, b) { const A = perGame(T, a), B = perGame(T, b); return num(A) && num(B) && B > 0 ? A / B : null; }
  const pget = (id) => (c) => { const m = M[id]; if (!m) return null; const v = m.get(c); return num(v) ? (m.kind === "money" ? v / 1e6 : v) : null; };
  const TE = [
    ["t_wins", "Wins (so far this season)", "Results", "num", (T) => T.n.wins],
    ["t_wpct", "Win %", "Results", "pct", (T) => (num(T.n.wins) && num(T.n.losses) && T.n.wins + T.n.losses > 0 ? T.n.wins / (T.n.wins + T.n.losses)
      : num(T.n.wins) && num(T.n.gp) && T.n.gp > 0 ? T.n.wins / T.n.gp : num(T.n.wins) ? T.n.wins / 82 : null)],
    ["t_mov", "Point differential per game", "Results", "num", (T) => T.n.mov],
    ["t_net", "Net rating (actual)", "Results", "num", (T) => T.n.net],
    ["t_prew", "Preseason projected wins", "Results", "num", (T) => T.n.preW],
    ["t_wvp", "Wins vs preseason projection", "Results", "num", (T) => (num(T.n.wins) && num(T.n.preW) ? T.n.wins - T.n.preW : null)],
    ["t_prenet", "Preseason projected net", "Results", "num", (T) => T.n.preNet],
    ["t_ppo", "Preseason playoff odds", "Results", "pct", (T) => T.n.pPO],
    ["t_pch", "Preseason title odds", "Results", "pct", (T) => T.n.pCh],
    ["t_noww", `${lab(LIVE)} projected wins now`, "Results", "num", (T) => T.n.nowW],
    ["t_nownet", `${lab(LIVE)} net rating now`, "Results", "num", (T) => T.n.nowNet],
    ["t_nowpo", `${lab(LIVE)} playoff odds now`, "Results", "pct", (T) => T.n.nowPO],
    ["t_nowch", `${lab(LIVE)} title odds now`, "Results", "pct", (T) => T.n.nowCh],
    ["t_booker", "Roster BOOKER (minutes-weighted)", "Roster", "num", (T) => wavg(T, pget("booker"))],
    ["t_off", "Roster offense (minutes-weighted)", "Roster", "num", (T) => wavg(T, pget("off"))],
    ["t_def", "Roster defense (minutes-weighted)", "Roster", "num", (T) => wavg(T, pget("def"))],
    ["t_waa", "Roster WAA (sum)", "Roster", "num", (T) => tsum(T, pget("waa"))],
    ["t_waa_off", "Roster WAA offense (sum)", "Roster", "num", (T) => tsum(T, pget("waa_off"))],
    ["t_waa_def", "Roster WAA defense (sum)", "Roster", "num", (T) => tsum(T, pget("waa_def"))],
    ["t_grade", "Roster grade (minutes-weighted)", "Roster", "num", (T) => wavg(T, pget("grade"))],
    ["t_age", "Age (minutes-weighted)", "Roster", "num", (T) => wavg(T, pget("age"))],
    ["t_height", "Height, in (minutes-weighted)", "Roster", "num", (T) => wavg(T, pget("height"))],
    ["t_tmq", "Continuity: players with 500+ min", "Roster", "int", (T) => T.roster.filter((c) => wMin(c) >= 500).length],
    ["t_pay", "Payroll ($M, market AAV)", "Contract", "money", (T) => tsum(T, pget("salary"))],
    ["t_value", "True value ($M)", "Contract", "money", (T) => tsum(T, pget("value"))],
    ["t_surplus", "Contract surplus ($M)", "Contract", "money", (T) => tsum(T, pget("surplus"))],
  ];
  [["pts", "Points"], ["reb", "Rebounds"], ["ast", "Assists"], ["stl", "Steals"], ["blk", "Blocks"], ["tov", "Turnovers"],
   ["tpm", "3PM"], ["fg3a", "3PA"], ["fga", "FGA"], ["fta", "FTA"], ["oreb", "Offensive rebounds"], ["dreb", "Defensive rebounds"], ["pf", "Fouls"]]
    .forEach(([k, l]) => { if (XC.includes(k)) TE.push(["tb_" + k, `${l} per game`, "Team box score", "num", (T) => perGame(T, k)]); });
  if (XC.includes("fg3a")) TE.push(["tb_fg3_pct", "3P%", "Team box score", "pct", (T) => ratio(T, "tpm", "fg3a")],
    ["tb_fg3a_rate", "3PA rate (3PA/FGA)", "Team box score", "pct", (T) => ratio(T, "fg3a", "fga")],
    ["tb_ft_rate", "FT rate (FTA/FGA)", "Team box score", "pct", (T) => ratio(T, "fta", "fga")]);
  if (XC.includes("fga") && XC.includes("fta")) TE.push(["tb_ts_pct", "True shooting %", "Team box score", "pct", (T) => {
    const p = perGame(T, "pts"), a = perGame(T, "fga"), f = perGame(T, "fta"); return num(p) && num(a) && num(f) ? p / (2 * (a + 0.44 * f)) : null; }]);
  Object.entries(skillKeys).forEach(([k, [l, f]]) => TE.push(["tsk_" + k, l, "Team skills (minutes-weighted)", f === "pct" ? "pct" : "num",
    (T) => wavg(T, (c) => (c.p.skills && c.p.skills[k] && num(c.p.skills[k].val) ? c.p.skills[k].val : null))]));
  Object.entries(skillKeys).forEach(([k, [l]]) => TE.push(["tpc_" + k, `${l} (percentile)`, "Team skill percentiles", "int",
    (T) => wavg(T, (c) => (c.p.skills && c.p.skills[k] && num(c.p.skills[k].pct) ? c.p.skills[k].pct : null))]));
  const TM = Object.fromEntries(TE.map((m) => [m[0], { id: m[0], label: m[1], group: m[2], kind: m[3], get: m[4] }]));
  function tval(id, team, season, off = 0) {
    const T = teamSeason(season + off)[team]; if (!T || !TM[id]) return null;
    if (!(id in T.memo)) { const v = TM[id].get(T); T.memo[id] = num(v) ? v : null; }
    return T.memo[id];
  }

  /* ---------- mode adapters */
  const MODES = {
    player: { reg: M, list: ME, noun: "players", val: (id, it, o) => val(id, it.pid, it.season, o),
      items: (seasons) => population(seasons), name: (it) => nameOf(it), team: (it) => teamOf(it), season: (it) => it.season,
      open: (it) => openP(it.pid), key: (it) => it.pid },
    team: { reg: TM, list: TE, noun: "teams", val: (id, it, o) => tval(id, it.team, it.season, o),
      items: (seasons) => seasons.flatMap((s) => Object.values(teamSeason(s))), name: (it) => TNAME(it.team), team: (it) => it.team,
      season: (it) => it.season, open: (it) => window.openTeam && window.openTeam(it.team), key: (it) => it.team },
  };
  const kindOf = (reg, id) => (reg[id] ? reg[id].kind : "num");
  function showK(kind, v, signed) {
    if (!num(v)) return "—";
    if (kind === "pct") return (signed ? sgn : fmt)(100 * v, 1) + "%";
    if (kind === "int") return signed ? sgn(v, 0) : fmt(v, 0);
    if (kind === "money") return (v < 0 || signed ? sgn(v, 1) : fmt(v, 1)) + "M";
    return (signed ? sgn : fmt)(v, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
  }
  const tick = (kind) => (v) => (kind === "pct" ? Math.round(100 * v) + "%" : kind === "money" ? "$" + v + "M" : +(+v).toFixed(2));
  function optionsFor(list, sel) {
    const groups = Array.from(new Set(list.map((m) => m[2])));
    return groups.map((g) => `<optgroup label="${esc(g)}">${list.filter((m) => m[2] === g)
      .map((m) => `<option value="${m[0]}" ${m[0] === sel ? "selected" : ""}>${esc(m[1])}</option>`).join("")}</optgroup>`).join("");
  }

  /* ---------- state */
  const LV = String(LIVE), mn = (v) => ({ m: "min", o: 0, op: ">=", v });
  const CHART_PRESETS = [
    ["od", "Offense vs defense", { x: { m: "off", o: 0 }, y: { m: "def", o: 0 }, base: LV, ident: false, filters: [mn(LMIN)] }],
    ["pre", "BOOKER now vs preseason projection", { x: { m: "pre_booker", o: 0 }, y: { m: "booker", o: 0 }, base: LV, ident: true, filters: [mn(LMIN)] }],
    ["3pt", "3PA vs 3P% (min 3 3PA/G)", { x: { m: "fg3a", o: 0 }, y: { m: "fg3_pct", o: 0 }, base: LV, ident: false, filters: [{ m: "fg3a", o: 0, op: ">=", v: 3 }, { m: "g", o: 0, op: ">=", v: LG }] }],
    ["pts", "Points vs expected", { x: { m: "xpts", o: 0 }, y: { m: "pts", o: 0 }, base: LV, ident: true, filters: [mn(LMIN)] }],
    ["yoy", "Last season vs this season", { x: { m: "booker", o: -1 }, y: { m: "booker", o: 0 }, base: LV, ident: true, filters: [mn(LMIN), { m: "min", o: -1, op: ">=", v: 1000 }] }],
    ["pace", "WAA: 82-game pace vs preseason", { x: { m: "pre_waa", o: 0 }, y: { m: "pace_waa", o: 0 }, base: LV, ident: true, filters: [mn(LMIN)] }],
    ["value", "Value vs salary", { x: { m: "salary", o: 0 }, y: { m: "value", o: 0 }, base: LV, ident: true, filters: [mn(LMIN)] }],
    ["age", "Age curve (completed seasons)", { x: { m: "age", o: 0 }, y: { m: "booker", o: 0 }, base: "all", ident: false, filters: [mn(1000)] }],
    ["bkx", `BOOKER vs expected, ${lab(LAST_DONE)}`, { x: { m: "xbooker", o: 0 }, y: { m: "booker", o: 0 }, base: String(LAST_DONE), ident: true, filters: [mn(1000)] }],
  ].filter(([, , p]) => M[p.x.m] && M[p.y.m]);
  const TEAM_PRESETS = [
    ["tod", "Roster offense vs defense", { x: { m: "t_off", o: 0 }, y: { m: "t_def", o: 0 }, base: LV, ident: false }],
    ["tnow", "Preseason vs projected wins now", { x: { m: "t_prew", o: 0 }, y: { m: "t_noww", o: 0 }, base: LV, ident: true }],
    ["tmov", "Point differential vs roster BOOKER", { x: { m: "t_booker", o: 0 }, y: { m: "t_mov", o: 0 }, base: LV, ident: false }],
    ["t3", "3PA rate vs 3P%", { x: { m: "tb_fg3a_rate", o: 0 }, y: { m: "tb_fg3_pct", o: 0 }, base: LV, ident: false }],
    ["tsk", "Rim protection vs perimeter D", { x: { m: "tpc_rim_protect", o: 0 }, y: { m: "tpc_def_perimeter", o: 0 }, base: LV, ident: false }],
    ["tpay", "Payroll vs win %", { x: { m: "t_pay", o: 0 }, y: { m: "t_wpct", o: 0 }, base: LV, ident: false }],
    ["twins", `Projected vs actual wins, ${lab(LAST_DONE)}`, { x: { m: "t_prew", o: 0 }, y: { m: "t_wins", o: 0 }, base: String(LAST_DONE), ident: true }],
  ].filter(([, , p]) => TM[p.x.m] && TM[p.y.m]);
  const stt = { x: { m: "t_off", o: 0 }, y: { m: "t_def", o: 0 }, c: null, size: null, cmode: "team", base: String(LIVE),
                filters: [], hl: [], labels: true, trend: false, ident: false, avg: true };
  let cmode = "player";
  const S = () => (cmode === "team" ? stt : st);
  function normSt() {                     // old hashes / presets: minMin, q, c
    if (!Array.isArray(st.filters)) st.filters = [];
    if (st.minMin != null) { st.filters = st.filters.filter((f) => f.m !== "min"); if (st.minMin > 0) st.filters.unshift({ m: "min", o: 0, op: ">=", v: st.minMin }); delete st.minMin; }
    if (!Array.isArray(st.hl)) st.hl = st.q ? [st.q] : [];
    delete st.q;
    if (st.cmode == null) st.cmode = "team";
    if (st.avg == null) st.avg = true;
    if (st.size === undefined) st.size = null;
  }
  const QUICK = () => { const lv = st.base === String(LIVE);
    return [["min", ">=", lv ? LMIN : 1000, "Min minutes"], ["g", ">=", lv ? LG : 40, "Min games"], ["fg3a", ">=", 3, "Min 3PA/G"],
            ["fga", ">=", 10, "Min FGA/G"], ["mpg", ">=", 20, "Min MPG"], ["age", "<=", 25, "Max age"]].filter(([m]) => M[m]); };

  function renderChart() {
    normSt();
    const A = MODES[cmode], s = S(), list = A.list;
    if (!A.reg[s.x.m]) s.x = { m: list[0][0], o: 0 };
    if (!A.reg[s.y.m]) s.y = { m: list[1][0], o: 0 };
    const sOpts = [["all", "All completed seasons"]].concat(SEASONS.slice().reverse().map((v) => [String(v), lab(v) + (v >= PROJ_FROM ? " (proj.)" : v === LIVE ? " (so far)" : "")]));
    if (!sOpts.some(([v]) => v === s.base)) sOpts.unshift([s.base, s.base]);
    const presets = cmode === "team" ? TEAM_PRESETS : CHART_PRESETS;
    const axis = (k, nm, opt) => `<label class="ex-ax"><span>${nm}</span><span class="ex-pair">
      <select id="ex-${k}">${opt ? `<option value="">${opt}</option>` : ""}${optionsFor(list, s[k] ? s[k].m : "")}</select>
      <select id="ex-${k}o" class="ex-off" title="which season">${OFFS.map(([o]) => `<option value="${o}" ${o === (s[k] ? s[k].o || 0 : 0) ? "selected" : ""}>${o === 0 ? "same yr" : o > 0 ? "+" + o + " yr" : o + " yr"}</option>`).join("")}</select></span></label>`;
    const tog = (k, l) => `<button class="ex-tog${s[k] ? " on" : ""}" data-tog="${k}">${l}</button>`;
    const chip = (txt, attr) => `<span class="ex-chip">${txt}<button ${attr} title="remove">&times;</button></span>`;
    const fchips = s.filters.map((f, i) => chip(`${esc(shortM(A.reg, f.m))}${f.o ? offLab(f.o) : ""} ${f.op} ${esc(fmtFilterV(A.reg, f))}`, `data-fx="${i}"`)).join("");
    const names = Array.from(new Set(A.items(seasonsOf(s.base)).map(A.name))).sort();
    $("#ex-body").innerHTML = `
      <div class="ex-top">
        <div class="conf-toggle ex-mode"><button data-mode="player" class="${cmode === "player" ? "on" : ""}">Players</button><button data-mode="team" class="${cmode === "team" ? "on" : ""}">Teams</button></div>
        <label class="ex-pre">Preset <select id="ex-pre"><option value="">choose…</option>${presets.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select></label>
        <label>Season <select id="ex-season">${sOpts.map(([v, l]) => `<option value="${v}" ${v === s.base ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        ${cmode === "player" ? `<label>Team <select id="ex-team"><option value="">All</option>${Object.keys(TCOL()).sort().map((t) => `<option ${t === st.team ? "selected" : ""}>${t}</option>`).join("")}</select></label>` : ""}
      </div>
      <div class="ex-axes">${axis("x", "X axis")}${axis("y", "Y axis")}
        <label class="ex-ax"><span>Color</span><span class="ex-pair ex-cpair"><select id="ex-cm">
          <option value="team" ${s.cmode === "team" ? "selected" : ""}>Team</option><option value="metric" ${s.cmode === "metric" ? "selected" : ""}>Metric…</option>
          <option value="none" ${s.cmode === "none" ? "selected" : ""}>None</option></select>
          ${s.cmode === "metric" ? `<select id="ex-c">${optionsFor(list, s.c ? s.c.m : "")}</select>` : ""}</span></label>
        <label class="ex-ax"><span>Size</span><select id="ex-size"><option value="">None</option>${optionsFor(list, s.size ? s.size.m : "")}</select></label>
      </div>
      <div class="ex-filters"><span class="ex-flab">Filters</span>${fchips || `<span class="muted">none</span>`}
        <span class="ex-add"><select id="ex-fm">${optionsFor(list, cmode === "team" ? "t_wins" : "fg3a")}</select><select id="ex-fop">${OPS.map((o) => `<option>${o}</option>`).join("")}</select><input id="ex-fv" type="number" step="any" placeholder="value"><button class="btn ex-addb" id="ex-fadd">Add</button></span>
        ${cmode === "player" ? `<span class="ex-quick">${QUICK().map(([m, op, v, l]) => `<button class="link-btn" data-q="${m}|${op}|${v}">+ ${l}</button>`).join("")}
          <label title="Only rows matching the Search tab"><input type="checkbox" id="ex-us" ${st.useSearch ? "checked" : ""}> Search filters (${sq.filters.length})</label></span>` : ""}
      </div>
      <div class="ex-filters"><span class="ex-flab">Highlight</span>${s.hl.map((h, i) => chip(esc(h), `data-hx="${i}"`)).join("")}
        <input id="ex-hl" list="ex-hl-list" placeholder="${cmode === "team" ? "team" : "player"} name…" autocomplete="off"><datalist id="ex-hl-list">${names.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
        <span class="ex-togs">${tog("avg", "Averages")}${tog("trend", "Trend")}${tog("ident", "y = x")}${tog("labels", "Labels")}<button class="ex-tog" id="ex-swap">Swap</button></span>
      </div>
      <figure class="ex-fig">
        <figcaption><h3 class="ex-title" id="ex-title"></h3><div class="ex-sub" id="ex-sub"></div><div class="ex-legend" id="ex-legend"></div></figcaption>
        <div class="ex-canvas"><canvas id="ex-canvas"></canvas></div>
        <div class="ex-src"><span id="ex-stats"></span><span>Source: BOOKER</span></div>
      </figure>
      <p class="note" id="ex-xv"></p>
      <div class="panel-row"><div><h3 class="sub-head" id="ex-h-up"></h3><div class="table-scroll"><table class="grid" id="ex-up"><thead></thead><tbody></tbody></table></div></div>
        <div><h3 class="sub-head" id="ex-h-dn"></h3><div class="table-scroll"><table class="grid" id="ex-dn"><thead></thead><tbody></tbody></table></div></div></div>`;
    const re = () => { renderChart(); saveHash(); };
    $$("[data-mode]").forEach((b) => (b.onclick = () => { cmode = b.dataset.mode; re(); }));
    $("#ex-pre").onchange = (e) => {
      const P = presets.find((p) => p[0] === e.target.value); if (!P) return;
      Object.assign(s, JSON.parse(JSON.stringify(P[2])), { hl: [], size: null });
      if (cmode === "player") st.useSearch = false;
      re();
    };
    $("#ex-season").onchange = (e) => { s.base = e.target.value; re(); };
    if ($("#ex-team")) $("#ex-team").onchange = (e) => { st.team = e.target.value; re(); };
    ["x", "y"].forEach((k) => {
      $(`#ex-${k}`).onchange = (e) => { s[k] = { m: e.target.value, o: s[k].o || 0 }; s.ident = cmode === "player" && sameUnit(s.x.m, s.y.m); re(); };
      $(`#ex-${k}o`).onchange = (e) => { s[k].o = +e.target.value; re(); };
    });
    $("#ex-cm").onchange = (e) => { s.cmode = e.target.value; if (s.cmode === "metric" && !s.c) s.c = { m: cmode === "team" ? "t_wins" : "age", o: 0 }; re(); };
    if ($("#ex-c")) $("#ex-c").onchange = (e) => { s.c = { m: e.target.value, o: 0 }; re(); };
    $("#ex-size").onchange = (e) => { s.size = e.target.value ? { m: e.target.value, o: 0 } : null; re(); };
    $$("[data-fx]").forEach((b) => (b.onclick = () => { s.filters.splice(+b.dataset.fx, 1); re(); }));
    $$("[data-hx]").forEach((b) => (b.onclick = () => { s.hl.splice(+b.dataset.hx, 1); re(); }));
    $("#ex-fadd").onclick = () => { const v = parseFloat($("#ex-fv").value); if (!isFinite(v)) { $("#ex-fv").focus(); return; }
      s.filters.push({ m: $("#ex-fm").value, o: 0, op: $("#ex-fop").value, v }); re(); };
    $("#ex-fv").onkeydown = (e) => { if (e.key === "Enter") $("#ex-fadd").click(); };
    $$("[data-q]").forEach((b) => (b.onclick = () => { const [m, op, v] = b.dataset.q.split("|");
      s.filters = s.filters.filter((f) => !(f.m === m && f.op === op)); s.filters.push({ m, o: 0, op, v: +v }); re(); }));
    if ($("#ex-us")) $("#ex-us").onchange = (e) => { st.useSearch = e.target.checked; re(); };
    const addHl = () => { const v = $("#ex-hl").value.trim(); if (v && !s.hl.includes(v)) { s.hl.push(v); re(); } };
    $("#ex-hl").onchange = addHl;
    $("#ex-hl").onkeydown = (e) => { if (e.key === "Enter") addHl(); };
    $$("[data-tog]").forEach((b) => (b.onclick = () => { s[b.dataset.tog] = !s[b.dataset.tog]; re(); }));
    $("#ex-swap").onclick = () => { [s.x, s.y] = [s.y, s.x]; re(); };
    draw();
  }
  const shortM = (reg, id) => { const m = reg[id]; if (!m) return id; return (reg === M && SHORT[id]) || m.label.replace(/ \(minutes-weighted\)| per game/g, (x) => (x === " per game" ? "/G" : "")); };
  const fmtFilterV = (reg, f) => { const k = kindOf(reg, f.m); return k === "pct" && Math.abs(f.v) <= 1 ? Math.round(f.v * 1000) / 10 + "%" : k === "pct" ? f.v + "%" : String(f.v); };
  function passIn(A, f, it) {
    const v = A.val(f.m, it, f.o || 0); if (!num(v)) return false;
    const t = kindOf(A.reg, f.m) === "pct" && Math.abs(f.v) > 1 ? f.v / 100 : f.v;
    return f.op === ">=" ? v >= t : f.op === "<=" ? v <= t : f.op === ">" ? v > t : f.op === "<" ? v < t : f.op === "=" ? Math.abs(v - t) < 1e-9 : Math.abs(v - t) >= 1e-9;
  }
  // Savant-style diverging ramp on the colour metric's percentile: blue (low) - grey - red (high)
  function ramp(p, a) {
    const lo = [50, 110, 180], mid = [205, 205, 205], hi = [200, 40, 40];
    const t = Math.max(0, Math.min(1, p)), q = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5, A = t < 0.5 ? lo : mid, B = t < 0.5 ? mid : hi;
    return `rgba(${A.map((x, i) => Math.round(x + (B[i] - x) * q)).join(",")},${a})`;
  }
  const hexA = (h, a) => { h = (h || "#888888").slice(1); return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`; };
  const _logo = {};
  function logoImg(t, px) {
    const k = t + px; if (_logo[k]) return _logo[k];
    const im = new Image(px, px); im.onload = () => chart && chart.draw(); im.src = `assets/logos/${t}.svg`; return (_logo[k] = im);
  }
  function draw() {
    const A = MODES[cmode], s = S(), reg = A.reg;
    const seasons = seasonsOf(s.base), multi = seasons.length > 1;
    const hl = s.hl.map((h) => h.toLowerCase());
    const rows = A.items(seasons)
      .filter((it) => s.filters.every((f) => passIn(A, f, it)) && (cmode !== "player" || ((!st.team || teamOf(it) === st.team) && (!st.useSearch || sq.filters.every((f) => pass(f, it))))))
      .map((it) => ({ it, x: A.val(s.x.m, it, s.x.o), y: A.val(s.y.m, it, s.y.o),
                      k: s.cmode === "metric" && s.c ? A.val(s.c.m, it, s.c.o || 0) : null, z: s.size ? A.val(s.size.m, it, 0) : null }))
      .filter((r) => num(r.x) && num(r.y));
    const n = rows.length;
    const kx = kindOf(reg, s.x.m), ky = kindOf(reg, s.y.m);
    const XL = (reg[s.x.m] ? reg[s.x.m].label : s.x.m) + offLab(s.x.o), YL = (reg[s.y.m] ? reg[s.y.m].label : s.y.m) + offLab(s.y.o);
    const nm = (r) => A.name(r.it) + (multi ? ` '${String(A.season(r.it)).slice(2)}` : "");
    const isHl = (r) => hl.length && hl.some((h) => A.name(r.it).toLowerCase().includes(h));
    // stats
    const mx = rows.reduce((a, r) => a + r.x, 0) / Math.max(n, 1), my = rows.reduce((a, r) => a + r.y, 0) / Math.max(n, 1);
    const sxy = rows.reduce((a, r) => a + (r.x - mx) * (r.y - my), 0), sxx = rows.reduce((a, r) => a + (r.x - mx) ** 2, 0), syy = rows.reduce((a, r) => a + (r.y - my) ** 2, 0);
    const slope = sxx > 0 ? sxy / sxx : 0, rr = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
    const res = rows.map((r) => (s.ident ? r.y - r.x : r.y - (my + slope * (r.x - mx))));
    // colour + size
    const ks = rows.map((r) => r.k).filter(num).sort((a, b) => a - b);
    const pctOf = (v) => { if (!num(v) || !ks.length) return 0.5; let lo = 0, hi = ks.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ks[m] < v) lo = m + 1; else hi = m; } return lo / Math.max(1, ks.length - 1); };
    const zs = rows.map((r) => r.z).filter(num), zl = Math.min(...zs), zh = Math.max(...zs);
    const base = cmode === "team" ? 0 : n > 1500 ? 2.5 : n > 600 ? 3.5 : 4.5;
    const rad = (r) => (s.size && num(r.z) && zh > zl ? 3 + 9 * Math.sqrt((r.z - zl) / (zh - zl)) : base);
    const fade = (r) => (hl.length && !isHl(r) ? 0.15 : 0.8);
    const fill = (r) => s.cmode === "metric" ? ramp(pctOf(r.k), fade(r)) : s.cmode === "team" ? hexA(TCOL()[A.team(r.it)], fade(r)) : `rgba(120,120,120,${fade(r)})`;
    const useLogos = cmode === "team" && s.cmode === "team";
    const order = rows.map((_, i) => i).sort((a, b) => (isHl(rows[a]) ? 1 : 0) - (isHl(rows[b]) ? 1 : 0));    // highlighted drawn last
    const R = order.map((i) => rows[i]), RES = order.map((i) => res[i]);
    const ds = [{ type: "scatter", data: R.map((r) => ({ x: r.x, y: r.y })),
      pointStyle: useLogos ? R.map((r) => logoImg(A.team(r.it), isHl(r) || !hl.length ? 28 : 18)) : "circle",
      pointRadius: R.map((r) => (useLogos ? 14 : isHl(r) ? Math.max(6, rad(r)) : rad(r))),
      pointHoverRadius: R.map((r) => (useLogos ? 16 : rad(r) + 2)),
      pointBackgroundColor: R.map(fill), pointBorderColor: R.map((r) => (isHl(r) ? "#222" : "rgba(255,255,255,.9)")), pointBorderWidth: R.map((r) => (isHl(r) ? 1.5 : 0.6)) }];
    const lo = Math.min(...rows.map((r) => r.x)), hi = Math.max(...rows.map((r) => r.x));
    if (s.trend && n > 2) ds.push({ type: "line", data: [{ x: lo, y: my + slope * (lo - mx) }, { x: hi, y: my + slope * (hi - mx) }], borderColor: "rgba(237,113,58,.9)", pointRadius: 0, borderWidth: 2 });
    if (s.ident && n) { const a = Math.min(lo, ...rows.map((r) => r.y)), b = Math.max(hi, ...rows.map((r) => r.y));
      ds.push({ type: "line", data: [{ x: a, y: a }, { x: b, y: b }], borderColor: "rgba(34,34,34,.55)", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.2 }); }
    // labels: highlighted + biggest misses + extremes, greedy collision-avoided
    const lbl = new Set();
    R.forEach((r, i) => { if (isHl(r)) lbl.add(i); });
    if (s.labels && !hl.length) {
      const k = cmode === "team" && !multi ? 0 : multi ? 10 : 8;
      R.map((_, i) => i).sort((a, b) => Math.abs(RES[b]) - Math.abs(RES[a])).slice(0, k).forEach((i) => lbl.add(i));
      ["x", "y"].forEach((key) => { const o = R.map((_, i) => i).sort((a, b) => R[b][key] - R[a][key]); [o[0], o[o.length - 1]].forEach((i) => i != null && lbl.add(i)); });
      if (cmode === "team" && !multi && !useLogos) R.forEach((_, i) => lbl.add(i));
      if (useLogos) lbl.clear();                     // the logos are the labels
    }
    const guides = { id: "exguides", beforeDatasetsDraw(c) {
      if (!s.avg || !n) return;
      const g = c.ctx, a = c.chartArea, X = c.scales.x.getPixelForValue(mx), Y = c.scales.y.getPixelForValue(my);
      g.save(); g.strokeStyle = "rgba(0,0,0,.35)"; g.setLineDash([3, 3]); g.lineWidth = 1;
      if (X >= a.left && X <= a.right) { g.beginPath(); g.moveTo(X, a.top); g.lineTo(X, a.bottom); g.stroke(); }
      if (Y >= a.top && Y <= a.bottom) { g.beginPath(); g.moveTo(a.left, Y); g.lineTo(a.right, Y); g.stroke(); }
      g.setLineDash([]); g.fillStyle = "#888"; g.font = "10px " + Chart.defaults.font.family;
      g.fillText("avg " + showK(kx, mx), X + 4, a.bottom - 5); g.textAlign = "right"; g.fillText("avg " + showK(ky, my), a.right - 3, Y - 4); g.restore();
    } };
    const labels = { id: "exlabels", afterDatasetsDraw(c) {
      const g = c.ctx, meta = c.getDatasetMeta(0), placed = [];
      g.save(); g.font = "600 11px " + Chart.defaults.font.family; g.textBaseline = "middle";
      const hit = (b) => placed.some((p) => b.x < p.x + p.w && b.x + b.w > p.x && b.y < p.y + p.h && b.y + b.h > p.y);
      [...lbl].sort((a, b) => (isHl(R[b]) ? 1 : 0) - (isHl(R[a]) ? 1 : 0)).forEach((i) => {
        const pt = meta.data[i]; if (!pt) return;
        const t = nm(R[i]), w = g.measureText(t).width + 4, h = 13, off = (useLogos ? 16 : rad(R[i])) + 3;
        const cand = [[pt.x + off, pt.y - h / 2], [pt.x - off - w, pt.y - h / 2], [pt.x - w / 2, pt.y - off - h], [pt.x - w / 2, pt.y + off]];
        const spot = cand.map(([x, y]) => ({ x, y, w, h })).find((b) => !hit(b) && b.x > c.chartArea.left - 2 && b.x + b.w < c.chartArea.right + 30);
        if (!spot && !isHl(R[i])) return;
        const b = spot || { x: cand[0][0], y: cand[0][1], w, h }; placed.push(b);
        g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(b.x, b.y, b.w, b.h);
        g.fillStyle = isHl(R[i]) ? "#000" : "#333"; g.fillText(t, b.x + 2, b.y + h / 2);
      });
      g.restore();
    } };
    if (chart) chart.destroy();
    const CL = s.cmode === "metric" && s.c && reg[s.c.m] ? reg[s.c.m].label : "";
    chart = new Chart($("#ex-canvas"), {
      data: { datasets: ds }, plugins: [guides, labels],
      options: { maintainAspectRatio: false, animation: false, layout: { padding: { right: 24, top: 6 } },
        plugins: { legend: { display: false },
          tooltip: { filter: (t) => t.datasetIndex === 0, backgroundColor: "#fff", titleColor: "#222", bodyColor: "#444", borderColor: "#bbb", borderWidth: 1,
            titleFont: { weight: "700" }, padding: 10, displayColors: false, callbacks: {
              title: (t) => { const r = R[t[0].dataIndex]; return `${A.name(r.it)}${cmode === "player" ? ` · ${A.team(r.it)}` : ""} · ${lab(A.season(r.it))}`; },
              label: (t) => { const r = R[t.dataIndex]; const out = [`${XL}: ${showK(kx, r.x)}`, `${YL}: ${showK(ky, r.y)}`];
                if (CL) out.push(`${CL}: ${showK(kindOf(reg, s.c.m), r.k)}`); if (s.size) out.push(`${reg[s.size.m].label}: ${showK(kindOf(reg, s.size.m), r.z)}`); return out; } } } },
        scales: { x: { title: { display: true, text: XL, font: { weight: "600" } }, ticks: { callback: tick(kx) }, grid: { color: "#ececec" } },
                  y: { title: { display: true, text: YL, font: { weight: "600" } }, ticks: { callback: tick(ky) }, grid: { color: "#ececec" } } },
        onClick: (e, els) => { const el = els.find((x) => x.datasetIndex === 0); if (el) A.open(R[el.index].it); } } });
    // headline, dek, legend, stats
    $("#ex-title").textContent = `${YL} vs. ${XL}`;
    const fl = s.filters.map((f) => `${shortM(reg, f.m)}${f.o ? offLab(f.o) : ""} ${f.op} ${fmtFilterV(reg, f)}`);
    $("#ex-sub").textContent = [multi ? `${lab(seasons[0])} to ${lab(seasons[seasons.length - 1])}` : lab(seasons[0]), `${n.toLocaleString()} ${A.noun}`].concat(fl).join(" · ");
    $("#ex-legend").innerHTML = s.cmode === "metric" && ks.length ? `<span>${esc(CL)}</span><span class="ex-ramp"><i>${showK(kindOf(reg, s.c.m), ks[0])}</i><b></b><i>${showK(kindOf(reg, s.c.m), ks[ks.length - 1])}</i></span>` : "";
    $("#ex-stats").textContent = n ? `r = ${fmt(rr, 2)}${s.ident ? ` · mean |y − x| ${showK(ky, rows.reduce((a, r) => a + Math.abs(r.y - r.x), 0) / n)}` : ""}` : "No rows match.";
    $("#ex-xv").innerHTML = cmode === "player" ? xvNote() : "";
    const tbl = (sel, idx) => {
      $(`${sel} thead`).innerHTML = `<tr><th class="col-text">${cmode === "team" ? "Team" : "Player"}</th>${multi ? "<th>Season</th>" : ""}<th>X</th><th>Y</th><th>${s.ident ? "Y − X" : "vs trend"}</th></tr>`;
      $(`${sel} tbody`).innerHTML = idx.map((i) => { const r = R[i];
        return `<tr class="clickable" data-i="${i}"><td class="col-text"><b>${esc(A.name(r.it))}</b>${cmode === "player" ? ` <small class="muted">${A.team(r.it)}</small>` : ""}</td>${multi ? `<td>${lab(A.season(r.it))}</td>` : ""}
          <td>${showK(kx, r.x)}</td><td>${showK(ky, r.y)}</td><td class="${RES[i] > 0 ? "pos" : "neg"}">${showK(ky, RES[i], true)}</td></tr>`; }).join("");
      $$(`${sel} tbody tr`).forEach((tr) => (tr.onclick = () => A.open(R[+tr.dataset.i].it)));
    };
    const byRes = R.map((_, i) => i).sort((a, b) => RES[b] - RES[a]), k = cmode === "team" ? 5 : 10;
    $("#ex-h-up").textContent = s.ident ? "Above the line" : "Above the trend";
    $("#ex-h-dn").textContent = s.ident ? "Below the line" : "Below the trend";
    tbl("#ex-up", byRes.slice(0, k)); tbl("#ex-dn", byRes.slice(-k).reverse());
  }

  // walk-forward backtest of the expected metric on the chart (vs "same as last season")
  function xvNote() {
    const P = D.xva && D.xva.validation && D.xva.validation.pooled; if (!P) return "";
    const ex = [st.x, st.y].find((a) => a && M[a.m] && M[a.m].group === "Expected" && a.m[0] === "x");
    const v = ex && P[fam(ex.m)]; if (!v) return "";
    const k = fam(ex.m), pct = M[k] && M[k].kind === "pct", f = (x) => (pct ? fmt(100 * x, 1) + " pp" : fmt(x, Math.abs(x) >= 100 ? 0 : 2));
    return `<br>Backtest of ${esc(M[ex.m].label)}, 2018-19 to 2025-26 (players with 500+ minutes, ${v.n.toLocaleString()} player-seasons):
      mean absolute error <b>${f(v.mae)}</b> vs ${f(v.naive_mae)} for simply repeating last season
      (${v.mae < v.naive_mae ? `${fmt(100 * (1 - v.mae / v.naive_mae), 0)}% better` : `${fmt(100 * (v.mae / v.naive_mae - 1), 0)}% worse`}).
      ${k === "booker" || k === "waa" ? "The expectation is the PROJ forecast, which is built to predict isolated impact and pulls players toward average; the displayed score is half skill-grade and stickier, so last season's number tracks it more closely." : ""}`;
  }

  /* ================================================================ movers */
  const mst = { minMin: 1000, ageLo: 18, ageHi: 40, tier: false, n: 25 };
  function renderMovers() {
    const MV = D.movers;
    if (!MV) { $("#ex-body").innerHTML = `<p class="note">Movers data not available in this build.</p>`; return; }
    const V = MV.validation || {};
    const rows = MV.rows.filter((r) => r.min >= mst.minMin && (r.age == null || (r.age >= mst.ageLo && r.age <= mst.ageHi)));
    const tierOf = (c) => (c < -1 ? 0 : c < 1 ? 1 : c < 3 ? 2 : 3);
    if (mst.tier) {      // rank WITHIN starting tier: projected change minus the tier's mean projected change
      const mean = [0, 1, 2, 3].map((k) => { const g = rows.filter((r) => tierOf(r.cur) === k); return g.reduce((s, r) => s + r.raw, 0) / Math.max(g.length, 1); });
      rows.forEach((r) => (r.key = r.raw - mean[tierOf(r.cur)]));
    } else rows.forEach((r) => (r.key = r.raw));
    const up = rows.slice().sort((a, b) => b.key - a.key).slice(0, mst.n), dn = rows.slice().sort((a, b) => a.key - b.key).slice(0, mst.n);
    const live = (pid) => { const p = PL[pid + ":" + LIVE]; return p && p.live ? p.live : null; };
    const tbl = (list) => `<div class="table-scroll"><table class="grid"><thead><tr><th class="col-text">Player</th><th>Age</th><th>Min</th><th>Rating ${lab(list[0] ? list[0].season : LAST_DONE)}</th>
      <th>PROJ next</th><th>Raw change</th><th>Expected change</th><th>P(improve)</th><th>2nd-half form</th><th>On/off gap</th><th>3P luck</th><th>Live: change since opener</th></tr></thead><tbody>` +
      list.map((r) => { const L = live(r.pid); const dl = L && num(L.ratingNow) && num(L.ratingOpen) ? L.ratingNow - L.ratingOpen : null;
        return `<tr class="clickable ex-row" data-pid="${r.pid}"><td class="col-text"><b>${esc(r.n)}</b> <small class="muted">${r.t}</small></td><td>${fmt(r.age, 0)}</td><td>${r.min}</td>
        <td>${sgn(r.cur)}</td><td>${sgn(r.proj)}</td><td>${sgn(r.raw)}</td><td class="${r.exp > 0 ? "pos" : "neg"}"><b>${sgn(r.exp)}</b></td><td>${fmt(100 * r.p, 0)}%</td>
        <td class="${r.form > 1 ? "pos" : r.form < -1 ? "neg" : ""}">${sgn(r.form, 1)}</td><td class="${r.onoff > 3 ? "pos" : r.onoff < -3 ? "neg" : ""}">${sgn(r.onoff, 1)}</td>
        <td class="${r.luck3 != null && r.luck3 > 0.03 ? "neg" : r.luck3 != null && r.luck3 < -0.03 ? "pos" : ""}">${r.luck3 == null ? "—" : sgn(100 * r.luck3, 1) + " pp"}</td>
        <td>${dl == null ? "—" : `${sgn(dl)} <small class="muted">${L.gp} GP</small>`}</td></tr>`; }).join("") + `</tbody></table></div>`;
    const dec = (V.deciles || []).map((d) => `<tr><td>${d.dec}</td><td>${sgn(d.pred)}</td><td><b>${sgn(d.real)}</b></td><td>${fmt(100 * d.improved, 0)}%</td></tr>`).join("");
    $("#ex-body").innerHTML = `
      <p class="note">Ranked by projected change next season. Use <b>Expected change</b>: raw projections overshoot 2&ndash;3&times;.</p>
      <div class="controls">
        <label>Min minutes <select id="mv-min">${[500, 1000, 1500, 2000].map((m) => `<option ${m === mst.minMin ? "selected" : ""}>${m}</option>`).join("")}</select></label>
        <label>Age <input id="mv-lo" type="number" value="${mst.ageLo}" style="width:50px"> to <input id="mv-hi" type="number" value="${mst.ageHi}" style="width:50px"></label>
        <label><input type="checkbox" id="mv-tier" ${mst.tier ? "checked" : ""}> rank within starting tier</label>
        <label>Show <select id="mv-n">${[10, 25, 50].map((m) => `<option ${m === mst.n ? "selected" : ""}>${m}</option>`).join("")}</select></label>
      </div>
      <h3 class="sub-head">Progression candidates</h3>${tbl(up)}
      <h3 class="sub-head">Regression candidates</h3>${tbl(dn)}
      <h3 class="sub-head">Backtest <span class="muted">(${V.n || 0} player-seasons, walk-forward)</span></h3>
      <div class="cards">
        <div class="card"><div class="k">Rank corr., projected vs real</div><div class="v">${fmt(V.rho_rating, 2)}</div></div>
        <div class="card"><div class="k">Top 25 improved</div><div class="v">${fmt(100 * V.top_improved, 0)}%</div><div class="d">base rate ${fmt(100 * V.base_improved, 0)}%</div></div>
        <div class="card"><div class="k">Bottom 25 declined</div><div class="v">${fmt(100 * V.bottom_declined, 0)}%</div></div>
      </div>
      <div class="table-scroll"><table class="grid"><thead><tr><th>Decile of projected change</th><th>Projected</th><th>Realized</th><th>Improved</th></tr></thead><tbody>${dec}</tbody></table></div>`;
    $("#mv-min").onchange = (e) => { mst.minMin = +e.target.value; renderMovers(); };
    $("#mv-lo").onchange = (e) => { mst.ageLo = +e.target.value; renderMovers(); };
    $("#mv-hi").onchange = (e) => { mst.ageHi = +e.target.value; renderMovers(); };
    $("#mv-tier").onchange = (e) => { mst.tier = e.target.checked; renderMovers(); };
    $("#mv-n").onchange = (e) => { mst.n = +e.target.value; renderMovers(); };
    $$(".ex-row").forEach((tr) => (tr.onclick = () => openP(tr.dataset.pid)));
  }

  /* ================================================================ props */
  function lgamma(x) {       // Lanczos
    const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
      12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
    x -= 1; let a = c[0]; const t = x + g + 0.5; for (let i = 1; i < 9; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }
  function nbCdf(y, mu, k) { let s = 0; for (let j = 0; j <= y; j++) s += Math.exp(lgamma(j + k) - lgamma(k) - lgamma(j + 1) + k * Math.log(k / (k + mu)) + j * Math.log(mu / (k + mu))); return Math.min(1, s); }
  function ncdf(x) { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const d = 0.3989423 * Math.exp(-x * x / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; }
  function pOver(line, mu, dist) {
    if (dist[0] === "normal") { const sd = dist[1] * Math.pow(Math.max(mu, 0.3), dist[2]); return 1 - ncdf((line - mu) / sd); }
    return 1 - nbCdf(Math.floor(line), Math.max(mu, 1e-6), dist[1]);
  }
  function quant(q, mu, dist) { for (let y = 0; y < 200; y++) if (1 - pOver(y + 0.5, mu, dist) >= q) return y; return 200; }
  const SL = { pts: "Points", reb: "Rebounds", ast: "Assists", tpm: "3PM", stl: "Steals", blk: "Blocks", tov: "Turnovers", pra: "Pts+Reb+Ast" };
  const pst = { date: null, gid: "", stat: "pts", lines: {} };
  function renderProps() {
    const PR = D.props;
    if (!PR) { $("#ex-body").innerHTML = `<p class="note">Prop projections are not available in this build.</p>`; return; }
    const C = Object.fromEntries(PR.cols.map((c, i) => [c, i]));
    const dates = Array.from(new Set(PR.rows.map((r) => r[C.date]))).sort();
    if (!pst.date || !dates.includes(pst.date)) pst.date = dates[0];
    const day = PR.rows.filter((r) => r[C.date] === pst.date);
    const games = Array.from(new Map(day.map((r) => [r[C.gid], r])).values());
    const V = PR.validation, vs = V.stats[pst.stat] || {}, dist = PR.dist[pst.stat];
    const rows = day.filter((r) => !pst.gid || String(r[C.gid]) === pst.gid).sort((a, b) => b[C[pst.stat]] - a[C[pst.stat]]);
    $("#ex-body").innerHTML = `
      <div class="controls">
        <label>Date <select id="pp-date">${dates.map((d) => `<option ${d === pst.date ? "selected" : ""}>${d}</option>`).join("")}</select></label>
        <label>Game <select id="pp-gid"><option value="">All games</option>${games.map((g) => `<option value="${g[C.gid]}" ${String(g[C.gid]) === pst.gid ? "selected" : ""}>${g[C.team]} vs ${g[C.opp]}</option>`).join("")}</select></label>
        <label>Stat <select id="pp-stat">${Object.entries(SL).map(([k, l]) => `<option value="${k}" ${k === pst.stat ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      </div>
      <div class="table-scroll"><table class="grid"><thead><tr><th class="col-text">Player</th><th>Matchup</th><th>MIN</th><th>${SL[pst.stat]}</th><th>10-90% range</th>
        <th>Line</th><th>P(over)</th><th>P(under)</th><th class="col-text">Pts / Reb / Ast</th></tr></thead><tbody>
      ${rows.map((r) => { const mu = r[C[pst.stat]], key = r[C.gid] + ":" + r[C.pid] + ":" + pst.stat;
        const line = pst.lines[key] != null ? pst.lines[key] : Math.floor(mu) + 0.5; const po = pOver(line, mu, dist);
        return `<tr><td class="col-text"><b class="ex-pl" data-pid="${r[C.pid]}" style="cursor:pointer">${esc(r[C.name])}</b>${r[C.status] ? ` <span class="neg">${esc(r[C.status]).toUpperCase().slice(0, 1)}</span>` : ""}</td>
          <td>${r[C.team]} v ${r[C.opp]}</td><td>${fmt(r[C.min], 1)}</td><td><b>${fmt(mu, 1)}</b></td><td>${quant(0.1, mu, dist)}-${quant(0.9, mu, dist)}</td>
          <td><input class="pp-line" data-k="${key}" type="number" step="0.5" value="${line}" style="width:62px"></td>
          <td class="${po > 0.55 ? "pos" : ""}">${fmt(100 * po, 1)}%</td><td class="${po < 0.45 ? "pos" : ""}">${fmt(100 * (1 - po), 1)}%</td>
          <td class="col-text"><small class="muted">${r[C.pts].toFixed(1)} / ${r[C.reb].toFixed(1)} / ${r[C.ast].toFixed(1)}</small></td></tr>`; }).join("")}
      </tbody></table></div>
      <h3 class="sub-head">Backtest (${lab(V.season)}, ${V.n_test} held-out second-half player-games)</h3>
      <div class="cards">
        <div class="card"><div class="k">MAE, model</div><div class="v">${fmt(vs.mae_model, 2)}</div></div>
        <div class="card"><div class="k">MAE, last season avg</div><div class="v">${fmt(vs.mae_last_season, 2)}</div></div>
        <div class="card"><div class="k">MAE, season to date</div><div class="v">${fmt(vs.mae_season_to_date, 2)}</div></div>
        <div class="card"><div class="k">80% range coverage</div><div class="v">${fmt(100 * vs.cov80, 0)}%</div></div>
      </div>
      <div class="table-scroll"><table class="grid"><thead><tr><th>Predicted P(over)</th><th>Actual</th><th>n</th></tr></thead><tbody>
        ${(vs.calibration || []).map((c) => `<tr><td>${fmt(100 * c[0], 0)}%</td><td>${fmt(100 * c[1], 0)}%</td><td>${c[2]}</td></tr>`).join("")}</tbody></table></div>`;
    $("#pp-date").onchange = (e) => { pst.date = e.target.value; pst.gid = ""; renderProps(); };
    $("#pp-gid").onchange = (e) => { pst.gid = e.target.value; renderProps(); };
    $("#pp-stat").onchange = (e) => { pst.stat = e.target.value; renderProps(); };
    $$(".pp-line").forEach((el) => (el.onchange = () => { pst.lines[el.dataset.k] = +el.value; renderProps(); }));
    $$(".ex-pl").forEach((b) => (b.onclick = () => openP(b.dataset.pid)));
  }

  window.renderExplore = render;
  // deep link: #explore=... opens the Explore tab with that search / chart
  if (loadHash()) window.addEventListener("load", () => { const t = document.querySelector('.tab[data-view="explore"]'); if (t) t.click(); });
})();
