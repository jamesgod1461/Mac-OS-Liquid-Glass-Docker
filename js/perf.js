// Dev-only performance instrumentation overlay & synthetic 5-run benchmark runner.
// Active only when ?perf=1 is present or state.settings.perfOverlay is true.

const URL_PARAMS = new URLSearchParams(location.search);
const URL_ENABLED = URL_PARAMS.get('perf') === '1';
const BOOT_BENCH_KEY = 'bettertab:perfBootBench';
const PRESEED_KEY = 'perf:preSeedBackup';

let enabled = URL_ENABLED;
let hudEl = null;
let readouts = {};
let frameRaf = 0;
let lastFrameTs = 0;
const frameBuffer = [];
const MAX_FRAMES = 120;
let longTaskCount = 0;
let longTaskObserver = null;
let estimatedHz = 60;
let ctxApi = null;
let lastResults = {};

const median = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const percentile = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx];
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));

export function mark(name) {
  try {
    performance.mark(name);
  } catch {
    // ignore
  }
}

export function measure(name, startMark, endMark) {
  try {
    performance.measure(name, startMark, endMark);
    const entries = performance.getEntriesByName(name, 'measure');
    return entries.length ? round2(entries[entries.length - 1].duration) : null;
  } catch {
    return null;
  }
}

export function getBootMetrics() {
  const m = (name, start, end) => {
    const startOk = performance.getEntriesByName(start, 'mark').length > 0;
    const endOk = performance.getEntriesByName(end, 'mark').length > 0;
    if (!startOk || !endOk) return null;
    return measure(name, start, end);
  };
  return {
    stateMs: m('m:boot:state', 'boot:start', 'boot:state'),
    iconsActiveMs: m('m:boot:icons', 'boot:start', 'boot:icons-active'),
    dockMs: m('m:boot:dock', 'boot:start', 'boot:dock'),
    widgetsMs: m('m:boot:widgets', 'boot:start', 'boot:widgets'),
    clockMs: m('m:boot:clock', 'boot:start', 'boot:clock'),
    completeMs: m('m:boot:complete', 'boot:start', 'boot:complete'),
  };
}

function getAssetStats() {
  const wallBg = document.getElementById('wallBg');
  const wallFg = document.getElementById('wallFg');
  const st = ctxApi?.getState?.();
  const prof = ctxApi?.getProfile?.();
  return {
    dpr: window.devicePixelRatio || 1,
    estimatedHz,
    viewport: `${innerWidth}x${innerHeight}`,
    visibility: document.visibilityState,
    wallBgDecoded: wallBg?.naturalWidth ? `${wallBg.naturalWidth}x${wallBg.naturalHeight}` : 'none',
    wallFgDecoded: wallFg && !wallFg.classList.contains('none') && wallFg.naturalWidth
      ? `${wallFg.naturalWidth}x${wallFg.naturalHeight}` : 'none',
    modesCount: st?.profiles?.length || 0,
    activeMode: st?.activeProfile || '',
    activeAppsCount: prof?.apps?.length || 0,
    activeWidgetsCount: prof?.widgets?.length || 0,
    totalAppsAcrossModes: (st?.profiles || []).reduce((n, p) => n + (p.apps?.length || 0), 0),
  };
}

async function estimateRefreshRate() {
  const deltas = [];
  let prev = performance.now();
  for (let i = 0; i < 24; i++) {
    const now = await nextFrame();
    const dt = now - prev;
    if (dt > 2 && dt < 50) deltas.push(dt);
    prev = now;
  }
  const med = median(deltas);
  if (med > 0) estimatedHz = Math.round(1000 / med);
}

async function sampleFramesDuring(durationMs, onTick) {
  const deltas = [];
  const start = performance.now();
  let prev = start;
  for (;;) {
    const now = await nextFrame();
    const dt = now - prev;
    if (dt > 0 && dt < 250) deltas.push(dt);
    prev = now;
    const t = Math.min(1, (now - start) / durationMs);
    if (onTick) onTick(t, now);
    if (t >= 1) break;
  }
  const budget = (1000 / Math.max(30, estimatedHz)) * 1.25;
  const dropped = deltas.filter((d) => d > budget).length;
  const med = median(deltas);
  return {
    frames: deltas.length,
    avgMs: round2(deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length)),
    medianMs: round2(med),
    p95Ms: round2(percentile(deltas, 95)),
    fps: med > 0 ? round2(1000 / med) : 0,
    droppedFrames: dropped,
  };
}

