import { once } from 'node:events';
import { createServer } from 'node:net';
import { chromium, expect, test } from '@playwright/test';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { armTool, createBoardByApi, grantByApi, openBoardSearch, registerByApi, showObjectProperties } from './support.mjs';

const noCapture = 'camera=(), microphone=(), display-capture=()';
const sameOriginCapture = 'camera=(self), microphone=(self), display-capture=(self)';
const callSelector = { name: 'Appel du tableau', exact: true };

function startCallServer(dbPath, relay = {}) {
  const settings = { MONAPP_BOARD_CALLS: '1', ...relay };
  const previous = Object.keys(settings).map(key => [key, process.env[key]]);
  Object.assign(process.env, settings);
  try { return startServer(dbPath, { secureCookies: false }); }
  finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function probeMedia({ relayOnly = false, selectableDevices = false } = {}) {
  const connections = [];
  const captures = { audio: [], video: [], display: [] };
  const requests = { audio: 0, video: 0, display: 0 };
  const selections = { audio: [], video: [] };
  const NativeConnection = window.RTCPeerConnection;
  if (typeof NativeConnection !== 'function' || typeof MediaStream !== 'function') return;
  window.RTCPeerConnection = new Proxy(NativeConnection, {
    construct(Target, args) {
      const config = relayOnly ? { ...args[0], iceTransportPolicy: 'relay' } : args[0];
      const connection = Reflect.construct(Target, [config]);
      connections.push(connection);
      return connection;
    },
  });

  const devices = navigator.mediaDevices;
  const nativeGetUserMedia = devices.getUserMedia.bind(devices);
  if (selectableDevices) devices.enumerateDevices = async () => [
    { kind: 'audioinput', deviceId: 'recipe-mic-a', label: 'Microphone A' },
    { kind: 'audioinput', deviceId: 'recipe-mic-b', label: 'Microphone B' },
    { kind: 'videoinput', deviceId: 'recipe-cam-a', label: 'Caméra A' },
    { kind: 'videoinput', deviceId: 'recipe-cam-b', label: 'Caméra B' },
  ];
  devices.getUserMedia = async constraints => {
    if (constraints.audio) requests.audio++;
    if (constraints.video) requests.video++;
    const nativeConstraints = { ...constraints };
    if (selectableDevices) for (const kind of ['audio', 'video']) {
      if (typeof nativeConstraints[kind] !== 'object') continue;
      const { deviceId, ...other } = nativeConstraints[kind];
      selections[kind].push(deviceId?.exact ?? null);
      // The aliases model a multi-device inventory. All capture and media
      // transport still use Chromium's own streams and peer connections.
      nativeConstraints[kind] = other;
    }
    const stream = await nativeGetUserMedia(nativeConstraints);
    for (const track of stream.getTracks()) captures[track.kind].push(track);
    return stream;
  };

  // Only the OS source picker is substituted. The browser still encodes and sends a real track.
  devices.getDisplayMedia = async options => {
    requests.display++;
    if (!navigator.userActivation.isActive || options.audio !== false) throw new DOMException('Invalid synthetic capture request', 'NotAllowedError');
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const context = canvas.getContext('2d');
    const stream = canvas.captureStream(12);
    const track = stream.getVideoTracks()[0];
    captures.display.push(track);
    let frame = 0;
    function paint() {
      context.fillStyle = '#0cd120';
      context.fillRect(0, 0, 320, 180);
      context.fillStyle = '#1729dc';
      context.fillRect(frame++ % 100, 15, 30, 25);
    }
    paint();
    const timer = setInterval(() => {
      if (track.readyState === 'ended') clearInterval(timer);
      else paint();
    }, 85);
    return stream;
  };

  window.callProbe = {
    requests: () => ({ ...requests }),
    selections: kind => [...selections[kind]],
    states: kind => captures[kind].map(track => track.readyState),
    connections: () => connections.map(connection => connection.connectionState),
    iceServers: () => connections.map(connection => connection.getConfiguration().iceServers),
    async selectedIcePair() {
      for (const connection of connections) {
        const stats = await connection.getStats();
        for (const transport of stats.values()) {
          if (transport.type !== 'transport' || !transport.selectedCandidatePairId) continue;
          const pair = stats.get(transport.selectedCandidatePairId);
          const local = pair && stats.get(pair.localCandidateId);
          const remote = pair && stats.get(pair.remoteCandidateId);
          if (local && remote) return { local: local.candidateType, remote: remote.candidateType };
        }
      }
      return null;
    },
    endDisplay() {
      const track = captures.display.at(-1);
      track.stop();
      track.dispatchEvent(new Event('ended'));
    },
    async received() {
      let audioBytes = 0;
      let videoFrames = 0;
      for (const connection of connections) {
        if (connection.connectionState !== 'connected') continue;
        for (const stat of (await connection.getStats()).values()) {
          if (stat.type !== 'inbound-rtp') continue;
          if (stat.kind === 'audio') audioBytes += stat.bytesReceived ?? 0;
          if (stat.kind === 'video') videoFrames += stat.framesDecoded ?? 0;
        }
      }
      return { audioBytes, videoFrames };
    },
  };
}

function observeCallMessages(page) {
  const messages = [];
  page.on('websocket', socket => {
    if (!new URL(socket.url()).pathname.endsWith('/live')) return;
    socket.on('framereceived', ({ payload }) => {
      const data = JSON.parse(payload.toString());
      if (data.type === 'call-status') messages.push({ type: data.type, active: data.active, available: data.available });
      else if (data.type.startsWith('call-')) messages.push({ type: data.type });
    });
  });
  return messages;
}

async function openCallPanel(page) {
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByRole('button', callSelector).click();
  const panel = page.getByRole('region', callSelector);
  await expect(panel.getByRole('heading', callSelector)).toBeVisible();
  return panel;
}

async function renderedSyntheticScreen(video) {
  return video.evaluate(element => {
    if (!element.videoWidth || element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return false;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    context.drawImage(element, Math.floor(element.videoWidth / 2), Math.floor(element.videoHeight / 2), 1, 1, 0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return red < 65 && green > 145 && blue < 90;
  });
}

test('ordinary boards leave calls and all capture permissions disabled', async ({ page }) => {
  await registerByApi(page, 'Compte sans appel');
  const boardId = await createBoardByApi(page, 'Tableau sans appel');
  const response = await page.goto(`/?board=${boardId}`);
  expect(await response.headerValue('permissions-policy')).toBe(noCapture);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.getByRole('button', callSelector)).toHaveCount(0);
});

test('the call lobby distinguishes a relay outage from an active private round', async ({ browser }) => {
  const database = await temporaryDatabase();
  let fixture;
  let context;
  try {
    fixture = await startCallServer(database.path);
    context = await browser.newContext({ baseURL: fixture.url, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await registerByApi(page, 'Propriétaire du tableau');
    const boardId = await createBoardByApi(page, 'Appels et tour privé');
    const boardPath = `/api/boards/${boardId}`;
    let live;
    await page.routeWebSocket(url => url.pathname === `${boardPath}/live`, route => {
      route.connectToServer();
      live = route;
    });

    await page.goto(`/?board=${boardId}`);
    const panel = await openCallPanel(page);
    const supportsCalls = await page.evaluate(() => isSecureContext && typeof RTCPeerConnection === 'function'
      && typeof MediaStream === 'function');
    if (!supportsCalls) {
      await expect(panel.getByText('L’appel nécessite un navigateur compatible et une connexion sécurisée.')).toBeVisible();
      await expect(panel.getByRole('button', { name: 'Ouvrir un appel', exact: true })).toHaveCount(0);
      return;
    }
    await expect(panel.getByRole('button', { name: 'Ouvrir un appel', exact: true })).toBeVisible();
    live.send(JSON.stringify({ type: 'call-status', active: false, available: false }));
    await expect(panel.getByRole('status')).toHaveText('L’appel est temporairement indisponible.');
    await expect(panel.getByText('L’appel est indisponible pendant un atelier privé.', { exact: true })).toHaveCount(0);

    const round = await page.request.post(`${boardPath}/private-workshop`, {
      data: { action: 'start', anonymous: true, allowOthersToClose: false },
    });
    expect(round.status()).toBe(200);
    await expect(panel.getByRole('status')).toHaveText('L’appel est indisponible pendant un atelier privé.');
    await expect(panel.getByText('L’appel est temporairement indisponible.', { exact: true })).toHaveCount(0);
  } finally {
    try { await context?.close(); }
    finally {
      try { await fixture?.close(); }
      finally { await database.close(); }
    }
  }
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 740, height: 320 }, { width: 740, height: 421 }]) {
  test(`the call lobby leaves Plan selection and note editing usable at ${viewport.width}×${viewport.height}`, async ({ browser }) => {
    const database = await temporaryDatabase();
    let fixture;
    let context;
    try {
      fixture = await startCallServer(database.path);
      context = await browser.newContext({ baseURL: fixture.url, viewport, reducedMotion: 'reduce' });
      const page = await context.newPage();
      await registerByApi(page, 'Éditeur du tableau');
      const boardId = await createBoardByApi(page, 'Plan et appel');
      await page.goto(`/?board=${boardId}`);
      await expect(page.locator('#connection-status')).toContainText('En direct');

      const canvas = page.getByTestId('board-canvas');
      await armTool(page, 'n');
      await canvas.click({ position: { x: 120, y: 120 } });
      const canvasEditor = page.getByTestId('canvas-text-editor');
      const initialText = 'Point de coordination';
      await canvasEditor.fill(initialText);
      await canvasEditor.press('Control+Enter');

      await canvas.press('Control+f');
      const plan = page.getByRole('complementary', { name: 'Rechercher', exact: true });
      const row = plan.getByRole('button', { name: `${initialText} Note`, exact: true });
      await expect(row).toBeVisible();
      const call = await openCallPanel(page);
      const closeCall = call.getByRole('button', { name: 'Fermer l’appel', exact: true });
      await expect(closeCall).toBeVisible();
      if (viewport.width >= 840) {
        await page.getByRole('button', { name: 'Animer', exact: true }).click({ trial: true });
        await page.getByRole('button', { name: /^Niveau de zoom/u }).click({ trial: true });
      }
      const [planBounds, callBounds] = await Promise.all([plan.boundingBox(), call.boundingBox()]);

      await row.click();
      const properties = await showObjectProperties(page);
      const noteText = properties.getByRole('textbox', { name: 'Texte', exact: true });
      await expect(noteText).toHaveValue(initialText);
      await noteText.click();
      const editedText = 'Point de coordination actualisé';
      await noteText.fill(editedText);
      await noteText.press('Tab');
      await openBoardSearch(page);
      await expect(plan.getByRole('button', { name: `${editedText} Note`, exact: true })).toBeVisible();
      await expect(closeCall).toBeVisible();
      await expect.poll(async () => {
        const response = await page.request.get(`/api/boards/${boardId}`);
        expect(response.ok()).toBe(true);
        return (await response.json()).objects.map(object => object.text);
      }).toContain(editedText);

      expect(planBounds).not.toBeNull();
      expect(callBounds).not.toBeNull();
      const horizontalOverlap = Math.min(planBounds.x + planBounds.width, callBounds.x + callBounds.width) - Math.max(planBounds.x, callBounds.x);
      const verticalOverlap = Math.min(planBounds.y + planBounds.height, callBounds.y + callBounds.height) - Math.max(planBounds.y, callBounds.y);
      expect(horizontalOverlap <= 0 || verticalOverlap <= 0).toBe(true);
    } finally {
      try { await context?.close(); }
      finally {
        try { await fixture?.close(); }
        finally { await database.close(); }
      }
    }
  });
}

test.describe('real browser media with synthetic sources', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Uses Chromium fake microphone and camera devices.');

  test('consenting members exchange live media and revocation stops capture', async () => {
    const database = await temporaryDatabase();
    const contexts = [];
    let fixture;
    let browser;
    try {
      browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--auto-accept-camera-and-microphone-capture', '--mute-audio'] });
      const relayUrl = process.env.MONAPP_TEST_CALL_TURN_URL;
      const relaySecret = process.env.MONAPP_TEST_CALL_TURN_SECRET;
      if (relayUrl || relaySecret) {
        if (!/^turn:127[.]0[.]0[.]1:\d{1,5}\?transport=tcp$/u.test(relayUrl ?? '') || !relaySecret) {
          throw new Error('Le relais de recette doit utiliser un service TURN isolé en boucle locale.');
        }
      }
      fixture = await startCallServer(database.path, relayUrl ? {
        MONAPP_CALL_TURN_URLS: relayUrl, MONAPP_CALL_TURN_SECRET: relaySecret,
      } : {});
      async function pageFor(name, instrumented) {
        const context = await browser.newContext({ baseURL: fixture.url });
        contexts.push(context);
        const page = await context.newPage();
        if (instrumented) await page.addInitScript(probeMedia, { relayOnly: Boolean(relayUrl) });
        const email = await registerByApi(page, name);
        return { page, email };
      }

      const callerName = 'Camille Hôte';
      const viewerName = 'Lou Lecture';
      const [{ page: owner }, { page: viewer, email: viewerEmail }, { page: observer, email: observerEmail }] = await Promise.all([
        pageFor(callerName, true), pageFor(viewerName, true), pageFor('Alix Observation', false),
      ]);
      const observerMessages = observeCallMessages(observer);
      const boardId = await createBoardByApi(owner, 'Conversation synthétique');
      await grantByApi(owner, boardId, viewerEmail, 'viewer');
      await grantByApi(owner, boardId, observerEmail, 'viewer');
      const boardPath = `/?board=${boardId}`;
      const [response] = await Promise.all([owner.goto(boardPath), viewer.goto(boardPath), observer.goto(boardPath)]);
      expect(await response.headerValue('permissions-policy')).toBe(sameOriginCapture);
      const visitorShell = await owner.request.get('/visiteur');
      expect(visitorShell.headers()['permissions-policy']).toBe(noCapture);

      const [ownerPanel, viewerPanel, observerPanel] = await Promise.all([openCallPanel(owner), openCallPanel(viewer), openCallPanel(observer)]);
      const start = { name: 'Ouvrir un appel', exact: true };
      const join = { name: 'Rejoindre l’appel', exact: true };
      const microphone = { name: 'Micro', exact: true };
      const camera = { name: 'Caméra', exact: true };
      const share = { name: 'Partager l’écran', exact: true };
      const stop = { name: 'Arrêter le partage', exact: true };
      const leave = { name: 'Quitter l’appel', exact: true };

      await expect(viewerPanel.getByRole('button', start)).toHaveCount(0);
      await ownerPanel.getByRole('button', start).click();
      await expect(observerPanel.getByRole('button', join)).toBeVisible();
      await viewerPanel.getByRole('button', join).click();
      await expect(ownerPanel.getByRole('button', microphone)).toHaveAttribute('aria-pressed', 'false');
      await expect(viewerPanel.getByRole('button', camera)).toHaveAttribute('aria-pressed', 'false');
      for (const participant of [owner, viewer]) {
        expect(await participant.evaluate(() => window.callProbe.requests())).toEqual({ audio: 0, video: 0, display: 0 });
      }

      await ownerPanel.getByRole('button', microphone).click();
      await expect(ownerPanel.getByRole('button', microphone)).toHaveAttribute('aria-pressed', 'true');
      await ownerPanel.getByRole('button', camera).click();
      if (relayUrl) {
        for (const participant of [owner, viewer]) {
          await expect.poll(() => participant.evaluate(() => window.callProbe.selectedIcePair()), { timeout: 15_000 })
            .toEqual({ local: 'relay', remote: 'relay' });
        }
      }

      const remoteCamera = viewerPanel.locator(`video[aria-label="Vidéo de ${callerName}"]`);
      await expect(remoteCamera).toBeVisible({ timeout: 15_000 });
      await expect.poll(async () => viewer.evaluate(async () => {
        const { audioBytes, videoFrames } = await window.callProbe.received();
        return audioBytes > 0 && videoFrames > 0;
      }), { timeout: 15_000 }).toBe(true);

      await ownerPanel.getByRole('button', share).click();
      await expect(ownerPanel.getByRole('button', stop)).toHaveAttribute('aria-pressed', 'true');
      await expect(ownerPanel.getByRole('button', camera)).toHaveAttribute('aria-pressed', 'false');
      expect(await owner.evaluate(() => window.callProbe.states('video'))).toEqual(['ended']);
      const remoteScreen = viewerPanel.locator(`video[aria-label="Écran de ${callerName}"]`);
      await expect(remoteScreen).toBeVisible({ timeout: 15_000 });
      await expect.poll(() => renderedSyntheticScreen(remoteScreen), { timeout: 15_000 }).toBe(true);
      await owner.evaluate(() => window.callProbe.endDisplay());
      await expect(ownerPanel.getByRole('button', share)).toBeEnabled();
      await expect(remoteScreen).toHaveCount(0);
      await expect(viewerPanel.getByRole('button', share)).toBeEnabled();
      expect(await owner.evaluate(() => window.callProbe.states('display'))).toEqual(['ended']);

      await viewerPanel.getByRole('button', camera).click();
      await expect(ownerPanel.locator(`video[aria-label="Vidéo de ${viewerName}"]`)).toBeVisible({ timeout: 15_000 });
      const revoked = await owner.request.delete(`/api/boards/${boardId}/share?email=${encodeURIComponent(viewerEmail)}`);
      expect(revoked.status()).toBe(200);
      await expect(viewer.getByRole('alert')).toHaveText('Vous n’avez plus accès à ce tableau.');
      await expect(ownerPanel.getByText(viewerName, { exact: true })).toHaveCount(0);
      for (const participant of [owner, viewer]) {
        await expect.poll(() => participant.evaluate(() => window.callProbe.connections())).toEqual(['closed']);
      }
      expect(await viewer.evaluate(() => window.callProbe.states('video'))).toEqual(['ended']);
      await ownerPanel.getByRole('button', leave).click();
      await expect(ownerPanel.getByRole('button', start)).toBeVisible();
      expect(await owner.evaluate(() => window.callProbe.states('audio'))).toEqual(['ended']);
      await expect(observerPanel.getByRole('button', join)).toHaveCount(0);
      expect(observerMessages).toContainEqual({ type: 'call-status', active: true, available: true });
      expect(observerMessages.every(message => message.type === 'call-status')).toBe(true);
    } finally {
      try { await Promise.all(contexts.map(context => context.close())); }
      finally {
        try { await Promise.all([browser?.close(), fixture?.close()]); }
        finally { await database.close(); }
      }
    }
  });

  test('a board that changes servers cuts the call, says so, and the call starts again', async () => {
    const database = await temporaryDatabase();
    let fixture;
    let browser;
    try {
      browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--auto-accept-camera-and-microphone-capture', '--mute-audio'] });
      fixture = await startCallServer(database.path);
      async function pageFor(name) {
        const context = await browser.newContext({ baseURL: fixture.url });
        const page = await context.newPage();
        await page.addInitScript(probeMedia, {});
        const person = { page, email: await registerByApi(page, name) };
        await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => { route.connectToServer(); person.live = route; });
        return person;
      }
      const [owner, viewer] = await Promise.all(['Camille Hôte', 'Lou Lecture'].map(pageFor));
      const boardId = await createBoardByApi(owner.page, 'Appel coupé');
      await grantByApi(owner.page, boardId, viewer.email, 'viewer');
      await Promise.all([owner, viewer].map(({ page }) => page.goto(`/?board=${boardId}`)));
      const [ownerPanel, viewerPanel] = await Promise.all([openCallPanel(owner.page), openCallPanel(viewer.page)]);
      const start = { name: 'Ouvrir un appel', exact: true };
      const join = { name: 'Rejoindre l’appel', exact: true };
      const microphone = { name: 'Micro', exact: true };
      const cut = 'L’appel a été coupé par une reconnexion au tableau. Vous pouvez le reprendre.';

      await ownerPanel.getByRole('button', start).click();
      await viewerPanel.getByRole('button', join).click();
      await ownerPanel.getByRole('button', microphone).click();
      await expect(ownerPanel.getByRole('button', microphone)).toHaveAttribute('aria-pressed', 'true');
      // La salle se ferme page par page : celle de l’hôte d’abord, et l’autre apprend la fin de l’appel avant sa propre coupure.
      const { live } = viewer;
      await owner.live.close({ code: 1012, reason: 'Board moved' });
      await expect(viewerPanel.getByRole('status')).toHaveText(/^L’appel (?:est terminé|a été coupé)/u);
      await live.close({ code: 1012, reason: 'Board moved' });
      for (const panel of [ownerPanel, viewerPanel]) await expect(panel.getByRole('status')).toHaveText(cut);
      // Rien ne se capte plus, et rien ne repart sans que la personne le demande.
      await expect.poll(() => owner.page.evaluate(() => window.callProbe.states('audio'))).toEqual(['ended']);

      await expect(ownerPanel.getByRole('button', start)).toBeEnabled();
      for (const panel of [ownerPanel, viewerPanel]) await expect(panel.getByRole('status')).toHaveText(cut);
      await ownerPanel.getByRole('button', start).click();
      await viewerPanel.getByRole('button', join).click();
      await expect(ownerPanel.getByRole('button', microphone)).toHaveAttribute('aria-pressed', 'false');
      await expect(viewerPanel.getByText('Camille Hôte', { exact: true })).toBeVisible();
      await expect(ownerPanel.getByText(cut)).toHaveCount(0);
    } finally {
      try { await browser?.close(); }
      finally {
        try { await fixture?.close(); }
        finally { await database.close(); }
      }
    }
  });

  test('chooses local call devices without transmitting ids or restarting the peer connection', async () => {
    const database = await temporaryDatabase();
    const contexts = [];
    let browser;
    let fixture;
    try {
      browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream',
        '--auto-accept-camera-and-microphone-capture', '--mute-audio'] });
      fixture = await startCallServer(database.path);
      async function member(name) {
        const context = await browser.newContext({ baseURL: fixture.url });
        contexts.push(context);
        const page = await context.newPage();
        await page.addInitScript(probeMedia, { selectableDevices: true });
        return { page, email: await registerByApi(page, name) };
      }
      const [owner, reader] = await Promise.all([member('Camille Entrées'), member('Lou Entrées')]);
      const messages = [];
      owner.page.on('websocket', socket => {
        if (new URL(socket.url()).pathname.endsWith('/live')) {
          socket.on('framesent', ({ payload }) => { messages.push(String(payload)); });
        }
      });
      const board = await createBoardByApi(owner.page, 'Périphériques de recette');
      await grantByApi(owner.page, board, reader.email, 'viewer');
      await Promise.all([owner.page.goto('/?board=' + board), reader.page.goto('/?board=' + board)]);
      const [hostPanel, readerPanel] = await Promise.all([openCallPanel(owner.page), openCallPanel(reader.page)]);
      await hostPanel.getByRole('button', { name: 'Ouvrir un appel', exact: true }).click();
      await readerPanel.getByRole('button', { name: 'Rejoindre l’appel', exact: true }).click();

      const disclosure = hostPanel.locator('summary').filter({ hasText: 'Périphériques' });
      await disclosure.press('Enter');
      const micro = hostPanel.getByRole('combobox', { name: 'Microphone', exact: true });
      const camera = hostPanel.getByRole('combobox', { name: 'Caméra', exact: true });
      const toggleMicro = hostPanel.getByRole('button', { name: 'Micro', exact: true });
      const toggleCamera = hostPanel.getByRole('button', { name: 'Caméra', exact: true });
      await micro.selectOption('recipe-mic-b');
      await camera.selectOption('recipe-cam-a');
      await expect(micro).toHaveValue('recipe-mic-b');
      await expect(toggleMicro).toHaveAttribute('aria-pressed', 'false');
      expect(await owner.page.evaluate(() => window.callProbe.requests())).toEqual({ audio: 0, video: 0, display: 0 });

      await toggleMicro.click();
      await expect(toggleMicro).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => owner.page.evaluate(() => window.callProbe.selections('audio'))).toEqual(['recipe-mic-b']);
      await expect.poll(() => reader.page.evaluate(async () => (await window.callProbe.received()).audioBytes),
        { timeout: 15_000 }).toBeGreaterThan(0);
      await micro.selectOption('recipe-mic-a');
      await expect(micro).toHaveValue('recipe-mic-a');
      await expect.poll(() => owner.page.evaluate(() => window.callProbe.states('audio'))).toEqual(['ended', 'live']);
      expect(await owner.page.evaluate(() => window.callProbe.selections('audio'))).toEqual(['recipe-mic-b', 'recipe-mic-a']);
      expect(await owner.page.evaluate(() => window.callProbe.connections())).toEqual(['connected']);

      await toggleCamera.click();
      await expect(toggleCamera).toHaveAttribute('aria-pressed', 'true');
      await hostPanel.getByRole('button', { name: 'Partager l’écran', exact: true }).click();
      const stop = hostPanel.getByRole('button', { name: 'Arrêter le partage', exact: true });
      await expect(stop).toHaveAttribute('aria-pressed', 'true');
      await camera.selectOption('recipe-cam-b');
      await expect(camera).toHaveValue('recipe-cam-b');
      expect(await owner.page.evaluate(() => window.callProbe.selections('video'))).toEqual(['recipe-cam-a']);
      await stop.click();
      await expect(toggleCamera).toHaveAttribute('aria-pressed', 'false');
      await toggleCamera.click();
      await expect(toggleCamera).toHaveAttribute('aria-pressed', 'true');
      expect(await owner.page.evaluate(() => window.callProbe.selections('video'))).toEqual(['recipe-cam-a', 'recipe-cam-b']);

      await hostPanel.getByRole('button', { name: 'Quitter l’appel', exact: true }).click();
      await expect(hostPanel.getByRole('button', { name: 'Ouvrir un appel', exact: true })).toBeVisible();
      expect(await owner.page.evaluate(() => window.callProbe.states('audio'))).toEqual(['ended', 'ended']);
      expect(messages.some(message => message.includes('call-signal'))).toBe(true);
      expect(messages.some(message => message.includes('recipe-mic-') || message.includes('recipe-cam-'))).toBe(false);
    } finally {
      try { await Promise.all(contexts.map(context => context.close())); }
      finally {
        try { await Promise.all([browser?.close(), fixture?.close()]); }
        finally { await database.close(); }
      }
    }
  });
});

