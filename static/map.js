// House map — estimate WHERE a device is by taking signal readings at several
// spots you mark on a floor plan (trilateration on a grid).
//
// For every 25 cm cell of the house we ask: "if the device were here, how well
// would a log-distance path-loss curve explain all the readings?" The device's
// own transmit strength is unknown, so it's fitted per cell. Cells that explain
// the readings well get high probability → heat map + most-likely room.
(() => {
  const N = 2.5;          // path-loss exponent (indoors)
  const SIGMA = 5;        // dB model error per reading (walls/bodies dominate, not RSSI noise)
  const REC_MIN = 10000, REC_MAX = 30000, REC_NEED = 4;   // ≥4 packets: a Fitbit Air is
  // only caught every ~4–13 s on macOS, so fixed 10 s windows could get 0–2
  const STEP = 0.25;      // grid resolution in metres
  const MISSING = -100;   // "not heard" is treated as at/below this level

  const save = (k, v) => store.set(k, v);
  const q = id => document.getElementById(id);
  const escHtml = esc;
  const num = (v, lo, hi, def) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def);

  // Saved floor plan and readings come back from localStorage, which may hold an
  // older format or anything else. Rebuild them field by field: every number is
  // range-checked and every name is cut to length before any of it is used.
  function cleanHouse(h) {
    h = h && typeof h === "object" ? h : {};
    return { w: num(h.w, 3, 80, 15), h: num(h.h, 3, 80, 12),
      rooms: (Array.isArray(h.rooms) ? h.rooms : []).slice(0, 60)
        .filter(r => r && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0)
        .map(r => ({ x: r.x, y: r.y, w: r.w, h: r.h, name: String(r.name ?? "Room").slice(0, 30) })) };
  }
  function cleanReadings(all) {
    const out = {};
    for (const [id, rs] of Object.entries(all && typeof all === "object" ? all : {}).slice(0, 200)) {
      if (!Array.isArray(rs)) continue;
      out[id] = rs.slice(0, 200).filter(r => r && [r.x, r.y, r.rssi].every(Number.isFinite))
        .map(r => ({ x: r.x, y: r.y, rssi: num(r.rssi, -120, 0, MISSING), n: num(r.n, 0, 999, 0), ...(r.missing ? { missing: true } : {}) }));
    }
    return out;
  }
  let house = cleanHouse(store.get("house", null));
  let readingsById = cleanReadings(store.get("readings", null));
  let target = null;      // { id, label }
  let mode = "measure";   // or "draw"
  let rec = null;         // { x, y, start, samples: [], lastCount }
  let drag = null;        // { x0, y0, x1, y1 } in metres
  let est = null;
  let hover = null;
  let isOpen = false;
  let busyUntil = 0;      // flash "still recording" when clicked mid-recording
  let raf = 0;
  let spot = null;        // where you last stood (the figure stays there until you click somewhere else)

  // ------------------------------------------------------------------ DOM
  const style = document.createElement("style");
  style.textContent = `
    #mapper { position: fixed; inset: 0; z-index: 9; background: var(--bg); display: none; flex-direction: column; }
    #mapper.show { display: flex; }
    #m-top { display: flex; gap: 10px; align-items: center; padding: 14px 20px; flex-wrap: wrap;
             border-bottom: 1px solid var(--line); }
    #m-canvas { touch-action: none; cursor: pointer; }
    /* the coach line sits above the plan, never over it: it must not hide the rooms you are trying to click */
    #m-coach { margin: 12px 16px 0; display: flex; align-items: center; gap: 12px; min-height: 62px;
               padding: 10px 16px 10px 14px; border-radius: 8px; background: #14110c; box-shadow: inset 3px 0 0 var(--ember); }
    #m-coach.warn { box-shadow: inset 3px 0 0 var(--warn); }
    #m-coach > div { flex: 1; min-width: 0; }
    #m-coach .who { width: 36px; height: 36px; flex: none; display: grid; place-items: center; border-radius: 50%; background: #ff9d1c1f; color: var(--ember); }
    #m-coach .who .icn { width: 21px; height: 21px; }
    #m-coach-t { display: block; color: var(--ink-1); font: 600 15px/1.3 var(--sans); }
    #m-coach-s { display: block; color: var(--ink-2); font-size: 13px; line-height: 1.45; margin-top: 2px; }
    #m-coach-s b { color: var(--ink-1); }
    #m-pips { display: flex; align-items: center; gap: 5px; flex: none; font: 600 10.5px var(--mono); letter-spacing: .12em; text-transform: uppercase; color: var(--ink-3); }
    #m-pips em { font-style: normal; margin-right: 4px; }
    #m-pips i { width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid var(--ink-3); }
    #m-pips i.on { background: var(--ember); border-color: var(--ember); box-shadow: 0 0 6px #ff9d1c88; }
    #m-how summary { cursor: pointer; color: var(--ink-2); font-size: 13px; margin: 4px 0 8px; }   /* a finger on the map takes a reading or draws a room, it doesn't scroll */
    #m-title span, #m-coach .rd { font-family: var(--mono); font-size: .9em; white-space: nowrap; }
    #m-top .btn { white-space: nowrap; padding: 7px 12px; }
    #m-title { color: var(--cream); font: 700 17px/1.2 var(--display); margin-right: auto; display: flex; align-items: center; gap: 9px;
                min-width: 0; flex: 1 1 240px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }   /* wraps onto its own row before it is squeezed away */
    #m-title .icn { color: var(--ember); width: 22px; height: 22px; }
    #m-top input { width: 58px; background: var(--night); color: var(--cream); border: 1px solid var(--line);
                   font: inherit; padding: 6px 8px; border-radius: 9px; }
    #m-draw.on { background: var(--ember); border-color: var(--ember); color: #1c1000; }
    #m-draw.on .icn { color: #1c1000; }
    #m-body { flex: 1; display: flex; min-height: 0; }
    #m-wrap { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    #m-plan { flex: 1; position: relative; min-height: 0; }
    #m-side { width: min(360px, 42%); border-left: 1px solid var(--line); padding: 18px; overflow-y: auto;
              background: var(--panel); }
    /* narrow window: stack everything and let the whole screen scroll, so the plan keeps a usable size */
    @media (max-width: 760px) {
      #m-body { display: block; flex: none; }
      #m-plan { flex: none; height: clamp(280px, 82vw, 440px); }
      #m-side { width: auto; overflow: visible; border-left: 0; border-top: 1px solid var(--line); }
      #m-coach { flex-wrap: wrap; margin: 10px 10px 0; }
      #m-coach > div { flex-basis: 60%; }
      #m-top { padding: 12px 14px; }
    }
    #m-result { background: var(--night); border: 1px solid var(--line); padding: 14px; border-radius: 14px; line-height: 1.5;
                margin-bottom: 12px; }
    #m-result .big { color: var(--ember); font: 700 22px/1.3 var(--display); margin: 2px 0 4px; }
    #m-steps { color: var(--muted); padding-left: 18px; font-size: 13px; line-height: 1.6; }
    #m-steps b { color: var(--sand); }
    #m-steps li { margin-bottom: 6px; }
    .m-rd { display: flex; justify-content: space-between; padding: 3px 0; font-size: 12px;
            border-bottom: 1px solid #1c170f; }
    .m-rd button { background: none; border: none; color: var(--muted); cursor: pointer; font: inherit; padding: 0 2px; }
    .m-rd button:hover { color: var(--ember); }
  `;
  document.head.appendChild(style);

  const root = document.createElement("div");
  root.id = "mapper";
  root.setAttribute("aria-label", "House map: locate a device from readings around the house");
  root.innerHTML = `
    <div id="m-top">
      <b id="m-title"></b>
      <label>House <input id="m-w" type="number" min="3" max="80"> × <input id="m-h" type="number" min="3" max="80"> m</label>
      <button class="btn" id="m-draw">${ic("pencil")}Draw rooms</button>
      <button class="btn" id="m-clear">Clear readings</button>
      <button class="btn" id="m-find">${ic("target")}Find mode</button>
      <button class="btn quiet" id="m-close">${ic("no")}Close</button>
    </div>
    <div id="m-body">
      <div id="m-wrap"><div id="m-coach" role="status"><span class="who">${ic("person")}</span><div><b id="m-coach-t"></b><span id="m-coach-s"></span></div><span id="m-pips" title="Spots measured (3 needed for a first fix)"><em>Spots</em><i></i><i></i><i></i></span></div><div id="m-plan"><canvas id="m-canvas" role="img" aria-label="Floor plan. Click where you are standing to take a signal reading there. Readings and the estimate are listed in the panel beside it."></canvas></div></div>
      <div id="m-side">
        <div id="m-result"></div>
        <details id="m-how"><summary>How this works</summary>
        <ol id="m-steps">
          <li>Set your house size, click <b>Draw rooms</b> and drag a rectangle for each room. This is optional, but it gives you room names in the result.</li>
          <li><b>Each grid square is 1 m.</b> Start near the middle and keep spacing to scale: if you walk 3 m, click 3 squares away.</li>
          <li>Carry the laptop to a spot and <b>click where you're standing</b> on the map. Until it has 4 packets (10–30 s), <b>slowly move the laptop in a small (~30 cm) circle</b> at chest height. This averages out signal dead spots.</li>
          <li>Repeat in <b>4–6 spots spread far apart</b>: different rooms and opposite ends of the house. Spots where it can't be heard count too.</li>
          <li>Go to the hottest area and switch to <b>Find mode</b> for the last few metres.</li>
        </ol></details>
        <div style="color:var(--muted);font-size:11px;margin:10px 0 4px">Readings</div>
        <div id="m-readings"></div>
        <div style="color:var(--muted);font-size:11px;margin:14px 0 4px">Rooms</div>
        <div id="m-rooms"></div>
      </div>
    </div>`;
  document.body.appendChild(root);

  const cv = q("m-canvas"), g = cv.getContext("2d");

  // ------------------------------------------------------------------ geometry
  function geo() {
    const w = cv.clientWidth, h = cv.clientHeight, pad = Math.max(26, Math.min(48, w * 0.09));   // room for the wall and the size labels
    const s = Math.min((w - 2 * pad) / house.w, (h - 2 * pad) / house.h);
    const ox = (w - s * house.w) / 2, oy = (h - s * house.h) / 2;
    return { s, ox, oy,
      px: (x, y) => [ox + x * s, oy + y * s],
      m: (px, py) => [(px - ox) / s, (py - oy) / s] };
  }
  const snap = v => Math.round(v * 2) / 2;
  const inHouse = (x, y) => x >= 0 && y >= 0 && x <= house.w && y <= house.h;
  const roomAt = (x, y) => house.rooms.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  const readings = () => (target && readingsById[target.id]) || [];

  // ------------------------------------------------------------------ estimation
  function estimate() {
    const rs = readings();
    const heard = rs.filter(r => !r.missing);
    if (rs.length < 3 || heard.length < 1) { est = null; return; }
    const cols = Math.ceil(house.w / STEP), rows = Math.ceil(house.h / STEP);
    const err = new Float64Array(cols * rows);
    let minErr = Infinity;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x = (i + 0.5) * STEP, y = (j + 0.5) * STEP;
      const n = calib[target.sig] ? calib[target.sig].n : N;
      const loss = rs.map(r => 10 * n * Math.log10(Math.max(0.3, Math.hypot(r.x - x, r.y - y))));
      // Best-fitting "RSSI at 1 m" for this cell, from heard readings only.
      let A = 0;
      rs.forEach((r, k) => { if (!r.missing) A += r.rssi + loss[k]; });
      // With a twin calibration we KNOW roughly what this model reads at 1 m,
      // so only allow ±4 dB around it (fewer unknowns → much sharper fix).
      const c = calib[target.sig];
      A = c ? Math.max(c.A - 4, Math.min(c.A + 4, A / heard.length))
            : Math.max(-80, Math.min(-40, A / heard.length));
      let e = 0;
      rs.forEach((r, k) => {
        const pred = A - loss[k];
        let diff = r.rssi - pred;
        if (r.missing && diff > 0) diff = 0;   // predicted too weak to hear → consistent
        e += diff * diff;
      });
      err[i * rows + j] = e;
      if (e < minErr) minErr = e;
    }
    const p = new Float64Array(cols * rows);
    let total = 0, best = 0;
    for (let k = 0; k < p.length; k++) {
      p[k] = Math.exp(-(err[k] - minErr) / (2 * SIGMA * SIGMA));
      total += p[k];
      if (p[k] > p[best]) best = k;
    }
    const bx = (Math.floor(best / rows) + 0.5) * STEP, by = (best % rows + 0.5) * STEP;
    let spread = 0;
    const roomP = new Map();
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const k = i * rows + j, x = (i + 0.5) * STEP, y = (j + 0.5) * STEP;
      spread += p[k] * ((x - bx) ** 2 + (y - by) ** 2);
      const r = roomAt(x, y);
      const name = r ? r.name : "outside any drawn room";
      roomP.set(name, (roomP.get(name) || 0) + p[k]);
    }
    // Paint the heat map once, one pixel per grid cell, and let the canvas scale it
    // up each frame. (Filling up to 100,000 rectangles 60×/s made a big house crawl.)
    const img = document.createElement("canvas");
    img.width = cols; img.height = rows;
    const ig = img.getContext("2d"), px = ig.createImageData(cols, rows), pmax = p[best] || 1;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const v = p[i * rows + j] / pmax, o = (j * cols + i) * 4;
      if (v < 0.03) continue;
      px.data[o] = 255; px.data[o + 1] = Math.round(190 - 60 * v); px.data[o + 2] = 28; px.data[o + 3] = Math.round(255 * (0.06 + 0.5 * v));
    }
    ig.putImageData(px, 0, 0);
    est = { p, cols, rows, img, best: { x: bx, y: by }, radius: Math.sqrt(spread / total),
            rooms: [...roomP].map(([n, v]) => [n, v / total]).sort((a, b) => b[1] - a[1]) };
  }

  // ------------------------------------------------------------------ side panel
  function renderSide() {
    const rs = readings();
    q("m-readings").innerHTML = rs.map((r, i) => `<div class="m-rd">
        <span>#${i + 1} at (${r.x}, ${r.y}) m${roomAt(r.x, r.y) ? " · " + escHtml(roomAt(r.x, r.y).name) : ""}</span>
        <span>${r.missing ? "not heard" : r.rssi + " dBm"} <button data-del="${i}" title="Delete this reading" aria-label="Delete reading ${i + 1}">${ic("no")}</button></span>
      </div>`).join("") || `<div style="color:var(--muted);font-size:12px">none yet</div>`;
    q("m-rooms").innerHTML = house.rooms.map((r, i) => `<div class="m-rd">
        <span>${escHtml(r.name)} · ${r.w} × ${r.h} m</span>
        <span><button data-room="${i}" title="Remove this room" aria-label="Remove room ${escHtml(r.name)}">${ic("no")}</button></span>
      </div>`).join("") || `<div style="color:var(--muted);font-size:12px">none drawn</div>`;

    let html;
    if (rs.length < 3) {
      html = `Take at least <b>3 readings</b> in different spots (you have ${rs.length}).<br>
              <span style="color:var(--muted)">4–6 spread across the house works best.</span>`;
    } else if (!est) {
      html = `Not heard at any spot yet. Make sure it's broadcasting (phone Bluetooth off), or measure closer to where you think it is.`;
    } else {
      const xs = rs.map(r => r.x), ys = rs.map(r => r.y);
      const narrow = Math.max(...xs) - Math.min(...xs) < 2 && Math.max(...ys) - Math.min(...ys) < 2;
      const top = est.rooms.slice(0, 3).filter(([, v]) => v > 0.03)
        .map(([n, v]) => `${escHtml(n)} <b>${Math.round(v * 100)}%</b>`).join(" · ");
      html = `Most likely here:<div class="big">${house.rooms.length ? escHtml(est.rooms[0][0]) : "At the pin"}</div>
              ${house.rooms.length ? top + "<br>" : ""}
              <span style="color:var(--muted)">≈ ±${est.radius.toFixed(1)} m around the pin</span>
              ${narrow ? `<br><span style="color:var(--warn)">${ic("alert")} Your readings are all close together. Spread them out for a better fix.</span>` : ""}`;
    }
    q("m-result").innerHTML = html;
  }

  // The coach line over the map: one plain instruction for whatever comes next.
  function coach() {
    const b = target && blips.get(target.id), n = readings().length;
    if (mode === "draw") return { t: "Drag a box for each room", s: "It doesn't need to be exact. Press <b>Done drawing</b> when the plan looks about right." };
    if (rec) {
      if (Date.now() < busyUntil) return { cls: "warn", t: "Still listening at the last spot", s: `Wait for the chime (${rec.samples.length} of ${REC_NEED} packets) before clicking the next one.` };
      return { t: `Stay right there… listening (${rec.samples.length} of ${REC_NEED})`,
               s: `Move the laptop in a slow, small circle. ${Math.floor((Date.now() - rec.start) / 1000)} s of up to ${REC_MAX / 1000} s. A chime plays when it's done.` };
    }
    if (ref && refMissing() && target.sig === ref.sig) return { cls: "warn", t: "Which one is in your hand?",
      s: "The one in your hand changed its Bluetooth address. Re-identify it in the contact list first, or readings may mix up the two." };
    const live = b ? `<span class="rd" style="color:var(--ok)">● heard ${b.d.age} s ago, ${b.d.rssi} dBm</span>`
                   : `<span class="rd" style="color:var(--warn)">● not heard right now (that still counts as a reading)</span>`;
    if (!n) return { t: "Carry the laptop somewhere, then click that spot on the plan", s: `A figure marks where you're standing. Each square is 1 m. ${live}` };
    if (n < 3) return { t: "Now somewhere else: click where you're standing", s: `${3 - n} more spot${3 - n === 1 ? "" : "s"} for a first fix. Different rooms, far apart, work best. ${live}` };
    return est ? { t: "The glow is the most likely place", s: `Add more spots to sharpen it, or walk there and press <b>Find mode</b>. ${live}` }
               : { t: "Not heard at any spot yet", s: `Try spots closer to where you think it is. ${live}` };
  }

  // ------------------------------------------------------------------ drawing
  // Walls are drawn as brickwork so the plan reads as a building at a glance
  // (thin amber rectangles looked like one more grid).
  let bricks = null;
  function brickwork() {
    if (bricks) return bricks;
    const c = document.createElement("canvas"); c.width = 16; c.height = 10;
    const p = c.getContext("2d");
    p.fillStyle = "#1d150d"; p.fillRect(0, 0, 16, 10);                      // mortar
    p.fillStyle = "#a0642c"; p.fillRect(0.5, 0.5, 15, 4);                   // one brick…
    p.fillStyle = "#8a5325"; p.fillRect(-7.5, 5.5, 15, 4); p.fillRect(8.5, 5.5, 15, 4);   // …and the row below, half a brick along
    return (bricks = g.createPattern(c, "repeat"));
  }
  // A standing figure with its feet on (x, y): "you are here".
  function person(x, y, color, alpha = 1) {
    g.save(); g.translate(x, y); g.globalAlpha = alpha; g.lineCap = "round"; g.lineJoin = "round";
    g.fillStyle = "rgba(0,0,0,.45)"; g.beginPath(); g.ellipse(0, 1, 9, 3.5, 0, 0, Math.PI * 2); g.fill();   // shadow on the floor
    for (const [w, c] of [[6.5, "#0a0907"], [2.6, color]]) {               // dark halo first, so it reads on any background
      g.strokeStyle = c; g.fillStyle = c; g.lineWidth = w;
      g.beginPath(); g.moveTo(0, -21); g.lineTo(0, -9);                     // body
      g.moveTo(-7, -15); g.lineTo(0, -18); g.lineTo(7, -15);                // arms
      g.moveTo(0, -9); g.lineTo(-5.5, 0); g.moveTo(0, -9); g.lineTo(5.5, 0);   // legs
      g.stroke();
      g.beginPath(); g.arc(0, -27, w > 3 ? 6.5 : 4.6, 0, Math.PI * 2); g.fill();   // head
    }
    g.restore();
  }
  // text on a dark chip, so labels stay readable over the heat map and the walls
  function chip(text, x, y, color = "#ffd79a", font = "600 12px ui-monospace, Menlo, monospace") {
    g.font = font;
    const w = g.measureText(text).width;
    g.fillStyle = "rgba(10,9,7,.88)"; g.fillRect(x - 5, y - 13, w + 10, 18);
    g.fillStyle = color; g.fillText(text, x, y);
  }

  function draw(t) {
    if (!isOpen) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== cv.clientWidth * dpr || cv.height !== cv.clientHeight * dpr) {
      cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cv.clientWidth, cv.clientHeight);
    const G = geo(), [hx, hy] = G.px(0, 0), HW = house.w * G.s, HH = house.h * G.s, still = calm.matches;

    // floor, then the heat map (pre-rendered in estimate(), one pixel per 25 cm cell)
    g.fillStyle = "#110e0a"; g.fillRect(hx, hy, HW, HH);
    if (est) {
      g.imageSmoothingEnabled = false;
      g.drawImage(est.img, hx, hy, est.cols * STEP * G.s, est.rows * STEP * G.s);
    }

    // 1 m grid
    g.strokeStyle = "#241d14"; g.lineWidth = 1;
    for (let x = 1; x < house.w; x++) { const [a, b] = G.px(x, 0); g.beginPath(); g.moveTo(a, b); g.lineTo(a, b + HH); g.stroke(); }
    for (let y = 1; y < house.h; y++) { const [a, b] = G.px(0, y); g.beginPath(); g.moveTo(a, b); g.lineTo(a + HW, b); g.stroke(); }

    // walls: rooms inside, then the outer wall around the floor
    g.strokeStyle = brickwork(); g.lineJoin = "miter";
    g.lineWidth = 7;
    for (const r of house.rooms) { const [x, y] = G.px(r.x, r.y); g.strokeRect(x, y, r.w * G.s, r.h * G.s); }
    g.lineWidth = 10;
    g.strokeRect(hx - 5, hy - 5, HW + 10, HH + 10);
    for (const r of house.rooms) { const [x, y] = G.px(r.x, r.y); chip(r.name, x + 10, y + 22); }
    if (drag) {
      const [x, y] = G.px(Math.min(drag.x0, drag.x1), Math.min(drag.y0, drag.y1));
      g.setLineDash([6, 4]); g.strokeStyle = "#ff9d1c"; g.lineWidth = 2;
      g.strokeRect(x, y, Math.abs(drag.x1 - drag.x0) * G.s, Math.abs(drag.y1 - drag.y0) * G.s);
      g.setLineDash([]);
      chip(`${Math.abs(drag.x1 - drag.x0)} × ${Math.abs(drag.y1 - drag.y0)} m`, x + 8, y - 8, "#ff9d1c");
    }

    // size of the house, and a scale bar: one grid square is one metre
    g.fillStyle = "#948b7d"; g.font = "12px ui-monospace, Menlo, monospace";
    g.fillText(`${house.w} m`, hx + HW / 2 - 12, hy - 16);
    g.save(); g.translate(hx - 16, hy + HH / 2 + 14); g.rotate(-Math.PI / 2); g.fillText(`${house.h} m`, 0, 0); g.restore();   // reads up the side, so it never runs off a narrow plan
    const by = hy + HH + 24;
    g.strokeStyle = "#c4bbab"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(hx, by - 4); g.lineTo(hx, by + 4); g.moveTo(hx, by); g.lineTo(hx + G.s, by); g.moveTo(hx + G.s, by - 4); g.lineTo(hx + G.s, by + 4); g.stroke();
    g.fillStyle = "#c4bbab"; g.fillText("1 m = one square", hx + G.s + 8, by + 4);

    // estimate pin + uncertainty circle
    if (est) {
      const [x, y] = G.px(est.best.x, est.best.y);
      g.setLineDash([5, 5]); g.strokeStyle = "rgba(255,215,154,.55)"; g.lineWidth = 1.5;
      g.beginPath(); g.arc(x, y, est.radius * G.s, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      const pulse = still ? 1 : 1 + 0.25 * Math.sin(t / 200);
      g.fillStyle = "#ff9d1c"; g.beginPath(); g.arc(x, y, 7 * pulse, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#ffd79a"; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 7 * pulse, 0, Math.PI * 2); g.stroke();
      chip("most likely here", x + 14, y + 4);
    }

    // readings: numbered spots, coloured by how strong it was there (same three zones as every other meter)
    readings().forEach((r, i) => {
      const [x, y] = G.px(r.x, r.y);
      g.fillStyle = r.missing ? "#4d3f2a" : heat(strengthOf(r.rssi));
      g.beginPath(); g.arc(x, y, 10, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#0a0907"; g.lineWidth = 2; g.stroke();
      g.fillStyle = "#0a0907"; g.font = "700 10px ui-monospace, Menlo, monospace";
      g.fillText(String(i + 1), x - (i >= 9 ? 6 : 3), y + 4);
      chip(r.missing ? "not heard" : `${r.rssi} dBm`, x + 16, y + 4, "#c4bbab", "11px ui-monospace, Menlo, monospace");
    });

    // you: where you are listening now, where you last stood, or where the pointer says you'd be
    if (rec) {
      const [x, y] = G.px(rec.x, rec.y), f = Math.min(1, rec.samples.length / REC_NEED);
      g.strokeStyle = "#ff9d1c"; g.lineWidth = 3; g.lineCap = "round";
      g.beginPath(); g.arc(x, y - 12, 26, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); g.stroke();   // fills as packets arrive
      if (!still) {
        const k = (t % 1200) / 1200;
        g.strokeStyle = `rgba(255,157,28,${1 - k})`; g.lineWidth = 2;
        g.beginPath(); g.arc(x, y - 12, 26 + k * 22, 0, Math.PI * 2); g.stroke();
      }
      person(x, y, "#ff9d1c");
      chip(`stay here · ${rec.samples.length} of ${REC_NEED}`, x + 34, y - 26, "#ff9d1c");
    } else {
      if (spot) { const [x, y] = G.px(spot.x, spot.y); person(x, y - 13, "#f2ebdf", .9); }
      if (hover && mode === "measure" && inHouse(hover.x, hover.y)) {
        const [x, y] = G.px(hover.x, hover.y);
        person(x, y, "#ffd79a", .75);
        chip("I'm standing here", x + 16, y - 26);
      }
    }

    const c = coach();
    q("m-coach").className = c.cls || "";
    setHTML(q("m-coach-t"), c.t); setHTML(q("m-coach-s"), c.s);   // only touches the DOM when the text changed
    const n = Math.min(3, readings().length);
    q("m-pips").querySelectorAll("i").forEach((el, i) => el.classList.toggle("on", i < n));
    raf = requestAnimationFrame(draw);
  }

  // ------------------------------------------------------------------ input
  const evM = e => { const r = cv.getBoundingClientRect(); return geo().m(e.clientX - r.left, e.clientY - r.top); };

  // Pointer Events: one code path for mouse, touch and pen.
  cv.addEventListener("pointerdown", e => {
    if (e.button !== 0 || !target) return;
    const [x, y] = evM(e);
    if (mode === "draw") { drag = { x0: snap(x), y0: snap(y), x1: snap(x), y1: snap(y) }; return; }
    if (rec) { busyUntil = Date.now() + 2500; return; }
    if (!inHouse(x, y)) return;
    ensureAudio();   // so the "done" chime can play (browsers need a click first)
    spot = null;
    rec = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, start: Date.now(),
            samples: [], lastT: lastSnap ? lastSnap.time : 0 };   // only packets from now on
  });
  cv.addEventListener("pointermove", e => {
    const [x, y] = evM(e);
    hover = { x, y };
    if (drag) { drag.x1 = snap(x); drag.y1 = snap(y); }
  });
  cv.addEventListener("pointerleave", () => { hover = null; });
  window.addEventListener("pointerup", () => {
    if (!drag) return;
    const r = { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1),
                w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };
    drag = null;
    if (r.w < 1 || r.h < 1) return;
    const name = prompt("Room name? (e.g. Bedroom, Kitchen)");
    if (!name) return;
    house.rooms.push({ ...r, name: name.slice(0, 30) });
    save("house", house); estimate(); renderSide();
  });
  cv.addEventListener("contextmenu", e => {
    e.preventDefault();
    const [x, y] = evM(e), G = geo(), rs = readings();
    const i = rs.findIndex(r => Math.hypot(r.x - x, r.y - y) * G.s < 14);
    if (i >= 0) { rs.splice(i, 1); save("readings", readingsById); estimate(); renderSide(); return; }
    const room = roomAt(x, y);
    if (room && confirm(`Remove room "${room.name}"?`)) {
      house.rooms.splice(house.rooms.indexOf(room), 1);
      save("house", house); estimate(); renderSide();
    }
  });
  q("m-readings").addEventListener("click", e => {
    const b = e.target.closest("[data-del]");
    if (!b) return;
    readings().splice(Number(b.dataset.del), 1);
    save("readings", readingsById); estimate(); renderSide();
  });
  q("m-rooms").addEventListener("click", e => {
    const b = e.target.closest("[data-room]");
    if (!b) return;
    house.rooms.splice(Number(b.dataset.room), 1);
    save("house", house); estimate(); renderSide();
  });
  q("m-draw").addEventListener("click", () => {
    mode = mode === "draw" ? "measure" : "draw";
    q("m-draw").classList.toggle("on", mode === "draw");
    q("m-draw").innerHTML = mode === "draw" ? ic("yes") + "Done drawing" : ic("pencil") + "Draw rooms";
  });
  q("m-clear").addEventListener("click", () => {
    if (!readings().length || !confirm("Delete all readings for this device?")) return;
    readingsById[target.id] = []; save("readings", readingsById); estimate(); renderSide();
  });
  for (const k of ["w", "h"]) q("m-" + k).addEventListener("change", e => {
    house[k] = Math.max(3, Math.min(80, Number(e.target.value) || house[k]));
    e.target.value = house[k];   // show what was actually applied (the field accepts anything)
    save("house", house); estimate(); renderSide();
  });
  q("m-close").addEventListener("click", () => close());
  // from the guided hunt the hot/cold meter is already running underneath: just go back to it
  q("m-find").addEventListener("click", () => { const id = target.id; close(); if (!(find && find.headless)) startFind(id); });

  // Finish a recording once its time is up.
  setInterval(() => {
    const el = rec ? Date.now() - rec.start : 0;
    if (!rec || !target || !((el >= REC_MIN && rec.samples.length >= REC_NEED) || el >= REC_MAX)) return;
    const s = rec.samples;
    const reading = s.length
      ? { x: rec.x, y: rec.y, rssi: p75(s), n: s.length }   // upper quartile (see radar.py)
      : { x: rec.x, y: rec.y, rssi: MISSING, n: 0, missing: true };
    (readingsById[target.id] = readingsById[target.id] || []).push(reading);
    save("readings", readingsById);
    spot = { x: rec.x, y: rec.y };
    rec = null;
    chime();   // you are carrying the laptop, not watching it: say when it is safe to move on
    estimate(); renderSide();
  }, 200);
  function chime() {
    if (!audio) return;
    [784, 1175].forEach((f, i) => {
      const t = audio.currentTime + i * 0.12, o = audio.createOscillator(), gn = audio.createGain();
      o.frequency.value = f; gn.gain.setValueAtTime(0.15, t); gn.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(gn).connect(audio.destination); o.start(t); o.stop(t + 0.24);
    });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false; rec = null; drag = null; target = null;   // stop following the device once the map is shut
    root.classList.remove("show");
    overlayClosed(root);
  }

  // ------------------------------------------------------------------ public hooks
  window.openMap = id => {
    const b = blips.get(id);
    if (!b || isOpen) return;
    target = { id, label: b.d.name || b.d.label, sig: b.d.sig, last: b.d, heardAt: Date.now() };
    q("m-title").innerHTML = `${ic("map")}Locate: ${escHtml(target.label)} <span style="color:var(--dust);font-weight:500">${escHtml(id.slice(0, 8))}</span>`;
    q("m-w").value = house.w; q("m-h").value = house.h;
    mode = "measure"; q("m-draw").classList.remove("on"); q("m-draw").innerHTML = ic("pencil") + "Draw rooms"; spot = null;
    isOpen = true; root.classList.add("show");
    overlayOpened(root, close);
    estimate(); renderSide();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(draw);
  };

  // Called by the main page on every scanner snapshot (~2×/s).
  window.mapOnSnapshot = snap => {
    if (!target) return;
    let d = snap.devices.find(x => x.id === target.id);
    if (d) { target.last = d; target.heardAt = Date.now() - d.age * 1000; }
    else if (target.last && Date.now() - target.heardAt > 5000) {
      // Address rotated? Carry the readings over to the device's new ID.
      const nd = followRotation(target.last, target.heardAt);
      if (nd) {
        // merge, don't overwrite: the new address may already have readings of its own
        readingsById[nd.id] = [...(readingsById[nd.id] || []), ...(readingsById[target.id] || [])];
        delete readingsById[target.id];
        save("readings", readingsById);
        target.id = nd.id; target.last = nd; target.heardAt = Date.now();
        if (rec) rec.lastT = 0;
        q("m-title").innerHTML = `${ic("map")}Locate: ${escHtml(target.label)} <span style="color:var(--dust);font-weight:500">${escHtml(nd.id.slice(0, 8))} · followed its address change</span>`;
        d = nd;
      }
    }
    if (rec && d) rec.samples.push(...takeNew(d, rec).map(([, r]) => r));
  };
})();