async function runDockSweepScenario(runs = 5) {
  const barRow = document.querySelector('#dock .bar-row');
  if (!barRow) throw new Error('Dock .bar-row not found');
  const rect = barRow.getBoundingClientRect();
  const y = rect.top + rect.height / 2;
  const x0 = rect.left + 8;
  const x1 = rect.right - 8;
  const runStats = [];

  for (let r = 0; r < runs; r++) {
    const stats = await sampleFramesDuring(850, (t) => {
      const wave = t <= 0.5 ? t * 2 : (1 - t) * 2;
      const x = x0 + (x1 - x0) * wave;
      barRow.dispatchEvent(new PointerEvent('pointermove', {
        pointerId: 91,
        pointerType: 'mouse',
        clientX: x,
        clientY: y,
        bubbles: true,
      }));
    });
    barRow.dispatchEvent(new PointerEvent('pointerleave', { pointerId: 91, pointerType: 'mouse', bubbles: false }));
    runStats.push(stats);
    await wait(160);
  }

  return {
    scenario: 'dockSweep',
    runs: runStats,
    summary: {
      medianFrameMs: round2(median(runStats.map((x) => x.medianMs))),
      p95FrameMs: round2(percentile(runStats.map((x) => x.p95Ms), 95)),
      medianFps: round2(median(runStats.map((x) => x.fps))),
      medianDropped: median(runStats.map((x) => x.droppedFrames)),
    },
  };
}

async function runWidgetDragScenario(runs = 5) {
  const widgets = [...document.querySelectorAll('#widgetLayer .widget')];
  if (!widgets.length) throw new Error('No widgets mounted. Seed or add 6+ widgets first.');
  const target = widgets[0];
  const runStats = [];

  for (let r = 0; r < runs; r++) {
    const rect = target.getBoundingClientRect();
    const sx = rect.left + Math.min(80, rect.width / 2);
    const sy = rect.top + 16;
    const pid = 120 + r;

    target.dispatchEvent(new PointerEvent('pointerdown', {
      pointerId: pid,
      pointerType: 'mouse',
      button: 0,
      clientX: sx,
      clientY: sy,
      bubbles: true,
    }));
    // Cross LIFT threshold (4px)
    window.dispatchEvent(new PointerEvent('pointermove', {
      pointerId: pid,
      pointerType: 'mouse',
      clientX: sx + 8,
      clientY: sy + 6,
      bubbles: true,
    }));

    const stats = await sampleFramesDuring(850, (t) => {
      const ang = t * Math.PI * 2;
      const cx = sx + Math.sin(ang) * 90;
      const cy = sy + (1 - Math.cos(ang)) * 45;
      window.dispatchEvent(new PointerEvent('pointermove', {
        pointerId: pid,
        pointerType: 'mouse',
        clientX: cx,
        clientY: cy,
        bubbles: true,
      }));
    });

    // Return near start and release
    window.dispatchEvent(new PointerEvent('pointermove', {
      pointerId: pid,
      pointerType: 'mouse',
      clientX: sx,
      clientY: sy,
      bubbles: true,
    }));
    window.dispatchEvent(new PointerEvent('pointerup', {
      pointerId: pid,
      pointerType: 'mouse',
      button: 0,
      clientX: sx,
      clientY: sy,
      bubbles: true,
    }));
    runStats.push(stats);
    await wait(380);
  }

  return {
    scenario: 'widgetDrag',
    widgetCount: widgets.length,
    runs: runStats,
    summary: {
      medianFrameMs: round2(median(runStats.map((x) => x.medianMs))),
      p95FrameMs: round2(percentile(runStats.map((x) => x.p95Ms), 95)),
      medianFps: round2(median(runStats.map((x) => x.fps))),
      medianDropped: median(runStats.map((x) => x.droppedFrames)),
    },
  };
}

function startColdBootBenchmark(runs = 5) {
  sessionStorage.setItem(BOOT_BENCH_KEY, JSON.stringify({ total: runs, samples: [] }));
  const u = new URL(location.href);
  u.searchParams.set('perf', '1');
  location.href = u.toString();
}

