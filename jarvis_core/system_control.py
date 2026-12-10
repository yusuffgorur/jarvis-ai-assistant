"""Windows PC control and real-time hardware telemetry for J.A.R.V.I.S."""
from __future__ import annotations

import ctypes
import difflib
import gzip
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from typing import Any

import psutil
from PIL import ImageGrab

from .config import SCREENSHOTS_DIR, load_config
from .database import add_log

# Windows Virtual Key codes for media & audio controls
VK_VOLUME_MUTE = 0xAD
VK_VOLUME_DOWN = 0xAE
VK_VOLUME_UP = 0xAF
VK_MEDIA_NEXT_TRACK = 0xB0
VK_MEDIA_PREV_TRACK = 0xB1
VK_MEDIA_STOP = 0xB2
VK_MEDIA_PLAY_PAUSE = 0xB3
KEYEVENTF_EXTENDEDKEY = 0x0001
KEYEVENTF_KEYUP = 0x0002

_prev_net = {"time": time.time(), "sent": 0, "recv": 0}
_proc_cache: dict[str, Any] = {"time": 0.0, "list": []}
try:
    _io = psutil.net_io_counters()
    _prev_net = {"time": time.time(), "sent": _io.bytes_sent, "recv": _io.bytes_recv}
except Exception:
    pass


def _press_vk(vk_code: int, times: int = 1) -> None:
    user32 = ctypes.windll.user32
    for _ in range(max(1, times)):
        user32.keybd_event(vk_code, 0, KEYEVENTF_EXTENDEDKEY, 0)
        user32.keybd_event(vk_code, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, 0)
        if times > 1:
            time.sleep(0.012)


def get_telemetry() -> dict[str, Any]:
    global _prev_net
    cpu_total = psutil.cpu_percent(interval=None)
    cpu_per_core = psutil.cpu_percent(interval=None, percpu=True)
    cpu_freq = psutil.cpu_freq()
    vm = psutil.virtual_memory()

    # Primary drive (Windows C:\)
    disk_path = "C:\\" if os.name == "nt" else "/"
    disk = psutil.disk_usage(disk_path)

    # Network throughput
    now = time.time()
    net_down_kbps = 0.0
    net_up_kbps = 0.0
    try:
        io = psutil.net_io_counters()
        dt = max(0.2, now - _prev_net["time"])
        net_up_kbps = max(0.0, (io.bytes_sent - _prev_net["sent"]) / dt / 1024.0)
        net_down_kbps = max(0.0, (io.bytes_recv - _prev_net["recv"]) / dt / 1024.0)
        _prev_net = {"time": now, "sent": io.bytes_sent, "recv": io.bytes_recv}
    except Exception:
        pass

    # Battery
    battery_info = None
    try:
        batt = psutil.sensors_battery()
        if batt is not None:
            battery_info = {
                "percent": round(batt.percent, 1),
                "plugged": bool(batt.power_plugged),
                "secs_left": batt.secsleft if batt.secsleft not in (psutil.POWER_TIME_UNLIMITED, psutil.POWER_TIME_UNKNOWN) else None,
            }
    except Exception:
        pass

    # Uptime
    boot_ts = psutil.boot_time()
    uptime_secs = int(now - boot_ts)
    hours, rem = divmod(uptime_secs, 3600)
    minutes, _ = divmod(rem, 60)

    # Top processes by RAM (cached 5 seconds to keep GIL & SSE ultra-fast)
    top_procs: list[dict[str, Any]] = _proc_cache["list"]
    if now - _proc_cache["time"] >= 5.0 or not top_procs:
        fresh_procs: list[dict[str, Any]] = []
        try:
            procs = []
            for p in psutil.process_iter(["pid", "name", "memory_percent"]):
                info = p.info
                if info.get("name"):
                    procs.append(info)
            procs.sort(key=lambda x: x.get("memory_percent") or 0.0, reverse=True)
            for p in procs[:5]:
                fresh_procs.append(
                    {
                        "pid": p["pid"],
                        "name": p["name"],
                        "mem_percent": round(p.get("memory_percent") or 0.0, 1),
                    }
                )
        except Exception:
            pass
        _proc_cache["time"] = now
        _proc_cache["list"] = fresh_procs
        top_procs = fresh_procs

    return {
        "timestamp": datetime.now().strftime("%H:%M:%S"),
        "hostname": socket.gethostname(),
        "os": f"{platform.system()} {platform.release()}",
        "cpu": {
            "percent": round(cpu_total, 1),
            "cores": [round(c, 1) for c in cpu_per_core[:16]],
            "core_count": psutil.cpu_count(logical=True),
            "freq_mhz": round(cpu_freq.current, 0) if cpu_freq else None,
        },
        "memory": {
            "percent": round(vm.percent, 1),
            "used_gb": round(vm.used / (1024**3), 2),
            "total_gb": round(vm.total / (1024**3), 2),
        },
        "disk": {
            "percent": round(disk.percent, 1),
            "used_gb": round(disk.used / (1024**3), 1),
            "total_gb": round(disk.total / (1024**3), 1),
        },
        "network": {
            "down_kbps": round(net_down_kbps, 1),
            "up_kbps": round(net_up_kbps, 1),
        },
        "battery": battery_info,
        "uptime": f"{hours}s {minutes}dk",
        "top_processes": top_procs,
    }


# Common Windows app aliases (Turkish & English)
APP_ALIASES: dict[str, dict[str, Any]] = {
    "chrome": {"label": "Google Chrome", "cmd": ["cmd", "/c", "start", "", "chrome"]},
    "google chrome": {"label": "Google Chrome", "cmd": ["cmd", "/c", "start", "", "chrome"]},
    "tarayıcı": {"label": "Varsayılan Tarayıcı", "url": "https://www.google.com"},
    "edge": {"label": "Microsoft Edge", "cmd": ["cmd", "/c", "start", "", "msedge"]},
    "firefox": {"label": "Firefox", "cmd": ["cmd", "/c", "start", "", "firefox"]},
    "notepad": {"label": "Not Defteri", "cmd": ["notepad.exe"]},
    "not defteri": {"label": "Not Defteri", "cmd": ["notepad.exe"]},
    "calculator": {"label": "Hesap Makinesi", "cmd": ["calc.exe"]},
    "hesap makinesi": {"label": "Hesap Makinesi", "cmd": ["calc.exe"]},
    "calc": {"label": "Hesap Makinesi", "cmd": ["calc.exe"]},
    "paint": {"label": "Paint", "cmd": ["mspaint.exe"]},
    "explorer": {"label": "Dosya Gezgini", "cmd": ["explorer.exe"]},
    "dosya gezgini": {"label": "Dosya Gezgini", "cmd": ["explorer.exe"]},
    "dosyalar": {"label": "Dosya Gezgini", "cmd": ["explorer.exe"]},
    "task manager": {"label": "Görev Yöneticisi", "cmd": ["taskmgr.exe"]},
    "görev yöneticisi": {"label": "Görev Yöneticisi", "cmd": ["taskmgr.exe"]},
    "terminal": {"label": "Windows Terminal / PowerShell", "cmd": ["cmd", "/c", "start", "powershell"]},
    "powershell": {"label": "PowerShell", "cmd": ["cmd", "/c", "start", "powershell"]},
    "cmd": {"label": "Komut İstemi", "cmd": ["cmd", "/c", "start", "cmd"]},
    "vscode": {"label": "Visual Studio Code", "cmd": ["cmd", "/c", "start", "", "code"]},
    "vs code": {"label": "Visual Studio Code", "cmd": ["cmd", "/c", "start", "", "code"]},
    "code": {"label": "Visual Studio Code", "cmd": ["cmd", "/c", "start", "", "code"]},
    "spotify": {"label": "Spotify", "cmd": ["cmd", "/c", "start", "", "spotify:"]},
    "discord": {"label": "Discord", "cmd": ["cmd", "/c", "start", "", "discord:"]},
    "whatsapp": {"label": "WhatsApp", "cmd": ["cmd", "/c", "start", "", "whatsapp:"]},
    "steam": {"label": "Steam", "cmd": ["cmd", "/c", "start", "", "steam://open/main"]},
    "ayarlar": {"label": "Windows Ayarları", "cmd": ["cmd", "/c", "start", "", "ms-settings:"]},
    "settings": {"label": "Windows Ayarları", "cmd": ["cmd", "/c", "start", "", "ms-settings:"]},
    "word": {"label": "Microsoft Word", "cmd": ["cmd", "/c", "start", "", "winword"]},
    "excel": {"label": "Microsoft Excel", "cmd": ["cmd", "/c", "start", "", "excel"]},
    "powerpoint": {"label": "PowerPoint", "cmd": ["cmd", "/c", "start", "", "powerpnt"]},
    "ekran alıntısı": {"label": "Ekran Alıntısı Aracı", "cmd": ["cmd", "/c", "start", "", "ms-screenclip:"]},
    "youtube": {"label": "YouTube", "url": "https://www.youtube.com"},
    "google": {"label": "Google", "url": "https://www.google.com"},
    "github": {"label": "GitHub", "url": "https://github.com"},
    "gmail": {"label": "Gmail", "url": "https://mail.google.com"},
    "haritalar": {"label": "Google Haritalar", "url": "https://maps.google.com"},
    "maps": {"label": "Google Maps", "url": "https://maps.google.com"},
    "chatgpt": {"label": "ChatGPT", "url": "https://chatgpt.com"},
    "gemini": {"label": "Google Gemini", "url": "https://gemini.google.com"},
    "claude": {"label": "Claude", "url": "https://claude.ai"},
    "netflix": {"label": "Netflix", "url": "https://www.netflix.com"},
    "disney": {"label": "Disney+", "url": "https://www.disneyplus.com"},
    "instagram": {"label": "Instagram", "url": "https://www.instagram.com"},
    "twitter": {"label": "X (Twitter)", "url": "https://x.com"},
    "x": {"label": "X (Twitter)", "url": "https://x.com"},
    "twitch": {"label": "Twitch", "url": "https://www.twitch.tv"},
    "kick": {"label": "Kick", "url": "https://kick.com"},
    "tiktok": {"label": "TikTok", "url": "https://www.tiktok.com"},
    "reddit": {"label": "Reddit", "url": "https://www.reddit.com"},
    "trendyol": {"label": "Trendyol", "url": "https://www.trendyol.com"},
    "hepsiburada": {"label": "Hepsiburada", "url": "https://www.hepsiburada.com"},
    "amazon": {"label": "Amazon Türkiye", "url": "https://www.amazon.com.tr"},
    "sahibinden": {"label": "Sahibinden", "url": "https://www.sahibinden.com"},
    "çeviri": {"label": "Google Çeviri", "url": "https://translate.google.com"},
    "translate": {"label": "Google Çeviri", "url": "https://translate.google.com"},
    "wikipedia": {"label": "Wikipedia", "url": "https://tr.wikipedia.org"},
    "e-devlet": {"label": "e-Devlet", "url": "https://www.turkiye.gov.tr"},
    "edevlet": {"label": "e-Devlet", "url": "https://www.turkiye.gov.tr"},
    "epic games": {"label": "Epic Games", "cmd": ["cmd", "/c", "start", "", "com.epicgames.launcher://"]},
    "steam": {"label": "Steam", "cmd": ["cmd", "/c", "start", "", "steam://open/main"]},
}


