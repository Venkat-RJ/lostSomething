#!/usr/bin/env python3
# /// script
# requires-python = ">=3.9"
# dependencies = ["bleak>=0.22", "aiohttp>=3.9"]
# ///
# SPDX-License-Identifier: MIT
"""
lostSomething: scans every Bluetooth LE device advertising around you and
shows them in your browser (a guided "I lost something" flow and a live radar),
or as a table in the terminal.

Run:
    uv run radar.py              # web UI at http://127.0.0.1:8765
    uv run radar.py --demo       # made-up devices, no Bluetooth needed
    uv run radar.py --terminal   # plain terminal table

Distance is *estimated* from signal strength (RSSI). Bearing on the radar is
NOT real direction: a single Bluetooth radio can't measure angle, so each
device gets a stable pseudo-random angle derived from its ID.

Nothing leaves this computer. The server listens on 127.0.0.1 and refuses
requests that come from any other website (see request_blocked).
"""
import argparse
import asyncio
import errno
import hashlib
import json
import logging
import math
import random
import re
import sys
import time
import webbrowser
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from types import SimpleNamespace
from typing import Dict, List, Optional, Set

from aiohttp import web
from bleak import BleakScanner

# --------------------------------------------------------------------------- #
# Lookup tables (Bluetooth SIG assigned numbers — a small, common subset)
# --------------------------------------------------------------------------- #
COMPANY_IDS = {
    0x0002: "Intel", 0x0006: "Microsoft", 0x000A: "Qualcomm (CSR)",
    0x000D: "Texas Instruments", 0x000F: "Broadcom", 0x0030: "STMicro",
    0x0046: "MediaTek", 0x004C: "Apple", 0x0059: "Nordic Semi",
    0x0067: "GN (Jabra)", 0x0075: "Samsung", 0x0087: "Garmin",
    0x009E: "Bose", 0x00C4: "LG", 0x00E0: "Google", 0x012D: "Sony",
    0x0157: "Huami (Amazfit)", 0x0171: "Amazon", 0x01DA: "Logitech",
    0x02E5: "Espressif", 0x038F: "Xiaomi", 0x0499: "Ruuvi",
}

SERVICE_NAMES = {
    0x1800: "Generic Access", 0x180A: "Device Info", 0x180D: "Heart Rate",
    0x180F: "Battery", 0x1809: "Thermometer", 0x1810: "Blood Pressure",
    0x1812: "HID (keyboard/mouse)", 0x1814: "Running Speed",
    0x1816: "Cycling Speed", 0x1818: "Cycling Power",
    0x181A: "Environmental Sensing", 0x1826: "Fitness Machine",
    0xFD5A: "Samsung (SmartTag)", 0xFD6F: "Exposure Notification",
    0xFE03: "Amazon", 0xFE2C: "Google Fast Pair", 0xFE95: "Xiaomi",
    0xFE9F: "Google", 0xFEAA: "Eddystone beacon", 0xFEEC: "Tile",
    0xFEED: "Tile", 0xFEF3: "Google",
    0xFD62: "Fitbit",
}

# Fitbit's proprietary GATT service, advertised by most Fitbit trackers.
FITBIT_UUID = "adabfb00-6e7d-4601-bda2-bffaa68956ba"
GOOGLE_SERVICES = {0xFE2C, 0xFE9F, 0xFEF3}

# Device names are matched as whole words ("tv" must not match "Fitvibe",
# "charge" must not match "Charger").
def _words(*words: str):
    return re.compile(r"\b(?:" + "|".join(re.escape(w) for w in words) + r")\b")

FITBIT_RE = re.compile(r"\bfitbit\b|^(?:charge|inspire|luxe|versa|sense|ace)\b")
AUDIO_RE = _words("airpods", "buds", "beats", "headphone", "headphones", "earbud",
                  "earbuds", "jbl", "bose", "sony wh", "speaker", "soundbar")
INPUT_RE = _words("keyboard", "mouse", "trackpad", "mx")
WEARABLE_RE = _words("watch", "band", "fitbit", "garmin", "whoop", "amazfit", "bip")
TV_RE = _words("tv", "bravia", "roku", "fire tv", "chromecast")
PHONE_RE = _words("iphone", "ipad", "macbook", "imac", "galaxy", "pixel", "oneplus", "redmi")

