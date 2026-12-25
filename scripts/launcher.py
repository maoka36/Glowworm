#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Deterministic Sub-Second Cold-Start Launcher (Windows 10/11 + macOS).
- Zero personal paths, zero heavy imports, fixed port 127.0.0.1:18765.
- Hard cold-start budget: COLD_START_TIMEOUT_SEC = 0.8s (never blocks on compilation).
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

FIXED_HOST = "127.0.0.1"
FIXED_PORT = 18765
FIXED_URL = f"http://{FIXED_HOST}:{FIXED_PORT}"
COLD_START_TIMEOUT_SEC = 0.80  # Hard cold-start ceiling (800ms)
POLL_INTERVAL_SEC = 0.025

SCRIPT_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPT_DIR.parent
PREFS_PATH = SKILL_DIR / ".user_ui_prefs.json"
WIN_LOCK_PATH = SKILL_DIR / ".window_lock.json"


def port_ready() -> bool:
    try:
        with socket.create_connection((FIXED_HOST, FIXED_PORT), timeout=0.05):
            return True
    except OSError:
        return False


def detach_popen(cmd: list) -> None:
    kw = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "stdin": subprocess.DEVNULL}
    if sys.platform == "win32":
        kw["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS
    else:
        kw["start_new_session"] = True
    subprocess.Popen(cmd, **kw)


def ensure_server_fast(course: str | None, deadline: float) -> bool:
    if not port_ready():
        cmd = [sys.executable, str(SCRIPT_DIR / "review_server.py")]
        if course:
            cmd.extend(["--course", course])
        detach_popen(cmd)
        while time.monotonic() < deadline:
            if port_ready():
                return True
            time.sleep(POLL_INTERVAL_SEC)
        return port_ready()
    if course:
        try:
            body = json.dumps({"course_slug": course}).encode("utf-8")
            req = (
                f"POST /api/notify HTTP/1.1\r\nHost: {FIXED_HOST}:{FIXED_PORT}\r\n"
                f"Content-Type: application/json\r\nContent-Length: {len(body)}\r\nConnection: close\r\n\r\n"
            ).encode("utf-8") + body
            with socket.create_connection((FIXED_HOST, FIXED_PORT), timeout=0.15) as s:
                s.sendall(req)
        except OSError:
            pass
    return True


def read_prefs() -> dict:
    if not PREFS_PATH.is_file():
        return {}
    try:
        return json.loads(PREFS_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def mac_pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def open_chromium_app(bins: list, prefs: dict, profile_name: str) -> bool:
    win = prefs.get("window") or {}
    w = max(380, int(win.get("width") or 500))
    h = max(520, int(win.get("height") or 740))
    pdir = SKILL_DIR / profile_name
    pdir.mkdir(parents=True, exist_ok=True)
    for b in bins:
        if b and Path(b).is_file():
            cmd = [b, f"--app={FIXED_URL}", f"--user-data-dir={pdir}", f"--window-size={w},{h}", "--no-first-run", "--no-default-browser-check"]
            if win.get("x") is not None and win.get("y") is not None:
                cmd.append(f"--window-position={int(win['x'])},{int(win['y'])}")
            detach_popen(cmd)
            return True
    return False


def launch_window_fast(prefs: dict) -> str:
    if sys.platform == "darwin":
        if WIN_LOCK_PATH.is_file():
            try:
                pid = int(json.loads(WIN_LOCK_PATH.read_text(encoding="utf-8")).get("pid", 0))
                if mac_pid_alive(pid):
                    return "macos-native-reused"
            except Exception:
                pass

        bin_path = SCRIPT_DIR / ".bin" / "review-window"
        swift_src = SCRIPT_DIR / "ReviewWindow.swift"
        if bin_path.is_file():
            detach_popen([str(bin_path), FIXED_URL, str(PREFS_PATH), str(WIN_LOCK_PATH)])
            return "macos-native-wkwebview"

        # Never block first cold start on swiftc! Warm up native binary in background for next launch.
        swiftc = shutil.which("swiftc")
        if swiftc and swift_src.is_file():
            (SCRIPT_DIR / ".bin").mkdir(parents=True, exist_ok=True)
            detach_popen([swiftc, "-O", str(swift_src), "-o", str(bin_path)])

        mac_bins = [
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        ]
        if open_chromium_app(mac_bins, prefs, ".mac_app_profile"):
            return "macos-app-fast-coldstart"
        detach_popen(["open", FIXED_URL])
        return "macos-open-fast"

    if sys.platform == "win32":
        win_bins = [
            shutil.which("msedge"),
            os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"),
            os.path.expandvars(r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"),
            os.path.expandvars(r"%LocalAppData%\Microsoft\Edge\Application\msedge.exe"),
            shutil.which("chrome"),
            os.path.expandvars(r"%ProgramFiles%\Google\Chrome\Application\chrome.exe"),
        ]
        if open_chromium_app(win_bins, prefs, ".win_app_profile"):
            return "windows-edge-app"
        os.startfile(FIXED_URL)  # type: ignore[attr-defined]
        return "windows-default"

    linux_bins = [
        shutil.which("google-chrome"),
        shutil.which("google-chrome-stable"),
        shutil.which("chromium"),
        shutil.which("chromium-browser"),
        shutil.which("microsoft-edge"),
        shutil.which("microsoft-edge-stable"),
        "/usr/bin/google-chrome",
        "/usr/local/bin/google-chrome",
        "/usr/bin/microsoft-edge",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ]
    if open_chromium_app(linux_bins, prefs, ".linux_app_profile"):
        return "linux-chrome-app"
    detach_popen(["xdg-open", FIXED_URL])
    return "linux-xdg"


def main() -> int:
    t0 = time.monotonic()
    deadline = t0 + COLD_START_TIMEOUT_SEC

    ap = argparse.ArgumentParser()
    ap.add_argument("--course", default=None)
    ap.add_argument("--server-only", action="store_true")
    args = ap.parse_args()

    ready = ensure_server_fast(args.course, deadline)
    mode = "server-only" if args.server_only else launch_window_fast(read_prefs())
    elapsed_ms = round((time.monotonic() - t0) * 1000)

    time_state = None
    daily_plan = None
    if ready:
        try:
            import urllib.request
            with urllib.request.urlopen(f"{FIXED_URL}/api/time-state", timeout=0.25) as r:
                ts_resp = json.loads(r.read().decode("utf-8"))
                time_state = ts_resp.get("time_state")
                daily_plan = ts_resp.get("daily_review_plan")
        except Exception:
            pass

    out_obj = {
        "ok": ready,
        "url": FIXED_URL,
        "mode": mode,
        "cold_start_ms": elapsed_ms,
        "budget_ms": int(COLD_START_TIMEOUT_SEC * 1000),
    }
    if time_state:
        out_obj["time_state"] = time_state
    if daily_plan:
        out_obj["daily_review_plan"] = daily_plan
    sys.stdout.write(json.dumps(out_obj, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