def minimize_jarvis_window() -> bool:
    """Minimize the standalone J.A.R.V.I.S. desktop window to the taskbar so newly opened apps/pages appear cleanly in front."""
    if os.name != "nt":
        return False
    try:
        user32 = ctypes.windll.user32
        SW_MINIMIZE = 6
        minimized = False
        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

        def _cb(hwnd: int, _lparam: int) -> bool:
            nonlocal minimized
            if not user32.IsWindowVisible(hwnd):
                return True
            length = user32.GetWindowTextLengthW(hwnd)
            if length <= 0:
                return True
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buf, length + 1)
            title = buf.value or ""
            if "J.A.R.V.I.S. // MARK VII" in title:
                user32.ShowWindow(hwnd, SW_MINIMIZE)
                minimized = True
            return True

        user32.EnumWindows(WNDENUMPROC(_cb), 0)
        return minimized
    except Exception:
        return False


def open_application(app_name: str) -> dict[str, Any]:
    raw = app_name.strip()
    key = raw.lower()

    # Exact or substring alias match
    entry = APP_ALIASES.get(key)
    if entry is None:
        for alias, meta in APP_ALIASES.items():
            if alias in key or key in alias:
                entry = meta
                break

    try:
        if entry:
            minimize_jarvis_window()
            if "url" in entry:
                webbrowser.open(entry["url"])
            else:
                subprocess.Popen(entry["cmd"], shell=False)
            add_log("SYS.APP", f"Başlatıldı: {entry['label']}")
            return {"ok": True, "label": entry["label"], "message": f"{entry['label']} başlatıldı, efendim."}

        # Direct executable lookup or URL
        if key.startswith(("http://", "https://")) or "." in key and " " not in key:
            minimize_jarvis_window()
            url = raw if key.startswith(("http://", "https://")) else f"https://{raw}"
            webbrowser.open(url)
            add_log("SYS.WEB", f"Açıldı: {url}")
            return {"ok": True, "label": url, "message": f"{url} tarayıcıda açıldı, efendim."}

        found = shutil.which(raw)
        if found:
            minimize_jarvis_window()
            subprocess.Popen([found], shell=False)
            add_log("SYS.APP", f"Başlatıldı: {raw}")
            return {"ok": True, "label": raw, "message": f"{raw} uygulaması başlatıldı."}

        # Check installed Steam + Epic Games so even "CS2 aç" or "Tomb Raider aç" works without naming the store!
        all_games = list_all_games()
        matched_game, match_score = _match_installed_steam_game(raw, all_games)
        if matched_game and match_score >= 0.72:
            if matched_game.get("platform") == "Epic Games":
                return launch_epic_game(matched_game["name"])
            return launch_steam_game(matched_game["name"])

        # Fallback: Windows shell start
        minimize_jarvis_window()
        subprocess.Popen(["cmd", "/c", "start", "", raw], shell=False)
        add_log("SYS.APP", f"Shell start denendi: {raw}")
        return {"ok": True, "label": raw, "message": f"Windows üzerinden '{raw}' açılmaya çalışılıyor."}
    except Exception as exc:
        add_log("SYS.APP", f"Açma hatası ({raw}): {exc}", "ERROR")
        return {"ok": False, "message": f"'{raw}' başlatılamadı: {exc}"}


_STEAM_SKIP_PREFIXES = ("steamworks common redistributables", "proton ", "steam linux runtime")

_STEAM_GAME_ALIASES: dict[str, str] = {
    "cs": "counter strike 2",
    "cs2": "counter strike 2",
    "cs 2": "counter strike 2",
    "csgo": "counter strike 2",
    "cs go": "counter strike 2",
    "counter": "counter strike 2",
    "kantir": "counter strike 2",
    "gta": "grand theft auto v",
    "gta5": "grand theft auto v",
    "gta 5": "grand theft auto v",
    "gta v": "grand theft auto v",
    "rdr": "red dead redemption 2",
    "rdr2": "red dead redemption 2",
    "rdr 2": "red dead redemption 2",
    "red dead": "red dead redemption 2",
    "ets": "euro truck simulator 2",
    "ets2": "euro truck simulator 2",
    "ets 2": "euro truck simulator 2",
    "euro truck": "euro truck simulator 2",
    "ats": "american truck simulator",
    "pubg": "pubg battlegrounds",
    "r6": "tom clancy s rainbow six siege",
    "rainbow six": "rainbow six siege",
    "dbd": "dead by daylight",
    "gmod": "garry s mod",
    "l4d2": "left 4 dead 2",
    "l4d": "left 4 dead",
    "witcher": "the witcher 3",
    "witcher 3": "the witcher 3",
    "bannerlord": "mount blade ii bannerlord",
    "warband": "mount blade warband",
    "fc 24": "ea sports fc 24",
    "fc 25": "ea sports fc 25",
    "fc 26": "ea sports fc 26",
    "fifa": "ea sports fc",
    "pes": "efootball",
    "cod": "call of duty",
    "bf1": "battlefield 1",
    "bf5": "battlefield v",
    "bf 2042": "battlefield 2042",
    "dota": "dota 2",
    "apex": "apex legends",
    "forza": "forza horizon",
    "assetto": "assetto corsa",
    "beamng": "beamng drive",
    "phasmo": "phasmophobia",
    "lethal": "lethal company",
    "forest": "the forest",
    "sons of the forest": "sons of the forest",
    "repo": "r e p o",
    "r.e.p.o": "r e p o",
    "schedule": "schedule i",
    "schedule 1": "schedule i",
    "cyberpunk": "cyberpunk 2077",
    "saybirpank": "cyberpunk 2077",
    "elden": "elden ring",
    "stardew": "stardew valley",
    "rust": "rust",
    "ark": "ark survival",
    "skyrim": "the elder scrolls v skyrim",
    "half life": "half life",
    "portal": "portal",
    "payday": "payday",
    "valheim": "valheim",
    "terraria": "terraria",
    "among us": "among us",
    "tomb raider": "shadow of the tomb raider",
    "shadow of the tomb raider": "shadow of the tomb raider",
    "sottr": "shadow of the tomb raider",
    "fortnite": "fortnite",
    "rocket league": "rocket league",
    "rl": "rocket league",
    "fall guys": "fall guys",
    "alan wake": "alan wake",
    "hitman": "hitman",
    "subnautica": "subnautica",
    "batman": "batman arkham",
}


