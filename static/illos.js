// Step illustrations: line art in the instrument's own style (stroke =
// currentColor, the parts that matter in ember via class="hot"). Each one shows
// the physical thing a step asks for, because "put it 1 m away, at the same
// height, and step back" is far quicker to see than to read.
// Motion is CSS only (guide.css, "step illustrations") and stops under
// prefers-reduced-motion; every drawing still reads correctly as a still.
const ILLOS = (() => {
  const svg = (w, h, body) => `<svg class="illo" viewBox="0 0 ${w} ${h}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const lbl = (x, y, t, cls = "") => `<text class="lbl ${cls}" x="${x}" y="${y}" text-anchor="middle">${t}</text>`;
  // radio waves leaving a device towards the left, one after another
  const wavesLeft = (x, y) => [12, 22, 32].map((r, i) =>
    `<path class="wv" style="animation-delay:${i * 0.28}s" d="M${x - r} ${y - r * 0.75}a${r} ${r} 0 0 0 0 ${r * 1.5}"/>`).join("");
  const laptopOnTable = `<path d="M22 104h76M30 104v32M90 104v32"/><rect x="40" y="62" width="44" height="32" rx="3"/><path d="M32 100h60l-5-6H37z"/>`;
  const bandOnStool = x => `<path d="M${x - 20} 104h40M${x - 14} 104v32M${x + 14} 104v32"/>
    <g class="hot"><rect x="${x - 8}" y="84" width="16" height="20" rx="5"/><path d="M${x - 5} 84l1-5h8l1 5"/>${wavesLeft(x - 12, 94)}</g>`;
  const span = (x1, x2, text) => `<g class="hot"><path d="M${x1} 40H${x2}M${x1} 34v12M${x2} 34v12M${x1 + 7} 36l-7 4 7 4M${x2 - 7} 36l7 4-7 4"/></g>
    <path class="dim" stroke-dasharray="2 5" d="M${x1} 48v10M${x2} 48v28"/>${lbl((x1 + x2) / 2, 28, text)}`;

  return {
    // ---- guided flow -------------------------------------------------------
    phoneOff: svg(190, 150, `
      <rect x="64" y="10" width="62" height="128" rx="12"/><path d="M88 128h14"/>
      <path class="hot" d="M85 52l22 20-11 10V40l11 10-22 20"/>
      <path class="hot" stroke-width="3" d="M74 96l42-62"/>
      <path d="M34 60a26 26 0 0 0 0 30M22 50a40 40 0 0 0 0 50" opacity=".35"/>
      <path d="M156 60a26 26 0 0 1 0 30M168 50a40 40 0 0 1 0 50" opacity=".35"/>`),
    onKeyboard: svg(190, 150, `
      <rect x="40" y="18" width="110" height="72" rx="6"/><path d="M26 104h138l-12 18H38z"/><path d="M52 98h86"/>
      <g class="hot"><rect x="83" y="99" width="24" height="12" rx="5"/>
      <path class="wv" d="M95 80a10 10 0 0 0-10 10M95 80a10 10 0 0 1 10 10"/>
      <path class="wv" style="animation-delay:.3s" d="M95 70a20 20 0 0 0-20 20M95 70a20 20 0 0 1 20 20"/></g>`),
    listen: svg(190, 150, `
      <rect x="52" y="34" width="86" height="56" rx="5"/><rect x="59" y="41" width="72" height="42" rx="2" opacity=".35"/>
      <path d="M40 98h110l-8 12H48z"/>
      <g class="hot"><path class="wv" d="M38 52a20 20 0 0 0 0 26M152 52a20 20 0 0 1 0 26"/>
      <path class="wv" style="animation-delay:.3s" d="M27 44a34 34 0 0 0 0 42M163 44a34 34 0 0 1 0 42"/></g>`),

    // ---- calibrate ---------------------------------------------------------
    // Step 1: the twin 1 m from the laptop, same height, nothing between, you out of the way.
    calib1: svg(340, 150, `
      <path class="dim" d="M8 136h324"/>
      ${laptopOnTable}${bandOnStool(224)}${span(62, 224, "1 m")}
      <g class="dim"><circle cx="304" cy="72" r="7"/><path d="M304 79v28M294 90l10 4 10-4M304 107l-8 29M304 107l8 29"/></g>
      ${lbl(304, 56, "you", "soft")}`),
    // Step 2: the same again from about 3 m, four ordinary steps.
    calib3: svg(340, 150, `
      <path class="dim" d="M8 136h324"/>
      ${laptopOnTable}${bandOnStool(300)}${span(62, 300, "3 m · about 4 steps")}
      ${[122, 158, 194, 230].map((x, i) => `<ellipse class="ft" style="animation-delay:${i * 0.45}s" cx="${x}" cy="${i % 2 ? 131 : 124}" rx="7" ry="3.2"/>`).join("")}`),
    // Done: signal strength now reads as metres, so the hidden one has a distance.
    calibDone: svg(340, 150, `
      <rect x="40" y="62" width="40" height="28" rx="3"/><path d="M33 98h54l-5-6H38z"/>
      <path class="dim" d="M82.5 23.6A60 60 0 0 1 82.5 136.4M174.6 15A130 130 0 0 1 174.6 145"/>
      <path class="hot" stroke-dasharray="3 6" d="M272.4 15.7A220 220 0 0 1 272.4 144.3"/>
      ${lbl(140, 84, "1 m", "soft")}${lbl(210, 84, "3 m", "soft")}
      <g class="hot"><circle class="pulse" cx="282" cy="80" r="6" fill="currentColor" stroke="none"/><circle class="wv" cx="282" cy="80" r="13"/></g>
      ${lbl(236, 50, "hidden one")}`),

    // ---- which way? --------------------------------------------------------
    // Seen from above: you turn on the spot with the laptop on your chest. Your body
    // shadows what is behind you, so the reading peaks when you face the device.
    sweep: svg(340, 150, `
      <g class="hot"><circle cx="110" cy="8" r="4.5" fill="currentColor" stroke="none"/>
        ${[[10, 7], [18, 12], [26, 17]].map(([hw, dy], i) => `<path class="wv" style="animation-delay:${i * 0.28}s" d="M${110 - hw} ${8 + dy}a${hw * 1.25} ${hw * 1.25} 0 0 0 ${2 * hw} 0"/>`).join("")}</g>
      ${lbl(150, 12, "device", "soft")}
      <g class="dim">${Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4, s = Math.sin(a), c = -Math.cos(a);
        return `<path d="M${(110 + 44 * s).toFixed(1)} ${(82 + 44 * c).toFixed(1)}L${(110 + 49 * s).toFixed(1)} ${(82 + 49 * c).toFixed(1)}"/>`; }).join("")}</g>
      <g transform="translate(110 82)"><g class="turn">
        <path class="shade" d="M0 4L-22 38A44 44 0 0 0 22 38Z" fill="currentColor" stroke="none"/>
        <ellipse rx="18" ry="8.5"/><circle r="7" fill="#0b0a08"/>
        <g class="hot"><rect class="lap" x="-13" y="-22" width="26" height="7" rx="1.5" fill="currentColor"/><path d="M-4 -28l4 -5 4 5"/></g>
      </g></g>
      ${lbl(110, 148, "turn right, 45° at a time", "soft")}
      <rect class="dim" x="232" y="34" width="22" height="92" rx="3"/>
      <rect class="mtr hot" x="235" y="37" width="16" height="86" rx="1.5" fill="currentColor" stroke="none"/>
      ${lbl(243, 142, "signal", "soft")}
      <text class="lbl" x="266" y="72" text-anchor="start">strongest</text>
      <text class="lbl" x="266" y="88" text-anchor="start">when you</text>
      <text class="lbl" x="266" y="104" text-anchor="start">face it</text>`),
  };
})();