test('a configured application passes participant-specific TURN settings to real browser peers', async ({ browser }) => {
  const database = await temporaryDatabase();
  const turn = createServer(socket => socket.destroy());
  const contexts = [];
  let fixture;
  try {
    const ready = once(turn, 'listening');
    turn.listen(0, '127.0.0.1');
    await ready;
    const url = 'turn:127.0.0.1:' + turn.address().port + '?transport=tcp';
    fixture = await startCallServer(database.path, { MONAPP_CALL_TURN_URLS: url,
      MONAPP_CALL_TURN_SECRET: 'synthetic-turn-browser-secret-for-this-test' });
    async function member(name) {
      const context = await browser.newContext({ baseURL: fixture.url });
      contexts.push(context);
      const page = await context.newPage();
      await page.addInitScript(probeMedia);
      const email = await registerByApi(page, name);
      return { page, email };
    }
    const [owner, reader] = await Promise.all([member('Camille Relais'), member('Lou Relais')]);
    const board = await createBoardByApi(owner.page, 'Appel avec relais de recette');
    await grantByApi(owner.page, board, reader.email, 'viewer');
    await Promise.all([owner.page.goto('/?board=' + board), reader.page.goto('/?board=' + board)]);
    const [hostPanel, readerPanel] = await Promise.all([openCallPanel(owner.page), openCallPanel(reader.page)]);
    const supportsCalls = await owner.page.evaluate(() => isSecureContext && typeof RTCPeerConnection === 'function'
      && typeof MediaStream === 'function');
    if (!supportsCalls) {
      await expect(hostPanel.getByText('L’appel nécessite un navigateur compatible et une connexion sécurisée.')).toBeVisible();
      await expect(readerPanel.getByRole('button', { name: 'Rejoindre l’appel', exact: true })).toHaveCount(0);
      return;
    }
    await hostPanel.getByRole('button', { name: 'Ouvrir un appel', exact: true }).click();
    await readerPanel.getByRole('button', { name: 'Rejoindre l’appel', exact: true }).click();
    const settings = [];
    for (const participant of [owner.page, reader.page]) {
      const servers = () => participant.evaluate(() => window.callProbe.iceServers());
      await expect.poll(async () => (await servers()).length).toBe(1);
      const [[first]] = await servers();
      expect([first.urls].flat()).toEqual([url]);
      expect(first.username).toMatch(/^\d+:[0-9a-f]{32}$/u);
      expect(first.credential).toMatch(/^[a-zA-Z0-9+/]{27}=$/u);
      settings.push(first);
    }
    expect(settings[0].username).not.toEqual(settings[1].username);
    expect(settings[0].credential).not.toEqual(settings[1].credential);
  } finally {
    try { await Promise.all(contexts.map(context => context.close())); }
    finally {
      try { await Promise.all([fixture?.close(), new Promise(resolve => turn.close(resolve))]); }
      finally { await database.close(); }
    }
  }
});