def _find_steam_roots() -> list[Path]:
    """Locate Steam installation and all configured SteamLibrary folders across all Windows drives."""
    roots: list[Path] = []
    seen: set[str] = set()

    def _add_root(p: Path) -> None:
        try:
            rp = p.resolve()
            key = str(rp).lower()
            if key not in seen and rp.exists():
                seen.add(key)
                roots.append(rp)
        except Exception:
            pass

    if os.name == "nt":
        try:
            import winreg

            reg_checks = [
                (winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath"),
                (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
                (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Valve\Steam", "InstallPath"),
            ]
            for hive, subkey, val_name in reg_checks:
                try:
                    with winreg.OpenKey(hive, subkey) as k:
                        val, _ = winreg.QueryValueEx(k, val_name)
                        if val:
                            _add_root(Path(str(val)))
                except Exception:
                    pass
        except Exception:
            pass

    # Fallback common paths across C:, D:, E:, F:
    for drive in ("C", "D", "E", "F"):
        for rel in ("Program Files (x86)\\Steam", "Program Files\\Steam", "Steam", "SteamLibrary", "Games\\SteamLibrary"):
            _add_root(Path(f"{drive}:\\{rel}"))

    # Parse steamapps/libraryfolders.vdf inside every discovered root to find extra drives!
    extra_roots: list[Path] = []
    for r in list(roots):
        vdf = r / "steamapps" / "libraryfolders.vdf"
        if not vdf.exists():
            continue
        try:
            txt = vdf.read_text(encoding="utf-8", errors="ignore")
            for m in re.findall(r'"path"\s+"([^"]+)"', txt):
                cleaned = m.replace("\\\\", "\\").strip()
                if cleaned:
                    extra_roots.append(Path(cleaned))
        except Exception:
            pass
    for er in extra_roots:
        _add_root(er)

    return roots


def list_steam_games() -> list[dict[str, str]]:
    """Scan all local Steam libraries and return every installed game's appid and display name."""
    games_by_id: dict[str, dict[str, str]] = {}
    for root in _find_steam_roots():
        steamapps = root / "steamapps"
        if not steamapps.exists():
            continue
        for acf in steamapps.glob("appmanifest_*.acf"):
            try:
                txt = acf.read_text(encoding="utf-8", errors="ignore")
                m_id = re.search(r'"appid"\s+"(\d+)"', txt)
                m_name = re.search(r'"name"\s+"([^"]+)"', txt)
                if not m_id or not m_name:
                    continue
                appid = m_id.group(1).strip()
                name = m_name.group(1).strip()
                if not name or name.lower().startswith(_STEAM_SKIP_PREFIXES):
                    continue
                if appid not in games_by_id:
                    games_by_id[appid] = {
                        "appid": appid,
                        "name": name,
                        "uri": f"steam://rungameid/{appid}",
                    }
            except Exception:
                continue
    return sorted(games_by_id.values(), key=lambda g: g["name"].lower())


def _norm_game_text(s: str) -> str:
    s = (s or "").replace("İ", "i").replace("I", "i").translate(_SPOTIFY_NORM_MAP).lower().replace("\u0307", "")
    # Strip Turkish accusative/possessive particles ("ets 2 yi", "ets2yi", "gta 5 i", "cs 2'yi")
    s = re.sub(r"'(?:y?[iu]|n?[iu]n|d[ae]n|t[ae]n)\b", "", s)
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\s+(?:y[iu]|n[iu]|[iu])$", "", s).strip()
    s = re.sub(r"(\d)\s*(?:y?[iu]|n[iu])$", r"\1", s).strip()
    # Convert spoken Turkish numbers to digits ("ets ikiyi" -> "ets 2", "gta besi" -> "gta 5")
    tr_nums = {
        "bir": "1", "biri": "1",
        "iki": "2", "ikiyi": "2",
        "uc": "3", "ucu": "3",
        "dort": "4", "dordu": "4",
        "bes": "5", "besi": "5",
    }
    words = [tr_nums.get(w, w) for w in s.split()]
    s = " ".join(words)
    # Collapse spaced single-letter acronyms ("e t s 2" -> "ets 2", "c s 2" -> "cs 2", "g t a 5" -> "gta 5")
    s = re.sub(r"\b([a-z])\s+([a-z])(?:\s+([a-z]))?\b", lambda m: m.group(1) + m.group(2) + (m.group(3) or ""), s)
    return s.strip()


def _game_acronym(norm_name: str) -> str:
    parts = norm_name.split()
    out = []
    for p in parts:
        if p.isdigit():
            out.append(p)
        elif p in ("ii", "iii", "iv", "v", "vi"):
            roman = {"ii": "2", "iii": "3", "iv": "4", "v": "5", "vi": "6"}
            out.append(roman[p])
        else:
            out.append(p[0])
    return "".join(out)


def _match_installed_steam_game(query: str, games: list[dict[str, str]]) -> tuple[dict[str, str] | None, float]:
    """Match a spoken Turkish/English game query against locally installed Steam games."""
    q_norm = _norm_game_text(query)
    if not q_norm or not games:
        return None, 0.0

    # Expand gamer nickname aliases ("cs2" -> "counter strike 2", "ets 2" -> "euro truck simulator 2")
    expanded_queries = [q_norm]
    if q_norm in _STEAM_GAME_ALIASES:
        expanded_queries.append(_STEAM_GAME_ALIASES[q_norm])
    compact_q = q_norm.replace(" ", "")
    if compact_q in _STEAM_GAME_ALIASES:
        expanded_queries.append(_STEAM_GAME_ALIASES[compact_q])

    best_game: dict[str, str] | None = None
    best_score = 0.0

    for g in games:
        g_norm = _norm_game_text(g["name"])
        g_compact = g_norm.replace(" ", "")
        g_acro = _game_acronym(g_norm)
        g_words = set(g_norm.split())

        for cand in expanded_queries:
            cand_compact = cand.replace(" ", "")
            score = 0.0
            if cand == g_norm or cand_compact == g_compact:
                score = 1.0
            elif cand_compact == g_acro and len(cand_compact) >= 2:
                score = 0.94
            elif cand in g_norm and len(cand) >= 3:
                score = 0.86 + min(0.10, len(cand) / max(1, len(g_norm)) * 0.10)
            elif g_norm in cand and len(g_norm) >= 3:
                score = 0.82
            else:
                q_words = [w for w in cand.split() if len(w) >= 2 or w.isdigit()]
                if q_words:
                    hits = sum(1 for w in q_words if w in g_words or (len(w) >= 4 and any(w in gw for gw in g_words)))
                    token_ratio = hits / len(q_words)
                else:
                    token_ratio = 0.0
                seq_ratio = difflib.SequenceMatcher(None, cand, g_norm).ratio()
                score = max(seq_ratio * 0.85, token_ratio * 0.80 + seq_ratio * 0.18)

            if score > best_score:
                best_score = score
                best_game = g

    return best_game, best_score


def launch_steam_game(query: str) -> dict[str, Any]:
    """Find an installed Steam game by name/alias and launch it directly via steam://rungameid/<appid>."""
    clean_q = (query or "").strip()
    games = list_steam_games()

    if not clean_q:
        return open_application("steam")

    if not games:
        return {
            "ok": False,
            "games": [],
            "message": "Bilgisayarda yüklü bir Steam kütüphanesi bulunamadı, efendim.",
        }

    game, score = _match_installed_steam_game(clean_q, games)
    if game and score >= 0.52:
        try:
            minimize_jarvis_window()
            if os.name == "nt":
                os.startfile(game["uri"])
            add_log("SYS.STEAM", f"Steam oyunu başlatıldı: {game['name']} (AppID {game['appid']})")
            return {
                "ok": True,
                "game": game,
                "message": f"Steam üzerinden '{game['name']}' başlatılıyor, efendim. İyi oyunlar.",
            }
        except Exception as exc:
            add_log("SYS.STEAM", f"Steam başlatma hatası ({game['name']}): {exc}", "ERROR")
            return {"ok": False, "message": f"'{game['name']}' başlatılırken hata oluştu: {exc}"}

    sample_names = ", ".join(g["name"] for g in games[:6])
    return {
        "ok": False,
        "games": games,
        "message": f"Yüklü Steam oyunlarınız arasında '{clean_q}' bulunamadı, efendim. Yüklü bazı oyunlarınız: {sample_names}.",
    }


def list_epic_games() -> list[dict[str, str]]:
    """Scan installed Epic Games titles across Launcher v2 (eglv2), Launcher v1 Manifests, and Desktop .url shortcuts."""
    games_by_key: dict[str, dict[str, str]] = {}

    def _add_epic(name: str, uri: str, app_id: str = "", install_dir: str = "") -> None:
        clean_name = (name or "").strip()
        if not clean_name or not uri:
            return
        low = clean_name.lower()
        if any(skip in low for skip in ("epic online services", "unreal engine", "directx", "redistributable")):
            return
        key = (app_id or uri).lower()
        if key not in games_by_key:
            games_by_key[key] = {
                "appid": app_id,
                "name": clean_name,
                "uri": uri,
                "platform": "Epic Games",
                "install_dir": install_dir,
            }

    # 1. Modern Epic Games Launcher v2 (%LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl + v1-items)
    try:
        eglv2 = Path(os.environ.get("LOCALAPPDATA", "")) / "com.epicgames.eglv2"
        v1_items: dict[str, dict[str, Any]] = {}
        v1_dir = eglv2 / "import-scan" / "v1-items"
        if v1_dir.exists():
            for f in v1_dir.glob("*.item"):
                try:
                    d = json.loads(f.read_text(encoding="utf-8", errors="ignore"))
                    v1_items[f.stem.upper()] = d
                    if d.get("AppName"):
                        v1_items[str(d["AppName"]).lower()] = d
                except Exception:
                    continue

        inst_file = eglv2 / "installations.jsonl"
        if inst_file.exists():
            for line in inst_file.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                except Exception:
                    continue
                if "installationId" not in rec or not rec.get("complete", False):
                    continue
                install_dir = str(rec.get("dir") or "")
                if install_dir and not Path(install_dir).exists():
                    continue
                ns = str(rec.get("namespace") or "").strip()
                item_id = str(rec.get("itemId") or "").strip()
                art_id = str(rec.get("artifactId") or "").strip()
                if not art_id:
                    continue
                if ns and item_id:
                    uri = f"com.epicgames.launcher://apps/{ns}%3A{item_id}%3A{art_id}?action=launch&silent=true"
                else:
                    uri = f"com.epicgames.launcher://apps/{art_id}?action=launch&silent=true"

                # Resolve human DisplayName from v1-items metadata or folder name
                meta = v1_items.get(str(rec.get("installationId", "")).upper()) or v1_items.get(art_id.lower()) or {}
                disp = str(meta.get("DisplayName") or "").strip()
                if not disp and install_dir:
                    # Insert spaces into CamelCase folder name if needed (e.g. ShadowoftheTombRaider)
                    raw_folder = Path(install_dir).name
                    disp = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", raw_folder)
                _add_epic(disp or art_id, uri, app_id=art_id, install_dir=install_dir)
    except Exception:
        pass

    # 2. Classic Epic Games Launcher v1 (C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests\*.item)
    try:
        prog_data = Path(os.environ.get("PROGRAMDATA", r"C:\ProgramData"))
        m_dir = prog_data / "Epic" / "EpicGamesLauncher" / "Data" / "Manifests"
        if m_dir.exists():
            for f in m_dir.glob("*.item"):
                try:
                    d = json.loads(f.read_text(encoding="utf-8", errors="ignore"))
                    if d.get("bIsIncompleteInstall"):
                        continue
                    disp = str(d.get("DisplayName") or "").strip()
                    app_name = str(d.get("AppName") or "").strip()
                    ns = str(d.get("CatalogNamespace") or "").strip()
                    item_id = str(d.get("CatalogItemId") or "").strip()
                    install_dir = str(d.get("InstallLocation") or "")
                    if install_dir and not Path(install_dir).exists():
                        continue
                    if ns and item_id and app_name:
                        uri = f"com.epicgames.launcher://apps/{ns}%3A{item_id}%3A{app_name}?action=launch&silent=true"
                    elif app_name:
                        uri = f"com.epicgames.launcher://apps/{app_name}?action=launch&silent=true"
                    else:
                        continue
                    _add_epic(disp, uri, app_id=app_name, install_dir=install_dir)
                except Exception:
                    continue
    except Exception:
        pass

    # 3. Desktop & Start Menu Epic .url shortcuts fallback
    try:
        shortcut_dirs = [
            Path.home() / "Desktop",
            Path(os.environ.get("PUBLIC", r"C:\Users\Public")) / "Desktop",
        ]
        for sdir in shortcut_dirs:
            if not sdir.exists():
                continue
            for uf in sdir.glob("*.url"):
                try:
                    txt = uf.read_text(encoding="utf-8", errors="ignore")
                    m_u = re.search(r"URL\s*=\s*(com\.epicgames\.launcher://apps/[^\r\n]+)", txt, re.IGNORECASE)
                    if m_u:
                        uri = m_u.group(1).strip()
                        # Extract artifactId at end of %3A chain so it deduplicates cleanly with v2/v1!
                        m_id = re.search(r"(?:%3A|:|apps/)([A-Za-z0-9_-]+)(?:\?|$)", uri)
                        aid = m_id.group(1) if m_id else uri
                        _add_epic(uf.stem, uri, app_id=aid)
                except Exception:
                    continue
    except Exception:
        pass

    return sorted(games_by_key.values(), key=lambda g: g["name"].lower())


def list_all_games() -> list[dict[str, str]]:
    """Return unified sorted list of installed games from both Steam and Epic Games."""
    combined: list[dict[str, str]] = []
    for g in list_steam_games():
        item = dict(g)
        item.setdefault("platform", "Steam")
        combined.append(item)
    combined.extend(list_epic_games())
    return sorted(combined, key=lambda g: g["name"].lower())


def launch_epic_game(query: str) -> dict[str, Any]:
    """Find an installed Epic Games title by name/alias and launch it directly via com.epicgames.launcher://."""
    clean_q = (query or "").strip()
    games = list_epic_games()

    if not clean_q:
        return open_application("epic games")

    if not games:
        return {
            "ok": False,
            "games": [],
            "message": "Bilgisayarda yüklü bir Epic Games oyunu bulunamadı, efendim.",
        }

    game, score = _match_installed_steam_game(clean_q, games)
    if game and score >= 0.48:
        try:
            minimize_jarvis_window()
            if os.name == "nt":
                os.startfile(game["uri"])
            add_log("SYS.EPIC", f"Epic Games oyunu başlatıldı: {game['name']}")
            return {
                "ok": True,
                "game": game,
                "message": f"Epic Games üzerinden '{game['name']}' başlatılıyor, efendim. İyi oyunlar.",
            }
        except Exception as exc:
            add_log("SYS.EPIC", f"Epic Games başlatma hatası ({game['name']}): {exc}", "ERROR")
            return {"ok": False, "message": f"'{game['name']}' başlatılırken hata oluştu: {exc}"}

    sample_names = ", ".join(g["name"] for g in games[:6])
    return {
        "ok": False,
        "games": games,
        "message": f"Yüklü Epic Games oyunlarınız arasında '{clean_q}' bulunamadı, efendim. Yüklü oyunlarınız: {sample_names}.",
    }


def launch_any_game(query: str) -> dict[str, Any]:
    """Search across BOTH Steam and Epic Games libraries and launch the best matching installed game."""
    clean_q = (query or "").strip()
    all_games = list_all_games()
    if not clean_q or not all_games:
        return launch_steam_game(clean_q)
    game, score = _match_installed_steam_game(clean_q, all_games)
    if game and score >= 0.48:
        if game.get("platform") == "Epic Games":
            return launch_epic_game(game["name"])
        return launch_steam_game(game["name"])
    sample_names = ", ".join(f"{g['name']} ({g['platform']})" for g in all_games[:6])
    return {
        "ok": False,
        "games": all_games,
        "message": f"Yüklü oyunlarınız arasında '{clean_q}' bulunamadı, efendim. Kurulu oyunlarınız: {sample_names}.",
    }


def open_web_search(query: str, engine: str = "google") -> dict[str, Any]:
    q = urllib.parse.quote_plus(query.strip())
    if engine == "youtube":
        url = f"https://www.youtube.com/results?search_query={q}"
        label = "YouTube"
    elif engine == "maps":
        url = f"https://www.google.com/maps/search/{q}"
        label = "Google Haritalar"
    elif engine == "github":
        url = f"https://github.com/search?q={q}"
        label = "GitHub"
    elif engine == "trendyol":
        url = f"https://www.trendyol.com/sr?q={q}"
        label = "Trendyol"
    elif engine == "amazon":
        url = f"https://www.amazon.com.tr/s?k={q}"
        label = "Amazon"
    elif engine == "hepsiburada":
        url = f"https://www.hepsiburada.com/ara?q={q}"
        label = "Hepsiburada"
    elif engine == "twitch":
        slug = re.sub(r"[^a-zA-Z0-9_]", "", query.strip().lower())
        url = f"https://www.twitch.tv/{slug}" if slug else f"https://www.twitch.tv/search?term={q}"
        label = "Twitch"
    else:
        url = f"https://www.google.com/search?q={q}"
        label = "Google"
    minimize_jarvis_window()
    webbrowser.open(url)
    add_log("SYS.WEB", f"{label} araması: {query}")
    return {"ok": True, "url": url, "message": f"{label} üzerinde '{query}' açıldı, efendim."}


_YT_CHANNEL_CACHE: dict[str, tuple[str, str]] = {}


def _fetch_yt_initial_data(search_query: str, sort_newest: bool = False) -> dict[str, Any] | None:
    params = {"search_query": search_query}
    if sort_newest:
        params["sp"] = "CAI%3D"
    url = "https://www.youtube.com/results?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
            "Accept-Encoding": "gzip",
            "Accept-Language": "tr-TR,tr;q=0.9",
        },
    )
    with urllib.request.urlopen(req, timeout=14) as r:
        raw = r.read()
        html = (gzip.decompress(raw) if r.headers.get("Content-Encoding") == "gzip" else raw).decode("utf-8", errors="ignore")

    marker = "var ytInitialData = "
    idx = html.find(marker)
    if idx == -1:
        return None
    data, _ = json.JSONDecoder().raw_decode(html, idx + len(marker))
    return data if isinstance(data, dict) else None


def _extract_yt_entities(data: dict[str, Any]) -> tuple[list[tuple[str, str]], list[dict[str, str]]]:
    channels: list[tuple[str, str]] = []
    videos: list[dict[str, str]] = []

    def walk(obj: Any) -> None:
        if isinstance(obj, dict):
            if "channelRenderer" in obj:
                cr = obj["channelRenderer"]
                cid = cr.get("channelId") or ""
                ctitle = (cr.get("title") or {}).get("simpleText") or ""
                if cid:
                    channels.append((cid, ctitle))
            if "videoRenderer" in obj:
                vr = obj["videoRenderer"]
                vid = vr.get("videoId") or ""
                title = "".join(r.get("text", "") for r in (vr.get("title") or {}).get("runs") or [])
                owner = "".join(r.get("text", "") for r in (vr.get("ownerText") or {}).get("runs") or [])
                if vid and title:
                    videos.append(
                        {
                            "id": vid,
                            "title": title,
                            "channel": owner,
                            "url": f"https://www.youtube.com/watch?v={vid}",
                            "thumbnail": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
                        }
                    )
            for v in obj.values():
                walk(v)
        elif isinstance(obj, list):
            for item in obj:
                walk(item)

    walk(data)
    return channels, videos


def play_youtube(query: str, latest: bool = False) -> dict[str, Any]:
    """Resolve and directly open/play a YouTube video (or a channel's exact latest upload via official YouTube RSS)."""
    clean_q = query.strip()
    if not clean_q:
        return open_application("youtube")

    video: dict[str, str] | None = None
    try:
        data = _fetch_yt_initial_data(clean_q, sort_newest=False)
        if data:
            channels, videos = _extract_yt_entities(data)

            # When user asks for "en son video" / "son videosu", use channel's official RSS feed for exact #1 newest upload!
            if latest and channels:
                cid, cname = channels[0]
                try:
                    rss_url = f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}"
                    req = urllib.request.Request(rss_url, headers={"User-Agent": "JARVIS/1.0"})
                    xml_txt = urllib.request.urlopen(req, timeout=6).read().decode("utf-8", errors="ignore")
                    root = ET.fromstring(xml_txt)
                    ns = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015"}
                    entry = root.find("a:entry", ns)
                    if entry is not None:
                        vid = (entry.findtext("yt:videoId", "", ns) or "").strip()
                        title = (entry.findtext("a:title", "", ns) or "").strip()
                        if vid:
                            video = {
                                "id": vid,
                                "title": title or clean_q,
                                "channel": cname or clean_q,
                                "url": f"https://www.youtube.com/watch?v={vid}",
                                "thumbnail": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
                            }
                except Exception:
                    pass

            # If latest requested and no channel card matched, try newest-sorted YouTube search
            if latest and video is None:
                data_new = _fetch_yt_initial_data(clean_q, sort_newest=True)
                if data_new:
                    _, newest_vids = _extract_yt_entities(data_new)
                    if newest_vids:
                        video = newest_vids[0]

            # Regular direct video play -> top search video
            if video is None and videos:
                video = videos[0]
    except Exception as exc:
        add_log("SYS.YT", f"YouTube çözümleme uyarısı ({clean_q}): {exc}", "WARN")

    if video:
        minimize_jarvis_window()
        webbrowser.open(video["url"])
        add_log("SYS.YT", f"YouTube video açıldı: {video['title'][:60]}")
        prefix = f"{video['channel']} kanalının en son videosunu" if latest and video.get("channel") else f"YouTube'da '{video['title']}' videosunu"
        return {
            "ok": True,
            "video": video,
            "message": f"{prefix} açtım, efendim: {video['title']}.",
        }

    # Graceful fallback to YouTube search page
    return open_web_search(clean_q, engine="youtube")