# A hostile or broken device must not be able to grow memory without limit.
MAX_DEVICES = 500      # contacts tracked at once
MAX_FIELDS = 16        # services / service-data / manufacturer entries kept per device
MAX_NAME = 64
_CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f]")


def clean_name(name: Optional[str]) -> Optional[str]:
    """Names come from strangers' radios: drop control characters (terminal
    escape codes) and cap the length."""
    if not name:
        return None
    return _CONTROL.sub("", str(name))[:MAX_NAME].strip() or None

# Apple "Continuity" message types inside manufacturer data 0x004C.
APPLE_TYPES = {
    0x02: "iBeacon", 0x05: "AirDrop", 0x06: "HomeKit", 0x07: "AirPods/Beats",
    0x08: "Hey Siri", 0x09: "AirPlay target", 0x0A: "AirPlay source",
    0x0B: "Watch (Magic Switch)", 0x0C: "Handoff", 0x0D: "Hotspot target",
    0x0E: "Hotspot source", 0x0F: "Nearby Action", 0x10: "Nearby Info",
    0x12: "Find My",
}

BASE_UUID_SUFFIX = "-0000-1000-8000-00805f9b34fb"


def short_uuid(uuid: str) -> Optional[int]:
    """Return the 16-bit form of a SIG-base UUID, else None."""
    u = uuid.lower()
    if u.endswith(BASE_UUID_SUFFIX) and u.startswith("0000"):
        return int(u[4:8], 16)
    return None


def parse_apple(payload: bytes) -> List[int]:
    """Apple packs several type-length-value messages in one advert."""
    types, i = [], 0
    while i + 1 < len(payload):
        t, ln = payload[i], payload[i + 1]
        types.append(t)
        i += 2 + ln
    return types


# --------------------------------------------------------------------------- #
# Device tracking
# --------------------------------------------------------------------------- #
@dataclass
class Device:
    id: str
    first_seen: float
    last_seen: float = 0.0
    name: Optional[str] = None
    rssi: int = -100
    rssi_ema: float = -100.0
    tx_power: Optional[int] = None
    count: int = 0
    # Raw (time, rssi) history, one entry per radio packet. Every reader filters
    # by time (at most the last 12 s), so the length only has to cover that:
    # macOS delivers ~0.5-1 packet/s per device, Linux/Windows can deliver 20+.
    samples: deque = field(default_factory=lambda: deque(maxlen=300))
    mfg: Dict[int, bytes] = field(default_factory=dict)
    services: List[str] = field(default_factory=list)
    service_data: Dict[str, bytes] = field(default_factory=dict)


