/* =========================================================
   J.A.R.V.I.S. VOICE ENGINE v3
   - Studio Neural / Gemini TTS + Clean Cinema EQ DSP + Live Reactor Sync
   - Unified Always-On Pre-Roll VAD "Jarvis" Wake-Word Engine (Works in Edge App Mode, Chrome, Everywhere!)
   - Instant Push-to-Talk (Reactor Click / Mic / Ctrl+J)
   ========================================================= */

class JarvisVoiceEngine {
  constructor({ onCommand, onStateChange, onTranscript, onSpeakEnergy, onAudioSpectrum, onWakeStatus, sfx }) {
    this.onCommand = onCommand;
    this.onStateChange = onStateChange;
    this.onTranscript = onTranscript;
    this.onSpeakEnergy = onSpeakEnergy;
    this.onAudioSpectrum = onAudioSpectrum;
    this.onWakeStatus = onWakeStatus;
    this.sfx = sfx;

    this.ttsEnabled = true;
    this.ttsRate = 1.0;
    this.ttsPitch = 1.0;
    this.voicePreset = "jarvis_cinema_tr";
    this.geminiVoice = "Orus";
    this.geminiStyle = "stark_dub";
    this.userName = "Efendim";
    this.voicePitchHz = -1;
    this.voiceRatePct = 4;
    this.hologramFx = true;
    this.hologramAmount = 0;
    this.reverbAmount = 0;
    this.wakeEnabled = true;
    this.language = "tr-TR";

    this.audioCtx = null;
    this.reverbBuffer = null;
    this.currentSource = null;
    this.isSpeaking = false;
    this.speakEndCooldownUntil = 0;

    // Unified always-on mic pipeline
    this.micStream = null;
    this.micReady = false;
    this.micStarting = false;
    this.micSource = null;
    this.micAnalyser = null;
    this.micProcessor = null;
    this.micFreqData = null;
    this.micSampleRate = 48000;

    // Mode: "clap" (standby double-clap ignition) | "idle" (wake listening) | "command" | "processing"
    this.mode = "idle";
    this.preRoll = []; // ~320ms ring buffer so "Jar..." is never clipped
    this.maxPreRollChunks = 8;

    // Double-clap ignition detector state
    this.clapHighPass = null;
    this.clapAnalyser = null;
    this.clapTimeData = null;
    this.clapFloor = 0.015;
    this.clapCount = 0;
    this.lastClapTs = 0;
    this.clapResetTimer = null;
    this.clapRaf = null;
    this.onClapProgress = null;
    this.onDoubleClap = null;

    // Ambient noise tracking
    this.noiseFloor = 0.010;

    // Wake utterance capture state
    this.wakeCapturing = false;
    this.wakeBuffers = [];
    this.wakeStartTime = 0;
    this.wakeLastVoiceTime = 0;
    this.wakeBusy = false;

    // Active command capture state
    this.cmdBuffers = [];
    this.cmdStartTime = 0;
    this.cmdLastVoiceTime = 0;
    this.cmdSpeechDetected = false;
    this.cmdRaf = null;

    // Wide phonetic match for Turkish STT transcriptions of "Jarvis"
    this.wakeRegex =
      /\b(jarvis|jarv[ıi]s|carvis|carv[ıi]s|cervis|cerv[ıi]s|yarvis|yarv[ıi]s|cavis|çarvis|harvis|garvis|canvis|şarvis|jerv[ıi]s|djarvis|hey\s+jarvis|hey\s+carvis)\b/i;

    this._installGestureUnlock();
  }

