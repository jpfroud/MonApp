import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openBoardHistory, registerByApi, openBoardSearch, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const writeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const liveOperations = new Set(['op', 'op-batch']);
const sand = 'rgb(248, 240, 223)';
const night = 'rgb(23, 27, 35)';

async function getJson(view, path) {
  const result = await view.request.get(path);
  expect(result.status()).toBe(200);
  return result.json();
}

const frame = (text, x, y, w, h, frameParentId) => ({ id: randomUUID(), type: 'frame', text, x, y, w, h,
  ...(frameParentId ? { frameParentId } : {}) });
const rank = (object, omitted = false) => ({ id: object.id, omitted });

test('a named version replays the frozen root deck with pause and keyboard controls while the live board stays unchanged', async ({ page, browser, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Agnès Responsable'), registerByApi(reader, 'Luc Lecteur')]);
    const first = frame('A · Introduction figée', 0, 0, 350, 240);
    const next = frame('B · Analyse figée', 460, 0, 350, 240);
    const child = frame('C · Annexe imbriquée', 515, 68, 130, 100, next.id);
    const omitted = frame('D · Zone écarté', 920, 0, 350, 240);
    const historicalOrder = [rank(next), rank(first), rank(omitted, true), rank(child)];
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Présentation de la revue',
      objects: [first, next, child, omitted], background: 'sand', presentationSequence: historicalOrder } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const sequencePath = `${path}/presentation-sequence`;
    const versionName = 'Séquence historique';
    const saved = await page.request.post(`${path}/versions`, { data: { name: versionName } });
    expect(saved.status()).toBe(201);
    const { version } = await saved.json();
    const versionPath = `${path}/versions/${version.id}`;
    expect((await getJson(page, versionPath)).presentation).toEqual({ frameIds: [next.id, first.id], background: 'sand' });

    await grantByApi(page, board.id, readerEmail, 'viewer');
    expect((await getJson(reader, path)).board.role).toBe('viewer');
    expect((await reader.request.get(versionPath)).status()).toBe(403);

    const [{ draftScope }, { sequence }] = await Promise.all([getJson(page, path), getJson(page, sequencePath)]);
    const liveFrames = [rank(first), rank(omitted), rank(next, true), rank(child)];
    const liveOrder = await page.request.patch(sequencePath, { data: { draftScope, expectedVersion: sequence.version, frames: liveFrames } });
    expect(liveOrder.status()).toBe(200);
    expect((await liveOrder.json()).sequence.frames).toEqual(liveFrames);
    const appearance = await page.request.patch(`${path}/appearance`, { data: { draftScope, background: 'night' } });
    expect(appearance.status()).toBe(200);

    const sockets = [];
    const writes = [];
    let observingReplay = false;
    page.on('request', request => {
      const target = new URL(request.url()).pathname;
      if (observingReplay && target.startsWith('/api/') && writeMethods.has(request.method())) writes.push(`${request.method()} ${target}`);
    });
    page.on('websocket', socket => {
      sockets.push(new URL(socket.url()).pathname);
      socket.on('framesent', ({ payload }) => {
        if (!observingReplay) return;
        const { type } = JSON.parse(payload.toString());
        if (liveOperations.has(type)) writes.push(type);
      });
    });

    await page.bringToFront();
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(page.locator('#board-app .monapp-canvas')).toHaveCSS('background-color', night);
    await openBoardSearch(page);
    await page.locator('.outline-list').getByRole('button', { name: /^B · Analyse figée/ }).click();
    await showObjectProperties(page);
    const editableLabel = page.getByRole('textbox', { name: 'Texte', exact: true });
    const currentTitle = 'B · Analyse actuelle';
    await editableLabel.fill(currentTitle);
    await editableLabel.blur();
    await expect.poll(async () => (await getJson(page, path)).objects.find(object => object.id === next.id).text).toBe(currentTitle);
    const live = await getJson(page, path);
    expect(sockets).toEqual([`${path}/live`]);

    await openBoardHistory(page);
    const opener = button(page, `Aperçu de la version ${versionName}`);
    observingReplay = true;
    await opener.click();
    const preview = page.getByRole('dialog', { name: versionName, exact: true });
    const previewCanvas = preview.getByRole('region', { name: 'Canevas de la version', exact: true }).locator('.monapp-canvas');
    const replay = preview.getByRole('group', { name: 'Lecture de la version', exact: true });
    const firstScreen = replay.getByText(`Zone 1 sur 2 · ${next.text}`, { exact: true });
    const secondScreen = replay.getByText(`Zone 2 sur 2 · ${first.text}`, { exact: true });
    await expect(button(replay, 'Lire les zones')).toBeVisible();
    await expect(button(preview, next.text)).toBeVisible();
    await expect(preview.getByText(currentTitle, { exact: true })).toHaveCount(0);

    await page.clock.install();
    await button(replay, 'Lire les zones').click();
    await expect(firstScreen).toBeVisible();
    await expect(previewCanvas).toHaveCSS('background-color', sand);
    await button(replay, 'Mettre en pause').click();
    await page.clock.runFor(5_100);
    await expect(firstScreen).toBeVisible();
    await expect(secondScreen).toHaveCount(0);
    await button(replay, 'Reprendre la lecture').click();
    await page.clock.runFor(5_100);
    await expect(secondScreen).toBeVisible();
    await expect(button(replay, 'Relire les zones')).toBeVisible();

    await button(replay, 'Zone précédente').press('ArrowLeft');
    await expect(firstScreen).toBeVisible();
    await button(replay, 'Zone suivante').press('ArrowRight');
    await expect(secondScreen).toBeVisible();
    await button(replay, 'Zone précédente').press('Home');
    await expect(firstScreen).toBeVisible();
    await button(replay, 'Zone suivante').press('End');
    await expect(secondScreen).toBeVisible();
    await button(replay, 'Relire les zones').click();
    await expect(firstScreen).toBeVisible();
    await button(preview, 'Fermer').click();
    await expect(opener).toBeFocused();

    expect(sockets).toEqual([`${path}/live`]);
    expect(writes).toEqual([]);
    const [after, orderAfter, appearanceAfter] = await Promise.all([getJson(page, path), getJson(page, sequencePath), getJson(page, `${path}/appearance`)]);
    expect(after.revision).toBe(live.revision);
    expect(after.objects).toEqual(live.objects);
    expect(orderAfter.sequence.frames).toEqual(liveFrames);
    expect(appearanceAfter.background).toBe('night');
  } finally { await readerContext.close(); }
});
