import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup, expectedDownloadFilename } from './support.mjs';

test.use({ serviceWorkers: 'block', acceptDownloads: true });

const heading = 'Fichiers du tableau';
const fileName = 'Plan de recette — équipe.txt';
const bytes = Buffer.from('Équipe de recette\nVérifier la restauration du fichier.\n', 'utf8');
const button = (view, name) => view.getByRole('button', { name, exact: true });
const responseIs = (response, method, path) => response.request().method() === method && new URL(response.url()).pathname === path;

async function openFiles(view, boardId) {
  await view.goto(`/?board=${boardId}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
  await button(view, 'Options du tableau').click();
  await showBoardOptionsGroup(view, 'Insérer et importer');
  await button(view, heading).click();
  const dialog = view.getByRole('dialog', { name: heading, exact: true });
  await expect(dialog.getByText('Aucun fichier sur ce tableau.', { exact: true })).toBeVisible();
  return dialog;
}

test('board attachments retry, download, retire and restore across an owner and reader', async ({ browserName, page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, serviceWorkers: 'block', acceptDownloads: true });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Nora'), registerByApi(reader, 'Camille')]);
    const boardId = await createBoardByApi(page, 'Dossier de recette');
    const boardPath = `/api/boards/${boardId}`;
    const filesPath = `${boardPath}/attachments`;
    await grantByApi(page, boardId, readerEmail, 'viewer');
    const before = await (await page.request.get(boardPath)).json();
    const { user: ownerAccount } = await (await page.request.get('/api/auth/me')).json();
    const { user: readerAccount } = await (await reader.request.get('/api/auth/me')).json();
    const ownerHeaders = { 'X-Canevif-Account': ownerAccount.id };
    const readerHeaders = { 'X-Canevif-Account': readerAccount.id };
    const [ownerFiles, readerFiles] = await Promise.all([openFiles(page, boardId), openFiles(reader, boardId)]);
    const picker = ownerFiles.getByLabel('Ajouter un fichier', { exact: true });
    const ownerAvailable = ownerFiles.getByRole('region', { name: 'Fichiers disponibles', exact: true });
    const removed = ownerFiles.getByRole('region', { name: 'Fichiers retirés', exact: true });
    const readerAvailable = readerFiles.getByRole('region', { name: 'Fichiers disponibles', exact: true });
    const readerDownload = button(readerAvailable, `Télécharger ${fileName}`);
    const remove = button(ownerAvailable, `Retirer ${fileName}`);
    await expect(readerFiles.getByLabel('Ajouter un fichier', { exact: true })).toHaveCount(0);
    await expect(readerFiles.getByRole('region', { name: 'Fichiers retirés', exact: true })).toHaveCount(0);

    const attempted = [];
    let committedStatus;
    await page.route(url => url.pathname.startsWith(`${filesPath}/`), async route => {
      if (route.request().method() !== 'PUT') return route.continue();
      attempted.push(new URL(route.request().url()).pathname);
      if (attempted.length > 1) return route.continue();
      // Hold back the first successful receipt after the server commits the file.
      const committed = await route.fetch({ postData: bytes });
      committedStatus = committed.status();
      await route.abort('failed');
    });
    await picker.setInputFiles({ name: fileName, mimeType: 'text/plain', buffer: bytes });
    await button(ownerFiles, 'Ajouter le fichier').click();
    const retry = button(ownerFiles, 'Réessayer l’envoi');
    await expect(retry).toBeEnabled();
    await expect(ownerFiles.getByRole('alert')).toContainText('Le transfert du fichier a échoué.');
    await expect(readerDownload).toBeVisible();
    expect(committedStatus).toBe(201);
    expect(attempted).toHaveLength(1);
    const filePath = attempted[0];
    expect(filePath.slice(filesPath.length + 1)).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u);

    const [replayed] = await Promise.all([page.waitForResponse(response => responseIs(response, 'PUT', filePath)), retry.click()]);
    expect(replayed.status()).toBe(200);
    const listAfterReplay = await page.request.get(filesPath, { headers: ownerHeaders });
    expect(listAfterReplay.status()).toBe(200);
    expect(await listAfterReplay.json()).toMatchObject({ files: [{ id: filePath.split('/').at(-1), name: fileName, byteLength: bytes.length, version: 1 }] });
    expect(attempted).toEqual([filePath, filePath]);
    await expect(ownerAvailable.getByText(fileName, { exact: true })).toHaveCount(1);
    await expect(readerAvailable.getByText(fileName, { exact: true })).toHaveCount(1);

    const [download, transport] = await Promise.all([
      reader.waitForEvent('download'), reader.waitForResponse(response => responseIs(response, 'GET', filePath)), readerDownload.click(),
    ]);
    expect(transport.status()).toBe(200);
    expect(transport.headers()['content-type']).toBe('application/octet-stream');
    expect(transport.headers()['content-disposition']).toMatch(/^attachment;/u);
    expect(transport.headers()['cache-control']).toBe('no-store');
    expect(download.suggestedFilename()).toBe(expectedDownloadFilename(fileName, browserName));
    expect(await readFile(await download.path())).toEqual(bytes);
    await expect(button(readerAvailable, `Retirer ${fileName}`)).toHaveCount(0);
    const forbidden = await reader.request.delete(filePath, { headers: { ...readerHeaders, 'If-Match': '"1"' } });
    expect(forbidden.status()).toBe(403);

    await remove.click();
    const cancel = button(ownerFiles, 'Annuler le retrait');
    await expect(cancel).toBeFocused();
    await cancel.click();
    await expect(remove).toBeFocused();
    await expect(readerDownload).toBeVisible();
    await remove.click();
    await button(ownerFiles, 'Confirmer le retrait').click();
    const restore = button(removed, `Restaurer ${fileName}`);
    await expect(restore).toBeVisible();
    await expect(removed.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/u);
    await expect(readerDownload).toHaveCount(0);
    expect((await reader.request.get(filePath, { headers: readerHeaders })).status()).toBe(404);
    const hidden = await reader.request.get(filesPath, { headers: readerHeaders });
    expect(hidden.status()).toBe(200);
    expect(await hidden.json()).toMatchObject({ files: [], deleted: [] });

    await restore.click();
    await expect(restore).toHaveCount(0);
    await expect(readerDownload).toBeVisible();
    const restored = await reader.request.get(filePath, { headers: readerHeaders });
    expect(restored.status()).toBe(200);
    expect(await restored.body()).toEqual(bytes);
    const after = await (await page.request.get(boardPath)).json();
    expect(after.revision).toBe(before.revision);
    expect(after.objects).toEqual(before.objects);
  } finally {
    await readerContext.close();
  }
});
