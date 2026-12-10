/* =========================================================
   J.A.R.V.I.S. // STARK HOLOGRAPHIC LAB (AR HAND TRACKING)
   - Real-Time 2-Hand 21-Joint Tracking via MediaPipe Hands
   - 3D Projected Geodesic Hologram Orbs with Zero-G Physics
   - Pinch Grab & Fling, Two-Hand Scale/Rotate, Merge (Fusion) & Split (Explode)
   - Fist -> Open Palm Repulsor Shockwave + Procedural Stark SFX
   ========================================================= */

class StarkHologramLab {
  constructor({ overlay, video, webglCanvas, canvas, statusEl, statsEl, sfx, onOpen, onClose, onModeChange, onSpeakNews }) {
    this.overlay = overlay;
    this.video = video;
    this.webglCanvas = webglCanvas;
    this.stark3d = webglCanvas && window.Stark3DViewer ? new window.Stark3DViewer(webglCanvas) : null;
    if (this.stark3d) {
      this.stark3d.onPieceLock = (locked, total, isFinal) => {
        // Metallic Iron Man 3 Prehensile servo-lock WebAudio clanks!
        const pitch = 210 + (locked / Math.max(1, total)) * 460;
        this.sfx?.playTone(pitch, 0.055, "sawtooth", 0.045, 0);
        this.sfx?.playTone(pitch * 1.5, 0.045, "triangle", 0.035, 0.025);
        if (isFinal) {
          // Faceplate slam + Arc Reactor ignition surge!
          this.sfx?.playTone(130, 0.24, "sawtooth", 0.075, 0);
          this.sfx?.playTone(261.6, 0.34, "sine", 0.08, 0.04);
          this.sfx?.playTone(392.0, 0.36, "triangle", 0.075, 0.08);
          this.sfx?.playTone(523.25, 0.48, "sine", 0.085, 0.13);
          this.shockwaves.push({
            x: this.w * 0.43,
            y: this.h * 0.48,
            r: 18,
            maxR: Math.min(this.w, this.h) * 0.42,
            alpha: 0.95,
            rgb: "0, 229, 255",
          });
          this._spawnSparks(this.w * 0.43, this.h * 0.48, "231, 198, 130", 28);
          this._showPcToast("MARK XLII KİLİTLENDİ // SİSTEMLER AKTİF", "0, 255, 166", 1500);
        }
      };
      this.stark3d.onModelChange = (info) => {
        const revBtn = document.getElementById("btnHolo3dRevert");
        if (revBtn) {
          revBtn.classList.remove("hidden");
          revBtn.textContent = info.source === "glb" ? "GEÇ: DAHİLİ MK-42" : "GEÇ: SİNEMA 3D";
        }
      };
      this.stark3d.onGlbStatus = (msg, rgb) => {
        this._showPcToast(msg, rgb || "0, 229, 255", 2200);
      };
    }
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true });
    this.statusEl = statusEl;
    this.statsEl = statsEl;
    this.sfx = sfx;
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.onModeChange = onModeChange;
    this.onSpeakNews = onSpeakNews;

    this.active = false;
    this.labMode = "orbs"; // "orbs" | "pc_control" | "news"
    this.showSkeleton = true;
    this.stream = null;
    this.handLandmarker = null;
    this.lastVideoTime = -1;
    this.lastDetectMs = 0;
    this._lastDetectTs = 0;
    this._detectFailCount = 0;
    this._delegateMode = "GPU";
    this._switchingDelegate = false;
    this.detectIntervalMs = 45; // ~22 Hz ML inference + 60 FPS smooth visual render
    this.rafId = null;

    // Live FPS tracker & throttled HUD DOM updates
    this.fpsFrames = 0;
    this.fpsLastTs = performance.now();
    this.currentFps = 60;
    this.lastStatsUpdateMs = 0;

    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.time = 0;
    this.orbCounter = 1;

    this.orbs = [];
    this.sparks = [];
    this.shockwaves = [];
    this.trackedHands = []; // Processed hand states each frame

    // Pinch grabs: map handIdx -> { orbId, offsetX, offsetY }
    this.grabs = new Map();
    // Two-hand manipulation state for split/scale
    this.twoHandTarget = null; // { orbId, startDist, startRadius, maxDist }
    this.prevOpenState = new Map(); // handIdx -> boolean (for fist->open repulsor blast)

    // Air-Gesture PC Control state (non-overlapping 6-gesture engine)
    this._moveInFlight = false;
    this.pcState = {
      cursorX: 0.5,
      cursorY: 0.5,
      lastSentX: -1,
      lastSentY: -1,
      lastMoveMs: 0,
      wasPinching: false,
      lastClickMs: 0,
      lastScrollY: null,
      lastScrollMs: 0,
      lastVolMs: 0,
      palmHistory: [],
      lastSwipeMs: 0,
      fistStartMs: 0,
      fistFired: false,
      lastPlayPauseMs: 0,
      fistProgress: 0,
      activeGesture: "BEKLEMEDE",
      toastText: "",
      toastRgb: "0, 229, 255",
      toastUntilMs: 0,
    };

    // Holographic Live Turkey News Wall state ("news" mode)
    this.newsState = {
      items: [],
      topic: "",
      topicLabel: "TÜRKİYE GÜNDEMİ",
      loading: false,
      error: "",
      scrollPos: 0,
      targetPos: 0,
      scrollVel: 0,
      lastSnapIdx: 0,
      expandedIdx: -1,
      expandScale: 1.0,
      targetScale: 1.0,
      expandOffsetX: 0,
      expandOffsetY: 0,
      dragActive: false,
      dragStartX: 0,
      dragStartY: 0,
      dragLastX: 0,
      dragLastY: 0,
      dragStartScroll: 0,
      dragMovedPx: 0,
      dragStartMs: 0,
      palmPrevX: null,
      palmSwipeCooldownUntil: 0,
      twoHandZoom: null, // { startDist, startScale }
      fistStartMs: 0,
      fistProgress: 0,
      lastTapMs: 0,
      cardRects: [],
      airButtons: [],
      hoveredBtnId: null,
      detailScrollY: 0,
      detailTargetScrollY: 0,
      detailMaxScroll: 0,
      detailLoading: false,
      vScrollPrevY: null,
      expandedRect: null,
      grabbedCorners: [],
    };
    this._newsImgCache = new Map();

    // 4. Holographic Live Finance Wall state ("finance" mode)
    this.finState = {
      items: [],
      updated: "",
      loading: false,
      error: "",
      scrollPos: 0,
      targetPos: 0,
      scrollVel: 0,
      lastSnapIdx: 0,
      expandedIdx: -1,
      expandScale: 1.0,
      targetScale: 1.0,
      expandedRect: null,
      grabbedCorners: [],
      twoHandZoom: null,
      dragActive: false,
      dragStartX: 0,
      dragStartY: 0,
      dragLastX: 0,
      dragMovedPx: 0,
      dragStartMs: 0,
      lastTapMs: 0,
      cardRects: [],
      airButtons: [],
      hoveredBtnId: null,
      activeRange: "5d", // "1d" | "5d" | "1mo" | "6mo" | "1y"
      chartCache: new Map(), // `${code}:${range}` -> chart response
      chartLoading: false,
      mouseX: -1,
      mouseY: -1,
    };

    // 8. 3D Interactive Stark Globe & Mark VII Armor Scanner ("model3d" mode)
    this.model3dState = {
      subMode: "globe", // "globe" | "armor"
      rotY: -2.19, // starts centered directly on Turkey / Kayseri / Europe!
      rotX: 0.44,
      velY: 0.0035,
      velX: 0,
      scale: 1.0,
      targetScale: 1.0,
      explode: 0.0,
      targetExplode: 0.0,
      autoSpin: true,
      selectedCityIdx: 0, // Kayseri (Home Base)
      dragActive: false,
      dragLastX: 0,
      dragLastY: 0,
      dragStartX: 0,
      dragStartY: 0,
      dragMovedPx: 0,
      dragStartMs: 0,
      twoHandStart: null, // { dist, scale, explode }
      pinRects: [],
      airButtons: [],
      hoveredBtnId: null,
      lastTapMs: 0,
    };
    this.mouse3dDrag = null;

    // 5. Stark Air Blueprint Drawing Canvas state ("draw" mode)
    this.drawState = {
      strokes: [], // [{ color, rgb, width, pts: [{x,y}] }]
      activeStroke: null,
      colorHex: "#00e5ff",
      colorRgb: "0, 229, 255",
      brushWidth: 4,
      mouseDrawing: false,
    };

    // 6. Hologram Media Console & 3D Rotary Volume Wheel state ("media" mode)
    this.mediaState = {
      source: "MEDYA",
      artist: "Aktif Oynatıcı",
      title: "Oynatma Kontrolü Hazır",
      playing: false,
      pollTimer: null,
      wheelAngle: -Math.PI / 2,
      wheelDisplayLevel: 50,
      wheelGrabActive: false,
      wheelPrevAngle: null,
      wheelAccumRad: 0,
      mouseWheelGrab: false,
      airButtons: [],
      hoveredBtnId: null,
      lastBtnMs: 0,
      pulseEnergy: 0,
    };

    // 7. Stark Holographic Meteorology Dashboard state ("weather" mode)
    this.wxState = {
      city: "Kayseri",
      data: null,
      loading: false,
      error: "",
      selectedDayIdx: 0,
      scale: 1.0,
      targetScale: 1.0,
      panelRect: null,
      grabbedCorners: [],
      twoHandZoom: null,
      dayRects: [],
      airButtons: [],
      hoveredBtnId: null,
      lastTapMs: 0,
      mouseX: -1,
      mouseY: -1,
    };

    // 8. 3D Interactive Stark Globe & Mark VII Armor Scanner ("model3d" mode)
    this.model3dState = {
      subMode: "globe", // "globe" | "armor"
      rotY: -2.19, // starts centered directly on Turkey / Kayseri / Europe!
      rotX: 0.44,
      velY: 0.0035,
      velX: 0,
      scale: 1.0,
      targetScale: 1.0,
      explode: 0.0,
      targetExplode: 0.0,
      autoSpin: true,
      selectedCityIdx: 0, // Kayseri (Home Base)
      dragActive: false,
      dragLastX: 0,
      dragLastY: 0,
      dragStartX: 0,
      dragStartY: 0,
      dragMovedPx: 0,
      dragStartMs: 0,
      twoHandStart: null, // { dist, scale, explode }
      pinRects: [],
      airButtons: [],
      hoveredBtnId: null,
      lastTapMs: 0,
    };
    this.mouse3dDrag = null;

    // Mouse fallback for testing without webcam or single-hand mouse play
    this.mouseGrab = null;
    this.mouseNewsDrag = null;
    this.mouseFinDrag = null;

    // Universal Air-Pinch Controller for HTML HUD Tabs & Toolbar Buttons
    this._airHudHoveredBtn = null;
    this._airHudWasPinching = false;
    this._airHudLastClickMs = 0;
    this._airCursorEl = document.getElementById("holoAirCursor");

    this._bindCanvasEvents();
    window.addEventListener("resize", () => this._resize());
  }

  static PALETTES = [
    { name: "ARC SİYAN", rgb: "0, 229, 255", core: "#d8fbff", hex: "#00e5ff" },
    { name: "ALTIN MARK 42", rgb: "255, 185, 0", core: "#fff4cc", hex: "#ffb900" },
    { name: "ZÜMRÜT ELEMENT", rgb: "0, 255, 166", core: "#d9ffef", hex: "#00ffa6" },
    { name: "PLAZMA VİOLET", rgb: "168, 85, 247", core: "#f3e8ff", hex: "#a855f7" },
    { name: "KRİMSON MARK 85", rgb: "255, 59, 92", core: "#ffe4e9", hex: "#ff3b5c" },
  ];

  _resize() {
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.stark3d?.resize(this.w, this.h);
  }

  _bindCanvasEvents() {
    this.canvas.addEventListener("pointerdown", (e) => {
      if (!this.active) return;
      const x = e.clientX;
      const y = e.clientY;
      if (this.labMode === "news") {
        this.mouseNewsDrag = {
          startX: x,
          startY: y,
          lx: x,
          ly: y,
          startScroll: this.newsState.targetPos,
          moved: 0,
        };
        return;
      }
      if (this.labMode === "finance") {
        this.mouseFinDrag = { startX: x, startY: y, lx: x, ly: y, moved: 0 };
        return;
      }
      if (this.labMode === "draw") {
        const ds = this.drawState;
        ds.mouseDrawing = true;
        ds.activeStroke = { color: ds.colorHex, rgb: ds.colorRgb, width: ds.brushWidth, pts: [{ x, y }] };
        ds.strokes.push(ds.activeStroke);
        return;
      }
      if (this.labMode === "media") {
        const hitBtn = this._hitMediaAirButton(x, y, 12);
        if (hitBtn) {
          this._activateMediaAirButton(hitBtn);
          return;
        }
        const wc = this._mediaWheelCenter();
        const dist = Math.hypot(x - wc.x, y - wc.y);
        if (dist >= wc.r - 58 && dist <= wc.r + 58) {
          this.mediaState.mouseWheelGrab = true;
          this.mediaState.wheelPrevAngle = Math.atan2(y - wc.y, x - wc.x);
          this.mediaState.wheelAccumRad = 0;
        }
        return;
      }
      if (this.labMode === "weather") {
        this._handleWxTapAt(x, y, 10);
        return;
      }
      if (this.labMode === "model3d") {
        this.mouse3dDrag = { startX: x, startY: y, lx: x, ly: y, moved: 0 };
        this.model3dState.velY = 0;
        this.model3dState.velX = 0;
        return;
      }
      if (this.labMode !== "orbs") return;
      const hit = this._findOrbAt(x, y, 24);
      if (hit) {
        this.mouseGrab = { orb: hit, ox: hit.x - x, oy: hit.y - y, lx: x, ly: y };
        this.sfx?.click();
      }
    });
    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.active) return;
      const x = e.clientX;
      const y = e.clientY;
      if (this.labMode === "news" && this.mouseNewsDrag) {
        const d = this.mouseNewsDrag;
        const dx = x - d.lx;
        const dy = y - d.ly;
        d.moved += Math.hypot(dx, dy);
        d.lx = x;
        d.ly = y;
        const ns = this.newsState;
        if (ns.expandedIdx >= 0) {
          // Natural vertical scroll-to-read when dragging up/down on expanded news card!
          ns.detailTargetScrollY = Math.max(0, Math.min(ns.detailMaxScroll, ns.detailTargetScrollY - dy * 1.45));
        } else if (ns.items.length > 1) {
          ns.targetPos = this._clampNewsPos(ns.targetPos - dx / Math.max(220, this.w * 0.25));
          ns.scrollVel = -dx / Math.max(220, this.w * 0.25);
        }
        return;
      }
      if (this.labMode === "finance") {
        this.finState.mouseX = x;
        this.finState.mouseY = y;
        if (this.finState.expandedIdx >= 0) {
          const hov = this._hitFinAirButton(x, y, 8);
          this.finState.hoveredBtnId = hov ? hov.id : null;
        }
        if (this.mouseFinDrag) {
          const d = this.mouseFinDrag;
          const dx = x - d.lx;
          const dy = y - d.ly;
          d.moved += Math.hypot(dx, dy);
          d.lx = x;
          d.ly = y;
          const fs = this.finState;
          if (fs.expandedIdx < 0 && fs.items.length > 1) {
            fs.targetPos = this._clampFinPos(fs.targetPos - dx / Math.max(320, this.w * 0.34));
          }
        }
        return;
      }
      if (this.labMode === "draw" && this.drawState.mouseDrawing && this.drawState.activeStroke) {
        const pts = this.drawState.activeStroke.pts;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(x - last.x, y - last.y) >= 3) {
          pts.push({ x, y });
        }
        return;
      }
      if (this.labMode === "media" && this.mediaState.mouseWheelGrab) {
        this._stepMediaWheelTwist(x, y);
        return;
      }
      if (this.labMode === "weather") {
        this.wxState.mouseX = x;
        this.wxState.mouseY = y;
        const hov = this._hitWxAirButton(x, y, 8);
        this.wxState.hoveredBtnId = hov ? hov.id : null;
        return;
      }
      if (this.labMode === "model3d") {
        const ms = this.model3dState;
        const hov = this._hit3dAirButton(x, y, 8);
        ms.hoveredBtnId = hov ? hov.id : null;
        if (this.mouse3dDrag) {
          const d = this.mouse3dDrag;
          const dx = x - d.lx;
          const dy = y - d.ly;
          d.moved += Math.hypot(dx, dy);
          d.lx = x;
          d.ly = y;
          ms.rotY += dx * 0.0085;
          ms.rotX = Math.max(-1.25, Math.min(1.25, ms.rotX + dy * 0.0075));
          ms.velY = dx * 0.003;
          ms.velX = dy * 0.002;
        }
        return;
      }
      if (!this.mouseGrab) return;
      const o = this.mouseGrab.orb;
      o.vx = (x - this.mouseGrab.lx) * 0.45;
      o.vy = (y - this.mouseGrab.ly) * 0.45;
      o.x = x + this.mouseGrab.ox;
      o.y = y + this.mouseGrab.oy;
      this.mouseGrab.lx = x;
      this.mouseGrab.ly = y;
    });
    window.addEventListener("pointerup", (e) => {
      if (this.active && this.labMode === "news" && this.mouseNewsDrag) {
        const d = this.mouseNewsDrag;
        this.mouseNewsDrag = null;
        if (d.moved < 12) {
          this._handleNewsTapAt(e.clientX, e.clientY);
        } else if (this.newsState.expandedIdx < 0) {
          this.newsState.targetPos = this._clampNewsPos(Math.round(this.newsState.targetPos));
        }
      }
      if (this.active && this.labMode === "finance" && this.mouseFinDrag) {
        const d = this.mouseFinDrag;
        this.mouseFinDrag = null;
        if (d.moved < 12) {
          this._handleFinTapAt(e.clientX, e.clientY, 16);
        } else if (this.finState.expandedIdx < 0) {
          this.finState.targetPos = this._clampFinPos(Math.round(this.finState.targetPos));
        }
      }
      if (this.drawState.mouseDrawing) {
        this.drawState.mouseDrawing = false;
        this.drawState.activeStroke = null;
      }
      this.mediaState.mouseWheelGrab = false;
      if (this.active && this.labMode === "model3d" && this.mouse3dDrag) {
        const d = this.mouse3dDrag;
        this.mouse3dDrag = null;
        if (d.moved < 10) this._handle3dTapAt(e.clientX, e.clientY, 14);
      }
      this.mouseGrab = null;
    });
    this.canvas.addEventListener(
      "wheel",
      (e) => {
        if (!this.active) return;
        if (this.labMode === "model3d") {
          e.preventDefault();
          const m3 = this.model3dState;
          if (e.shiftKey && m3.subMode === "armor") {
            m3.targetExplode = Math.max(0, Math.min(1, m3.targetExplode - Math.sign(e.deltaY) * 0.14));
          } else {
            m3.targetScale = Math.max(0.65, Math.min(1.85, m3.targetScale - Math.sign(e.deltaY) * 0.10));
          }
          return;
        }
        if (this.labMode === "finance") {
          e.preventDefault();
          const fs = this.finState;
          if (fs.expandedIdx < 0 && fs.items.length > 1) {
            fs.targetPos = this._clampFinPos(Math.round(fs.targetPos) + Math.sign(e.deltaY));
            this.sfx?.click();
          }
          return;
        }
        if (this.labMode !== "news") return;
        e.preventDefault();
        const ns = this.newsState;
        if (ns.expandedIdx >= 0) {
          if (e.ctrlKey) {
            ns.targetScale = Math.max(0.85, Math.min(1.85, ns.targetScale - Math.sign(e.deltaY) * 0.12));
            if (ns.targetScale <= 0.88) this.closeExpandedNews();
          } else {
            // Smooth vertical scrolling through full news article details!
            ns.detailTargetScrollY = Math.max(0, Math.min(ns.detailMaxScroll, ns.detailTargetScrollY + e.deltaY * 0.65));
          }
        } else if (ns.items.length > 1) {
          this.stepNews(Math.sign(e.deltaY));
        }
      },
      { passive: false }
    );
  }

  _clampNewsPos(v) {
    const maxIdx = Math.max(0, this.newsState.items.length - 1);
    return Math.max(0, Math.min(maxIdx, v));
  }

  async loadNews(topic = "", forceRefresh = false) {
    const ns = this.newsState;
    ns.topic = topic || "";
    ns.loading = true;
    ns.error = "";
    ns.expandedIdx = -1;
    ns.expandScale = 1.0;
    ns.targetScale = 1.0;
    ns.expandOffsetX = 0;
    ns.expandOffsetY = 0;
    try {
      const qs = new URLSearchParams({ limit: "12" });
      if (ns.topic) qs.set("topic", ns.topic);
      if (forceRefresh) qs.set("refresh", "1");
      const resp = await fetch(`/api/news?${qs.toString()}`);
      const data = await resp.json();
      if (data.ok && Array.isArray(data.items) && data.items.length) {
        ns.items = data.items;
        ns.topicLabel = (data.topic || "TÜRKİYE GÜNDEMİ").toUpperCase();
        ns.scrollPos = 0;
        ns.targetPos = 0;
        ns.lastSnapIdx = 0;
        this._showPcToast(`${ns.items.length} CANLI HABER YÜKLENDİ`, "0, 229, 255", 1100);
      } else {
        ns.error = data.message || "Haberler alınamadı.";
      }
    } catch (err) {
      ns.error = `Bağlantı hatası: ${err.message || err}`;
    } finally {
      ns.loading = false;
    }
  }

  stepNews(dir) {
    const ns = this.newsState;
    if (!ns.items.length) return;
    if (ns.expandedIdx >= 0) {
      const next = Math.max(0, Math.min(ns.items.length - 1, ns.expandedIdx + dir));
      ns.expandedIdx = next;
      ns.targetPos = next;
      ns.expandOffsetX = 0;
      ns.expandOffsetY = 0;
    } else {
      ns.targetPos = this._clampNewsPos(Math.round(ns.targetPos) + dir);
    }
    this.sfx?.click();
  }

  _getNewsImage(url) {
    if (!url) return null;
    let entry = this._newsImgCache.get(url);
    if (!entry) {
      const img = new Image();
      entry = { img, loaded: false, failed: false };
      img.onload = () => { entry.loaded = true; };
      img.onerror = () => { entry.failed = true; };
      img.src = `/api/img-proxy?url=${encodeURIComponent(url)}`;
      this._newsImgCache.set(url, entry);
    }
    return entry.loaded && !entry.failed ? entry.img : null;
  }

  _drawCoverImage(ctx, img, x, y, w, h, alpha = 1) {
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = Math.max(w / iw, h / ih);
    const sw = w / scale;
    const sh = h / scale;
    const sx = (iw - sw) / 2;
    const sy = (ih - sh) / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    ctx.restore();
  }

  async _fetchNewsDetail(item) {
    if (!item || !item.link || item._detailLoaded || item._detailFetching) return;
    item._detailFetching = true;
    this.newsState.detailLoading = true;
    try {
      const resp = await fetch(`/api/news/detail?url=${encodeURIComponent(item.link)}`);
      const data = await resp.json();
      if (data.ok) {
        item.detailParagraphs = Array.isArray(data.paragraphs) ? data.paragraphs : [];
        if (data.image && !item.image) {
          item.image = data.image;
        }
      }
    } catch {
      // Keep RSS summary as clean fallback
    } finally {
      item._detailFetching = false;
      item._detailLoaded = true;
      this.newsState.detailLoading = false;
    }
  }

  expandNewsCard(idx) {
    const ns = this.newsState;
    if (idx < 0 || idx >= ns.items.length) return;
    ns.expandedIdx = idx;
    ns.targetPos = idx;
    ns.targetScale = 1.16;
    ns.expandOffsetX = 0;
    ns.expandOffsetY = 0;
    ns.detailScrollY = 0;
    ns.detailTargetScrollY = 0;
    ns.detailMaxScroll = 0;
    ns.fistStartMs = 0;
    ns.fistProgress = 0;
    ns.twoHandZoom = null;
    this.sfx?.wake();
    this.shockwaves.push({ x: this.w / 2, y: this.h / 2, r: 20, maxR: 220, alpha: 0.85, rgb: "0, 229, 255" });
    this._fetchNewsDetail(ns.items[idx]);
  }

  closeExpandedNews() {
    const ns = this.newsState;
    if (ns.expandedIdx < 0) return;
    ns.expandedIdx = -1;
    ns.targetScale = 1.0;
    ns.expandOffsetX = 0;
    ns.expandOffsetY = 0;
    ns.fistStartMs = 0;
    ns.fistProgress = 0;
    this.sfx?.click();
  }

  _hitNewsAirButton(x, y, pad = 22) {
    const ns = this.newsState;
    for (const b of ns.airButtons) {
      if (x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad) {
        return b;
      }
    }
    return null;
  }

  _activateNewsAirButton(b) {
    const ns = this.newsState;
    const item = ns.items[ns.expandedIdx];
    if (!b) return false;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    this.shockwaves.push({ x: cx, y: cy, r: 8, maxR: 85, alpha: 0.95, rgb: "255, 185, 0" });
    if (b.id === "close") {
      this.closeExpandedNews();
      this._showPcToast("HABER KAPATILDI", "255, 185, 0", 850);
      return true;
    }
    if (b.id === "open" && (item?.link || item?.url)) {
      const targetUrl = item.link || item.url;
      this.sfx?.confirm();
      fetch("/api/open-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: targetUrl }),
      }).catch(() => {
        window.open(targetUrl, "_blank", "noopener");
      });
      this._showPcToast("HABER TARAYICIDA AÇILDI", "0, 255, 166", 1100);
      return true;
    }
    if (b.id === "speak" && item) {
      this.sfx?.confirm();
      this.onSpeakNews?.(item);
      this._showPcToast("JARVIS HABERİ OKUYOR", "255, 185, 0", 1200);
      return true;
    }
    return false;
  }

  _handleNewsTapAt(x, y, pad = 18) {
    const ns = this.newsState;
    if (!ns.items.length) return;

    // 1. Check floating holographic action buttons on Expanded Card
    if (ns.expandedIdx >= 0) {
      const btn = this._hitNewsAirButton(x, y, pad);
      if (btn) this._activateNewsAirButton(btn);
      return;
    }

    // 2. Check visible carousel cards (center card expands; side card centers)
    const centerIdx = Math.round(ns.scrollPos);
    for (let i = ns.cardRects.length - 1; i >= 0; i--) {
      const r = ns.cardRects[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        if (r.idx === centerIdx) {
          this.expandNewsCard(r.idx);
        } else {
          ns.targetPos = r.idx;
          this.sfx?.click();
        }
        return;
      }
    }
  }

  // ---- FINANCE, AIR-DRAW & HOLOGRAM MEDIA HELPERS ----
  _clampFinPos(v) {
    const maxIdx = Math.max(0, this.finState.items.length - 1);
    return Math.max(0, Math.min(maxIdx, v));
  }

  async loadFinance(forceRefresh = false) {
    const fs = this.finState;
    fs.loading = true;
    fs.error = "";
    fs.expandedIdx = -1;
    fs.targetScale = 1.0;
    try {
      const resp = await fetch(`/api/finance${forceRefresh ? "?refresh=1" : ""}`);
      const data = await resp.json();
      if (data.ok && Array.isArray(data.items) && data.items.length) {
        fs.items = data.items;
        fs.updated = data.updated || "";
        fs.scrollPos = 0;
        fs.targetPos = 0;
        fs.lastSnapIdx = 0;
        this._showPcToast(`${fs.items.length} CANLI PİYASA VERİSİ HAZIR`, "0, 255, 166", 1100);
      } else {
        fs.error = data.message || "Piyasa verileri alınamadı.";
      }
    } catch (err) {
      fs.error = `Bağlantı hatası: ${err.message || err}`;
    } finally {
      fs.loading = false;
    }
  }

  async loadFinChart(code, rangeKey = "5d") {
    const fs = this.finState;
    fs.activeRange = rangeKey;
    const key = `${code}:${rangeKey}`;
    if (fs.chartCache.has(key)) return fs.chartCache.get(key);
    fs.chartLoading = true;
    try {
      const resp = await fetch(`/api/finance/chart?code=${encodeURIComponent(code)}&range=${encodeURIComponent(rangeKey)}`);
      const data = await resp.json();
      if (data.ok && Array.isArray(data.points) && data.points.length >= 2) {
        fs.chartCache.set(key, data);
        return data;
      }
    } catch {} finally {
      fs.chartLoading = false;
    }
    return null;
  }

  expandFinCard(idx) {
    const fs = this.finState;
    if (idx < 0 || idx >= fs.items.length) return;
    fs.expandedIdx = idx;
    fs.targetPos = idx;
    fs.targetScale = 1.24;
    fs.twoHandZoom = null;
    fs.activeRange = "5d";
    this.sfx?.wake();
    this.shockwaves.push({ x: this.w / 2, y: this.h / 2, r: 18, maxR: 200, alpha: 0.85, rgb: "0, 229, 255" });
    this.loadFinChart(fs.items[idx].code, fs.activeRange);
  }

  closeExpandedFin() {
    const fs = this.finState;
    if (fs.expandedIdx < 0) return;
    fs.expandedIdx = -1;
    fs.targetScale = 1.0;
    fs.twoHandZoom = null;
    this.sfx?.click();
  }

  _hitFinAirButton(x, y, pad = 22) {
    for (const b of this.finState.airButtons) {
      const p = b.pad ?? pad;
      if (x >= b.x - p && x <= b.x + b.w + p && y >= b.y - p && y <= b.y + b.h + p) return b;
    }
    return null;
  }

  _activateFinAirButton(b) {
    const fs = this.finState;
    const item = fs.items[fs.expandedIdx];
    if (!b) return false;
    this.shockwaves.push({ x: b.x + b.w / 2, y: b.y + b.h / 2, r: 8, maxR: 75, alpha: 0.9, rgb: "255, 185, 0" });
    if (b.id.startsWith("range:") && item) {
      const rng = b.id.slice(6);
      this.sfx?.click();
      this.loadFinChart(item.code, rng);
      const lbls = { "1d": "GÜNLÜK (1G)", "5d": "HAFTALIK (1H)", "1mo": "AYLIK (1A)", "6mo": "6 AYLIK (6A)", "1y": "YILLIK (1Y)" };
      this._showPcToast(`${item.name} · ${lbls[rng] || rng}`, "0, 229, 255", 900);
      return true;
    }
    if (b.id === "close") {
      this.closeExpandedFin();
      return true;
    }
    if (b.id === "speak" && item) {
      this.sfx?.confirm();
      const chart = fs.chartCache.get(`${item.code}:${fs.activeRange}`);
      const chg = chart ? chart.change_pct : item.change_pct;
      const dir = chg >= 0 ? "artışta" : "düşüşte";
      const rLbl = chart ? chart.range_label.toLowerCase() : "haftalık";
      this.onSpeakNews?.({
        source: "STARK FİNANS",
        title: `${item.name} şu an ${chart?.price_str || item.price_str}, ${rLbl} bazda yüzde ${Math.abs(chg)} ${dir}`,
        summary: `En yüksek ${chart?.high_str || item.high_str}, en düşük ${chart?.low_str || item.low_str}.`,
      });
      this._showPcToast("JARVIS FİYATI OKUYOR", "255, 185, 0", 1200);
      return true;
    }
    return false;
  }

  _handleFinTapAt(x, y, pad = 18) {
    const fs = this.finState;
    if (!fs.items.length) return;
    if (fs.expandedIdx >= 0) {
      const btn = this._hitFinAirButton(x, y, pad);
      if (btn) this._activateFinAirButton(btn);
      return;
    }
    const centerIdx = Math.round(fs.scrollPos);
    for (let i = fs.cardRects.length - 1; i >= 0; i--) {
      const r = fs.cardRects[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        if (r.idx === centerIdx) this.expandFinCard(r.idx);
        else { fs.targetPos = r.idx; this.sfx?.click(); }
        return;
      }
    }
  }

  _findRectCornerNear(rect, x, y, radius = 98) {
    if (!rect) return -1;
    const corners = [
      [rect.x, rect.y],
      [rect.x + rect.w, rect.y],
      [rect.x, rect.y + rect.h],
      [rect.x + rect.w, rect.y + rect.h],
    ];
    let best = -1;
    let bestD = radius;
    for (let i = 0; i < 4; i++) {
      const d = Math.hypot(x - corners[i][0], y - corners[i][1]);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  // Air Drawing API
  setDrawColor(hex, rgb) {
    this.drawState.colorHex = hex;
    this.drawState.colorRgb = rgb;
  }

  setDrawBrush(width) {
    this.drawState.brushWidth = width;
  }

  undoDrawing() {
    if (this.drawState.strokes.length) {
      this.drawState.strokes.pop();
      this.sfx?.click();
    }
  }

  clearDrawing() {
    this.drawState.strokes = [];
    this.drawState.activeStroke = null;
    this.sfx?.click();
    this._showPcToast("ÇİZİM TEMİZLENDİ", "0, 229, 255", 900);
  }

  async saveDrawingPng() {
    const off = document.createElement("canvas");
    off.width = this.w;
    off.height = this.h;
    const octx = off.getContext("2d");
    // Sleek dark Stark Blueprint grid background
    octx.fillStyle = "#03101e";
    octx.fillRect(0, 0, off.width, off.height);
    octx.strokeStyle = "rgba(0, 229, 255, 0.08)";
    octx.lineWidth = 1;
    for (let gx = 0; gx < off.width; gx += 40) {
      octx.beginPath(); octx.moveTo(gx, 0); octx.lineTo(gx, off.height); octx.stroke();
    }
    for (let gy = 0; gy < off.height; gy += 40) {
      octx.beginPath(); octx.moveTo(0, gy); octx.lineTo(off.width, gy); octx.stroke();
    }
    this._drawBlueprintStrokes(octx);
    octx.font = '700 13px "Orbitron", monospace';
    octx.fillStyle = "rgba(0, 229, 255, 0.72)";
    octx.fillText("J.A.R.V.I.S. // STARK AIR BLUEPRINT", 24, 34);

    const dataUrl = off.toDataURL("image/png");
    try {
      const resp = await fetch("/api/drawing/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data_url: dataUrl }),
      });
      const res = await resp.json();
      if (res.ok) {
        this.sfx?.confirm();
        this._showPcToast(`KAYDEDİLDİ: ${res.filename}`, "0, 255, 166", 1700);
      } else {
        this._showPcToast(res.message || "KAYIT HATASI", "255, 59, 92", 1400);
      }
    } catch {
      this._showPcToast("SUNUCU KAYIT HATASI", "255, 59, 92", 1400);
    }
  }

  // Hologram Media Wheel Helpers
  _mediaWheelCenter() {
    return { x: this.w * 0.5, y: this.h * 0.45, r: Math.min(155, Math.max(108, this.h * 0.20)) };
  }

  async _pollNowPlaying() {
    if (!this.active || this.labMode !== "media") return;
    try {
      const resp = await fetch("/api/media/now");
      const data = await resp.json();
      if (data.ok) {
        this.mediaState.source = data.source || "MEDYA";
        this.mediaState.artist = data.artist || "";
        this.mediaState.title = data.title || "Oynatma Kontrolü Hazır";
        this.mediaState.playing = !!data.playing;
      }
    } catch {}
  }

  _startMediaPolling() {
    this._stopMediaPolling();
    this._pollNowPlaying();
    this.mediaState.pollTimer = setInterval(() => this._pollNowPlaying(), 2500);
  }

  _stopMediaPolling() {
    if (this.mediaState.pollTimer) {
      clearInterval(this.mediaState.pollTimer);
      this.mediaState.pollTimer = null;
    }
  }

  _hitMediaAirButton(x, y, pad = 22) {
    for (const b of this.mediaState.airButtons) {
      if (x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad) return b;
    }
    return null;
  }

  _activateMediaAirButton(b) {
    if (!b) return;
    const ms = this.mediaState;
    ms.pulseEnergy = 1.0;
    this.shockwaves.push({ x: b.x + b.w / 2, y: b.y + b.h / 2, r: 8, maxR: 90, alpha: 0.95, rgb: b.rgb });
    this._sendGesture({ action: b.id });
    this.sfx?.confirm();
    const labels = { prev: "<< ÖNCEKİ PARÇA", play_pause: "OYNAT / DURAKLAT", next: "SONRAKİ PARÇA >>", mute: "SES SUSTURULDU / AÇILDI" };
    this._showPcToast(labels[b.id] || b.label, b.rgb, 1000);
    setTimeout(() => this._pollNowPlaying(), 600);
  }

  _stepMediaWheelTwist(x, y) {
    const ms = this.mediaState;
    const wc = this._mediaWheelCenter();
    const ang = Math.atan2(y - wc.y, x - wc.x);
    if (ms.wheelPrevAngle !== null) {
      let da = ang - ms.wheelPrevAngle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      if (Math.abs(da) < 1.1) {
        ms.wheelAngle += da;
        ms.wheelAccumRad += da;
        const stepRad = 0.30; // ~17 degrees per volume notch
        if (Math.abs(ms.wheelAccumRad) >= stepRad) {
          const isUp = ms.wheelAccumRad > 0;
          ms.wheelAccumRad = 0;
          ms.wheelDisplayLevel = Math.max(0, Math.min(100, ms.wheelDisplayLevel + (isUp ? 4 : -4)));
          ms.pulseEnergy = 0.85;
          this._sendGesture({ action: isUp ? "vol_up" : "vol_down" });
          this.sfx?.playTone(isUp ? 680 : 390, 0.06, "sine", 0.04, 0);
          this._showPcToast(isUp ? "SES ARTIRILDI +" : "SES AZALTILDI -", isUp ? "0, 255, 166" : "255, 185, 0", 650);
        }
      }
    }
    ms.wheelPrevAngle = ang;
  }

  async loadWeather(city = "", forceRefresh = false) {
    const ws = this.wxState;
    if (city) ws.city = city;
    ws.loading = true;
    ws.error = "";
    try {
      const qs = new URLSearchParams({ city: ws.city || "Kayseri" });
      if (forceRefresh) qs.set("refresh", "1");
      const resp = await fetch(`/api/weather/detailed?${qs.toString()}`);
      const data = await resp.json();
      if (data.ok) {
        ws.data = data;
        ws.selectedDayIdx = 0;
        this._showPcToast(`${data.city.toUpperCase()} METEOROLOJİ HAZIR`, "0, 229, 255", 1000);
      } else {
        ws.error = data.message || "Hava verisi alınamadı.";
      }
    } catch (err) {
      ws.error = `Bağlantı hatası: ${err.message || err}`;
    } finally {
      ws.loading = false;
    }
  }

  _hitWxAirButton(x, y, pad = 18) {
    for (const b of this.wxState.airButtons) {
      const p = b.pad ?? pad;
      if (x >= b.x - p && x <= b.x + b.w + p && y >= b.y - p && y <= b.y + b.h + p) return b;
    }
    return null;
  }

  _handleWxTapAt(x, y, pad = 18) {
    const ws = this.wxState;
    if (!ws.data) return;
    const hitBtn = this._hitWxAirButton(x, y, pad);
    if (hitBtn) {
      this.shockwaves.push({ x: hitBtn.x + hitBtn.w / 2, y: hitBtn.y + hitBtn.h / 2, r: 8, maxR: 70, alpha: 0.9, rgb: "255, 185, 0" });
      if (hitBtn.id === "speak") {
        this.sfx?.confirm();
        const c = ws.data.current;
        const sel = (ws.data.daily || [])[ws.selectedDayIdx];
        const dayMsg = sel && ws.selectedDayIdx > 0
          ? `${sel.day} günü ${sel.condition.toLowerCase()}, en düşük ${sel.temp_min}, en yüksek ${sel.temp_max} derece, yağış ihtimali yüzde ${sel.rain_pct}.`
          : `Bugün en düşük ${c.temp_min}, en yüksek ${c.temp_max} derece, nem yüzde ${c.humidity}, rüzgar ${c.wind_kmh} kilometre saat.`;
        this.onSpeakNews?.({
          source: "STARK METEOROLOJİ",
          title: `${ws.data.city} şu an ${c.temp} derece, ${c.condition.toLowerCase()}, hissedilen ${c.feels_like} derece`,
          summary: dayMsg,
        });
        this._showPcToast("JARVIS HAVA RAPORUNU OKUYOR", "255, 185, 0", 1200);
        return;
      }
    }
    for (const r of ws.dayRects) {
      if (x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 4 && y <= r.y + r.h + 4) {
        ws.selectedDayIdx = r.idx;
        this.sfx?.click();
        return;
      }
    }
  }

  // ---- 3D GLOBE & MARK VII ARMOR DATA & CONTROLS ----
  static GLOBE_CITIES = [
    { name: "Kayseri", label: "KAYSERİ", country: "TR", lat: 38.73, lon: 35.48, tz: "Europe/Istanbul", home: true },
    { name: "Istanbul", label: "İSTANBUL", country: "TR", lat: 41.01, lon: 28.98, tz: "Europe/Istanbul" },
    { name: "Ankara", label: "ANKARA", country: "TR", lat: 39.93, lon: 32.86, tz: "Europe/Istanbul" },
    { name: "London", label: "LONDRA", country: "UK", lat: 51.51, lon: -0.13, tz: "Europe/London" },
    { name: "Paris", label: "PARİS", country: "FR", lat: 48.86, lon: 2.35, tz: "Europe/Paris" },
    { name: "Berlin", label: "BERLİN", country: "DE", lat: 52.52, lon: 13.41, tz: "Europe/Berlin" },
    { name: "New York", label: "NEW YORK", country: "US", lat: 40.71, lon: -74.01, tz: "America/New_York" },
    { name: "Los Angeles", label: "LOS ANGELES", country: "US", lat: 34.05, lon: -118.24, tz: "America/Los_Angeles" },
    { name: "Tokyo", label: "TOKYO", country: "JP", lat: 35.68, lon: 139.65, tz: "Asia/Tokyo" },
    { name: "Dubai", label: "DUBAİ", country: "AE", lat: 25.20, lon: 55.27, tz: "Asia/Dubai" },
    { name: "Moscow", label: "MOSKOVA", country: "RU", lat: 55.75, lon: 37.62, tz: "Europe/Moscow" },
    { name: "Sydney", label: "SİDNEY", country: "AU", lat: -33.87, lon: 151.21, tz: "Australia/Sydney" },
  ];

  // Lightweight stylized real-world continent coastlines ([lat, lon] degree loops)
  static WORLD_CONTINENTS = [
    // Europe & Anatolia/Turkey
    [[36,-9],[43,-9],[48,-4],[51,2],[55,8],[60,5],[68,15],[70,28],[65,40],[56,42],[47,39],[42,41],[37,36],[36,27],[41,28],[40,22],[38,15],[44,12],[43,5],[36,-5],[36,-9]],
    // UK
    [[50,-5],[54,-3],[58,-4],[57,-2],[53,1],[51,1],[50,-5]],
    // Africa
    [[36,-6],[37,10],[32,20],[31,32],[22,37],[12,44],[11,51],[2,45],[-10,40],[-25,33],[-34,20],[-30,17],[-18,12],[-5,12],[4,9],[5,-4],[10,-15],[20,-17],[32,-10],[36,-6]],
    // Asia
    [[42,41],[55,45],[66,60],[72,95],[70,140],[62,165],[52,141],[42,131],[35,129],[31,122],[22,114],[14,109],[8,105],[2,103],[14,98],[22,90],[15,80],[8,77],[22,69],[25,60],[30,48],[26,51],[13,44],[29,35],[37,36],[42,41]],
    // Japan
    [[31,131],[35,137],[40,141],[44,144],[42,140],[35,134],[31,131]],
    // North America
    [[15,-92],[20,-105],[32,-117],[40,-124],[50,-128],[60,-145],[70,-160],[71,-135],[68,-95],[62,-78],[52,-56],[45,-62],[40,-74],[30,-81],[25,-81],[29,-90],[22,-97],[18,-88],[15,-92]],
    // Greenland
    [[60,-44],[68,-53],[78,-68],[82,-35],[74,-20],[65,-38],[60,-44]],
    // South America
    [[11,-75],[10,-62],[2,-50],[-6,-35],[-15,-39],[-23,-43],[-35,-56],[-45,-66],[-55,-68],[-50,-74],[-38,-73],[-20,-70],[-5,-81],[5,-77],[11,-75]],
    // Australia
    [[-12,131],[-12,142],[-22,150],[-34,151],[-38,145],[-34,136],[-33,124],[-34,115],[-22,114],[-15,124],[-12,131]],
  ];

  // Sculpted 3D Mark VII Iron Man Helmet + Chestplate & Arc Reactor Parts (each with 3D explode vector!)
  static ARMOR_PARTS = [
    {
      name: "FACEPLATE",
      rgb: "255, 185, 0",
      explode: [0, -0.05, 0.72],
      verts: [
        [-0.36, -0.82, 0.42], [0.36, -0.82, 0.42],   // 0,1 top brow
        [-0.44, -0.44, 0.48], [0.44, -0.44, 0.48],   // 2,3 upper cheek
        [-0.34, -0.02, 0.46], [0.34, -0.02, 0.46],   // 4,5 lower cheek
        [-0.22, 0.14, 0.44], [0.22, 0.14, 0.44],     // 6,7 chin corners
        [0.0, -0.52, 0.56], [0.0, -0.18, 0.54],      // 8,9 nose bridge
        [-0.28, -0.48, 0.52], [-0.08, -0.44, 0.54],  // 10,11 left eye top
        [-0.26, -0.39, 0.52], [-0.09, -0.38, 0.54],  // 12,13 left eye bot
        [0.28, -0.48, 0.52], [0.08, -0.44, 0.54],    // 14,15 right eye top
        [0.26, -0.39, 0.52], [0.09, -0.38, 0.54],    // 16,17 right eye bot
        [-0.18, 0.01, 0.50], [0.18, 0.01, 0.50],     // 18,19 mouth slit
      ],
      edges: [
        [0,1],[0,2],[1,3],[2,4],[3,5],[4,6],[5,7],[6,7],
        [0,8],[1,8],[8,9],[2,8],[3,8],[4,9],[5,9],[6,18],[7,19],[18,19],
      ],
      glowPolys: [[10,11,13,12], [14,15,17,16]],
    },
    {
      name: "HELMET_SHELL",
      rgb: "0, 229, 255",
      explode: [0, -0.32, -0.38],
      verts: [
        [-0.36, -0.82, 0.42], [0.36, -0.82, 0.42],   // 0,1 front brow
        [-0.52, -0.55, 0.08], [0.52, -0.55, 0.08],   // 2,3 temples
        [-0.34, -0.96, -0.05], [0.34, -0.96, -0.05], // 4,5 crown
        [-0.46, -0.52, -0.46], [0.46, -0.52, -0.46], // 6,7 rear skull
        [-0.48, -0.08, 0.05], [0.48, -0.08, 0.05],   // 8,9 ear pods
        [-0.34, 0.10, -0.36], [0.34, 0.10, -0.36],   // 10,11 nape
      ],
      edges: [
        [0,4],[1,5],[4,5],[0,2],[1,3],[2,4],[3,5],
        [4,6],[5,7],[6,7],[2,6],[3,7],[2,8],[3,9],
        [6,10],[7,11],[10,11],[8,10],[9,11],
      ],
    },
    {
      name: "CHESTPLATE",
      rgb: "0, 229, 255",
      explode: [0, 0.25, 0.22],
      verts: [
        [-0.32, 0.24, 0.26], [0.32, 0.24, 0.26],     // 0,1 collar front
        [-0.30, 0.22, -0.26], [0.30, 0.22, -0.26],   // 2,3 collar back
        [-0.92, 0.36, 0.18], [0.92, 0.36, 0.18],     // 4,5 upper pecs outer
        [-0.74, 0.88, 0.30], [0.74, 0.88, 0.30],     // 6,7 lower chest
        [-0.56, 1.18, 0.24], [0.56, 1.18, 0.24],     // 8,9 waist
        [-0.86, 0.40, -0.34], [0.86, 0.40, -0.34],   // 10,11 back shoulders
        [-0.58, 1.12, -0.26], [0.58, 1.12, -0.26],   // 12,13 back waist
        [0.0, 0.34, 0.34], [0.0, 0.92, 0.36],        // 14,15 sternum ridge
      ],
      edges: [
        [0,1],[0,2],[1,3],[2,3],[0,4],[1,5],[4,6],[5,7],[6,8],[7,9],[8,9],
        [2,10],[3,11],[10,12],[11,13],[12,13],[4,10],[5,11],[6,12],[7,13],
        [0,14],[1,14],[4,14],[5,14],[6,15],[7,15],[8,15],[9,15],
      ],
    },
    {
      name: "LEFT_PAULDRON",
      rgb: "255, 185, 0",
      explode: [-0.62, 0.10, 0.08],
      verts: [
        [-0.92, 0.34, 0.20], [-1.26, 0.46, 0.14],
        [-1.34, 0.82, 0.05], [-0.94, 0.78, 0.24],
        [-0.90, 0.38, -0.32], [-1.24, 0.50, -0.24],
        [-1.28, 0.82, -0.22], [-0.92, 0.78, -0.28],
      ],
      edges: [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]],
    },
    {
      name: "RIGHT_PAULDRON",
      rgb: "255, 185, 0",
      explode: [0.62, 0.10, 0.08],
      verts: [
        [0.92, 0.34, 0.20], [1.26, 0.46, 0.14],
        [1.34, 0.82, 0.05], [0.94, 0.78, 0.24],
        [0.90, 0.38, -0.32], [1.24, 0.50, -0.24],
        [1.28, 0.82, -0.22], [0.92, 0.78, -0.28],
      ],
      edges: [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]],
    },
    {
      name: "ARC_CORE",
      rgb: "0, 255, 213",
      explode: [0, 0.12, 0.88],
      verts: [
        [0.0, 0.46, 0.39], [0.16, 0.56, 0.39], [0.16, 0.72, 0.39],
        [0.0, 0.82, 0.39], [-0.16, 0.72, 0.39], [-0.16, 0.56, 0.39],
        [0.0, 0.53, 0.45], [0.09, 0.64, 0.45], [0.0, 0.75, 0.45], [-0.09, 0.64, 0.45],
      ],
      edges: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,0],[6,7],[7,8],[8,9],[9,6],[0,6],[2,7],[3,8],[5,9]],
      glowPolys: [[6,7,8,9]],
    },
  ];

  set3dSubMode(sub) {
    const m3 = this.model3dState;
    m3.subMode = sub === "armor" ? "armor" : "globe";
    m3.targetScale = 1.0;
    m3.targetExplode = 0.0;
    m3.rotY = m3.subMode === "globe" ? -2.19 : 0.28;
    m3.rotX = m3.subMode === "globe" ? 0.44 : 0.06;
    m3.velY = m3.subMode === "globe" ? 0.0032 : 0.005;
    m3.velX = 0;
    this.stark3d?.setSubMode(m3.subMode);
    this.sfx?.wake();
    this._showPcToast(m3.subMode === "armor" ? "IRON MAN 3 // MARK XLII ZIRH" : "NASA 3D STARK DÜNYA", "0, 229, 255", 1000);
  }

  async callMark42() {
    if (this.labMode !== "model3d") this.setMode("model3d");
    const m3 = this.model3dState;
    if (m3.subMode !== "armor") {
      document.getElementById("btnHolo3dArmor")?.classList.add("active");
      document.getElementById("btnHolo3dGlobe")?.classList.remove("active");
      this.set3dSubMode("armor");
    }
    m3.targetExplode = 0;
    m3.explode = 0;
    m3.rotY = 0;
    m3.rotX = 0.06;
    if (this.stark3d) {
      if (!this.stark3d.ready) {
        await this.stark3d.init(StarkHologramLab.GLOBE_CITIES);
      }
      this.stark3d.setSubMode("armor");
      this.stark3d.triggerSuitUp();
    }
    this.sfx?.wake();
    this._showPcToast("MARK XLII ÇAĞRILIYOR // PREHENSILE", "231, 198, 130", 1600);
  }

  async loadCustomGlbFile(file) {
    if (!file) return;
    if (!/\.glb$/i.test(file.name || "")) {
      this._showPcToast("LÜTFEN .GLB FORMATINDA 3D MODEL SEÇİN", "255, 59, 92", 1800);
      return;
    }
    if (this.labMode !== "model3d") this.setMode("model3d");
    document.getElementById("btnHolo3dArmor")?.classList.add("active");
    document.getElementById("btnHolo3dGlobe")?.classList.remove("active");
    this.set3dSubMode("armor");
    this._showPcToast(`3D MODEL YÜKLENİYOR: ${file.name.toUpperCase()}`, "0, 229, 255", 1600);

    try {
      const buf = await file.arrayBuffer();
      if (this.stark3d) {
        if (!this.stark3d.ready) {
          await this.stark3d.init(StarkHologramLab.GLOBE_CITIES);
        }
        await this.stark3d.loadGLBFromBuffer(buf.slice(0), file.name);
      }
      this.sfx?.confirm();
      this._showPcToast(`GLB AKTİF: ${file.name.toUpperCase()}`, "0, 255, 166", 1800);

      // Persist permanently to static/models/mark42.glb in background
      fetch(`/api/model3d/upload?name=${encodeURIComponent(file.name)}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: buf,
      }).catch(() => {});
    } catch (err) {
      console.error("Custom GLB load error:", err);
      this._showPcToast("GLB MODELİ OKUNAMADI — GEÇERSİZ DOSYA", "255, 59, 92", 2000);
    }
  }

  async revertMark42BuiltIn() {
    if (!this.stark3d) return;
    const next = await this.stark3d.toggleModelSource();
    this.sfx?.confirm();
    this._showPcToast(
      next === "glb" ? "SİNEMA 3D ZIRHINA GEÇİLDİ" : "DAHİLİ MARK XLII MODELİNE GEÇİLDİ",
      "0, 229, 255",
      1400
    );
  }

  toggleArmorExplode() {
    const m3 = this.model3dState;
    m3.targetExplode = m3.targetExplode > 0.4 ? 0.0 : 1.0;
    this.sfx?.confirm();
    this._showPcToast(m3.targetExplode > 0.4 ? "ZIRH PARÇALARINA AYRILDI" : "ZIRH KİLİTLENDİ", "255, 185, 0", 1000);
  }

  _hit3dAirButton(x, y, pad = 20) {
    for (const b of this.model3dState.airButtons) {
      if (x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad) return b;
    }
    return null;
  }

  _handle3dTapAt(x, y, pad = 20) {
    const m3 = this.model3dState;
    const hitBtn = this._hit3dAirButton(x, y, pad);
    if (hitBtn) {
      const city = StarkHologramLab.GLOBE_CITIES[m3.selectedCityIdx];
      this.shockwaves.push({ x: hitBtn.x + hitBtn.w / 2, y: hitBtn.y + hitBtn.h / 2, r: 8, maxR: 75, alpha: 0.9, rgb: "255, 185, 0" });
      if (hitBtn.id === "wx" && city) {
        this.sfx?.confirm();
        this.wxState.city = city.name;
        this.setMode("weather");
        this.loadWeather(city.name, false);
        return;
      }
      if (hitBtn.id === "speak" && city) {
        this.sfx?.confirm();
        const tStr = this._formatCityLocalTime(city.tz);
        const distKm = this._haversineKm(38.73, 35.48, city.lat, city.lon);
        const distTxt = city.home ? "Ana merkez konumunuz." : `Kayseri'den yaklaşık ${distKm.toLocaleString("tr-TR")} kilometre uzaklıkta.`;
        this.onSpeakNews?.({
          source: "STARK 3D HARİTA",
          title: `${city.label} yerel saati şu an ${tStr}`,
          summary: distTxt,
        });
        this._showPcToast(`${city.label} RAPORU OKUNUYOR`, "255, 185, 0", 1100);
        return;
      }
      if (hitBtn.id === "explode") {
        this.toggleArmorExplode();
        return;
      }
      if (hitBtn.id === "suitup") {
        this.callMark42();
        return;
      }
    }

    if (m3.subMode === "globe") {
      let bestIdx = -1;
      let bestD = 38;
      for (const p of m3.pinRects) {
        const d = Math.hypot(x - p.x, y - p.y);
        if (d < bestD) { bestD = d; bestIdx = p.idx; }
      }
      if (bestIdx >= 0) {
        m3.selectedCityIdx = bestIdx;
        this.sfx?.click();
        const c = StarkHologramLab.GLOBE_CITIES[bestIdx];
        this._showPcToast(`HEDEF KİLİTLENDİ: ${c.label}`, "255, 185, 0", 900);
      }
    }
  }

  _formatCityLocalTime(tz) {
    try {
      return new Intl.DateTimeFormat("tr-TR", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date());
    } catch {
      return "--:--";
    }
  }

  _haversineKm(lat1, lon1, lat2, lon2) {
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  setMode(mode) {
    const allowed = new Set(["orbs", "pc_control", "news", "finance", "draw", "media", "weather", "model3d"]);
    const next = allowed.has(mode) ? mode : "orbs";
    this.labMode = next;
    this.grabs.clear();
    this.twoHandTarget = null;
    this.prevOpenState.clear();
    this._resetPcTracking();
    this.newsState.dragActive = false;
    this.newsState.twoHandZoom = null;
    this.finState.dragActive = false;
    this.finState.twoHandZoom = null;
    this.wxState.twoHandZoom = null;
    this.model3dState.dragActive = false;
    this.model3dState.twoHandStart = null;
    this.drawState.activeStroke = null;
    this.mediaState.wheelGrabActive = false;
    this.mediaState.wheelPrevAngle = null;

    if (next === "media") this._startMediaPolling();
    else this._stopMediaPolling();

    if (next === "news" && !this.newsState.items.length && !this.newsState.loading) {
      this.loadNews(this.newsState.topic, false);
    }
    if (next === "finance" && !this.finState.items.length && !this.finState.loading) {
      this.loadFinance(false);
    }
    if (next === "weather" && !this.wxState.data && !this.wxState.loading) {
      this.loadWeather(this.wxState.city, false);
    }
    if (this.webglCanvas) {
      this.webglCanvas.classList.toggle("hidden", next !== "model3d");
      if (next === "model3d" && this.stark3d) {
        this.stark3d.resize(this.w, this.h);
        this.stark3d.init(StarkHologramLab.GLOBE_CITIES);
      } else {
        this.stark3d?.clear();
      }
    }

    if (this.active && this.handLandmarker) {
      const statusMap = {
        pc_control: "HAVADA PC KONTROLÜ AKTİF — İŞARET: FARE • ÇİMDİK: TIK • V-İŞARETİ: KAYDIR • BAŞPARMAK: SES • SAVURMA: PARÇA • YUMRUK: OYNAT",
        news: "CANLI TÜRKİYE HABER DUVARI — ÇİMDİK TUT & SÜRÜKLE: KAYDIR • ÇİMDİK DOKUN: AÇ • KÖŞELERDEN ÇİMDİK: BÜYÜT",
        finance: "CANLI FİNANS & DÖVİZ DUVARI — ÇİMDİK SÜRÜKLE: KARTLAR ARASI GEZ • ÇİMDİK DOKUN: GRAFİK AÇ • KÖŞELERDEN ÇİMDİK: BÜYÜT",
        draw: "STARK AIR BLUEPRINT — ÇİMDİK YAPIP HAVADA ÇİZİN • PARMAKLARI AÇINCA KALEM KALKAR • PNG KAYDET İLE SAKLAYIN",
        media: "HOLOGRAM MEDYA & SES ÇARKI — HALKAYI ÇİMDİKLEYİP ÇEVİRİN: SES +/- • ALTTAKİ BUTONLARA ÇİMDİKLEYİN: PARÇA / OYNAT",
        weather: "STARK METEOROLOJİ — 24 SAATLİK GRAFİK ÜSTÜNDE PARMAĞINIZI GEZDİRİN • 7 GÜNLÜK KARTLARA ÇİMDİKLEYİN • KÖŞELERDEN BÜYÜTÜN",
        model3d: "STARK 3D MODEL — TEK EL ÇİMDİK: 360° DÖNDÜR • İKİ EL ÇİMDİK AÇ: BÜYÜT & ZIRHI PARÇALA • ŞEHİR PİNİNE DOKUN: CANLI SAAT",
        orbs: "ÇİFT EL TAKİBİ AKTİF — ELLERİNİZİ GÖSTERİN (ÇİMDİK: TUT • YAKLAŞTIR: FÜZYON • ÇEK: AYIR)",
      };
      this.statusEl.textContent = statusMap[next] || statusMap.orbs;
    }
    this.onModeChange?.(next);
  }

  _resetPcTracking() {
    this.pcState.wasPinching = false;
    this.pcState.lastScrollY = null;
    this.pcState.palmHistory = [];
    this.pcState.fistStartMs = 0;
    this.pcState.fistFired = false;
    this.pcState.fistProgress = 0;
    this.pcState.activeGesture = "BEKLEMEDE";
  }

  _showPcToast(text, rgb = "0, 229, 255", durationMs = 1150) {
    this.pcState.toastText = text;
    this.pcState.toastRgb = rgb;
    this.pcState.toastUntilMs = performance.now() + durationMs;
  }

  _sendGesture(payload) {
    if (payload.action === "move") {
      if (this._moveInFlight) return;
      this._moveInFlight = true;
      fetch("/api/gesture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
        .catch(() => {})
        .finally(() => {
          this._moveInFlight = false;
        });
      return;
    }
    fetch("/api/gesture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }

  async open(mode = "orbs") {
    const allowed = new Set(["orbs", "pc_control", "news", "finance", "draw", "media", "weather", "model3d"]);
    const targetMode = allowed.has(mode) ? mode : "orbs";
    if (this.active) {
      this.setMode(targetMode);
      return;
    }
    this.active = true;
    this.setMode(targetMode);
    this.onOpen?.();
    this.overlay.classList.remove("hidden");
    this._resize();
    this.resetOrbs();
    this.sfx?.boot();

    this.statusEl.textContent = "KAMERA & EL TAKİP SENSÖRLERİ BAŞLATILIYOR...";
    this._startLoop();

    try {
      // 640x360 cuts pixel processing by 4x with identical MediaPipe hand accuracy;
      // falls back to generic `{ video: true }` for desktop USB webcams that reject constraints.
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 360 },
            frameRate: { ideal: 30 },
            facingMode: "user",
          },
          audio: false,
        });
      } catch (camErr) {
        if (camErr && (camErr.name === "OverconstrainedError" || camErr.name === "NotFoundError")) {
          this.stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw camErr;
        }
      }
      this.video.srcObject = this.stream;
      await this.video.play();

      this.statusEl.textContent = "STARK EL TAKİP YAPAY ZEKASI YÜKLENİYOR...";
      await this._initHandLandmarker(false);
      this.setMode(this.labMode);
    } catch (err) {
      console.error("HologramLab error:", err);
      this.statusEl.textContent = `EL TAKİBİ HATASI: ${err.message || err} (FARE İLE KONTROL AKTİF)`;
    }
  }

  close() {
    if (!this.active) return;
    this.active = false;
    this._stopMediaPolling();
    this._clearHudAirHover();
    this.webglCanvas?.classList.add("hidden");
    this.stark3d?.clear();
    this.overlay.classList.add("hidden");
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.grabs.clear();
    this.twoHandTarget = null;
    this.trackedHands = [];
    this.lastVideoTime = -1;

    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
    this.onClose?.();
  }

  async _initHandLandmarker(forceCpu = false) {
    if (this.handLandmarker && !forceCpu) return;
    if (forceCpu && this.handLandmarker) {
      try {
        this.handLandmarker.close?.();
      } catch {}
      this.handLandmarker = null;
    }
    const visionMod = await import("/vendor/mediapipe/vision_bundle.mjs");
    const { FilesetResolver, HandLandmarker } = visionMod;
    const vision = await FilesetResolver.forVisionTasks("/vendor/mediapipe");

    const baseOpts = {
      modelAssetPath: "/vendor/mediapipe/hand_landmarker.task",
    };

    const createWith = async (delegate) =>
      HandLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOpts, delegate },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.35,
        minHandPresenceConfidence: 0.35,
        minTrackingConfidence: 0.35,
      });

    if (!forceCpu) {
      try {
        this.handLandmarker = await createWith("GPU");
        this._delegateMode = "GPU";
        this._detectFailCount = 0;
        return;
      } catch {
        // Automatic CPU fallback if GPU WebGL delegate fails at init
      }
    }
    this.handLandmarker = await createWith("CPU");
    this._delegateMode = "CPU";
    this._detectFailCount = 0;
  }

  _onHandResults(lmsList) {
    const processed = [];
    const vw = this.video.videoWidth || 1280;
    const vh = this.video.videoHeight || 720;
    const scale = Math.max(this.w / vw, this.h / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    const ox = (this.w - dw) / 2;
    const oy = (this.h - dh) / 2;

    for (let i = 0; i < lmsList.length; i++) {
      const lm = lmsList[i];
      // Exact pixel-locked mirror mapping matching the cover-fit webcam canvas
      const pts = lm.map((p) => ({
        x: ox + (1 - p.x) * dw,
        y: oy + p.y * dh,
        z: p.z,
      }));

      const thumb = pts[4];
      const index = pts[8];
      const wrist = pts[0];
      const middleMcp = pts[9];

      const palmX = (wrist.x + middleMcp.x + pts[5].x + pts[17].x) / 4;
      const palmY = (wrist.y + middleMcp.y + pts[5].y + pts[17].y) / 4;
      const handSize = Math.hypot(middleMcp.x - wrist.x, middleMcp.y - wrist.y) || 80;

      const pinchDistPx = Math.hypot(thumb.x - index.x, thumb.y - index.y);
      const wasPinching = this.trackedHands[i]?.isPinching || false;
      // Tight, deliberate pinch: fingertips must genuinely meet (prevents accidental triggers!)
      const pinchThresh = wasPinching ? Math.max(34, handSize * 0.36) : Math.max(24, handSize * 0.27);
      const isPinching = pinchDistPx < pinchThresh;
      const pinchX = (thumb.x + index.x) / 2;
      const pinchY = (thumb.y + index.y) / 2;

      // Per-finger extension geometry (scale-invariant relative to wrist & handSize)
      const isFingerOpen = (tipId, pipId, mcpId) => {
        const dTip = Math.hypot(pts[tipId].x - wrist.x, pts[tipId].y - wrist.y);
        const dPip = Math.hypot(pts[pipId].x - wrist.x, pts[pipId].y - wrist.y);
        const dMcp = Math.hypot(pts[mcpId].x - wrist.x, pts[mcpId].y - wrist.y);
        return dTip > dPip * 1.12 && dTip > dMcp * 1.24;
      };
      const indexOpen = isFingerOpen(8, 6, 5);
      const middleOpen = isFingerOpen(12, 10, 9);
      const ringOpen = isFingerOpen(16, 14, 13);
      const pinkyOpen = isFingerOpen(20, 18, 17);
      const openCount = (indexOpen ? 1 : 0) + (middleOpen ? 1 : 0) + (ringOpen ? 1 : 0) + (pinkyOpen ? 1 : 0);

      // Thumb extension & vertical orientation (for Volume Up / Volume Down)
      const dThumbPinky = Math.hypot(thumb.x - pts[17].x, thumb.y - pts[17].y);
      const dThumbIndexMcp = Math.hypot(thumb.x - pts[5].x, thumb.y - pts[5].y);
      const thumbOut = dThumbPinky > handSize * 0.92 && dThumbIndexMcp > handSize * 0.48;
      const thumbUp = thumbOut && (pts[2].y - thumb.y) > handSize * 0.36;
      const thumbDown = thumbOut && (thumb.y - pts[2].y) > handSize * 0.36;

      const isOpenPalm = openCount >= 4 && !isPinching;
      const isFist = openCount === 0 && !isPinching;
      const isStrictFist = isFist && !thumbUp && !thumbDown;

      // Normalized mirrored index fingertip coordinates [0..1] for Air Mouse comfort box
      const normIndexX = 1 - lm[8].x;
      const normIndexY = lm[8].y;

      // Detect Fist -> Open Palm Repulsor Shockwave (Orbs lab mode only!)
      if (this.labMode === "orbs") {
        const prevState = this.prevOpenState.get(i);
        if (prevState === "fist" && isOpenPalm) {
          this._triggerRepulsorBlast(palmX, palmY);
        }
        if (isFist) this.prevOpenState.set(i, "fist");
        else if (isOpenPalm) this.prevOpenState.set(i, "open");
      }

      processed.push({
        id: i,
        pts,
        palmX,
        palmY,
        pinchX,
        pinchY,
        isPinching,
        isOpenPalm,
        isFist,
        isStrictFist,
        indexOpen,
        middleOpen,
        ringOpen,
        pinkyOpen,
        thumbUp,
        thumbDown,
        normIndexX,
        normIndexY,
        handSize,
      });
    }

    // Smoothly interpolate landmarks against previous frame for buttery 60 FPS motion
    for (let i = 0; i < processed.length; i++) {
      const prev = this.trackedHands[i];
      if (prev && prev.pts && prev.pts.length === processed[i].pts.length) {
        const cur = processed[i];
        const alpha = 0.58;
        for (let k = 0; k < cur.pts.length; k++) {
          cur.pts[k].x = prev.pts[k].x + (cur.pts[k].x - prev.pts[k].x) * alpha;
          cur.pts[k].y = prev.pts[k].y + (cur.pts[k].y - prev.pts[k].y) * alpha;
        }
        cur.palmX = prev.palmX + (cur.palmX - prev.palmX) * alpha;
        cur.palmY = prev.palmY + (cur.palmY - prev.palmY) * alpha;
        cur.pinchX = prev.pinchX + (cur.pinchX - prev.pinchX) * alpha;
        cur.pinchY = prev.pinchY + (cur.pinchY - prev.pinchY) * alpha;
      }
    }

    this.trackedHands = processed;
    // Universal Air-Pinch for top/bottom HTML HUD tabs & toolbar buttons (works in EVERY tab!)
    if (this._handleHudAirButtons()) {
      return;
    }
    if (this.labMode === "pc_control") {
      this._handlePcControlGestures();
    } else if (this.labMode === "news") {
      this._handleNewsGestures();
    } else if (this.labMode === "finance") {
      this._handleFinanceGestures();
    } else if (this.labMode === "draw") {
      this._handleDrawGestures();
    } else if (this.labMode === "media") {
      this._handleMediaGestures();
    } else if (this.labMode === "weather") {
      this._handleWeatherGestures();
    } else if (this.labMode === "model3d") {
      this._handle3dModelGestures();
    } else {
      this._updateHandInteractions();
    }
  }

  _handle3dModelGestures() {
    const now = performance.now();
    const m3 = this.model3dState;
    m3.hoveredBtnId = null;

    if (!this.trackedHands.length) {
      m3.dragActive = false;
      m3.twoHandStart = null;
      return;
    }

    for (const hand of this.trackedHands) {
      const hov = this._hit3dAirButton(hand.pinchX, hand.pinchY, 22) || this._hit3dAirButton(hand.pts[8].x, hand.pts[8].y, 22);
      if (hov) { m3.hoveredBtnId = hov.id; break; }
    }

    // 1. TWO-HAND PINCH SPREAD / CLOSE -> Zoom 3D Earth OR Explode/Assemble Mark VII Armor!
    if (this.trackedHands.length === 2 && this.trackedHands[0].isPinching && this.trackedHands[1].isPinching) {
      const h0 = this.trackedHands[0];
      const h1 = this.trackedHands[1];
      const dist = Math.max(50, Math.hypot(h1.pinchX - h0.pinchX, h1.pinchY - h0.pinchY));
      m3.dragActive = false;
      if (!m3.twoHandStart) {
        m3.twoHandStart = { dist, scale: m3.targetScale, explode: m3.targetExplode };
        this.sfx?.click();
      }
      const ratio = dist / m3.twoHandStart.dist;
      m3.targetScale = Math.max(0.65, Math.min(1.85, m3.twoHandStart.scale * ratio));
      if (m3.subMode === "armor") {
        // Pulling hands apart separates Mark VII armor plates outward in 3D!
        m3.targetExplode = Math.max(0, Math.min(1, m3.twoHandStart.explode + (ratio - 1.0) * 1.15));
      }
      return;
    }
    m3.twoHandStart = null;

    // 2. SINGLE-HAND TIGHT PINCH -> 360° 3D Spin OR Tap City Pin / Action Button
    const pHand = this.trackedHands.find((hand) => hand.isPinching);
    if (pHand) {
      if (!m3.dragActive) {
        if (now - m3.lastTapMs > 520) {
          const hitBtn = this._hit3dAirButton(pHand.pinchX, pHand.pinchY, 24) || this._hit3dAirButton(pHand.pts[8].x, pHand.pts[8].y, 24);
          if (hitBtn) {
            m3.lastTapMs = now;
            this._handle3dTapAt(pHand.pinchX, pHand.pinchY, 24);
            return;
          }
        }
        m3.dragActive = true;
        m3.dragStartX = pHand.pinchX;
        m3.dragStartY = pHand.pinchY;
        m3.dragLastX = pHand.pinchX;
        m3.dragLastY = pHand.pinchY;
        m3.dragMovedPx = 0;
        m3.dragStartMs = now;
        m3.velY = 0;
        m3.velX = 0;
      } else {
        const dx = pHand.pinchX - m3.dragLastX;
        const dy = pHand.pinchY - m3.dragLastY;
        m3.dragLastX = pHand.pinchX;
        m3.dragLastY = pHand.pinchY;
        if (Math.abs(dx) < 95 && Math.abs(dy) < 95) {
          m3.dragMovedPx += Math.hypot(dx, dy);
          if (m3.dragMovedPx >= 10) {
            m3.rotY += dx * 0.0085;
            m3.rotX = Math.max(-1.25, Math.min(1.25, m3.rotX + dy * 0.0075));
            m3.velY = dx * 0.0032;
            m3.velX = dy * 0.0022;
          }
        }
      }
      return;
    }

    if (m3.dragActive) {
      const wasTap = m3.dragMovedPx < 36 && now - m3.dragStartMs < 700;
      const tx = m3.dragStartX;
      const ty = m3.dragStartY;
      m3.dragActive = false;
      if (wasTap && now - m3.lastTapMs > 420) {
        m3.lastTapMs = now;
        this._handle3dTapAt(tx, ty, 22);
      }
    }
  }

  _handleWeatherGestures() {
    const now = performance.now();
    const ws = this.wxState;
    ws.hoveredBtnId = null;
    ws.grabbedCorners = [];
    if (!this.trackedHands.length || !ws.data) {
      ws.twoHandZoom = null;
      return;
    }

    for (const hand of this.trackedHands) {
      const cIdx = this._findRectCornerNear(ws.panelRect, hand.pinchX, hand.pinchY, 95);
      if (cIdx >= 0 && !ws.grabbedCorners.includes(cIdx)) ws.grabbedCorners.push(cIdx);
      const hov = this._hitWxAirButton(hand.pinchX, hand.pinchY, 20) || this._hitWxAirButton(hand.pts[8].x, hand.pts[8].y, 20);
      if (hov) ws.hoveredBtnId = hov.id;
    }

    // Two-hand corner-grab resize
    if (this.trackedHands.length === 2 && this.trackedHands[0].isPinching && this.trackedHands[1].isPinching) {
      const h0 = this.trackedHands[0];
      const h1 = this.trackedHands[1];
      const c0 = this._findRectCornerNear(ws.panelRect, h0.pinchX, h0.pinchY, 105);
      const c1 = this._findRectCornerNear(ws.panelRect, h1.pinchX, h1.pinchY, 105);
      if (ws.twoHandZoom || (c0 >= 0 && c1 >= 0 && c0 !== c1)) {
        const dist = Math.max(60, Math.hypot(h1.pinchX - h0.pinchX, h1.pinchY - h0.pinchY));
        if (!ws.twoHandZoom) {
          ws.twoHandZoom = { startDist: dist, startScale: ws.targetScale };
          this.sfx?.click();
        }
        ws.targetScale = Math.max(0.84, Math.min(1.26, ws.twoHandZoom.startScale * (dist / ws.twoHandZoom.startDist)));
        return;
      }
    }
    ws.twoHandZoom = null;

    // Single-hand pinch -> select 7-day forecast card OR click SESLİ OKU
    const pHand = this.trackedHands.find((hand) => hand.isPinching);
    if (pHand && now - ws.lastTapMs > 480) {
      ws.lastTapMs = now;
      this._handleWxTapAt(pHand.pinchX, pHand.pinchY, 22);
    }
  }

  _clearHudAirHover() {
    if (this._airHudHoveredBtn) {
      this._airHudHoveredBtn.classList.remove("air-hover");
      this._airHudHoveredBtn = null;
    }
    if (this._airCursorEl) {
      this._airCursorEl.classList.add("hidden");
      this._airCursorEl.classList.remove("pinching");
    }
  }

  _handleHudAirButtons() {
    if (!this.trackedHands.length) {
      this._clearHudAirHover();
      this._airHudWasPinching = false;
      return false;
    }

    // Prefer an actively pinching hand, otherwise primary hand
    const h = this.trackedHands.find((hand) => hand.isPinching) || this.trackedHands[0];
    const px = h.isPinching ? h.pinchX : h.pts[8].x;
    const py = h.isPinching ? h.pinchY : h.pts[8].y;

    const inTopOrBottomHud = py <= 96 || py >= this.h - 155;
    if (!inTopOrBottomHud) {
      this._clearHudAirHover();
      this._airHudWasPinching = h.isPinching;
      return false;
    }

    // Show floating laser cursor cleanly ABOVE the HUD toolbar buttons
    if (this._airCursorEl) {
      this._airCursorEl.classList.remove("hidden");
      this._airCursorEl.classList.toggle("pinching", h.isPinching);
      this._airCursorEl.style.transform = `translate3d(${Math.round(px)}px, ${Math.round(py)}px, 0)`;
    }

    // Find closest visible HUD button inside topbar or bottom controls bar
    const btns = this.overlay.querySelectorAll(".holo-topbar button, .holo-controls button");
    let hit = null;
    let bestDist = Infinity;
    for (const btn of btns) {
      if (btn.offsetParent === null) continue; // skip hidden buttons
      const r = btn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Generous +12px vertical & +8px horizontal halo for effortless mid-air targeting
      if (px >= r.left - 8 && px <= r.right + 8 && py >= r.top - 12 && py <= r.bottom + 12) {
        const d = Math.hypot(px - (r.left + r.width / 2), py - (r.top + r.height / 2));
        if (d < bestDist) {
          bestDist = d;
          hit = btn;
        }
      }
    }

    if (this._airHudHoveredBtn && this._airHudHoveredBtn !== hit) {
      this._airHudHoveredBtn.classList.remove("air-hover");
    }
    this._airHudHoveredBtn = hit;
    if (hit) hit.classList.add("air-hover");

    const now = performance.now();
    const enteredPinch = h.isPinching && !this._airHudWasPinching;
    this._airHudWasPinching = h.isPinching;

    if (hit && enteredPinch && now - this._airHudLastClickMs > 620) {
      this._airHudLastClickMs = now;
      this.shockwaves.push({ x: px, y: py, r: 8, maxR: 75, alpha: 0.95, rgb: "255, 185, 0" });
      this.sfx?.confirm();
      hit.click();
      return true;
    }

    // While hovering/pinching directly over a HUD button, suppress canvas drag/draw underneath
    return !!hit && h.isPinching;
  }

  // ---- FINANCE WALL GESTURES (PINCH SCROLL + CORNER-GRAB RESIZE) ----
  _handleFinanceGestures() {
    const now = performance.now();
    const fs = this.finState;
    fs.hoveredBtnId = null;
    fs.grabbedCorners = [];

    if (!this.trackedHands.length || !fs.items.length) {
      if (fs.dragActive) {
        fs.dragActive = false;
        if (fs.expandedIdx < 0) fs.targetPos = this._clampFinPos(Math.round(fs.targetPos));
      }
      fs.twoHandZoom = null;
      return;
    }

    if (fs.expandedIdx >= 0) {
      for (const hand of this.trackedHands) {
        const cIdx = this._findRectCornerNear(fs.expandedRect, hand.pinchX, hand.pinchY, 95);
        if (cIdx >= 0 && !fs.grabbedCorners.includes(cIdx)) fs.grabbedCorners.push(cIdx);
        const hov = this._hitFinAirButton(hand.pinchX, hand.pinchY, 24) || this._hitFinAirButton(hand.pts[8].x, hand.pts[8].y, 24);
        if (hov) fs.hoveredBtnId = hov.id;
      }

      if (this.trackedHands.length === 2 && this.trackedHands[0].isPinching && this.trackedHands[1].isPinching) {
        const h0 = this.trackedHands[0];
        const h1 = this.trackedHands[1];
        const c0 = this._findRectCornerNear(fs.expandedRect, h0.pinchX, h0.pinchY, 105);
        const c1 = this._findRectCornerNear(fs.expandedRect, h1.pinchX, h1.pinchY, 105);
        if (fs.twoHandZoom || (c0 >= 0 && c1 >= 0 && c0 !== c1)) {
          fs.dragActive = false;
          const dist = Math.max(60, Math.hypot(h1.pinchX - h0.pinchX, h1.pinchY - h0.pinchY));
          if (!fs.twoHandZoom) {
            fs.twoHandZoom = { startDist: dist, startScale: fs.targetScale };
            this.sfx?.click();
          }
          fs.targetScale = Math.max(0.85, Math.min(1.85, fs.twoHandZoom.startScale * (dist / fs.twoHandZoom.startDist)));
          return;
        }
      }
      fs.twoHandZoom = null;

      const pHand = this.trackedHands.find((hand) => hand.isPinching);
      if (pHand && now - fs.lastTapMs > 550) {
        const hitBtn = this._hitFinAirButton(pHand.pinchX, pHand.pinchY, 26) || this._hitFinAirButton(pHand.pts[8].x, pHand.pts[8].y, 26);
        if (hitBtn) {
          fs.lastTapMs = now;
          this._activateFinAirButton(hitBtn);
        }
      }
      return;
    }

    const h = this.trackedHands.find((hand) => hand.isPinching) || this.trackedHands[0];
    if (h.isPinching) {
      if (!fs.dragActive) {
        fs.dragActive = true;
        fs.dragStartX = h.pinchX;
        fs.dragStartY = h.pinchY;
        fs.dragLastX = h.pinchX;
        fs.dragMovedPx = 0;
        fs.dragStartMs = now;
      } else {
        const dx = h.pinchX - fs.dragLastX;
        fs.dragLastX = h.pinchX;
        if (Math.abs(dx) < 95) {
          fs.dragMovedPx += Math.abs(dx);
          if (fs.dragMovedPx >= 20) {
            const deltaIdx = -dx / Math.max(420, this.w * 0.45);
            fs.targetPos = this._clampFinPos(fs.targetPos + deltaIdx);
            fs.scrollVel = deltaIdx;
          }
        }
      }
      return;
    }

    if (fs.dragActive) {
      const wasTap = fs.dragMovedPx < 48 && now - fs.dragStartMs < 750;
      const tapX = fs.dragStartX;
      const tapY = fs.dragStartY;
      fs.dragActive = false;
      if (wasTap && now - fs.lastTapMs > 450) {
        fs.lastTapMs = now;
        this._handleFinTapAt(tapX, tapY, 22);
      } else {
        const flick = Math.max(-0.7, Math.min(0.7, fs.scrollVel * 1.0));
        fs.targetPos = this._clampFinPos(Math.round(fs.targetPos + flick));
        fs.scrollVel = 0;
      }
    }
  }

  // ---- STARK AIR BLUEPRINT DRAWING GESTURES (TIGHT PINCH = DRAW) ----
  _handleDrawGestures() {
    const ds = this.drawState;
    if (ds.mouseDrawing) return;
    const pHand = this.trackedHands.find((hand) => hand.isPinching);
    if (pHand) {
      const x = pHand.pinchX;
      const y = pHand.pinchY;
      if (!ds.activeStroke) {
        ds.activeStroke = { color: ds.colorHex, rgb: ds.colorRgb, width: ds.brushWidth, pts: [{ x, y }] };
        ds.strokes.push(ds.activeStroke);
      } else {
        const pts = ds.activeStroke.pts;
        const last = pts[pts.length - 1];
        const d = last ? Math.hypot(x - last.x, y - last.y) : 99;
        if (d >= 3 && d < 140) {
          pts.push({ x, y });
        }
      }
    } else {
      ds.activeStroke = null;
    }
  }

  // ---- HOLOGRAM MEDIA WHEEL & BUTTON GESTURES ----
  _handleMediaGestures() {
    const now = performance.now();
    const ms = this.mediaState;
    ms.hoveredBtnId = null;

    if (!this.trackedHands.length) {
      ms.wheelGrabActive = false;
      ms.wheelPrevAngle = null;
      return;
    }

    for (const hand of this.trackedHands) {
      const hov = this._hitMediaAirButton(hand.pinchX, hand.pinchY, 24) || this._hitMediaAirButton(hand.pts[8].x, hand.pts[8].y, 24);
      if (hov) { ms.hoveredBtnId = hov.id; break; }
    }

    const pHand = this.trackedHands.find((hand) => hand.isPinching);
    if (pHand) {
      // 1. Instant transport button click on pinch enter
      if (!ms.wheelGrabActive && now - ms.lastBtnMs > 550) {
        const hitBtn = this._hitMediaAirButton(pHand.pinchX, pHand.pinchY, 26) || this._hitMediaAirButton(pHand.pts[8].x, pHand.pts[8].y, 26);
        if (hitBtn) {
          ms.lastBtnMs = now;
          this._activateMediaAirButton(hitBtn);
          return;
        }
      }
      // 2. Rotary Volume Wheel twist when pinching near the giant glowing ring!
      const wc = this._mediaWheelCenter();
      const dist = Math.hypot(pHand.pinchX - wc.x, pHand.pinchY - wc.y);
      if (ms.wheelGrabActive || (dist >= wc.r - 70 && dist <= wc.r + 70)) {
        ms.wheelGrabActive = true;
        this._stepMediaWheelTwist(pHand.pinchX, pHand.pinchY);
      }
    } else {
      ms.wheelGrabActive = false;
      ms.wheelPrevAngle = null;
    }
  }

  _findExpandedCornerNear(x, y, radius = 98) {
    const r = this.newsState.expandedRect;
    if (!r) return -1;
    const corners = [
      [r.x, r.y],
      [r.x + r.w, r.y],
      [r.x, r.y + r.h],
      [r.x + r.w, r.y + r.h],
    ];
    let best = -1;
    let bestD = radius;
    for (let i = 0; i < 4; i++) {
      const d = Math.hypot(x - corners[i][0], y - corners[i][1]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  // ---- HOLOGRAPHIC LIVE NEWS WALL HAND GESTURE ENGINE ----
  _handleNewsGestures() {
    const now = performance.now();
    const ns = this.newsState;
    ns.hoveredBtnId = null;
    ns.grabbedCorners = [];

    if (!this.trackedHands.length || !ns.items.length) {
      if (ns.dragActive) {
        ns.dragActive = false;
        if (ns.expandedIdx < 0) ns.targetPos = this._clampNewsPos(Math.round(ns.targetPos));
      }
      ns.palmPrevX = null;
      ns.twoHandZoom = null;
      ns.fistStartMs = 0;
      ns.fistProgress = 0;
      return;
    }

    // =========================================================================
    // A. EXPANDED NEWS READER MODE:
    //    - 2-Hand Pinch on Corners -> Resize Panel Smoothly (0.85x .. 1.90x)
    //    - 1-Hand Pinch on Buttons -> Instant Activate (✕ KAPAT / SESLİ OKU / AÇ)
    //    - 1-Hand Pinch Inside Card -> Smooth Vertical Text Scroll ONLY
    //    - Open Hands -> ZERO Movement!
    // =========================================================================
    if (ns.expandedIdx >= 0) {
      ns.fistStartMs = 0;
      ns.fistProgress = 0;

      // Track corner hover highlights across visible hands
      for (const hand of this.trackedHands) {
        const cIdx = this._findExpandedCornerNear(hand.pinchX, hand.pinchY, 95);
        if (cIdx >= 0 && !ns.grabbedCorners.includes(cIdx)) ns.grabbedCorners.push(cIdx);

        const hovBtn =
          this._hitNewsAirButton(hand.pinchX, hand.pinchY, 24) ||
          this._hitNewsAirButton(hand.pts[8].x, hand.pts[8].y, 24);
        if (hovBtn) ns.hoveredBtnId = hovBtn.id;
      }

      // 1. TWO-HAND CORNER-GRAB RESIZE (both hands pinching + grabbing two corners!)
      if (this.trackedHands.length === 2 && this.trackedHands[0].isPinching && this.trackedHands[1].isPinching) {
        const h0 = this.trackedHands[0];
        const h1 = this.trackedHands[1];
        const c0 = this._findExpandedCornerNear(h0.pinchX, h0.pinchY, 105);
        const c1 = this._findExpandedCornerNear(h1.pinchX, h1.pinchY, 105);
        const alreadyResizing = !!ns.twoHandZoom;
        const grabbingTwoCorners = c0 >= 0 && c1 >= 0 && c0 !== c1;

        if (alreadyResizing || grabbingTwoCorners) {
          ns.dragActive = false;
          const dist = Math.max(60, Math.hypot(h1.pinchX - h0.pinchX, h1.pinchY - h0.pinchY));
          if (!ns.twoHandZoom) {
            ns.twoHandZoom = { startDist: dist, startScale: ns.targetScale };
            this.sfx?.click();
          }
          const ratio = dist / ns.twoHandZoom.startDist;
          ns.targetScale = Math.max(0.85, Math.min(1.90, ns.twoHandZoom.startScale * ratio));
          return;
        }
      }
      ns.twoHandZoom = null;

      // 2. SINGLE-HAND PINCH -> Instant Button Click OR Smooth Vertical Text Scroll ONLY
      const pHand = this.trackedHands.find((hand) => hand.isPinching);
      if (pHand) {
        if (!ns.dragActive) {
          if (now - ns.lastTapMs > 550) {
            const hitBtn =
              this._hitNewsAirButton(pHand.pinchX, pHand.pinchY, 26) ||
              this._hitNewsAirButton(pHand.pts[8].x, pHand.pts[8].y, 26);
            if (hitBtn) {
              ns.lastTapMs = now;
              this._activateNewsAirButton(hitBtn);
              ns.dragActive = false;
              return;
            }
          }
          ns.dragActive = true;
          ns.dragStartX = pHand.pinchX;
          ns.dragStartY = pHand.pinchY;
          ns.dragLastX = pHand.pinchX;
          ns.dragLastY = pHand.pinchY;
          ns.dragMovedPx = 0;
          ns.dragStartMs = now;
        } else {
          const rawDy = pHand.pinchY - ns.dragLastY;
          ns.dragLastX = pHand.pinchX;
          ns.dragLastY = pHand.pinchY;
          if (Math.abs(rawDy) < 95) {
            ns.dragMovedPx += Math.abs(rawDy);
            if (ns.dragMovedPx >= 12) {
              const clampedDy = Math.max(-38, Math.min(38, rawDy));
              ns.detailTargetScrollY = Math.max(
                0,
                Math.min(ns.detailMaxScroll, ns.detailTargetScrollY - clampedDy * 0.75)
              );
            }
          }
        }
      } else {
        ns.dragActive = false;
      }
      return;
    }

    // =========================================================================
    // B. CAROUSEL MODE (PINCH-DRAG LEFT/RIGHT, PINCH-TAP OR 2-HAND SPREAD TO OPEN)
    // =========================================================================
    ns.fistStartMs = 0;
    ns.fistProgress = 0;

    // 1. Two-Hand Pinch Spread -> Expand center news card
    if (this.trackedHands.length === 2 && this.trackedHands[0].isPinching && this.trackedHands[1].isPinching) {
      const h0 = this.trackedHands[0];
      const h1 = this.trackedHands[1];
      const dist = Math.max(45, Math.hypot(h1.pinchX - h0.pinchX, h1.pinchY - h0.pinchY));
      ns.dragActive = false;

      if (!ns.twoHandZoom) {
        ns.twoHandZoom = { startDist: dist, startScale: 1.0 };
        this.sfx?.click();
      }
      const ratio = dist / ns.twoHandZoom.startDist;
      if (ratio >= 1.28) {
        const idx = this._clampNewsPos(Math.round(ns.scrollPos));
        this.expandNewsCard(idx);
        ns.twoHandZoom = null;
        this._showPcToast("HABER AÇILDI", "0, 229, 255", 900);
      }
      return;
    }
    ns.twoHandZoom = null;

    // 2. Single-Hand Pinch -> Calm horizontal drag across cards OR tap to open card
    const h = this.trackedHands.find((hand) => hand.isPinching) || this.trackedHands[0];
    if (h.isPinching) {
      if (!ns.dragActive) {
        ns.dragActive = true;
        ns.dragStartX = h.pinchX;
        ns.dragStartY = h.pinchY;
        ns.dragLastX = h.pinchX;
        ns.dragLastY = h.pinchY;
        ns.dragStartScroll = ns.targetPos;
        ns.dragMovedPx = 0;
        ns.dragStartMs = now;
      } else {
        const dx = h.pinchX - ns.dragLastX;
        const dy = h.pinchY - ns.dragLastY;
        ns.dragLastX = h.pinchX;
        ns.dragLastY = h.pinchY;
        if (Math.abs(dx) < 95) {
          ns.dragMovedPx += Math.hypot(dx, dy);
          if (ns.dragMovedPx >= 20) {
            const deltaIdx = -dx / Math.max(420, this.w * 0.45);
            ns.targetPos = this._clampNewsPos(ns.targetPos + deltaIdx);
            ns.scrollVel = deltaIdx;
          }
        }
      }
      return;
    }

    // Pinch released -> decide Tap (open card) vs Calm Snap-After-Drag
    if (ns.dragActive) {
      const wasTap = ns.dragMovedPx < 48 && now - ns.dragStartMs < 750;
      const tapX = ns.dragStartX;
      const tapY = ns.dragStartY;
      ns.dragActive = false;

      if (wasTap && now - ns.lastTapMs > 450) {
        ns.lastTapMs = now;
        this._handleNewsTapAt(tapX, tapY, 22);
      } else {
        const flick = Math.max(-0.7, Math.min(0.7, ns.scrollVel * 1.0));
        ns.targetPos = this._clampNewsPos(Math.round(ns.targetPos + flick));
        ns.scrollVel = 0;
      }
      return;
    }
  }

  // ---- AIR-GESTURE PC CONTROL ENGINE (6 NON-OVERLAPPING GESTURES) ----
  _handlePcControlGestures() {
    const now = performance.now();
    const st = this.pcState;

    if (!this.trackedHands.length) {
      this._resetPcTracking();
      return;
    }

    const h = this.trackedHands[0];
    const other3Curled = !h.middleOpen && !h.ringOpen && !h.pinkyOpen;
    const all4Curled = !h.indexOpen && other3Curled;

    // 1. LEFT CLICK: Thumb + Index pinch (middle/ring/pinky curled)
    if (h.isPinching && other3Curled) {
      st.activeGesture = "SOL TIK";
      st.lastScrollY = null;
      st.palmHistory = [];
      st.fistStartMs = 0;
      st.fistProgress = 0;
      st.fistFired = false;

      if (!st.wasPinching && now - st.lastClickMs > 380) {
        st.lastClickMs = now;
        this._sendGesture({ action: "click" });
        this.sfx?.click();
        this.shockwaves.push({ x: h.pinchX, y: h.pinchY, r: 8, maxR: 68, alpha: 0.95, rgb: "255, 185, 0" });
        this._spawnSparks(h.pinchX, h.pinchY, "255, 185, 0", 12);
        this._showPcToast("SOL TIK", "255, 185, 0", 850);
      }
      st.wasPinching = true;
      return;
    }
    st.wasPinching = false;

    // 2. AIR MOUSE: Index finger ONLY extended
    if (h.indexOpen && other3Curled) {
      st.activeGesture = "SANAL FARE";
      st.lastScrollY = null;
      st.palmHistory = [];
      st.fistStartMs = 0;
      st.fistProgress = 0;
      st.fistFired = false;

      // Map ergonomic inner box [0.15..0.85 X, 0.15..0.82 Y] -> [0..1] full Windows monitor
      const rawX = Math.max(0, Math.min(1, (h.normIndexX - 0.15) / 0.70));
      const rawY = Math.max(0, Math.min(1, (h.normIndexY - 0.15) / 0.67));
      st.cursorX += (rawX - st.cursorX) * 0.38;
      st.cursorY += (rawY - st.cursorY) * 0.38;

      const moved = Math.hypot(st.cursorX - st.lastSentX, st.cursorY - st.lastSentY);
      if (now - st.lastMoveMs >= 30 && moved > 0.0022) {
        st.lastMoveMs = now;
        st.lastSentX = st.cursorX;
        st.lastSentY = st.cursorY;
        this._sendGesture({
          action: "move",
          x: Number(st.cursorX.toFixed(4)),
          y: Number(st.cursorY.toFixed(4)),
        });
      }
      return;
    }

    // 3. SCROLL UP / DOWN: Peace / V sign (Index + Middle open, ring & pinky curled)
    if (h.indexOpen && h.middleOpen && !h.ringOpen && !h.pinkyOpen) {
      st.activeGesture = "KAYDIRMA (V)";
      st.palmHistory = [];
      st.fistStartMs = 0;
      st.fistProgress = 0;
      st.fistFired = false;

      const midY = (h.pts[8].y + h.pts[12].y) / 2;
      if (st.lastScrollY !== null && now - st.lastScrollMs >= 95) {
        const dy = midY - st.lastScrollY;
        if (Math.abs(dy) > 9) {
          const notches = Math.max(-4, Math.min(4, Math.round(-dy / 16)));
          if (notches !== 0) {
            st.lastScrollMs = now;
            st.lastScrollY = midY;
            this._sendGesture({ action: "scroll", delta: notches * 120 });
            this._showPcToast(notches > 0 ? "YUKARI KAYDIR" : "AŞAĞI KAYDIR", "0, 255, 213", 700);
          }
        }
      } else if (st.lastScrollY === null) {
        st.lastScrollY = midY;
      }
      return;
    }
    st.lastScrollY = null;

    // 4. VOLUME UP / DOWN: Thumb ONLY extended UP or DOWN (all 4 fingers curled)
    if (all4Curled && (h.thumbUp || h.thumbDown)) {
      const up = h.thumbUp;
      st.activeGesture = up ? "SES ARTIR (+)" : "SES AZALT (-)";
      st.palmHistory = [];
      st.fistStartMs = 0;
      st.fistProgress = 0;
      st.fistFired = false;

      if (now - st.lastVolMs >= 210) {
        st.lastVolMs = now;
        this._sendGesture({ action: up ? "vol_up" : "vol_down" });
        this.sfx?.playTone(up ? 660 : 380, 0.08, "sine", 0.045, 0);
        this._showPcToast(up ? "SES ARTIRILDI +" : "SES AZALTILDI -", up ? "0, 255, 166" : "255, 185, 0", 800);
      }
      return;
    }

    // 5. MEDIA NEXT / PREV: Open palm (4 fingers extended) + fast horizontal swipe
    if (h.isOpenPalm) {
      st.activeGesture = "AÇIK AVUÇ (SAVUR: PARÇA)";
      st.fistStartMs = 0;
      st.fistProgress = 0;
      st.fistFired = false;

      st.palmHistory.push({ x: h.palmX, t: now });
      while (st.palmHistory.length && now - st.palmHistory[0].t > 240) {
        st.palmHistory.shift();
      }
      if (st.palmHistory.length >= 2 && now - st.lastSwipeMs > 950) {
        const dx = h.palmX - st.palmHistory[0].x;
        const threshold = Math.max(115, this.w * 0.14);
        if (Math.abs(dx) >= threshold) {
          st.lastSwipeMs = now;
          st.palmHistory = [];
          const isNext = dx > 0;
          this._sendGesture({ action: isNext ? "next" : "prev" });
          this.sfx?.playTone(isNext ? 580 : 420, 0.14, "triangle", 0.065, 0);
          this.shockwaves.push({ x: h.palmX, y: h.palmY, r: 14, maxR: 150, alpha: 0.9, rgb: "0, 229, 255" });
          this._spawnSparks(h.palmX, h.palmY, "0, 229, 255", 18);
          this._showPcToast(isNext ? "SONRAKİ PARÇA >>" : "<< ÖNCEKİ PARÇA", "0, 229, 255", 1300);
        }
      }
      return;
    }
    st.palmHistory = [];

    // 6. PLAY / PAUSE: Closed fist held for 0.55s
    if (h.isStrictFist) {
      st.activeGesture = "YUMRUK (OYNAT / DURAKLAT)";
      if (!st.fistStartMs) {
        st.fistStartMs = now;
        st.fistFired = false;
      }
      const held = now - st.fistStartMs;
      st.fistProgress = Math.max(0, Math.min(1, held / 550));
      if (held >= 550 && !st.fistFired && now - st.lastPlayPauseMs > 1500) {
        st.fistFired = true;
        st.lastPlayPauseMs = now;
        this._sendGesture({ action: "play_pause" });
        this.sfx?.confirm();
        this.shockwaves.push({ x: h.palmX, y: h.palmY, r: 12, maxR: 130, alpha: 0.95, rgb: "255, 185, 0" });
        this._spawnSparks(h.palmX, h.palmY, "255, 185, 0", 16);
        this._showPcToast("OYNAT / DURAKLAT", "255, 185, 0", 1300);
      }
      return;
    }

    st.fistStartMs = 0;
    st.fistProgress = 0;
    st.fistFired = false;
    st.activeGesture = "NÖTR";
  }

  _triggerRepulsorBlast(x, y) {
    this.shockwaves.push({ x, y, r: 16, maxR: 260, alpha: 0.95, rgb: "0, 229, 255" });
    this._spawnSparks(x, y, "0, 229, 255", 22);
    this.sfx?.playTone(180, 0.25, "sawtooth", 0.08, 0);
    this.sfx?.playTone(540, 0.18, "sine", 0.07, 0.04);

    // Push all orbs radially outward with Stark Repulsor force!
    for (const o of this.orbs) {
      const dx = o.x - x;
      const dy = o.y - y;
      const dist = Math.max(30, Math.hypot(dx, dy));
      if (dist < 420) {
        const force = (1 - dist / 420) * 16;
        o.vx += (dx / dist) * force;
        o.vy += (dy / dist) * force;
      }
    }
  }

  // ---- ORB CREATION, MERGE (FUSION), SPLIT (EXPLODE) ----
  spawnOrb(opts = {}) {
    const pal = opts.palette || StarkHologramLab.PALETTES[this.orbs.length % StarkHologramLab.PALETTES.length];
    const level = opts.level || 1;
    const radius = opts.radius || (54 + (level - 1) * 16);
    const orb = {
      id: this.orbCounter++,
      x: opts.x ?? (this.w * 0.25 + Math.random() * this.w * 0.5),
      y: opts.y ?? (this.h * 0.28 + Math.random() * this.h * 0.44),
      vx: opts.vx ?? (Math.random() - 0.5) * 1.4,
      vy: opts.vy ?? (Math.random() - 0.5) * 1.4,
      radius,
      targetRadius: radius,
      level,
      energy: opts.energy ?? (level * 120),
      rotX: Math.random() * Math.PI,
      rotY: Math.random() * Math.PI,
      spinY: (Math.random() > 0.5 ? 1 : -1) * (0.012 + Math.random() * 0.012),
      palette: pal,
      label: opts.label || `${pal.name.split(" ")[0]}-${String(this.orbCounter).padStart(2, "0")}`,
      splitCooldown: opts.splitCooldown || 0,
      mergeCooldown: opts.mergeCooldown || 0,
      tension: 0,
    };
    this.orbs.push(orb);
    this.shockwaves.push({ x: orb.x, y: orb.y, r: 10, maxR: radius * 1.8, alpha: 0.75, rgb: pal.rgb });
    return orb;
  }

  resetOrbs() {
    this.orbs = [];
    this.grabs.clear();
    this.twoHandTarget = null;
    this.spawnOrb({ x: this.w * 0.32, y: this.h * 0.50, palette: StarkHologramLab.PALETTES[0], label: "ARC-CORE" });
    this.spawnOrb({ x: this.w * 0.50, y: this.h * 0.44, palette: StarkHologramLab.PALETTES[1], label: "MARK-42" });
    this.spawnOrb({ x: this.w * 0.68, y: this.h * 0.50, palette: StarkHologramLab.PALETTES[2], label: "ELEMENT-X" });
  }

  mergeAllOrbs() {
    if (this.orbs.length < 2) return;
    const cx = this.w / 2;
    const cy = this.h / 2;
    for (const o of this.orbs) {
      o.vx = (cx - o.x) * 0.14;
      o.vy = (cy - o.y) * 0.14;
      o.mergeCooldown = 0;
    }
    this.sfx?.wake();
  }

  splitBiggestOrb() {
    if (!this.orbs.length) return;
    const sorted = [...this.orbs].sort((a, b) => b.radius - a.radius);
    const target = sorted[0];
    if (target.radius < 42) return;
    this._splitOrb(target, 0);
  }

  _mergeOrbs(a, b) {
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const newLevel = Math.min(5, a.level + b.level);
    const newRadius = Math.min(148, Math.hypot(a.radius, b.radius) * 0.86);
    const newPal =
      newLevel >= 4 ? StarkHologramLab.PALETTES[4] :
      newLevel === 3 ? StarkHologramLab.PALETTES[3] :
      newLevel === 2 ? StarkHologramLab.PALETTES[1] : a.palette;

    // Remove parents
    this.orbs = this.orbs.filter((o) => o.id !== a.id && o.id !== b.id);
    for (const [hId, g] of this.grabs.entries()) {
      if (g.orbId === a.id || g.orbId === b.id) this.grabs.delete(hId);
    }

    const fused = this.spawnOrb({
      x: mx,
      y: my,
      vx: (a.vx + b.vx) * 0.4,
      vy: (a.vy + b.vy) * 0.4,
      level: newLevel,
      radius: newRadius,
      energy: a.energy + b.energy,
      palette: newPal,
      label: newLevel >= 3 ? `FÜZYON MK-${newLevel * 17}` : `SÜPER ÇEKİRDEK L${newLevel}`,
      mergeCooldown: 45,
      splitCooldown: 30,
    });

    // Dramatic Stark Fusion Burst!
    this.shockwaves.push({ x: mx, y: my, r: 14, maxR: newRadius * 3.0, alpha: 1.0, rgb: newPal.rgb });
    this._spawnSparks(mx, my, newPal.rgb, 36);
    this._spawnSparks(mx, my, "255, 255, 255", 16);

    // Harmonic Stark fusion chord
    this.sfx?.playTone(261.6, 0.30, "sine", 0.08, 0);
    this.sfx?.playTone(392.0, 0.32, "triangle", 0.07, 0.05);
    this.sfx?.playTone(523.25, 0.40, "sine", 0.08, 0.11);
    return fused;
  }

  _splitOrb(orb, angleRad = 0) {
    this.orbs = this.orbs.filter((o) => o.id !== orb.id);
    for (const [hId, g] of this.grabs.entries()) {
      if (g.orbId === orb.id) this.grabs.delete(hId);
    }
    this.twoHandTarget = null;

    const count = orb.level >= 3 ? 3 : 2;
    const childLevel = Math.max(1, Math.floor(orb.level / 2));
    const childRadius = Math.max(44, orb.radius * 0.66);

    for (let i = 0; i < count; i++) {
      const ang = angleRad + (i * Math.PI * 2) / count;
      const dist = childRadius * 1.15;
      const pal = StarkHologramLab.PALETTES[(orb.id + i) % StarkHologramLab.PALETTES.length];
      this.spawnOrb({
        x: orb.x + Math.cos(ang) * dist,
        y: orb.y + Math.sin(ang) * dist,
        vx: Math.cos(ang) * 7.5,
        vy: Math.sin(ang) * 7.5,
        level: childLevel,
        radius: childRadius,
        energy: Math.round(orb.energy / count),
        palette: pal,
        mergeCooldown: 75,
        splitCooldown: 55,
      });
    }

    this.shockwaves.push({ x: orb.x, y: orb.y, r: 10, maxR: orb.radius * 2.5, alpha: 0.95, rgb: orb.palette.rgb });
    this._spawnSparks(orb.x, orb.y, orb.palette.rgb, 32);
    this.sfx?.playTone(720, 0.12, "sawtooth", 0.07, 0);
    this.sfx?.playTone(340, 0.22, "triangle", 0.07, 0.07);
  }

  _spawnSparks(x, y, rgb, count = 20) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2 + Math.random() * 8;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 1.0,
        decay: 0.02 + Math.random() * 0.025,
        size: 1.5 + Math.random() * 2.8,
        rgb,
      });
    }
  }

  _findOrbAt(x, y, extraMargin = 34) {
    let best = null;
    let bestD = Infinity;
    for (const o of this.orbs) {
      const d = Math.hypot(o.x - x, o.y - y);
      if (d <= o.radius + extraMargin && d < bestD) {
        best = o;
        bestD = d;
      }
    }
    return best;
  }

  // ---- TWO-HAND & SINGLE-HAND INTERACTION LOGIC ----
  _updateHandInteractions() {
    const activeIds = new Set(this.trackedHands.map((h) => h.id));
    for (const hId of this.grabs.keys()) {
      if (!activeIds.has(hId)) this.grabs.delete(hId);
    }

    // 1. Check Two-Hand Manipulation (Both hands pinching!)
    if (this.trackedHands.length === 2 && this.trackedHands[0].isPinching && this.trackedHands[1].isPinching) {
      const h0 = this.trackedHands[0];
      const h1 = this.trackedHands[1];
      const midX = (h0.pinchX + h1.pinchX) / 2;
      const midY = (h0.pinchY + h1.pinchY) / 2;
      const handDist = Math.hypot(h1.pinchX - h0.pinchX, h1.pinchY - h0.pinchY);
      const angle = Math.atan2(h1.pinchY - h0.pinchY, h1.pinchX - h0.pinchX);

      // Check if both hands are grabbing TWO DIFFERENT orbs -> allow dragging them together for MERGE!
      const g0 = this.grabs.get(h0.id);
      const g1 = this.grabs.get(h1.id);
      const grabbingDifferentOrbs = g0 && g1 && g0.orbId !== g1.orbId;

      if (!grabbingDifferentOrbs) {
        let target = this.twoHandTarget
          ? this.orbs.find((o) => o.id === this.twoHandTarget.orbId)
          : this._findOrbAt(midX, midY, 85);

        if (target && target.splitCooldown <= 0) {
          if (!this.twoHandTarget || this.twoHandTarget.orbId !== target.id) {
            this.twoHandTarget = {
              orbId: target.id,
              startDist: Math.max(40, handDist),
              startRadius: target.radius,
            };
            this.grabs.delete(h0.id);
            this.grabs.delete(h1.id);
          }

          // Smoothly center, scale, and 3D-rotate the orb between both hands!
          target.x += (midX - target.x) * 0.35;
          target.y += (midY - target.y) * 0.35;
          target.vx = 0;
          target.vy = 0;
          target.rotY += 0.04;
          target.rotX = angle * 0.6;

          const ratio = handDist / this.twoHandTarget.startDist;
          target.targetRadius = Math.max(38, Math.min(165, this.twoHandTarget.startRadius * ratio));
          target.tension = Math.max(0, Math.min(1, (ratio - 1.35) / 0.85));

          // PULL APART TO SPLIT / EXPLODE!
          if (ratio >= 2.15 && handDist > Math.max(210, target.radius * 2.1)) {
            this._splitOrb(target, angle);
            return;
          }
          return;
        }
      }
    } else {
      if (this.twoHandTarget) {
        const old = this.orbs.find((o) => o.id === this.twoHandTarget.orbId);
        if (old) old.tension = 0;
        this.twoHandTarget = null;
      }
    }

    // 2. Single-Hand Pinch Grab & Move (supports holding 2 separate orbs in left & right hands to MERGE them!)
    for (const h of this.trackedHands) {
      if (h.isPinching) {
        let grab = this.grabs.get(h.id);
        let orb = grab ? this.orbs.find((o) => o.id === grab.orbId) : null;
        if (!orb) {
          orb = this._findOrbAt(h.pinchX, h.pinchY, 44);
          if (orb) {
            grab = { orbId: orb.id, lx: h.pinchX, ly: h.pinchY };
            this.grabs.set(h.id, grab);
            this.sfx?.click();
          }
        }
        if (orb && grab) {
          const dx = h.pinchX - orb.x;
          const dy = h.pinchY - orb.y;
          orb.vx = (h.pinchX - grab.lx) * 0.65;
          orb.vy = (h.pinchY - grab.ly) * 0.65;
          orb.x += dx * 0.42;
          orb.y += dy * 0.42;
          grab.lx = h.pinchX;
          grab.ly = h.pinchY;
        }
      } else {
        this.grabs.delete(h.id);
      }
    }
  }

  // ---- PHYSICS & RENDER LOOP ----
  _startLoop() {
    const tick = () => {
      if (!this.active) return;
      const now = performance.now();
      this.time += 0.016;

      // FPS counter
      this.fpsFrames++;
      if (now - this.fpsLastTs >= 600) {
        this.currentFps = Math.round((this.fpsFrames * 1000) / (now - this.fpsLastTs));
        this.fpsFrames = 0;
        this.fpsLastTs = now;
      }

      // Throttled ~22 Hz HandLandmarker inference keeps main thread free for silky 60 FPS rendering
      if (
        this.handLandmarker &&
        !this._switchingDelegate &&
        this.video.readyState >= 2 &&
        this.video.videoWidth > 0 &&
        this.video.currentTime !== this.lastVideoTime &&
        now - this.lastDetectMs >= this.detectIntervalMs
      ) {
        this.lastVideoTime = this.video.currentTime;
        this.lastDetectMs = now;
        const ts = Math.max(this._lastDetectTs + 1, Math.floor(now));
        this._lastDetectTs = ts;
        try {
          const result = this.handLandmarker.detectForVideo(this.video, ts);
          this._detectFailCount = 0;
          this._onHandResults(result?.landmarks || []);
        } catch (err) {
          console.warn("HandLandmarker frame error:", err);
          this._detectFailCount++;
          // Auto hot-swap GPU -> CPU if another PC's GPU driver fails during video inference!
          if (this._delegateMode === "GPU" && this._detectFailCount >= 3 && !this._switchingDelegate) {
            this._switchingDelegate = true;
            this.statusEl.textContent = "GPU EL TAKİBİ UYUMSUZ — CPU MODUNA GEÇİLİYOR...";
            this._initHandLandmarker(true)
              .then(() => {
                this._showPcToast("EL TAKİBİ CPU MODUNDA AKTİF", "0, 255, 166", 1600);
                this.setMode(this.labMode);
              })
              .catch((e) => {
                this.statusEl.textContent = `EL TAKİBİ HATASI: ${e.message || e}`;
              })
              .finally(() => {
                this._switchingDelegate = false;
              });
          }
        }
      }

      this._stepPhysics();
      this._renderFrame(now);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _stepPhysics() {
    const grabbedIds = new Set([...this.grabs.values()].map((g) => g.orbId));
    if (this.twoHandTarget) grabbedIds.add(this.twoHandTarget.orbId);
    if (this.mouseGrab) grabbedIds.add(this.mouseGrab.orb.id);

    for (const o of this.orbs) {
      if (o.splitCooldown > 0) o.splitCooldown--;
      if (o.mergeCooldown > 0) o.mergeCooldown--;
      o.radius += (o.targetRadius - o.radius) * 0.16;
      o.rotY += o.spinY;
      o.rotX += 0.004;

      if (!grabbedIds.has(o.id)) {
        o.x += o.vx;
        o.y += o.vy;
        o.vx *= 0.986;
        o.vy *= 0.986;
        // Subtle zero-gravity Stark float
        o.y += Math.sin(this.time * 1.6 + o.id) * 0.18;

        // Soft arena bounds
        const padX = o.radius + 24;
        const padTop = o.radius + 76;
        const padBot = o.radius + 88;
        if (o.x < padX) { o.x = padX; o.vx = Math.abs(o.vx) * 0.8; }
        if (o.x > this.w - padX) { o.x = this.w - padX; o.vx = -Math.abs(o.vx) * 0.8; }
        if (o.y < padTop) { o.y = padTop; o.vy = Math.abs(o.vy) * 0.8; }
        if (o.y > this.h - padBot) { o.y = this.h - padBot; o.vy = -Math.abs(o.vy) * 0.8; }
      }
    }

    // Check pairwise proximity for MERGE (FUSION)
    for (let i = 0; i < this.orbs.length; i++) {
      for (let j = i + 1; j < this.orbs.length; j++) {
        const a = this.orbs[i];
        const b = this.orbs[j];
        if (!a || !b || a.mergeCooldown > 0 || b.mergeCooldown > 0) continue;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist < (a.radius + b.radius) * 0.68) {
          this._mergeOrbs(a, b);
          return; // Re-evaluate cleanly next frame
        }
      }
    }

    // Update sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.x += s.vx;
      s.y += s.vy;
      s.vx *= 0.95;
      s.vy *= 0.95;
      s.life -= s.decay;
      if (s.life <= 0) this.sparks.splice(i, 1);
    }

    // Step Holographic News Wall spring physics, zoom lerp, and vertical detail scroll (60 FPS)
    if (this.labMode === "news") {
      const ns = this.newsState;
      ns.scrollPos += (ns.targetPos - ns.scrollPos) * 0.16;
      ns.expandScale += (ns.targetScale - ns.expandScale) * 0.16;
      ns.detailScrollY += (ns.detailTargetScrollY - ns.detailScrollY) * 0.22;
      const curSnap = Math.round(ns.scrollPos);
      if (curSnap !== ns.lastSnapIdx && ns.items.length) {
        ns.lastSnapIdx = curSnap;
        this.sfx?.playTone(760, 0.035, "sine", 0.025, 0);
      }
    } else if (this.labMode === "finance") {
      const fs = this.finState;
      fs.scrollPos += (fs.targetPos - fs.scrollPos) * 0.16;
      fs.expandScale += (fs.targetScale - fs.expandScale) * 0.16;
      const curSnap = Math.round(fs.scrollPos);
      if (curSnap !== fs.lastSnapIdx && fs.items.length) {
        fs.lastSnapIdx = curSnap;
        this.sfx?.playTone(760, 0.035, "sine", 0.025, 0);
      }
    } else if (this.labMode === "media") {
      this.mediaState.pulseEnergy *= 0.92;
    } else if (this.labMode === "weather") {
      this.wxState.scale += (this.wxState.targetScale - this.wxState.scale) * 0.16;
    } else if (this.labMode === "model3d") {
      const m3 = this.model3dState;
      m3.scale += (m3.targetScale - m3.scale) * 0.16;
      m3.explode += (m3.targetExplode - m3.explode) * 0.14;
      if (!m3.dragActive && !this.mouse3dDrag) {
        m3.rotY += m3.velY + (m3.autoSpin ? 0.0032 : 0);
        m3.rotX = Math.max(-1.25, Math.min(1.25, m3.rotX + m3.velX));
        m3.velY *= 0.94;
        m3.velX *= 0.92;
      }
    }

    // Update shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.r += (sw.maxR - sw.r) * 0.14 + 3;
      sw.alpha -= 0.032;
      if (sw.alpha <= 0) this.shockwaves.splice(i, 1);
    }
  }

  _drawLightning(x1, y1, x2, y2, rgb) {
    const ctx = this.ctx;
    const segs = 7;
    const pts = [[x1, y1]];
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      pts.push([x1 + (x2 - x1) * t + (Math.random() - 0.5) * 24, y1 + (y2 - y1) * t + (Math.random() - 0.5) * 24]);
    }
    pts.push([x2, y2]);

    // Fast 2-pass neon glow (10x faster than canvas shadowBlur!)
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.strokeStyle = `rgba(${rgb}, 0.28)`;
    ctx.lineWidth = 7;
    ctx.stroke();

    ctx.strokeStyle = `rgba(${rgb}, 0.95)`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  _draw3DOrb(o) {
    const ctx = this.ctx;
    const { x, y, radius: R, palette: pal } = o;

    ctx.save();
    ctx.translate(x, y);

    // 1. Outer Plasma Halo
    const halo = ctx.createRadialGradient(0, 0, R * 0.12, 0, 0, R * 1.42);
    halo.addColorStop(0, `rgba(255, 255, 255, ${0.42 + o.tension * 0.35})`);
    halo.addColorStop(0.35, `rgba(${pal.rgb}, ${0.26 + o.tension * 0.25})`);
    halo.addColorStop(0.75, `rgba(${pal.rgb}, 0.05)`);
    halo.addColorStop(1, `rgba(${pal.rgb}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.42, 0, Math.PI * 2);
    ctx.fill();

    // 2. Fast 3D Geodesic Wireframe Sphere (4 meridians x 16 segs — crisp & 60 FPS)
    ctx.strokeStyle = `rgba(${pal.rgb}, 0.72)`;
    ctx.lineWidth = 1.25;
    const cosX = Math.cos(o.rotX);
    const sinX = Math.sin(o.rotX);

    ctx.beginPath();
    for (let m = 0; m < 4; m++) {
      const phi = o.rotY + (m * Math.PI) / 4;
      const cosPhi = Math.cos(phi);
      const sinPhi = Math.sin(phi);
      for (let s = 0; s <= 16; s++) {
        const theta = (s / 16) * Math.PI * 2;
        const sinT = Math.sin(theta);
        const px = R * sinT * cosPhi;
        const py0 = R * Math.cos(theta);
        const pz0 = R * sinT * sinPhi;
        const py = py0 * cosX - pz0 * sinX;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    }
    for (const lat of [-0.52, 0, 0.52]) {
      const rLat = R * Math.cos(lat);
      const yLat = R * Math.sin(lat);
      for (let s = 0; s <= 16; s++) {
        const phi = o.rotY + (s / 16) * Math.PI * 2;
        const px = rLat * Math.cos(phi);
        const pz = rLat * Math.sin(phi);
        const py = yLat * cosX - pz * sinX;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    }
    ctx.stroke();

    // 3. Stark Tilted Orbital HUD Ring
    ctx.save();
    ctx.rotate(o.rotY * 0.7);
    ctx.scale(1, 0.36);
    ctx.strokeStyle = `rgba(${pal.rgb}, 0.9)`;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([18, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 4. Glowing Inner Core Sphere
    const coreR = R * (0.28 + Math.sin(this.time * 4 + o.id) * 0.03 + o.tension * 0.12);
    const coreGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, coreR);
    coreGrad.addColorStop(0, "#ffffff");
    coreGrad.addColorStop(0.55, pal.core);
    coreGrad.addColorStop(1, `rgba(${pal.rgb}, 0.1)`);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, Math.PI * 2);
    ctx.fill();

    // 5. Floating Stark Telemetry Tag
    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = `rgba(${pal.rgb}, 0.95)`;
    ctx.textAlign = "center";
    ctx.fillText(`${o.label} // LVL ${o.level}`, 0, -R - 14);
    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = "rgba(220, 248, 255, 0.78)";
    ctx.fillText(o.tension > 0.15 ? "⚠ AYIRMA GERİLİMİ" : `${o.energy} MW`, 0, R + 18);

    ctx.restore();
  }

  _drawHandOverlay(h) {
    const ctx = this.ctx;
    const pts = h.pts;
    const CONNECTIONS = [
      [0,1],[1,2],[2,3],[3,4],
      [0,5],[5,6],[6,7],[7,8],
      [5,9],[9,10],[10,11],[11,12],
      [9,13],[13,14],[14,15],[15,16],
      [13,17],[17,18],[18,19],[19,20],[0,17],
    ];

    if (this.showSkeleton) {
      ctx.save();
      ctx.strokeStyle = h.isPinching ? "rgba(255, 195, 0, 0.85)" : "rgba(0, 229, 255, 0.65)";
      ctx.lineWidth = 2;
      for (const [a, b] of CONNECTIONS) {
        ctx.beginPath();
        ctx.moveTo(pts[a].x, pts[a].y);
        ctx.lineTo(pts[b].x, pts[b].y);
        ctx.stroke();
      }
      for (let i = 0; i < pts.length; i++) {
        ctx.fillStyle = (i === 4 || i === 8) ? "#ffffff" : "rgba(0, 255, 213, 0.9)";
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, (i === 4 || i === 8) ? 4.5 : 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Palm Stark Hologram Emitter Ring
    ctx.save();
    ctx.translate(h.palmX, h.palmY);
    ctx.rotate(this.time * 1.4);
    ctx.strokeStyle = h.isOpenPalm ? "rgba(0, 255, 213, 0.85)" : "rgba(0, 229, 255, 0.4)";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, h.isOpenPalm ? 28 : 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Pinch Targeting Reticle (fast 2-pass glow, zero shadowBlur)
    if (h.isPinching) {
      ctx.beginPath();
      ctx.arc(h.pinchX, h.pinchY, 16, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 185, 0, 0.35)";
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = "#ffb900";
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  }

  _drawPcControlHud(now) {
    const ctx = this.ctx;
    const st = this.pcState;

    // 1. Ergonomic Air-Mouse Comfort Zone Frame [15%..85% X, 15%..82% Y]
    const bx = this.w * 0.15;
    const by = this.h * 0.15;
    const bw = this.w * 0.70;
    const bh = this.h * 0.67;
    const corner = 26;

    ctx.save();
    ctx.strokeStyle = "rgba(0, 229, 255, 0.24)";
    ctx.lineWidth = 1.2;
    ctx.setLineDash([8, 8]);
    ctx.strokeRect(bx, by, bw, bh);
    ctx.setLineDash([]);

    // Crisp Stark corner brackets
    ctx.strokeStyle = "rgba(0, 229, 255, 0.75)";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(bx, by + corner); ctx.lineTo(bx, by); ctx.lineTo(bx + corner, by);
    ctx.moveTo(bx + bw - corner, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + corner);
    ctx.moveTo(bx, by + bh - corner); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + corner, by + bh);
    ctx.moveTo(bx + bw - corner, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - corner);
    ctx.stroke();

    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = "rgba(0, 229, 255, 0.75)";
    ctx.textAlign = "left";
    ctx.fillText("AIR-MOUSE SENSÖR ALANI // 1:1 MONİTÖR HARİTASI", bx + 10, by - 8);

    // 2. Active Hand Gesture Tag, Fingertip Reticle & Fist Hold Ring
    if (this.trackedHands.length) {
      const h = this.trackedHands[0];

      // Index fingertip targeting reticle when in Air Mouse mode
      if (st.activeGesture === "SANAL FARE") {
        const tip = h.pts[8];
        ctx.strokeStyle = "rgba(0, 229, 255, 0.35)";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 15, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = "#00ffd5";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 15, 0, Math.PI * 2);
        ctx.moveTo(tip.x - 22, tip.y); ctx.lineTo(tip.x - 9, tip.y);
        ctx.moveTo(tip.x + 9, tip.y); ctx.lineTo(tip.x + 22, tip.y);
        ctx.moveTo(tip.x, tip.y - 22); ctx.lineTo(tip.x, tip.y - 9);
        ctx.moveTo(tip.x, tip.y + 9); ctx.lineTo(tip.x, tip.y + 22);
        ctx.stroke();
      }

      // Fist Hold Radial Charge Ring for Play / Pause
      if (st.fistProgress > 0.04) {
        ctx.strokeStyle = "rgba(255, 185, 0, 0.25)";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(h.palmX, h.palmY, 44, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = "#ffb900";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(h.palmX, h.palmY, 44, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * st.fistProgress);
        ctx.stroke();
      }

      // Floating Stark gesture pill above hand
      const tagX = h.palmX;
      const tagY = Math.max(82, h.palmY - h.handSize * 1.15);
      ctx.font = '700 12px "Orbitron", "JetBrains Mono", monospace';
      const label = st.activeGesture;
      const tw = ctx.measureText(label).width + 24;
      ctx.fillStyle = "rgba(3, 14, 28, 0.85)";
      ctx.strokeStyle = "rgba(0, 229, 255, 0.85)";
      ctx.lineWidth = 1.4;
      ctx.fillRect(tagX - tw / 2, tagY - 14, tw, 24);
      ctx.strokeRect(tagX - tw / 2, tagY - 14, tw, 24);
      ctx.fillStyle = "#e8f9ff";
      ctx.textAlign = "center";
      ctx.fillText(label, tagX, tagY + 2);
    }

    // 3. Large Fading Central HUD Action Confirmation Toast
    if (st.toastText && now < st.toastUntilMs) {
      const rem = (st.toastUntilMs - now) / 1000;
      const alpha = Math.min(1, rem * 2.2);
      const cy = 112;
      ctx.font = '700 18px "Orbitron", sans-serif';
      const tw = ctx.measureText(st.toastText).width + 44;
      ctx.fillStyle = `rgba(3, 14, 28, ${0.86 * alpha})`;
      ctx.strokeStyle = `rgba(${st.toastRgb}, ${0.95 * alpha})`;
      ctx.lineWidth = 2;
      ctx.fillRect(this.w / 2 - tw / 2, cy - 22, tw, 42);
      ctx.strokeRect(this.w / 2 - tw / 2, cy - 22, tw, 42);
      ctx.fillStyle = `rgba(${st.toastRgb}, ${alpha})`;
      ctx.textAlign = "center";
      ctx.fillText(st.toastText, this.w / 2, cy + 6);
    }

    ctx.restore();
  }

  _wrapCanvasLines(ctx, text, maxWidth, maxLines) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = "";
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width <= maxWidth) {
        cur = test;
      } else {
        if (cur) lines.push(cur);
        cur = w;
        if (lines.length >= maxLines - 1) break;
      }
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    if (lines.length === maxLines && words.length > 0) {
      const joined = lines.join(" ");
      if (joined.length < text.length - 3) {
        lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, "") + "...";
      }
    }
    return lines;
  }

  _drawStarkCardBox(ctx, x, y, w, h, rgb, alpha, isFocused) {
    // Glass translucent dark panel (keeps Turkish headlines crystal-clear over live webcam)
    ctx.fillStyle = `rgba(3, 16, 30, ${(isFocused ? 0.84 : 0.62) * alpha})`;
    ctx.fillRect(x, y, w, h);

    // Subtle top Stark telemetry header strip
    ctx.fillStyle = `rgba(${rgb}, ${(isFocused ? 0.16 : 0.09) * alpha})`;
    ctx.fillRect(x, y, w, 34);

    // Outer neon border
    ctx.strokeStyle = `rgba(${rgb}, ${(isFocused ? 0.92 : 0.45) * alpha})`;
    ctx.lineWidth = isFocused ? 2 : 1.2;
    ctx.strokeRect(x, y, w, h);

    // Crisp Stark L-corner brackets on focused/expanded cards
    if (isFocused) {
      const c = 18;
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 * alpha})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x, y + c); ctx.lineTo(x, y); ctx.lineTo(x + c, y);
      ctx.moveTo(x + w - c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + c);
      ctx.moveTo(x, y + h - c); ctx.lineTo(x, y + h); ctx.lineTo(x + c, y + h);
      ctx.moveTo(x + w - c, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - c);
      ctx.stroke();
    }
  }

  _drawNewsWall(now) {
    const ctx = this.ctx;
    const ns = this.newsState;
    ns.cardRects = [];
    ns.airButtons = [];

    ctx.save();

    // Loading or Empty State
    if (ns.loading || !ns.items.length) {
      const bw = Math.min(460, this.w * 0.72);
      const bh = 130;
      const bx = (this.w - bw) / 2;
      const by = (this.h - bh) / 2;
      this._drawStarkCardBox(ctx, bx, by, bw, bh, "0, 229, 255", 1, true);
      ctx.textAlign = "center";
      ctx.font = '700 14px "Orbitron", sans-serif';
      ctx.fillStyle = "#00e5ff";
      ctx.fillText(ns.loading ? "CANLI TÜRKİYE HABERLERİ ÇEKİLİYOR..." : "HABER AKIŞINA ULAŞILAMADI", this.w / 2, by + 64);
      ctx.font = '500 12px "JetBrains Mono", monospace';
      ctx.fillStyle = "rgba(220, 248, 255, 0.78)";
      ctx.fillText(ns.loading ? "STARK VERİ BAĞLANTISI SENKRONİZE EDİLİYOR" : (ns.error || "YENİLE butonuna dokunun"), this.w / 2, by + 94);
      ctx.restore();
      return;
    }

    const total = ns.items.length;
    const centerIdx = Math.round(ns.scrollPos);
    const baseW = Math.min(420, Math.max(300, this.w * 0.30));
    const baseH = Math.min(390, Math.max(295, this.h * 0.50));

    // 1. Draw Curved 3D Holographic Illustrated Carousel Cards (back-to-front)
    const renderOrder = [];
    for (let i = 0; i < total; i++) {
      const dist = i - ns.scrollPos;
      if (Math.abs(dist) <= 2.6) renderOrder.push({ idx: i, dist });
    }
    renderOrder.sort((a, b) => Math.abs(b.dist) - Math.abs(a.dist));

    const bgFade = ns.expandedIdx >= 0 ? 0.20 : 1.0;

    for (const entry of renderOrder) {
      const { idx, dist } = entry;
      if (ns.expandedIdx === idx) continue;
      const item = ns.items[idx];
      const absD = Math.abs(dist);
      const scale = Math.max(0.64, 1 - absD * 0.18);
      const cw = baseW * scale;
      const ch = baseH * scale;
      const cx = this.w * 0.5 + dist * (baseW * 0.90);
      const cy = this.h * 0.49 + absD * 22;
      const x = cx - cw / 2;
      const y = cy - ch / 2;
      const alpha = Math.max(0.24, 1 - absD * 0.30) * bgFade;
      const isCenter = idx === centerIdx && ns.expandedIdx < 0;
      const rgb = isCenter ? "0, 229, 255" : "0, 180, 220";

      this._drawStarkCardBox(ctx, x, y, cw, ch, rgb, alpha, isCenter);
      ns.cardRects.push({ idx, x, y, w: cw, h: ch });

      // Top Header: Live Dot + Source + Index/Time
      ctx.fillStyle = isCenter ? `rgba(255, 185, 0, ${alpha})` : `rgba(0, 229, 255, ${alpha})`;
      ctx.beginPath();
      ctx.arc(x + 15, y + 17, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = `700 ${Math.round(10 * scale + 1)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = `rgba(0, 255, 213, ${0.95 * alpha})`;
      ctx.textAlign = "left";
      ctx.fillText((item.source || "HABER").toUpperCase().slice(0, 20), x + 26, y + 21);

      ctx.textAlign = "right";
      ctx.fillStyle = `rgba(255, 200, 70, ${0.92 * alpha})`;
      ctx.fillText(`${item.time_label || "GÜNCEL"} · ${String(idx + 1).padStart(2, "0")}/${String(total).padStart(2, "0")}`, x + cw - 12, y + 21);

      // News Photo Banner (top ~42% below header)
      const imgY = y + 34;
      const imgH = Math.round(ch * 0.42);
      const imgObj = this._getNewsImage(item.image);
      if (imgObj) {
        this._drawCoverImage(ctx, imgObj, x + 2, imgY, cw - 4, imgH, alpha * 0.94);
        // Sleek Stark holographic bottom gradient so photo blends cleanly into headline glass
        const grad = ctx.createLinearGradient(0, imgY + imgH - 42, 0, imgY + imgH);
        grad.addColorStop(0, "rgba(3, 16, 30, 0)");
        grad.addColorStop(1, `rgba(3, 16, 30, ${0.92 * alpha})`);
        ctx.fillStyle = grad;
        ctx.fillRect(x + 2, imgY + imgH - 42, cw - 4, 42);
      } else {
        // Subtle holographic grid placeholder while photo loads
        ctx.fillStyle = `rgba(0, 42, 68, ${0.42 * alpha})`;
        ctx.fillRect(x + 2, imgY, cw - 4, imgH);
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillStyle = `rgba(0, 229, 255, ${0.48 * alpha})`;
        ctx.textAlign = "center";
        ctx.fillText(item.image ? "GÖRSEL YÜKLENİYOR..." : "STARK HABER AKIŞI", cx, imgY + imgH / 2 + 4);
      }

      // Thin glowing divider under photo
      ctx.strokeStyle = `rgba(${rgb}, ${0.35 * alpha})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 2, imgY + imgH);
      ctx.lineTo(x + cw - 2, imgY + imgH);
      ctx.stroke();

      // Headline below photo
      const headFontPx = Math.round(16.5 * scale + 2);
      ctx.font = `700 ${headFontPx}px "Rajdhani", "Segoe UI", sans-serif`;
      ctx.fillStyle = `rgba(240, 252, 255, ${0.98 * alpha})`;
      ctx.textAlign = "left";
      const headLines = this._wrapCanvasLines(ctx, item.title, cw - 26, 3);
      let ty = imgY + imgH + headFontPx + 8;
      for (const ln of headLines) {
        ctx.fillText(ln, x + 13, ty);
        ty += headFontPx * 1.22;
      }

      // Brief summary preview if room remains
      if (item.summary && ty < y + ch - 34) {
        const sumFontPx = Math.round(11.5 * scale + 1);
        ctx.font = `500 ${sumFontPx}px "Rajdhani", "Segoe UI", sans-serif`;
        ctx.fillStyle = `rgba(176, 222, 238, ${0.84 * alpha})`;
        const sumLines = this._wrapCanvasLines(ctx, item.summary, cw - 26, 2);
        let sy = ty + 4;
        for (const ln of sumLines) {
          if (sy > y + ch - 26) break;
          ctx.fillText(ln, x + 13, sy);
          sy += sumFontPx * 1.24;
        }
      }

      // Bottom interactive hint on Center Card
      if (isCenter) {
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillStyle = "rgba(255, 195, 0, 0.94)";
        ctx.textAlign = "center";
        ctx.fillText("TIKLA / ÇİMDİKLE VEYA İKİ ELLE AÇ → DETAYLARI OKU", cx, y + ch - 11);
      }
    }

    // 2. Bottom Holographic Carousel Progress Dots
    if (ns.expandedIdx < 0) {
      const dotGap = 16;
      const startX = this.w / 2 - ((total - 1) * dotGap) / 2;
      const dotY = this.h * 0.49 + baseH * 0.5 + 26;
      for (let i = 0; i < total; i++) {
        const active = i === centerIdx;
        ctx.fillStyle = active ? "#00ffd5" : "rgba(0, 229, 255, 0.32)";
        ctx.beginPath();
        ctx.arc(startX + i * dotGap, dotY, active ? 5 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. EXPANDED / ZOOMED SCROLLABLE NEWS DETAIL READER
    ns.expandedRect = null;
    if (ns.expandedIdx >= 0 && ns.items[ns.expandedIdx]) {
      const item = ns.items[ns.expandedIdx];
      const sc = ns.expandScale;
      const ew = Math.min(this.w * 0.92, Math.max(440, 480 * sc));
      const eh = Math.min(this.h * 0.84, Math.max(360, 355 * sc));
      const ex = this.w / 2 - ew / 2;
      const ey = this.h * 0.49 - eh / 2;
      ns.expandedRect = { x: ex, y: ey, w: ew, h: eh };

      this._drawStarkCardBox(ctx, ex, ey, ew, eh, "0, 229, 255", 1.0, true);

      // Draw 4 interactive Corner Resize Handles (glow GOLD when hand approaches or grabs!)
      const cornerPts = [
        [ex, ey],
        [ex + ew, ey],
        [ex, ey + eh],
        [ex + ew, ey + eh],
      ];
      for (let ci = 0; ci < 4; ci++) {
        const [cx, cy] = cornerPts[ci];
        const activeCorner = !!ns.twoHandZoom || ns.grabbedCorners.includes(ci);
        ctx.strokeStyle = activeCorner ? "#ffb900" : "rgba(0, 229, 255, 0.55)";
        ctx.lineWidth = activeCorner ? 2.6 : 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, activeCorner ? 13 : 8, 0, Math.PI * 2);
        ctx.stroke();
        if (activeCorner) {
          ctx.fillStyle = "rgba(255, 185, 0, 0.28)";
          ctx.fill();
        }
      }

      // Pinned Top Briefing Header (36px)
      ctx.fillStyle = "#ffb900";
      ctx.beginPath();
      ctx.arc(ex + 18, ey + 17, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '700 11.5px "Orbitron", "JetBrains Mono", monospace';
      ctx.fillStyle = "#00ffd5";
      ctx.textAlign = "left";
      ctx.fillText(`${(item.source || "TÜRKİYE").toUpperCase()} // ${ns.topicLabel}`, ex + 32, ey + 21);

      ctx.textAlign = "right";
      ctx.fillStyle = "#ffb900";
      ctx.fillText(`ZOOM %${Math.round(sc * 100)} · ${item.time_label || "GÜNCEL"}`, ex + ew - 16, ey + 21);

      // Clipped Scrollable Article Viewport (between top 36px header and bottom 64px action bar)
      const viewTop = ey + 38;
      const viewBottom = ey + eh - 66;
      const viewH = Math.max(120, viewBottom - viewTop);
      const padX = 22;
      const contentW = ew - padX * 2 - 14; // reserve 14px for glowing Stark scrollbar

      ctx.save();
      ctx.beginPath();
      ctx.rect(ex + 4, viewTop, ew - 8, viewH);
      ctx.clip();

      let curY = viewTop + 10 - ns.detailScrollY;

      // 3a. High-Res Hero Photo inside scrollable article
      const heroImg = this._getNewsImage(item.image);
      const heroH = Math.min(260, Math.round(contentW * 0.46));
      if (heroImg) {
        this._drawCoverImage(ctx, heroImg, ex + padX, curY, contentW, heroH, 0.98);
        ctx.strokeStyle = "rgba(0, 229, 255, 0.55)";
        ctx.lineWidth = 1.4;
        ctx.strokeRect(ex + padX, curY, contentW, heroH);
        curY += heroH + 18;
      } else if (item.image) {
        ctx.fillStyle = "rgba(0, 42, 68, 0.45)";
        ctx.fillRect(ex + padX, curY, contentW, Math.round(heroH * 0.7));
        curY += Math.round(heroH * 0.7) + 16;
      }

      // 3b. Full Uncut Headline
      const hPx = Math.round(Math.min(30, Math.max(20, 17 * sc)));
      ctx.font = `700 ${hPx}px "Rajdhani", "Segoe UI", sans-serif`;
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "left";
      const hLines = this._wrapCanvasLines(ctx, item.title, contentW, 8);
      curY += hPx * 0.9;
      for (const ln of hLines) {
        ctx.fillText(ln, ex + padX, curY);
        curY += hPx * 1.24;
      }

      // Glowing cyan divider
      ctx.strokeStyle = "rgba(0, 229, 255, 0.48)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ex + padX, curY + 2);
      ctx.lineTo(ex + padX + contentW, curY + 2);
      ctx.stroke();
      curY += 22;

      // 3c. Lead Summary + Full Multi-Paragraph Article Details
      const bPx = Math.round(Math.min(20, Math.max(15, 12.5 * sc)));
      const paragraphs = [];
      if (item.summary && item.summary.length > 15) {
        paragraphs.push({ text: item.summary, lead: true });
      }
      if (Array.isArray(item.detailParagraphs) && item.detailParagraphs.length) {
        const leadNorm = (item.summary || "").toLowerCase().slice(0, 40);
        for (const p of item.detailParagraphs) {
          if (leadNorm && p.toLowerCase().startsWith(leadNorm)) continue;
          paragraphs.push({ text: p, lead: false });
        }
      } else if (ns.detailLoading) {
        paragraphs.push({ text: "Haberin tam metni ve detayları çekiliyor...", lead: false, dim: true });
      } else if (!paragraphs.length) {
        paragraphs.push({
          text: `${item.source || "Türkiye basını"} tarafından yayınlanan güncel gelişme. Tam haber sayfası için aşağıdaki "TARAYICIDA AÇ" butonuna dokunabilirsiniz.`,
          lead: false,
        });
      }

      for (const p of paragraphs) {
        ctx.font = `${p.lead ? "600" : "500"} ${bPx}px "Rajdhani", "Segoe UI", sans-serif`;
        ctx.fillStyle = p.dim ? "rgba(0, 229, 255, 0.78)" : p.lead ? "#e8fbff" : "#bfe7f5";
        const pLines = this._wrapCanvasLines(ctx, p.text, contentW, 30);
        for (const ln of pLines) {
          if (curY >= viewTop - 30 && curY <= viewBottom + 30) {
            ctx.fillText(ln, ex + padX, curY);
          }
          curY += bPx * 1.36;
        }
        curY += 12;
      }

      const totalContentH = (curY + ns.detailScrollY) - (viewTop + 10) + 18;
      ns.detailMaxScroll = Math.max(0, totalContentH - viewH);
      if (ns.detailTargetScrollY > ns.detailMaxScroll) ns.detailTargetScrollY = ns.detailMaxScroll;

      ctx.restore();

      // 3d. Glowing Right-Edge Stark Scrollbar (when content overflows!)
      if (ns.detailMaxScroll > 4) {
        const trackX = ex + ew - 14;
        const trackY = viewTop + 8;
        const trackH = viewH - 16;
        ctx.fillStyle = "rgba(0, 229, 255, 0.14)";
        ctx.fillRect(trackX, trackY, 5, trackH);

        const thumbRatio = Math.max(0.14, Math.min(1, viewH / (viewH + ns.detailMaxScroll)));
        const thumbH = Math.max(28, trackH * thumbRatio);
        const scrollFrac = ns.detailScrollY / ns.detailMaxScroll;
        const thumbY = trackY + (trackH - thumbH) * scrollFrac;
        ctx.fillStyle = "#00ffd5";
        ctx.fillRect(trackX - 1, thumbY, 7, thumbH);

        if (ns.detailScrollY < 16) {
          ctx.font = '700 10px "JetBrains Mono", monospace';
          ctx.fillStyle = "rgba(255, 195, 0, 0.9)";
          ctx.textAlign = "right";
          ctx.fillText("↓ ÇİMDİK TUT & YUKARI ÇEKEREK VEYA TEKERLEKLE OKUYUN", ex + ew - 24, viewBottom - 6);
        }
      }

      // 3e. Pinned Bottom Separator & 3 Taller, Easy-to-Pinch Holographic Action Buttons
      ctx.strokeStyle = "rgba(0, 229, 255, 0.30)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ex + 12, viewBottom + 2);
      ctx.lineTo(ex + ew - 12, viewBottom + 2);
      ctx.stroke();

      const btnH = 42;
      const btnY = ey + eh - btnH - 12;
      const gap = 14;
      const defs = [
        { id: "speak", label: "SESLİ OKU", rgb: "255, 185, 0" },
        { id: "open", label: "TARAYICIDA AÇ", rgb: "0, 255, 166" },
        { id: "close", label: "✕ KAPAT", rgb: "0, 229, 255" },
      ];
      const btnW = Math.min(180, (ew - 44 - gap * 2) / 3);
      const totalBW = btnW * 3 + gap * 2;
      let bx = ex + (ew - totalBW) / 2;

      for (const d of defs) {
        const isHov = ns.hoveredBtnId === d.id;
        ctx.fillStyle = isHov ? `rgba(${d.rgb}, 0.42)` : `rgba(${d.rgb}, 0.16)`;
        ctx.strokeStyle = `rgba(${d.rgb}, ${isHov ? 1.0 : 0.82})`;
        ctx.lineWidth = isHov ? 2.6 : 1.5;
        ctx.fillRect(bx, btnY, btnW, btnH);
        ctx.strokeRect(bx, btnY, btnW, btnH);

        ctx.font = '700 12px "Orbitron", "JetBrains Mono", monospace';
        ctx.fillStyle = isHov ? "#ffffff" : `rgba(${d.rgb}, 0.98)`;
        ctx.textAlign = "center";
        ctx.fillText(d.label, bx + btnW / 2, btnY + 25);

        ns.airButtons.push({ id: d.id, x: bx, y: btnY, w: btnW, h: btnH });
        bx += btnW + gap;
      }
    }

    // 4. Two-Hand Zoom Measuring Caliper Line
    if (ns.twoHandZoom && this.trackedHands.length === 2) {
      const h0 = this.trackedHands[0];
      const h1 = this.trackedHands[1];
      ctx.strokeStyle = "rgba(255, 185, 0, 0.85)";
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(h0.pinchX, h0.pinchY);
      ctx.lineTo(h1.pinchX, h1.pinchY);
      ctx.stroke();
      ctx.setLineDash([]);
      const mx = (h0.pinchX + h1.pinchX) / 2;
      const my = (h0.pinchY + h1.pinchY) / 2 - 14;
      ctx.font = '700 12px "Orbitron", monospace';
      ctx.fillStyle = "#ffb900";
      ctx.textAlign = "center";
      ctx.fillText(`ZOOM %${Math.round(ns.expandScale * 100)}`, mx, my);
    }

    // 5. Fist Hold Close Progress Ring
    if (ns.fistProgress > 0.04 && this.trackedHands.length) {
      const h = this.trackedHands[0];
      ctx.strokeStyle = "#ffb900";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(h.palmX, h.palmY, 42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ns.fistProgress);
      ctx.stroke();
    }

    // 6. Central HUD Toast
    const st = this.pcState;
    if (st.toastText && now < st.toastUntilMs) {
      const rem = (st.toastUntilMs - now) / 1000;
      const alpha = Math.min(1, rem * 2.2);
      const cy = 104;
      ctx.font = '700 16px "Orbitron", sans-serif';
      const tw = ctx.measureText(st.toastText).width + 38;
      ctx.fillStyle = `rgba(3, 14, 28, ${0.86 * alpha})`;
      ctx.strokeStyle = `rgba(${st.toastRgb}, ${0.95 * alpha})`;
      ctx.lineWidth = 1.8;
      ctx.fillRect(this.w / 2 - tw / 2, cy - 20, tw, 38);
      ctx.strokeRect(this.w / 2 - tw / 2, cy - 20, tw, 38);
      ctx.fillStyle = `rgba(${st.toastRgb}, ${alpha})`;
      ctx.textAlign = "center";
      ctx.fillText(st.toastText, this.w / 2, cy + 5);
    }

    ctx.restore();
  }

  _drawSparkline(ctx, pts, x, y, w, h, rgb, alpha = 1) {
    if (!Array.isArray(pts) || pts.length < 2) return;
    const minV = Math.min(...pts);
    const maxV = Math.max(...pts);
    const span = maxV - minV || 1;
    const coords = pts.map((v, i) => ({
      px: x + (i / (pts.length - 1)) * w,
      py: y + h - ((v - minV) / span) * (h - 10) - 5,
    }));

    // Translucent area fill
    ctx.beginPath();
    ctx.moveTo(coords[0].px, y + h);
    for (const c of coords) ctx.lineTo(c.px, c.py);
    ctx.lineTo(coords[coords.length - 1].px, y + h);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, `rgba(${rgb}, ${0.30 * alpha})`);
    grad.addColorStop(1, `rgba(${rgb}, 0.01)`);
    ctx.fillStyle = grad;
    ctx.fill();

    // Fast 2-pass neon line glow (zero shadowBlur!)
    ctx.beginPath();
    ctx.moveTo(coords[0].px, coords[0].py);
    for (let i = 1; i < coords.length; i++) ctx.lineTo(coords[i].px, coords[i].py);
    ctx.strokeStyle = `rgba(${rgb}, ${0.28 * alpha})`;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = `rgba(${rgb}, ${0.98 * alpha})`;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Glowing live end dot
    const last = coords[coords.length - 1];
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.beginPath();
    ctx.arc(last.px, last.py, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawHudToast(ctx, now) {
    const st = this.pcState;
    if (st.toastText && now < st.toastUntilMs) {
      const rem = (st.toastUntilMs - now) / 1000;
      const alpha = Math.min(1, rem * 2.2);
      const cy = 104;
      ctx.font = '700 16px "Orbitron", sans-serif';
      const tw = ctx.measureText(st.toastText).width + 38;
      ctx.fillStyle = `rgba(3, 14, 28, ${0.88 * alpha})`;
      ctx.strokeStyle = `rgba(${st.toastRgb}, ${0.95 * alpha})`;
      ctx.lineWidth = 1.8;
      ctx.fillRect(this.w / 2 - tw / 2, cy - 20, tw, 38);
      ctx.strokeRect(this.w / 2 - tw / 2, cy - 20, tw, 38);
      ctx.fillStyle = `rgba(${st.toastRgb}, ${alpha})`;
      ctx.textAlign = "center";
      ctx.fillText(st.toastText, this.w / 2, cy + 5);
    }
  }

  _drawFinanceWall(now) {
    const ctx = this.ctx;
    const fs = this.finState;
    fs.cardRects = [];
    fs.airButtons = [];
    fs.expandedRect = null;

    ctx.save();
    if (fs.loading || !fs.items.length) {
      const bw = Math.min(460, this.w * 0.72);
      const bh = 130;
      const bx = (this.w - bw) / 2;
      const by = (this.h - bh) / 2;
      this._drawStarkCardBox(ctx, bx, by, bw, bh, "0, 255, 166", 1, true);
      ctx.textAlign = "center";
      ctx.font = '700 14px "Orbitron", sans-serif';
      ctx.fillStyle = "#00ffa6";
      ctx.fillText(fs.loading ? "CANLI PİYASA VERİLERİ ÇEKİLİYOR..." : "PİYASA VERİSİ ALINAMADI", this.w / 2, by + 64);
      ctx.font = '500 12px "JetBrains Mono", monospace';
      ctx.fillStyle = "rgba(220, 248, 255, 0.78)";
      ctx.fillText(fs.loading ? "DÖVİZ • ALTIN • BIST 100 • KRİPTO" : (fs.error || "YENİLE butonuna basın"), this.w / 2, by + 94);
      ctx.restore();
      return;
    }

    const total = fs.items.length;
    const centerIdx = Math.round(fs.scrollPos);
    const baseW = Math.min(400, Math.max(290, this.w * 0.28));
    const baseH = Math.min(340, Math.max(260, this.h * 0.44));

    const order = [];
    for (let i = 0; i < total; i++) {
      const dist = i - fs.scrollPos;
      if (Math.abs(dist) <= 2.6) order.push({ idx: i, dist });
    }
    order.sort((a, b) => Math.abs(b.dist) - Math.abs(a.dist));
    const bgFade = fs.expandedIdx >= 0 ? 0.18 : 1.0;

    for (const entry of order) {
      const { idx, dist } = entry;
      if (fs.expandedIdx === idx) continue;
      const item = fs.items[idx];
      const absD = Math.abs(dist);
      const scale = Math.max(0.64, 1 - absD * 0.18);
      const cw = baseW * scale;
      const ch = baseH * scale;
      const cx = this.w * 0.5 + dist * (baseW * 0.90);
      const cy = this.h * 0.49 + absD * 22;
      const x = cx - cw / 2;
      const y = cy - ch / 2;
      const alpha = Math.max(0.24, 1 - absD * 0.30) * bgFade;
      const isCenter = idx === centerIdx && fs.expandedIdx < 0;
      const isUp = item.change_pct >= 0;
      const trendRgb = isUp ? "0, 255, 166" : "255, 72, 106";
      const frameRgb = isCenter ? trendRgb : "0, 195, 235";

      this._drawStarkCardBox(ctx, x, y, cw, ch, frameRgb, alpha, isCenter);
      fs.cardRects.push({ idx, x, y, w: cw, h: ch });

      // Header: Category + Code + Updated Time
      ctx.font = `700 ${Math.round(10.5 * scale + 1)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = `rgba(${trendRgb}, ${0.95 * alpha})`;
      ctx.textAlign = "left";
      ctx.fillText(`${item.category} // ${item.code}`, x + 14, y + 21);

      ctx.textAlign = "right";
      ctx.fillStyle = `rgba(220, 248, 255, ${0.8 * alpha})`;
      ctx.fillText(`${fs.updated || "CANLI"} · ${String(idx + 1).padStart(2, "0")}/${String(total).padStart(2, "0")}`, x + cw - 12, y + 21);

      // Asset Name
      ctx.font = `700 ${Math.round(18 * scale + 2)}px "Orbitron", sans-serif`;
      ctx.fillStyle = `rgba(235, 251, 255, ${0.96 * alpha})`;
      ctx.textAlign = "left";
      ctx.fillText(item.name, x + 16, y + 66);

      // Giant Live Price
      ctx.font = `900 ${Math.round(30 * scale + 4)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.fillText(item.price_str, x + 16, y + 108);

      // Trend % Change Pill
      const arrow = isUp ? "▲ +" : "▼ ";
      const chgTxt = `${arrow}${item.change_pct.toFixed(2)}% (5G)`;
      ctx.font = `700 ${Math.round(12 * scale + 1)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = `rgba(${trendRgb}, ${0.98 * alpha})`;
      ctx.fillText(chgTxt, x + 16, y + 132);

      // 5-Day Glowing Sparkline Chart
      const spY = y + Math.round(ch * 0.48);
      const spH = Math.round(ch * 0.36);
      this._drawSparkline(ctx, item.spark, x + 14, spY, cw - 28, spH, trendRgb, alpha);

      if (isCenter) {
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillStyle = "rgba(255, 195, 0, 0.94)";
        ctx.textAlign = "center";
        ctx.fillText("ÇİMDİK DOKUN / TIKLA → BÜYÜK GRAFİK", cx, y + ch - 11);
      }
    }

    // Carousel Dots
    if (fs.expandedIdx < 0) {
      const dotGap = 16;
      const startX = this.w / 2 - ((total - 1) * dotGap) / 2;
      const dotY = this.h * 0.49 + baseH * 0.5 + 26;
      for (let i = 0; i < total; i++) {
        const active = i === centerIdx;
        ctx.fillStyle = active ? "#00ffa6" : "rgba(0, 229, 255, 0.32)";
        ctx.beginPath();
        ctx.arc(startX + i * dotGap, dotY, active ? 5 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Expanded Pro Stark Finance Chart Terminal (1G / 1H / 1A / 6A / 1Y + Axes + Crosshair + Corner Resize!)
    if (fs.expandedIdx >= 0 && fs.items[fs.expandedIdx]) {
      const item = fs.items[fs.expandedIdx];
      const chart = fs.chartCache.get(`${item.code}:${fs.activeRange}`);
      const sc = fs.expandScale;
      const ew = Math.min(this.w * 0.92, Math.max(580, 560 * sc));
      const eh = Math.min(this.h * 0.84, Math.max(440, 390 * sc));
      const ex = this.w / 2 - ew / 2;
      const ey = this.h * 0.49 - eh / 2;
      fs.expandedRect = { x: ex, y: ey, w: ew, h: eh };

      const chgPct = chart ? chart.change_pct : item.change_pct;
      const isUp = chgPct >= 0;
      const trendRgb = isUp ? "0, 255, 166" : "255, 72, 106";
      this._drawStarkCardBox(ctx, ex, ey, ew, eh, trendRgb, 1.0, true);

      // 4 Corner Grab Handles
      const corners = [[ex, ey], [ex + ew, ey], [ex, ey + eh], [ex + ew, ey + eh]];
      for (let ci = 0; ci < 4; ci++) {
        const [cx, cy] = corners[ci];
        const act = !!fs.twoHandZoom || fs.grabbedCorners.includes(ci);
        ctx.strokeStyle = act ? "#ffb900" : "rgba(0, 229, 255, 0.55)";
        ctx.lineWidth = act ? 2.6 : 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, act ? 13 : 8, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Header Bar
      ctx.font = '700 12px "Orbitron", monospace';
      ctx.fillStyle = `rgb(${trendRgb})`;
      ctx.textAlign = "left";
      ctx.fillText(`STARK FİNANS // ${item.name} (${item.code})`, ex + 18, ey + 21);

      ctx.textAlign = "right";
      ctx.fillStyle = "#ffb900";
      const rngLbl = chart ? chart.range_label : "HAFTALIK";
      ctx.fillText(`${rngLbl} · BOYUT %${Math.round(sc * 100)} · ${fs.updated || "CANLI"}`, ex + ew - 16, ey + 21);

      // Left: Giant Price + % & Absolute Change  |  Right: 5 Timeframe Selector Pills (1G 1H 1A 6A 1Y)
      ctx.font = `900 ${Math.round(Math.min(40, 28 * sc))}px "JetBrains Mono", monospace`;
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "left";
      ctx.fillText(chart?.price_str || item.price_str, ex + 22, ey + 78);

      ctx.font = '700 13.5px "JetBrains Mono", monospace';
      ctx.fillStyle = `rgb(${trendRgb})`;
      const absTxt = chart?.change_abs_str ? ` (${chart.change_abs_str})` : "";
      ctx.fillText(`${isUp ? "▲ +" : "▼ "}${chgPct.toFixed(2)}%${absTxt}  ·  ${rngLbl}`, ex + 22, ey + 100);

      // 5 Timeframe Pills on top-right of panel (clickable by BOTH hand pinch & mouse!)
      const ranges = [
        { k: "1d", lbl: "1G" },
        { k: "5d", lbl: "1H" },
        { k: "1mo", lbl: "1A" },
        { k: "6mo", lbl: "6A" },
        { k: "1y", lbl: "1Y" },
      ];
      const pillW = 48;
      const pillH = 30;
      const pillGap = 7;
      const pillsTotalW = ranges.length * pillW + (ranges.length - 1) * pillGap;
      let px = ex + ew - 22 - pillsTotalW;
      const py = ey + 50;
      for (const r of ranges) {
        const bId = `range:${r.k}`;
        const isActive = fs.activeRange === r.k;
        const isHov = fs.hoveredBtnId === bId;
        ctx.fillStyle = isHov
          ? "rgba(255, 185, 0, 0.38)"
          : isActive
            ? `rgba(${trendRgb}, 0.28)`
            : "rgba(3, 20, 38, 0.85)";
        ctx.strokeStyle = isHov
          ? "#ffb900"
          : isActive
            ? `rgb(${trendRgb})`
            : "rgba(0, 229, 255, 0.42)";
        ctx.lineWidth = isActive || isHov ? 2 : 1.2;
        ctx.fillRect(px, py, pillW, pillH);
        ctx.strokeRect(px, py, pillW, pillH);

        ctx.font = '700 11.5px "Orbitron", monospace';
        ctx.fillStyle = isActive || isHov ? "#ffffff" : "rgba(200, 240, 255, 0.85)";
        ctx.textAlign = "center";
        ctx.fillText(r.lbl, px + pillW / 2, py + 19);

        fs.airButtons.push({ id: bId, x: px, y: py, w: pillW, h: pillH, pad: 8 });
        px += pillW + pillGap;
      }

      // 4 Stark KPI Telemetry Boxes (AÇILIŞ / EN YÜKSEK / EN DÜŞÜK / ORTALAMA)
      const kpiY = ey + 112;
      const kpiH = 40;
      const kpiGap = 10;
      const kpiW = (ew - 44 - kpiGap * 3) / 4;
      const kpis = [
        { lbl: "AÇILIŞ", val: chart?.open_str || item.low_str },
        { lbl: "EN YÜKSEK", val: chart?.high_str || item.high_str },
        { lbl: "EN DÜŞÜK", val: chart?.low_str || item.low_str },
        { lbl: "ORTALAMA", val: chart?.avg_str || item.price_str },
      ];
      for (let ki = 0; ki < 4; ki++) {
        const kx = ex + 22 + ki * (kpiW + kpiGap);
        ctx.fillStyle = "rgba(0, 26, 46, 0.56)";
        ctx.strokeStyle = "rgba(0, 229, 255, 0.24)";
        ctx.lineWidth = 1;
        ctx.fillRect(kx, kpiY, kpiW, kpiH);
        ctx.strokeRect(kx, kpiY, kpiW, kpiH);
        ctx.font = '700 9px "JetBrains Mono", monospace';
        ctx.fillStyle = "rgba(0, 229, 255, 0.78)";
        ctx.textAlign = "left";
        ctx.fillText(kpis[ki].lbl, kx + 8, kpiY + 14);
        ctx.font = '700 12.5px "JetBrains Mono", monospace';
        ctx.fillStyle = "#eaf9ff";
        ctx.fillText(kpis[ki].val, kx + 8, kpiY + 32);
      }

      // Detailed Chart Area with Y-Axis Price Scale, X-Axis Date/Time Labels & Live Crosshair!
      const chX = ex + 22;
      const chY = ey + 164;
      const yAxisW = 86;
      const chW = ew - 44 - yAxisW;
      const chH = Math.max(115, eh - 258);

      const pts = chart?.points?.length >= 2
        ? chart.points
        : (item.spark || []).map((v, idx) => ({ p: v, t: `#${idx + 1}`, s: item.price_str }));
      const vals = pts.map((p) => p.p);
      const minV = vals.length ? Math.min(...vals) : 0;
      const maxV = vals.length ? Math.max(...vals) : 1;
      const span = maxV - minV || 1;
      const unit = chart?.unit || (item.price_str.startsWith("$") ? "$" : item.price_str.startsWith("₺") ? "₺" : "");
      const dec = chart?.dec ?? 2;
      const fmtY = (v) => {
        const s = dec === 0 ? Math.round(v).toLocaleString("tr-TR") : v.toLocaleString("tr-TR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
        return unit === "$" ? `$${s}` : unit === "₺" ? `₺${s}` : s;
      };

      // Horizontal Gridlines + Y-Axis Right Price Labels
      ctx.font = '600 10px "JetBrains Mono", monospace';
      for (let g = 0; g <= 3; g++) {
        const gy = chY + (chH * g) / 3;
        const gVal = maxV - (span * g) / 3;
        ctx.strokeStyle = "rgba(0, 229, 255, 0.16)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 5]);
        ctx.beginPath(); ctx.moveTo(chX, gy); ctx.lineTo(chX + chW, gy); ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = "rgba(182, 228, 244, 0.85)";
        ctx.textAlign = "left";
        ctx.fillText(fmtY(gVal), chX + chW + 8, gy + 3);
      }

      if (fs.chartLoading && !chart) {
        ctx.font = '700 12px "Orbitron", monospace';
        ctx.fillStyle = "#00e5ff";
        ctx.textAlign = "center";
        ctx.fillText("GRAFİK VERİSİ YÜKLENİYOR...", chX + chW / 2, chY + chH / 2);
      } else {
        this._drawSparkline(ctx, vals, chX, chY, chW, chH, trendRgb, 1.0);
      }

      // X-Axis Time/Date Labels along bottom of chart
      if (pts.length >= 2) {
        const xTicks = 5;
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.fillStyle = "rgba(166, 214, 232, 0.82)";
        for (let xi = 0; xi < xTicks; xi++) {
          const pIdx = Math.min(pts.length - 1, Math.round((xi / (xTicks - 1)) * (pts.length - 1)));
          const tx = chX + (pIdx / (pts.length - 1)) * chW;
          ctx.textAlign = xi === 0 ? "left" : xi === xTicks - 1 ? "right" : "center";
          ctx.fillText(pts[pIdx].t, tx, chY + chH + 16);
        }

        // Interactive Crosshair Inspection (Hand Fingertip OR Mouse Pointer!)
        let ptrX = fs.mouseX;
        let ptrY = fs.mouseY;
        if (this.trackedHands.length) {
          const hh = this.trackedHands[0];
          ptrX = hh.isPinching ? hh.pinchX : hh.pts[8].x;
          ptrY = hh.isPinching ? hh.pinchY : hh.pts[8].y;
        }
        if (ptrX >= chX && ptrX <= chX + chW && ptrY >= chY && ptrY <= chY + chH) {
          const frac = (ptrX - chX) / chW;
          const idx = Math.max(0, Math.min(pts.length - 1, Math.round(frac * (pts.length - 1))));
          const pt = pts[idx];
          const nx = chX + (idx / (pts.length - 1)) * chW;
          const ny = chY + chH - ((pt.p - minV) / span) * (chH - 10) - 5;

          // Vertical laser crosshair
          ctx.strokeStyle = "rgba(255, 185, 0, 0.72)";
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 4]);
          ctx.beginPath(); ctx.moveTo(nx, chY); ctx.lineTo(nx, chY + chH); ctx.stroke();
          ctx.setLineDash([]);

          // Glowing target node on curve
          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = "#ffb900";
          ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(nx, ny, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

          // Floating Stark Tooltip Pill
          const tipTxt = `${pt.s}  ·  ${pt.t}`;
          ctx.font = '700 11px "JetBrains Mono", monospace';
          const tw = ctx.measureText(tipTxt).width + 20;
          const tx = Math.max(chX + 4, Math.min(chX + chW - tw - 4, nx - tw / 2));
          const ty = Math.max(chY + 4, ny - 34);
          ctx.fillStyle = "rgba(3, 16, 30, 0.92)";
          ctx.strokeStyle = "#ffb900";
          ctx.lineWidth = 1.4;
          ctx.fillRect(tx, ty, tw, 24);
          ctx.strokeRect(tx, ty, tw, 24);
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "center";
          ctx.fillText(tipTxt, tx + tw / 2, ty + 15);
        }
      }

      // 2 Bottom Action Buttons: SESLİ OKU + ✕ KAPAT
      const btnH = 42;
      const btnY = ey + eh - btnH - 12;
      const gap = 16;
      const btnW = Math.min(190, (ew - 60) / 2);
      const defs = [
        { id: "speak", label: "SESLİ OKU", rgb: "255, 185, 0" },
        { id: "close", label: "✕ KAPAT", rgb: "0, 229, 255" },
      ];
      let bx = ex + (ew - (btnW * 2 + gap)) / 2;
      for (const d of defs) {
        const isHov = fs.hoveredBtnId === d.id;
        ctx.fillStyle = isHov ? `rgba(${d.rgb}, 0.40)` : `rgba(${d.rgb}, 0.16)`;
        ctx.strokeStyle = `rgba(${d.rgb}, ${isHov ? 1.0 : 0.82})`;
        ctx.lineWidth = isHov ? 2.6 : 1.5;
        ctx.fillRect(bx, btnY, btnW, btnH);
        ctx.strokeRect(bx, btnY, btnW, btnH);
        ctx.font = '700 12px "Orbitron", monospace';
        ctx.fillStyle = isHov ? "#ffffff" : `rgba(${d.rgb}, 0.98)`;
        ctx.textAlign = "center";
        ctx.fillText(d.label, bx + btnW / 2, btnY + 25);
        fs.airButtons.push({ id: d.id, x: bx, y: btnY, w: btnW, h: btnH });
        bx += btnW + gap;
      }
    }

    this._drawHudToast(ctx, now);
    ctx.restore();
  }

  _drawBlueprintStrokes(ctx) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of this.drawState.strokes) {
      const pts = s.pts;
      if (!pts.length) continue;
      if (pts.length === 1) {
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, s.width * 0.6, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      // Fast 2-pass neon blueprint glow (10x faster than shadowBlur)
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);

      ctx.strokeStyle = `rgba(${s.rgb}, 0.28)`;
      ctx.lineWidth = s.width * 3.2;
      ctx.stroke();

      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawAirBlueprint(now) {
    const ctx = this.ctx;
    ctx.save();

    // Subtle Stark Blueprint holographic corner frame
    const pad = 28;
    ctx.strokeStyle = "rgba(0, 229, 255, 0.26)";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(pad, 74, this.w - pad * 2, this.h - 156);

    // Draw all neon blueprint strokes
    this._drawBlueprintStrokes(ctx);

    // Fingertip Blueprint Emitter Reticle
    if (this.trackedHands.length) {
      const h = this.trackedHands[0];
      const pt = h.isPinching ? { x: h.pinchX, y: h.pinchY } : h.pts[8];
      const col = h.isPinching ? this.drawState.colorHex : "rgba(0, 229, 255, 0.65)";
      ctx.strokeStyle = col;
      ctx.lineWidth = h.isPinching ? 2.5 : 1.4;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, h.isPinching ? this.drawState.brushWidth + 7 : 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillStyle = col;
      ctx.textAlign = "left";
      ctx.fillText(h.isPinching ? `ÇİZİLİYOR (${Math.round(pt.x)}, ${Math.round(pt.y)})` : "ÇİMDİK YAP → ÇİZ", pt.x + 18, pt.y + 4);
    }

    this._drawHudToast(ctx, now);
    ctx.restore();
  }

  _drawMediaWheel(now) {
    const ctx = this.ctx;
    const ms = this.mediaState;
    ms.airButtons = [];
    const wc = this._mediaWheelCenter();

    ctx.save();

    // 1. Live Now-Playing Header Banner above the Wheel
    const bw = Math.min(540, this.w * 0.78);
    const bx = this.w / 2 - bw / 2;
    const by = Math.max(82, wc.y - wc.r - 108);
    this._drawStarkCardBox(ctx, bx, by, bw, 76, ms.playing ? "0, 255, 166" : "0, 229, 255", 0.96, true);

    ctx.font = '700 10.5px "Orbitron", monospace';
    ctx.fillStyle = ms.playing ? "#00ffa6" : "#00e5ff";
    ctx.textAlign = "left";
    ctx.fillText(`${ms.source} // ${ms.playing ? "ŞİMDİ ÇALINIYOR" : "HAZIR"}`, bx + 16, by + 21);

    ctx.font = '700 19px "Rajdhani", "Segoe UI", sans-serif';
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    const fullTrack = ms.artist && ms.artist !== ms.title ? `${ms.artist} — ${ms.title}` : ms.title;
    ctx.fillText(fullTrack.slice(0, 56), this.w / 2, by + 56);

    // 2. Giant Iron Man 3D Rotary Volume Wheel
    ctx.save();
    ctx.translate(wc.x, wc.y);

    // Subtle dark center disc
    const discGrad = ctx.createRadialGradient(0, 0, wc.r * 0.15, 0, 0, wc.r * 1.18);
    discGrad.addColorStop(0, "rgba(3, 18, 34, 0.86)");
    discGrad.addColorStop(0.75, "rgba(3, 16, 30, 0.68)");
    discGrad.addColorStop(1, "rgba(0, 229, 255, 0)");
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(0, 0, wc.r * 1.18, 0, Math.PI * 2);
    ctx.fill();

    // 36 Segmented LED Volume Ring Ticks
    const ticks = 36;
    const litTicks = Math.round((ms.wheelDisplayLevel / 100) * ticks);
    const activeRing = ms.wheelGrabActive || ms.mouseWheelGrab;
    for (let i = 0; i < ticks; i++) {
      const a = -Math.PI / 2 + (i / ticks) * Math.PI * 2;
      const isLit = i < litTicks;
      const rIn = wc.r - 16;
      const rOut = wc.r + (isLit ? 6 : 1);
      ctx.strokeStyle = isLit
        ? (activeRing ? "#ffb900" : "#00ffd5")
        : "rgba(0, 229, 255, 0.22)";
      ctx.lineWidth = isLit ? 4 : 2.2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
      ctx.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
      ctx.stroke();
    }

    // Rotating Inner Stark Arc Ring
    ctx.save();
    ctx.rotate(ms.wheelAngle);
    ctx.strokeStyle = activeRing ? "rgba(255, 185, 0, 0.92)" : "rgba(0, 229, 255, 0.65)";
    ctx.lineWidth = 2.4;
    ctx.setLineDash([24, 14]);
    ctx.beginPath();
    ctx.arc(0, 0, wc.r - 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Rotary Grab Handle Dot on Ring
    ctx.fillStyle = activeRing ? "#ffb900" : "#00ffd5";
    ctx.beginPath();
    ctx.arc(wc.r - 8, 0, activeRing ? 10 : 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Animated Music Equalizer Bars in Center
    const bars = 9;
    const barW = 8;
    const barGap = 6;
    const eqW = bars * barW + (bars - 1) * barGap;
    for (let i = 0; i < bars; i++) {
      const phase = this.time * (ms.playing ? 7.5 : 1.5) + i * 0.85;
      const h = ms.playing
        ? 14 + Math.abs(Math.sin(phase)) * 34 + ms.pulseEnergy * 18
        : 8 + Math.abs(Math.sin(phase)) * 6;
      const x = -eqW / 2 + i * (barW + barGap);
      ctx.fillStyle = activeRing ? "#ffb900" : (ms.playing ? "#00ffa6" : "#00e5ff");
      ctx.fillRect(x, -h / 2 - 10, barW, h);
    }

    ctx.font = '700 12px "Orbitron", monospace';
    ctx.fillStyle = activeRing ? "#ffb900" : "#d8fbff";
    ctx.textAlign = "center";
    ctx.fillText(activeRing ? "SES ÇARKI AKTİF" : "HALKAYI ÇİMDİKLEYİP ÇEVİR", 0, 36);
    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = "rgba(0, 229, 255, 0.8)";
    ctx.fillText("SAAT YÖNÜ: SES +  |  TERSİ: SES -", 0, 56);
    ctx.restore();

    // 3. Four Giant Easy-to-Pinch Holographic Transport Buttons Below the Wheel
    const btnH = 48;
    const btnY = Math.min(this.h - 134, wc.y + wc.r + 34);
    const gap = 14;
    const defs = [
      { id: "prev", label: "<< ÖNCEKİ", rgb: "0, 229, 255" },
      { id: "play_pause", label: ms.playing ? "|| DURAKLAT" : "▶ OYNAT", rgb: "0, 255, 166" },
      { id: "next", label: "SONRAKİ >>", rgb: "0, 229, 255" },
      { id: "mute", label: "SESSİZ", rgb: "255, 185, 0" },
    ];
    const btnW = Math.min(160, (this.w * 0.82 - gap * 3) / 4);
    const totalW = btnW * 4 + gap * 3;
    let bx2 = this.w / 2 - totalW / 2;

    for (const d of defs) {
      const isHov = ms.hoveredBtnId === d.id;
      ctx.fillStyle = isHov ? `rgba(${d.rgb}, 0.42)` : `rgba(3, 18, 34, 0.82)`;
      ctx.strokeStyle = `rgba(${d.rgb}, ${isHov ? 1.0 : 0.82})`;
      ctx.lineWidth = isHov ? 2.6 : 1.6;
      ctx.fillRect(bx2, btnY, btnW, btnH);
      ctx.strokeRect(bx2, btnY, btnW, btnH);

      ctx.font = '700 12px "Orbitron", monospace';
      ctx.fillStyle = isHov ? "#ffffff" : `rgb(${d.rgb})`;
      ctx.textAlign = "center";
      ctx.fillText(d.label, bx2 + btnW / 2, btnY + 29);

      ms.airButtons.push({ id: d.id, label: d.label, rgb: d.rgb, x: bx2, y: btnY, w: btnW, h: btnH });
      bx2 += btnW + gap;
    }

    this._drawHudToast(ctx, now);
    ctx.restore();
  }

  _drawWxIcon(ctx, kind, cx, cy, r = 24) {
    ctx.save();
    ctx.translate(cx, cy);
    const drawCloud = (ox, oy, s, col = "rgba(0, 229, 255, 0.92)") => {
      ctx.fillStyle = "rgba(6, 36, 58, 0.9)";
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.5, s * 0.09);
      ctx.beginPath();
      ctx.arc(ox - s * 0.42, oy + s * 0.14, s * 0.34, Math.PI * 0.5, Math.PI * 1.5);
      ctx.arc(ox - s * 0.06, oy - s * 0.14, s * 0.44, Math.PI, Math.PI * 1.92);
      ctx.arc(ox + s * 0.44, oy + s * 0.08, s * 0.34, Math.PI * 1.45, Math.PI * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };

    if (kind === "sun" || kind === "partly") {
      const sx = kind === "partly" ? -r * 0.25 : 0;
      const sy = kind === "partly" ? -r * 0.22 : 0;
      const sr = kind === "partly" ? r * 0.44 : r * 0.52;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(this.time * 0.35);
      ctx.strokeStyle = "rgba(255, 195, 0, 0.85)";
      ctx.lineWidth = Math.max(1.6, r * 0.08);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (sr * 1.25), Math.sin(a) * (sr * 1.25));
        ctx.lineTo(Math.cos(a) * (sr * 1.72), Math.sin(a) * (sr * 1.72));
        ctx.stroke();
      }
      ctx.fillStyle = "#ffb900";
      ctx.beginPath();
      ctx.arc(0, 0, sr, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (kind === "partly") drawCloud(r * 0.12, r * 0.20, r * 0.72);
    } else if (kind === "moon") {
      ctx.fillStyle = "#00ffd5";
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.62, 0.25 * Math.PI, 1.85 * Math.PI);
      ctx.arc(r * 0.24, -r * 0.12, r * 0.48, 1.75 * Math.PI, 0.35 * Math.PI, true);
      ctx.closePath();
      ctx.fill();
    } else if (kind === "rain") {
      drawCloud(0, -r * 0.14, r * 0.78);
      ctx.strokeStyle = "#00e5ff";
      ctx.lineWidth = Math.max(1.5, r * 0.08);
      const dropShift = (this.time * 24) % 10;
      for (let i = -1; i <= 1; i++) {
        const dx = i * r * 0.34;
        const dy = r * 0.28 + ((dropShift + (i + 1) * 3.3) % 10);
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        ctx.lineTo(dx - r * 0.10, dy + r * 0.28);
        ctx.stroke();
      }
    } else if (kind === "snow") {
      drawCloud(0, -r * 0.14, r * 0.78, "#d8fbff");
      ctx.fillStyle = "#ffffff";
      const fall = (this.time * 16) % 12;
      for (let i = -1; i <= 1; i++) {
        const dx = i * r * 0.34 + Math.sin(this.time * 3 + i) * 3;
        const dy = r * 0.30 + ((fall + (i + 1) * 4) % 12);
        ctx.beginPath();
        ctx.arc(dx, dy, Math.max(2, r * 0.09), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === "storm") {
      drawCloud(0, -r * 0.16, r * 0.78, "#ffb900");
      ctx.fillStyle = "#ffb900";
      ctx.beginPath();
      ctx.moveTo(r * 0.05, r * 0.12);
      ctx.lineTo(-r * 0.18, r * 0.48);
      ctx.lineTo(0, r * 0.48);
      ctx.lineTo(-r * 0.10, r * 0.82);
      ctx.lineTo(r * 0.24, r * 0.38);
      ctx.lineTo(r * 0.04, r * 0.38);
      ctx.closePath();
      ctx.fill();
    } else {
      drawCloud(0, 0, r * 0.82);
    }
    ctx.restore();
  }

  _drawWeatherDashboard(now) {
    const ctx = this.ctx;
    const ws = this.wxState;
    ws.dayRects = [];
    ws.airButtons = [];
    ws.panelRect = null;

    ctx.save();
    if (ws.loading || !ws.data) {
      const bw = Math.min(480, this.w * 0.74);
      const bh = 134;
      const bx = (this.w - bw) / 2;
      const by = (this.h - bh) / 2;
      this._drawStarkCardBox(ctx, bx, by, bw, bh, "0, 229, 255", 1, true);
      ctx.textAlign = "center";
      ctx.font = '700 14px "Orbitron", sans-serif';
      ctx.fillStyle = "#00e5ff";
      ctx.fillText(ws.loading ? `${(ws.city || "ŞEHİR").toUpperCase()} METEOROLOJİ ÇEKİLİYOR...` : "HAVA VERİSİ ALINAMADI", this.w / 2, by + 64);
      ctx.font = '500 12px "JetBrains Mono", monospace';
      ctx.fillStyle = "rgba(220, 248, 255, 0.78)";
      ctx.fillText(ws.loading ? "24 SAATLİK + 7 GÜNLÜK ATMOSFER ANALİZİ" : (ws.error || "YENİLE butonuna basın"), this.w / 2, by + 94);
      ctx.restore();
      return;
    }

    const d = ws.data;
    const c = d.current;
    const sc = ws.scale;
    const pw = Math.min(this.w * 0.92, Math.max(760, 880 * sc));
    const ph = Math.min(this.h * 0.79, Math.max(470, 515 * sc));
    const px = this.w / 2 - pw / 2;
    const py = this.h * 0.49 - ph / 2;
    ws.panelRect = { x: px, y: py, w: pw, h: ph };

    this._drawStarkCardBox(ctx, px, py, pw, ph, "0, 229, 255", 1.0, true);

    // 4 Corner Grab Handles
    const corners = [[px, py], [px + pw, py], [px, py + ph], [px + pw, py + ph]];
    for (let ci = 0; ci < 4; ci++) {
      const [cx, cy] = corners[ci];
      const act = !!ws.twoHandZoom || ws.grabbedCorners.includes(ci);
      ctx.strokeStyle = act ? "#ffb900" : "rgba(0, 229, 255, 0.55)";
      ctx.lineWidth = act ? 2.6 : 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, act ? 13 : 8, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Header Bar
    ctx.fillStyle = "#00ffd5";
    ctx.beginPath();
    ctx.arc(px + 18, py + 17, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '700 12px "Orbitron", monospace';
    ctx.fillStyle = "#00ffd5";
    ctx.textAlign = "left";
    ctx.fillText(`STARK METEOROLOJİ // ${d.city.toUpperCase()}${d.country ? `, ${d.country}` : ""}`, px + 32, py + 21);

    // Top-right SESLİ OKU Air Button inside header
    const spW = 112;
    const spH = 24;
    const spX = px + pw - spW - 14;
    const spY = py + 5;
    const spHov = ws.hoveredBtnId === "speak";
    ctx.fillStyle = spHov ? "rgba(255, 185, 0, 0.42)" : "rgba(255, 185, 0, 0.18)";
    ctx.strokeStyle = "#ffb900";
    ctx.lineWidth = spHov ? 2.2 : 1.2;
    ctx.fillRect(spX, spY, spW, spH);
    ctx.strokeRect(spX, spY, spW, spH);
    ctx.font = '700 10px "Orbitron", monospace';
    ctx.fillStyle = spHov ? "#ffffff" : "#ffb900";
    ctx.textAlign = "center";
    ctx.fillText("SESLİ OKU", spX + spW / 2, spY + 15);
    ws.airButtons.push({ id: "speak", x: spX, y: spY, w: spW, h: spH, pad: 10 });

    ctx.font = '600 10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = "rgba(210, 245, 255, 0.82)";
    ctx.textAlign = "right";
    ctx.fillText(`GÜNCEL ${d.updated || ""}  ·  ${c.condition.toUpperCase()}`, spX - 14, py + 21);

    // Split Upper Body: Left Hero + 6 KPIs (40%) | Right 24-Hour Temp & Rain Chart (60%)
    const bodyTop = py + 46;
    const dailyH = 128;
    const upperH = ph - 46 - dailyH - 34;
    const leftW = Math.round(pw * 0.40);
    const leftX = px + 18;
    const rightX = leftX + leftW + 14;
    const rightW = pw - leftW - 50;

    // --- LEFT HERO: Animated Weather Icon + Big Temp + 6 Telemetry KPIs ---
    this._drawWxIcon(ctx, c.icon, leftX + 46, bodyTop + 44, 30);

    ctx.font = '900 44px "JetBrains Mono", monospace';
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.fillText(`${Math.round(c.temp)}°`, leftX + 94, bodyTop + 52);

    ctx.font = '700 14px "Rajdhani", sans-serif';
    ctx.fillStyle = "#00ffd5";
    ctx.fillText(c.condition, leftX + 96, bodyTop + 74);

    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillStyle = "rgba(210, 242, 255, 0.85)";
    ctx.fillText(`HİSSEDİLEN ${Math.round(c.feels_like)}° · ${Math.round(c.temp_min)}° / ${Math.round(c.temp_max)}°`, leftX + 6, bodyTop + 98);

    // 6 Telemetry KPI Tiles (2 cols x 3 rows)
    const kpiTop = bodyTop + 110;
    const kpiGap = 8;
    const kpiW = (leftW - kpiGap) / 2;
    const kpiH = Math.max(38, Math.min(48, (upperH - 114 - kpiGap * 2) / 3));
    const kpis = [
      { lbl: "NEM", val: `%${c.humidity}`, col: "#00e5ff" },
      { lbl: "RÜZGAR", val: `${c.wind_kmh} km/s ${c.wind_dir}`, col: "#00ffa6" },
      { lbl: "BASINÇ", val: `${c.pressure} hPa`, col: "#b4e8ff" },
      { lbl: "UV İNDEKSİ", val: `${c.uv} (${c.uv_label})`, col: "#ffb900" },
      { lbl: "BULUTLULUK", val: `%${c.cloud_cover}`, col: "#a8d8ff" },
      { lbl: "GÜNDOĞUMU / BATIM", val: `${c.sunrise} / ${c.sunset}`, col: "#ffd27a" },
    ];
    for (let i = 0; i < 6; i++) {
      const colIdx = i % 2;
      const rowIdx = Math.floor(i / 2);
      const kx = leftX + colIdx * (kpiW + kpiGap);
      const ky = kpiTop + rowIdx * (kpiH + kpiGap);
      ctx.fillStyle = "rgba(0, 26, 46, 0.58)";
      ctx.strokeStyle = "rgba(0, 229, 255, 0.24)";
      ctx.lineWidth = 1;
      ctx.fillRect(kx, ky, kpiW, kpiH);
      ctx.strokeRect(kx, ky, kpiW, kpiH);

      ctx.font = '700 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = "rgba(0, 229, 255, 0.78)";
      ctx.textAlign = "left";
      ctx.fillText(kpis[i].lbl, kx + 8, ky + 14);

      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillStyle = kpis[i].col;
      ctx.fillText(kpis[i].val, kx + 8, ky + kpiH - 9);
    }

    // --- RIGHT UPPER PANEL: Interactive 24-Hour Temperature Curve + Rain Bars ---
    ctx.fillStyle = "rgba(0, 22, 40, 0.54)";
    ctx.strokeStyle = "rgba(0, 229, 255, 0.28)";
    ctx.lineWidth = 1.2;
    ctx.fillRect(rightX, bodyTop, rightW, upperH);
    ctx.strokeRect(rightX, bodyTop, rightW, upperH);

    ctx.font = '700 10.5px "Orbitron", monospace';
    ctx.fillStyle = "#00e5ff";
    ctx.textAlign = "left";
    ctx.fillText("24 SAATLİK SICAKLIK & YAĞIŞ OLASILIĞI", rightX + 12, bodyTop + 19);

    const hourly = d.hourly || [];
    if (hourly.length >= 2) {
      const chX = rightX + 14;
      const chY = bodyTop + 32;
      const chW = rightW - 58;
      const chH = Math.max(85, upperH - 58);

      const temps = hourly.map((h) => h.temp);
      const minT = Math.min(...temps) - 1;
      const maxT = Math.max(...temps) + 1;
      const spanT = maxT - minT || 1;

      // Rain probability subtle blue bars in background
      const barW = Math.max(4, chW / hourly.length - 3);
      for (let i = 0; i < hourly.length; i++) {
        const rp = hourly[i].rain_pct || 0;
        if (rp > 0) {
          const bh = (rp / 100) * (chH * 0.55);
          const bx = chX + (i / (hourly.length - 1)) * chW - barW / 2;
          ctx.fillStyle = "rgba(0, 170, 255, 0.26)";
          ctx.fillRect(bx, chY + chH - bh, barW, bh);
        }
      }

      // Horizontal temp grid + right Y-axis °C labels
      ctx.font = '600 10px "JetBrains Mono", monospace';
      for (let g = 0; g <= 2; g++) {
        const gy = chY + (chH * g) / 2;
        const tv = maxT - (spanT * g) / 2;
        ctx.strokeStyle = "rgba(0, 229, 255, 0.16)";
        ctx.setLineDash([4, 5]);
        ctx.beginPath(); ctx.moveTo(chX, gy); ctx.lineTo(chX + chW, gy); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(195, 236, 250, 0.85)";
        ctx.textAlign = "left";
        ctx.fillText(`${Math.round(tv)}°C`, chX + chW + 8, gy + 3);
      }

      // Glowing 24-hour temperature curve
      this._drawSparkline(ctx, temps, chX, chY, chW, chH, "255, 185, 0", 1.0);

      // X-axis hour ticks (every 4 hours)
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = "rgba(170, 220, 238, 0.82)";
      for (let i = 0; i < hourly.length; i += 4) {
        const tx = chX + (i / (hourly.length - 1)) * chW;
        ctx.textAlign = i === 0 ? "left" : "center";
        ctx.fillText(hourly[i].time, tx, chY + chH + 16);
      }

      // Interactive Crosshair on 24h chart (Hand Fingertip OR Mouse!)
      let ptrX = ws.mouseX;
      let ptrY = ws.mouseY;
      if (this.trackedHands.length) {
        const hh = this.trackedHands[0];
        ptrX = hh.isPinching ? hh.pinchX : hh.pts[8].x;
        ptrY = hh.isPinching ? hh.pinchY : hh.pts[8].y;
      }
      if (ptrX >= chX && ptrX <= chX + chW && ptrY >= chY && ptrY <= chY + chH) {
        const idx = Math.max(0, Math.min(hourly.length - 1, Math.round(((ptrX - chX) / chW) * (hourly.length - 1))));
        const hItem = hourly[idx];
        const nx = chX + (idx / (hourly.length - 1)) * chW;
        const ny = chY + chH - ((hItem.temp - minT) / spanT) * (chH - 10) - 5;

        ctx.strokeStyle = "rgba(0, 255, 213, 0.78)";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(nx, chY); ctx.lineTo(nx, chY + chH); ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#ffb900";
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(nx, ny, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

        const tip = `${hItem.time} · ${hItem.temp}°C · Yağış %${hItem.rain_pct} · ${hItem.wind} km/s`;
        ctx.font = '700 10.5px "JetBrains Mono", monospace';
        const tw = ctx.measureText(tip).width + 18;
        const tx = Math.max(chX + 4, Math.min(chX + chW - tw - 4, nx - tw / 2));
        const ty = Math.max(chY + 4, ny - 32);
        ctx.fillStyle = "rgba(3, 16, 30, 0.94)";
        ctx.strokeStyle = "#00ffd5";
        ctx.lineWidth = 1.4;
        ctx.fillRect(tx, ty, tw, 24);
        ctx.strokeRect(tx, ty, tw, 24);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.fillText(tip, tx + tw / 2, ty + 15);
      }
    }

    // --- BOTTOM STRIP: 7-Day Forecast Cards + Selected Day Detail Line ---
    const daily = d.daily || [];
    const stripY = bodyTop + upperH + 12;
    const stripW = pw - 36;
    const dGap = 8;
    const cardW = (stripW - dGap * (Math.max(1, daily.length) - 1)) / Math.max(1, daily.length);
    const cardH = dailyH - 22;

    const weekMin = daily.length ? Math.min(...daily.map((x) => x.temp_min)) : 0;
    const weekMax = daily.length ? Math.max(...daily.map((x) => x.temp_max)) : 20;
    const weekSpan = weekMax - weekMin || 1;

    for (let i = 0; i < daily.length; i++) {
      const day = daily[i];
      const dx = px + 18 + i * (cardW + dGap);
      const isSel = i === ws.selectedDayIdx;

      ctx.fillStyle = isSel ? "rgba(255, 185, 0, 0.16)" : "rgba(0, 26, 46, 0.62)";
      ctx.strokeStyle = isSel ? "#ffb900" : "rgba(0, 229, 255, 0.30)";
      ctx.lineWidth = isSel ? 2 : 1;
      ctx.fillRect(dx, stripY, cardW, cardH);
      ctx.strokeRect(dx, stripY, cardW, cardH);
      ws.dayRects.push({ idx: i, x: dx, y: stripY, w: cardW, h: cardH });

      ctx.font = '700 10.5px "Orbitron", monospace';
      ctx.fillStyle = isSel ? "#ffb900" : "#00ffd5";
      ctx.textAlign = "center";
      ctx.fillText(day.day, dx + cardW / 2, stripY + 16);

      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.fillStyle = "rgba(180, 224, 240, 0.72)";
      ctx.fillText(day.date, dx + cardW / 2, stripY + 28);

      this._drawWxIcon(ctx, day.icon, dx + cardW / 2, stripY + 50, 14);

      if (day.rain_pct > 0) {
        ctx.font = '700 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = "#4cd3ff";
        ctx.fillText(`%${day.rain_pct}`, dx + cardW / 2, stripY + 74);
      }

      // Thermal Min-Max Bar
      const barPad = 10;
      const bw = cardW - barPad * 2;
      const by = stripY + cardH - 25;
      ctx.fillStyle = "rgba(0, 229, 255, 0.14)";
      ctx.fillRect(dx + barPad, by, bw, 4);
      const f0 = (day.temp_min - weekMin) / weekSpan;
      const f1 = (day.temp_max - weekMin) / weekSpan;
      const grad = ctx.createLinearGradient(dx + barPad, 0, dx + barPad + bw, 0);
      grad.addColorStop(0, "#00e5ff");
      grad.addColorStop(1, "#ffb900");
      ctx.fillStyle = grad;
      ctx.fillRect(dx + barPad + f0 * bw, by, Math.max(6, (f1 - f0) * bw), 4);

      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.fillStyle = "#bfeaff";
      ctx.textAlign = "left";
      ctx.fillText(`${Math.round(day.temp_min)}°`, dx + barPad, stripY + cardH - 7);
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "right";
      ctx.fillText(`${Math.round(day.temp_max)}°`, dx + cardW - barPad, stripY + cardH - 7);
    }

    // Selected Day Full Telemetry Footer Line
    const sel = daily[ws.selectedDayIdx];
    if (sel) {
      ctx.font = '600 10.5px "JetBrains Mono", monospace';
      ctx.fillStyle = "#ffd27a";
      ctx.textAlign = "center";
      ctx.fillText(
        `${sel.day} (${sel.date}): ${sel.condition}  ·  ${sel.temp_min}° / ${sel.temp_max}°C  ·  YAĞIŞ %${sel.rain_pct}  ·  MAKS RÜZGAR ${sel.wind_max} km/s  ·  UV ${sel.uv_max}  ·  GÜN ${sel.sunrise}–${sel.sunset}`,
        px + pw / 2,
        py + ph - 10
      );
    }

    this._drawHudToast(ctx, now);
    ctx.restore();
  }

  _project3dPoint(x, y, z, cx, cy, R, cosY, sinY, cosX, sinX) {
    // Rotate around Y (yaw) then X (pitch) with subtle perspective
    const x1 = x * cosY + z * sinY;
    const z1 = -x * sinY + z * cosY;
    const y2 = y * cosX - z1 * sinX;
    const z2 = y * sinX + z1 * cosX;
    const persp = 3.6 / (3.6 - z2 * 0.65);
    return { sx: cx + x1 * R * persp, sy: cy + y2 * R * persp, z: z2, persp };
  }

  _latLonTo3d(latDeg, lonDeg) {
    const lat = (latDeg * Math.PI) / 180;
    const lon = (lonDeg * Math.PI) / 180;
    const cosLat = Math.cos(lat);
    return [cosLat * Math.sin(lon), -Math.sin(lat), cosLat * Math.cos(lon)];
  }

  _draw3dModelStage(now) {
    const ctx = this.ctx;
    const m3 = this.model3dState;
    m3.pinRects = [];
    m3.airButtons = [];

    ctx.save();

    // Render photorealistic hardware WebGL 3D Earth (NASA 2K + Clouds + Fresnel) OR PBR Metallic Mark VII Armor!
    let screenPins = [];
    if (this.stark3d && this.stark3d.ready) {
      screenPins = this.stark3d.render(m3, StarkHologramLab.GLOBE_CITIES, this.time);
    } else {
      ctx.font = '700 14px "Orbitron", monospace';
      ctx.fillStyle = "#00e5ff";
      ctx.textAlign = "center";
      ctx.fillText("STARK 3D WEBGL MOTORU YÜKLENİYOR...", this.w * 0.44, this.h * 0.5);
    }

    if (m3.subMode === "globe") {
      // Overlay crisp 2D Stark HUD city pin labels & target rings over the 3D WebGL NASA Earth!
      const cities = StarkHologramLab.GLOBE_CITIES;
      const home = cities[0];
      const sel = cities[m3.selectedCityIdx] || home;

      for (const p of screenPins) {
        const c = cities[p.idx];
        const isSel = p.idx === m3.selectedCityIdx;
        const isHome = !!c.home;
        m3.pinRects.push({ idx: p.idx, x: p.x, y: p.y });

        if (isSel || isHome) {
          const pulseR = 10 + Math.sin(this.time * 5) * 3.2;
          ctx.strokeStyle = isSel ? "rgba(255, 185, 0, 0.95)" : "rgba(0, 255, 166, 0.85)";
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(p.x, p.y, pulseR, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.font = `700 ${isSel ? 11.5 : 10}px "JetBrains Mono", monospace`;
        const lbl = c.label;
        const tw = ctx.measureText(lbl).width + 12;
        ctx.fillStyle = isSel ? "rgba(25, 18, 4, 0.85)" : "rgba(3, 16, 30, 0.72)";
        ctx.strokeStyle = isSel ? "#ffb900" : isHome ? "#00ffa6" : "rgba(0, 229, 255, 0.45)";
        ctx.lineWidth = 1;
        ctx.fillRect(p.x + 10, p.y - 9, tw, 18);
        ctx.strokeRect(p.x + 10, p.y - 9, tw, 18);
        ctx.fillStyle = isSel ? "#ffb900" : isHome ? "#00ffa6" : "#eaf9ff";
        ctx.textAlign = "left";
        ctx.fillText(lbl, p.x + 16, p.y + 4);
      }

      // Right-Side Stark City Telemetry Dossier Card
      const cw = Math.min(310, this.w * 0.27);
      const ch = 266;
      const cardX = this.w - cw - 28;
      const cardY = this.h * 0.49 - ch / 2;
      this._drawStarkCardBox(ctx, cardX, cardY, cw, ch, "0, 229, 255", 0.96, true);

      ctx.font = '700 10.5px "Orbitron", monospace';
      ctx.fillStyle = "#ffb900";
      ctx.textAlign = "left";
      ctx.fillText(`HEDEF TELEMETRİ // ${sel.country}`, cardX + 14, cardY + 21);

      ctx.font = '700 22px "Orbitron", sans-serif';
      ctx.fillStyle = "#ffffff";
      ctx.fillText(sel.label, cardX + 16, cardY + 64);

      const localTime = this._formatCityLocalTime(sel.tz);
      ctx.font = '900 30px "JetBrains Mono", monospace';
      ctx.fillStyle = "#00ffd5";
      ctx.fillText(localTime, cardX + 16, cardY + 104);

      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillStyle = "rgba(200, 240, 255, 0.88)";
      const ns = sel.lat >= 0 ? "K" : "G";
      const ew = sel.lon >= 0 ? "D" : "B";
      ctx.fillText(`KOORD: ${Math.abs(sel.lat).toFixed(2)}°${ns}, ${Math.abs(sel.lon).toFixed(2)}°${ew}`, cardX + 16, cardY + 132);
      const distKm = this._haversineKm(home.lat, home.lon, sel.lat, sel.lon);
      ctx.fillStyle = "#ffd27a";
      ctx.fillText(sel.home ? "KONUM: ANA STARK MERKEZİ" : `KAYSERİ MESAFE: ${distKm.toLocaleString("tr-TR")} KM`, cardX + 16, cardY + 154);

      const btns = [
        { id: "wx", label: "HAVA DURUMUNA GİT", rgb: "0, 255, 166", y: cardY + 174 },
        { id: "speak", label: "SESLİ OKU", rgb: "255, 185, 0", y: cardY + 218 },
      ];
      for (const b of btns) {
        const isHov = m3.hoveredBtnId === b.id;
        ctx.fillStyle = isHov ? `rgba(${b.rgb}, 0.40)` : `rgba(${b.rgb}, 0.16)`;
        ctx.strokeStyle = `rgba(${b.rgb}, ${isHov ? 1.0 : 0.82})`;
        ctx.lineWidth = isHov ? 2.4 : 1.4;
        ctx.fillRect(cardX + 16, b.y, cw - 32, 34);
        ctx.strokeRect(cardX + 16, b.y, cw - 32, 34);
        ctx.font = '700 11px "Orbitron", monospace';
        ctx.fillStyle = isHov ? "#ffffff" : `rgb(${b.rgb})`;
        ctx.textAlign = "center";
        ctx.fillText(b.label, cardX + cw / 2, b.y + 21);
        m3.airButtons.push({ id: b.id, x: cardX + 16, y: b.y, w: cw - 32, h: 34 });
      }
    } else {
      // Right-Side Iron Man 3 MARK XLII PBR / GLB Diagnostics Card
      const exAmt = m3.explode;
      const info = this.stark3d?.getModelInfo?.() || {
        source: "builtin",
        name: "MARK XLII // DAHİLİ PBR",
        partsCount: 18,
        suitUpActive: false,
      };
      const cw = Math.min(312, this.w * 0.27);
      const ch = 314;
      const cardX = this.w - cw - 28;
      const cardY = this.h * 0.49 - ch / 2;
      this._drawStarkCardBox(ctx, cardX, cardY, cw, ch, "231, 198, 130", 0.96, true);

      ctx.font = '700 10.5px "Orbitron", monospace';
      ctx.fillStyle = "#e7c682";
      ctx.textAlign = "left";
      ctx.fillText("IRON MAN 3 // MARK XLII", cardX + 14, cardY + 21);

      const stateTxt = info.suitUpActive
        ? "PREHENSILE MONTAJ"
        : exAmt > 0.4
          ? `AÇIK (%${Math.round(exAmt * 100)})`
          : "KİLİTLİ · HAZIR";
      const srcLabel = info.source === "glb" ? `GLB: ${info.name.slice(0, 14)}` : "DAHİLİ CLEARCOAT";
      const specs = [
        ["MODEL", srcLabel],
        ["ALAŞIM", "ŞAMPANYA ALTIN / KIRMIZI"],
        ["MODÜL SAYISI", `${info.partsCount} PARÇA`],
        ["DURUM", stateTxt],
      ];
      let sy = cardY + 60;
      for (const [k, v] of specs) {
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = "rgba(0, 229, 255, 0.82)";
        ctx.textAlign = "left";
        ctx.fillText(k, cardX + 16, sy);
        ctx.font = '700 10.5px "JetBrains Mono", monospace';
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "right";
        ctx.fillText(v, cardX + cw - 16, sy);
        sy += 27;
      }

      const armorBtns = [
        { id: "suitup", label: "ZIRHI ÇAĞIR (PREHENSILE)", rgb: "0, 229, 255", y: cardY + 174 },
        { id: "explode", label: exAmt > 0.4 ? "ZIRHI BİRLEŞTİR" : "PARÇALARA AYIR", rgb: "255, 185, 0", y: cardY + 220 },
      ];
      for (const b of armorBtns) {
        const isHov = m3.hoveredBtnId === b.id;
        ctx.fillStyle = isHov ? `rgba(${b.rgb}, 0.42)` : `rgba(${b.rgb}, 0.16)`;
        ctx.strokeStyle = `rgba(${b.rgb}, ${isHov ? 1.0 : 0.85})`;
        ctx.lineWidth = isHov ? 2.4 : 1.5;
        ctx.fillRect(cardX + 16, b.y, cw - 32, 36);
        ctx.strokeRect(cardX + 16, b.y, cw - 32, 36);
        ctx.font = '700 10.5px "Orbitron", monospace';
        ctx.fillStyle = isHov ? "#ffffff" : `rgb(${b.rgb})`;
        ctx.textAlign = "center";
        ctx.fillText(b.label, cardX + cw / 2, b.y + 22);
        m3.airButtons.push({ id: b.id, x: cardX + 16, y: b.y, w: cw - 32, h: 36 });
      }

      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = "rgba(231, 198, 130, 0.78)";
      ctx.textAlign = "center";
      ctx.fillText("SKETCHFAB .GLB SÜRÜKLE-BIRAK DESTEKLİ", cardX + cw / 2, cardY + ch - 18);
    }

    this._drawHudToast(ctx, now);
    ctx.restore();
  }

  _renderFrame(now = performance.now()) {
    const ctx = this.ctx;
    // Video renders on hardware GPU layer underneath — canvas stays transparent & ultra-fast!
    ctx.clearRect(0, 0, this.w, this.h);

    if (this.labMode === "orbs") {
      // 2. Proximity Plasma Lightning Arcs Between Orbs (signals imminent MERGE!)
      for (let i = 0; i < this.orbs.length; i++) {
        for (let j = i + 1; j < this.orbs.length; j++) {
          const a = this.orbs[i];
          const b = this.orbs[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < a.radius + b.radius + 95) {
            this._drawLightning(a.x, a.y, b.x, b.y, a.palette.rgb);
          }
        }
      }

      // 3. Draw 3D Hologram Orbs
      for (const o of this.orbs) {
        this._draw3DOrb(o);
      }

      // 5. Draw Two-Hand Split Tension Arc
      if (this.twoHandTarget && this.trackedHands.length === 2) {
        this._drawLightning(
          this.trackedHands[0].pinchX,
          this.trackedHands[0].pinchY,
          this.trackedHands[1].pinchX,
          this.trackedHands[1].pinchY,
          "255, 185, 0"
        );
      }
    } else if (this.labMode === "news") {
      this._drawNewsWall(now);
    } else if (this.labMode === "finance") {
      this._drawFinanceWall(now);
    } else if (this.labMode === "draw") {
      this._drawAirBlueprint(now);
    } else if (this.labMode === "media") {
      this._drawMediaWheel(now);
    } else if (this.labMode === "weather") {
      this._drawWeatherDashboard(now);
    } else if (this.labMode === "model3d") {
      this._draw3dModelStage(now);
    } else {
      // Air-Gesture PC Control Stark HUD
      this._drawPcControlHud(now);
    }

    // 4. Draw Shockwaves & Sparks (shared by all modes)
    for (const sw of this.shockwaves) {
      ctx.strokeStyle = `rgba(${sw.rgb}, ${sw.alpha})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const s of this.sparks) {
      ctx.fillStyle = `rgba(${s.rgb}, ${s.life})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Draw Hand Skeletons & Palm Emitters
    for (const h of this.trackedHands) {
      this._drawHandOverlay(h);
    }

    // 7. Throttled HUD telemetry update (4x/sec instead of 60x/sec to prevent DOM layout reflows)
    if (now - this.lastStatsUpdateMs >= 250) {
      this.lastStatsUpdateMs = now;
      if (this.labMode === "pc_control") {
        this.statsEl.textContent = `${this.currentFps} FPS | PC KONTROL | EL: ${this.trackedHands.length} | ${this.pcState.activeGesture}`;
      } else if (this.labMode === "news") {
        const ns = this.newsState;
        const idx = ns.items.length ? Math.round(ns.scrollPos) + 1 : 0;
        const zoomTag = ns.expandedIdx >= 0 ? ` | ZOOM %${Math.round(ns.expandScale * 100)}` : "";
        this.statsEl.textContent = `${this.currentFps} FPS | HABERLER (${idx}/${ns.items.length})${zoomTag} | EL: ${this.trackedHands.length}`;
      } else if (this.labMode === "finance") {
        const fs = this.finState;
        const idx = fs.items.length ? Math.round(fs.scrollPos) + 1 : 0;
        this.statsEl.textContent = `${this.currentFps} FPS | FİNANS (${idx}/${fs.items.length}) | EL: ${this.trackedHands.length}`;
      } else if (this.labMode === "draw") {
        this.statsEl.textContent = `${this.currentFps} FPS | AIR BLUEPRINT | ÇİZGİ: ${this.drawState.strokes.length} | EL: ${this.trackedHands.length}`;
      } else if (this.labMode === "media") {
        this.statsEl.textContent = `${this.currentFps} FPS | HOLOGRAM MEDYA | ${this.mediaState.playing ? "ÇALIYOR" : "HAZIR"} | EL: ${this.trackedHands.length}`;
      } else if (this.labMode === "weather") {
        const wd = this.wxState.data;
        const wTag = wd ? `${wd.city.toUpperCase()} ${Math.round(wd.current.temp)}°C` : "YÜKLENİYOR";
        this.statsEl.textContent = `${this.currentFps} FPS | METEOROLOJİ · ${wTag} | EL: ${this.trackedHands.length}`;
      } else if (this.labMode === "model3d") {
        const m3 = this.model3dState;
        const tag = m3.subMode === "armor" ? `MARK XLII ZIRH · AÇILMA %${Math.round(m3.explode * 100)}` : `STARK DÜNYA · %${Math.round(m3.scale * 100)}`;
        this.statsEl.textContent = `${this.currentFps} FPS | ${tag} | EL: ${this.trackedHands.length}`;
      } else {
        const totalMW = this.orbs.reduce((acc, o) => acc + o.energy, 0);
        this.statsEl.textContent = `${this.currentFps} FPS | EL: ${this.trackedHands.length} | KÜRE: ${this.orbs.length} | ${totalMW} MW`;
      }
    }
  }
}

window.StarkHologramLab = StarkHologramLab;
