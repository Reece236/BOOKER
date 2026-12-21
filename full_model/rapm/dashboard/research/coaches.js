/* Coach ratings page. Data: ../data/research_coaches.js (and research_styles.js for style labels). No dependencies. */
(function () {
  "use strict";
  const D = window.BOOKER_RESEARCH_COACHES; if (!D) return;
  const NS = "http://www.w3.org/2000/svg", $ = id => document.getElementById(id);
  function h(tag, at, kids) { const e = document.createElement(tag); for (const k in at || {}) { if (k === "text") e.textContent = at[k]; else if (k === "html") e.innerHTML = at[k]; else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), at[k]); else e.setAttribute(k, at[k]); } (kids || []).forEach(c => c && e.appendChild(c)); return e; }
  function s(tag, at, kids) { const e = document.createElementNS(NS, tag); for (const k in at || {}) { if (k === "text") e.textContent = at[k]; else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), at[k]); else e.setAttribute(k, at[k]); } (kids || []).forEach(c => c && e.appendChild(c)); return e; }
  const lin = (d0, d1, r0, r1) => v => r0 + (v - d0) / (d1 - d0) * (r1 - r0);
  const sg = (v, d) => v == null || isNaN(v) ? "n/a" : (v > 0 ? "+" : v < 0 ? "\u2212" : "") + Math.abs(v).toFixed(d == null ? 2 : d);
  const tip = h("div", { id: "tip" }); document.body.appendChild(tip);
  function hover(el, html) { el.addEventListener("mousemove", e => { tip.innerHTML = html; tip.style.opacity = 1; tip.style.left = Math.max(6, Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX + 14)) + "px"; tip.style.top = (e.clientY + 16) + "px"; }); el.addEventListener("mouseleave", () => { tip.style.opacity = 0; }); return el; }
  function seg(opts, cur, cb) { const w = h("span", { class: "seg" }); opts.forEach(o => w.appendChild(h("button", { text: o[1], class: o[0] === cur ? "on" : "", onclick: ev => { [...w.children].forEach(b => b.classList.remove("on")); ev.target.classList.add("on"); cb(o[0]); } }))); return w; }
  const SIDE = { def: ["Defense", "#2a78c2"], off: ["Offense", "#ed713a"], tot: ["Total", "#3d3d42"] };
  const st = { side: "def", only: "all", min: 1, sel: null };
  const yr = v => (v - 1) + "-" + String(v).slice(2);

  /* numbers in the prose */
  const get = (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
  document.querySelectorAll("[data-v]").forEach(e => { let v = get(D, e.dataset.v); if (v == null) return; const d = e.dataset.d == null ? 2 : +e.dataset.d; if (e.dataset.pct) v = Math.round(v * 100) + "%"; else if (e.dataset.sg) v = sg(v, d); else if (typeof v === "number") v = d === 0 ? Math.round(v).toLocaleString() : v.toFixed(d); e.textContent = v; });

  /* ---- forest plot ---- */
  function forest() {
    const root = $("fig-forest"); root.innerHTML = "";
    const out = h("div");
    root.appendChild(h("div", { class: "ctl" }, [seg([["def", "Defense"], ["tot", "Total"], ["off", "Offense"]], st.side, v => { st.side = v; draw(); }),
      seg([["all", "All coaches"], ["cur", "Coaching in 2026-27"]], st.only, v => { st.only = v; draw(); }),
      h("span", { text: "At least" }), (function () { const e = h("select", { onchange: ev => { st.min = +ev.target.value; draw(); } }); [1, 2, 3, 5].forEach(n => e.appendChild(h("option", { value: n, text: n + (n === 1 ? " season" : " seasons") }))); return e; })()]));
    root.appendChild(out);
    function draw() {
      const rows = D.coaches.filter(c => c.seasons >= st.min && (st.only === "all" || c.team_2027)).sort((a, b) => b[st.side][0] - a[st.side][0]);
      const W = 900, rh = 21, x0 = 210, x1 = 700, H = rows.length * rh + 46, lim = st.side === "def" ? 2.6 : 1.4, x = lin(-lim, lim, x0, x1), g = s("svg", { viewBox: "0 0 " + W + " " + H }), col = SIDE[st.side][1];
      const tk = st.side === "def" ? [-2, -1, 0, 1, 2] : [-1, -.5, 0, .5, 1];
      tk.forEach(t => { g.appendChild(s("line", { class: "ax", x1: x(t), x2: x(t), y1: 4, y2: H - 36, stroke: t === 0 ? "#999" : "", "stroke-dasharray": t === 0 ? "" : "2 3" })); g.appendChild(s("text", { x: x(t), y: H - 20, "text-anchor": "middle", text: sg(t, 1) })); });
      g.appendChild(s("text", { class: "mut", x: (x0 + x1) / 2, y: H - 3, "text-anchor": "middle", text: "points per 100 possessions above what his players' prior ratings predict (shrunk), with 90% interval" }));
      rows.forEach((c, i) => {
        const y = 8 + i * rh + rh / 2, v = c[st.side], clear = v[1] > 0 || v[2] < 0, on = st.sel === c.coach;
        const row = s("g", { class: "pt", onclick: () => { st.sel = c.coach; draw(); detail(); } });
        row.appendChild(s("rect", { x: 0, y: y - rh / 2, width: W, height: rh, fill: on ? "#fff3ea" : "transparent" }));
        row.appendChild(s("text", { class: "lbl", x: x0 - 44, y: y + 4, "text-anchor": "end", text: c.coach, "font-weight": on || clear ? 700 : 400 }));
        row.appendChild(s("text", { class: "mut", x: x0 - 12, y: y + 4, "text-anchor": "end", text: c.team_2027 || "" }));
        row.appendChild(s("line", { x1: x(Math.max(-lim, v[1])), x2: x(Math.min(lim, v[2])), y1: y, y2: y, stroke: col, "stroke-width": 4, opacity: clear ? .7 : .28, "stroke-linecap": "round" }));
        row.appendChild(s("circle", { cx: x(v[0]), cy: y, r: 5, fill: clear ? "#1d1d1f" : col }));
        row.appendChild(s("text", { x: x1 + 14, y: y + 4, text: sg(v[0]) + " [" + sg(v[1]) + ", " + sg(v[2]) + "]", "font-weight": clear ? 700 : 400 }));
        row.appendChild(s("text", { class: "mut", x: W - 4, y: y + 4, "text-anchor": "end", text: c.seasons + (c.seasons === 1 ? " season" : " seasons") }));
        hover(row, "<b>" + c.coach + "</b><br>" + c.teams.join(", ") + " \u00b7 " + yr(c.first) + " to " + yr(c.last) + "<br>" + SIDE[st.side][0] + " rating " + sg(v[0]) + " [" + sg(v[1]) + ", " + sg(v[2]) + "]<br>Raw average before shrinking: " + sg(v[3]) + "<br>Click for his seasons and style");
        g.appendChild(row);
      });
      out.innerHTML = ""; out.appendChild(g);
    }
    draw();
  }

  /* ---- one coach ---- */
  function detail() {
    const root = $("fig-coach"); root.innerHTML = "";
    const names = D.coaches.map(c => c.coach).sort(); if (!st.sel) st.sel = (D.coaches.find(c => c.coach === "J.B. Bickerstaff") || D.coaches[0]).coach;
    const sel = h("select", { onchange: e => { st.sel = e.target.value; forest(); detail(); } }); names.forEach(n => sel.appendChild(h("option", { value: n, text: n }))); sel.value = st.sel;
    root.appendChild(h("div", { class: "ctl" }, [h("span", { text: "Coach:" }), sel]));
    const c = D.coaches.find(q => q.coach === st.sel);
    root.appendChild(h("div", { class: "cards" }, ["def", "off", "tot"].map(k => h("div", { class: "card", html: '<div class="k">' + SIDE[k][0] + '</div><div class="v">' + sg(c[k][0]) + '</div><div class="s">90% interval ' + sg(c[k][1]) + " to " + sg(c[k][2]) + "<br>raw average " + sg(c[k][3]) + "</div>" }))));
    // seasons: bars of offense and defense residual
    const W = 900, H = 250, x0 = 50, x1 = 870, y0 = 200, y1 = 16, n = c.rows.length, bw = Math.min(70, (x1 - x0) / n * .8), x = i => x0 + (i + .5) * (x1 - x0) / n, mx = Math.max(4, ...c.rows.map(r => Math.max(Math.abs(r[2]), Math.abs(r[3])))) + .5, y = lin(-mx, mx, y0, y1), g = s("svg", { viewBox: "0 0 " + W + " " + H });
    [-Math.floor(mx), 0, Math.floor(mx)].forEach(t => { g.appendChild(s("line", { class: "ax", x1: x0, x2: x1, y1: y(t), y2: y(t), stroke: t === 0 ? "#999" : "", "stroke-dasharray": t === 0 ? "" : "2 3" })); g.appendChild(s("text", { x: x0 - 6, y: y(t) + 4, "text-anchor": "end", text: sg(t, 0) })); });
    c.rows.forEach((r, i) => {
      [["off", r[2], -1], ["def", r[3], 0]].forEach(q => { const b = s("rect", { x: x(i) + q[2] * bw / 2, y: Math.min(y(0), y(q[1])), width: bw / 2 - 2, height: Math.max(1, Math.abs(y(q[1]) - y(0))), fill: SIDE[q[0]][1], opacity: r[4] < 1 ? .45 : .85 });
        hover(b, "<b>" + r[1] + " " + yr(r[0]) + "</b><br>Offense " + sg(r[2]) + ", defense " + sg(r[3]) + " per 100 against his players' prior ratings" + (r[4] < 1 ? "<br>He coached " + Math.round(r[4] * 100) + "% of the games" : "") + (r[5] === 1 ? "<br>First season with this team" : "")); g.appendChild(b); });
      g.appendChild(s("text", { x: x(i), y: y0 + 18, "text-anchor": "middle", text: "'" + String(r[0]).slice(2) })); g.appendChild(s("text", { class: "mut", x: x(i), y: y0 + 33, "text-anchor": "middle", text: r[1] + (r[5] === 1 ? " (new)" : "") }));
    });
    root.appendChild(h("div", { class: "ctl", style: "margin-top:10px", html: '<b>Season by season</b>&nbsp; <span style="color:' + SIDE.off[1] + '">&#9632;</span> offense &nbsp; <span style="color:' + SIDE.def[1] + '">&#9632;</span> defense, points per 100 against what the players\u2019 prior ratings predicted' })); root.appendChild(g);
    // style fingerprint
    const L = D.style_labels || {}, ks = Object.keys(c.style || {}).filter(k => k !== "opp_fg3_pct").sort((a, b) => c.style[b] - c.style[a]);
    if (ks.length) {
      const rh = 20, H2 = ks.length * rh + 30, xx = lin(-2, 2, 250, 760), g2 = s("svg", { viewBox: "0 0 900 " + H2 });
      [-2, -1, 0, 1, 2].forEach(t => { g2.appendChild(s("line", { class: "ax", x1: xx(t), x2: xx(t), y1: 2, y2: H2 - 24, stroke: t === 0 ? "#999" : "", "stroke-dasharray": t === 0 ? "" : "2 3" })); g2.appendChild(s("text", { x: xx(t), y: H2 - 8, "text-anchor": "middle", text: sg(t, 0) })); });
      ks.forEach((k, i) => { const v = Math.max(-2, Math.min(2, c.style[k])), yy = 4 + i * rh; g2.appendChild(s("text", { class: "lbl", x: 240, y: yy + 13, "text-anchor": "end", text: L[k] || k }));
        g2.appendChild(s("rect", { x: Math.min(xx(0), xx(v)), y: yy + 3, width: Math.max(1, Math.abs(xx(v) - xx(0))), height: rh - 7, fill: "#7b5bb5", opacity: Math.abs(c.style[k]) >= .5 ? .85 : .35 })); g2.appendChild(s("text", { x: xx(v) + (v >= 0 ? 6 : -6), y: yy + 13, "text-anchor": v >= 0 ? "start" : "end", text: sg(c.style[k], 1) })); });
      root.appendChild(h("div", { class: "ctl", style: "margin-top:14px", html: "<b>How his teams play</b>&nbsp; average over his seasons, in standard deviations from that season\u2019s league average" })); root.appendChild(g2);
    }
  }

  /* ---- tests table ---- */
  (function () {
    const root = $("tests"); if (!root) return; const w = D.walk_forward, tb = h("table", { class: "t" }, [h("tr", {}, ["Side", "Which seasons", "Coach-seasons", "Slope (1 = the rating is right)", "Correlation"].map(t => h("th", { text: t })))]);
    ["def", "off", "tot"].forEach(k => [["all", "All with a prior rating"], ["same_team", "Same team as before"], ["new_team", "First season with a new team"]].forEach(q => { const v = w[k][q[0]];
      tb.appendChild(h("tr", {}, [h("td", { text: SIDE[k][0] }), h("td", { text: q[1] }), h("td", { text: v.n }), h("td", { text: sg(v.slope) + " [" + sg(v.slope_ci90[0]) + ", " + sg(v.slope_ci90[1]) + "]" }), h("td", { text: sg(v.r) + " [" + sg(v.r_ci90[0]) + ", " + sg(v.r_ci90[1]) + "]" })])); }));
    root.appendChild(tb);
  })();
  forest(); detail();
})();
