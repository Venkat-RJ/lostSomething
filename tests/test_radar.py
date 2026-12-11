#!/usr/bin/env python3
# /// script
# requires-python = ">=3.9"
# dependencies = ["pytest>=8", "bleak>=0.22", "aiohttp>=3.9"]
# ///
"""Tests for radar.py. No Bluetooth radio needed.

Run:
    uv run tests/test_radar.py
"""
import asyncio
import json
import socket
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import aiohttp
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import radar  # noqa: E402

FAR = "0000{:04x}-0000-1000-8000-00805f9b34fb"


def advert(rssi=-60, name=None, mfg=None, services=(), service_data=None, tx_power=None):
    return SimpleNamespace(rssi=rssi, local_name=name, tx_power=tx_power,
                           manufacturer_data=mfg or {}, service_uuids=list(services),
                           service_data=service_data or {})


def feed(tracker, address, **kw):
    tracker.on_advert(SimpleNamespace(address=address, name=None), advert(**kw))
    return tracker.devices[address]


@pytest.fixture
def tracker():
    return radar.Tracker(ref_rssi=-59, path_loss=2.5, stale_after=30)


# ---------------------------------------------------------------- parsing
def test_short_uuid_only_accepts_the_bluetooth_base():
    assert radar.short_uuid(FAR.format(0x180D)) == 0x180D
    assert radar.short_uuid(FAR.format(0x180D).upper()) == 0x180D
    assert radar.short_uuid(radar.FITBIT_UUID) is None


def test_parse_apple_reads_type_length_value_and_survives_garbage():
    assert radar.parse_apple(bytes([0x10, 0x02, 0xAA, 0xBB, 0x0C, 0x01, 0xCC])) == [0x10, 0x0C]
    assert radar.parse_apple(b"") == []
    assert radar.parse_apple(bytes([0x12])) == []                 # truncated header
    assert radar.parse_apple(bytes([0x12, 0xFF, 0x00])) == [0x12]  # length runs past the end


# ---------------------------------------------------------------- distance
def test_distance_is_one_metre_at_the_reference_and_grows_as_signal_drops(tracker):
    assert tracker.distance(-59) == 1.0
    assert tracker.distance(-84) == pytest.approx(10.0)      # 25 dB at n=2.5 is a decade
    assert tracker.distance(-40) < 1 < tracker.distance(-70)
    assert tracker.distance(-140) == 99.0                    # capped, never absurd


def test_robust_rssi_ignores_fading_dips(tracker):
    now = time.time()
    d = radar.Device(id="x", first_seen=now - 10)
    for i, r in enumerate([-60, -61, -82, -60, -59, -80, -60]):   # two deep multipath nulls
        d.samples.append((now - 3 + i * 0.4, r))
    assert tracker.robust_rssi(d, now) >= -61
    assert tracker.robust_rssi(radar.Device(id="y", first_seen=now, rssi_ema=-70.0), now) == -70.0


def test_scan_response_at_the_same_instant_is_one_packet(tracker):
    feed(tracker, "A", rssi=-50)
    d = feed(tracker, "A", rssi=-50)       # advert + scan response arrive back to back
    assert d.count == 2 and len(d.samples) == 1


# ---------------------------------------------------------------- identity
def test_fingerprint_survives_an_address_change_but_model_signature_ignores_the_name(tracker):
    kw = dict(mfg={0x0157: b"\x01\x02"}, services=[FAR.format(0x180D)])
    a = feed(tracker, "ADDR-1", name="Band A", **kw)
    b = feed(tracker, "ADDR-2", name="Band A", **kw)     # same unit, rotated address
    c = feed(tracker, "ADDR-3", name="Band B", **kw)     # another unit of the same model
    assert tracker.fingerprint(a) == tracker.fingerprint(b) != tracker.fingerprint(c)
    assert tracker.model_signature(a) == tracker.model_signature(c)


