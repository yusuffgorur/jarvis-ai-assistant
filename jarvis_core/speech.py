"""Cinematic Original J.A.R.V.I.S. Neural TTS (Free Edge Neural + Optional ElevenLabs) & Server STT."""
from __future__ import annotations

import asyncio
import base64
import hashlib
import io
import json
import re
import threading
import time
import urllib.error
import urllib.request
import wave
from collections import OrderedDict
from typing import Any

from .config import DATA_DIR, load_config
from .database import add_log

TTS_CACHE_DIR = DATA_DIR / "tts_cache"
TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)

VOICE_PRESETS: dict[str, dict[str, Any]] = {
    "jarvis_cinema_tr": {
        "label": "J.A.R.V.I.S. Yerli Stüdyo — Ahmet (Sabit Tek Ses, Önerilen)",
        "voice": "tr-TR-AhmetNeural",
        "pitch_hz": -1,
        "rate_pct": 4,
        "hologram_fx_amount": 0,
        "reverb_amount": 0,
    },
    "jarvis_helmet_tr": {
        "label": "Mark XLII Zırh İçi — Ahmet (Hafif Kask Akustiği)",
        "voice": "tr-TR-AhmetNeural",
        "pitch_hz": -2,
        "rate_pct": 4,
        "hologram_fx_amount": 18,
        "reverb_amount": 10,
    },
    "jarvis_brian_tr": {
        "label": "Brian Çok Dilli (İngilizce Ağırlıklı)",
        "voice": "en-US-BrianMultilingualNeural",
        "pitch_hz": -2,
        "rate_pct": 0,
        "hologram_fx_amount": 0,
        "reverb_amount": 0,
    },
    "jarvis_andrew_tr": {
        "label": "Andrew Çok Dilli",
        "voice": "en-US-AndrewMultilingualNeural",
        "pitch_hz": -2,
        "rate_pct": 2,
        "hologram_fx_amount": 0,
        "reverb_amount": 0,
    },
    "jarvis_tr_female": {
        "label": "F.R.I.D.A.Y. Türkçe — Emel Nöral",
        "voice": "tr-TR-EmelNeural",
        "pitch_hz": 0,
        "rate_pct": 3,
        "hologram_fx_amount": 0,
        "reverb_amount": 0,
    },
}

_TTS_CACHE: OrderedDict[str, bytes] = OrderedDict()
_TTS_CACHE_LOCK = threading.Lock()
_MAX_CACHE_ITEMS = 50


def _fmt_signed(val: int, unit: str) -> str:
    sign = "+" if val >= 0 else ""
    return f"{sign}{val}{unit}"


def _synthesize_edge_sync(text: str, voice: str, rate: str, pitch: str) -> bytes:
    import edge_tts

    async def _run(v: str) -> bytes:
        comm = edge_tts.Communicate(text=text, voice=v, rate=rate, pitch=pitch)
        chunks: list[bytes] = []
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                chunks.append(chunk["data"])
        return b"".join(chunks)

    loop = asyncio.new_event_loop()
    try:
        asyncio.set_event_loop(loop)
        last_err: Exception | None = None
        # Retry the exact same voice so Jarvis NEVER randomly switches to a different voice mid-session
        for _ in range(2):
            try:
                data = loop.run_until_complete(asyncio.wait_for(_run(voice), timeout=10.0))
                if data:
                    return data
            except Exception as exc:
                last_err = exc
        if last_err:
            raise last_err
        return b""
    finally:
        loop.close()