def control_brightness(action: str, level: int | None = None) -> dict[str, Any]:
    """Adjust Windows laptop/display brightness via WMI."""
    try:
        if level is not None:
            target = max(10, min(100, int(level)))
            ps = f"(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1, {target})"
        elif action in ("up", "artir", "artır", "ac", "aç", "yukselt", "yükselt"):
            ps = "$cur=(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightness).CurrentBrightness; $nxt=[Math]::Min(100,$cur+15); (Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1,$nxt); Write-Output $nxt"
        else:
            ps = "$cur=(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightness).CurrentBrightness; $nxt=[Math]::Max(10,$cur-15); (Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1,$nxt); Write-Output $nxt"
        proc = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=6)
        if proc.returncode == 0:
            val = (proc.stdout or "").strip()
            msg = f"Ekran parlaklığı %{val or level} olarak ayarlandı, efendim." if (val or level) else "Ekran parlaklığı güncellendi, efendim."
            add_log("SYS.DISP", msg)
            return {"ok": True, "message": msg}
        return {"ok": False, "message": "Bu monitör yazılımsal parlaklık kontrolünü desteklemiyor, efendim."}
    except Exception as exc:
        return {"ok": False, "message": f"Parlaklık ayarlanamadı: {exc}"}


_WINDOW_IGNORE_TITLES = {
    "program manager",
    "windows input experience",
    "msctfime ui",
    "default ime",
    "settings",
    "ayarlar",
    "microsoft text input application",
}

_WINDOW_ALIAS_MAP: dict[str, tuple[str, ...]] = {
    "spotify": ("spotify.exe", "spotify"),
    "chrome": ("chrome.exe", "google chrome"),
    "google": ("chrome.exe", "google chrome"),
    "tarayici": ("chrome.exe", "msedge.exe", "firefox.exe", "opera.exe", "brave.exe"),
    "edge": ("msedge.exe", "microsoft edge"),
    "firefox": ("firefox.exe", "mozilla firefox"),
    "opera": ("opera.exe", "opera"),
    "brave": ("brave.exe", "brave"),
    "jarvis": ("j.a.r.v.i.s.", "jarvis"),
    "carvis": ("j.a.r.v.i.s.", "jarvis"),
    "hud": ("j.a.r.v.i.s.", "jarvis"),
    "discord": ("discord.exe", "discord"),
    "vscode": ("code.exe", "visual studio code"),
    "vs code": ("code.exe", "visual studio code"),
    "visual studio code": ("code.exe", "visual studio code"),
    "kod": ("code.exe", "visual studio code"),
    "steam": ("steam.exe", "steamwebhelper.exe", "steam"),
    "epic": ("epicgameslauncher.exe", "epic games"),
    "epic games": ("epicgameslauncher.exe", "epic games"),
    "tomb raider": ("sottr.exe", "shadow of the tomb raider"),
    "youtube": ("youtube",),
    "whatsapp": ("whatsapp.exe", "whatsapp"),
    "telegram": ("telegram.exe", "telegram"),
    "notepad": ("notepad.exe", "not defteri", "notepad"),
    "not defteri": ("notepad.exe", "not defteri", "notepad"),
    "dosyalar": ("explorer.exe", "dosya gezgini", "file explorer"),
    "dosya gezgini": ("explorer.exe", "dosya gezgini", "file explorer"),
    "explorer": ("explorer.exe", "dosya gezgini", "file explorer"),
    "terminal": ("windowsterminal.exe", "powershell.exe", "cmd.exe", "windows powershell"),
    "powershell": ("windowsterminal.exe", "powershell.exe"),
    "cmd": ("cmd.exe", "windowsterminal.exe"),
    "ets 2": ("eurotrucks2.exe", "euro truck simulator"),
    "ets2": ("eurotrucks2.exe", "euro truck simulator"),
    "euro truck": ("eurotrucks2.exe", "euro truck simulator"),
    "cs2": ("cs2.exe", "counter-strike"),
    "cs 2": ("cs2.exe", "counter-strike"),
    "counter strike": ("cs2.exe", "counter-strike"),
    "assetto corsa": ("acs.exe", "assetto corsa", "content manager"),
    "obs": ("obs64.exe", "obs studio"),
    "word": ("winword.exe", "word"),
    "excel": ("excel.exe", "excel"),
    "paint": ("mspaint.exe", "paint"),
    "hesap makinesi": ("calculatorapp.exe", "calc.exe", "hesap makinesi", "calculator"),
}


def list_open_windows() -> list[dict[str, Any]]:
    """Enumerate all visible, titled top-level Windows application windows."""
    if os.name != "nt":
        return []
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    GWL_EXSTYLE = -20
    WS_EX_TOOLWINDOW = 0x00000080

    # Cache pid -> exe name once for speed
    pid_exe: dict[int, str] = {}
    for p in psutil.process_iter(["pid", "name"]):
        try:
            pid_exe[int(p.info["pid"])] = (p.info.get("name") or "").lower()
        except Exception:
            pass

    windows: list[dict[str, Any]] = []
    WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def _cb(hwnd: int, _lparam: int) -> bool:
        try:
            h = wintypes.HWND(hwnd)
            if not user32.IsWindowVisible(h):
                return True
            ex_style = user32.GetWindowLongW(h, GWL_EXSTYLE)
            if ex_style & WS_EX_TOOLWINDOW:
                return True
            length = user32.GetWindowTextLengthW(h)
            if length <= 0:
                return True
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(h, buf, length + 1)
            title = buf.value.strip()
            if not title or title.lower() in _WINDOW_IGNORE_TITLES:
                return True
            pid = wintypes.DWORD(0)
            user32.GetWindowThreadProcessId(h, ctypes.byref(pid))
            exe = pid_exe.get(int(pid.value), "")
            if exe in ("textinputhost.exe", "applicationframehost.exe") and title.lower() in ("settings", "ayarlar"):
                return True
            windows.append(
                {
                    "hwnd": int(hwnd),
                    "title": title,
                    "exe": exe,
                    "minimized": bool(user32.IsIconic(h)),
                }
            )
        except Exception:
            pass
        return True

    user32.EnumWindows(WNDENUMPROC(_cb), 0)
    return windows


def _force_focus_hwnd(hwnd: int) -> bool:
    """Reliably bring any Windows hwnd to the foreground (bypasses Windows foreground lock cleanly)."""
    if os.name != "nt" or not hwnd:
        return False
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    SW_RESTORE = 9
    SW_SHOW = 5
    KEYEVENTF_KEYUP = 0x0002
    VK_MENU = 0x12

    try:
        h = wintypes.HWND(hwnd)
        if user32.IsIconic(h):
            user32.ShowWindow(h, SW_RESTORE)
        else:
            user32.ShowWindow(h, SW_SHOW)

        fg = user32.GetForegroundWindow()
        fg_tid = user32.GetWindowThreadProcessId(wintypes.HWND(fg), None) if fg else 0
        cur_tid = kernel32.GetCurrentThreadId()
        attached = False
        if fg_tid and fg_tid != cur_tid:
            attached = bool(user32.AttachThreadInput(cur_tid, fg_tid, True))
        try:
            # Brief Alt tap unlocks SetForegroundWindow on strict Windows 10/11 policies
            user32.keybd_event(VK_MENU, 0, 0, 0)
            user32.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0)
            user32.BringWindowToTop(h)
            user32.SetForegroundWindow(h)
        finally:
            if attached:
                user32.AttachThreadInput(cur_tid, fg_tid, False)
        return True
    except Exception:
        return False


