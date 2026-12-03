import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { availableParallelism, cpus, totalmem } from 'node:os';
import { dirname, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import { chromium } from '@playwright/test';
import { WebSocket } from 'ws';
import { createStore } from '../server/store.mjs';
import { account, request, temporaryDatabase } from '../tests/product/support.mjs';
import { browserStartupPhases } from './browser-load-startup.mjs';
import { awaitDrainedRevision } from './browser-load-timing.mjs';
import { calibrateProbeClock, chromiumLaunchOptions, loadPhysicalProbeManifest, loadRemoteProbes,
  maxRemoteBrowserPages, monotonicEpoch, probeClockRun } from './browser-probe.mjs';
import { browserBuildFingerprint, openChromiumDiagnostics, readChromiumRenderer } from './browser-trace.mjs';

const { values } = parseArgs({ options: {
  clients: { type: 'string', default: '120' },
  browsers: { type: 'string' },
  'browser-processes': { type: 'string' },
  objects: { type: 'string', default: '5000' },
  seconds: { type: 'string', default: '30' },
  output: { type: 'string', default: '.local/recette-navigateurs.json' },
  'ui-edits': { type: 'boolean', default: false },
  'chromium-gpu': { type: 'boolean', default: false },
  'remote-probes': { type: 'string' },
  'physical-manifest': { type: 'string' },
  'plan-only': { type: 'boolean', default: false },
  diagnostics: { type: 'boolean', default: false },
  'stationary-camera': { type: 'boolean', default: false },
  'gesture-mode': { type: 'string' },
  trace: { type: 'string' },
  dist: { type: 'string', default: 'dist' },
  help: { type: 'boolean', short: 'h', default: false },
} });

if (values.help) {
  console.log(`node scripts/browser-load.mjs [options]

--clients N             Éditeurs actifs, 120 par défaut.
--browsers N            Pages Chromium parmi ces éditeurs, 12 par défaut.
--browser-processes N   Instances Chromium sur le même hôte, 1 par défaut.
                        De 1 au nombre de pages. Les pages sont réparties entre instances.
--objects N             Objets persistés au départ, 5 000 par défaut.
--seconds N             Durée de la charge, 30 secondes par défaut, jusqu’à 1200 avec sondes.
--dist CHEMIN           Dossier du build de production, dist par défaut.
--output FICHIER        Rapport JSON, .local/recette-navigateurs.json par défaut.
--ui-edits              Éditions Chromium par le champ de position et la file durable.
--chromium-gpu          Chromium complet en mode sans interface avec --enable-gpu.
--remote-probes FICHIER Sondes Chromium accessibles en boucle locale, directement ou via SSH.
--physical-manifest FICHIER  Déclaration de placement physique des sondes distantes.
--plan-only              Vérifie la répartition des clients sans démarrer le banc.
--diagnostics           Mesures de l’ouverture, du rendu et du protocole par page.
--stationary-camera     Comparaison à caméra fixe, sans gestes injectés. Requiert --diagnostics.
--gesture-mode MODE     Panoramique seul (pan) ou zoom seul (zoom), avec direction alternée.
--trace PRÉFIXE         Deux fenêtres de trace Chromium pour la première instance.`);
  process.exit(0);
}

const stationaryCamera = values['stationary-camera'];
if (stationaryCamera && !values.diagnostics) throw new Error('--stationary-camera requiert --diagnostics.');
const gestureMode = values['gesture-mode'];
if (gestureMode !== undefined && !['pan', 'zoom'].includes(gestureMode)) throw new Error('--gesture-mode accepte pan ou zoom.');
if (stationaryCamera && gestureMode) throw new Error('Choisissez la caméra fixe ou un mode de gestes.');
const gesturePhases = gestureMode === 'pan' ? ['pan-forward', 'pan-backward', 'pan-forward', 'pan-backward']
  : gestureMode === 'zoom' ? ['zoom-out', 'zoom-in', 'zoom-out', 'zoom-in']
    : ['pan-forward', 'zoom-out', 'pan-backward', 'zoom-in'];

function integer(value, min, max, name) {
  const result = Number(value);
  if (!Number.isInteger(result) || result < min || result > max) throw new Error(`${name} doit être compris entre ${min} et ${max}.`);
  return result;
}

const remote = values['remote-probes'] ? await loadRemoteProbes(values['remote-probes']) : null;
const physicalManifestPath = values['physical-manifest'];
if (physicalManifestPath !== undefined && !remote) throw new Error('Le manifeste physique requiert des sondes distantes.');
const physicalPlacementManifest = physicalManifestPath === undefined
  ? null : await loadPhysicalProbeManifest(physicalManifestPath, remote.probes);
const chromiumGpu = values['chromium-gpu'];
if (remote && chromiumGpu) throw new Error('Le réglage GPU est appliqué au démarrage des sondes distantes.');
const chromiumLaunch = chromiumLaunchOptions({ chromiumGpu });
const probeAssignments = remote?.probes.flatMap(({ pages }, index) => Array(pages).fill(index));
const clients = integer(values.clients, 2, 240, 'clients');
const maxBrowserPages = remote ? maxRemoteBrowserPages : 24;
const browserCount = integer(values.browsers ?? probeAssignments?.length ?? '12', 1, Math.min(maxBrowserPages, clients), 'browsers');
const browserProcessCount = integer(values['browser-processes'] ?? remote?.probes.length ?? '1', 1, browserCount, 'browser-processes');
if (remote && (browserCount !== probeAssignments.length || browserProcessCount !== remote.probes.length)) {
  throw new Error('Le nombre de pages et d’instances doit correspondre au fichier de sondes.');
}
const instanceForClient = (index) => probeAssignments ? probeAssignments[index] : index % browserProcessCount;
const controllerNow = remote ? () => Math.floor(monotonicEpoch()) : Date.now;
const objectCount = integer(values.objects, clients, 20_000, 'objects');
const seconds = integer(values.seconds, 5, remote ? 1200 : 120, 'seconds');
const viewport = { width: 1280, height: 800 };
const editPeriod = 500;
const presencePeriod = 100;
const gesturePeriod = 10;
const gesturePhaseMs = 1500;
const plannedPerClient = seconds * 2;
const presencePlannedPerClient = seconds * 1000 / presencePeriod;

function stats(samples) {
  if (!samples.length) return { samples: 0, p50Ms: null, p95Ms: null, p99Ms: null };
  const sorted = [...samples].sort((a, b) => a - b);
  const percentile = (ratio) => Math.round(sorted[Math.ceil(sorted.length * ratio) - 1] * 10) / 10;
  return { samples: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(0.99) };
}

function quantityStats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const total = samples.reduce((sum, value) => sum + value, 0);
  return { samples: sorted.length, total, mean: sorted.length ? total / sorted.length : null,
    p95: sorted.length ? sorted[Math.ceil(sorted.length * .95) - 1] : null };
}

function slotCounts(planned, emitted) {
  return { planned, emitted, skipped: planned - emitted };
}

