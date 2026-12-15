/* BOOKER trade finder (Trade Machine page).
 * Searches every 1-for-1 to 2-for-2 deal between one team and the other 29, valued on BOOKER's LIVE
 * in-season ratings and expected minutes shares (D.trade.live, from forecast/sequential.py).
 *   team net   = sum(share * rating) + (5 - sum share) * replacement; shares over 5 squeeze the
 *                lowest-rated players first
 *   wins       = games left * delta net * (k / 82)
 *   title odds = each team's live odds moved along its own simulated curve (live_odds.py, +/-1.5 net,
 *                same seed); a cross-team logistic fit is only the fallback
 *   value $    = lambda * delta wins * $ per win + delta annual contract surplus (contract model), with
 *                lambda = 0.25 + the team's live playoff odds: a team out of the race values wins this
 *                season less than a contender does, which is what makes a deal good for both sides
 * Players without a known contract (2026 rookies: no salary in the payload) are not searched.
 * Lineup fit is NOT a term: two pre-registered tests (2026-12-15) found it too small to move team or
 * player forecasts. Description only: the trade valuation itself has not been backtested.
 */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const num = (v) => typeof v === "number" && isFinite(v);
  const sg = (v, d = 1) => (num(v) ? (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(v).toFixed(d) : "—");
  const mon = (v) => (num(v) ? (v < 0 ? "−" : "+") + "$" + (Math.abs(v) / 1e6).toFixed(1) + "M" : "—");
  const MAXC = 11;                       // tradeable candidates per team (by expected share)
  let M = null;

  // Fallback when a build has no live block (e.g. the first build after a deploy, or the offseason):
  // the payload's own projected ratings and minutes, with preseason odds; labelled on the page.
  function preseasonLive(D, T) {
    const pre = (D.preseason || []).filter((r) => r.season === T.season);
    if (!pre.length || !T.players) return null;
    const per5 = (T.teamBudget || 19680) / 5, players = {}, teams = {};
    T.players.forEach((p) => { players[p.pid] = [p.impactOff || 0, p.impactDef || 0, Math.min(1, (p.projMin || p.minutes || 0) / per5)]; });
    pre.forEach((r) => { teams[r.team] = { w: 0, l: 0, gp: 0, left: 82, projWins: r.projWins, pChamp: r.pChamp || 0,
      pPlayoff: r.pPlayoff || 0, netNow: r.predNet }; });
    return { asOf: null, repl: T.baselineReplacement != null ? T.baselineReplacement : -0.75, players, teams, fallback: true };
  }

  function model() {
    if (M) return M;
    const D = window.BOOKER || {}, T = D.trade;
    let L = T && T.live;
    if (T && (!L || !L.players || !L.teams)) L = preseasonLive(D, T);
    if (!T || !L) return null;
    const by = {};
    T.players.forEach((p) => {
      const v = L.players[p.pid]; if (!v) return;
      (by[p.team] = by[p.team] || []).push({ pid: p.pid, player: p.player, team: p.team, r: v[0] + v[1], share: v[2],
        sal: p.marketAav2026 || 0, surplus: p.surplus || 0, age: p.age, known: !!(p.isKnownDeal && p.marketAav2026) });
    });
    Object.values(by).forEach((l) => l.sort((a, b) => b.share - a.share));
    // $ per win: slope of the contract model's fair salary on WAA (players with WAA > 0)
    const pts = T.players.filter((p) => p.waaTotal > 0 && p.fairAav2026 > 0);
    const mx = pts.reduce((a, p) => a + p.waaTotal, 0) / pts.length, my = pts.reduce((a, p) => a + p.fairAav2026, 0) / pts.length;
    const perWin = pts.reduce((a, p) => a + (p.waaTotal - mx) * (p.fairAav2026 - my), 0) / pts.reduce((a, p) => a + (p.waaTotal - mx) ** 2, 0);
    // title odds: logit(p) = a + b * net across the 30 teams, applied as a shift from each team's own odds
    const tm = Object.entries(L.teams), lg = (p) => Math.log(Math.max(p, 1e-3) / (1 - Math.max(p, 1e-3)));
    const xs = tm.map(([, t]) => t.netNow), ys = tm.map(([, t]) => lg(t.pChamp));
    const xm = xs.reduce((a, b) => a + b, 0) / xs.length, ym = ys.reduce((a, b) => a + b, 0) / ys.length;
    const bT = xs.reduce((a, x, i) => a + (x - xm) * (ys[i] - ym), 0) / xs.reduce((a, x) => a + (x - xm) ** 2, 0);
    M = { T, L, by, perWin, bT, kGame: T.k / 82, repl: L.repl };
    return M;
  }

  function net(list) {
    const l = list.slice().sort((a, b) => b.r - a.r);
    let tot = l.reduce((a, p) => a + p.share, 0), over = Math.max(0, tot - 5), v = 0;
    for (let i = l.length - 1; i >= 0; i--) {           // squeeze the lowest-rated first
      const cut = Math.min(over, l[i].share); over -= cut;
      v += (l[i].share - cut) * l[i].r;
    }
    return v + Math.max(0, 5 - tot) * M.repl;
  }
  // title odds: each team moved along its OWN simulated curve (live_odds.title_sensitivity: the title
  // sim re-run with that team's net +/-bump, same seed); cross-team logistic fit only as a fallback
  const lgt = (p) => { p = Math.min(Math.max(p, 1e-4), 0.999); return Math.log(p / (1 - p)); };
  function champ(team, dNet) {
    const t = M.L.teams[team], p0 = Math.max(t.pChamp, 1e-4);
    let slope = M.bT;
    if (num(t.pUp) && num(t.bump) && t.bump > 0) {
      const b0 = t.pChampBase != null ? t.pChampBase : t.pChamp;
      slope = dNet >= 0 ? (lgt(t.pUp) - lgt(b0)) / t.bump : (lgt(b0) - lgt(t.pDown)) / t.bump;
    }
    return 1 / (1 + Math.exp(-(lgt(p0) + slope * dNet))) - p0;
  }
  function legal(outSal, inSal) {                      // the Trade Machine's matching rule
    if (outSal <= inSal || (outSal <= 0 && inSal <= 0)) return true;
    return inSal >= 1.25 * outSal + 250000 - 1;
  }
  const combos = (l, k) => {
    const out = [];
    l.forEach((a, i) => { out.push([a]); if (k > 1) l.slice(i + 1).forEach((b) => out.push([a, b])); });
    return out;
  };
  function side(team, out, inc) {
    const base = M.by[team], ids = new Set(out.map((p) => p.pid));
    const after = base.filter((p) => !ids.has(p.pid)).concat(inc);
    const dNet = net(after) - net(base), left = M.L.teams[team].left;
    const dW = left * dNet * M.kGame;
    const dSur = inc.reduce((a, p) => a + p.surplus, 0) - out.reduce((a, p) => a + p.surplus, 0);
    const lam = 0.25 + M.L.teams[team].pPlayoff;
    return { dNet, dW, dCh: champ(team, dNet), dSur, lam, val: lam * dW * M.perWin + dSur,
      salOut: out.reduce((a, p) => a + p.sal, 0), salIn: inc.reduce((a, p) => a + p.sal, 0) };
  }

  function search(team, goal, k, needLegal, needPartner) {
    const cand = (t) => M.by[t].filter((p) => p.known).slice(0, MAXC);
    const mine = combos(cand(team), k), res = [];
    Object.keys(M.by).forEach((pt) => {
      if (pt === team || !M.L.teams[pt]) return;
      const theirs = combos(cand(pt), k);
      mine.forEach((out) => theirs.forEach((inc) => {
        const a = side(team, out, inc), b = side(pt, inc, out);
        if (needLegal && !(legal(a.salOut, a.salIn) && legal(b.salOut, b.salIn))) return;
        const short = Math.max(0, -b.val), netA = a.val - (needPartner ? short : 0);
        if (netA <= 0) return;                            // not worth it after making the partner whole
        const score = goal === "title" ? a.dCh : goal === "wins" ? a.dW : netA;
        if (score <= 0) return;
        res.push({ pt, out, inc, a, b, score, short, netA });
      }));
    });
    res.sort((x, y) => y.score - x.score);
    const seen = {}, top = [];                          // at most 2 ideas per target player
    for (const r of res) {
      const key = r.inc.map((p) => p.pid).sort().join(",");
      seen[key] = (seen[key] || 0) + 1;
      if (seen[key] > 2) continue;
      top.push(r); if (top.length >= 20) break;
    }
    return { top, n: res.length };
  }

  function render() {
    const box = $("#tf-body"); if (!box) return;
    if (!model()) { box.innerHTML = `<p class="result-note">Live in-season data not in this build.</p>`; return; }
    const team = $("#tf-team").value, goal = $("#tf-goal").value, k = +$("#tf-size").value;
    const t0 = performance.now();
    const { top, n } = search(team, goal, k, $("#tf-legal").checked, $("#tf-partner").checked);
    const nm = (l) => l.map((p) => `${p.player} <span class="ci">${sg(p.r)}</span>`).join(" + ");
    const rows = top.map((r, i) => `<tr><td class="col-text"><b>${nm(r.inc)}</b><div class="ci">from ${r.pt}</div></td>
      <td class="col-text">${nm(r.out)}</td>
      <td class="${r.a.dW >= 0 ? "pos" : "neg"}">${sg(r.a.dW)}</td><td class="${r.a.dCh >= 0 ? "pos" : "neg"}">${sg(100 * r.a.dCh)}</td>
      <td>${mon(r.a.val)}</td><td class="${r.b.dW >= 0 ? "pos" : "neg"}">${sg(r.b.dW)}</td><td>${mon(r.b.dSur)}</td><td>${r.short > 0 ? mon(r.short).replace("+", "") : "—"}</td><td><b>${mon(r.netA)}</b></td>
      <td><button type="button" class="btn tf-load" data-i="${i}">Load</button></td></tr>`).join("");
    box.innerHTML = top.length ? `<div class="table-scroll"><table class="grid"><thead><tr>
        <th class="col-text">${team} gets</th><th class="col-text">${team} sends</th><th>${team} wins</th><th>${team} title pts</th><th>${team} value</th>
        <th>partner wins</th><th>partner contracts</th><th>partner needs</th><th>${team} net value</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="result-note">${n.toLocaleString()} deals passed the filters (${Math.round(performance.now() - t0)} ms). ${M.L.fallback ? "Wins = full season (preseason view; live data not in this build)." : `Wins = rest of season (${M.L.teams[team].left} games left for ${team}).`}
      Value = λ × wins × ${mon(M.perWin).replace("+", "")} per win (contract model) + change in annual contract surplus; λ = 0.25 + playoff odds (${team} ${(0.25 + M.L.teams[team].pPlayoff).toFixed(2)}), so contenders value wins now more than teams out of the race.
      Players without a known contract (2026 rookies) are left out. "Partner needs" = the value the partner loses on its own scale; with the box ticked, ${team} is assumed to pay it in other assets
      (picks, prospects, cash; not modelled here) and only deals still worth it afterwards are shown. "Load" puts the deal in the Trade Machine below,
      which values players on the 2027 preseason projection, so its numbers differ.</p>`
      : `<p class="result-note">No deal passes these filters.</p>`;
    box.querySelectorAll(".tf-load").forEach((b) => b.addEventListener("click", () => load(top[+b.dataset.i], team)));
  }

  function load(r, team) {
    const a = $("#trade-team-a"), b = $("#trade-team-b");
    a.value = team; a.dispatchEvent(new Event("change"));
    b.value = r.pt; b.dispatchEvent(new Event("change"));
    const pick = (sel, ids) => Array.from($(sel).options).forEach((o) => { o.selected = ids.includes(+o.value); });
    pick("#trade-players-a", r.out.map((p) => p.pid)); pick("#trade-players-b", r.inc.map((p) => p.pid));
    $("#trade-run").click();
    $("#trade-cards").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  window.tradeFinderModel = () => { const m = model(); return m && { perWin: m.perWin, bT: m.bT, kGame: m.kGame, repl: m.repl }; };
  window.tradeFinderSearch = (team, goal, k, lg = true, pt = true) => (model() ? search(team, goal, k, lg, pt) : null);
  window.renderTradeFinder = function () {
    const sel = $("#tf-team");
    if (!sel) return;
    if (!model()) {
      const T = (window.BOOKER || {}).trade;
      sel.innerHTML = Object.keys((T && T.teamNet) || {}).sort().map((t) => `<option value="${t}">${t}</option>`).join("");
      sel.disabled = true; $("#tf-run").disabled = true;
      $("#tf-body").innerHTML = `<p class="result-note">Trade finder data is not in this build; it returns with the next site rebuild.</p>`;
      return;
    }
    if (!sel.options.length || sel.disabled) {
      const teams = Object.keys(M.by).filter((t) => M.L.teams[t]).sort();
      const machineA = $("#trade-team-a") && $("#trade-team-a").value;
      sel.innerHTML = teams.map((t) => `<option value="${t}">${t}</option>`).join("");
      sel.value = teams.includes(machineA) ? machineA : teams.includes("ATL") ? "ATL" : teams[0];
      sel.disabled = false; $("#tf-run").disabled = false;
      if (!sel.dataset.wired) {                         // wire once: button, and re-search on any control change
        $("#tf-run").addEventListener("click", render);
        ["#tf-team", "#tf-goal", "#tf-size", "#tf-legal", "#tf-partner"].forEach((id) => $(id).addEventListener("change", render));
        sel.dataset.wired = "1";
      }
      $("#tf-asof").textContent = M.L.fallback
        ? "preseason ratings and odds (live in-season data not in this build)"
        : `live ratings as of ${M.L.asOf}`;
    }
  };
})();
