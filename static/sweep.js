// Direction sweep: "body-shield" direction finding (the technique amateur-radio
// fox hunters use with no directional antenna).
//
// At 2.4 GHz the human body (mostly water) absorbs ~10–20 dB. Hold the laptop
// against your chest and your body shadows everything BEHIND you, so the signal
// is strongest when you FACE the device. We record 8 headings, 45° apart, and
// combine them into a bearing relative to the way you first faced.
(() => {
  const HEADINGS = 8;
  const STEPS = HEADINGS + 1;   // 9th step = facing the start again ("closure check")
  const LISTEN_MIN = 4000, LISTEN_MAX = 25000, NEED = 3;   // listen until 3 packets
  // (a Fitbit Air is caught only every ~4–13 s on macOS, an iPhone every ~1 s)
  const TURN_MS = 2500;       // time allowed to turn (packets ignored)
  const READY_MS = 5000;      // get into position before the first heading
  const WORDS = ["straight ahead (where you first faced)", "front-right", "to your right",
                 "behind you, to the right", "behind you", "behind you, to the left",
                 "to your left", "front-left"];

  let run = null;   // { i, phase: "ready"|"listen"|"turn"|"done", phaseStart, per: [[rssi]], lastT, result }
  const q = id => document.getElementById(id);

  const style = document.createElement("style");
  style.textContent = `
    #sweeper { position: fixed; inset: 0; z-index: 11; background: radial-gradient(1000px 700px at 50% 40%, #16120b 0%, var(--night) 65%); display: none; color: var(--sand);
               flex-direction: column; align-items: center; justify-content: center; text-align: center; }
    #sweeper.show { display: flex; }
    #s-close { position: absolute; top: 20px; right: 22px; }
    #s-say { color: var(--cream); max-width: 760px; min-height: 48px; margin-bottom: 10px; }
    #s-sub { color: var(--muted); margin-bottom: 14px; min-height: 20px; }
    #s-plot { width: min(380px, 100%); height: auto; aspect-ratio: 1; position: static; flex: none; }
    #s-result { font-size: 16px; line-height: 1.55; max-width: 640px; margin: 14px 0; min-height: 50px; }
    #s-how { color: var(--muted); font-size: 13px; max-width: 600px; line-height: 1.7; }
    #sweeper { justify-content: safe center; padding: 64px 24px 24px; }
    #sweeper > * { flex-shrink: 0; }
    #sweeper:not(.running) #s-plot, #sweeper.running #s-illo { display: none; }   /* the explainer until you start, then the live plot */
  `;
  document.head.appendChild(style);
  const root = document.createElement("div");
  root.id = "sweeper";
  root.setAttribute("aria-label", "Which way? Direction sweep");
  root.innerHTML = `
    <button class="btn quiet" id="s-close">${ic("no")}Back</button>
    <div id="s-say"></div>
    <div id="s-sub"></div>
    <div id="s-illo" class="tool-illo">${ILLOS.sweep}</div>
    <canvas id="s-plot" role="img" aria-label="Signal strength at each of the 8 headings. The result is also given as text below."></canvas>
    <div id="s-result"></div>
    <button class="btn primary" id="s-start">${ic("compass")}Start sweep</button>
    <div id="s-how" style="margin-top:16px">
      Hold the <b>open laptop flat against your chest</b>, screen facing you, so your body is behind it.<br>
      Stand in the middle of the room, away from walls. You'll turn <b>right by 45°</b> (half a right angle)
      8 times. A voice tells you when, and you hold still while it listens.
    </div>`;
  document.body.appendChild(root);
  const cv = q("s-plot"), g = cv.getContext("2d");

  function speak(text) {
    try {
      speechSynthesis.cancel();
      speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { rate: 1.05 }));
    } catch { /* no speech support: on-screen text still works */ }
  }
  function tone(freq, dur = 0.12) {
    if (!audio) return;
    const t = audio.currentTime, o = audio.createOscillator(), gn = audio.createGain();
    o.frequency.value = freq;
    gn.gain.setValueAtTime(0.16, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(gn).connect(audio.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }

  let raf = 0;
  function open() {
    if (!find || root.classList.contains("show")) return;   // already open: a second press must not start a second draw loop
    root.classList.add("show");
    overlayOpened(root, close);
    run = null; root.classList.remove("running");
    say("Which way is it?");
    q("s-sub").textContent = "";
    q("s-result").textContent = "";
    q("s-start").innerHTML = ic("compass") + "Start sweep";
    cancelAnimationFrame(raf); raf = requestAnimationFrame(draw);
  }
  function close() {
    if (!root.classList.contains("show")) return;
    run = null; window.sweepActive = false; root.classList.remove("show");
    try { speechSynthesis.cancel(); } catch { /* no speech support */ }
    overlayClosed(root);
  }

  function start() {
    ensureAudio();
    run = { i: 0, phase: "ready", phaseStart: Date.now(), per: Array.from({ length: STEPS }, () => []),
            lastT: lastSnap ? lastSnap.time : 0, result: null };
    root.classList.add("running");
    window.sweepActive = true;            // pauses Find-mode beeping so you can hear the prompts
    q("s-result").textContent = "";
    q("s-start").innerHTML = ic("compass") + "Restart";
    speak("Hold the laptop against your chest and face any direction. Remember which way you face.");
  }

  // Phase machine, checked 10×/s.
  setInterval(() => {
    if (!run || run.phase === "done") return;
    const el = Date.now() - run.phaseStart;
    if (run.phase === "ready" && el > READY_MS) {
      run.phase = "listen"; run.phaseStart = Date.now(); tone(990);
    } else if (run.phase === "listen" && ((el > LISTEN_MIN && run.per[run.i].length >= NEED) || el > LISTEN_MAX)) {
      run.i++;
      if (run.i >= STEPS) { finish(); return; }
      run.phase = "turn"; run.phaseStart = Date.now();
      tone(660); setTimeout(() => tone(880), 140);
      speak(run.i === HEADINGS ? "Turn right once more. You should be facing where you started."
                               : "Turn right a little.");
    } else if (run.phase === "turn" && el > TURN_MS) {
      run.phase = "listen"; run.phaseStart = Date.now(); tone(990);
    }
    const left = Math.ceil(((run.phase === "ready" ? READY_MS : run.phase === "turn" ? TURN_MS : LISTEN_MAX) - el) / 1000);
    say(run.phase === "ready" ? `Get ready · ${left}`
      : run.phase === "turn" ? `Turn right 45° · ${left}`
      : run.i === HEADINGS ? `Facing start again · ${STEPS}/${STEPS}`
      : `Hold still · ${run.i + 1}/${STEPS}`);
    q("s-sub").textContent = run.phase === "ready" ? "Hold the laptop flat against your chest, screen facing you."
      : run.phase === "listen"
      ? `packets this heading: ${run.per[run.i].length} of ${NEED} (moves on as soon as it has ${NEED}, up to ${LISTEN_MAX / 1000} s)` : "";
  }, 100);

  // dot-matrix heading; cached because the run loop calls this ten times a second
  let said = null;
  function say(t) {
    if (t === said) return;
    said = t;
    const p = innerWidth < 560 ? 3 : 4;
    q("s-say").innerHTML = typeof DM === "function" ? DM(t, { pitch: p }) : t;
  }

  // Least-squares fit of v(θ) = c + a·cosθ + b·sinθ: one smooth "hump", which is
  // the shape a body shadow produces. Bearing = atan2(b, a); R² = how well the
  // readings match that shape (jagged readings → unreliable).
  function fitHump(vals) {
    const pts = vals.map((v, i) => [v, (i * 2 * Math.PI) / HEADINGS]).filter(([v]) => v !== null);
    const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], y = [0, 0, 0];
    for (const [v, th] of pts) {
      const f = [1, Math.cos(th), Math.sin(th)];
      for (let r = 0; r < 3; r++) { y[r] += f[r] * v; for (let c = 0; c < 3; c++) M[r][c] += f[r] * f[c]; }
    }
    // solve 3×3 by Cramer's rule
    const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det(M);
    if (Math.abs(D) < 1e-9) return null;
    const sol = [0, 1, 2].map(k => det(M.map((row, r) => row.map((x, c) => (c === k ? y[r] : x)))) / D);
    const [c0, a, b] = sol;
    const mean = pts.reduce((t, [v]) => t + v, 0) / pts.length;
    let ssr = 0, sst = 0;
    for (const [v, th] of pts) { ssr += (v - (c0 + a * Math.cos(th) + b * Math.sin(th))) ** 2; sst += (v - mean) ** 2; }
    return { deg: (Math.atan2(b, a) * 180 / Math.PI + 360) % 360, p2p: 2 * Math.hypot(a, b),
             r2: sst > 0 ? 1 - ssr / sst : 0 };
  }

  function finish() {
    run.phase = "done"; window.sweepActive = false;
    const raw = run.per.map(p => p.length ? p75(p) : null);
    // Closure check: step 9 faces the same way as step 1. Any difference is
    // drift over time (device/person/door moved), not direction, so remove it
    // linearly across the sweep and report it.
    const drift = raw[0] !== null && raw[HEADINGS] !== null ? raw[HEADINGS] - raw[0] : 0;
    const vals = raw.slice(0, HEADINGS).map((v, i) => v === null ? null : Math.round(v - drift * i / HEADINGS));
    const ok = vals.filter(v => v !== null);
    let text;
    if (ok.length < 5) {
      text = `Too few packets (heard at only ${ok.length} of 8 headings). The device may be broadcasting slowly or be far away. Toggle your phone's Bluetooth on and off to wake it, move closer, and sweep again.`;
      speak("Not enough signal. Try again closer.");
      run.result = null;
    } else {
      const fit = fitHump(vals);
      const word = WORDS[Math.round(fit.deg / 45) % 8];
      const driftNote = Math.abs(drift) > 4
        ? `<br><span style="color:var(--warn)">${ic("alert")} The signal changed by ${drift > 0 ? "+" : ""}${drift} dB while you faced the same way (closure check). Something moved during the sweep (the device, a person, a door). I corrected for it, but sweep again to confirm.</span>`
        : `<br><span style="color:var(--muted)">closure check OK (${drift >= 0 ? "+" : ""}${drift} dB)</span>`;
      // Thresholds from a 20k-trial Monte Carlo (noise sd 2.5–3.5 dB per heading):
      //   moderate → 5–12% false alarms, detects a 12–16 dB body shadow 94–98% of the time
      //   strong   → ≤1% false alarms
      // (the first version, 4 dB / R² .35, gave false directions 22–32% of the time)
      const quality = fit.p2p >= 10 && fit.r2 >= 0.7 && Math.abs(drift) <= 4 ? "strong"
                    : fit.p2p >= 6 && fit.r2 >= 0.5 ? "moderate" : "none";
      run.result = { ...fit, vals, quality };
      if (quality === "none") {
        text = `No clear direction (pattern ${fit.p2p.toFixed(0)} dB, fit ${(fit.r2 * 100).toFixed(0)}%). You may be very close to it (search nearby), it may be on another floor, or reflections are confusing things. Move a few metres and sweep again.` + driftNote;
        speak("No clear direction.");
      } else {
        text = `Strongest at about <b>${Math.round(fit.deg)}°</b> clockwise from where you started, which is <b style="color:var(--ember)">${word}</b>.<br>` +
               `Reliability: <b>${quality}</b> (front-to-back ${fit.p2p.toFixed(0)} dB, shape fit ${(fit.r2 * 100).toFixed(0)}%). ` +
               `Walk that way, then use the hot/cold meter.` + driftNote;
        speak(`It's ${word}.`);
      }
    }
    say("Sweep complete");
    q("s-sub").textContent = "";
    q("s-result").innerHTML = text;
  }

  function draw() {
    if (!root.classList.contains("show")) return;
    const dpr = window.devicePixelRatio || 1, W = 380;
    if (cv.width !== W * dpr) { cv.width = cv.height = W * dpr; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, W);
    const cx = W / 2, cy = W / 2, R = 150;
    g.strokeStyle = "#3a2f1c"; g.lineWidth = 1;
    [0.33, 0.66, 1].forEach(f => { g.beginPath(); g.arc(cx, cy, R * f, 0, Math.PI * 2); g.stroke(); });

    const vals = run && run.result ? run.result.vals
               : run ? run.per.slice(0, HEADINGS).map(p => p.length ? p75(p) : null) : [];
    const ok = vals.filter(v => v !== null);
    const max = ok.length ? Math.max(...ok) : 0, min = ok.length ? Math.min(...ok) : 0;
    for (let i = 0; i < HEADINGS; i++) {
      const a0 = (i - 0.5) * (2 * Math.PI / HEADINGS) - Math.PI / 2, a1 = a0 + 2 * Math.PI / HEADINGS;
      const v = vals[i];
      const f = v == null ? 0.06 : max > min ? 0.15 + 0.85 * (v - min) / (max - min) : 0.6;
      const active = run && run.phase !== "done" && run.i % HEADINGS === i;
      g.fillStyle = v == null ? "#1a160f" : run && run.result && run.result.quality !== "none" && v === max ? "#ff9d1c"
                  : active ? "#ffd79a" : "rgba(201,154,85,.45)";
      g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R * f, a0 + 0.03, a1 - 0.03); g.closePath(); g.fill();
      if (active) {
        g.strokeStyle = "#ffd79a"; g.lineWidth = 2;
        g.beginPath(); g.arc(cx, cy, R + 6, a0 + 0.03, a1 - 0.03); g.stroke();
      }
      const am = (a0 + a1) / 2;
      g.fillStyle = "#c99a55"; g.font = "12px ui-monospace, Menlo, monospace"; g.textAlign = "center";
      g.fillText(v == null ? "–" : `${v}`, cx + Math.cos(am) * (R + 20), cy + Math.sin(am) * (R + 20) + 4);
    }
    // start direction, and you from above: shoulders, head and the laptop, turned to the heading being measured
    g.fillStyle = "#ffd79a"; g.textAlign = "center";
    g.fillText("↑ start", cx, 14);
    const facing = (run && run.phase !== "done" ? run.i % HEADINGS : 0) * (2 * Math.PI / HEADINGS);
    g.save(); g.translate(cx, cy); g.rotate(facing);
    g.fillStyle = "#0a0907"; g.strokeStyle = "#ffd79a"; g.lineWidth = 2;
    g.beginPath(); g.ellipse(0, 0, 15, 7, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.arc(0, 0, 6, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = "#ff9d1c"; g.fillRect(-11, -18, 22, 6);
    g.restore();
    // result arrow
    if (run && run.result && run.result.quality !== "none") {
      const a = run.result.deg * Math.PI / 180 - Math.PI / 2;
      const x = cx + Math.cos(a) * (R - 10), y = cy + Math.sin(a) * (R - 10);
      g.strokeStyle = "#ff9d1c"; g.lineWidth = 4; g.lineCap = "round";
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke();
      g.fillStyle = "#ff9d1c";
      g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill();
    }
    g.textAlign = "start";
    raf = requestAnimationFrame(draw);
  }

  window.openSweep = open;
  q("s-start").addEventListener("click", start);
  q("s-close").addEventListener("click", close);
  q("f-sweep").addEventListener("click", open);
  // (Esc is handled once, for whichever tool screen is on top: see overlayOpened in index.html)

  // Called on every scanner snapshot by the main page.
  window.sweepOnSnapshot = snap => {
    if (!run || run.phase === "done" || !find) return;
    const d = snap.devices.find(x => x.id === find.id);   // find.id follows address rotation
    if (!d) return;
    const fresh = takeNew(d, run).map(([, r]) => r);
    if (run.phase === "listen") run.per[run.i].push(...fresh);   // packets while turning are dropped
  };
})();
