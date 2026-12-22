import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openFacilitation, registerByApi, setTimerDuration } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const timer = page => page.getByRole('timer', { name: 'Temps restant de l’atelier', exact: true });
const finished = page => page.getByRole('status').filter({ hasText: /^Minuteur de l’atelier terminé$/u });
const workshop = page => page.getByRole('dialog', { name: 'Minuteur', exact: true });
const presentation = page => page.getByRole('region', { name: 'Commandes de présentation', exact: true });
const currentFrame = page => presentation(page).getByRole('combobox', { name: 'Zone présentée', exact: true });

function observeWorkshop(page, boardId) {
  const observed = { snapshots: [], changes: [], requests: [] };
  page.on('request', request => {
    if (/^\/api\/boards\/[^/]+\/workshop$/u.test(new URL(request.url()).pathname)) observed.requests.push(request.method());
  });
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== '/api/boards/' + boardId + '/live') return;
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'snapshot') observed.snapshots.push(message.workshopTimer);
      if (message.type === 'workshop-timer') observed.changes.push(message.timer);
    });
  });
  return observed;
}

function expectActiveTimer(state, durationSeconds) {
  expect(state).toEqual({ endsAt: expect.any(Number), durationSeconds, serverNow: expect.any(Number) });
  expect(state.endsAt - state.serverNow).toBeGreaterThan(0);
  expect(state.endsAt - state.serverNow).toBeLessThanOrEqual(durationSeconds * 1000);
}

test('a reading member follows the board timer in a common presentation without opening Workshop', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const [reader, otherBoard] = await Promise.all([context.newPage(), context.newPage()]);
    const [, readerEmail] = await Promise.all([
      registerByApi(page, 'Nora Animation'), registerByApi(reader, 'Camille Lecture'),
    ]);
    const frames = ['Ouverture de l’atelier', 'Décisions de l’atelier'].map((text, index) => ({
      id: randomUUID(), type: 'frame', x: index * 490, y: 0, w: 350, h: 240, text,
    }));
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Minuteur en présentation', objects: frames },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const otherId = await createBoardByApi(page, 'Autre tableau sans minuteur');
    await grantByApi(page, board.id, readerEmail, 'viewer');
    await grantByApi(page, otherId, readerEmail, 'viewer');

    const readerWire = observeWorkshop(reader, board.id);
    const otherWire = observeWorkshop(otherBoard, otherId);
    const boardUrl = '/?board=' + board.id;
    const workshopPath = '/api/boards/' + board.id + '/workshop';
    await Promise.all([page.goto(boardUrl), reader.goto(boardUrl), otherBoard.goto('/?board=' + otherId)]);
    for (const view of [page, reader, otherBoard]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await expect(timer(reader)).toHaveCount(0);
    await expect(timer(otherBoard)).toHaveCount(0);
    const denied = await reader.request.post(workshopPath, { data: { action: 'timer-start', durationSeconds: 30 } });
    expect(denied.status()).toBe(403);

    await openFacilitation(page, 'Minuteur');
    await setTimerDuration(workshop(page), 180);
    await button(workshop(page), 'Démarrer le minuteur').click();
    await expect(timer(reader)).toBeVisible();
    await expect(timer(reader)).toHaveText(/^0[0-3]:[0-5]\d$/u);
    expect(readerWire.changes).toHaveLength(1);
    const initial = readerWire.changes[0];
    expectActiveTimer(initial, 180);
    // La fenêtre se referme d’elle-même : le compte à rebours prend le relais dans la barre du haut.
    await expect(workshop(page)).toHaveCount(0);

    await openFacilitation(page, 'Lancer une présentation commune');
    await expect(currentFrame(page)).toHaveValue(frames[0].id);
    await button(reader, 'Rejoindre la présentation').click();
    await expect(currentFrame(reader)).toHaveValue(frames[0].id);
    await expect(timer(reader)).toBeVisible();

    await button(page, 'Zone suivante').click();
    await expect(currentFrame(reader)).toHaveValue(frames[1].id);
    await expect(timer(reader)).toBeVisible();
    await button(page, 'Ouvrir le canevas').click();
    await expect(button(page, 'Revenir aux zones')).toBeVisible();
    await expect(currentFrame(reader)).toHaveCount(0);
    await expect(timer(reader)).toBeVisible();
    await button(page, 'Revenir aux zones').click();
    await expect(currentFrame(reader)).toHaveValue(frames[1].id);

    const oldSnapshots = readerWire.snapshots.length;
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(timer(reader)).toBeVisible();
    expect(readerWire.snapshots.length).toBeGreaterThan(oldSnapshots);
    const reconnected = readerWire.snapshots.at(-1);
    expectActiveTimer(reconnected, 180);
    expect(reconnected.endsAt).toBe(initial.endsAt);
    expect(readerWire.changes).toHaveLength(1);
    await button(reader, 'Rejoindre la présentation').click();
    await expect(currentFrame(reader)).toHaveValue(frames[1].id);
    await expect(timer(reader)).toBeVisible();

    const stopped = await page.request.post(workshopPath, { data: { action: 'timer-stop' } });
    expect(stopped.status()).toBe(200);
    await expect(timer(reader)).toHaveCount(0);
    await expect(finished(reader)).toHaveCount(0);
    expect(readerWire.changes).toHaveLength(2);
    expect(readerWire.changes.at(-1)).toEqual({ endsAt: null, durationSeconds: 180, serverNow: expect.any(Number) });
    await expect(currentFrame(reader)).toHaveValue(frames[1].id);

    await reader.bringToFront();
    const restarted = await page.request.post(workshopPath, { data: { action: 'timer-start', durationSeconds: 5 } });
    expect(restarted.status()).toBe(200);
    await expect(timer(reader)).toHaveText(/^00:0[1-5]$/u);
    expect(readerWire.changes).toHaveLength(3);
    expectActiveTimer(readerWire.changes.at(-1), 5);
    await expect(finished(reader)).toHaveText('Minuteur de l’atelier terminé');
    await expect(timer(reader)).toHaveText('00:00');
    await expect(reader.locator('.workshop-live-timer')).toContainText('Temps écoulé');
    await expect(timer(reader)).toHaveCount(0, { timeout: 15_000 });
    await expect(finished(reader)).toHaveCount(0);
    await expect(currentFrame(reader)).toHaveValue(frames[1].id);

    await expect(workshop(reader)).toHaveCount(0);
    await expect(timer(otherBoard)).toHaveCount(0);
    expect(otherWire.snapshots.length).toBeGreaterThan(0);
    expect(otherWire.snapshots.every(state => (state?.endsAt ?? null) === null)).toBe(true);
    expect(otherWire.changes).toEqual([]);
    expect(readerWire.requests).toEqual([]);
    expect(otherWire.requests).toEqual([]);
    const persisted = await reader.request.get('/api/boards/' + board.id);
    expect(persisted.ok()).toBe(true);
    const { revision } = await persisted.json();
    expect(revision).toBe(0);
  } finally {
    await context.close();
  }
});

