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
    selectedLevel: { id: 1, name: 'Calm Harbor' },
    settings: {
      showDebugOverlay: true,
      animateCompass: true,
      showRhumbLines: true,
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
  /* Renderer Module (Cartographer Sea-Chart & Brass Mechanics)                 */
  /* -------------------------------------------------------------------------- */
  const Renderer = {
    render(currentState) {
      const { ctx } = state;

      this.drawSeaChartBackground(ctx);
      this.drawBathymetryContours(ctx);
      this.drawNavigationGrid(ctx);

      if (currentState.settings.showRhumbLines) {
        this.drawRhumbLines(ctx);
      }

      this.drawCompassRose(ctx, CONFIG.logicalWidth * 0.5, CONFIG.logicalHeight * 0.5, 250, currentState.compassAngle);
      this.drawSideCompassDial(ctx, 180, CONFIG.logicalHeight * 0.5, 78, -currentState.compassAngle * 0.6);
      this.drawCaliperScaleArc(ctx, CONFIG.logicalWidth - 180, CONFIG.logicalHeight * 0.5, 92, currentState.compassAngle * 0.4);
      this.drawChartBorder(ctx);
      this.drawMeasurementScale(ctx);

      if (currentState.settings.showDebugOverlay) {
        this.drawDebugOverlay(ctx, currentState);
      }
    },

    drawSeaChartBackground(ctx) {
      const { logicalWidth: w, logicalHeight: h, colors } = CONFIG;
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 60, w * 0.5, h * 0.5, w * 0.62);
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

      const radii = [140, 210, 310, 420, 540];
      radii.forEach((r, idx) => {
        ctx.beginPath();
        ctx.setLineDash(idx % 2 === 0 ? [] : [8, 8]);
        ctx.ellipse(cx, cy, r * 1.18, r * 0.78, idx * 0.15, 0, Math.PI * 2);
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
      const text = `BRG ${deg.toFixed(1)}°  |  ${currentState.fps.toFixed(0)} FPS  |  ${CONFIG.logicalWidth}x${CONFIG.logicalHeight}`;
      ctx.fillText(text, w - m - 16, CONFIG.logicalHeight - m - 14);

      ctx.restore();
    },
  };

  /* -------------------------------------------------------------------------- */
  /* UI Module (Main Menu, Modals & Keyboard Navigation)                        */
  /* -------------------------------------------------------------------------- */
  const LEVELS = Object.freeze([
    { id: 1, name: 'Calm Harbor' },
    { id: 2, name: 'Tidal Strait' },
    { id: 3, name: 'Siren Reef' },
    { id: 4, name: 'Gale Meridian' },
  ]);

  const UI = {
    elements: {},
    menuButtons: [],

    init() {
      this.elements = {
        titleScreen: document.getElementById('titleScreen'),
        levelSelectScreen: document.getElementById('levelSelectScreen'),
        playPlaceholder: document.getElementById('playPlaceholder'),
        instructionsModal: document.getElementById('instructionsModal'),
        settingsModal: document.getElementById('settingsModal'),
        creditsModal: document.getElementById('creditsModal'),
        activeLevelTag: document.getElementById('activeLevelTag'),
        activeLevelTitle: document.getElementById('activeLevelTitle'),
        btnPlay: document.getElementById('btnPlay'),
        btnLevelSelect: document.getElementById('btnLevelSelect'),
        btnInstructions: document.getElementById('btnInstructions'),
        btnSettings: document.getElementById('btnSettings'),
        btnCredits: document.getElementById('btnCredits'),
        btnBackFromPlay: document.getElementById('btnBackFromPlay'),
        btnChooseAnotherLevel: document.getElementById('btnChooseAnotherLevel'),
        toggleDebug: document.getElementById('toggleDebug'),
        toggleAnimateCompass: document.getElementById('toggleAnimateCompass'),
        toggleRhumbLines: document.getElementById('toggleRhumbLines'),
      };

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
      if (this.elements.activeLevelTag) {
        this.elements.activeLevelTag.textContent = `CHART 0${level.id} · BEARING 000°`;
      }
      if (this.elements.activeLevelTitle) {
        this.elements.activeLevelTitle.textContent = level.name;
      }
      this.showOverlay('playPlaceholder');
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
      el.btnBackFromPlay?.addEventListener('click', () => this.showOverlay('titleScreen'));
      el.btnChooseAnotherLevel?.addEventListener('click', () => this.showOverlay('levelSelectScreen'));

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

      window.addEventListener('keydown', (event) => this.handleKeyDown(event));
    },

    handleKeyDown(event) {
      if (event.key === 'Escape' && state.currentScreen !== 'titleScreen') {
        event.preventDefault();
        this.showOverlay('titleScreen');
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
      ];

      overlayKeys.forEach((key) => {
        const node = this.elements[key];
        if (!node) return;
        node.classList.toggle('screen-overlay--hidden', key !== targetKey);
      });

      state.currentScreen = targetKey;
      this.focusFirstInScreen(targetKey);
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
    },

    update(dt) {
      if (state.settings.animateCompass) {
        state.compassAngle += dt * 0.08;
      }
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