async function maybeContinueColdBootBenchmark() {
  const raw = sessionStorage.getItem(BOOT_BENCH_KEY);
  if (!raw) return;
  let bench;
  try { bench = JSON.parse(raw); } catch { sessionStorage.removeItem(BOOT_BENCH_KEY); return; }
  // Wait for boot:complete mark (or 2500ms cap)
  for (let i = 0; i < 50; i++) {
    if (performance.getEntriesByName('boot:complete', 'mark').length) break;
    await wait(50);
  }
  await wait(80);
  const bm = getBootMetrics();
  bench.samples.push(bm);

  if (bench.samples.length < bench.total) {
    sessionStorage.setItem(BOOT_BENCH_KEY, JSON.stringify(bench));
    location.reload();
    return;
  }

  sessionStorage.removeItem(BOOT_BENCH_KEY);
  const completeVals = bench.samples.map((s) => s.completeMs).filter((n) => typeof n === 'number');
  const dockVals = bench.samples.map((s) => s.dockMs).filter((n) => typeof n === 'number');
  lastResults.coldBoot = {
    scenario: 'coldBoot',
    runs: bench.samples,
    summary: {
      medianDockMs: round2(median(dockVals)),
      p95DockMs: round2(percentile(dockVals, 95)),
      medianCompleteMs: round2(median(completeVals)),
      p95CompleteMs: round2(percentile(completeVals, 95)),
    },
  };
  renderOutput();
  await copyJsonReport();
}

async function buildJsonReport() {
  let battery = null;
  try {
    if (navigator.getBattery) {
      const b = await navigator.getBattery();
      battery = { charging: b.charging, level: b.level };
    }
  } catch {
    // ignore
  }
  return {
    timestamp: new Date().toISOString(),
    boot: getBootMetrics(),
    assets: getAssetStats(),
    battery,
    longTasksSinceLoad: longTaskCount,
    scenarios: lastResults,
  };
}

async function copyJsonReport() {
  const report = await buildJsonReport();
  const txt = JSON.stringify(report, null, 2);
  try {
    await navigator.clipboard.writeText(txt);
    setStatus('Copied JSON report to clipboard');
  } catch {
    setStatus('Clipboard blocked — report printed to console');
    console.info('[Mac OS Liquid Glass Perf]', txt);
  }
  return report;
}

function setStatus(msg) {
  if (readouts.status) readouts.status.textContent = msg;
}

function renderOutput() {
  if (!readouts.out) return;
  const lines = [];
  if (lastResults.coldBoot) {
    const s = lastResults.coldBoot.summary;
    lines.push(`Boot(5x): dock=${s.medianDockMs}ms (p95 ${s.p95DockMs}), full=${s.medianCompleteMs}ms (p95 ${s.p95CompleteMs})`);
  }
  if (lastResults.dockSweep) {
    const s = lastResults.dockSweep.summary;
    lines.push(`Sweep(5x): ${s.medianFrameMs}ms med (p95 ${s.p95FrameMs}ms, ${s.medianFps} fps, drop ${s.medianDropped})`);
  }
  if (lastResults.widgetDrag) {
    const s = lastResults.widgetDrag.summary;
    lines.push(`Drag[${lastResults.widgetDrag.widgetCount}w](5x): ${s.medianFrameMs}ms med (p95 ${s.p95FrameMs}ms, ${s.medianFps} fps, drop ${s.medianDropped})`);
  }
  readouts.out.textContent = lines.join('\n') || 'Ready. Run scenarios to copy 5x median/p95 JSON.';
}

function startLiveTicker() {
  if (frameRaf) return;
  lastFrameTs = performance.now();
  const loop = (now) => {
    const dt = now - lastFrameTs;
    lastFrameTs = now;
    if (dt > 0 && dt < 250) {
      frameBuffer.push(dt);
      if (frameBuffer.length > MAX_FRAMES) frameBuffer.shift();
    }
    if (readouts.live && frameBuffer.length >= 4) {
      const med = median(frameBuffer);
      const p95 = percentile(frameBuffer, 95);
      const fps = med > 0 ? Math.round(1000 / med) : 0;
      const bm = getBootMetrics();
      const assets = getAssetStats();
      readouts.live.textContent =
        `${fps} FPS · p95 ${round2(p95)}ms · ${assets.estimatedHz}Hz DPR ${assets.dpr} · LT ${longTaskCount}\n` +
        `Boot: dock ${bm.dockMs ?? '-'}ms | widgets ${bm.widgetsMs ?? '-'}ms | clock ${bm.clockMs ?? '-'}ms | total ${bm.completeMs ?? '-'}ms\n` +
        `Scene: ${assets.activeAppsCount} apps (${assets.totalAppsAcrossModes} total / ${assets.modesCount} modes), ${assets.activeWidgetsCount}w\n` +
        `Wall: bg ${assets.wallBgDecoded}, fg ${assets.wallFgDecoded}`;
    }
    frameRaf = requestAnimationFrame(loop);
  };
  frameRaf = requestAnimationFrame(loop);
}

