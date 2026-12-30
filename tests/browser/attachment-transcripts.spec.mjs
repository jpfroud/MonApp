import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup, expectedDownloadFilename } from './support.mjs';

test.use({ serviceWorkers: 'block', acceptDownloads: true });

const clipName = 'Démonstration de recette.webm';
const button = (view, name) => view.getByRole('button', { name, exact: true });

async function readAccount(page) {
  return (await (await page.request.get('/api/auth/me')).json()).user;
}

async function writerHeaders(page, path) {
  const [account, board] = await Promise.all([readAccount(page), page.request.get(path).then(response => response.json())]);
  return { 'X-Canevif-Account': account.id, 'X-Canevif-Draft-Scope': board.draftScope };
}

async function openPlayer(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Insérer et importer');
  await button(page, 'Fichiers du tableau').click();
  const dialog = page.getByRole('dialog', { name: 'Fichiers du tableau', exact: true });
  await button(dialog, `Lire ${clipName}`).click();
  const preview = dialog.getByRole('region', { name: `Aperçu de ${clipName}`, exact: true });
  await expect(preview.locator('video')).toBeVisible();
  return preview;
}

test('editors review a concurrent caption before publishing and readers receive or lose its track live', async ({ browserName, page, browser, baseURL }) => {
  const [readerContext, editorContext] = await Promise.all([
    browser.newContext({ baseURL, serviceWorkers: 'block', acceptDownloads: true }),
    browser.newContext({ baseURL, serviceWorkers: 'block' }),
  ]);
  try {
    const [reader, editor] = await Promise.all([readerContext.newPage(), editorContext.newPage()]);
    const [, readerEmail, editorEmail] = await Promise.all([
      registerByApi(page, 'Éditrice du sous-titre'), registerByApi(reader, 'Lectrice du sous-titre'), registerByApi(editor, 'Second éditeur'),
    ]);
    const boardId = await createBoardByApi(page, 'Recette de sous-titres');
    const path = `/api/boards/${boardId}`;
    await grantByApi(page, boardId, readerEmail, 'viewer');
    await grantByApi(page, boardId, editorEmail, 'editor');
    const [ownerHeaders, editorHeaders] = await Promise.all([writerHeaders(page, path), writerHeaders(editor, path)]);
    const id = randomUUID();
    const clip = await readFile(new URL('../support/short-board-clip.webm', import.meta.url));
    const upload = await page.request.put(`${path}/attachments/${id}`, { data: clip, headers: {
      ...ownerHeaders, 'Content-Type': 'application/octet-stream', 'X-Canevif-File-Name': encodeURIComponent(clipName),
    } });
    expect(upload.status()).toBe(201);
    const captions = `${path}/attachment-transcripts/${id}`;
    const cue = text => ({ startMs: 0, endMs: 450, text });
    const publish = (actor, headers, expectedVersion, text) => actor.request.put(captions, {
      headers: { ...headers, 'If-Match': '"1"' }, data: { expectedVersion, cues: [cue(text)] },
    });
    const first = await publish(page, ownerHeaders, null, 'Passage initial');
    expect(first.status()).toBe(200);
    const { transcript: initial } = await first.json();
    const authorVideo = await openPlayer(page, boardId);
    const readerVideo = await openPlayer(reader, boardId);
    const liveCaptions = readerVideo.getByRole('list', { name: 'Sous-titres publiés', exact: true });
    await expect(liveCaptions).toContainText('Passage initial');
    await expect(readerVideo.locator('track')).toHaveAttribute('srclang', 'fr');
    await expect(readerVideo.locator('track')).toHaveAttribute('src', /^blob:/u);
    await expect(button(readerVideo, 'Corriger et publier')).toHaveCount(0);

    await button(authorVideo, 'Corriger et publier').click();
    const field = authorVideo.getByRole('textbox', { name: 'Passage 1 · 00:00' });
    await expect(field).toBeFocused();
    await field.fill('Passage relu & validé');
    const concurrent = await publish(editor, editorHeaders, initial.version, 'Correction concurrente');
    expect(concurrent.status()).toBe(200);
    await expect(liveCaptions).toContainText('Correction concurrente');
    await expect(authorVideo.getByText('Les sous-titres publiés ont changé.', { exact: false })).toBeVisible();
    const submit = button(authorVideo, 'Publier les sous-titres');
    await expect(submit).toBeDisabled();
    await expect(field).toHaveValue('Passage relu & validé');
    await button(authorVideo, 'Conserver mon texte pour la nouvelle version').click();
    let droppedReceipt;
    await page.route(url => url.pathname === captions, async route => {
      if (route.request().method() !== 'PUT') return route.continue();
      const committed = await route.fetch();
      droppedReceipt = committed.status();
      await route.abort('failed');
    });
    await submit.click();
    await expect(authorVideo.getByText('Sous-titres publiés.', { exact: true })).toBeVisible();
    expect(droppedReceipt).toBe(200);
    await expect(liveCaptions).toContainText('Passage relu & validé');
    const [download] = await Promise.all([reader.waitForEvent('download'), button(readerVideo, 'Télécharger les sous-titres').click()]);
    expect(download.suggestedFilename()).toBe(expectedDownloadFilename('Démonstration de recette.vtt', browserName));
    expect(await readFile(await download.path(), 'utf8')).toBe('WEBVTT\n\n00:00:00.000 --> 00:00:00.450\nPassage relu &amp; validé\n\n');

    const recovery = Promise.withResolvers();
    let retrying = false;
    await reader.route(url => url.pathname === captions, async route => {
      if (!retrying) return route.fulfill({ status: 503, json: { code: 'recipe_temporary_unavailable' } });
      if (await recovery.promise) return route.continue();
      return route.abort();
    });
    await button(authorVideo, 'Retirer les sous-titres').click();
    await expect(button(authorVideo, 'Annuler le retrait')).toBeFocused();
    await button(authorVideo, 'Confirmer le retrait des sous-titres').click();
    await expect(authorVideo.getByText('Sous-titres retirés.', { exact: true })).toBeVisible();
    await expect(readerVideo.getByText('Les sous-titres sont indisponibles.', { exact: true })).toBeVisible();
    let retryClicked = false;
    try {
      // Keep polling or focus reads from dismissing the retry button during the click.
      retrying = true;
      await button(readerVideo, 'Réessayer la lecture').click();
      retryClicked = true;
    } finally {
      recovery.resolve(retryClicked);
    }
    await expect(liveCaptions).toHaveCount(0);
    await expect(readerVideo.locator('track')).toHaveCount(0);
    await expect(readerVideo.locator('video')).toBeVisible();

    await reader.route(url => url.pathname === captions, route => route.fulfill({ status: 403, json: { code: 'forbidden' } }));
    expect((await publish(page, ownerHeaders, null, 'Nouvelle diffusion')).status()).toBe(200);
    await expect(readerVideo).toHaveCount(0);
  } finally {
    await Promise.all([readerContext.close(), editorContext.close()]);
  }
});