GEMINI_TTS_VOICES: dict[str, str] = {
    "Orus": "Orus — Keskin & Otoriter Beyefendi (Önerilen)",
    "Sadaltager": "Sadaltager — Bilge, Sakin & Kültürlü Bariton",
    "Schedar": "Schedar — Dengeli, Akıcı & Sinematik",
    "Iapetus": "Iapetus — Net, Zeki & Modern Teknoloji Sesi",
    "Rasalgethi": "Rasalgethi — Olgun & Bilgilendirici Stüdyo",
    "Umbriel": "Umbriel — Rahat, Soğukkanlı & Derin",
    "Charon": "Charon — Derin & Sakin Sinema Baritonu",
    "Enceladus": "Enceladus — Yumuşak & Sofistike Stüdyo",
    "Alnilam": "Alnilam — Tok & Kararlı Komuta Sesi",
    "Fenrir": "Fenrir — Çok Derin & Güçlü",
}

GEMINI_TTS_STYLES: dict[str, str] = {
    "stark_dub": "Sakin, soğukkanlı, kibar ve tok sesli bir yapay zeka asistanı gibi temiz Türkçe ile yalnızca şunu oku: ",
    "helmet_tactical": "Net, seri ve soğukkanlı taktik yapay zeka tonuyla temiz Türkçe ile yalnızca şunu oku: ",
    "natural_butler": "Sakin ve doğal Türkçe asistan tonuyla yalnızca şunu oku: ",
}

# Smart circuit breaker: prevents 25-second hangs when Gemini TTS hits 429 quota or stalls
_GEMINI_TTS_COOLDOWN_UNTIL = 0.0
_GEMINI_TTS_CONSEC_FAILS = 0


def _pcm_to_wav(pcm_bytes: bytes, sample_rate: int = 24000, channels: int = 1, sampwidth: int = 2) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(sampwidth)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)
    return buf.getvalue()


def _synthesize_gemini_tts(
    text: str,
    api_key: str,
    voice_name: str = "Orus",
    style_id: str = "stark_dub",
) -> tuple[bytes, str]:
    """Synthesize cinema-grade Turkish speech via Google Gemini Studio TTS (snappy 6s timeout)."""
    model = "gemini-2.5-flash-preview-tts"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key.strip()}"
    style_prefix = GEMINI_TTS_STYLES.get(style_id, GEMINI_TTS_STYLES["stark_dub"])
    director_prompt = f"{style_prefix}{text}"
    payload = {
        "contents": [{"parts": [{"text": director_prompt}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {
                        "voiceName": voice_name or "Orus",
                    }
                }
            },
        },
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=4.5) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    candidates = data.get("candidates") or []
    if not candidates:
        raise RuntimeError("Gemini TTS boş yanıt döndürdü.")
    parts = (candidates[0].get("content") or {}).get("parts") or []
    inline = None
    for part in parts:
        if "inlineData" in part and part["inlineData"].get("data"):
            inline = part["inlineData"]
            break
    if not inline:
        raise RuntimeError("Gemini TTS ses verisi içermiyor.")

    raw_bytes = base64.b64decode(inline["data"])
    mime = str(inline.get("mimeType") or "audio/L16;codec=pcm;rate=24000")
    low_mime = mime.lower()

    if "pcm" in low_mime or "l16" in low_mime or not (raw_bytes[:4] in (b"RIFF", b"OggS", b"fLaC") or raw_bytes[:3] == b"ID3"):
        rate_m = re.search(r"rate=(\d+)", low_mime)
        rate = int(rate_m.group(1)) if rate_m else 24000
        return _pcm_to_wav(raw_bytes, sample_rate=rate), "audio/wav"

    return raw_bytes, mime.split(";")[0]