class Tracker:
    def __init__(self, ref_rssi: float, path_loss: float, stale_after: float):
        self.ref_rssi = ref_rssi        # expected RSSI at 1 metre
        self.path_loss = path_loss      # 2 = free space, 2.5–4 = indoors
        self.stale_after = stale_after
        self.devices: Dict[str, Device] = {}
        self.adverts = 0
        self.started = time.time()
        self.local_only = True          # False when --host exposes the UI to the network
        self.demo = False
        self._pruned_at = 0.0

    def prune(self, now: float) -> None:
        """Forget devices that went quiet long ago (keeps the radar readable and
        memory flat; addresses rotate every ~15 min, so old IDs never come back)."""
        self._pruned_at = now
        for k in [k for k, d in self.devices.items()
                  if now - d.last_seen > self.stale_after * 4]:
            del self.devices[k]

    # Called by bleak for every advertisement packet received.
    def on_advert(self, device, adv) -> None:
        now = time.time()
        self.adverts += 1
        if now - self._pruned_at > 10:      # also runs when no browser is connected
            self.prune(now)
        d = self.devices.get(device.address)
        if d is None:
            if len(self.devices) >= MAX_DEVICES:
                return
            d = self.devices[device.address] = Device(
                id=device.address, first_seen=now, rssi_ema=float(adv.rssi))
        d.last_seen = now
        d.count += 1
        d.rssi = adv.rssi
        # macOS reports an advert AND its scan response as two callbacks at the
        # same instant with the same RSSI (seen in testing: identical timestamps).
        # Count them as ONE radio packet, or every statistic is double-counted.
        if not d.samples or now - d.samples[-1][0] > 0.05:
            d.samples.append((now, adv.rssi))
            d.rssi_ema = 0.75 * d.rssi_ema + 0.25 * adv.rssi   # fallback only
        d.name = clean_name(adv.local_name or device.name) or d.name
        if adv.tx_power is not None:
            d.tx_power = adv.tx_power
        for k, v in (adv.manufacturer_data or {}).items():
            if k in d.mfg or len(d.mfg) < MAX_FIELDS:
                d.mfg[k] = bytes(v)
        for s in adv.service_uuids or []:
            if s not in d.services and len(d.services) < MAX_FIELDS:
                d.services.append(s)
        for k, v in (adv.service_data or {}).items():
            if k in d.service_data or len(d.service_data) < MAX_FIELDS:
                d.service_data[k] = bytes(v)

    @staticmethod
    def robust_rssi(d: Device, now: float) -> float:
        """Upper-quartile RSSI over an adaptive window.

        Multipath fading (reflections cancelling, nulls ~6 cm apart at 2.4 GHz)
        only ever makes the signal *drop* (a stationary iPhone read mean -69 dBm
        but dipped to -83). The 75th percentile ignores those dips, where a mean
        gets dragged down. Window: at least 4 s and 5 packets, at most 12 s, so
        slow advertisers still get enough samples.
        """
        picked = []
        for t, r in reversed(d.samples):
            age = now - t
            if age > 12 or (age > 4 and len(picked) >= 5):
                break
            picked.append(r)
        if not picked:
            return d.rssi_ema
        picked.sort()
        return float(picked[round(0.75 * (len(picked) - 1))])

    @staticmethod
    def packet_rate(d: Device, now: float) -> float:
        span = min(10.0, max(1.0, now - d.first_seen))
        return sum(1 for t, _ in d.samples if now - t <= span) / span

    @staticmethod
    def fingerprint(d: Device) -> str:
        """Stable identity across Bluetooth address rotation (privacy feature:
        many devices change address every ~15 min and macOS then reports a new
        ID). Uses only fields that don't rotate."""
        mfg = ",".join(f"{k:04X}/{len(v)}" for k, v in sorted(d.mfg.items()))
        # "|" separates the fields, so it must not appear inside the name
        return "|".join([(d.name or "").replace("|", "/"), mfg, ",".join(sorted(s.lower() for s in d.services)),
                         ",".join(sorted(d.service_data))])

    @staticmethod
    def model_signature(d: Device) -> str:
        """What every unit of the same MODEL shares: the services it advertises
        and its manufacturer IDs, but not its name or address. Two Fitbit Airs
        produce identical signatures, so a twin in your hand identifies the lost one."""
        return "|".join([",".join(sorted(s.lower() for s in d.services)),
                         ",".join(f"{k:04X}" for k in sorted(d.mfg))])

    def distance(self, rssi: float) -> float:
        # Log-distance path-loss model. We deliberately ignore the advertised
        # TX-power field: vendors fill it inconsistently (tested: an iPhone at
        # -49 dBm came out as 6.7 m), so one calibrated reference is steadier.
        dist = 10 ** ((self.ref_rssi - rssi) / (10 * self.path_loss))
        return round(min(dist, 99.0), 2)

    @staticmethod
    def classify(d: Device, vendor: Optional[str], apple: List[int],
                 svc16: List[int]):
        name = (d.name or "").lower()
        # Tracker signals come first and never depend on the name: a tag that
        # calls itself "Fitbit" must still raise the "following you" alert.
        if 0x12 in apple:
            return "tracker", "Find My beacon (AirTag…)"
        if 0xFEED in svc16 or 0xFEEC in svc16:
            return "tracker", "Tile tracker"
        if 0xFD5A in svc16:
            return "tracker", "Samsung SmartTag / Galaxy"
        if (FITBIT_UUID in (u.lower() for u in d.services) or 0xFD62 in svc16
                or FITBIT_RE.search(name)):
            return "wearable", "Fitbit"
        if 0x07 in apple or AUDIO_RE.search(name):
            return "audio", "Headphones / speaker"
        if 0xFE2C in svc16:
            return "audio", "Fast Pair accessory"
        if 0x02 in apple or 0xFEAA in svc16:
            return "beacon", "Beacon"
        if 0x1812 in svc16 or INPUT_RE.search(name):
            return "input", "Keyboard / mouse"
        if (0x180D in svc16 or vendor in ("Garmin", "Huami (Amazfit)")
                or WEARABLE_RE.search(name)):
            return "wearable", "Watch / fitness"
        if 0x0B in apple:
            return "wearable", "Apple Watch"
        if TV_RE.search(name) or 0x09 in apple:
            return "tv", "TV / media"
        if PHONE_RE.search(name):
            return "phone", "Phone / computer"
        if 0x10 in apple or 0x0C in apple or 0x0F in apple:
            return "phone", "iPhone / iPad / Mac"
        if 0xFD6F in svc16:
            return "phone", "Phone"
        if vendor == "Google" or GOOGLE_SERVICES & set(svc16):
            return "other", "Google device (Fitbit? Android?)"
        if vendor == "Microsoft":
            return "phone", "Windows device"
        if vendor == "Samsung":
            return "phone", "Samsung device"
        if vendor == "Apple":
            return "phone", "Apple device"
        return "other", "Unknown"

    def snapshot(self) -> dict:
        now = time.time()
        self.prune(now)

        out = []
        for d in self.devices.values():
            age = now - d.last_seen
            if age > self.stale_after:
                continue
            vendor = next((COMPANY_IDS.get(c, f"0x{c:04X}") for c in d.mfg), None)
            apple = parse_apple(d.mfg[0x004C]) if 0x004C in d.mfg else []
            svc16 = [s for s in (short_uuid(u) for u in
                                 d.services + list(d.service_data)) if s]
            kind, label = self.classify(d, vendor, apple, svc16)
            # a stable angle per ID (a layout choice, not a security use of the hash)
            angle = int(hashlib.sha1(d.id.encode()).hexdigest()[:6], 16) % 360
            tracked_for = now - d.first_seen
            rssi_r = self.robust_rssi(d, now)
            out.append({
                "id": d.id,
                "name": d.name,
                "vendor": vendor,
                "kind": kind,
                "label": label,
                "rssi": d.rssi,
                "rssi_smooth": round(rssi_r, 1),
                "pps": round(self.packet_rate(d, now), 2),
                "fp": self.fingerprint(d),
                "sig": self.model_signature(d),
                # raw packets from the last 2 s; the browser de-duplicates by
                # timestamp so Find/Map/Sweep see every packet, not one per snapshot
                "recent": [[round(t, 3), r] for t, r in d.samples if now - t <= 2.0],
                "tx_power": d.tx_power,
                "distance": self.distance(rssi_r),
                "angle": angle,
                "age": round(age, 1),
                "tracked_for": round(tracked_for),
                "count": d.count,
                "apple": [APPLE_TYPES.get(t, f"type 0x{t:02X}") for t in apple],
                "services": sorted({SERVICE_NAMES.get(s, f"0x{s:04X}") for s in svc16}
                                   | {u for u in d.services if short_uuid(u) is None}),
                "mfg": {f"0x{k:04X}": v.hex() for k, v in d.mfg.items()},
                # A tracker that has stayed near you for 10+ minutes is worth
                # a look (unknown AirTag / Tile following you).
                "follows_you": kind == "tracker" and tracked_for > 600,
            })
        out.sort(key=lambda x: x["distance"])
        return {"time": now, "adverts": self.adverts, "devices": out,
                "uptime": round(now - self.started), "local": self.local_only,
                "demo": self.demo, "stale": self.stale_after}


