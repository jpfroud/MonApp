import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openBoardHistory, registerByApi, openBoardSearch, showObjectProperties } from './support.mjs';

const button = (container, name) => container.getByRole('button', { name, exact: true });
const unavailable = 'Cette relecture partagée n’est plus accessible.';

async function readJson(view, path, options) {
  const response = await view.request.get(path, options);
  expect(response.status()).toBe(200);
  return response.json();
}

async function memberHeaders(view) {
  const { user } = await readJson(view, '/api/auth/me');
  return { headers: { 'X-MonApp-Account': user.id } };
}

async function share(preview) {
  await button(preview, 'Créer un lien de relecture').click();
  const confirmation = preview.getByRole('group', { name: 'Confirmer le partage de la relecture', exact: true });
  await expect(confirmation.getByText('Les membres du tableau pourront voir tous les objets historiques de cette version.', { exact: true })).toBeVisible();
  await button(confirmation, 'Confirmer le partage').click();
  await expect(preview.getByText('Lien de relecture créé.', { exact: true })).toBeVisible();
  return preview.getByRole('textbox', { name: 'Lien de relecture', exact: true }).inputValue();
}

test('an owner shares a historical replay with a reader and can revoke the open replay without changing the board', async ({ page, browser, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Iris Responsable'), registerByApi(reader, 'Noé Lecteur')]);
    const frameTitle = 'Cadrage historique';
    const liveTitle = 'Cadrage actuel';
    const frame = { id: randomUUID(), type: 'frame', text: frameTitle, x: 0, y: 0, w: 370, h: 250 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Revue à partager', objects: [frame] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const boardPath = `/api/boards/${board.id}`;
    const replaysPath = `${boardPath}/replays`;
    const name = 'Cadrage avant les corrections';
    const saved = await page.request.post(`${boardPath}/versions`, { data: { name } });
    expect(saved.status()).toBe(201);
    const { version } = await saved.json();
    const privatePath = `${boardPath}/versions/${version.id}`;
    await grantByApi(page, board.id, email, 'viewer');
    const [ownerPin, readerPin] = await Promise.all([memberHeaders(page), memberHeaders(reader)]);

    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        async writeText(text) { window.copiedReplayLink = text; },
      } });
    });
    await page.bringToFront();
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await openBoardSearch(page);
    await page.locator('.outline-list').getByRole('button', { name: /^Cadrage historique/ }).click();
    await showObjectProperties(page);
    const label = page.getByRole('textbox', { name: 'Texte', exact: true });
    await label.fill(liveTitle);
    await label.blur();
    await expect.poll(async () => (await readJson(page, boardPath)).objects.find(object => object.id === frame.id)?.text).toBe(liveTitle);
    const beforeShare = await readJson(page, boardPath);

    await openBoardHistory(page);
    await button(page, `Aperçu de la version ${name}`).click();
    const preview = page.getByRole('dialog', { name, exact: true });
    await preview.getByText('Partager la relecture', { exact: true }).click();
    await button(preview, 'Créer un lien de relecture').click();
    const confirmation = preview.getByRole('group', { name: 'Confirmer le partage de la relecture', exact: true });
    await expect(confirmation).toBeVisible();
    expect((await readJson(page, replaysPath, ownerPin)).replays).toEqual([]);
    await button(confirmation, 'Annuler').click();
    const link = await share(preview);
    await button(preview, 'Copier le lien de relecture').click();
    await expect(preview.getByText('Lien de relecture copié.', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.copiedReplayLink)).toBe(link);
    const [{ id: replayId }] = (await readJson(page, replaysPath, ownerPin)).replays;
    expect(link).toBe(new URL(`/?board=${board.id}#replay=${replayId}`, baseURL).href);
    const replayPath = `${replaysPath}/${replayId}`;

    const metadataStatuses = [];
    reader.on('response', response => {
      const url = new URL(response.url());
      if (url.pathname === replayPath && url.search === '?metadata=1' && response.request().method() === 'GET') metadataStatuses.push(response.status());
    });
    await reader.bringToFront();
    await reader.goto(link);
    const shared = reader.getByRole('dialog', { name: 'Parcours partagé', exact: true });
    const stage = shared.getByRole('region', { name: 'Canevas de la version', exact: true });
    const playback = shared.getByRole('group', { name: 'Lecture de la version', exact: true });
    await button(playback, 'Lire les zones').click();
    await expect(playback.getByText(`Zone 1 sur 1 · ${frameTitle}`, { exact: true })).toBeVisible();
    await expect(stage.getByTestId('board-canvas')).toBeVisible();
    await expect(button(shared, frameTitle)).toBeVisible();
    await expect(shared.getByText(liveTitle, { exact: true })).toHaveCount(0);
    await expect(button(shared, 'Restaurer en copie privée')).toHaveCount(0);
    await expect(shared.getByRole('region', { name: 'Comparaison avec le tableau actuel', exact: true })).toHaveCount(0);
    expect((await reader.request.get(privatePath, readerPin)).status()).toBe(403);
    expect((await readJson(reader, boardPath)).board.role).toBe('viewer');

    await page.bringToFront();
    await button(preview, 'Retirer le lien de relecture').click();
    await button(preview, 'Confirmer le retrait').click();
    await expect(preview.getByText('Lien de relecture retiré.', { exact: true })).toBeVisible();
    await reader.bringToFront();
    await reader.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => metadataStatuses, { timeout: 12_000 }).toContain(404);
    const alert = shared.getByRole('alert');
    await expect(alert).toContainText(unavailable);
    await expect(stage).toHaveCount(0);
    await expect(playback).toHaveCount(0);
    await expect(button(shared, frameTitle)).toHaveCount(0);

    await page.bringToFront();
    const replacement = await share(preview);
    expect(replacement).not.toBe(link);
    const [{ id: replacementId }] = (await readJson(page, replaysPath, ownerPin)).replays;
    expect(replacement).toBe(new URL(`/?board=${board.id}#replay=${replacementId}`, baseURL).href);
    expect(await readJson(reader, `${replaysPath}/${replacementId}?metadata=1`, readerPin)).toEqual({ replay: expect.objectContaining({ id: replacementId, versionId: version.id }) });
    expect((await reader.request.get(replayPath, readerPin)).status()).toBe(404);
    await reader.bringToFront();
    await reader.reload();
    await expect(alert).toContainText(unavailable);
    await expect(stage).toHaveCount(0);
    expect((await reader.request.get(privatePath, readerPin)).status()).toBe(403);

    const after = await readJson(page, boardPath);
    expect(after.revision).toBe(beforeShare.revision);
    expect(after.objects).toEqual(beforeShare.objects);
  } finally { await readerContext.close(); }
});
