# Changelog

All notable changes to **J.A.R.V.I.S. // MARK VII** are documented in this file.
This project follows [Semantic Versioning](https://semver.org/).

---

## [v0.9.7-beta] — 2026-12-10 (Live HUD Version Badge)

### Added
- **Live HUD Version Pill (`index.html`, `styles.css`, `app.js`, `server.py`)**: Displays the active release tag (`v0.9.7-beta`) directly next to the `J.A.R.V.I.S.` brand title in the HUD topbar and window title, dynamically loaded from `VERSION` via `/api/bootstrap`.

---

## [v0.9.6-beta] — 2026-12-10 (Spotify Artist+Track & Voice Listening Upgrade)

### Fixed & Improved
- **Pinpoint Spotify Artist + Track Playback (`system_control.py`, `brain.py`)**:
  - Parallel **Deezer popularity (`rank`) + iTunes TR** metadata resolver eliminates spam/diss/fake tracks (e.g. `Lvbel C5 HAVHAVHAV`, `Uzi Krvn`, `Mabel Matiz Antidepresan` — 18/18 live accuracy) and strips Turkish possessive/ablative suffixes (`"Tarkan'ın / Tarkanın / Tarkan'dan"`).
  - Track-first clean Spotify search URI (`<Track> <Artist>`) removes broken quoted filter syntax and cuts launch latency by ~2 seconds.
  - Self-verifying Spotify auto-play checks the actual playing track title after clicking; if Spotify's Top Result was an Artist card, it immediately double-clicks Row #1 of the Songs list so the exact requested track plays.
- **Natural Voice Listening Patience (`voice.js`)**:
  - Increased end-of-speech silence tolerance from `460 ms → 1250 ms` so natural pauses and multi-word sentences are never cut off mid-sentence.
  - Added decaying peak RMS threshold (`cmdPeakRms * 0.992`, `0.16` hold ratio) so louder opening syllables no longer clip softer trailing words.
  - Extended max command capture to `14 s` (no-speech timeout `7.5 s`) and adaptive inline `"Jarvis, ..."` wake window (`1.15 s` pause / `7.5 s` max).
- **Local Voice Fast-Path (`brain.py`)**: Added `"pc kontrol aç"` / `"pc kontrolü aç"` triggers for the Air-Gesture PC Control tab.

---

## [v0.9.5-beta] — 2026-12-10 (Cross-PC Hand Tracking Fix)

### Fixed
- **Cross-PC MediaPipe GPU → CPU Auto Hot-Swap**: Automatically falls back from WebGL `GPU` delegate to `CPU` delegate at runtime if another PC's graphics driver throws errors during `detectForVideo()` inference.
- **Strictly Monotonic Integer Timestamps**: Prevents `Packet timestamp mismatch` errors in MediaPipe across different browser refresh rates.
- **Universal USB/Laptop Webcam Fallback**: Automatically falls back from constrained `640x360` camera request to `{ video: true }` on webcams that throw `OverconstrainedError`.
- **Improved Low-Light Hand Detection**: Tuned hand confidence thresholds (`0.45 → 0.35`) for dim or lower-resolution laptop cameras.

---

## [v0.9.4-beta] — 2026-12-10 (Public Beta)

### Added
- **Standalone Windows Desktop HUD & Acoustic Boot**:
  - Dormant Arc Reactor standby with **Double-Clap Ignition**, 64-band live audio spectrum visualizer, and 3 HUD themes (`Cyan`, `Amber Analysis`, `Combat Red`).
  - Real-time SSE hardware telemetry (CPU ring, per-core bars, RAM, Disk, Battery, Network throughput, Top Processes).
- **Hybrid Voice & AI Core**:
  - Instant (<5 ms) local Windows control, Steam library auto-scanner, pinpoint Spotify track resolver, YouTube playback, persistent SQLite Notes/Tasks/Alarm Timers, and screenshots.
  - Continuous `"Jarvis"` wake word, `Ctrl + J` push-to-talk, Edge Neural / Gemini / ElevenLabs TTS, and optional Gemini / Groq / OpenAI / Ollama LLM backends.
- **8-Tab Holographic AR Lab (100% Local MediaPipe 2-Hand Tracking)**:
  - Universal Air-Pinch HUD cursor to switch tabs and press any button hands-free.
  - `KÜRELER` (Zero-G geodesic plasma orbs with Fusion, Split & Repulsor blast).
  - `PC KONTROL` (Air-gesture cursor, pinch-click, scroll, window switch, volume, media).
  - `HABERLER` (Live Turkish photo news wall with full-article reader & TTS read-aloud).
  - `FİNANS` (Live Yahoo Finance quotes + interactive `1G / 1H / 1A / 6A / 1Y` charts & crosshair).
  - `ÇİZİM` (Air Blueprint neon sketching with 5 colors, 3 brush sizes, Undo & PNG export).
  - `MÜZİK` (Live Now-Playing + 36-LED 3D Rotary Volume Wheel + transport buttons).
  - `HAVA` (Detailed Open-Meteo 24h curve, rain bars, 7-day forecast, UV/wind/pressure).
- **Hardware-Accelerated Three.js WebGL 3D Engine (`3D MODEL`)**:
  - Photorealistic NASA 2K Blue Marble Earth (normal relief, specular oceans, independent cloud layer, GLSL Fresnel atmosphere glow, orbital starfield, 3D Stark satellite, city beacons & Bezier arcs).
  - Iron Man 3 **Mark XLII** Clearcoat PBR suit with **Prehensile fly-in suit-up animation**, 3D Exploded View, local `GLTFLoader` + `DRACOLoader` (WASM), Drag & Drop `.glb` persistence, and live `MK-42 Gold ↔ MK-85 Crimson` paint toggle.
  - One-command optional 65 MB Cinema 3D `.glb` downloader (`setup_assets.py`).