# --------------------------------------------------------------------------- #
# Web UI
# --------------------------------------------------------------------------- #
STATIC = Path(__file__).parent / "static"
APP_NAME = "lostSomething"   # the browser side has its own copy: APP in static/icons.js

LOOPBACK = ("127.0.0.1", "localhost", "::1")


def allowed_hosts(host: str, port: int) -> Optional[Set[str]]:
    """Host headers we answer to. None = any (the user chose to expose the UI
    with --host, so we can't know which name or address they will type)."""
    if host not in LOOPBACK:
        return None
    names = {"127.0.0.1", "localhost", "[::1]"}
    return {f"{n}:{port}" for n in names} | (names if port == 80 else set())


def request_blocked(host_header: Optional[str], origin: Optional[str],
                    allowed: Optional[Set[str]]) -> Optional[str]:
    """Why a request must be refused, or None if it is fine.

    The scan lists every device near you, so only this page may read it:
    - Host must be this server. Stops DNS rebinding, where evil.example is
      pointed at 127.0.0.1 so the browser treats our pages as its own.
    - Origin, when the browser sends one, must be this server too. Browsers do
      not apply the same-origin policy to WebSockets, so without this any web
      page you visit could open ws://127.0.0.1:8765/ws and read the scan.
    """
    host_header = (host_header or "").lower()
    if not host_header:
        return "missing Host header"
    if allowed is not None and host_header not in allowed:
        return f"unexpected Host {host_header!r}"
    if origin is not None and origin.lower() != f"http://{host_header}":
        return f"cross-site request from {origin!r}"
    return None