test('un fichier change ailleurs : la liste se relit sans pousser les boutons sous la souris', async ({ page }) => {
  await registerByApi(page, 'Éditrice des boutons');
  const boardId = await createBoardByApi(page, 'Boutons immobiles');
  const path = `/api/boards/${boardId}`, headers = await writerHeaders(page, path), clip = await readFile(new URL('../support/short-board-clip.webm', import.meta.url));
  const add = async name => expect((await page.request.put(`${path}/attachments/${randomUUID()}`, { data: clip, headers: {
    ...headers, 'Content-Type': 'application/octet-stream', 'X-Canevif-File-Name': encodeURIComponent(name) } })).status()).toBe(201);
  await add(clipName);
  const video = await openPlayer(page, boardId), close = button(video, 'Fermer l’aperçu'), before = await close.boundingBox();
  const asked = Promise.withResolvers(), answer = Promise.withResolvers();
  await page.route(url => url.pathname === `${path}/attachments`, async route => { asked.resolve(); await answer.promise; await route.continue(); });
  await add('Autre vidéo.webm');
  await asked.promise;
  // La lecture est en route : rien ne doit avoir bougé, sinon un clic tombe à côté.
  await page.evaluate(() => new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
  expect(await close.boundingBox()).toEqual(before);
  answer.resolve();
  await expect(page.getByText('Autre vidéo.webm', { exact: true })).toBeVisible();
  expect(await close.boundingBox()).toEqual(before);
});
