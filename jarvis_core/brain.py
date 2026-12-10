"""Hybrid J.A.R.V.I.S. Intelligence Engine: Gemini / OpenAI Function Calling + Built-in Local NLU."""
from __future__ import annotations

import json
import random
import re
import urllib.error
import urllib.request
from datetime import datetime
from typing import Any

from .config import load_config
from .local_chat import generate_local_reply
from .database import (
    add_log,
    add_message,
    add_note,
    add_task,
    add_timer,
    list_messages,
    list_notes,
    list_tasks,
    list_timers,
)
from .system_control import (
    control_audio,
    control_brightness,
    control_window,
    get_telemetry,
    launch_steam_game,
    list_steam_games,
    lock_workstation,
    minimize_jarvis_window,
    open_application,
    open_folder,
    open_web_search,
    play_spotify,
    play_youtube,
    power_control,
    run_terminal_command,
    take_screenshot,
)
from .tools import evaluate_math, get_news, get_weather, search_knowledge, translate_text

TR_DAYS = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"]
TR_MONTHS = [
    "",
    "Ocak",
    "Şubat",
    "Mart",
    "Nisan",
    "Mayıs",
    "Haziran",
    "Temmuz",
    "Ağustos",
    "Eylül",
    "Ekim",
    "Kasım",
    "Aralık",
]


def _normalize_tr(text: str) -> str:
    return text.strip().replace("İ", "i").lower().replace("\u0307", "").replace("ı", "i")


_OLLAMA_CACHE = {"ts": 0.0, "alive": False}


def _ollama_is_running(cfg: dict[str, Any]) -> bool:
    # Fast cached check (60s TTL, only when explicitly needed — avoids Windows 2s TCP refused stall)
    import time

    now = time.time()
    if now - _OLLAMA_CACHE["ts"] < 60.0:
        return bool(_OLLAMA_CACHE["alive"])
    url = (cfg.get("ollama_url") or "http://127.0.0.1:11434").rstrip("/") + "/api/tags"
    alive = False
    try:
        with urllib.request.urlopen(url, timeout=0.18) as r:
            alive = r.status == 200
    except Exception:
        alive = False
    _OLLAMA_CACHE["ts"] = now
    _OLLAMA_CACHE["alive"] = alive
    return alive


def _active_provider(cfg: dict[str, Any]) -> str:
    pref = cfg.get("ai_provider", "auto")
    has_gemini = bool((cfg.get("gemini_api_key") or "").strip())
    has_groq = bool((cfg.get("groq_api_key") or "").strip())
    has_openai = bool((cfg.get("openai_api_key") or "").strip())
    if pref == "offline":
        return "offline"
    if pref == "gemini":
        return "gemini" if has_gemini else "offline"
    if pref == "groq":
        return "groq" if has_groq else "offline"
    if pref == "openai":
        return "openai" if has_openai else "offline"
    if pref == "ollama":
        return "ollama" if _ollama_is_running(cfg) else "offline"
    # auto priority (skip slow Ollama port probing unless user explicitly selects ollama)
    if has_gemini:
        return "gemini"
    if has_groq:
        return "groq"
    if has_openai:
        return "openai"
    return "offline"


def get_brain_status() -> dict[str, Any]:
    cfg = load_config()
    active = _active_provider(cfg)
    model = None
    if active == "gemini":
        model = cfg.get("gemini_model", "gemini-3.5-flash-lite")
    elif active == "groq":
        model = cfg.get("groq_model", "llama-3.3-70b-versatile")
    elif active == "openai":
        model = cfg.get("openai_model", "gpt-4o-mini")
    elif active == "ollama":
        model = cfg.get("ollama_model", "qwen2.5:3b")
    else:
        model = "JARVIS-CORE-MARK-VII"
    return {"provider": active, "model": model}