def _synthesize_elevenlabs(text: str, api_key: str, voice_id: str) -> bytes:
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id.strip()}"
    # Prefer eleven_flash_v2_5 (ultra-fast 75ms, supports Turkish, uses 50% fewer free credits), fallback to multilingual_v2
    for model_id in ("eleven_flash_v2_5", "eleven_multilingual_v2"):
        payload = {
            "text": text,
            "model_id": model_id,
            "voice_settings": {
                "stability": 0.58,
                "similarity_boost": 0.80,
                "style": 0.22,
                "use_speaker_boost": True,
            },
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "xi-api-key": api_key.strip(),
                "Content-Type": "application/json",
                "Accept": "audio/mpeg",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                return resp.read()
        except Exception:
            if model_id == "eleven_multilingual_v2":
                raise
    return b""


def _normalize_for_speech(text: str) -> str:
    """Ensure dotted acronyms like J.A.R.V.I.S. are spoken naturally as words, not spelled letter by letter."""
    out = re.sub(r"J\.A\.R\.V\.I\.S\.?", "Jarvis", text, flags=re.IGNORECASE)
    out = re.sub(r"F\.R\.I\.D\.A\.Y\.?", "Friday", out, flags=re.IGNORECASE)
    out = re.sub(r"\barc\s+reakt", "ark reakt", out, flags=re.IGNORECASE)
    out = re.sub(r"\barc\s+çekirde", "ark çekirde", out, flags=re.IGNORECASE)
    return out


def synthesize_jarvis_speech(
    text: str,
    preset_override: str | None = None,
    pitch_hz_override: int | None = None,
    rate_pct_override: int | None = None,
    gemini_voice_override: str | None = None,
    gemini_style_override: str | None = None,
) -> tuple[bytes | None, str, str]:
    """Synthesize J.A.R.V.I.S. speech -> returns (audio_bytes, mime_type, error_message)."""
    clean_text = _normalize_for_speech(text.strip())
    if not clean_text:
        return None, "audio/mpeg", "Boş metin."

    cfg = load_config()
    engine = cfg.get("tts_engine", "neural")

    # 1. Google Gemini Studio TTS (Free API Key supported, cinema dubbing quality + fast circuit breaker!)
    global _GEMINI_TTS_COOLDOWN_UNTIL, _GEMINI_TTS_CONSEC_FAILS
    if engine == "gemini" and (cfg.get("gemini_api_key") or "").strip():
        g_key = cfg["gemini_api_key"].strip()
        g_voice = gemini_voice_override or cfg.get("gemini_tts_voice") or "Orus"
        g_style = gemini_style_override or cfg.get("gemini_tts_style") or "stark_dub"
        cache_key = f"gemini|{g_voice}|{g_style}|{clean_text}"
        g_disk = TTS_CACHE_DIR / f"{hashlib.sha1(cache_key.encode('utf-8')).hexdigest()}.wav"
        with _TTS_CACHE_LOCK:
            if cache_key in _TTS_CACHE:
                _TTS_CACHE.move_to_end(cache_key)
                return _TTS_CACHE[cache_key], "audio/wav", ""
        if g_disk.exists():
            try:
                audio_bytes = g_disk.read_bytes()
                if len(audio_bytes) > 500:
                    with _TTS_CACHE_LOCK:
                        _TTS_CACHE[cache_key] = audio_bytes
                    return audio_bytes, "audio/wav", ""
            except Exception:
                pass

        # Skip slow stalled Gemini network calls during cooldown (instant 0.3s fallback instead of 25s freeze!)
        now_ts = time.time()
        if now_ts >= _GEMINI_TTS_COOLDOWN_UNTIL:
            try:
                audio_bytes, mime = _synthesize_gemini_tts(clean_text, g_key, voice_name=g_voice, style_id=g_style)
                if audio_bytes:
                    _GEMINI_TTS_CONSEC_FAILS = 0
                    _GEMINI_TTS_COOLDOWN_UNTIL = 0.0
                    try:
                        g_disk.write_bytes(audio_bytes)
                    except Exception:
                        pass
                    with _TTS_CACHE_LOCK:
                        _TTS_CACHE[cache_key] = audio_bytes
                        if len(_TTS_CACHE) > _MAX_CACHE_ITEMS:
                            _TTS_CACHE.popitem(last=False)
                    return audio_bytes, mime, ""
            except urllib.error.HTTPError as exc:
                err_detail = ""
                try:
                    err_detail = exc.read().decode("utf-8", errors="replace")[:140]
                except Exception:
                    pass
                if exc.code == 429:
                    _GEMINI_TTS_COOLDOWN_UNTIL = now_ts + 180.0
                else:
                    _GEMINI_TTS_CONSEC_FAILS += 1
                    if _GEMINI_TTS_CONSEC_FAILS >= 2:
                        _GEMINI_TTS_COOLDOWN_UNTIL = now_ts + 120.0
                add_log("VOICE.GEMINI", f"Gemini TTS HTTP {exc.code} (hızlı yedek aktif): {err_detail}", "WARN")
            except Exception as exc:
                _GEMINI_TTS_CONSEC_FAILS += 1
                _GEMINI_TTS_COOLDOWN_UNTIL = now_ts + 90.0
                add_log("VOICE.GEMINI", f"Gemini TTS zaman aşımı (hızlı yedek 90sn aktif): {exc}", "WARN")

    # 2. Optional ElevenLabs engine if user configured their own Voice Design / licensed voice
    if (
        engine == "elevenlabs"
        and (cfg.get("elevenlabs_api_key") or "").strip()
        and (cfg.get("elevenlabs_voice_id") or "").strip()
    ):
        el_key = cfg["elevenlabs_api_key"].strip()
        el_vid = cfg["elevenlabs_voice_id"].strip()
        cache_key = f"el|{el_vid}|{clean_text}"
        el_disk = TTS_CACHE_DIR / f"{hashlib.sha1(cache_key.encode('utf-8')).hexdigest()}.mp3"
        with _TTS_CACHE_LOCK:
            if cache_key in _TTS_CACHE:
                _TTS_CACHE.move_to_end(cache_key)
                return _TTS_CACHE[cache_key], "audio/mpeg", ""
        if el_disk.exists():
            try:
                audio_bytes = el_disk.read_bytes()
                if len(audio_bytes) > 500:
                    with _TTS_CACHE_LOCK:
                        _TTS_CACHE[cache_key] = audio_bytes
                    return audio_bytes, "audio/mpeg", ""
            except Exception:
                pass
        try:
            audio_bytes = _synthesize_elevenlabs(clean_text, el_key, el_vid)
            if audio_bytes:
                try:
                    el_disk.write_bytes(audio_bytes)
                except Exception:
                    pass
                with _TTS_CACHE_LOCK:
                    _TTS_CACHE[cache_key] = audio_bytes
                    if len(_TTS_CACHE) > _MAX_CACHE_ITEMS:
                        _TTS_CACHE.popitem(last=False)
                return audio_bytes, "audio/mpeg", ""
        except Exception as exc:
            add_log("VOICE.EL", f"ElevenLabs hatası, yerel nöral sese dönüldü: {exc}", "WARN")

    # 3. Default: Free Studio Neural TTS with fine-grained pitch & calm cadence controls
    preset_id = preset_override or cfg.get("voice_preset") or "jarvis_cinema_tr"
    if preset_id == "jarvis_tr_dub":
        preset_id = "jarvis_cinema_tr"
    preset = VOICE_PRESETS.get(preset_id, VOICE_PRESETS["jarvis_cinema_tr"])

    voice = preset["voice"]
    pitch_val = int(
        pitch_hz_override
        if pitch_hz_override is not None
        else cfg.get("voice_pitch_hz", preset["pitch_hz"])
    )
    rate_val = int(
        rate_pct_override
        if rate_pct_override is not None
        else cfg.get("voice_rate_pct", preset["rate_pct"])
    )

    pitch_val = max(-22, min(10, pitch_val))
    rate_val = max(-25, min(25, rate_val))
    pitch_str = _fmt_signed(pitch_val, "Hz")
    rate_str = _fmt_signed(rate_val, "%")

    cache_key = f"{voice}|{rate_str}|{pitch_str}|{clean_text}"
    disk_file = TTS_CACHE_DIR / f"{hashlib.sha1(cache_key.encode('utf-8')).hexdigest()}.mp3"

    with _TTS_CACHE_LOCK:
        if cache_key in _TTS_CACHE:
            _TTS_CACHE.move_to_end(cache_key)
            return _TTS_CACHE[cache_key], "audio/mpeg", ""

    # Instant hit from persistent disk cache (<2ms!)
    if disk_file.exists():
        try:
            audio_bytes = disk_file.read_bytes()
            if len(audio_bytes) > 500:
                with _TTS_CACHE_LOCK:
                    _TTS_CACHE[cache_key] = audio_bytes
                    if len(_TTS_CACHE) > _MAX_CACHE_ITEMS:
                        _TTS_CACHE.popitem(last=False)
                return audio_bytes, "audio/mpeg", ""
        except Exception:
            pass

    try:
        audio_bytes = _synthesize_edge_sync(clean_text, voice=voice, rate=rate_str, pitch=pitch_str)
        if not audio_bytes:
            return None, "audio/mpeg", "Ses sentezlenemedi."
        try:
            disk_file.write_bytes(audio_bytes)
        except Exception:
            pass
        with _TTS_CACHE_LOCK:
            _TTS_CACHE[cache_key] = audio_bytes
            if len(_TTS_CACHE) > _MAX_CACHE_ITEMS:
                _TTS_CACHE.popitem(last=False)
        return audio_bytes, "audio/mpeg", ""
    except Exception as exc:
        add_log("VOICE.TTS", f"Nöral TTS hatası: {exc}", "WARN")
        return None, "audio/mpeg", str(exc)


def prewarm_greeting_tts() -> None:
    """Pre-generate startup greeting & wake ack in background so they play instantly."""
    try:
        cfg = load_config()
        name = cfg.get("user_name") or "Efendim"
        synthesize_jarvis_speech(f"Hoş geldiniz, {name}. Tüm sistemler çevrimiçi, Jarvis emrinizde.")
        synthesize_jarvis_speech(f"Dinliyorum, {name}.")
    except Exception:
        pass


_WAKE_WORD_RE = re.compile(
    r"\b(jarvis|jarv[ıi]s|carvis|carv[ıi]s|cervis|cerv[ıi]s|yarvis|yarv[ıi]s|cavis|çarvis|harvis|garvis|canvis|şarvis|jerv[ıi]s|djarvis|servis|derviş|dervis|yarış)\b",
    re.IGNORECASE,
)


def _extract_alternatives(raw_result: Any) -> list[str]:
    if isinstance(raw_result, str):
        return [raw_result.strip()] if raw_result.strip() else []
    if isinstance(raw_result, dict):
        alts = raw_result.get("alternative") or []
        return [str(a.get("transcript") or "").strip() for a in alts if str(a.get("transcript") or "").strip()]
    return []


def check_wake_wav_bytes(wav_bytes: bytes, language: str = "tr-TR") -> dict[str, Any]:
    """Dual-language parallel wake-word detector (runs tr-TR and en-US simultaneously for ~99% 'Jarvis' accuracy)."""
    if not wav_bytes or len(wav_bytes) < 200:
        return {"ok": False, "woke": False, "command": "", "heard": ""}

    try:
        from concurrent.futures import ThreadPoolExecutor
        import speech_recognition as sr

        with sr.AudioFile(io.BytesIO(wav_bytes)) as source:
            audio = sr.Recognizer().record(source)

        def _rec(lang: str) -> list[str]:
            try:
                r = sr.Recognizer()
                res = r.recognize_google(audio, language=lang, show_all=True)
                return _extract_alternatives(res)
            except Exception:
                return []

        with ThreadPoolExecutor(max_workers=2) as pool:
            f_tr = pool.submit(_rec, language)
            f_en = pool.submit(_rec, "en-US")
            tr_alts = f_tr.result()
            en_alts = f_en.result()

        # Check English top alternatives first for exact "Jarvis" (or clipped "Jar" / "Jarred" when trailing "vis" is soft!),
        # and also check Turkish alternatives for phonetic matches.
        strict_en_re = re.compile(
            r"\b(jarvis|jarvus|jarvas|jarv\w*|charvis|garvis|travis|javis|jarred|jared)\b",
            re.IGNORECASE,
        )
        short_jar_re = re.compile(r"^(?:hey\s+)?(jar|car|jarv|carv|jervis|jarvis)$", re.IGNORECASE)
        woke = False
        matched_en = ""
        for a in en_alts[:5]:
            if strict_en_re.search(a) or short_jar_re.match(a.strip()):
                woke = True
                matched_en = a
                break
        if not woke:
            for a in tr_alts[:5]:
                if _WAKE_WORD_RE.search(a) or short_jar_re.match(a.strip()):
                    woke = True
                    break

        best_tr = tr_alts[0] if tr_alts else ""
        best_en = en_alts[0] if en_alts else ""
        heard_preview = best_tr or best_en

        if not woke:
            if heard_preview:
                add_log("WAKE.HEARD", f"Uyandırma yok: {heard_preview[:45]}")
            return {"ok": True, "woke": False, "command": "", "heard": heard_preview}

        # Extract any inline Turkish command spoken right after "Jarvis ..."
        inline_cmd = ""
        if best_tr:
            if _WAKE_WORD_RE.search(best_tr):
                after = _WAKE_WORD_RE.split(best_tr, maxsplit=1)[-1].strip(" ,.:;-")
                inline_cmd = after
            elif len(best_tr.split()) >= 2:
                # English caught "Jarvis" at start, Turkish transcribed first word differently -> drop first word!
                parts = best_tr.split()
                if len(parts) >= 3 or (len(parts) == 2 and len(parts[1]) >= 3):
                    inline_cmd = " ".join(parts[1:]).strip(" ,.:;-")

        add_log("WAKE.HIT", f"UYANDI! ({best_en or best_tr}) -> komut: '{inline_cmd}'")
        return {
            "ok": True,
            "woke": True,
            "command": inline_cmd,
            "heard": best_tr or matched_en or "Jarvis",
        }
    except Exception as exc:
        add_log("WAKE.ERR", f"Uyandırma hatası: {exc}", "WARN")
        return {"ok": False, "woke": False, "command": "", "heard": ""}


def transcribe_wav_bytes(wav_bytes: bytes, language: str = "tr-TR", quiet: bool = False) -> dict[str, Any]:
    """Transcribe 16-bit PCM WAV bytes reliably on the server."""
    if not wav_bytes or len(wav_bytes) < 200:
        return {"ok": False, "text": "", "message": "Ses kaydı çok kısa veya boş."}

    try:
        import speech_recognition as sr

        recognizer = sr.Recognizer()
        recognizer.energy_threshold = 120
        with sr.AudioFile(io.BytesIO(wav_bytes)) as source:
            audio = recognizer.record(source)

        text = recognizer.recognize_google(audio, language=language)
        clean = (text or "").strip()
        if clean:
            if not quiet:
                add_log("VOICE.STT", f"Algılandı: {clean[:70]}")
            return {"ok": True, "text": clean}
        return {"ok": False, "text": "", "message": "Konuşma algılanamadı."}
    except Exception as exc:
        name = type(exc).__name__
        if name == "UnknownValueError":
            return {"ok": False, "text": "", "message": "Ne söylediğinizi tam anlayamadım, tekrar dener misiniz?"}
        if name == "RequestError":
            if not quiet:
                add_log("VOICE.STT", f"STT servis hatası: {exc}", "WARN")
            return {"ok": False, "text": "", "message": "Ses tanıma servisine ulaşılamadı (internet bağlantısını kontrol edin)."}
        if not quiet:
            add_log("VOICE.STT", f"STT hatası: {exc}", "ERROR")
        return {"ok": False, "text": "", "message": f"Ses çözümleme hatası: {exc}"}
