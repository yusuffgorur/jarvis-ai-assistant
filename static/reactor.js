/* =========================================================
   ARC REACTOR CANVAS ENGINE & PROCEDURAL STARK SFX ENGINE
   ========================================================= */

class StarkAudioSFX {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTone(freq, duration, type = "sine", gainVal = 0.08, delay = 0) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  boot() {
    this.playTone(220, 0.25, "sine", 0.06, 0.0);
    this.playTone(330, 0.25, "triangle", 0.06, 0.12);
    this.playTone(523.25, 0.35, "sine", 0.07, 0.25);
    this.playTone(880, 0.45, "sine", 0.05, 0.42);
  }

  powerUp() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Cinematic Stark Arc Reactor rising turbine power-up sweep
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(65, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.95);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.07, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(300, now);
    lp.frequency.exponentialRampToValueAtTime(2400, now + 0.9);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 1.2);

    // Harmonic Stark crystal lock-in chord
    this.playTone(330, 0.35, "sine", 0.06, 0.55);
    this.playTone(523.25, 0.45, "sine", 0.07, 0.72);
    this.playTone(783.99, 0.55, "sine", 0.05, 0.88);
  }

  wake() {
    this.playTone(620, 0.12, "sine", 0.08, 0);
    this.playTone(980, 0.18, "sine", 0.08, 0.09);
  }

  confirm() {
    this.playTone(540, 0.09, "triangle", 0.05, 0);
    this.playTone(760, 0.11, "sine", 0.05, 0.07);
  }

  click() {
    this.playTone(1100, 0.04, "sine", 0.03, 0);
  }

  alarm() {
    for (let i = 0; i < 3; i++) {
      this.playTone(880, 0.16, "sawtooth", 0.08, i * 0.26);
      this.playTone(660, 0.16, "sawtooth", 0.07, i * 0.26 + 0.12);
    }
  }
}

class ArcReactorRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.dpr = window.devicePixelRatio || 1;
    this.size = 274;
    this.canvas.width = this.size * this.dpr;
    this.canvas.height = this.size * this.dpr;
    this.ctx.scale(this.dpr, this.dpr);

    this.state = "dormant"; // dormant | idle | listening | thinking | speaking | alert
    this.paused = false;
    this.powerLevel = 0.08;       // 0.08 = dim unlit dormant core, 1.0 = full Stark power!
    this.targetPowerLevel = 0.08;
    this.ignitionWaves = [];
    this.time = 0;
    this.speakEnergy = 0;
    this.liveSpectrum = null;
    this.micAnalyser = null;
    this.micData = null;

    this.particles = Array.from({ length: 28 }, () => ({
      angle: Math.random() * Math.PI * 2,
      radius: 42 + Math.random() * 68,
      speed: (Math.random() - 0.5) * 0.015,
      size: 1 + Math.random() * 1.6,
      alpha: 0.25 + Math.random() * 0.55,
    }));

    this.startLoop();
  }

  setState(newState) {
    this.state = newState;
    if (newState === "dormant") {
      this.targetPowerLevel = 0.08;
    } else if (this.targetPowerLevel < 0.95) {
      this.targetPowerLevel = 1.0;
    }
  }

  pulseClap(level = 0.42) {
    this.targetPowerLevel = level;
    this.ignitionWaves.push({ r: 22, maxR: 118, alpha: 0.75 });
  }

  ignite() {
    this.state = "idle";
    this.targetPowerLevel = 1.0;
    this.ignitionWaves.push({ r: 18, maxR: 122, alpha: 1.0 });
    setTimeout(() => this.ignitionWaves.push({ r: 16, maxR: 122, alpha: 0.8 }), 160);
  }

  setPaused(val) {
    this.paused = Boolean(val);
  }

  setSpeakEnergy(val) {
    this.speakEnergy = Math.max(0, Math.min(1, val));
  }

  setAudioSpectrum(freqArray) {
    this.liveSpectrum = freqArray;
  }

  async attachMicrophone() {
    if (this.micAnalyser || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      this.micAnalyser = analyser;
      this.micData = new Uint8Array(analyser.frequencyBinCount);
    } catch {
      // Mic visualizer is optional; speech recognition can still work independently
    }
  }

  getPalette() {
    const theme = document.documentElement.getAttribute("data-theme") || "cyan";
    if (this.state === "alert" || theme === "combat") {
      return { main: "255, 59, 92", accent: "255, 179, 0", core: "255, 220, 228" };
    }
    if (this.state === "thinking" || theme === "amber") {
      return { main: "255, 179, 0", accent: "255, 230, 120", core: "255, 248, 220" };
    }
    return { main: "0, 229, 255", accent: "0, 255, 213", core: "220, 252, 255" };
  }

  startLoop() {
    const draw = () => {
      if (!this.paused) {
        this.render();
      }
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  }

  render() {
    const ctx = this.ctx;
    const S = this.size;
    const cx = S / 2;
    const cy = S / 2;
    const pal = this.getPalette();

    // Smoothly ramp Arc Reactor power (dim dormant -> bright full ignition)
    this.powerLevel += (this.targetPowerLevel - this.powerLevel) * 0.065;
    const pwr = this.powerLevel;

    const speedMult =
      this.state === "dormant" ? (0.12 + pwr * 0.5) :
      this.state === "thinking" ? 2.8 :
      this.state === "listening" ? 1.8 :
      this.state === "speaking" ? 1.5 :
      this.state === "alert" ? 2.4 : 0.7;

    this.time += 0.016 * speedMult;

    // Gather audio energy (prefer live Web Audio spectrum from VoiceEngine for exact mic & TTS sync)
    let audioLevels = null;
    let avgEnergy = 0;
    if (this.state === "dormant") {
      avgEnergy = 0.015 * (0.5 + 0.5 * Math.sin(this.time * 4));
    } else if (this.liveSpectrum && (this.state === "listening" || this.state === "speaking")) {
      audioLevels = this.liveSpectrum;
      let sum = 0;
      for (let i = 0; i < audioLevels.length; i++) sum += audioLevels[i];
      avgEnergy = Math.min(1, (sum / (audioLevels.length * 255)) * 1.9);
    } else if (this.state === "listening" && this.micAnalyser && this.micData) {
      this.micAnalyser.getByteFrequencyData(this.micData);
      audioLevels = this.micData;
      let sum = 0;
      for (let i = 0; i < this.micData.length; i++) sum += this.micData[i];
      avgEnergy = sum / (this.micData.length * 255);
    } else if (this.state === "speaking") {
      avgEnergy = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(this.time * 10)) * (this.speakEnergy || 0.7);
    } else if (this.state === "thinking") {
      avgEnergy = 0.25 + 0.15 * Math.sin(this.time * 6);
    } else {
      avgEnergy = 0.08 + 0.04 * Math.sin(this.time * 2.2);
    }

    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.globalAlpha = 0.24 + pwr * 0.76;

    // 1. Ambient Core Halo
    const haloGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 132);
    haloGrad.addColorStop(0, `rgba(${pal.core}, ${0.44 + avgEnergy * 0.36})`);
    haloGrad.addColorStop(0.32, `rgba(${pal.main}, ${0.22 + avgEnergy * 0.26})`);
    haloGrad.addColorStop(0.75, `rgba(${pal.main}, 0.04)`);
    haloGrad.addColorStop(1, `rgba(${pal.main}, 0)`);
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, 132, 0, Math.PI * 2);
    ctx.fill();

    // 1b. Iron Man Helmet Azimuth Compass Ring & 4 Diagonal Targeting Calipers
    const caliperR = (this.state === "listening" || this.state === "thinking") ? 123 : 129;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.time * 0.08);
    ctx.strokeStyle = `rgba(${pal.main}, 0.36)`;
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI / 2) + Math.PI / 4;
      ctx.beginPath();
      ctx.arc(0, 0, caliperR, a - 0.16, a + 0.16);
      ctx.stroke();
    }
    // Azimuth degree numbers (000 / 090 / 180 / 270)
    if (pwr > 0.35) {
      ctx.font = '700 8px "JetBrains Mono", monospace';
      ctx.fillStyle = `rgba(${pal.main}, ${0.55 * pwr})`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const degs = ["000°", "090°", "180°", "270°"];
      for (let i = 0; i < 4; i++) {
        const a = i * (Math.PI / 2) - Math.PI / 2;
        ctx.fillText(degs[i], Math.cos(a) * 126, Math.sin(a) * 126);
      }
    }
    ctx.restore();

    // 2. Outer Degree Tick Ring
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.time * 0.15);
    for (let i = 0; i < 72; i++) {
      const ang = (i / 72) * Math.PI * 2;
      const isMajor = i % 6 === 0;
      const r1 = isMajor ? 107 : 112;
      const r2 = 117;
      ctx.strokeStyle = `rgba(${pal.main}, ${isMajor ? 0.72 : 0.25})`;
      ctx.lineWidth = isMajor ? 1.6 : 0.9;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
      ctx.lineTo(Math.cos(ang) * r2, Math.sin(ang) * r2);
      ctx.stroke();
    }
    ctx.restore();

    // 3. Counter-rotating Segmented Tactical Arcs
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-this.time * 0.45);
    ctx.strokeStyle = `rgba(${pal.main}, 0.72)`;
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 4; i++) {
      const start = i * (Math.PI / 2) + 0.18;
      const end = start + Math.PI / 2 - 0.55;
      ctx.beginPath();
      ctx.arc(0, 0, 96, start, end);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Radial Audio Frequency Visualizer Ring (64 bars)
    const barCount = 64;
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < barCount; i++) {
      const ang = (i / barCount) * Math.PI * 2 - Math.PI / 2;
      let mag = 0.08;
      if (audioLevels) {
        mag = (audioLevels[i % audioLevels.length] || 0) / 255;
      } else if (this.state === "speaking") {
        mag = 0.15 + 0.65 * Math.abs(Math.sin(this.time * 9 + i * 0.45) * Math.cos(this.time * 4 - i * 0.2));
      } else if (this.state === "thinking") {
        const wave = Math.sin(ang * 3 - this.time * 7);
        mag = 0.12 + Math.max(0, wave) * 0.45;
      } else {
        mag = 0.06 + 0.06 * Math.sin(this.time * 2.5 + i * 0.35);
      }

      const barLen = 4 + mag * 22;
      const rStart = 70;
      ctx.strokeStyle = `rgba(${pal.accent}, ${0.32 + mag * 0.68})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * rStart, Math.sin(ang) * rStart);
      ctx.lineTo(Math.cos(ang) * (rStart + barLen), Math.sin(ang) * (rStart + barLen));
      ctx.stroke();
    }
    ctx.restore();

    // 5. Inner Arc Reactor Coil Ring (10 copper/cyan palladium coils)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.time * 0.3);
    ctx.strokeStyle = `rgba(${pal.main}, 0.85)`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      ctx.save();
      ctx.rotate(ang);
      ctx.fillStyle = `rgba(${pal.main}, ${0.35 + avgEnergy * 0.4})`;
      ctx.strokeStyle = `rgba(${pal.core}, 0.85)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(45, -4, 15, 8, 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // 6. Floating Energy Particles
    ctx.save();
    ctx.translate(cx, cy);
    for (const p of this.particles) {
      p.angle += p.speed * speedMult;
      const x = Math.cos(p.angle) * p.radius;
      const y = Math.sin(p.angle) * p.radius;
      ctx.fillStyle = `rgba(${pal.core}, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 7. Central Stark Core (Triangle-in-Circle Mark VII Core)
    const pulseR = 32 + avgEnergy * 6;
    const coreGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, pulseR);
    coreGrad.addColorStop(0, `rgba(255, 255, 255, 0.96)`);
    coreGrad.addColorStop(0.45, `rgba(${pal.core}, 0.8)`);
    coreGrad.addColorStop(0.85, `rgba(${pal.main}, 0.45)`);
    coreGrad.addColorStop(1, `rgba(${pal.main}, 0.05)`);

    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
    ctx.fill();

    // Inner glowing Stark inverted triangle
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.sin(this.time * 0.8) * 0.04);
    ctx.strokeStyle = `rgba(255, 255, 255, 0.92)`;
    ctx.lineWidth = 2;
    ctx.shadowColor = `rgb(${pal.main})`;
    ctx.shadowBlur = 12;
    const triR = 19 + avgEnergy * 3;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = (i * 2 * Math.PI) / 3 + Math.PI / 2;
      const tx = Math.cos(a) * triR;
      const ty = Math.sin(a) * triR;
      if (i === 0) ctx.moveTo(tx, ty);
      else ctx.lineTo(tx, ty);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // 8. Ignition / Clap Expanding Energy Waves
    for (let i = this.ignitionWaves.length - 1; i >= 0; i--) {
      const w = this.ignitionWaves[i];
      w.r += (w.maxR - w.r) * 0.11 + 1.8;
      w.alpha -= 0.026;
      if (w.alpha <= 0) {
        this.ignitionWaves.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = `rgba(${pal.main}, ${w.alpha})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, w.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

window.StarkAudioSFX = StarkAudioSFX;
window.ArcReactorRenderer = ArcReactorRenderer;
