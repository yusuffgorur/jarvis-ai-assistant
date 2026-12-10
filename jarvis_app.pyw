"""Standalone Windows Desktop Application Launcher for J.A.R.V.I.S. Mark VII.

Runs silently via pythonw.exe (no console window), launches the local backend
if not already running, and opens J.A.R.V.I.S. in a clean standalone desktop
window without browser tabs or address bar.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
APP_PROFILE_DIR = DATA_DIR / "desktop_app_profile"
URL = "http://127.0.0.1:8765"
HEALTH_URL = f"{URL}/api/telemetry"
CREATE_NO_WINDOW = 0x08000000


def is_server_alive() -> bool:
    try:
        with urllib.request.urlopen(HEALTH_URL, timeout=1.2) as r:
            return r.status == 200
    except Exception:
        return False


def find_app_runtime() -> str | None:
    """Locate Microsoft Edge or Google Chrome to render the standalone app window."""
    candidates = [
        Path(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"))
        / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(os.environ.get("PROGRAMFILES", r"C:\Program Files"))
        / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(os.environ.get("PROGRAMFILES", r"C:\Program Files"))
        / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"))
        / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(os.environ.get("LOCALAPPDATA", ""))
        / "Google" / "Chrome" / "Application" / "chrome.exe",
    ]
    for p in candidates:
        if p.exists():
            return str(p)
    for exe in ("msedge.exe", "chrome.exe"):
        found = shutil.which(exe)
        if found:
            return found
    return None


def _app_window_is_open() -> bool:
    """Check via psutil if any browser window using our isolated app profile is still open."""
    try:
        import psutil

        marker = str(APP_PROFILE_DIR).lower()
        for p in psutil.process_iter(["cmdline"]):
            cmdline = " ".join(p.info.get("cmdline") or []).lower()
            if marker in cmdline:
                return True
        return False
    except Exception:
        return False


def main() -> None:
    APP_PROFILE_DIR.mkdir(parents=True, exist_ok=True)

    spawned_server: subprocess.Popen | None = None
    if not is_server_alive():
        python_exe = Path(sys.executable)
        server_cmd = [str(python_exe), str(BASE_DIR / "server.py")]
        spawned_server = subprocess.Popen(
            server_cmd,
            cwd=str(BASE_DIR),
            creationflags=CREATE_NO_WINDOW,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        # Wait up to 8 seconds for local server to bind
        for _ in range(40):
            if is_server_alive():
                break
            time.sleep(0.2)

    runtime = find_app_runtime()
    if runtime:
        app_cmd = [
            runtime,
            f"--app={URL}",
            f"--user-data-dir={APP_PROFILE_DIR}",
            "--window-size=1440,890",
            "--autoplay-policy=no-user-gesture-required",
            "--disable-features=msEdgeSidebarV2",
            "--no-first-run",
            "--no-default-browser-check",
        ]
        start_ts = time.time()
        proc = subprocess.Popen(app_cmd, cwd=str(BASE_DIR))
        proc.wait()

        # If Edge/Chrome handed off the window to another process quickly, keep server alive
        # until all windows using our dedicated desktop_app_profile actually close.
        if time.time() - start_ts < 5.0:
            time.sleep(2.0)
            while _app_window_is_open():
                time.sleep(2.0)
    else:
        webbrowser.open(URL)
        return

    # Cleanly shut down backend if we started it for this desktop session
    if spawned_server is not None:
        try:
            spawned_server.terminate()
            spawned_server.wait(timeout=3)
        except Exception:
            try:
                spawned_server.kill()
            except Exception:
                pass


if __name__ == "__main__":
    main()
