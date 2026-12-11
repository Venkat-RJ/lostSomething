<p align="center">
  <img src="docs/banner.webp" alt="lostSomething. Lost something? Locate any Bluetooth-enabled device with your Mac." width="100%">
</p>

<h1 align="center">lostSomething</h1>

<p align="center"><b>Locate any Bluetooth-enabled device with your Mac.</b></p>

<p align="center">
  <img alt="Licence: MIT" src="https://img.shields.io/badge/licence-MIT-ff9d1c?style=flat-square&labelColor=1a1710">
  <img alt="Python 3.9 or newer" src="https://img.shields.io/badge/python-3.9%2B-ff9d1c?style=flat-square&labelColor=1a1710">
  <img alt="Built on macOS" src="https://img.shields.io/badge/built%20on-macOS-ff9d1c?style=flat-square&labelColor=1a1710">
  <img alt="Runs locally, no account" src="https://img.shields.io/badge/runs-locally%2C%20no%20account-9be36b?style=flat-square&labelColor=1a1710">
</p>

<p align="center">
  <a href="https://venkat-rj.github.io/lostSomething/"><b>Website</b></a> ·
  <a href="https://x.com/venkatGoku/status/2131442191000342891">Launch thread</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-it-finds-things">How it works</a> ·
  <a href="#more-tools">Tools</a> ·
  <a href="#what-it-can-and-cannot-do">Limits</a> ·
  <a href="#privacy-and-security">Privacy</a> ·
  <a href="#development">Development</a>
</p>

<p align="center">
  <a href="https://venkat-rj.github.io/lostSomething/#film"><img src="docs/preview.webp" alt="The hunt: the range ring closes in, the meter goes from cold to hot, and the lost band is found" width="820"></a>
  <br>
  <sub>▶ <a href="https://venkat-rj.github.io/lostSomething/#film">Watch the one-minute film</a> (with sound)</sub>
</p>

Earbuds behind the sofa, a fitness band in a coat pocket, a tracker tag in the
wrong bag: if it still has battery and speaks Bluetooth, your Mac can hear it,
and lostSomething walks you to it.

- **Free and open source** (MIT).
- **Private.** It runs on your own computer. No account, nothing uploaded.
- **One command.** No build step, two dependencies.

## Quick start

You need Python 3.9 or newer and a computer with Bluetooth.

```sh
uv run radar.py
```