test('adding one minute updates a reader without ringing at the original deadline', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([
      registerByApi(page, 'Ariane Animation'), registerByApi(reader, 'Raphaël Lecture'),
    ]);
    const boardId = await createBoardByApi(page, 'Une minute de plus');
    await grantByApi(page, boardId, readerEmail, 'viewer');
    const wire = observeWorkshop(reader, boardId);
    const boardUrl = `/?board=${boardId}`;
    await Promise.all([page.goto(boardUrl), reader.goto(boardUrl)]);
    for (const view of [page, reader]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await reader.clock.install();

    await openFacilitation(page, 'Minuteur');
    await setTimerDuration(workshop(page), 25);
    const workshopResponse = action => page.waitForResponse(response => new URL(response.url()).pathname === `/api/boards/${boardId}/workshop`
      && response.request().method() === 'POST' && response.request().postDataJSON()?.action === action);
    const [started] = await Promise.all([workshopResponse('timer-start'), button(workshop(page), 'Démarrer le minuteur').click()]);
    expect(started.status()).toBe(200);
    const { timer: { timerToken } } = await started.json();
    expect(timerToken).toMatch(/^[a-f0-9]{32}$/u);
    await expect(timer(reader)).toHaveText(/^00:[0-2]\d$/u);
    expect(wire.changes).toHaveLength(1);
    const original = wire.changes[0];
    expectActiveTimer(original, 25);
    await button(page, 'Régler le minuteur').click();
    const [response] = await Promise.all([
      workshopResponse('timer-extend'),
      button(workshop(page), 'Ajouter 1 minute').click(),
    ]);
    expect(response.status()).toBe(200);
    expect(response.request().postDataJSON()).toEqual({
      action: 'timer-extend', expectedEndsAt: original.endsAt, expectedTimerToken: timerToken,
    });
    const { timer: { timerToken: extendedToken } } = await response.json();
    expect(extendedToken).toMatch(/^[a-f0-9]{32}$/u);
    expect(extendedToken).not.toBe(timerToken);
    await expect(timer(reader)).toHaveText(/^01:[0-2]\d$/u);
    expect(wire.changes).toHaveLength(2);
    const extended = wire.changes[1];
    expectActiveTimer(extended, 85);
    expect(extended.endsAt).toBe(original.endsAt + 60_000);

    await reader.clock.fastForward(original.endsAt - extended.serverNow + 1_000);
    await expect(timer(reader)).toHaveText(/^00:(?:0[1-9]|[1-5]\d)$/u);
    await expect(finished(reader)).toHaveCount(0);
    const snapshots = wire.snapshots.length;
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(timer(reader)).toBeVisible();
    expect(wire.snapshots.length).toBeGreaterThan(snapshots);
    expectActiveTimer(wire.snapshots.at(-1), 85);
    expect(wire.snapshots.at(-1).endsAt).toBe(extended.endsAt);
    await expect(workshop(reader)).toHaveCount(0);
    expect(wire.requests).toEqual([]);
  } finally {
    await context.close();
  }
});

