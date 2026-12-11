// Guided "find my lost thing" flow: the method that found a real lost fitness
// band, as screens. Start → What → Twin? → (identify twin | learn the room) → Wake it
// up → Is this it? → Hunt → Found.
// Uses the shared globals from index.html (blips, ref, setRef, isTwin, isNew,
// known, markedAt, startFind, find, distOf, calib, audio, store, calm, syncInert…).
(() => {
  // ------------------------------------------------------------ icons (24px line art)
  const I = ICONS;   // shared line icons (icons.js)
  const ILLO = ILLOS;   // step illustrations (illos.js)

  // direct: it is already broadcasting (phones always are), so there is nothing to
  // "wake up": skip the listen/wake steps and go straight to "which one is it?"
  const CATS = {
    phone: { icon: I.phone, title: "Phone or tablet", sub: "iPhone, iPad, Android…", kinds: ["phone"], noun: "phone", direct: true,
             // Android phones rarely say "phone": most show only an unnamed Google service
             // (the scanner files those under "other", since a Fitbit can look the same)
             also: d => d.kind === "other" && (d.vendor === "Google" || (d.services || []).includes("Google")) },
    band:  { icon: I.band,  title: "Watch or band", sub: "Fitbit, Galaxy Watch, Mi Band…", kinds: ["wearable"], noun: "band" },
    buds:  { icon: I.buds,  title: "Earbuds or headphones", sub: "Buds, Beats, Sony, Bose…", kinds: ["audio"], noun: "earbuds" },
    tag:   { icon: I.tag,   title: "Tracker tag", sub: "Tile, SmartTag…", kinds: ["tracker"], noun: "tag" },
    other: { icon: I.other, title: "Something else", sub: "Keyboard, speaker, anything Bluetooth", kinds: null, noun: "device" },
  };
  const KIND_ICON = { wearable: I.band, audio: I.buds, tracker: I.tag, phone: I.phone, tv: I.tv, input: I.key, beacon: I.tag, other: I.other };

  // ------------------------------------------------------------ state
  const G = { step: "start", cat: null, twin: false, target: null, startedAt: 0,
              stepAt: 0, base: null, touch: null, lastPackets: 0, rendered: new Map(),
              renderedOld: new Map(), candKey: null, pings: [], shown: {}, scopeRaf: 0, adverts: null,
              targetName: null };
  const STEP_DOTS = { start: 0, what: 1, twin: 1, touch: 2, learn: 2, wake: 2, watch: 3, hunt: 4, found: 4 };
  const MODES = ["Target", "Tune", "Listen", "Hunt"];   // what each of the 4 steps is for
  const SPARK = 28;                                      // seconds of packet-rate history in the footer

  const root = document.createElement("div");
  root.id = "guide";
  root.innerHTML = `
    <div class="g-device">
      <div class="g-top">
        <div class="g-brand">${I.logo}<span class="wm">${APP.mark}</span><span class="g-plate">${APP.plate}</span><small>BLE direction finder</small></div>
        <ol class="g-modes" aria-label="Progress">
          ${MODES.map((m, i) => `<li><i></i><span><b>0${i + 1}</b><em>${m}</em></span></li>`).join("")}
        </ol>
        <div class="g-right">
          <div class="g-leds">
            <span class="g-led on"><i></i>Pwr</span>
            <span class="g-led cyan" id="g-led-rx"><i></i>Rx</span>
            <span class="g-led amber" id="g-led-lock"><i></i>Lock</span>
          </div>
          <button class="g-key" data-act="radar" title="Open the classic radar view">${ic("radar")}Radar</button>
        </div>
      </div>
      <div class="g-glass"><div class="g-stage"></div></div>
      <div class="g-foot">
        <span class="g-vent" aria-hidden="true"></span>
        <div class="g-tele">
          <div class="g-mod opt"><em>Band</em><b>2.402–2.480<small>GHz</small></b></div>
          <div class="g-mod opt"><em>Adv ch</em><b>37·38·39</b></div>
          <div class="g-mod"><em>Contacts</em><b id="g-f-n">--</b></div>
          <div class="g-mod"><em>Packets</em><b id="g-f-p">--</b></div>
          <div class="g-mod g-rate opt2"><em>Rx rate</em><span class="g-spark" id="g-spark">${"<i></i>".repeat(SPARK)}</span><b id="g-f-r">--<small>/s</small></b></div>
          <div class="g-mod"><em>Uptime</em><b id="g-f-t">00:00:00</b></div>
        </div>
        <div class="g-safe opt" title="Nothing is sent anywhere: the scanner and this page both run on this computer">${ic("lock")}<span><em>Local only</em><b>No network</b></span></div>
        <span class="g-vent" aria-hidden="true"></span>
      </div>
    </div>`;
  root.setAttribute("role", "main"); root.setAttribute("aria-label", "Guided hunt: find one lost device");
  document.body.appendChild(root);
  const stage = root.querySelector(".g-stage");
  const glass = root.querySelector(".g-glass");
  function syncGlass() {
    if (!root.classList.contains("show")) return;   // hidden: the radar view owns the overlay rect
    const r = glass.getBoundingClientRect(), st = document.documentElement.style;
    st.setProperty("--glass-t", `${r.top}px`); st.setProperty("--glass-l", `${r.left}px`);
    st.setProperty("--glass-r", `${innerWidth - r.right}px`); st.setProperty("--glass-b", `${innerHeight - r.bottom}px`);
  }
  // getBoundingClientRect includes transforms, and the power-on animation scales the
  // glass up from a sliver, which a ResizeObserver never reports. So re-measure when
  // that animation ends and again just before any tool opens.
  new ResizeObserver(syncGlass).observe(glass);
  addEventListener("resize", syncGlass);
  glass.addEventListener("animationend", syncGlass);
  root.addEventListener("click", syncGlass, true);
  // exactly one chassis is on screen; tool overlays fit whichever glass is showing
  const setShown = on => {
    root.classList.toggle("show", on);
    document.body.classList.toggle("guide-on", on);
    document.body.classList.toggle("rv-on", !on);
    on ? syncGlass() : window.syncRadarGlass?.();
    syncInert();                 // the view underneath must not take Tab or screen-reader focus
    if (on) rate.last = null;    // packets heard while away are not "this second's" rate
  };
  const back = document.createElement("button");
  back.id = "g-return"; back.innerHTML = `${ic("target")}<span>Find something</span>`; back.style.display = "none";
  (document.getElementById("rv-keys") || document.body).appendChild(back);

  const allDevices = () => [...blips.values()].map(b => b.d);
  const fmtTime = ms => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
  const catOf = () => CATS[G.cat] || CATS.other;
  // dot pitch scales with the window so a heading never overflows the glass
  const fit = p => innerWidth < 560 ? Math.max(2, Math.round(p * 0.5)) : innerWidth < 900 ? Math.round(p * 0.75) : innerWidth > 1600 ? p + 1 : p;
  const h1 = t => `<h1 class="g-h1">${DM(t, { pitch: fit(7) })}</h1>`;
  const h2 = t => `<h2 class="g-h2">${DM(t, { pitch: fit(5) })}</h2>`;
  // boot-log line with dot leaders, like a device self-test
  const bootLine = (label, value, cls = "ok") => `<div>&gt; ${label} ${".".repeat(Math.max(3, 30 - label.length))} <span class="${cls}">${value}</span></div>`;
  const bars = s => `<span class="g-bars">${[0.15, 0.4, 0.6, 0.8].map(t => `<i class="${s >= t ? "on" : ""}"></i>`).join("")}</span>`;

  function where(st) {
    if (st.lost) return "No signal";
    if (st.s >= 0.85 || st.dist < 0.6) return "Within arm's reach";
    if (st.dist < 1.5) return "Really close";
    if (st.dist < 4) return "In this room";
    if (st.dist < 8) return "Next room, maybe";
    return "Still far off";
  }
  // Category match. "other"-kind devices stay in play: an unrecognised device
  // could be the lost one. Apple devices only count when they are clearly the
  // kind you asked for (an iPhone for "phone", AirPods for "earbuds", an AirTag
  // for "tag"): every home has a crowd of anonymous Apple adverts that would
  // otherwise bury the one newcomer you are waiting for.
  function matches(d, strict = false) {
    const c = catOf();
    if (d.vendor === "Apple" && !(c.kinds && c.kinds.includes(d.kind))) return false;
    if (!c.kinds) return true;
    return c.kinds.includes(d.kind) || (!strict && d.kind === "other");
  }

  // ------------------------------------------------------------ screens
  function go(step, focus = true) {
    G.step = step; G.stepAt = Date.now(); G.rendered = new Map(); G.renderedOld = new Map(); G.candKey = null;
    if (step !== "hunt" && find && find.headless) stopFind();
    const n = STEP_DOTS[step];
    root.querySelectorAll(".g-modes li").forEach((el, i) => {
      el.classList.toggle("done", i + 1 < n || step === "found");
      el.classList.toggle("cur", i + 1 === n && step !== "found");
      i + 1 === n && step !== "found" ? el.setAttribute("aria-current", "step") : el.removeAttribute("aria-current");
    });
    if (step !== "hunt") document.getElementById("g-led-lock").classList.remove("on");
    const wide = step === "start" || step === "hunt";
    stage.innerHTML = `<div class="g-screen enter${wide ? " wide" : ""}">${SCREENS[step]()}</div>`;
    G.pings = []; G.shown = {};
    if (wide && !G.scopeRaf) G.scopeRaf = requestAnimationFrame(scopeLoop);
    if (step === "learn") G.base = { ids: new Set(), until: Date.now() + 20000 };
    if (step === "touch") G.touch = { cand: null, rejected: new Set() };
    if (step === "hunt") { startFind(G.target, { headless: true }); G.lastPackets = 0; }
    if (step === "found") celebrate();
    tick();
    // the button that was just pressed is gone: hand keyboard and screen-reader focus to the new screen
    const scr = stage.firstElementChild;
    scr.tabIndex = -1;
    if (focus && root.classList.contains("show") && !overlayStack.length) scr.focus({ preventScroll: true });
  }

  const backBtn = to => `<div class="g-backrow"><button class="g-link g-back" data-go="${to}">${I.back.replace("<svg", '<svg style="width:16px;height:16px"')}Back</button></div>`;

  const SCREENS = {
    start: () => `<div class="g-split">
      <div>
        <div class="g-boot">
          ${bootLine(`${APP.plate} direction finder`, "v0.1", "v")}
          ${bootLine("Radio 2.4 GHz", `<span id="g-radio">OK</span>`)}
          ${bootLine("Listening ch 37/38/39", "OK")}
          ${bootLine("Contacts in range", `<span id="g-count">--</span>`, "v")}
        </div>
        ${h1("Lost something?")}
        <p class="g-lede">If it speaks Bluetooth, this computer can probably hear it. Let's go get it back.</p>
        <div class="g-row"><button class="g-btn big" data-go="what">Start the hunt</button></div>
        <p class="g-note">Runs entirely on this computer. Nothing leaves it.</p>
      </div>
      <div class="g-scope-box"><canvas class="g-scope" id="g-scope" role="img" aria-label="Live scope: every dot is a Bluetooth device in range, placed by estimated distance"></canvas>
        <div class="g-scope-cap"><span id="g-scope-live">Live · every dot is a device</span><span>Range 30 m</span></div></div>
    </div>`,

    what: () => `${backBtn("start")}
      <div class="g-kicker">Select target</div>
      ${h2("What went missing?")}
      <p class="g-lede">This tells me which voices to listen for.</p>
      <div class="g-cards">${Object.entries(CATS).map(([k, c], i) => `
        <button class="g-card" data-cat="${k}"><span class="n">0${i + 1}</span><span class="ic">${c.icon}</span><span class="t"><b>${c.title}</b><small>${c.sub}</small></span></button>`).join("")}
      </div>
      <p class="g-note">Lost something from Apple? The Find My app can make it play a sound. Try that first.</p>`,

    twin: () => `${backBtn("what")}
      <div class="g-kicker">Reference</div>
      ${h2("Got another one just like it?")}
      <p class="g-lede">Same model, same voice. A twin shows me exactly what to listen for, and how loud it sounds up close.</p>
      <div class="g-cards">
        <button class="g-card" data-twin="1"><span class="n">A</span><span class="ic">${I.yes}</span><span class="t"><b>Yes, I have one</b><small>Best results. Takes a minute longer.</small></span></button>
        <button class="g-card" data-twin="0"><span class="n">B</span><span class="ic">${I.no}</span><span class="t"><b>No, just the lost one</b><small>We'll spot it as a newcomer.</small></span></button>
      </div>`,

    touch: () => `${backBtn("twin")}
      <div class="g-illo">${ILLO.onKeyboard}</div>
      ${h2("Twin on the keyboard")}
      <p class="g-lede">Right on the keys. Up close it gets loud enough that I can tell it apart from everything else.</p>
      <div id="g-touch"></div>`,

    learn: () => `${backBtn("twin")}
      <div class="g-illo">${ILLO.listen}</div>
      <div class="g-kicker">Calibrating background</div>
      ${h2("First, a quick listen")}
      <p class="g-lede">Learning what's normally around you, so the lost one stands out when it speaks up.</p>
      <div class="g-progress"><i id="g-learn-bar"></i></div>
      <div class="g-note" id="g-learn-count">Heard 0 devices</div>`,

    wake: () => `${backBtn(G.twin ? "touch" : "twin")}
      <div class="g-illo">${ILLO.phoneOff}</div>
      ${h2("Now, wake it up")}
      <p class="g-lede">Turn off Bluetooth on your phone. Once your ${catOf().noun} loses its phone, it starts calling out. That's our cue.</p>
      ${G.twin ? `<p class="g-note g-aside">Then take your twin <b>far away</b> (another room, or a drawer) so it isn't mistaken for the lost one.</p>` : ""}
      <div class="g-row"><button class="g-btn big" data-go="watch">Done, it's off</button></div>
      <p class="g-note">Leave the laptop where it is for now.</p>`,

    watch: () => `${backBtn(catOf().direct ? "what" : "wake")}
      ${h2(catOf().direct ? `Which one is your ${catOf().noun}?` : G.twin ? "Listening for its twin…" : "Listening for a newcomer…")}
      <p class="g-lede" id="g-watch-sub">${catOf().direct ? "These are the phones and computers I can hear right now. Yours usually shows its name."
        : "Usually within a minute or two. Pick the one that matches."}</p>
      <span class="g-live"><span class="g-dot"></span><span id="g-watch-time">0 s</span></span>
      <span class="g-sr" role="status" id="g-watch-live"></span>
      <div class="g-cands" id="g-cands"></div>
      <details class="g-older" id="g-older" hidden><summary id="g-older-sum"></summary><div class="g-cands" id="g-older-list"></div></details>
      <div id="g-watch-extra"></div>`,

    hunt: () => `<div class="g-hunt">
      <div class="g-scope-box"><canvas class="g-scope" id="g-scope" role="img" aria-label="Range scope: the ring is the estimated distance to your device. One antenna cannot tell direction. The same reading is shown as text beside it."></canvas>
        <div class="g-scope-cap"><span>Range only · no bearing</span><span id="g-scope-r">--</span></div></div>
      <div class="g-hunt-side">
        <div class="g-hunt-name" id="g-hunt-name"></div>
        <div class="g-where" id="g-where"></div>
        <div class="g-readouts">
          <div class="g-readout"><label>Range</label><div id="g-ro-range"></div></div>
          <div class="g-readout sig"><label>Signal</label><div id="g-ro-sig"></div></div>
        </div>
        <div class="g-meter" id="g-meter">${"<i></i>".repeat(24)}</div>
        <div class="g-scale"><span>Cold</span><span>Warm</span><span>Hot</span></div>
        <div class="g-meta" id="g-meta"></div>
        <div class="g-chip" id="g-chip" role="status">Listening</div>
        <div class="g-hint" id="g-hint"></div>
        <div class="g-tools">
          <button class="g-tool" data-act="sweep">${I.compass}Which way?</button>
          <button class="g-tool" data-act="map">${I.map}Map house</button>
          ${G.twin && ref ? `<button class="g-tool" data-act="calib">${I.ruler}Calibrate</button>` : ""}
          <button class="g-tool" data-act="sound" id="g-sound">${I.sound}Sound on</button>
        </div>
        <div class="g-row"><button class="g-btn big" data-go="found">I found it</button><button class="g-link" data-go="watch">Wrong device?</button></div>
      </div></div>`,

    found: () => `
      <canvas id="g-confetti"></canvas>
      <div class="g-found-badge">${I.yes}</div>
      <div class="g-kicker">Target acquired</div>
      ${h1("Found it.")}
      <p class="g-lede">${esc(G.targetName || "Your device")} is back where it belongs.${G.startedAt ? ` ${fmtTime(Date.now() - G.startedAt)}, start to finish.` : ""}</p>
      <div class="g-row"><button class="g-btn" data-go="start">Done</button><button class="g-btn ghost" data-go="what">Find something else</button></div>`,
  };

  // ------------------------------------------------------------ live updates
  function tick() {
    const now = Date.now();
    if (G.step === "start") {
      const n = allDevices().length;
      const el = document.getElementById("g-count");
      if (el) el.textContent = n ? `${n} device${n === 1 ? "" : "s"}` : "--";
      const demo = document.body.classList.contains("demo");
      put("g-radio", demo ? "DEMO" : "OK");
      put("g-scope-live", demo ? "Demo · simulated devices" : "Live · every dot is a device");
    }

    if (G.step === "learn") {
      allDevices().forEach(d => G.base.ids.add(d.id));
      const f = Math.min(1, 1 - (G.base.until - now) / 20000);
      document.getElementById("g-learn-bar").style.width = `${f * 100}%`;
      document.getElementById("g-learn-count").textContent = `Heard ${G.base.ids.size} device${G.base.ids.size === 1 ? "" : "s"}`;
      if (now >= G.base.until) {
        known = new Set(G.base.ids); markedAt = now;          // the "mark all as known" trick, automated
        known.forEach(id => chimed.add(id));
        saveKnown();
        go("wake");
      }
    }

    if (G.step === "touch") {
      const box = document.getElementById("g-touch");
      // the candidate went quiet or changed its address: listen again rather than wait on a ghost
      if (G.touch.cand && !blips.has(G.touch.cand)) G.touch.cand = null;
      if (!G.touch.cand) {
        // Nothing metres away gets above TOUCH_RSSI (see index.html), so the
        // strongest matching device at that level is the one on the keyboard.
        const hit = allDevices().filter(d => d.age < 3 && d.rssi >= TOUCH_RSSI && matches(d) && usefulSig(d.sig) && !G.touch.rejected.has(d.id))
                                .sort((a, b) => b.rssi - a.rssi)[0];
        if (hit) { G.touch.cand = hit.id; if (audio) chime([659, 988]); }
      }
      const b = G.touch.cand && blips.get(G.touch.cand);
      const wait = Math.round((now - G.stepAt) / 1000);
      const html = b
        ? `<div class="g-cands"><div class="g-cand fresh"><span class="ic">${KIND_ICON[b.d.kind] || I.other}</span>
             <span class="txt"><b>${esc(b.d.name || b.d.label)}</b><span>${bars(1)}right on the keyboard</span></span>
             <button class="g-btn" data-touch-yes>That's it</button></div></div>
           <p class="g-note"><button class="g-link" data-touch-no>Not mine, keep listening</button></p>`
        : `<span class="g-live"><span class="g-dot"></span>Listening up close… ${wait} s</span>
           ${wait > 25 ? `<p class="g-note">Some devices only speak every 10 s or so. Keep it on the keys. If it's connected to your phone it may stay quiet, so turn the phone's Bluetooth off.</p>` : ""}
           ${wait > 45 ? `<p class="g-note">Still nothing? Some devices are too quiet to pick out this way. <button class="g-link" data-twin="0">Carry on without the twin</button></p>` : ""}`;
      if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
    }

    if (G.step === "watch") renderWatch(now);
    if (G.step === "hunt") renderHunt();
  }

  // The changing part of a candidate card (signal bars, "appeared 12 s ago").
  const candText = (d, fresh) => {
    const name = d.name || d.label, kind = (KINDS[d.kind] || KINDS.other).label, ago = Math.max(0, d.tracked_for);
    const what = d.label !== name ? d.label : kind !== name ? kind : d.vendor || "";   // never "Windows device · Windows device"
    return `<b>${esc(name)}</b><span>${bars(strengthOf(d.rssi_smooth))}${[esc(what),
      fresh ? `appeared ${ago < 60 ? ago + " s" : Math.floor(ago / 60) + " min"} ago` : ""].filter(Boolean).join(" · ")}</span>`;
  };
  // Keyed list of candidate cards. A card's button is created once and never
  // rebuilt, so the text can tick every second without eating a click or
  // dropping keyboard focus. A card only moves when it is out of place,
  // because re-inserting a node restarts its CSS animation.
  function syncCands(box, list, map, fresh) {
    const ids = new Set(list.map(d => d.id)), focused = document.activeElement;
    for (const [id, el] of map) if (!ids.has(id)) { el.remove(); map.delete(id); }
    list.forEach((d, i) => {
      let el = map.get(d.id);
      if (!el) {
        el = document.createElement("div"); el.className = `g-cand${fresh ? " fresh" : ""}`;
        el.innerHTML = `<span class="ic">${KIND_ICON[d.kind] || I.other}</span><span class="txt"></span>
          <button class="g-btn" data-pick="${esc(d.id)}" aria-label="That's it: ${esc(d.name || d.label)}">That's it</button>`;
        map.set(d.id, el);
      }
      const txt = candText(d, fresh);
      if (el._txt !== txt) { el.querySelector(".txt").innerHTML = txt; el._txt = txt; }
      if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
    });
    if (focused && focused !== document.activeElement && box.contains(focused)) focused.focus({ preventScroll: true });
  }

  function renderWatch(now) {
    document.getElementById("g-watch-time").textContent = `listening for ${fmtTime(now - G.stepAt)}`;
    const exact = d => (catOf().kinds || []).includes(d.kind) ? 1 : 0;   // real category match beats "unknown"
    const direct = !!catOf().direct;
    // direct (phones): everything of that kind in range, named ones first, then by signal in
    // coarse steps so the list doesn't reshuffle under your pointer every second
    const cands = direct
      ? allDevices().filter(d => matches(d, true) || catOf().also(d))
          .sort((a, b) => !!b.name - !!a.name || Math.round(b.rssi_smooth / 6) - Math.round(a.rssi_smooth / 6) || (a.id < b.id ? -1 : 1)).slice(0, 10)
      : allDevices().filter(d => G.twin ? isTwin(d) : (isNew(d) && matches(d)))
          .sort((a, b) => exact(b) - exact(a) || b.rssi_smooth - a.rssi_smooth);
    syncCands(document.getElementById("g-cands"), cands, G.rendered, !direct);
    // tell screen-reader users when the list of matches changes (not on every signal update)
    const key = cands.map(d => d.id).join();
    if (key !== G.candKey) {
      G.candKey = key;
      document.getElementById("g-watch-live").textContent = cands.length
        ? `${cands.length} possible match${cands.length === 1 ? "" : "es"}: ${cands.map(d => d.name || d.label).join(", ")}` : "";
    }

    const older = G.twin ? []
      : direct ? allDevices().filter(d => d.kind === "other" && d.vendor !== "Apple" && !catOf().also(d)).sort((a, b) => b.rssi_smooth - a.rssi_smooth).slice(0, 8)   // a phone the scanner couldn't recognise
      : allDevices().filter(d => !isNew(d) && matches(d, true)).sort((a, b) => b.rssi_smooth - a.rssi_smooth).slice(0, 8);
    document.getElementById("g-older").hidden = !older.length;
    put("g-older-sum", direct ? `Not listed? ${older.length} unidentified device${older.length === 1 ? " is" : "s are"} also in range ▾`
      : `Was it already calling out? ${older.length} similar device${older.length === 1 ? " was" : "s were"} here before ▾`);
    syncCands(document.getElementById("g-older-list"), older, G.renderedOld, false);

    const extra = document.getElementById("g-watch-extra");
    let html = "";
    // The twin was sent to another room, so "not heard" is expected. It only matters
    // if a same-model device IS in range: that could be the lost one, or the twin
    // itself after an address change. Say so plainly instead of raising an alarm.
    if (G.twin && reident && reident !== "failed") {
      html += `<div class="g-tips"><b>Hold the twin flat on the keyboard…</b> waiting for its next packet (up to ${Math.max(0, Math.ceil((reident.until - now) / 1000))} s).</div>`;
    } else if (G.twin && refAmbiguous()) {
      html += `<div class="g-tips">${reident === "failed"
        ? "<b>Didn't hear it on the keyboard.</b> Keep it there a little longer and try again."
        : "<b>One of these could be your own twin.</b> Devices change their Bluetooth address every few minutes, and I lose track of which is which when that happens. If the twin is still nearby, put it back on the keyboard. If it's well out of the way, ignore this."}
        <button class="g-link" data-act="reident">Re-identify the twin</button></div>`;
    }
    if (direct && !cands.length && now - G.stepAt > 12000) html += `<div class="g-tips"><b>No ${catOf().noun} heard.</b> One with Bluetooth off, a flat battery, or too far away stays silent, and I can't find it from here. Carry the laptop into another room and wait a little.</div>`;
    else if (direct && cands.some(d => !d.name)) html += `<div class="g-tips"><b>No name on yours?</b> A phone only shows its name to a computer it has met. An Android phone usually appears as an unnamed <b>Google device</b>, and I can't tell unnamed ones apart.
      If you have the phone in hand, switch its Bluetooth off: the row that drops out within half a minute is the one. If it is lost, pick the strongest and see whether the meter follows as you walk.</div>`;
    if (!direct && !cands.length && now - G.stepAt > 75000) html += `<div class="g-tips"><b>Nothing yet?</b> Carry the laptop into another room and wait there for a bit. Bluetooth fades through walls.<br>
      If it's been days, the battery may be flat. A dead device can't call out.</div>`;
    if (extra.dataset.html !== html) { extra.innerHTML = html; extra.dataset.html = html; }
  }

  // set innerHTML only when it changes (dot-matrix SVG is not free, and it keeps the DOM calm)
  const put = (id, html) => { const el = document.getElementById(id); if (el && G.shown[id] !== html) { el.innerHTML = html; G.shown[id] = html; } };

  // the direction/map tools need a live target; greyed out beats a key that silently does nothing
  const setTools = on => stage.querySelectorAll('.g-tool[data-act="sweep"], .g-tool[data-act="map"], .g-tool[data-act="sound"]')
                              .forEach(b => { if (b.disabled === on) b.disabled = !on; });

  function renderHunt() {
    if (!find && G.target) startFind(G.target, { headless: true });   // it blinked out as you picked it
    setTools(!!(find && find.state));
    if (!find || !find.state) {   // picked, but not heard since: say so instead of showing blank boxes
      const secs = Math.round((Date.now() - G.stepAt) / 1000);
      put("g-hunt-name", `Target · <b>${esc(G.targetName || "not heard yet")}</b>`);
      put("g-where", DM("Acquiring target", { pitch: fit(4) }));
      put("g-ro-range", DM("--", { pitch: 5, ghost: true }));
      put("g-ro-sig", DM("--", { pitch: 5, ghost: true }));
      put("g-hint", secs < 20 ? "Waiting for its next packet. Some devices only call out every few seconds."
        : "Still nothing. It may have changed its Bluetooth address. Tap <b>Wrong device?</b> to pick it again.");
      return;
    }
    const st = find.state, d = st.d;
    G.target = find.id;   // the finder follows address changes; follow it, or a restart would chase the dead address
    G.targetName = d.name || d.label;
    // one scope ping per packet actually heard: slow devices visibly "whisper"
    if (find.packets > G.lastPackets) {
      for (let i = 0; i < Math.min(3, find.packets - G.lastPackets); i++) G.pings.push(performance.now() + i * 180);
      G.lastPackets = find.packets;
      flashLed("g-led-lock");
    }
    document.getElementById("g-led-lock").classList.toggle("on", !st.lost);
    put("g-hunt-name", `Target · <b>${esc(G.targetName)}</b>`);
    const zone = st.lost ? "warm" : zoneOf(st.s);
    put("g-where", DM(where(st), { pitch: fit(4), cls: `z-${zone}` }));
    const lock = document.getElementById("g-led-lock");
    lock.classList.toggle("z-cold", zone === "cold"); lock.classList.toggle("z-hot", zone === "hot");
    const weak = st.dist > 15 || d.rssi_smooth <= -92;
    put("g-ro-range", DM(st.lost ? "--" : weak ? "FAR" : fmtDist(st.dist).replace(" ", ""), { pitch: 5, ghost: true }));
    put("g-ro-sig", DM(st.lost || d.rssi_smooth == null ? "--" : `${Math.round(d.rssi_smooth)}DB`, { pitch: 5, ghost: true }));
    put("g-scope-r", st.lost ? "No signal" : weak ? "Range 30+ m" : `Range ≈ ${fmtDist(st.dist)}`);
    const lit = st.lost ? 0 : Math.round(st.s * 24);
    document.querySelectorAll("#g-meter i").forEach((el, i) => { el.classList.toggle("on", i < lit); el.classList.toggle("cold", i < 8); el.classList.toggle("hot", i >= 18); });
    put("g-meta", st.lost ? `Last heard ${Math.round(st.silent)} s ago`
      : weak ? "Barely audible. Behind several walls, a floor away, or buried in something."
      : st.calibrated ? "Distance calibrated with your twin" : "Distance estimated from signal strength");
    const t = st.trend, chip = document.getElementById("g-chip");
    const label = { close: "◎ Right on top of it", warmer: "↑ Warmer", colder: "↓ Colder",
                    steady: "· No change. Try another way", gathering: `Hold still · ${t.have} of ${t.need} packets`,
                    lost: "Keep moving slowly" }[t.kind];
    chip.className = `g-chip ${t.kind}`; chip.textContent = label;
    put("g-hint", st.lost
      ? `It may be out of range${catOf().direct ? "" : ", connected to a phone again,"} or behind something thick. Walk slowly. The scope pings when it's heard.`
      : st.holdFor ? `This one only whispers every few seconds, so each reading takes about ${st.holdFor} s. Take a step or two, then hold still. The scope pings on every packet.`
      : "Take a step or two, then hold still. Move the laptop in small circles.");
    put("g-sound", find.muted ? `${I.mute}Sound off` : `${I.sound}Sound on`);
  }

  // ------------------------------------------------------------ the scope
  // A PPI-style scope. Start screen: every device as a blip (distance from
  // signal strength; the angle is arbitrary but stable). Hunt: the target is a
  // RANGE RING, because one antenna can't tell direction; it's honest about that.
  const AMB = "255,157,28", CYN = "63,214,236", RED = "255,74,46";
  // discrete zones like the bands on a gauge (a blend from cyan to amber passes
  // through a muddy green in any colour space, and zones read faster anyway)
  const zoneOf = s => s >= 0.75 ? "hot" : s >= 0.35 ? "warm" : "cold";
  const ZONE_RGB = { cold: CYN, warm: AMB, hot: RED };
  function scopeLoop(t) {
    const cv = document.getElementById("g-scope");
    if (!cv || !root.classList.contains("show")) { G.scopeRaf = 0; return; }
    drawScope(cv, t);
    G.scopeRaf = requestAnimationFrame(scopeLoop);
  }
  function drawScope(cv, t) {
    const dpr = devicePixelRatio || 1, S = cv.clientWidth;
    if (S < 64) return;   // mid enter-animation the canvas is a sliver; R = S/2 - 16 would go negative
    if (cv.width !== Math.round(S * dpr)) cv.width = cv.height = Math.round(S * dpr);
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, S, S);
    const c = S / 2, R = S / 2 - 16;
    // phosphor disc
    const bg = g.createRadialGradient(c, c, 0, c, c, R);
    bg.addColorStop(0, `rgba(${AMB},.07)`); bg.addColorStop(1, `rgba(${AMB},.015)`);
    g.fillStyle = bg; g.beginPath(); g.arc(c, c, R, 0, Math.PI * 2); g.fill();
    // bezel tick ring
    for (let i = 0; i < 72; i++) {
      const a = i / 72 * Math.PI * 2, major = i % 6 === 0, len = major ? 9 : 4;
      g.strokeStyle = `rgba(${AMB},${major ? .55 : .25})`; g.lineWidth = major ? 1.5 : 1;
      g.beginPath(); g.moveTo(c + Math.sin(a) * (R + 3), c - Math.cos(a) * (R + 3));
      g.lineTo(c + Math.sin(a) * (R + 3 + len), c - Math.cos(a) * (R + 3 + len)); g.stroke();
    }
    g.strokeStyle = `rgba(${AMB},.45)`; g.lineWidth = 1.2;
    g.beginPath(); g.arc(c, c, R, 0, Math.PI * 2); g.stroke();
    // range rings + crosshair
    g.font = "10.5px ui-monospace, Menlo, monospace"; g.textAlign = "left";
    for (const m of [1, 3, 10]) {
      const r = frac(m) * R;
      g.strokeStyle = `rgba(${AMB},.16)`; g.lineWidth = 1;
      g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke();
    }
    const ringLabels = () => {   // drawn last, on top of rings/bands, on a dark chip
      for (const m of [1, 3, 10]) {
        const r = frac(m) * R, label = `${m}M`, w = g.measureText(label).width;
        g.fillStyle = "rgba(10,9,7,.8)"; g.fillRect(c + 3, c - r - 15, w + 6, 13);
        g.fillStyle = `rgba(${AMB},.75)`; g.fillText(label, c + 6, c - r - 5);
      }
    };
    g.setLineDash([2, 4]); g.strokeStyle = `rgba(${AMB},.12)`;
    g.beginPath(); g.moveTo(c - R, c); g.lineTo(c + R, c); g.moveTo(c, c - R); g.lineTo(c, c + R); g.stroke();
    g.setLineDash([]);
    // sweep (left out, along with the ping rings, when the system asks for reduced motion)
    const still = calm.matches;
    const sweep = (t % 4000) / 4000 * Math.PI * 2, trail = 1.1;
    if (!still && g.createConicGradient) {
      const cg = g.createConicGradient(sweep - Math.PI / 2 - trail, c, c);
      cg.addColorStop(0, `rgba(${AMB},0)`); cg.addColorStop(trail / (Math.PI * 2), `rgba(${AMB},.22)`);
      cg.addColorStop(trail / (Math.PI * 2) + 0.0001, `rgba(${AMB},0)`);
      g.fillStyle = cg; g.beginPath(); g.moveTo(c, c); g.arc(c, c, R, sweep - Math.PI / 2 - trail, sweep - Math.PI / 2); g.closePath(); g.fill();
    }
    if (!still) {
      g.strokeStyle = `rgba(${AMB},.8)`; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.sin(sweep) * R, c - Math.cos(sweep) * R); g.stroke();
    }

    g.shadowColor = `rgba(${AMB},.9)`;
    if (G.step === "start") {
      for (const d of allDevices()) {
        const a = d.angle * Math.PI / 180, r = frac(distOf(d)) * R;
        const since = ((sweep - a) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const glow = still ? .7 : Math.exp(-since * 1.4), fade = Math.max(.3, 1 - d.age / 30);
        const x = c + Math.sin(a) * r, y = c - Math.cos(a) * r, sz = 1.8 + Math.max(0, (d.rssi_smooth + 95) / 18);
        g.shadowBlur = 10 * glow;
        g.shadowColor = `rgba(${CYN},.9)`;
        g.fillStyle = `rgba(${isNew(d) ? "220,250,255" : CYN},${(.3 + .7 * glow) * fade})`;
        g.beginPath(); g.arc(x, y, sz, 0, Math.PI * 2); g.fill();
      }
    } else if (find && find.state) {
      const st = find.state, dist = Math.min(30, st.dist), r = frac(dist) * R, s = st.s;
      if (st.lost) {
        g.setLineDash([3, 6]); g.strokeStyle = `rgba(${AMB},.35)`; g.lineWidth = 1.5;
        g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      } else {
        // uncertainty band (indoor RSSI is easily ±40% in distance), then the range ring
        const r1 = frac(dist * 0.65) * R, r2 = Math.min(R, frac(dist * 1.5) * R), Z = ZONE_RGB[zoneOf(s)];
        g.fillStyle = `rgba(${Z},${.08 + .14 * s})`;
        g.beginPath(); g.arc(c, c, r2, 0, Math.PI * 2); g.arc(c, c, r1, 0, Math.PI * 2, true); g.fill();
        g.shadowColor = `rgba(${Z},.9)`; g.shadowBlur = 14; g.strokeStyle = `rgba(${Z},.95)`; g.lineWidth = 2.2;
        g.beginPath(); g.arc(c, c, Math.max(4, r), 0, Math.PI * 2); g.stroke();
      }
      // a ping ring for each packet heard
      const now = performance.now();
      G.pings = still ? [] : G.pings.filter(p => now - p < 1400);
      for (const p of G.pings) {
        const k = (now - p) / 1400;
        if (k < 0) continue;
        g.shadowColor = `rgba(${CYN},.9)`; g.shadowBlur = 8; g.strokeStyle = `rgba(${CYN},${(1 - k) * .9})`; g.lineWidth = 2;
        g.beginPath(); g.arc(c, c, Math.max(4, r) + k * 40, 0, Math.PI * 2); g.stroke();
      }
    }
    g.shadowBlur = 0;
    ringLabels();
    // you (the laptop) at the centre
    g.fillStyle = "#ffd79a"; g.fillRect(c - 2.5, c - 2.5, 5, 5);
    g.fillStyle = `rgba(${AMB},.6)`; g.fillText("YOU", c + 6, c + 12);
  }

  function flashLed(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add("flash"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("flash"), 110);
  }

  // ------------------------------------------------------------ celebration
  function chime(freqs) {
    if (!audio) return;
    freqs.forEach((f, i) => {
      const t = audio.currentTime + i * 0.11, o = audio.createOscillator(), g = audio.createGain();
      o.type = "triangle"; o.frequency.value = f;
      g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.36);
    });
  }
  function celebrate() {
    chime([523, 659, 784, 1047]);
    if (calm.matches) return;   // reduced motion: the chime and the badge are the celebration
    const cv = document.getElementById("g-confetti"), c = cv.getContext("2d");
    const W = cv.width = cv.offsetWidth || innerWidth, H = cv.height = cv.offsetHeight || innerHeight;   // the canvas's own box, not the window
    const cols = ["#ff9d1c", "#ffd79a", "#3fd6ec", "#ff4a2e", "#9be36b"];
    const ps = Array.from({ length: 160 }, () => ({ x: W / 2, y: H * 0.36, vx: (Math.random() - .5) * 16, vy: -Math.random() * 15 - 4,
      r: Math.random() * 6 + 3, c: cols[Math.random() * cols.length | 0], a: Math.random() * 6, va: (Math.random() - .5) * .3 }));
    const t0 = performance.now();
    (function frame(t) {
      if (!document.body.contains(cv)) return;
      c.clearRect(0, 0, W, H);
      ps.forEach(p => { p.vy += .35; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.a += p.va;
        // square, unrotated "pixels" snapped to a 4 px grid: display confetti
        c.fillStyle = p.c; c.globalAlpha = Math.max(0, 1 - (t - t0) / 3500); c.shadowColor = p.c; c.shadowBlur = 6;
        c.fillRect(Math.round(p.x / 4) * 4, Math.round(p.y / 4) * 4, 4 + (p.r > 6 ? 4 : 0), 4 + (p.r > 6 ? 4 : 0)); });
      if (t - t0 < 3500) requestAnimationFrame(frame);
    })(t0);
  }

  // a tiny mechanical "tick" on every key press
  function keyClick() {
    if (!audio) return;
    const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
    o.type = "square"; o.frequency.value = 2400;
    g.gain.setValueAtTime(0.025, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.035);
  }
  function powerOn() {
    root.classList.add("boot");
    setTimeout(() => root.classList.remove("boot"), 900);
  }

  // ------------------------------------------------------------ events
  root.addEventListener("click", e => {
    const t = e.target.closest("button");
    if (!t) return;
    ensureAudio(); keyClick();
    if (t.dataset.go) {
      if (t.dataset.go === "what" && G.step !== "twin") G.startedAt = Date.now();
      go(t.dataset.go);
    }
    if (t.dataset.cat) { G.cat = t.dataset.cat; G.twin = false; go(catOf().direct ? "watch" : "twin"); }
    if (t.dataset.twin) { G.twin = t.dataset.twin === "1"; go(G.twin ? "touch" : "learn"); }
    if ("touchYes" in t.dataset) {
      if (blips.has(G.touch.cand)) { setRef(G.touch.cand); go("wake"); }
      else G.touch.cand = null;   // it vanished between the card showing and the press
    }
    if ("touchNo" in t.dataset) { G.touch.rejected.add(G.touch.cand); G.touch.cand = null; }
    if (t.dataset.pick) {
      const b = blips.get(t.dataset.pick);
      G.target = t.dataset.pick; G.targetName = b ? b.d.name || b.d.label : null;   // never show the previous target's name
      go("hunt");
    }
    const act = t.dataset.act;
    if (act === "radar") { setShown(false); back.style.display = ""; if (find && find.headless) stopFind(); }
    if (act === "sweep" && find && window.openSweep) openSweep();
    if (act === "map" && find && window.openMap) openMap(find.id);
    if (act === "calib" && ref && window.openCalib) openCalib(ref.id);
    if (act === "sound" && find) { find.muted = !find.muted; renderHunt(); }
    if (act === "reident") startReident();
  });
  // back from the radar view: pick up on the step you left (a finished hunt starts over)
  back.addEventListener("click", () => {
    back.style.display = "none"; setShown(true); powerOn();
    const step = G.step === "found" ? "start" : G.step, since = G.stepAt;
    go(step);
    if (step === "watch") G.stepAt = since;   // the "listening for…" clock kept running
  });

  // RX LED blinks on real received packets; footer shows live telemetry
  window.guideOnSnapshot = snap => {
    if (!root.classList.contains("show")) return;
    if (G.adverts != null && snap.adverts > G.adverts) flashLed("g-led-rx");
    G.adverts = snap.adverts;
    document.getElementById("g-f-n").textContent = snap.devices.length;
    document.getElementById("g-f-p").textContent = snap.adverts;
    document.getElementById("g-f-t").textContent = fmtClock(snap.uptime);   // scanner uptime, same clock as the radar view
    tick();
  };

  // footer sparkline: packets heard per second, sampled once a second
  const rate = { last: null, hist: [] };
  const sparkBars = root.querySelectorAll("#g-spark i");
  setInterval(() => {
    if (!root.classList.contains("show") || G.adverts == null) return;
    const per = rate.last == null ? 0 : Math.max(0, G.adverts - rate.last);
    rate.last = G.adverts;
    rate.hist.push(per); if (rate.hist.length > SPARK) rate.hist.shift();
    const max = Math.max(8, ...rate.hist);
    sparkBars.forEach((el, i) => {
      const v = rate.hist[i - (SPARK - rate.hist.length)];
      el.style.height = v == null ? "" : `${Math.max(8, Math.round(v / max * 100))}%`;
      el.classList.toggle("on", v != null);
    });
    document.getElementById("g-f-r").innerHTML = `${per}<small>/s</small>`;
  }, 1000);
  setInterval(() => { if (root.classList.contains("show")) tick(); }, 500);

  // Developer hook (see README, "Hacking on it"): __guide.go("hunt") jumps to any
  // screen from the browser console; __guide.state is the flow's live state.
  window.__guide = { go, state: G };

  setShown(true);
  powerOn();
  go("start", false);   // first paint: leave focus where the browser put it
})();
