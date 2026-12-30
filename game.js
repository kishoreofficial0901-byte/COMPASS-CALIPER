/**
 * G0763: Compass Caliper
 * 2D HTML5 Canvas foundation with cartographer sea-chart visual identity.
 */
(() => {
  'use strict';

  /* -------------------------------------------------------------------------- */
  /* Centralized Configuration                                                  */
  /* -------------------------------------------------------------------------- */
  const CONFIG = Object.freeze({
    title: 'G0763: Compass Caliper',
    canvasId: 'gameCanvas',
    logicalWidth: 1280,
    logicalHeight: 720,
    maxDeltaSeconds: 0.05,
    gridSpacing: 64,
    borderMargin: 28,
    colors: Object.freeze({
      oceanDeep: '#0c1822',
      oceanCenter: '#162b3a',
      gridMinor: 'rgba(158, 176, 189, 0.06)',
      gridMajor: 'rgba(158, 176, 189, 0.14)',
      rhumbLine: 'rgba(79, 157, 166, 0.12)',
      brass: '#c99c47',
      brassBright: '#e6c274',
      brassDim: 'rgba(201, 156, 71, 0.32)',
      parchment: '#ebe1ca',
      textMuted: '#9eb0bd',
      crimson: '#c95448',
      teal: '#4f9da6',
    }),
  });
  const TIMER_WARNING_MARKS = Object.freeze([10, 5]);

  /* -------------------------------------------------------------------------- */
  /* Shared State                                                               */
  /* -------------------------------------------------------------------------- */
  const state = {
    canvas: null,
    ctx: null,
    dpr: 1,
    isRunning: false,
    rafId: null,
    lastTimestamp: 0,
    elapsedTime: 0,
    deltaTime: 0,
    frameCount: 0,
    fps: 0,
    compassAngle: 0,
    currentScreen: 'titleScreen',
    isPaused: false,
    selectedLevel: { id: 1, name: 'Calm Harbor' },
    settings: {
      showDebugOverlay: true,
      animateCompass: true,
      showRhumbLines: true,
    },
    visualEffects: {
      particles: [],
    },
    input: {
      keys: new Set(),
      mouseX: 640,
      mouseY: 360,
      hasMouseMoved: false,
      isDraggingJaws: false,
      dragStartX: 0,
      dragStartJawSpread: 38,
    },
    caliper: {
      x: 640,
      y: 360,
      vx: 0,
      vy: 0,
      angle: -Math.PI / 2,
      jawSpread: 38,
      targetJawSpread: 38,
      jawActive: false,
      speed: 0,
      matchState: 'idle', // 'idle' | 'close' | 'locked'
      onRoute: false,
    },
    measurement: {
      components: [],
      pulses: [],
      spawnTimer: 0.6,
      spawnInterval: 2.6,
      maxActive: 4,
      matchedCount: 0,
      rejectedCount: 0,
      tolerance: 3.5,
      closeTolerance: 8.5,
      nextId: 1,
    },
    combo: {
      count: 0,
      best: 0,
      multiplier: 1,
      score: 0,
      flashTimer: 0,
    },
    timer: {
      initial: 60,
      max: 90,
      remaining: 60,
      active: false,
      warningMarks: new Set(),
      hudUpdateAccumulator: 0,
    },
    storms: {
      active: [],
      spawnTimer: 5.5,
      spawnInterval: 9.0,
      maxStorms: 2,
      warningDuration: 2.2,
      activeDuration: 6.5,
      radius: 54,
    },
  };

  /* -------------------------------------------------------------------------- */
  /* Audio Feedback Hooks (Web Audio Synth, zero external assets)               */
  /* -------------------------------------------------------------------------- */
  const AudioFX = {
    ctx: null,
    masterGain: null,
    engineOscillator: null,
    engineGain: null,
    musicTimer: null,
    musicStep: 0,
    muted: false,
    volume: 0.35,
    jawCooldown: 0,
    musicNotes: [220, 277.18, 329.63, 277.18, 196, 246.94, 293.66, 246.94],

    ensureContext() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch((error) => console.warn('Audio could not resume.', error));
        return this.ctx;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.volume;
        this.masterGain.connect(this.ctx.destination);
      } catch (error) {
        console.warn('Audio is unavailable.', error);
        return null;
      }
      return this.ctx;
    },

    loadPreferences() {
      try {
        const saved = JSON.parse(localStorage.getItem('compassCaliperAudio') || '{}');
        this.muted = saved.muted === true;
        if (Number.isFinite(saved.volume)) this.volume = Math.max(0, Math.min(1, saved.volume));
      } catch (error) {
        console.warn('Saved audio preferences could not be read.', error);
      }
    },

    savePreferences() {
      try {
        localStorage.setItem('compassCaliperAudio', JSON.stringify({
          muted: this.muted,
          volume: this.volume,
        }));
      } catch (error) {
        console.warn('Audio preferences could not be saved.', error);
      }
    },

    setMuted(muted) {
      this.muted = muted;
      this.applyMasterVolume();
      this.savePreferences();
    },

    setVolume(volume) {
      this.volume = Math.max(0, Math.min(1, volume));
      this.applyMasterVolume();
      this.savePreferences();
    },

    applyMasterVolume() {
      if (!this.masterGain) return;
      const target = this.muted ? 0 : this.volume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.025);
    },

    startMusic() {
      const ctx = this.ensureContext();
      if (!ctx || this.musicTimer !== null) return;
      const playNextNote = () => {
        const note = this.musicNotes[this.musicStep % this.musicNotes.length];
        this.playTone(note, 0.48, 'sine', 0.018);
        if (this.musicStep % 4 === 0) this.playTone(note / 2, 0.9, 'triangle', 0.014);
        this.musicStep += 1;
      };
      playNextNote();
      this.musicTimer = window.setInterval(playNextNote, 620);
    },

    startEngine() {
      const ctx = this.ensureContext();
      if (!ctx || this.engineOscillator) return;
      try {
        this.engineOscillator = ctx.createOscillator();
        this.engineGain = ctx.createGain();
        this.engineOscillator.type = 'triangle';
        this.engineOscillator.frequency.value = 58;
        this.engineGain.gain.value = 0;
        this.engineOscillator.connect(this.engineGain);
        this.engineGain.connect(this.masterGain);
        this.engineOscillator.start();
      } catch (error) {
        console.warn('Vehicle audio could not start.', error);
      }
    },

    updateEngine(speed, active) {
      if (!this.engineGain || !this.ctx) return;
      const intensity = active ? Math.min(1, speed / 260) : 0;
      this.engineOscillator.frequency.setTargetAtTime(54 + intensity * 38, this.ctx.currentTime, 0.08);
      this.engineGain.gain.setTargetAtTime(intensity * 0.035, this.ctx.currentTime, 0.08);
    },

    playTone(freq, duration, type = 'sine', gainVal = 0.08) {
      const ctx = this.ensureContext();
      if (!ctx || !this.masterGain) return;
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        gain.gain.setValueAtTime(gainVal, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.onended = () => {
          osc.disconnect();
          gain.disconnect();
        };
        osc.start();
        osc.stop(ctx.currentTime + duration);
      } catch (error) {
        console.warn('Sound effect could not play.', error);
      }
    },

    onJawAdjust() {
      this.playTone(360, 0.07, 'square', 0.025);
    },

    onCleanPass(comboCount) {
      const base = 440 + Math.min(comboCount, 10) * 38;
      this.playTone(base, 0.14, 'triangle', 0.07);
      if (comboCount > 0 && comboCount % 5 === 0) {
        this.onComboMilestone();
      }
    },

    onComboMilestone() {
      this.playTone(660, 0.18, 'sine', 0.06);
      window.setTimeout(() => this.playTone(880, 0.24, 'sine', 0.07), 70);
    },

    onReject() {
      this.playTone(170, 0.22, 'sawtooth', 0.06);
    },

    onStormWarning() {
      this.playTone(290, 0.16, 'triangle', 0.05);
      window.setTimeout(() => this.playTone(220, 0.22, 'triangle', 0.05), 140);
    },

    onCountdownWarning(seconds) {
      this.playTone(seconds <= 5 ? 220 : 330, 0.18, 'triangle', 0.045);
    },
  };

  const VisualFX = {
    timers: new Map(),

    trigger(type) {
      const frame = document.getElementById('canvasFrame');
      if (!frame) return;
      const className = `fx-${type}`;
      const previousTimer = this.timers.get(className);
      if (previousTimer) window.clearTimeout(previousTimer);
      frame.classList.remove(className);
      void frame.offsetWidth;
      frame.classList.add(className);
      const timer = window.setTimeout(() => {
        frame.classList.remove(className);
        this.timers.delete(className);
      }, 700);
      this.timers.set(className, timer);
    },

    reset() {
      const frame = document.getElementById('canvasFrame');
      this.timers.forEach((timer, className) => {
        window.clearTimeout(timer);
        frame?.classList.remove(className);
      });
      this.timers.clear();
    },

    burst(x, y, color, count = 22) {
      for (let i = 0; i < count; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 55 + Math.random() * 185;
        state.visualEffects.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          radius: 2 + Math.random() * 3,
          age: 0,
          duration: 0.45 + Math.random() * 0.45,
          color,
        });
      }
    },

    update(dt) {
      state.visualEffects.particles.forEach((particle) => {
        particle.age += dt;
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        particle.vx *= Math.exp(-2.2 * dt);
        particle.vy *= Math.exp(-2.2 * dt);
      });
      state.visualEffects.particles = state.visualEffects.particles.filter(
        (particle) => particle.age < particle.duration
      );
    },
  };

  /* -------------------------------------------------------------------------- */
  /* Lightweight 2D Collision Module (Squared-Distance Math)                    */
  /* -------------------------------------------------------------------------- */
  const Collision = {
    distSq(ax, ay, bx, by) {
      const dx = ax - bx;
      const dy = ay - by;
      return dx * dx + dy * dy;
    },

    circleOverlap(ax, ay, ar, bx, by, br) {
      const sum = ar + br;
      return this.distSq(ax, ay, bx, by) <= sum * sum;
    },

    pointToSegmentDistSq(px, py, x1, y1, x2, y2) {
      const vx = x2 - x1;
      const vy = y2 - y1;
      const lenSq = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / lenSq));
      const cx = x1 + t * vx;
      const cy = y1 + t * vy;
      return this.distSq(px, py, cx, cy);
    },

    isOnActiveRoute(x, y, paths, threshold = 24) {
      const threshSq = threshold * threshold;
      for (let i = 0; i < paths.length; i += 1) {
        const p = paths[i];
        if (this.pointToSegmentDistSq(x, y, p.from.x, p.from.y, p.to.x, p.to.y) <= threshSq) {
          return true;
        }
      }
      return false;
    },

    separateComponents(components) {
      for (let i = 0; i < components.length; i += 1) {
        const a = components[i];
        const ra = Math.max(20, a.targetJaw * 0.72);
        for (let j = i + 1; j < components.length; j += 1) {
          const b = components[j];
          const rb = Math.max(20, b.targetJaw * 0.72);
          const minDist = ra + rb;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > 0 && dSq < minDist * minDist) {
            const d = Math.sqrt(dSq);
            const overlap = (minDist - d) * 0.5;
            const nx = dx / d;
            const ny = dy / d;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;
          }
        }
      }
    },
  };

  /* -------------------------------------------------------------------------- */
  /* Canvas Module                                                              */
  /* -------------------------------------------------------------------------- */
  const CanvasModule = {
    init(canvasId) {
      const canvas = document.getElementById(canvasId);
      if (!canvas) {
        throw new Error(`Canvas element "#${canvasId}" not found.`);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Unable to acquire 2D rendering context.');
      }

      state.canvas = canvas;
      state.ctx = ctx;
      this.resize();
    },

    resize() {
      const { canvas, ctx } = state;
      if (!canvas || !ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      state.dpr = dpr;

      canvas.width = Math.round(CONFIG.logicalWidth * dpr);
      canvas.height = Math.round(CONFIG.logicalHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    },
  };

  /* -------------------------------------------------------------------------- */
  /* Gameplay World Objects (Separated from Background Layer)                   */
  /* -------------------------------------------------------------------------- */
  const SORTING_STATIONS = Object.freeze([
    { id: 'NW', code: 'STN-A', label: 'NORTH · AZIMUTH', x: 250, y: 200, radius: 66, accent: '#e6c274' },
    { id: 'NE', code: 'STN-B', label: 'EAST · BEARING', x: 1030, y: 200, radius: 66, accent: '#4f9da6' },
    { id: 'SW', code: 'STN-C', label: 'WEST · VERNIER', x: 250, y: 520, radius: 66, accent: '#c95448' },
    { id: 'SE', code: 'STN-D', label: 'SOUTH · CALIBRATE', x: 1030, y: 520, radius: 66, accent: '#9eb0bd' },
  ]);

  const NAVIGATION_PATHS = Object.freeze([
    { from: { x: 250, y: 200 }, to: { x: 640, y: 360 }, bearing: '118°' },
    { from: { x: 1030, y: 200 }, to: { x: 640, y: 360 }, bearing: '242°' },
    { from: { x: 250, y: 520 }, to: { x: 640, y: 360 }, bearing: '062°' },
    { from: { x: 1030, y: 520 }, to: { x: 640, y: 360 }, bearing: '298°' },
  ]);

  const EXTRA_SORTING_NODES = Object.freeze([
    { id: 'NR', code: 'STN-E', label: 'NORTH · RELAY', x: 640, y: 120, radius: 52, accent: '#e6c274' },
    { id: 'SR', code: 'STN-F', label: 'SOUTH · RELAY', x: 640, y: 600, radius: 52, accent: '#4f9da6' },
  ]);

  const EXTRA_NAVIGATION_PATHS = Object.freeze([
    { from: { x: 640, y: 120 }, to: { x: 640, y: 360 }, bearing: '180°' },
    { from: { x: 640, y: 600 }, to: { x: 640, y: 360 }, bearing: '000°' },
  ]);

  const ALL_SORTING_STATIONS = Object.freeze([...SORTING_STATIONS, ...EXTRA_SORTING_NODES]);
  const ALL_NAVIGATION_PATHS = Object.freeze([...NAVIGATION_PATHS, ...EXTRA_NAVIGATION_PATHS]);

  const COMPONENT_TYPES = Object.freeze([
    { key: 'GEAR', label: 'GEAR', color: '#e6c274', shape: 'gear', minJaw: 24, maxJaw: 44, speed: 34 },
    { key: 'FLANGE', label: 'FLANGE', color: '#4f9da6', shape: 'flange', minJaw: 34, maxJaw: 56, speed: 30 },
    { key: 'BEARING', label: 'BEARING', color: '#cbd5df', shape: 'bearing', minJaw: 28, maxJaw: 50, speed: 38 },
    { key: 'COUPLER', label: 'COUPLER', color: '#c95448', shape: 'coupler', minJaw: 40, maxJaw: 68, speed: 26 },
  ]);

  /* -------------------------------------------------------------------------- */
  /* Background Layer Renderer (Static Sea Chart & Markings)                    */
  /* -------------------------------------------------------------------------- */
  const ChartBackground = {
    render(ctx, currentState) {
      this.drawSeaChartBase(ctx);
      this.drawBathymetryContours(ctx);
      this.drawNavigationGrid(ctx);

      if (currentState.settings.showRhumbLines) {
        this.drawRhumbLines(ctx);
      }

      this.drawNavigationPaths(ctx);
      this.drawChartBorderAndCoords(ctx);
      this.drawMeasurementScale(ctx);
    },

    drawSeaChartBase(ctx) {
      const { logicalWidth: w, logicalHeight: h, colors } = CONFIG;
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 60, w * 0.5, h * 0.5, w * 0.65);
      grad.addColorStop(0, colors.oceanCenter);
      grad.addColorStop(1, colors.oceanDeep);

      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    },

    drawBathymetryContours(ctx) {
      const cx = CONFIG.logicalWidth * 0.5;
      const cy = CONFIG.logicalHeight * 0.5;

      ctx.save();
      ctx.strokeStyle = 'rgba(79, 157, 166, 0.08)';
      ctx.lineWidth = 1;

      const radii = [145, 225, 325, 435, 550];
      radii.forEach((r, idx) => {
        ctx.beginPath();
        ctx.setLineDash(idx % 2 === 0 ? [] : [8, 8]);
        ctx.ellipse(cx, cy, r * 1.18, r * 0.78, idx * 0.1, 0, Math.PI * 2);
        ctx.stroke();
      });

      ctx.restore();
    },

    drawNavigationGrid(ctx) {
      const { logicalWidth: w, logicalHeight: h, gridSpacing: step, borderMargin: m, colors } = CONFIG;

      ctx.save();
      ctx.lineWidth = 1;

      for (let x = m; x <= w - m; x += step) {
        const isMajor = (x - m) % (step * 2) === 0;
        ctx.strokeStyle = isMajor ? colors.gridMajor : colors.gridMinor;
        ctx.beginPath();
        ctx.moveTo(x + 0.5, m);
        ctx.lineTo(x + 0.5, h - m);
        ctx.stroke();
      }

      for (let y = m; y <= h - m; y += step) {
        const isMajor = (y - m) % (step * 2) === 0;
        ctx.strokeStyle = isMajor ? colors.gridMajor : colors.gridMinor;
        ctx.beginPath();
        ctx.moveTo(m, y + 0.5);
        ctx.lineTo(w - m, y + 0.5);
        ctx.stroke();
      }

      ctx.restore();
    },

    drawRhumbLines(ctx) {
      const cx = CONFIG.logicalWidth * 0.5;
      const cy = CONFIG.logicalHeight * 0.5;
      const rayLength = 900;

      ctx.save();
      ctx.strokeStyle = CONFIG.colors.rhumbLine;
      ctx.lineWidth = 1;

      for (let i = 0; i < 16; i += 1) {
        const angle = (i * Math.PI * 2) / 16;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(angle) * rayLength, cy + Math.sin(angle) * rayLength);
        ctx.stroke();
      }

      ctx.restore();
    },

    drawNavigationPaths(ctx) {
      const paths = state.selectedLevel.advancedChart
        ? ALL_NAVIGATION_PATHS
        : NAVIGATION_PATHS;

      ctx.save();
      paths.forEach((path) => {
        // Dashed route line between sorting station and central compass hub
        ctx.strokeStyle = 'rgba(230, 194, 116, 0.28)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([7, 7]);
        ctx.beginPath();
        ctx.moveTo(path.from.x, path.from.y);
        ctx.lineTo(path.to.x, path.to.y);
        ctx.stroke();

        // Midpoint waypoint diamond & bearing readout
        const mx = (path.from.x + path.to.x) * 0.5;
        const my = (path.from.y + path.to.y) * 0.5;
        ctx.setLineDash([]);
        ctx.fillStyle = CONFIG.colors.oceanDeep;
        ctx.strokeStyle = 'rgba(230, 194, 116, 0.65)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(mx, my - 5);
        ctx.lineTo(mx + 5, my);
        ctx.lineTo(mx, my + 5);
        ctx.lineTo(mx - 5, my);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.fillStyle = 'rgba(235, 225, 202, 0.72)';
        ctx.textAlign = 'center';
        ctx.fillText(path.bearing, mx, my - 10);
      });
      ctx.restore();
    },

    drawChartBorderAndCoords(ctx) {
      const { logicalWidth: w, logicalHeight: h, borderMargin: m, colors } = CONFIG;

      ctx.save();

      // Double brass frame
      ctx.strokeStyle = colors.brass;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(m, m, w - m * 2, h - m * 2);

      ctx.strokeStyle = colors.brassDim;
      ctx.lineWidth = 1;
      ctx.strokeRect(m - 10, m - 10, w - (m - 10) * 2, h - (m - 10) * 2);

      // Alternating degree blocks
      const block = 64;
      for (let x = m; x < w - m; x += block) {
        if (((x - m) / block) % 2 === 0) {
          const width = Math.min(block, w - m - x);
          ctx.fillStyle = 'rgba(201, 156, 71, 0.16)';
          ctx.fillRect(x, m - 10, width, 10);
          ctx.fillRect(x, h - m, width, 10);
        }
      }
      for (let y = m; y < h - m; y += block) {
        if (((y - m) / block) % 2 === 0) {
          const height = Math.min(block, h - m - y);
          ctx.fillStyle = 'rgba(201, 156, 71, 0.16)';
          ctx.fillRect(m - 10, y, 10, height);
          ctx.fillRect(w - m, y, 10, height);
        }
      }

      // Longitude labels (top & bottom)
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = 'rgba(230, 194, 116, 0.78)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lonLabels = ['074°W', '073°W', '072°W', '071°W', '070°W', '069°W', '068°W', '067°W', '066°W'];
      lonLabels.forEach((label, i) => {
        const x = m + 64 + i * ((w - m * 2 - 128) / (lonLabels.length - 1));
        ctx.fillText(label, x, m - 19);
        ctx.fillText(label, x, h - m + 19);
      });

      // Latitude labels (left & right)
      const latLabels = ['42°N', '41°N', '40°N', '39°N', '38°N'];
      latLabels.forEach((label, i) => {
        const y = m + 60 + i * ((h - m * 2 - 120) / (latLabels.length - 1));
        ctx.save();
        ctx.translate(m - 19, y);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(label, 0, 0);
        ctx.restore();

        ctx.save();
        ctx.translate(w - m + 19, y);
        ctx.rotate(Math.PI / 2);
        ctx.fillText(label, 0, 0);
        ctx.restore();
      });

      ctx.restore();
    },

    drawMeasurementScale(ctx) {
      const { logicalHeight: h, borderMargin: m, colors } = CONFIG;
      const scaleX = m + 36;
      const scaleY = h - m - 22;
      const scaleWidth = 180;

      ctx.save();
      ctx.strokeStyle = 'rgba(235, 225, 202, 0.6)';
      ctx.fillStyle = colors.textMuted;
      ctx.lineWidth = 1;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';

      ctx.beginPath();
      ctx.moveTo(scaleX, scaleY);
      ctx.lineTo(scaleX + scaleWidth, scaleY);
      ctx.stroke();

      for (let i = 0; i <= 6; i += 1) {
        const x = scaleX + (i * scaleWidth) / 6;
        const tickH = i % 2 === 0 ? 7 : 4;
        ctx.beginPath();
        ctx.moveTo(x, scaleY - tickH);
        ctx.lineTo(x, scaleY + 2);
        ctx.stroke();

        if (i % 2 === 0) {
          ctx.fillText(`${i * 5} NM`, x, scaleY - 12);
        }
      }

      ctx.restore();
    },
  };

  /* -------------------------------------------------------------------------- */
  /* Foreground / Gameplay Layer Renderer                                       */
  /* -------------------------------------------------------------------------- */
  const Renderer = {
    render(currentState) {
      const { ctx } = state;

      // Layer 1: Background sea-chart environment
      ChartBackground.render(ctx, currentState);

      // Layer 2: Central calm compass rose hub
      this.drawCompassRose(ctx, CONFIG.logicalWidth * 0.5, CONFIG.logicalHeight * 0.5, 168, currentState.compassAngle);

      // Layer 3: Mechanical sorting stations (separate from background)
      const stations = currentState.selectedLevel.advancedChart
        ? ALL_SORTING_STATIONS
        : SORTING_STATIONS;
      stations.forEach((station) => {
        this.drawSortingStation(ctx, station, currentState.compassAngle);
      });

      // Layer 3.2: Declination storm zones
      this.drawDeclinationStorms(ctx, currentState.storms, currentState.elapsedTime);

      // Layer 3.5: Incoming measurable components & match pulses
      this.drawMeasurementComponents(ctx, currentState.measurement);

      // Layer 4: Azimuth-Needle Caliper (central playable vehicle)
      this.drawAzimuthCaliper(ctx, currentState.caliper);
      this.drawParticles(ctx, currentState.visualEffects.particles);

      // Layer 4.5: Combo HUD badge & Level 1 guided hint
      if (currentState.combo.count > 0 || currentState.combo.score > 0) {
        this.drawComboBadge(ctx, currentState.combo);
      }
      if (currentState.currentScreen === 'playPlaceholder' && currentState.selectedLevel.guided) {
        this.drawGuidedHint(ctx, currentState);
      }

      // Layer 5: Telemetry / Debug overlay
      if (currentState.settings.showDebugOverlay) {
        this.drawDebugOverlay(ctx, currentState);
      }
    },

    drawParticles(ctx, particles) {
      ctx.save();
      particles.forEach((particle) => {
        const opacity = 1 - particle.age / particle.duration;
        ctx.globalAlpha = opacity;
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.radius * opacity, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    },

    drawGuidedHint(ctx, currentState) {
      const done = currentState.measurement.matchedCount;
      const goal = currentState.selectedLevel.goalMatches || 5;
      let hint = 'STEP 1: Move with WASD / Arrow Keys toward an incoming part';
      if (done === 1) {
        hint = 'STEP 2: Adjust Vernier Jaws (Left-Drag / Wheel / Q·E) to match target width';
      } else if (done === 2) {
        hint = 'STEP 3: Keep jaws aligned for a Clean Pass — earn Combo & Bonus Time!';
      } else if (done >= 3) {
        hint = `PROGRESS: ${done}/${goal} Clean Passes completed — stay calm & precise`;
      }

      ctx.save();
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(11, 20, 28, 0.8)';
      ctx.fillRect(CONFIG.logicalWidth * 0.5 - 270, CONFIG.logicalHeight - 86, 540, 28);
      ctx.strokeStyle = 'rgba(230, 194, 116, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(CONFIG.logicalWidth * 0.5 - 270, CONFIG.logicalHeight - 86, 540, 28);
      ctx.fillStyle = '#e6c274';
      ctx.fillText(hint, CONFIG.logicalWidth * 0.5, CONFIG.logicalHeight - 72);
      ctx.restore();
    },

    drawComboBadge(ctx, combo) {
      const cx = CONFIG.logicalWidth * 0.5;
      const y = CONFIG.borderMargin + 28;
      const isHigh = combo.count >= 5;

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const scale = 1 + Math.min(0.22, combo.flashTimer * 0.6);
      ctx.translate(cx, y);
      ctx.scale(scale, scale);

      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = isHigh ? '#4fd1a5' : '#e6c274';
      const comboLabel = combo.count > 0
        ? `CLEAN PASS ×${combo.count}  ·  ${combo.multiplier}× MULT  ·  SCORE ${combo.score}`
        : `SCORE ${combo.score}`;
      ctx.fillText(comboLabel, 0, 0);

      if (isHigh) {
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.fillStyle = 'rgba(230, 194, 116, 0.9)';
        ctx.fillText('★ HIGH PRECISION STREAK', 0, 16);
      }

      ctx.restore();
    },

    drawDeclinationStorms(ctx, stormState, elapsed) {
      stormState.active.forEach((storm) => {
        const isWarning = storm.phase === 'warning';
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * (isWarning ? 10 : 5));

        ctx.save();
        ctx.translate(storm.x, storm.y);

        if (isWarning) {
          // Flashing warning perimeter
          ctx.strokeStyle = `rgba(230, 194, 116, ${(0.4 + pulse * 0.5).toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.arc(0, 0, storm.radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = `rgba(201, 84, 72, ${(0.08 + pulse * 0.08).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(0, 0, storm.radius, 0, Math.PI * 2);
          ctx.fill();

          ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#e6c274';
          ctx.fillText('▲ STORM WARNING', 0, 0);
        } else {
          // Active swirling declination vortex
          const grad = ctx.createRadialGradient(0, 0, 6, 0, 0, storm.radius);
          grad.addColorStop(0, 'rgba(201, 84, 72, 0.42)');
          grad.addColorStop(0.65, 'rgba(20, 16, 28, 0.58)');
          grad.addColorStop(1, 'rgba(201, 84, 72, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, storm.radius + 8, 0, Math.PI * 2);
          ctx.fill();

          // Rotating storm arcs
          ctx.save();
          ctx.rotate(storm.spin);
          ctx.strokeStyle = 'rgba(201, 84, 72, 0.78)';
          ctx.lineWidth = 2;
          for (let i = 0; i < 3; i += 1) {
            const start = (i * Math.PI * 2) / 3;
            ctx.beginPath();
            ctx.arc(0, 0, storm.radius * 0.72, start, start + Math.PI * 0.42);
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(0, 0, storm.radius * 0.44, start + 0.5, start + Math.PI * 0.9);
            ctx.stroke();
          }
          ctx.restore();

          ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ff9a8f';
          ctx.fillText('ROUTE BLOCKED', 0, 0);
        }

        ctx.restore();
      });
    },

    drawMeasurementComponents(ctx, measurement) {
      measurement.components.forEach((comp) => {
        const halfW = comp.targetJaw;
        const isLocked = comp.matchState === 'locked';
        const isClose = comp.matchState === 'close';
        const strokeColor = isLocked ? '#4fd1a5' : isClose ? '#e6c274' : '#4f9da6';

        ctx.save();
        ctx.translate(comp.x, comp.y);

        // Component guide ring
        ctx.strokeStyle = strokeColor;
        ctx.globalAlpha = isLocked ? 0.92 : 0.38;
        ctx.lineWidth = isLocked ? 2 : 1.25;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(22, halfW + 10), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Distinct mechanical body shape per component type
        const accent = isLocked ? '#4fd1a5' : isClose ? '#e6c274' : comp.color || '#4f9da6';
        ctx.fillStyle = '#182b38';
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.5;

        if (comp.shape === 'gear') {
          ctx.beginPath();
          const teeth = 10;
          const rOut = 18;
          const rIn = 13;
          for (let i = 0; i < teeth * 2; i += 1) {
            const r = i % 2 === 0 ? rOut : rIn;
            const a = (i * Math.PI) / teeth;
            const px = Math.cos(a) * r;
            const py = Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (comp.shape === 'flange') {
          ctx.beginPath();
          for (let i = 0; i < 8; i += 1) {
            const a = (i * Math.PI) / 4 + Math.PI / 8;
            const px = Math.cos(a) * 16;
            const py = Math.sin(a) * 16;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (comp.shape === 'bearing') {
          ctx.beginPath();
          ctx.arc(0, 0, 16, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, 0, 8, 0, Math.PI * 2);
          ctx.stroke();
        } else if (comp.shape === 'coupler') {
          ctx.beginPath();
          for (let i = 0; i < 6; i += 1) {
            const a = (i * Math.PI) / 3;
            const px = Math.cos(a) * 16;
            const py = Math.sin(a) * 16;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }

        // Horizontal machined span bar matching exact target jaw width
        ctx.fillStyle = 'rgba(24, 43, 56, 0.9)';
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.25;
        ctx.fillRect(-halfW, -5, halfW * 2, 10);
        ctx.strokeRect(-halfW, -5, halfW * 2, 10);

        // End flanges (exact visual width markers for jaws)
        ctx.fillStyle = isLocked ? '#4fd1a5' : accent;
        ctx.fillRect(-halfW - 3, -15, 6, 30);
        ctx.fillRect(halfW - 3, -15, 6, 30);

        // Center calibration tick
        ctx.strokeStyle = 'rgba(235, 225, 202, 0.75)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.lineTo(0, 10);
        ctx.stroke();

        // Target measurement label
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = isLocked ? '#4fd1a5' : '#ebe1ca';
        ctx.fillText(`${comp.label} · ${(halfW * 0.5).toFixed(1)} NM`, 0, -24);

        // Lock progress ring when within tolerance
        if (comp.lockProgress > 0) {
          ctx.strokeStyle = '#4fd1a5';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(26, halfW + 14), -Math.PI / 2, -Math.PI / 2 + comp.lockProgress * Math.PI * 2);
          ctx.stroke();
        }

        ctx.restore();
      });

      // Match confirmation ripple pulses
      measurement.pulses.forEach((p) => {
        ctx.save();
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = Math.max(0, 1 - p.age / p.duration);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius + p.age * 110, 0, Math.PI * 2);
        ctx.stroke();

        if (p.label) {
          ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = p.color;
          ctx.fillText(p.label, p.x, p.y - 26 - p.age * 28);
        }
        ctx.restore();
      });
    },

    drawAzimuthCaliper(ctx, caliper) {
      const { x, y, angle, jawSpread, jawActive, speed } = caliper;
      const { colors } = CONFIG;

      ctx.save();
      ctx.translate(x, y);

      // Ground contact shadow
      ctx.save();
      ctx.translate(4, 6);
      ctx.rotate(angle + Math.PI / 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(36, jawSpread + 12), 26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.rotate(angle + Math.PI / 2);

      // Subtle motion glow under chassis when moving (intensified on high combos)
      const isHighCombo = state.combo.count >= 5;
      if (speed > 12 || isHighCombo) {
        const glowAlpha = isHighCombo ? 0.55 : Math.min(0.45, speed / 420);
        ctx.strokeStyle = isHighCombo
          ? `rgba(79, 209, 165, ${glowAlpha.toFixed(2)})`
          : `rgba(79, 157, 166, ${glowAlpha.toFixed(2)})`;
        ctx.lineWidth = isHighCombo ? 2.5 : 2;
        ctx.beginPath();
        ctx.arc(0, 0, isHighCombo ? 44 : 40, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 1. Graduated Vernier Main Beam (crossbar)
      const beamHalfW = Math.max(58, jawSpread + 18);
      ctx.fillStyle = '#1f2e3a';
      ctx.strokeStyle = colors.brass;
      ctx.lineWidth = 1.5;
      ctx.fillRect(-beamHalfW, -8, beamHalfW * 2, 16);
      ctx.strokeRect(-beamHalfW, -8, beamHalfW * 2, 16);

      // Measurement tick markings along beam
      ctx.strokeStyle = 'rgba(235, 225, 202, 0.72)';
      ctx.lineWidth = 1;
      for (let tx = -beamHalfW + 6; tx <= beamHalfW - 6; tx += 8) {
        const major = Math.abs(Math.round(tx)) % 16 === 0;
        ctx.beginPath();
        ctx.moveTo(tx, -8);
        ctx.lineTo(tx, major ? -1 : -4);
        ctx.stroke();
      }

      // 2. Adjustable Vernier Jaws (left & right symmetrical sliding arms)
      const drawJaw = (dir) => {
        const jx = dir * jawSpread;
        ctx.save();
        ctx.fillStyle = jawActive ? '#e6c274' : '#c99c47';
        ctx.strokeStyle = '#14110b';
        ctx.lineWidth = 1.25;

        ctx.beginPath();
        ctx.moveTo(jx, -10);
        ctx.lineTo(jx + dir * 10, -10);
        ctx.lineTo(jx + dir * 6, -44);
        ctx.lineTo(jx - dir * 3, -52);
        ctx.lineTo(jx - dir * 4, -10);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Jaw slider collar
        ctx.fillStyle = '#253947';
        ctx.strokeStyle = colors.brassBright;
        ctx.lineWidth = 1;
        ctx.fillRect(jx - 6, -11, 12, 22);
        ctx.strokeRect(jx - 6, -11, 12, 22);
        ctx.restore();
      };
      drawJaw(-1);
      drawJaw(1);

      // 3. Central Mechanical Chassis (brass & dark steel housing)
      ctx.fillStyle = '#12222d';
      ctx.strokeStyle = colors.brassBright;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner azimuth ring
      ctx.strokeStyle = 'rgba(79, 157, 166, 0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.stroke();

      // Corner rivets on center ring
      for (let i = 0; i < 4; i += 1) {
        const a = Math.PI * 0.25 + (i * Math.PI) / 2;
        ctx.fillStyle = colors.brassBright;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 19, Math.sin(a) * 19, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Central Azimuth Needle
      ctx.fillStyle = colors.crimson;
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.lineTo(5, 0);
      ctx.lineTo(-5, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = colors.parchment;
      ctx.beginPath();
      ctx.moveTo(0, 22);
      ctx.lineTo(4, 0);
      ctx.lineTo(-4, 0);
      ctx.closePath();
      ctx.fill();

      // Center pivot cap
      ctx.fillStyle = colors.brassBright;
      ctx.strokeStyle = '#0c1822';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();

      // Live vernier measurement readout below vehicle
      ctx.save();
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      const readoutColor = caliper.matchState === 'locked'
        ? '#4fd1a5'
        : caliper.matchState === 'close'
          ? colors.brassBright
          : jawActive
            ? colors.brassBright
            : 'rgba(235, 225, 202, 0.85)';
      ctx.fillStyle = readoutColor;
      const statusSuffix = caliper.matchState === 'locked' ? ' · MATCH' : '';
      ctx.fillText(`JAW ${(jawSpread * 0.5).toFixed(1)} NM${statusSuffix}`, x, y + 52);
      ctx.restore();
    },

    drawSortingStation(ctx, station, rotation) {
      const { x, y, radius, code, label, accent } = station;

      ctx.save();
      ctx.translate(x, y);

      // Outer mechanical brass housing
      ctx.fillStyle = 'rgba(11, 20, 28, 0.82)';
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(201, 156, 71, 0.65)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Inner accent ring
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, radius - 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Rotating Vernier tick ring
      ctx.save();
      ctx.rotate(rotation * 0.5);
      for (let i = 0; i < 12; i += 1) {
        const a = (i * Math.PI * 2) / 12;
        ctx.strokeStyle = i % 3 === 0 ? accent : 'rgba(158, 176, 189, 0.35)';
        ctx.lineWidth = i % 3 === 0 ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (radius - 16), Math.sin(a) * (radius - 16));
        ctx.lineTo(Math.cos(a) * (radius - 10), Math.sin(a) * (radius - 10));
        ctx.stroke();
      }
      ctx.restore();

      // Four corner rivets on housing
      for (let i = 0; i < 4; i += 1) {
        const a = Math.PI * 0.25 + (i * Math.PI) / 2;
        ctx.fillStyle = 'rgba(230, 194, 116, 0.7)';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * (radius - 4), Math.sin(a) * (radius - 4), 2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Station code & readable label
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = accent;
      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(code, 0, -6);

      ctx.fillStyle = CONFIG.colors.parchment;
      ctx.font = '600 9px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillText(label, 0, 10);

      ctx.restore();
    },

    drawCompassRose(ctx, cx, cy, radius, rotation) {
      const { colors } = CONFIG;

      ctx.save();
      ctx.translate(cx, cy);

      // Outer static bezel rings
      ctx.strokeStyle = colors.brassDim;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(201, 156, 71, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 16, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, radius - 34, 0, Math.PI * 2);
      ctx.stroke();

      // Rotating inner rose & degree ticks
      ctx.save();
      ctx.rotate(rotation);

      for (let deg = 0; deg < 360; deg += 5) {
        const rad = (deg * Math.PI) / 180;
        const isCardinal = deg % 90 === 0;
        const isMajor = deg % 30 === 0;
        const isMid = deg % 15 === 0;
        const inner = isCardinal ? radius - 24 : isMajor ? radius - 18 : isMid ? radius - 12 : radius - 7;

        ctx.strokeStyle = isCardinal
          ? colors.brassBright
          : isMajor
            ? colors.brass
            : 'rgba(158, 176, 189, 0.35)';
        ctx.lineWidth = isCardinal ? 2 : isMajor ? 1.4 : 1;

        ctx.beginPath();
        ctx.moveTo(Math.cos(rad) * inner, Math.sin(rad) * inner);
        ctx.lineTo(Math.cos(rad) * radius, Math.sin(rad) * radius);
        ctx.stroke();
      }

      // Intercardinal star points
      for (let i = 0; i < 8; i += 1) {
        const angle = (i * Math.PI) / 4;
        const isMain = i % 2 === 0;
        const tip = isMain ? radius - 42 : radius - 86;
        const spread = isMain ? 16 : 11;

        ctx.save();
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(0, -tip);
        ctx.lineTo(spread, 0);
        ctx.lineTo(0, -10);
        ctx.closePath();
        ctx.fillStyle = isMain && i === 0 ? 'rgba(201, 84, 72, 0.45)' : 'rgba(201, 156, 71, 0.28)';
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(0, -tip);
        ctx.lineTo(-spread, 0);
        ctx.lineTo(0, -10);
        ctx.closePath();
        ctx.fillStyle = 'rgba(12, 24, 34, 0.45)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(201, 156, 71, 0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();

      // Static cardinal labels
      ctx.font = '700 14px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = colors.crimson;
      ctx.fillText('N', 0, -(radius + 30));
      ctx.fillStyle = colors.brassBright;
      ctx.fillText('S', 0, radius + 30);
      ctx.fillText('E', radius + 30, 0);
      ctx.fillText('W', -(radius + 30), 0);

      ctx.restore();
    },

    drawSideCompassDial(ctx, cx, cy, radius, rotation) {
      const { colors } = CONFIG;

      ctx.save();
      ctx.translate(cx, cy);

      ctx.strokeStyle = 'rgba(201, 156, 71, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(79, 157, 166, 0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, radius - 14, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(rotation);
      for (let i = 0; i < 24; i += 1) {
        const a = (i * Math.PI * 2) / 24;
        const inner = i % 3 === 0 ? radius - 12 : radius - 6;
        ctx.strokeStyle = i % 6 === 0 ? colors.brassBright : 'rgba(158, 176, 189, 0.35)';
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
        ctx.stroke();
      }

      // Mechanical needle
      ctx.strokeStyle = colors.crimson;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.lineTo(0, -(radius - 22));
      ctx.stroke();

      ctx.fillStyle = colors.brass;
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    },

    drawCaliperScaleArc(ctx, cx, cy, radius, rotation) {
      const { colors } = CONFIG;

      ctx.save();
      ctx.translate(cx, cy);

      ctx.strokeStyle = 'rgba(201, 156, 71, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, radius, -Math.PI * 0.75, Math.PI * 0.75);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, radius - 18, -Math.PI * 0.65, Math.PI * 0.65);
      ctx.strokeStyle = 'rgba(79, 157, 166, 0.25)';
      ctx.stroke();

      // Caliper jaw indicator
      ctx.rotate(Math.sin(rotation) * 0.5);
      ctx.strokeStyle = colors.brassBright;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(radius - 6, 0);
      ctx.stroke();

      ctx.fillStyle = colors.brass;
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    },

    drawChartBorder(ctx) {
      const { logicalWidth: w, logicalHeight: h, borderMargin: m, colors } = CONFIG;

      ctx.save();

      // Outer double brass frame
      ctx.strokeStyle = colors.brass;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(m, m, w - m * 2, h - m * 2);

      ctx.strokeStyle = colors.brassDim;
      ctx.lineWidth = 1;
      ctx.strokeRect(m - 8, m - 8, w - (m - 8) * 2, h - (m - 8) * 2);

      // Alternating cartographer border blocks
      const block = 64;
      for (let x = m; x < w - m; x += block) {
        if (((x - m) / block) % 2 === 0) {
          const width = Math.min(block, w - m - x);
          ctx.fillStyle = 'rgba(201, 156, 71, 0.16)';
          ctx.fillRect(x, m - 8, width, 8);
          ctx.fillRect(x, h - m, width, 8);
        }
      }

      for (let y = m; y < h - m; y += block) {
        if (((y - m) / block) % 2 === 0) {
          const height = Math.min(block, h - m - y);
          ctx.fillStyle = 'rgba(201, 156, 71, 0.16)';
          ctx.fillRect(m - 8, y, 8, height);
          ctx.fillRect(w - m, y, 8, height);
        }
      }

      ctx.restore();
    },

    drawMeasurementScale(ctx) {
      const { logicalWidth: w, logicalHeight: h, borderMargin: m, colors } = CONFIG;
      const scaleX = m + 36;
      const scaleY = h - m - 22;
      const scaleWidth = 180;

      ctx.save();
      ctx.strokeStyle = 'rgba(235, 225, 202, 0.55)';
      ctx.fillStyle = colors.textMuted;
      ctx.lineWidth = 1;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';

      ctx.beginPath();
      ctx.moveTo(scaleX, scaleY);
      ctx.lineTo(scaleX + scaleWidth, scaleY);
      ctx.stroke();

      for (let i = 0; i <= 6; i += 1) {
        const x = scaleX + (i * scaleWidth) / 6;
        const tickH = i % 2 === 0 ? 7 : 4;
        ctx.beginPath();
        ctx.moveTo(x, scaleY - tickH);
        ctx.lineTo(x, scaleY + 2);
        ctx.stroke();

        if (i % 2 === 0) {
          ctx.fillText(`${i * 5} NM`, x, scaleY - 12);
        }
      }

      ctx.restore();
    },

    drawDebugOverlay(ctx, currentState) {
      const { logicalWidth: w, borderMargin: m, colors } = CONFIG;

      ctx.save();
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = 'rgba(158, 176, 189, 0.72)';

      const deg = (((currentState.compassAngle * 180) / Math.PI) % 360 + 360) % 360;
      const text = `OK ${currentState.measurement.matchedCount}  |  ERR ${currentState.measurement.rejectedCount}  |  BRG ${deg.toFixed(1)}°  |  ${currentState.fps.toFixed(0)} FPS`;
      ctx.fillText(text, w - m - 16, CONFIG.logicalHeight - m - 14);

      ctx.restore();
    },
  };

  const TUTORIAL_STEPS = Object.freeze([
    {
      title: 'Move the Caliper',
      html: 'Use <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or <kbd>Arrow Keys</kbd> to steer the Azimuth-Needle Caliper across the chart.',
    },
    {
      title: 'Adjust Vernier Jaws',
      html: 'Hold <kbd>Left-Click</kbd> and drag horizontally, scroll the <kbd>Mouse Wheel</kbd>, or press <kbd>Q</kbd>/<kbd>E</kbd> to open and close the jaws.',
    },
    {
      title: 'Match Incoming Parts',
      html: 'Align your jaw width with the part’s end flanges. When the ring turns <strong>emerald</strong>, hold steady to lock and accept it.',
    },
    {
      title: 'Clean Passes & Combos',
      html: 'Every consecutive match boosts your <strong>Combo</strong> and score multiplier (up to 5×). A wrong collision resets the combo.',
    },
    {
      title: 'Watch the Chronometer',
      html: 'Keep an eye on <strong>TIME</strong> at the top center. Clean passes award bonus time—complete 5 matches to clear Chart 01!',
    },
  ]);

  /* -------------------------------------------------------------------------- */
  /* UI Module (Main Menu, Modals & Keyboard Navigation)                        */
  /* -------------------------------------------------------------------------- */
  const LEVELS = Object.freeze([
    {
      id: 1,
      name: 'Calm Harbor',
      goalMatches: 5,
      initialTime: 75,
      maxTime: 95,
      tolerance: 5.0,
      spawnInterval: 3.2,
      maxActive: 2,
      stormsEnabled: false,
      allowedTypes: ['GEAR', 'FLANGE'],
      guided: true,
    },
    {
      id: 2,
      name: 'Tidal Strait',
      goalMatches: 10,
      initialTime: 60,
      maxTime: 90,
      tolerance: 3.5,
      spawnInterval: 2.1,
      maxActive: 4,
      speedMult: 1.2,
      stormsEnabled: true,
      advancedChart: true,
      allowedTypes: ['GEAR', 'FLANGE', 'BEARING'],
      guided: false,
    },
    {
      id: 3,
      name: 'Siren Reef',
      goalMatches: 12,
      initialTime: 55,
      maxTime: 85,
      tolerance: 3.2,
      spawnInterval: 2.2,
      maxActive: 4,
      stormsEnabled: true,
      allowedTypes: ['GEAR', 'FLANGE', 'BEARING', 'COUPLER'],
      guided: false,
    },
    {
      id: 4,
      name: 'Gale Meridian',
      goalMatches: 15,
      initialTime: 50,
      maxTime: 80,
      tolerance: 2.8,
      spawnInterval: 1.9,
      maxActive: 4,
      stormsEnabled: true,
      allowedTypes: ['GEAR', 'FLANGE', 'BEARING', 'COUPLER'],
      guided: false,
    },
  ]);

  const UI = {
    elements: {},
    menuButtons: [],
    tutorialVisibleBeforePause: false,
    tutorialIndexBeforePause: 0,

    init() {
      AudioFX.loadPreferences();
      this.elements = {
        titleScreen: document.getElementById('titleScreen'),
        levelSelectScreen: document.getElementById('levelSelectScreen'),
        playPlaceholder: document.getElementById('playPlaceholder'),
        instructionsModal: document.getElementById('instructionsModal'),
        settingsModal: document.getElementById('settingsModal'),
        creditsModal: document.getElementById('creditsModal'),
        pauseModal: document.getElementById('pauseModal'),
        gameOverModal: document.getElementById('gameOverModal'),
        gameOverStats: document.getElementById('gameOverStats'),
        levelCompleteModal: document.getElementById('levelCompleteModal'),
        levelCompleteTitle: document.getElementById('levelCompleteTitle'),
        levelCompleteTag: document.getElementById('levelCompleteTag'),
        levelCompleteStats: document.getElementById('levelCompleteStats'),
        btnNextLevel: document.getElementById('btnNextLevel'),
        btnCompleteRetry: document.getElementById('btnCompleteRetry'),
        btnCompleteMenu: document.getElementById('btnCompleteMenu'),
        tutorialCard: document.getElementById('tutorialCard'),
        tutorialStepTag: document.getElementById('tutorialStepTag'),
        tutorialTitle: document.getElementById('tutorialTitle'),
        tutorialBody: document.getElementById('tutorialBody'),
        btnTutorialPrev: document.getElementById('btnTutorialPrev'),
        btnTutorialNext: document.getElementById('btnTutorialNext'),
        btnDismissTutorial: document.getElementById('btnDismissTutorial'),
        hudTimer: document.getElementById('hudTimer'),
        hudTimeValue: document.getElementById('hudTimeValue'),
        hudProgress: document.getElementById('hudProgress'),
        hudScore: document.getElementById('hudScore'),
        hudCombo: document.getElementById('hudCombo'),
        hudStormBadge: document.getElementById('hudStormBadge'),
        hudStormText: document.getElementById('hudStormText'),
        hudJaw: document.getElementById('hudJaw'),
        hudReq: document.getElementById('hudReq'),
        hudAccuracy: document.getElementById('hudAccuracy'),
        hudNode: document.getElementById('hudNode'),
        hudStatus: document.getElementById('hudStatus'),
        activeLevelTag: document.getElementById('activeLevelTag'),
        activeLevelTitle: document.getElementById('activeLevelTitle'),
        btnPlay: document.getElementById('btnPlay'),
        btnLevelSelect: document.getElementById('btnLevelSelect'),
        btnInstructions: document.getElementById('btnInstructions'),
        btnSettings: document.getElementById('btnSettings'),
        btnCredits: document.getElementById('btnCredits'),
        btnBackFromPlay: document.getElementById('btnBackFromPlay'),
        btnChooseAnotherLevel: document.getElementById('btnChooseAnotherLevel'),
        btnPause: document.getElementById('btnPause'),
        btnResume: document.getElementById('btnResume'),
        btnPauseRestart: document.getElementById('btnPauseRestart'),
        btnPauseMenu: document.getElementById('btnPauseMenu'),
        btnRetryGame: document.getElementById('btnRetryGame'),
        btnGameOverMenu: document.getElementById('btnGameOverMenu'),
        toggleDebug: document.getElementById('toggleDebug'),
        toggleAnimateCompass: document.getElementById('toggleAnimateCompass'),
        toggleRhumbLines: document.getElementById('toggleRhumbLines'),
        toggleMute: document.getElementById('toggleMute'),
        volumeSlider: document.getElementById('volumeSlider'),
        volumeValue: document.getElementById('volumeValue'),
      };

      if (this.elements.toggleMute) this.elements.toggleMute.checked = AudioFX.muted;
      if (this.elements.volumeSlider) this.elements.volumeSlider.value = `${Math.round(AudioFX.volume * 100)}`;
      if (this.elements.volumeValue) this.elements.volumeValue.textContent = `${Math.round(AudioFX.volume * 100)}%`;
      this.menuButtons = Array.from(document.querySelectorAll('[data-menu-item]'));
      this.bindEvents();
      this.focusFirstInScreen('titleScreen');
    },

    pulseButton(button) {
      if (!button) return;
      button.classList.add('is-pressed');
      window.setTimeout(() => button.classList.remove('is-pressed'), 120);
    },

    selectLevel(levelId) {
      const level = LEVELS.find((entry) => entry.id === Number(levelId)) || LEVELS[0];
      state.selectedLevel = level;
      state.isPaused = false;
      AudioFX.startMusic();
      if (this.elements.activeLevelTag) {
        this.elements.activeLevelTag.textContent = `CHART 0${level.id} · BEARING 000°`;
      }
      if (this.elements.activeLevelTitle) {
        this.elements.activeLevelTitle.textContent = level.name;
      }
      Game.startRun();
      this.showOverlay('playPlaceholder');
    },

    updateTimerHUD() {
      const valueEl = this.elements.hudTimeValue;
      const pillEl = this.elements.hudTimer;
      if (!valueEl || !pillEl) return;
      const remaining = Math.max(0, state.timer.remaining);
      valueEl.textContent = `${remaining.toFixed(1)}s`;
      pillEl.classList.toggle('is-warning', remaining <= 10);
      this.updateFullHUD();
    },

    updateFullHUD() {
      const el = this.elements;
      if (el.hudProgress) {
        el.hudProgress.textContent = `${state.measurement.matchedCount} / ${state.selectedLevel.goalMatches || 5}`;
      }
      if (el.hudScore) el.hudScore.textContent = `${state.combo.score}`;
      if (el.hudCombo) el.hudCombo.textContent = `×${state.combo.count} · ${state.combo.multiplier}×`;
      if (el.hudJaw) el.hudJaw.textContent = `${(state.caliper.jawSpread * 0.5).toFixed(1)} NM`;

      // Nearest incoming component for required width readout
      let nearest = null;
      let nearestDistSq = Infinity;
      for (const comp of state.measurement.components) {
        const dSq = Collision.distSq(comp.x, comp.y, state.caliper.x, state.caliper.y);
        if (dSq < nearestDistSq) {
          nearestDistSq = dSq;
          nearest = comp;
        }
      }
      if (el.hudReq) {
        el.hudReq.textContent = nearest ? `${(nearest.targetJaw * 0.5).toFixed(1)} NM` : '—';
      }

      if (el.hudAccuracy) {
        const ms = state.caliper.matchState;
        el.hudAccuracy.textContent = ms === 'locked' ? 'LOCKED' : ms === 'close' ? 'CLOSE' : 'READY';
        el.hudAccuracy.classList.toggle('is-locked', ms === 'locked');
        el.hudAccuracy.classList.toggle('is-close', ms === 'close');
      }

      // Nearest sorting node readout
      const stations = state.selectedLevel.advancedChart
        ? ALL_SORTING_STATIONS
        : SORTING_STATIONS;
      let nodeCode = 'HUB';
      for (const st of stations) {
        if (Collision.distSq(state.caliper.x, state.caliper.y, st.x, st.y) <= st.radius * st.radius * 1.4) {
          nodeCode = st.code;
          break;
        }
      }
      if (el.hudNode) el.hudNode.textContent = nodeCode;

      if (el.hudStatus) {
        el.hudStatus.textContent = state.timer.active ? 'ACTIVE' : 'STANDBY';
      }

      if (el.hudStormBadge && el.hudStormText) {
        const activeStorms = state.storms.active;
        if (activeStorms.length > 0) {
          const hasActive = activeStorms.some((st) => st.phase === 'active');
          el.hudStormText.textContent = hasActive ? `▲ ${activeStorms.length} STORM ACTIVE` : '▲ STORM WARNING';
          el.hudStormBadge.classList.remove('screen-overlay--hidden');
        } else {
          el.hudStormBadge.classList.add('screen-overlay--hidden');
        }
      }
    },

    showGameOver() {
      if (this.elements.gameOverStats) {
        this.elements.gameOverStats.textContent =
          `FINAL SCORE ${state.combo.score} · HIGHEST COMBO ${state.combo.best} · CLEAN PASSES ${state.measurement.matchedCount}`;
      }
      state.isPaused = false;
      state.input.keys.clear();
      state.input.isDraggingJaws = false;
      if (state.canvas) state.canvas.style.cursor = 'default';
      AudioFX.updateEngine(0, false);
      this.showOverlay('gameOverModal');
    },

    showLevelComplete() {
      const level = state.selectedLevel;
      if (this.elements.levelCompleteTitle) {
        this.elements.levelCompleteTitle.textContent = `Chart 0${level.id} Victory`;
      }
      if (this.elements.levelCompleteTag) {
        this.elements.levelCompleteTag.textContent = `${level.name.toUpperCase()} · VICTORY`;
      }
      if (this.elements.levelCompleteStats) {
        this.elements.levelCompleteStats.textContent =
          `FINAL SCORE ${state.combo.score} · HIGHEST COMBO ${state.combo.best} · CLEAN PASSES ${state.measurement.matchedCount}/${level.goalMatches} · TIME LEFT ${state.timer.remaining.toFixed(1)}s`;
      }
      state.isPaused = false;
      state.input.keys.clear();
      state.input.isDraggingJaws = false;
      if (state.canvas) state.canvas.style.cursor = 'default';
      AudioFX.updateEngine(0, false);
      this.showOverlay('levelCompleteModal');
    },

    bindEvents() {
      const el = this.elements;

      el.btnPlay?.addEventListener('click', () => {
        this.pulseButton(el.btnPlay);
        this.selectLevel(state.selectedLevel.id);
      });
      el.btnLevelSelect?.addEventListener('click', () => {
        this.pulseButton(el.btnLevelSelect);
        this.showOverlay('levelSelectScreen');
      });
      el.btnInstructions?.addEventListener('click', () => {
        this.pulseButton(el.btnInstructions);
        this.showOverlay('instructionsModal');
      });
      el.btnSettings?.addEventListener('click', () => {
        this.pulseButton(el.btnSettings);
        this.showOverlay('settingsModal');
      });
      el.btnCredits?.addEventListener('click', () => {
        this.pulseButton(el.btnCredits);
        this.showOverlay('creditsModal');
      });
      el.btnBackFromPlay?.addEventListener('click', () => this.returnToMenu());
      el.btnChooseAnotherLevel?.addEventListener('click', () => this.returnToCharts());
      el.btnPause?.addEventListener('click', () => this.pauseGame());
      el.btnResume?.addEventListener('click', () => this.resumeGame());
      el.btnPauseRestart?.addEventListener('click', () => this.selectLevel(state.selectedLevel.id));
      el.btnPauseMenu?.addEventListener('click', () => this.returnToMenu());
      el.btnRetryGame?.addEventListener('click', () => this.selectLevel(state.selectedLevel.id));
      el.btnCompleteRetry?.addEventListener('click', () => this.selectLevel(state.selectedLevel.id));
      el.btnGameOverMenu?.addEventListener('click', () => this.returnToMenu());
      el.btnCompleteMenu?.addEventListener('click', () => this.returnToMenu());
      el.btnNextLevel?.addEventListener('click', () => {
        const nextId = state.selectedLevel.id < LEVELS.length ? state.selectedLevel.id + 1 : 1;
        this.selectLevel(nextId);
      });
      el.btnTutorialPrev?.addEventListener('click', () => this.stepTutorial(-1));
      el.btnTutorialNext?.addEventListener('click', () => this.stepTutorial(1));
      el.btnDismissTutorial?.addEventListener('click', () => this.hideTutorial());

      document.querySelectorAll('[data-close-modal]').forEach((button) => {
        button.addEventListener('click', () => {
          this.pulseButton(button);
          this.showOverlay('titleScreen');
        });
      });

      document.querySelectorAll('.level-card[data-level]').forEach((card) => {
        card.addEventListener('click', () => {
          this.selectLevel(card.dataset.level);
        });
      });

      el.toggleDebug?.addEventListener('change', (e) => {
        state.settings.showDebugOverlay = e.target.checked;
      });
      el.toggleAnimateCompass?.addEventListener('change', (e) => {
        state.settings.animateCompass = e.target.checked;
      });
      el.toggleRhumbLines?.addEventListener('change', (e) => {
        state.settings.showRhumbLines = e.target.checked;
      });
      el.toggleMute?.addEventListener('change', (e) => {
        AudioFX.setMuted(e.target.checked);
      });
      el.volumeSlider?.addEventListener('input', (e) => {
        const volume = Number(e.target.value) / 100;
        AudioFX.setVolume(volume);
        if (el.volumeValue) el.volumeValue.textContent = `${Math.round(volume * 100)}%`;
      });

      window.addEventListener('keydown', (event) => this.handleKeyDown(event));
    },

    handleKeyDown(event) {
      const key = event.key.toLowerCase();
      if (event.repeat && (key === 'r' || key === 'p' || event.key === 'Escape')) return;
      const sessionScreens = ['playPlaceholder', 'pauseModal', 'gameOverModal', 'levelCompleteModal'];
      if (key === 'r' && sessionScreens.includes(state.currentScreen)) {
        event.preventDefault();
        this.selectLevel(state.selectedLevel.id);
        return;
      }
      if ((key === 'p' || event.key === 'Escape') && state.currentScreen === 'playPlaceholder') {
        event.preventDefault();
        this.pauseGame();
        return;
      }
      if ((key === 'p' || event.key === 'Escape') && state.currentScreen === 'pauseModal') {
        event.preventDefault();
        this.resumeGame();
        return;
      }
      if (event.key === 'Escape' && state.currentScreen !== 'titleScreen') {
        event.preventDefault();
        this.returnToMenu();
        return;
      }

      if (state.currentScreen === 'titleScreen' && this.menuButtons.length > 0) {
        const key = event.key.toLowerCase();
        if (event.key === 'ArrowDown' || key === 's') {
          event.preventDefault();
          this.moveFocus(this.menuButtons, 1);
        } else if (event.key === 'ArrowUp' || key === 'w') {
          event.preventDefault();
          this.moveFocus(this.menuButtons, -1);
        }
      }
    },

    pauseGame() {
      if (state.currentScreen !== 'playPlaceholder' || !state.timer.active) return;
      state.isPaused = true;
      this.tutorialVisibleBeforePause = Boolean(
        this.elements.tutorialCard &&
        !this.elements.tutorialCard.classList.contains('screen-overlay--hidden')
      );
      this.tutorialIndexBeforePause = this.tutorialIndex;
      state.input.keys.clear();
      state.input.isDraggingJaws = false;
      if (state.canvas) state.canvas.style.cursor = 'default';
      AudioFX.updateEngine(0, false);
      this.showOverlay('pauseModal');
    },

    resumeGame() {
      if (state.currentScreen !== 'pauseModal' || !state.isPaused) return;
      state.isPaused = false;
      this.showOverlay('playPlaceholder');
      if (state.selectedLevel.guided) {
        if (this.tutorialVisibleBeforePause) this.showTutorial(this.tutorialIndexBeforePause);
        else this.hideTutorial();
      }
      this.tutorialVisibleBeforePause = false;
    },

    returnToMenu() {
      state.isPaused = false;
      state.timer.active = false;
      state.input.keys.clear();
      state.input.isDraggingJaws = false;
      if (state.canvas) state.canvas.style.cursor = 'default';
      this.showOverlay('titleScreen');
    },

    returnToCharts() {
      state.isPaused = false;
      state.timer.active = false;
      state.input.keys.clear();
      state.input.isDraggingJaws = false;
      if (state.canvas) state.canvas.style.cursor = 'default';
      this.showOverlay('levelSelectScreen');
    },

    moveFocus(items, direction) {
      const activeIndex = items.indexOf(document.activeElement);
      const nextIndex = activeIndex === -1
        ? 0
        : (activeIndex + direction + items.length) % items.length;
      items[nextIndex]?.focus();
    },

    focusFirstInScreen(screenKey) {
      const node = this.elements[screenKey];
      if (!node) return;
      const firstFocusable = node.querySelector('button, input, [tabindex="0"]');
      if (firstFocusable) {
        window.requestAnimationFrame(() => firstFocusable.focus({ preventScroll: true }));
      }
    },

    showOverlay(targetKey) {
      const overlayKeys = [
        'titleScreen',
        'levelSelectScreen',
        'playPlaceholder',
        'instructionsModal',
        'settingsModal',
        'creditsModal',
        'pauseModal',
        'gameOverModal',
        'levelCompleteModal',
      ];

      overlayKeys.forEach((key) => {
        const node = this.elements[key];
        if (!node) return;
        node.classList.toggle('screen-overlay--hidden', key !== targetKey);
      });

      state.currentScreen = targetKey;
      if (targetKey === 'playPlaceholder' && state.selectedLevel.guided) {
        this.showTutorial(0);
      } else {
        this.hideTutorial();
      }
      this.focusFirstInScreen(targetKey);
    },

    tutorialIndex: 0,

    showTutorial(index) {
      this.tutorialIndex = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, index));
      const step = TUTORIAL_STEPS[this.tutorialIndex];
      if (!this.elements.tutorialCard || !step) return;
      this.elements.tutorialStepTag.textContent = `TUTORIAL ${this.tutorialIndex + 1} / ${TUTORIAL_STEPS.length}`;
      this.elements.tutorialTitle.textContent = step.title;
      this.elements.tutorialBody.innerHTML = step.html;
      this.elements.btnTutorialPrev.style.visibility = this.tutorialIndex === 0 ? 'hidden' : 'visible';
      this.elements.btnTutorialNext.textContent =
        this.tutorialIndex === TUTORIAL_STEPS.length - 1 ? 'Got It' : 'Next';
      this.elements.tutorialCard.classList.remove('screen-overlay--hidden');
    },

    stepTutorial(delta) {
      const next = this.tutorialIndex + delta;
      if (next >= TUTORIAL_STEPS.length) {
        this.hideTutorial();
        return;
      }
      this.showTutorial(next);
    },

    hideTutorial() {
      this.elements.tutorialCard?.classList.add('screen-overlay--hidden');
    },
  };

  /* -------------------------------------------------------------------------- */
  /* Game Loop Module                                                           */
  /* -------------------------------------------------------------------------- */
  const Loop = {
    start() {
      if (state.isRunning) return;
      state.isRunning = true;
      state.lastTimestamp = performance.now();
      state.rafId = requestAnimationFrame(this.tick);
    },

    stop() {
      state.isRunning = false;
      if (state.rafId !== null) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
    },

    tick(timestamp) {
      if (!state.isRunning) return;

      const rawDelta = (timestamp - state.lastTimestamp) / 1000;
      const dt = Math.min(Math.max(rawDelta, 0), CONFIG.maxDeltaSeconds);
      state.lastTimestamp = timestamp;

      state.deltaTime = dt;
      state.elapsedTime += dt;
      state.frameCount += 1;
      state.fps = rawDelta > 0 ? 1 / rawDelta : 0;

      Game.update(dt);
      Renderer.render(state);

      state.rafId = requestAnimationFrame(Loop.tick);
    },
  };

  /* -------------------------------------------------------------------------- */
  /* Game Lifecycle Module                                                      */
  /* -------------------------------------------------------------------------- */
  const Game = {
    init() {
      CanvasModule.init(CONFIG.canvasId);
      UI.init();
      this.bindEvents();
      Loop.start();
    },

    bindEvents() {
      window.addEventListener('resize', () => {
        CanvasModule.resize();
      });

      window.addEventListener('keydown', (e) => {
        const key = e.key.toLowerCase();
        if (key === 'r' || key === 'p' || key === 'escape') return;
        if (
          state.currentScreen === 'playPlaceholder' &&
          ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)
        ) {
          e.preventDefault();
        }
        state.input.keys.add(key);
      });

      window.addEventListener('keyup', (e) => {
        state.input.keys.delete(e.key.toLowerCase());
      });

      window.addEventListener('blur', () => {
        state.input.keys.clear();
        state.input.isDraggingJaws = false;
        if (state.canvas) state.canvas.style.cursor = 'default';
      });

      state.canvas?.addEventListener('mousedown', (e) => {
        if (state.currentScreen !== 'playPlaceholder' || e.button !== 0) return;
        const rect = state.canvas.getBoundingClientRect();
        if (rect.width === 0) return;
        state.input.isDraggingJaws = true;
        state.input.dragStartX = ((e.clientX - rect.left) / rect.width) * CONFIG.logicalWidth;
        state.input.dragStartJawSpread = state.caliper.targetJawSpread;
        state.canvas.style.cursor = 'ew-resize';
      });

      window.addEventListener('mouseup', () => {
        if (!state.input.isDraggingJaws) return;
        state.input.isDraggingJaws = false;
        if (state.canvas) state.canvas.style.cursor = 'default';
      });

      state.canvas?.addEventListener('mousemove', (e) => {
        const rect = state.canvas.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        const mx = ((e.clientX - rect.left) / rect.width) * CONFIG.logicalWidth;
        const my = ((e.clientY - rect.top) / rect.height) * CONFIG.logicalHeight;
        state.input.mouseX = mx;
        state.input.mouseY = my;
        state.input.hasMouseMoved = true;

        // Precise horizontal mouse drag adjustment for caliper jaws
        if (state.currentScreen === 'playPlaceholder' && state.input.isDraggingJaws) {
          const deltaX = mx - state.input.dragStartX;
          state.caliper.targetJawSpread = Math.min(
            78,
            Math.max(18, state.input.dragStartJawSpread + deltaX * 0.45)
          );
        }
      });

      state.canvas?.addEventListener('wheel', (e) => {
        if (state.currentScreen !== 'playPlaceholder') return;
        e.preventDefault();
        state.caliper.targetJawSpread = Math.min(
          78,
          Math.max(18, state.caliper.targetJawSpread - Math.sign(e.deltaY) * 4)
        );
      }, { passive: false });
    },

    updateCaliper(dt) {
      const c = state.caliper;
      const keys = state.input.keys;

      // Only accept driving input when on the active chart screen
      const isPlaying = state.currentScreen === 'playPlaceholder';
      let ix = 0;
      let iy = 0;

      if (isPlaying) {
        if (keys.has('w') || keys.has('arrowup')) iy -= 1;
        if (keys.has('s') || keys.has('arrowdown')) iy += 1;
        if (keys.has('a') || keys.has('arrowleft')) ix -= 1;
        if (keys.has('d') || keys.has('arrowright')) ix += 1;

        // Adjustable Vernier Jaws via Q/E or [ / ]
        const jawRate = 72;
        if (keys.has('e') || keys.has(']')) {
          c.targetJawSpread = Math.min(78, c.targetJawSpread + jawRate * dt);
        }
        if (keys.has('q') || keys.has('[')) {
          c.targetJawSpread = Math.max(18, c.targetJawSpread - jawRate * dt);
        }
      }

      if (ix !== 0 || iy !== 0) {
        const len = Math.hypot(ix, iy);
        ix /= len;
        iy /= len;
      }

      const accel = 980;
      const damping = Math.exp(-5.2 * dt);
      c.vx = (c.vx + ix * accel * dt) * damping;
      c.vy = (c.vy + iy * accel * dt) * damping;
      c.speed = Math.hypot(c.vx, c.vy);
      AudioFX.updateEngine(c.speed, isPlaying);

      c.x += c.vx * dt;
      c.y += c.vy * dt;

      // Keep vehicle inside the chart border margins (accounts for jaw width)
      const padX = CONFIG.borderMargin + Math.max(48, c.jawSpread + 18);
      const padY = CONFIG.borderMargin + 56;
      const clampedX = Math.max(padX, Math.min(CONFIG.logicalWidth - padX, c.x));
      const clampedY = Math.max(padY, Math.min(CONFIG.logicalHeight - padY, c.y));
      if (clampedX !== c.x) c.vx = 0;
      if (clampedY !== c.y) c.vy = 0;
      c.x = clampedX;
      c.y = clampedY;

      // Smoothly orient azimuth needle toward mouse (when active) or velocity
      let targetAngle = c.angle;
      if (isPlaying && state.input.hasMouseMoved) {
        targetAngle = Math.atan2(state.input.mouseY - c.y, state.input.mouseX - c.x);
      } else if (c.speed > 18) {
        targetAngle = Math.atan2(c.vy, c.vx);
      }

      const diff = Math.atan2(Math.sin(targetAngle - c.angle), Math.cos(targetAngle - c.angle));
      c.angle += diff * Math.min(1, dt * 10);

      // Track whether the caliper is aligned on an active navigation route
      const activePaths = state.selectedLevel.advancedChart
        ? ALL_NAVIGATION_PATHS
        : NAVIGATION_PATHS;
      c.onRoute = Collision.isOnActiveRoute(c.x, c.y, activePaths, 28);

      // Smoothly interpolate jaw spread
      const jawDiff = c.targetJawSpread - c.jawSpread;
      c.jawSpread += jawDiff * Math.min(1, dt * 14);
      c.jawActive = Math.abs(jawDiff) > 0.35;
      AudioFX.jawCooldown = Math.max(0, AudioFX.jawCooldown - dt);
      if (isPlaying && Math.abs(jawDiff) > 1 && AudioFX.jawCooldown <= 0) {
        AudioFX.onJawAdjust();
        AudioFX.jawCooldown = 0.18;
      }
    },

    spawnComponent() {
      const m = state.measurement;
      const allowed = state.selectedLevel.allowedTypes;
      const pool = allowed
        ? COMPONENT_TYPES.filter((t) => allowed.includes(t.key))
        : COMPONENT_TYPES;
      const type = pool[Math.floor(Math.random() * pool.length)] || COMPONENT_TYPES[0];
      const activePaths = state.selectedLevel.advancedChart
        ? ALL_NAVIGATION_PATHS
        : NAVIGATION_PATHS;
      const routeIndex = Math.floor(Math.random() * activePaths.length);
      const route = activePaths[routeIndex];
      const targetJaw = Math.round((type.minJaw + Math.random() * (type.maxJaw - type.minJaw)) * 2) / 2;
      const speedMult = state.selectedLevel.speedMult || 1;

      const dx = route.to.x - route.from.x;
      const dy = route.to.y - route.from.y;
      const dist = Math.hypot(dx, dy) || 1;

      m.components.push({
        id: m.nextId++,
        typeKey: type.key,
        shape: type.shape,
        color: type.color,
        label: type.label,
        routeIndex,
        x: route.from.x,
        y: route.from.y,
        vx: (dx / dist) * type.speed * speedMult,
        vy: (dy / dist) * type.speed * speedMult,
        targetJaw,
        matchState: 'idle',
        lockProgress: 0,
        processed: false,
      });
    },

    updateMeasurement(dt) {
      const m = state.measurement;
      const c = state.caliper;
      const isPlaying = state.currentScreen === 'playPlaceholder';

      // Update expanding feedback pulses & combo flash
      m.pulses.forEach((p) => { p.age += dt; });
      m.pulses = m.pulses.filter((p) => p.age < p.duration);
      state.combo.flashTimer = Math.max(0, state.combo.flashTimer - dt);

      if (!isPlaying) {
        c.matchState = 'idle';
        return;
      }

      // Controlled spawning along designated navigation routes
      m.spawnTimer -= dt;
      if (m.spawnTimer <= 0 && m.components.length < m.maxActive) {
        this.spawnComponent();
        m.spawnTimer = m.spawnInterval;
      }

      // Prevent incoming components from overlapping awkwardly
      Collision.separateComponents(m.components);

      let bestState = 'idle';
      const remaining = [];

      for (const comp of m.components) {
        if (comp.processed) continue;

        comp.x += comp.vx * dt;
        comp.y += comp.vy * dt;

        // Softly slow near chart center so players can calibrate calmly
        if (Collision.distSq(comp.x, comp.y, 640, 360) < 180 * 180) {
          comp.vx *= Math.exp(-0.35 * dt);
          comp.vy *= Math.exp(-0.35 * dt);
        }

        const rangeRadius = Math.max(76, comp.targetJaw + 36);
        const distSqToCaliper = Collision.distSq(comp.x, comp.y, c.x, c.y);
        const jawError = Math.abs(c.jawSpread - comp.targetJaw);
        const inRange = distSqToCaliper <= rangeRadius * rangeRadius;
        const directHit = distSqToCaliper <= 38 * 38;

        if (inRange && jawError <= m.tolerance) {
          comp.matchState = 'locked';
          comp.lockProgress = Math.min(1, comp.lockProgress + dt * 3.2);
          bestState = 'locked';
        } else if (directHit && jawError > m.tolerance) {
          // Reject incorrect measurement on direct collision (processed once)
          comp.processed = true;
          m.rejectedCount += 1;
          state.combo.count = 0;
          state.combo.multiplier = 1;
          AudioFX.onReject();
          VisualFX.burst(comp.x, comp.y, '#c95448', 12);
          VisualFX.trigger('reject');
          m.pulses.push({
            x: comp.x,
            y: comp.y,
            radius: Math.max(20, comp.targetJaw * 0.8),
            age: 0,
            duration: 0.7,
            color: '#c95448',
            label: `REJECTED · COMBO RESET`,
          });
          continue;
        } else if (inRange && jawError <= m.closeTolerance) {
          comp.matchState = 'close';
          comp.lockProgress = Math.max(0, comp.lockProgress - dt * 1.6);
          if (bestState !== 'locked') bestState = 'close';
        } else {
          comp.matchState = 'idle';
          comp.lockProgress = Math.max(0, comp.lockProgress - dt * 2.0);
        }

        if (comp.lockProgress >= 1) {
          comp.processed = true;
          m.matchedCount += 1;
          state.combo.count += 1;
          state.combo.best = Math.max(state.combo.best, state.combo.count);
          state.combo.multiplier = Math.min(5, 1 + Math.floor(state.combo.count / 2));
          const points = 100 * state.combo.multiplier;
          state.combo.score += points;
          state.combo.flashTimer = 0.35;
          const timeBonus = 2.0 + state.combo.multiplier * 0.75;
          state.timer.remaining = Math.min(state.timer.max, state.timer.remaining + timeBonus);
          UI.updateTimerHUD();
          AudioFX.onCleanPass(state.combo.count);
          VisualFX.burst(comp.x, comp.y, state.combo.count >= 5 ? '#e6c274' : '#4fd1a5');
          VisualFX.trigger(state.combo.count > 0 && state.combo.count % 5 === 0 ? 'combo' : 'success');
          m.pulses.push({
            x: comp.x,
            y: comp.y,
            radius: Math.max(20, comp.targetJaw * 0.8),
            age: 0,
            duration: state.combo.count >= 5 ? 0.8 : 0.65,
            color: state.combo.count >= 5 ? '#e6c274' : '#4fd1a5',
            label: `+${points} (${state.combo.multiplier}×) +${timeBonus.toFixed(1)}s`,
          });
          if (state.selectedLevel.goalMatches && m.matchedCount >= state.selectedLevel.goalMatches) {
            state.timer.active = false;
            AudioFX.onComboMilestone();
            VisualFX.trigger('complete');
            UI.showLevelComplete();
          }
        } else {
          remaining.push(comp);
        }
      }

      m.components = remaining;
      c.matchState = bestState;
    },

    startRun() {
      const lvl = state.selectedLevel;
      const c = state.caliper;
      const m = state.measurement;
      state.isPaused = false;
      VisualFX.reset();
      state.visualEffects.particles = [];
      state.timer.initial = lvl.initialTime || 60;
      state.timer.max = lvl.maxTime || 90;
      state.timer.remaining = state.timer.initial;
      state.timer.active = true;
      state.timer.warningMarks = new Set();
      state.timer.hudUpdateAccumulator = 0;
      m.tolerance = lvl.tolerance || 3.5;
      m.closeTolerance = 8.5;
      m.spawnInterval = lvl.spawnInterval || 2.6;
      m.maxActive = lvl.maxActive || 4;
      m.components = [];
      m.pulses = [];
      state.visualEffects.particles = [];
      m.spawnTimer = 0.4;
      m.matchedCount = 0;
      m.rejectedCount = 0;
      m.nextId = 1;
      state.combo.count = 0;
      state.combo.best = 0;
      state.combo.multiplier = 1;
      state.combo.score = 0;
      state.combo.flashTimer = 0;
      c.x = CONFIG.logicalWidth * 0.5;
      c.y = CONFIG.logicalHeight * 0.5;
      c.vx = 0;
      c.vy = 0;
      c.angle = -Math.PI / 2;
      c.jawSpread = 38;
      c.targetJawSpread = 38;
      c.jawActive = false;
      c.speed = 0;
      c.matchState = 'idle';
      c.onRoute = false;
      state.input.keys.clear();
      state.input.mouseX = CONFIG.logicalWidth * 0.5;
      state.input.mouseY = CONFIG.logicalHeight * 0.5;
      state.input.hasMouseMoved = false;
      state.input.isDraggingJaws = false;
      if (state.canvas) state.canvas.style.cursor = 'default';
      state.input.dragStartX = 0;
      state.input.dragStartJawSpread = 38;
      state.storms.active = [];
      state.storms.spawnInterval = 9.0;
      state.storms.maxStorms = 2;
      state.storms.warningDuration = 2.2;
      state.storms.activeDuration = 6.5;
      state.storms.radius = 54;
      state.storms.spawnTimer = lvl.stormsEnabled === false ? 9999 : 5.5;
      AudioFX.jawCooldown = 0;
      AudioFX.startEngine();
      UI.updateTimerHUD();
    },

    updateStorms(dt) {
      const s = state.storms;
      const c = state.caliper;
      if (state.currentScreen !== 'playPlaceholder' || !state.timer.active) return;
      if (state.selectedLevel.stormsEnabled === false) return;

      const activePaths = state.selectedLevel.advancedChart
        ? ALL_NAVIGATION_PATHS
        : NAVIGATION_PATHS;

      // Increase storm pressure as the countdown timer gets low, while always leaving >= 1 route clear
      const lowTimePressure = state.timer.remaining < 25 ? 0.65 : 1;
      const maxAllowed = Math.min(activePaths.length - 1, state.selectedLevel.advancedChart ? 3 : s.maxStorms);

      s.spawnTimer -= dt;
      if (s.spawnTimer <= 0 && s.active.length < maxAllowed) {
        const occupied = new Set(s.active.map((st) => st.routeIndex));
        const freeRoutes = activePaths.map((_, idx) => idx).filter((idx) => !occupied.has(idx));
        if (freeRoutes.length > 0) {
          const routeIndex = freeRoutes[Math.floor(Math.random() * freeRoutes.length)];
          const route = activePaths[routeIndex];
          const t = 0.48 + Math.random() * 0.16;
          s.active.push({
            routeIndex,
            x: route.from.x + (route.to.x - route.from.x) * t,
            y: route.from.y + (route.to.y - route.from.y) * t,
            radius: s.radius,
            phase: 'warning',
            timer: s.warningDuration * lowTimePressure,
            spin: 0,
          });
          AudioFX.onStormWarning();
          VisualFX.trigger('storm');
        }
        s.spawnTimer = s.spawnInterval * lowTimePressure;
      }

      const nextStorms = [];
      for (const storm of s.active) {
        storm.timer -= dt;
        storm.spin += dt * 2.4;

        if (storm.phase === 'warning' && storm.timer <= 0) {
          storm.phase = 'active';
          storm.timer = s.activeDuration;
        }

        if (storm.phase === 'active') {
          // Block incoming components traveling through this storm zone
          for (const comp of state.measurement.components) {
            const dx = comp.x - storm.x;
            const dy = comp.y - storm.y;
            const dist = Math.hypot(dx, dy);
            if (dist < storm.radius + 18) {
              const speed = Math.hypot(comp.vx, comp.vy);
              const nx = dist > 0 ? dx / dist : speed > 0 ? -comp.vx / speed : 1;
              const ny = dist > 0 ? dy / dist : speed > 0 ? -comp.vy / speed : 0;
              const push = 62 * dt;
              comp.x += nx * push;
              comp.y += ny * push;
            }
          }

          // Hard barrier prevents passing through the storm core + magnetic turbulence
          const cdx = c.x - storm.x;
          const cdy = c.y - storm.y;
          const cdist = Math.hypot(cdx, cdy);
          const nx = cdist > 0 ? cdx / cdist : Math.cos(c.angle);
          const ny = cdist > 0 ? cdy / cdist : Math.sin(c.angle);
          const coreLimit = storm.radius + 14;
          if (cdist < coreLimit) {
            c.x = storm.x + nx * coreLimit;
            c.y = storm.y + ny * coreLimit;
            c.vx = nx * 140;
            c.vy = ny * 140;
            c.angle += Math.sin(state.elapsedTime * 32) * 0.1;
          } else if (cdist < storm.radius + 32) {
            c.vx += nx * 380 * dt;
            c.vy += ny * 380 * dt;
          }
        }

        if (storm.timer > 0) {
          nextStorms.push(storm);
        }
      }
      s.active = nextStorms;
    },

    updateTimer(dt) {
      if (state.currentScreen !== 'playPlaceholder' || !state.timer.active) return;

      const previousRemaining = state.timer.remaining;
      state.timer.remaining = Math.max(0, state.timer.remaining - dt);
      let warningCrossed = false;
      for (let i = 0; i < TIMER_WARNING_MARKS.length; i += 1) {
        const mark = TIMER_WARNING_MARKS[i];
        if (previousRemaining > mark && state.timer.remaining <= mark && !state.timer.warningMarks.has(mark)) {
          state.timer.warningMarks.add(mark);
          AudioFX.onCountdownWarning(mark);
          if (mark === 10) VisualFX.trigger('warning');
          warningCrossed = true;
        }
      }

      state.timer.hudUpdateAccumulator += dt;
      if (state.timer.hudUpdateAccumulator >= 0.1 || warningCrossed || state.timer.remaining <= 0) {
        state.timer.hudUpdateAccumulator = 0;
        UI.updateTimerHUD();
      }

      if (state.timer.remaining <= 0) {
        state.timer.active = false;
        AudioFX.onReject();
        VisualFX.trigger('reject');
        UI.showGameOver();
      }
    },

    update(dt) {
      if (
        state.isPaused ||
        state.currentScreen === 'gameOverModal' ||
        state.currentScreen === 'levelCompleteModal'
      ) return;
      if (state.settings.animateCompass) {
        state.compassAngle += dt * 0.08;
      }
      this.updateCaliper(dt);
      this.updateMeasurement(dt);
      this.updateStorms(dt);
      this.updateTimer(dt);
      VisualFX.update(dt);
    },
  };

  /* -------------------------------------------------------------------------- */
  /* Bootstrap                                                                  */
  /* -------------------------------------------------------------------------- */
  document.addEventListener('DOMContentLoaded', () => {
    Game.init();
  });

  window.CompassCaliper = Object.freeze({
    CONFIG,
    state,
    CanvasModule,
    Renderer,
    UI,
    Loop,
    Game,
  });
})();
