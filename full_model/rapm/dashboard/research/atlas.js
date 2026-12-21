/* Skills and styles atlas: interactive figures. No dependencies. Data: ../data/research_skills.js, ../data/research_styles.js */
(function () {
  "use strict";
  const K = window.BOOKER_RESEARCH_SKILLS, T = window.BOOKER_RESEARCH_STYLES || null;
  const NS = "http://www.w3.org/2000/svg";
  const COL = { offense: "#ed713a", defense: "#2a78c2", tempo: "#7b5bb5" };
  const $ = (s, r) => (r || document).querySelector(s);
  function h(tag, at, kids) {
    const e = document.createElement(tag);
    for (const k in at || {}) { if (k === "text") e.textContent = at[k]; else if (k === "html") e.innerHTML = at[k]; else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), at[k]); else e.setAttribute(k, at[k]); }
    (kids || []).forEach(c => c && e.appendChild(c)); return e;
  }
  function s(tag, at, kids) {
    const e = document.createElementNS(NS, tag);
    for (const k in at || {}) { if (k === "text") e.textContent = at[k]; else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), at[k]); else e.setAttribute(k, at[k]); }
    (kids || []).forEach(c => c && e.appendChild(c)); return e;
  }
  const lin = (d0, d1, r0, r1) => v => r0 + (v - d0) / (d1 - d0) * (r1 - r0);
  const f = (v, d) => v == null || isNaN(v) ? "n/a" : (+v).toFixed(d == null ? 2 : d);
  const sg = (v, d) => v == null || isNaN(v) ? "n/a" : (v > 0 ? "+" : v < 0 ? "\u2212" : "") + Math.abs(v).toFixed(d == null ? 2 : d);
  const ci = (c, d) => "[" + sg(c[0], d) + ", " + sg(c[1], d) + "]";
  const ciu = (c, d) => "[" + f(c[0], d) + ", " + f(c[1], d) + "]";
  const tip = h("div", { id: "tip" }); document.body.appendChild(tip);
  function hover(el, html) {
    el.addEventListener("mousemove", e => { tip.innerHTML = typeof html === "function" ? html() : html; tip.style.opacity = 1; const w = tip.offsetWidth, x = Math.min(window.innerWidth - w - 8, e.clientX + 14); tip.style.left = Math.max(6, x) + "px"; tip.style.top = (e.clientY + 16) + "px"; });
    el.addEventListener("mouseleave", () => { tip.style.opacity = 0; });
    return el;
  }
  function seg(opts, cur, cb) {
    const w = h("span", { class: "seg" });
    opts.forEach(o => w.appendChild(h("button", { text: o[1], class: o[0] === cur ? "on" : "", onclick: ev => { [...w.children].forEach(b => b.classList.remove("on")); ev.target.classList.add("on"); cb(o[0]); } })));
    return w;
  }
  function axisX(g, x, y, ticks, fmt, label, x0, x1) {
    g.appendChild(s("line", { class: "ax", x1: x0, x2: x1, y1: y, y2: y }));
    ticks.forEach(t => { g.appendChild(s("line", { class: "ax", x1: x(t), x2: x(t), y1: y, y2: y + 4 })); g.appendChild(s("text", { x: x(t), y: y + 17, "text-anchor": "middle", text: fmt(t) })); });
    if (label) g.appendChild(s("text", { class: "mut", x: (x0 + x1) / 2, y: y + 34, "text-anchor": "middle", text: label }));
  }
  function axisY(g, y, x, ticks, fmt, label, x1) {
    ticks.forEach(t => { g.appendChild(s("line", { class: "ax", x1: x, x2: x1, y1: y(t), y2: y(t), "stroke-dasharray": t === 0 ? "" : "2 3" })); g.appendChild(s("text", { x: x - 6, y: y(t) + 4, "text-anchor": "end", text: fmt(t) })); });
    if (label) g.appendChild(s("text", { class: "mut", x: x - 40, y: y(ticks[ticks.length - 1]) - 14, "text-anchor": "start", text: label }));
  }
  const state = { skill: "usg", listeners: [] };
  function setSkill(k) { state.skill = k; state.listeners.forEach(fn => fn()); document.querySelectorAll("select.skillsel").forEach(e => { e.value = k; }); }
  function skillSelect() {
    const e = h("select", { class: "skillsel", onchange: ev => setSkill(ev.target.value) });
    K.order.forEach(k => e.appendChild(h("option", { value: k, text: K.skills[k].label }))); e.value = state.skill; return e;
  }
  const L = k => K.skills[k].label, R = k => K.results[k];
  const fill = (id, fn) => { const e = document.getElementById(id); if (e) { e.innerHTML = ""; fn(e); } };

  /* ---------- Fig 1: how fast a skill shows ---------- */
  function figSpeed(root) {
    let m = 500; const keys = K.order.filter(k => R(k).stabilization);
    const out = h("div"), lab = h("b", { class: "num" });
    const sl = h("input", { type: "range", min: 0, max: 100, value: 50, style: "width:260px", oninput: e => { m = Math.round(50 * Math.pow(60, e.target.value / 100) / 10) * 10; draw(); } });
    root.appendChild(h("div", { class: "ctl" }, [h("span", { text: "Minutes played:" }), sl, lab]));
    root.appendChild(out);
    function draw() {
      m = Math.round(50 * Math.pow(60, sl.value / 100) / 10) * 10; lab.textContent = m.toLocaleString() + " minutes (about " + Math.max(1, Math.round(m / 30)) + " games as a starter)";
      const rows = keys.map(k => ({ k, km: R(k).stabilization.half_signal_minutes, sh: m / (m + R(k).stabilization.half_signal_minutes) })).sort((a, b) => b.sh - a.sh);
      const W = 900, rh = 25, x0 = 180, x1 = 820, H = rows.length * rh + 40, x = lin(0, 1, x0, x1);
      const g = s("svg", { viewBox: "0 0 " + W + " " + H });
      [0, .25, .5, .75, 1].forEach(t => { g.appendChild(s("line", { class: "ax", x1: x(t), x2: x(t), y1: 8, y2: H - 30, "stroke-dasharray": t === .5 ? "" : "2 3", stroke: t === .5 ? "#bbb" : "" })); g.appendChild(s("text", { x: x(t), y: H - 12, "text-anchor": "middle", text: Math.round(t * 100) + "%" })); });
      g.appendChild(s("text", { class: "mut", x: x(.5), y: H + 4, "text-anchor": "middle", text: "share of the difference between players that is real, not luck" }));
      rows.forEach((r, i) => {
        const y = 12 + i * rh, st = R(r.k).stabilization;
        g.appendChild(s("text", { class: "lbl", x: x0 - 8, y: y + 13, "text-anchor": "end", text: L(r.k) }));
        const bar = s("rect", { x: x0, y: y + 2, width: Math.max(1, x(r.sh) - x0), height: rh - 8, rx: 3, fill: COL[K.skills[r.k].side], opacity: .25 + .7 * r.sh, class: "pt", onclick: () => setSkill(r.k) });
        hover(bar, "<b>" + L(r.k) + "</b><br>Half real after " + st.half_signal_minutes.toLocaleString() + " minutes, 90% interval " + st.half_signal_minutes_ci[0].toLocaleString() + " to " + st.half_signal_minutes_ci[1].toLocaleString() + (st.half_signal_attempts ? "<br>That is about " + st.half_signal_attempts + " " + st.attempts_label : "") + "<br>A full season is " + Math.round(st.season_reliability * 100) + "% real");
        g.appendChild(bar);
        g.appendChild(s("text", { x: x(r.sh) + 6, y: y + 13, text: Math.round(r.sh * 100) + "%" }));
      });
      out.innerHTML = ""; out.appendChild(g);
    }
    draw();
  }

  /* ---------- Fig 2: skill map ---------- */
  function figMap(root) {
    let yk = "rapm"; const out = h("div");
    root.appendChild(h("div", { class: "ctl" }, [h("span", { text: "Worth to:" }), seg([["rapm", "Overall"], ["o_rapm", "Offense"], ["d_rapm", "Defense"]], yk, v => { yk = v; draw(); }),
      h("span", { html: '<span style="color:' + COL.offense + '">&#9679;</span> offensive skill &nbsp; <span style="color:' + COL.defense + '">&#9679;</span> defensive skill' })]));
    root.appendChild(out);
    function draw() {
      const W = 900, H = 470, x0 = 60, x1 = 860, y0 = 410, y1 = 24;
      const vals = K.order.map(k => K.value[yk][k].joint), mx = Math.max(.85, Math.max(...vals.map(Math.abs)) + .08);
      const x = lin(.35, 1, x0, x1), y = lin(-mx, mx, y0, y1), g = s("svg", { viewBox: "0 0 " + W + " " + H });
      axisX(g, x, y0, [.4, .5, .6, .7, .8, .9, 1], t => t.toFixed(1), "how much carries to next season (year-to-year correlation)", x0, x1);
      axisY(g, y, x0, [-.8, -.4, 0, .4, .8].filter(t => Math.abs(t) <= mx), t => sg(t, 1), "rating points per standard deviation, others fixed", x1);
      const pts = [];
      K.order.forEach(k => {
        const v = K.value[yk][k], px = x(R(k).persistence.r), py = y(v.joint), c = COL[K.skills[k].side];
        g.appendChild(s("line", { x1: px, x2: px, y1: y(v.ci[0]), y2: y(v.ci[1]), stroke: c, opacity: .35, "stroke-width": 2 }));
        const d = s("circle", { cx: px, cy: py, r: k === state.skill ? 8 : 6, fill: c, class: "pt", stroke: k === state.skill ? "#1d1d1f" : "#fff", "stroke-width": k === state.skill ? 2 : 1, onclick: () => setSkill(k) });
        hover(d, "<b>" + L(k) + "</b><br>" + K.skills[k].plain + "<br>Carries to next season: " + f(R(k).persistence.r) + "<br>Worth " + sg(v.joint) + " " + ci(v.ci) + " per SD with the other skills fixed<br>Alone: " + sg(v.alone));
        g.appendChild(d);
        pts.push({ k, px, py });
      });
      const boxes = pts.map(p => [p.px - 8, p.py - 8, p.px + 8, p.py + 8]);
      pts.sort((a, b) => b.px - a.px).forEach(p => {
        const w = L(p.k).length * 6.6 + 4, cand = [[10, -6, "start"], [10, 14, "start"], [-10, -6, "end"], [-10, 14, "end"], [10, 4, "start"], [-10, 4, "end"], [0, -14, "middle"], [0, 24, "middle"]];
        let best = cand[0], bo = 1e9;
        cand.forEach(c => { const xa = c[2] === "start" ? p.px + c[0] : c[2] === "end" ? p.px + c[0] - w : p.px - w / 2, bx = [xa, p.py + c[1] - 11, xa + w, p.py + c[1] + 3];
          let o = (bx[0] < x0 ? 500 : 0) + (bx[2] > W ? 500 : 0); boxes.forEach(q => { if (q.own === p.k) return; const ox = Math.min(bx[2], q[2]) - Math.max(bx[0], q[0]), oy = Math.min(bx[3], q[3]) - Math.max(bx[1], q[1]); if (ox > 0 && oy > 0) o += ox * oy; });
          if (o < bo - 1e-6) { bo = o; best = c; best.bx = bx; } });
        const bb = best.bx.slice(); boxes.push(bb);
        g.appendChild(s("text", { x: p.px + best[0], y: p.py + best[1], "text-anchor": best[2], text: L(p.k), class: p.k === state.skill ? "lbl" : "", "font-weight": p.k === state.skill ? 600 : 400 }));
      });
      out.innerHTML = ""; out.appendChild(g);
    }
    state.listeners.push(draw); draw();
  }

  /* ---------- Fig 3: aging ---------- */
  function ageSvg(k, W, H, mini) {
    const a = R(k).aging.curve.filter(p => p.age <= 37), lo = Math.min(...a.map(p => p.ci[0])), hi = Math.max(...a.map(p => p.ci[1]));
    const x0 = mini ? 4 : 56, x1 = W - (mini ? 4 : 20), y0 = H - (mini ? 6 : 44), y1 = mini ? 6 : 18;
    const ymin = mini ? -1.6 : Math.min(-.5, lo - .05), ymax = mini ? .3 : Math.max(.15, hi + .05);
    const x = lin(19, 37, x0, x1), y = lin(ymin, ymax, y0, y1), g = s("svg", { viewBox: "0 0 " + W + " " + H }), c = COL[K.skills[k].side];
    const cl = v => Math.max(ymin, Math.min(ymax, v));
    if (!mini) { axisX(g, x, y0, [19, 22, 25, 28, 31, 34, 37], t => t, "age", x0, x1); axisY(g, y, x0, [-1.5, -1, -.5, 0].filter(t => t >= ymin), t => sg(t, 1), "standard deviations from the highest age", x1); }
    else g.appendChild(s("line", { class: "ax", x1: x0, x2: x1, y1: y(0), y2: y(0) }));
    g.appendChild(s("path", { d: "M" + a.map(p => x(p.age) + "," + y(cl(p.ci[1]))).join("L") + "L" + a.slice().reverse().map(p => x(p.age) + "," + y(cl(p.ci[0]))).join("L") + "Z", fill: c, opacity: .15 }));
    g.appendChild(s("path", { d: "M" + a.map(p => x(p.age) + "," + y(cl(p.level))).join("L"), fill: "none", stroke: c, "stroke-width": mini ? 1.6 : 2.5 }));
    const pk = R(k).aging.peak_age; g.appendChild(s("circle", { cx: x(pk), cy: y(0), r: mini ? 2.5 : 4.5, fill: c }));
    if (!mini) {
      g.appendChild(s("text", { class: "lbl", x: x(pk), y: y(0) - 10, "text-anchor": "middle", text: "highest at " + pk }));
      const by = {}; R(k).aging.by_age.forEach(b => { by[b.age] = b; });
      a.forEach(p => { const b = by[p.age] || {}; hover(g.appendChild(s("rect", { x: x(p.age) - 12, y: y1, width: 24, height: y0 - y1, fill: "transparent" })), "<b>Age " + p.age + "</b><br>Level: " + sg(p.level) + " SD " + ci(p.ci) + (b.change != null ? "<br>Change to next season: " + sg(b.change) + " SD " + ci(b.change_ci) + "<br>" + b.n + " players" : "")); });
    }
    return g;
  }
  function figAge(root) {
    const out = h("div"), grid = h("div", { class: "grid", style: "margin-top:12px" });
    root.appendChild(h("div", { class: "ctl" }, [h("span", { text: "Skill:" }), skillSelect()])); root.appendChild(out); root.appendChild(grid);
    function draw() {
      out.innerHTML = ""; out.appendChild(ageSvg(state.skill, 900, 330, false)); grid.innerHTML = "";
      K.order.slice().sort((a, b) => R(a).aging.peak_age - R(b).aging.peak_age).forEach(k => {
        const m = h("div", { class: "mini" + (k === state.skill ? " on" : ""), onclick: () => setSkill(k) }, [h("div", { class: "nm", text: L(k) }), h("div", { class: "sub", text: "highest at " + R(k).aging.peak_age })]);
        m.appendChild(ageSvg(k, 150, 62, true)); grid.appendChild(m);
      });
    }
    state.listeners.push(draw); draw();
  }

  /* ---------- Fig 4: movers ---------- */
  function figMove(root) {
    let mode = "carry"; const out = h("div");
    root.appendChild(h("div", { class: "ctl" }, [seg([["carry", "How much carries over"], ["chg", "Average change"], ["vol", "Size of swings"]], mode, v => { mode = v; draw(); }),
      h("span", { html: '<span style="color:#1d1d1f">&#9679;</span> changed teams &nbsp; <span style="color:#aaa">&#9675;</span> stayed' })]));
    root.appendChild(out);
    function draw() {
      const get = k => { const p = R(k).portability; return mode === "carry" ? { a: p.carry_movers.v, b: p.carry_stayers.v, d: p.carry_diff } : mode === "chg" ? { a: p.mean_change_diff_sd.v, b: 0, d: p.mean_change_diff_sd } : { a: p.volatility_ratio.v, b: 1, d: { v: p.volatility_ratio.v - 1, ci: [p.volatility_ratio.ci[0] - 1, p.volatility_ratio.ci[1] - 1] } }; };
      const rows = K.order.map(k => Object.assign({ k }, get(k))).sort((p, q) => p.d.v - q.d.v);
      const dom = mode === "carry" ? [.35, 1.02] : mode === "chg" ? [-.3, .3] : [.8, 1.5];
      const W = 900, rh = 24, x0 = 180, x1 = 760, H = rows.length * rh + 46, x = lin(dom[0], dom[1], x0, x1), g = s("svg", { viewBox: "0 0 " + W + " " + H });
      const tk = mode === "carry" ? [.4, .5, .6, .7, .8, .9, 1] : mode === "chg" ? [-.3, -.2, -.1, 0, .1, .2, .3] : [.8, 1, 1.2, 1.4];
      tk.forEach(t => { g.appendChild(s("line", { class: "ax", x1: x(t), x2: x(t), y1: 6, y2: H - 36, "stroke-dasharray": "2 3" })); g.appendChild(s("text", { x: x(t), y: H - 20, "text-anchor": "middle", text: mode === "chg" ? sg(t, 1) : t.toFixed(1) })); });
      g.appendChild(s("text", { class: "mut", x: (x0 + x1) / 2, y: H - 3, "text-anchor": "middle", text: mode === "carry" ? "share of last season's edge over the league that shows up again" : mode === "chg" ? "movers' change minus stayers' change, in standard deviations" : "movers' typical swing as a multiple of stayers'" }));
      rows.forEach((r, i) => {
        const y = 10 + i * rh + rh / 2, sig = r.d.ci[0] > 0 || r.d.ci[1] < 0, c = COL[K.skills[r.k].side], p = R(r.k).portability;
        g.appendChild(s("text", { class: "lbl", x: x0 - 8, y: y + 4, "text-anchor": "end", text: L(r.k), "font-weight": sig ? 600 : 400 }));
        if (mode === "chg") g.appendChild(s("line", { x1: x(Math.max(dom[0], r.d.ci[0])), x2: x(Math.min(dom[1], r.d.ci[1])), y1: y, y2: y, stroke: c, opacity: .4, "stroke-width": 5, "stroke-linecap": "round" }));
        else g.appendChild(s("line", { x1: x(r.a), x2: x(r.b), y1: y, y2: y, stroke: c, opacity: sig ? .8 : .3, "stroke-width": 3 }));
        if (mode !== "chg") g.appendChild(s("circle", { cx: x(r.b), cy: y, r: 5, fill: "#fff", stroke: "#aaa", "stroke-width": 1.5 }));
        const d = s("circle", { cx: x(Math.max(dom[0], Math.min(dom[1], r.a))), cy: y, r: 5.5, fill: sig ? "#1d1d1f" : "#777", class: "pt", onclick: () => setSkill(r.k) });
        hover(d, "<b>" + L(r.k) + "</b><br>Carries over: movers " + f(p.carry_movers.v) + ", stayers " + f(p.carry_stayers.v) + "; difference " + sg(p.carry_diff.v) + " " + ci(p.carry_diff.ci) + "<br>Average change, movers minus stayers: " + sg(p.mean_change_diff_sd.v) + " SD " + ci(p.mean_change_diff_sd.ci) + "<br>Swings: " + f(p.volatility_ratio.v) + "x stayers' " + ciu(p.volatility_ratio.ci) + "<br>" + p.n_movers + " movers, " + p.n_stayers + " stayers");
        g.appendChild(d);
        g.appendChild(s("text", { x: x1 + 14, y: y + 4, text: (mode === "vol" ? f(r.a) + "x " + ciu([r.d.ci[0] + 1, r.d.ci[1] + 1]) : sg(r.d.v) + " " + ci(r.d.ci)), "font-weight": sig ? 600 : 400 }));
      });
      out.innerHTML = ""; out.appendChild(g);
    }
    draw();
  }

  /* ---------- Fig 5: jumps ---------- */
  function figJump(root) {
    let grp = "all", z0 = -0.3, z1 = 1.0; const out = h("div"), bars = h("div");
    const pct = z => Math.round(100 * (0.5 * (1 + erf(z / Math.SQRT2))));
    const s0 = h("input", { type: "range", min: -20, max: 20, value: -3, oninput: e => { z0 = e.target.value / 10; draw(); } }), s1 = h("input", { type: "range", min: -20, max: 20, value: 10, oninput: e => { z1 = e.target.value / 10; draw(); } });
    const l0 = h("b", { class: "num" }), l1 = h("b", { class: "num" });
    root.appendChild(h("div", { class: "ctl" }, [h("span", { text: "Skill:" }), skillSelect(), seg([["all", "All players"], ["young", "24 and under"], ["old", "28 and over"]], grp, v => { grp = v; draw(); })]));
    root.appendChild(h("div", { class: "ctl" }, [h("span", { text: "Two seasons ago:" }), s0, l0, h("span", { text: "Last season:" }), s1, l1]));
    root.appendChild(out); root.appendChild(bars);
    function draw() {
      const j = R(state.skill).jumps[grp], pred = j.b_old * z0 + j.b_new * z1;
      l0.textContent = pct(z0) + "th percentile"; l1.textContent = pct(z1) + "th percentile";
      const W = 900, H = 150, x = lin(-2.2, 2.2, 50, 850), g = s("svg", { viewBox: "0 0 " + W + " " + H }), c = COL[K.skills[state.skill].side];
      g.appendChild(s("line", { class: "ax", x1: 50, x2: 850, y1: 86, y2: 86 }));
      [-2, -1, 0, 1, 2].forEach(t => { g.appendChild(s("line", { class: "ax", x1: x(t), x2: x(t), y1: 82, y2: 90 })); g.appendChild(s("text", { x: x(t), y: 106, "text-anchor": "middle", text: pct(t) + "th" })); });
      g.appendChild(s("text", { class: "mut", x: 450, y: 126, "text-anchor": "middle", text: "percentile among regulars (50th = league average)" }));
      const mark = (z, col, lab, up) => { g.appendChild(s("circle", { cx: x(z), cy: 86, r: 7, fill: col, stroke: "#fff", "stroke-width": 1.5 })); g.appendChild(s("text", { x: x(z), y: up ? 66 : 50, "text-anchor": "middle", class: "lbl", text: lab })); g.appendChild(s("line", { x1: x(z), x2: x(z), y1: up ? 70 : 54, y2: 79, stroke: col })); };
      mark(z0, "#aaa", "two seasons ago", true); mark(z1, "#555", "last season", true);
      g.appendChild(s("line", { x1: x(z0), x2: x(z1), y1: 86, y2: 86, stroke: "#999", "stroke-width": 3, opacity: .5 }));
      mark(pred, c, "expected next: " + pct(pred) + "th", false);
      out.innerHTML = ""; out.appendChild(g);
      out.appendChild(h("div", { class: "cards" }, [
        h("div", { class: "card", html: '<div class="k">Share of the jump kept</div><div class="v">' + Math.round(j.b_new * 100) + '%</div><div class="s">with where he was before held fixed</div>' }),
        h("div", { class: "card", html: '<div class="k">Pull of the old level</div><div class="v">' + Math.round(j.b_old * 100) + '%</div><div class="s">the season before still counts this much</div>' }),
        h("div", { class: "card", html: '<div class="k">Weight on the newer season</div><div class="v">' + Math.round(j.weight_new * 100) + '%</div><div class="s">90% interval ' + Math.round(j.ci[0] * 100) + " to " + Math.round(j.ci[1] * 100) + "%; " + j.n.toLocaleString() + " players</div>" })]));
      const rows = K.order.map(k => ({ k, j: R(k).jumps[grp] })).sort((a, b) => b.j.b_new - a.j.b_new);
      const rh = 22, W2 = 900, x0 = 180, xx = lin(0, 1.05, x0, 840), H2 = rows.length * rh + 40, g2 = s("svg", { viewBox: "0 0 " + W2 + " " + H2 });
      [0, .25, .5, .75, 1].forEach(t => { g2.appendChild(s("line", { class: "ax", x1: xx(t), x2: xx(t), y1: 4, y2: H2 - 30, "stroke-dasharray": "2 3" })); g2.appendChild(s("text", { x: xx(t), y: H2 - 14, "text-anchor": "middle", text: Math.round(t * 100) + "%" })); });
      rows.forEach((r, i) => {
        const y = 6 + i * rh, cc = COL[K.skills[r.k].side];
        g2.appendChild(s("text", { class: "lbl", x: x0 - 8, y: y + 13, "text-anchor": "end", text: L(r.k), "font-weight": r.k === state.skill ? 700 : 400 }));
        const a = s("rect", { x: x0, y: y + 2, width: xx(r.j.b_new) - x0, height: rh - 7, fill: cc, opacity: .85, class: "pt", onclick: () => setSkill(r.k) });
        const b = s("rect", { x: xx(r.j.b_new), y: y + 2, width: xx(r.j.b_new + r.j.b_old) - xx(r.j.b_new), height: rh - 7, fill: cc, opacity: .28, class: "pt", onclick: () => setSkill(r.k) });
        const t = "<b>" + L(r.k) + "</b><br>Last season counts " + f(r.j.b_new) + ", the season before " + f(r.j.b_old) + "<br>The rest (" + f(Math.max(0, 1 - r.j.b_new - r.j.b_old)) + ") is pull back to the league average";
        hover(a, t); hover(b, t); g2.appendChild(a); g2.appendChild(b);
      });
      g2.appendChild(s("text", { class: "mut", x: 510, y: H2 - 0, "text-anchor": "middle", text: "dark: weight on last season   \u00b7   light: weight on the season before   \u00b7   white space: pull back to average" }));
      bars.innerHTML = ""; bars.appendChild(g2);
    }
    state.listeners.push(draw); draw();
  }
  function erf(x) { const t = 1 / (1 + .3275911 * Math.abs(x)), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - .284496736) * t + .254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; }

  /* ---------- Fig 6: value ---------- */
  function figValue(root) {
    let yk = "rapm"; const out = h("div");
    root.appendChild(h("div", { class: "ctl" }, [seg([["rapm", "Overall"], ["o_rapm", "Offense"], ["d_rapm", "Defense"]], yk, v => { yk = v; draw(); }),
      h("span", { html: "bar: with the other skills held fixed &nbsp; <b>|</b> tick: the skill looked at alone" })]));
    root.appendChild(out);
    function draw() {
      const rows = K.order.map(k => Object.assign({ k }, K.value[yk][k])).sort((a, b) => b.joint - a.joint);
      const W = 900, rh = 24, x0 = 180, x1 = 730, H = rows.length * rh + 40, x = lin(-1, 1, x0, x1), g = s("svg", { viewBox: "0 0 " + W + " " + H });
      [-1, -.5, 0, .5, 1].forEach(t => { g.appendChild(s("line", { class: "ax", x1: x(t), x2: x(t), y1: 4, y2: H - 30, "stroke-dasharray": t === 0 ? "" : "2 3", stroke: t === 0 ? "#999" : "" })); g.appendChild(s("text", { x: x(t), y: H - 14, "text-anchor": "middle", text: sg(t, 1) })); });
      g.appendChild(s("text", { class: "mut", x: (x0 + x1) / 2, y: H + 2, "text-anchor": "middle", text: "rating points per 100 possessions, per standard deviation of the skill" }));
      rows.forEach((r, i) => {
        const y = 6 + i * rh, c = COL[K.skills[r.k].side], cl = v => Math.max(-1, Math.min(1, v));
        g.appendChild(s("text", { class: "lbl", x: x0 - 8, y: y + 14, "text-anchor": "end", text: L(r.k) }));
        const b = s("rect", { x: Math.min(x(0), x(cl(r.joint))), y: y + 3, width: Math.abs(x(cl(r.joint)) - x(0)), height: rh - 9, fill: c, opacity: (r.ci[0] > 0 || r.ci[1] < 0) ? .85 : .3, class: "pt", onclick: () => setSkill(r.k) });
        hover(b, "<b>" + L(r.k) + "</b><br>Others fixed: " + sg(r.joint) + " " + ci(r.ci) + "<br>Alone: " + sg(r.alone));
        g.appendChild(b);
        g.appendChild(s("line", { x1: x(cl(r.ci[0])), x2: x(cl(r.ci[1])), y1: y + rh / 2 - 1, y2: y + rh / 2 - 1, stroke: "#1d1d1f", "stroke-width": 1.2 }));
        g.appendChild(s("line", { x1: x(cl(r.alone)), x2: x(cl(r.alone)), y1: y + 1, y2: y + rh - 4, stroke: "#1d1d1f", "stroke-width": 2.5 }));
        g.appendChild(s("text", { x: x1 + 12, y: y + 14, text: sg(r.joint) + " " + ci(r.ci) }));
      });
      out.innerHTML = ""; out.appendChild(g);
    }
    draw();
  }

  /* ---------- Fig 7: player explorer ---------- */
  function figPlayer(root) {
    const ids = Object.keys(K.players), byName = {}; ids.forEach(id => { byName[K.players[id].name] = id; });
    const names = Object.keys(byName).sort(); let pid = byName["Jaylen Brown"] || ids[0];
    const dl = h("datalist", { id: "atlas-players" }); names.forEach(n => dl.appendChild(h("option", { value: n })));
    const inp = h("input", { type: "search", list: "atlas-players", value: K.players[pid].name, placeholder: "Search a player", onchange: e => { if (byName[e.target.value]) { pid = byName[e.target.value]; draw(); } } });
    const out = h("div"), prof = h("div");
    root.appendChild(dl); root.appendChild(h("div", { class: "ctl" }, [h("span", { text: "Player:" }), inp, h("span", { text: "Skill:" }), skillSelect()])); root.appendChild(out); root.appendChild(prof);
    const pct = z => Math.round(100 * (0.5 * (1 + erf(z / Math.SQRT2))));
    function draw() {
      const P = K.players[pid], ci_ = K.player_cols.indexOf(state.skill), rows = P.rows.filter(r => r[ci_] != null);
      const W = 900, H = 300, x0 = 56, x1 = 870, y0 = 250, y1 = 16, g = s("svg", { viewBox: "0 0 " + W + " " + H });
      if (!rows.length) { out.innerHTML = "<p style='font-family:var(--sans);font-size:14px'>Not enough attempts in this skill for " + P.name + ".</p>"; } else {
        const xs = rows.map(r => r[0]), x = lin(Math.min(...xs) - .5, Math.max(...xs) + .5, x0, x1), y = lin(-3, 3, y0, y1), c = COL[K.skills[state.skill].side];
        axisY(g, y, x0, [-2, -1, 0, 1, 2], t => pct(t) + "th", "percentile", x1);
        rows.forEach(r => { g.appendChild(s("text", { x: x(r[0]), y: y0 + 18, "text-anchor": "middle", text: "'" + String(r[0]).slice(2) })); if (r[1] != null) g.appendChild(s("text", { class: "mut", x: x(r[0]), y: y0 + 33, "text-anchor": "middle", text: "age " + r[1] })); });
        // typical path: start at his first season, apply the age curve and the pull to average
        const cur = {}; R(state.skill).aging.curve.forEach(p => { cur[p.age] = p.level; }); const carry = R(state.skill).persistence.r;
        if (rows[0][1] != null) {
          let z = rows[0][ci_] / 100, pts = [[rows[0][0], z]];
          for (let i = 1; i < rows.length; i++) { const a0 = rows[i - 1][1], a1 = rows[i][1]; if (a0 == null || a1 == null) break; const steps = rows[i][0] - rows[i - 1][0]; for (let q = 0; q < steps; q++) z = z * carry; z += (cur[Math.min(38, a1)] || 0) - (cur[Math.min(38, a0)] || 0); pts.push([rows[i][0], z]); }
          g.appendChild(s("path", { d: "M" + pts.map(p => x(p[0]) + "," + y(Math.max(-3, Math.min(3, p[1])))).join("L"), fill: "none", stroke: "#999", "stroke-width": 1.5, "stroke-dasharray": "5 4" }));
          const lp = pts[pts.length - 1]; g.appendChild(s("text", { class: "mut", x: x(lp[0]) + 6, y: y(Math.max(-3, Math.min(3, lp[1]))) + 4, text: "typical" }));
        }
        g.appendChild(s("path", { d: "M" + rows.map(r => x(r[0]) + "," + y(r[ci_] / 100)).join("L"), fill: "none", stroke: c, "stroke-width": 2.5 }));
        rows.forEach(r => { const lg = (K.league[state.skill] || {})[r[0]]; const raw = lg ? lg[0] + r[ci_] / 100 * lg[1] : null;
          hover(g.appendChild(s("circle", { cx: x(r[0]), cy: y(r[ci_] / 100), r: 5.5, fill: c, stroke: "#fff", "stroke-width": 1.5, class: "pt" })), "<b>" + P.name + ", " + (r[0] - 1) + "-" + String(r[0]).slice(2) + "</b><br>" + L(state.skill) + ": " + (raw == null ? "" : f(raw, Math.abs(raw) < 2 ? 3 : 1) + " " + K.skills[state.skill].unit + ", ") + pct(r[ci_] / 100) + "th percentile<br>" + r[2].toLocaleString() + " minutes" + (r[1] != null ? ", age " + r[1] : "")); });
        out.innerHTML = ""; out.appendChild(g);
      }
      const last = P.rows[P.rows.length - 1], W2 = 900, rh = 21, H2 = K.order.length * rh + 30, xx = lin(0, 100, 180, 820), g2 = s("svg", { viewBox: "0 0 " + W2 + " " + H2 });
      g2.appendChild(s("line", { class: "ax", x1: xx(50), x2: xx(50), y1: 0, y2: H2 - 26, stroke: "#999" }));
      [0, 25, 50, 75, 100].forEach(t => g2.appendChild(s("text", { x: xx(t), y: H2 - 8, "text-anchor": "middle", text: t + "th" })));
      K.order.forEach((k, i) => {
        const v = last[K.player_cols.indexOf(k)], y = 4 + i * rh; g2.appendChild(s("text", { class: "lbl", x: 172, y: y + 13, "text-anchor": "end", text: L(k), "font-weight": k === state.skill ? 700 : 400 }));
        if (v == null) { g2.appendChild(s("text", { class: "mut", x: xx(50) + 6, y: y + 13, text: "too few attempts" })); return; }
        const p = pct(v / 100); g2.appendChild(s("rect", { x: Math.min(xx(50), xx(p)), y: y + 3, width: Math.max(1, Math.abs(xx(p) - xx(50))), height: rh - 8, fill: COL[K.skills[k].side], opacity: .8, class: "pt", onclick: () => setSkill(k) }));
        g2.appendChild(s("text", { x: xx(p) + (p >= 50 ? 6 : -6), y: y + 13, "text-anchor": p >= 50 ? "start" : "end", text: p + "th" }));
      });
      prof.innerHTML = ""; prof.appendChild(h("div", { class: "ctl", style: "margin-top:14px", html: "<b>" + P.name + "</b>&nbsp;in " + (last[0] - 1) + "-" + String(last[0]).slice(2) + ": every skill, as a percentile among regulars" })); prof.appendChild(g2);
    }
    state.listeners.push(draw); draw();
  }

  /* ---------- priors table ---------- */
  function priors(root, list) {
    const tb = h("table", { class: "t" }, [h("tr", {}, ["", "What I expected", "Odds I gave", "Verdict", "What the data said"].map(t => h("th", { text: t })))]);
    list.forEach(p => { const v = (p.verdict || "").toLowerCase(), c = /does not|wrong|not hold|fails/.test(v) ? "n" : /part|mostly|except|direction|not shown|mixed/.test(v) ? "p" : "y";
      tb.appendChild(h("tr", {}, [h("td", { text: p.id }), h("td", { text: p.statement }), h("td", { text: (p.prior != null ? p.prior : Math.round((p.prior_probability || 0) * 100)) + "%" }), h("td", {}, [h("span", { class: "tag " + c, text: p.verdict })]), h("td", { text: p.evidence })])); });
    root.appendChild(tb);
  }

  /* ---------- fill numbers in the prose ---------- */
  function get(o, path) { return path.split(".").reduce((a, k) => (a == null ? a : a[k]), o); }
  document.querySelectorAll("[data-v]").forEach(e => { const src = e.dataset.src === "styles" ? T : K; if (!src) return; let v = get(src, e.dataset.v); if (v == null) return; const d = e.dataset.d == null ? 2 : +e.dataset.d; if (e.dataset.pct) v = Math.round(v * 100) + "%"; else if (e.dataset.sg) v = sg(v, d); else if (typeof v === "number") v = d === 0 ? Math.round(v).toLocaleString() : v.toFixed(d); e.textContent = v; });

  fill("fig-speed", figSpeed); fill("fig-map", figMap); fill("fig-age", figAge); fill("fig-move", figMove); fill("fig-jump", figJump); fill("fig-value", figValue); fill("fig-player", figPlayer);
  fill("priors-skills", r => priors(r, K.priors));
  window.ATLAS = { h, s, lin, f, sg, ci, ciu, hover, seg, axisX, axisY, fill, priors, COL, T, K };

  /* table of contents highlight */
  const links = [...document.querySelectorAll("nav.toc a")], secs = links.map(a => document.getElementById(a.getAttribute("href").slice(1))).filter(Boolean);
  const io = new IntersectionObserver(es => { es.forEach(e => { if (e.isIntersecting) { links.forEach(a => a.classList.toggle("on", a.getAttribute("href") === "#" + e.target.id)); } }); }, { rootMargin: "-10% 0px -75% 0px" });
  secs.forEach(x => io.observe(x));
})();
