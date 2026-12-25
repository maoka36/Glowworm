#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Deterministic Sub-Second Cold-Start Launcher (Windows 10/11 + macOS).
- Zero personal paths, zero heavy imports, port 127.0.0.1:18765 (override: GLOWWORM_PORT).
- Hard cold-start budget: COLD_START_TIMEOUT_SEC = 0.8s (never blocks on compilation).
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path


def env_port() -> int:
    """默认 18765；端口冲突时可以用环境变量 GLOWWORM_PORT 改。"""
    raw = os.environ.get("GLOWWORM_PORT", "")
    return int(raw) if raw.isdigit() and 1024 <= int(raw) <= 65535 else 18765


FIXED_HOST = "127.0.0.1"
FIXED_PORT = env_port()
FIXED_URL = f"http://{FIXED_HOST}:{FIXED_PORT}"
COLD_START_TIMEOUT_SEC = 0.80  # 启动目标；超过后窗口照常打开
SLOW_START_TIMEOUT_SEC = 8.0  # 机器较慢或首次运行时，最多等到这里才判定失败
POLL_INTERVAL_SEC = 0.025

SCRIPT_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPT_DIR.parent
PREFS_PATH = SKILL_DIR / ".user_ui_prefs.json"
WIN_LOCK_PATH = SKILL_DIR / ".window_lock.json"


def port_owner() -> str:
    """端口现在归谁：free 空闲 / ours 本技能的小窗 / outdated 更新前留下的旧服务 / other 其他程序，或另一份萤窗。"""
    try:
        with socket.create_connection((FIXED_HOST, FIXED_PORT), timeout=0.05):
            pass
    except OSError:
        return "free"
    try:
        c = http.client.HTTPConnection(FIXED_HOST, FIXED_PORT, timeout=1.0)
        c.request("GET", "/api/health")
        info = json.loads(c.getresponse().read().decode("utf-8"))
        c.close()
        if info.get("app") == "glowworm" and os.path.realpath(info.get("skill_dir") or "") == os.path.realpath(str(SKILL_DIR)):
            return "ours"
        # 2.4 及更早的服务不报身份：进程号与本文件夹的锁文件一致，就是更新前留下的自己
        if "app" not in info and info.get("ok") and int(info.get("pid") or 0) == _locked_pid():
            return "outdated"
        return "other"
    except (OSError, ValueError, TypeError, AttributeError, http.client.HTTPException):
        return "other"


def _locked_pid() -> int:
    try:
        return int(json.loads((SKILL_DIR / ".server_lock.json").read_text(encoding="utf-8")).get("pid", 0)) or -1
    except (OSError, ValueError, TypeError, AttributeError):
        return -1


def retire_outdated() -> None:
    """更新后第一次打开：请旧服务退出，好让新版接管端口。进度都已写在 courses/ 里。"""
    if port_owner() != "outdated":
        return
    try:
        os.kill(_locked_pid(), signal.SIGTERM)
    except OSError:
        return
    for _ in range(60):
        if port_owner() == "free":
            return
        time.sleep(0.05)


def port_ready() -> bool:
    return port_owner() == "ours"


PORT_BUSY = (
    f"端口 {FIXED_PORT} 正被其他程序占用（也可能是另一个文件夹里的萤窗，或更新前没有退出的旧版）。"
    f"请退出占用它的程序再打开；或者先设置环境变量 GLOWWORM_PORT 换一个端口，例如 {FIXED_PORT + 1}。"
)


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
        slow_deadline = deadline - COLD_START_TIMEOUT_SEC + SLOW_START_TIMEOUT_SEC
        while time.monotonic() < slow_deadline:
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
        # 系统会重复使用进程号：确认它真是小窗，否则会误以为窗口已打开而什么都不做
        cmd = subprocess.run(["ps", "-p", str(pid), "-o", "command="], capture_output=True, text=True, timeout=1).stdout
        return "review-window" in cmd or "ReviewWindow" in cmd
    except (OSError, subprocess.SubprocessError):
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

    retire_outdated()
    if port_owner() in ("other", "outdated"):
        sys.stdout.write(json.dumps({"ok": False, "url": FIXED_URL, "error": PORT_BUSY}, ensure_ascii=False) + "\n")
        return 1

    ready = ensure_server_fast(args.course, deadline)
    if not ready:
        sys.stdout.write(json.dumps({"ok": False, "url": FIXED_URL, "error": "本地服务没有启动成功，请运行 python3 scripts/review_server.py 查看报错"}, ensure_ascii=False) + "\n")
        return 1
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