def _norm_win_text(s: str) -> str:
    s = (s or "").replace("İ", "i").replace("I", "i").translate(_SPOTIFY_NORM_MAP).lower().replace("\u0307", "")
    s = re.sub(r"[^a-z0-9\s\.]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def switch_to_window(target: str) -> dict[str, Any]:
    """Focus an already-open Windows application/tab by name, or launch it cleanly if closed."""
    raw_target = (target or "").strip()
    norm_t = _norm_win_text(raw_target)
    if not norm_t:
        return {"ok": False, "message": "Hangi pencereye geçeceğimi anlayamadım, efendim."}

    windows = list_open_windows()
    want_jarvis = any(k in norm_t for k in ("jarvis", "carvis", "hud"))

    # Resolve alias hints (exact key or substring match)
    hints: list[str] = []
    if norm_t in _WINDOW_ALIAS_MAP:
        hints.extend(_WINDOW_ALIAS_MAP[norm_t])
    else:
        for k, vals in _WINDOW_ALIAS_MAP.items():
            if k in norm_t or (len(norm_t) >= 4 and norm_t in k):
                hints.extend(vals)
    if norm_t not in hints:
        hints.append(norm_t)

    best_win: dict[str, Any] | None = None
    best_score = 0.0
    q_words = [w for w in norm_t.split() if len(w) >= 2]

    for w in windows:
        title_n = _norm_win_text(w["title"])
        exe_n = (w["exe"] or "").lower()
        is_jarvis_win = "j.a.r.v.i.s." in w["title"].lower() or "127.0.0.1:8765" in w["title"].lower()
        if is_jarvis_win and not want_jarvis:
            continue

        score = 0.0
        for h in hints:
            h_n = _norm_win_text(h)
            if h.endswith(".exe") and exe_n == h.lower():
                score = max(score, 10.0)
            elif h_n and h_n in title_n:
                score = max(score, 9.0 if h_n == norm_t else 8.0)
            elif h_n and exe_n.replace(".exe", "") == h_n:
                score = max(score, 9.5)

        if score == 0.0 and q_words:
            hits = sum(1 for qw in q_words if qw in title_n or qw in exe_n)
            if hits == len(q_words):
                score = 7.0
            elif hits > 0 and len(q_words) > 1:
                score = 4.0 * (hits / len(q_words))

        # Slight preference for non-minimized or shorter exact matches
        if score > 0 and not w["minimized"]:
            score += 0.2

        if score > best_score:
            best_score = score
            best_win = w

    if best_win and best_score >= 4.0:
        ok = _force_focus_hwnd(best_win["hwnd"])
        if ok:
            short_title = best_win["title"][:48]
            add_log("SYS.WINDOW", f"Pencereye geçildi: {short_title}")
            return {
                "ok": True,
                "window": best_win["title"],
                "message": f"{short_title} ekranına geçildi, efendim.",
            }

    # Not currently open — if it's a known launchable app, start it smoothly instead of failing!
    launchable_keys = (
        "spotify", "chrome", "google", "edge", "firefox", "opera", "brave", "discord",
        "steam", "vscode", "vs code", "visual studio code", "notepad", "not defteri",
        "calculator", "hesap makinesi", "youtube", "whatsapp", "telegram", "paint",
        "terminal", "powershell", "cmd", "dosyalar", "explorer",
    )
    if norm_t in _WINDOW_ALIAS_MAP or any(k in norm_t for k in launchable_keys):
        opened = open_application(raw_target)
        if opened.get("ok"):
            return {
                "ok": True,
                "message": f"{raw_target} açık değildi, sizin için başlattım, efendim.",
            }

    return {
        "ok": False,
        "message": f"Şu an açık '{raw_target}' penceresi bulunamadı, efendim.",
    }


def control_window(action: str) -> dict[str, Any]:
    """Quick Windows desktop/window shortcuts (show desktop, switch previous, minimize, maximize, close, fullscreen)."""
    user32 = ctypes.windll.user32
    KEYEVENTF_KEYUP = 0x0002
    try:
        if action == "desktop":
            # Win + D
            user32.keybd_event(0x5B, 0, 0, 0)
            user32.keybd_event(0x44, 0, 0, 0)
            time.sleep(0.04)
            user32.keybd_event(0x44, 0, KEYEVENTF_KEYUP, 0)
            user32.keybd_event(0x5B, 0, KEYEVENTF_KEYUP, 0)
            return {"ok": True, "message": "Masaüstü gösteriliyor, efendim."}
        if action in ("previous", "switch"):
            # Alt + Tab
            user32.keybd_event(0x12, 0, 0, 0)
            user32.keybd_event(0x09, 0, 0, 0)
            time.sleep(0.05)
            user32.keybd_event(0x09, 0, KEYEVENTF_KEYUP, 0)
            user32.keybd_event(0x12, 0, KEYEVENTF_KEYUP, 0)
            return {"ok": True, "message": "Önceki pencereye geçildi, efendim."}
        if action == "minimize":
            fg = user32.GetForegroundWindow()
            if fg:
                user32.ShowWindow(fg, 6)  # SW_MINIMIZE
            return {"ok": True, "message": "Aktif pencere küçültüldü, efendim."}
        if action == "maximize":
            fg = user32.GetForegroundWindow()
            if fg:
                user32.ShowWindow(fg, 3)  # SW_MAXIMIZE
            return {"ok": True, "message": "Aktif pencere büyütüldü, efendim."}
        if action == "close":
            # Alt + F4
            user32.keybd_event(0x12, 0, 0, 0)
            user32.keybd_event(0x73, 0, 0, 0)
            time.sleep(0.04)
            user32.keybd_event(0x73, 0, KEYEVENTF_KEYUP, 0)
            user32.keybd_event(0x12, 0, KEYEVENTF_KEYUP, 0)
            return {"ok": True, "message": "Aktif pencere kapatıldı, efendim."}
        if action == "fullscreen":
            user32.keybd_event(0x7A, 0, 0, 0)
            time.sleep(0.04)
            user32.keybd_event(0x7A, 0, KEYEVENTF_KEYUP, 0)
            return {"ok": True, "message": "Tam ekran modu değiştirildi, efendim."}
        return {"ok": False, "message": "Bilinmeyen pencere komutu."}
    except Exception as exc:
        return {"ok": False, "message": f"Pencere kontrol hatası: {exc}"}


_DPI_INIT = False


def _ensure_dpi_aware() -> None:
    global _DPI_INIT
    if _DPI_INIT or os.name != "nt":
        return
    try:
        ctypes.windll.user32.SetProcessDPIAware()
    except Exception:
        pass
    _DPI_INIT = True


def handle_air_gesture(action: str, x: float = 0.5, y: float = 0.5, delta: int = 0) -> dict[str, Any]:
    """Ultra-fast (<1ms) Windows air-gesture controller: virtual mouse, click, scroll, volume, media."""
    if os.name != "nt":
        return {"ok": False}
    _ensure_dpi_aware()
    user32 = ctypes.windll.user32

    try:
        if action == "move":
            sw = user32.GetSystemMetrics(0)
            sh = user32.GetSystemMetrics(1)
            px = max(0, min(sw - 1, int(round(float(x) * sw))))
            py = max(0, min(sh - 1, int(round(float(y) * sh))))
            user32.SetCursorPos(px, py)
            return {"ok": True}
        if action == "click":
            user32.mouse_event(0x0002, 0, 0, 0, 0)  # LEFTDOWN
            time.sleep(0.025)
            user32.mouse_event(0x0004, 0, 0, 0, 0)  # LEFTUP
            return {"ok": True}
        if action == "right_click":
            user32.mouse_event(0x0008, 0, 0, 0, 0)  # RIGHTDOWN
            time.sleep(0.025)
            user32.mouse_event(0x0010, 0, 0, 0, 0)  # RIGHTUP
            return {"ok": True}
        if action == "scroll":
            # Positive delta = scroll up, negative = scroll down (120 units per notch)
            amt = max(-600, min(600, int(delta)))
            user32.mouse_event(0x0800, 0, 0, ctypes.c_uint(amt & 0xFFFFFFFF), 0)
            return {"ok": True}
        if action in ("vol_up", "vol_down", "mute", "play_pause", "next", "prev"):
            mapped = "up" if action == "vol_up" else ("down" if action == "vol_down" else action)
            return control_audio(mapped, steps=2)
        return {"ok": False}
    except Exception as exc:
        return {"ok": False, "message": str(exc)}


def _spotify_protocol_registered() -> bool:
    if os.name != "nt":
        return False
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, "spotify"):
            return True
    except Exception:
        return False


_SPOTIFY_TRACK_CACHE: dict[str, dict[str, Any]] = {}
_SPOTIFY_NORM_MAP = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU")


def _norm_music_text(s: str) -> str:
    s = (s or "").replace("İ", "i").replace("I", "i").translate(_SPOTIFY_NORM_MAP).lower().replace("\u0307", "")
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _clean_track_title(title: str, user_query: str) -> str:
    """Strip '(feat. ...)' / '[Official ...]' noise unless user specifically requested remix/live/acoustic."""
    uq_n = _norm_music_text(user_query)
    keep_mods = any(w in uq_n for w in ("remix", "live", "canli", "akustik", "acoustic", "slowed", "sped", "cover"))
    if keep_mods:
        return title.strip()
    cleaned = re.sub(r"\s*[\(\[][^\)\]]*(?:feat\.?|ft\.?|remaster|bonus|deluxe|radio|edit|version|official|single)[^\)\]]*[\)\]]", "", title, flags=re.IGNORECASE).strip()
    cleaned = re.sub(r"\s+-\s+(?:remaster(?:ed)?|radio edit|single version|bonus track).*$", "", cleaned, flags=re.IGNORECASE).strip()
    return cleaned or title.strip()


def _extract_primary_artist(artist: str) -> str:
    parts = re.split(r"\s*(?:&|,|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*", artist or "", maxsplit=1, flags=re.IGNORECASE)
    return (parts[0] if parts else artist or "").strip()


def _strip_tr_query_suffixes(query: str) -> str:
    """Clean common Turkish possessive/ablative suffixes on artist words (e.g. 'tarkanın şımarık' -> 'tarkan şımarık')."""
    words = (query or "").strip().split()
    if len(words) < 2:
        return (query or "").strip()
    cleaned: list[str] = []
    for idx, w in enumerate(words):
        # Only strip possessive/ablative on earlier words (likely artist name) when longer than 4 chars
        if idx < len(words) - 1 and len(w) >= 5:
            w2 = re.sub(r"(?:'|\u2019)?(?:n[ıiuü]n|y[ıiuü]n|[ıiuü]n|d[ae]n|t[ae]n)$", "", w, flags=re.IGNORECASE)
            if len(w2) >= 3:
                cleaned.append(w2)
                continue
        cleaned.append(w)
    return " ".join(cleaned)


