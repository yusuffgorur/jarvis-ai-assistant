"""J.A.R.V.I.S. Mark VII Local HTTP + SSE Server."""
from __future__ import annotations

import json
import mimetypes
import os
import sys
import time
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from jarvis_core.brain import get_brain_status, process_command
from jarvis_core.config import BASE_DIR, SCREENSHOTS_DIR, get_public_config, load_config, save_config
from jarvis_core.speech import (
    VOICE_PRESETS,
    check_wake_wav_bytes,
    prewarm_greeting_tts,
    synthesize_jarvis_speech,
    transcribe_wav_bytes,
)
from jarvis_core.database import (
    add_log,
    add_note,
    add_task,
    add_timer,
    clear_messages,
    delete_note,
    delete_task,
    delete_timer,
    list_logs,
    list_messages,
    list_notes,
    list_tasks,
    list_timers,
    mark_timer_triggered,
    toggle_task,
)
from jarvis_core.system_control import (
    control_audio,
    get_now_playing,
    get_telemetry,
    handle_air_gesture,
    lock_workstation,
    open_application,
    run_terminal_command,
    save_blueprint_png,
    take_screenshot,
)
from jarvis_core.tools import fetch_image_proxy, get_detailed_weather, get_finance_chart, get_finance_snapshot, get_news, get_news_detail, get_weather

STATIC_DIR = BASE_DIR / "static"
VERSION_FILE = BASE_DIR / "VERSION"
HOST = os.environ.get("JARVIS_HOST", "127.0.0.1")
PORT = int(os.environ.get("JARVIS_PORT", "8765"))


def _get_app_version() -> str:
    try:
        if VERSION_FILE.exists():
            val = VERSION_FILE.read_text(encoding="utf-8").strip().lstrip("v")
            if val:
                return val
    except Exception:
        pass
    return "0.9.8-beta"

# Ensure modern WebAssembly & ES module MIME types are always registered on Windows
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/octet-stream", ".task")
mimetypes.add_type("model/gltf-binary", ".glb")
mimetypes.add_type("model/gltf+json", ".gltf")


class JarvisRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        # Suppress noisy access logs; important events go to SQLite HUD logs
        pass

    def _send_json(self, data: Any, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}

    def _serve_file(self, file_path: Path) -> None:
        if not file_path.exists() or not file_path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "Not Found")
            return
        mime, _ = mimetypes.guess_type(str(file_path))
        if not mime:
            mime = "application/octet-stream"
        data = file_path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        if file_path.suffix.lower() in (".glb", ".wasm", ".jpg", ".png"):
            self.send_header("Cache-Control", "public, max-age=3600")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def _handle_sse_telemetry(self) -> None:
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        try:
            while True:
                timers = list_timers()
                fired = []
                for t in timers:
                    if t["expired"] and not t["triggered"]:
                        mark_timer_triggered(t["id"])
                        t["triggered"] = True
                        fired.append(t)
                        add_log("MEM.TIMER", f"SÜRE DOLDU: {t['label']}", "WARN")

                payload = {
                    "telemetry": get_telemetry(),
                    "timers": timers,
                    "fired_timers": fired,
                    "brain": get_brain_status(),
                }
                chunk = f"data: {json.dumps(payload, ensure_ascii=False)}\n\n".encode("utf-8")
                self.wfile.write(chunk)
                self.wfile.flush()
                time.sleep(1.2)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception:
            pass

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/stream":
            self._handle_sse_telemetry()
            return
        if path == "/api/bootstrap":
            cfg = get_public_config()
            self._send_json(
                {
                    "ok": True,
                    "version": _get_app_version(),
                    "config": cfg,
                    "voice_presets": VOICE_PRESETS,
                    "brain": get_brain_status(),
                    "telemetry": get_telemetry(),
                    "notes": list_notes(30),
                    "tasks": list_tasks(50),
                    "timers": list_timers(),
                    "messages": list_messages(30),
                    "logs": list_logs(25),
                }
            )
            return
        if path == "/api/telemetry":
            self._send_json({"ok": True, "telemetry": get_telemetry(), "brain": get_brain_status()})
            return
        if path == "/api/config":
            self._send_json({"ok": True, "config": get_public_config(), "brain": get_brain_status()})
            return
        if path == "/api/notes":
            self._send_json({"ok": True, "notes": list_notes(50)})
            return
        if path == "/api/tasks":
            self._send_json({"ok": True, "tasks": list_tasks(80)})
            return
        if path == "/api/timers":
            self._send_json({"ok": True, "timers": list_timers()})
            return
        if path == "/api/logs":
            self._send_json({"ok": True, "logs": list_logs(30)})
            return
        if path == "/api/weather":
            city = (qs.get("city") or [load_config().get("city", "Istanbul")])[0]
            self._send_json(get_weather(city))
            return
        if path == "/api/weather/detailed":
            city = (qs.get("city") or [load_config().get("city", "Kayseri")])[0]
            refresh = (qs.get("refresh") or ["0"])[0] == "1"
            self._send_json(get_detailed_weather(city, force_refresh=refresh))
            return
        if path == "/api/news":
            topic = (qs.get("topic") or [""])[0]
            limit = int((qs.get("limit") or ["5"])[0] or "5")
            refresh = (qs.get("refresh") or ["0"])[0] == "1"
            self._send_json(get_news(topic, limit=limit, force_refresh=refresh))
            return
        if path == "/api/news/detail":
            url = (qs.get("url") or [""])[0]
            self._send_json(get_news_detail(url))
            return
        if path == "/api/finance":
            refresh = (qs.get("refresh") or ["0"])[0] == "1"
            self._send_json(get_finance_snapshot(force_refresh=refresh))
            return
        if path == "/api/finance/chart":
            code = (qs.get("code") or ["USDTRY"])[0]
            rng = (qs.get("range") or ["5d"])[0]
            self._send_json(get_finance_chart(code, rng))
            return
        if path == "/api/media/now":
            self._send_json(get_now_playing())
            return
        if path == "/api/img-proxy":
            url = (qs.get("url") or [""])[0]
            data, ctype = fetch_image_proxy(url)
            if data:
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", ctype or "image/jpeg")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "public, max-age=1800")
                self.end_headers()
                self.wfile.write(data)
            else:
                self.send_error(HTTPStatus.NOT_FOUND)
            return
        if path == "/api/model3d/status":
            models_dir = STATIC_DIR / "models"
            target_glb = models_dir / "mark42.glb"
            meta_file = models_dir / "mark42.meta.json"
            if target_glb.exists() and target_glb.is_file():
                orig_name = "mark42.glb"
                try:
                    if meta_file.exists():
                        orig_name = json.loads(meta_file.read_text(encoding="utf-8")).get("name") or orig_name
                except Exception:
                    pass
                self._send_json(
                    {
                        "ok": True,
                        "exists": True,
                        "url": "/models/mark42.glb",
                        "name": orig_name,
                        "size_mb": round(target_glb.stat().st_size / (1024 * 1024), 2),
                    }
                )
            else:
                self._send_json({"ok": True, "exists": False})
            return
        if path.startswith("/api/screenshots/"):
            filename = Path(path.split("/api/screenshots/", 1)[1]).name
            target = (SCREENSHOTS_DIR / filename).resolve()
            if SCREENSHOTS_DIR.resolve() in target.parents:
                self._serve_file(target)
            else:
                self.send_error(HTTPStatus.FORBIDDEN)
            return

        # Static HUD files
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        target = (STATIC_DIR / rel).resolve()
        if STATIC_DIR.resolve() not in target.parents and target != STATIC_DIR.resolve():
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        self._serve_file(target)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        # Binary GLB 3D model upload (persists custom Iron Man Mark 42 .glb locally)
        if path == "/api/model3d/upload":
            qs = urllib.parse.urlparse(self.path).query
            params = urllib.parse.parse_qs(qs)
            orig_name = Path((params.get("name") or ["mark42.glb"])[0]).name
            if not orig_name.lower().endswith(".glb"):
                orig_name = "mark42.glb"
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length <= 12 or length > 120 * 1024 * 1024:
                self._send_json({"ok": False, "message": "Geçersiz .glb dosya boyutu (maks 120 MB)."}, HTTPStatus.BAD_REQUEST)
                return
            raw_glb = self.rfile.read(length)
            if raw_glb[:4] != b"glTF":
                self._send_json({"ok": False, "message": "Geçerli bir ikili .glb (glTF 2.0) dosyası değil."}, HTTPStatus.BAD_REQUEST)
                return
            models_dir = STATIC_DIR / "models"
            models_dir.mkdir(parents=True, exist_ok=True)
            target_glb = models_dir / "mark42.glb"
            target_glb.write_bytes(raw_glb)
            (models_dir / "mark42.meta.json").write_text(
                json.dumps({"name": orig_name}, ensure_ascii=False), encoding="utf-8"
            )
            size_mb = round(len(raw_glb) / (1024 * 1024), 2)
            add_log("3D.MODEL", f"Özel Mark 42 3D modeli kaydedildi: {orig_name} ({size_mb} MB)")
            self._send_json({"ok": True, "url": "/models/mark42.glb", "name": orig_name, "size_mb": size_mb})
            return

        # Binary WAV upload for reliable server-side Turkish STT & dual-language wake detection
        if path == "/api/stt":
            qs = urllib.parse.parse_qs(parsed.query)
            mode = (qs.get("mode") or [""])[0]
            length = int(self.headers.get("Content-Length", "0") or "0")
            wav_bytes = self.rfile.read(length) if length > 0 else b""
            lang = load_config().get("language", "tr-TR")
            if mode == "wake":
                result = check_wake_wav_bytes(wav_bytes, language=lang)
            else:
                result = transcribe_wav_bytes(wav_bytes, language=lang, quiet=False)
            self._send_json(result)
            return

        body = self._read_json()

        if path == "/api/tts":
            text = str(body.get("text", "")).strip()
            preset = body.get("preset")
            pitch_hz = body.get("pitch_hz")
            rate_pct = body.get("rate_pct")
            gemini_voice = body.get("gemini_voice")
            gemini_style = body.get("gemini_style")
            audio_bytes, mime_type, err = synthesize_jarvis_speech(
                text,
                preset_override=preset,
                pitch_hz_override=int(pitch_hz) if pitch_hz is not None else None,
                rate_pct_override=int(rate_pct) if rate_pct is not None else None,
                gemini_voice_override=gemini_voice,
                gemini_style_override=gemini_style,
            )
            if audio_bytes:
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", mime_type or "audio/mpeg")
                self.send_header("Content-Length", str(len(audio_bytes)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(audio_bytes)
            else:
                self._send_json({"ok": False, "message": err or "TTS hatası"}, HTTPStatus.SERVICE_UNAVAILABLE)
            return

        if path == "/api/command":
            text = str(body.get("text", "")).strip()
            res = process_command(text)
            res["logs"] = list_logs(25)
            self._send_json(res)
            return
        if path == "/api/config":
            save_config(body)
            add_log("CORE.CFG", "Sistem yapılandırması güncellendi")
            self._send_json({"ok": True, "config": get_public_config(), "brain": get_brain_status()})
            return
        if path == "/api/notes":
            content = str(body.get("content", "")).strip()
            if not content:
                self._send_json({"ok": False, "message": "Not içeriği boş olamaz."}, HTTPStatus.BAD_REQUEST)
                return
            note = add_note(content, str(body.get("title", "")))
            add_log("MEM.NOTE", f"Not oluşturuldu: {note['title']}")
            self._send_json({"ok": True, "note": note, "notes": list_notes(30)})
            return
        if path == "/api/tasks":
            title = str(body.get("title", "")).strip()
            if not title:
                self._send_json({"ok": False, "message": "Görev başlığı boş olamaz."}, HTTPStatus.BAD_REQUEST)
                return
            task = add_task(title, str(body.get("priority", "normal")))
            add_log("MEM.TASK", f"Görev oluşturuldu: {task['title']}")
            self._send_json({"ok": True, "task": task, "tasks": list_tasks(50)})
            return
        if path == "/api/timers":
            secs = int(body.get("duration_seconds", 60))
            label = str(body.get("label", "Zamanlayıcı"))
            timer = add_timer(label, secs)
            add_log("MEM.TIMER", f"Zamanlayıcı başlatıldı: {label} ({secs}sn)")
            self._send_json({"ok": True, "timer": timer, "timers": list_timers()})
            return
        if path == "/api/messages/clear":
            clear_messages()
            add_log("CORE.CHAT", "Sohbet geçmişi temizlendi")
            self._send_json({"ok": True})
            return
        if path == "/api/gesture":
            act = str(body.get("action", "")).strip()
            res = handle_air_gesture(
                act,
                x=float(body.get("x", 0.5)),
                y=float(body.get("y", 0.5)),
                delta=int(body.get("delta", 0)),
            )
            self._send_json(res)
            return
        if path == "/api/drawing/save":
            self._send_json(save_blueprint_png(str(body.get("data_url", ""))))
            return
        if path == "/api/open-url":
            import webbrowser

            url = str(body.get("url", "")).strip()
            if not url.lower().startswith(("http://", "https://")):
                self._send_json({"ok": False, "message": "Geçersiz URL."}, HTTPStatus.BAD_REQUEST)
                return
            try:
                webbrowser.open(url)
                add_log("HUD.WEB", f"Tarayıcıda açıldı: {url[:70]}")
                self._send_json({"ok": True})
            except Exception as exc:
                self._send_json({"ok": False, "message": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        if path == "/api/quick-action":
            action = str(body.get("action", "")).strip()
            if action == "screenshot":
                self._send_json(take_screenshot())
            elif action in ("mute", "up", "down", "play_pause", "next", "prev"):
                self._send_json(control_audio(action, int(body.get("steps", 5))))
            elif action == "open_app":
                self._send_json(open_application(str(body.get("target", ""))))
            elif action == "lock":
                self._send_json(lock_workstation())
            elif action == "terminal":
                self._send_json(run_terminal_command(str(body.get("command", ""))))
            else:
                self._send_json({"ok": False, "message": "Bilinmeyen hızlı aksiyon."}, HTTPStatus.BAD_REQUEST)
            return

        self.send_error(HTTPStatus.NOT_FOUND)

    def do_PATCH(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        body = self._read_json()

        if path.startswith("/api/tasks/"):
            try:
                task_id = int(path.split("/api/tasks/", 1)[1])
            except ValueError:
                self.send_error(HTTPStatus.BAD_REQUEST)
                return
            updated = toggle_task(task_id, body.get("done") if "done" in body else None)
            if not updated:
                self.send_error(HTTPStatus.NOT_FOUND)
                return
            self._send_json({"ok": True, "task": updated, "tasks": list_tasks(50)})
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/notes/"):
            try:
                nid = int(path.split("/api/notes/", 1)[1])
            except ValueError:
                self.send_error(HTTPStatus.BAD_REQUEST)
                return
            ok = delete_note(nid)
            self._send_json({"ok": ok, "notes": list_notes(30)})
            return
        if path.startswith("/api/tasks/"):
            try:
                tid = int(path.split("/api/tasks/", 1)[1])
            except ValueError:
                self.send_error(HTTPStatus.BAD_REQUEST)
                return
            ok = delete_task(tid)
            self._send_json({"ok": ok, "tasks": list_tasks(50)})
            return
        if path.startswith("/api/timers/"):
            try:
                tid = int(path.split("/api/timers/", 1)[1])
            except ValueError:
                self.send_error(HTTPStatus.BAD_REQUEST)
                return
            ok = delete_timer(tid)
            self._send_json({"ok": ok, "timers": list_timers()})
            return
        if path == "/api/model3d/custom":
            models_dir = STATIC_DIR / "models"
            for f in (models_dir / "mark42.glb", models_dir / "mark42.meta.json"):
                if f.exists():
                    try:
                        f.unlink()
                    except Exception:
                        pass
            add_log("3D.MODEL", "Dahili Mark XLII 3D modeline geri dönüldü")
            self._send_json({"ok": True})
            return
        self.send_error(HTTPStatus.NOT_FOUND)


def main() -> None:
    import threading

    add_log("CORE.BOOT", f"J.A.R.V.I.S. Mark VII çekirdeği başlatıldı (http://{HOST}:{PORT})")
    threading.Thread(target=prewarm_greeting_tts, daemon=True).start()
    server = ThreadingHTTPServer((HOST, PORT), JarvisRequestHandler)
    print(f"====================================================")
    print(f"  J.A.R.V.I.S. MARK VII // STARK INDUSTRIES OS")
    print(f"  HUD Interface : http://{HOST}:{PORT}")
    print(f"====================================================", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nJ.A.R.V.I.S. kapatılıyor, efendim.")
        server.shutdown()


if __name__ == "__main__":
    main()