# ---------------------------------------------------------------- classification
@pytest.mark.parametrize("kw, kind", [
    (dict(mfg={0x004C: bytes([0x12, 0x02, 0, 0])}), "tracker"),          # Find My
    (dict(services=[FAR.format(0xFEED)]), "tracker"),                    # Tile
    (dict(mfg={0x004C: bytes([0x07, 0x01, 0])}), "audio"),               # AirPods-style
    (dict(name="Trail Buds"), "audio"),
    (dict(services=[FAR.format(0x1812)]), "input"),
    (dict(services=[FAR.format(0x180D)]), "wearable"),
    (dict(services=[radar.FITBIT_UUID]), "wearable"),
    (dict(services=[FAR.format(0xFEAA)]), "beacon"),
    (dict(name="Living Room TV"), "tv"),
    (dict(mfg={0x004C: bytes([0x10, 0x02, 0, 0])}), "phone"),
    (dict(mfg={0x0006: b"\x01"}), "phone"),                              # Windows
    (dict(), "other"),
    # a tracker must stay a tracker whatever it calls itself, or it dodges the "following you" alert
    (dict(name="Fitbit Charge 6", mfg={0x004C: bytes([0x12, 0x02, 0, 0])}), "tracker"),
    (dict(name="My Watch", services=[FAR.format(0xFEED)]), "tracker"),
    # names match on whole words: "band" is a wearable, "husband" and "Mxyzptlk" are not anything
    (dict(name="Pulse Band 4"), "wearable"),
    (dict(name="husbands laptop"), "other"),
    (dict(name="Mxyzptlk"), "other"),
])
def test_classify(tracker, kw, kind):
    feed(tracker, "DEV", **kw)
    (dev,) = tracker.snapshot()["devices"]
    assert dev["kind"] == kind


# ---------------------------------------------------------------- snapshot
def test_snapshot_is_json_safe_sorted_and_drops_silent_devices(tracker):
    import json
    feed(tracker, "NEAR", rssi=-45, name="near", mfg={0x004C: b"\x10\x01\x00"})
    feed(tracker, "FAR", rssi=-90, name="far", service_data={FAR.format(0xFE2C): b"\x00"})
    snap = tracker.snapshot()
    json.dumps(snap)                                        # bytes must not leak into the payload
    assert [d["id"] for d in snap["devices"]] == ["NEAR", "FAR"]
    assert 0 <= snap["devices"][0]["angle"] < 360
    tracker.devices["FAR"].last_seen -= 31                  # past --stale
    assert [d["id"] for d in tracker.snapshot()["devices"]] == ["NEAR"]
    tracker.devices["FAR"].last_seen -= 120                 # past 4 x --stale: forgotten
    tracker.snapshot()
    assert "FAR" not in tracker.devices


def test_only_a_tracker_that_stays_for_ten_minutes_is_flagged(tracker):
    feed(tracker, "TAG", services=[FAR.format(0xFEED)])
    feed(tracker, "PHONE", name="Pixel")
    assert not any(d["follows_you"] for d in tracker.snapshot()["devices"])
    for d in tracker.devices.values():
        d.first_seen -= 601
    flags = {d["id"]: d["follows_you"] for d in tracker.snapshot()["devices"]}
    assert flags == {"TAG": True, "PHONE": False}


# ---------------------------------------------------------------- hostile input
def test_names_from_other_radios_lose_control_characters_and_are_capped():
    assert radar.clean_name("\x1b[2J\x1b[31mgotcha\x07") == "[2J[31mgotcha"      # no ESC / BEL reaches a terminal
    assert radar.clean_name("  \n ") is None and radar.clean_name(None) is None
    assert len(radar.clean_name("x" * 500)) == radar.MAX_NAME


def test_a_flood_of_devices_and_fields_stays_bounded(tracker):
    for i in range(radar.MAX_DEVICES + 50):                 # the ones past the cap are simply not taken on
        tracker.on_advert(SimpleNamespace(address=f"FLOOD-{i}", name=None), advert(rssi=-70))
    assert len(tracker.devices) == radar.MAX_DEVICES
    for i in range(100):                                    # one device announcing endless services / vendors
        d = feed(tracker, "FLOOD-0", mfg={i: b"\x00"}, services=[FAR.format(i)], service_data={FAR.format(i): b"\x00"})
    assert max(len(d.mfg), len(d.services), len(d.service_data)) <= radar.MAX_FIELDS
    assert len(json.dumps(tracker.snapshot())) < 2_000_000


def test_devices_are_forgotten_even_if_no_browser_is_asking(tracker):
    feed(tracker, "GONE", rssi=-70)
    tracker.devices["GONE"].last_seen -= 4 * 30 + 1
    tracker._pruned_at = 0                                  # the periodic prune runs from on_advert itself
    feed(tracker, "HERE", rssi=-70)
    assert set(tracker.devices) == {"HERE"}


# ---------------------------------------------------------------- who may read the scan
def test_only_this_page_may_talk_to_the_server():
    ok = radar.allowed_hosts("127.0.0.1", 8765)
    blocked = lambda host, origin=None: radar.request_blocked(host, origin, ok)   # noqa: E731
    assert blocked("127.0.0.1:8765") is None
    assert blocked("localhost:8765", "http://localhost:8765") is None
    assert blocked("LOCALHOST:8765", "HTTP://LOCALHOST:8765") is None
    assert blocked(None)                                    # no Host header
    assert blocked("evil.example:8765")                     # DNS rebinding: their name, our address
    assert blocked("127.0.0.1:9999")                        # another local port's page
    assert blocked("127.0.0.1:8765", "https://evil.example")   # cross-site WebSocket
    assert blocked("127.0.0.1:8765", "null")                # sandboxed iframe / file://
    assert blocked("127.0.0.1:8765", "http://localhost:8765")  # origin must be the very host asked for