# ---- Unified Tool Dispatcher (used by both LLM function calling and local NLU) ----
def execute_tool(name: str, args: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config()
    if name == "open_app":
        res = open_application(str(args.get("app_name", "")))
        return {"tool": name, "result": res}
    if name == "launch_steam_game":
        res = launch_steam_game(str(args.get("game_name", "")))
        return {"tool": name, "result": res}
    if name == "list_steam_games":
        games = list_steam_games()
        if not games:
            return {"tool": name, "result": {"ok": False, "games": [], "message": "Bilgisayarda yüklü Steam oyunu bulunamadı, efendim."}}
        names = ", ".join(g["name"] for g in games[:15])
        more = f" (+{len(games) - 15} oyun daha)" if len(games) > 15 else ""
        return {
            "tool": name,
            "result": {
                "ok": True,
                "games": games,
                "message": f"Steam kütüphanenizde {len(games)} yüklü oyun bulundu, efendim: {names}{more}.",
            },
        }
    if name == "web_search":
        res = open_web_search(str(args.get("query", "")), str(args.get("engine", "google")))
        return {"tool": name, "result": res}
    if name == "play_spotify":
        res = play_spotify(str(args.get("query", "")))
        card = {"type": "spotify", "data": res["track"]} if res.get("track") else None
        return {"tool": name, "result": res, "card": card}
    if name == "play_youtube":
        res = play_youtube(str(args.get("query", "")), latest=bool(args.get("latest", False)))
        card = {"type": "youtube", "data": res["video"]} if res.get("video") else None
        return {"tool": name, "result": res, "card": card}
    if name == "translate_text":
        res = translate_text(str(args.get("text", "")), str(args.get("target_lang", "en")))
        return {"tool": name, "result": res}
    if name == "brightness_control":
        res = control_brightness(str(args.get("action", "up")), args.get("level"))
        return {"tool": name, "result": res}
    if name == "window_control":
        res = control_window(str(args.get("action", "desktop")))
        return {"tool": name, "result": res}
    if name == "audio_control":
        res = control_audio(str(args.get("action", "mute")), int(args.get("steps", 5)))
        return {"tool": name, "result": res}
    if name == "take_screenshot":
        res = take_screenshot()
        return {"tool": name, "result": res, "card": {"type": "screenshot", "data": res} if res.get("ok") else None}
    if name == "get_system_status":
        t = get_telemetry()
        return {"tool": name, "result": t, "card": {"type": "telemetry", "data": t}}
    if name == "get_weather":
        city = str(args.get("city") or cfg.get("city") or "Istanbul")
        res = get_weather(city)
        return {"tool": name, "result": res, "card": {"type": "weather", "data": res} if res.get("ok") else None}
    if name == "get_news":
        res = get_news(str(args.get("topic", "")), int(args.get("limit", 5)))
        return {"tool": name, "result": res, "card": {"type": "news", "data": res} if res.get("ok") else None}
    if name == "search_knowledge":
        res = search_knowledge(str(args.get("query", "")))
        return {"tool": name, "result": res, "card": {"type": "wiki", "data": res} if res.get("ok") else None}
    if name == "calculate_math":
        res = evaluate_math(str(args.get("expression", "")))
        return {"tool": name, "result": res}
    if name == "add_note":
        note = add_note(str(args.get("content", "")), str(args.get("title", "")))
        add_log("MEM.NOTE", f"Not eklendi: {note['title']}")
        return {"tool": name, "result": {"ok": True, "note": note}, "refresh": ["notes"]}
    if name == "list_notes":
        notes = list_notes(10)
        return {"tool": name, "result": {"ok": True, "notes": notes}}
    if name == "add_task":
        task = add_task(str(args.get("title", "")), str(args.get("priority", "normal")))
        add_log("MEM.TASK", f"Görev eklendi: {task['title']}")
        return {"tool": name, "result": {"ok": True, "task": task}, "refresh": ["tasks"]}
    if name == "list_tasks":
        tasks = list_tasks(15)
        return {"tool": name, "result": {"ok": True, "tasks": tasks}}
    if name == "add_timer":
        secs = int(args.get("duration_seconds", 60))
        label = str(args.get("label", "Zamanlayıcı"))
        timer = add_timer(label, secs)
        add_log("MEM.TIMER", f"Zamanlayıcı kuruldu: {label} ({secs}sn)")
        return {"tool": name, "result": {"ok": True, "timer": timer}, "refresh": ["timers"]}
    if name == "open_folder":
        res = open_folder(str(args.get("folder", "")))
        return {"tool": name, "result": res}
    if name == "run_terminal":
        res = run_terminal_command(str(args.get("command", "")))
        return {
            "tool": name,
            "result": res,
            "card": {"type": "terminal", "data": {"command": args.get("command", ""), **res}},
        }
    if name == "lock_pc":
        res = lock_workstation()
        return {"tool": name, "result": res}
    if name == "power_control":
        res = power_control(str(args.get("action", "shutdown")))
        return {"tool": name, "result": res}
    if name == "set_hud_mode":
        mode = str(args.get("mode", "cyan"))
        add_log("HUD.PROTO", f"HUD protokolü değiştirildi: {mode.upper()}")
        return {"tool": name, "result": {"ok": True, "mode": mode}, "hud_mode": mode}
    if name == "control_hologram":
        action = str(args.get("action", "open_hologram"))
        add_log("HUD.HOLO", f"Hologram atölyesi komutu: {action}")
        return {"tool": name, "result": {"ok": True, "action": action}, "ui_action": action}
    return {"tool": name, "result": {"ok": False, "message": f"Bilinmeyen araç: {name}"}}


# ---- Tool Schemas for Gemini & OpenAI ----
TOOL_DEFINITIONS = [
    {
        "name": "open_app",
        "description": "Windows bilgisayarda bir uygulama veya web sitesi açar (ör: chrome, vscode, notepad, hesap makinesi, spotify, discord, youtube, terminal, ayarlar, steam).",
        "parameters": {
            "type": "object",
            "properties": {"app_name": {"type": "string", "description": "Uygulama adı veya URL"}},
            "required": ["app_name"],
        },
    },
    {
        "name": "launch_steam_game",
        "description": "Bilgisayarda yüklü olan bir Steam oyununu (ör: CS2, GTA 5, ETS 2, Rust, RDR2, Witcher 3) doğrudan Steam üzerinden başlatır.",
        "parameters": {
            "type": "object",
            "properties": {"game_name": {"type": "string", "description": "Başlatılacak Steam oyununun adı veya kısaltması"}},
            "required": ["game_name"],
        },
    },
    {
        "name": "web_search",
        "description": "Tarayıcıda Google, YouTube, GitHub veya Google Haritalar araması açar.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Aranacak ifade"},
                "engine": {"type": "string", "enum": ["google", "youtube", "maps", "github"]},
            },
            "required": ["query"],
        },
    },
    {
        "name": "play_spotify",
        "description": "Spotify üzerinde istenen şarkıyı veya sanatçıyı doğrudan bulup açar ve çalar.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Şarkı ve/veya sanatçı adı"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "play_youtube",
        "description": "YouTube üzerinde istenen videoyu veya bir kanalın en son videosunu doğrudan açar.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Kanal adı veya video konusu"},
                "latest": {"type": "boolean", "description": "Kanalın en son yüklenen videosu isteniyorsa true"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "translate_text",
        "description": "Metni istenen dile (en, tr, de, fr, es) anında çevirir.",
        "parameters": {
            "type": "object",
            "properties": {
                "text": {"type": "string"},
                "target_lang": {"type": "string", "enum": ["en", "tr", "de", "fr", "es"]},
            },
            "required": ["text"],
        },
    },
    {
        "name": "audio_control",
        "description": "Windows sistem sesini ve medya oynatımını kontrol eder.",
        "parameters": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["up", "down", "mute", "play_pause", "next", "prev"]},
                "steps": {"type": "integer", "description": "Ses artırma/kısma adımı (1-20)"},
            },
            "required": ["action"],
        },
    },
    {
        "name": "take_screenshot",
        "description": "Anlık ekran görüntüsü alır ve kaydeder.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "get_system_status",
        "description": "Bilgisayarın anlık CPU, RAM, Disk, Batarya, Ağ ve çalışma süresi verilerini getirir.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "get_weather",
        "description": "Belirtilen şehir için canlı hava durumu bilgisini getirir.",
        "parameters": {
            "type": "object",
            "properties": {"city": {"type": "string", "description": "Şehir adı (ör: Istanbul, Ankara, Izmir)"}},
        },
    },
    {
        "name": "get_news",
        "description": "Türkiye gündeminden veya belirli bir konudan son dakika haber başlıklarını getirir.",
        "parameters": {
            "type": "object",
            "properties": {"topic": {"type": "string", "description": "İsteğe bağlı konu (ör: teknoloji, yapay zeka, spor)"}},
        },
    },
    {
        "name": "search_knowledge",
        "description": "Wikipedia üzerinden kısa ansiklopedik bilgi arar.",
        "parameters": {
            "type": "object",
            "properties": {"query": {"type": "string", "description": "Araştırılacak kavram veya kişi"}},
            "required": ["query"],
        },
    },
    {
        "name": "add_note",
        "description": "Kullanıcının kişisel not defterine yeni not kaydeder.",
        "parameters": {
            "type": "object",
            "properties": {
                "content": {"type": "string", "description": "Not içeriği"},
                "title": {"type": "string", "description": "İsteğe bağlı kısa başlık"},
            },
            "required": ["content"],
        },
    },
    {
        "name": "add_task",
        "description": "Görev listesine yeni bir yapılacak iş ekler.",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string", "description": "Görev açıklaması"},
                "priority": {"type": "string", "enum": ["low", "normal", "high"]},
            },
            "required": ["title"],
        },
    },
    {
        "name": "add_timer",
        "description": "Geri sayım zamanlayıcısı veya hatırlatıcı başlatır.",
        "parameters": {
            "type": "object",
            "properties": {
                "duration_seconds": {"type": "integer", "description": "Saniye cinsinden süre"},
                "label": {"type": "string", "description": "Zamanlayıcı etiketi"},
            },
            "required": ["duration_seconds"],
        },
    },
    {
        "name": "open_folder",
        "description": "Masaüstü, İndirilenler, Belgeler, Resimler veya Ekran Görüntüleri klasörünü açar.",
        "parameters": {
            "type": "object",
            "properties": {"folder": {"type": "string"}},
            "required": ["folder"],
        },
    },
    {
        "name": "run_terminal",
        "description": "Güvenli bir PowerShell/Windows tanılama komutu çalıştırır (ör: ipconfig, whoami, get-date).",
        "parameters": {
            "type": "object",
            "properties": {"command": {"type": "string"}},
            "required": ["command"],
        },
    },
    {
        "name": "set_hud_mode",
        "description": "J.A.R.V.I.S. HUD renk/protokol modunu değiştirir (cyan: normal, amber: altın/analiz, combat: kırmızı savaş/parti protokolü).",
        "parameters": {
            "type": "object",
            "properties": {"mode": {"type": "string", "enum": ["cyan", "amber", "combat"]}},
            "required": ["mode"],
        },
    },
    {
        "name": "control_hologram",
        "description": "Stark Hologram Atölyesi sekmelerini (3D küre, havada PC kontrolü, canlı haberler, canlı finans/döviz, havada çizim, hologram medya çarkı) açar, kapatır veya yönetir.",
        "parameters": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["open_hologram", "open_pc_gesture", "open_news_hologram", "open_finance_hologram", "open_draw_hologram", "open_media_hologram", "open_weather_hologram", "open_globe_hologram", "open_armor_hologram", "close_hologram", "hologram_spawn", "hologram_merge", "hologram_split"],
                }
            },
            "required": ["action"],
        },
    },
    {
        "name": "power_control",
        "description": "Windows bilgisayarı kapatır (shutdown), yeniden başlatır (restart), uyku moduna alır (sleep) veya bekleyen kapatmayı iptal eder (cancel).",
        "parameters": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["shutdown", "restart", "sleep", "cancel"]}
            },
            "required": ["action"],
        },
    },
]


def _system_prompt(cfg: dict[str, Any]) -> str:
    user_name = cfg.get("user_name") or "Efendim"
    now = datetime.now()
    date_str = f"{now.day} {TR_MONTHS[now.month]} {now.year}, {TR_DAYS[now.weekday()]} {now.strftime('%H:%M')}"
    return (
        "Sen Tony Stark'ın efsanevi yapay zeka asistanı J.A.R.V.I.S.'sin (Just A Rather Very Intelligent System). "
        f"Kullanıcıya nazik, zeki, kendinden emin, hafif ince esprili ve özlü bir şekilde hitap et (hitap: '{user_name}'). "
        "Türkçe konuşulan mesajlara doğal ve akıcı Türkçe ile, İngilizce mesajlara İngilizce ile yanıt ver. "
        "Yanıtların çok seri, özlü ve 1-2 kısa cümlelik olsun (kullanıcı uzun detay istemedikçe paragraf yazma; sesli okununca hızlı ve doğal aksın). "
        "Bilgisayar kontrolü, uygulama açma, ekran görüntüsü, ses/medya, hava durumu, haber, not, görev, zamanlayıcı, sistem durumu veya terminal komutu istendiğinde mutlaka uygun aracı (tool) çağır. "
        f"Şu anki yerel tarih ve saat: {date_str}."
    )


def _format_duration_tr(seconds: int) -> str:
    hrs, rem = divmod(seconds, 3600)
    mins, secs = divmod(rem, 60)
    parts = []
    if hrs:
        parts.append(f"{hrs} saat")
    if mins:
        parts.append(f"{mins} dakika")
    if secs or not parts:
        parts.append(f"{secs} saniye")
    return " ".join(parts)


