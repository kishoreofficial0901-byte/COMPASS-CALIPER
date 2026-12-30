/**
 * G0763: Compass Caliper
 * Initial 2D HTML5 Canvas foundation (no gameplay implemented yet).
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
    gridSpacing: 40,
    colors: Object.freeze({
      background: '#121b26',
      gridMinor: 'rgba(143, 163, 184, 0.06)',
      gridMajor: 'rgba(143, 163, 184, 0.14)',
      accent: '#e0b354',
      textPrimary: '#e6edf3',
      textMuted: '#8fa3b8',
    }),
    debug: Object.freeze({
      showOverlay: true,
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

      // Reset transform and scale so all drawing uses logical coordinates.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    },

    clear(color = CONFIG.colors.background) {
      const { ctx } = state;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, CONFIG.logicalWidth, CONFIG.logicalHeight);
    },
  };

  /* -------------------------------------------------------------------------- */
  /* Renderer Module                                                            */
  /* -------------------------------------------------------------------------- */
  const Renderer = {
    render(currentState) {
      const { ctx } = state;
      CanvasModule.clear();

      this.drawGrid(ctx);
      this.drawCenterMarker(ctx);
      this.drawTitle(ctx);

      if (CONFIG.debug.showOverlay) {
        this.drawDebugOverlay(ctx, currentState);
      }
    },

    drawGrid(ctx) {
      const { logicalWidth: w, logicalHeight: h, gridSpacing: step, colors } = CONFIG;

      ctx.save();
      ctx.lineWidth = 1;

      for (let x = 0; x <= w; x += step) {
        ctx.strokeStyle = x % (step * 4) === 0 ? colors.gridMajor : colors.gridMinor;
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
        ctx.stroke();
      }

      for (let y = 0; y <= h; y += step) {
        ctx.strokeStyle = y % (step * 4) === 0 ? colors.gridMajor : colors.gridMinor;
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
        ctx.stroke();
      }

      ctx.restore();
    },

    drawCenterMarker(ctx) {
      const cx = CONFIG.logicalWidth / 2;
      const cy = CONFIG.logicalHeight / 2;

      ctx.save();
      ctx.strokeStyle = CONFIG.colors.accent;
      ctx.lineWidth = 1.25;
      ctx.globalAlpha = 0.55;

      // Subtle drafting crosshair ring (placeholder only).
      ctx.beginPath();
      ctx.arc(cx, cy, 48, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx - 64, cy);
      ctx.lineTo(cx - 32, cy);
      ctx.moveTo(cx + 32, cy);
      ctx.lineTo(cx + 64, cy);
      ctx.moveTo(cx, cy - 64);
      ctx.lineTo(cx, cy - 32);
      ctx.moveTo(cx, cy + 32);
      ctx.lineTo(cx, cy + 64);
      ctx.stroke();

      ctx.restore();
    },

    drawTitle(ctx) {
      const cx = CONFIG.logicalWidth / 2;
      const cy = CONFIG.logicalHeight / 2;

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.fillStyle = CONFIG.colors.textPrimary;
      ctx.font = '600 32px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillText(CONFIG.title, cx, cy - 92);

      ctx.fillStyle = CONFIG.colors.textMuted;
      ctx.font = '400 15px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillText('Foundation initialized — ready for gameplay modules', cx, cy + 92);

      ctx.restore();
    },

    drawDebugOverlay(ctx, currentState) {
      ctx.save();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = CONFIG.colors.textMuted;

      const lines = [
        `Canvas: ${CONFIG.logicalWidth}x${CONFIG.logicalHeight} (DPR ${currentState.dpr.toFixed(2)})`,
        `FPS: ${currentState.fps.toFixed(0)}`,
        `Elapsed: ${currentState.elapsedTime.toFixed(2)}s`,
        `Frame: ${currentState.frameCount}`,
      ];

      lines.forEach((line, index) => {
        ctx.fillText(line, 16, 16 + index * 18);
      });

      ctx.restore();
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
      this.bindEvents();
      Loop.start();
    },

    bindEvents() {
      window.addEventListener('resize', () => {
        CanvasModule.resize();
      });
    },

    update(/* dt */) {
      // Reserved for future simulation and gameplay updates.
    },
  };

  /* -------------------------------------------------------------------------- */
  /* Bootstrap                                                                  */
  /* -------------------------------------------------------------------------- */
  document.addEventListener('DOMContentLoaded', () => {
    Game.init();
  });

  // Expose minimal namespace for future modules or debugging.
  window.CompassCaliper = Object.freeze({
    CONFIG,
    state,
    CanvasModule,
    Renderer,
    Loop,
    Game,
  });
})();