function mountHud() {
  if (hudEl) return;
  hudEl = document.createElement('aside');
  hudEl.className = 'perf-hud';
  hudEl.setAttribute('aria-label', 'Performance instrumentation');
  hudEl.innerHTML = `
    <div class="perf-head">
      <b>Mac OS Liquid Glass Perf (Phase 0)</b>
      <button type="button" data-act="close" title="Close HUD">✕</button>
    </div>
    <pre class="perf-live"></pre>
    <div class="perf-btns">
      <button type="button" data-act="sweep">Dock Sweep 5×</button>
      <button type="button" data-act="drag">Widget Drag 5×</button>
      <button type="button" data-act="boot">Cold Boot 5×</button>
      <button type="button" data-act="all">Sweep + Drag + Copy</button>
      <button type="button" data-act="seed">Seed 45a/6w</button>
      <button type="button" data-act="unseed">Restore Seed</button>
      <button type="button" data-act="copy">Copy JSON</button>
    </div>
    <pre class="perf-out"></pre>
    <div class="perf-status"></div>`;
  document.body.append(hudEl);
  readouts = {
    live: hudEl.querySelector('.perf-live'),
    out: hudEl.querySelector('.perf-out'),
    status: hudEl.querySelector('.perf-status'),
  };

  hudEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    try {
      if (act === 'close') {
        cancelAnimationFrame(frameRaf); frameRaf = 0;
        longTaskObserver?.disconnect();
        hudEl.remove(); hudEl = null;
        return;
      }
      if (act === 'sweep') {
        setStatus('Running Dock Sweep (5x)...');
        lastResults.dockSweep = await runDockSweepScenario(5);
        renderOutput();
        await copyJsonReport();
      } else if (act === 'drag') {
        setStatus('Running Widget Drag (5x)...');
        lastResults.widgetDrag = await runWidgetDragScenario(5);
        renderOutput();
        await copyJsonReport();
      } else if (act === 'boot') {
        startColdBootBenchmark(5);
      } else if (act === 'all') {
        setStatus('Running Dock Sweep + Widget Drag (5x each)...');
        lastResults.dockSweep = await runDockSweepScenario(5);
        renderOutput();
        if (document.querySelectorAll('#widgetLayer .widget').length) {
          lastResults.widgetDrag = await runWidgetDragScenario(5);
          renderOutput();
        }
        await copyJsonReport();
      } else if (act === 'seed') {
        await ctxApi?.seedBenchmark?.(PRESEED_KEY);
        setStatus('Seeded 45 apps / 3 modes / 6 widgets (saved backup)');
      } else if (act === 'unseed') {
        const ok = await ctxApi?.restoreBenchmark?.(PRESEED_KEY);
        setStatus(ok ? 'Restored pre-seed state' : 'No pre-seed backup found');
      } else if (act === 'copy') {
        await copyJsonReport();
      }
    } catch (err) {
      setStatus(err?.message || String(err));
    }
  });

  if (typeof PerformanceObserver === 'function') {
    try {
      longTaskObserver = new PerformanceObserver((list) => {
        longTaskCount += list.getEntries().length;
      });
      longTaskObserver.observe({ type: 'longtask', buffered: true });
    } catch {
      // longtask may be unsupported in some contexts
    }
  }

  estimateRefreshRate();
  startLiveTicker();
  renderOutput();
  maybeContinueColdBootBenchmark();
}

export function init(api) {
  ctxApi = api;
  enabled = URL_ENABLED || Boolean(api?.getState?.()?.settings?.perfOverlay);
  if (!enabled) return;
  mountHud();
}