def _score_song_candidate(user_query: str, track_name: str, artist_name: str, rank: int = 0) -> float:
    """Rank Deezer/iTunes candidates so real studio tracks beat fake artist-stuffed spam, diss tracks, and covers."""
    uq = _norm_music_text(user_query)
    uq_alt = _norm_music_text(_strip_tr_query_suffixes(user_query))
    tn = _norm_music_text(track_name)
    an = _norm_music_text(artist_name)
    if not tn:
        return -999.0

    q_words = [w for w in uq_alt.split() if len(w) >= 2]
    if not q_words:
        q_words = [w for w in uq.split() if len(w) >= 2]
    t_words = set(tn.split())
    a_words = set(an.split())

    score = 0.0
    matched_t = 0
    matched_a = 0
    matched_total = 0
    for w in q_words:
        in_t = w in t_words or (len(w) >= 4 and any(len(tw) >= 4 and (w in tw or tw in w) for tw in t_words))
        in_a = w in a_words or (len(w) >= 4 and any(len(aw) >= 4 and (w in aw or aw in w) for aw in a_words))
        if in_a and not in_t:
            score += 3.4
            matched_a += 1
            matched_total += 1
        elif in_t and not in_a:
            score += 3.4
            matched_t += 1
            matched_total += 1
        elif in_t and in_a:
            score += 3.6
            matched_t += 1
            matched_a += 1
            matched_total += 1

    # Strong reward for covering ALL spoken query words across Artist + Track
    if q_words:
        score += (matched_total / len(q_words)) * 6.0

    # Big bonus when BOTH Artist and Track match cleanly (exact Artist + Song intent!)
    if matched_t > 0 and matched_a > 0:
        score += 5.5
    elif matched_t == 0:
        # NEVER pick a random other song by the same artist when ZERO track-title words match!
        score -= 12.0
    elif len(q_words) >= 2 and matched_a == 0:
        # Penalize spam tracks that stuff the artist name into the track title under an unknown uploader (e.g. 'Marshlemon - Uzi Krvn')
        score -= 4.5

    # Exact title match bonus ONLY when user wasn't trying to name an artist+track stuffed into a fake title
    if tn == uq_alt and (len(q_words) == 1 or matched_a > 0):
        score += 4.0

    # Real global popularity boost from Deezer rank (beats obscure covers/remixes by a mile!)
    if rank and rank > 0:
        import math
        score += min(5.2, math.log10(max(10, int(rank))) * 0.85)

    # Penalize karaoke/tribute/diss/vs/cover/remix unless explicitly requested
    junk_words = ("karaoke", "tribute", "ringtone", "lullaby", "8d", "nightcore", "piano version", "instrumental", "diss", " vs ")
    combined_padded = f" {tn} {an} "
    for jw in junk_words:
        if jw in combined_padded and jw.strip() not in uq:
            score -= 9.0
    soft_mods = ("remix", "slowed", "sped up", "cover", "live", "acoustic", "akustik", "mashup", "trap music", "parodi")
    for sm in soft_mods:
        if sm in tn and sm not in uq:
            score -= 3.5

    # Prefer shorter, cleaner original titles when tied
    score -= min(2.2, len(tn) * 0.02)
    return score


def _normalize_song_metadata(query: str) -> dict[str, str] | None:
    """Resolve spoken/typo'd song queries to exact official Artist + Track via parallel Deezer (ranked) + iTunes (TR)."""
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"
    }
    search_q = _strip_tr_query_suffixes(query) or query.strip()

    def _fetch_deezer() -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        try:
            dz_url = "https://api.deezer.com/search?" + urllib.parse.urlencode({"q": search_q, "limit": 10})
            dz_req = urllib.request.Request(dz_url, headers=headers)
            dz_data = json.loads(urllib.request.urlopen(dz_req, timeout=4.0).read().decode("utf-8", errors="ignore"))
            for item in dz_data.get("data") or []:
                t_name = (item.get("title") or "").strip()
                a_name = ((item.get("artist") or {}).get("name") or "").strip()
                if t_name and a_name:
                    out.append(
                        {
                            "track_name": t_name,
                            "artist_name": a_name,
                            "thumbnail": (item.get("album") or {}).get("cover_medium", ""),
                            "rank": int(item.get("rank") or 0),
                            "source": "deezer",
                        }
                    )
        except Exception:
            pass
        return out

    def _fetch_itunes() -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        try:
            it_url = "https://itunes.apple.com/search?" + urllib.parse.urlencode(
                {"term": search_q, "entity": "song", "limit": 10, "country": "TR"}
            )
            it_req = urllib.request.Request(it_url, headers=headers)
            it_data = json.loads(urllib.request.urlopen(it_req, timeout=4.0).read().decode("utf-8", errors="ignore"))
            for idx, item in enumerate(it_data.get("results") or []):
                t_name = (item.get("trackName") or "").strip()
                a_name = (item.get("artistName") or "").strip()
                if t_name and a_name:
                    # Synthetic modest rank bonus for top iTunes results (Deezer real rank still wins ties cleanly)
                    out.append(
                        {
                            "track_name": t_name,
                            "artist_name": a_name,
                            "thumbnail": (item.get("artworkUrl100") or "").replace("100x100", "300x300"),
                            "rank": max(1000, 60000 - idx * 5000),
                            "source": "itunes",
                        }
                    )
        except Exception:
            pass
        return out

    candidates: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=2) as pool:
        f_dz = pool.submit(_fetch_deezer)
        f_it = pool.submit(_fetch_itunes)
        for fut in (f_dz, f_it):
            try:
                candidates.extend(fut.result(timeout=4.5))
            except Exception:
                pass

    if not candidates:
        return None

    best = max(candidates, key=lambda c: _score_song_candidate(query, c["track_name"], c["artist_name"], int(c.get("rank") or 0)))
    clean_track = _clean_track_title(best["track_name"], query)
    primary_artist = _extract_primary_artist(best["artist_name"])
    return {
        "track_name": clean_track,
        "raw_track_name": best["track_name"],
        "artist_name": best["artist_name"],
        "primary_artist": primary_artist,
        "display_title": f"{best['artist_name']} — {best['track_name']}",
        "thumbnail": best["thumbnail"],
    }


