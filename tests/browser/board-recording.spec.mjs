import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium, expect, test } from '@playwright/test';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { createBoardByApi, grantByApi, openBoardSearch, openFacilitation, openWorkshopEntry, registerByApi, openExport, showBoardOptionsGroup } from './support.mjs';

const recording = { name: 'Enregistrer l’écran', exact: true };
const refusal = 'La capture n’a pas pu démarrer. Vérifiez les autorisations et réessayez.';
const button = (parent, name) => parent.getByRole('button', { name, exact: true });

function startRecordingServer(dbPath) {
  const previous = process.env.CANEVIF_BOARD_RECORDING;
  process.env.CANEVIF_BOARD_RECORDING = '1';
  try { return startServer(dbPath, { secureCookies: false }); }
  finally {
    if (previous === undefined) delete process.env.CANEVIF_BOARD_RECORDING;
    else process.env.CANEVIF_BOARD_RECORDING = previous;
  }
}

function installCaptureProbe() {
  const devices = navigator.mediaDevices;
  const getMicrophone = devices.getUserMedia.bind(devices);
  const screens = [];
  const audioTracks = [];
  const displayRequests = [];
  const microphoneRequests = [];
  let denyScreen = false;
  let denyMicrophone = false;
  let deferScreen = false;
  let releaseScreen;

  function captureDisplay() {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const context = canvas.getContext('2d');
    const stream = canvas.captureStream(12);
    const screen = { track: stream.getVideoTracks()[0], painted: 0 };
    screens.push(screen);
    function paint() {
      context.fillStyle = '#16d761';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#2f2cb8';
      context.fillRect(screen.painted++ % 90, 15, 25, 25);
    }
    paint();
    const timer = window.setInterval(() => {
      if (screen.track.readyState === 'ended') window.clearInterval(timer);
      else paint();
    }, 85);
    return stream;
  }

  // Substitute the OS picker. The native recorder still encodes the actual canvas track.
  devices.getDisplayMedia = async constraints => {
    const valid = navigator.userActivation.isActive && Boolean(constraints.video) && constraints.audio === false;
    displayRequests.push(valid);
    if (!valid || denyScreen) throw new DOMException('Synthetic display capture refused', 'NotAllowedError');
    if (!deferScreen) return captureDisplay();
    deferScreen = false;
    return new Promise(resolve => { releaseScreen = () => resolve(captureDisplay()); });
  };
  devices.getUserMedia = async constraints => {
    const valid = Boolean(constraints.audio) && !constraints.video;
    microphoneRequests.push(valid);
    if (!valid || denyMicrophone) throw new DOMException('Synthetic microphone capture refused', 'NotAllowedError');
    const stream = await getMicrophone(constraints);
    audioTracks.push(...stream.getAudioTracks());
    return stream;
  };

  window.recordingProbe = {
    snapshot: () => ({
      displayRequests: [...displayRequests], microphoneRequests: [...microphoneRequests],
      screenStates: screens.map(screen => screen.track.readyState), audioStates: audioTracks.map(track => track.readyState),
      framesOnLastScreen: screens.at(-1)?.painted ?? 0, waitingForPicker: Boolean(releaseScreen),
    }),
    refuseDisplay(value) { denyScreen = value; },
    refuseMicrophone(value) { denyMicrophone = value; },
    deferDisplay() { deferScreen = true; },
    finishPicker() {
      const finish = releaseScreen;
      releaseScreen = undefined;
      finish();
    },
    endDisplay() {
      const { track } = screens.at(-1);
      track.stop();
      track.dispatchEvent(new Event('ended'));
    },
  };
}

function observeCaptureTraffic(page, origin) {
  const unexpected = [];
  let armed = false;
  page.on('request', request => {
    if (!armed) return;
    const url = new URL(request.url());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (url.origin !== origin) unexpected.push('external-request');
    else if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) unexpected.push(`http-${request.method()}`);
  });
  page.on('websocket', socket => {
    socket.on('framesent', ({ payload }) => {
      if (!armed) return;
      if (typeof payload !== 'string') unexpected.push('binary-websocket-frame');
      else {
        const { type } = JSON.parse(payload);
        if (type === 'op' || type === 'ops' || type?.startsWith('call-')) unexpected.push(`websocket-${type}`);
      }
    });
  });
  return { unexpected, start() { armed = true; } };
}

