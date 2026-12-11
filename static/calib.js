// Distance calibration using a twin you're holding.
//
// The path-loss model is  RSSI(d) = A − 10·n·log10(d):
//   A = what this MODEL reads at 1 m  (depends on its transmit power + antenna)
//   n = how fast signal fades in YOUR house (2 = open air, 3–4 = cluttered)
// Measuring the twin at 1 m gives A; measuring again at ~3 m gives n. Both
// carry over to the hidden unit, because it's the same model in the same house.
(() => {
  const NEED = 6, MIN_MS = 15000, MAX_MS = 75000;   // Fitbit Air: caught every ~4–13 s
  let st = null;   // { id, sig, step: 1|2|"done", rec, start, samples, lastT, A, msg }
  const q = id => document.getElementById(id);

  const style = document.createElement("style");
  style.textContent = `
    #calib { position: fixed; inset: 0; z-index: 12; background: radial-gradient(1000px 700px at 50% 40%, #16120b 0%, var(--night) 65%); display: none; color: var(--sand);
             flex-direction: column; align-items: center; justify-content: safe center; text-align: center; padding: 64px 24px 24px; }
    #calib > * { flex-shrink: 0; }
    #calib.show { display: flex; }
    #c-close { position: absolute; top: 20px; right: 22px; }
    #c-title { color: var(--cream); font: 700 28px/1.2 var(--display); margin-bottom: 14px; display: flex; align-items: center; gap: 12px; }
    #c-title .icn { color: var(--ember); width: 30px; height: 30px; }
    #c-text { font-size: 16px; color: var(--sand); max-width: 680px; line-height: 1.6; }
    #c-live { margin: 22px 0 8px; font-size: 15px; min-height: 22px; color: var(--cream); }
    #c-text b { color: var(--cream); }
    #c-text .ok { color: var(--ok); vertical-align: -3px; }
    #c-bar { width: min(420px, 90%); height: 8px; background: var(--night-3); border-radius: 8px; overflow: hidden; margin: 6px auto 20px; }
    #c-bar > i { display: block; height: 100%; width: 0; background: var(--ember); border-radius: 8px; transition: width .3s; }
    #c-btns { display: flex; gap: 12px; justify-content: center; align-items: center; }
    #c-dist { width: 70px; background: var(--night); color: var(--cream); border: 1px solid var(--line);
              font: inherit; padding: 7px 9px; border-radius: 10px; }
    #c-note { color: var(--muted); font-size: 13px; max-width: 620px; margin-top: 22px; line-height: 1.6; }
  `;
  document.head.appendChild(style);
  const root = document.createElement("div");
  root.id = "calib";
  root.setAttribute("aria-label", "Calibrate distance with your twin");
  root.innerHTML = `
    <button class="btn quiet" id="c-close">${ic("no")}Close</button>
    <div id="c-title">${ic("ruler")}${typeof DM === "function" ? DM("Calibrate with your twin", { pitch: 4 }) : "Calibrate distance with your twin"}</div>
    <div id="c-illo" class="tool-illo"></div>
    <div id="c-text"></div>
    <div id="c-live"></div>
    <div id="c-bar"><i></i></div>
    <div id="c-btns">
      <label id="c-distwrap" style="display:none">distance <input id="c-dist" type="number" min="1.5" max="15" step="0.5" value="3"> m</label>
      <button class="btn primary" id="c-go">Start measuring</button>
      <button class="btn quiet" id="c-skip" style="display:none">Skip (use default fade rate)</button>
    </div>
    <div id="c-note"></div>`;
  document.body.appendChild(root);

  function render() {
    const twin = st && blips.get(st.id);
    q("c-distwrap").style.display = st.step === 2 && !st.rec ? "" : "none";
    q("c-skip").style.display = st.step === 2 && !st.rec ? "" : "none";
    q("c-go").style.display = st.step === "done" ? "none" : "";
    q("c-go").textContent = st.rec ? "Measuring…" : "Start measuring";
    q("c-go").disabled = !!st.rec;
    setHTML(q("c-illo"), st.step === 1 ? ILLOS.calib1 : st.step === 2 ? ILLOS.calib3 : ILLOS.calibDone);   // the picture of what this step asks for
    if (st.step === 1) {
      q("c-text").innerHTML = `<b>Step 1 of 2:</b> put your twin down <b>1 m from the laptop</b>, at about the same height
        (on a chair, box or table), with nothing in between. Then step back out of the way and stay still.`;
    } else if (st.step === 2) {
      q("c-text").innerHTML = `<b>Step 1 done:</b> at 1 m it reads <b>${st.A} dBm</b>.<br><br>
        <b>Step 2 of 2:</b> now put it <b>about 3 m away</b> (4 normal steps), still in clear view of the laptop.
        Enter the real distance if it isn't 3 m.`;
    } else {
      const c = calib[st.sig];
      const twins = [...blips.values()].map(b => b.d).filter(isTwin);
      q("c-text").innerHTML = `<span class="ok">${ic("yes")}</span> <b>Calibrated:</b> this model reads <b>${c.A} dBm at 1 m</b>, and in your house the signal fades with
        <b>n = ${c.n}</b> (2 = open air, 3–4 = lots of walls/furniture).<br><br>` +
        (twins.length
          ? twins.map(d => `Your hidden twin <b>${esc(d.id.slice(0, 8))}</b> reads ${d.rssi_smooth} dBm, so it's about <b style="color:var(--ember)">${fmtDist(distOf(d))}</b> from the laptop.`).join("<br>")
          : `No twin is broadcasting right now. Distances will be calibrated as soon as it appears.`);
    }
    q("c-note").innerHTML = st.msg || `Why: every model transmits at its own strength. Your twin is the same model as the hidden one,
      so measuring it at a known distance turns signal strength into metres far more accurately than a generic guess.
      Distances behind walls can still read <i>farther</i> than they really are.`;
    if (st.rec) {
      const el = Date.now() - st.start;
      q("c-live").innerHTML = `listening… ${Math.floor(el / 1000)} s · ${st.samples.length} of ${NEED} packets` +
        (twin ? ` · now ${twin.d.rssi} dBm` : ` · <span style="color:var(--warn)">not heard right now</span>`);
      q("c-bar").firstElementChild.style.width = `${Math.min(100, 100 * st.samples.length / NEED)}%`;
    } else {
      q("c-live").textContent = twin ? `live: ${twin.d.rssi} dBm · ${twin.d.pps} packets/s` : "";
      q("c-bar").firstElementChild.style.width = st.step === "done" ? "100%" : "0";
    }
  }

  function start() {
    ensureAudio();
    st.rec = true; st.start = Date.now(); st.samples = []; st.lastT = lastSnap ? lastSnap.time : 0; st.msg = "";
    render();
  }

  function done() {
    st.rec = false;
    if (st.samples.length < 3) {
      st.msg = `<span style="color:var(--warn)">Only ${st.samples.length} packets in ${MAX_MS / 1000} s. Is it still broadcasting? Make sure it isn't connected to a phone, then try again.</span>`;
      render(); return;
    }
    const v = p75(st.samples);
    if (st.step === 1) {
      // Sanity check: small BLE wearables read roughly -50…-75 dBm at 1 m. A first
      // real-world calibration saved -23 dBm (device touching the laptop), which made
      // every distance ~20× too large. Reject readings outside a plausible range.
      // Upper bound from the device's advertised TX power where available: 2.4 GHz
      // loses ≥ ~40 dB over the first metre, so 1 m can't read above (tx − 35).
      // (Fitbit Air advertises +6 dBm and really reads ≈ -41 dBm at 1 m.)
      const tx = blips.get(st.id)?.d.tx_power;
      const hi = tx != null ? tx - 35 : -40;
      if (v > hi || v < -85) {
        st.msg = `<span style="color:var(--warn)">Got ${Math.round(v)} dBm, which is ${v > hi
          ? "far too strong for 1 m. It was probably touching or right next to the laptop"
          : "too weak for 1 m. Something may be blocking it, or it's farther away"}. Place it <b>1 m</b> away (one long stride), nothing in between, and measure again.</span>`;
        render(); return;
      }
      st.A = Math.round(v);
      st.step = 2;
    } else {
      const d2 = Math.max(1.5, Math.min(15, Number(q("c-dist").value) || 3));
      let n = (st.A - v) / (10 * Math.log10(d2));
      if (!(n >= 1.6 && n <= 4.5)) {
        st.msg = `<span style="color:var(--warn)">That gave a fade rate of ${n.toFixed(2)}, which isn't physically plausible (expected 1.6–4.5). Something probably blocked it or it moved. Using 2.5 instead. You can redo step 2.</span>`;
        n = 2.5;
      }
      save(st.A, Math.round(n * 100) / 100);
    }
    try { tone2(); } catch {}
    render();
  }
  function save(A, n) {
    calib[st.sig] = { A, n };
    store.set("calib", calib);
    st.step = "done";
    renderList(); renderDetail();
  }
  function tone2() {
    if (!audio) return;
    [660, 990].forEach((f, i) => {
      const t = audio.currentTime + i * 0.12, o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f; g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.22);
    });
  }

  setInterval(() => {
    if (!st || !root.classList.contains("show")) return;
    if (st.rec) {
      const el = Date.now() - st.start;
      if ((el >= MIN_MS && st.samples.length >= NEED) || el >= MAX_MS) done();
    }
    render();
  }, 300);

  q("c-go").addEventListener("click", start);
  q("c-skip").addEventListener("click", () => { save(st.A, 2.5); render(); });
  function close() {
    if (!root.classList.contains("show")) return;
    st = null; root.classList.remove("show");
    overlayClosed(root);
  }
  q("c-close").addEventListener("click", close);

  window.openCalib = id => {
    const b = blips.get(id);
    if (!b || root.classList.contains("show")) return;
    st = { id, sig: b.d.sig, step: 1, rec: false, samples: [], msg: "" };
    root.classList.add("show");
    overlayOpened(root, close);
    render();
  };
  window.calibOnSnapshot = snap => {
    if (!st) return;
    // The twin changed its Bluetooth address and was re-identified: keep measuring the same device.
    if (!blips.has(st.id) && ref && ref.sig === st.sig && blips.has(ref.id)) st.id = ref.id;
    if (!st.rec) return;
    const d = snap.devices.find(x => x.id === st.id);
    if (d) st.samples.push(...takeNew(d, st).map(([, r]) => r));
  };
})();