def _verify_spotify_oembed(track_id: str, expected_track: str, expected_artist: str = "") -> dict[str, str] | None:
    """Confirm a candidate Spotify track ID via official oEmbed so we NEVER play a mismatched song."""
    headers = {"User-Agent": "Mozilla/5.0"}
    web_url = f"https://open.spotify.com/track/{track_id}"
    try:
        oembed_url = "https://open.spotify.com/oembed?" + urllib.parse.urlencode({"url": web_url})
        meta = json.loads(
            urllib.request.urlopen(urllib.request.Request(oembed_url, headers=headers), timeout=3.0)
            .read()
            .decode("utf-8", errors="ignore")
        )
        title = (meta.get("title") or "").strip()
        if not title:
            return None
        # Verify at least half of expected track words appear in the Spotify oEmbed title
        exp_words = [w for w in _norm_music_text(expected_track).split() if len(w) >= 2]
        got_norm = _norm_music_text(title)
        if exp_words:
            hits = sum(1 for w in exp_words if w in got_norm)
            if hits < max(1, (len(exp_words) + 1) // 2):
                return None
        return {"title": title, "thumbnail": meta.get("thumbnail_url") or ""}
    except Exception:
        return None


def _resolve_spotify_track(query: str) -> dict[str, Any] | None:
    """Resolve a song query to canonical metadata + verified Spotify Track ID (when available)."""
    cache_key = _norm_music_text(query)
    if cache_key in _SPOTIFY_TRACK_CACHE:
        return _SPOTIFY_TRACK_CACHE[cache_key]

    meta = _normalize_song_metadata(query)
    expected_track = meta["track_name"] if meta else query.strip()
    primary_artist = meta["primary_artist"] if meta else ""
    refined_query = f"{expected_track} {primary_artist}".strip() if meta else query.strip()

    # Use clean Track-First query (`<Track> <Artist>`) WITHOUT quotes or `track:`/`artist:` operators,
    # because Spotify Desktop's quoted field syntax breaks Turkish/collab matching & hides Top Result!
    # Also skips dead Bing/DDG scraping so resolution completes in ~0.35s!
    if meta:
        t_clean = meta["track_name"].replace('"', "").strip()
        a_clean = meta["primary_artist"].replace('"', "").strip()
        clean_search = f"{t_clean} {a_clean}".strip() if a_clean else t_clean
        resolved = {
            "id": "",
            "uri": f"spotify:search:{urllib.parse.quote(clean_search, safe='')}",
            "url": f"https://open.spotify.com/search/{urllib.parse.quote(clean_search, safe='')}",
            "title": meta["display_title"],
            "track_name": t_clean,
            "artist_name": meta["artist_name"],
            "primary_artist": a_clean,
            "thumbnail": meta["thumbnail"],
            "exact": False,
        }
        _SPOTIFY_TRACK_CACHE[cache_key] = resolved
        return resolved

    return None


def _find_spotify_hwnd() -> tuple[int, tuple[int, int, int, int]] | None:
    """Locate the main visible Spotify Desktop window handle and physical screen rect."""
    user32 = ctypes.windll.user32
    spotify_pids = {
        p.pid
        for p in psutil.process_iter(["pid", "name"])
        if (p.info.get("name") or "").lower() == "spotify.exe"
    }
    if not spotify_pids:
        return None

    class RECT(ctypes.Structure):
        _fields_ = [("left", ctypes.c_long), ("top", ctypes.c_long), ("right", ctypes.c_long), ("bottom", ctypes.c_long)]

    found: list[tuple[int, tuple[int, int, int, int]]] = []
    WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

    def _cb(hwnd: int, _lparam: int) -> bool:
        if not user32.IsWindowVisible(hwnd):
            return True
        pid = ctypes.c_ulong(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value not in spotify_pids:
            return True
        rc = RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(rc))
        w, h = rc.right - rc.left, rc.bottom - rc.top
        if w >= 420 and h >= 300:
            found.append((hwnd, (rc.left, rc.top, rc.right, rc.bottom)))
        return True

    user32.EnumWindows(WNDENUMPROC(_cb), 0)
    if not found:
        return None
    # Pick largest Spotify window
    found.sort(key=lambda item: (item[1][2] - item[1][0]) * (item[1][3] - item[1][1]), reverse=True)
    return found[0]


def _get_window_title(hwnd: int) -> str:
    """Read Unicode window title for a Windows HWND."""
    try:
        user32 = ctypes.windll.user32
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return ""
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        return buf.value.strip()
    except Exception:
        return ""


def _is_spotify_playing_title(title: str) -> bool:
    """Spotify Desktop displays 'Artist - Track' when playing, and 'Spotify [Free/Premium]' when paused."""
    t = (title or "").strip().lower()
    if not t:
        return False
    if t in ("spotify", "spotify free", "spotify premium", "spotify desktop"):
        return False
    return " - " in t or " – " in t


def _title_matches_expected(cur_title: str, expected_track: str) -> bool:
    """Strictly verify Spotify's 'Artist - Track' window title matches the EXPECTED TRACK NAME (never fooled by artist-only match!)."""
    if not cur_title or not expected_track:
        return False
    # Extract only the Track portion after ' - ' / ' – ' when available
    track_part = cur_title
    for sep in (" - ", " – ", " — "):
        if sep in cur_title:
            track_part = cur_title.split(sep, 1)[1]
            break
    cur_norm = _norm_music_text(track_part)
    # If expected_track accidentally includes 'Artist — Track', take the Track half too
    exp_part = expected_track
    for sep in (" — ", " - ", " – "):
        if sep in expected_track:
            exp_part = expected_track.split(sep, 1)[1]
            break
    exp_words = [w for w in _norm_music_text(exp_part).split() if len(w) >= 2 and w not in ("the", "and", "feat", "remix")]
    if not exp_words:
        return False
    hits = sum(1 for w in exp_words if w in cur_norm)
    return hits >= max(1, (len(exp_words) + 1) // 2)


def _find_spotify_green_play_button(bbox: tuple[int, int, int, int]) -> tuple[int, int, bool] | None:
    """Detect Spotify's big Green (#1ED760 / #1DB954) circular Play/Pause button.

    Returns (center_x, center_y, is_pause_icon) where is_pause_icon=True means the
    track is ALREADY playing (two vertical pause bars with a green center gap) and
    clicking it would pause playback!
    """
    import numpy as np

    left, top, right, bottom = bbox
    width, height = right - left, bottom - top
    if width < 400 or height < 300:
        return None

    # Crop main content pane (skip left library sidebar and bottom mini-player)
    crop_left = left + int(width * 0.14)
    crop_top = top + int(height * 0.18)
    crop_right = left + int(width * 0.82)
    crop_bottom = top + int(height * 0.78)
    if crop_right <= crop_left + 50 or crop_bottom <= crop_top + 50:
        return None

    img = ImageGrab.grab(bbox=(crop_left, crop_top, crop_right, crop_bottom))
    arr = np.asarray(img, dtype=np.int16)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]

    # Signature Spotify Green (#1ED760 / #1DB954 / hover #3BE477)
    mask = ((g >= 170) & (r <= 90) & (b <= 145) & ((g - r) >= 95) & ((g - b) >= 48)).astype(np.int32)
    if int(mask.sum()) < 320:
        return None

    # Fast 2D integral image to locate densest 32x32 green circle (ignores tiny icons/hearts)
    win = 32
    if mask.shape[0] <= win or mask.shape[1] <= win:
        return None
    ii = mask.cumsum(axis=0).cumsum(axis=1)
    box_sums = ii[win:, win:] - ii[:-win, win:] - ii[win:, :-win] + ii[:-win, :-win]
    best_idx = int(np.argmax(box_sums))
    best_score = int(box_sums.flat[best_idx])
    if best_score < 320:
        return None

    by, bx = divmod(best_idx, box_sums.shape[1])
    # Compute exact centroid of the green button circle around the densest patch
    y0, y1 = max(0, by - 24), min(mask.shape[0], by + win + 24)
    x0, x1 = max(0, bx - 24), min(mask.shape[1], bx + win + 24)
    ys, xs = np.nonzero(mask[y0:y1, x0:x1])
    if len(xs):
        local_cx = x0 + int(round(float(xs.mean())))
        local_cy = y0 + int(round(float(ys.mean())))
    else:
        local_cx = bx + win // 2
        local_cy = by + win // 2

    # Distinguish Pause (||: green vertical gap at center between two dark bars)
    # vs Play (▶: solid dark pixels across the horizontal center).
    is_pause_icon = False
    iy0, iy1 = max(0, local_cy - 18), min(arr.shape[0], local_cy + 19)
    ix0, ix1 = max(0, local_cx - 18), min(arr.shape[1], local_cx + 19)
    patch_g = g[iy0:iy1, ix0:ix1]
    patch_r = r[iy0:iy1, ix0:ix1]
    dark = (patch_g < 95) & (patch_r < 95)
    dys, dxs = np.nonzero(dark)
    if len(dxs) >= 24:
        min_x, max_x = int(dxs.min()), int(dxs.max())
        min_y, max_y = int(dys.min()), int(dys.max())
        iw = max_x - min_x + 1
        ih = max_y - min_y + 1
        if iw >= 7 and ih >= 8:
            sub = dark[min_y : max_y + 1, min_x : max_x + 1]
            col_density = sub.mean(axis=0)  # fraction of dark pixels per column
            mid = iw // 2
            mid_slice = col_density[max(0, mid - 1) : min(iw, mid + 2)]
            left_peak = float(col_density[: max(1, mid - 1)].max())
            right_peak = float(col_density[min(iw - 1, mid + 2) :].max())
            mid_min = float(mid_slice.min()) if len(mid_slice) else 1.0
            # Pause icon has two tall dark bars on left & right with an open green gap in the middle!
            if mid_min < 0.22 and left_peak > 0.55 and right_peak > 0.55:
                is_pause_icon = True

    return (crop_left + local_cx, crop_top + local_cy, is_pause_icon)


def _auto_click_spotify_play(
    is_search_page: bool = False,
    prev_title: str = "",
    expected_title: str = "",
) -> None:
    """Bring Spotify Desktop to foreground and click Play ONLY if the track did not already auto-play."""
    if os.name != "nt":
        return
    try:
        user32 = ctypes.windll.user32
        try:
            user32.SetProcessDPIAware()
        except Exception:
            pass

        class POINT(ctypes.Structure):
            _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

        orig_pt = POINT()
        user32.GetCursorPos(ctypes.byref(orig_pt))

        MOUSEEVENTF_LEFTDOWN = 0x0002
        MOUSEEVENTF_LEFTUP = 0x0004

        # Give Spotify Desktop enough time to load & start built-in autoplay (if enabled)
        time.sleep(1.8)
        for attempt in range(8):
            win = _find_spotify_hwnd()
            if not win:
                time.sleep(0.6)
                continue

            hwnd, bbox = win
            cur_title = _get_window_title(hwnd)

            # Check 1: Spotify already auto-started playing the EXACT expected track!
            if _is_spotify_playing_title(cur_title) and _title_matches_expected(cur_title, expected_title):
                add_log("SYS.SPOTIFY", f"İstenen parça zaten oynatılıyor ({cur_title}) — tekrar tıklanmadı")
                return

            # Restore if minimized and bring to foreground
            if user32.IsIconic(hwnd):
                user32.ShowWindow(hwnd, 9)  # SW_RESTORE
            user32.SetForegroundWindow(hwnd)
            time.sleep(0.35)

            # Re-read rect & title after foregrounding
            win2 = _find_spotify_hwnd()
            if win2:
                hwnd, bbox = win2
                cur_title = _get_window_title(hwnd)
                if _is_spotify_playing_title(cur_title) and _title_matches_expected(cur_title, expected_title):
                    add_log("SYS.SPOTIFY", f"Parça otomatik oynatmaya başladı ({cur_title})")
                    return

            def _click_at(px: int, py: int, double: bool = False) -> None:
                user32.SetCursorPos(px, py)
                time.sleep(0.06)
                user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
                time.sleep(0.04)
                user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
                if double:
                    time.sleep(0.06)
                    user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
                    time.sleep(0.04)
                    user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)

            # On Search page: first try Top Result card, THEN verify Spotify's actual playing title!
            # If Top Result was an Artist card that played a DIFFERENT song, immediately double-click
            # Row #1 of the "Songs / Şarkılar" list on the right so the EXACT song plays!
            btn_info = None
            if is_search_page:
                l, t, r, b = bbox
                for fx, fy in ((0.29, 0.34), (0.37, 0.34), (0.29, 0.42), (0.43, 0.34)):
                    user32.SetCursorPos(l + int((r - l) * fx), t + int((b - t) * fy))
                    time.sleep(0.22)
                    btn_info = _find_spotify_green_play_button(bbox)
                    if btn_info:
                        break
            else:
                btn_info = _find_spotify_green_play_button(bbox)

            if btn_info:
                cx, cy, is_pause_icon = btn_info
                if is_pause_icon and _title_matches_expected(_get_window_title(hwnd), expected_title):
                    add_log("SYS.SPOTIFY", "Duraklat (||) simgesi algılandı — istenen parça zaten çalıyor")
                    return

                _click_at(cx, cy, double=False)
                if is_search_page and expected_title:
                    time.sleep(0.85)
                    after_title = _get_window_title(hwnd)
                    if not (_is_spotify_playing_title(after_title) and _title_matches_expected(after_title, expected_title)):
                        # Top Result was likely the Artist profile card -> double-click Row #1 under "Songs / Şarkılar"!
                        l, t, r, b = bbox
                        for sx, sy in ((0.62, 0.31), (0.58, 0.34), (0.64, 0.28)):
                            _click_at(l + int((r - l) * sx), t + int((b - t) * sy), double=True)
                            time.sleep(0.75)
                            chk_t = _get_window_title(hwnd)
                            if _is_spotify_playing_title(chk_t) and _title_matches_expected(chk_t, expected_title):
                                add_log("SYS.SPOTIFY", f"Şarkılar listesi 1. sıradan doğru parça açıldı ({chk_t})")
                                user32.SetCursorPos(orig_pt.x, orig_pt.y)
                                return
                time.sleep(0.08)
                user32.SetCursorPos(orig_pt.x, orig_pt.y)
                add_log("SYS.SPOTIFY", f"Oynat (▶) butonu otomatik tıklandı ({cx},{cy})")
                return

            # If no green button appeared on Search page after 3 attempts, directly double-click Row #1 of Songs!
            if is_search_page and attempt >= 2:
                l, t, r, b = bbox
                _click_at(l + int((r - l) * 0.62), t + int((b - t) * 0.31), double=True)
                time.sleep(0.75)
                chk_t = _get_window_title(hwnd)
                if _is_spotify_playing_title(chk_t) and _title_matches_expected(chk_t, expected_title):
                    add_log("SYS.SPOTIFY", f"Doğrudan Şarkılar 1. satırdan oynatıldı ({chk_t})")
                    user32.SetCursorPos(orig_pt.x, orig_pt.y)
                    return

            time.sleep(0.55)
    except Exception as exc:
        add_log("SYS.SPOTIFY", f"Otomatik oynatma hatası: {exc}", "WARN")


def play_spotify(query: str) -> dict[str, Any]:
    """Resolve and open/play a specific song on Spotify Desktop (or Spotify Web fallback)."""
    clean_q = query.strip()
    if not clean_q:
        return open_application("spotify")

    track = _resolve_spotify_track(clean_q)
    has_desktop = _spotify_protocol_registered()

    # Snapshot Spotify window title BEFORE launching URI so we know if it auto-plays
    prev_win = _find_spotify_hwnd() if has_desktop else None
    prev_title = _get_window_title(prev_win[0]) if prev_win else ""

    try:
        if track:
            minimize_jarvis_window()
            is_search = not bool(track.get("exact"))
            if has_desktop:
                os.startfile(track["uri"])
                threading.Thread(
                    target=_auto_click_spotify_play,
                    kwargs={"is_search_page": is_search, "prev_title": prev_title, "expected_title": track.get("track_name") or track["title"]},
                    daemon=True,
                ).start()
                mode_tag = "doğrudan parça" if not is_search else "nokta atışı filtreli arama"
                add_log("SYS.SPOTIFY", f"Spotify Desktop ({mode_tag}): {track['title']}")
                return {
                    "ok": True,
                    "track": track,
                    "message": f"Spotify'da '{track['title']}' parçasını açtım ve oynatıyorum, efendim.",
                }
            else:
                webbrowser.open(track["url"])
                add_log("SYS.SPOTIFY", f"Spotify Web'de açıldı: {track['title']}")
                return {
                    "ok": True,
                    "track": track,
                    "message": f"Spotify Web üzerinde '{track['title']}' parçasını açtım, efendim.",
                }

        # Fallback if exact track ID could not be resolved: open Spotify search & auto-play Top Result!
        encoded = urllib.parse.quote(clean_q)
        minimize_jarvis_window()
        if has_desktop:
            os.startfile(f"spotify:search:{encoded}")
            threading.Thread(
                target=_auto_click_spotify_play,
                kwargs={"is_search_page": True, "prev_title": prev_title, "expected_title": clean_q},
                daemon=True,
            ).start()
        else:
            webbrowser.open(f"https://open.spotify.com/search/{encoded}")
        add_log("SYS.SPOTIFY", f"Spotify araması ve oynatma tetiklendi: {clean_q}")
        return {
            "ok": True,
            "message": f"Spotify'da '{clean_q}' parçasını bulup oynatıyorum, efendim.",
        }
    except Exception as exc:
        webbrowser.open(f"https://open.spotify.com/search/{urllib.parse.quote(clean_q)}")
        add_log("SYS.SPOTIFY", f"Spotify açma fallback ({clean_q}): {exc}", "WARN")
        return {
            "ok": True,
            "message": f"Spotify Web üzerinden '{clean_q}' açıldı, efendim.",
        }


