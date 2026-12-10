"""Configuration management for J.A.R.V.I.S."""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
SCREENSHOTS_DIR = DATA_DIR / "screenshots"
CONFIG_PATH = DATA_DIR / "config.json"

DATA_DIR.mkdir(parents=True, exist_ok=True)
SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

DEFAULT_CONFIG: dict[str, Any] = {
    "user_name": "Efendim",
    "city": "Istanbul",
    "language": "tr-TR",
    "wake_word": "jarvis",
    "wake_word_enabled": True,
    "tts_enabled": True,
    "tts_engine": "neural",  # neural | gemini | elevenlabs
    "gemini_tts_voice": "Orus",
    "gemini_tts_style": "stark_dub",
    "tts_rate": 1.0,
    "tts_pitch": 0.90,
    "voice_preset": "jarvis_cinema_tr",
    "voice_pitch_hz": -1,
    "voice_rate_pct": 4,
    "hologram_fx_amount": 0,
    "reverb_amount": 0,
    "hologram_voice_fx": True,
    "elevenlabs_api_key": "",
    "elevenlabs_voice_id": "",
    "sfx_enabled": True,
    "ai_provider": "auto",  # auto | gemini | groq | openai | ollama | offline
    "gemini_api_key": "",
    "gemini_model": "gemini-3.5-flash-lite",
    "groq_api_key": "",
    "groq_model": "llama-3.3-70b-versatile",
    "openai_api_key": "",
    "openai_model": "gpt-4o-mini",
    "ollama_url": "http://127.0.0.1:11434",
    "ollama_model": "qwen2.5:3b",
    "allow_terminal_commands": True,
    "theme_mode": "cyan",  # cyan | amber | combat
}


def load_config() -> dict[str, Any]:
    cfg = dict(DEFAULT_CONFIG)
    if CONFIG_PATH.exists():
        try:
            with CONFIG_PATH.open("r", encoding="utf-8") as f:
                saved = json.load(f)
            if isinstance(saved, dict):
                cfg.update(saved)
        except Exception:
            pass

    # Allow environment variables as fallback when keys aren't stored in config.json
    if not cfg.get("gemini_api_key") and os.environ.get("GEMINI_API_KEY"):
        cfg["gemini_api_key"] = os.environ["GEMINI_API_KEY"]
    if not cfg.get("groq_api_key") and os.environ.get("GROQ_API_KEY"):
        cfg["groq_api_key"] = os.environ["GROQ_API_KEY"]
    if not cfg.get("openai_api_key") and os.environ.get("OPENAI_API_KEY"):
        cfg["openai_api_key"] = os.environ["OPENAI_API_KEY"]
    return cfg


def save_config(updates: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config()
    for key, value in updates.items():
        if key not in DEFAULT_CONFIG:
            continue
        # Don't overwrite existing key with masked placeholder
        if key in ("gemini_api_key", "groq_api_key", "openai_api_key", "elevenlabs_api_key") and isinstance(value, str):
            if value.startswith("••") or value == "__KEEP__":
                continue
        cfg[key] = value
    with CONFIG_PATH.open("w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2, ensure_ascii=False)
    return cfg


def get_public_config() -> dict[str, Any]:
    cfg = load_config()
    public = dict(cfg)
    for secret_key in ("gemini_api_key", "groq_api_key", "openai_api_key", "elevenlabs_api_key"):
        raw = str(cfg.get(secret_key) or "")
        public[f"{secret_key}_set"] = bool(raw.strip())
        if len(raw) > 8:
            public[secret_key] = f"••••••{raw[-4:]}"
        elif raw:
            public[secret_key] = "••••••"
        else:
            public[secret_key] = ""
    return public
