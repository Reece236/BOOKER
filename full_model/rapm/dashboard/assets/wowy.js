/* BOOKER WOWY: luck-adjusted with-or-without-you on/off, a graphic builder, and teammate splits.
 * Data: data/wowy/wowy_{season}.js (window.BOOKER_WOWY[season]), built by forecast/wowy.py and
 * loaded on demand. Each player-team row holds on-court and off-court sums of
 *   poss, pf, pa (points for/against), lf, la (shooting luck for/against = pts above expected
 *   on 3PA and FTA), a3f m3f x3f (team 3PA/3PM/expected 3PM), a3a m3a x3a (opponents').
 * Luck-adjusted points = actual points - luck. Ratings are per 100 possessions.
 */
(function () {
  "use strict";
  const D = window.BOOKER || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const num = (v) => typeof v === "number" && isFinite(v);
  const sgn = (v, d = 1) => (num(v) ? (v > 0 ? "+" : "") + v.toFixed(d) : "—");
  const fx = (v, d = 1) => (num(v) ? v.toFixed(d) : "—");
  const lab = (s) => `${s - 1}-${String(s).slice(2)}`;
  const LIVE = 2027;
  const META = () => window.BOOKER_WOWY_META || {};
  const SEASONS = () => (META().seasons || [LIVE]).slice().sort((a, b) => b - a);
  const TCOL = () => window.BOOKER_TEAM_COLOR || {};
  const W = (window.BOOKER_WOWY = window.BOOKER_WOWY || {});

  /* ------------------------------------------------------------ loading */
  const pending = {};
  function load(s) {
    if (W[s]) return Promise.resolve(W[s]);
    if (pending[s]) return pending[s];
    return (pending[s] = new Promise((res) => {
      const el = document.createElement("script");
      el.src = `data/wowy/wowy_${s}.js?v=${encodeURIComponent(D.generatedAt || "")}`;
      el.onload = () => res(W[s] || null); el.onerror = () => res(null);
      document.head.appendChild(el);
    }));
  }

  /* ------------------------------------------------------------ records */
  const BK = {};                                   // "pid:season" -> site player row (BOOKER)
  (D.players || []).forEach((p) => { if (!p.predictive || p.season === LIVE) BK[p.pid + ":" + p.season] = p; });
  const bookerOf = (pid, s) => {
    const p = BK[pid + ":" + s]; if (!p) return {};
    if (s === LIVE) return p.live ? { b: p._lnow, o: p._loff, d: p._ldef, w: p._lwaa } : {};
    return { b: p.bookerScore, o: p.bookerOff, d: p.bookerDef, w: p.waa };
  };
  const RECS = {}, BEST = {};
  function recs(s) {
    if (RECS[s]) return RECS[s];
    const o = W[s]; if (!o) return [];
    const V = o.vals, n = V.length, ix = {}; V.forEach((k, i) => (ix[k] = i));
    const out = [];
    Object.entries(o.teams).forEach(([team, T]) => {
      T.players.forEach((r) => {
        const on = r.slice(1, 1 + n), off = r.slice(1 + n), g = (a, k) => a[ix[k]];
        const rt = (a, adj) => { const p = g(a, "poss"); if (p <= 0) return [null, null];
          return [100 * (g(a, "pf") - (adj ? g(a, "lf") : 0)) / p, 100 * (g(a, "pa") - (adj ? g(a, "la") : 0)) / p]; };
        const pct = (a, m, x) => (g(a, x) > 0 ? g(a, m) / g(a, x) : null);
        const R = { pid: r[0], name: o.names[r[0]] || String(r[0]), team, season: s,
          possOn: g(on, "poss"), possOff: g(off, "poss") };
        R.onPct = R.possOn / Math.max(1, R.possOn + R.possOff);
        [["r", false], ["a", true]].forEach(([k, adj]) => {
          const [oo, dd] = rt(on, adj), [of, df] = rt(off, adj);
          R[k + "OOn"] = oo; R[k + "DOn"] = dd; R[k + "NOn"] = num(oo) ? oo - dd : null;
          R[k + "OOff"] = of; R[k + "DOff"] = df; R[k + "NOff"] = num(of) ? of - df : null;
          R[k + "OnOff"] = num(R[k + "NOn"]) && num(R[k + "NOff"]) ? R[k + "NOn"] - R[k + "NOff"] : null;
          R[k + "OnOffO"] = num(oo) && num(of) ? oo - of : null;
          R[k + "OnOffD"] = num(dd) && num(df) ? df - dd : null;         // + = fewer points allowed
        });
        R.luck = num(R.rOnOff) ? R.rOnOff - R.aOnOff : null;
        R.luckO = num(R.rOnOffO) ? R.rOnOffO - R.aOnOffO : null;
        R.luckD = num(R.rOnOffD) ? R.rOnOffD - R.aOnOffD : null;
        R.tm3 = pct(on, "m3f", "a3f"); R.xtm3 = pct(on, "x3f", "a3f");
        R.op3 = pct(on, "m3a", "a3a"); R.xop3 = pct(on, "x3a", "a3a");
        R.op3Off = pct(off, "m3a", "a3a"); R.xop3Off = pct(off, "x3a", "a3a");
        R.tm3Luck = num(R.tm3) ? R.tm3 - R.xtm3 : null;
        R.op3Luck = num(R.op3) ? R.op3 - R.xop3 : null;
        R.a3rOn = g(on, "poss") > 0 ? 100 * g(on, "a3a") / g(on, "poss") : null;
        const b = bookerOf(r[0], s); R.booker = b.b; R.bookerO = b.o; R.bookerD = b.d; R.waa = b.w;
        out.push(R);
      });
    });
    const best = {}; out.forEach((R) => { if (!best[R.pid] || R.possOn > best[R.pid].possOn) best[R.pid] = R; });
    BEST[s] = best;
    return (RECS[s] = out);
  }
  // seasons-ago lookup for the builder's "prev yr" axes (the player's main team that season)
  const prevRec = (R, o) => (o ? (BEST[R.season + o] || {})[R.pid] : R);

  /* ------------------------------------------------------------ metric registry */
  // [id, label, group, kind, fn(rec)]  kind: num | pct | int | pp (pct-point diff, value is 0-1)
  const MET = [
    ["aOnOff", "On/off net, luck-adjusted", "On/off", "num", (r) => r.aOnOff],
    ["rOnOff", "On/off net, raw", "On/off", "num", (r) => r.rOnOff],
    ["luck", "Shooting luck in on/off (raw − adj)", "On/off", "num", (r) => r.luck],
    ["aOnOffO", "Offensive on/off, luck-adj", "On/off", "num", (r) => r.aOnOffO],
    ["aOnOffD", "Defensive on/off, luck-adj (+ = better)", "On/off", "num", (r) => r.aOnOffD],
    ["rOnOffO", "Offensive on/off, raw", "On/off", "num", (r) => r.rOnOffO],
    ["rOnOffD", "Defensive on/off, raw (+ = better)", "On/off", "num", (r) => r.rOnOffD],
    ["luckO", "Offensive shooting luck", "On/off", "num", (r) => r.luckO],
    ["luckD", "Defensive shooting luck (opponents)", "On/off", "num", (r) => r.luckD],
    ["aNOn", "Net rtg ON court, luck-adj", "On / off court", "num", (r) => r.aNOn],
    ["aNOff", "Net rtg OFF court, luck-adj", "On / off court", "num", (r) => r.aNOff],
    ["rNOn", "Net rtg ON court, raw", "On / off court", "num", (r) => r.rNOn],
    ["rNOff", "Net rtg OFF court, raw", "On / off court", "num", (r) => r.rNOff],
    ["aOOn", "Off rtg ON court, luck-adj", "On / off court", "num", (r) => r.aOOn],
    ["aDOn", "Def rtg ON court, luck-adj", "On / off court", "num", (r) => r.aDOn],
    ["rOOn", "Off rtg ON court, raw", "On / off court", "num", (r) => r.rOOn],
    ["rDOn", "Def rtg ON court, raw", "On / off court", "num", (r) => r.rDOn],
    ["tm3", "Team 3P% with him on", "Shooting", "pct", (r) => r.tm3],
    ["xtm3", "Expected team 3P% with him on", "Shooting", "pct", (r) => r.xtm3],
    ["tm3Luck", "Team 3P% above expected (on)", "Shooting", "pp", (r) => r.tm3Luck],
    ["op3", "Opponent 3P% with him on", "Shooting", "pct", (r) => r.op3],
    ["xop3", "Expected opponent 3P% with him on", "Shooting", "pct", (r) => r.xop3],
    ["op3Luck", "Opponent 3P% above expected (on)", "Shooting", "pp", (r) => r.op3Luck],
    ["a3rOn", "Opponent 3PA per 100 (on)", "Shooting", "num", (r) => r.a3rOn],
    ["possOn", "Possessions on court", "Volume", "int", (r) => r.possOn],
    ["possOff", "Possessions off court", "Volume", "int", (r) => r.possOff],
    ["onPct", "Share of team possessions on court", "Volume", "pct", (r) => r.onPct],
    ["booker", "BOOKER (net /100)", "BOOKER model", "num", (r) => r.booker],
    ["bookerO", "BOOKER offense /100", "BOOKER model", "num", (r) => r.bookerO],
    ["bookerD", "BOOKER defense /100", "BOOKER model", "num", (r) => r.bookerD],
    ["waa", "Wins above average", "BOOKER model", "num", (r) => r.waa],
  ];
  const M = {}; MET.forEach((m) => (M[m[0]] = { id: m[0], label: m[1], group: m[2], kind: m[3], f: m[4] }));
  const val = (id, R, o = 0) => { const P = prevRec(R, o); return P && M[id] ? M[id].f(P) : null; };
  const show = (kind, v, signed) => !num(v) ? "—" : kind === "pct" ? (100 * v).toFixed(1) + "%" : kind === "pp" ? sgn(100 * v, 1) + " pp"
    : kind === "int" ? Math.round(v).toLocaleString() : signed ? sgn(v, 1) : v.toFixed(1);
  const tick = (kind) => (v) => (kind === "pct" ? Math.round(100 * v) + "%" : kind === "pp" ? sgn(100 * v, 0) : +(+v).toFixed(1));
  const opts = (sel, filter) => {
    const L = MET.filter((m) => !filter || filter(m)), groups = Array.from(new Set(L.map((m) => m[2])));
    return groups.map((g) => `<optgroup label="${esc(g)}">${L.filter((m) => m[2] === g)
      .map((m) => `<option value="${m[0]}" ${m[0] === sel ? "selected" : ""}>${esc(m[1])}</option>`).join("")}</optgroup>`).join("");
  };

  /* ------------------------------------------------------------ state */
  const defMin = (s) => (s >= LIVE ? 250 : 1500);
  const S = { view: "board", season: LIVE, team: "", adj: true, minPoss: defMin(LIVE), sort: "aOnOff", dir: -1, q: "",
    x: { m: "rOnOff", o: 0 }, y: { m: "aOnOff", o: 0 }, type: "scatter", cm: "team", c: "luck", size: "", hl: [], topN: 20,
    ident: true, trend: false, labels: true, avg: true,
    pTeam: "", pA: null, pB: null };
  const PRESETS = [
    ["raw", "Raw vs luck-adjusted on/off", { x: { m: "rOnOff", o: 0 }, y: { m: "aOnOff", o: 0 }, type: "scatter", ident: true, trend: false }],
    ["bk", "Luck-adjusted on/off vs BOOKER", { x: { m: "booker", o: 0 }, y: { m: "aOnOff", o: 0 }, type: "scatter", ident: false, trend: true }],
    ["od", "Offensive vs defensive on/off (luck-adj)", { x: { m: "aOnOffO", o: 0 }, y: { m: "aOnOffD", o: 0 }, type: "scatter", ident: false, trend: false }],
    ["op3", "Opponent 3P%: actual vs expected (on court)", { x: { m: "xop3", o: 0 }, y: { m: "op3", o: 0 }, type: "scatter", ident: true, trend: false }],
    ["lk", "Luck vs raw on/off (who's been lucky)", { x: { m: "rOnOff", o: 0 }, y: { m: "luck", o: 0 }, type: "scatter", ident: false, trend: true }],
    ["yoy", "Last season vs this season (luck-adj)", { x: { m: "aOnOff", o: -1 }, y: { m: "aOnOff", o: 0 }, type: "scatter", ident: true, trend: true }],
    ["onoffc", "On-court vs off-court net (luck-adj)", { x: { m: "aNOff", o: 0 }, y: { m: "aNOn", o: 0 }, type: "scatter", ident: true, trend: false }],
    ["top", "Top luck-adjusted on/off (bars)", { y: { m: "aOnOff", o: 0 }, x: { m: "rOnOff", o: 0 }, type: "bar", ident: false, trend: false }],
    ["lucky", "Luckiest on/off (bars)", { y: { m: "luck", o: 0 }, x: { m: "rOnOff", o: 0 }, type: "bar", ident: false, trend: false }],
  ];

  /* ------------------------------------------------------------ render shell */
  let chart = null, pchart = null;
  async function renderWowy() {
    const root = $("#wowy-root"); if (!root) return;
    const s = S.season;
    root.innerHTML = `<p class="note">Loading ${lab(s)}…</p>`;
    const need = [s]; if (S.view === "build" && [S.x, S.y].some((a) => a.o)) need.push(s - 1);
    await Promise.all(need.map(load));
    if (!W[s]) { root.innerHTML = `<p class="note">No WOWY data for ${lab(s)}.</p>`; return; }
    need.forEach(recs);
    const o = W[s], V = META().validation || {};
    const teams = Object.keys(o.teams).sort();
    root.innerHTML = `
      <p class="wy-dek"><b>With or without you:</b> how a team does with a player on the floor vs. on the bench, from real lineups.
        <b>Luck-adjusted</b> swaps each three and free throw for the shooter's expected make rate, so a hot or cold shooting stretch
        (most of it by teammates and opponents) stops counting for or against the player.
        ${V.n ? `It's the better number: this season's luck-adjusted on/off predicts <i>next</i> season's raw on/off at r = ${V.adj_to_next_raw}, raw predicts it at only r = ${V.raw_to_next_raw}
        (${V.n.toLocaleString()} player-seasons with ${V.min_poss.toLocaleString()}+ possessions, ${lab(V.seasons[0])} to ${lab(V.seasons[1] - 1)}).` : ""}
        Raw on/off still mixes in lineup context; for isolated value use <a href="#/leaderboard" class="wy-link" data-go="leaderboard">BOOKER</a>.</p>
      <div class="ex-top wy-top">
        <div class="conf-toggle wy-views">${[["board", "Leaderboard"], ["build", "Graphic builder"], ["pairs", "Teammate WOWY"]]
          .map(([k, l]) => `<button data-wv="${k}" class="${S.view === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <label>Season <select id="wy-season">${SEASONS().map((v) => `<option value="${v}" ${v === s ? "selected" : ""}>${lab(v)}${v === LIVE ? " (so far)" : ""}</option>`).join("")}</select></label>
        ${S.view !== "pairs" ? `<label>Team <select id="wy-team"><option value="">All</option>${teams.map((t) => `<option ${t === S.team ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Min poss on <input id="wy-min" type="number" step="50" min="0" value="${S.minPoss}" style="width:80px"></label>` : ""}
        ${S.view !== "build" ? `<div class="conf-toggle wy-adj"><button data-adj="1" class="${S.adj ? "on" : ""}">Luck-adjusted</button><button data-adj="0" class="${S.adj ? "" : "on"}">Raw</button></div>` : ""}
      </div>
      <div id="wy-body"></div>
      <p class="note wy-foot">${o.ftLuck ? "Luck covers threes and free throws." : "Luck covers threes only for this season (the free-throw shooter feed starts in 2025-26)."}
        Expected 3P% / FT% = the shooter's own rate over this season and the two before it, shrunk toward the league
        (${META().k3 || 500} / ${META().kft || 100} attempts at league average; league 3P% ${fx(100 * o.lg3, 1)}%${o.lgFT ? `, FT% ${fx(100 * o.lgFT, 1)}%` : ""}).
        Possessions = clock time / 28.8 s, as in BOOKER's RAPM. Regular season only.
        Updated ${esc((o.asOf || "").slice(0, 10))}.</p>`;
    $$("[data-wv]").forEach((b) => (b.onclick = () => { S.view = b.dataset.wv; renderWowy(); }));
    $$("[data-go]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); const t = document.querySelector(`.tab[data-view="${a.dataset.go}"]`); if (t) t.click(); }));
    $("#wy-season").onchange = (e) => { const ns = +e.target.value; if (S.minPoss === defMin(S.season)) S.minPoss = defMin(ns); S.season = ns; S.pA = S.pB = null; renderWowy(); };
    if ($("#wy-team")) $("#wy-team").onchange = (e) => { S.team = e.target.value; body(); };
    if ($("#wy-min")) $("#wy-min").onchange = (e) => { S.minPoss = Math.max(0, +e.target.value || 0); body(); };
    $$("[data-adj]").forEach((b) => (b.onclick = () => { S.adj = b.dataset.adj === "1"; $$("[data-adj]").forEach((x) => x.classList.toggle("on", x === b)); body(); }));
    body();
  }
  const body = () => (S.view === "board" ? board() : S.view === "build" ? builder() : pairs());
  const rows = () => recs(S.season).filter((R) => R.possOn >= S.minPoss && (!S.team || R.team === S.team));
  const openP = (pid) => window.openPlayer && window.openPlayer(+pid);

  /* ------------------------------------------------------------ leaderboard */
  function board() {
    const k = S.adj ? "a" : "r";
    const cols = [
      ["name", "Player", "text"], ["team", "Team", "text"], ["possOn", "Poss on", "int"], ["onPct", "On %", "pct"],
      [k + "NOn", "Net on", "num"], [k + "NOff", "Net off", "num"], [k + "OnOff", "On/off", "num1", "Net on − net off"],
      [k + "OnOffO", "Off on/off", "num1", "Offensive rating on − off"], [k + "OnOffD", "Def on/off", "num1", "Points allowed off − on (+ = better defense on court)"],
      [S.adj ? "rOnOff" : "aOnOff", S.adj ? "Raw on/off" : "Adj on/off", "num1"], ["luck", "Luck", "num1", "Raw on/off − luck-adjusted: + = shooting luck flattered him"],
      ["op3", "Opp 3P% on", "pct"], ["op3Luck", "vs exp", "pp", "Opponents' 3P% with him on, minus what those shooters normally make"],
      ["tm3Luck", "Team 3P% vs exp", "pp", "Teammates' 3P% with him on, minus expected"],
      ["booker", "BOOKER", "num1", "BOOKER isolated impact /100 (model)"],
    ];
    if (!cols.some((c) => c[0] === S.sort)) S.sort = k + "OnOff";
    const q = S.q.toLowerCase();
    const R = rows().filter((r) => !q || r.name.toLowerCase().includes(q));
    const c = cols.find((x) => x[0] === S.sort), txt = c && c[2] === "text";
    R.sort((a, b) => { const A = a[S.sort], B = b[S.sort];
      if (txt) return S.dir * String(A).localeCompare(String(B));
      if (!num(A) || !num(B)) return num(A) ? -1 : num(B) ? 1 : 0;      // blanks last
      return S.dir * (A - B); });
    const cell = (r, [key, , kind]) => {
      const v = r[key];
      if (key === "name") return `<td class="col-text"><b>${esc(v)}</b></td>`;
      if (key === "team") return `<td class="col-text">${esc(v)}</td>`;
      const cls = kind === "num1" || kind === "pp" || /Net|OnOff|luck/.test(key) ? (num(v) ? (key === "luck" || key === "op3Luck" || key === "tm3Luck" ? "" : v > 0 ? "pos" : v < 0 ? "neg" : "") : "") : "";
      return `<td class="${cls}">${show(kind === "num1" ? "num" : kind, v, kind === "num1" || /N(On|Off)$/.test(key))}</td>`;
    };
    $("#wy-body").innerHTML = `
      <div class="wy-bar"><input id="wy-q" placeholder="filter players…" value="${esc(S.q)}" autocomplete="off">
        <span class="muted">${R.length} player-team rows · ${S.adj ? "luck-adjusted" : "raw"} · click a column to sort, a row for the player card</span></div>
      <div class="table-scroll"><table class="grid wy-table"><thead><tr><th>#</th>${cols.map(([key, l, kind, t]) =>
        `<th class="${kind === "text" ? "col-text " : ""}sortable-h${S.sort === key ? " on" : ""}" data-k="${key}" ${t ? `title="${esc(t)}"` : ""}>${l}${S.sort === key ? (S.dir < 0 ? " ▾" : " ▴") : ""}</th>`).join("")}</tr></thead>
        <tbody>${R.slice(0, 400).map((r, i) => `<tr class="clickable" data-pid="${r.pid}"><td class="muted">${i + 1}</td>${cols.map((c) => cell(r, c)).join("")}</tr>`).join("")}</tbody></table></div>`;
    $$(".wy-table th[data-k]").forEach((th) => (th.onclick = () => { const key = th.dataset.k;
      if (S.sort === key) S.dir = -S.dir; else { S.sort = key; S.dir = cols.find((x) => x[0] === key)[2] === "text" ? 1 : -1; } board(); }));
    $$(".wy-table tbody tr").forEach((tr) => (tr.onclick = () => openP(tr.dataset.pid)));
    const qi = $("#wy-q"); qi.oninput = () => { S.q = qi.value; const p = qi.selectionStart; board(); const n = $("#wy-q"); n.focus(); n.setSelectionRange(p, p); };
  }

  /* ------------------------------------------------------------ graphic builder */
  function builder() {
    const axis = (k, nm) => `<label class="ex-ax"><span>${nm}</span><span class="ex-pair"><select id="wy-${k}">${opts(S[k].m)}</select>
      <select id="wy-${k}o" class="ex-off" title="which season"><option value="0" ${!S[k].o ? "selected" : ""}>same yr</option><option value="-1" ${S[k].o === -1 ? "selected" : ""}>prev yr</option></select></span></label>`;
    const tog = (k, l) => `<button class="ex-tog${S[k] ? " on" : ""}" data-tg="${k}">${l}</button>`;
    const names = Array.from(new Set(recs(S.season).map((r) => r.name))).sort();
    $("#wy-body").innerHTML = `
      <div class="ex-top">
        <label class="ex-pre">Preset <select id="wy-pre"><option value="">choose…</option>${PRESETS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select></label>
        <div class="conf-toggle"><button data-ty="scatter" class="${S.type === "scatter" ? "on" : ""}">Scatter</button><button data-ty="bar" class="${S.type === "bar" ? "on" : ""}">Bars</button></div>
        ${S.type === "bar" ? `<label>Show top <select id="wy-n">${[10, 15, 20, 30, 50].map((n) => `<option ${n === S.topN ? "selected" : ""}>${n}</option>`).join("")}</select></label>
          <label><input type="checkbox" id="wy-bot" ${S.bottom ? "checked" : ""}> bottom instead</label>` : ""}
      </div>
      <div class="ex-axes">${S.type === "scatter" ? axis("x", "X axis") : ""}${axis("y", S.type === "bar" ? "Metric" : "Y axis")}
        <label class="ex-ax"><span>Color</span><span class="ex-pair ex-cpair"><select id="wy-cm">
          <option value="team" ${S.cm === "team" ? "selected" : ""}>Team</option><option value="metric" ${S.cm === "metric" ? "selected" : ""}>Metric…</option><option value="none" ${S.cm === "none" ? "selected" : ""}>None</option></select>
          ${S.cm === "metric" ? `<select id="wy-c">${opts(S.c)}</select>` : ""}</span></label>
        ${S.type === "scatter" ? `<label class="ex-ax"><span>Size</span><select id="wy-size"><option value="">None</option>${opts(S.size)}</select></label>` : ""}
      </div>
      <div class="ex-filters"><span class="ex-flab">Highlight</span>${S.hl.map((h, i) => `<span class="ex-chip">${esc(h)}<button data-hx="${i}" title="remove">&times;</button></span>`).join("")}
        <input id="wy-hl" list="wy-hl-list" placeholder="player name…" autocomplete="off"><datalist id="wy-hl-list">${names.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
        <span class="ex-togs">${S.type === "scatter" ? tog("avg", "Averages") + tog("trend", "Trend") + tog("ident", "y = x") + tog("labels", "Labels") + `<button class="ex-tog" id="wy-swap">Swap</button>` : ""}
          <button class="ex-tog" id="wy-png" title="Download the chart as a PNG">Download PNG</button></span>
      </div>
      <figure class="ex-fig">
        <figcaption><h3 class="ex-title" id="wy-title"></h3><div class="ex-sub" id="wy-sub"></div><div class="ex-legend" id="wy-legend"></div></figcaption>
        <div class="ex-canvas"><canvas id="wy-canvas"></canvas></div>
        <div class="ex-src"><span id="wy-stats"></span><span>Source: BOOKER · luck-adjusted WOWY</span></div>
      </figure>`;
    const re = () => renderWowy();
    $("#wy-pre").onchange = (e) => { const P = PRESETS.find((p) => p[0] === e.target.value); if (!P) return; Object.assign(S, JSON.parse(JSON.stringify(P[2])), { hl: [], size: "" }); re(); };
    $$("[data-ty]").forEach((b) => (b.onclick = () => { S.type = b.dataset.ty; builder(); }));
    if ($("#wy-n")) $("#wy-n").onchange = (e) => { S.topN = +e.target.value; draw(); };
    if ($("#wy-bot")) $("#wy-bot").onchange = (e) => { S.bottom = e.target.checked; draw(); };
    ["x", "y"].forEach((k) => {
      if (!$(`#wy-${k}`)) return;
      $(`#wy-${k}`).onchange = (e) => { S[k] = { m: e.target.value, o: S[k].o }; const u = (m) => M[m].kind; S.ident = u(S.x.m) === u(S.y.m) && /OnOff|NOn|NOff|3$/.test(S.x.m + S.y.m) && S.ident; draw(); };
      $(`#wy-${k}o`).onchange = (e) => { S[k].o = +e.target.value; re(); };
    });
    $("#wy-cm").onchange = (e) => { S.cm = e.target.value; builder(); };
    if ($("#wy-c")) $("#wy-c").onchange = (e) => { S.c = e.target.value; draw(); };
    if ($("#wy-size")) $("#wy-size").onchange = (e) => { S.size = e.target.value; draw(); };
    $$("[data-hx]").forEach((b) => (b.onclick = () => { S.hl.splice(+b.dataset.hx, 1); builder(); }));
    const addHl = () => { const v = $("#wy-hl").value.trim(); if (v && !S.hl.includes(v)) { S.hl.push(v); builder(); } };
    $("#wy-hl").onchange = addHl; $("#wy-hl").onkeydown = (e) => { if (e.key === "Enter") addHl(); };
    $$("[data-tg]").forEach((b) => (b.onclick = () => { S[b.dataset.tg] = !S[b.dataset.tg]; b.classList.toggle("on", S[b.dataset.tg]); draw(); }));
    if ($("#wy-swap")) $("#wy-swap").onclick = () => { [S.x, S.y] = [S.y, S.x]; builder(); };
    $("#wy-png").onclick = png;
    draw();
  }
  const offLab = (o) => (o ? ` (${lab(S.season + o)})` : "");
  const hexA = (h, a) => { h = (h || "#888888").replace("#", ""); return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`; };
  function ramp(p, a) {
    const lo = [50, 110, 180], mid = [205, 205, 205], hi = [200, 40, 40];
    const t = Math.max(0, Math.min(1, p)), q = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5, A = t < 0.5 ? lo : mid, B = t < 0.5 ? mid : hi;
    return `rgba(${A.map((x, i) => Math.round(x + (B[i] - x) * q)).join(",")},${a})`;
  }
  function draw() {
    const bar = S.type === "bar";
    const hl = S.hl.map((h) => h.toLowerCase()), isHl = (r) => hl.length && hl.some((h) => r.R.name.toLowerCase().includes(h));
    let P = rows().map((R) => ({ R, x: bar ? 0 : val(S.x.m, R, S.x.o), y: val(S.y.m, R, S.y.o),
      k: S.cm === "metric" ? val(S.c, R) : null, z: S.size ? val(S.size, R) : null })).filter((p) => num(p.y) && (bar || num(p.x)));
    const n = P.length, ky = M[S.y.m].kind, kx = bar ? "num" : M[S.x.m].kind;
    const YL = M[S.y.m].label + offLab(S.y.o), XL = bar ? "" : M[S.x.m].label + offLab(S.x.o);
    const ks = P.map((p) => p.k).filter(num).sort((a, b) => a - b);
    const pctOf = (v) => { if (!num(v) || !ks.length) return 0.5; let lo = 0, hi = ks.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ks[m] < v) lo = m + 1; else hi = m; } return lo / Math.max(1, ks.length - 1); };
    const fade = (p) => (hl.length && !isHl(p) ? 0.15 : 0.82);
    const fill = (p) => S.cm === "metric" ? ramp(pctOf(p.k), fade(p)) : S.cm === "team" ? hexA(TCOL()[p.R.team], fade(p)) : `rgba(110,110,110,${fade(p)})`;
    const title = (p) => `${p.R.name} · ${p.R.team} · ${lab(p.R.season)}`;
    if (chart) chart.destroy();
    let stats = "";
    if (bar) {
      P.sort((a, b) => (S.bottom ? a.y - b.y : b.y - a.y));
      const hlRows = P.filter(isHl);
      P = P.slice(0, S.topN); hlRows.forEach((h) => { if (!P.includes(h)) P.push(h); });
      $(".ex-canvas").style.height = Math.max(260, 26 * P.length + 60) + "px";
      chart = new Chart($("#wy-canvas"), { type: "bar",
        data: { labels: P.map((p) => `${p.R.name} (${p.R.team})`), datasets: [{ data: P.map((p) => p.y), backgroundColor: P.map((p) => (hl.length ? (isHl(p) ? fill({ ...p, R: p.R }) : "rgba(180,180,180,.5)") : fill(p))), borderWidth: 0 }] },
        options: { indexAxis: "y", maintainAspectRatio: false, animation: false,
          plugins: { legend: { display: false }, tooltip: { callbacks: { title: (t) => title(P[t[0].dataIndex]),
            label: (t) => { const p = P[t.dataIndex]; return [`${YL}: ${show(ky, p.y, true)}`, `Possessions on: ${Math.round(p.R.possOn).toLocaleString()}`]; } } } },
          scales: { x: { title: { display: true, text: YL, font: { weight: "600" } }, ticks: { callback: tick(ky) }, grid: { color: "#ececec" } },
                    y: { ticks: { autoSkip: false, font: { size: 11 } }, grid: { display: false } } },
          onClick: (e, els) => { if (els[0]) openP(P[els[0].index].R.pid); } },
        plugins: [{ id: "wyvals", afterDatasetsDraw(c) { const g = c.ctx, meta = c.getDatasetMeta(0); g.save(); g.font = "600 10.5px " + Chart.defaults.font.family; g.fillStyle = "#333"; g.textBaseline = "middle";
          meta.data.forEach((el, i) => { const v = P[i].y; g.textAlign = v >= 0 ? "left" : "right"; g.fillText(show(ky, v, true), el.x + (v >= 0 ? 4 : -4), el.y); }); g.restore(); } }] });
      stats = `${n.toLocaleString()} players qualify`;
    } else {
      $(".ex-canvas").style.height = "";
      const mx = P.reduce((a, p) => a + p.x, 0) / Math.max(n, 1), my = P.reduce((a, p) => a + p.y, 0) / Math.max(n, 1);
      const sxy = P.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0), sxx = P.reduce((a, p) => a + (p.x - mx) ** 2, 0), syy = P.reduce((a, p) => a + (p.y - my) ** 2, 0);
      const slope = sxx > 0 ? sxy / sxx : 0, rr = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
      const res = P.map((p) => (S.ident ? p.y - p.x : p.y - (my + slope * (p.x - mx))));
      const zs = P.map((p) => p.z).filter(num), zl = Math.min(...zs), zh = Math.max(...zs);
      const base = n > 400 ? 3.5 : 4.5, rad = (p) => (S.size && num(p.z) && zh > zl ? 3 + 9 * Math.sqrt((p.z - zl) / (zh - zl)) : base);
      const ord = P.map((_, i) => i).sort((a, b) => (isHl(P[a]) ? 1 : 0) - (isHl(P[b]) ? 1 : 0)), R = ord.map((i) => P[i]), RES = ord.map((i) => res[i]);
      const lo = Math.min(...R.map((p) => p.x)), hi = Math.max(...R.map((p) => p.x));
      const ds = [{ type: "scatter", data: R.map((p) => ({ x: p.x, y: p.y })), pointRadius: R.map((p) => (isHl(p) ? Math.max(6, rad(p)) : rad(p))),
        pointHoverRadius: R.map((p) => rad(p) + 2), pointBackgroundColor: R.map(fill),
        pointBorderColor: R.map((p) => (isHl(p) ? "#222" : "rgba(255,255,255,.9)")), pointBorderWidth: R.map((p) => (isHl(p) ? 1.5 : 0.6)) }];
      if (S.trend && n > 2) ds.push({ type: "line", data: [{ x: lo, y: my + slope * (lo - mx) }, { x: hi, y: my + slope * (hi - mx) }], borderColor: "rgba(237,113,58,.9)", pointRadius: 0, borderWidth: 2 });
      if (S.ident && n) { const a = Math.min(lo, ...R.map((p) => p.y)), b = Math.max(hi, ...R.map((p) => p.y));
        ds.push({ type: "line", data: [{ x: a, y: a }, { x: b, y: b }], borderColor: "rgba(34,34,34,.55)", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.2 }); }
      const lbl = new Set(); R.forEach((p, i) => { if (isHl(p)) lbl.add(i); });
      if (S.labels && !hl.length) {
        R.map((_, i) => i).sort((a, b) => Math.abs(RES[b]) - Math.abs(RES[a])).slice(0, 8).forEach((i) => lbl.add(i));
        ["x", "y"].forEach((key) => { const o = R.map((_, i) => i).sort((a, b) => R[b][key] - R[a][key]); [o[0], o[o.length - 1]].forEach((i) => i != null && lbl.add(i)); });
      }
      const guides = { id: "wyguides", beforeDatasetsDraw(c) {
        if (!S.avg || !n) return;
        const g = c.ctx, a = c.chartArea, X = c.scales.x.getPixelForValue(mx), Y = c.scales.y.getPixelForValue(my);
        g.save(); g.strokeStyle = "rgba(0,0,0,.35)"; g.setLineDash([3, 3]); g.lineWidth = 1;
        if (X >= a.left && X <= a.right) { g.beginPath(); g.moveTo(X, a.top); g.lineTo(X, a.bottom); g.stroke(); }
        if (Y >= a.top && Y <= a.bottom) { g.beginPath(); g.moveTo(a.left, Y); g.lineTo(a.right, Y); g.stroke(); }
        g.restore(); } };
      const labels = { id: "wylabels", afterDatasetsDraw(c) {
        const g = c.ctx, meta = c.getDatasetMeta(0), placed = [];
        g.save(); g.font = "600 11px " + Chart.defaults.font.family; g.textBaseline = "middle";
        const hit = (b) => placed.some((p) => b.x < p.x + p.w && b.x + b.w > p.x && b.y < p.y + p.h && b.y + b.h > p.y);
        [...lbl].forEach((i) => {
          const pt = meta.data[i]; if (!pt) return;
          const t = R[i].R.name, w = g.measureText(t).width + 4, h = 13, off = rad(R[i]) + 3;
          const cand = [[pt.x + off, pt.y - h / 2], [pt.x - off - w, pt.y - h / 2], [pt.x - w / 2, pt.y - off - h], [pt.x - w / 2, pt.y + off]];
          const spot = cand.map(([x, y]) => ({ x, y, w, h })).find((b) => !hit(b) && b.x > c.chartArea.left - 2 && b.x + b.w < c.chartArea.right + 30);
          if (!spot && !isHl(R[i])) return;
          const b = spot || { x: cand[0][0], y: cand[0][1], w, h }; placed.push(b);
          g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(b.x, b.y, b.w, b.h); g.fillStyle = "#222"; g.fillText(t, b.x + 2, b.y + h / 2);
        });
        g.restore(); } };
      chart = new Chart($("#wy-canvas"), { data: { datasets: ds }, plugins: [guides, labels],
        options: { maintainAspectRatio: false, animation: false, layout: { padding: { right: 24, top: 6 } },
          plugins: { legend: { display: false }, tooltip: { filter: (t) => t.datasetIndex === 0, callbacks: {
            title: (t) => title(R[t[0].dataIndex]),
            label: (t) => { const p = R[t.dataIndex]; const out = [`${XL}: ${show(kx, p.x, true)}`, `${YL}: ${show(ky, p.y, true)}`, `Possessions on: ${Math.round(p.R.possOn).toLocaleString()}`];
              if (S.cm === "metric") out.push(`${M[S.c].label}: ${show(M[S.c].kind, p.k, true)}`); return out; } } } },
          scales: { x: { title: { display: true, text: XL, font: { weight: "600" } }, ticks: { callback: tick(kx) }, grid: { color: "#ececec" } },
                    y: { title: { display: true, text: YL, font: { weight: "600" } }, ticks: { callback: tick(ky) }, grid: { color: "#ececec" } } },
          onClick: (e, els) => { const el = els.find((x) => x.datasetIndex === 0); if (el) openP(R[el.index].R.pid); } } });
      stats = n ? `r = ${rr.toFixed(2)}${S.ident ? ` · mean |y − x| ${show(ky, P.reduce((a, p) => a + Math.abs(p.y - p.x), 0) / n)}` : ""}` : "No rows match.";
    }
    $("#wy-title").textContent = bar ? `${S.bottom ? "Lowest" : "Highest"} ${M[S.y.m].label.toLowerCase()}` : `${YL} vs. ${XL}`;
    $("#wy-sub").textContent = [lab(S.season), S.team || "all teams", `${S.minPoss.toLocaleString()}+ possessions on court`, `${n.toLocaleString()} players`].join(" · ");
    $("#wy-legend").innerHTML = S.cm === "metric" && ks.length ? `<span>${esc(M[S.c].label)}</span><span class="ex-ramp"><i>${show(M[S.c].kind, ks[0])}</i><b></b><i>${show(M[S.c].kind, ks[ks.length - 1])}</i></span>` : "";
    $("#wy-stats").textContent = stats;
  }
  // PNG with title + subtitle + source baked in (shareable graphic)
  function png() {
    if (!chart) return;
    const src = chart.canvas, pad = 24, head = 70, foot = 30, r = window.devicePixelRatio || 1;
    const c = document.createElement("canvas"); c.width = src.width + 2 * pad * r; c.height = src.height + (head + foot) * r;
    const g = c.getContext("2d"); g.fillStyle = "#fbf9f4"; g.fillRect(0, 0, c.width, c.height);
    g.scale(r, r); const F = Chart.defaults.font.family;
    g.fillStyle = "#111"; g.font = `700 20px ${F}`; g.fillText($("#wy-title").textContent, pad, 32);
    g.fillStyle = "#777"; g.font = `13px ${F}`; g.fillText($("#wy-sub").textContent, pad, 54);
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(src, pad * r, head * r);
    g.scale(r, r); g.fillStyle = "#888"; g.font = `11px ${F}`;
    g.fillText(`${$("#wy-stats").textContent}   ·   Source: BOOKER luck-adjusted WOWY`, pad, head + src.height / r + 20);
    const a = document.createElement("a"); a.download = `booker_wowy_${S.season}_${S.y.m}${S.type === "bar" ? "" : "_vs_" + S.x.m}.png`;
    a.href = c.toDataURL("image/png"); a.click();
  }

  /* ------------------------------------------------------------ teammate WOWY */
  function pairs() {
    const o = W[S.season], teams = Object.keys(o.teams).sort();
    if (!S.pTeam || !o.teams[S.pTeam]) S.pTeam = S.team && o.teams[S.team] ? S.team : teams[0];
    const T = o.teams[S.pTeam], PV = o.pairVals, n = PV.length, ix = {}; PV.forEach((k, i) => (ix[k] = i));
    const nm = (p) => o.names[p] || p;
    const last = (p) => { const s = String(nm(p)).replace(/ (Jr\.|Sr\.|II|III|IV)$/, ""); return s.split(" ").slice(1).join(" ") || s; };
    const reg = {}; T.pairs.forEach((r) => { reg[r[0]] = 1; reg[r[1]] = 1; });
    const RT = recs(S.season).filter((R) => R.team === S.pTeam && reg[R.pid]).sort((a, b) => b.possOn - a.possOn);
    if (!RT.length) { $("#wy-body").innerHTML = `<p class="note">No qualifying lineups yet.</p>`; return; }
    if (!RT.some((R) => R.pid === S.pA)) S.pA = RT[0].pid;
    const net = (st) => { const p = st[ix.poss]; if (p < 1) return null;
      return 100 * ((st[ix.pf] - (S.adj ? st[ix.lf] : 0)) - (st[ix.pa] - (S.adj ? st[ix.la] : 0))) / p; };
    const L = T.pairs.filter((r) => r[0] === S.pA || r[1] === S.pA).map((r) => {
      const flip = r[1] === S.pA, st = [0, 1, 2, 3].map((k) => r.slice(2 + k * n, 2 + (k + 1) * n));
      const both = st[0], aO = flip ? st[2] : st[1], bO = flip ? st[1] : st[2], none = st[3];
      return { b: flip ? r[0] : r[1], both, aO, bO, none, nb: net(both), na: net(aO), nB: net(bO), nn: net(none) };
    }).map((x) => ({ ...x, liftA: num(x.nb) && num(x.nB) ? x.nb - x.nB : null, liftB: num(x.nb) && num(x.na) ? x.nb - x.na : null }))
      .sort((a, b) => b.both[ix.poss] - a.both[ix.poss]);
    if (!L.some((x) => x.b === S.pB)) S.pB = L.length ? L[0].b : null;
    const A = nm(S.pA), a = last(S.pA), pc = (st) => Math.round(st[ix.poss]).toLocaleString();
    const c = (v) => `<td class="${num(v) ? (v > 0 ? "pos" : v < 0 ? "neg" : "") : ""}">${sgn(v)}</td>`;
    $("#wy-body").innerHTML = `
      <div class="ex-top">
        <label>Team <select id="wy-pt">${teams.map((t) => `<option ${t === S.pTeam ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Player <select id="wy-pa">${RT.map((R) => `<option value="${R.pid}" ${R.pid === S.pA ? "selected" : ""}>${esc(R.name)} (${Math.round(R.possOn).toLocaleString()} poss)</option>`).join("")}</select></label>
        <span class="muted">Teammates with ${o.pairMin}+ possessions on court · net per 100, ${S.adj ? "luck-adjusted" : "raw"}</span>
      </div>
      <div class="wy-pair">
        <div class="wy-pair-chart"><h3 class="sub-head" id="wy-ph"></h3><div class="wy-pcanvas"><canvas id="wy-pc"></canvas></div><p class="note" id="wy-pn"></p></div>
        <div class="table-scroll"><table class="grid wy-ptable"><thead><tr><th class="col-text">Teammate</th>
          <th title="possessions with both on">Together<br><small>poss</small></th><th>Together<br><small>net</small></th><th title="${esc(A)} on, teammate off">${esc(a)} only<br><small>net</small></th>
          <th title="teammate on, ${esc(A)} off">Teammate only<br><small>net</small></th><th>Neither<br><small>net</small></th>
          <th title="The teammate's lineups: with ${esc(A)} minus without him">${esc(a)} adds<br><small>to teammate</small></th><th title="${esc(A)}'s lineups: with the teammate minus without">Teammate adds<br><small>to ${esc(a)}</small></th></tr></thead>
          <tbody>${L.map((x) => `<tr class="clickable${x.b === S.pB ? " wy-sel" : ""}${x.both[ix.poss] < 300 ? " wy-thin" : ""}" data-b="${x.b}"><td class="col-text"><b>${esc(nm(x.b))}</b></td>
            <td>${pc(x.both)}</td>${c(x.nb)}${c(x.na)}${c(x.nB)}${c(x.nn)}${c(x.liftA)}${c(x.liftB)}</tr>`).join("")}</tbody></table></div>
      </div>`;
    $("#wy-pt").onchange = (e) => { S.pTeam = e.target.value; S.pA = S.pB = null; pairs(); };
    $("#wy-pa").onchange = (e) => { S.pA = +e.target.value; S.pB = null; pairs(); };
    $$(".wy-ptable tbody tr").forEach((tr) => (tr.onclick = () => { S.pB = +tr.dataset.b; pairs(); }));
    const X = L.find((x) => x.b === S.pB); if (pchart) pchart.destroy(); if (!X) return;
    const B = nm(X.b), b = last(X.b), states = [[`Together`, X.nb, X.both], [`${a} only`, X.na, X.aO], [`${b} only`, X.nB, X.bO], [`Neither`, X.nn, X.none]];
    $("#wy-ph").textContent = `${A} × ${B}`;
    const col = TCOL()[S.pTeam] || "#555";
    pchart = new Chart($("#wy-pc"), { type: "bar",
      data: { labels: states.map((s) => [s[0], `${pc(s[2])} poss`]), datasets: [{ data: states.map((s) => s[1]), backgroundColor: states.map((s, i) => hexA(col, [0.95, 0.6, 0.6, 0.3][i])), borderWidth: 0 }] },
      options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: false },
        tooltip: { callbacks: { label: (t) => `Net ${sgn(t.raw)} per 100 (${pc(states[t.dataIndex][2])} poss)` } } },
        scales: { y: { title: { display: true, text: `Net rating /100${S.adj ? ", luck-adjusted" : ""}` }, grid: { color: "#ececec" } }, x: { grid: { display: false }, ticks: { font: { size: 11 } } } } },
      plugins: [{ id: "wypv", afterDatasetsDraw(c) { const g = c.ctx, meta = c.getDatasetMeta(0); g.save(); g.font = "700 12px " + Chart.defaults.font.family; g.fillStyle = "#222"; g.textAlign = "center";
        meta.data.forEach((el, i) => { const v = states[i][1]; if (num(v)) g.fillText(sgn(v), el.x, v >= 0 ? el.y - 6 : el.y + 14); }); g.restore(); } }] });
    $("#wy-pn").innerHTML = num(X.liftA) && num(X.liftB)
      ? `Together the ${S.pTeam} are <b>${sgn(X.nb)}</b> per 100. ${esc(b)} without ${esc(a)}: <b>${sgn(X.nB)}</b>, so adding ${esc(a)} to ${esc(b)}'s lineups is worth <b>${sgn(X.liftA)}</b>.
         ${esc(a)} without ${esc(b)}: <b>${sgn(X.na)}</b>, so adding ${esc(b)} to ${esc(a)}'s lineups is worth <b>${sgn(X.liftB)}</b>.
         Splits under ~500 possessions are noisy; faded rows have under 300 together.` : "";
  }

  window.renderWowy = renderWowy;
  // preload meta (validation numbers) and the live season so the first open is instant
  load(LIVE);
})();