async function verifyDownload(page, link, withAudio) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), link.click()]);
  const name = download.suggestedFilename();
  expect(name).toMatch(/^enregistrement-canevif\.(webm|mp4)$/u);
  const bytes = await readFile(await download.path());
  expect(bytes.length).toBeGreaterThan(512);
  const extension = name.slice(name.lastIndexOf('.') + 1);
  const validSignature = extension === 'webm'
    ? bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    : bytes.toString('ascii', 4, 8) === 'ftyp';
  expect(validSignature).toBe(true);
  const result = await page.evaluate(async ({ encoded, mime }) => {
    const blob = new Blob([Uint8Array.from(atob(encoded), character => character.charCodeAt(0))], { type: mime });
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    let stream;
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Synthetic frame decoding timed out')), 5000);
        video.addEventListener('loadeddata', () => { clearTimeout(timer); resolve(); }, { once: true });
        video.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Downloaded recording is not playable')); }, { once: true });
        video.src = url;
      });
      // « play » se résout parfois avant la première image : un dessin rendrait alors du noir.
      const presented = new Promise(resolve => { video.requestVideoFrameCallback(resolve); });
      await video.play();
      await presented;
      const pixel = document.createElement('canvas');
      pixel.width = 1;
      pixel.height = 1;
      const context = pixel.getContext('2d');
      context.drawImage(video, Math.floor(video.videoWidth / 2), Math.floor(video.videoHeight / 2), 1, 1, 0, 0, 1, 1);
      const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
      stream = video.captureStream();
      return { width: video.videoWidth, height: video.videoHeight, matches: red < 70 && green > 160 && blue < 140,
        audioTracks: stream.getAudioTracks().length };
    } finally {
      video.pause();
      for (const track of stream?.getTracks() ?? []) track.stop();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    }
  }, { encoded: bytes.toString('base64'), mime: `video/${extension}` });
  expect(result).toEqual({ width: 320, height: 180, matches: true, audioTracks: withAudio ? 1 : 0 });
}

async function expectSyntheticVideo(player) {
  await expect(player).toBeVisible();
  await player.evaluate(video => { video.muted = true; void video.play().catch(() => {}); });
  await expect.poll(() => player.evaluate(video => {
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth !== 320 || video.videoHeight !== 180) return false;
    const sample = document.createElement('canvas');
    sample.width = sample.height = 1;
    const context = sample.getContext('2d');
    context.drawImage(video, 160, 90, 1, 1, 0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return red < 70 && green > 160 && blue < 140;
  })).toBe(true);
}

async function recordingCommand(page) {
  const workshop = await showBoardOptionsGroup(page, 'Atelier');
  await expect(button(workshop, 'Activités')).toBeVisible();
  return workshop.getByRole('button', recording);
}

test('recording is unavailable on an ordinary board when capture is disabled', async ({ page }) => {
  await registerByApi(page, 'Compte sans capture');
  const id = await createBoardByApi(page, 'Tableau sans capture');
  const response = await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const policy = await response.headerValue('permissions-policy');
  expect(policy).toContain('display-capture=()');
  await expect(await recordingCommand(page)).toHaveCount(0);
});