def test_exposing_to_the_network_is_explicit_and_still_refuses_cross_site_pages():
    assert radar.allowed_hosts("0.0.0.0", 8765) is None     # any Host: the user chose --host
    assert radar.request_blocked("192.168.1.20:8765", "http://192.168.1.20:8765", None) is None
    assert radar.request_blocked("192.168.1.20:8765", "https://evil.example", None)


def test_the_page_may_only_load_from_and_connect_to_itself():
    h = radar.security_headers("127.0.0.1:8765")
    csp = h["Content-Security-Policy"]
    assert "default-src 'none'" in csp and "ws://127.0.0.1:8765" in csp
    assert "http:" not in csp.replace("ws://", "") and "https:" not in csp   # no outside hosts at all
    assert h["X-Content-Type-Options"] == "nosniff"


def test_the_live_server_end_to_end():
    """Start the real web server on a free port and talk to it like a browser would."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    base, tracker = f"http://127.0.0.1:{port}", radar.Tracker(-59, 2.5, 30)
    feed(tracker, "DEV", rssi=-55, name="Desk keyboard", services=[FAR.format(0x1812)])

    async def scenario():
        server = asyncio.ensure_future(radar.run_web(tracker, "127.0.0.1", port, open_browser=False))
        try:
            async with aiohttp.ClientSession() as http:
                for _ in range(50):                          # wait for the socket to open
                    try:
                        page = await http.get(base)
                        break
                    except aiohttp.ClientConnectionError:
                        await asyncio.sleep(0.05)
                assert page.status == 200 and radar.APP_NAME in await page.text()
                assert "default-src 'none'" in page.headers["Content-Security-Policy"]
                for path in ("guide.css", "guide.js", "illos.js", "icons.js", "dotmatrix.js", "map.js", "sweep.js", "calib.js"):
                    assert (await http.get(f"{base}/static/{path}")).status == 200, path
                assert (await http.get(f"{base}/static/../radar.py")).status in (403, 404)
                assert (await http.get(base, headers={"Host": "evil.example"})).status == 403
                with pytest.raises(aiohttp.WSServerHandshakeError):
                    await http.ws_connect(f"{base}/ws", origin="https://evil.example")
                async with http.ws_connect(f"{base}/ws", origin=base) as ws:
                    snap = json.loads((await ws.receive(timeout=3)).data)
                assert snap["local"] is True and snap["demo"] is False
                assert [d["name"] for d in snap["devices"]] == ["Desk keyboard"]
        finally:
            server.cancel()
            await asyncio.gather(server, return_exceptions=True)

    asyncio.run(scenario())


# ---------------------------------------------------------------- demo mode + command line
def test_demo_mode_feeds_made_up_devices_through_the_real_pipeline(monkeypatch):
    tracker = radar.Tracker(-59, 2.5, 30)
    clock = [1_000_000.0]
    monkeypatch.setattr(radar.time, "time", lambda: clock[0])

    async def fast_sleep(_):                                 # 0.1 s of demo per loop, without waiting
        clock[0] += 0.1
        if clock[0] - 1_000_000.0 > radar.DEMO_LOST_AFTER + 20:
            raise asyncio.CancelledError
    monkeypatch.setattr(radar.asyncio, "sleep", fast_sleep)
    with pytest.raises(asyncio.CancelledError):
        asyncio.new_event_loop().run_until_complete(radar.run_demo(tracker))
    devices = {d["name"] or d["label"]: d for d in tracker.snapshot()["devices"]}
    assert "Pulse Band 4" in devices and devices["Pulse Band 4"]["kind"] == "wearable"   # the lost band has started calling out
    assert any(d["follows_you"] for d in devices.values())                               # the tracker alert has something to show
    assert all(d["id"].startswith("DEMO") for d in devices.values())                     # nothing real is ever mixed in
    assert len(devices) >= 10


def test_command_line_defaults_are_private_and_bad_values_are_refused(capsys):
    args = radar.parse_args([])
    assert args.host == "127.0.0.1" and args.port == 8765 and not args.demo
    assert radar.parse_args(["--demo", "--port", "9000"]).port == 9000
    for bad in (["--path-loss", "0"], ["--stale", "-1"], ["--port", "70000"]):
        with pytest.raises(SystemExit):
            radar.parse_args(bad)
    assert "must be" in capsys.readouterr().err


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-q", *sys.argv[1:]]))