function observeBrowser({ uiEdits, includeStartup, initialPosition }) {
  const NativeSocket = window.WebSocket;
  const nativeRaf = window.requestAnimationFrame.bind(window);
  const canvasPrototype = CanvasRenderingContext2D.prototype;
  const clearRect = canvasPrototype.clearRect;
  const observed = {
    snapshots: 0, socketClosures: 0, revision: null, updates: {}, revisionGaps: 0,
    sent: 0, acknowledged: 0, sentPresence: 0, receivedPresence: 0, gestures: 0,
    errors: [], rafIntervals: [], canvasIntervals: [], inputToDraw: [], remoteToDraw: [], ownAck: [],
  };
  const pendingInputs = [];
  const pendingRemote = [];
  const startup = includeStartup ? {
    timeOrigin: performance.timeOrigin,
    socket: { attempts: 0, createdAt: null, openedAt: null, snapshotReceivedAt: null, snapshotDecodedAt: null },
    canvasVisibleAt: null,
    editablePositionAt: null,
    firstCanvasAfterSnapshot: null,
  } : null;
  let startupSocket;
  const positionSelector = 'input[aria-label="Position horizontale"]';
  const ui = uiEdits ? {
    inputs: [], wire: new Map(), durable: new Map(), recordIds: new Map(), remoteDraws: [],
    inputToWire: [], inputToDurable: [], durableToWire: [],
    written: 0, removed: 0, strictWrites: 0, missingAtSend: 0, retries: 0, peakPending: 0, peakStored: 0,
  } : null;
  let socket, plan, previousRaf, previousDraw, frameTime, callbackProbe, diagnostics, gestureSlots;
  const startupObserver = startup ? new MutationObserver(observeStartupDom) : null;
  startupObserver?.observe(document, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'disabled', 'value'],
  });

  function positionReady(x) {
    const position = document.querySelector(positionSelector);
    return !!position && position.valueAsNumber === x && !position.matches(':disabled');
  }

  function observeStartupDom() {
    if (!startup) return;
    if (startup.canvasVisibleAt === null) {
      const canvas = document.querySelector('[data-testid="board-canvas"]');
      if (canvas && getComputedStyle(canvas).visibility === 'visible') {
        const { width, height } = canvas.getBoundingClientRect();
        if (width > 0 && height > 0) startup.canvasVisibleAt = performance.now();
      }
    }
    if (uiEdits && startup.editablePositionAt === null && startup.socket.snapshotDecodedAt !== null && positionReady(initialPosition)) {
      startup.editablePositionAt = performance.now();
    }
    if (startup.canvasVisibleAt !== null && (!uiEdits || startup.editablePositionAt !== null)) startupObserver.disconnect();
  }

  function nowAtController() {
    if (plan?.clockOffsetMs === undefined) return Date.now();
    return Math.floor(performance.timeOrigin + performance.now() - plan.clockOffsetMs);
  }

  function measuring() {
    const time = nowAtController();
    return plan && time >= plan.startAt && time < plan.endAt;
  }

  function saveError(error) {
    if (observed.errors.length < 20) observed.errors.push(error);
  }

  function acknowledgeUiEdit(id) {
    const edit = ui?.wire.get(id);
    if (!edit) return false;
    if (!edit.acknowledged) {
      edit.acknowledged = true;
      observed.acknowledged++;
      observed.ownAck.push(nowAtController() - edit.sentAt);
    }
    return true;
  }

  function receiveOperation(message) {
    if (observed.revision + 1 !== message.revision) observed.revisionGaps++;
    observed.revision = message.revision;
    if (message.op.kind === 'update') observed.updates[message.op.objectId] = message.op.patch.x;
    if (acknowledgeUiEdit(message.op.id)) return;
    if (ui && measuring() && message.op.objectId === plan.remoteUiTargetId) {
      pendingRemote.push({ id: message.op.id, receivedAt: nowAtController() });
      return;
    }
    const match = /^bl-(\d+)-(\d+)-(\d+)$/.exec(message.op.id);
    if (!plan || !match) return;
    const editor = Number(match[1]);
    const sentAt = Number(match[3]);
    if (editor === plan.index) {
      observed.acknowledged++;
      observed.ownAck.push(nowAtController() - sentAt);
    } else if (measuring() && (editor + 1) % plan.browserCount === plan.index) {
      const receivedAt = nowAtController();
      pendingRemote.push({ sentAt, receivedAt });
      if (diagnostics) diagnostics.remoteToReceipt.push(receivedAt - sentAt);
    }
  }

  function receive(event) {
    const snapshotReceivedAt = startup?.socket.snapshotDecodedAt === null && event.currentTarget === startupSocket
      ? performance.now() : null;
    let message;
    try { message = JSON.parse(String(event.data)); } catch { return; }
    if (message.type === 'snapshot') {
      if (snapshotReceivedAt !== null) {
        // Time our existing parse instead of decoding the snapshot a second time for diagnostics.
        startup.socket.snapshotReceivedAt = snapshotReceivedAt;
        startup.socket.snapshotDecodedAt = performance.now();
      }
      observed.snapshots++;
      observed.revision = message.revision;
      observed.initialObjects = message.objects.length;
      observed.role = message.board.role;
    } else if (message.type === 'presence') {
      if (measuring()) observed.receivedPresence++;
    } else if (message.type === 'error') {
      saveError(message.code);
    } else if (message.type === 'op') {
      receiveOperation(message);
    } else if (message.type === 'ops') {
      for (const operation of message.operations) receiveOperation(operation);
    } else if (message.type === 'ack' && ui) {
      acknowledgeUiEdit(message.opId);
    }
  }

  class InstrumentedWebSocket extends NativeSocket {
    constructor(url, ...options) {
      super(url, ...options);
      if (!/\/api\/boards\/[^/]+\/live$/.test(new URL(url, window.location.href).pathname)) return;
      socket = this;
      if (startup?.socket.snapshotDecodedAt === null && !plan) {
        startupSocket = this;
        startup.socket.attempts++;
        startup.socket.createdAt = performance.now();
        startup.socket.openedAt = null;
        this.addEventListener('open', () => {
          if (startupSocket === this) startup.socket.openedAt = performance.now();
        }, { once: true });
      }
      this.addEventListener('message', receive);
      this.addEventListener('close', () => { observed.socketClosures++; });
    }
  }
  window.WebSocket = InstrumentedWebSocket;

  if (ui) {
    const database = IDBDatabase.prototype;
    const transaction = database.transaction;
    const objectStore = IDBObjectStore.prototype;
    const add = objectStore.add;
    const remove = objectStore.delete;
    const send = NativeSocket.prototype.send;
    const outboxTransactions = new WeakMap();

    database.transaction = function (...args) {
      const write = Reflect.apply(transaction, this, args);
      if (!plan || this.name !== 'monapp-drafts' || write.mode !== 'readwrite' || !write.objectStoreNames.contains('operations')) return write;
      const changes = [];
      outboxTransactions.set(write, changes);
      // Register before the application attaches its completion handler, which can send in a microtask.
      write.addEventListener('complete', () => {
        const committedAt = performance.now();
        for (const { request, id, key } of changes) {
          if (request) {
            ui.written++;
            if (write.durability === 'strict') ui.strictWrites++;
            ui.recordIds.set(request.result, id);
            ui.durable.set(id, committedAt);
            ui.peakStored = Math.max(ui.peakStored, ui.durable.size);
          } else {
            if (ui.durable.delete(ui.recordIds.get(key))) ui.removed++;
            ui.recordIds.delete(key);
          }
        }
      }, { once: true });
      return write;
    };

    objectStore.add = function (...args) {
      const request = Reflect.apply(add, this, args);
      if (this.name === 'operations') outboxTransactions.get(this.transaction)?.push({ request, id: args[0].id });
      return request;
    };

    objectStore.delete = function (...args) {
      const request = Reflect.apply(remove, this, args);
      if (this.name === 'operations') outboxTransactions.get(this.transaction)?.push({ key: args[0] });
      return request;
    };

    InstrumentedWebSocket.prototype.send = function (data) {
      const result = Reflect.apply(send, this, [data]);
      if (!plan || this !== socket || typeof data !== 'string') return result;
      let message;
      try { message = JSON.parse(data); } catch { return result; }
      if (message?.type !== 'op') return result;
      const { op } = message;
      if (ui.wire.has(op.id)) {
        ui.retries++;
        return result;
      }
      const input = ui.inputs[observed.sent];
      if (!input || op.kind !== 'update' || op.objectId !== plan.target.id || op.patch.x !== input.x
        || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(op.id)) {
        saveError('ui_unexpected_operation');
        return result;
      }
      const now = performance.now();
      const persistedAt = ui.durable.get(op.id);
      ui.wire.set(op.id, { sentAt: nowAtController(), acknowledged: false });
      observed.sent++;
      ui.inputToWire.push(now - input.time);
      if (persistedAt === undefined) ui.missingAtSend++;
      else {
        ui.inputToDurable.push(persistedAt - input.time);
        ui.durableToWire.push(now - persistedAt);
      }
      return result;
    };
  }

  window.requestAnimationFrame = (callback) => nativeRaf((time) => {
    frameTime = time;
    const measureCallback = diagnostics && measuring();
    if (measureCallback) callbackProbe = { startedAt: performance.now(), scene: false, drawImages: 0 };
    try { callback(time); } finally {
      if (measureCallback) {
        const elapsed = performance.now() - callbackProbe.startedAt;
        diagnostics.rafCallback.push(elapsed);
        if (callbackProbe.scene) {
          diagnostics.sceneCallback.push(elapsed);
          diagnostics.drawImagesPerScene.push(callbackProbe.drawImages);
        }
      }
      callbackProbe = undefined;
      frameTime = undefined;
    }
  });

  function clearAreaFraction(context, x, y, w, h) {
    const { width, height } = context.canvas;
    const { a, b, c, d, e, f } = context.getTransform();
    if (width <= 0 || height <= 0 || ((b !== 0 || c !== 0) && (a !== 0 || d !== 0))) return null;
    const left = a * x + c * y + e;
    const right = a * (x + w) + c * (y + h) + e;
    const top = b * x + d * y + f;
    const bottom = b * (x + w) + d * (y + h) + f;
    if (![left, right, top, bottom].every(Number.isFinite)) return null;
    const clearedWidth = Math.max(0, Math.min(width, Math.max(left, right)) - Math.max(0, Math.min(left, right)));
    const clearedHeight = Math.max(0, Math.min(height, Math.max(top, bottom)) - Math.max(0, Math.min(top, bottom)));
    return (clearedWidth * clearedHeight) / (width * height);
  }

  canvasPrototype.clearRect = function (...args) {
    if (startup && !plan && startup.socket.snapshotDecodedAt !== null && startup.firstCanvasAfterSnapshot === null
      && this.canvas.dataset?.testid === 'board-canvas') {
      startup.firstCanvasAfterSnapshot = performance.now();
    }
    if (this.canvas.dataset?.testid === 'board-canvas' && measuring()) {
      const time = performance.now();
      if (callbackProbe) callbackProbe.scene = true;
      if (frameTime !== undefined && frameTime !== previousDraw) {
        if (previousDraw !== undefined) observed.canvasIntervals.push(frameTime - previousDraw);
        previousDraw = frameTime;
      }
      for (const triggeredAt of pendingInputs) observed.inputToDraw.push(time - triggeredAt);
      if (pendingRemote.length) {
        const renderedAt = nowAtController();
        for (const { id, sentAt, receivedAt } of pendingRemote) {
          if (id) {
            ui.remoteDraws.push({ id, receivedAt, renderedAt });
            continue;
          }
          observed.remoteToDraw.push(renderedAt - sentAt);
          if (diagnostics) diagnostics.receiptToDraw.push(renderedAt - receivedAt);
        }
      }
      pendingInputs.length = 0;
      pendingRemote.length = 0;
      if (diagnostics) {
        const fraction = clearAreaFraction(this, ...args);
        if (fraction === null) diagnostics.unsupportedClears++;
        else diagnostics.clearAreaFractions.push(fraction);
      }
    }
    return Reflect.apply(clearRect, this, args);
  };

  function sampleRaf(time) {
    if (nowAtController() >= plan.endAt) return;
    if (measuring()) {
      if (previousRaf !== undefined) observed.rafIntervals.push(time - previousRaf);
      previousRaf = time;
    }
    nativeRaf(sampleRaf);
  }

  function enableDiagnostics(canvas) {
    diagnostics = {
      rafCallback: [], sceneCallback: [], wheelHandler: [], remoteToReceipt: [], receiptToDraw: [],
      drawImagesPerScene: [], clearAreaFractions: [], unsupportedClears: 0,
      longAnimationFrame: [], phases: gestureSlots.emittedByPhase, view: { samples: 0, zoomMin: null, zoomMax: null,
        xMin: null, xMax: null, yMin: null, yMax: null },
    };
    const drawImage = canvasPrototype.drawImage;
    canvasPrototype.drawImage = function (...args) {
      const result = Reflect.apply(drawImage, this, args);
      if (callbackProbe && this.canvas === canvas) callbackProbe.drawImages++;
      return result;
    };
    const scale = canvasPrototype.scale;
    canvasPrototype.scale = function (...args) {
      const result = Reflect.apply(scale, this, args);
      if (callbackProbe?.scene && !callbackProbe.cameraSampled && this.canvas === canvas) {
        callbackProbe.cameraSampled = true;
        const { a, e, f } = this.getTransform();
        const ratio = canvas.width / canvas.clientWidth;
        const view = diagnostics.view;
        view.samples++;
        for (const [label, value] of [['zoom', a / ratio], ['x', e / ratio], ['y', f / ratio]]) {
          view[`${label}Min`] = Math.min(view[`${label}Min`] ?? value, value);
          view[`${label}Max`] = Math.max(view[`${label}Max`] ?? value, value);
        }
      }
      return result;
    };
    if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const time = performance.timeOrigin + entry.startTime - (plan.clockOffsetMs ?? 0);
          if (time >= plan.startAt && time < plan.endAt) diagnostics.longAnimationFrame.push(entry.duration);
        }
      });
      observer.observe({ type: 'long-animation-frame' });
    }
  }

  function start(configuration) {
    startupObserver?.disconnect();
    plan = configuration;
    const canvas = document.querySelector('[data-testid="board-canvas"]');
    if (!canvas) throw new Error('Canvas non disponible.');
    const gestureDuration = plan.endAt - plan.startAt;
    // Align once with the common start. Subsequent gesture slots follow the page's monotonic clock.
    const gestureStart = plan.stationaryCamera ? null : performance.now() + (plan.startAt - nowAtController());
    gestureSlots = {
      planned: plan.stationaryCamera ? 0 : Math.ceil(gestureDuration / plan.gesturePeriod),
      firstEmittedSlot: null, lastEmittedSlot: null, emittedByPhase: plan.gesturePhases.map(() => 0),
    };
    if (plan.diagnostics) enableDiagnostics(canvas);
    const rect = plan.stationaryCamera ? null : canvas.getBoundingClientRect();
    let lastPresenceSlot = -1;
    let lastGestureElapsed = -Infinity;
    nativeRaf(sampleRaf);
    const clock = setInterval(() => {
      const now = nowAtController();
      if (now >= plan.endAt) { clearInterval(clock); return; }
      if (now < plan.startAt || socket?.readyState !== NativeSocket.OPEN) return;
      const elapsed = now - plan.startAt;
      const due = elapsed < plan.phase ? 0 : Math.min(plan.planned, Math.floor((elapsed - plan.phase) / plan.editPeriod) + 1);
      if (ui && ui.inputs.length < due) {
        const position = document.querySelector(positionSelector);
        if (position && !position.matches(':disabled')) {
          const x = plan.target.x + 1 + ui.inputs.length % 25;
          ui.inputs.push({ x, time: performance.now() });
          ui.peakPending = Math.max(ui.peakPending, ui.inputs.length - observed.acknowledged);
          position.focus({ preventScroll: true });
          position.valueAsNumber = x;
          position.blur();
        }
      }
      while (!ui && observed.sent < due) {
        const sequence = observed.sent;
        const id = `bl-${plan.index}-${sequence}-${now}`;
        const x = plan.target.x + 1 + sequence % 25;
        socket.send(JSON.stringify({ type: 'op', op: { id, kind: 'update', objectId: plan.target.id, patch: { x } } }));
        observed.sent++;
      }
      const presenceNow = nowAtController();
      const presenceElapsed = presenceNow - plan.startAt;
      const presenceSlot = Math.floor((presenceElapsed - plan.presencePhase) / plan.presencePeriod);
      if (presenceNow < plan.endAt && presenceSlot > lastPresenceSlot) {
        // Presence is replaceable: a late tick skips old slots instead of replaying them.
        socket.send(JSON.stringify({ type: 'presence', x: plan.target.x + presenceElapsed % 90, y: plan.target.y + plan.index, active: true }));
        lastPresenceSlot = presenceSlot;
        observed.sentPresence++;
      }
      if (plan.stationaryCamera) return;
      const gestureElapsed = Math.floor(performance.now() - gestureStart);
      const slot = Math.floor(gestureElapsed / plan.gesturePeriod);
      if (gestureElapsed >= 0 && gestureElapsed < gestureDuration
          && slot > (gestureSlots.lastEmittedSlot ?? -1) && gestureElapsed - lastGestureElapsed >= plan.gesturePeriod) {
        // An overdue tick emits only the current slot. Older slots are never replayed.
        lastGestureElapsed = gestureElapsed;
        gestureSlots.firstEmittedSlot ??= slot;
        gestureSlots.lastEmittedSlot = slot;
        const phase = Math.floor(gestureElapsed / plan.gesturePhaseMs) % gestureSlots.emittedByPhase.length;
        const motion = plan.gesturePhases[phase];
        const zooming = motion === 'zoom-out' || motion === 'zoom-in';
        const direction = motion === 'pan-forward' || motion === 'zoom-out' ? 1 : -1;
        const startedAt = performance.now();
        pendingInputs.push(startedAt);
        canvas.dispatchEvent(new WheelEvent('wheel', {
          clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
          deltaX: zooming ? 0 : direction * 1.5, deltaY: direction * (zooming ? 0.65 : 1), ctrlKey: zooming,
          bubbles: true, cancelable: true,
        }));
        if (diagnostics) diagnostics.wheelHandler.push(performance.now() - startedAt);
        gestureSlots.emittedByPhase[phase]++;
        observed.gestures++;
      }
    }, 10);
  }

  function readStartup() {
    const [navigation] = performance.getEntriesByType('navigation');
    const entryScript = document.querySelector('script[type="module"][src]')?.src;
    const resources = {};
    for (const resource of performance.getEntriesByType('resource')) {
      if (startup.socket.snapshotReceivedAt === null || resource.startTime > startup.socket.snapshotReceivedAt) continue;
      const url = new URL(resource.name);
      if (url.origin !== window.location.origin) continue;
      const key = resource.name === entryScript ? 'entry'
        : url.pathname === '/api/auth/me' ? 'session'
          : /^\/assets\/Canvas-[\w-]+\.js$/.test(url.pathname) ? 'canvas'
            : /^\/api\/boards\/[^/]+$/.test(url.pathname) && url.searchParams.get('metadata') === '1' ? 'metadata' : null;
      if (key && !resources[key] && resource.responseEnd > 0) {
        resources[key] = { startTime: resource.startTime, responseEnd: resource.responseEnd };
      }
    }
    // Export only phase timestamps and counters. URLs stay in the document.
    return { ...startup, resources, navigation: {
      responseStart: navigation?.responseStart || null,
      responseEnd: navigation?.responseEnd || null,
      domContentLoaded: navigation?.domContentLoadedEventEnd || null,
    } };
  }

  window.__monappBrowserLoad = {
    ready: () => observed.snapshots > 0 && socket?.readyState === NativeSocket.OPEN,
    positionReady,
    start,
    drainState: () => ({
      sent: observed.sent, acknowledged: observed.acknowledged, revision: observed.revision,
      uiEdits: ui && { pending: ui.inputs.length - observed.acknowledged, stored: ui.durable.size },
    }),
    result: () => ({ ...observed, visibility: document.visibilityState, diagnostics,
      ...(startup ? { startup: readStartup() } : {}),
      gestureSlots: { ...gestureSlots, emitted: observed.gestures, skipped: gestureSlots.planned - observed.gestures,
        skippedAtEnd: gestureSlots.planned - (gestureSlots.lastEmittedSlot ?? -1) - 1 },
      ...(ui ? { uiEdits: {
        triggered: ui.inputs.length, peakPending: ui.peakPending, pending: ui.inputs.length - observed.acknowledged,
        peakStored: ui.peakStored, stored: ui.durable.size, written: ui.written, strictWrites: ui.strictWrites,
        removed: ui.removed, missingAtSend: ui.missingAtSend, retries: ui.retries,
        inputToWire: ui.inputToWire, inputToDurable: ui.inputToDurable, durableToWire: ui.durableToWire,
        wire: [...ui.wire].map(([id, edit]) => [id, edit.sentAt]), remoteDraws: ui.remoteDraws,
      } } : {}),
    }),
  };
}