def security_headers(host_header: str) -> Dict[str, str]:
    return {
        # the page may only talk to this server: even a bug can't send data elsewhere
        "Content-Security-Policy": (
            "default-src 'none'; script-src 'self' 'unsafe-inline'; "
            "style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            f"connect-src 'self' ws://{host_header}; "
            "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"),
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-cache",        # edits to static/ show up on reload
    }


async def run_web(tracker: Tracker, host: str, port: int, open_browser: bool):
    allowed = allowed_hosts(host, port)
    tracker.local_only = allowed is not None

    @web.middleware
    async def guard(request, handler):
        why = request_blocked(request.headers.get("Host"), request.headers.get("Origin"), allowed)
        if why:
            raise web.HTTPForbidden(text=f"{APP_NAME} refused this request: {why}\n")
        resp = await handler(request)
        if not resp.prepared:
            resp.headers.update(security_headers(request.headers["Host"]))
        return resp

    async def index(_):
        return web.FileResponse(STATIC / "index.html")

    async def ws_handler(request):
        ws = web.WebSocketResponse(heartbeat=20)
        await ws.prepare(request)

        async def push():
            try:
                while not ws.closed:
                    await ws.send_str(json.dumps(tracker.snapshot()))
                    await asyncio.sleep(0.5)
            except ConnectionError:
                pass
            except Exception:                    # a bug here must be visible, not a silent blank page
                logging.exception("snapshot failed")
                await ws.close()

        task = asyncio.ensure_future(push())
        try:
            async for _ in ws:                   # reads pings/close; the page sends nothing we use
                pass
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        return ws

    app = web.Application(middlewares=[guard])
    app.router.add_get("/", index)
    app.router.add_get("/ws", ws_handler)
    app.router.add_static("/static/", STATIC)
    runner = web.AppRunner(app)
    await runner.setup()
    try:
        try:
            await web.TCPSite(runner, host, port).start()
        except OSError as e:
            busy = e.errno in (errno.EADDRINUSE, 10048)   # 10048: the same thing on Windows
            raise SystemExit(
                (f"Port {port} is already in use.\n" if busy else f"Could not open {host}:{port}: {e.strerror or e}\n") +
                f"  Is {APP_NAME} already running? Open the page it printed, "
                f"or pick another port:  uv run radar.py --port {port + 1}")
        shown = f"[{host}]" if ":" in host else host
        url = f"http://{shown}:{port}"
        print(f"{APP_NAME} is running at {url}   (Ctrl+C to stop)")
        if tracker.demo:
            print("  Demo mode: these devices are made up. The \"lost\" band starts calling out after about a minute.")
        if not tracker.local_only:
            print(f"  WARNING: --host {host} lets other machines on your network open this page\n"
                  "  and see every Bluetooth device near you. There is no password.")
        if open_browser:
            webbrowser.open(f"http://localhost:{port}" if host in ("0.0.0.0", "::") else url)
        await asyncio.Event().wait()
    finally:
        await runner.cleanup()


