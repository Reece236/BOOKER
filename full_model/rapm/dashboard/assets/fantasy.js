/* BOOKER Fantasy: H2H 8-category league (FG%, FT%, 3PM, REB, AST, STL, BLK, PTS).
 *
 * FX (pure engine, unit-testable in node):
 *   totals(p)            season totals = per-game line x projected games
 *   zscores(P, opts)     per-category z on season totals over the draftable pool; FG%/FT% use
 *                        volume-weighted impact (makes - league% x attempts)
 *   auction(P, z, ...)   dollars = 1 + (money left - open slots) x (z - z_repl)+ / sum over the
 *                        top `open slots` players -- recomputed on the undrafted pool after every
 *                        pick, which is what makes the values dynamic (inflation built in)
 *   weeks(games)         Monday-Sunday fantasy weeks from the real schedule, team games per week
 *   weekLine / matchup   expected weekly category lines and P(win) per category (normal approx
 *                        with per-game overdispersion); simulate() draws from the same model
 * UI: Setup -> Draft (auction or snake) -> Season (matchups, standings, rosters, free agents,
 * trades). State lives in localStorage; export/import as JSON.
 */
(function () {
  "use strict";
  const CATS = ["fg", "ft", "tpm", "reb", "ast", "stl", "blk", "pts"];
  const CAT_LABEL = { fg: "FG%", ft: "FT%", tpm: "3PM", reb: "REB", ast: "AST", stl: "STL", blk: "BLK", pts: "PTS" };
  // per-game variance / mean (overdispersion vs Poisson) for counting cats; pct cats use binomial x OD
  const DISP = { tpm: 1.4, reb: 2.4, ast: 2.2, stl: 1.1, blk: 1.3, pts: 7.0 };
  const PCT_OD = 1.3;

  /* ------------------------------------------------------------------ engine */
  const FX = {
    CATS, CAT_LABEL,
    totals(p) {
      const g = p.g;
      return { g, fgm: p.fgm * g, fga: p.fga * g, ftm: p.ftm * g, fta: p.fta * g, tpm: p.tpm * g,
               reb: p.reb * g, ast: p.ast * g, stl: p.stl * g, blk: p.blk * g, pts: p.pts * g };
    },
    zscores(P, poolSize) {
      const T = P.map((p) => FX.totals(p));
      let pool = P.map((_, i) => i).sort((a, b) => T[b].pts - T[a].pts).slice(0, poolSize);
      let Z = null;
      for (let it = 0; it < 3; it++) {
        const sum = (f) => pool.reduce((s, i) => s + f(T[i]), 0);
        const lgFG = sum((t) => t.fgm) / Math.max(1, sum((t) => t.fga));
        const lgFT = sum((t) => t.ftm) / Math.max(1, sum((t) => t.fta));
        const raw = T.map((t) => ({ fg: t.fgm - lgFG * t.fga, ft: t.ftm - lgFT * t.fta, tpm: t.tpm, reb: t.reb,
                                    ast: t.ast, stl: t.stl, blk: t.blk, pts: t.pts }));
        const mu = {}, sd = {};
        CATS.forEach((c) => {
          const v = pool.map((i) => raw[i][c]);
          mu[c] = v.reduce((a, b) => a + b, 0) / v.length;
          sd[c] = Math.sqrt(v.reduce((a, b) => a + (b - mu[c]) ** 2, 0) / Math.max(1, v.length - 1)) || 1;
        });
        Z = raw.map((r) => { const z = {}; CATS.forEach((c) => (z[c] = (r[c] - mu[c]) / sd[c])); return z; });
        const tot = Z.map((z) => CATS.reduce((s, c) => s + z[c], 0));
        pool = P.map((_, i) => i).sort((a, b) => tot[b] - tot[a]).slice(0, poolSize);
      }
      return Z;
    },
    zsum(z, w) { return CATS.reduce((s, c) => s + (w ? w[c] : 1) * z[c], 0); },
    /* dollars for the AVAILABLE players: `avail` = indices, `slots` open roster spots league-wide,
       `money` league-wide dollars left. Returns {i: dollars}. */
    auction(Z, avail, slots, money, w) {
      const out = {};
      if (!avail.length || slots <= 0) { avail.forEach((i) => (out[i] = 0)); return out; }
      const sc = avail.map((i) => [i, FX.zsum(Z[i], w)]).sort((a, b) => b[1] - a[1]);
      const k = Math.min(slots, sc.length);
      const repl = sc[Math.min(k, sc.length - 1)][1];
      let tot = 0;
      for (let j = 0; j < k; j++) tot += Math.max(0, sc[j][1] - repl);
      const pot = Math.max(0, money - slots);
      sc.forEach(([i, s], j) => {
        const v = Math.max(0, s - repl);
        out[i] = (j < k ? 1 : 0) + (tot > 0 ? pot * v / tot : 0);
      });
      return out;
    },
    weeks(games, season) {
      const g = games.filter((x) => x.season === season && x.type !== "P");
      if (!g.length) return [];
      const d0 = new Date(g.reduce((m, x) => (x.date < m ? x.date : m), g[0].date) + "T12:00:00Z");
      const mon = new Date(d0); mon.setUTCDate(d0.getUTCDate() - ((d0.getUTCDay() + 6) % 7));
      const W = [];
      g.forEach((x) => {
        const d = new Date(x.date + "T12:00:00Z");
        const k = Math.floor((d - mon) / (7 * 864e5));
        if (!W[k]) {
          const s = new Date(mon); s.setUTCDate(mon.getUTCDate() + 7 * k);
          const e = new Date(s); e.setUTCDate(s.getUTCDate() + 6);
          W[k] = { start: s.toISOString().slice(0, 10), end: e.toISOString().slice(0, 10), games: {}, dates: {} };
        }
        [x.home, x.away].forEach((t) => { W[k].games[t] = (W[k].games[t] || 0) + 1; (W[k].dates[t] = W[k].dates[t] || []).push(x.date); });
      });
      return W.filter(Boolean).map((w, i) => ({ ...w, n: i + 1 }));
    },
    /* Weekly team line. opts.actual = {pid: [[date, min, fgm, fga, ftm, fta, tpm, reb, ast, stl, blk, pts]]},
       opts.last = last date with real results: games on/before it count as REAL (fixed, no
       variance); later games in the week are PROJECTED (players listed out in opts.out get 0).
       opts.starts(pid, date) -> bool limits both real and projected games to days the player was
       in the starting lineup (bench and IR games do not count). L.R = the real part alone. */
    weekLine(players, week, opts) {
      const o = opts || {};
      const L = { fgm: 0, fga: 0, ftm: 0, fta: 0, tpm: 0, reb: 0, ast: 0, stl: 0, blk: 0, pts: 0, gp: 0,
                  rgp: 0, pfga: 0, pfta: 0, v: { tpm: 0, reb: 0, ast: 0, stl: 0, blk: 0, pts: 0 }, R: {} };
      const K = ["fgm", "fga", "ftm", "fta", "tpm", "reb", "ast", "stl", "blk", "pts"];
      K.forEach((k) => (L.R[k] = 0));
      players.forEach((p) => {
        const st = o.starts ? (d) => o.starts(p.pid, d) : () => true;
        let rem = week.games[p.t] || 0;
        if (o.last && week.dates) {
          rem = (week.dates[p.t] || []).filter((d) => d > o.last && st(d)).length;
          (o.actual && o.actual[p.pid] || []).forEach((r) => {
            if (r[0] < week.start || r[0] > week.end || r[0] > o.last || !st(r[0])) return;
            K.forEach((k, j) => { L[k] += r[j + 2]; L.R[k] += r[j + 2]; }); L.gp += 1; L.rgp += 1;
          });
        } else if (o.starts && week.dates) rem = (week.dates[p.t] || []).filter(st).length;
        const gp = (o.out && o.out[p.pid]) ? 0 : rem * Math.min(1, p.g / 82);
        L.gp += gp;
        K.forEach((k) => (L[k] += p[k] * gp));
        L.pfga += p.fga * gp; L.pfta += p.fta * gp;
        Object.keys(DISP).forEach((k) => (L.v[k] += DISP[k] * p[k] * gp));
      });
      return L;
    },
    catDist(L, c) {          // mean, sd of a team's weekly category value
      if (c === "fg" || c === "ft") {
        const m = c === "fg" ? L.fgm : L.ftm, a = c === "fg" ? L.fga : L.fta;
        const p = a > 0 ? m / a : 0;
        const pa = L.pfga == null ? a : (c === "fg" ? L.pfga : L.pfta);     // only projected shots are uncertain
        return [p, a > 0 ? Math.sqrt(PCT_OD * p * (1 - p) * Math.max(pa, 0) / (a * a)) + 1e-6 : 0.05];
      }
      return [L[c], Math.sqrt(Math.max(L.v[c], 1e-6))];
    },
    ncdf(x) { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const d = 0.3989423 * Math.exp(-x * x / 2);
              const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
              return x > 0 ? 1 - p : p; },
    matchup(LA, LB) {
      const r = {};
      CATS.forEach((c) => {
        const [ma, sa] = FX.catDist(LA, c), [mb, sb] = FX.catDist(LB, c);
        const s = Math.sqrt(sa * sa + sb * sb) || 1e-6;
        r[c] = { a: ma, b: mb, pA: FX.ncdf((ma - mb) / s) };
      });
      return r;
    },
    /* P(win the matchup) from the per-category P(win): Poisson-binomial over the 8 categories,
       a 4-4 split counts as half a win. m = matchup() output; skip = categories to ignore. */
    matchProb(m) {
      let dp = [1];
      CATS.forEach((c) => {
        const p = m[c].pA, nx = new Array(dp.length + 1).fill(0);
        dp.forEach((v, k) => { nx[k] += v * (1 - p); nx[k + 1] += v * p; });
        dp = nx;
      });
      const n = CATS.length, half = n / 2;
      return dp.reduce((s, v, k) => s + (k > half ? v : k === half ? 0.5 * v : 0), 0);
    },
    /* lineup slots; eligibility from the single listed position (flex adds wing SG/SF and big PF/C) */
    SLOTS: ["PG", "SG", "SF", "PF", "C", "G", "F", "UTIL", "UTIL", "UTIL"],
    /* eligibility: ESPN list (e.g. "PG,SG") when present; otherwise the listed position, plus wing
       SG/SF and big PF/C adjacency when flex is on (adjacency never applies to ESPN-listed players) */
    elig(pos, flex, list) {
      const s = new Set(["UTIL"]), B = ["PG", "SG", "SF", "PF", "C"];
      const L = list ? String(list).split(",").map((x) => x.trim().toUpperCase()).filter((x) => B.includes(x)) : [];
      if (L.length) L.forEach((x) => s.add(x));
      else {
        ({ PG: ["PG"], SG: ["SG"], SF: ["SF"], PF: ["PF"], C: ["C"] }[pos] || []).forEach((x) => s.add(x));
        if (flex) ({ SG: ["SF"], SF: ["SG"], PF: ["C"], C: ["PF"] }[pos] || []).forEach((x) => s.add(x));
      }
      if (s.has("PG") || s.has("SG")) s.add("G");
      if (s.has("SF") || s.has("PF")) s.add("F");
      return s;
    },
    slotIdx(pos, flex, list) { const e = FX.elig(pos, flex, list); return FX.SLOTS.map((s, j) => (e.has(s) ? j : -1)).filter((j) => j >= 0); },
    /* best legal lineup: cands [{pid, pos, v, e?}] -> array over SLOTS of pid|null. Sets of players that
       can fill distinct slots form a transversal matroid, so greedy by value with an augmenting-path
       check (Kuhn) is exactly optimal. */
    bestLineup(cands, flex) {
      const n = FX.SLOTS.length, own = new Array(n).fill(-1);
      const E = cands.map((c) => c.e || FX.slotIdx(c.pos, flex));
      const order = cands.map((_, i) => i).sort((a, b) => cands[b].v - cands[a].v);
      const aug = (i, seen) => {
        for (const j of E[i]) {
          if (seen[j]) continue; seen[j] = 1;
          if (own[j] < 0 || aug(own[j], seen)) { own[j] = i; return true; }
        }
        return false;
      };
      let filled = 0;
      for (const i of order) { if (filled >= n) break; if (aug(i, [])) filled++; }
      return own.map((i) => (i < 0 ? null : cands[i].pid));
    },
    gauss(rng) { let u = 0, v = 0; while (u === 0) u = rng(); while (v === 0) v = rng();
                 return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); },
    simulate(LA, LB, rng) {
      const res = { a: {}, b: {}, wA: 0, wB: 0, t: 0 };
      CATS.forEach((c) => {
        const [ma, sa] = FX.catDist(LA, c), [mb, sb] = FX.catDist(LB, c);
        const dec = c === "fg" || c === "ft" ? 3 : 0;
        const xa = +Math.max(0, ma + sa * FX.gauss(rng)).toFixed(dec), xb = +Math.max(0, mb + sb * FX.gauss(rng)).toFixed(dec);
        res.a[c] = xa; res.b[c] = xb;
        if (xa > xb) res.wA++; else if (xb > xa) res.wB++; else res.t++;
      });
      return res;
    },
    roundRobin(n, nWeeks) {      // circle method; odd n -> bye (-1)
      const ids = Array.from({ length: n }, (_, i) => i);
      if (n % 2) ids.push(-1);
      const m = ids.length, rounds = [];
      let arr = ids.slice();
      for (let r = 0; r < m - 1; r++) {
        const pairs = [];
        for (let i = 0; i < m / 2; i++) {
          const a = arr[i], b = arr[m - 1 - i];
          if (a !== -1 && b !== -1) pairs.push(r % 2 ? [b, a] : [a, b]);
        }
        rounds.push(pairs);
        arr = [arr[0], arr[m - 1], ...arr.slice(1, m - 1)];
      }
      return Array.from({ length: nWeeks }, (_, w) => rounds[w % rounds.length]);
    },
    mulberry(seed) { return function () { seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; },
  };
  if (typeof module !== "undefined") module.exports = FX;
  if (typeof document === "undefined") return;     // node: engine only
  window.FX = FX;

  /* ------------------------------------------------------------------ state */
  const KEY = "booker_fantasy_v1";
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let S = null, P = [], Z = [], ZG = [], byPid = {}, WEEKS = [], ACT = {}, LAST = null, INJ = {}, CBS = {}, GLEFT = {};
  let PLAYS = {}, OPP = {}, DATES = [], ACTD = {}, TODAY = null, OUTH = null, EL = [], GAMES = [];
  let M = {};                                   // per-render memo (lineups, lines, weights)
  const fresh = () => (M = {});
  const memo = (k, f) => (k in M ? M[k] : (M[k] = f()));

  function defaults() {
    return { v: 2, phase: "setup", teams: 10, budget: 200, roster: 13, ir: 1, posFlex: true, autoMy: true, mode: "auction", my: 0,
             names: Array.from({ length: 12 }, (_, i) => (i === 0 ? "My Team" : `Team ${i + 1}`)),
             punt: [], picks: [], rosters: null, schedule: null, results: {}, week: 1,
             playoffTeams: 4, playoffWeeks: 3, log: [], seed: 7, irl: null, lineup: null, lu: {} };
  }
  /* v1 -> v2: lineup slots + IR. Starters are auto-assigned (ensureLineups), IR starts empty, and
     weeks already scored from real box scores are re-scored with starters-only totals. */
  function migrate(s) {
    if (!s || typeof s !== "object") return null;
    if (s.v === 1) {
      s.v = 2; s.ir = 1; s.posFlex = true; s.autoMy = true; s.irl = null; s.lineup = null; s.lu = {};
      Object.keys(s.results || {}).forEach((k) => { if (s.results[k].every((g) => g.r.real)) delete s.results[k]; });
    }
    return s.v === 2 ? s : null;
  }
  function load() { try { return migrate(JSON.parse(localStorage.getItem(KEY))) || defaults(); } catch (e) { return defaults(); } }
  function save() { localStorage.setItem(KEY, JSON.stringify(S)); fresh(); }

  function init() {
    const D = window.BOOKER;
    if (!D || !D.fantasy) return false;
    P = D.fantasy.players.slice();
    P.forEach((p, i) => (byPid[p.pid] = i));
    WEEKS = FX.weeks(D.games || [], D.fantasy.season);
    ACT = D.fantasy.actual || {}; LAST = D.fantasy.lastActual || null; INJ = D.fantasy.injuries || {};
    CBS = D.fantasy.injCbs || {};          // {pid: [status, injury, returnDate|null, outSeason 0/1, updated]}
    Object.entries(ACT).forEach(([pid, rows]) => (ACTD[pid] = new Set(rows.map((r) => r[0]))));
    // schedule by day: who plays, opponent, and "today" = first date with an unplayed game
    const G = GAMES = (D.games || []).filter((x) => x.season === D.fantasy.season && x.type !== "P");
    G.forEach((x) => {
      (PLAYS[x.date] = PLAYS[x.date] || new Set()).add(x.home).add(x.away);
      OPP[x.date] = OPP[x.date] || {}; OPP[x.date][x.home] = "vs " + x.away; OPP[x.date][x.away] = "@" + x.home;
    });
    DATES = Object.keys(PLAYS).sort();
    DATES.forEach((d) => PLAYS[d].forEach((t) => (GLEFT[t] = GLEFT[t] || []).push(d)));    // team game dates
    const un = G.filter((x) => x.hPts == null && (!LAST || x.date > LAST)).map((x) => x.date).sort();
    TODAY = un[0] || DATES[DATES.length - 1] || new Date().toISOString().slice(0, 10);
    // an OUT listing holds through the end of the week after the last box score (matches outMap)
    if (LAST) {
      const h = new Date(LAST + "T12:00:00Z"); h.setUTCDate(h.getUTCDate() + 7);
      const hs = h.toISOString().slice(0, 10), w = WEEKS.find((x) => x.start <= hs && x.end >= hs);
      OUTH = w ? w.end : hs;
    }
    S = load();
    recomputeZ();
    ensureLineups();
    return true;
  }
  function recomputeZ() {
    Z = FX.zscores(P, S.teams * S.roster);
    ZG = FX.zscores(P.map((p) => ({ ...p, g: 1 })), S.teams * S.roster);      // per-game z, for start/sit
    EL = P.map((p) => FX.slotIdx(p.pos, S.posFlex !== false, eligOf(p)));
    fresh();
  }

  /* ------------------------------------------------------------------ derived */
  const nT = () => S.teams;
  function rosters() {
    if (S.rosters) return S.rosters;
    const R = Array.from({ length: nT() }, () => []);
    S.picks.forEach((k) => R[k.team].push(k.pid));
    return R;
  }
  function spent(t) { return S.picks.filter((k) => k.team === t).reduce((s, k) => s + (k.price || 0), 0); }
  function owned() { const o = {}; rosters().forEach((r, t) => r.forEach((pid) => (o[pid] = t))); return o; }
  function weights(team) { return memo("w" + team, () => weightsRaw(team)); }
  function weightsRaw(team) {
    // punts are yours: they apply to your team and the generic board, not to the other teams
    const w = {}; CATS.forEach((c) => (w[c] = S.punt.includes(c) && (team == null || team === S.my) ? 0 : 1));
    if (team == null) return w;
    const R = rosters()[team];
    if (!R.length) return w;
    // category need: compare this team's per-player z in each category to its overall per-player z;
    // weak categories get up to +40%, strong ones down to -40% (punts stay 0)
    const zs = {}; CATS.forEach((c) => (zs[c] = R.reduce((s, pid) => s + Z[byPid[pid]][c], 0) / R.length));
    const avg = CATS.filter((c) => w[c] > 0).reduce((s, c) => s + zs[c], 0) / Math.max(1, CATS.filter((c) => w[c] > 0).length);
    CATS.forEach((c) => { if (w[c] > 0) w[c] = Math.min(1.4, Math.max(0.6, 1 - 0.35 * (zs[c] - avg))); });
    return w;
  }
  function values() {
    const own = owned();
    const avail = P.map((_, i) => i).filter((i) => own[P[i].pid] == null);
    const slots = nT() * S.roster - S.picks.length;
    const money = nT() * S.budget - S.picks.reduce((s, k) => s + (k.price || 0), 0);
    const base = FX.auction(Z, P.map((_, i) => i), nT() * S.roster, nT() * S.budget, weights(null));
    const live = FX.auction(Z, avail, slots, money, weights(null));
    const fit = FX.auction(Z, avail, slots, money, weights(S.my));
    return { base, live, fit, avail, slots, money };
  }
  function maxBid(t) {
    const open = S.roster - rosters()[t].length;
    return open <= 0 ? 0 : S.budget - spent(t) - (open - 1);
  }
  function snakeTeam() {
    const k = S.picks.length, r = Math.floor(k / nT()), i = k % nT();
    return r % 2 ? nT() - 1 - i : i;
  }

  /* ------------------------------------------------------------------ lineups + IR */
  const flex = () => S.posFlex !== false;
  const irList = (t) => (S.irl && S.irl[t]) || [];
  const active = (t) => { const ir = irList(t); return S.rosters[t].filter((pid) => !ir.includes(pid)); };
  const injStatus = (pid) => (INJ[pid] ? String(INJ[pid][0]).toLowerCase() : "");
  const espnOut = (pid) => injStatus(pid).startsWith("out");
  const cbs = (pid) => CBS[pid] || null;
  const cbsOutOn = (pid, d) => { const v = CBS[pid]; return !!v && (+v[3] === 1 || (!!v[2] && v[2] > d)); };   // CBS: out before return date / for season
  const isGTD = (pid) => { const v = CBS[pid]; return !!v && /game.?time/i.test(v[0]); };
  const irEligible = (pid) => espnOut(pid) || cbsOutOn(pid, TODAY);
  // unavailable on d: ESPN OUT (near term, through OUTH) or CBS return date still ahead / out for season
  const isOut = (pid, d) => (espnOut(pid) && !!OUTH && d <= OUTH) || cbsOutOn(pid, d);
  function availShare(i) {                 // share of the team's remaining games he's expected to be back for
    const pid = P[i].pid, v = CBS[pid]; if (!v) return 1;
    if (+v[3] === 1) return 0;
    if (!v[2]) return 1;
    const G = (GLEFT[P[i].t] || []).filter((d) => d >= TODAY);
    return G.length ? G.filter((d) => d >= v[2]).length / G.length : 1;
  }
  const D_CBS_ASOF = () => (window.BOOKER && window.BOOKER.fantasy.injCbsAsOf ? ` as of ${window.BOOKER.fantasy.injCbsAsOf}` : "");
  const eligOf = (p) => (S && S.espn && S.espn.elig && S.espn.elig[p.pid]) || p.elig;      // imported ESPN league positions win
  const posLabel = (p) => (eligOf(p) ? String(eligOf(p)).replace(/,/g, "/") : p.pos);
  const mdy = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  function injText(pid) {                  // "out until ~Nov 20 (Foot)", "out for season (Knee)", ...
    const v = CBS[pid];
    if (v && +v[3] === 1) return `out for season${v[1] ? ` (${v[1]})` : ""}`;
    if (v && v[2] && v[2] > TODAY) return `out until ~${mdy(v[2])}${v[1] ? ` (${v[1]})` : ""}`;
    return "";
  }
  const pname = (pid) => (byPid[pid] != null ? P[byPid[pid]].n : String(pid));
  function dayValue(i, w) { return Math.max(0.1, 10 + FX.zsum(ZG[i], w)); }   // per-game weighted z, shifted positive
  /* who can start for team t on date d, with a reason for anyone who can't */
  function dayCands(t, d) {
    return memo(`c${t}|${d}`, () => {
      const w = weights(t), past = !!LAST && d <= LAST;
      return active(t).map((pid) => {
        const i = byPid[pid]; if (i == null) return null;
        const p = P[i]; let v = dayValue(i, w), why = "", tag = "";
        if (!PLAYS[d] || !PLAYS[d].has(p.t)) why = "no game";
        else if (past) { if (!ACTD[pid] || !ACTD[pid].has(d)) why = "did not play"; }
        else if (isOut(pid, d)) why = cbsOutOn(pid, d) ? `injured: ${injText(pid) || "out"}` : "injured (OUT)";
        else if (isGTD(pid) && d <= (OUTH || TODAY)) tag = "GTD";
        if (!why && !tag && d <= (OUTH || "")) {
          const st = injStatus(pid);
          if (st === "doubtful") { v *= 0.5; tag = "doubtful"; }
          else if (st === "questionable" || st === "dtd" || st.startsWith("day")) { v *= 0.85; tag = st === "questionable" ? "questionable" : "day-to-day"; }
        }
        return { pid, pos: p.pos, e: EL[i], v, why, tag, opp: OPP[d] && OPP[d][p.t] };
      }).filter(Boolean);
    });
  }
  const optimalFor = (t, d) => memo(`o${t}|${d}`, () => FX.bestLineup(dayCands(t, d).filter((c) => !c.why), flex()));
  function seasonLineup(t, keep) {         // default slots by season value (ignores the schedule)
    const w = weights(t);
    const cands = active(t).map((pid) => ({ pid, pos: P[byPid[pid]].pos, e: EL[byPid[pid]], v: dayValue(byPid[pid], w) + (keep && keep.includes(pid) ? 100 : 0) }));
    return FX.bestLineup(cands, flex());
  }
  /* your lineup on date d: what you set for that day; otherwise the best lineup (auto-start on) or
     your most recent lineup carried forward. Other teams always start their best lineup. */
  function lineupFor(t, d) {
    if (t !== S.my) return optimalFor(t, d);
    const L = (S.lu && S.lu[t]) || {};
    if (L[d]) return L[d];
    if (S.autoMy) return optimalFor(t, d);
    const prev = Object.keys(L).filter((k) => k < d).sort().pop();
    return prev ? L[prev] : (S.lineup && S.lineup[t]) || seasonLineup(t);
  }
  const startSet = (t, d) => memo(`s${t}|${d}`, () => new Set(lineupFor(t, d).filter((x) => x != null)));
  function ensureLineups() {
    if (!S.rosters) return;
    if (!S.irl) S.irl = S.rosters.map(() => []);
    if (!S.lu) S.lu = {};
    S.irl = S.irl.map((ir, t) => ir.filter((pid) => S.rosters[t].includes(pid)));
    const ok = (t) => { const a = new Set(active(t)); return (pid) => (pid != null && a.has(pid) ? pid : null); };
    S.lineup = S.rosters.map((_, t) => {            // keep legal starters, refill empty slots from the bench
      const L = S.lineup && S.lineup[t], a = active(t);
      const valid = Array.isArray(L) && L.length === FX.SLOTS.length && L.every((pid) => pid == null || a.includes(pid));
      if (valid && L.filter((x) => x != null).length >= Math.min(FX.SLOTS.length, a.length)) return L;
      return seasonLineup(t, (L || []).filter((pid) => a.includes(pid)));
    });
    Object.keys(S.lu).forEach((t) => Object.keys(S.lu[t]).forEach((d) => { if (d >= TODAY) S.lu[t][d] = S.lu[t][d].map(ok(+t)); }));
    fresh();
  }

  /* ------------------------------------------------------------------ render */
  const fmt = (v, d = 1) => (v == null || isNaN(v) ? "-" : (+v).toFixed(d));
  const zcell = (z) => `<td class="${z > 0.5 ? "pos" : z < -0.5 ? "neg" : ""}">${fmt(z, 1)}</td>`;
  let board = { sort: "live", q: "", hideTaken: true, nominee: null };
  let tradeSel = { a: 0, b: 1, A: [], B: [] };

  function render() {
    const root = $("#fx-root");
    if (!root) return;
    if (!P.length && !init()) { root.innerHTML = `<p class="note">Fantasy projections are not available in this build.</p>`; return; }
    const tabs = [["setup", "League setup"], ["draft", "Draft"], ["season", "Season"], ["lineup", "Lineup & IR"], ["trades", "Trade finder"],
                  ["teams", "Rosters & moves"], ["data", "Save / load"]];
    fresh();
    const cur = S.view || (S.phase === "setup" ? "setup" : S.phase === "draft" ? "draft" : "season");
    const E = S.espn;
    root.innerHTML = `${E ? `<div class="fx-espn"><span><b>ESPN league ${esc(E.name)}</b>, imported ${esc(String(E.fetched).replace("T", " "))}</span>
        <small class="muted">Refresh: run <code>python data_ingest/fetch_espn_league.py ${esc(E.id)}${E.me ? " --me " + esc(E.me) : ""}</code> and import again.</small>
        ${E.unmatched.length ? `<small class="neg">${E.unmatched.length} ESPN player${E.unmatched.length > 1 ? "s" : ""} not matched to BOOKER projections (left off rosters): ${E.unmatched.map(esc).join("; ")}</small>` : `<small class="muted">All ${E.matched} rostered players matched.</small>`}
        ${E.illegal.length ? `<small class="neg">ESPN slots not legal under BOOKER eligibility (kept): ${E.illegal.map(esc).join("; ")}</small>` : ""}</div>` : ""}
      <div class="controls fx-nav">${tabs.map(([k, t]) =>
      `<button class="link-btn${k === cur ? " on" : ""}" data-fx-view="${k}">${t}</button>`).join(" | ")}
      | <label class="link-btn fx-imp">Import ESPN league<input type="file" class="fx-espn-file" accept=".json,application/json" hidden></label></div><div id="fx-body"></div>`;
    ({ setup: renderSetup, draft: renderDraft, season: renderSeason, lineup: renderLineup, trades: renderTrades, teams: renderTeams, data: renderData }[cur] || renderSetup)();
  }

  function renderSetup() {
    const locked = S.picks.length > 0 || !!S.espn;
    $("#fx-body").innerHTML = `
      <div class="controls fx-imp-box"><label class="btn fx-imp">Import ESPN league<input type="file" class="fx-espn-file" accept=".json,application/json" hidden></label>
        <span class="muted">Load a file from <code>data_ingest/fetch_espn_league.py</code> to run your real ESPN league here (stays in this browser only).</span></div>
      <p class="note">Head-to-head categories: ${CATS.map((c) => CAT_LABEL[c]).join(", ")}. Projections are BOOKER's
        2026-27 per-game lines (Marcel-weighted three-season rates, regressed by stat, aged; projected minutes and games
        from the minutes model). Rookies without NBA stats carry a position-average placeholder line (marked R).</p>
      <div class="controls">
        <label>Teams <select id="fx-teams" ${locked ? "disabled" : ""}>${[4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `<option ${n === S.teams ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label>Budget $ <input id="fx-budget" type="number" min="50" max="1000" value="${S.budget}" ${locked ? "disabled" : ""} style="width:70px"></label>
        <label>Roster size <input id="fx-roster" type="number" min="8" max="18" value="${S.roster}" ${locked ? "disabled" : ""} style="width:60px"></label>
        <label>Draft <select id="fx-mode" ${locked ? "disabled" : ""}><option value="auction" ${S.mode === "auction" ? "selected" : ""}>Auction</option><option value="snake" ${S.mode === "snake" ? "selected" : ""}>Snake</option></select></label>
        <label>IR slots <select id="fx-ir">${[0, 1, 2, 3].map((n) => `<option ${n === (S.ir ?? 1) ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label><input type="checkbox" id="fx-flex" ${S.posFlex !== false ? "checked" : ""}> adjacent positions for players without ESPN eligibility (SG/SF, PF/C)</label>
        <label>Playoff teams <select id="fx-po">${[2, 4, 6, 8].filter((n) => n <= S.teams).map((n) => `<option ${n === S.playoffTeams ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      </div>
      <h3 class="sub-head">Teams</h3>
      <div class="controls fx-names">${Array.from({ length: S.teams }, (_, i) =>
        `<label><input type="radio" name="fx-my" value="${i}" ${i === S.my ? "checked" : ""}> <input class="fx-name" data-i="${i}" value="${esc(S.names[i])}" style="width:130px"></label>`).join("")}</div>
      <p class="note muted">The selected radio button is your team (used for the "Fit $" column and your matchups).
        Starting lineup: ${FX.SLOTS.join(", ")} (G = PG/SG, F = SF/PF, UTIL = any) plus bench; roster size counts active players, IR is extra and holds only players listed OUT.</p>
      <h3 class="sub-head">Punt categories (your valuations ignore them)</h3>
      <div class="controls">${CATS.map((c) => `<label><input type="checkbox" class="fx-punt" value="${c}" ${S.punt.includes(c) ? "checked" : ""}> ${CAT_LABEL[c]}</label>`).join("")}</div>
      ${S.espn ? `<p class="note">Imported ESPN league: teams, roster size (${S.roster} active), IR (${S.ir}) and the schedule come from ESPN.</p>` : `<div class="controls"><button class="btn" id="fx-start">${locked ? "Back to draft" : "Start draft"}</button>
        ${locked ? "" : `<span class="muted">${nT() * S.roster} roster spots, $${nT() * S.budget} total.</span>`}</div>`}`;
    const set = (k, v) => { S[k] = v; if (k === "teams" || k === "roster") { S.playoffTeams = Math.min(S.playoffTeams, S.teams); recomputeZ(); } save(); render(); };
    if (!locked) {
      $("#fx-teams").onchange = (e) => set("teams", +e.target.value);
      $("#fx-budget").onchange = (e) => set("budget", Math.max(50, +e.target.value || 200));
      $("#fx-roster").onchange = (e) => set("roster", Math.min(18, Math.max(8, +e.target.value || 13)));
      $("#fx-mode").onchange = (e) => set("mode", e.target.value);
    }
    $("#fx-po").onchange = (e) => set("playoffTeams", +e.target.value);
    $("#fx-ir").onchange = (e) => {
      const n = +e.target.value, used = Math.max(0, ...(S.irl || []).map((x) => x.length));
      if (n < used) { alert(`A team has ${used} players on IR; activate them before cutting IR slots to ${n}.`); render(); return; }
      set("ir", n);
    };
    $("#fx-flex").onchange = (e) => { S.posFlex = e.target.checked; recomputeZ(); if (S.rosters) { S.lineup = null; ensureLineups(); } save(); render(); };
    document.querySelectorAll(".fx-name").forEach((el) => (el.onchange = () => { S.names[+el.dataset.i] = el.value || `Team ${+el.dataset.i + 1}`; save(); }));
    document.querySelectorAll("input[name=fx-my]").forEach((el) => (el.onchange = () => { S.my = +el.value; save(); }));
    document.querySelectorAll(".fx-punt").forEach((el) => (el.onchange = () => {
      S.punt = Array.from(document.querySelectorAll(".fx-punt:checked")).map((x) => x.value); save(); }));
    if ($("#fx-start")) $("#fx-start").onclick = () => { S.phase = S.phase === "setup" ? "draft" : S.phase; S.view = "draft"; save(); render(); };
  }

  function playerRow(i, V, own, extra) {
    const p = P[i], z = Z[i], t = own[p.pid];
    return `<tr class="${t != null ? "muted" : ""}" data-i="${i}">
      <td class="col-text"><b>${esc(p.n)}</b>${p.rk ? ' <span class="muted">R</span>' : ""}${injTag(p.pid)}<br><small class="muted">${p.t} ${esc(posLabel(p))} ${p.age || ""}${soFar(p.pid)}</small></td>
      <td>${fmt(p.g, 0)}</td><td>${fmt(p.mpg, 1)}</td>
      <td>${fmt(100 * p.fgm / Math.max(p.fga, 1e-6), 1)}</td><td>${fmt(100 * p.ftm / Math.max(p.fta, 1e-6), 1)}</td>
      <td>${fmt(p.tpm)}</td><td>${fmt(p.reb)}</td><td>${fmt(p.ast)}</td><td>${fmt(p.stl)}</td><td>${fmt(p.blk)}</td><td>${fmt(p.pts)}</td>
      ${CATS.map((c) => zcell(z[c])).join("")}
      <td><b>${fmt(FX.zsum(z, weights(null)), 2)}</b></td>
      <td>$${fmt(V.base[i], 0)}</td><td>${t != null ? "-" : "$" + fmt(V.live[i], 0)}</td><td>${t != null ? esc(S.names[t]) : "$" + fmt(V.fit[i], 0)}</td>${extra || ""}</tr>`;
  }
  function injTag(pid) {
    const v = INJ[pid], c = CBS[pid], long = injText(pid);
    if (!v && !c) return "";
    const d = v ? String(v[0]).toLowerCase() : "";
    let k = d === "out" ? "OUT" : d === "doubtful" ? "D" : d === "questionable" ? "Q" : d ? d.slice(0, 3).toUpperCase() : "";
    if (long) k = (d === "out" ? "OUT, " : "") + long;
    else if (isGTD(pid)) k = k && k !== "OUT" ? `${k}, GTD` : k === "OUT" ? "OUT" : "GTD";
    if (!k) return "";
    const title = [v && `${v[1]} (${v[2]})`, c && `CBS: ${c[0]}${c[1] ? ", " + c[1] : ""} (${c[4]})`].filter(Boolean).join(" | ");
    return ` <span class="neg" title="${esc(title)}">${esc(k)}</span>`;
  }
  function soFar(pid) {
    const g = ACT[pid]; if (!g || !g.length) return "";
    const s = (j) => g.reduce((a, r) => a + r[j], 0) / g.length;
    return ` | 26-27: ${g.length} GP, ${s(11).toFixed(1)} pts ${s(7).toFixed(1)} reb ${s(8).toFixed(1)} ast`;
  }
  const HEAD = `<th class="col-text">Player</th><th>G</th><th>MPG</th><th>FG%</th><th>FT%</th><th>3PM</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>PTS</th>` +
    CATS.map((c) => `<th>z${CAT_LABEL[c]}</th>`).join("") + `<th data-k="z">Z</th><th data-k="base">Base $</th><th data-k="live">Live $</th><th data-k="fit">Fit $</th>`;

  function renderDraft() {
    if (S.espn) { $("#fx-body").innerHTML = `<p class="note">This league was imported from ESPN, so there is no draft here. Rosters are on the Rosters & moves tab.</p>`; return; }
    if (S.phase === "setup") { S.phase = "draft"; save(); }
    const V = values(), own = owned(), R = rosters();
    const done = S.picks.length >= nT() * S.roster;
    let idx = P.map((_, i) => i).filter((i) => (!board.hideTaken || own[P[i].pid] == null) &&
      (!board.q || P[i].n.toLowerCase().includes(board.q) || P[i].t.toLowerCase() === board.q));
    const key = { live: (i) => (own[P[i].pid] != null ? -1 : V.live[i]), fit: (i) => (own[P[i].pid] != null ? -1 : V.fit[i]),
                  base: (i) => V.base[i], z: (i) => FX.zsum(Z[i], weights(null)) }[board.sort] || ((i) => V.live[i]);
    idx.sort((a, b) => key(b) - key(a));
    idx = idx.slice(0, 250);
    const infl = (() => { const rem = V.avail.reduce((s, i) => s + V.base[i], 0); return rem > 0 ? (V.money / rem) : 1; })();
    const onClock = S.mode === "snake" && !done ? snakeTeam() : null;
    const nom = board.nominee != null ? P[board.nominee] : null;
    $("#fx-body").innerHTML = `
      <p class="note">${S.mode === "auction" ? `Live $ = value from the money and roster spots still left (inflation ${fmt(infl, 2)}x vs pre-draft).
        Fit $ = your team's value, with categories you already have covered weighted down and your weak ones up${S.punt.length ? `; punting ${S.punt.map((c) => CAT_LABEL[c]).join(", ")}` : ""}.
        Click a player to nominate, then record the winning team and price.`
        : `Snake draft. Rankings use Live $ (scarcity-adjusted z); Fit $ weights your category needs. Click a player to draft him to the team on the clock.`}</p>
      <div class="fx-teamstrip">${R.map((r, t) => `<div class="fx-team${t === S.my ? " me" : ""}${t === onClock ? " clock" : ""}"><b>${esc(S.names[t])}</b>
        <small>${S.mode === "auction" ? `$${S.budget - spent(t)} left, max bid $${maxBid(t)}` : ""} ${r.length}/${S.roster}</small></div>`).join("")}</div>
      ${done ? `<div class="controls"><b>Draft complete.</b> <button class="btn" id="fx-to-season">Start season</button></div>` : `
      <div class="controls fx-nom">${nom ? `<b>${esc(nom.n)}</b> <span class="muted">${nom.t}</span>
        ${S.mode === "auction" ? `<label>Winner <select id="fx-win">${R.map((r, t) => `<option value="${t}" ${maxBid(t) <= 0 ? "disabled" : ""}>${esc(S.names[t])} (max $${maxBid(t)})</option>`).join("")}</select></label>
          <label>Price $ <input id="fx-price" type="number" min="1" value="${Math.max(1, Math.round(V.live[board.nominee]))}" style="width:60px"></label>
          <button class="btn" id="fx-sold">Sold</button>`
          : `<button class="btn" id="fx-sold">Draft to ${esc(S.names[onClock])}</button>`}
        <button class="link-btn" id="fx-cancel">cancel</button>` : `<span class="muted">${S.mode === "snake" ? `On the clock: <b>${esc(S.names[onClock])}</b> (pick ${S.picks.length + 1}). ` : ""}Select a player below.</span>`}
        <button class="link-btn" id="fx-undo" ${S.picks.length ? "" : "disabled"}>undo last pick</button></div>`}
      <div class="controls"><label>Search <input id="fx-q" value="${esc(board.q)}" placeholder="name or team" style="width:160px"></label>
        <label><input type="checkbox" id="fx-hide" ${board.hideTaken ? "checked" : ""}> hide drafted</label>
        <span class="muted">sort: click Z / Base $ / Live $ / Fit $</span></div>
      <div class="table-scroll"><table class="grid fx-board"><thead><tr>${HEAD}</tr></thead>
        <tbody>${idx.map((i) => playerRow(i, V, own)).join("")}</tbody></table></div>`;
    const go = () => renderDraft();
    $("#fx-q").oninput = (e) => { board.q = e.target.value.trim().toLowerCase(); clearTimeout(go.t); go.t = setTimeout(() => { go(); const q = $("#fx-q"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); };
    $("#fx-hide").onchange = (e) => { board.hideTaken = e.target.checked; go(); };
    document.querySelectorAll(".fx-board th[data-k]").forEach((th) => (th.onclick = () => { board.sort = th.dataset.k; go(); }));
    document.querySelectorAll(".fx-board tbody tr").forEach((tr) => (tr.onclick = () => {
      const i = +tr.dataset.i; if (own[P[i].pid] != null || done) return; board.nominee = i; go(); window.scrollTo({ top: $("#fx-body").offsetTop - 60 }); }));
    if ($("#fx-cancel")) $("#fx-cancel").onclick = () => { board.nominee = null; go(); };
    if ($("#fx-undo")) $("#fx-undo").onclick = () => { S.picks.pop(); S.rosters = null; save(); go(); };
    if ($("#fx-to-season")) $("#fx-to-season").onclick = startSeason;
    if ($("#fx-sold")) $("#fx-sold").onclick = () => {
      const i = board.nominee;
      if (S.mode === "auction") {
        const t = +$("#fx-win").value, price = Math.max(1, Math.round(+$("#fx-price").value || 1));
        if (price > maxBid(t)) { alert(`${S.names[t]} can bid at most $${maxBid(t)}.`); return; }
        S.picks.push({ pid: P[i].pid, team: t, price });
      } else {
        S.picks.push({ pid: P[i].pid, team: onClock, price: 0 });
      }
      board.nominee = null; S.rosters = null; save(); go();
    };
  }

  /* ------------------------------------------------------------------ season */
  function startSeason() {
    S.rosters = rosters().map((r) => r.slice());
    // the league starts in the current NBA week (weeks already finished before the draft are not played)
    const today = new Date().toISOString().slice(0, 10);
    const cur = WEEKS.findIndex((w) => w.end >= today);
    S.startWeek = cur < 0 ? 1 : cur + 1;
    const regWeeks = Math.max(1, WEEKS.length - S.playoffWeeks - S.startWeek + 1);
    S.schedule = FX.roundRobin(nT(), regWeeks);
    S.results = {}; S.week = 1; S.phase = "season"; S.view = "season";
    S.irl = S.rosters.map(() => []); S.lineup = null; S.lu = {};
    ensureLineups(); save(); render();
  }
  const teamPlayers = (t) => active(t).map((pid) => P[byPid[pid]]).filter(Boolean);   // IR excluded
  const WK = (k) => (S.espn ? espnWeeks()[k - 1] : WEEKS[(S.startWeek || 1) - 1 + k - 1]);   // league week k -> dates
  function weekRange(start, end, n) {       // a league week from explicit dates (ESPN weeks are not always Mon-Sun)
    const w = { start, end, games: {}, dates: {}, n };
    GAMES.forEach((x) => {
      if (x.date < start || x.date > end) return;
      [x.home, x.away].forEach((t) => { w.games[t] = (w.games[t] || 0) + 1; (w.dates[t] = w.dates[t] || []).push(x.date); });
    });
    return w;
  }
  const espnWeeks = () => memo("EW", () => S.espn.weeks.map((w) => weekRange(w.start, w.end, w.week)));
  const espnAsOf = () => (S.espn ? String(S.espn.fetched).slice(0, 10) : null);
  const espnFinal = (k) => { const e = S.espn && S.espn.weeks[k - 1]; return !!e && e.end < espnAsOf(); };
  function espnCats(k, j) {                 // ESPN's category score for matchup j of week k (home side first)
    const e = S.espn && S.espn.weeks[k - 1], m = e && e.matchups[j];
    if (!m || !m.homeCats) return null;
    const h = m.homeCats, n = (h.w || 0) + (h.l || 0) + (h.t || 0);
    return { wA: h.w || 0, wB: h.l || 0, t: h.t || 0, n };
  }
  function wkState(w) {
    if (!w || !LAST) return "future";
    if (w.end <= LAST) return "final";
    return w.start <= LAST ? "live" : "future";
  }
  function outMap(w) {        // listed OUT: no games for the rest of this week and next week
    const o = {};
    if (!w || !LAST) return o;
    const horizon = new Date(LAST + "T12:00:00Z"); horizon.setUTCDate(horizon.getUTCDate() + 7);
    if (w.start > horizon.toISOString().slice(0, 10)) return o;
    Object.keys(INJ).forEach((pid) => { if (espnOut(pid)) o[+pid] = true; });
    return o;
  }
  // weekly line: only games played (or projected) while in the starting lineup count
  const line = (t, w) => memo(`L${t}|${w.start}`, () => FX.weekLine(teamPlayers(t), w,
    { actual: ACT, last: LAST, out: outMap(w), starts: (pid, d) => startSet(t, d).has(pid) && (d <= (LAST || "") || !cbsOutOn(pid, d)) }));
  function curWeekK() {                     // league week holding TODAY (or the next one)
    if (!S.schedule) return 1;
    for (let k = 1; k <= S.schedule.length; k++) { const w = WK(k); if (w && w.end >= TODAY) return k; }
    return S.schedule.length;
  }
  const catVal = (L, c) => (c === "fg" ? (L.fga > 0 ? L.fgm / L.fga : null) : c === "ft" ? (L.fta > 0 ? L.ftm / L.fta : null) : L[c]);
  const pct = (x, d = 0) => (x == null ? "-" : fmt(100 * x, d) + "%");
  function liveCard(k) {                    // your matchup this week: real so far + projected rest
    const w = WK(k), pr = (S.schedule[k - 1] || []).find((x) => x.includes(S.my));
    if (!w || !pr) return `<p class="result-note">No matchup for ${esc(S.names[S.my])} in week ${k} (bye).</p>`;
    const [A, B] = pr, LA = line(A, w), LB = line(B, w), m = FX.matchup(LA, LB), pA = FX.matchProb(m);
    const me = A === S.my, pMe = me ? pA : 1 - pA, exp = CATS.reduce((s, c) => s + (me ? m[c].pA : 1 - m[c].pA), 0);
    const [Lm, Lo] = me ? [LA, LB] : [LB, LA];
    const ec = S.espn ? espnCats(k, S.schedule[k - 1].indexOf(pr)) : null;
    const es = ec && ec.n ? (me ? `${ec.wA}-${ec.wB}-${ec.t}` : `${ec.wB}-${ec.wA}-${ec.t}`) : null;
    return `<div class="fx-live"><b>Week ${k}: ${esc(S.names[S.my])} vs ${esc(S.names[me ? B : A])}</b>
      ${es ? `<span class="fx-odds">ESPN now <b>${es}</b></span>` : ""}
      <span class="fx-odds ${pMe >= 0.5 ? "pos" : "neg"}">${pct(pMe)} to win</span>
      <small class="muted">expected ${fmt(exp, 1)}-${fmt(8 - exp, 1)} cats; starters' games ${Lm.rgp} played + ${fmt(Lm.gp - Lm.rgp, 0)} left vs
      ${Lo.rgp} + ${fmt(Lo.gp - Lo.rgp, 0)}; ${LAST ? `box scores through <b>${LAST}</b>` : "no box scores yet"}</small></div>`;
  }
  function realResult(LA, LB) {             // a finished week: compare the real totals
    const r = { a: {}, b: {}, wA: 0, wB: 0, t: 0, real: true };
    CATS.forEach((c) => {
      const [xa] = FX.catDist(LA, c), [xb] = FX.catDist(LB, c);
      const d = c === "fg" || c === "ft" ? 3 : 0;
      r.a[c] = +xa.toFixed(d); r.b[c] = +xb.toFixed(d);
      if (r.a[c] > r.b[c]) r.wA++; else if (r.b[c] > r.a[c]) r.wB++; else r.t++;
    });
    return r;
  }
  function finalizeReal() {                 // score finished weeks from real box scores, once
    let changed = false;
    if (S.espn) {                          // ESPN's category W-L is the official result for finished weeks
      (S.schedule || []).forEach((pairs, j) => {
        const k = j + 1; if (!espnFinal(k)) return;
        const res = pairs.map(([A, B], i) => { const e = espnCats(k, i) || { wA: 0, wB: 0, t: 0, n: 0 };
          return { A, B, r: { a: {}, b: {}, wA: e.wA, wB: e.wB, t: e.t, real: true, espn: true, n: e.n } }; });
        if (JSON.stringify(res) !== JSON.stringify(S.results[k])) { S.results[k] = res; changed = true; }
      });
      if (changed) save();
      return;
    }
    (S.schedule || []).forEach((pairs, j) => {
      const k = j + 1, w = WK(k);
      if (wkState(w) !== "final") return;
      if (S.results[k] && S.results[k].every((g) => g.r.real)) return;
      S.results[k] = pairs.map(([A, B]) => ({ A, B, r: realResult(line(A, w), line(B, w)) }));
      changed = true;
    });
    if (changed) save();
  }
  function standings() {
    const st = Array.from({ length: nT() }, (_, t) => ({ t, w: 0, l: 0, d: 0, mw: 0 }));
    Object.values(S.results).forEach((games) => games.forEach((g) => {
      st[g.A].w += g.r.wA; st[g.A].l += g.r.wB; st[g.A].d += g.r.t;
      st[g.B].w += g.r.wB; st[g.B].l += g.r.wA; st[g.B].d += g.r.t;
      if (g.r.wA > g.r.wB) st[g.A].mw++; else if (g.r.wB > g.r.wA) st[g.B].mw++;
    }));
    return st.sort((a, b) => (b.w + 0.5 * b.d) / Math.max(1, b.w + b.l + b.d) - (a.w + 0.5 * a.d) / Math.max(1, a.w + a.l + a.d) || b.w - a.w);
  }
  function simWeek(k) {
    const wk = WK(k), pairs = S.schedule[k - 1] || [];
    if (wkState(wk) === "final" || (S.espn && espnFinal(k))) return;     // real results, never simulated
    const rng = FX.mulberry(S.seed * 1000 + k);
    S.results[k] = pairs.map(([A, B]) => ({ A, B, r: FX.simulate(line(A, wk), line(B, wk), rng) }));
  }
  function renderSeason() {
    if (!S.schedule) { $("#fx-body").innerHTML = `<p class="note">Finish the draft to start the season.</p>`; return; }
    ensureLineups();
    finalizeReal();
    const reg = S.schedule.length, k = Math.min(Math.max(1, S.week), reg), wk = WK(k);
    const state = wkState(wk);
    const pairs = S.schedule[k - 1] || [], played = S.results[k];
    const st = standings();
    const mm = pairs.map(([A, B], j) => {
      const LA = line(A, wk), LB = line(B, wk);
      const m = FX.matchup(LA, LB), r0 = played ? played[j].r : null;
      const r = r0 && r0.espn ? realResult(LA, LB) : r0;          // ESPN final: cells = our box-score cross-check
      const exp = CATS.reduce((s, c) => s + m[c].pA, 0), pw = FX.matchProb(m);
      const ec = S.espn && !r0 ? espnCats(k, j) : null;
      const d = (c) => (c === "fg" || c === "ft" ? 3 : 1);
      const cell = (c, side) => {
        const v = r ? r[side][c] : m[c][side];
        const win = r ? (side === "a" ? r.a[c] > r.b[c] : r.b[c] > r.a[c]) : (side === "a" ? m[c].pA > 0.5 : m[c].pA < 0.5);
        return `<td class="${win ? "pos" : ""}">${fmt(v, d(c))}</td>`;
      };
      const real = (L) => CATS.map((c) => `<td>${fmt(catVal(L.R, c), d(c))}</td>`).join("");
      const live = !r && LA.rgp + LB.rgp > 0;
      const tag = r0 && r0.espn ? (r0.n ? `ESPN final <b>${r0.wA}-${r0.wB}-${r0.t}</b>; box-score cross-check ${r.wA}-${r.wB}-${r.t}` : `not scored by ESPN (before the league started)`)
        : r ? (r.real ? `final (real) ${r.wA}-${r.wB}-${r.t}` : `simulated ${r.wA}-${r.wB}-${r.t}`)
        : `${ec && ec.n ? `ESPN live <b>${ec.wA}-${ec.wB}-${ec.t}</b>; ` : ""}${state === "live" ? "LIVE" : "projected"}: P(${esc(S.names[A])} wins) <b>${pct(pw)}</b>; expected ${fmt(exp, 1)}-${fmt(8 - exp, 1)} cats;
           starters' games ${LA.rgp}+${fmt(LA.gp - LA.rgp, 0)} vs ${LB.rgp}+${fmt(LB.gp - LB.rgp, 0)}`;
      const lab = (t, x) => `<td class="col-text">${esc(S.names[t])}${x ? ` <small class="muted">${x}</small>` : ""}</td>`;
      return `<h3 class="sub-head">${esc(S.names[A])} vs ${esc(S.names[B])} <span class="muted">${tag}</span></h3>
        <div class="table-scroll"><table class="grid"><thead><tr><th class="col-text">Team</th>${CATS.map((c) => `<th>${CAT_LABEL[c]}</th>`).join("")}</tr></thead><tbody>
        ${live ? `<tr class="muted">${lab(A, "so far")}${real(LA)}</tr>` : ""}
        <tr>${lab(A, r ? "" : live ? "proj. final" : "proj.")}${CATS.map((c) => cell(c, "a")).join("")}</tr>
        ${live ? `<tr class="muted">${lab(B, "so far")}${real(LB)}</tr>` : ""}
        <tr>${lab(B, r ? "" : live ? "proj. final" : "proj.")}${CATS.map((c) => cell(c, "b")).join("")}</tr>
        ${r ? "" : `<tr class="muted"><td class="col-text">P(${esc(S.names[A])} wins cat)</td>${CATS.map((c) => `<td>${fmt(100 * m[c].pA, 0)}%</td>`).join("")}</tr>`}
        </tbody></table></div>`;
    }).join("");
    const bye = Array.from({ length: nT() }, (_, t) => t).filter((t) => !pairs.some((p) => p.includes(t)));
    const regDone = Object.keys(S.results).length >= reg;
    const ck = curWeekK();
    $("#fx-body").innerHTML = `
      ${liveCard(ck)}
      <div class="controls"><button class="link-btn" id="fx-prev">previous</button>
        <b>Week ${k} of ${reg}</b> <span class="muted">${wk ? `${wk.start} to ${wk.end}` : ""}</span>
        <button class="link-btn" id="fx-next">next</button>
        ${k !== ck ? `<button class="link-btn" id="fx-cur">current week</button>` : ""}
        <button class="btn" id="fx-sim" ${played || state === "final" ? "disabled" : ""}>Simulate week</button>
        <button class="link-btn" id="fx-simall">simulate rest of regular season</button>
        <button class="link-btn" id="fx-unsim" ${played && !played[0].r.real ? "" : "disabled"}>clear simulation</button></div>
      <p class="note">${LAST ? `Real box scores through <b>${LAST}</b> (refreshed daily; odds recompute on every load): finished weeks are scored from real stats (with the rosters at the time they finished);
        the live week adds real games so far to projections for the rest. ` : ""}Only starters' games count (10 slots: ${FX.SLOTS.join(", ")}; bench and IR don't score).
        Projections count each starter's remaining team games times his projected availability; players listed OUT on the latest injury report get no games this week or next.
        Other teams start their best lineup every day; yours follows the Lineup tab. Match odds: P(win 5+ of 8 categories, 4-4 = half) from the per-category odds.
        Simulated weeks draw from the same distributions (category sd from per-game overdispersion).${bye.length ? ` Bye: ${bye.map((t) => esc(S.names[t])).join(", ")}.` : ""}</p>
      ${mm}
      <h3 class="sub-head">Standings (category wins)</h3>
      <div class="table-scroll"><table class="grid"><thead><tr><th>#</th><th class="col-text">Team</th><th>W</th><th>L</th><th>T</th><th>Pct</th><th>Matchups won</th></tr></thead><tbody>
      ${st.map((r, i) => `<tr class="${r.t === S.my ? "me" : ""}"><td>${i + 1}${i < S.playoffTeams ? "*" : ""}</td><td class="col-text">${esc(S.names[r.t])}</td><td>${r.w}</td><td>${r.l}</td><td>${r.d}</td>
        <td>${fmt((r.w + 0.5 * r.d) / Math.max(1, r.w + r.l + r.d), 3)}</td><td>${r.mw}</td></tr>`).join("")}</tbody></table></div>
      <p class="note muted">* playoff position (${S.playoffTeams} teams, final ${S.playoffWeeks} weeks). League weeks start ${WK(1) ? WK(1).start : ""}.${regDone ? " Regular season complete." : ""}</p>
      ${regDone ? renderPlayoffs(st) : ""}`;
    $("#fx-prev").onclick = () => { S.week = Math.max(1, k - 1); save(); renderSeason(); };
    $("#fx-next").onclick = () => { S.week = Math.min(reg, k + 1); save(); renderSeason(); };
    if ($("#fx-cur")) $("#fx-cur").onclick = () => { S.week = ck; save(); renderSeason(); };
    $("#fx-sim").onclick = () => { simWeek(k); S.week = Math.min(reg, k + 1); save(); renderSeason(); };
    $("#fx-unsim").onclick = () => { delete S.results[k]; save(); renderSeason(); };
    $("#fx-simall").onclick = () => { for (let w = 1; w <= reg; w++) if (!S.results[w]) simWeek(w); save(); renderSeason(); };
  }
  function renderPlayoffs(st) {
    let seeds = st.slice(0, S.playoffTeams).map((r) => r.t);
    const out = [];
    let w = S.schedule.length + 1;
    while (seeds.length > 1 && WK(w)) {
      const wk = WK(w), rng = FX.mulberry(S.seed * 7777 + w), nxt = [];
      for (let i = 0; i < seeds.length / 2; i++) {
        const A = seeds[i], B = seeds[seeds.length - 1 - i];
        const LA = line(A, wk), LB = line(B, wk);
        const r = wkState(wk) === "final" ? realResult(LA, LB) : FX.simulate(LA, LB, rng);
        const win = r.wA >= r.wB ? A : B;
        out.push(`${wk.start}: ${esc(S.names[A])} ${r.wA}-${r.wB}-${r.t} ${esc(S.names[B])}${r.real ? " (real)" : ""}`);
        nxt.push(win);
      }
      seeds = nxt; w++;
    }
    return `<h3 class="sub-head">Playoffs</h3><p class="note">${out.join("<br>")}${seeds.length === 1 ? `<br><b>Champion: ${esc(S.names[seeds[0]])}</b>` : ""}</p>`;
  }

  /* ------------------------------------------------------------------ lineup, IR, daily suggestion */
  let lsel = { d: null };
  function moveIR(t, pid, on) {
    if (on) {
      if (!irEligible(pid)) { alert(`${pname(pid)} is not listed OUT (ESPN) and has no future return date (CBS), so he can't go on IR.`); return false; }
      if (irList(t).length >= (S.ir || 0)) { alert(`All ${S.ir || 0} IR slot(s) are full.`); return false; }
      S.irl[t].push(pid);
    } else {
      if (active(t).length >= S.roster) { alert(`Active roster is full (${S.roster}). Drop a player before activating ${pname(pid)}.`); return false; }
      S.irl[t] = S.irl[t].filter((x) => x !== pid);
    }
    S.log.push({ type: on ? "ir" : "activate", team: t, pid, week: S.week });
    ensureLineups(); save(); return true;
  }
  function renderLineup() {
    if (!S.schedule) { $("#fx-body").innerHTML = `<p class="note">Finish the draft and start the season to set lineups.</p>`; return; }
    ensureLineups();
    const t = S.my, ck = curWeekK(), w0 = WK(ck), w1 = WK(ck + 1) || w0;
    const days = DATES.filter((d) => w0 && d >= w0.start && d <= w1.end);
    const d = lsel.d && days.includes(lsel.d) ? lsel.d : (days.find((x) => x >= TODAY) || days[days.length - 1] || TODAY);
    const locked = d < TODAY;
    const cur = lineupFor(t, d), sug = optimalFor(t, d), C = dayCands(t, d), byC = {};
    C.forEach((c) => (byC[c.pid] = c));
    const explicit = !!(S.lu[t] && S.lu[t][d]);
    const val = (L) => L.reduce((s, pid) => s + (pid != null && byC[pid] && !byC[pid].why ? byC[pid].v - 10 : 0), 0);
    const ng = (L) => L.filter((pid) => pid != null && byC[pid] && !byC[pid].why).length;
    const same = cur.every((pid, j) => pid === sug[j]) || (ng(cur) === ng(sug) && Math.abs(val(cur) - val(sug)) < 1e-9);
    const status = (pid) => {
      const c = byC[pid]; if (!c) return "";
      if (c.why) return `<span class="${c.why.startsWith("injured") ? "neg" : "muted"}">${c.why}</span>`;
      return `${esc(c.opp || "")}${c.tag ? ` <span class="neg">${c.tag}</span>` : ""}`;
    };
    const vcell = (pid) => { const c = byC[pid]; return c ? `<td class="${c.why ? "muted" : ""}">${fmt(c.v - 10, 1)}</td>` : "<td></td>"; };
    const irBtn = (pid) => (irEligible(pid) && irList(t).length < (S.ir || 0) && !locked ? `<button class="link-btn fx-ir" data-pid="${pid}">to IR</button>` : "");
    const pl = (pid) => { const p = P[byPid[pid]]; return `<b>${esc(p.n)}</b>${injTag(pid)} <small class="muted">${p.t} ${esc(posLabel(p))}</small>`; };
    const starters = FX.SLOTS.map((sl, j) => {
      const pid = cur[j];
      const opts = active(t).filter((x) => EL[byPid[x]].includes(j));
      const bad = pid != null && !EL[byPid[pid]].includes(j);           // e.g. an ESPN slot our eligibility doesn't allow
      if (bad) opts.unshift(pid);
      const pick = locked ? (pid != null ? pl(pid) : `<span class="muted">(empty)</span>`)
        : `<select class="fx-slot" data-j="${j}"><option value="">(empty)</option>${opts.map((x) => `<option value="${x}" ${x === pid ? "selected" : ""}>${esc(pname(x))} (${esc(posLabel(P[byPid[x]]))})</option>`).join("")}</select>`;
      return `<tr><td><b>${sl}</b></td><td class="col-text">${pick}${locked || pid == null ? "" : `<br><small class="muted">${P[byPid[pid]].t}${injTag(pid)}</small>`}</td>
        <td class="col-text">${pid != null ? status(pid) : ""}${bad ? ` <span class="neg">not eligible at ${sl} (${esc(posLabel(P[byPid[pid]]))})</span>` : ""}</td>${pid != null ? vcell(pid) : "<td></td>"}<td>${pid != null ? irBtn(pid) : ""}</td></tr>`;
    }).join("");
    const inLU = new Set(cur.filter((x) => x != null));
    const bench = active(t).filter((pid) => !inLU.has(pid)).map((pid) =>
      `<tr><td>BN</td><td class="col-text">${pl(pid)}</td><td class="col-text">${status(pid)}</td>${vcell(pid)}<td>${irBtn(pid)}</td></tr>`).join("");
    const ir = irList(t).map((pid) => {
      const v = INJ[pid], okIR = irEligible(pid), c = CBS[pid];
      return `<tr><td>IR</td><td class="col-text">${pl(pid)}</td><td class="col-text">${v ? `<small>${esc(v[1])} (${esc(v[2])})</small>` : ""}
        ${c ? `<br><small class="muted">CBS: ${esc(c[0])}${c[1] ? ", " + esc(c[1]) : ""}</small>` : ""}
        ${okIR ? "" : `<br><span class="neg">no longer out: activate him (adds are blocked until you do)</span>`}</td><td></td>
        <td><button class="link-btn fx-act" data-pid="${pid}">activate</button></td></tr>`;
    }).join("");
    // start / sit with reasons
    const sugSet = new Set(sug.filter((x) => x != null)), minStart = {};
    sug.forEach((pid, j) => { if (pid != null) minStart[j] = byC[pid].v; });
    const rows = C.slice().sort((a, b) => (sugSet.has(b.pid) - sugSet.has(a.pid)) || (!a.why - !b.why) || b.v - a.v).map((c) => {
      const j = sug.indexOf(c.pid);
      let dec, why;
      if (j >= 0) { dec = `<span class="pos">Start</span> <small>${FX.SLOTS[j]}</small>`; why = `game ${esc(c.opp || "")}; value ${fmt(c.v - 10, 1)}${c.tag ? ` (discounted: ${c.tag})` : ""}`; }
      else if (c.why) { dec = `<span class="muted">Sit</span>`; const note = String((INJ[c.pid] || [])[1] || "listed OUT");
        why = c.why === "injured (OUT)" ? `<span title="${esc(note)}">injured: ${esc(note.length > 70 ? note.slice(0, 68) + "..." : note)}</span>` : c.why; }
      else {
        const beat = c.e.filter((k) => minStart[k] != null).map((k) => `${FX.SLOTS[k]} ${esc(pname(sug[k]))} ${fmt(minStart[k] - 10, 1)}`);
        dec = `<span class="neg">Sit</span>`; why = `has a game but every slot he fits holds more value (${fmt(c.v - 10, 1)} vs ${beat.slice(0, 2).join(", ")}${beat.length > 2 ? ", ..." : ""})`;
      }
      const chg = sugSet.has(c.pid) !== inLU.has(c.pid) ? ` <small class="neg">${inLU.has(c.pid) ? "change: bench him" : "change: start him"}</small>` : "";
      return `<tr><td class="col-text">${dec}${chg}</td><td class="col-text">${pl(c.pid)}</td><td class="col-text">${why}</td></tr>`;
    }).join("");
    const wk = WK(ck), pr = (S.schedule[ck - 1] || []).find((x) => x.includes(t));
    $("#fx-body").innerHTML = `
      ${liveCard(ck)}
      <div class="controls"><button class="link-btn" id="fx-dprev">previous day</button>
        <label>Date <select id="fx-day">${days.map((x) => `<option value="${x}" ${x === d ? "selected" : ""}>${x}${x === TODAY ? " (today)" : ""} - ${PLAYS[x] ? PLAYS[x].size / 2 : 0} games</option>`).join("")}</select></label>
        <button class="link-btn" id="fx-dnext">next day</button>
        <label><input type="checkbox" id="fx-auto" ${S.autoMy ? "checked" : ""}> auto-start best lineup on days I haven't set</label></div>
      <p class="note">${locked ? `<b>${d} is locked</b> (games played). ` : ""}Lineup for <b>${d}</b>: ${explicit ? "set by you" : S.autoMy ? "auto (best lineup)" : "carried forward from your last set lineup"}.
        ${ng(cur)} of ${active(t).length} active players start with a game. Value = per-game category z (your punts and needs weighted), only on days his team plays.
        Eligibility: ESPN fantasy positions where available; otherwise the listed position${flex() ? " plus adjacent (SG/SF wings, PF/C bigs)" : ""}; G = PG/SG, F = SF/PF, UTIL = anyone; unlisted rookies are UTIL only.
        IR: ${irList(t).length}/${S.ir || 0} used; only players listed OUT (ESPN) or with a future return date / out for season (CBS${D_CBS_ASOF()}) can go on IR, and IR players don't count against the ${S.roster}-man roster.</p>
      <h3 class="sub-head">Suggested lineup for ${d} ${same ? `<span class="muted">your lineup already matches</span>` :
        `<span class="muted">starts ${ng(sug)} games (yours ${ng(cur)}), value ${fmt(val(sug), 1)} vs ${fmt(val(cur), 1)}</span>`}</h3>
      ${locked ? "" : `<div class="controls"><button class="btn" id="fx-apply" ${same && explicit ? "disabled" : ""}>Apply suggested lineup</button>
        <button class="link-btn" id="fx-apply-wk">apply best lineup to every remaining day this week</button>
        <button class="link-btn" id="fx-clear" ${explicit ? "" : "disabled"}>clear my lineup for this day</button></div>`}
      <div class="table-scroll"><table class="grid"><thead><tr><th class="col-text">Start / Sit</th><th class="col-text">Player</th><th class="col-text">Why</th></tr></thead><tbody>${rows}</tbody></table></div>
      <h3 class="sub-head">Your lineup for ${d}</h3>
      <div class="table-scroll"><table class="grid"><thead><tr><th>Slot</th><th class="col-text">Player</th><th class="col-text">Game / status</th><th>Value</th><th></th></tr></thead>
        <tbody>${starters}${bench}${ir}</tbody></table></div>
      ${pr ? `<p class="result-note">Week ${ck} (${wk.start} to ${wk.end}) projections and live odds on the Season tab use these lineups day by day.</p>` : ""}`;
    const re = () => { fresh(); renderLineup(); };
    $("#fx-day").onchange = (e) => { lsel.d = e.target.value; re(); };
    $("#fx-dprev").onclick = () => { const i = days.indexOf(d); if (i > 0) { lsel.d = days[i - 1]; re(); } };
    $("#fx-dnext").onclick = () => { const i = days.indexOf(d); if (i < days.length - 1) { lsel.d = days[i + 1]; re(); } };
    $("#fx-auto").onchange = (e) => { S.autoMy = e.target.checked; save(); re(); };
    const setLU = (day, L) => { S.lu[t] = S.lu[t] || {}; S.lu[t][day] = L.slice(); };
    if ($("#fx-apply")) {
      $("#fx-apply").onclick = () => { setLU(d, sug); save(); re(); };
      $("#fx-apply-wk").onclick = () => {
        const wEnd = (d <= w0.end ? w0 : w1).end;
        days.filter((x) => x >= d && x >= TODAY && x <= wEnd).forEach((x) => setLU(x, optimalFor(t, x))); save(); re(); };
      $("#fx-clear").onclick = () => { delete S.lu[t][d]; save(); re(); };
    }
    document.querySelectorAll(".fx-slot").forEach((el) => (el.onchange = () => {
      const j = +el.dataset.j, L = cur.slice(), pid = el.value ? +el.value : null;
      const j2 = pid != null ? L.indexOf(pid) : -1;
      if (j2 >= 0) L[j2] = L[j] != null && EL[byPid[L[j]]].includes(j2) ? L[j] : null;     // swap when legal
      L[j] = pid; setLU(d, L); save(); re();
    }));
    document.querySelectorAll(".fx-ir").forEach((b) => (b.onclick = () => { if (moveIR(t, +b.dataset.pid, true)) re(); }));
    document.querySelectorAll(".fx-act").forEach((b) => (b.onclick = () => { if (moveIR(t, +b.dataset.pid, false)) re(); }));
  }

  /* ------------------------------------------------------------------ trade finder
     Each roster is valued as its expected category wins per week against the rest of the league:
     over the next 14 days of the real schedule, each day's best legal lineup (by that team's own
     need-weighted value) starts, projected per-game lines x availability accumulate, and every
     category is compared with every other team (normal approx, same dispersion as matchups).
     Your punted categories are ignored for your side. A side that ends up over the roster limit
     drops its lowest-value player; a side that frees a spot adds the best free agent. */
  const TK = ["fgm", "fga", "ftm", "fta", "tpm", "reb", "ast", "stl", "blk", "pts"], TV = Object.keys(DISP);
  function tradeCtx() {
    return memo("tctx", () => {
      const H = DATES.filter((d) => d >= TODAY).slice(0, 14);
      const days = H.length ? H : DATES.slice(-14);
      const span = days.length ? (Date.parse(days[days.length - 1]) - Date.parse(days[0])) / 864e5 + 1 : 7;
      const weeks = Math.max(1, span / 7);
      const W = S.rosters.map((_, t) => weights(t));
      const own = owned(), fa = P.map((_, i) => i).filter((i) => own[P[i].pid] == null);
      const topFA = W.map((w) => fa.map((i) => [i, FX.zsum(Z[i], w)]).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]));
      // consensus value = pre-draft auction $ on equal-weight season z (what rankings say a player is worth)
      // ... scaled by the share of his team's remaining games he is expected to be back for (CBS return date)
      const c0 = FX.auction(Z, P.map((_, i) => i), nT() * S.roster, nT() * S.budget), share = P.map((_, i) => availShare(i));
      const cons = P.map((_, i) => c0[i] * share[i]);
      return { days, weeks, W, fa, topFA, cons, share, vec: {}, luc: {}, dv: {}, mask: {} };
    });
  }
  function pvec(i, X) {                     // per-start weekly contribution: 10 stats + 6 variances
    if (X.vec[i]) return X.vec[i];
    const p = P[i], a = Math.min(1, p.g / 82) / X.weeks, v = new Float64Array(16);
    TK.forEach((k, j) => (v[j] = p[k] * a));
    TV.forEach((k, j) => (v[10 + j] = DISP[k] * p[k] * a));
    return (X.vec[i] = v);
  }
  /* weekly line for a roster: each day's best legal lineup starts (cached per day + playing subset) */
  function rosterLine(pids, t, X) {
    const ix = []; pids.forEach((pid) => { const i = byPid[pid]; if (i != null) ix.push(i); });
    ix.sort((a, b) => a - b);
    const acc = new Float64Array(16), dv = X.dv[t] || (X.dv[t] = {}), w = X.W[t];
    const mk = ix.map((i) => (i in X.mask ? X.mask[i] : (X.mask[i] = X.days.reduce((m, d, k) => m | (PLAYS[d].has(P[i].t) && !cbsOutOn(P[i].pid, d) ? 1 << k : 0), 0))));
    X.days.forEach((d, k) => {
      const on = [];
      for (let j = 0; j < ix.length; j++) if (mk[j] >> k & 1) on.push(ix[j]);
      let st = on;
      if (on.length > 3) {
        const key = t + "|" + k + "|" + on.join(",");
        st = X.luc[key];
        if (!st) {
          st = X.luc[key] = FX.bestLineup(on.map((i) => ({ pid: i, e: EL[i], v: dv[i] || (dv[i] = dayValue(i, w)) })), flex()).filter((x) => x != null);
        }
      }
      st.forEach((i) => { const v = pvec(i, X); for (let j = 0; j < 16; j++) acc[j] += v[j]; });
    });
    const L = { v: {} };
    TK.forEach((k, j) => (L[k] = acc[j])); TV.forEach((k, j) => (L.v[k] = acc[10 + j]));
    L.pfga = L.fga; L.pfta = L.fta;
    return L;
  }
  const dists = (L) => CATS.map((c) => FX.catDist(L, c));
  function expWins(t, Dt, D) {             // expected category wins/week vs each other team, averaged
    const w = X_W(t), per = new Array(CATS.length).fill(0);
    let n = 0;
    D.forEach((Do, o) => {
      if (o === t || !Do) return; n++;
      for (let c = 0; c < CATS.length; c++) {
        const s = Math.sqrt(Dt[c][1] * Dt[c][1] + Do[c][1] * Do[c][1]) || 1e-6;
        per[c] += FX.ncdf((Dt[c][0] - Do[c][0]) / s);
      }
    });
    const pc = {}; CATS.forEach((c, j) => (pc[c] = per[j] / Math.max(1, n)));
    return { tot: CATS.reduce((s, c) => s + (w[c] > 0 ? pc[c] : 0), 0), per: pc };
  }
  const X_W = (t) => { const w = {}; CATS.forEach((c) => (w[c] = t === S.my && S.punt.includes(c) ? 0 : 1)); return w; };
  /* fix a roster's count: over the limit drops its lowest-value players; open spots (including ones
     a trade opens) are filled with the best free agents for that team, before and after alike */
  function settle(pids, t, X, keep) {
    const w = X.W[t], v = (pid) => FX.zsum(Z[byPid[pid]], w);
    let r = pids.slice(); const drop = [], add = [];
    while (r.length > S.roster) {
      const cand = r.filter((pid) => !keep.includes(pid)).sort((a, b) => v(a) - v(b))[0];
      r = r.filter((x) => x !== cand); drop.push(cand);
    }
    for (let k = 0; r.length < S.roster && k < X.topFA[t].length; k++) { const pid = P[X.topFA[t][k]].pid; r.push(pid); add.push(pid); }
    return { r, drop, add };
  }
  let tfilt = "all", tcache = null;
  function findTrades() {
    const t0 = performance.now(), X = tradeCtx(), me = S.my;
    const S0 = S.rosters.map((_, t) => settle(active(t), t, X, []));
    const D0 = S0.map((x, t) => dists(rosterLine(x.r, t, X)));
    const base = D0.map((Dt, t) => expWins(t, Dt, D0));
    const cz = (pids) => pids.reduce((s, pid) => s + X.cons[byPid[pid]], 0);                       // consensus $
    const fz = (pids, t) => pids.reduce((s, pid) => s + FX.zsum(Z[byPid[pid]], X.W[t]) * X.share[byPid[pid]], 0);   // their need-weighted z, injury-scaled
    const pairs = (a) => { const o = []; for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) o.push([a[i], a[j]]); return o; };
    const top = (t, n) => active(t).slice().sort((a, b) => FX.zsum(Z[byPid[b]], X.W[t]) - FX.zsum(Z[byPid[a]], X.W[t])).slice(0, n);
    const mine = active(me), out = [];
    const mv = (x, b0) => {                 // roster moves the trade forces beyond what the team does anyway
      const add = x.add.slice(b0.add.length);
      return [x.drop.length && `drop ${x.drop.map(pname).join(", ")}`, add.length && `add FA ${add.map(pname).join(", ")}`].filter(Boolean).join(", ");
    };
    let nEval = 0;
    S.rosters.forEach((_, t) => {
      if (t === me) return;
      const theirs = active(t);
      const pk = [];
      mine.forEach((a) => theirs.forEach((b) => pk.push([[a], [b]])));
      const m2 = pairs(top(me, 9)), t2 = pairs(top(t, 9));
      m2.forEach((A) => theirs.forEach((b) => pk.push([A, [b]])));
      mine.forEach((a) => t2.forEach((B) => pk.push([[a], B])));
      pairs(top(me, 7)).forEach((A) => pairs(top(t, 7)).forEach((B) => pk.push([A, B])));
      pk.forEach(([A, B]) => {
        // cheap screen: skip packages that are clearly bad for you on your own weighted value
        if (fz(B, me) - fz(A, me) < -1.5) return;
        nEval++;
        const sm = settle(mine.filter((x) => !A.includes(x)).concat(B), me, X, B);
        const st = settle(theirs.filter((x) => !B.includes(x)).concat(A), t, X, A);
        const Dm = dists(rosterLine(sm.r, me, X)), Dt = dists(rosterLine(st.r, t, X));
        const ln = D0.slice(); ln[me] = Dm; ln[t] = Dt;
        const em = expWins(me, Dm, ln), et = expWins(t, Dt, ln);
        const dMe = em.tot - base[me].tot, dThem = et.tot - base[t].tot;
        if (dMe < 0.05) return;
        // their consensus gain also pays for any player they must drop (and credits a free agent they add)
        const extra = st.add.slice(S0[t].add.length);
        const dCons = cz(A) - cz(B) - cz(st.drop) + cz(extra), dFit = fz(A, t) - fz(B, t) - fz(st.drop, t) + fz(extra, t);
        let kind = null;
        if (dThem >= 0.02) kind = "ww";
        else if (dMe >= 0.12 && dCons >= 2) kind = "wl";
        if (!kind) return;
        const cg = (e, b) => CATS.map((c) => [c, e.per[c] - b.per[c]]).filter((x) => x[1] > 0.03).sort((x, y) => y[1] - x[1]).slice(0, 3).map((x) => CAT_LABEL[x[0]]);
        out.push({ t, A, B, dMe, dThem, dCons, dFit, kind, gMe: cg(em, base[me]), gThem: cg(et, base[t]), nm: mv(sm, S0[me]), nt: mv(st, S0[t]) });
      });
    });
    out.sort((a, b) => b.dMe - a.dMe);
    return { out, nEval, ms: performance.now() - t0, base: base[me].tot };
  }
  function renderTrades() {
    if (!S.schedule) { $("#fx-body").innerHTML = `<p class="note">Start the season to search for trades.</p>`; return; }
    ensureLineups();
    const key = JSON.stringify([S.rosters, S.irl, S.punt, S.my, TODAY]);
    if (!tcache || tcache.key !== key) tcache = { key, res: findTrades() };
    const R = tcache.res, perTeam = {}, seen = new Set();
    const list = R.out.filter((x) => tfilt === "all" || x.kind === tfilt).filter((x) => {
      const k = x.B.join(","); if (seen.has(k)) return false;
      if ((perTeam[x.t] = (perTeam[x.t] || 0) + 1) > 3) return false;
      seen.add(k); return true;
    }).slice(0, 10);
    const names = (pids) => pids.map((pid) => `<b>${esc(pname(pid))}</b>${injTag(pid)}`).join(" + ");
    const sg = (x, d = 2) => `<span class="${x > 0 ? "pos" : x < 0 ? "neg" : ""}">${x > 0 ? "+" : ""}${fmt(x, d)}</span>`;
    const rows = list.map((x, j) => {
      const why = x.kind === "ww"
        ? `Both win more categories: you gain ${x.gMe.join(", ") || "overall"}; they gain ${x.gThem.join(", ") || "overall"} (${x.dCons > 0 ? "+" : ""}$${fmt(x.dCons, 0)} rankings value).`
        : `Looks like a win to them: <b>${x.dCons > 0 ? "+" : ""}$${fmt(x.dCons, 0)}</b> consensus value (rankings $), ${sg(x.dFit, 1)} z on their needs;
           but their category wins move ${sg(x.dThem)}/wk. You gain ${x.gMe.join(", ") || "overall"}.`;
      const X = tradeCtx(), inj = x.A.concat(x.B).filter((pid) => X.share[byPid[pid]] < 0.999)
        .map((pid) => `${pname(pid)} ${injText(pid)}: rankings value counted at ${fmt(100 * X.share[byPid[pid]], 0)}%`);
      const notes = [x.nm && `you ${x.nm}`, x.nt && `they ${x.nt}`, ...inj].filter(Boolean).join("; ");   // forced moves + injury discounts
      return `<tr><td class="col-text"><b>${x.kind === "ww" ? `<span class="pos">Win-win</span>` : `<span class="neg">Win-lose</span> they'd accept`}</b><br><small class="muted">${esc(S.names[x.t])}</small></td>
        <td class="col-text">You send ${names(x.A)}<br>You get ${names(x.B)}</td><td>${sg(x.dMe)}</td><td>${sg(x.dThem)}</td>
        <td class="col-text"><small>${why}${notes ? ` <span class="muted">(${esc(notes)})</span>` : ""}</small></td>
        <td><button class="link-btn fx-load" data-j="${j}">load trade</button></td></tr>`;
    }).join("");
    $("#fx-body").innerHTML = `
      <p class="note">Searches 1-for-1, 2-for-1, 1-for-2 and 2-for-2 swaps between ${esc(S.names[S.my])} and every other team
        (pairs from each side's top 9; 2-for-2 from the top 7; IR players excluded). Each roster is scored as expected category wins per week against the rest of the
        league over the next ${tradeCtx().days.length} game days, starting each day's best legal lineup by that team's own needs${S.punt.length ? ` (your punts, ${S.punt.map((c) => CAT_LABEL[c]).join(", ")}, ignored for you)` : ""}.
        <b>Win-win</b>: both teams project to win more categories. <b>Win-lose they'd accept</b>: you gain at least 0.12 cats/wk, their category fit gets worse,
        but they receive at least $2 more consensus value (pre-draft auction $ from equal-weight season z: how rankings and most managers price players), so it looks like a win to them.
        Injured players' consensus value is scaled by the share of remaining games after their CBS return date (out for season = $0), and their games before it don't score.
        Open roster spots are filled with the best free agent before and after, so a 2-for-1 isn't credited for a spot you could fill anyway.</p>
      <div class="conf-toggle fx-tf">${[["all", "All"], ["ww", "Win-win"], ["wl", "Win-lose they'd accept"]].map(([k, l]) =>
        `<button data-k="${k}" class="${k === tfilt ? "on" : ""}">${l}</button>`).join("")}</div>
      <p class="result-note">Your current expectation: ${fmt(R.base, 2)} category wins/wk. Checked ${R.nEval.toLocaleString()} packages in ${fmt(R.ms, 0)} ms; ${R.out.length} qualify.</p>
      ${list.length ? `<div class="table-scroll"><table class="grid fx-trades"><thead><tr><th class="col-text">Type / partner</th><th class="col-text">Trade</th>
        <th>You &Delta; cats/wk</th><th>They &Delta; cats/wk</th><th class="col-text">Why they'd say yes</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : `<p class="note">No qualifying trades for this filter.</p>`}`;
    document.querySelectorAll(".fx-tf button").forEach((b) => (b.onclick = () => { tfilt = b.dataset.k; renderTrades(); }));
    document.querySelectorAll(".fx-load").forEach((b) => (b.onclick = () => {
      const x = list[+b.dataset.j];
      tradeSel = { a: S.my, b: x.t, A: x.A.slice(), B: x.B.slice() };
      S.view = "teams"; save(); render();
      const el = $("#fx-trade-sec"); if (el) el.scrollIntoView();
    }));
  }

  /* ------------------------------------------------------------------ rosters, FA, trades */
  function renderTeams() {
    if (!S.rosters && !S.picks.length) { $("#fx-body").innerHTML = `<p class="note">Draft players first.</p>`; return; }
    if (S.rosters) ensureLineups();
    const R = S.rosters || rosters(), V = values(), own = owned();
    const tz = (t) => { const z = {}; CATS.forEach((c) => (z[c] = R[t].reduce((s, pid) => s + Z[byPid[pid]][c], 0))); return z; };
    const T = R.map((_, t) => tz(t));
    const rank = (c, t) => 1 + T.filter((z) => z[c] > T[t][c]).length;
    const fa = V.avail.slice().sort((a, b) => V.fit[b] - V.fit[a]).slice(0, 40);
    const ta = tradeSel;
    const side = (t, sel, id) => `<select id="${id}" multiple size="8" style="min-width:min(220px,100%);max-width:100%">${R[t].map((pid) => {
      const p = P[byPid[pid]]; return `<option value="${pid}" ${sel.includes(pid) ? "selected" : ""}>${esc(p.n)} (${fmt(FX.zsum(Z[byPid[pid]], weights(null)), 1)})</option>`; }).join("")}</select>`;
    const delta = (() => {
      if (!ta.A.length && !ta.B.length) return "";
      const d = (pids) => { const z = {}; CATS.forEach((c) => (z[c] = pids.reduce((s, pid) => s + Z[byPid[pid]][c], 0))); return z; };
      const out = d(ta.A), inn = d(ta.B);
      let cw = null;                       // change in expected category wins/week (trade-finder engine)
      if (S.rosters && ta.a !== ta.b) {
        const X = tradeCtx(), D0 = S.rosters.map((_, t) => dists(rosterLine(settle(active(t), t, X, []).r, t, X)));
        const ra = settle(active(ta.a).filter((x) => !ta.A.includes(x)).concat(ta.B), ta.a, X, ta.B).r;
        const rb = settle(active(ta.b).filter((x) => !ta.B.includes(x)).concat(ta.A), ta.b, X, ta.A).r;
        const ln = D0.slice(); ln[ta.a] = dists(rosterLine(ra, ta.a, X)); ln[ta.b] = dists(rosterLine(rb, ta.b, X));
        cw = [expWins(ta.a, ln[ta.a], ln).tot - expWins(ta.a, D0[ta.a], D0).tot, expWins(ta.b, ln[ta.b], ln).tot - expWins(ta.b, D0[ta.b], D0).tot];
      }
      const cwc = (x) => (cw ? `<td class="${x > 0.02 ? "pos" : x < -0.02 ? "neg" : ""}">${x > 0 ? "+" : ""}${fmt(x, 2)}</td>` : "");
      return `<div class="table-scroll"><table class="grid"><thead><tr><th class="col-text">Change in z</th>${CATS.map((c) => `<th>${CAT_LABEL[c]}</th>`).join("")}<th>Total</th>${cw ? "<th>Exp. cat wins/wk</th>" : ""}</tr></thead><tbody>
        <tr><td class="col-text">${esc(S.names[ta.a])}</td>${CATS.map((c) => zcell(inn[c] - out[c])).join("")}<td><b>${fmt(FX.zsum(inn, weights(ta.a)) - FX.zsum(out, weights(ta.a)), 2)}</b></td>${cw ? cwc(cw[0]) : ""}</tr>
        <tr><td class="col-text">${esc(S.names[ta.b])}</td>${CATS.map((c) => zcell(out[c] - inn[c])).join("")}<td><b>${fmt(FX.zsum(out, weights(ta.b)) - FX.zsum(inn, weights(ta.b)), 2)}</b></td>${cw ? cwc(cw[1]) : ""}</tr>
        </tbody></table></div><p class="note muted">Totals use each team's need weights (and your punts for your team). Exp. cat wins/wk: the trade finder's
        schedule-aware lineup model (over-limit rosters drop their lowest-value player; a freed spot is filled from free agents).</p>`;
    })();
    $("#fx-body").innerHTML = `
      <h3 class="sub-head">Category strength (sum of player z; rank in league)</h3>
      <div class="table-scroll"><table class="grid"><thead><tr><th class="col-text">Team</th>${CATS.map((c) => `<th>${CAT_LABEL[c]}</th>`).join("")}<th>Players</th></tr></thead><tbody>
      ${R.map((r, t) => `<tr class="${t === S.my ? "me" : ""}"><td class="col-text">${esc(S.names[t])}</td>${CATS.map((c) => `<td>${fmt(T[t][c], 1)} <small class="muted">#${rank(c, t)}</small></td>`).join("")}<td>${r.length - irList(t).length}${irList(t).length ? ` <small class="muted">+${irList(t).length} IR</small>` : ""}</td></tr>`).join("")}
      </tbody></table></div>
      <div class="controls"><label>Roster <select id="fx-rt">${R.map((_, t) => `<option value="${t}" ${t === (S.rt ?? S.my) ? "selected" : ""}>${esc(S.names[t])}</option>`).join("")}</select></label></div>
      <div class="table-scroll"><table class="grid"><thead><tr>${HEAD}<th></th></tr></thead><tbody>
      ${R[S.rt ?? S.my].map((pid) => playerRow(byPid[pid], V, own, S.rosters ? `<td>${irList(S.rt ?? S.my).includes(pid) ? '<b class="neg">IR</b> ' : ""}<button class="link-btn fx-drop" data-pid="${pid}">drop</button></td>` : "<td></td>")).join("")}</tbody></table></div>
      ${S.rosters ? `<p class="result-note">Active ${active(S.rt ?? S.my).length}/${S.roster}, IR ${irList(S.rt ?? S.my).length}/${S.ir || 0}. Set lineups and IR on the Lineup & IR tab.</p>` : ""}
      ${S.rosters ? `<h3 class="sub-head">Free agents (best Fit $ for ${esc(S.names[S.rt ?? S.my])})</h3>
      <div class="table-scroll"><table class="grid"><thead><tr>${HEAD}<th></th></tr></thead><tbody>
      ${fa.map((i) => playerRow(i, V, own, `<td><button class="link-btn fx-add" data-pid="${P[i].pid}">add</button></td>`)).join("")}</tbody></table></div>
      <h3 class="sub-head" id="fx-trade-sec">Trade</h3>
      <div class="controls"><label>Team A <select id="fx-ta">${R.map((_, t) => `<option value="${t}" ${t === ta.a ? "selected" : ""}>${esc(S.names[t])}</option>`).join("")}</select></label>
        <label>Team B <select id="fx-tb">${R.map((_, t) => `<option value="${t}" ${t === ta.b ? "selected" : ""}>${esc(S.names[t])}</option>`).join("")}</select></label></div>
      <div class="controls"><div><small class="muted">${esc(S.names[ta.a])} sends</small><br>${side(ta.a, ta.A, "fx-sa")}</div>
        <div><small class="muted">${esc(S.names[ta.b])} sends</small><br>${side(ta.b, ta.B, "fx-sb")}</div></div>
      ${delta}
      <div class="controls"><button class="btn" id="fx-trade" ${ta.A.length || ta.B.length ? "" : "disabled"}>Execute trade</button></div>` : ""}`;
    const re = () => renderTeams();
    $("#fx-rt").onchange = (e) => { S.rt = +e.target.value; save(); re(); };
    document.querySelectorAll(".fx-drop").forEach((b) => (b.onclick = () => {
      const t = S.rt ?? S.my; S.rosters[t] = S.rosters[t].filter((x) => x !== +b.dataset.pid);
      S.log.push({ type: "drop", team: t, pid: +b.dataset.pid, week: S.week }); ensureLineups(); save(); re(); }));
    document.querySelectorAll(".fx-add").forEach((b) => (b.onclick = () => {
      const t = S.rt ?? S.my;
      if (active(t).length >= S.roster) { alert(`Active roster is full (${S.roster}). Drop a player (or move an OUT player to IR) first.`); return; }
      const bad = irList(t).filter((pid) => !irEligible(pid));
      if (bad.length) { alert(`${bad.map(pname).join(", ")} is on IR but no longer listed OUT. Activate or drop him first.`); return; }
      S.rosters[t].push(+b.dataset.pid); S.log.push({ type: "add", team: t, pid: +b.dataset.pid, week: S.week }); ensureLineups(); save(); re(); }));
    if ($("#fx-ta")) {
      $("#fx-ta").onchange = (e) => { ta.a = +e.target.value; ta.A = []; re(); };
      $("#fx-tb").onchange = (e) => { ta.b = +e.target.value; ta.B = []; re(); };
      $("#fx-sa").onchange = (e) => { ta.A = Array.from(e.target.selectedOptions).map((o) => +o.value); re(); };
      $("#fx-sb").onchange = (e) => { ta.B = Array.from(e.target.selectedOptions).map((o) => +o.value); re(); };
      $("#fx-trade").onclick = () => {
        if (ta.a === ta.b) { alert("Pick two different teams."); return; }
        // IR players who are traded arrive on the new team's active roster
        const nA = active(ta.a).filter((x) => !ta.A.includes(x)).length + ta.B.length, nB = active(ta.b).filter((x) => !ta.B.includes(x)).length + ta.A.length;
        const drops = [];
        for (const [t, n, inc] of [[ta.a, nA, ta.B], [ta.b, nB, ta.A]]) {
          if (n <= S.roster) continue;
          const w = weights(t), pool = active(t).filter((x) => !ta.A.includes(x) && !ta.B.includes(x))
            .sort((x, y) => FX.zsum(Z[byPid[x]], w) - FX.zsum(Z[byPid[y]], w)).slice(0, n - S.roster);
          if (t === S.my && !confirm(`${S.names[t]} would have ${n} active players (limit ${S.roster}). Drop ${pool.map(pname).join(", ")}?`)) return;
          pool.forEach((pid) => drops.push([t, pid]));
        }
        S.irl[ta.a] = irList(ta.a).filter((x) => !ta.A.includes(x)); S.irl[ta.b] = irList(ta.b).filter((x) => !ta.B.includes(x));
        S.rosters[ta.a] = S.rosters[ta.a].filter((x) => !ta.A.includes(x)).concat(ta.B);
        S.rosters[ta.b] = S.rosters[ta.b].filter((x) => !ta.B.includes(x)).concat(ta.A);
        S.log.push({ type: "trade", a: ta.a, b: ta.b, A: ta.A, B: ta.B, week: S.week });
        drops.forEach(([t, pid]) => { S.rosters[t] = S.rosters[t].filter((x) => x !== pid); S.log.push({ type: "drop", team: t, pid, week: S.week }); });
        ta.A = []; ta.B = []; ensureLineups(); save(); re();
      };
    }
  }

  function renderData() {
    $("#fx-body").innerHTML = `
      <p class="note">Your league is saved in this browser automatically. Copy the text below to back it up or move it
        to another device; paste a saved league and press Load to restore it.</p>
      <textarea id="fx-json" rows="10" style="width:100%;font-family:var(--mono);font-size:12px">${esc(JSON.stringify(S))}</textarea>
      <div class="controls"><button class="btn" id="fx-load">Load</button>
        <button class="link-btn" id="fx-reset">reset league (delete everything)</button></div>
      <h3 class="sub-head">Transactions</h3>
      <p class="note">${S.log.length ? S.log.map((x) => x.type === "trade"
        ? `Week ${x.week}: trade ${esc(S.names[x.a])} sends ${x.A.map((pid) => esc(P[byPid[pid]].n)).join(", ") || "nothing"}; ${esc(S.names[x.b])} sends ${x.B.map((pid) => esc(P[byPid[pid]].n)).join(", ") || "nothing"}`
        : `Week ${x.week}: ${esc(S.names[x.team])} ${x.type === "ir" ? "moves to IR" : x.type === "activate" ? "activates from IR" : x.type + "s"} ${esc(pname(x.pid))}`).join("<br>") : "None yet."}</p>`;
    $("#fx-load").onclick = () => {
      try { const s = migrate(JSON.parse($("#fx-json").value)); if (!s) throw new Error("bad version"); S = s; recomputeZ(); ensureLineups(); save(); render(); }
      catch (e) { alert("Could not read that league: " + e.message); }
    };
    $("#fx-reset").onclick = () => { if (confirm("Delete this league and start over?")) { S = defaults(); recomputeZ(); save(); render(); } };
  }

  /* ------------------------------------------------------------------ ESPN league import (local file only) */
  const normName = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/['’`.]/g, "").replace(/[^a-z]+/g, " ").replace(/\b(jr|sr|ii|iii|iv|v)\b/g, " ").replace(/\s+/g, " ").trim();
  function importESPN(J) {
    if (!J || J.source !== "espn" || !Array.isArray(J.teams) || !Array.isArray(J.weeks)) throw new Error("not an ESPN league file from fetch_espn_league.py");
    const same = !!(S.espn && S.espn.id === J.id);
    if (!same && (S.rosters || S.picks.length) && !confirm(`Replace your current league with ESPN league "${J.name}"?`)) return;
    const idx = {}; P.forEach((p, i) => { const k = normName(p.n); (idx[k] = idx[k] || []).push(i); });
    const last = {}; P.forEach((p, i) => { const k = normName(p.n).split(" ").pop() + "|" + p.t; (last[k] = last[k] || []).push(i); });
    const tix = {}; J.teams.forEach((tm, t) => (tix[tm.id] = t));
    const unmatched = [], elig = {}, slotsWanted = [], taken = new Set();
    const rosters = [], irl = [], lineup = [];
    J.teams.forEach((tm, t) => {
      const R = [], IR = [], L = new Array(FX.SLOTS.length).fill(null);
      (tm.roster || []).forEach((r) => {
        let c = idx[normName(r.name)] || [];
        if (c.length > 1) c = c.filter((i) => P[i].t === r.proTeam).concat(c);          // team as tiebreak
        if (!c.length) c = (last[normName(r.name).split(" ").pop() + "|" + r.proTeam] || []).length === 1 ? last[normName(r.name).split(" ").pop() + "|" + r.proTeam] : [];
        const i = c.find((x) => !taken.has(P[x].pid));
        if (i == null) { unmatched.push(`${r.name} (${r.proTeam}, ${tm.name})`); return; }
        const pid = P[i].pid; taken.add(pid); R.push(pid);
        if (r.positions) elig[pid] = r.positions;
        if (r.slot === "IR") IR.push(pid);
        else if (r.slot && r.slot !== "BE") {
          const j = FX.SLOTS.findIndex((x, jj) => x === r.slot && L[jj] == null);
          if (j >= 0) { L[j] = pid; slotsWanted.push([pid, j, tm.name]); }
        }
      });
      rosters.push(R); irl.push(IR); lineup.push(L);
    });
    const sl = J.slots || {}, act = FX.SLOTS.length;
    const reg = J.weeks.filter((w) => !w.playoff), po = J.weeks.filter((w) => w.playoff);
    const old = same ? S : defaults();
    // my team: the owner named in the file (fetch_espn_league.py --me <ESPN name>), else the first team
    const me = String(J.me || "").toLowerCase();
    const mine = me ? J.teams.findIndex((tm) => (tm.owners || []).some((o) => String(o).toLowerCase() === me)) : 0;
    S = { ...old, v: 2, phase: "season", mode: "espn", picks: [], log: same ? old.log : [],
          teams: J.teams.length, names: J.teams.map((tm) => tm.name).concat(old.names.slice(J.teams.length)),
          my: same ? Math.min(old.my, J.teams.length - 1) : Math.max(0, mine),
          roster: Object.entries(sl).filter(([k]) => k !== "IR").reduce((s, [, v]) => s + v, 0) || act + 3, ir: sl.IR != null ? sl.IR : 1,
          playoffTeams: J.playoffTeams || 4, playoffWeeks: po.length, startWeek: 1,
          rosters, irl, lineup, lu: {}, results: {}, view: same ? old.view : "season",
          schedule: reg.map((w) => (w.matchups || []).map((m) => [tix[m.home], tix[m.away]]).filter((x) => x[0] != null && x[1] != null)),
          espn: { id: J.id, me: J.me || null, name: J.name, fetched: J.fetched, season: J.season, currentWeek: J.currentWeek,
                  weeks: reg.concat(po).map((w) => ({ week: w.week, start: w.start, end: w.end, playoff: !!w.playoff, matchups: w.matchups || [] })),
                  teamIds: J.teams.map((tm) => tm.id), owners: J.teams.map((tm) => tm.owners || []), records: J.teams.map((tm) => tm.record || null),
                  unmatched, illegal: [], elig, matched: taken.size } };
    recomputeZ();                          // league size, and EL with ESPN positions
    S.espn.illegal = slotsWanted.filter(([pid, j]) => !EL[byPid[pid]].includes(j)).map(([pid, j, tn]) => `${pname(pid)} at ${FX.SLOTS[j]} (${tn})`);
    // your current ESPN lineup is "set by you" from today through the fetch date
    const asOf = String(J.fetched).slice(0, 10);
    S.lu[S.my] = {}; DATES.filter((d) => d >= TODAY && d <= (asOf > TODAY ? asOf : TODAY)).forEach((d) => (S.lu[S.my][d] = lineup[S.my].slice()));
    fresh(); ensureLineups();
    S.week = curWeekK(); tcache = null;
    finalizeReal(); save(); render();
  }
  document.addEventListener("change", (e) => {
    const el = e.target.closest && e.target.closest(".fx-espn-file"); if (!el || !el.files || !el.files[0]) return;
    const fr = new FileReader();
    fr.onload = () => { try { importESPN(JSON.parse(fr.result)); } catch (err) { alert("Could not import that ESPN league: " + err.message); } };
    fr.readAsText(el.files[0]);
  });

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fx-view]"); if (!b) return;
    S.view = b.dataset.fxView; save(); render();
  });
  window.renderFantasy = render;
})();