def _clean_polite_tr(text: str) -> str:
    """Convert polite Turkish spoken requests ('açar mısın', 'çalar mısın', 'lütfen bana...') to direct command form."""
    s = text.strip().rstrip("?!.").strip()
    s = re.sub(r"^(?:hey\s+)?(?:jarvis|carvis)\s*[,.:;-]?\s*", "", s, flags=re.IGNORECASE).strip()
    s = re.sub(r"^(?:l[üu]tfen\s+|bana\s+|hadi\s+|bi\s+|bir\s+)+", "", s, flags=re.IGNORECASE).strip()
    polite_map = [
        (r"\ba[çc](?:ar\s*m[ıi]s[ıi]n|abilir\s*misin|sana|arm[ıi]s[ıi]n)$", "aç"),
        (r"\b[çc]al(?:ar\s*m[ıi]s[ıi]n|abilir\s*misin|sana)$", "çal"),
        (r"\boynat(?:[ıi]r\s*m[ıi]s[ıi]n|abilir\s*misin|sana)$", "oynat"),
        (r"\bizle(?:mek\s+istiyorum|t|tir\s*misin)$", "izle"),
        (r"\bg[öo]ster(?:ir\s*misin|ebilir\s*misin|sene)$", "göster"),
        (r"\bgetir(?:ir\s*misin|ebilir\s*misin|sene)$", "getir"),
        (r"\byap(?:ar\s*m[ıi]s[ıi]n|abilir\s*misin|sana)$", "yap"),
        (r"\bkur(?:ar\s*m[ıi]s[ıi]n|abilir\s*misin|sana)$", "kur"),
        (r"\bk[ıi]s(?:ar\s*m[ıi]s[ıi]n|abilir\s*misin|sana)$", "kıs"),
        (r"\bartt?[ıi]r(?:[ıi]r\s*m[ıi]s[ıi]n|abilir\s*misin|sana)$", "artır"),
        (r"\bazalt(?:[ıi]r\s*m[ıi]s[ıi]n|abilir\s*misin|sana)$", "azalt"),
        (r"\by[üu]kselt(?:ir\s*misin|ebilir\s*misin|sene)$", "yükselt"),
        (r"\bd[üu][şs][üu]r(?:[üu]r\s*m[üu]s[üu]n|ebilir\s*misin|sene)$", "düşür"),
        (r"\bduraklat(?:[ıi]r\s*m[ıi]s[ıi]n|abilir\s*misin|sana)$", "duraklat"),
        (r"\b[çc]evir(?:ir\s*misin|ebilir\s*misin|sene)$", "çevir"),
        (r"\bbaşlat(?:[ıi]r\s*m[ıi]s[ıi]n|abilir\s*misin)$", "başlat"),
        (r"\bara(?:r\s*m[ıi]s[ıi]n|yabilir\s*misin|sana)$", "ara"),
        (r"\bal(?:[ıi]r\s*m[ıi]s[ıi]n|abilir\s*misin|sana)$", "al"),
        (r"\bkapat(?:[ıi]r\s*m[ıi]s[ıi]n|abilir\s*misin|sana)$", "kapat"),
        (r"\bdurdur(?:ur\s*musun|abilir\s*misin|sana)$", "durdur"),
    ]
    for pat, rep in polite_map:
        s = re.sub(pat, rep, s, flags=re.IGNORECASE).strip()
    return s