async def run_terminal(tracker: Tracker):
    while True:
        await asyncio.sleep(1)
        snap = tracker.snapshot()
        print("\033[2J\033[H", end="")  # clear screen
        print(f"{APP_NAME}: {len(snap['devices'])} devices, "
              f"{snap['adverts']} adverts received   (Ctrl+C to stop)\n")
        print(f"{'DIST':>7}  {'RSSI':>5}  {'TYPE':<28} {'NAME':<24} VENDOR")
        print("-" * 90)
        for d in snap["devices"]:
            flag = "  << FOLLOWING YOU?" if d["follows_you"] else ""
            print(f"{d['distance']:>6.1f}m  {d['rssi']:>5}  {d['label'][:28]:<28} "
                  f"{(d['name'] or '-')[:24]:<24} {d['vendor'] or '-'}{flag}", flush=True)


# --------------------------------------------------------------------------- #
# Demo mode: made-up devices pushed through the same code path as real adverts.
# For trying the UI without Bluetooth, for screenshots that don't show your
# neighbours' device names, and for working on the UI on any machine.
# --------------------------------------------------------------------------- #
def _sig(n: int) -> str:
    return f"0000{n:04x}{BASE_UUID_SUFFIX}"

DEMO_LOST = "DEMO000B-0000-4000-8000-00000000000B"
DEMO_TAG = "DEMO0003-0000-4000-8000-000000000003"
# The "lost" band behaves like a real one that has lost its phone: silent at first
# (long enough to get through the guide's 20 s background listen), then calling
# out. Every few minutes it goes quiet and comes back under a new Bluetooth
# address, as real devices do, so both the "new device" list and the finder's
# address-change following have something to show.
DEMO_LOST_AFTER, DEMO_LOST_ON, DEMO_LOST_OFF = 75, 240, 30

# (address, name, manufacturer data, services, metres away, seconds between packets, appears after)
DEMO_DEVICES = [
    ("DEMO0001-0000-4000-8000-000000000001", "Sam's iPhone", {0x004C: bytes([0x10, 0x05, 1, 0x18, 0, 0, 0])}, [], 1.1, 0.8, 0),
    ("DEMO0002-0000-4000-8000-000000000002", "Sam's MacBook Pro", {0x004C: bytes([0x0C, 0x02, 0, 0])}, [], 0.5, 1.0, 0),
    (DEMO_TAG, None, {0x004C: bytes([0x12, 0x02, 0, 0])}, [], 2.4, 2.0, 0),
    ("DEMO0004-0000-4000-8000-000000000004", None, {}, [_sig(0xFEED)], 7.0, 2.5, 0),
    ("DEMO0005-0000-4000-8000-000000000005", "Trail Buds", {0x0075: b"\x01\x02"}, [], 3.2, 1.2, 0),
    ("DEMO0006-0000-4000-8000-000000000006", "Kitchen speaker", {}, [], 9.0, 1.5, 0),
    ("DEMO0007-0000-4000-8000-000000000007", "Desk keyboard", {0x01DA: b"\x01"}, [_sig(0x1812)], 0.7, 1.0, 0),
    ("DEMO0008-0000-4000-8000-000000000008", "Living Room TV", {}, [], 12.0, 1.8, 0),
    ("DEMO0009-0000-4000-8000-000000000009", None, {0x0006: b"\x01\x09\x20"}, [], 16.0, 2.2, 0),
    ("DEMO000A-0000-4000-8000-00000000000A", None, {}, [_sig(0xFEAA)], 21.0, 3.0, 0),
    (DEMO_LOST, "Pulse Band 4", {0x0157: b"\x02\x01"}, [_sig(0x180D)], 5.0, 2.2, DEMO_LOST_AFTER),
    ("DEMO000C-0000-4000-8000-00000000000C", None, {0x0BAD: b"\x00"}, [], 18.0, 2.8, 0),
]