async function isolatedServer(dbPath, staticDir, port) {
  const worker = new Worker(new URL('./browser-load-server.mjs', import.meta.url), { workerData: { dbPath, staticDir, port } });
  try {
    const [url] = await once(worker, 'message');
    return {
      url,
      async close() {
        const exited = once(worker, 'exit');
        worker.postMessage('close');
        const [code] = await exited;
        assert.equal(code, 0);
      },
    };
  } catch (error) {
    await worker.terminate();
    throw error;
  }
}

async function fixture(url, dbPath) {
  // Keep idle HTTP connections out of the synchronous SQLite seed.
  const setupHeaders = { Connection: 'close' };
  const owner = await account(url, 'Responsable navigateur', { headers: setupHeaders });
  const created = await request(url, '/api/boards', {
    cookie: owner.cookie, method: 'POST', headers: setupHeaders, body: { name: 'Atelier de charge navigateur' },
  });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const path = `/api/boards/${boardId}`;
  const columns = Math.ceil(Math.sqrt(objectCount));
  const rows = Math.ceil(objectCount / columns);
  const objects = Array.from({ length: objectCount }, (_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const dense = Math.abs(column - columns / 2) < 7 && Math.abs(row - rows / 2) < 7;
    const x = (column - columns / 2) * (dense ? 110 : 180);
    const y = (row - rows / 2) * (dense ? 90 : 155);
    return { id: randomUUID(), type: index % 4 ? 'sticky' : 'rect', x, y, w: 144, h: 102,
      text: `Carte ${index + 1}`, fill: ['#bde9e1', '#cbdcfa', '#f9e1a9', '#f5c8d3'][index % 4] };
  });
  const store = createStore(dbPath);
  try {
    const { draftScope } = store.snapshot(boardId, owner.id, { metadataOnly: true });
    assert.ok(draftScope, 'Le responsable doit pouvoir initialiser le tableau de recette.');
    for (const object of objects) {
      store.applyOperation(boardId, owner.id, { id: randomUUID(), kind: 'create', object }, draftScope);
    }
  } finally { store.close(); }

  const actors = [owner];
  for (let batch = 1; batch < clients; batch += 8) {
    const guests = await Promise.all(Array.from({ length: Math.min(8, clients - batch) }, (_, offset) => account(url, `Éditeur ${batch + offset + 1}`)));
    for (const guest of guests) {
      const shared = await request(url, `${path}/share`, {
        cookie: owner.cookie, method: 'POST', body: { email: guest.email, role: 'editor' },
      });
      assert.equal(shared.status, 200);
      actors.push(guest);
    }
  }
  assert.equal(new Set(actors.map(({ id }) => id)).size, clients, 'Les comptes éditeurs de recette doivent être distincts.');
  const targets = objects.sort((left, right) => Math.abs(left.x) + Math.abs(left.y) - Math.abs(right.x) - Math.abs(right.y))
    .slice(0, clients).map(({ id, x, y }) => ({ id, x, y }));
  return { owner, path, boardId, actors, targets };
}

