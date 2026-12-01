/* BOOKER WOWY + lineup builder (luck-adjusted with xFG, garbage time removed).
 * Data: data/wowy/wowy_{season}.js -> window.BOOKER_WOWY[season], built by forecast/wowy.py:
 *   teams[T] = { roster: [pid...], lineups: [[i1..i5 (roster idx), garb(0/1), ...vals]] }
 *   vals = poss pf pa l3f l3a l2f l2a lftf lfta a3f m3f x3f a3a m3a x3a qf qa
 *   l* = shooting luck (points above xFG / FT expectation), q* = possession-weighted sum of the
 *   five BOOKER ratings (talent on floor). Every on/off number on the page is an aggregate of rows.
 */
(function () {
  "use strict";
  const D = window.BOOKER || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const num = (v) => typeof v === "number" && isFinite(v);
  const sgn = (v, d = 1) => (num(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) : "—");
  const fx = (v, d = 1) => (num(v) ? v.toFixed(d) : "—");
  const lab = (s) => `${s - 1}-${String(s).slice(2)}`;
  const LIVE = 2027;
  const META = () => window.BOOKER_WOWY_META || {};
  const SEASONS = () => (META().seasons || [LIVE]).slice().sort((a, b) => b - a);
  const TCOL = () => window.BOOKER_TEAM_COLOR || {};
  const W = (window.BOOKER_WOWY = window.BOOKER_WOWY || {});
  let CAL = { k: 1, hca: 0, c: 28900, tau2_row: 4, tau2_pair: 4 };   // per season, from forecast/wowy.py
  const SE = (poss) => Math.sqrt(CAL.c / Math.max(poss, 1));       // 1 s.e. of a net rating (pts/100)
  const shrink = (v, poss, tau2) => (num(v) ? v * tau2 / (tau2 + CAL.c / Math.max(poss, 1)) : null);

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
  const ok = (o) => o && o.teams && Object.values(o.teams)[0] && Object.values(o.teams)[0].lineups;

  /* ------------------------------------------------------------ state */
  const defMin = (s) => (s >= LIVE ? 250 : 1500);
  const S = { view: "build", season: LIVE, team: "", mode: "adj", garb: true, minPoss: defMin(LIVE), sort: "onoff", dir: -1, q: "",
    bTeam: "PHO", on: [], off: [], comboN: 2, comboMin: 100, cSort: "vs", dMin: 250, dSort: "fit", dDir: -1, dTeam: "", cDir: -1, cAll: false,
    x: { m: "rOnOff", o: 0 }, y: { m: "aOnOff", o: 0 }, type: "scatter", cm: "team", c: "luck", size: "", hl: [], topN: 20, bottom: false,
    ident: true, trend: false, labels: true, avg: true };
  const MODE_LAB = { raw: "raw", adj: "luck-adjusted (3PA by xFG + FT)", all: "luck-adjusted, all shots by xFG" };

  /* ------------------------------------------------------------ aggregation */
  const NV = (o) => o.vals.length;
  // sum lineup rows of team T passing f(row); garbage time removed when S.garb
  function sum(o, T, f) {
    const n = NV(o), out = new Float64Array(n);
    for (const r of T.lineups) { if (S.garb && r[5]) continue; if (f && !f(r)) continue; for (let k = 0; k < n; k++) out[k] += r[6 + k]; }
    return out;
  }
  const garbPoss = (o, T, f) => { let g = 0, a = 0; for (const r of T.lineups) { if (f && !f(r)) continue; a += r[6]; if (r[5]) g += r[6]; } return a ? g / a : 0; };
  // rates from a sums vector; mode raw | adj | all
  function rates(o, v, mode = S.mode) {
    const ix = {}; o.vals.forEach((k, i) => (ix[k] = i));
    const g = (k) => v[ix[k]], p = g("poss");
    if (!(p > 0)) return { poss: 0 };
    const two = mode === "all";
    const lf = g("l3f") + g("lftf") + (two ? g("l2f") : 0), la = g("l3a") + g("lfta") + (two ? g("l2a") : 0);
    const L = mode === "raw" ? [0, 0] : [lf, la];
    const R = { poss: p, o: 100 * (g("pf") - L[0]) / p, d: 100 * (g("pa") - L[1]) / p };
    R.n = R.o - R.d;
    R.rawN = 100 * (g("pf") - g("pa")) / p;
    R.luck = 100 * (lf - la) / p;                                   // raw net − adjusted net
    R.tm3 = g("a3f") > 0 ? g("m3f") / g("a3f") : null; R.xtm3 = g("a3f") > 0 ? g("x3f") / g("a3f") : null;
    R.op3 = g("a3a") > 0 ? g("m3a") / g("a3a") : null; R.xop3 = g("a3a") > 0 ? g("x3a") / g("a3a") : null;
    R.qf = g("qf") / p; R.qa = g("qa") / p; R.home = ix.hm != null ? g("hm") / p : 0;
    R.fitOwn = ix.ff != null ? g("ff") / p : 0; R.fitOpp = ix.fa != null ? g("fa") / p : 0; R.fit = R.fitOwn - R.fitOpp;
    R.exp = CAL.k * (R.qf - R.qa) + CAL.hca * R.home + R.fit;        // talent + home court + lineup fit (net /100)
    R.vsExp = R.n - R.exp;                                          // synergy: beyond what the ten players predict
    R.syn = shrink(R.vsExp, p, CAL.tau2_row);                       // shrunk for sample size
    R.se = SE(p);
    return R;
  }
  // latent lineup fit (forecast/lineup_fit.py): x_a' S x_b per pair from skill profiles, pts/100, validated walk-forward
  let FIT = null;
  const FLAB = { three_rate: "3PA rate", true_3p: "3P%", rim_rate: "rim pressure", true_rim: "rim finishing", self_create: "self-creation",
    ast36: "passing", reb36: "rebounding", blk36: "shot blocking", stl36: "steals", tov_pct: "turnovers", fta36: "foul drawing", usage: "usage",
    height_in: "size", def_interior: "interior D", def_perimeter: "perimeter D", off_gravity: "off-ball gravity" };
  const fx_ = (p) => (FIT && FIT.X[p]) || null;
  function pairFit(a, b) { const xa = fx_(a), xb = fx_(b); if (!xa || !xb) return null; const Sm = FIT.S; let v = 0;
    for (let k = 0; k < xa.length; k++) { if (!xa[k]) continue; for (let l = 0; l < xb.length; l++) v += xa[k] * Sm[k][l] * xb[l]; } return v; }
  // biggest skill pairings behind a pair's fit, worded from A's side: "high usage × low usage"
  function fitDrivers(a, b, n = 3, sign = 0) { const xa = fx_(a), xb = fx_(b); if (!xa || !xb) return []; const T = {};
    for (let k = 0; k < xa.length; k++) for (let l = 0; l < xb.length; l++) { const v = xa[k] * FIT.S[k][l] * xb[l]; if (!v) continue;
      const key = k <= l ? k + "|" + l : l + "|" + k, t = T[key] || (T[key] = { v: 0, best: 0, k, l }); t.v += v; if (Math.abs(v) > Math.abs(t.best)) { t.best = v; t.k = k; t.l = l; } }
    const f = FIT.feats, hl = (z) => (z >= 0.5 ? "high " : z <= -0.5 ? "low " : "average ");
    return Object.values(T).filter((t) => !sign || t.v * sign > 0).sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, n)
      .map((t) => ({ v: t.v, txt: `${hl(xa[t.k])}${FLAB[f[t.k]] || f[t.k]} × ${hl(xb[t.l])}${FLAB[f[t.l]] || f[t.l]}` })); }
  const groupFit = (ids) => { let v = 0, ok = false; for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { const f = pairFit(ids[i], ids[j]); if (num(f)) { v += f; ok = true; } } return ok ? v : null; };
  const rowHas = (r, i) => r[0] === i || r[1] === i || r[2] === i || r[3] === i || r[4] === i;
  // residual points of one lineup row vs the calibrated ten-player expectation, under the current mode
  function rowResid(o, r) {
    const ix = {}; o.vals.forEach((k, i) => (ix[k] = 6 + i));
    const p = r[ix.poss], two = S.mode === "all", adj = S.mode !== "raw";
    const lf = adj ? r[ix.l3f] + r[ix.lftf] + (two ? r[ix.l2f] : 0) : 0, la = adj ? r[ix.l3a] + r[ix.lfta] + (two ? r[ix.l2a] : 0) : 0;
    const exp = (CAL.k * (r[ix.qf] - r[ix.qa]) + CAL.hca * (ix.hm != null ? r[ix.hm] : 0) + (ix.ff != null ? r[ix.ff] - r[ix.fa] : 0)) / 100;
    return [p, (r[ix.pf] - lf) - (r[ix.pa] - la) - exp];
  }
  // pair synergy for every roster pair of team T: does B's presence change how A's lineups do vs expectation?
  //   syn = (both - A alone) - (B alone - neither), each a residual rate per 100 (difference in differences)
  const PS = {};
  function pairSyn(o, T, team, minState = 40) {
    const key = [o.season, team, S.mode, S.garb, minState].join("|"); if (PS[key]) return PS[key];
    const n = T.roster.length, onP = new Float64Array(n), onR = new Float64Array(n), bP = new Float64Array(n * n), bR = new Float64Array(n * n);
    let TP = 0, TR = 0;
    for (const r of T.lineups) { if (S.garb && r[5]) continue; const [p, R] = rowResid(o, r); TP += p; TR += R;
      for (let x = 0; x < 5; x++) { const i = r[x]; onP[i] += p; onR[i] += R;
        for (let y = x + 1; y < 5; y++) { const j = r[y], a = Math.min(i, j), b = Math.max(i, j); bP[a * n + b] += p; bR[a * n + b] += R; } } }
    const out = [];
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      const ps = [bP[a * n + b], onP[a] - bP[a * n + b], onP[b] - bP[a * n + b], TP - onP[a] - onP[b] + bP[a * n + b]];
      if (Math.min(...ps) < minState) continue;
      const rs = [bR[a * n + b], onR[a] - bR[a * n + b], onR[b] - bR[a * n + b], TR - onR[a] - onR[b] + bR[a * n + b]];
      const rt = rs.map((v, i) => 100 * v / ps[i]);
      const syn = rt[0] - rt[1] - rt[2] + rt[3], se = Math.sqrt(ps.reduce((acc, q) => acc + CAL.c / q, 0));
      out.push({ team, a: T.roster[a], b: T.roster[b], ps, rt, syn, se, shr: syn * CAL.tau2_pair / (CAL.tau2_pair + se * se) });
    }
    return (PS[key] = out);
  }

  /* ------------------------------------------------------------ player records (leaderboard / chart) */
  const BK = {};
  (D.players || []).forEach((p) => { if (!p.predictive || p.season === LIVE) BK[p.pid + ":" + p.season] = p; });
  const bookerOf = (pid, s) => { const p = BK[pid + ":" + s]; if (!p) return {};
    if (s === LIVE) return p.live ? { b: p._lnow, o: p._loff, d: p._ldef, w: p._lwaa } : {};
    return { b: p.bookerScore, o: p.bookerOff, d: p.bookerDef, w: p.waa }; };
  const RC = {}, BEST = {};
  const rkey = (s) => s + "|" + S.mode + "|" + S.garb;
  function recs(s) {
    const key = rkey(s); if (RC[key]) return RC[key];
    const o = W[s]; if (!ok(o)) return [];
    if (o.cal) CAL = o.cal;
    FIT = o.fit || null;
    const out = [];
    Object.entries(o.teams).forEach(([team, T]) => {
      const tot = sum(o, T);
      T.roster.forEach((pid, i) => {
        const on = sum(o, T, (r) => rowHas(r, i)), off = tot.map((v, k) => v - on[k]);
        const A = rates(o, on), B = rates(o, off), Ar = rates(o, on, "raw"), Br = rates(o, off, "raw");
        if (!(A.poss > 0)) return;
        const R = { pid, name: o.names[pid] || String(pid), team, season: s, possOn: A.poss, possOff: B.poss || 0,
          onPct: A.poss / (A.poss + (B.poss || 0)), garb: garbPoss(o, T, (r) => rowHas(r, i)) };
        const d = (a, b, f) => (num(f(a)) && num(f(b)) ? f(a) - f(b) : null);
        R.aNOn = A.n; R.aNOff = B.n; R.aOOn = A.o; R.aDOn = A.d; R.rNOn = Ar.n; R.rNOff = Br.n;
        R.aOnOff = d(A, B, (x) => x.n); R.rOnOff = d(Ar, Br, (x) => x.n);
        R.aOnOffO = d(A, B, (x) => x.o); R.aOnOffD = d(B, A, (x) => x.d);
        R.rOnOffO = d(Ar, Br, (x) => x.o); R.rOnOffD = d(Br, Ar, (x) => x.d);
        R.luck = num(R.rOnOff) && num(R.aOnOff) ? R.rOnOff - R.aOnOff : null;
        R.tm3 = A.tm3; R.xtm3 = A.xtm3; R.op3 = A.op3; R.xop3 = A.xop3;
        R.tm3Luck = num(A.tm3) ? A.tm3 - A.xtm3 : null; R.op3Luck = num(A.op3) ? A.op3 - A.xop3 : null;
        R.expOnOff = d(A, B, (x) => x.exp); R.vsExp = num(R.aOnOff) && num(R.expOnOff) ? R.aOnOff - R.expOnOff : null;
        R.oppQ = d(A, B, (x) => x.qa);
        const b = bookerOf(pid, s); R.booker = num(b.b) ? b.b : o.booker[pid]; R.bookerO = b.o; R.bookerD = b.d; R.waa = b.w;
        R.onoff = S.mode === "raw" ? R.rOnOff : R.aOnOff;
        R.synOn = A.syn; R.synOnRaw = A.vsExp;
        const shared = T.roster.map((q, j) => [q, j]).filter(([q]) => q !== pid).map(([q, j]) => ({ p: q, v: pairFit(pid, q), poss: sum(o, T, (r) => rowHas(r, i) && rowHas(r, j))[0] }))
          .filter((x) => num(x.v) && x.poss >= 50);
        if (shared.length) { shared.sort((x, y) => y.v - x.v); R.bestFit = shared[0]; R.worstFit = shared[shared.length - 1]; R.bestFitV = shared[0].v; R.worstFitV = shared[shared.length - 1].v;
          R.avgFit = shared.reduce((a2, x) => a2 + x.v * x.poss, 0) / shared.reduce((a2, x) => a2 + x.poss, 0); }
        R.fitOn = A.fitOwn;
        out.push(R);
      });
    });
    const best = {}; out.forEach((R) => { if (!best[R.pid] || R.possOn > best[R.pid].possOn) best[R.pid] = R; });
    BEST[key] = best;
    return (RC[key] = out);
  }
  const prevRec = (R, o) => (o ? (BEST[rkey(R.season + o)] || {})[R.pid] : R);

  /* ------------------------------------------------------------ metric registry (graphic builder) */
  const MET = [
    ["aOnOff", "On/off net, luck-adjusted", "On/off", "num", (r) => r.aOnOff],
    ["rOnOff", "On/off net, raw", "On/off", "num", (r) => r.rOnOff],
    ["luck", "Shooting luck in on/off (raw − adj)", "On/off", "num", (r) => r.luck],
    ["aOnOffO", "Offensive on/off, luck-adj", "On/off", "num", (r) => r.aOnOffO],
    ["aOnOffD", "Defensive on/off, luck-adj (+ = better)", "On/off", "num", (r) => r.aOnOffD],
    ["rOnOffO", "Offensive on/off, raw", "On/off", "num", (r) => r.rOnOffO],
    ["rOnOffD", "Defensive on/off, raw (+ = better)", "On/off", "num", (r) => r.rOnOffD],
    ["synOnRaw", "His lineups vs 10-player expectation", "Synergy", "num", (r) => r.synOnRaw],
    ["fitOn", "Lineup fit of his on-court units (skills model, /100)", "Fit", "num", (r) => r.fitOn],
    ["avgFit", "Average predicted fit with his teammates (minutes-weighted)", "Fit", "num", (r) => r.avgFit],
    ["bestFitV", "Best predicted teammate fit", "Fit", "num", (r) => r.bestFitV],
    ["worstFitV", "Worst predicted teammate fit", "Fit", "num", (r) => r.worstFitV],
    ["expOnOff", "Expected on/off from the ten players (BOOKER)", "Synergy", "num", (r) => r.expOnOff],
    ["vsExp", "On/off vs expected", "Synergy", "num", (r) => r.vsExp],
    ["oppQ", "Opponent talent faced, on − off (BOOKER)", "Context", "num", (r) => r.oppQ],
    ["garb", "Share of his possessions in garbage time", "Context", "pct", (r) => r.garb],
    ["aNOn", "Net rtg ON court, luck-adj", "On / off court", "num", (r) => r.aNOn],
    ["aNOff", "Net rtg OFF court, luck-adj", "On / off court", "num", (r) => r.aNOff],
    ["rNOn", "Net rtg ON court, raw", "On / off court", "num", (r) => r.rNOn],
    ["rNOff", "Net rtg OFF court, raw", "On / off court", "num", (r) => r.rNOff],
    ["aOOn", "Off rtg ON court, luck-adj", "On / off court", "num", (r) => r.aOOn],
    ["aDOn", "Def rtg ON court, luck-adj", "On / off court", "num", (r) => r.aDOn],
    ["tm3", "Team 3P% with him on", "Shooting", "pct", (r) => r.tm3],
    ["xtm3", "Team xFG 3P% with him on", "Shooting", "pct", (r) => r.xtm3],
    ["tm3Luck", "Team 3P% above xFG (on)", "Shooting", "pp", (r) => r.tm3Luck],
    ["op3", "Opponent 3P% with him on", "Shooting", "pct", (r) => r.op3],
    ["xop3", "Opponent xFG 3P% with him on", "Shooting", "pct", (r) => r.xop3],
    ["op3Luck", "Opponent 3P% above xFG (on)", "Shooting", "pp", (r) => r.op3Luck],
    ["possOn", "Possessions on court", "Volume", "int", (r) => r.possOn],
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
  const opts = (sel) => { const groups = Array.from(new Set(MET.map((m) => m[2])));
    return groups.map((g) => `<optgroup label="${esc(g)}">${MET.filter((m) => m[2] === g)
      .map((m) => `<option value="${m[0]}" ${m[0] === sel ? "selected" : ""}>${esc(m[1])}</option>`).join("")}</optgroup>`).join(""); };
  const PRESETS = [
    ["raw", "Raw vs luck-adjusted on/off", { x: { m: "rOnOff", o: 0 }, y: { m: "aOnOff", o: 0 }, type: "scatter", ident: true, trend: false }],
    ["exp", "On/off: actual vs expected from the ten players", { x: { m: "expOnOff", o: 0 }, y: { m: "aOnOff", o: 0 }, type: "scatter", ident: true, trend: false }],
    ["fit", "Best vs worst teammate fit", { x: { m: "worstFitV", o: 0 }, y: { m: "bestFitV", o: 0 }, type: "scatter", ident: false, trend: false }],
    ["bk", "Luck-adjusted on/off vs BOOKER", { x: { m: "booker", o: 0 }, y: { m: "aOnOff", o: 0 }, type: "scatter", ident: false, trend: true }],
    ["od", "Offensive vs defensive on/off", { x: { m: "aOnOffO", o: 0 }, y: { m: "aOnOffD", o: 0 }, type: "scatter", ident: false, trend: false }],
    ["op3", "Opponent 3P%: actual vs xFG", { x: { m: "xop3", o: 0 }, y: { m: "op3", o: 0 }, type: "scatter", ident: true, trend: false }],
    ["yoy", "Last season vs this season", { x: { m: "aOnOff", o: -1 }, y: { m: "aOnOff", o: 0 }, type: "scatter", ident: true, trend: true }],
    ["top", "Top luck-adjusted on/off (bars)", { y: { m: "aOnOff", o: 0 }, x: { m: "rOnOff", o: 0 }, type: "bar" }],
    ["lucky", "Luckiest on/off (bars)", { y: { m: "luck", o: 0 }, x: { m: "rOnOff", o: 0 }, type: "bar" }],
    ["over", "On/off most above expected (bars)", { y: { m: "vsExp", o: 0 }, x: { m: "rOnOff", o: 0 }, type: "bar" }],
  ];

  /* ------------------------------------------------------------ shell */
  let chart = null;
  async function renderWowy() {
    const root = $("#wowy-root"); if (!root) return;
    const s = S.season;
    root.innerHTML = `<p class="note">Loading ${lab(s)}…</p>`;
    const need = [s]; if (S.view === "chart" && [S.x, S.y].some((a) => a.o)) need.push(s - 1);
    await Promise.all(need.map(load));
    const o = W[s];
    if (!ok(o)) { root.innerHTML = `<p class="note">${o ? "This season's lineup file is being rebuilt by the daily refresh; check back shortly." : `No WOWY data for ${lab(s)}.`}</p>`; return; }
    if (o.cal) CAL = o.cal;
    FIT = o.fit || null;
    need.forEach(recs);
    const V = META().validation || {}, teams = Object.keys(o.teams).sort();
    if (!o.teams[S.bTeam]) S.bTeam = teams[0];
    const vr = (k) => (V[k] ? V[k].r : null);
    root.innerHTML = `
      <p class="wy-dek"><b>With or without you, from real lineups.</b> <b>Luck-adjusted</b> credits every three at its
        <b>xFG</b> (BOOKER's shot model: location, corner vs above the break, catch-and-shoot vs pull-up, and the shooter's own
        skill from earlier games only) and every free throw at the shooter's FT%, so hot and cold shooting stops counting for
        or against whoever was on the floor. Twos stay as they are by default, because defenses really do control them.
        <b>Garbage time</b> (game already decided: leverage &lt; 0.15) is removed by default.
        ${vr("all_adj") != null ? `Backtest: luck-adjusted on/off predicts next season's on/off at r = ${vr("all_adj")} vs ${vr("all_raw")} raw;
        also adjusting twos is worse (${vr("all_all")}), and dropping garbage time doesn't make it more predictive (${vr("comp_adj")}), it just shows competitive minutes
        (${(V.all_adj.n || 0).toLocaleString()} player-seasons, ${(V.min_poss || 1500).toLocaleString()}+ possessions).` : ""}</p>
      <div class="ex-top wy-top">
        <div class="conf-toggle wy-views">${[["build", "Lineup builder"], ["duos", "Synergy"], ["combos", "Lineup rankings"], ["board", "Players"], ["chart", "Graphic builder"]]
          .map(([k, l]) => `<button data-wv="${k}" class="${S.view === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <label>Season <select id="wy-season">${SEASONS().map((v) => `<option value="${v}" ${v === s ? "selected" : ""}>${lab(v)}${v === LIVE ? " (so far)" : ""}</option>`).join("")}</select></label>
        <label>Shooting <select id="wy-mode">${[["adj", "Luck-adj (3s by xFG + FTs)"], ["all", "Luck-adj (all shots by xFG)"], ["raw", "Raw"]].map(([k, l]) => `<option value="${k}" ${S.mode === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="wy-chk"><input type="checkbox" id="wy-garb" ${S.garb ? "checked" : ""}> Remove garbage time</label>
      </div>
      <div id="wy-body"></div>
      <p class="note wy-foot">${o.xfg ? "Threes use the xFG model (walk-forward, shooter-specific)." : "xFG trains on earlier seasons' shot charts, so this season falls back to the shooter's 3P% (three seasons, shrunk to the league)."}
        ${o.ftLuck ? "Free throws: shooter's FT% (three seasons, shrunk)." : "No free-throw luck this season (the shooter feed starts in 2025-26)."}
        Garbage time: ${fx(100 * o.garbShare, 1)}% of possessions. Expected = ${fx(CAL.k, 2)} × (the five BOOKER ratings on the floor − the opponents' five) + home court ${fx(CAL.hca, 1)}, fit to this season's lineups.
        ± = one standard error (√(${fx(CAL.c, 0)} / poss), measured from the lineup data).
        Possessions = clock time / 28.8 s. ± ≈ one standard error (170 / √poss). Regular season. Updated ${esc((o.asOf || "").slice(0, 10))}.</p>`;
    $$("[data-wv]").forEach((b) => (b.onclick = () => { S.view = b.dataset.wv; renderWowy(); }));
    $("#wy-season").onchange = (e) => { const ns = +e.target.value; if (S.minPoss === defMin(S.season)) S.minPoss = defMin(ns); S.season = ns; S.on = []; S.off = []; renderWowy(); };
    $("#wy-mode").onchange = (e) => { S.mode = e.target.value; body(); };
    $("#wy-garb").onchange = (e) => { S.garb = e.target.checked; body(); };
    body();
  }
  const body = () => (S.view === "board" ? board() : S.view === "chart" ? builder() : S.view === "combos" ? combos() : S.view === "duos" ? duos() : lineupBuilder());
  const openP = (pid) => window.openPlayer && window.openPlayer(+pid);
  const last = (n) => { const s = String(n).replace(/ (Jr\.|Sr\.|II|III|IV)$/, ""); const p = s.split(" "); return p.length > 1 ? p.slice(1).join(" ") : s; };
  const cls = (v) => (num(v) ? (v > 0 ? "pos" : v < 0 ? "neg" : "") : "");
  const hexA = (h, a) => { h = (h || "#888888").replace("#", ""); return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`; };

  /* ------------------------------------------------------------ lineup builder */
  function lineupBuilder() {
    const o = W[S.season], teams = Object.keys(o.teams).sort(), T = o.teams[S.bTeam], nm = (p) => o.names[p] || p;
    const tot = sum(o, T);
    const share = T.roster.map((pid, i) => [pid, i, sum(o, T, (r) => rowHas(r, i))[0]]).sort((a, b) => b[2] - a[2]);
    S.on = S.on.filter((p) => T.roster.includes(p)); S.off = S.off.filter((p) => T.roster.includes(p));
    if (!S.on.length && !S.off.length && share.length > 1) S.on = [share[0][0], share[1][0]];
    const st = (p) => (S.on.includes(p) ? "on" : S.off.includes(p) ? "off" : "");
    $("#wy-body").innerHTML = `
      <div class="ex-top">
        <label>Team <select id="wy-bt">${teams.map((t) => `<option ${t === S.bTeam ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <span class="muted">Click a player to cycle <b class="wy-k on">ON</b> → <b class="wy-k off">OFF</b> → either. Two to four players ON shows every with/without split.</span>
        <button class="ex-tog" id="wy-clear">Clear</button>
      </div>
      <div class="wy-roster">${share.filter((x) => x[2] >= 10).map(([pid, , p]) => `<button class="wy-pl ${st(pid)}" data-p="${pid}">${esc(nm(pid))}<small>${Math.round(p).toLocaleString()} poss</small></button>`).join("")}</div>
      <div id="wy-res"></div>`;
    $("#wy-bt").onchange = (e) => { S.bTeam = e.target.value; S.on = []; S.off = []; lineupBuilder(); };
    $("#wy-clear").onclick = () => { S.on = []; S.off = []; $("#wy-res").innerHTML = ""; $$(".wy-pl").forEach((b) => b.classList.remove("on", "off")); };
    $$(".wy-pl").forEach((b) => (b.onclick = () => { const p = +b.dataset.p;
      if (S.on.includes(p)) { S.on = S.on.filter((x) => x !== p); S.off.push(p); }
      else if (S.off.includes(p)) S.off = S.off.filter((x) => x !== p);
      else { if (S.on.length >= 5) return; S.on.push(p); }
      lineupBuilder(); }));
    builderResult(o, T, tot);
  }
  // every on/off combination of the first four ON players (16 states max); OFF players off throughout
  function states(o, T) {
    const idx = (p) => T.roster.indexOf(p), on = S.on.map(idx), off = S.off.map(idx);
    const k = Math.min(on.length, 4), out = [];
    for (let m = (1 << k) - 1; m >= 0; m--) {
      const inn = on.filter((_, j) => j >= k || m & (1 << j)), out_ = on.filter((_, j) => j < k && !(m & (1 << j))).concat(off);
      const f = (r) => inn.every((i) => rowHas(r, i)) && out_.every((i) => !rowHas(r, i));
      const v = sum(o, T, f);
      out.push({ inn, out: out_, R: rates(o, v), Rr: rates(o, v, "raw"), garb: garbPoss(o, T, f), f });
    }
    return out;
  }
  function stateName(o, T, s, full) {
    const nm = (i) => (full ? o.names[T.roster[i]] : last(o.names[T.roster[i]]));
    const onN = S.on.map((p) => T.roster.indexOf(p));
    const a = s.inn.map(nm), b = s.out.filter((i) => onN.includes(i)).map(nm);
    if (!a.length) return onN.length > 1 ? "Neither" : "Without " + b.join(", ");
    return a.join(" + ") + (b.length ? ` without ${b.join(", ")}` : onN.length > 1 ? " together" : " on");
  }
  function builderResult(o, T, tot) {
    const el = $("#wy-res"); if (!S.on.length && !S.off.length) { el.innerHTML = ""; return; }
    const ST = states(o, T), team = rates(o, tot), nm = (p) => o.names[p] || p;
    const hdr = [S.on.length ? S.on.map((p) => nm(p)).join(" + ") : "", S.off.length ? "without " + S.off.map((p) => last(nm(p))).join(", ") : ""].filter(Boolean).join(" · ");
    const row = (s) => { const R = s.R; if (!(R.poss > 0)) return `<tr><td class="col-text">${esc(stateName(o, T, s))}</td><td colspan="10" class="muted">no possessions</td></tr>`;
      return `<tr><td class="col-text"><b>${esc(stateName(o, T, s))}</b></td><td>${Math.round(R.poss).toLocaleString()}</td>
        <td class="${cls(R.n)}">${sgn(R.n)}</td><td class="${cls(R.exp)}">${sgn(R.exp)}</td><td class="${cls(R.fit)}">${sgn(R.fit)}</td>
        <td class="${cls(R.vsExp)}"><b>${sgn(R.vsExp)}</b> <small class="muted">±${fx(R.se, 0)}</small></td>
        <td class="${cls(s.Rr.n)}">${sgn(s.Rr.n)}</td><td>${fx(R.o)}</td><td>${fx(R.d)}</td><td class="${cls(R.luck)}">${sgn(R.luck)}</td>
        <td>${show("pct", R.op3)} <small class="muted">${show("pct", R.xop3)}</small></td><td>${fx(100 * s.garb, 0)}%</td></tr>`; };
    const agg5 = {};
    T.lineups.forEach((r) => { if ((S.garb && r[5]) || !ST[0].f(r)) return; const k = r.slice(0, 5).join(",");
      const v = agg5[k] || (agg5[k] = new Float64Array(NV(o))); for (let j = 0; j < v.length; j++) v[j] += r[6 + j]; });
    const L5 = Object.entries(agg5).map(([k, v]) => ({ ids: k.split(",").map(Number), R: rates(o, v) })).sort((a, b) => b.R.poss - a.R.poss).slice(0, 12);
    el.innerHTML = `
      <div class="wy-head"><div><h3 class="ex-title">${esc(hdr)}</h3>
        <div class="ex-sub">${S.bTeam} · ${lab(S.season)} · ${esc(MODE_LAB[S.mode])}${S.garb ? " · garbage time removed" : ""} · team overall ${sgn(team.n)} (${Math.round(team.poss).toLocaleString()} poss)</div></div>
        <button class="ex-tog" id="wy-card">Download card (PNG)</button></div>
      ${pairBox(o, T)}${fitFinder(o)}
      <div class="table-scroll"><table class="grid wy-st"><thead><tr><th class="col-text">Who's on the floor</th><th>Poss</th><th>Net</th>
        <th title="What the ten players on the floor predict: BOOKER talent (calibrated) + home court + lineup fit, per 100">Expected</th>
        <th title="The lineup-fit part of Expected: own five's fit − opponents' five's fit (skills model)">of which fit</th>
        <th title="Net − expected: how these minutes did beyond the ten players' individual ratings (± one standard error)">vs expected</th>
        <th>Raw net</th><th>ORtg</th><th>DRtg</th><th title="Shooting luck: raw net − adjusted net">Luck</th><th title="Opponents' 3P% (xFG-expected in grey)">Opp 3P% <small>(xFG)</small></th><th>Garbage</th></tr></thead>
        <tbody>${ST.map(row).join("")}</tbody></table></div>
      <div class="wy-explain" id="wy-exp"></div>
      <div class="wy-pair"><div class="wy-pair-chart"><h3 class="sub-head">Net rating by state</h3><div class="wy-pcanvas"><canvas id="wy-pc"></canvas></div></div>
        <div><h3 class="sub-head">Most-used five-man lineups that match</h3><div class="table-scroll"><table class="grid wy-l5"><thead><tr><th class="col-text">Lineup</th><th>Poss</th><th>Net</th><th>Expected</th><th>vs exp</th></tr></thead>
        <tbody>${L5.map((x) => `<tr><td class="col-text">${x.ids.map((i) => esc(last(o.names[T.roster[i]]))).join(", ")}</td><td>${Math.round(x.R.poss)}</td>
          <td class="${cls(x.R.n)}">${sgn(x.R.n)}</td><td class="${cls(x.R.exp)}">${sgn(x.R.exp)}</td><td class="${cls(x.R.vsExp)}">${sgn(x.R.vsExp)}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">none</td></tr>`}</tbody></table></div></div></div>`;
    $("#wy-exp").innerHTML = explain(o, T, ST, team);
    $("#wy-card").onclick = () => card(o, T, ST, team, hdr);
    drawStates(o, T, ST);
  }
  let pchart = null;
  function drawStates(o, T, ST) {
    if (pchart) pchart.destroy();
    const col = TCOL()[S.bTeam] || "#555", X = ST.filter((s) => s.R.poss > 0);
    pchart = new Chart($("#wy-pc"), { type: "bar",
      data: { labels: X.map((s) => [stateName(o, T, s), `${Math.round(s.R.poss)} poss`]),
        datasets: [{ label: "Net per 100", data: X.map((s) => s.R.n), backgroundColor: X.map((s, i) => hexA(col, Math.max(0.25, 0.95 - 0.18 * i))), borderWidth: 0, order: 2 },
          { label: "Expected (ten players)", data: X.map((s) => s.R.exp), type: "line", showLine: false, pointStyle: "line", pointRadius: 16, pointBorderWidth: 3, borderColor: "#222", backgroundColor: "#222", order: 1 }] },
      options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: true, labels: { boxWidth: 10, font: { size: 11 } } },
        tooltip: { callbacks: { label: (t) => `${t.dataset.label}: ${sgn(t.raw)}` } } },
        scales: { y: { title: { display: true, text: "Net per 100" }, grid: { color: "#ececec" } }, x: { grid: { display: false }, ticks: { font: { size: 10.5 } } } } } });
  }
  // league-wide best / worst fits for the first ON player (trade ideas)
  function fitFinder(o) {
    if (!FIT || !S.on.length) return "";
    const p0 = S.on[0], recsS = recs(S.season).filter((r) => r.possOn >= 150 && r.pid !== p0);
    const seen = new Set(), L = [];
    recsS.sort((a, b) => b.possOn - a.possOn).forEach((r) => { if (seen.has(r.pid)) return; seen.add(r.pid); const v = pairFit(p0, r.pid); if (num(v)) L.push({ r, v }); });
    if (!L.length) return "";
    L.sort((a, b) => b.v - a.v);
    const li = (x) => `<li><b>${esc(x.r.name)}</b> <small class="muted">${x.r.team}</small> <span class="${cls(x.v)}">${sgn(x.v, 2)}</span>
      <small class="muted">${fitDrivers(p0, x.r.pid, 1, Math.sign(x.v)).map((d) => esc(d.txt)).join("")}</small></li>`;
    const nm = last(o.names[p0] || p0);
    return `<details class="wy-finder"><summary>Who fits best with ${esc(nm)}, league-wide (predicted fit per 100 when sharing the floor)</summary>
      <div class="wy-fcols"><div><h4>Best fits</h4><ol>${L.slice(0, 10).map(li).join("")}</ol></div><div><h4>Worst fits</h4><ol>${L.slice(-8).reverse().map(li).join("")}</ol></div></div></details>`;
  }
  // the pair-synergy headline for the ON players (every pair among them)
  function pairBox(o, T) {
    if (S.on.length < 2) return "";
    const all = pairSyn(o, T, S.bTeam, 1), nm = (p) => last(o.names[p] || p), out = [];
    for (let i = 0; i < S.on.length; i++) for (let j = i + 1; j < S.on.length; j++) {
      const a = S.on[i], b = S.on[j], x = all.find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a)); if (!x) continue;
      const flip = x.a !== a, rA = flip ? [x.rt[0], x.rt[2], x.rt[1], x.rt[3]] : x.rt, ps = flip ? [x.ps[0], x.ps[2], x.ps[1], x.ps[3]] : x.ps;
      const thin = Math.min(...ps) < 150;
      const pf = pairFit(a, b), dr = fitDrivers(a, b);
      if (num(pf)) out.push(`<div class="wy-syn"><div class="wy-syn-n ${cls(pf)}">${sgn(pf, 2)}<small>predicted fit / 100</small></div>
        <div><b>${esc(nm(a))} × ${esc(nm(b))} fit</b> (from their ${FIT.skillSeason - 1}-${String(FIT.skillSeason).slice(2)} skill profiles): sharing the floor is worth <b>${sgn(pf, 2)}</b> per 100 beyond their individual ratings.
        Biggest drivers: ${dr.map((d) => `${esc(d.txt)} (${sgn(d.v, 2)})`).join(", ")}. This is the part that held up out of sample (see the note below), and it is already inside “Expected”.</div></div>`);
      out.push(`<div class="wy-syn"><div class="wy-syn-n ${cls(x.syn)}">${sgn(x.syn)}<small>observed pair synergy ± ${fx(x.se, 0)}</small></div>
        <div><b>${esc(nm(a))} × ${esc(nm(b))}</b>: ${esc(nm(a))}'s lineups run <b>${sgn(rA[0])}</b> vs expectation with ${esc(nm(b))} on and <b>${sgn(rA[1])}</b> with him off,
        so ${esc(nm(b))} adds <b>${sgn(rA[0] - rA[1])}</b> to them beyond the ratings. Without ${esc(nm(a))}, ${esc(nm(b))}'s lineups run ${sgn(rA[2])} vs ${sgn(rA[3])} when neither plays
        (${sgn(rA[2] - rA[3])}). The difference, <b>${sgn(x.syn)}</b>, is what they did <i>together</i> beyond both ratings${thin ? "; one of the four splits is under 150 possessions" : ""}.
        ${Math.abs(x.syn) < 2 * x.se ? `That's inside the noise (± ${fx(x.se, 0)}).` : `That's outside the usual noise (± ${fx(x.se, 0)}), but see the note below.`}</div></div>`);
    }
    const V = (META().validation || {}).synergy;
    return out.length ? `<div class="wy-synbox">${out.join("")}<p class="note">${fitNote()} ${synNote(V)}</p></div>` : "";
  }
  const fitNote = () => `<b>Lineup fit</b> is a latent model: each player's skill profile (last season's shooting, rim pressure, creation, passing, usage, off-ball gravity, size, defense)
    maps to a small vector, and two teammates' fit is the interaction of their vectors, learned from every stint 2018-19 to 2025-26.
    Pre-registered walk-forward test (learn on earlier seasons, test on the next): it explains real lineup results in all six held-out seasons,
    pooled β = 0.52 [0.46, 0.59] (shown already scaled by that β). Same-type redundancy hurts (two high-usage players, two off-ball-gravity players, two primary passers, two bigs);
    high usage next to off-ball gravity / shooting, rim pressure with interior defense, and creators with passers help. Opponent matchup terms did not hold up and are not used.`;
  const synNote = (V) => V && V.n ? `Backtest: pair synergy measured this way does not repeat. Across ${V.n.toLocaleString()} teammate pairs (2014-15 to 2025-26, 150+ possessions in every split)
    a pair's synergy one season has r = ${V.yoy_r} with the same pair's next season, and still ~0 for pairs with 1,000+ possessions in every split. Read it as what happened, not as fit that will carry forward;
    the part that does carry forward is the expectation (who was on the floor).` : "";
  // plain-English explanation of each state against its expectation, then the biggest gap
  function explain(o, T, ST, team) {
    const X = ST.filter((s) => s.R.poss >= 25);
    if (!X.length) return "";
    const nmS = (s) => stateName(o, T, s, false), lux = S.mode !== "raw";
    const lines = X.map((s) => { const R = s.R, bits = [];
      bits.push(`<b>${esc(nmS(s))}</b> (${Math.round(R.poss).toLocaleString()} poss): <b>${sgn(R.n)}</b> per 100 against an expected <b>${sgn(R.exp)}</b>
        (${esc(S.bTeam)} five ${sgn(R.qf)}, opponents ${sgn(R.qa)}, lineup fit ${sgn(R.fitOwn)} vs ${sgn(R.fitOpp)}) → <b>${sgn(R.vsExp)}</b> vs expectation, ± ${fx(R.se, 0)}${Math.abs(R.vsExp) < R.se ? " (within noise)" : ""}`);
      if (lux && Math.abs(R.luck) >= 1.5 && num(R.op3)) bits.push(`shooting luck ${R.luck > 0 ? "flattered" : "hurt"} the raw number by ${fx(Math.abs(R.luck))} (opponents ${show("pct", R.op3)} from three vs ${show("pct", R.xop3)} xFG; ${esc(S.bTeam)} ${show("pct", R.tm3)} vs ${show("pct", R.xtm3)}), already removed`);
      bits.push(`offense ${fx(R.o)}, defense ${fx(R.d)} (team ${fx(team.o)} / ${fx(team.d)})`);
      if (s.garb >= 0.08) bits.push(`${fx(100 * s.garb, 0)}% garbage time${S.garb ? ", removed" : ", included"}`);
      return `<li>${bits.join("; ")}.</li>`; });
    let why = "";
    const srt = X.slice().sort((a, b) => b.R.n - a.R.n), best = srt[0], worst = srt[srt.length - 1];
    if (X.length >= 2 && best !== worst) {
      const d = best.R.n - worst.R.n, dE = best.R.exp - worst.R.exp, dS = best.R.vsExp - worst.R.vsExp;
      const se = Math.sqrt(best.R.se ** 2 + worst.R.se ** 2), dOpp = worst.R.qa - best.R.qa;
      why = `<p><b>“${esc(nmS(best))}” (${sgn(best.R.n)}) vs “${esc(nmS(worst))}” (${sgn(worst.R.n)}), a ${fx(d)}-point gap:</b>
        <b>${sgn(dE)}</b> of it is expected from who was on the floor${Math.abs(dOpp) >= 1 ? ` (mostly the opponents: ${sgn(best.R.qa)} vs ${sgn(worst.R.qa)}, ${dOpp > 0 ? "benches vs starters" : "starters vs benches"})` : ""},
        and <b>${sgn(dS)}</b> is beyond expectation, ${Math.abs(dS) > 1.5 * se ? `bigger than this season's noise (± ${fx(se, 0)}), though gaps beyond expectation like this have not repeated the next season` : `inside the noise (± ${fx(se, 0)}) for these samples`}.</p>`;
    }
    return `<ul>${lines.join("")}</ul>${why}`;
  }

  /* ------------------------------------------------------------ synergy (duos) */
  function duos() {
    const o = W[S.season], teams = Object.keys(o.teams).sort(), nm = (p) => o.names[p] || p;
    let L = [];
    (S.dTeam ? [S.dTeam] : teams).forEach((t) => (L = L.concat(pairSyn(o, o.teams[t], t, S.dMin))));
    L.forEach((x) => (x.fit = pairFit(x.a, x.b)));
    const key = { syn: (x) => x.syn, z: (x) => x.syn / x.se, both: (x) => x.ps[0], tog: (x) => x.rt[0], fit: (x) => (num(x.fit) ? x.fit : -99) }[S.dSort];
    L.sort((a, b) => S.dDir * (key(a) - key(b)));
    const th = (k, l, t) => `<th class="sortable-h${S.dSort === k ? " on" : ""}" data-dk="${k}" ${t ? `title="${t}"` : ""}>${l}${S.dSort === k ? (S.dDir < 0 ? " ▾" : " ▴") : ""}</th>`;
    const V = (META().validation || {}).synergy;
    $("#wy-body").innerHTML = `
      <p class="wy-dek">Each pair's four splits (together, each without the other, neither), all measured <b>against what the ten players on the floor predict</b>.
        Pair synergy = (together − A alone) − (B alone − neither): what they did together beyond both ratings, the part an additive model can't see.</p>
      <p class="note">${fitNote()}</p><p class="note wy-warn">Observed synergy: ${synNote(V)}</p>
      <div class="ex-top">
        <label>Team <select id="wy-dt"><option value="">All</option>${teams.map((t) => `<option ${t === S.dTeam ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Min poss in every split <input id="wy-dmin" type="number" step="25" min="0" value="${S.dMin}" style="width:80px"></label>
        <span class="muted">${L.length.toLocaleString()} pairs · click one to open it in the builder</span>
      </div>
      <div class="table-scroll"><table class="grid wy-dtable"><thead><tr><th>#</th><th class="col-text">Pair</th><th>Team</th>${th("both", "Together<br><small>poss</small>")}
        ${th("tog", "Together<br><small>vs exp</small>")}<th>A alone<br><small>vs exp</small></th><th>B alone<br><small>vs exp</small></th><th>Neither<br><small>vs exp</small></th>
        ${th("fit", "Predicted fit", "Skills fit model (validated out of sample); already part of each split's expectation")}${th("syn", "Observed synergy")}${th("z", "z", "observed synergy ÷ standard error")}</tr></thead>
        <tbody>${L.slice(0, 300).map((x, i) => `<tr class="clickable" data-t="${x.team}" data-a="${x.a}" data-b="${x.b}"><td class="muted">${i + 1}</td>
          <td class="col-text"><b>${esc(last(nm(x.a)))}</b> × <b>${esc(last(nm(x.b)))}</b></td><td>${x.team}</td><td>${Math.round(x.ps[0]).toLocaleString()}</td>
          ${x.rt.map((v) => `<td class="${cls(v)}">${sgn(v)}</td>`).join("")}<td class="${cls(x.fit)}"><b>${sgn(x.fit, 2)}</b> <small class="muted">${fitDrivers(x.a, x.b, 1, Math.sign(x.fit || 0)).map((d) => esc(d.txt)).join("")}</small></td><td class="${cls(x.syn)}"><b>${sgn(x.syn)}</b> <small class="muted">±${fx(x.se, 0)}</small></td><td>${sgn(x.syn / x.se, 1)}</td></tr>`).join("")}</tbody></table></div>`;
    $("#wy-dt").onchange = (e) => { S.dTeam = e.target.value; duos(); };
    $("#wy-dmin").onchange = (e) => { S.dMin = Math.max(1, +e.target.value || 1); duos(); };
    $$(".wy-dtable th[data-dk]").forEach((h) => (h.onclick = () => { const k = h.dataset.dk; if (S.dSort === k) S.dDir = -S.dDir; else { S.dSort = k; S.dDir = -1; } duos(); }));
    $$(".wy-dtable tbody tr").forEach((tr) => (tr.onclick = () => { S.bTeam = tr.dataset.t; S.on = [+tr.dataset.a, +tr.dataset.b]; S.off = []; S.view = "build"; renderWowy(); }));
  }

  /* ------------------------------------------------------------ lineup rankings */
  function combos() {
    const o = W[S.season], teams = Object.keys(o.teams).sort(), N = S.comboN, A = {};
    const subsets = (arr, k) => { const out = []; const go = (st, acc) => { if (acc.length === k) { out.push(acc.slice()); return; } for (let i = st; i < arr.length; i++) { acc.push(arr[i]); go(i + 1, acc); acc.pop(); } }; go(0, []); return out; };
    (S.cAll ? teams : [S.bTeam]).forEach((t) => { o.teams[t].lineups.forEach((r) => { if (S.garb && r[5]) return;
      subsets(r.slice(0, 5).sort((a, b) => a - b), N).forEach((c) => { const k = t + "|" + c.join(","); const v = A[k] || (A[k] = new Float64Array(NV(o))); for (let j = 0; j < v.length; j++) v[j] += r[6 + j]; }); }); });
    const rows = Object.entries(A).map(([k, v]) => { const [t, ids] = k.split("|"); const T = o.teams[t], I = ids.split(",").map(Number);
      return { t, ids: I, T, R: rates(o, v), Rr: rates(o, v, "raw"), fit: groupFit(I.map((j) => T.roster[j])) }; })
      .filter((x) => x.R.poss >= S.comboMin);
    const key = { net: (x) => x.R.n, raw: (x) => x.Rr.n, poss: (x) => x.R.poss, o: (x) => x.R.o, d: (x) => -x.R.d, luck: (x) => x.R.luck, exp: (x) => x.R.exp, vs: (x) => x.R.vsExp, z: (x) => x.R.vsExp / x.R.se, fit: (x) => x.fit }[S.cSort] || ((x) => x.R.vsExp / x.R.se);
    rows.sort((a, b) => S.cDir * (key(a) - key(b)));
    const th = (k, l, t) => `<th class="sortable-h${S.cSort === k ? " on" : ""}" data-ck="${k}" ${t ? `title="${t}"` : ""}>${l}${S.cSort === k ? (S.cDir < 0 ? " ▾" : " ▴") : ""}</th>`;
    $("#wy-body").innerHTML = `
      <div class="ex-top">
        <label>Team <select id="wy-ct" ${S.cAll ? "disabled" : ""}>${teams.map((t) => `<option ${t === S.bTeam ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="wy-chk"><input type="checkbox" id="wy-call" ${S.cAll ? "checked" : ""}> All teams</label>
        <div class="conf-toggle">${[2, 3, 4, 5].map((n) => `<button data-cn="${n}" class="${n === N ? "on" : ""}">${n}-man</button>`).join("")}</div>
        <label>Min poss <input id="wy-cmin" type="number" step="25" min="0" value="${S.comboMin}" style="width:80px"></label>
        <span class="muted">${rows.length.toLocaleString()} combos · click one to open it in the builder</span>
      </div>
      <div class="table-scroll"><table class="grid wy-ctable"><thead><tr><th>#</th><th class="col-text">Players</th>${S.cAll ? "<th>Team</th>" : ""}${th("poss", "Poss")}${th("net", "Net")}${th("raw", "Raw")}
        ${th("o", "ORtg")}${th("d", "DRtg", "sorted best (lowest) first")}${th("luck", "Luck")}${th("fit", "Fit", "Predicted lineup fit of these players (skills model)")}${th("exp", "Expected")}${th("vs", "vs exp")}${th("z", "z", "vs expected ÷ its standard error")}</tr></thead>
        <tbody>${rows.slice(0, 300).map((x, i) => `<tr class="clickable" data-t="${x.t}" data-ids="${x.ids.map((j) => x.T.roster[j]).join(",")}"><td class="muted">${i + 1}</td>
          <td class="col-text">${x.ids.map((j) => esc(last(o.names[x.T.roster[j]]))).join(", ")}</td>${S.cAll ? `<td>${x.t}</td>` : ""}<td>${Math.round(x.R.poss).toLocaleString()}</td>
          <td class="${cls(x.R.n)}"><b>${sgn(x.R.n)}</b></td><td class="${cls(x.Rr.n)}">${sgn(x.Rr.n)}</td><td>${fx(x.R.o)}</td><td>${fx(x.R.d)}</td>
          <td class="${cls(x.R.luck)}">${sgn(x.R.luck)}</td><td class="${cls(x.fit)}">${sgn(x.fit, 2)}</td><td class="${cls(x.R.exp)}">${sgn(x.R.exp)}</td><td class="${cls(x.R.vsExp)}">${sgn(x.R.vsExp)} <small class="muted">±${fx(x.R.se, 0)}</small></td><td class="${cls(x.R.vsExp)}">${sgn(x.R.vsExp / x.R.se, 1)}</td></tr>`).join("")}</tbody></table></div>`;
    $("#wy-ct").onchange = (e) => { S.bTeam = e.target.value; combos(); };
    $("#wy-call").onchange = (e) => { S.cAll = e.target.checked; combos(); };
    $$("[data-cn]").forEach((b) => (b.onclick = () => { S.comboN = +b.dataset.cn; S.comboMin = { 2: 100, 3: 75, 4: 50, 5: 40 }[S.comboN]; combos(); }));
    $("#wy-cmin").onchange = (e) => { S.comboMin = Math.max(0, +e.target.value || 0); combos(); };
    $$(".wy-ctable th[data-ck]").forEach((h) => (h.onclick = () => { const k = h.dataset.ck; if (S.cSort === k) S.cDir = -S.cDir; else { S.cSort = k; S.cDir = -1; } combos(); }));
    $$(".wy-ctable tbody tr").forEach((tr) => (tr.onclick = () => { S.bTeam = tr.dataset.t; S.on = tr.dataset.ids.split(",").map(Number).slice(0, 4); S.off = []; S.view = "build"; renderWowy(); }));
  }

  /* ------------------------------------------------------------ player leaderboard */
  function board() {
    const raw = S.mode === "raw";
    const cols = [
      ["name", "Player", "text"], ["team", "Team", "text"], ["possOn", "Poss on", "int"],
      [raw ? "rNOn" : "aNOn", "Net on", "s"], [raw ? "rNOff" : "aNOff", "Net off", "s"], ["onoff", "On/off", "s", "Net on − net off"],
      [raw ? "rOnOffO" : "aOnOffO", "Off", "s", "Offensive rating on − off"], [raw ? "rOnOffD" : "aOnOffD", "Def", "s", "Points allowed off − on (+ = better defense on court)"],
      [raw ? "aOnOff" : "rOnOff", raw ? "Adj on/off" : "Raw on/off", "s"], ["luck", "Luck", "s", "Raw on/off − luck-adjusted"],
      ["expOnOff", "Exp on/off", "s", "On/off expected from the ten players on the floor (teammates + opponents)"], ["vsExp", "vs exp", "s", "On/off − expected"],
      ["fitOn", "Fit on", "s", "Average lineup fit of his on-court units (skills model)"], ["bestFitV", "Best fit", "fit", "Teammate he fits best with (skills fit model, per 100 when they share the floor)"], ["worstFitV", "Worst fit", "fit", "Teammate he fits worst with (skills fit model)"],
      ["op3Luck", "Opp 3P vs xFG", "pp"], ["garb", "Garbage", "pct", "Share of his minutes in garbage time"], ["booker", "BOOKER", "s", "BOOKER isolated impact /100"],
    ];
    if (!cols.some((c) => c[0] === S.sort)) S.sort = "onoff";
    const q = S.q.toLowerCase();
    const R = recs(S.season).filter((r) => r.possOn >= S.minPoss && (!S.team || r.team === S.team) && (!q || r.name.toLowerCase().includes(q)));
    const c = cols.find((x) => x[0] === S.sort), txt = c && c[2] === "text";
    R.sort((a, b) => { const A = a[S.sort], B = b[S.sort]; if (txt) return S.dir * String(A).localeCompare(String(B));
      if (!num(A) || !num(B)) return num(A) ? -1 : num(B) ? 1 : 0; return S.dir * (A - B); });
    const teams = Object.keys(W[S.season].teams).sort();
    const nmP = (p) => last((W[S.season].names || {})[p] || p);
    const cell = (r, [k, , kind]) => kind === "fit" ? `<td class="col-text ${cls(r[k])}">${r[k === "bestFitV" ? "bestFit" : "worstFit"] ? `${sgn(r[k])} <small>${esc(nmP(r[k === "bestFitV" ? "bestFit" : "worstFit"].p))}</small>` : "—"}</td>`
      : kind === "text" ? `<td class="col-text">${k === "name" ? `<b>${esc(r[k])}</b>` : esc(r[k])}</td>`
      : `<td class="${kind === "s" && k !== "luck" ? cls(r[k]) : ""}">${show(kind === "s" ? "num" : kind, r[k], kind === "s")}</td>`;
    $("#wy-body").innerHTML = `
      <div class="wy-bar"><label>Team <select id="wy-team"><option value="">All</option>${teams.map((t) => `<option ${t === S.team ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Min poss on <input id="wy-min" type="number" step="50" min="0" value="${S.minPoss}" style="width:80px"></label>
        <input id="wy-q" placeholder="filter players…" value="${esc(S.q)}" autocomplete="off"><span class="muted">${R.length} rows · click a row to open him in the lineup builder</span></div>
      <div class="table-scroll"><table class="grid wy-table"><thead><tr><th>#</th>${cols.map(([k, l, kind, t]) =>
        `<th class="${kind === "text" ? "col-text " : ""}sortable-h${S.sort === k ? " on" : ""}" data-k="${k}" ${t ? `title="${esc(t)}"` : ""}>${l}${S.sort === k ? (S.dir < 0 ? " ▾" : " ▴") : ""}</th>`).join("")}</tr></thead>
        <tbody>${R.slice(0, 400).map((r, i) => `<tr class="clickable" data-pid="${r.pid}" data-t="${r.team}"><td class="muted">${i + 1}</td>${cols.map((c) => cell(r, c)).join("")}</tr>`).join("")}</tbody></table></div>`;
    $("#wy-team").onchange = (e) => { S.team = e.target.value; board(); };
    $("#wy-min").onchange = (e) => { S.minPoss = Math.max(0, +e.target.value || 0); board(); };
    $$(".wy-table th[data-k]").forEach((th) => (th.onclick = () => { const k = th.dataset.k;
      if (S.sort === k) S.dir = -S.dir; else { S.sort = k; S.dir = cols.find((x) => x[0] === k)[2] === "text" ? 1 : -1; } board(); }));
    $$(".wy-table tbody tr").forEach((tr) => (tr.onclick = () => { S.bTeam = tr.dataset.t; S.on = [+tr.dataset.pid]; S.off = []; S.view = "build"; renderWowy(); }));
    const qi = $("#wy-q"); qi.oninput = () => { S.q = qi.value; const p = qi.selectionStart; board(); const n = $("#wy-q"); n.focus(); n.setSelectionRange(p, p); };
  }

  /* ------------------------------------------------------------ graphic builder */
  function builder() {
    const axis = (k, nm) => `<label class="ex-ax"><span>${nm}</span><span class="ex-pair"><select id="wy-${k}">${opts(S[k].m)}</select>
      <select id="wy-${k}o" class="ex-off" title="which season"><option value="0" ${!S[k].o ? "selected" : ""}>same yr</option><option value="-1" ${S[k].o === -1 ? "selected" : ""}>prev yr</option></select></span></label>`;
    const tog = (k, l) => `<button class="ex-tog${S[k] ? " on" : ""}" data-tg="${k}">${l}</button>`;
    const names = Array.from(new Set(recs(S.season).map((r) => r.name))).sort(), teams = Object.keys(W[S.season].teams).sort();
    $("#wy-body").innerHTML = `
      <div class="ex-top">
        <label class="ex-pre">Preset <select id="wy-pre"><option value="">choose…</option>${PRESETS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select></label>
        <div class="conf-toggle"><button data-ty="scatter" class="${S.type === "scatter" ? "on" : ""}">Scatter</button><button data-ty="bar" class="${S.type === "bar" ? "on" : ""}">Bars</button></div>
        <label>Team <select id="wy-team"><option value="">All</option>${teams.map((t) => `<option ${t === S.team ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Min poss on <input id="wy-min" type="number" step="50" min="0" value="${S.minPoss}" style="width:80px"></label>
        ${S.type === "bar" ? `<label>Show top <select id="wy-n">${[10, 15, 20, 30, 50].map((n) => `<option ${n === S.topN ? "selected" : ""}>${n}</option>`).join("")}</select></label>
          <label class="wy-chk"><input type="checkbox" id="wy-bot" ${S.bottom ? "checked" : ""}> bottom instead</label>` : ""}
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
          <button class="ex-tog" id="wy-png">Download PNG</button></span>
      </div>
      <figure class="ex-fig">
        <figcaption><h3 class="ex-title" id="wy-title"></h3><div class="ex-sub" id="wy-sub"></div><div class="ex-legend" id="wy-legend"></div></figcaption>
        <div class="ex-canvas"><canvas id="wy-canvas"></canvas></div>
        <div class="ex-src"><span id="wy-stats"></span><span>Source: BOOKER · luck-adjusted WOWY</span></div>
      </figure>`;
    $("#wy-pre").onchange = (e) => { const P = PRESETS.find((p) => p[0] === e.target.value); if (!P) return; Object.assign(S, JSON.parse(JSON.stringify(P[2])), { hl: [], size: "" }); renderWowy(); };
    $$("[data-ty]").forEach((b) => (b.onclick = () => { S.type = b.dataset.ty; builder(); }));
    $("#wy-team").onchange = (e) => { S.team = e.target.value; draw(); };
    $("#wy-min").onchange = (e) => { S.minPoss = Math.max(0, +e.target.value || 0); draw(); };
    if ($("#wy-n")) $("#wy-n").onchange = (e) => { S.topN = +e.target.value; draw(); };
    if ($("#wy-bot")) $("#wy-bot").onchange = (e) => { S.bottom = e.target.checked; draw(); };
    ["x", "y"].forEach((k) => { if (!$(`#wy-${k}`)) return;
      $(`#wy-${k}`).onchange = (e) => { S[k] = { m: e.target.value, o: S[k].o }; draw(); };
      $(`#wy-${k}o`).onchange = (e) => { S[k].o = +e.target.value; renderWowy(); }; });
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
  function ramp(p, a) {
    const lo = [50, 110, 180], mid = [205, 205, 205], hi = [200, 40, 40];
    const t = Math.max(0, Math.min(1, p)), q = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5, A = t < 0.5 ? lo : mid, B = t < 0.5 ? mid : hi;
    return `rgba(${A.map((x, i) => Math.round(x + (B[i] - x) * q)).join(",")},${a})`;
  }
  function draw() {
    const bar = S.type === "bar";
    const hl = S.hl.map((h) => h.toLowerCase()), isHl = (r) => hl.length && hl.some((h) => r.R.name.toLowerCase().includes(h));
    let P = recs(S.season).filter((R) => R.possOn >= S.minPoss && (!S.team || R.team === S.team))
      .map((R) => ({ R, x: bar ? 0 : val(S.x.m, R, S.x.o), y: val(S.y.m, R, S.y.o), k: S.cm === "metric" ? val(S.c, R) : null, z: S.size ? val(S.size, R) : null }))
      .filter((p) => num(p.y) && (bar || num(p.x)));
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
      const hlRows = P.filter(isHl); P = P.slice(0, S.topN); hlRows.forEach((h) => { if (!P.includes(h)) P.push(h); });
      $(".ex-canvas").style.height = Math.max(260, 26 * P.length + 60) + "px";
      chart = new Chart($("#wy-canvas"), { type: "bar",
        data: { labels: P.map((p) => `${p.R.name} (${p.R.team})`), datasets: [{ data: P.map((p) => p.y), backgroundColor: P.map((p) => (hl.length && !isHl(p) ? "rgba(180,180,180,.5)" : fill(p))), borderWidth: 0 }] },
        options: { indexAxis: "y", maintainAspectRatio: false, animation: false,
          plugins: { legend: { display: false }, tooltip: { callbacks: { title: (t) => title(P[t[0].dataIndex]), label: (t) => `${YL}: ${show(ky, P[t.dataIndex].y, true)}` } } },
          scales: { x: { title: { display: true, text: YL, font: { weight: "600" } }, ticks: { callback: tick(ky) }, grid: { color: "#ececec" } }, y: { ticks: { autoSkip: false, font: { size: 11 } }, grid: { display: false } } },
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
      const guides = { id: "wyguides", beforeDatasetsDraw(c) { if (!S.avg || !n) return;
        const g = c.ctx, a = c.chartArea, X = c.scales.x.getPixelForValue(mx), Y = c.scales.y.getPixelForValue(my);
        g.save(); g.strokeStyle = "rgba(0,0,0,.35)"; g.setLineDash([3, 3]); g.lineWidth = 1;
        if (X >= a.left && X <= a.right) { g.beginPath(); g.moveTo(X, a.top); g.lineTo(X, a.bottom); g.stroke(); }
        if (Y >= a.top && Y <= a.bottom) { g.beginPath(); g.moveTo(a.left, Y); g.lineTo(a.right, Y); g.stroke(); }
        g.restore(); } };
      const labels = { id: "wylabels", afterDatasetsDraw(c) {
        const g = c.ctx, meta = c.getDatasetMeta(0), placed = [];
        g.save(); g.font = "600 11px " + Chart.defaults.font.family; g.textBaseline = "middle";
        const hit = (b) => placed.some((p) => b.x < p.x + p.w && b.x + b.w > p.x && b.y < p.y + p.h && b.y + b.h > p.y);
        [...lbl].forEach((i) => { const pt = meta.data[i]; if (!pt) return;
          const t = R[i].R.name, w = g.measureText(t).width + 4, h = 13, off = rad(R[i]) + 3;
          const cand = [[pt.x + off, pt.y - h / 2], [pt.x - off - w, pt.y - h / 2], [pt.x - w / 2, pt.y - off - h], [pt.x - w / 2, pt.y + off]];
          const spot = cand.map(([x, y]) => ({ x, y, w, h })).find((b) => !hit(b) && b.x > c.chartArea.left - 2 && b.x + b.w < c.chartArea.right + 30);
          if (!spot && !isHl(R[i])) return;
          const b = spot || { x: cand[0][0], y: cand[0][1], w, h }; placed.push(b);
          g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(b.x, b.y, b.w, b.h); g.fillStyle = "#222"; g.fillText(t, b.x + 2, b.y + h / 2); });
        g.restore(); } };
      chart = new Chart($("#wy-canvas"), { data: { datasets: ds }, plugins: [guides, labels],
        options: { maintainAspectRatio: false, animation: false, layout: { padding: { right: 24, top: 6 } },
          plugins: { legend: { display: false }, tooltip: { filter: (t) => t.datasetIndex === 0, callbacks: { title: (t) => title(R[t[0].dataIndex]),
            label: (t) => { const p = R[t.dataIndex]; return [`${XL}: ${show(kx, p.x, true)}`, `${YL}: ${show(ky, p.y, true)}`, `Possessions on: ${Math.round(p.R.possOn).toLocaleString()}`]; } } } },
          scales: { x: { title: { display: true, text: XL, font: { weight: "600" } }, ticks: { callback: tick(kx) }, grid: { color: "#ececec" } },
                    y: { title: { display: true, text: YL, font: { weight: "600" } }, ticks: { callback: tick(ky) }, grid: { color: "#ececec" } } },
          onClick: (e, els) => { const el = els.find((x) => x.datasetIndex === 0); if (el) openP(R[el.index].R.pid); } } });
      stats = n ? `r = ${rr.toFixed(2)}${S.ident ? ` · mean |y − x| ${show(ky, P.reduce((a, p) => a + Math.abs(p.y - p.x), 0) / n)}` : ""}` : "No rows match.";
    }
    $("#wy-title").textContent = bar ? `${S.bottom ? "Lowest" : "Highest"} ${M[S.y.m].label.toLowerCase()}` : `${YL} vs. ${XL}`;
    $("#wy-sub").textContent = [lab(S.season), S.team || "all teams", `${S.minPoss.toLocaleString()}+ possessions`, MODE_LAB[S.mode], S.garb ? "no garbage time" : "", `${n.toLocaleString()} players`].filter(Boolean).join(" · ");
    $("#wy-legend").innerHTML = S.cm === "metric" && ks.length ? `<span>${esc(M[S.c].label)}</span><span class="ex-ramp"><i>${show(M[S.c].kind, ks[0])}</i><b></b><i>${show(M[S.c].kind, ks[ks.length - 1])}</i></span>` : "";
    $("#wy-stats").textContent = stats;
  }

  /* ------------------------------------------------------------ PNG exports */
  const FONT = () => (window.Chart && Chart.defaults.font.family) || "Helvetica, Arial, sans-serif";
  const SITE = "reece236.github.io/BOOKER";
  function save(c, name) { const a = document.createElement("a"); a.download = name; a.href = c.toDataURL("image/png"); a.click(); }
  function png() {                                    // chart + baked-in title/subtitle/source
    if (!chart) return;
    const src = chart.canvas, pad = 28, head = 78, foot = 34, r = src.width / src.clientWidth;
    const c = document.createElement("canvas"); c.width = src.width + 2 * pad * r; c.height = src.height + (head + foot) * r;
    const g = c.getContext("2d"); g.fillStyle = "#fbf9f4"; g.fillRect(0, 0, c.width, c.height); g.scale(r, r); const F = FONT();
    g.fillStyle = "#111"; g.font = `800 22px ${F}`; g.fillText($("#wy-title").textContent, pad, 36);
    g.fillStyle = "#777"; g.font = `13px ${F}`; g.fillText($("#wy-sub").textContent, pad, 58);
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(src, pad * r, head * r); g.scale(r, r);
    g.fillStyle = "#888"; g.font = `11px ${F}`; const y = head + src.height / r + 22;
    g.fillText($("#wy-stats").textContent, pad, y); g.textAlign = "right"; g.font = `700 11px ${F}`; g.fillText(`BOOKER · ${SITE}`, src.width / r + pad, y);
    save(c, `booker_wowy_${S.season}_${S.y.m}${S.type === "bar" ? "" : "_vs_" + S.x.m}.png`);
  }
  function wrap(g, text, x, y, w, lh, draw = true) {
    const words = String(text).split(/\s+/); let line = "", yy = y;
    words.forEach((wd) => { const t = line ? line + " " + wd : wd; if (g.measureText(t).width > w && line) { if (draw) g.fillText(line, x, yy); line = wd; yy += lh; } else line = t; });
    if (line && draw) g.fillText(line, x, yy); return yy + lh;
  }
  function logo(t) { return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = `assets/logos/${t}.svg`; }); }
  // shareable lineup card: team band + logo, every state's net (bar) with the talent mark, the why
  async function card(o, T, ST, team, hdr) {
    const X = ST.filter((s) => s.R.poss > 0), F = FONT(), col = TCOL()[S.bTeam] || "#333";
    const Wd = 1200, pad = 48, rowH = 66, r = 2;
    const why = [$(".wy-syn div:last-child") ? $(".wy-syn div:last-child").innerText : "", $("#wy-exp p") ? $("#wy-exp p").innerText : ""].filter(Boolean).join("  ");
    const meas = document.createElement("canvas").getContext("2d"); meas.font = `17px ${F}`;
    const whyH = why ? wrap(meas, why, 0, 0, Wd - 2 * pad, 25, false) : 0;
    const H = 190 + X.length * rowH + 40 + whyH + 70;
    const c = document.createElement("canvas"); c.width = Wd * r; c.height = H * r;
    const g = c.getContext("2d"); g.scale(r, r);
    g.fillStyle = "#fbf9f4"; g.fillRect(0, 0, Wd, H);
    g.fillStyle = col; g.fillRect(0, 0, Wd, 12);
    const lg = await logo(S.bTeam); if (lg) g.drawImage(lg, Wd - pad - 90, 34, 90, 90);
    g.fillStyle = "#111"; g.font = `800 36px ${F}`; const yT = wrap(g, hdr, pad, 74, Wd - 2 * pad - 120, 40);
    g.fillStyle = "#666"; g.font = `17px ${F}`;
    g.fillText(`${S.bTeam} · ${lab(S.season)} · ${MODE_LAB[S.mode]}${S.garb ? " · garbage time removed" : ""}`, pad, yT + 4);
    g.fillText(`Team overall ${sgn(team.n)} per 100 (${Math.round(team.poss).toLocaleString()} possessions)`, pad, yT + 28);
    const vals = X.flatMap((s) => [s.R.n, s.R.exp]).filter(num), m = Math.max(8, ...vals.map(Math.abs)) * 1.12;
    const x0 = pad + 470, bw = Wd - pad - x0 - 100, zx = x0 + bw / 2, sc = (v) => (v / m) * (bw / 2);
    const y0 = Math.max(190, yT + 60);
    g.strokeStyle = "#bbb"; g.lineWidth = 1; g.beginPath(); g.moveTo(zx, y0 - 8); g.lineTo(zx, y0 + X.length * rowH - 12); g.stroke();
    X.forEach((s, i) => {
      const R = s.R, yc = y0 + i * rowH + rowH / 2 - 10;
      g.textAlign = "left"; g.fillStyle = "#111"; g.font = `700 20px ${F}`; g.fillText(stateName(o, T, s), pad, yc - 2);
      g.fillStyle = "#777"; g.font = `14px ${F}`;
      g.fillText(`${Math.round(R.poss).toLocaleString()} poss · ORtg ${fx(R.o)} · DRtg ${fx(R.d)}${S.mode !== "raw" ? ` · raw ${sgn(s.Rr.n)}` : ""} · expected ${sgn(R.exp)} · vs exp ${sgn(R.vsExp)} ±${fx(R.se, 0)}`, pad, yc + 20);
      g.fillStyle = hexA(col, R.n >= 0 ? 0.92 : 0.5); const w = sc(R.n); g.fillRect(w >= 0 ? zx : zx + w, yc - 17, Math.abs(w), 32);
      if (num(R.exp)) { g.fillStyle = "#111"; g.fillRect(zx + sc(R.exp) - 2, yc - 23, 4, 44); }
      g.fillStyle = "#111"; g.font = `800 26px ${F}`; g.fillText(sgn(R.n), x0 + bw + 16, yc + 9);
    });
    let y = y0 + X.length * rowH + 4;
    g.fillStyle = "#777"; g.font = `13px ${F}`; g.textAlign = "left";
    g.fillText("Bar = net per 100 possessions.   Black tick = expected from the ten players on the floor (BOOKER, calibrated, + home court).", pad, y);
    y += 36; g.fillStyle = "#222"; g.font = `17px ${F}`; if (why) wrap(g, why, pad, y, Wd - 2 * pad, 25);
    g.fillStyle = "#999"; g.font = `13px ${F}`; g.fillText("Luck-adjusted: threes at xFG (shot + shooter), free throws at FT%. Noise ≈ ±170/√poss.", pad, H - 28);
    g.textAlign = "right"; g.fillStyle = col; g.font = `800 16px ${F}`; g.fillText(`BOOKER · ${SITE}`, Wd - pad, H - 28);
    save(c, `booker_lineup_${S.bTeam}_${S.season}_${S.on.map((p) => last(o.names[p])).join("_")}.png`.replace(/[^\w.-]+/g, ""));
  }

  window.renderWowy = renderWowy;
  load(LIVE);
})();