async def run_demo(tracker: Tracker):
    rng, start, due = random.Random(7), time.time(), {}
    while True:
        now = time.time()
        t = now - start
        for addr, name, mfg, services, metres, every, after in DEMO_DEVICES:
            if t < after or now < due.get(name or addr, 0):
                continue
            due[name or addr] = now + every * rng.uniform(0.7, 1.3)
            if addr == DEMO_LOST:
                cycle, phase = divmod(t - after, DEMO_LOST_ON + DEMO_LOST_OFF)
                if phase > DEMO_LOST_ON:     # quiet spell before it returns with a new address
                    continue
                addr = f"DEMO{int(cycle) % 0x10000:04X}-000B-4000-8000-00000000000B"
                metres = 4.5 + 3.5 * math.sin((t - after) / 25)   # drifts nearer and farther, so the hunt has something to show
            rssi = tracker.ref_rssi - 10 * tracker.path_loss * math.log10(max(metres, 0.2))
            rssi += rng.gauss(0, 2.0)
            if rng.random() < 0.12:          # multipath fading dip, as on a real radio
                rssi -= rng.uniform(6, 14)
            first = addr not in tracker.devices
            tracker.on_advert(
                SimpleNamespace(address=addr, name=None),
                SimpleNamespace(rssi=int(round(max(-100.0, min(-25.0, rssi)))), local_name=name,
                                tx_power=None, manufacturer_data=mfg, service_uuids=services,
                                service_data={}))
            if first and addr == DEMO_TAG:   # "has been near you for 10+ minutes" alert
                tracker.devices[addr].first_seen -= 660
        await asyncio.sleep(0.1)


BLUETOOTH_HELP = (
    "  - Make sure Bluetooth is turned on.\n"
    "  - macOS: System Settings > Privacy & Security > Bluetooth, and allow your\n"
    "    terminal app (Terminal, iTerm, VS Code...). Then run this again.\n"
    "  - Linux: needs BlueZ running (systemctl status bluetooth) and a user allowed\n"
    "    to use it (often the 'bluetooth' group).\n"
    "  - Windows: Settings > Bluetooth & devices, Bluetooth on.\n"
    "  - No Bluetooth on this machine? Try the UI anyway:  uv run radar.py --demo")


async def main(args):
    tracker = Tracker(args.ref_rssi, args.path_loss, args.stale)
    tracker.demo = args.demo
    scanner = demo = None
    if args.demo:
        demo = asyncio.ensure_future(run_demo(tracker))
    else:
        scanner = BleakScanner(detection_callback=tracker.on_advert)
        try:
            await scanner.start()
        except Exception as e:  # most often: Bluetooth off or permission denied
            raise SystemExit(f"Could not start the Bluetooth scan: {e}\n{BLUETOOTH_HELP}")
    try:
        if args.terminal:
            await run_terminal(tracker)
        else:
            await run_web(tracker, args.host, args.port, not args.no_browser)
    finally:
        if demo:
            demo.cancel()
        if scanner:
            await scanner.stop()


def parse_args(argv=None):
    p = argparse.ArgumentParser(
        prog="radar.py", description=f"{APP_NAME}: find lost Bluetooth devices, see what's around you")
    p.add_argument("--demo", action="store_true",
                   help="show made-up devices instead of scanning (no Bluetooth needed)")
    p.add_argument("--terminal", action="store_true", help="text table in the terminal, no browser")
    p.add_argument("--host", default="127.0.0.1",
                   help="address to listen on (default 127.0.0.1 = this computer only)")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--no-browser", action="store_true", help="don't open the browser automatically")
    p.add_argument("--ref-rssi", type=float, default=-59,
                   help="RSSI at 1 m used for distance (default -59 dBm)")
    p.add_argument("--path-loss", type=float, default=2.5,
                   help="environment factor: 2 open air ... 4 cluttered (default 2.5)")
    p.add_argument("--stale", type=float, default=30,
                   help="seconds before a silent device disappears (default 30)")
    args = p.parse_args(argv)
    if args.path_loss <= 0:
        p.error("--path-loss must be greater than 0")
    if args.stale <= 0:
        p.error("--stale must be greater than 0")
    if not 0 < args.port < 65536:
        p.error("--port must be between 1 and 65535")
    return args


if __name__ == "__main__":
    # Line-buffer output so the address shows up at once even when piped to a file or `tee`.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(line_buffering=True)
    try:
        asyncio.run(main(parse_args()))
    except KeyboardInterrupt:
        print("\nstopped")