  _installGestureUnlock() {
    const unlock = async () => {
      const ctx = this._ensureAudioCtx();
      if (ctx && ctx.state === "suspended") {
        try { await ctx.resume(); } catch {}
      }
      if ((this.wakeEnabled || this.mode === "clap") && !this.micReady && !this.micStarting) {
        await this.ensureMicPipeline();
      }
      if (this.mode === "clap" && this.micReady && this.audioCtx?.state === "running") {
        this.onClapMicStatus?.("EL ÇIRPMA SENSÖRÜ AKTİF — BAŞLATMAK İÇİN 2 KEZ ALKIŞLAYIN");
        this._runClapLoop();
      }
      this._emitWakeStatus();
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
  }

  _ensureAudioCtx() {
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        this.audioCtx = new Ctx();
        this.audioCtx.onstatechange = () => this._emitWakeStatus();
      }
    }
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  _buildStarkImpulseResponse(ctx) {
    if (this.reverbBuffer && this.reverbBuffer.sampleRate === ctx.sampleRate) {
      return this.reverbBuffer;
    }
    const duration = 0.12;
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const decay = Math.pow(1 - t, 4.2);
        const white = (Math.random() * 2 - 1) * 0.25 * decay;
        prev = prev * 0.72 + white * 0.28;
        data[i] = prev;
      }
    }
    this.reverbBuffer = buffer;
    return buffer;
  }

  // ---- STUDIO TTS + CLEAN CINEMA DSP ----
  async speak(text, onFinished = null) {
    if (!this.ttsEnabled || !text) {
      if (this.mode !== "command") this.onStateChange("idle");
      onFinished?.();
      return;
    }

    this.stopSpeaking();
    const cleanText = text.trim();
    if (!cleanText) {
      onFinished?.();
      return;
    }

    try {
      const payload = JSON.stringify({
        text: cleanText,
        preset: this.voicePreset,
        pitch_hz: this.voicePitchHz,
        rate_pct: this.voiceRatePct,
        gemini_voice: this.geminiVoice,
        gemini_style: this.geminiStyle,
      });
      let resp = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      });
      if (!resp.ok) {
        resp = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
        });
      }
      if (!resp.ok) {
        this._speakFallbackBrowser(cleanText, onFinished);
        return;
      }

      const arrayBuffer = await resp.arrayBuffer();
      const ctx = this._ensureAudioCtx();
      if (!ctx) {
        this._speakFallbackBrowser(cleanText, onFinished);
        return;
      }

      const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      this._playWithStarkDSP(ctx, audioBuffer, onFinished);
    } catch {
      this._speakFallbackBrowser(cleanText, onFinished);
    }
  }

  speakAndWait(text) {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      // Safety fallback timeout in case audio playback is blocked
      setTimeout(finish, 6000);
      this.speak(text, finish);
    });
  }

  _playWithStarkDSP(ctx, audioBuffer, onFinished = null) {
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    this.currentSource = source;

    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 72;

    const lowShelf = ctx.createBiquadFilter();
    lowShelf.type = "lowshelf";
    lowShelf.frequency.value = 135;
    lowShelf.gain.value = 1.8;

    const presence = ctx.createBiquadFilter();
    presence.type = "peaking";
    presence.frequency.value = 2850;
    presence.Q.value = 0.9;
    presence.gain.value = 2.1;

    const airShelf = ctx.createBiquadFilter();
    airShelf.type = "highshelf";
    airShelf.frequency.value = 7500;
    airShelf.gain.value = 1.4;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 20;
    compressor.ratio.value = 2.6;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.16;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.72;
    const freqData = new Uint8Array(analyser.frequencyBinCount);

    source.connect(highpass);
    highpass.connect(lowShelf);
    lowShelf.connect(presence);
    presence.connect(airShelf);

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.98;
    airShelf.connect(dryGain);
    dryGain.connect(compressor);

    const holoMix = this.hologramFx ? Math.max(0, Math.min(1, (this.hologramAmount ?? 0) / 100)) : 0;
    if (holoMix > 0.03) {
      const delayA = ctx.createDelay(0.03);
      delayA.delayTime.value = 0.0055;
      const holoBand = ctx.createBiquadFilter();
      holoBand.type = "bandpass";
      holoBand.frequency.value = 2400;
      holoBand.Q.value = 1.2;
      const holoGain = ctx.createGain();
      holoGain.gain.value = 0.09 * holoMix;
      airShelf.connect(delayA);
      delayA.connect(holoBand);
      holoBand.connect(holoGain);
      holoGain.connect(compressor);
    }

    const revMix = this.hologramFx ? Math.max(0, Math.min(1, (this.reverbAmount ?? 0) / 100)) : 0;
    if (revMix > 0.03) {
      const convolver = ctx.createConvolver();
      convolver.buffer = this._buildStarkImpulseResponse(ctx);
      const revGain = ctx.createGain();
      revGain.gain.value = 0.14 * revMix;
      airShelf.connect(convolver);
      convolver.connect(revGain);
      revGain.connect(compressor);
    }

    compressor.connect(analyser);
    analyser.connect(ctx.destination);

    // Pause wake capture cleanly while Jarvis speaks so Jarvis never wakes itself
    this.isSpeaking = true;
    this.wakeCapturing = false;
    this.wakeBuffers = [];
    this.onStateChange("speaking");

    let rafId = null;
    const pumpSpectrum = () => {
      if (!this.isSpeaking) return;
      analyser.getByteFrequencyData(freqData);
      let sum = 0;
      for (let i = 0; i < freqData.length; i++) sum += freqData[i];
      const energy = Math.min(1, (sum / (freqData.length * 255)) * 2.2);
      this.onSpeakEnergy?.(energy);
      this.onAudioSpectrum?.(freqData);
      rafId = requestAnimationFrame(pumpSpectrum);
    };
    rafId = requestAnimationFrame(pumpSpectrum);

    source.onended = () => {
      if (this.currentSource === source) this.currentSource = null;
      this.isSpeaking = false;
      this.speakEndCooldownUntil = performance.now() + 480;
      if (rafId) cancelAnimationFrame(rafId);
      this.onSpeakEnergy?.(0);
      this.onAudioSpectrum?.(null);
      if (typeof onFinished === "function") {
        onFinished();
      } else if (this.mode !== "command") {
        this.onStateChange("idle");
      }
    };

    source.start(0);
  }

  _speakFallbackBrowser(text, onFinished = null) {
    if (!("speechSynthesis" in window)) {
      this.onStateChange("idle");
      onFinished?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const spoken = text.replace(/J\.A\.R\.V\.I\.S\.?/gi, "Jarvis").replace(/F\.R\.I\.D\.A\.Y\.?/gi, "Friday");
      const utter = new SpeechSynthesisUtterance(spoken);
      const voices = window.speechSynthesis.getVoices() || [];
      const tr =
        voices.find((v) => v.lang.toLowerCase().startsWith("tr") && /ahmet|tolga|male/i.test(v.name)) ||
        voices.find((v) => v.lang.toLowerCase().startsWith("tr"));
      if (tr) utter.voice = tr;
      utter.lang = this.language;
      utter.rate = this.ttsRate;
      utter.pitch = this.ttsPitch;
      utter.onstart = () => {
        this.isSpeaking = true;
        this.onStateChange("speaking");
      };
      utter.onend = () => {
        this.isSpeaking = false;
        this.speakEndCooldownUntil = performance.now() + 480;
        this.onSpeakEnergy?.(0);
        if (typeof onFinished === "function") onFinished();
        else this.onStateChange("idle");
      };
      utter.onerror = () => {
        this.isSpeaking = false;
        if (typeof onFinished === "function") onFinished();
        else this.onStateChange("idle");
      };
      window.speechSynthesis.speak(utter);
    } catch {
      this.isSpeaking = false;
      onFinished?.();
    }
  }

  stopSpeaking() {
    if (this.currentSource) {
      try {
        this.currentSource.stop();
      } catch {}
      this.currentSource = null;
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    this.isSpeaking = false;
    this.speakEndCooldownUntil = performance.now() + 250;
    this.onSpeakEnergy?.(0);
    this.onAudioSpectrum?.(null);
  }

  // ---- UNIFIED ALWAYS-ON MICROPHONE + PRE-ROLL VAD WAKE-WORD PIPELINE ----
  async ensureMicPipeline() {
    if (this.micReady && this.micStream && this.micStream.active) {
      this._emitWakeStatus();
      return true;
    }
    if (this.micStarting) return false;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.onWakeStatus?.("MİKROFON DESTEKLENMİYOR");
      return false;
    }

    this.micStarting = true;
    try {
      const ctx = this._ensureAudioCtx();
      if (ctx && ctx.state === "suspended") {
        try { await ctx.resume(); } catch {}
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.micStream = stream;
      this.micSampleRate = ctx.sampleRate;

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.72;
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      // Dedicated 1200 Hz High-Pass branch for crisp hand-clap impulse detection (ignores low speech rumble)
      const clapHp = ctx.createBiquadFilter();
      clapHp.type = "highpass";
      clapHp.frequency.value = 1200;
      const clapAnalyser = ctx.createAnalyser();
      clapAnalyser.fftSize = 512;
      source.connect(clapHp);
      clapHp.connect(clapAnalyser);

      // Low-latency 2048-sample continuous processor (~42ms chunks)
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      source.connect(analyser);
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);

      this.micSource = source;
      this.micAnalyser = analyser;
      this.micProcessor = processor;
      this.micFreqData = freqData;
      this.clapHighPass = clapHp;
      this.clapAnalyser = clapAnalyser;
      this.clapTimeData = new Float32Array(clapAnalyser.fftSize);
      this.micReady = true;

      processor.onaudioprocess = (evt) => this._onAudioFrame(evt.inputBuffer.getChannelData(0));
      this._emitWakeStatus();
      if (this.mode === "clap") {
        this._runClapLoop();
      }
      return true;
    } catch (err) {
      this.micReady = false;
      this.onWakeStatus?.("MİKROFON İÇİN REAKTÖRE TIKLA");
      return false;
    } finally {
      this.micStarting = false;
    }
  }

  _emitWakeStatus() {
    if (!this.wakeEnabled) {
      this.onWakeStatus?.("UYANDIRMA: KAPALI (CTRL+J)");
    } else if (this.micReady && this.audioCtx?.state === "running") {
      this.onWakeStatus?.('UYANDIRMA: "JARVIS" DİNLENİYOR ●');
    } else if (this.micReady) {
      this.onWakeStatus?.("UYANDIRMA: AKTİFLEŞTİRMEK İÇİN TIKLA");
    } else {
      this.onWakeStatus?.("UYANDIRMA: MİKROFON İÇİN TIKLA");
    }
  }

  _onAudioFrame(inputFloat32) {
    const chunk = new Float32Array(inputFloat32);
    let sumSq = 0;
    for (let i = 0; i < chunk.length; i++) sumSq += chunk[i] * chunk[i];
    const rms = Math.sqrt(sumSq / chunk.length);
    const now = performance.now();

    // Maintain 320ms rolling pre-roll buffer
    this.preRoll.push(chunk);
    if (this.preRoll.length > this.maxPreRollChunks) {
      this.preRoll.shift();
    }

    // ---- MODE 1: ACTIVE COMMAND RECORDING ----
    if (this.mode === "command") {
      this.cmdBuffers.push(chunk);
      const baseThresh = Math.max(0.011, this.noiseFloor * 1.65);
      // Track speaker peak with gentle decay so one loud syllable never cuts off softer words!
      if (!this.cmdSpeechDetected) {
        if (rms > Math.max(0.013, this.noiseFloor * 1.85)) {
          this.cmdSpeechDetected = true;
          this.cmdSpeechStartTime = now;
          this.cmdPeakRms = rms;
          this.cmdLastVoiceTime = now;
          this.onTranscript("Sizi dinliyorum... (bitince durun)");
        }
      } else {
        this.cmdPeakRms = Math.max(rms, this.cmdPeakRms * 0.992);
        const holdThresh = Math.max(baseThresh, Math.min(0.065, this.cmdPeakRms * 0.16));
        if (rms > holdThresh) {
          this.cmdLastVoiceTime = now;
        }
      }
      return;
    }

    // ---- MODE 2: ALWAYS-ON STANDBY "JARVIS" WAKE-WORD MONITOR ----
    if (
      this.mode !== "idle" ||
      !this.wakeEnabled ||
      this.isSpeaking ||
      this.wakeBusy ||
      now < this.speakEndCooldownUntil
    ) {
      this.wakeCapturing = false;
      this.wakeBuffers = [];
      return;
    }

    const wakeThresh = Math.max(0.0075, this.noiseFloor * 1.9);

    if (!this.wakeCapturing) {
      // Smoothly adapt ambient room noise floor when quiet
      if (rms < wakeThresh) {
        this.noiseFloor = Math.max(0.003, Math.min(0.035, this.noiseFloor * 0.96 + rms * 0.04));
        return;
      }
      // Voice activity started! Prepend pre-roll ring buffer so "Jar..." is completely captured
      this.wakeCapturing = true;
      this.wakeBuffers = this.preRoll.map((c) => new Float32Array(c));
      this.wakeStartTime = now;
      this.wakeLastVoiceTime = now;
      return;
    }

    // Currently capturing a candidate wake phrase
    this.wakeBuffers.push(chunk);
    if (rms > Math.max(0.0065, this.noiseFloor * 1.65)) {
      this.wakeLastVoiceTime = now;
    }

    const silenceMs = now - this.wakeLastVoiceTime;
    const totalMs = now - this.wakeStartTime;

    // Short "Jarvis" triggers snappily (~750ms silence); longer inline sentences ("Jarvis, ...") get 1150ms pause tolerance up to 7.5s!
    const neededSilence = totalMs >= 1600 ? 1150 : 750;
    if ((silenceMs >= neededSilence && totalMs >= 380) || totalMs >= 7500) {
      const captured = this.wakeBuffers;
      this.wakeCapturing = false;
      this.wakeBuffers = [];
      if (totalMs >= 300) {
        this._checkWakePhrase(captured);
      }
    }
  }

  async _checkWakePhrase(chunks) {
    if (this.wakeBusy || this.mode !== "idle" || this.isSpeaking) return;
    this.wakeBusy = true;
    try {
      const wavBlob = this._encodeWav16k(chunks, this.micSampleRate);
      const resp = await fetch("/api/stt?mode=wake", {
        method: "POST",
        headers: { "Content-Type": "audio/wav" },
        body: wavBlob,
      });
      const data = await resp.json();
      if (!data.ok || !data.woke) return;

      // WAKE WORD DETECTED BY DUAL-LANGUAGE ENGINE!
      const inlineCmd = (data.command || "").trim();
      if (inlineCmd.length >= 3) {
        this.sfx?.confirm();
        this.onStateChange("thinking");
        this.onTranscript(`Algılandı: "${inlineCmd}"`);
        this.mode = "processing";
        try {
          await this.onCommand(inlineCmd);
        } finally {
          this.mode = "idle";
        }
      } else {
        // User said "Jarvis" -> say "Dinliyorum, Efendim." then seamlessly keep listening for command!
        this.mode = "processing";
        this.onTranscript(`Dinliyorum, ${this.userName}...`);
        await this.speakAndWait(`Dinliyorum, ${this.userName}.`);
        // Tiny 150ms room-echo settle so mic doesn't catch tail of "Efendim"
        await new Promise((r) => setTimeout(r, 150));
        this._startCommandCapture(`Dinliyorum, ${this.userName} — komutunuzu söyleyin...`, 7500);
      }
    } catch {
      // Ignore transient network hiccup on background wake check
    } finally {
      this.wakeBusy = false;
    }
  }

  // ---- ACTIVE COMMAND RECORDING (Push-to-Talk OR Post-Wake) ----
  async triggerPushToTalk() {
    this.stopSpeaking();

    if (this.mode === "command") {
      this._finishCommandCapture(true);
      return;
    }

    const ready = await this.ensureMicPipeline();
    if (!ready) {
      this.onTranscript("Mikrofon izni verilmedi. Tarayıcı ayarından mikrofona izin verin.");
      return;
    }
    this._startCommandCapture("Dinliyorum... konuşun");
  }

  _startCommandCapture(promptText, noSpeechTimeoutMs = 7500) {
    this.stopSpeaking();
    this.wakeCapturing = false;
    this.wakeBuffers = [];
    this.cmdBuffers = [];
    this.cmdSpeechDetected = false;
    this.cmdSpeechStartTime = 0;
    this.cmdPeakRms = 0;
    this.cmdStartTime = performance.now();
    this.cmdLastVoiceTime = performance.now();
    this.mode = "command";

    this.sfx?.wake();
    this.onStateChange("listening");
    this.onTranscript(promptText || "Dinliyorum... konuşun");

    const monitorLoop = () => {
      if (this.mode !== "command") return;
      if (this.micAnalyser && this.micFreqData) {
        this.micAnalyser.getByteFrequencyData(this.micFreqData);
        this.onAudioSpectrum?.(this.micFreqData);
      }

      const now = performance.now();
      const totalElapsed = now - this.cmdStartTime;
      const speechElapsed = this.cmdSpeechDetected ? now - this.cmdSpeechStartTime : 0;
      const silenceMs = now - this.cmdLastVoiceTime;

      // Natural 1.25s pause tolerance so multi-word sentences & mid-sentence breaths are NEVER cut off!
      if (this.cmdSpeechDetected && silenceMs >= 1250 && speechElapsed >= 550) {
        this._finishCommandCapture(true);
        return;
      }
      if (!this.cmdSpeechDetected && totalElapsed >= noSpeechTimeoutMs) {
        this._finishCommandCapture(false, 'Ses algılanmadı. "Jarvis" deyin veya reaktöre tıklayın.');
        return;
      }
      if (totalElapsed >= 14000) {
        this._finishCommandCapture(true);
        return;
      }

      this.cmdRaf = requestAnimationFrame(monitorLoop);
    };
    this.cmdRaf = requestAnimationFrame(monitorLoop);
  }

  async _finishCommandCapture(shouldSubmit, cancelMessage = "") {
    if (this.mode !== "command") return;
    if (this.cmdRaf) cancelAnimationFrame(this.cmdRaf);
    this.onAudioSpectrum?.(null);

    const captured = this.cmdBuffers;
    this.cmdBuffers = [];

    if (!shouldSubmit || !captured.length) {
      this.mode = "idle";
      this.onStateChange("idle");
      this.onTranscript(cancelMessage || '"Jarvis" diyerek seslenin veya reaktöre tıklayın...');
      return;
    }

    this.mode = "processing";
    this.sfx?.confirm();
    this.onStateChange("thinking");
    this.onTranscript("Ses çözümleniyor...");

    try {
      const wavBlob = this._encodeWav16k(captured, this.micSampleRate);
      const resp = await fetch("/api/stt", {
        method: "POST",
        headers: { "Content-Type": "audio/wav" },
        body: wavBlob,
      });
      const data = await resp.json();

      if (data.ok && data.text) {
        let cmd = data.text.trim();
        const stripped = cmd.replace(/^(?:hey\s+)?(?:jarvis|jarv[ıi]s|carvis|cervis|yarvis|cavis)[,.:;\s-]+/i, "").trim();
        if (stripped.length >= 2) cmd = stripped;

        this.onTranscript(`Algılandı: "${cmd}"`);
        await this.onCommand(cmd);
      } else {
        this.onStateChange("idle");
        this.onTranscript(data.message || "Konuşma anlaşılamadı, tekrar deneyin.");
      }
    } catch (err) {
      this.onStateChange("idle");
      this.onTranscript(`Ses tanıma bağlantı hatası: ${err.message}`);
    } finally {
      this.mode = "idle";
    }
  }

  _encodeWav16k(chunks, inputRate) {
    let totalLen = 0;
    for (const c of chunks) totalLen += c.length;
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    // Trim leading & trailing silence (keeps 240ms lead + 400ms tail so soft ending consonants like "-vis" are NEVER clipped!)
    const padLead = Math.floor(inputRate * 0.24);
    const padTail = Math.floor(inputRate * 0.40);
    let trimStart = 0;
    let trimEnd = merged.length;
    const gate = Math.max(0.005, this.noiseFloor * 1.25);
    for (let i = 0; i < merged.length; i += 64) {
      if (Math.abs(merged[i]) > gate) {
        trimStart = Math.max(0, i - padLead);
        break;
      }
    }
    for (let i = merged.length - 1; i >= trimStart; i -= 64) {
      if (Math.abs(merged[i]) > gate) {
        trimEnd = Math.min(merged.length, i + padTail);
        break;
      }
    }
    const trimmed = trimEnd > trimStart + 800 ? merged.subarray(trimStart, trimEnd) : merged;

    // Automatic Peak Volume Normalization so quiet laptop/headset mics are crystal clear for STT
    let peak = 0;
    for (let i = 0; i < trimmed.length; i++) {
      const a = Math.abs(trimmed[i]);
      if (a > peak) peak = a;
    }
    const gain = peak > 0.004 ? Math.min(12.0, 0.82 / peak) : 1.0;

    const targetRate = 16000;
    const ratio = inputRate / targetRate;
    const newLen = Math.max(1, Math.round(trimmed.length / ratio));
    const samples = new Int16Array(newLen);
    for (let i = 0; i < newLen; i++) {
      const idx = Math.min(trimmed.length - 1, Math.round(i * ratio));
      const s = Math.max(-1, Math.min(1, trimmed[idx] * gain));
      samples[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }

    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + samples.length * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, samples.length * 2, true);

    let pos = 44;
    for (let i = 0; i < samples.length; i++, pos += 2) {
      view.setInt16(pos, samples[i], true);
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  // ---- DOUBLE-CLAP STANDBY IGNITION DETECTOR ----
  async startClapStandby({ onClapProgress, onDoubleClap, onMicStatus }) {
    this.mode = "clap";
    this.clapCount = 0;
    this.lastClapTs = 0;
    this.clapFloor = 0.015;
    this.onClapProgress = onClapProgress;
    this.onDoubleClap = onDoubleClap;
    this.onClapMicStatus = onMicStatus;

    const ok = await this.ensureMicPipeline();
    if (ok && this.audioCtx?.state === "running") {
      onMicStatus?.("EL ÇIRPMA SENSÖRÜ AKTİF — BAŞLATMAK İÇİN 2 KEZ ALKIŞLAYIN");
      this._runClapLoop();
    } else {
      onMicStatus?.("SENSÖRÜ AKTİFLEŞTİRMEK İÇİN EKRANA 1 KEZ TIKLAYIN (VEYA MANUEL BAŞLAT)");
    }
  }

  stopClapStandby() {
    if (this.clapRaf) cancelAnimationFrame(this.clapRaf);
    this.clapRaf = null;
    clearTimeout(this.clapResetTimer);
    if (this.mode === "clap") {
      this.mode = "idle";
    }
  }

  _runClapLoop() {
    if (this.clapRaf) cancelAnimationFrame(this.clapRaf);
    const loop = () => {
      if (this.mode !== "clap" || !this.clapAnalyser || !this.clapTimeData) return;

      this.clapAnalyser.getFloatTimeDomainData(this.clapTimeData);
      let peak = 0;
      let sumSq = 0;
      for (let i = 0; i < this.clapTimeData.length; i++) {
        const v = Math.abs(this.clapTimeData[i]);
        if (v > peak) peak = v;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / this.clapTimeData.length);
      const now = performance.now();

      // Adaptive high-frequency noise floor
      const threshold = Math.max(0.055, this.clapFloor * 3.6);
      // Hand claps are sharp impulses (high crest factor: peak >> rms)
      const isSharpImpulse = peak > threshold && (peak / Math.max(0.002, rms)) > 2.3;

      if (!isSharpImpulse) {
        this.clapFloor = Math.max(0.004, Math.min(0.04, this.clapFloor * 0.96 + rms * 0.04));
      } else if (now - this.lastClapTs >= 170) {
        // Valid clap impulse detected!
        if (this.clapCount === 1 && now - this.lastClapTs <= 1150) {
          // SECOND CLAP -> IGNITE J.A.R.V.I.S.!
          this.clapCount = 2;
          this.lastClapTs = now;
          clearTimeout(this.clapResetTimer);
          this.onClapProgress?.(2, peak);
          this.stopClapStandby();
          this.onDoubleClap?.();
          return;
        } else {
          // FIRST CLAP -> light up indicator #1 and wait up to 1.15s for clap #2
          this.clapCount = 1;
          this.lastClapTs = now;
          this.sfx?.click();
          this.onClapProgress?.(1, peak);
          clearTimeout(this.clapResetTimer);
          this.clapResetTimer = setTimeout(() => {
            if (this.mode === "clap" && this.clapCount === 1) {
              this.clapCount = 0;
              this.onClapProgress?.(0, 0);
            }
          }, 1150);
        }
      }

      this.clapRaf = requestAnimationFrame(loop);
    };
    this.clapRaf = requestAnimationFrame(loop);
  }

  startContinuousRecognition() {
    if (this.wakeEnabled) {
      this.ensureMicPipeline();
    } else {
      this._emitWakeStatus();
    }
  }

  setWakeEnabled(enabled) {
    this.wakeEnabled = Boolean(enabled);
    if (this.wakeEnabled) {
      this.ensureMicPipeline();
    } else {
      this.wakeCapturing = false;
      this.wakeBuffers = [];
    }
    this._emitWakeStatus();
  }
}

window.JarvisVoiceEngine = JarvisVoiceEngine;