test.describe('native Chromium recording with synthetic local sources', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Uses a native Chromium synthetic microphone.');

  test('consented capture downloads playable video and releases devices on refusal, stop and cancellation', async () => {
    const database = await temporaryDatabase();
    let fixture;
    let browser;
    try {
      fixture = await startRecordingServer(database.path);
      browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--auto-accept-camera-and-microphone-capture', '--mute-audio'] });
      const page = await browser.newPage({ baseURL: fixture.url, acceptDownloads: true });
      await page.addInitScript(installCaptureProbe);
      const traffic = observeCaptureTraffic(page, fixture.url);
      await registerByApi(page, 'Compte de recette vidéo');
      const id = await createBoardByApi(page, 'Écran local de recette');
      const response = await page.goto(`/?board=${id}`);
      await expect(page.locator('#connection-status')).toContainText('En direct');
      const policy = await response.headerValue('permissions-policy');
      expect(policy).toContain('camera=()');
      expect(policy).toContain('microphone=(self)');
      expect(policy).toContain('display-capture=(self)');
      const boardPath = `/api/boards/${id}`;
      const initial = await (await page.request.get(boardPath)).json();
      traffic.start();

      await openFacilitation(page, recording.name);
      const panel = page.getByRole('region', recording);
      const voice = panel.getByRole('checkbox', { name: 'Enregistrer ma voix', exact: true });
      const choose = button(panel, 'Choisir un écran');
      const stop = button(panel, 'Arrêter l’enregistrement');
      const discard = button(panel, 'Effacer l’enregistrement');
      const cancel = button(panel, 'Annuler la sélection');
      const close = button(panel, 'Fermer l’enregistrement');
      const preview = panel.locator('video[aria-label="Aperçu de l’enregistrement"]');
      const download = panel.getByRole('link', { name: 'Télécharger la vidéo', exact: true });
      const state = () => page.evaluate(() => window.recordingProbe.snapshot());
      await expect(panel).toBeVisible();
      await expect(voice).not.toBeChecked();
      expect(await state()).toMatchObject({ displayRequests: [], microphoneRequests: [], screenStates: [], audioStates: [] });

      await test.step('Refuser le partage ou le microphone libère la capture', async () => {
        await page.evaluate(() => window.recordingProbe.refuseDisplay(true));
        await choose.click();
        await expect(panel.getByText(refusal, { exact: true })).toBeVisible();
        expect(await state()).toMatchObject({ displayRequests: [true], microphoneRequests: [], screenStates: [] });
        await page.evaluate(() => {
          window.recordingProbe.refuseDisplay(false);
          window.recordingProbe.refuseMicrophone(true);
        });
        await voice.check();
        await choose.click();
        await expect.poll(state).toMatchObject({ displayRequests: [true, true], microphoneRequests: [true], screenStates: ['ended'], audioStates: [] });
        await expect(panel.getByText(refusal, { exact: true })).toBeVisible();
        await expect(download).toHaveCount(0);
      }, { timeout: 12_000 });

      await test.step('Arrêter et télécharger la vidéo sans micro', async () => {
        await voice.uncheck();
        await choose.click();
        await expect(stop).toBeVisible();
        await expect.poll(async () => (await state()).framesOnLastScreen).toBeGreaterThanOrEqual(7);
        await stop.click();
        await expect(preview).toBeVisible();
        await expect.poll(state).toMatchObject({ screenStates: ['ended', 'ended'], microphoneRequests: [true], audioStates: [] });
        await verifyDownload(page, download, false);
        await discard.click();
        await expect(preview).toHaveCount(0);
        await expect(download).toHaveCount(0);
      }, { timeout: 18_000 });

      await test.step('La fin du partage produit aussi une vidéo avec la voix consentie', async () => {
        await page.evaluate(() => window.recordingProbe.refuseMicrophone(false));
        await voice.check();
        await choose.click();
        await expect(stop).toBeVisible();
        await expect.poll(state).toMatchObject({ microphoneRequests: [true, true], audioStates: ['live'] });
        await expect.poll(async () => (await state()).framesOnLastScreen).toBeGreaterThanOrEqual(7);
        await page.evaluate(() => window.recordingProbe.endDisplay());
        await expect(preview).toBeVisible();
        await expect.poll(state).toMatchObject({ screenStates: ['ended', 'ended', 'ended'], audioStates: ['ended'] });
        await verifyDownload(page, download, true);
        await discard.click();
      }, { timeout: 18_000 });

      await test.step('Annuler un choix tardif et fermer une capture active', async () => {
        await voice.uncheck();
        await page.evaluate(() => window.recordingProbe.deferDisplay());
        await choose.click();
        await expect.poll(async () => (await state()).waitingForPicker).toBe(true);
        await cancel.click();
        await page.evaluate(() => window.recordingProbe.finishPicker());
        await expect.poll(state).toMatchObject({ waitingForPicker: false, screenStates: ['ended', 'ended', 'ended', 'ended'] });
        await expect(download).toHaveCount(0);
        await choose.click();
        await expect(stop).toBeVisible();
        await close.click();
        await expect(panel).toHaveCount(0);
        await expect.poll(state).toMatchObject({ screenStates: ['ended', 'ended', 'ended', 'ended', 'ended'], audioStates: ['ended'] });
      }, { timeout: 12_000 });

      const unchanged = await (await page.request.get(boardPath)).json();
      expect(unchanged.revision).toBe(initial.revision);
      expect(unchanged.objects).toEqual(initial.objects);
      expect(traffic.unexpected).toEqual([]);
    } finally {
      try { await browser?.close(); }
      finally { try { await fixture?.close(); } finally { await database.close(); } }
    }
  });

  test('losing editing rights closes an active recording while the reader still has board access', async ({ browser }) => {
    const database = await temporaryDatabase();
    const contexts = [];
    let fixture;
    try {
      fixture = await startRecordingServer(database.path);
      const ownerContext = await browser.newContext({ baseURL: fixture.url });
      contexts.push(ownerContext);
      const editorContext = await browser.newContext({ baseURL: fixture.url });
      contexts.push(editorContext);
      const [owner, editor] = await Promise.all([ownerContext.newPage(), editorContext.newPage()]);
      await editor.addInitScript(installCaptureProbe);
      await registerByApi(owner, 'Propriétaire de recette');
      const editorEmail = await registerByApi(editor, 'Éditrice de recette');
      const note = { id: randomUUID(), type: 'sticky', text: 'Repère disponible en lecture', x: 20, y: 30, w: 200, h: 140 };
      const imported = await owner.request.post('/api/boards/import', { data: { name: 'Capture et droits', objects: [note] } });
      expect(imported.status()).toBe(201);
      const { board } = await imported.json();
      await grantByApi(owner, board.id, editorEmail, 'editor');

      await editor.goto(`/?board=${board.id}`);
      await expect(editor.locator('#connection-status')).toContainText('En direct');
      const options = button(editor, 'Options du tableau');
      await openWorkshopEntry(editor, recording.name);
      const panel = editor.getByRole('region', recording);
      await button(panel, 'Choisir un écran').click();
      await expect(button(panel, 'Arrêter l’enregistrement')).toBeVisible();
      const states = () => editor.evaluate(() => window.recordingProbe.snapshot().screenStates);
      await expect.poll(states).toEqual(['live']);

      await grantByApi(owner, board.id, editorEmail, 'viewer');
      await expect(panel).toHaveCount(0);
      await expect.poll(states).toEqual(['ended']);
      await expect(editor.getByRole('link', { name: 'Télécharger la vidéo', exact: true })).toHaveCount(0);
      await expect(editor.locator('#connection-status')).toContainText('En direct');
      await expect(editor.getByTestId('board-canvas')).toBeVisible();
      await options.click();
      await openExport(editor, 'Exporter en PNG');
      await expect(button(editor, 'Exporter en PNG')).toBeVisible();
      await editor.keyboard.press('Escape');
      await editor.keyboard.press('Escape');
      await expect(button(editor, 'Animer')).toHaveCount(0);
      const workshop = await showBoardOptionsGroup(editor, 'Atelier');
      await expect(button(workshop, 'Activités')).toBeVisible();
      await expect(workshop.getByRole('button', recording)).toHaveCount(0);
      const snapshot = await editor.request.get(`/api/boards/${board.id}`);
      expect(snapshot.status()).toBe(200);
      const visible = await snapshot.json();
      expect(visible.board.role).toBe('viewer');
      expect(visible.objects).toEqual([expect.objectContaining({ id: note.id, text: note.text })]);
    } finally {
      try { await Promise.all(contexts.map(context => context.close())); }
      finally { try { await fixture?.close(); } finally { await database.close(); } }
    }
  });

  test('a recording becomes a playable board file only after consent and withdrawal removes the reader preview', async ({ browser }) => {
    const database = await temporaryDatabase();
    const contexts = [];
    let fixture;
    try {
      fixture = await startRecordingServer(database.path);
      const ownerContext = await browser.newContext({ baseURL: fixture.url, serviceWorkers: 'block' });
      contexts.push(ownerContext);
      const readerContext = await browser.newContext({ baseURL: fixture.url, serviceWorkers: 'block' });
      contexts.push(readerContext);
      const [owner, reader] = await Promise.all([ownerContext.newPage(), readerContext.newPage()]);
      await owner.addInitScript(installCaptureProbe);
      await registerByApi(owner, 'Propriétaire du fichier vidéo');
      const readerEmail = await registerByApi(reader, 'Lecteur du fichier vidéo');
      const id = await createBoardByApi(owner, 'Vidéo de restitution');
      await grantByApi(owner, id, readerEmail, 'viewer');
      const boardPath = `/api/boards/${id}`;
      const filesPath = `${boardPath}/attachments`;
      const { user: readerAccount } = await (await reader.request.get('/api/auth/me')).json();
      const readerHeaders = { 'X-Canevif-Account': readerAccount.id };
      const puts = [];
      owner.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (request.method() === 'PUT' && path.startsWith(`${filesPath}/`)) puts.push(path);
      });
      const readList = () => reader.request.get(filesPath, { headers: readerHeaders });
      async function openFiles(page) {
        await button(page, 'Options du tableau').click();
        await showBoardOptionsGroup(page, 'Insérer et importer');
        await button(page, 'Fichiers du tableau').click();
        return page.getByRole('dialog', { name: 'Fichiers du tableau', exact: true });
      }

      await Promise.all([owner.goto(`/?board=${id}`), reader.goto(`/?board=${id}`)]);
      for (const page of [owner, reader]) await expect(page.locator('#connection-status')).toContainText('En direct');
      await owner.bringToFront();
      await openFacilitation(owner, recording.name);
      const panel = owner.getByRole('region', recording);
      await button(panel, 'Choisir un écran').click();
      const stop = button(panel, 'Arrêter l’enregistrement');
      await expect(stop).toBeVisible();
      await expect.poll(() => owner.evaluate(() => window.recordingProbe.snapshot().framesOnLastScreen)).toBeGreaterThanOrEqual(7);
      await stop.click();
      await expect(panel.locator('video[aria-label="Aperçu de l’enregistrement"]')).toBeVisible();
      const localDownload = panel.getByRole('link', { name: 'Télécharger la vidéo', exact: true });
      await expect(localDownload).toHaveAttribute('download', /^enregistrement-canevif\.(webm|mp4)$/u);
      const name = await localDownload.getAttribute('download');

      const add = button(panel, 'Ajouter aux fichiers du tableau');
      const confirm = button(panel, 'Confirmer l’ajout');
      await add.click();
      await expect(confirm).toBeVisible();
      expect(puts).toEqual([]);
      await button(panel, 'Annuler l’ajout').click();
      await expect(confirm).toHaveCount(0);
      await expect(add).toBeVisible();
      const empty = await readList();
      expect(empty.status()).toBe(200);
      expect((await empty.json()).files).toEqual([]);
      expect(puts).toEqual([]);

      await add.click();
      const [saved] = await Promise.all([
        owner.waitForResponse(response => response.request().method() === 'PUT' && new URL(response.url()).pathname.startsWith(`${filesPath}/`), { timeout: 10_000 }),
        confirm.click(),
      ]);
      expect(saved.status()).toBe(201);
      const stored = await readList();
      expect(stored.status()).toBe(200);
      const { files } = await stored.json();
      expect(files).toHaveLength(1);
      const [file] = files;
      const filePath = `${filesPath}/${file.id}`;
      expect(new URL(saved.url()).pathname).toBe(filePath);
      expect(puts).toEqual([filePath]);
      expect(file.name).toBe(name);
      expect(file.mediaType).toBe(name.endsWith('.webm') ? 'video/webm' : 'video/mp4');
      await expect(panel.getByText('Vidéo ajoutée aux fichiers du tableau.', { exact: true })).toBeVisible();
      await button(panel, 'Fermer l’enregistrement').click();
      await expect(panel).toHaveCount(0);

      const ownerFiles = await openFiles(owner);
      await reader.bringToFront();
      const readerFiles = await openFiles(reader);
      await expect(button(readerFiles, `Retirer ${name}`)).toHaveCount(0);
      const read = button(readerFiles, `Lire ${name}`);
      const [served] = await Promise.all([
        reader.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === filePath, { timeout: 10_000 }),
        read.click(),
      ]);
      expect(served.status()).toBe(200);
      expect(await served.headerValue('content-type')).toBe('application/octet-stream');
      expect(await served.headerValue('content-disposition')).toMatch(/^attachment;/u);
      expect(await served.headerValue('cache-control')).toBe('no-store');
      const preview = readerFiles.getByRole('region', { name: `Aperçu de ${name}`, exact: true });
      await expectSyntheticVideo(preview.locator('video'));

      await button(ownerFiles, `Retirer ${name}`).click();
      await button(ownerFiles, 'Confirmer le retrait').click();
      await expect(ownerFiles.getByText('Fichier retiré.', { exact: true })).toBeVisible();
      await expect(preview).toHaveCount(0, { timeout: 12_000 });
      await expect(read).toHaveCount(0);
      const gone = await reader.request.get(filePath, { headers: readerHeaders });
      expect(gone.status()).toBe(404);
      expect((await gone.json()).code).toBe('attachment_not_found');
    } finally {
      try { await Promise.all(contexts.map(context => context.close())); }
      finally { try { await fixture?.close(); } finally { await database.close(); } }
    }
  });

  test('a placed video tile plays from the board plan and remains portable after its file is withdrawn and restored', async ({ browser }) => {
    const database = await temporaryDatabase();
    const contexts = [];
    let fixture;
    try {
      fixture = await startRecordingServer(database.path);
      const options = { baseURL: fixture.url, serviceWorkers: 'block', acceptDownloads: true, viewport: { width: 1280, height: 800 } };
      const ownerContext = await browser.newContext(options);
      contexts.push(ownerContext);
      const readerContext = await browser.newContext(options);
      contexts.push(readerContext);
      const [owner, reader] = await Promise.all([ownerContext.newPage(), readerContext.newPage()]);
      await owner.addInitScript(installCaptureProbe);
      await registerByApi(owner, 'Propriétaire de la tuile');
      const readerEmail = await registerByApi(reader, 'Lectrice de la tuile');
      const id = await createBoardByApi(owner, 'Lecture des vidéos sur le plan');
      await grantByApi(owner, id, readerEmail, 'viewer');
      const boardPath = `/api/boards/${id}`;
      const filesPath = `${boardPath}/attachments`;
      const { user: ownerAccount } = await (await owner.request.get('/api/auth/me')).json();
      const { user: readerAccount } = await (await reader.request.get('/api/auth/me')).json();
      const ownerHeaders = { 'X-Canevif-Account': ownerAccount.id };
      const readerHeaders = { 'X-Canevif-Account': readerAccount.id };
      const openBoard = page => page.goto(`/?board=${id}`);
      const files = page => page.getByRole('dialog', { name: 'Fichiers du tableau', exact: true });
      async function openOwnerFiles() {
        await button(owner, 'Options du tableau').click();
        await showBoardOptionsGroup(owner, 'Insérer et importer');
        await button(owner, 'Fichiers du tableau').click();
        return files(owner);
      }

      await Promise.all([openBoard(owner), openBoard(reader)]);
      for (const page of [owner, reader]) await expect(page.locator('#connection-status')).toContainText('En direct');
      await owner.bringToFront();
      await openFacilitation(owner, recording.name);
      const panel = owner.getByRole('region', recording);
      await button(panel, 'Choisir un écran').click();
      const stop = button(panel, 'Arrêter l’enregistrement');
      await expect(stop).toBeVisible();
      await expect.poll(() => owner.evaluate(() => window.recordingProbe.snapshot().framesOnLastScreen)).toBeGreaterThanOrEqual(7);
      await stop.click();
      await button(panel, 'Ajouter aux fichiers du tableau').click();
      await button(panel, 'Confirmer l’ajout').click();
      await expect(panel.getByText('Vidéo ajoutée aux fichiers du tableau.', { exact: true })).toBeVisible();
      await button(panel, 'Fermer l’enregistrement').click();
      const listed = await owner.request.get(filesPath, { headers: ownerHeaders });
      expect(listed.status()).toBe(200);
      const { files: stored } = await listed.json();
      expect(stored).toHaveLength(1);
      const [{ id: fileId, name }] = stored;
      expect(name).toMatch(/^enregistrement-canevif\.(webm|mp4)$/u);
      const filePath = `${filesPath}/${fileId}`;

      const readBoard = async () => {
        const response = await owner.request.get(boardPath);
        expect(response.status()).toBe(200);
        return response.json();
      };
      const initial = await readBoard();
      expect(initial.objects).toEqual([]);
      const ownerFiles = await openOwnerFiles();
      await button(ownerFiles, `Placer sur le tableau ${name}`).click();
      await expect(ownerFiles).toHaveCount(0);
      await expect.poll(readBoard).toMatchObject({ revision: initial.revision + 1, objects: [
        expect.objectContaining({ type: 'video', text: name, attachmentId: fileId }),
      ] });
      const placed = await readBoard();
      expect(placed.objects).toHaveLength(1);
      const [tile] = placed.objects;

      await button(owner, 'Options du tableau').click();
      await openExport(owner, 'Exporter le tableau (JSON)');
      const [exported] = await Promise.all([
        owner.waitForEvent('download', { timeout: 10_000 }), button(owner, 'Exporter le tableau (JSON)').click(),
      ]);
      const portable = JSON.parse(await readFile(await exported.path(), 'utf8'));
      expect(portable.objects).toEqual([{ ...tile, attachmentId: null }]);

      await reader.bringToFront();
      const outline = await openBoardSearch(reader);
      const play = button(outline, `Lire la vidéo ${name}`);
      const readerFiles = files(reader);
      const preview = readerFiles.getByRole('region', { name: `Aperçu de ${name}`, exact: true });
      await expect(play).toHaveCount(1);
      const [served] = await Promise.all([
        reader.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === filePath, { timeout: 10_000 }),
        play.click(),
      ]);
      expect(served.status()).toBe(200);
      await expectSyntheticVideo(preview.locator('video'));

      await openOwnerFiles();
      await button(ownerFiles, `Retirer ${name}`).click();
      await button(ownerFiles, 'Confirmer le retrait').click();
      const restore = button(ownerFiles, `Restaurer ${name}`);
      await expect(restore).toBeVisible();
      await expect(preview).toHaveCount(0, { timeout: 12_000 });
      expect((await reader.request.get(filePath, { headers: readerHeaders })).status()).toBe(404);
      await button(readerFiles, 'Fermer').click();
      await play.click();
      await expect(readerFiles.getByRole('alert')).toHaveText('Cette vidéo a été retirée des fichiers du tableau.');
      await button(readerFiles, 'Fermer').click();

      await restore.click();
      await expect(restore).toHaveCount(0);
      await play.click();
      await expectSyntheticVideo(preview.locator('video'));
      const recovered = await readBoard();
      expect(recovered.revision).toBe(placed.revision);
      expect(recovered.objects).toEqual([tile]);
    } finally {
      try { await Promise.all(contexts.map(context => context.close())); }
      finally { try { await fixture?.close(); } finally { await database.close(); } }
    }
  });
});