[uv](https://docs.astral.sh/uv/) installs the two dependencies for you. With
plain pip instead:

```sh
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
python radar.py
```

Your browser opens at `http://127.0.0.1:8765`. Press Ctrl+C in the terminal to stop.

- **macOS asks for permission the first time.** Allow Bluetooth for your terminal
  app in System Settings > Privacy & Security > Bluetooth, then run it again.
- **No Bluetooth, or just curious?** `uv run radar.py --demo` shows made-up
  devices, including a "lost" band that starts calling out after about a minute,
  so you can try every screen.

## How it finds things

The guided hunt takes you through it one screen at a time.

1. **Say what you lost**: phone, watch or band, earbuds, tracker tag, or something else.
2. **Let it listen for 20 seconds** to learn what is normally around you.
3. **Wake the lost device up.** Turn Bluetooth off on your phone. A device that
   has lost its phone starts calling out, and that is the signal to follow.
4. **Pick the newcomer.** Anything that appeared after step 2 is listed. Choose yours.
5. **Walk.** A hot/cold meter, a range ring and a beep that speeds up take you there.

<table>
  <tr>
    <td width="50%"><img src="docs/guide-start.webp" alt="The start screen: Lost something? with a live scope of nearby devices"></td>
    <td width="50%"><img src="docs/guide-match.webp" alt="Listening for a newcomer: the lost band shows up as a new contact"></td>
  </tr>
  <tr>
    <td align="center"><sub>Start: every dot is a device your Mac can hear</sub></td>
    <td align="center"><sub>Step 4: the lost band shows up as a newcomer</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/hunt.webp" alt="The hunt: range ring, signal meter and hot/cold trend"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><sub>Step 5: the hunt. Range ring, signal meter, and a hot/cold trend as you walk</sub></td>
  </tr>
</table>

**Looking for a phone or tablet?** It is quicker. A phone broadcasts all the
time, so steps 2 and 3 are skipped and you pick it from the phones in range. It
normally shows its name to a computer it has met before; unnamed phones cannot be
told apart by Bluetooth alone.

**Own a second one of the same model?** Put that "twin" on the keyboard when
asked. It tells lostSomething exactly what to listen for, and lets you calibrate
distance for that model.

## More tools

| Tool | What it does |
|---|---|
| **Which way?** | Hold the open laptop against your chest and turn on the spot in eight steps. Your body blocks Bluetooth from behind, so the signal peaks when you face the device. |
| **House map** | Draw your rooms, then click where you are standing in four to six spots. It shades the most likely place. |
| **Calibrate** | With a twin: measure it at 1 m and at 3 m, and distances for that model become real metres instead of a rough guess. |
| **Radar** | Every device in range at once, with a symbol per type (phone, audio, wearable, tracker, beacon, keyboard, TV). It also flags a tracker tag that has stayed near you for more than ten minutes. |

<table>
  <tr>
    <td width="50%"><img src="docs/house-map.webp" alt="House map: floor plan, numbered readings and the most likely spot"></td>
    <td width="50%"><img src="docs/radar.webp" alt="Radar: all contacts, with a tracker flagged as possibly following"></td>
  </tr>
  <tr>
    <td align="center"><sub>House map: the glow is the most likely place</sub></td>
    <td align="center"><sub>Radar: everything in range, with a possible follower flagged</sub></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/calibrate.webp" alt="Calibrate with your twin: measure it at one metre" width="70%"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><sub>Calibrate: a twin at 1 m and 3 m turns signal strength into real metres</sub></td>
  </tr>
</table>

The screenshots use `--demo`, so every device in them is made up.

## What it can and cannot do

- **Distance is an estimate.** It comes from signal strength, which walls, bodies
  and furniture change a lot. Treat "3 m" as "somewhere between 2 and 5 m".
- **One antenna cannot tell direction.** The angle of a dot on the radar means
  nothing. Use "Which way?" or simply walk and watch the meter.
- **A device must be broadcasting.** Many stay silent while connected to their
  phone, which is why step 3 matters. A flat battery or a device that is switched
  off cannot be found.
- **Devices change their Bluetooth address every few minutes** for privacy.
  lostSomething follows the change when it safely can, and tells you when it cannot.
- **Bluetooth Low Energy only.** Older "classic" Bluetooth devices do not show up.
- **Apple devices:** try the Find My app first. It can make them play a sound.
- **The "following you?" flag is a hint, not a safety system.** If you believe
  someone is tracking you, use the tools from Apple, Google or your phone maker,
  and contact local authorities.

## Privacy and security

- **Local only.** The server listens on `127.0.0.1`, so it is reachable from this
  computer and nowhere else. The page loads no fonts, scripts or images from the
  internet.
- **Other websites cannot read your scan.** Requests are refused unless they come
  from the page itself (`Host` and `Origin` checks, see `request_blocked` in
  `radar.py`). This matters because browsers do not otherwise stop a web page
  from opening a WebSocket to a local port.
- **Nothing is written to disk by the server.** Calibration, the floor plan and
  the "known devices" list are kept in your browser's local storage.
- **Sharing is opt-in and loud.** `--host 0.0.0.0` shares the page with your
  network. There is no password, the terminal prints a warning, and the badge in
  the corner changes from "Local only" to "Shared on your network". Only do this
  on a network you trust.

## Options

| Option | Default | Meaning |
|---|---|---|
| `--demo` | off | Made-up devices instead of a real scan. No Bluetooth needed. |
| `--terminal` | off | A text table in the terminal instead of the web page. |
| `--port` | `8765` | Port for the web page. |
| `--host` | `127.0.0.1` | Address to listen on. Leave it alone to stay private. |
| `--no-browser` | off | Do not open the browser automatically. |
| `--ref-rssi` | `-59` | Signal strength (dBm) assumed at 1 m for uncalibrated devices. |
| `--path-loss` | `2.5` | How fast signal fades: 2 in open air, up to 4 in a cluttered home. |
| `--stale` | `30` | Seconds of silence before a device leaves the list. |

## Where it has been tested

Built and used on macOS with Chrome; a real lost fitness band was found with it.
The scanner uses [bleak](https://github.com/hbldh/bleak), which also supports
Linux (BlueZ) and Windows 10+, and the page uses only standard web features, but
**Linux, Windows, Safari and Firefox have not been tested yet**. Reports are
welcome.

The house map needs a pointer (mouse, trackpad or touch) to mark where you are
standing. Everything else works from the keyboard.

## Development

There is no build step. Edit a file and reload the page.

```
radar.py            scanner + web server (one file, inline dependency list)
static/index.html   radar view, find mode, shared helpers
static/guide.js     the guided hunt
static/sweep.js     "Which way?" direction sweep
static/map.js       house map
static/calib.js     distance calibration with a twin
static/illos.js     step illustrations (animated line art)
static/icons.js     icons, and the product name (APP)
static/dotmatrix.js the dot-matrix display font
static/guide.css    design tokens and the shared "instrument" look
tests/test_radar.py server tests, including a live web-server test
docs/index.html     the website (GitHub Pages serves docs/; one file, nothing loaded from elsewhere)
docs/banner.html    source of the banner above (regenerate command inside)
film/               source of the film (see film/README.md)
```

- **Tests:** `uv run tests/test_radar.py` (no Bluetooth needed).
- **Work on the UI without a radio:** `uv run radar.py --demo`.
- **Jump to any guide screen** from the browser console: `__guide.go("hunt")`.
  The steps are `start`, `what`, `twin`, `touch`, `learn`, `wake`, `watch`,
  `hunt`, `found`. `__guide.state` is the flow's live state.
- **Design rules** are written at the top of `static/guide.css`: neutral text,
  amber for the instrument's own voice, cyan for signal, red for alerts, green
  for "all good"; a sans face for sentences and a mono face for readings.
- **The name** lives in two places: `APP` in `static/icons.js` and `APP_NAME` in
  `radar.py`.
- **Device names come from other people's radios.** Anything put into HTML goes
  through `esc()`, and the server strips control characters and caps lengths.

Fixes and ideas are welcome as pull requests. Reports from Linux, Windows,
Safari and Firefox are especially useful. If lostSomething found your thing, a
star helps other people find it.

## Please use it kindly

This is for finding your own things. Do not use it to follow or locate people.

## Credits

- [bleak](https://github.com/hbldh/bleak) does the Bluetooth scanning.
- [aiohttp](https://github.com/aio-libs/aiohttp) serves the page and the live feed.
- The "Which way?" sweep is the body-shielding technique amateur-radio fox
  hunters use to find a transmitter without a directional antenna.
- The icons, illustrations and dot-matrix font were drawn for this project.
- The film uses stock footage from Pexels and music from Mixkit; sources are
  listed in `film/assets/stock/CREDITS.md` and `film/assets/bgm/CREDITS.md`.

## Licence

[MIT](LICENSE). You may use, copy, change and share lostSomething, including in
your own projects and products; keep the copyright notice and the licence text
with any copy. If you publish a changed version, please say what you changed.
Provided as is, with no warranty.
