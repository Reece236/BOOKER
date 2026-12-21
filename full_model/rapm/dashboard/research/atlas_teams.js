/* Skills and styles atlas, part two: team styles. Uses helpers from atlas.js and ../data/research_styles.js */
(function () {
  "use strict";
  const A = window.ATLAS, T = window.BOOKER_RESEARCH_STYLES, root = document.getElementById("teams-part");
  if (!A || !root) return;
  if (!T) { root.innerHTML = "<p>The team half is not built yet.</p>"; return; }
  const { h, s, lin, f, sg, hover, seg, COL } = A;
  const ST = {}; T.styles.forEach(x => { ST[x.key] = x; }); const keys = T.styles.map(x => x.key);
  const L = k => ST[k].label, col = k => COL[ST[k].side] || "#7b5bb5";
  const rng = (o, d) => "[" + sg(o.lo, d) + ", " + sg(o.hi, d) + "]", rngu = (o, d) => f(o.lo, d) + " to " + f(o.hi, d);
  const fmtRaw = (k, v) => v == null ? "n/a" : ST[k].fmt === "pct" ? (100 * v).toFixed(1) + "%" : (+v).toFixed(Math.abs(v) < 5 ? 3 : 1);
  const P = T.persistence, S = T.stabilization, C = T.coach, W = T.winning, M = T.meta;
  const n = (v, d) => '<span class="num">' + (typeof v === "number" ? (d === 0 ? Math.round(v).toLocaleString() : v.toFixed(d == null ? 2 : d)).replace("-", "\u2212") : v) + "</span>";
  const sec = (id, title) => { const e = h("h2", { id, text: title }); root.appendChild(e); };
  const p = html => root.appendChild(h("p", { html }));
  const fig = (id, cap) => { const d = h("div", { id }); root.appendChild(h("figure", { class: "fig" }, [d, h("figcaption", { html: cap })])); return d; };
  const box = (sum, html) => root.appendChild(h("details", { class: "box" }, [h("summary", { text: sum }), h("div", { html })]));
  function rowsChart(rows, o) {   // generic dot-and-interval or bar rows. rows: {k,label,v,lo,hi,color,strong,tip,right}
    const Wd = 900, rh = o.rh || 24, x0 = o.x0 || 250, x1 = o.x1 || 720, H = rows.length * rh + 44, x = lin(o.dom[0], o.dom[1], x0, x1), g = s("svg", { viewBox: "0 0 " + Wd + " " + H });
    const cl = v => Math.max(o.dom[0], Math.min(o.dom[1], v));
    o.ticks.forEach(t => { g.appendChild(s("line", { class: "ax", x1: x(t), x2: x(t), y1: 4, y2: H - 34, "stroke-dasharray": t === (o.zero == null ? 0 : o.zero) ? "" : "2 3", stroke: t === (o.zero == null ? 0 : o.zero) ? "#999" : "" })); g.appendChild(s("text", { x: x(t), y: H - 18, "text-anchor": "middle", text: o.tf ? o.tf(t) : t })); });
    if (o.xlabel) g.appendChild(s("text", { class: "mut", x: (x0 + x1) / 2, y: H - 2, "text-anchor": "middle", text: o.xlabel }));
    rows.forEach((r, i) => {
      const y = 8 + i * rh + rh / 2;
      g.appendChild(s("text", { class: "lbl", x: x0 - 10, y: y + 4, "text-anchor": "end", text: r.label, "font-weight": r.strong ? 600 : 400 }));
      if (o.bar) { const b = s("rect", { x: Math.min(x(o.zero || 0), x(cl(r.v))), y: y - rh / 2 + 4, width: Math.max(1, Math.abs(x(cl(r.v)) - x(o.zero || 0))), height: rh - 8, rx: 2, fill: r.color, opacity: r.strong === false ? .3 : .85 }); if (r.tip) hover(b, r.tip); g.appendChild(b); }
      if (r.lo != null) g.appendChild(s("line", { x1: x(cl(r.lo)), x2: x(cl(r.hi)), y1: y, y2: y, stroke: o.bar ? "#1d1d1f" : r.color, "stroke-width": o.bar ? 1.2 : 4, opacity: o.bar ? 1 : .35, "stroke-linecap": "round" }));
      if (r.v2 != null) { g.appendChild(s("line", { x1: x(cl(r.v)), x2: x(cl(r.v2)), y1: y, y2: y, stroke: r.color, "stroke-width": 3, opacity: r.strong ? .8 : .3 })); g.appendChild(s("circle", { cx: x(cl(r.v2)), cy: y, r: 5, fill: "#fff", stroke: "#999", "stroke-width": 1.5 })); }
      if (!o.bar) { const d = s("circle", { cx: x(cl(r.v)), cy: y, r: 5.5, fill: r.strong ? "#1d1d1f" : r.color, class: "pt" }); if (r.tip) hover(d, r.tip); g.appendChild(d); }
      if (r.right) g.appendChild(s("text", { x: x1 + 14, y: y + 4, text: r.right, "font-weight": r.strong ? 600 : 400 }));
    });
    return g;
  }

  /* ---------------- prose + figures ---------------- */
  const top = keys.slice().sort((a, b) => P[b].diff.d - P[a].diff.d), dk = k => P[k].diff.d != null ? P[k].diff : { d: P[k].diff.r, lo: P[k].diff.lo, hi: P[k].diff.hi };
  p("A team's style is how it plays, apart from how well: how fast, where its shots come from, who takes them, what it gives up. The sample is " + n(M.n_team_seasons, 0) + " team-seasons from 2017-18 to 2025-26 and " + n(T.styles.length, 0) + " styles. As with players, every number is measured against that season's league average.");
  root.appendChild(h("div", { class: "take", html: "<b>The short version</b>A team's shot diet is visible within a week and belongs to the roster. Its defensive habits and its passing belong to the coach, and mostly leave with him. No style we can measure predicts which teams beat their forecast, or who wins a given matchup." }));

  sec("tspeed", "How fast a style shows");
  p("Split a team's games into odd and even, and ask how well the halves agree. Where a team shoots from is settled almost at once: " + L("fg3a_rate").toLowerCase() + " is half real after " + n(S.fg3a_rate.half_signal_games.k, 0) + " games and pace after " + n(S.pace.half_signal_games.k, 0) + ". The percentage opponents shoot from three would need " + n(S.opp_fg3_pct.half_signal_games.k, 0) + " games, nearly two seasons. After a full season it is " + n(Math.round(100 * S.opp_fg3_pct.signal_share_82) + "%") + " real.");
  (function () {
    const d = fig("tfig-speed", "<b>Figure 8. What you know about a team after a given number of games.</b> The share of the spread between teams that is real at that point. Orange: offense. Blue: defense. Purple: tempo. Hover for the interval.");
    const out = h("div"), lab = h("b", { class: "num" }), sl = h("input", { type: "range", min: 1, max: 82, value: 15, style: "width:260px", oninput: draw });
    d.appendChild(h("div", { class: "ctl" }, [h("span", { text: "Games played:" }), sl, lab])); d.appendChild(out);
    function draw() {
      const g = +sl.value; lab.textContent = g + (g === 1 ? " game" : " games");
      const rows = keys.map(k => ({ k, label: L(k), v: g / (g + S[k].half_signal_games.k), color: col(k), tip: "<b>" + L(k) + "</b><br>" + ST[k].plain + "<br>Half real after " + f(S[k].half_signal_games.k, 0) + " games (" + rngu(S[k].half_signal_games, 0) + ")<br>Odd and even games agree at " + f(S[k].split_half_r.r) + "<br>First 15 games against the rest: " + f(S[k].first15_r.r) })).sort((a, b) => b.v - a.v);
      rows.forEach(r => { r.right = Math.round(r.v * 100) + "%"; });
      out.innerHTML = ""; out.appendChild(rowsChart(rows, { bar: true, dom: [0, 1], ticks: [0, .25, .5, .75, 1], zero: 0, tf: t => Math.round(t * 100) + "%", xlabel: "share of the difference between teams that is real, not luck" }));
    }
    draw();
  })();
  p("This is why early-season reads on a team's defense are so often wrong. Twenty games tell you how a team wants to play. They tell you little about whether opponents will keep missing.");

  sec("tmap", "A map of team styles");
  const c0 = T.map.components[0], c1 = T.map.components[1];
  p("Sixteen styles are too many to hold in mind, so the map below squeezes them onto two axes that capture " + n(Math.round(100 * T.map.explained_first_two) + "%") + " of how teams differ. Left to right runs from <i>" + c0.low_means.split(":")[0].toLowerCase() + "</i> to <i>" + c0.high_means.split(":")[0].toLowerCase() + "</i>. Bottom to top runs from <i>" + c1.low_means.split(":")[0].toLowerCase() + "</i> to <i>" + c1.high_means.split(":")[0].toLowerCase() + "</i>. Pick a team to trace its path through the seasons.");
  (function () {
    const d = fig("tfig-map", "<b>Figure 9. Every team-season, by how it played.</b> Each dot is one team in one season. Colour is net rating: green teams outscored opponents, red were outscored. Squares mark a season that opened with a new coach. The two axes are a summary; they leave out about two-thirds of how teams differ, and the names are a reading of which styles load on each.");
    const teams = [...new Set(T.teams.map(t => t.team))].sort(); let team = "BOS", season = "all";
    const ts = h("select", { onchange: e => { team = e.target.value; draw(); } }); ["(none)"].concat(teams).forEach(t => ts.appendChild(h("option", { value: t, text: t }))); ts.value = team;
    const ss = h("select", { onchange: e => { season = e.target.value; draw(); } }); ["all"].concat(M.seasons).forEach(v => ss.appendChild(h("option", { value: v, text: v === "all" ? "All seasons" : (v - 1) + "-" + String(v).slice(2) })));
    const out = h("div"); d.appendChild(h("div", { class: "ctl" }, [h("span", { text: "Trace a team:" }), ts, h("span", { text: "Season:" }), ss])); d.appendChild(out);
    const nc = v => { const t = Math.max(-1, Math.min(1, v / 9)); return t >= 0 ? "rgb(" + Math.round(200 - 140 * t) + "," + Math.round(200 - 60 * t) + "," + Math.round(200 - 140 * t) + ")" : "rgb(" + Math.round(200 + 10 * -t) + "," + Math.round(200 - 145 * -t) + "," + Math.round(200 - 155 * -t) + ")"; };
    function draw() {
      const Wd = 900, H = 560, x0 = 40, x1 = 860, y0 = 500, y1 = 30, xs = T.teams.map(t => t.x), ys = T.teams.map(t => t.y), mx = Math.max(...xs.map(Math.abs)) + .3, my = Math.max(...ys.map(Math.abs)) + .3;
      const x = lin(-mx, mx, x0, x1), y = lin(-my, my, y0, y1), g = s("svg", { viewBox: "0 0 " + Wd + " " + H });
      g.appendChild(s("line", { class: "ax", x1: x(0), x2: x(0), y1: y0, y2: y1 })); g.appendChild(s("line", { class: "ax", x1: x0, x2: x1, y1: y(0), y2: y(0) }));
      g.appendChild(s("text", { class: "mut", x: x1, y: y(0) - 6, "text-anchor": "end", text: c0.high_means.split(":")[0] + " \u2192" })); g.appendChild(s("text", { class: "mut", x: x0, y: y(0) - 6, text: "\u2190 " + c0.low_means.split(":")[0] }));
      g.appendChild(s("text", { class: "mut", x: x(0) + 6, y: y1 - 8, text: "\u2191 " + c1.high_means.split(":")[0] })); g.appendChild(s("text", { class: "mut", x: x(0) + 6, y: y0 + 16, text: "\u2193 " + c1.low_means.split(":")[0] }));
      const tipf = t => "<b>" + t.team + " " + (t.season - 1) + "-" + String(t.season).slice(2) + "</b><br>" + t.coach + (t.new_coach ? " (new)" : "") + "<br>Net rating " + sg(t.net, 1) + "<br>" + ["pace", "fg3a_rate", "rim_rate", "opp_tov_rate", "ast_rate"].filter(k => t.raw[k] != null).map(k => L(k) + ": " + fmtRaw(k, t.raw[k])).join("<br>");
      T.teams.forEach(t => { const on = (season === "all" || +season === t.season), mine = t.team === team; if (!on && !mine) return;
        const at = { fill: nc(t.net), opacity: mine ? 1 : (team === "(none)" ? .9 : .45), stroke: mine ? "#1d1d1f" : "#fff", "stroke-width": mine ? 1.8 : .8, class: "pt" };
        const e = t.new_coach ? s("rect", Object.assign({ x: x(t.x) - 5, y: y(t.y) - 5, width: 10, height: 10 }, at)) : s("circle", Object.assign({ cx: x(t.x), cy: y(t.y), r: mine ? 6.5 : 5 }, at));
        hover(e, () => tipf(t)); g.appendChild(e); });
      if (team !== "(none)") { const path = T.teams.filter(t => t.team === team).sort((a, b) => a.season - b.season);
        g.insertBefore(s("path", { d: "M" + path.map(t => x(t.x) + "," + y(t.y)).join("L"), fill: "none", stroke: "#1d1d1f", "stroke-width": 1.4, opacity: .7 }), g.children[6] || null);
        path.forEach(t => g.appendChild(s("text", { x: x(t.x) + 8, y: y(t.y) - 7, text: "'" + String(t.season).slice(2), class: "lbl" }))); }
      out.innerHTML = ""; out.appendChild(g);
    }
    draw();
  })();
  p("Good teams sit to the right: the left-to-right axis has a correlation of " + n(T.map.r_with_net[0]) + " with net rating. That is mostly because teams with stars concentrate their shots and turn it over less, not because playing through a star is a tactic open to anyone.");

  sec("tcoach", "Coach or roster?");
  p("Compare a team's style this season with last season's, once for teams that kept their coach (" + n(P.pace.same_coach.n, 0) + " pairs) and once for teams that changed him (" + n(P.pace.new_coach.n, 0) + "). If a style survives a coaching change, the roster owns it. If it doesn't, the coach did.");
  (function () {
    const d = fig("tfig-coach", "<b>Figure 10. What a new coach changes.</b> Filled dot: how much of a style carries to next season when the coach changes. Open dot: when he stays. Bold rows have a 90% interval on the gap that excludes zero. Second view: for the 22 coaches who moved, how much of the style of his old team shows up at his new one in year one, with the new team's own past held fixed.");
    let mode = "keep"; const out = h("div");
    d.appendChild(h("div", { class: "ctl" }, [seg([["keep", "Same coach vs new coach"], ["carry", "What a coach brings with him"]], mode, v => { mode = v; draw(); }), h("span", { html: '<span style="color:#1d1d1f">&#9679;</span> new coach &nbsp; <span style="color:#999">&#9675;</span> same coach' })])); d.appendChild(out);
    function draw() {
      let g;
      if (mode === "keep") {
        const rows = keys.map(k => { const df = P[k].diff, dv = df.d != null ? df.d : df.r; return { k, label: L(k), v: P[k].new_coach.r, v2: P[k].same_coach.r, color: col(k), strong: df.lo > 0 || df.hi < 0, dv, right: sg(dv) + " [" + sg(df.lo) + ", " + sg(df.hi) + "]",
          tip: "<b>" + L(k) + "</b><br>Same coach: " + f(P[k].same_coach.r) + " (" + rngu(P[k].same_coach) + ")<br>New coach: " + f(P[k].new_coach.r) + " (" + rngu(P[k].new_coach) + ")<br>All pairs: " + f(P[k].all.r) }; }).sort((a, b) => b.dv - a.dv);
        g = rowsChart(rows, { dom: [-.2, 1], ticks: [-.2, 0, .2, .4, .6, .8, 1], tf: t => t.toFixed(1), xlabel: "correlation between this season's style and next season's (numbers at right: same coach minus new coach)" });
      } else {
        const rows = keys.map(k => ({ k, label: L(k), v: C[k].carry.b, lo: C[k].carry.lo, hi: C[k].carry.hi, color: col(k), strong: C[k].carry.lo > 0 || C[k].carry.hi < 0, right: sg(C[k].carry.b) + " " + rng(C[k].carry),
          tip: "<b>" + L(k) + "</b><br>Weight on the coach's old-team style: " + sg(C[k].carry.b) + " " + rng(C[k].carry) + "<br>Weight on the new team's own last season: " + sg(C[k].own_prev.b) + " " + rng(C[k].own_prev) + "<br>" + C[k].n_moves + " coach moves" })).sort((a, b) => b.v - a.v);
        g = rowsChart(rows, { dom: [-.8, 1.2], ticks: [-.8, -.4, 0, .4, .8, 1.2], tf: t => sg(t, 1), xlabel: "weight on the style of the coach's previous team (1 = he brings all of it)" });
      }
      out.innerHTML = ""; out.appendChild(g);
    }
    draw();
  })();
  const fo = P.opp_tov_rate, dr = P.dreb_rate, as = P.ast_rate, t3 = P.fg3a_rate, rm = P.rim_rate;
  p("Forcing turnovers carries at " + n(fo.same_coach.r) + " with the same coach and " + n(fo.new_coach.r) + " with a new one. Defensive rebounding goes from " + n(dr.same_coach.r) + " to " + n(dr.new_coach.r) + ", and assist rate from " + n(as.same_coach.r) + " to " + n(as.new_coach.r) + ". Those are habits a staff drills. Three-point rate (" + n(t3.same_coach.r) + " and " + n(t3.new_coach.r) + ") and rim rate (" + n(rm.same_coach.r) + " and " + n(rm.new_coach.r) + ") barely notice who is coaching: shooters shoot.");
  p("Does a coach bring his style to his next job? For most styles, no: pooled over all of them the weight on his old team is " + n(M.coach.pooled_carry.b) + " [" + sg(M.coach.pooled_carry.lo) + ", " + sg(M.coach.pooled_carry.hi) + "]. The exceptions are three-point habits. How many threes his old team allowed shows up at his new one with a weight of " + n(C.opp_fg3a_rate.carry.b) + ", and how many it took with " + n(C.fg3a_rate.carry.b) + ". Pace does not travel at all (" + n(C.pace.carry.b) + "). This rests on " + n(M.coach.n_moves, 0) + " moves by " + n(M.coach.n_coaches, 0) + " coaches, and four of seventeen styles clearing zero is only a little more than chance would give, so treat it as a lead.");
  p('Does that make some coaches worth more points than others? There is a separate page for that: <a href="coaches.html">coach ratings, and why they are small</a>.');
  box("How it's measured", "<p>Each style is a within-season z-score. Carry-over is the correlation between season <i>s</i> and <i>s</i>+1 for the same franchise; intervals re-draw the 30 franchises. For coach moves, the new team's style in the coach's first season is regressed on the new team's own previous-season style and on the coach's last style with his previous team. Five of the 22 moves use an old-team season the coach did not finish. A new coach and roster turnover relate about equally to how far a style moves (standardized weights " + f(M.coach.pooled_change_new_coach.beta) + " and " + f(M.coach.pooled_change_turnover.beta) + ").</p>");

  sec("twin", "What wins");
  p("Which styles go with winning? Looked at one at a time, the answer is mostly about talent: teams whose top three players take more of the shots are better (" + n(W.top3_share.r_net.r) + "), because those teams have stars. Hold the other styles fixed and what is left is the old list: take care of the ball, take it from the other team, rebound.");
  (function () {
    const d = fig("tfig-win", "<b>Figure 11. Styles and winning.</b> Correlation of each style with net rating, offense and defense across team-seasons, or (last view) net rating points per standard deviation with all other styles held fixed. Faded bars have intervals that include zero. For defense, a positive bar means fewer points allowed.");
    let mode = "r_net"; const out = h("div");
    d.appendChild(h("div", { class: "ctl" }, [seg([["r_net", "Net rating"], ["r_off", "Offense"], ["r_def_allowed", "Defense"], ["joint", "Others held fixed"]], mode, v => { mode = v; draw(); })])); d.appendChild(out);
    function draw() {
      const jt = mode === "joint", flip = mode === "r_def_allowed" ? -1 : 1;
      const rows = keys.map(k => { const o = jt ? W[k].joint_net_pts_per_sd : W[k][mode], v = flip * (jt ? o.b : o.r), lo = flip > 0 ? o.lo : -o.hi, hi = flip > 0 ? o.hi : -o.lo;
        return { k, label: L(k), v, lo, hi, color: col(k), strong: lo > 0 || hi < 0, right: sg(v) + " [" + sg(lo) + ", " + sg(hi) + "]", tip: "<b>" + L(k) + "</b><br>" + ST[k].plain + "<br>Higher means " + ST[k].higher_means }; }).sort((a, b) => b.v - a.v);
      out.innerHTML = ""; out.appendChild(rowsChart(rows, jt ? { bar: true, dom: [-2.2, 2.2], ticks: [-2, -1, 0, 1, 2], tf: t => sg(t, 0), xlabel: "net rating points per 100 possessions, per standard deviation of the style" } : { bar: true, dom: [-.7, .7], ticks: [-.6, -.3, 0, .3, .6], tf: t => sg(t, 1), xlabel: "correlation with " + (mode === "r_net" ? "net rating" : mode === "r_off" ? "points scored per 100" : "defense (fewer points allowed per 100)") }));
    }
    draw();
  })();
  const ff = M.winning.four_factors_on_offense;
  p("Shot diet matters far less than shot-making. Three-point rate has a correlation of " + n(W.fg3a_rate.r_off.r) + " with offense, and " + n(W.fg3a_rate.r_off_given_efg.r) + " once shooting efficiency is held fixed. What scores is making shots (weight " + n(ff.efg.beta) + "), then keeping the ball (" + n(ff.tov_rate.beta) + ") and offensive rebounds (" + n(ff.oreb_rate.beta) + "), with free throws a distant fourth (" + n(ff.ft_rate.beta) + ").");

  sec("tmiss", "Do styles predict surprise seasons?");
  const fm = M.forecast_miss;
  p("BOOKER makes a forecast for every team before the season. Does last season's style say who will beat it? Across " + n(fm.looks, 0) + " styles, " + n(fm.n_excl0_perf, 0) + " have a 90% interval that excludes zero, where chance alone would give about " + n(fm.expected_by_chance, 1) + ". Widen the intervals to allow for having looked " + n(fm.looks, 0) + " times and " + (fm.n_excl0_strict_perf === 0 ? "none is left" : n(fm.n_excl0_strict_perf, 0) + " are left") + ".");
  (function () {
    const d = fig("tfig-miss", "<b>Figure 12. Last season's style against this season's surprise.</b> Net rating points by which a team beat its preseason forecast, per standard deviation of the style it played the season before (" + fm.n + " team-seasons). Bold rows exclude zero at 90%; none does once the number of looks is allowed for.");
    let mode = "perf"; const out = h("div");
    d.appendChild(h("div", { class: "ctl" }, [seg([["perf", "Performance only"], ["net_miss", "Whole miss, injuries included"]], mode, v => { mode = v; draw(); })])); d.appendChild(out);
    function draw() {
      const rows = keys.map(k => { const o = T.forecast_miss[k][mode]; return { k, label: L(k), v: o.b, lo: o.lo, hi: o.hi, color: col(k), strong: o.excl0, right: sg(o.b) + " " + rng(o) }; }).sort((a, b) => b.v - a.v);
      out.innerHTML = ""; out.appendChild(rowsChart(rows, { dom: [-1.2, 1.2], ticks: [-1, -.5, 0, .5, 1], tf: t => sg(t, 1), xlabel: "net rating points above forecast, per standard deviation of last season's style" }));
    }
    draw();
  })();
  p("This matches the earlier roster research: 18 team-building features were tried against the same forecast and none survived. The leads worth watching next season are forcing turnovers (up) and pace and mid-range rate (down), and each is no more than a lead.");

  sec("tmatch", "Do style matchups decide games?");
  const mm = M.matchups, pre = T.matchups.filter(m => m.prestated);
  p("Fans talk about matchups: a team that crashes the glass against one that can't rebound, a three-point team against one that gives them up. If that mattered beyond how good the two teams are, it would show in the games. Across " + n(mm.n_games, 0) + " games, with each team's style taken from the season before, " + n(pre.filter(m => m.excl0).length, 0) + " of " + n(pre.length, 0) + " matchup terms has an interval that excludes zero, and none does after allowing for six looks.");
  (function () {
    const d = fig("tfig-match", "<b>Figure 13. Style against style.</b> Points of game margin, beyond what BOOKER's ratings already predicted, when the offense is one standard deviation above average in a style and the defense one standard deviation weak against it. The typical game misses its predicted margin by " + f(mm.resid_sd, 1) + " points, so every effect here is small.");
    const rows = T.matchups.map(m => ({ label: m.label, v: m.b, lo: m.lo, hi: m.hi, color: "#7b5bb5", strong: m.excl0, right: sg(m.b) + " [" + sg(m.lo) + ", " + sg(m.hi) + "]" }));
    d.appendChild(rowsChart(rows, { x0: 400, x1: 740, dom: [-.6, .6], ticks: [-.5, -.25, 0, .25, .5], tf: t => sg(t, 2), xlabel: "points of margin" }));
  })();
  p("The one lead is three-point teams against defenses that allow threes, worth about a fifth of a point. BOOKER's lineup-fit tests came out the same way: fit is visible in single lineups and vanishes at the level of teams and games.");

  sec("tteam", "Look up a team");
  p("Any team, any style, season by season, against the league average. Squares mark seasons that opened with a new coach.");
  (function () {
    const d = fig("tfig-team", "<b>Figure 14. One team's style over time.</b> The team's value (solid) against the league average that season (dashed). Hover a point for the coach and the team's rank that season.");
    const teams = [...new Set(T.teams.map(t => t.team))].sort(); let team = "BOS", k = "fg3a_rate";
    const ts = h("select", { onchange: e => { team = e.target.value; draw(); } }); teams.forEach(t => ts.appendChild(h("option", { value: t, text: t }))); ts.value = team;
    const ks = h("select", { onchange: e => { k = e.target.value; draw(); } }); keys.forEach(q => ks.appendChild(h("option", { value: q, text: L(q) }))); ks.value = k;
    const out = h("div"), note = h("div", { class: "ctl", style: "margin-top:6px" }); d.appendChild(h("div", { class: "ctl" }, [h("span", { text: "Team:" }), ts, h("span", { text: "Style:" }), ks])); d.appendChild(out); d.appendChild(note);
    function draw() {
      const rows = T.teams.filter(t => t.team === team).sort((a, b) => a.season - b.season), lg = T.trends[k], all = T.teams.map(t => t.raw[k]).filter(v => v != null);
      const Wd = 900, H = 320, x0 = 70, x1 = 860, y0 = 260, y1 = 20, x = lin(M.seasons[0] - .4, M.seasons[M.seasons.length - 1] + .4, x0, x1), y = lin(Math.min(...all), Math.max(...all), y0, y1), g = s("svg", { viewBox: "0 0 " + Wd + " " + H });
      const lo = Math.min(...all), hi = Math.max(...all); [0, .25, .5, .75, 1].forEach(q => { const v = lo + q * (hi - lo); g.appendChild(s("line", { class: "ax", x1: x0, x2: x1, y1: y(v), y2: y(v), "stroke-dasharray": "2 3" })); g.appendChild(s("text", { x: x0 - 8, y: y(v) + 4, "text-anchor": "end", text: fmtRaw(k, v) })); });
      M.seasons.forEach(sn => g.appendChild(s("text", { x: x(sn), y: y0 + 20, "text-anchor": "middle", text: "'" + String(sn).slice(2) })));
      g.appendChild(s("path", { d: "M" + M.seasons.filter(sn => lg[sn] != null).map(sn => x(sn) + "," + y(lg[sn])).join("L"), fill: "none", stroke: "#999", "stroke-width": 1.5, "stroke-dasharray": "5 4" }));
      g.appendChild(s("text", { class: "mut", x: x1, y: y(lg[M.seasons[M.seasons.length - 1]]) - 8, "text-anchor": "end", text: "league average" }));
      g.appendChild(s("path", { d: "M" + rows.map(t => x(t.season) + "," + y(t.raw[k])).join("L"), fill: "none", stroke: col(k), "stroke-width": 2.5 }));
      rows.forEach(t => { const same = T.teams.filter(q => q.season === t.season).map(q => q.raw[k]).sort((a, b) => b - a), rank = same.indexOf(t.raw[k]) + 1;
        const at = { fill: col(k), stroke: "#fff", "stroke-width": 1.5, class: "pt" }, e = t.new_coach ? s("rect", Object.assign({ x: x(t.season) - 6, y: y(t.raw[k]) - 6, width: 12, height: 12 }, at)) : s("circle", Object.assign({ cx: x(t.season), cy: y(t.raw[k]), r: 5.5 }, at));
        hover(e, "<b>" + team + " " + (t.season - 1) + "-" + String(t.season).slice(2) + "</b><br>" + L(k) + ": " + fmtRaw(k, t.raw[k]) + " (rank " + rank + " of 30, highest first)<br>" + t.coach + (t.new_coach ? ", new that season" : "") + "<br>Net rating " + sg(t.net, 1)); g.appendChild(e); });
      out.innerHTML = ""; out.appendChild(g); note.innerHTML = "<span><b>" + L(k) + ".</b> " + ST[k].plain + " Higher means " + ST[k].higher_means + ".</span>";
    }
    draw();
  })();

  sec("tscore", "What I expected, scored");
  p("Written and committed before the analysis. I was wrong more often here than for players, most of all about which styles belong to the coach.");
  const pr = h("div"); root.appendChild(pr);
  A.priors(pr, T.priors.map(q => ({ id: q.id, statement: q.statement, prior: Math.round(q.prob * 100), verdict: q.verdict, evidence: q.evidence })));
  box("Data notes for the team half", "<p>" + n(M.n_team_games, 0) + " team-games; team totals built from player box scores reproduce the final score in " + n(Math.round(1000 * M.team_game_match_rate) / 10 + "%") + " of them (2025-26 is the weakest season). Pace is a box-score estimate of possessions per 48 minutes. Shot locations come from the league's shot charts. Coaches are those who opened each season; mid-season changes are not modelled. Matchup styles are taken from each team's previous season, so nothing from the season being predicted is used.</p>");

  // table of contents: add the team lookup link and re-highlight
  const toc = document.querySelector('nav.toc a[href="#tscore"]'); if (toc) toc.parentNode.insertBefore(h("a", { href: "#tteam", text: "Look up a team" }), toc);
})();
