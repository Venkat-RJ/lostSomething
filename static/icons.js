// Shared 24px line icons (stroke = currentColor), used by every view instead of
// emoji, so the UI looks the same on every OS and inherits text colour.
const ICONS = (() => {
  const svg = d => `<svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  return {
    // the mark: scope ring, sweep arm and one contact
    logo: svg(`<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5" opacity=".5"/><path d="M12 3v2.2M21 12h-2.2M12 21v-2.2M3 12h2.2" opacity=".7"/><path d="M12 12l5.8-5.8"/><circle cx="15.6" cy="14.8" r="1.5" fill="currentColor" stroke="none"/>`),
    band: svg(`<rect x="7.5" y="7" width="9" height="10" rx="3"/><path d="M9 7l.6-4h4.8L15 7M9 17l.6 4h4.8l.6-4"/><path d="M12 10.5v2l1.3 1"/>`),
    buds: svg(`<path d="M7 4.5a3 3 0 0 0-3 3v1a3 3 0 0 0 3 3h1.5v-7z"/><path d="M8.5 11.5v8"/><path d="M17 4.5a3 3 0 0 1 3 3v1a3 3 0 0 1-3 3h-1.5v-7z"/><path d="M15.5 11.5v8"/>`),
    tag: svg(`<circle cx="12" cy="14" r="7"/><circle cx="12" cy="14" r="2"/><path d="M12 7V4.5"/><circle cx="12" cy="3.2" r="1.3"/>`),
    other: svg(`<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.4"/><circle cx="12" cy="16.6" r=".6" fill="currentColor"/>`),
    phone: svg(`<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>`),
    tv: svg(`<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 20h8"/>`),
    key: svg(`<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 11h.01M11 11h.01M15 11h.01M8 14h8"/>`),
    yes: svg(`<path d="M5 12.5l4.5 4.5L19 7.5"/>`),
    no: svg(`<path d="M7 7l10 10M17 7L7 17"/>`),
    back: svg(`<path d="M15 6l-6 6 6 6"/>`),
    compass: svg(`<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>`),
    map: svg(`<path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>`),
    ruler: svg(`<rect x="2.5" y="8" width="19" height="8" rx="1.5"/><path d="M6.5 8v3M10.5 8v4M14.5 8v3M18.5 8v4"/>`),
    sound: svg(`<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>`),
    mute: svg(`<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/><path d="M16 10l4.5 4.5M20.5 10L16 14.5"/>`),
    target: svg(`<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>`),
    pin: svg(`<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>`),
    pencil: svg(`<path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5z"/><path d="M13.5 7l3 3"/>`),
    hand: svg(`<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5M14 10.5V5.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.6-2.2L3.6 15.4a1.5 1.5 0 0 1 2.3-1.9L8 15.5"/>`),
    lock: svg(`<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/><path d="M12 14.5v2"/>`),
    alert: svg(`<path d="M12 4l9 15.5H3z"/><path d="M12 10v4M12 17h.01"/>`),
    mic: svg(`<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>`),
    person: svg(`<circle cx="12" cy="5.5" r="2.6"/><path d="M12 8.5v7M7.5 11.5l4.5 1.5 4.5-1.5M12 15.5l-3.5 6M12 15.5l3.5 6"/>`),
    radar: svg(`<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5" opacity=".6"/><path d="M12 12l6-6"/>`),
    up: svg(`<path d="M12 19V5M6 11l6-6 6 6"/>`),
    down: svg(`<path d="M12 5v14M6 13l6 6 6-6"/>`),
  };
})();
const ic = name => ICONS[name] || "";

// The product's name, in one place. The wordmark is two-tone (second part in
// amber); the plate is the "model number" on the bezel. Change it here and every
// screen follows (the server prints its own copy: APP_NAME in radar.py).
const APP = { name: "lostSomething", mark: `lost<b>Something</b>`, plate: "LS-1" };
