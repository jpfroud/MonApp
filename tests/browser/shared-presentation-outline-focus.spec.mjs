import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

function watchPresentation(page, path) {
  const live = { writes: [] };
  page.on('websocket', socket => {
    const url = new URL(socket.url());
    if (url.pathname !== path + '/live') return;
    live.account = url.searchParams.get('account');
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'snapshot') live.snapshot = message;
      if (message.type === 'shared-presentation') live.presentation = message.presentation;
    });
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') live.view = message.view;
      if (message.type.startsWith('op')) live.writes.push(message.type);
    });
  });
  return live;
}

test('only joined participants frame a pinned sticky during the live canvas interlude', async ({ browser, baseURL, page: owner }, testInfo) => {
  const contexts = await Promise.all([
    browser.newContext({ baseURL, reducedMotion: 'reduce' }),
    browser.newContext({ baseURL, reducedMotion: 'reduce' }),
  ]);
  try {
    const [reader, observer] = await Promise.all(contexts.map(context => context.newPage()));
    const [, readerEmail, observerEmail] = await Promise.all([
      registerByApi(owner, 'Sacha Animation'), registerByApi(reader, 'Camille Lecture'), registerByApi(observer, 'Dany Observation'),
    ]);
    const frame = { id: randomUUID(), type: 'frame', text: 'Introduction', x: -850, y: -350, w: 360, h: 240 };
    const note = { id: randomUUID(), type: 'sticky', text: 'Point de décision', x: 700, y: 430, w: 220, h: 110,
      rotation: 40, rotationActive: true };
    const center = { x: note.x + note.w / 2, y: note.y + note.h / 2 };
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Présentation commune', objects: [frame, note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const url = `/?board=${board.id}`;
    await Promise.all([
      grantByApi(owner, board.id, readerEmail, 'viewer'), grantByApi(owner, board.id, observerEmail, 'viewer'),
    ]);
    expect((await owner.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const scene = async () => {
      const response = await owner.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    };
    const before = await scene();
    const [hosting, reading, observing] = [owner, reader, observer].map(page => watchPresentation(page, path));
    await owner.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([owner, reader, observer].map(page => page.goto(url)));
    await expect.poll(() => hosting.snapshot?.presentationOutlineFocus).toBe(true);
    const headers = { 'X-MonApp-Account': hosting.account };
    const outlinePath = path + '/presentation-outline';
    const outlineResponse = await owner.request.get(outlinePath, { headers });
    expect(outlineResponse.status()).toBe(200);
    const { outline } = await outlineResponse.json();
    const added = await owner.request.patch(outlinePath, { headers, data: {
      action: 'add', objectId: note.id, observedRevision: before.revision, expectedVersion: outline.version,
      draftScope: hosting.snapshot.draftScope,
    } });
    expect(added.status()).toBe(200);
    await expect.poll(() => observing.view).toMatchObject({ x: 0, y: 0, zoom: 1 });
    const beforeInvitation = observing.view;
    await button(owner, 'Options du tableau').click();
    await showBoardOptionsGroup(owner, 'Vues et présentation');
    await button(owner, 'Lancer une présentation commune').click();
    await button(reader, 'Rejoindre la présentation').click();
    await button(owner, 'Ouvrir le canevas').click();
    await expect(button(reader, 'Quitter la présentation')).toBeVisible();
    await expect(button(reader, 'Plan de présentation')).toHaveCount(0);
    await button(owner, 'Plan de présentation').click();
    const plan = owner.getByRole('dialog', { name: 'Plan de présentation', exact: true });
    await expect(button(plan, `Retirer ${note.text}`)).toHaveCount(0);
    const target = button(plan, `Présenter ${note.text}`);
    await expect(target).toBeVisible();
    if (testInfo.project.name === 'chromium') await owner.screenshot({ path: testInfo.outputPath('plan-pendant-interlude.png') });
    await target.press('Enter');
    await expect(plan).toHaveCount(0);
    await expect.poll(() => reading.presentation?.outlineTarget).toEqual({ id: note.id,
      generation: expect.any(Number), sourceRevision: before.revision });
    const cameraError = live => live.view && Math.hypot(live.view.x - center.x, live.view.y - center.y) * live.view.zoom;
    await expect.poll(() => cameraError(reading)).toBeLessThan(32);
    await expect.poll(() => cameraError(hosting)).toBeLessThan(32);
    await expect.poll(() => observing.presentation?.outlineTarget?.id).toBe(note.id);
    expect(observing.view).toEqual(beforeInvitation);
    if (testInfo.project.name === 'chromium') await reader.screenshot({ path: testInfo.outputPath('repere-cadre-en-direct.png') });
    await button(observer, 'Rejoindre la présentation').click();
    await expect.poll(() => cameraError(observing)).toBeLessThan(32);
    await button(owner, 'Revenir aux cadres').click();
    await expect(reader.getByRole('combobox', { name: 'Cadre présenté', exact: true })).toHaveValue(frame.id);
    await expect.poll(() => reading.presentation?.outlineTarget).toBeUndefined();
    expect([hosting.writes, reading.writes, observing.writes]).toEqual([[], [], []]);
    expect(await scene()).toEqual(before);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
