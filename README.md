<div align="center">

# J.A.R.V.I.S. // MARK VII `v0.9.8-beta` — AI Desktop Assistant & Holographic AR Lab

**An Iron Man–inspired standalone Windows desktop AI assistant featuring Double-Clap Ignition, Real-Time 2-Hand MediaPipe AR Control, Hardware-Accelerated Three.js WebGL 3D (NASA Earth & Mark XLII Suit), Live System Telemetry, and a Hybrid Voice/LLM Brain.**

[![Version](https://img.shields.io/github/v/release/yusuffgorur/jarvis-ai-assistant?include_prereleases&style=for-the-badge&color=00E5FF&label=Version)](https://github.com/yusuffgorur/jarvis-ai-assistant/releases)
[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL%20PBR-000000?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![MediaPipe](https://img.shields.io/badge/MediaPipe-21--Joint%20Hand%20AR-0097A7?style=for-the-badge&logo=google&logoColor=white)](https://developers.google.com/mediapipe)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?style=for-the-badge&logo=windows&logoColor=white)](#)
[![License](https://img.shields.io/badge/License-All%20Rights%20Reserved-FF3B5C?style=for-the-badge)](LICENSE)

[**English Documentation**](#english) • [**Türkçe Dokümantasyon**](#türkçe) • [**Architecture**](#architecture) • [**Quick Start**](#quick-start) • [**Changelog**](CHANGELOG.md)

</div>

---

<a name="english"></a>
## English

### Overview

**J.A.R.V.I.S. // MARK VII** is a standalone desktop AI operating interface built with a zero-framework Python HTTP + SSE backend and a custom hardware-accelerated HTML5 Canvas / WebGL frontend. It launches in a dormant dark Arc Reactor standby state, wakes up via **double-clap acoustic ignition**, listens continuously for the `"Jarvis"` wake word, controls Windows apps/media/Steam games natively, and includes an **8-tab Augmented Reality Hologram Lab** controlled entirely with your bare hands via webcam.

---

### Core Features

#### 1. Stark HUD, Acoustic Ignition & Voice Core
- **Double-Clap Boot Sequence**: Launches dormant with a dimly breathing Arc Reactor; clapping twice triggers the full staggered HUD boot animation and turbine power-up SFX.
- **Hybrid AI Brain**: Runs **100% offline/API-key-free** for instant (<5 ms) PC control, media, Steam games, math, timers, notes, and local Turkish/English chat — and seamlessly upgrades to **Gemini**, **Groq**, **OpenAI**, or local **Ollama** when configured in **Settings**.
- **Voice Engine**: Continuous `"Jarvis"` wake-word detection, adaptive end-of-speech detection over speakers, `Ctrl + J` push-to-talk, and selectable **Edge Neural TTS**, **Gemini TTS**, or **ElevenLabs** voice synthesis with procedural Stark WebAudio SFX.
- **Live Hardware Telemetry (SSE)**: Real-time CPU load ring, per-core bars, RAM, Disk, Battery, live Network Up/Down throughput, and top memory processes streamed via Server-Sent Events.
- **Native Windows & Entertainment Control**:
  - Instant media & volume commands, pinpoint **Spotify** track search & playback (with Play/Pause pixel state detection), and **YouTube** launch.
  - **Steam Game Auto-Scanner**: Parses Windows Registry + `libraryfolders.vdf` + `appmanifest_*.acf` across all drives with fuzzy alias matching (`"ETS 2"`, `"CS2"`, `"Assetto Corsa"`, etc.).
  - Screenshots with inline HUD lightbox preview, persistent SQLite **Notes**, **Tasks**, and **Alarm Timers**, plus 3 HUD themes (`Cyan`, `Amber Analysis`, `Combat Red`).

#### 2. 8-Tab Holographic AR Lab (2-Hand Webcam Tracking — 100% Local MediaPipe)
Switch between all 8 tabs and press any HUD button hands-free using the **Universal Air-Pinch Cursor**:

| Tab | Capabilities |
| :--- | :--- |
| **1. Hologram Orbs (`KÜRELER`)** | Zero-G 3D geodesic energy orbs — pinch to grab & fling, bring orbs together for plasma fusion, pull apart with 2 hands to split, open fist for a Repulsor shockwave. |
| **2. Air-Gesture PC Control (`PC KONTROL`)** | Move the real Windows cursor, pinch-click, two-finger scroll, swipe to switch windows, volume control, and hold-fist media Play/Pause from across the room. |
| **3. Live News Wall (`HABERLER`)** | Real-time photo news wall (TRT Haber, NTV, CNN Türk) with CORS-free image proxy, pinch scrolling, two-hand card resize, full-article reader, and TTS read-aloud. |
| **4. Live Finance Wall (`FİNANS`)** | Live Yahoo Finance quotes (USD/TRY, EUR/TRY, calculated Gram Gold, GBP/TRY, Gold Oz, BIST 100, BTC, ETH) with interactive `1D / 1W / 1M / 6M / 1Y` charts & crosshair inspection. |
| **5. Air Blueprint (`ÇİZİM`)** | Draw glowing neon schematics in mid-air with 5 Stark color palettes, 3 brush sizes, Undo/Clear, and one-click PNG export. |
| **6. Hologram Media (`MÜZİK`)** | Live Now-Playing readout (Spotify/YouTube), 36-LED 3D Rotary Volume Wheel (pinch & twist in mid-air), and instant transport buttons. |
| **7. Meteorology (`HAVA`)** | Detailed Open-Meteo dashboard with 24-hour temperature curve, rain probability bars, 7-day forecast, UV/wind/pressure/sunrise-sunset telemetry, and city presets. |
| **8. WebGL 3D Model (`3D MODEL`)** | **Photorealistic NASA 2K Blue Marble Earth** (normal relief, specular oceans, independent cloud layer, GLSL Fresnel atmosphere glow, orbiting Stark satellite, 3D city beacons & Bezier flight arcs) **+** **Iron Man 3 Mark XLII Suit** with Clearcoat PBR materials, **Prehensile fly-in suit-up animation**, 3D Exploded View, and **Drag & Drop `.glb` loader** (with local Draco WASM decoder + live Mark 42 Gold ↔ Mark 85 Crimson paint toggle). |

---

<a name="architecture"></a>
### Architecture

```mermaid
flowchart LR
    subgraph Desktop["Standalone Desktop Window (Edge / Chrome --app)"]
        HUD["Stark HUD (index.html + styles.css + app.js)"]
        Voice["Voice & Clap Engine (voice.js + reactor.js)"]
        AR["8-Tab AR Lab (hologram.js + Local MediaPipe WASM)"]
        WebGL["3D PBR Engine (stark3d.js + Three.js + GLTFLoader + Draco)"]
    end

    subgraph Backend["Local Python Core (server.py :8765)"]
        API["REST API + SSE Telemetry Stream"]
        Brain["Hybrid AI Brain (brain.py + local_chat.py)"]
        Sys["Windows WinAPI / Steam / Spotify (system_control.py)"]
        Tools["Weather / Finance / News Proxy (tools.py)"]
        Speech["Neural TTS & WAV STT (speech.py)"]
        DB["SQLite Persistence (database.py)"]
    end

    HUD <--> API
    Voice <--> Speech
    AR --> API
    WebGL --> API
    API --> Brain
    Brain --> Sys
    Brain --> Tools
    Brain --> DB
```

---

<a name="quick-start"></a>
### Quick Start (Windows 10/11)

```bash
# 1. Clone the repository
git clone https://github.com/yusuffgorur/jarvis-ai-assistant.git
cd jarvis-ai-assistant

# 2. Install Python dependencies
pip install -r requirements.txt

# 3. (Optional) Download the 65 MB Cinema 3D Iron Man .glb model (CC-BY-4.0)
python setup_assets.py

# 4. Launch standalone desktop app (or run `python server.py`)
start_jarvis.bat
```

- **Create a Desktop Shortcut**: Run `powershell -ExecutionPolicy Bypass -File create_shortcut.ps1`.
- **Optional AI Keys**: Click **⚙ AYARLAR** inside the HUD to add Gemini, Groq, OpenAI, or ElevenLabs keys — or set `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENAI_API_KEY` environment variables. All local config and keys are stored exclusively in `data/config.json` (git-ignored).
- **Custom 3D Models**: Drag and drop any `.glb` file onto the **3D MODEL → MARK XLII ZIRH** tab to load and persist it automatically.

---

<a name="türkçe"></a>
## Türkçe

### Proje Hakkında

**J.A.R.V.I.S. // MARK VII**, Tony Stark'ın yapay zeka asistanından esinlenerek geliştirilmiş; **çift alkışla uyanma**, **kamera üzerinden 2 el takip eden 8 sekmeli Hologram AR Laboratuvarı**, **donanım hızlandırmalı Three.js WebGL 3D (gerçek NASA 2K Dünya & Iron Man Mark XLII zırhı)**, **canlı Windows donanım telemetrisi** ve **hibrit sesli yapay zeka beynine** sahip bağımsız bir Windows masaüstü uygulamasıdır.

### Öne Çıkan Özellikler

- **Çift Alkışla Başlatma & Stark HUD**: Karanlık bekleme modundaki Arc Reaktörü çift alkışla ateşlenir; 64 bantlı canlı ses görselleştirici ve 3 tema (`Siyan`, `Altın Analiz`, `Kırmızı Savaş`) ile açılır.
- **Hibrit Yapay Zeka & Sesli Kontrol**:
  - API anahtarı olmadan anında (<5 ms) çalışan yerel komut motoru + isteğe bağlı **Gemini / Groq / OpenAI / Ollama** entegrasyonu.
  - `"Jarvis"` uyandırma kelimesi, `Ctrl + J` bas-konuş, **Edge Neural / Gemini / ElevenLabs** Türkçe seslendirme.
  - **Steam Oyun Tarayıcı** (`"ETS 2 aç"`, `"CS2 başlat"`), **Spotify** akıllı şarkı arama/oynatma, sistem sesi, ekran görüntüsü, notlar, görevler ve alarmlı zamanlayıcılar.
- **8 Sekmeli Hologram AR Laboratuvarı (100% Yerel MediaPipe El Takibi)**:
  1. **Küreler**: Çimdikle yakala/fırlat, iki küreyi birleştir (füzyon), iki elle ayır, yumruk→aç ile Repulsor şok dalgası.
  2. **PC Kontrol**: Havadan el hareketleriyle Windows faresini oynatma, tıklama, kaydırma, pencere değiştirme, ses ve medya kontrolü.
  3. **Haberler**: Canlı Türkiye haber duvarı (fotoğraflı kartlar, tam haber okuyucu ve sesli okuma).
  4. **Finans**: Canlı Dolar, Euro, Gram Altın, Ons Altın, BIST 100, BTC, ETH ve interaktif `1G / 1H / 1A / 6A / 1Y` grafikler.
  5. **Çizim (Air Blueprint)**: Havada neon çizim, 5 renk, 3 fırça kalınlığı ve PNG kayıt.
  6. **Müzik**: Canlı çalan parça ekranı + 36 LED'li havada çevrilebilen 3D Ses Çarkı.
  7. **Hava Durumu**: 24 saatlik sıcaklık/yağış eğrisi, 7 günlük tahmin, UV, rüzgar ve basınç paneli.
  8. **3D Model (WebGL PBR)**:
     - **Gerçek NASA 2K Dünya**: Kabartma haritası, güneş yansımalı okyanuslar, bağımsız dönen bulut katmanı, GLSL atmosfer halesi, yörünge uydusu ve 3D şehir pinleri.
     - **Iron Man 3 Mark XLII Zırhı**: Araba vernikli (`Clearcoat`) PBR tasarım, **`"Zırhı çağır"`** ile Iron Man 3 **Prehensile havadan uçarak birleşme animasyonu**, 3D parçalama ve sürükle-bırak **`.glb` sinema modeli** desteği (`BOYA: MK-42 ALTIN ↔ MK-85 KIRMIZI`).

### Kurulum

```bash
git clone https://github.com/yusuffgorur/jarvis-ai-assistant.git
cd jarvis-ai-assistant
pip install -r requirements.txt

# (İsteğe bağlı) 65 MB'lık 28 parçalı Sinema 3D Iron Man .glb modelini indirir:
python setup_assets.py

# Masaüstü uygulamasını başlat:
start_jarvis.bat
```

### Örnek Sesli Komutlar

| Kategori | Örnek Komutlar |
| :--- | :--- |
| **3D & Hologram** | `"Jarvis, Mark 42 çağır"`, `"Zırhı çağır"`, `"3D dünya aç"`, `"Hologram haberleri aç"`, `"Hologram finans"`, `"Havada çizim aç"`, `"Detaylı hava durumu"` |
| **Oyun & Medya** | `"Steam'den ETS 2'yi aç"`, `"Spotify'da Believer aç"`, `"Şarkıyı durdur"`, `"Sesi artır"`, `"Sonraki şarkı"` |
| **Sistem & Asistan** | `"Sistem durumu nedir?"`, `"Ekran görüntüsü al"`, `"5 dakikalık zamanlayıcı kur"`, `"Not al: ..."`, `"Parti modu"` |

---

### Tech Stack & Credits

- **Backend**: Python 3 (`http.server`, `sqlite3`, `psutil`, `Pillow`, `edge-tts`, `SpeechRecognition`, `numpy`, `sympy`)
- **Frontend**: Vanilla ES6 JavaScript, HTML5 Canvas, CSS3 Stark HUD, [Three.js r170](https://threejs.org/) (`GLTFLoader`, `DRACOLoader`), [MediaPipe Tasks Vision](https://developers.google.com/mediapipe)
- **3D & Earth Assets**:
  - Earth surface, relief, specular, and cloud maps derived from **NASA Visible Earth / Blue Marble**.
  - Optional Cinema 3D Iron Man `.glb` model fetched by `setup_assets.py`: *"Iron Man Mark 85"* by **LLIypuk** via Sketchfab, licensed under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/).

---

<div align="center">
Made with ⚡ by <a href="https://github.com/yusuffgorur">yusuffgorur</a> • <a href="LICENSE">All Rights Reserved</a> (Portfolio Showcase)
</div>