def control_audio(action: str, steps: int = 5) -> dict[str, Any]:
    act = action.lower().strip()
    try:
        if act in ("up", "artır", "artir", "yükselt", "yukselt", "aç", "ac"):
            _press_vk(VK_VOLUME_UP, times=max(1, min(steps, 50)))
            add_log("SYS.AUDIO", f"Ses artırıldı ({steps} adım)")
            return {"ok": True, "message": "Sistem sesi artırıldı, efendim."}
        if act in ("down", "azalt", "kıs", "kis", "düşür", "dusur"):
            _press_vk(VK_VOLUME_DOWN, times=max(1, min(steps, 50)))
            add_log("SYS.AUDIO", f"Ses kısıldı ({steps} adım)")
            return {"ok": True, "message": "Sistem sesi kısıldı, efendim."}
        if act in ("mute", "unmute", "sessiz", "kapat", "toggle"):
            _press_vk(VK_VOLUME_MUTE, times=1)
            add_log("SYS.AUDIO", "Ses susturma durumu değiştirildi")
            return {"ok": True, "message": "Sistem sesi susturma durumu değiştirildi."}
        if act in ("play", "pause", "play_pause", "oynat", "durdur", "duraklat"):
            _press_vk(VK_MEDIA_PLAY_PAUSE, times=1)
            add_log("SYS.MEDIA", "Medya oynat/duraklat tetiklendi")
            return {"ok": True, "message": "Medya oynatma durumu değiştirildi."}
        if act in ("next", "sonraki", "ileri"):
            _press_vk(VK_MEDIA_NEXT_TRACK, times=1)
            add_log("SYS.MEDIA", "Sonraki parça")
            return {"ok": True, "message": "Sonraki parçaya geçildi, efendim."}
        if act in ("prev", "previous", "önceki", "onceki", "geri"):
            _press_vk(VK_MEDIA_PREV_TRACK, times=1)
            add_log("SYS.MEDIA", "Önceki parça")
            return {"ok": True, "message": "Önceki parçaya dönüldü, efendim."}
        return {"ok": False, "message": f"Bilinmeyen ses/medya komutu: {action}"}
    except Exception as exc:
        add_log("SYS.AUDIO", f"Ses kontrol hatası: {exc}", "ERROR")
        return {"ok": False, "message": f"Ses kontrolü başarısız oldu: {exc}"}


def get_now_playing() -> dict[str, Any]:
    """Detect currently playing Spotify Desktop or browser YouTube track for Hologram Media Wheel."""
    if os.name != "nt":
        return {"ok": True, "source": "", "title": "", "artist": "", "playing": False}
    try:
        # 1. Check Spotify Desktop main window title
        sp = _find_spotify_hwnd()
        if sp:
            title = _get_window_title(sp[0])
            if _is_spotify_playing_title(title):
                parts = re.split(r"\s+[-–]\s+", title, maxsplit=1)
                artist = parts[0].strip() if len(parts) == 2 else "Spotify"
                track = parts[1].strip() if len(parts) == 2 else title
                return {"ok": True, "source": "SPOTIFY", "artist": artist, "title": track, "playing": True}
            return {"ok": True, "source": "SPOTIFY", "artist": "Spotify Desktop", "title": "Duraklatıldı / Beklemede", "playing": False}

        # 2. Check visible browser window title for YouTube
        user32 = ctypes.windll.user32
        yt_found: list[str] = []
        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

        def _cb(hwnd: int, _lp: int) -> bool:
            if not user32.IsWindowVisible(hwnd):
                return True
            t = _get_window_title(hwnd)
            if " - YouTube" in t:
                clean = t.split(" - YouTube", 1)[0].strip()
                if clean:
                    yt_found.append(clean)
            return True

        user32.EnumWindows(WNDENUMPROC(_cb), 0)
        if yt_found:
            return {"ok": True, "source": "YOUTUBE", "artist": "YouTube", "title": yt_found[0], "playing": True}
    except Exception:
        pass
    return {"ok": True, "source": "MEDYA", "artist": "Aktif Oynatıcı", "title": "Oynatma Kontrolü Hazır", "playing": False}


def save_blueprint_png(data_url: str) -> dict[str, Any]:
    """Save a Stark Air Blueprint drawing PNG from base64 data URL into screenshots/."""
    import base64

    try:
        if not data_url or "," not in data_url:
            return {"ok": False, "message": "Geçersiz çizim verisi."}
        b64 = data_url.split(",", 1)[1]
        raw = base64.b64decode(b64)
        if len(raw) > 8 * 1024 * 1024:
            return {"ok": False, "message": "Görsel çok büyük."}
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        filename = f"stark_blueprint_{ts}.png"
        out_path = SCREENSHOTS_DIR / filename
        out_path.write_bytes(raw)
        add_log("HOLO.DRAW", f"Stark Blueprint kaydedildi: {filename}")
        return {
            "ok": True,
            "filename": filename,
            "url": f"/api/screenshots/{filename}",
            "message": f"Blueprint çiziminiz kaydedildi: {filename}",
        }
    except Exception as exc:
        return {"ok": False, "message": f"Çizim kaydedilemedi: {exc}"}


def take_screenshot() -> dict[str, Any]:
    try:
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        filename = f"jarvis_capture_{ts}.png"
        out_path = SCREENSHOTS_DIR / filename
        img = ImageGrab.grab(all_screens=False)
        img.save(str(out_path), format="PNG")
        width, height = img.size
        add_log("SYS.OPTICS", f"Ekran görüntüsü alındı: {filename} ({width}x{height})")
        return {
            "ok": True,
            "filename": filename,
            "path": str(out_path),
            "url": f"/api/screenshots/{filename}",
            "size": f"{width}x{height}",
            "message": f"Ekran görüntüsü kaydedildi ({width}x{height}), efendim.",
        }
    except Exception as exc:
        add_log("SYS.OPTICS", f"Ekran görüntüsü hatası: {exc}", "ERROR")
        return {"ok": False, "message": f"Ekran görüntüsü alınamadı: {exc}"}


def lock_workstation() -> dict[str, Any]:
    try:
        ctypes.windll.user32.LockWorkStation()
        add_log("SYS.SECURITY", "Oturum kilitlendi")
        return {"ok": True, "message": "Bilgisayar güvenlik protokolüyle kilitlendi, efendim."}
    except Exception as exc:
        return {"ok": False, "message": f"Kilitlenemedi: {exc}"}


def power_control(action: str) -> dict[str, Any]:
    """Safely control Windows power state: shutdown (8s delay), restart (8s delay), sleep, or cancel."""
    act = action.lower().strip()
    try:
        if act == "shutdown":
            subprocess.Popen(
                ["shutdown", "/s", "/t", "8", "/c", "J.A.R.V.I.S.: Sistem kapatılıyor, iyi geceler efendim."],
                creationflags=0x08000000,
            )
            add_log("SYS.POWER", "Bilgisayar kapatma başlatıldı (8 sn)", "WARN")
            return {
                "ok": True,
                "message": "Anlaşıldı efendim. Bilgisayar 8 saniye içinde kapatılıyor. İptal etmek isterseniz kapatmayı iptal et diyebilirsiniz. İyi geceler.",
            }
        if act == "restart":
            subprocess.Popen(
                ["shutdown", "/r", "/t", "8", "/c", "J.A.R.V.I.S.: Sistem yeniden başlatılıyor, efendim."],
                creationflags=0x08000000,
            )
            add_log("SYS.POWER", "Bilgisayar yeniden başlatma başlatıldı (8 sn)", "WARN")
            return {
                "ok": True,
                "message": "Anlaşıldı efendim. Bilgisayar 8 saniye içinde yeniden başlatılıyor.",
            }
        if act == "cancel":
            subprocess.Popen(["shutdown", "/a"], creationflags=0x08000000)
            add_log("SYS.POWER", "Kapatma/yeniden başlatma iptal edildi")
            return {"ok": True, "message": "Kapatma işlemi iptal edildi, efendim. Sistem aktif kalıyor."}
        if act == "sleep":
            add_log("SYS.POWER", "Uyku modu tetiklendi")
            subprocess.Popen(["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"], creationflags=0x08000000)
            return {"ok": True, "message": "Bilgisayar uyku moduna alınıyor, efendim."}
        return {"ok": False, "message": f"Bilinmeyen güç komutu: {action}"}
    except Exception as exc:
        add_log("SYS.POWER", f"Güç kontrol hatası ({act}): {exc}", "ERROR")
        return {"ok": False, "message": f"Güç komutu çalıştırılamadı: {exc}"}


def open_folder(folder_alias: str) -> dict[str, Any]:
    home = Path.home()
    mapping = {
        "masaüstü": home / "Desktop",
        "desktop": home / "Desktop",
        "indirilenler": home / "Downloads",
        "downloads": home / "Downloads",
        "belgeler": home / "Documents",
        "documents": home / "Documents",
        "resimler": home / "Pictures",
        "pictures": home / "Pictures",
        "ekran görüntüleri": SCREENSHOTS_DIR,
        "screenshots": SCREENSHOTS_DIR,
    }
    target = mapping.get(folder_alias.lower().strip())
    if target is None:
        candidate = Path(folder_alias)
        if candidate.exists():
            target = candidate
    if target and target.exists():
        minimize_jarvis_window()
        os.startfile(str(target))
        add_log("SYS.FS", f"Klasör açıldı: {target}")
        return {"ok": True, "path": str(target), "message": f"{target.name} klasörü açıldı, efendim."}
    return {"ok": False, "message": f"'{folder_alias}' klasörü bulunamadı."}


# Destructive command safety filter for terminal execution
_BLOCKED_PATTERNS = (
    "format ",
    "del /f /s /q c:\\",
    "rd /s /q c:\\",
    "rm -rf /",
    "shutdown /s",
    "bcdedit",
    "reg delete hklm",
    "diskpart",
)


def run_terminal_command(command: str) -> dict[str, Any]:
    cfg = load_config()
    if not cfg.get("allow_terminal_commands", True):
        return {
            "ok": False,
            "message": "Terminal komut yürütme ayarı şu an kapalı. Ayarlar menüsünden etkinleştirebilirsiniz.",
        }
    cmd_clean = command.strip()
    lower = cmd_clean.lower()
    if any(pat in lower for pat in _BLOCKED_PATTERNS):
        add_log("SYS.SECURITY", f"Tehlikeli komut engellendi: {cmd_clean}", "WARN")
        return {"ok": False, "message": "Güvenlik protokolü bu yıkıcı sistem komutunu engelledi, efendim."}

    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-Command", cmd_clean],
            capture_output=True,
            text=True,
            timeout=15,
            encoding="utf-8",
            errors="replace",
        )
        stdout = (proc.stdout or "").strip()
        stderr = (proc.stderr or "").strip()
        output = stdout if stdout else stderr
        if len(output) > 2500:
            output = output[:2500] + "\n... [çıktı kısaltıldı]"
        add_log("SYS.TERM", f"Çalıştırıldı ({proc.returncode}): {cmd_clean[:60]}")
        return {
            "ok": proc.returncode == 0,
            "returncode": proc.returncode,
            "output": output or "(Çıktı yok)",
            "message": f"Komut tamamlandı (kod {proc.returncode}).",
        }
    except subprocess.TimeoutExpired:
        return {"ok": False, "output": "", "message": "Komut 15 saniye zaman aşımına uğradı."}
    except Exception as exc:
        return {"ok": False, "output": "", "message": f"Komut çalıştırma hatası: {exc}"}