function protocolActor(url, path, actor) {
  const observed = { snapshots: 0, socketClosures: 0, revision: null, updates: {}, revisionGaps: 0,
    sent: 0, acknowledged: 0, sentPresence: 0, receivedPresence: 0, errors: [], ownAck: [] };
  const socket = new WebSocket(`${url.replace(/^http/, 'ws')}${path}/live`, { headers: { Cookie: actor.cookie, Origin: url } });
  let plan;
  const started = performance.now();

  function receiveOperation(message) {
    if (observed.revision + 1 !== message.revision) observed.revisionGaps++;
    observed.revision = message.revision;
    if (message.op.kind === 'update') observed.updates[message.op.objectId] = message.op.patch.x;
    if (plan && message.op.id.startsWith(`bl-${plan.index}-`)) {
      observed.acknowledged++;
      observed.ownAck.push(controllerNow() - Number(message.op.id.split('-').at(-1)));
    }
  }

  const ready = new Promise((complete, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Connexion protocole ${actor.name} expirée.`)), 25_000);
    socket.on('error', (error) => {
      clearTimeout(timeout);
      if (observed.errors.length < 20) observed.errors.push(error.code ?? error.name);
      reject(error);
    });
    socket.on('message', (raw) => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'snapshot') {
        observed.snapshots++;
        observed.revision = message.revision;
        observed.initialObjects = message.objects.length;
        observed.role = message.board.role;
        observed.joinMs = performance.now() - started;
        clearTimeout(timeout);
        complete();
      } else if (message.type === 'presence' && plan && controllerNow() < plan.endAt) {
        observed.receivedPresence++;
      } else if (message.type === 'error' && observed.errors.length < 20) {
        observed.errors.push(message.code);
      } else if (message.type === 'op') {
        receiveOperation(message);
      } else if (message.type === 'ops') {
        for (const operation of message.operations) receiveOperation(operation);
      }
    });
  });
  socket.on('close', () => { observed.socketClosures++; });
  let lastPresenceSlot = -1;
  return {
    ready, observed,
    start(configuration) { plan = configuration; },
    tick(now) {
      if (now < plan.startAt || now >= plan.endAt || socket.readyState !== WebSocket.OPEN) return;
      const elapsed = now - plan.startAt;
      const due = elapsed < plan.phase ? 0 : Math.min(plan.planned, Math.floor((elapsed - plan.phase) / plan.editPeriod) + 1);
      while (observed.sent < due) {
        const sequence = observed.sent;
        const id = `bl-${plan.index}-${sequence}-${now}`;
        const x = plan.target.x + 1 + sequence % 25;
        socket.send(JSON.stringify({ type: 'op', op: { id, kind: 'update', objectId: plan.target.id, patch: { x } } }));
        observed.sent++;
      }
      const presenceNow = controllerNow();
      const presenceElapsed = presenceNow - plan.startAt;
      const presenceSlot = Math.floor((presenceElapsed - plan.presencePhase) / plan.presencePeriod);
      if (presenceNow < plan.endAt && presenceSlot > lastPresenceSlot) {
        socket.send(JSON.stringify({ type: 'presence', x: plan.target.x + presenceElapsed % 90, y: plan.target.y + plan.index, active: true }));
        lastPresenceSlot = presenceSlot;
        observed.sentPresence++;
      }
    },
    close() { socket.terminate(); },
  };
}

async function browserActor(browser, url, boardId, actor, target) {
  const opening = values.diagnostics ? { timeOrigin: performance.timeOrigin, contextStarted: performance.now() } : null;
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  if (opening) opening.contextCreated = performance.now();
  const [name, value] = actor.cookie.split('=', 2);
  await context.addCookies([{ name, value, url, httpOnly: true, sameSite: 'Strict' }]);
  await context.addInitScript(observeBrowser, { uiEdits: values['ui-edits'], includeStartup: values.diagnostics, initialPosition: target.x });
  if (opening) opening.contextConfigured = performance.now();
  const page = await context.newPage();
  if (opening) opening.pageCreated = performance.now();
  const pageErrors = [];
  page.on('pageerror', (error) => { if (pageErrors.length < 20) pageErrors.push(error.message); });
  const started = performance.now();
  if (opening) opening.started = started;
  const objectLink = values['ui-edits'] ? `#object=${encodeURIComponent(target.id)}` : '';
  await page.goto(`${url}/?board=${encodeURIComponent(boardId)}${objectLink}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  if (opening) opening.domContentLoaded = performance.now();
  await page.getByTestId('board-canvas').waitFor({ state: 'visible', timeout: 30_000 });
  if (opening) opening.canvasVisible = performance.now();
  await page.waitForFunction(() => window.__monappBrowserLoad?.ready(), { polling: 100, timeout: 30_000 });
  const ready = performance.now();
  const joinMs = ready - started;
  if (opening) opening.ready = ready;
  if (values['ui-edits']) {
    await page.waitForFunction((x) => window.__monappBrowserLoad?.positionReady(x), target.x, { timeout: 30_000 });
    if (opening) opening.positionReady = performance.now();
    await page.getByRole('button', { name: 'Ajuster au contenu (0)', exact: true }).click();
  }
  return {
    page,
    calibrateClock: () => calibrateProbeClock(() => page.evaluate(() => performance.timeOrigin + performance.now())),
    start: (plan) => page.evaluate((configuration) => window.__monappBrowserLoad.start(configuration), plan),
    drainState: () => page.evaluate(() => window.__monappBrowserLoad.drainState()),
    async result() {
      const { startup, ...observed } = await page.evaluate(() => window.__monappBrowserLoad.result());
      return { ...observed, pageErrors, joinMs,
        ...(opening ? { startup: { browser: startup, controller: opening } } : {}) };
    },
    async visibleRevision(expectedX) {
      if (values['ui-edits']) {
        const position = page.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
        assert.equal(Number(await position.inputValue({ timeout: 5000 })), expectedX, 'Position affichée différente de l’état persisté.');
      }
      await page.locator('.panel-tabs').getByRole('button', { name: /^Historique(?: local)?$/ }).click({ timeout: 5000 });
      const label = await page.locator('.revision-label').filter({ hasText: /Révision\s+\d+/ }).textContent({ timeout: 5000 });
      return Number(label?.match(/Révision\s+(\d+)/)?.[1]);
    },
  };
}

function editorPlan(startAt, index, target, remoteUiTargetId, clockOffsetMs) {
  return {
    index, target, startAt, endAt: startAt + seconds * 1000, editPeriod, presencePeriod, gesturePeriod, gesturePhaseMs, gesturePhases,
    phase: Math.floor(index * editPeriod / clients), presencePhase: Math.floor(index * presencePeriod / clients),
    planned: plannedPerClient, browserCount, diagnostics: values.diagnostics,
    ...(stationaryCamera ? { stationaryCamera } : {}),
    ...(remoteUiTargetId ? { remoteUiTargetId } : {}),
    ...(clockOffsetMs === undefined ? {} : { clockOffsetMs }),
  };
}

function sum(actors, key) {
  return actors.reduce((total, actor) => total + actor[key], 0);
}

function summarizeDiagnostics(views) {
  const diagnostics = views.map((peer) => peer.diagnostics);
  const keys = ['rafCallback', 'sceneCallback', 'wheelHandler', 'remoteToReceipt', 'receiptToDraw', 'longAnimationFrame'];
  const fractions = diagnostics.flatMap(({ clearAreaFractions }) => clearAreaFractions);
  const unsupported = sum(diagnostics, 'unsupportedClears');
  const full = fractions.filter((fraction) => fraction === 1).length;
  const empty = fractions.filter((fraction) => fraction === 0).length;
  const { samples, mean, p95 } = quantityStats(fractions);
  return {
    ...Object.fromEntries(keys.map((key) => [key, stats(diagnostics.flatMap((peer) => peer[key]))])),
    mainCanvasClears: { calls: samples + unsupported, samples, full, partial: samples - full - empty, empty, unsupported,
      meanFraction: mean, p95Fraction: p95 },
    mainCanvasDrawImagesPerScene: quantityStats(diagnostics.flatMap(({ drawImagesPerScene }) => drawImagesPerScene)),
  };
}

function summarizeStartup(views) {
  return Object.fromEntries(['browser', 'controller', 'correlation'].map((clock) => [clock,
    Object.fromEntries(Object.keys(views[0].startup[clock]).map((phase) => [phase,
      stats(views.map(({ startup }) => startup[clock][phase]).filter(Number.isFinite))])),
  ]));
}

function correlateUiRenders(views) {
  const sentAtById = new Map(views.flatMap(({ uiEdits }) => uiEdits.wire));
  for (const { uiEdits, remoteToDraw, diagnostics, errors } of views) {
    for (const { id, receivedAt, renderedAt } of uiEdits.remoteDraws) {
      const sentAt = sentAtById.get(id);
      if (sentAt === undefined) {
        if (errors.length < 20) errors.push('ui_unmatched_remote_operation');
        continue;
      }
      remoteToDraw.push(renderedAt - sentAt);
      if (diagnostics) {
        diagnostics.remoteToReceipt.push(receivedAt - sentAt);
        diagnostics.receiptToDraw.push(renderedAt - receivedAt);
      }
    }
  }
}

function summarizeUiEdits(views) {
  const ui = views.map(({ uiEdits }) => uiEdits);
  return {
    ...Object.fromEntries(['triggered', 'written', 'strictWrites', 'removed', 'missingAtSend', 'retries', 'pending', 'stored']
      .map((key) => [key, sum(ui, key)])),
    peakPending: Math.max(...ui.map(({ peakPending }) => peakPending)),
    peakStored: Math.max(...ui.map(({ peakStored }) => peakStored)),
    ...Object.fromEntries(['inputToDurable', 'durableToWire', 'inputToWire']
      .map((key) => [key, stats(ui.flatMap((editor) => editor[key]))])),
  };
}

function browserTopology(instances) {
  const distribution = instances.map(({ processes, ...renderer }, index) => ({
    instance: index + 1,
    clients: Array.from({ length: browserCount }, (_, client) => client + 1)
      .filter((client) => instanceForClient(client - 1) === index),
    ...(remote ? { probe: remote.probes[index].name } : {}),
    renderer,
    browserPids: processes.filter(({ type }) => type.toLowerCase() === 'browser').map(({ id }) => id),
    gpuPids: processes.filter(({ type }) => type.toLowerCase() === 'gpu').map(({ id }) => id),
    rendererPids: processes.filter(({ type }) => type.toLowerCase() === 'renderer').map(({ id }) => id),
  }));
  if (remote) return {
    instances: distribution,
    mode: 'remote-browser-probes',
    hostCount: null,
    physicalPlacementVerified: false,
    physicalPlacementManifest,
    description: 'La recette de déploiement doit confirmer le placement physique à partir du manifeste. Les identifiants de processus Chromium identifient les instances sur chaque sonde.',
  };
  const browserPids = distribution.flatMap((instance) => instance.browserPids);
  const gpuPids = distribution.flatMap((instance) => instance.gpuPids);
  return {
    instances: distribution,
    mode: instances.length === 1 ? 'shared-browser-process' : 'separate-browser-processes',
    hostCount: 1,
    distinctBrowserPidsVerified: browserPids.length === instances.length && new Set(browserPids).size === instances.length,
    distinctGpuPidsVerified: distribution.every((instance) => instance.gpuPids.length > 0)
      && new Set(gpuPids).size === gpuPids.length,
    description: 'Les instances et leurs processus enfants Chromium sont sur le même hôte. Les ressources système et graphiques physiques sont partagées.',
  };
}

async function run() {
  const staticDir = resolve(values.dist);
  const build = await browserBuildFingerprint(staticDir);
  const benchmarkScriptSha256 = values.diagnostics
    ? createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex') : null;
  const database = await temporaryDatabase();
  const protocol = [];
  const browserInstances = [];
  let service, clock, tracing;
  try {
    service = await isolatedServer(database.path, staticDir, remote?.fixturePort);
    console.log(`Préparation de ${clients} éditeurs synthétiques et ${objectCount} objets.`);
    const { owner, path, boardId, actors, targets } = await fixture(service.url, database.path);
    for (let index = 0; index < browserProcessCount; index++) {
      if (!remote) {
        browserInstances.push(await chromium.launch(chromiumLaunch));
        continue;
      }
      const probe = remote.probes[index];
      try { browserInstances.push(await chromium.connect(probe.endpoint, { timeout: 10_000 })); } catch {
        throw new Error(`Connexion à la sonde ${probe.name} impossible. Vérifiez la liaison en boucle locale et la version de Playwright.`);
      }
    }
    const chromiumVersion = browserInstances[0].version();

    for (const actor of actors.slice(browserCount)) protocol.push(protocolActor(service.url, path, actor));
    const connections = await Promise.allSettled([
      ...actors.slice(0, browserCount).map((actor, index) => browserActor(browserInstances[instanceForClient(index)], service.url, boardId, actor, targets[index])),
      ...protocol.map(({ ready }) => ready),
    ]);
    const connectionFailure = connections.find((result) => result.status === 'rejected');
    if (connectionFailure) throw connectionFailure.reason;
    const rendered = connections.slice(0, browserCount).map(({ value }) => value);
    console.log(`${browserCount} pages sur ${browserInstances.length} instances Chromium et ${protocol.length} sessions WebSocket prêtes, charge de ${seconds} s.`);
    if (values.trace) tracing = await openChromiumDiagnostics(browserInstances[0]);
    const instanceDetails = await Promise.all(browserInstances.map((browser, index) => index === 0 && tracing
      ? tracing.renderer : readChromiumRenderer(browser)));
    const topology = browserTopology(instanceDetails);
    if (remote) topology.instances.forEach((instance, index) => { instance.chromium = browserInstances[index].version(); });

    const clocksBefore = remote ? await Promise.all(rendered.map((peer) => peer.calibrateClock())) : [];
    const longestClockRtt = Math.max(0, ...clocksBefore.map(({ roundTripMs }) => roundTripMs));
    const armTime = Math.max(2000, Math.ceil(longestClockRtt * 8 + 500));
    const armingMarginMs = Math.ceil(longestClockRtt / 2 + 1);
    const startAt = controllerNow() + armTime;
    const endAt = startAt + seconds * 1000;
    await Promise.all(rendered.map((peer, index) => {
      const remoteUiTargetId = values['ui-edits'] && browserCount > 1
        ? targets[(index + browserCount - 1) % browserCount].id : undefined;
      return peer.start(editorPlan(startAt, index, targets[index], remoteUiTargetId, clocksBefore[index]?.offsetMs));
    }));
    const armingLeadMs = startAt - controllerNow();
    if (remote && armingLeadMs <= armingMarginMs) {
      throw new Error('Les sondes n’ont pas toutes confirmé leur préparation avant le premier départ possible.');
    }
    protocol.forEach((peer, index) => peer.start(editorPlan(startAt, index + browserCount, targets[index + browserCount])));
    if (protocol.length) {
      clock = setInterval(() => {
        const now = controllerNow();
        for (const peer of protocol) peer.tick(now);
      }, 10);
    }
    const traceStartAt = remote ? Date.now() + startAt - controllerNow() : startAt;
    const captures = tracing?.captureWindows(traceStartAt, seconds).then(
      (result) => ({ result }), (error) => ({ error: error.message }),
    );
    while (controllerNow() < endAt) await wait(endAt - controllerNow());
    clearInterval(clock);
    clock = null;

    const drainBudgetMs = 5000;
    // Collecting the full traces can exhaust the deadline while updates arrive in the pages.
    const nodeViews = protocol.map(({ observed }) => observed);
    async function readDrainedRevision() {
      const browserStates = await Promise.all(rendered.map((peer) => peer.drainState()));
      const peers = [...browserStates, ...nodeViews];
      const expected = objectCount + sum(peers, 'acknowledged');
      const drained = peers.every((peer) => peer.sent === peer.acknowledged && peer.revision === expected
        && (!peer.uiEdits || (peer.uiEdits.pending === 0 && peer.uiEdits.stored === 0)));
      return drained ? expected : null;
    }
    const { revision: revisionBeforeDeadline, elapsedMs: drainElapsedMs } = await awaitDrainedRevision({
      endAt, budgetMs: drainBudgetMs, now: remote ? monotonicEpoch : controllerNow, readRevision: readDrainedRevision,
    });
    const browserViews = await Promise.all(rendered.map((peer) => peer.result()));
    const clocksAfter = remote ? await Promise.all(rendered.map((peer) => peer.calibrateClock())) : [];
    const clocks = clocksBefore.map((before, index) => probeClockRun(before, clocksAfter[index]));
    if (values.diagnostics) browserViews.forEach((peer, index) => {
      peer.startup = browserStartupPhases(peer.startup.browser, peer.startup.controller, clocks[index]);
    });
    const largestClockUncertainty = Math.max(0, ...clocks.map(({ uncertaintyMs }) => uncertaintyMs));
    const final = await request(service.url, path, { cookie: owner.cookie });
    assert.equal(final.status, 200);
    const convergedInTime = revisionBeforeDeadline === final.data.revision;
    if (values['ui-edits']) correlateUiRenders(browserViews);
    const snapshots = [...browserViews, ...nodeViews];
    const observedRevisions = snapshots.map(({ revision }) => revision);
    const persisted = new Map(final.data.objects.map(({ id, x }) => [id, x]));
    const browserUiRevisions = await Promise.allSettled(rendered.map((peer, index) => peer.visibleRevision(persisted.get(targets[index].id))));
    const rendererAfterLoad = remote || chromiumGpu ? await Promise.all(browserInstances.map(readChromiumRenderer)) : null;
    const sent = sum(snapshots, 'sent');
    const acknowledged = sum(snapshots, 'acknowledged');
    const planned = clients * plannedPerClient;
    const sentPresence = sum(snapshots, 'sentPresence');
    const converged = snapshots.every((peer) => peer.revision === final.data.revision && peer.revisionGaps === 0
      && targets.every(({ id }) => Object.hasOwn(peer.updates, id) && peer.updates[id] === persisted.get(id)));
    const uiConverged = browserUiRevisions.every((entry) => entry.status === 'fulfilled' && entry.value === final.data.revision);
    const browserMeasurement = ['rafIntervals', 'canvasIntervals', 'inputToDraw', 'remoteToDraw'];
    const aggregates = Object.fromEntries(browserMeasurement.map((key) => [key, stats(browserViews.flatMap((peer) => peer[key]))]));
    let trace;
    if (tracing) {
      const recorded = await captures;
      trace = { categories: tracing.categories, browserInstance: 1, timingMayBePerturbed: true };
      try {
        if (recorded.error) throw new Error(recorded.error);
        trace.windows = await tracing.save(recorded.result, values.trace);
      } catch (error) {
        trace.error = error.message;
      }
    }
    const finalBuild = await browserBuildFingerprint(staticDir);
    const buildUnchanged = finalBuild.sha256 === build.sha256;

    const report = {
      date: new Date().toISOString(), platform: process.platform, node: process.version, chromium: chromiumVersion,
      cpu: cpus()[0]?.model, availableLogicalCpus: availableParallelism(), memoryGiB: Math.round(totalmem() / 1024 ** 3),
      renderer: topology.instances[0].renderer,
      browserTopology: topology,
      ...(rendererAfterLoad ? { rendererAfterLoad } : {}),
      ...(remote ? { clockCalibration: {
        method: 'Neuf allers-retours par page, avant et après la charge. Le plus court estime le décalage au milieu de l’aller-retour. Le seuil de latence inclut l’incertitude estimée aux deux extrémités et la variation mesurée.',
        largestUncertaintyMs: largestClockUncertainty, armingLeadMs, armingMarginMs,
      } } : {}),
      build: { ...build, directory: staticDir, unchanged: buildUnchanged },
      ...(trace ? { trace } : {}),
      scenario: { clients, browserCount, browserProcessCount: browserInstances.length, nodeWebSocketClients: protocol.length, objectCount, seconds, viewport,
        chromiumLaunch: remote ? 'remote-probes' : chromiumGpu ? 'full-headless-enable-gpu' : 'headless-shell',
        editsPerSecondPerClient: 1000 / editPeriod, presencePerSecondPerClient: 1000 / presencePeriod,
        gestures: stationaryCamera ? { schedule: 'none', periodMs: null, phaseMs: null, phases: [] }
          : { schedule: 'monotonic-deadline-no-catchup', periodMs: gesturePeriod, phaseMs: gesturePhaseMs,
            phases: gesturePhases, ...(gestureMode ? { mode: gestureMode } : {}) },
        network: remote ? 'Tableau et points d’accès aux sondes en boucle locale. L’opérateur configure le transport. Aucune latence artificielle injectée.' : 'Boucle locale, sans latence WAN injectée.',
        rendering: stationaryCamera
          ? 'Diagnostic Canvas2D dans la vue initiale, avec éditions et présence. Les horodatages rAF et les redessins du canevas ne mesurent pas la présentation sur écran.'
          : remote
            ? 'Chromium sur les sondes déclarées. Les horodatages rAF couvrent les opportunités de rendu et les redessins Canvas2D. Les gestes sont injectés dans le DOM, sans mesure de présentation sur écran.'
            : 'Chromium headless sur un hôte partagé. Horodatages rAF des opportunités de rendu et des frames qui redessinent Canvas2D. Les gestes de panoramique et de zoom sont injectés dans le DOM, sans mesure de présentation sur écran.',
        latency: values['ui-edits']
          ? 'Envoi WebSocket et premier début de rendu suivant côté destinataire. Les pages Chromium modifient le champ de position par focus, changement de valeur et perte de focus injectés dans le DOM. Le trajet utilisateur physique et la visibilité individuelle de l’objet restent hors mesure.'
          : 'Modification synthétique sur la connexion WebSocket de l’application et premier début de rendu suivant côté destinataire. La visibilité individuelle de chaque objet et le trajet utilisateur physique ne sont pas mesurés.',
        ...(values['ui-edits'] ? { uiEdits: true } : {}),
        diagnostics: values.diagnostics,
        ...(values.diagnostics ? { benchmarkScriptSha256 } : {}),
        ...(stationaryCamera ? { camera: 'stationary', qualification: 'diagnostic-only',
          thresholdsNotApplicable: ['canvasIntervals', 'inputToDraw'] } : {}),
        ...(gestureMode ? { qualification: 'diagnostic-only' } : {}),
      },
      activity: { planned, sent, acknowledged, ratio: acknowledged / planned, sentRatio: acknowledged / Math.max(1, sent),
        activeEditors: snapshots.filter((peer) => peer.acknowledged > 0).length,
        activeBrowserEditors: browserViews.filter((peer) => peer.acknowledged > 0 && (stationaryCamera || peer.gestures > 0)).length,
        minimumAcceptedPerClient: Math.min(...snapshots.map((peer) => peer.acknowledged)),
        sentPresence, receivedPresence: sum(snapshots, 'receivedPresence'),
        presence: { periodMs: presencePeriod, schedule: 'actor-phased-deadlines',
          ...slotCounts(clients * presencePlannedPerClient, sentPresence),
          byTransport: {
            browser: slotCounts(browserViews.length * presencePlannedPerClient, sum(browserViews, 'sentPresence')),
            websocket: slotCounts(nodeViews.length * presencePlannedPerClient, sum(nodeViews, 'sentPresence')),
          },
        },
        gestureSlots: slotCounts(browserViews.reduce((total, peer) => total + peer.gestureSlots.planned, 0), sum(browserViews, 'gestures')),
        ownAcks: stats(snapshots.flatMap((peer) => peer.ownAck)),
      },
      integrity: { finalRevision: final.data.revision, finalObjectCount: final.data.objects.length, converged, uiConverged,
        drain: { elapsedMs: drainElapsedMs, budgetMs: drainBudgetMs, revision: revisionBeforeDeadline, convergedInTime },
        expectedRevision: objectCount + acknowledged, revisionGaps: sum(snapshots, 'revisionGaps'),
        socketClosures: sum(snapshots, 'socketClosures'), errors: snapshots.flatMap((peer) => peer.errors),
        playwrightPageErrors: browserViews.flatMap((peer) => peer.pageErrors),
      },
      measurements: { ...aggregates, browserJoinToCanvas: stats(browserViews.map((peer) => peer.joinMs)),
        protocolJoinToSnapshot: stats(nodeViews.map((peer) => peer.joinMs)),
        ...(values['ui-edits'] ? { uiEdits: summarizeUiEdits(browserViews) } : {}),
        ...(values.diagnostics ? { diagnostics: summarizeDiagnostics(browserViews), startup: summarizeStartup(browserViews) } : {}),
      },
      browsers: browserViews.map((peer, index) => ({ client: index + 1, browserInstance: instanceForClient(index) + 1, visibility: peer.visibility,
        acknowledged: peer.acknowledged, sent: peer.sent, sentPresence: peer.sentPresence, gestures: peer.gestures, gestureSlots: peer.gestureSlots,
        role: peer.role, joinMs: Math.round(peer.joinMs), revision: peer.revision,
        uiRevision: browserUiRevisions[index].status === 'fulfilled' ? browserUiRevisions[index].value : null,
        ...(browserUiRevisions[index].status === 'rejected' ? {
          uiRevisionError: browserUiRevisions[index].reason.message.split('\n')[0],
        } : {}),
        ...Object.fromEntries(browserMeasurement.map((key) => [key, stats(peer[key])])),
        ...(remote ? { clock: { ...clocks[index], remoteToDrawUncertaintyMs: clocks[index].uncertaintyMs + largestClockUncertainty } } : {}),
        ...(peer.uiEdits ? { uiEdits: summarizeUiEdits([peer]) } : {}),
        ...(values.diagnostics ? { startup: peer.startup,
          diagnostics: { ...summarizeDiagnostics([peer]), phases: peer.diagnostics.phases, view: peer.diagnostics.view } } : {}),
      })),
      individualEditors: snapshots.map((peer, index) => ({ client: index + 1, transport: index < browserCount ? 'browser' : 'websocket',
        sent: peer.sent, acknowledged: peer.acknowledged, sentPresence: peer.sentPresence, revision: observedRevisions[index],
        presence: slotCounts(presencePlannedPerClient, peer.sentPresence),
      })),
    };
    report.thresholds = {
      acceptedRatio: report.activity.ratio >= 0.999,
      ...(stationaryCamera ? {
        stationaryCamera: report.activity.gestureSlots.planned === 0 && report.activity.gestureSlots.emitted === 0
          && browserViews.every(({ diagnostics: { view } }) => view.samples > 0
            && view.zoomMin === view.zoomMax && view.xMin === view.xMax && view.yMin === view.yMax),
      } : {
        canvasIntervals: report.browsers.every(({ canvasIntervals }) => canvasIntervals.samples > 0
          && canvasIntervals.p95Ms <= 20 && canvasIntervals.p99Ms <= 34),
        inputToDraw: report.browsers.every(({ inputToDraw }) => inputToDraw.samples > 0 && inputToDraw.p95Ms <= 50),
      }),
      remoteToDraw: report.browsers.every(({ remoteToDraw, clock }) => remoteToDraw.samples > 0
        && remoteToDraw.p95Ms + (clock?.remoteToDrawUncertaintyMs ?? 0) <= 250),
      browserJoin: report.measurements.browserJoinToCanvas.p95Ms <= 3000,
      ...(values['ui-edits'] ? { uiOutboxIntegrity: browserViews.every(({ uiEdits: ui, sent, acknowledged }) =>
        ui.triggered === sent && sent === acknowledged && ui.written === sent && ui.strictWrites === sent
        && ui.removed === sent && ui.stored === 0 && ui.missingAtSend === 0
      ) } : {}),
    };
    const output = resolve(values.output);
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ output, activity: report.activity, integrity: report.integrity,
      measurements: report.measurements, thresholds: report.thresholds }, null, 2));

    assert.equal(report.activity.activeEditors, clients, 'Tous les éditeurs doivent avoir effectué une modification.');
    assert.equal(report.activity.activeBrowserEditors, browserCount, stationaryCamera
      ? 'Toutes les pages doivent avoir effectué une modification.' : 'Toutes les pages doivent éditer et manipuler le canevas.');
    assert.equal(final.data.objects.length, objectCount);
    assert.equal(final.data.revision, objectCount + acknowledged);
    assert.ok(convergedInTime && converged && uiConverged, 'Les clients doivent converger dans le délai et leur interface doit correspondre à l’état persisté.');
    assert.equal(report.integrity.errors.length, 0);
    assert.equal(report.integrity.playwrightPageErrors.length, 0);
    assert.ok(buildUnchanged, 'Le build a changé pendant la mesure.');
    assert.ok(!trace?.error, trace?.error);
    assert.ok(Object.values(report.thresholds).every(Boolean), 'Au moins un seuil de la recette navigateur est dépassé.');
  } finally {
    if (clock) clearInterval(clock);
    for (const peer of protocol) peer.close();
    if (tracing) await tracing.close().catch(() => {});
    await Promise.allSettled(browserInstances.map((browser) => browser.close()));
    if (service) await service.close();
    await database.close();
  }
}

if (values['plan-only']) {
  console.log(JSON.stringify({ clients, browserCount, browserProcessCount, nodeWebSocketClients: clients - browserCount,
    probes: remote?.probes.map(({ name, pages }) => ({ name, pages })) ?? [],
    hostCount: remote ? null : 1, physicalPlacementVerified: false, physicalPlacementManifest }));
} else {
  await run();
}
