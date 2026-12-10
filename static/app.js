/* =========================================================
   J.A.R.V.I.S. MARK VII // HUD APPLICATION CONTROLLER
   ========================================================= */

(() => {
  const $ = (id) => document.getElementById(id);

  const sfx = new StarkAudioSFX();
  const reactor = new ArcReactorRenderer($("reactorCanvas"));
  function syncHoloModeUI(mode) {
    const isPc = mode === "pc_control";
    const isNews = mode === "news";
    const isFin = mode === "finance";
    const isDraw = mode === "draw";
    const isMedia = mode === "media";
    const isWx = mode === "weather";
    const is3d = mode === "model3d";
    const isOrbs = !isPc && !isNews && !isFin && !isDraw && !isMedia && !isWx && !is3d;

    $("btnHoloModeOrbs")?.classList.toggle("active", isOrbs);
    $("btnHoloModePc")?.classList.toggle("active", isPc);
    $("btnHoloModeNews")?.classList.toggle("active", isNews);
    $("btnHoloModeFin")?.classList.toggle("active", isFin);
    $("btnHoloModeDraw")?.classList.toggle("active", isDraw);
    $("btnHoloModeMedia")?.classList.toggle("active", isMedia);
    $("btnHoloModeWx")?.classList.toggle("active", isWx);
    $("btnHoloMode3d")?.classList.toggle("active", is3d);

    $("holoOrbBtns")?.classList.toggle("hidden", !isOrbs);
    $("holoNewsBtns")?.classList.toggle("hidden", !isNews);
    $("holoFinBtns")?.classList.toggle("hidden", !isFin);
    $("holoDrawBtns")?.classList.toggle("hidden", !isDraw);
    $("holoWxBtns")?.classList.toggle("hidden", !isWx);
    $("holo3dBtns")?.classList.toggle("hidden", !is3d);

    const guide = $("holoGuide");
    if (guide) {
      if (isPc) {
        guide.textContent =
          "İŞARET: Fare · ÇİMDİK: Sol Tık · V-İŞARETİ: Kaydır · BAŞPARMAK ↑/↓: Ses · AÇIK EL SAVUR: Parça · YUMRUK: Oynat/Duraklat";
      } else if (isNews) {
        guide.textContent =
          "ÇİMDİK TUT & SÜRÜKLE: Kaydır · ÇİMDİK DOKUN: Aç / Kapat · KÖŞELERDEN ÇİMDİK: Büyüt & Küçült";
      } else if (isFin) {
        guide.textContent =
          "ÇİMDİK SÜRÜKLE: Döviz/Altın/Kripto Gez · ÇİMDİK DOKUN: Büyük Grafik · KÖŞELERDEN ÇİMDİK: Büyüt";
      } else if (isDraw) {
        guide.textContent =
          "ÇİMDİK YAPIP HAREKET ETTİR: Havada Neon Çizim · PARMAĞI AÇ: Kalem Kalkar · PNG KAYDET: Sakla";
      } else if (isMedia) {
        guide.textContent =
          "HALKAYI ÇİMDİKLEYİP ÇEVİR: Ses +/- · ALTTAKİ BUTONLARA ÇİMDİKLE: Önceki / Oynat / Sonraki / Sessiz";
      } else if (isWx) {
        guide.textContent =
          "24 SAAT GRAFİĞİNDE PARMAĞINI GEZDİR: Saatlik Detay · 7 GÜN KARTINA ÇİMDİKLE: Gün Seç · KÖŞELERDEN ÇİMDİK: Büyüt";
      } else if (is3d) {
        guide.textContent =
          "TEK EL ÇİMDİK: 360° Döndür · İKİ EL ÇİMDİK AÇ: Büyüt & Zırhı Parçala · ŞEHİR PİNİNE DOKUN: Canlı Saat & Mesafe";
      } else {
        guide.textContent =
          "ÇİMDİK: Tut/Sürükle · İKİ EL ÇEK: Büyüt & Ayır · YAKLAŞTIR: Füzyon · YUMRUK→AÇ: Repulsor";
      }
    }
  }

  const holoLab = new StarkHologramLab({
    overlay: $("hologramOverlay"),
    video: $("holoVideo"),
    webglCanvas: $("holoWebGL"),
    canvas: $("holoCanvas"),
    statusEl: $("holoStatus"),
    statsEl: $("holoStats"),
    sfx,
    onOpen: () => reactor.setPaused(true),
    onClose: () => {
      reactor.setPaused(false);
      sfx.click();
    },
    onModeChange: (mode) => syncHoloModeUI(mode),
    onSpeakNews: (item) => {
      if (!item) return;
      const extra = Array.isArray(item.detailParagraphs) && item.detailParagraphs.length ? item.detailParagraphs.slice(0, 2).join(" ") : (item.summary || "");
      const text = extra ? `${item.source}: ${item.title}. ${extra}` : `${item.source}: ${item.title}`;
      voice.speak(text.slice(0, 360));
    },
  });

  $("btnHologram").addEventListener("click", () => {
    sfx.click();
    holoLab.open("orbs");
  });
  $("btnHoloModeOrbs")?.addEventListener("click", () => {
    sfx.click();
    holoLab.setMode("orbs");
  });
  $("btnHoloModePc")?.addEventListener("click", () => {
    sfx.click();
    holoLab.setMode("pc_control");
  });
  $("btnHoloModeNews")?.addEventListener("click", () => {
    sfx.click();
    holoLab.setMode("news");
  });
  $("btnHoloModeFin")?.addEventListener("click", () => {
    sfx.click();
    holoLab.setMode("finance");
  });
  $("btnHoloModeDraw")?.addEventListener("click", () => {
    sfx.click();
    holoLab.setMode("draw");
  });
  $("btnHoloModeMedia")?.addEventListener("click", () => {
    sfx.click();
    holoLab.setMode("media");
  });
  $("btnHoloModeWx")?.addEventListener("click", () => {
    sfx.click();
    if (appConfig.city && !holoLab.wxState.data) holoLab.wxState.city = appConfig.city;
    holoLab.setMode("weather");
  });
  document.querySelectorAll("[data-wx-city]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      document.querySelectorAll("[data-wx-city]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      holoLab.loadWeather(btn.dataset.wxCity || "Kayseri", false);
    });
  });
  $("btnHoloWxRefresh")?.addEventListener("click", () => {
    sfx.click();
    holoLab.loadWeather(holoLab.wxState.city || appConfig.city || "Kayseri", true);
  });
  $("btnHoloMode3d")?.addEventListener("click", () => {
    sfx.click();
    holoLab.setMode("model3d");
  });
  $("btnHolo3dGlobe")?.addEventListener("click", () => {
    $("btnHolo3dGlobe")?.classList.add("active");
    $("btnHolo3dArmor")?.classList.remove("active");
    holoLab.set3dSubMode("globe");
  });
  $("btnHolo3dArmor")?.addEventListener("click", () => {
    $("btnHolo3dArmor")?.classList.add("active");
    $("btnHolo3dGlobe")?.classList.remove("active");
    holoLab.set3dSubMode("armor");
  });
  $("btnHolo3dCall")?.addEventListener("click", () => {
    holoLab.callMark42();
  });
  $("btnHolo3dPaint")?.addEventListener("click", () => {
    sfx.click();
    const isMk42 = holoLab.stark3d?.toggleMark42Paint?.();
    if ($("btnHolo3dPaint")) {
      $("btnHolo3dPaint").textContent = isMk42 ? "BOYA: MK-42 ALTIN" : "BOYA: MK-85 KIRMIZI";
    }
    holoLab._showPcToast(isMk42 ? "IRON MAN 3 // MARK XLII ALTIN BOYA" : "ENDGAME // MARK LXXXV ORİJİNAL BOYA", "231, 198, 130", 1200);
  });
  $("btnHolo3dGlb")?.addEventListener("click", () => {
    sfx.click();
    $("holoGlbInput")?.click();
  });
  $("holoGlbInput")?.addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    if (f) holoLab.loadCustomGlbFile(f);
    e.target.value = "";
  });
  $("btnHolo3dRevert")?.addEventListener("click", () => {
    holoLab.revertMark42BuiltIn();
  });

  // Full-screen Drag & Drop for real cinema .GLB 3D models (e.g. Sketchfab Iron Man Mark 42)
  const holoOverlayEl = $("hologramOverlay");
  const holoDropZone = $("holoDropZone");
  let dragDepth = 0;
  holoOverlayEl?.addEventListener("dragenter", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepth++;
    holoDropZone?.classList.remove("hidden");
  });
  holoOverlayEl?.addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  holoOverlayEl?.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) holoDropZone?.classList.add("hidden");
  });
  holoOverlayEl?.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    holoDropZone?.classList.add("hidden");
    const file = e.dataTransfer?.files?.[0];
    if (file) holoLab.loadCustomGlbFile(file);
  });
  $("btnHolo3dSpin")?.addEventListener("click", () => {
    sfx.click();
    holoLab.model3dState.autoSpin = !holoLab.model3dState.autoSpin;
    $("btnHolo3dSpin").textContent = holoLab.model3dState.autoSpin ? "OTO DÖNÜŞ: AÇIK" : "OTO DÖNÜŞ: KAPALI";
  });
  $("btnHoloFinRefresh")?.addEventListener("click", () => {
    sfx.click();
    holoLab.loadFinance(true);
  });
  document.querySelectorAll(".draw-swatch").forEach((sw) => {
    sw.addEventListener("click", () => {
      sfx.click();
      document.querySelectorAll(".draw-swatch").forEach((s) => s.classList.remove("active"));
      sw.classList.add("active");
      holoLab.setDrawColor(sw.dataset.drawColor, sw.dataset.drawRgb);
    });
  });
  const brushLevels = [
    { label: "İNCE", w: 2.4 },
    { label: "ORTA", w: 4.5 },
    { label: "KALIN", w: 8.0 },
  ];
  let brushIdx = 1;
  $("btnHoloDrawBrush")?.addEventListener("click", () => {
    sfx.click();
    brushIdx = (brushIdx + 1) % brushLevels.length;
    const b = brushLevels[brushIdx];
    holoLab.setDrawBrush(b.w);
    $("btnHoloDrawBrush").textContent = `KALINLIK: ${b.label}`;
  });
  $("btnHoloDrawUndo")?.addEventListener("click", () => holoLab.undoDrawing());
  $("btnHoloDrawClear")?.addEventListener("click", () => holoLab.clearDrawing());
  $("btnHoloDrawSave")?.addEventListener("click", () => holoLab.saveDrawingPng());
  document.querySelectorAll("[data-news-topic]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      document.querySelectorAll("[data-news-topic]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      holoLab.loadNews(btn.dataset.newsTopic || "", false);
    });
  });
  $("btnHoloNewsRefresh")?.addEventListener("click", () => {
    sfx.click();
    holoLab.loadNews(holoLab.newsState.topic || "", true);
  });
  $("btnCloseHolo").addEventListener("click", () => holoLab.close());
  $("btnHoloSpawn").addEventListener("click", () => {
    sfx.click();
    holoLab.spawnOrb();
  });
  $("btnHoloMerge").addEventListener("click", () => holoLab.mergeAllOrbs());
  $("btnHoloSplit").addEventListener("click", () => holoLab.splitBiggestOrb());
  $("btnHoloReset").addEventListener("click", () => {
    sfx.click();
    holoLab.resetOrbs();
  });
  $("btnHoloSkeleton").addEventListener("click", () => {
    sfx.click();
    holoLab.showSkeleton = !holoLab.showSkeleton;
  });

  let appConfig = {};
  let eventSource = null;
  let booted = false;
  let resolveBootstrap = null;
  const bootstrapReady = new Promise((r) => { resolveBootstrap = r; });

  // ---- Voice Engine ----
  const voice = new JarvisVoiceEngine({
    sfx,
    onCommand: (text) => sendCommand(text),
    onStateChange: (state) => updateCoreState(state),
    onTranscript: (msg) => {
      $("liveTranscript").textContent = msg;
    },
    onSpeakEnergy: (val) => reactor.setSpeakEnergy(val),
    onAudioSpectrum: (freqData) => reactor.setAudioSpectrum(freqData),
    onWakeStatus: (label) => {
      $("wakeStatusText").textContent = label;
    },
  });

  function updateCoreState(state) {
    reactor.setState(state);
    const badge = $("coreStateBadge");
    const dot = $("voiceDot");
    const micBtn = $("btnMic");

    const labels = {
      idle: "STANDBY",
      listening: "DİNLENİYOR",
      thinking: "ANALİZ EDİLİYOR",
      speaking: "KONUŞUYOR",
      alert: "ALARM PROTOKOLÜ",
    };
    badge.textContent = labels[state] || state.toUpperCase();
    dot.className = "voice-indicator " + (state === "idle" ? "" : state);
    micBtn.classList.toggle("recording", state === "listening");
  }

  // ---- Pure Dormant Reactor -> Double-Clap Ignition -> Staggered HUD Materialization ----
  let igniting = false;

  async function igniteJarvis() {
    if (igniting || booted) return;
    igniting = true;
    voice.stopClapStandby();

    // 1. Ignite the centered Arc Reactor in darkness with turbine power-up surge!
    document.body.classList.remove("clap-flash");
    document.body.classList.add("jarvis-igniting");
    $("clapDot1")?.classList.add("lit");
    $("clapDot2")?.classList.add("lit");
    sfx.ensureContext();
    sfx.powerUp();
    reactor.ignite();

    // Let the glowing reactor surge brightly in the dark for 780ms before HUD wings materialize!
    await new Promise((r) => setTimeout(r, 780));

    // 2. Materialize all surrounding HUD features with staggered sci-fi animation!
    await finishBoot();
  }

  async function finishBoot() {
    if (booted) return;
    booted = true;
    await Promise.race([bootstrapReady, new Promise((r) => setTimeout(r, 900))]);
    document.body.classList.remove("jarvis-sleeping", "jarvis-igniting", "clap-flash");
    reactor.setState("idle");

    if (appConfig.wake_word_enabled !== false) {
      voice.startContinuousRecognition();
    }
    const name = appConfig.user_name || "Efendim";
    setTimeout(() => {
      voice.speak(`Hoş geldiniz, ${name}. Tüm sistemler çevrimiçi, Jarvis emrinizde.`);
    }, 320);
  }

  function startStandbyClapMode() {
    // Keep Arc Reactor running smoothly in dim unlit dormant mode (not paused!)
    reactor.setPaused(false);
    reactor.setState("dormant");

    voice.startClapStandby({
      onMicStatus: () => {},
      onClapProgress: (count) => {
        $("clapDot1")?.classList.toggle("lit", count >= 1);
        $("clapDot2")?.classList.toggle("lit", count >= 2);
        if (count === 1) {
          document.body.classList.add("clap-flash");
          reactor.pulseClap(0.45);
        } else if (count === 0) {
          document.body.classList.remove("clap-flash");
          reactor.setState("dormant");
        }
      },
      onDoubleClap: () => {
        igniteJarvis();
      },
    });
  }

  // ---- Live Clock ----
  const TR_DAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
  const TR_MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

  function tickClock() {
    const d = new Date();
    $("hudClock").textContent = d.toTimeString().slice(0, 8);
    $("hudDate").textContent = `${d.getDate()} ${TR_MONTHS[d.getMonth()]} ${d.getFullYear()} // ${TR_DAYS[d.getDay()]}`;
  }
  tickClock();
  setInterval(tickClock, 1000);

  // ---- Theme Switcher ----
  function applyTheme(mode) {
    const valid = ["cyan", "amber", "combat"].includes(mode) ? mode : "cyan";
    document.documentElement.setAttribute("data-theme", valid);
    document.querySelectorAll("[data-theme-btn]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.themeBtn === valid);
    });
  }

  document.querySelectorAll("[data-theme-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      applyTheme(btn.dataset.themeBtn);
    });
  });

  // ---- API Helpers ----
  async function api(url, opts = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...opts,
    });
    return res.json();
  }

  // ---- Telemetry Rendering ----
  function renderTelemetry(t) {
    if (!t) return;
    $("hostName").textContent = (t.hostname || "STARK-PC").toUpperCase();
    $("uptimeTag").textContent = `UP ${t.uptime || "--"}`;

    // CPU Ring
    const cpu = Number(t.cpu?.percent || 0);
    $("cpuPct").textContent = `${Math.round(cpu)}%`;
    const circum = 314;
    $("cpuRing").style.strokeDashoffset = String(circum - (circum * Math.min(100, cpu)) / 100);
    $("cpuFreq").textContent = t.cpu?.freq_mhz ? `${Math.round(t.cpu.freq_mhz)} MHz` : `${t.cpu?.core_count || ""} CORE`;

    // Per-core micro-bars
    const cores = t.cpu?.cores || [];
    const coresEl = $("coresGrid");
    if (cores.length) {
      if (coresEl.children.length !== cores.length) {
        coresEl.style.gridTemplateColumns = `repeat(${Math.min(cores.length, 16)}, 1fr)`;
        coresEl.innerHTML = cores.map(() => `<div class="core-bar"></div>`).join("");
      }
      cores.forEach((val, idx) => {
        if (coresEl.children[idx]) {
          coresEl.children[idx].style.height = `${Math.max(8, Math.min(100, val))}%`;
        }
      });
    }

    // RAM / Disk / Battery
    const ramPct = t.memory?.percent || 0;
    $("ramText").textContent = `${t.memory?.used_gb || 0} / ${t.memory?.total_gb || 0} GB`;
    $("ramBar").style.width = `${ramPct}%`;

    const diskPct = t.disk?.percent || 0;
    $("diskText").textContent = `${diskPct}% (${t.disk?.used_gb || 0}G)`;
    $("diskBar").style.width = `${diskPct}%`;

    if (t.battery) {
      $("battText").textContent = `${Math.round(t.battery.percent)}% ${t.battery.plugged ? "⚡" : ""}`;
      $("battBar").style.width = `${t.battery.percent}%`;
    } else {
      $("battText").textContent = "AC GÜÇ";
      $("battBar").style.width = "100%";
    }

    // Network
    const fmtNet = (kb) => (kb >= 1024 ? `${(kb / 1024).toFixed(2)} MB/s` : `${kb.toFixed(1)} KB/s`);
    $("netDown").textContent = fmtNet(t.network?.down_kbps || 0);
    $("netUp").textContent = fmtNet(t.network?.up_kbps || 0);

    // Top processes
    const procList = $("procList");
    procList.innerHTML = (t.top_processes || [])
      .map(
        (p) =>
          `<li><span class="proc-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span><span class="proc-mem">${p.mem_percent}%</span></li>`
      )
      .join("");
  }

  function renderBrainBadge(brain) {
    if (!brain) return;
    const map = {
      gemini: "GEMINI AI",
      groq: "GROQ AI",
      openai: "OPENAI AI",
      ollama: "OLLAMA LOCAL",
      offline: "JARVIS CORE",
    };
    $("brainName").textContent = map[brain.provider] || brain.provider.toUpperCase();
  }

  // ---- Weather Pill ----
  async function loadWeather(city) {
    try {
      const q = city ? `?city=${encodeURIComponent(city)}` : "";
      const wx = await api(`/api/weather${q}`);
      if (wx.ok) {
        $("wxCity").textContent = (wx.city || "İSTANBUL").toUpperCase();
        $("wxTemp").textContent = `${Math.round(wx.temp)}°C`;
        $("wxCond").textContent = wx.condition || "";
      } else {
        $("wxCond").textContent = "Çevrimdışı";
      }
    } catch {
      $("wxCond").textContent = "Bağlantı yok";
    }
  }

  $("weatherPill").addEventListener("click", () => {
    sfx.click();
    loadWeather(appConfig.city);
  });

  // ---- Chat & Rich Cards ----
  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildCardHtml(card) {
    if (!card || !card.type) return "";
    const d = card.data || {};
    if (card.type === "briefing") {
      const wx = d.weather;
      const wxHtml = wx
        ? `<div class="brief-row"><span class="brief-tag">HAVA · ${escapeHtml((wx.city || d.city || "").toUpperCase())}</span><strong>${Math.round(wx.temp)}°C · ${escapeHtml(wx.condition || "")}</strong></div>`
        : "";
      const finHtml = Array.isArray(d.finance) && d.finance.length
        ? `<div class="brief-fin-grid">${d.finance
            .map((f) => {
              const ch = Number(f.change_pct || 0);
              const cls = ch >= 0 ? "pos" : "neg";
              const sign = ch >= 0 ? "+" : "";
              const lbl = f.code === "USDTRY" ? "DOLAR" : f.code === "EURTRY" ? "EURO" : "GRAM ALTIN";
              const pStr = typeof f.price === "number" ? f.price.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : f.price;
              return `<div class="brief-fin-pill"><span>${lbl}</span><strong>${pStr}₺</strong><em class="${cls}">${sign}${ch.toFixed(2)}%</em></div>`;
            })
            .join("")}</div>`
        : "";
      const tasksHtml = Array.isArray(d.tasks) && d.tasks.length
        ? `<div class="brief-sec"><span class="brief-tag">GÖREVLER (${d.tasks_count})</span><ul class="brief-list">${d.tasks.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul></div>`
        : `<div class="brief-row"><span class="brief-tag">GÖREVLER</span><strong>Bekleyen görev yok</strong></div>`;
      const newsHtml = Array.isArray(d.news) && d.news.length
        ? `<div class="brief-sec"><span class="brief-tag">ÖNE ÇIKAN HABERLER</span><ul class="news-list">${d.news
            .map((n) => `<li><a href="${escapeHtml(n.link)}" target="_blank" rel="noopener">${escapeHtml(n.title)}</a></li>`)
            .join("")}</ul></div>`
        : "";
      return `
        <div class="hud-card briefing-card">
          <div class="hud-card-title">${escapeHtml(d.greeting || "GÜNLÜK STARK BRİFİNGİ")} · ${escapeHtml(d.time || "")}</div>
          <div class="brief-date">${escapeHtml(d.date || "")}</div>
          ${wxHtml}
          ${finHtml}
          ${tasksHtml}
          ${newsHtml}
        </div>`;
    }
    if (card.type === "protocol") {
      const stepsHtml = (d.steps || [])
        .map(
          (s) =>
            `<li class="proto-step ${s.state === "warn" ? "warn" : "ok"}"><span class="proto-dot">●</span><strong>${escapeHtml(s.label)}:</strong> ${escapeHtml(s.detail)}</li>`
        )
        .join("");
      const gamesHtml = Array.isArray(d.games) && d.games.length
        ? `<div class="proto-games">${d.games
            .map((g) => `<button class="chip-btn proto-game-btn" data-proto-cmd="${escapeHtml(g)} oyununu aç">${escapeHtml(g)}</button>`)
            .join("")}</div>`
        : "";
      return `
        <div class="hud-card protocol-card theme-${escapeHtml(d.theme || "cyan")}">
          <div class="hud-card-title">${escapeHtml(d.code || "STARK PROTOKOLÜ")}</div>
          <ul class="proto-steps">${stepsHtml}</ul>
          ${gamesHtml}
        </div>`;
    }
    if (card.type === "weather") {
      return `
        <div class="hud-card">
          <div class="hud-card-title">METEOROLOJİ // ${escapeHtml(d.city || "")}</div>
          <div class="wx-card-grid">
            <div class="wx-stat">SICAKLIK<strong>${d.temp}°C</strong></div>
            <div class="wx-stat">HİSSEDİLEN<strong>${d.feels_like}°C</strong></div>
            <div class="wx-stat">NEM<strong>%${d.humidity}</strong></div>
            <div class="wx-stat">RÜZGAR<strong>${d.wind_kmh} km/s</strong></div>
          </div>
        </div>`;
    }
    if (card.type === "news" && Array.isArray(d.items)) {
      const items = d.items
        .map(
          (n) =>
            `<li><a href="${escapeHtml(n.link)}" target="_blank" rel="noopener">${escapeHtml(n.title)}</a></li>`
        )
        .join("");
      return `
        <div class="hud-card">
          <div class="hud-card-title">HABER AKIŞI // ${escapeHtml(d.topic || "GÜNDEM")}</div>
          <ul class="news-list">${items}</ul>
        </div>`;
    }
    if (card.type === "screenshot" && d.url) {
      return `
        <div class="hud-card">
          <div class="hud-card-title">OPTİK KAYIT // ${escapeHtml(d.filename || "")} (${escapeHtml(d.size || "")})</div>
          <img src="${escapeHtml(d.url)}" class="screenshot-thumb" data-lightbox="${escapeHtml(d.url)}" alt="Ekran görüntüsü" />
        </div>`;
    }
    if (card.type === "terminal") {
      return `
        <div class="hud-card">
          <div class="hud-card-title">TERMİNAL ÇIKTISI // ${escapeHtml(d.command || "")}</div>
          <pre class="term-pre">${escapeHtml(d.output || "(Boş)")}</pre>
        </div>`;
    }
    if (card.type === "youtube") {
      return `
        <div class="hud-card" style="display:flex; gap:10px; align-items:center;">
          ${d.thumbnail ? `<img src="${escapeHtml(d.thumbnail)}" alt="Video" style="width:92px;height:54px;border:1px solid var(--primary);object-fit:cover;flex-shrink:0;" />` : ""}
          <div style="min-width:0; flex:1;">
            <div class="hud-card-title" style="margin-bottom:3px;">YOUTUBE // ${escapeHtml(d.channel || "VİDEO")}</div>
            <div style="font-weight:700; color:#fff; margin-bottom:4px;">${escapeHtml(d.title || "")}</div>
            ${d.url ? `<a href="${escapeHtml(d.url)}" target="_blank" rel="noopener" style="color:var(--primary); font-size:12px;">YouTube'da İzle →</a>` : ""}
          </div>
        </div>`;
    }
    if (card.type === "spotify") {
      return `
        <div class="hud-card" style="display:flex; gap:10px; align-items:center;">
          ${d.thumbnail ? `<img src="${escapeHtml(d.thumbnail)}" alt="Kapak" style="width:58px;height:58px;border:1px solid var(--primary);object-fit:cover;flex-shrink:0;" />` : ""}
          <div style="min-width:0; flex:1;">
            <div class="hud-card-title" style="margin-bottom:3px;">SPOTIFY // OYNATILIYOR</div>
            <div style="font-weight:700; color:#fff; margin-bottom:4px;">${escapeHtml(d.title || "")}</div>
            ${d.url ? `<a href="${escapeHtml(d.url)}" target="_blank" rel="noopener" style="color:var(--primary); font-size:12px;">Spotify'da Aç →</a>` : ""}
          </div>
        </div>`;
    }
    if (card.type === "wiki") {
      return `
        <div class="hud-card">
          <div class="hud-card-title">ANSİKLOPEDİ // ${escapeHtml(d.title || "")}</div>
          <div>${escapeHtml(d.summary || "")}</div>
          ${d.url ? `<div style="margin-top:6px"><a href="${escapeHtml(d.url)}" target="_blank" rel="noopener" style="color:var(--primary)">Kaynağı Aç →</a></div>` : ""}
        </div>`;
    }
    if (card.type === "telemetry") {
      return `
        <div class="hud-card">
          <div class="hud-card-title">SİSTEM TEŞHİSİ // ${escapeHtml(d.hostname || "")}</div>
          <div class="wx-card-grid">
            <div class="wx-stat">CPU<strong>%${d.cpu?.percent ?? 0}</strong></div>
            <div class="wx-stat">RAM<strong>%${d.memory?.percent ?? 0}</strong></div>
            <div class="wx-stat">DİSK<strong>%${d.disk?.percent ?? 0}</strong></div>
            <div class="wx-stat">UPTIME<strong>${escapeHtml(d.uptime || "-")}</strong></div>
          </div>
        </div>`;
    }
    return "";
  }

  function appendMessage(role, content, opts = {}) {
    const feed = $("chatFeed");
    const el = document.createElement("div");
    el.className = `msg ${role}`;
    const timeStr = opts.time || new Date().toTimeString().slice(0, 5);
    const tag = role === "user" ? (appConfig.user_name || "SİZ").toUpperCase() : "J.A.R.V.I.S.";
    const prov = opts.provider ? ` · ${opts.provider.toUpperCase()}` : "";

    el.innerHTML = `
      <div class="msg-meta">
        <span class="role-tag">${escapeHtml(tag)}${escapeHtml(prov)}</span>
        <span>${escapeHtml(timeStr)}</span>
      </div>
      <div class="msg-body">${escapeHtml(content)}</div>
      ${buildCardHtml(opts.card)}
    `;
    feed.appendChild(el);
    feed.scrollTop = feed.scrollHeight;
  }

  // Screenshot Lightbox + Protocol Quick-Launch delegation
  $("chatFeed").addEventListener("click", (e) => {
    const pBtn = e.target.closest("[data-proto-cmd]");
    if (pBtn) {
      sfx.click();
      sendCommand(pBtn.dataset.protoCmd);
      return;
    }
    const img = e.target.closest("[data-lightbox]");
    if (img) {
      $("lightboxImg").src = img.dataset.lightbox;
      $("lightbox").classList.remove("hidden");
    }
  });
  $("closeLightbox").addEventListener("click", () => $("lightbox").classList.add("hidden"));
  $("lightbox").addEventListener("click", (e) => {
    if (e.target === $("lightbox")) $("lightbox").classList.add("hidden");
  });

  // ---- Send Command ----
  async function sendCommand(text) {
    const clean = text.trim();
    if (!clean) return;

    appendMessage("user", clean);
    updateCoreState("thinking");
    $("liveTranscript").textContent = `İşleniyor: "${clean}"`;

    try {
      const res = await api("/api/command", {
        method: "POST",
        body: JSON.stringify({ text: clean }),
      });

      if (res.hud_mode) {
        applyTheme(res.hud_mode);
      }
      if (res.ui_action === "open_hologram") holoLab.open("orbs");
      else if (res.ui_action === "open_pc_gesture") holoLab.open("pc_control");
      else if (res.ui_action === "open_news_hologram") holoLab.open("news");
      else if (res.ui_action === "open_finance_hologram") holoLab.open("finance");
      else if (res.ui_action === "open_draw_hologram") holoLab.open("draw");
      else if (res.ui_action === "open_media_hologram") holoLab.open("media");
      else if (res.ui_action === "open_weather_hologram") {
        if (appConfig.city) holoLab.wxState.city = appConfig.city;
        holoLab.open("weather");
      }
      else if (res.ui_action === "open_globe_hologram") {
        $("btnHolo3dGlobe")?.classList.add("active");
        $("btnHolo3dArmor")?.classList.remove("active");
        holoLab.open("model3d");
        holoLab.set3dSubMode("globe");
      }
      else if (res.ui_action === "open_armor_hologram") {
        $("btnHolo3dArmor")?.classList.add("active");
        $("btnHolo3dGlobe")?.classList.remove("active");
        holoLab.open("model3d");
        holoLab.set3dSubMode("armor");
      }
      else if (res.ui_action === "call_mark42") {
        $("btnHolo3dArmor")?.classList.add("active");
        $("btnHolo3dGlobe")?.classList.remove("active");
        holoLab.open("model3d");
        holoLab.callMark42();
      }
      else if (res.ui_action === "close_hologram") holoLab.close();
      else if (res.ui_action === "hologram_spawn") { if (!holoLab.active) holoLab.open("orbs"); holoLab.spawnOrb(); }
      else if (res.ui_action === "hologram_merge") { if (holoLab.active) holoLab.mergeAllOrbs(); }
      else if (res.ui_action === "hologram_split") { if (holoLab.active) holoLab.splitBiggestOrb(); }

      appendMessage("assistant", res.reply || "İşlem tamamlandı.", {
        provider: res.provider,
        card: res.card,
      });

      if (res.logs) renderLogs(res.logs);
      if (Array.isArray(res.refresh)) {
        if (res.refresh.includes("notes")) refreshNotes();
        if (res.refresh.includes("tasks")) refreshTasks();
        if (res.refresh.includes("timers")) refreshTimers();
      }

      if (res.speak_text && voice.ttsEnabled) {
        voice.speak(res.speak_text);
      } else {
        updateCoreState("idle");
      }
      $("liveTranscript").textContent = '"Jarvis" diyerek seslenin veya reaktöre tıklayın...';
    } catch (err) {
      appendMessage("assistant", `Sunucu iletişim hatası: ${err.message}`);
      updateCoreState("idle");
    }
  }

  $("commandForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("commandInput");
    const val = input.value.trim();
    if (!val) return;
    input.value = "";
    sfx.click();
    sendCommand(val);
  });

  $("quickChips").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cmd]");
    if (!btn) return;
    sfx.click();
    sendCommand(btn.dataset.cmd);
  });

  $("btnClearChat").addEventListener("click", async () => {
    sfx.click();
    await api("/api/messages/clear", { method: "POST" });
    $("chatFeed").innerHTML = "";
    appendMessage("assistant", `İletişim geçmişi temizlendi, ${appConfig.user_name || "Efendim"}. Yeni komutlarınızı bekliyorum.`);
  });

  // ---- Mic & Arc Reactor Click Triggers ----
  $("btnMic").addEventListener("click", () => {
    if (booted) voice.triggerPushToTalk();
  });
  $("reactorTrigger").addEventListener("click", () => {
    if (!booted) return; // In dormant standby, wait cleanly for double-clap!
    voice.triggerPushToTalk();
  });
  // Invisible emergency fallback: double-click reactor if ever used without a mic
  $("reactorTrigger").addEventListener("dblclick", () => {
    if (!booted) igniteJarvis();
  });

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === "j") {
      e.preventDefault();
      voice.triggerPushToTalk();
    }
  });

  // ---- PC Quick Control Matrix ----
  document.querySelectorAll("[data-quick]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      sfx.click();
      const action = btn.dataset.quick;
      const res = await api("/api/quick-action", {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      if (action === "screenshot" && res.ok) {
        appendMessage("assistant", res.message, { card: { type: "screenshot", data: res }, provider: "win-api" });
      } else if (res.message) {
        $("liveTranscript").textContent = res.message;
      }
      refreshLogs();
    });
  });

  document.querySelectorAll("[data-app]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      sfx.click();
      const target = btn.dataset.app;
      const res = await api("/api/quick-action", {
        method: "POST",
        body: JSON.stringify({ action: "open_app", target }),
      });
      if (res.message) $("liveTranscript").textContent = res.message;
      refreshLogs();
    });
  });

  // ---- Notes, Tasks, Timers, Logs ----
  function formatCountdown(secs) {
    const s = Math.max(0, Number(secs || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  function renderTimers(timers) {
    const el = $("timersList");
    if (!timers || !timers.length) {
      el.innerHTML = `<div class="empty-hint">Aktif zamanlayıcı yok</div>`;
      return;
    }
    el.innerHTML = timers
      .map((t) => {
        const pct = t.duration_seconds > 0 ? Math.max(0, (t.remaining_seconds / t.duration_seconds) * 100) : 0;
        return `
          <div class="timer-item ${t.expired ? "expired" : ""}">
            <div class="timer-top">
              <span>${escapeHtml(t.label)}</span>
              <div>
                <span class="timer-countdown">${t.expired ? "SÜRE DOLDU!" : formatCountdown(t.remaining_seconds)}</span>
                <button class="item-del" data-del-timer="${t.id}" title="Sil">✕</button>
              </div>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
          </div>`;
      })
      .join("");
  }

  function renderTasks(tasks) {
    const el = $("tasksList");
    const active = (tasks || []).filter((t) => !t.done).length;
    $("taskCount").textContent = `${active} AKTİF`;
    if (!tasks || !tasks.length) {
      el.innerHTML = `<div class="empty-hint">Henüz görev eklenmedi</div>`;
      return;
    }
    el.innerHTML = tasks
      .map(
        (t) => `
        <div class="list-item ${t.done ? "done" : ""}">
          <label class="item-left" style="cursor:pointer">
            <input type="checkbox" ${t.done ? "checked" : ""} data-toggle-task="${t.id}" />
            <span class="item-text" title="${escapeHtml(t.title)}">${escapeHtml(t.title)}</span>
          </label>
          <button class="item-del" data-del-task="${t.id}">✕</button>
        </div>`
      )
      .join("");
  }

  function renderNotes(notes) {
    const el = $("notesList");
    $("noteCount").textContent = `${(notes || []).length} KAYIT`;
    if (!notes || !notes.length) {
      el.innerHTML = `<div class="empty-hint">Kayıtlı not bulunmuyor</div>`;
      return;
    }
    el.innerHTML = notes
      .map(
        (n) => `
        <div class="list-item">
          <span class="item-text" title="${escapeHtml(n.content)}">${escapeHtml(n.content)}</span>
          <button class="item-del" data-del-note="${n.id}">✕</button>
        </div>`
      )
      .join("");
  }

  function renderLogs(logs) {
    const el = $("logsFeed");
    el.innerHTML = (logs || [])
      .map((l) => {
        const tm = (l.created_at || "").slice(11, 19);
        return `<div class="log-line ${l.level}">[${tm}] <span class="log-sub">${escapeHtml(l.subsystem)}</span> :: ${escapeHtml(l.message)}</div>`;
      })
      .join("");
  }

  async function refreshNotes() {
    const res = await api("/api/notes");
    renderNotes(res.notes);
  }
  async function refreshTasks() {
    const res = await api("/api/tasks");
    renderTasks(res.tasks);
  }
  async function refreshTimers() {
    const res = await api("/api/timers");
    renderTimers(res.timers);
  }
  async function refreshLogs() {
    const res = await api("/api/logs");
    renderLogs(res.logs);
  }

  // Quick Timers
  document.querySelectorAll("[data-quick-timer]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      sfx.click();
      const secs = Number(btn.dataset.quickTimer);
      const res = await api("/api/timers", {
        method: "POST",
        body: JSON.stringify({ duration_seconds: secs, label: `${secs / 60} dk Sayacı` }),
      });
      renderTimers(res.timers);
      refreshLogs();
    });
  });

  $("timersList").addEventListener("click", async (e) => {
    const del = e.target.closest("[data-del-timer]");
    if (!del) return;
    const res = await api(`/api/timers/${del.dataset.delTimer}`, { method: "DELETE" });
    renderTimers(res.timers);
  });

  // Task Form & List events
  $("taskForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = $("taskInput");
    if (!inp.value.trim()) return;
    sfx.click();
    const res = await api("/api/tasks", { method: "POST", body: JSON.stringify({ title: inp.value.trim() }) });
    inp.value = "";
    renderTasks(res.tasks);
  });

  $("tasksList").addEventListener("change", async (e) => {
    const chk = e.target.closest("[data-toggle-task]");
    if (!chk) return;
    sfx.click();
    const res = await api(`/api/tasks/${chk.dataset.toggleTask}`, {
      method: "PATCH",
      body: JSON.stringify({ done: chk.checked }),
    });
    renderTasks(res.tasks);
  });

  $("tasksList").addEventListener("click", async (e) => {
    const del = e.target.closest("[data-del-task]");
    if (!del) return;
    const res = await api(`/api/tasks/${del.dataset.delTask}`, { method: "DELETE" });
    renderTasks(res.tasks);
  });

  // Note Form & List events
  $("noteForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = $("noteInput");
    if (!inp.value.trim()) return;
    sfx.click();
    const res = await api("/api/notes", { method: "POST", body: JSON.stringify({ content: inp.value.trim() }) });
    inp.value = "";
    renderNotes(res.notes);
  });

  $("notesList").addEventListener("click", async (e) => {
    const del = e.target.closest("[data-del-note]");
    if (!del) return;
    const res = await api(`/api/notes/${del.dataset.delNote}`, { method: "DELETE" });
    renderNotes(res.notes);
  });

  // ---- Topbar Toggles ----
  function syncToggleButtons() {
    $("btnWakeToggle").classList.toggle("active", voice.wakeEnabled);
    $("btnTtsToggle").classList.toggle("active", voice.ttsEnabled);
    $("btnSfxToggle").classList.toggle("active", sfx.enabled);
    voice._emitWakeStatus();
  }

  $("btnWakeToggle").addEventListener("click", () => {
    sfx.click();
    voice.setWakeEnabled(!voice.wakeEnabled);
    syncToggleButtons();
  });

  $("btnTtsToggle").addEventListener("click", () => {
    sfx.click();
    voice.ttsEnabled = !voice.ttsEnabled;
    if (!voice.ttsEnabled) voice.stopSpeaking();
    syncToggleButtons();
  });

  $("btnSfxToggle").addEventListener("click", () => {
    sfx.enabled = !sfx.enabled;
    if (sfx.enabled) sfx.click();
    syncToggleButtons();
  });

  $("btnFullscreen").addEventListener("click", () => {
    sfx.click();
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  // Preset auto-defaults when user switches voice profile
  const PRESET_DEFAULTS = {
    jarvis_cinema_tr: { pitch: -1, rate: 4, holo: 0, reverb: 0 },
    jarvis_helmet_tr: { pitch: -2, rate: 4, holo: 18, reverb: 10 },
    jarvis_brian_tr: { pitch: -2, rate: 0, holo: 0, reverb: 0 },
    jarvis_andrew_tr: { pitch: -2, rate: 2, holo: 0, reverb: 0 },
    jarvis_tr_female: { pitch: 0, rate: 3, holo: 0, reverb: 0 },
  };

  // ---- Settings Modal ----
  function populateSettingsModal(cfg) {
    $("cfgProvider").value = cfg.ai_provider || "auto";
    $("cfgUserName").value = cfg.user_name || "Efendim";
    $("cfgGeminiKey").value = cfg.gemini_api_key || "";
    $("cfgGeminiModel").value = cfg.gemini_model || "gemini-3.5-flash-lite";
    $("cfgGroqKey").value = cfg.groq_api_key || "";
    $("cfgGroqModel").value = cfg.groq_model || "llama-3.3-70b-versatile";
    $("cfgOpenaiKey").value = cfg.openai_api_key || "";
    $("cfgOpenaiModel").value = cfg.openai_model || "gpt-4o-mini";
    $("cfgCity").value = cfg.city || "Istanbul";

    const preset = cfg.voice_preset === "jarvis_tr_dub" ? "jarvis_cinema_tr" : (cfg.voice_preset || "jarvis_cinema_tr");
    $("cfgVoicePreset").value = preset;
    $("cfgTtsEngine").value = cfg.tts_engine || "neural";
    $("cfgGeminiTtsVoice").value = cfg.gemini_tts_voice || "Orus";
    $("cfgGeminiTtsStyle").value = cfg.gemini_tts_style || "stark_dub";

    const pitchHz = cfg.voice_pitch_hz ?? -1;
    const ratePct = cfg.voice_rate_pct ?? 4;
    const holoAmt = cfg.hologram_fx_amount ?? 0;
    const revAmt = cfg.reverb_amount ?? 0;

    $("cfgPitchHz").value = pitchHz;
    $("pitchHzVal").textContent = pitchHz > 0 ? `+${pitchHz}` : String(pitchHz);
    $("cfgRatePct").value = ratePct;
    $("ratePctVal").textContent = ratePct > 0 ? `+${ratePct}` : String(ratePct);
    $("cfgHoloAmount").value = holoAmt;
    $("holoVal").textContent = String(holoAmt);
    $("cfgReverbAmount").value = revAmt;
    $("reverbVal").textContent = String(revAmt);

    $("cfgElevenKey").value = cfg.elevenlabs_api_key || "";
    $("cfgElevenVoiceId").value = cfg.elevenlabs_voice_id || "";
    $("elKeyState").textContent = cfg.elevenlabs_api_key_set ? "(KAYITLI)" : "";

    $("cfgWakeEnabled").checked = cfg.wake_word_enabled !== false;
    $("cfgTtsEnabled").checked = cfg.tts_enabled !== false;
    $("cfgHologramFx").checked = cfg.hologram_voice_fx !== false;
    $("cfgSfxEnabled").checked = cfg.sfx_enabled !== false;
    $("cfgAllowTerminal").checked = cfg.allow_terminal_commands !== false;

    $("geminiKeyState").textContent = cfg.gemini_api_key_set ? "(KAYITLI)" : "";
    $("groqKeyState").textContent = cfg.groq_api_key_set ? "(KAYITLI)" : "";
    $("openaiKeyState").textContent = cfg.openai_api_key_set ? "(KAYITLI)" : "";
  }

  $("cfgVoicePreset").addEventListener("change", (e) => {
    const def = PRESET_DEFAULTS[e.target.value];
    if (!def) return;
    $("cfgPitchHz").value = def.pitch;
    $("pitchHzVal").textContent = def.pitch > 0 ? `+${def.pitch}` : String(def.pitch);
    $("cfgRatePct").value = def.rate;
    $("ratePctVal").textContent = def.rate > 0 ? `+${def.rate}` : String(def.rate);
    $("cfgHoloAmount").value = def.holo;
    $("holoVal").textContent = String(def.holo);
    $("cfgReverbAmount").value = def.reverb;
    $("reverbVal").textContent = String(def.reverb);
  });

  $("cfgPitchHz").addEventListener("input", (e) => {
    const v = Number(e.target.value);
    $("pitchHzVal").textContent = v > 0 ? `+${v}` : String(v);
  });
  $("cfgRatePct").addEventListener("input", (e) => {
    const v = Number(e.target.value);
    $("ratePctVal").textContent = v > 0 ? `+${v}` : String(v);
  });
  $("cfgHoloAmount").addEventListener("input", (e) => ($("holoVal").textContent = e.target.value));
  $("cfgReverbAmount").addEventListener("input", (e) => ($("reverbVal").textContent = e.target.value));

  $("btnTestVoice").addEventListener("click", async () => {
    sfx.click();
    const selEngine = $("cfgTtsEngine").value;
    // Save active TTS engine + keys first so TEST immediately plays the exact chosen Gemini / ElevenLabs / Neural voice
    const saveRes = await api("/api/config", {
      method: "POST",
      body: JSON.stringify({
        tts_engine: selEngine,
        gemini_api_key: $("cfgGeminiKey").value.trim(),
        gemini_tts_voice: $("cfgGeminiTtsVoice").value,
        gemini_tts_style: $("cfgGeminiTtsStyle").value,
        elevenlabs_api_key: $("cfgElevenKey").value.trim(),
        elevenlabs_voice_id: $("cfgElevenVoiceId").value.trim(),
        voice_preset: $("cfgVoicePreset").value,
        voice_pitch_hz: parseInt($("cfgPitchHz").value, 10),
        voice_rate_pct: parseInt($("cfgRatePct").value, 10),
        hologram_voice_fx: $("cfgHologramFx").checked,
        hologram_fx_amount: parseInt($("cfgHoloAmount").value, 10),
        reverb_amount: parseInt($("cfgReverbAmount").value, 10),
      }),
    });
    if (saveRes.ok) applyConfig(saveRes.config);

    voice.voicePreset = $("cfgVoicePreset").value;
    voice.geminiVoice = $("cfgGeminiTtsVoice").value;
    voice.geminiStyle = $("cfgGeminiTtsStyle").value;
    voice.voicePitchHz = parseInt($("cfgPitchHz").value, 10);
    voice.voiceRatePct = parseInt($("cfgRatePct").value, 10);
    voice.hologramFx = $("cfgHologramFx").checked;
    voice.hologramAmount = parseInt($("cfgHoloAmount").value, 10);
    voice.reverbAmount = parseInt($("cfgReverbAmount").value, 10);
    const prevTts = voice.ttsEnabled;
    voice.ttsEnabled = true;
    voice.speak(
      `Hoş geldiniz, ${$("cfgUserName").value.trim() || "Efendim"}. Tüm sistemler çevrimiçi, Jarvis emrinizde.`
    );
    voice.ttsEnabled = prevTts;
  });

  $("btnSettings").addEventListener("click", () => {
    sfx.click();
    populateSettingsModal(appConfig);
    $("settingsModal").classList.remove("hidden");
  });

  $("closeSettingsBtn").addEventListener("click", () => $("settingsModal").classList.add("hidden"));
  $("settingsModal").addEventListener("click", (e) => {
    if (e.target === $("settingsModal")) $("settingsModal").classList.add("hidden");
  });

  $("settingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    sfx.confirm();
    const payload = {
      ai_provider: $("cfgProvider").value,
      user_name: $("cfgUserName").value.trim() || "Efendim",
      gemini_api_key: $("cfgGeminiKey").value.trim(),
      gemini_model: $("cfgGeminiModel").value.trim() || "gemini-3.5-flash-lite",
      groq_api_key: $("cfgGroqKey").value.trim(),
      groq_model: $("cfgGroqModel").value.trim() || "llama-3.3-70b-versatile",
      openai_api_key: $("cfgOpenaiKey").value.trim(),
      openai_model: $("cfgOpenaiModel").value.trim() || "gpt-4o-mini",
      city: $("cfgCity").value.trim() || "Istanbul",
      voice_preset: $("cfgVoicePreset").value,
      tts_engine: $("cfgTtsEngine").value,
      gemini_tts_voice: $("cfgGeminiTtsVoice").value,
      gemini_tts_style: $("cfgGeminiTtsStyle").value,
      voice_pitch_hz: parseInt($("cfgPitchHz").value, 10),
      voice_rate_pct: parseInt($("cfgRatePct").value, 10),
      hologram_fx_amount: parseInt($("cfgHoloAmount").value, 10),
      reverb_amount: parseInt($("cfgReverbAmount").value, 10),
      elevenlabs_api_key: $("cfgElevenKey").value.trim(),
      elevenlabs_voice_id: $("cfgElevenVoiceId").value.trim(),
      hologram_voice_fx: $("cfgHologramFx").checked,
      wake_word_enabled: $("cfgWakeEnabled").checked,
      tts_enabled: $("cfgTtsEnabled").checked,
      sfx_enabled: $("cfgSfxEnabled").checked,
      allow_terminal_commands: $("cfgAllowTerminal").checked,
    };
    const res = await api("/api/config", { method: "POST", body: JSON.stringify(payload) });
    if (res.ok) {
      applyConfig(res.config);
      renderBrainBadge(res.brain);
      loadWeather(appConfig.city);
      $("settingsModal").classList.add("hidden");
      appendMessage("assistant", `Yapılandırma güncellendi, ${appConfig.user_name}. Aktif motor: ${res.brain.model}.`);
    }
  });

  function applyConfig(cfg) {
    appConfig = cfg || {};
    voice.ttsEnabled = cfg.tts_enabled !== false;
    voice.userName = cfg.user_name || "Efendim";
    voice.voicePreset = cfg.voice_preset === "jarvis_tr_dub" ? "jarvis_cinema_tr" : (cfg.voice_preset || "jarvis_cinema_tr");
    voice.geminiVoice = cfg.gemini_tts_voice || "Orus";
    voice.geminiStyle = cfg.gemini_tts_style || "stark_dub";
    voice.voicePitchHz = Number(cfg.voice_pitch_hz ?? -1);
    voice.voiceRatePct = Number(cfg.voice_rate_pct ?? 4);
    voice.hologramFx = cfg.hologram_voice_fx !== false;
    voice.hologramAmount = Number(cfg.hologram_fx_amount ?? 0);
    voice.reverbAmount = Number(cfg.reverb_amount ?? 0);
    voice.setWakeEnabled(cfg.wake_word_enabled !== false);
    sfx.enabled = cfg.sfx_enabled !== false;
    if (cfg.theme_mode) applyTheme(cfg.theme_mode);
    syncToggleButtons();
  }

  // ---- Alert Toast for Expired Timers ----
  function triggerTimerAlert(timer) {
    sfx.alarm();
    updateCoreState("alert");
    const toast = $("alertToast");
    toast.textContent = `⚠ ZAMANLAYICI TAMAMLANDI: ${timer.label.toUpperCase()}`;
    toast.classList.remove("hidden");
    voice.speak(`Dikkat ${appConfig.user_name || "Efendim"}, ${timer.label} zamanlayıcısının süresi doldu.`);
    setTimeout(() => {
      toast.classList.add("hidden");
      if (!voice.isSpeaking) updateCoreState("idle");
    }, 6000);
  }

  // ---- Real-Time SSE Stream ----
  function connectSSE() {
    if (eventSource) eventSource.close();
    eventSource = new EventSource("/api/stream");
    eventSource.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data);
        renderTelemetry(data.telemetry);
        renderTimers(data.timers);
        renderBrainBadge(data.brain);
        if (Array.isArray(data.fired_timers)) {
          data.fired_timers.forEach((t) => triggerTimerAlert(t));
        }
      } catch {
        // Ignore malformed frame
      }
    };
    eventSource.onerror = () => {
      eventSource.close();
      setTimeout(connectSSE, 3000);
    };
  }

  // ---- Bootstrap ----
  async function init() {
    // Launch in dark Standby mode waiting for Double-Clap Ignition!
    startStandbyClapMode();
    try {
      const data = await api("/api/bootstrap");
      if (data.ok) {
        if (data.version && $("appVersionBadge")) {
          const vTag = `v${String(data.version).replace(/^v/i, "")}`;
          $("appVersionBadge").textContent = vTag;
          document.title = `J.A.R.V.I.S. // MARK VII (${vTag})`;
        }
        applyConfig(data.config);
        resolveBootstrap?.();
        renderBrainBadge(data.brain);
        renderTelemetry(data.telemetry);
        renderNotes(data.notes);
        renderTasks(data.tasks);
        renderTimers(data.timers);
        renderLogs(data.logs);

        if (data.messages && data.messages.length) {
          for (const m of data.messages) {
            let meta = {};
            try {
              meta = m.meta ? JSON.parse(m.meta) : {};
            } catch {}
            appendMessage(m.role, m.content, {
              time: (m.created_at || "").slice(11, 16),
              provider: meta.provider,
              card: meta.card,
            });
          }
        } else {
          appendMessage(
            "assistant",
            `Hoş geldiniz, ${data.config.user_name || "Efendim"}. Tüm sistemler çevrimiçi, J.A.R.V.I.S. emrinizde.`
          );
        }

        loadWeather(data.config.city);
        connectSSE();
      }
    } catch (err) {
      appendMessage("assistant", `Başlatma sırasında sunucuyla bağlantı kurulamadı: ${err.message}`);
    }
  }

  init();
})();