# ---- Built-in Smart Local Command & Conversational Engine (Works 100% Without API Keys!) ----
def _try_local_command(
    text: str,
    cfg: dict[str, Any],
    history: list[dict[str, Any]] | None = None,
    force_fallback: bool = False,
) -> dict[str, Any] | None:
    raw = _clean_polite_tr(text)
    low = raw.lower()
    norm = _normalize_tr(raw)
    user_name = cfg.get("user_name") or "Efendim"

    # 1. Stark Protocols / Hologram Lab / Easter Eggs
    ascii_norm = (
        norm.replace("ç", "c").replace("ğ", "g").replace("ö", "o").replace("ş", "s").replace("ü", "u")
    )
    if any(
        k in ascii_norm
        for k in (
            "zirhi cagir",
            "mark 42 cagir",
            "mark 42 yi cagir",
            "mark kirk iki cagir",
            "mark xlii cagir",
            "iron man 3 zirh",
            "mark 42",
            "mark xlii",
            "mark kirk iki",
        )
    ):
        execute_tool("control_hologram", {"action": "call_mark42"})
        return {
            "reply": f"Mark kırk iki çağrılıyor, {user_name}. Prehensile otonom parçalar yörüngeye alındı, zırh havada birleştiriliyor.",
            "ui_action": "call_mark42",
            "provider": "local",
        }
    if any(
        k in ascii_norm
        for k in (
            "zirh model",
            "zirh tarayici",
            "mark 7 zirh",
            "mark vii zirh",
            "iron man zirh",
            "zirhi ac",
            "zirh hologram",
            "zirhi goster",
        )
    ):
        execute_tool("control_hologram", {"action": "open_armor_hologram"})
        return {
            "reply": f"Iron Man 3 Mark XLII 3D Hologram Zırh Tarayıcısı devrede, {user_name}. Zırhı çağırabilir, tek elle döndürebilir, iki elinizle açarak parçalarına ayırabilir veya kendi GLB modelinizi sürükleyip bırakabilirsiniz.",
            "ui_action": "open_armor_hologram",
            "provider": "local",
        }
    if any(
        k in ascii_norm
        for k in (
            "dunya kuresi",
            "3d dunya",
            "hologram dunya",
            "sanal dunya",
            "dunya haritasi",
            "dunya model",
            "3d model",
        )
    ):
        execute_tool("control_hologram", {"action": "open_globe_hologram"})
        return {
            "reply": f"Stark 3D Dünya Küresi açıldı, {user_name}. Çimdikle dünyayı döndürebilir, iki elinizle yakınlaştırabilir ve şehir pinlerine dokunarak canlı saat ile mesafeyi görebilirsiniz.",
            "ui_action": "open_globe_hologram",
            "provider": "local",
        }
    if any(
        k in ascii_norm
        for k in (
            "hologram hava",
            "detayli hava",
            "hava sekmesi",
            "hava duvari",
            "sanal hava",
            "meteoroloji ekran",
            "meteoroloji ac",
            "meteorolojiyi ac",
        )
    ):
        execute_tool("control_hologram", {"action": "open_weather_hologram"})
        return {
            "reply": f"Stark Meteoroloji Hologram ekranı açıldı, {user_name}. 24 saatlik sıcaklık ve yağış eğrisi ile 7 günlük tahmin ekranda.",
            "ui_action": "open_weather_hologram",
            "provider": "local",
        }
    if any(
        k in ascii_norm
        for k in (
            "hologram finans",
            "finans duvari",
            "doviz duvari",
            "sanal finans",
            "piyasa duvari",
            "kurlari hologramda",
            "altin dolar hologram",
            "finans modunu ac",
            "finans sekmesini ac",
        )
    ):
        execute_tool("control_hologram", {"action": "open_finance_hologram"})
        return {
            "reply": f"Canlı Finans ve Döviz Hologram Duvarı açıldı, {user_name}. Dolar, Euro, Gram Altın, BIST 100 ve kripto grafikleri hazır.",
            "ui_action": "open_finance_hologram",
            "provider": "local",
        }
    if any(
        k in ascii_norm
        for k in (
            "havada cizim",
            "cizim tahtasi",
            "cizim modunu ac",
            "hologram cizim",
            "sanal cizim",
            "blueprint modunu ac",
            "cizim sekmesini ac",
        )
    ):
        execute_tool("control_hologram", {"action": "open_draw_hologram"})
        return {
            "reply": f"Stark Havada Çizim Tahtası açıldı, {user_name}. Çimdik yaparak havada neon çizimler yapabilir ve PNG olarak kaydedebilirsiniz.",
            "ui_action": "open_draw_hologram",
            "provider": "local",
        }
    if any(
        k in ascii_norm
        for k in (
            "hologram muzik",
            "hologram medya",
            "ses carki",
            "muzik carki",
            "sanal muzik",
            "muzik sekmesini ac",
            "medya panelini ac",
        )
    ):
        execute_tool("control_hologram", {"action": "open_media_hologram"})
        return {
            "reply": f"Hologram Medya ve 3D Ses Çarkı açıldı, {user_name}. Halkayı çimdikleyip çevirerek sesi ayarlayabilirsiniz.",
            "ui_action": "open_media_hologram",
            "provider": "local",
        }
    if any(
        k in ascii_norm
        for k in (
            "hologram haber",
            "sanal haber",
            "haber duvari",
            "haberleri hologram",
            "haberleri sanal",
            "kamerada haber",
            "hologramda haber",
            "sanal ortamda haber",
        )
    ):
        execute_tool("control_hologram", {"action": "open_news_hologram"})
        return {
            "reply": f"Canlı Türkiye Hologram Haber Duvarı açıldı, {user_name}. Elinizi sağa sola kaydırarak haberler arasında gezebilir, iki elinizle açarak istediğiniz haberi büyütebilirsiniz.",
            "ui_action": "open_news_hologram",
            "provider": "local",
        }
    if any(
        k in ascii_norm
        for k in (
            "el kontrol modunu ac",
            "el kontrolunu ac",
            "el kontrol ac",
            "el ile kontrol",
            "elle kontrol",
            "elle pc kontrol",
            "havada pc kontrol",
            "havada kontrol",
            "pc kontrol modunu ac",
            "pc kontrolunu ac",
            "sanal fareyi ac",
            "sanal fare ac",
            "hava faresini ac",
            "hava faresi ac",
            "el hareketleriyle kontrol",
            "el hareketi kontrol",
            "pc kontrol ac",
            "pc kontrolu ac",
            "pc kontrol modunu ac",
        )
    ):
        execute_tool("control_hologram", {"action": "open_pc_gesture"})
        return {
            "reply": f"Havada el hareketleriyle PC kontrol modu aktif, {user_name}. İşaret parmağınızla fareyi yönetebilir, çimdikle tıklayabilir, başparmağınızla sesi ve avuç savurmayla parçaları değiştirebilirsiniz.",
            "ui_action": "open_pc_gesture",
            "provider": "local",
        }
    if any(k in ascii_norm for k in ("hologram modunu ac", "hologram ac", "hologrami ac", "atolye modunu ac", "atolyeyi ac", "kamerayi ac", "kamera ac", "kureleri ac", "kure atolyesini ac", "kure moduna gec")):
        execute_tool("control_hologram", {"action": "open_hologram"})
        return {
            "reply": f"Stark Hologram Atölyesi devrede, {user_name}. Ellerinizi kameraya göstererek sanal küreleri çimdikleyip tutabilir, yaklaştırarak birleştirebilir ve iki elle çekerek ayırabilirsiniz.",
            "ui_action": "open_hologram",
            "provider": "local",
        }
    if any(k in ascii_norm for k in ("hologrami kapat", "hologram kapat", "kamerayi kapat", "kamera kapat", "atolyeden cik", "atolyeyi kapat")):
        execute_tool("control_hologram", {"action": "close_hologram"})
        return {
            "reply": f"Hologram atölyesi kapatıldı, {user_name}. Ana HUD ekranına dönüldü.",
            "ui_action": "close_hologram",
            "provider": "local",
        }
    if any(k in ascii_norm for k in ("kureleri birlestir", "kure birlestir", "fuzyon baslat")):
        return {
            "reply": f"Tüm hologram küreleri füzyon için merkeze çekiliyor, {user_name}.",
            "ui_action": "hologram_merge",
            "provider": "local",
        }
    if any(k in ascii_norm for k in ("kureleri ayir", "kureyi ayir", "kureyi parcala", "kureleri parcala")):
        return {
            "reply": f"Hologram çekirdeği alt katmanlarına ayrılıyor, {user_name}.",
            "ui_action": "hologram_split",
            "provider": "local",
        }
    if any(k in ascii_norm for k in ("yeni kure olustur", "kure olustur", "kure ekle")):
        return {
            "reply": f"Yeni enerji küresi oluşturuldu, {user_name}.",
            "ui_action": "hologram_spawn",
            "provider": "local",
        }
    if any(k in norm for k in ("parti modu", "house party", "ev partisi", "savas modu", "savaş modu", "combat mode", "kirmizi alarm", "kırmızı alarm")):
        res = execute_tool("set_hud_mode", {"mode": "combat"})
        return {
            "reply": f"House Party ve Taktik Savaş Protokolü devreye alındı, {user_name}. Tüm Mark zırhları çevrimiçi, HUD kırmızı alarm düzenine geçirildi.",
            "hud_mode": "combat",
            "mood": "alert",
            "provider": "local",
        }
    if any(k in norm for k in ("altin mod", "altın mod", "amber mod", "analiz modu", "mark 42", "mark 85")):
        execute_tool("set_hud_mode", {"mode": "amber"})
        return {
            "reply": f"Taktik analiz ve altın titanyum arayüzü etkinleştirildi, {user_name}.",
            "hud_mode": "amber",
            "mood": "normal",
            "provider": "local",
        }
    if any(k in norm for k in ("normal mod", "standby", "bekleme modu", "mavi mod", "cyan mod", "protokol iptal", "alarmi kapat")):
        execute_tool("set_hud_mode", {"mode": "cyan"})
        return {
            "reply": f"Standart Mark VII siyan HUD düzenine dönüldü, {user_name}. Tüm sistemler sakin.",
            "hud_mode": "cyan",
            "mood": "normal",
            "provider": "local",
        }
    if any(k in norm for k in ("kendini imha", "self destruct", "yok et kendini")):
        return {
            "reply": f"Üzgünüm {user_name}, Bay Stark kendini imha protokolü için iki aşamalı biyometrik onay ve en az bir fincan kahve şartı koydu.",
            "provider": "local",
        }

    # 2. Screenshot
    if any(k in norm for k in ("ekran goruntusu", "ekran görüntüsü", "screenshot", "ekrani cek", "ekranı çek", "ss al")):
        out = execute_tool("take_screenshot", {})
        return {
            "reply": out["result"]["message"],
            "card": out.get("card"),
            "provider": "local",
        }

    # 3. Lock PC & Windows Power Control (Shutdown / Restart / Sleep / Cancel)
    if any(k in ascii_norm for k in ("kapatmayi iptal", "kapatma iptal", "yeniden baslatmayi iptal")):
        out = execute_tool("power_control", {"action": "cancel"})
        return {"reply": out["result"]["message"], "provider": "local"}
    if any(k in ascii_norm for k in ("bilgisayari kapat", "pc kapat", "pcyi kapat", "pc yi kapat", "pc'yi kapat", "sistemi kapat", "bilgisayari kapa")):
        out = execute_tool("power_control", {"action": "shutdown"})
        return {"reply": out["result"]["message"], "provider": "local"}
    if any(k in ascii_norm for k in ("bilgisayari yeniden baslat", "pc yeniden baslat", "sistemi yeniden baslat", "yeniden baslat")):
        out = execute_tool("power_control", {"action": "restart"})
        return {"reply": out["result"]["message"], "provider": "local"}
    if any(k in ascii_norm for k in ("uykuya al", "uyku moduna al", "bilgisayari uyut")):
        out = execute_tool("power_control", {"action": "sleep"})
        return {"reply": out["result"]["message"], "provider": "local"}
    if any(k in norm for k in ("bilgisayari kilitle", "bilgisayarı kilitle", "ekrani kilitle", "ekranı kilitle", "oturumu kilitle", "lock pc")):
        out = execute_tool("lock_pc", {})
        return {"reply": out["result"]["message"], "provider": "local"}

    # 4. Timer / Countdown ("5 dakika zamanlayıcı", "30 saniye sayaç kur", "1 saat sonra hatırlat")
    timer_match = re.search(
        r"(\d+)\s*(saniye|sn|dakika|dk|saat|sec|second|min|minute|hour)",
        low,
    )
    if timer_match and any(k in norm for k in ("zamanlayici", "zamanlayıcı", "sayac", "sayaç", "alarm", "hatirlat", "hatırlat", "timer", "kur", "baslat", "başlat")):
        qty = int(timer_match.group(1))
        unit = timer_match.group(2)
        mult = 1
        if unit.startswith(("dak", "dk", "min")):
            mult = 60
        elif unit.startswith(("saa", "hour")):
            mult = 3600
        total_secs = qty * mult
        label = re.sub(
            r"(\d+\s*(saniye|sn|dakika|dk|saat|sec|second|min|minute|hour)\w*|zamanlay[ıi]c[ıi]\w*|saya[çc]\w*|hat[ıi]rlat\w*|alarm\w*|kur|ba[şs]lat|sonra|i[çc]in|jarvis)",
            "",
            low,
        ).strip(" :,-")
        label = label.capitalize() if label else f"{_format_duration_tr(total_secs)} Sayacı"
        out = execute_tool("add_timer", {"duration_seconds": total_secs, "label": label})
        return {
            "reply": f"{_format_duration_tr(total_secs)} için '{label}' zamanlayıcısı başlatıldı, {user_name}. Süre dolduğunda size haber vereceğim.",
            "refresh": out.get("refresh", []),
            "provider": "local",
        }

    # 5. Notes
    note_match = re.match(r"^(?:jarvis\s*,?\s*)?(?:not\s+al|not\s+ekle|bunu\s+not\s+et|kaydet)\s*[:,-]?\s*(.+)$", raw, re.IGNORECASE)
    if note_match:
        content = note_match.group(1).strip()
        out = execute_tool("add_note", {"content": content})
        return {
            "reply": f"Notunuz arşive kaydedildi, {user_name}: \"{content}\"",
            "refresh": out.get("refresh", []),
            "provider": "local",
        }
    if any(k in norm for k in ("notlarimi goster", "notlarımı göster", "notlarim neler", "notlarım neler", "notlari listele", "notları listele")):
        notes = list_notes(8)
        if not notes:
            return {"reply": f"Kayıtlı herhangi bir notunuz bulunmuyor, {user_name}.", "provider": "local"}
        lines = "\n".join(f"• {n['content']}" for n in notes[:6])
        return {"reply": f"Son notlarınız, {user_name}:\n{lines}", "provider": "local"}

    # 6. Tasks / To-Do
    task_match = re.match(r"^(?:jarvis\s*,?\s*)?(?:g[öo]rev\s+ekle|yap[ıi]lacak\s+ekle|todo\s+ekle)\s*[:,-]?\s*(.+)$", raw, re.IGNORECASE)
    if task_match:
        title = task_match.group(1).strip()
        out = execute_tool("add_task", {"title": title})
        return {
            "reply": f"Görev listenize eklendi, {user_name}: \"{title}\"",
            "refresh": out.get("refresh", []),
            "provider": "local",
        }
    if any(k in norm for k in ("gorevlerim", "görevlerim", "gorev listesi", "görev listesi", "yapilacaklar", "yapılacaklar")):
        tasks = list_tasks(10)
        pending = [t for t in tasks if not t["done"]]
        if not pending:
            return {"reply": f"Bekleyen göreviniz yok, {user_name}. Programınız tamamen temiz.", "provider": "local"}
        lines = "\n".join(f"• {t['title']}" for t in pending[:6])
        return {"reply": f"Bekleyen {len(pending)} göreviniz var, {user_name}:\n{lines}", "provider": "local"}

    # 7. Audio & Media control (comprehensive <5ms Turkish + English fast-path)
    def _volume_steps(txt: str) -> int:
        if any(w in txt for w in ("fulle", "sonuna kadar", "sonla", "kokle", "maksimum", "sifirla")):
            return 50
        num_m = re.search(r"\b(\d{1,3})\b", txt)
        if num_m:
            return max(2, min(50, int(num_m.group(1)) // 2 or 2))
        if any(w in txt for w in ("cok", "fazla", "baya", "iyice", "epey")):
            return 14
        if any(w in txt for w in ("biraz", "azicik", "hafif", "bir tik", "az ")):
            return 4
        return 8

    # Mute / Unmute
    if any(k in ascii_norm for k in ("sesi kapat", "sesini kapat", "sessize al", "sessiz yap", "sustur", "mute", "sesi kes", "sesini kes")):
        out = execute_tool("audio_control", {"action": "mute"})
        return {"reply": out["result"]["message"], "provider": "local"}

    # Volume Up (handles sesi/sesini/ses, artir/arttir/yukselt/ac/fulle + modifiers)
    vol_up_match = (
        re.search(r"\bses(?:i|ini|in)?\b.*?\b(?:artt?ir|yukselt|ac|fulle|sonla|kokle|fazlalastir)\b", ascii_norm)
        or re.search(r"\b(?:artt?ir|yukselt|fulle)\s+(?:su\s+)?ses(?:i|ini)?\b", ascii_norm)
        or any(k in ascii_norm for k in ("volume up", "ses yuksek", "biraz ac", "sesi biraz ac", "sesini biraz ac", "sesi cok ac"))
    )
    if vol_up_match:
        out = execute_tool("audio_control", {"action": "up", "steps": _volume_steps(ascii_norm)})
        return {"reply": out["result"]["message"], "provider": "local"}

    # Volume Down (handles sesi/sesini/ses, kis/azalt/dusur/alcalt/indir/sifirla + modifiers)
    vol_down_match = (
        re.search(r"\bses(?:i|ini|in)?\b.*?\b(?:kis|azalt|dusur|alcalt|indir|sifirla)\b", ascii_norm)
        or re.search(r"\b(?:kis|azalt|dusur)\s+(?:su\s+)?ses(?:i|ini)?\b", ascii_norm)
        or any(k in ascii_norm for k in ("volume down", "biraz kis", "biraz azalt", "sesi biraz kis", "sesini biraz kis"))
    )
    if vol_down_match:
        out = execute_tool("audio_control", {"action": "down", "steps": _volume_steps(ascii_norm)})
        return {"reply": out["result"]["message"], "provider": "local"}

    # Media Play / Pause / Stop / Resume (handles şarkı/parça/müzik/video + short standalone commands)
    words_count = len(ascii_norm.split())
    media_toggle_match = (
        re.search(r"\b(?:sarkiyi|sarki|parcayi|parca|muzigi|muzik|videoyu|medyayi)\s+(?:durdur|duraklat|kapat|kes|baslat|oynat|devam)\b", ascii_norm)
        or re.search(r"\b(?:sarkiya|parcaya|muzige)\s+devam\b", ascii_norm)
        or any(k in ascii_norm for k in ("duraklat", "play pause", "pause music", "devam ettir"))
        or (words_count <= 3 and ascii_norm in ("durdur", "dur", "oynat", "devam", "devam et", "baslat", "sarkiyi ac", "parcayi ac", "muzigi ac", "pause", "resume", "play"))
    )
    if media_toggle_match:
        out = execute_tool("audio_control", {"action": "play_pause"})
        return {"reply": out["result"]["message"], "provider": "local"}

    # Next / Previous Track
    if any(k in ascii_norm for k in ("sonraki sarki", "sonraki parca", "diger sarki", "siradaki sarki", "siradaki parca", "next track", "next song", "sarkiyi gec", "parcayi gec", "bunu gec", "sarkiyi atla", "parcayi atla")):
        out = execute_tool("audio_control", {"action": "next"})
        return {"reply": out["result"]["message"], "provider": "local"}
    if any(k in ascii_norm for k in ("onceki sarki", "onceki parca", "bir onceki sarki", "bir onceki parca", "onceki muzik", "previous track", "previous song", "oncekine don")):
        out = execute_tool("audio_control", {"action": "prev"})
        return {"reply": out["result"]["message"], "provider": "local"}

    # 8. Terminal execution ("komut çalıştır: ipconfig" or "terminal: dir")
    term_match = re.match(r"^(?:komut\s+[çc]al[ıi][şs]t[ıi]r|terminal|powershell|cmd)\s*[:,-]\s*(.+)$", raw, re.IGNORECASE)
    if term_match:
        cmd = term_match.group(1).strip()
        out = execute_tool("run_terminal", {"command": cmd})
        return {
            "reply": out["result"]["message"],
            "card": out.get("card"),
            "provider": "local",
        }

    # 8b. Steam Library & Direct Steam Game Launcher ("Steam'den CS2 aç", "Steamdan GTA 5 başlat", "Steam oyunlarımı listele")
    if any(k in ascii_norm for k in ("steam oyunlar", "steam kutuphane", "yuklu oyunlar", "yuklu steam", "hangi oyunlarim var", "steamde hangi oyun")):
        out = execute_tool("list_steam_games", {})
        return {"reply": out["result"]["message"], "provider": "local"}

    steam_patterns = [
        r"steam(?:'dan|'den|'da|'de|'ta|'te|dan|den|da|de|ta|te|\s+[üu]zerinden|\s+[üu]zerinde)?\s+(.+?)\s+(?:(?:adl[ıi]|isimli)\s+)?(?:oyununu|oyunu|oyun)?\s*(?:a[çc]|ba[şs]lat|oyna|oynat|[çc]al[ıi][şs]t[ıi]r|gir)$",
        r"(.+?)\s+(?:oyununu|oyunu)?\s*steam(?:'dan|'den|'da|'de|'ta|'te|dan|den|da|de|\s+[üu]zerinden)?\s+(?:a[çc]|ba[şs]lat|oyna|oynat|[çc]al[ıi][şs]t[ıi]r|gir)$",
        r"^(?:jarvis\s*,?\s*)?(.+?)\s+(?:oyununu|oyunu)\s+(?:a[çc]|ba[şs]lat|oyna|[çc]al[ıi][şs]t[ıi]r)$",
        r"^(?:jarvis\s*,?\s*)?steam\s+(?:play|launch|a[çc]|ba[şs]lat|oyna)\s+(.+)$",
    ]
    for st_pat in steam_patterns:
        st_m = re.search(st_pat, raw, re.IGNORECASE)
        if st_m:
            game_q = st_m.group(1).strip(" ,:;'\"")
            game_q = re.sub(r"^(?:bana\s+|l[üu]tfen\s+|bi\s+|bir\s+)+", "", game_q, flags=re.IGNORECASE).strip()
            game_q = re.sub(r"\s+(?:adl[ıi]|isimli)?\s*(?:oyununu|oyunu|oyun)$", "", game_q, flags=re.IGNORECASE).strip()
            game_q = re.sub(r"'(?:y?[ıiuü]|n?[ıiuü]n|d[ae]n|t[ae]n)\b", "", game_q, flags=re.IGNORECASE).strip()
            # Strip standalone Turkish accusative particles ("ets 2 yi", "gta 5 i", "assetto corsa yı", "ets2yi")
            game_q = re.sub(r"\s+(?:y[ıiuü]|n[ıiuü]|[ıiuü])$", "", game_q, flags=re.IGNORECASE).strip()
            game_q = re.sub(r"(\d)\s*(?:y?[ıiuü]|n[ıiuü])$", r"\1", game_q, flags=re.IGNORECASE).strip()
            if game_q and len(game_q) >= 2 and _normalize_tr(game_q) not in ("steam", "oyun", "bir oyun"):
                out = execute_tool("launch_steam_game", {"game_name": game_q})
                return {"reply": out["result"]["message"], "provider": "local"}

    # 9. Spotify Track Playback (various natural Turkish & English phrasings)
    sp_patterns = [
        r"spotify(?:'dan|'den|'da|'de|'ta|'te|dan|den|da|de|ta|te|\s+[üu]zerinden|\s+[üu]zerinde)?\s+(.+?)\s+(?:(?:adl[ıi]|isimli)\s+)?(?:[şs]ark[ıi]s[ıi]n[ıi]|[şs]ark[ıi]y[ıi]|par[çc]as[ıi]n[ıi]|par[çc]ay[ıi]|m[üu]zi[ğg]ini|m[üu]zi[ğg]i)?\s*(?:a[çc]|[çc]al|oynat|ba[şs]lat|dinle|ara)$",
        r"(.+?)\s+(?:(?:adl[ıi]|isimli)\s+)?(?:[şs]ark[ıi]s[ıi]n[ıi]|[şs]ark[ıi]y[ıi]|par[çc]as[ıi]n[ıi]|par[çc]ay[ıi])?\s*spotify(?:'dan|'den|'da|'de|'ta|'te|dan|den|da|de|\s+[üu]zerinden)?\s+(?:a[çc]|[çc]al|oynat|ba[şs]lat|dinle)$",
        r"^(?:jarvis\s*,?\s*)?(.+?)\s+(?:[şs]ark[ıi]s[ıi]n[ıi]|[şs]ark[ıi]y[ıi]|par[çc]as[ıi]n[ıi]|par[çc]ay[ıi])\s+(?:a[çc]|[çc]al|oynat|dinle)$",
        r"^(?:jarvis\s*,?\s*)?spotify\s+(?:play|a[çc]|[çc]al|oynat)\s+(.+)$",
    ]
    for sp_pat in sp_patterns:
        sp_m = re.search(sp_pat, raw, re.IGNORECASE)
        if sp_m:
            song_q = sp_m.group(1).strip(" ,:;'\"")
            # Strip Turkish filler words, possessives ("Semicenk'in"), and accusatives ("Holocaust'u", "parçasını")
            song_q = re.sub(r"^(?:bana\s+|l[üu]tfen\s+|bi\s+|bir\s+)+", "", song_q, flags=re.IGNORECASE).strip()
            song_q = re.sub(
                r"\s+(?:adl[ıi]|isimli)?\s*(?:[şs]ark[ıi]s[ıi]n[ıi]|[şs]ark[ıi]s[ıi]|[şs]ark[ıi]y[ıi]|par[çc]as[ıi]n[ıi]|par[çc]as[ıi]|par[çc]ay[ıi]|m[üu]zi[ğg]ini|m[üu]zi[ğg]i)$",
                "",
                song_q,
                flags=re.IGNORECASE,
            ).strip()
            song_q = re.sub(r"'(?:n?[ıiuü]n|y?[ıiuü]|d[ae]n|t[ae]n)\b", "", song_q, flags=re.IGNORECASE).strip()
            song_q = re.sub(r"\s+(?:dan|den|tan|ten)\s+", " ", song_q, flags=re.IGNORECASE).strip()
            if song_q and len(song_q) >= 2 and _normalize_tr(song_q) not in ("spotify", "bir sarki", "muzik", "sarki", "parca"):
                out = execute_tool("play_spotify", {"query": song_q})
                return {"reply": out["result"]["message"], "card": out.get("card"), "provider": "local"}

    # 9b. YouTube Direct Video & Channel Latest Video ("YouTube'da Fırat Sobutay en son video aç", "Fırat Sobutay en sonki YouTube videosunu aç", "Emir bici en sonki videoyu aç YouTube")
    yt_latest_re = r"(?:en\s+sonki|en\s+son|sonki|en\s+yeni|son|yeni)\s+(?:youtube\s+)?(?:videosunu|videosu|videoyu|video|b[öo]l[üu]m[üu]n[üu]|b[öo]l[üu]m)"
    if re.search(yt_latest_re, low) and any(w in norm for w in ("ac", "aç", "oynat", "izle", "getir", "goster", "göster", "youtube")):
        q_yt = re.sub(r"youtube(?:'da|'dan|'ta|'tan|da|dan|ta|tan|\s+[üu]zerinde|\s+[üu]zerinden)?", "", raw, flags=re.IGNORECASE)
        q_yt = re.sub(yt_latest_re, "", q_yt, flags=re.IGNORECASE)
        q_yt = re.sub(r"\b(?:a[çc]|oynat|izle|getir|g[öo]ster|ba[şs]lat|kanal[ıi]n[ıi]n)\b", "", q_yt, flags=re.IGNORECASE)
        q_yt = re.sub(r"(?:'[ıiuü]n|'n[ıiuü]n|'y[ıiuü]n)\b", "", q_yt, flags=re.IGNORECASE).strip(" ,:;'\"-")
        if len(q_yt) >= 2:
            out = execute_tool("play_youtube", {"query": q_yt, "latest": True})
            return {"reply": out["result"]["message"], "card": out.get("card"), "provider": "local"}

    yt_match = re.search(
        r"youtube(?:'da|'dan|'ta|'tan|da|dan|ta|tan|\s+[üu]zerinde|\s+[üu]zerinden)?\s+(.+?)(?:\s+(?:videosunu|videoyu|video))?(?:\s+(?:ara|a[çc]|oynat|[çc]al|izle|getir|g[öo]ster))?$",
        raw,
        re.IGNORECASE,
    )
    if yt_match and re.search(r"youtube(?:'da|'dan|'ta|'tan|da|dan|ta|tan|\s+[üu]zerinde|\s+[üu]zerinden)?\s+", raw, re.IGNORECASE):
        q_yt = yt_match.group(1).strip(" ,:;'\"")
        is_latest = bool(re.search(yt_latest_re, q_yt, re.IGNORECASE))
        q_yt = re.sub(yt_latest_re, "", q_yt, flags=re.IGNORECASE).strip(" ,:;'\"-")
        q_yt = re.sub(r"\b(?:videosunu|videoyu|video|a[çc]|oynat|[çc]al|izle|getir|g[öo]ster|ara)\b$", "", q_yt, flags=re.IGNORECASE).strip()
        if q_yt and len(q_yt) >= 2:
            if re.search(r"\bara$", low) and not is_latest:
                out = execute_tool("web_search", {"query": q_yt, "engine": "youtube"})
                return {"reply": out["result"]["message"], "provider": "local"}
            out = execute_tool("play_youtube", {"query": q_yt, "latest": is_latest})
            return {"reply": out["result"]["message"], "card": out.get("card"), "provider": "local"}

    # Direct "... videosunu aç / izle" without saying YouTube
    vid_direct = re.match(r"^(.+?)\s+(?:videosunu|video)\s+(?:a[çc]|oynat|izle)$", raw, re.IGNORECASE)
    if vid_direct:
        q_yt = vid_direct.group(1).strip(" ,:;'\"")
        if len(q_yt) >= 2:
            out = execute_tool("play_youtube", {"query": q_yt, "latest": False})
            return {"reply": out["result"]["message"], "card": out.get("card"), "provider": "local"}

    # 9c. Platform searches (Trendyol, Amazon, Hepsiburada, Twitch, Maps, Google)
    plat_match = re.search(
        r"(trendyol|amazon|hepsiburada|twitch|haritalar|maps|github)(?:'da|'de|'ta|'te|da|de|ta|te)?\s+(.+?)\s+(?:ara|bak|bul|a[çc]|g[öo]ster)$",
        raw,
        re.IGNORECASE,
    )
    if plat_match:
        plat = _normalize_tr(plat_match.group(1))
        if plat == "haritalar":
            plat = "maps"
        q_p = plat_match.group(2).strip(" ,:;'\"")
        out = execute_tool("web_search", {"query": q_p, "engine": plat})
        return {"reply": out["result"]["message"], "provider": "local"}

    google_match = re.search(r"(?:google(?:'da|da)?|web(?:'de|de)?|internette)\s+(.+?)\s+(?:ara|ara[şs]t[ıi]r|bul)$", low)
    if google_match:
        q = google_match.group(1).strip()
        out = execute_tool("web_search", {"query": q, "engine": "google"})
        return {"reply": out["result"]["message"], "provider": "local"}

    # 9d. Translation ("İngilizceye çevir: ...", "... Türkçe ne demek", "... İngilizce ne demek")
    tr_to_lang = re.match(r"^(ingilizceye|t[üu]rk[çc]eye|almancaya|frans[ıi]zcaya|ispanyolcaya)\s+[çc]evir\s*[:,-]?\s*(.+)$", raw, re.IGNORECASE)
    if tr_to_lang:
        lang_map = {"ingilizceye": "en", "turkceye": "tr", "almancaya": "de", "fransizcaya": "fr", "ispanyolcaya": "es"}
        tl = lang_map.get(_normalize_tr(tr_to_lang.group(1)).replace("ü", "u").replace("ç", "c"), "en")
        out = execute_tool("translate_text", {"text": tr_to_lang.group(2).strip(), "target_lang": tl})
        return {"reply": out["result"]["message"], "provider": "local"}
    tr_meaning = re.match(r"^['\"]?(.+?)['\"]?\s+(ingilizce|t[üu]rk[çc]e|almanca)\s+(?:ne\s+demek|nas[ıi]l\s+denir|[çc]evir)\??$", raw, re.IGNORECASE)
    if tr_meaning:
        lm = {"ingilizce": "en", "turkce": "tr", "almanca": "de"}
        tl = lm.get(_normalize_tr(tr_meaning.group(2)).replace("ü", "u").replace("ç", "c"), "tr")
        out = execute_tool("translate_text", {"text": tr_meaning.group(1).strip(), "target_lang": tl})
        return {"reply": out["result"]["message"], "provider": "local"}

    # 9e. Display Brightness & Window Controls
    if any(k in norm for k in ("parlaklik", "parlaklig", "parlaklık", "parlaklığ", "ekran isigi", "ekran ışığı")):
        pct_m = re.search(r"(\d{1,3})", low)
        if pct_m:
            out = execute_tool("brightness_control", {"action": "set", "level": int(pct_m.group(1))})
        elif any(k in norm for k in ("artir", "artır", "ac", "aç", "yukselt", "yükselt")):
            out = execute_tool("brightness_control", {"action": "up"})
        else:
            out = execute_tool("brightness_control", {"action": "down"})
        return {"reply": out["result"]["message"], "provider": "local"}

    if any(k in norm for k in ("kendini kucult", "kendini küçült", "asagi al", "aşağı al", "alta al", "simge durumuna")):
        minimize_jarvis_window()
        return {"reply": f"Görev çubuğuna küçüldüm, {user_name}. Arka planda hazırım.", "provider": "local"}
    if any(k in norm for k in ("masaustunu goster", "masaüstünü göster", "tum pencereleri kucult", "tüm pencereleri küçült")):
        out = execute_tool("window_control", {"action": "desktop"})
        return {"reply": out["result"]["message"], "provider": "local"}
    if any(k in norm for k in ("aktif pencereyi kapat", "pencereyi kapat", "bu pencereyi kapat")):
        out = execute_tool("window_control", {"action": "close"})
        return {"reply": out["result"]["message"], "provider": "local"}

    # 10. Open Folder
    folder_match = re.search(r"(masa[üu]st[üu]|indirilenler|belgeler|resimler|ekran\s+g[öo]r[üu]nt[üu]leri|downloads|desktop|documents)\s*(?:klas[öo]r[üu]n[üu])?\s*a[çc]", low)
    if folder_match:
        out = execute_tool("open_folder", {"folder": folder_match.group(1)})
        return {"reply": out["result"]["message"], "provider": "local"}

    # 11. Open App ("chrome aç", "vs code başlat", "hesap makinesini aç")
    app_match = re.match(r"^(?:jarvis\s*,?\s*)?(.+?)(?:'?[ıiuü]n?[ıiuü])?\s+(?:a[çc]|ba[şs]lat|[çc]al[ıi][şs]t[ıi]r|open|launch)$", raw, re.IGNORECASE)
    if app_match and not any(w in norm for w in ("sesi", "hava", "haber", "saat", "not", "gorev", "görev")):
        target_app = app_match.group(1).strip()
        # Clean common Turkish accusative suffixes like "chrome'u", "notepad'i", "hesap makinesini"
        target_app = re.sub(r"(?:'[ıiuü]|'y[ıiuü]|s[ıiuü]n[ıiuü]|n[ıiuü])$", "", target_app, flags=re.IGNORECASE).strip()
        if len(target_app) <= 35:
            out = execute_tool("open_app", {"app_name": target_app})
            return {"reply": out["result"]["message"], "provider": "local"}

    # 12. Weather
    if any(k in norm for k in ("hava durumu", "hava nasil", "hava nasıl", "derece", "yagmur", "yağmur", "weather")):
        city_match = re.search(r"([a-zA-ZçğıöşüÇĞİÖŞÜ]+)(?:'da|'de|'ta|'te|\s+i[çc]in)?\s+hava", raw, re.IGNORECASE)
        city = city_match.group(1) if city_match and city_match.group(1).lower() not in ("bugün", "bugun", "şu", "su", "an", "burada", "dışarıda") else cfg.get("city", "Istanbul")
        out = execute_tool("get_weather", {"city": city})
        return {"reply": out["result"]["message"], "card": out.get("card"), "provider": "local"}

    # 13. News
    if any(k in norm for k in ("haberler", "son dakika", "gundem", "gündem", "news")):
        topic_match = re.search(r"([a-zA-ZçğıöşüÇĞİÖŞÜ\s]+?)\s+haberler", raw, re.IGNORECASE)
        topic = ""
        if topic_match:
            cand = topic_match.group(1).strip()
            if cand.lower() not in ("son dakika", "güncel", "guncel", "bugünkü", "bugunku", "bana", "son"):
                topic = cand
        out = execute_tool("get_news", {"topic": topic})
        return {"reply": out["result"]["message"], "card": out.get("card"), "provider": "local"}

    # 14. System Status / Telemetry
    if any(k in norm for k in ("sistem durumu", "sistem raporu", "pc durumu", "cpu", "islemci", "işlemci", "ram", "bellek", "sarj", "şarj", "batarya", "pil", "disk", "performans", "diagnostik")):
        out = execute_tool("get_system_status", {})
        t = out["result"]
        batt_txt = f" Batarya %{t['battery']['percent']} ({'şarjda' if t['battery']['plugged'] else 'pil modunda'})." if t.get("battery") else ""
        reply = (
            f"Sistem teşhisi tamamlandı, {user_name}. "
            f"İşlemci kullanımı %{t['cpu']['percent']}, bellek %{t['memory']['percent']} ({t['memory']['used_gb']}/{t['memory']['total_gb']} GB), "
            f"C diski %{t['disk']['percent']} dolu.{batt_txt} Tüm çekirdekler nominal seviyede."
        )
        return {"reply": reply, "card": out.get("card"), "provider": "local"}

    # 15. Date & Time
    if any(k in norm for k in ("saat kac", "saat kaç", "what time")):
        now = datetime.now()
        return {"reply": f"Şu an saat {now.strftime('%H:%M')}, {user_name}.", "provider": "local"}
    if any(k in norm for k in ("bugun gunlerden", "bugün günlerden", "tarih ne", "bugunun tarihi", "bugünün tarihi", "what date")):
        now = datetime.now()
        return {
            "reply": f"Bugün {now.day} {TR_MONTHS[now.month]} {now.year}, {TR_DAYS[now.weekday()]}, {user_name}.",
            "provider": "local",
        }

    # 16. Math calculation
    if re.search(r"\d+\s*([\+\-\*\/\^x×÷]|çarpı|carpi|bölü|bolu|artı|arti|eksi|kere)\s*\d+", low):
        out = execute_tool("calculate_math", {"expression": raw})
        if out["result"].get("ok"):
            return {"reply": out["result"]["message"], "provider": "local"}

    if not force_fallback:
        return None

    # 18. Rich In-Character Conversational & Live Knowledge Brain (NEVER says "limited")
    return generate_local_reply(raw, cfg, history or [])


# ---- Gemini API Integration (REST + Native Function Calling) ----
def _call_gemini(user_text: str, history: list[dict[str, Any]], cfg: dict[str, Any]) -> dict[str, Any]:
    api_key = (cfg.get("gemini_api_key") or "").strip()
    model = cfg.get("gemini_model") or "gemini-3.5-flash-lite"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"

    contents: list[dict[str, Any]] = []
    for m in history[-10:]:
        role = "user" if m["role"] == "user" else "model"
        contents.append({"role": role, "parts": [{"text": m["content"]}]})
    contents.append({"role": "user", "parts": [{"text": user_text}]})

    gemini_tools = [{"functionDeclarations": TOOL_DEFINITIONS}]
    last_card = None
    refresh_set: set[str] = set()
    hud_mode = None
    ui_action = None

    for _ in range(3):
        payload = {
            "systemInstruction": {"parts": [{"text": _system_prompt(cfg)}]},
            "contents": contents,
            "tools": gemini_tools,
            "generationConfig": {"temperature": 0.65, "maxOutputTokens": 150},
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=9) as resp:
            data = json.loads(resp.read().decode("utf-8"))

        candidates = data.get("candidates") or []
        if not candidates:
            raise RuntimeError("Gemini boş yanıt döndürdü.")
        content = candidates[0].get("content") or {}
        parts = content.get("parts") or []

        func_calls = [p["functionCall"] for p in parts if "functionCall" in p]
        if not func_calls:
            text_reply = "".join(p.get("text", "") for p in parts).strip()
            return {
                "reply": text_reply or "İşlem tamamlandı, efendim.",
                "card": last_card,
                "refresh": list(refresh_set),
                "hud_mode": hud_mode,
                "ui_action": ui_action,
                "provider": "gemini",
            }

        contents.append({"role": "model", "parts": parts})
        response_parts = []
        for fc in func_calls:
            fn_name = fc["name"]
            fn_args = fc.get("args") or {}
            tool_out = execute_tool(fn_name, fn_args)
            if tool_out.get("card"):
                last_card = tool_out["card"]
            for r in tool_out.get("refresh") or []:
                refresh_set.add(r)
            if tool_out.get("hud_mode"):
                hud_mode = tool_out["hud_mode"]
            if tool_out.get("ui_action"):
                ui_action = tool_out["ui_action"]
            response_parts.append(
                {
                    "functionResponse": {
                        "name": fn_name,
                        "response": {"result": tool_out["result"]},
                    }
                }
            )
        contents.append({"role": "user", "parts": response_parts})

    return {
        "reply": "İstenen araçlar çalıştırıldı, efendim.",
        "card": last_card,
        "refresh": list(refresh_set),
        "hud_mode": hud_mode,
        "ui_action": ui_action,
        "provider": "gemini",
    }


# ---- OpenAI / Groq Compatible API Integration (REST + Native Tool Calling) ----
def _call_openai_compat(
    user_text: str,
    history: list[dict[str, Any]],
    cfg: dict[str, Any],
    *,
    api_key: str,
    model: str,
    url: str,
    provider_label: str,
) -> dict[str, Any]:
    messages: list[dict[str, Any]] = [{"role": "system", "content": _system_prompt(cfg)}]
    for m in history[-10:]:
        messages.append({"role": "user" if m["role"] == "user" else "assistant", "content": m["content"]})
    messages.append({"role": "user", "content": user_text})

    openai_tools = [{"type": "function", "function": td} for td in TOOL_DEFINITIONS]
    last_card = None
    refresh_set: set[str] = set()
    hud_mode = None

    for _ in range(3):
        payload = {
            "model": model,
            "messages": messages,
            "tools": openai_tools,
            "tool_choice": "auto",
            "temperature": 0.65,
            "max_tokens": 700,
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = json.loads(resp.read().decode("utf-8"))

        msg = data["choices"][0]["message"]
        tool_calls = msg.get("tool_calls") or []
        if not tool_calls:
            return {
                "reply": (msg.get("content") or "İşlem tamamlandı, efendim.").strip(),
                "card": last_card,
                "refresh": list(refresh_set),
                "hud_mode": hud_mode,
                "provider": provider_label,
            }

        messages.append(msg)
        for tc in tool_calls:
            fn_name = tc["function"]["name"]
            try:
                fn_args = json.loads(tc["function"].get("arguments") or "{}")
            except Exception:
                fn_args = {}
            tool_out = execute_tool(fn_name, fn_args)
            if tool_out.get("card"):
                last_card = tool_out["card"]
            for r in tool_out.get("refresh") or []:
                refresh_set.add(r)
            if tool_out.get("hud_mode"):
                hud_mode = tool_out["hud_mode"]
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tc["id"],
                    "content": json.dumps(tool_out["result"], ensure_ascii=False),
                }
            )

    return {
        "reply": "İstenen araçlar çalıştırıldı, efendim.",
        "card": last_card,
        "refresh": list(refresh_set),
        "hud_mode": hud_mode,
        "provider": provider_label,
    }


def _call_openai(user_text: str, history: list[dict[str, Any]], cfg: dict[str, Any]) -> dict[str, Any]:
    return _call_openai_compat(
        user_text,
        history,
        cfg,
        api_key=(cfg.get("openai_api_key") or "").strip(),
        model=cfg.get("openai_model") or "gpt-4o-mini",
        url="https://api.openai.com/v1/chat/completions",
        provider_label="openai",
    )


def _call_groq(user_text: str, history: list[dict[str, Any]], cfg: dict[str, Any]) -> dict[str, Any]:
    return _call_openai_compat(
        user_text,
        history,
        cfg,
        api_key=(cfg.get("groq_api_key") or "").strip(),
        model=cfg.get("groq_model") or "llama-3.3-70b-versatile",
        url="https://api.groq.com/openai/v1/chat/completions",
        provider_label="groq",
    )


def _call_ollama(user_text: str, history: list[dict[str, Any]], cfg: dict[str, Any]) -> dict[str, Any]:
    # Check direct local Windows/assistant action first so PC commands execute instantaneously
    quick = _try_local_command(user_text, cfg, history=history, force_fallback=False)
    if quick is not None:
        return quick

    base = (cfg.get("ollama_url") or "http://127.0.0.1:11434").rstrip("/")
    model = cfg.get("ollama_model") or "qwen2.5:3b"
    messages = [{"role": "system", "content": _system_prompt(cfg)}]
    for m in history[-8:]:
        messages.append({"role": "user" if m["role"] == "user" else "assistant", "content": m["content"]})
    messages.append({"role": "user", "content": user_text})

    payload = {"model": model, "messages": messages, "stream": False}
    req = urllib.request.Request(
        f"{base}/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=45) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    content = (data.get("message") or {}).get("content") or "Emrinizdeyim, efendim."
    return {"reply": content.strip(), "provider": "ollama"}


def _clean_for_speech(text: str) -> str:
    cleaned = re.sub(r"[`*_#•]", "", text)
    cleaned = re.sub(r"https?://\S+", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if len(cleaned) > 360:
        cleaned = cleaned[:355].rsplit(" ", 1)[0] + "."
    return cleaned


def process_command(user_text: str) -> dict[str, Any]:
    text = user_text.strip()
    if not text:
        return {"ok": False, "reply": "Boş bir komut aldım, efendim."}

    cfg = load_config()
    history = list_messages(12)
    add_message("user", text)

    provider = _active_provider(cfg)
    result: dict[str, Any] | None = None

    # Instant local fast-path (<10ms) for direct PC/YouTube/Spotify/Hologram/Power/Weather/Timer commands
    # so they NEVER waste 4-8 seconds round-tripping through cloud LLM tool-calling!
    fast_local = _try_local_command(text, cfg, history=history, force_fallback=False)
    if fast_local is not None:
        result = fast_local
    elif provider == "offline":
        result = _try_local_command(text, cfg, history=history, force_fallback=True)
    else:
        try:
            if provider == "gemini":
                result = _call_gemini(text, history, cfg)
            elif provider == "groq":
                result = _call_groq(text, history, cfg)
            elif provider == "openai":
                result = _call_openai(text, history, cfg)
            elif provider == "ollama":
                result = _call_ollama(text, history, cfg)
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")[:200]
            except Exception:
                pass
            add_log("BRAIN.API", f"{provider.upper()} HTTP {exc.code}: {err_body}", "WARN")
            result = _try_local_command(text, cfg, history=history, force_fallback=True)
        except Exception as exc:
            add_log("BRAIN.API", f"{provider.upper()} bağlantı hatası: {exc}", "WARN")
            result = _try_local_command(text, cfg, history=history, force_fallback=True)

    assert result is not None
    reply_text = result.get("reply", "İşlem tamamlandı, efendim.")
    meta_json = json.dumps({"card": result.get("card"), "provider": result.get("provider")}, ensure_ascii=False)
    add_message("assistant", reply_text, meta=meta_json)

    return {
        "ok": True,
        "reply": reply_text,
        "speak_text": _clean_for_speech(reply_text),
        "provider": result.get("provider", provider),
        "card": result.get("card"),
        "refresh": result.get("refresh", []),
        "hud_mode": result.get("hud_mode"),
        "ui_action": result.get("ui_action"),
        "mood": result.get("mood", "normal"),
    }