test('chacun règle le son de fin sur son appareil, sans interroger ni commander le minuteur', async ({ page, browser, browserName, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    const reader = await context.newPage();
    for (const view of [page, reader]) await view.addInitScript(withoutSoundCard => {
      window.tones = 0;
      const start = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (...args) { window.tones += 1; return start.apply(this, args); };
      // Une machine de test n’a pas de carte son : Firefox y attend sans fin de démarrer le sien. Les notes demandées se comptent sans l’entendre.
      if (withoutSoundCard) Object.defineProperty(BaseAudioContext.prototype, 'state', { get: () => 'running' });
    }, browserName === 'firefox');
    const [, email] = await Promise.all([registerByApi(page, 'Inès Animation'), registerByApi(reader, 'Malo Participant')]);
    const boardId = await createBoardByApi(page, 'Fin sonore');
    await grantByApi(page, boardId, email, 'editor');
    const wire = observeWorkshop(reader, boardId);
    await Promise.all([page, reader].map(view => view.goto(`/?board=${boardId}`)));
    for (const view of [page, reader]) await expect(view.locator('#connection-status')).toContainText('En direct');

    await openFacilitation(page, 'Minuteur');
    await expect(workshop(page).getByRole('textbox', { name: 'Minutes', exact: true })).toBeFocused();
    await workshop(page).getByLabel('Son de fin').selectOption({ label: 'Marimba' });
    await expect.poll(() => page.evaluate(() => window.tones)).toBe(4);
    await setTimerDuration(workshop(page), 7201);
    await expect(button(workshop(page), 'Démarrer le minuteur')).toBeDisabled();
    await setTimerDuration(workshop(page), 150);
    await button(workshop(page), 'Ajouter une minute').click();
    await expect(workshop(page).getByRole('textbox', { name: 'Minutes', exact: true })).toHaveValue('3');
    await expect(button(workshop(page), '3 min')).toHaveAttribute('aria-pressed', 'true');
    await button(workshop(page), 'Démarrer le minuteur').click();

    await button(reader, 'Régler le minuteur').click();
    await expect(button(workshop(reader), 'Arrêter le minuteur')).toHaveCount(0);
    await workshop(reader).getByLabel('Son de fin').selectOption({ label: 'Aucun' });
    await expect(button(workshop(reader), 'Écouter le son')).toBeDisabled();
    await reader.keyboard.press('Escape');
    await expect(workshop(reader)).toHaveCount(0);
    await expect(button(reader, 'Régler le minuteur')).toBeFocused();

    const short = await page.request.post(`/api/boards/${boardId}/workshop`, { data: { action: 'timer-start', durationSeconds: 2 } });
    expect(short.status()).toBe(200);
    for (const view of [page, reader]) await expect(finished(view)).toHaveText('Minuteur de l’atelier terminé');
    await expect.poll(() => page.evaluate(() => window.tones)).toBe(8);
    expect(await reader.evaluate(() => window.tones)).toBe(0);
    await button(reader, 'Masquer le minuteur').click();
    await expect(timer(reader)).toHaveCount(0);
    await expect(timer(page)).toBeVisible();
    expect(wire.requests).toEqual([]);
  } finally {
    await context.close();
  }
});
