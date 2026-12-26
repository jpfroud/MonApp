import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const categories = ['devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'cc', 'viz', 'skia', 'gpu'];
const maxTraceBytes = 96 * 1024 * 1024;

async function readBuildFiles(root, prefix = '') {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const name = `${prefix}${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...await readBuildFiles(root, `${name}/`));
    } else if (entry.isFile()) {
      const body = await readFile(join(root, name));
      files.push([name, body.length, createHash('sha256').update(body).digest('hex')]);
    } else {
      throw new Error(`Le build contient un fichier spécial : ${name}`);
    }
  }
  return files;
}

export async function browserBuildFingerprint(directory = 'dist') {
  const files = await readBuildFiles(resolve(directory));
  files.sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  if (!files.some(([name]) => name === 'index.html')) throw new Error('Le build de production dist/index.html est absent.');
  return { files: files.length, sha256: createHash('sha256').update(JSON.stringify(files)).digest('hex') };
}

function quantile(values, ratio) {
  return values.length ? Math.round(values[Math.ceil(values.length * ratio) - 1] / 100) / 10 : null;
}

const scriptEvent = /^(FunctionCall|EvaluateScript|EvaluateModule|RunMicrotasks|V8\.Execute|EventDispatch)$/i;
const layoutEvent = /^(UpdateLayoutTree|Layout|PrePaint|InvalidateLayout|UpdateLayerTree)$/i;
const paintEvent = /^(Paint|PaintSetup|PaintImage|PaintArtifactCompositor::Update|PaintController::commitNewDisplayItems)$/i;
const rasterEvent = /^(RasterTask|Rasterize|RasterizerTaskImpl::RunOnWorkerThread|PlaybackToMemory|SkiaOutputSurfaceImplOnGpu::FinishPaint)/i;
const composeEvent = /^(CompositeLayers|DrawFrame|Display::DrawAndSwap|LayerTreeHostImpl::DrawLayers|SubmitCompositorFrame|SwapBuffers|Graphics\.Pipeline)/i;

function eventFamily(name) {
  if (scriptEvent.test(name)) return 'javascript';
  if (layoutEvent.test(name)) return 'layout';
  if (paintEvent.test(name)) return 'paint';
  if (rasterEvent.test(name)) return 'raster';
  if (composeEvent.test(name)) return 'compositor';
  return null;
}

function unionDuration(intervals) {
  intervals.sort((left, right) => left[0] - right[0]);
  let total = 0;
  let end = -Infinity;
  for (const [start, stop] of intervals) {
    total += Math.max(0, stop - Math.max(start, end));
    end = Math.max(end, stop);
  }
  return total;
}

export function summarizeChromiumTrace(events) {
  const metadata = new Map();
  const families = new Map();
  const eventsWithoutDuration = new Map();
  const stacks = new Map();

  function record(event, duration) {
    const family = eventFamily(event.name);
    if (!family || !Number.isFinite(event.ts) || !Number.isFinite(duration) || duration < 0) return;
    let measure = families.get(family);
    if (!measure) {
      measure = { durations: [], threads: new Map(), names: new Map() };
      families.set(family, measure);
    }
    const threadKey = `${event.pid}:${event.tid}`;
    if (!measure.threads.has(threadKey)) measure.threads.set(threadKey, []);
    measure.threads.get(threadKey).push([event.ts, event.ts + duration]);
    measure.durations.push(duration);
    measure.names.set(event.name, (measure.names.get(event.name) ?? 0) + 1);
  }

  for (const event of events) {
    const key = `${event.pid}:${event.tid}`;
    if (event.ph === 'M' && event.name === 'thread_name') {
      metadata.set(key, event.args?.name ?? key);
    } else if (event.ph === 'X') {
      record(event, event.dur);
    } else if (event.ph === 'B') {
      if (!stacks.has(key)) stacks.set(key, []);
      stacks.get(key).push(event);
    } else if (event.ph === 'E') {
      const start = stacks.get(key)?.pop();
      if (start) record(start, event.ts - start.ts);
    } else if (eventFamily(event.name)) {
      eventsWithoutDuration.set(event.name, (eventsWithoutDuration.get(event.name) ?? 0) + 1);
    }
  }

  return {
    eventCount: events.length,
    durationMetrics: 'Les durées sont des temps écoulés d’événements Chromium et non des mesures du temps CPU. Les intervalles sont réunis par famille et par thread, puis additionnés. Des familles différentes ou des threads concurrents peuvent se recouvrir.',
    work: Object.fromEntries(['javascript', 'layout', 'paint', 'raster', 'compositor'].map((family) => {
      const measure = families.get(family) ?? { durations: [], threads: new Map(), names: new Map() };
      measure.durations.sort((left, right) => left - right);
      const summedUs = [...measure.threads.values()].reduce((total, intervals) => total + unionDuration(intervals), 0);
      return [family, {
        samples: measure.durations.length, p50Ms: quantile(measure.durations, 0.5), p95Ms: quantile(measure.durations, 0.95),
        occupiedThreadMs: Math.round(summedUs / 100) / 10,
        threadCount: measure.threads.size,
        threadNames: [...new Set([...measure.threads.keys()].map((key) => metadata.get(key) ?? 'inconnu'))].sort(),
        eventNames: Object.fromEntries([...measure.names.entries()].sort(([left], [right]) => left.localeCompare(right))),
      }];
    })),
    markersWithoutDuration: Object.fromEntries(eventsWithoutDuration),
  };
}

async function readTrace(session, { stream, dataLossOccurred }) {
  if (!stream) throw new Error('Chromium n’a renvoyé aucun flux de trace.');
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { data, base64Encoded, eof } = await session.send('IO.read', { handle: stream, size: 256 * 1024 });
      const chunk = Buffer.from(data, base64Encoded ? 'base64' : 'utf8');
      bytes += chunk.length;
      if (bytes > maxTraceBytes) throw new Error('La trace dépasse la limite de 96 Mio.');
      chunks.push(chunk);
      if (eof) break;
    }
  } finally {
    await session.send('IO.close', { handle: stream });
  }
  return { raw: Buffer.concat(chunks, bytes), dataLossOccurred };
}

async function chromiumRenderer(session) {
  const [{ gpu, commandLine }, processes] = await Promise.all([
    session.send('SystemInfo.getInfo'), session.send('SystemInfo.getProcessInfo').catch(() => ({ processInfo: [] })),
  ]);
  const tokens = commandLine?.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g);
  const [executable, ...args] = tokens ?? [];
  return { renderer: gpu.auxAttributes?.glRenderer ?? null, compositing: gpu.featureStatus?.gpu_compositing ?? null,
    rasterization: gpu.featureStatus?.rasterization ?? null,
    canvas2d: gpu.featureStatus?.['2d_canvas'] ?? null,
    webgl: gpu.featureStatus?.webgl ?? null,
    webgl2: gpu.featureStatus?.webgl2 ?? null,
    launch: executable ? { enableGpu: args.includes('--enable-gpu'),
      headless: args.some((arg) => arg === '--headless' || arg.startsWith('--headless=')),
      headlessShell: /(?:^|[\\/])(?:chrome[-_]headless[-_]shell|headless_shell)(?:\.exe)?$/i.test(executable.replace(/^["']|["']$/g, '')) } : null,
    devices: gpu.devices.map(({ vendorId, deviceId, vendorString, deviceString, driverVersion }) => (
      { vendorId, deviceId, vendorString, deviceString, driverVersion }
    )),
    processes: processes.processInfo.map(({ id, type }) => ({ id, type })),
  };
}

export async function readChromiumRenderer(browser) {
  const session = await browser.newBrowserCDPSession();
  try { return await chromiumRenderer(session); } finally { await session.detach(); }
}

export async function openChromiumDiagnostics(browser) {
  const session = await browser.newBrowserCDPSession();
  const renderer = await chromiumRenderer(session);
  return {
    renderer,
    categories,
    async captureWindows(startAt, seconds) {
      const duration = seconds * 1000;
      const sample = Math.min(4000, Math.floor(duration / 5));
      const windows = [{ label: 'early', start: Math.floor(duration * 0.08) }, { label: 'mid', start: Math.floor(duration / 2) }];
      const sessions = [];
      for (const { label, start } of windows) {
        await wait(Math.max(0, startAt + start - Date.now()));
        await session.send('Tracing.start', { transferMode: 'ReturnAsStream', streamFormat: 'json',
          traceConfig: { recordMode: 'recordUntilFull', traceBufferSizeInKb: 32 * 1024, includedCategories: categories },
        });
        const actualStart = Date.now();
        await wait(Math.max(0, startAt + start + sample - actualStart));
        const complete = once(session, 'Tracing.tracingComplete', { signal: AbortSignal.timeout(20_000) });
        const actualEnd = Date.now();
        await Promise.all([session.send('Tracing.end'), complete]);
        const [response] = await complete;
        sessions.push({ label, actualStart, actualEnd, response });
      }
      return sessions;
    },
    async save(captures, prefix) {
      const summaries = [];
      for (const { label, actualStart, actualEnd, response } of captures) {
        const { raw, dataLossOccurred } = await readTrace(session, response);
        const path = resolve(`${prefix}.${label}.json`);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, raw);
        const decoded = JSON.parse(raw);
        summaries.push({ label, path, actualStartEpochMs: actualStart, durationMs: actualEnd - actualStart,
          dataLossOccurred, traceBytes: raw.length, ...summarizeChromiumTrace(decoded.traceEvents),
        });
      }
      return summaries;
    },
    close: () => session.detach(),
  };
}
