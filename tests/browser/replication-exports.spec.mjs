import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { decodeBoardDocument } from '../../server/board-document.mjs';
import { contextCommand, expectedDownloadFilename, openCommandPalette, registerByApi, openExport, showBoardOptionsGroup, showObjectProperties, undoReady } from './support.mjs';

test.use({ serviceWorkers: 'block', acceptDownloads: true });

const boardName = 'Atelier de diffusion';
const marker = 'Repère du tableau classifié';
const documentTitle = 'Compte rendu éditable';
const copyType = 'application/x-canevif-selection';
const svgCommand = 'Exporter en SVG';
const csvCommand = 'Exporter en CSV';
const jpegCommand = 'Exporter la zone en JPEG';
const exportNotice = 'La classification réserve les exports au propriétaire du tableau.';
const copyNotice = 'La classification réserve la copie du contenu au propriétaire du tableau.';
const button = (view, name) => view.getByRole('button', { name, exact: true });
const palette = view => view.getByRole('dialog', { name: 'Actions', exact: true });
const query = dialog => dialog.getByRole('searchbox', { name: 'Rechercher une action', exact: true });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function openBoard(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function clipboard(target, action, entries) {
  return target.evaluate((element, { action, entries }) => {
    const data = new DataTransfer();
    entries.forEach(([type, value]) => data.setData(type, value));
    const event = new ClipboardEvent(action, { bubbles: true, cancelable: true });
    // Firefox does not always preserve the supplied data on a synthetic ClipboardEvent.
    Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
    return { handled: event.defaultPrevented, content: Array.from(data.types, type => [type, data.getData(type)]) };
  }, { action, entries });
}

test('classification changes cancel in-flight SVG, CSV and frame JPEG exports while editing stays available', async ({ page, browser, baseURL, browserName }) => {
  test.setTimeout(150_000);
  const editorContext = await browser.newContext({ baseURL, serviceWorkers: 'block', acceptDownloads: true });
  const releaseModule = Promise.withResolvers();
  const releaseRetriedModule = Promise.withResolvers();
  try {
    const editor = await editorContext.newPage();
    const editorDownloads = [];
    editor.on('download', download => editorDownloads.push(download.suggestedFilename()));
    await Promise.all([registerByApi(page, 'Nora Diffusion'), registerByApi(editor, 'Camille Édition')]);
    const { user: ownerAccount } = await json(await page.request.get('/api/auth/me'));
    const { user: editorAccount } = await json(await editor.request.get('/api/auth/me'));
    const headers = { 'X-Canevif-Account': ownerAccount.id };
    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Organisation de la diffusion' } }), 201);
    const organizationPath = `/api/organizations/${organization.id}`;
    const adminPath = `${organizationPath}/classification`;
    const { space } = await json(await page.request.post(`${organizationPath}/spaces`, { data: { name: 'Espace des rapports' } }), 201);
    const { token } = await json(await page.request.post(`${organizationPath}/invites`), 201);
    await json(await editor.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put(`/api/spaces/${space.id}/members/${editorAccount.id}`, { data: { role: 'editor' } }));

    const level = { id: 'controlled', name: 'Diffusion ciblée', description: '', color: 'amber', guidelineUrl: null };
    const saveCatalog = async (expectedVersion, label) => (await json(await page.request.put(adminPath, {
      headers, data: { expectedVersion, catalog: { labels: [label], defaultId: level.id } },
    }))).state;
    const publishCatalog = async expectedVersion => (await json(await page.request.post(`${adminPath}/publish`, {
      headers, data: { expectedVersion },
    }))).state;
    const initialDraft = await saveCatalog(0, level);
    const initialCatalog = await publishCatalog(initialDraft.version);
    const { board } = await json(await page.request.post('/api/boards', { data: { name: boardName, spaceId: space.id } }), 201);
    const boardPath = `/api/boards/${board.id}`;
    const snapshot = async () => json(await editor.request.get(boardPath));
    expect((await snapshot()).board).toMatchObject({ role: 'editor', classification: { id: level.id } });
    await Promise.all([openBoard(page, board.id), openBoard(editor, board.id)]);

    const canvas = editor.getByTestId('board-canvas');
    const pasted = await clipboard(canvas, 'paste', [['text/plain', marker]]);
    expect(pasted.handled).toBe(true);
    await expect.poll(async () => (await snapshot()).objects).toMatchObject([{ type: 'text', text: marker }]);
    const pastedProperties = await showObjectProperties(editor);
    await expect(pastedProperties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(marker);
    // Le texte collé prend ensuite la hauteur de ses lignes, dans une seconde écriture.
    await undoReady(editor);
    const before = await snapshot();
    await canvas.press('ControlOrMeta+a');
    const unrestrictedCopy = await clipboard(canvas, 'copy', []);
    expect(unrestrictedCopy.handled).toBe(true);
    expect(unrestrictedCopy.content.find(([kind]) => kind === copyType)?.[1]).toContain(marker);

    const isSvgModule = url => url.origin === new URL(baseURL).origin && /^\/assets\/board-svg-[\w-]+\.js$/u.test(url.pathname);
    const held = Promise.withResolvers();
    await editorContext.route(isSvgModule, async route => {
      held.resolve(route.request().url());
      await releaseModule.promise;
      await route.continue();
    });
    await canvas.press('Shift+F10');
    const imageCommand = await contextCommand(editor.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Image PNG');
    await expect(imageCommand).toBeVisible();
    const [started] = await Promise.all([
      editor.waitForRequest(request => isSvgModule(new URL(request.url()))),
      editor.getByRole('menuitem', { name: 'Image SVG', exact: true }).click(),
    ]);
    expect(await held.promise).toBe(started.url());
    expect(editorDownloads).toEqual([]);

    const restrictedDraft = await saveCatalog(initialCatalog.version, { ...level, restrictReplication: true });
    const restrictedCatalog = await publishCatalog(restrictedDraft.version);
    expect(restrictedCatalog.published.labels[0].restrictReplication).toBe(true);
    await button(editor, 'Options du tableau').click();
    await showBoardOptionsGroup(editor, 'Exporter');
    await expect(editor.getByText('Exports réservés au propriétaire du tableau.', { exact: true })).toBeVisible();
    await expect(editor.getByRole('button', { name: /^Exporter\s/u })).toHaveCount(0);
    const moduleResponse = editor.waitForResponse(response => response.url() === started.url());
    releaseModule.resolve();
    const [moduleLoaded] = await Promise.all([moduleResponse, expect(editor.getByText(exportNotice, { exact: true })).toBeVisible()]);
    expect(moduleLoaded.status()).toBe(200);
    expect(editorDownloads).toEqual([]);

    await editor.keyboard.press('Escape');
    await editor.keyboard.press('Escape');
    await expect(editor.locator('#board-options-panel')).toHaveCount(0);
    await openCommandPalette(editor);
    const editorPalette = palette(editor);
    await query(editorPalette).fill('Exporter');
    await expect(editorPalette.getByText('Aucune action correspondante.', { exact: true })).toBeVisible();
    await expect(editorPalette.getByRole('button', { name: /^Exporter\s/u })).toHaveCount(0);
    await button(editorPalette, 'Fermer').click();

    await canvas.press('ControlOrMeta+a');
    await canvas.evaluate(element => {
      window.addEventListener('copy', event => {
        if (!event.isTrusted) return;
        element.dataset.replicationNativeCopy = event.defaultPrevented ? 'blocked' : 'allowed';
        // A failing test must not write the synthetic fixture content to the system clipboard.
        event.preventDefault();
      }, { once: true });
    });
    await canvas.press('ControlOrMeta+c');
    const native = await canvas.getAttribute('data-replication-native-copy');
    if (native !== null) expect(native).toBe('blocked');
    // Exercise both buffer types deterministically when a headless engine suppresses its native clipboard event.
    const existing = [['text/plain', 'Texte déjà présent'], [copyType, 'Sélection déjà présente']];
    for (const action of ['copy', 'cut']) {
      expect(await clipboard(canvas, action, existing)).toEqual({ handled: true, content: existing });
      await expect(editor.getByText(copyNotice, { exact: true })).toBeVisible();
    }
    expect(await snapshot()).toMatchObject({ revision: before.revision, objects: before.objects });

    await canvas.press('ControlOrMeta+k');
    await query(editorPalette).fill('Document');
    await button(editorPalette, 'Document').click();
    const bounds = await canvas.boundingBox();
    expect(bounds).toBeTruthy();
    await canvas.click({ position: { x: Math.round(bounds.width * .22), y: Math.round(bounds.height * .23) } });
    const document = editor.getByRole('dialog', { name: 'Document', exact: true });
    await document.getByRole('textbox', { name: 'Titre du document', exact: true }).fill(documentTitle);
    await expect(button(document, 'Enregistrer le document')).toBeEnabled();
    await expect(button(document, 'Exporter en Markdown')).toBeDisabled();
    await button(document, 'Enregistrer le document').click();
    await expect(document).toHaveCount(0);
    await expect.poll(async () => {
      const { objects } = await snapshot();
      return decodeBoardDocument(objects.find(object => object.type === 'document')?.text)?.title;
    }).toBe(documentTitle);
    expect((await snapshot()).objects).toEqual(expect.arrayContaining(before.objects));

    await button(page, 'Options du tableau').click();
    await openExport(page, svgCommand);
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, svgCommand).click()]);
    expect(download.suggestedFilename()).toBe(expectedDownloadFilename(`${boardName}.svg`, browserName));
    const svg = await readFile(await download.path(), 'utf8');
    expect(svg).toContain('<svg');
    const labels = await page.evaluate(source => {
      const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
      return [...doc.querySelectorAll('text')].map(label => {
        const lines = [...label.querySelectorAll('tspan')];
        return lines.length ? lines.map(line => line.textContent).join(' ') : label.textContent;
      });
    }, svg);
    expect(labels).toContain(marker);
    expect(editorDownloads).toEqual([]);

    await editorContext.unroute(isSvgModule);
    const allowedDraft = await saveCatalog(restrictedCatalog.version, level);
    const allowedCatalog = await publishCatalog(allowedDraft.version);
    const notePosition = { x: Math.round(bounds.width * .4), y: Math.round(bounds.height * .78) };
    await canvas.dblclick({ position: notePosition });
    const labelEditor = editor.getByTestId('canvas-text-editor');
    await labelEditor.fill('Note de diffusion');
    await labelEditor.press('Control+Enter');
    await expect.poll(async () => (await snapshot()).objects.some(object => object.type === 'sticky' && object.text === 'Note de diffusion')).toBe(true);
    const openNoteMenu = () => canvas.click({ button: 'right', position: { x: notePosition.x + 45, y: notePosition.y + 35 } });
    const noteMenu = editor.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    const isCsvModule = url => url.origin === new URL(baseURL).origin && /^\/assets\/board-text-csv-[\w-]+\.js$/u.test(url.pathname);
    const retryHeld = Promise.withResolvers();
    await editorContext.route(isCsvModule, async route => {
      retryHeld.resolve(route.request().url());
      await releaseRetriedModule.promise;
      await route.continue();
    });
    await openNoteMenu();
    const noteExport = await contextCommand(noteMenu, 'Post-it en CSV');
    await expect(noteExport).toBeEnabled();
    const [retryStarted] = await Promise.all([
      editor.waitForRequest(request => isCsvModule(new URL(request.url())), { timeout: 12_000 }),
      noteExport.click(),
    ]);
    const retryUrl = await retryHeld.promise;
    expect(retryUrl).toBe(retryStarted.url());

    const secondRestrictedDraft = await saveCatalog(allowedCatalog.version, { ...level, restrictReplication: true });
    const secondRestricted = await publishCatalog(secondRestrictedDraft.version);
    await openNoteMenu();
    await expect(noteMenu).toBeVisible();
    await expect(await contextCommand(noteMenu, 'Post-it en CSV')).toHaveCount(0);
    await editor.keyboard.press('Escape');
    await button(editor, 'Options du tableau').click();
    await showBoardOptionsGroup(editor, 'Exporter');
    await expect(editor.getByText('Exports réservés au propriétaire du tableau.', { exact: true })).toBeVisible();
    const secondAllowedDraft = await saveCatalog(secondRestricted.version, level);
    const secondAllowed = await publishCatalog(secondAllowedDraft.version);
    await expect(editor.getByText('Exports réservés au propriétaire du tableau.', { exact: true })).toHaveCount(0);
    await openExport(editor, csvCommand);

    const retryResponse = editor.waitForResponse(response => response.url() === retryUrl);
    releaseRetriedModule.resolve();
    const [retryLoaded] = await Promise.all([retryResponse, expect(editor.getByText(
      'Les droits ont changé pendant cet export. Relancez-le pour utiliser les droits actuels.', { exact: true },
    )).toBeVisible()]);
    expect(retryLoaded.status()).toBe(200);
    expect(editorDownloads).toEqual([]);

    const [fresh] = await Promise.all([editor.waitForEvent('download'), button(editor, csvCommand).click()]);
    expect(fresh.suggestedFilename()).toBe(expectedDownloadFilename(`${boardName}.csv`, browserName));
    expect(await readFile(await fresh.path(), 'utf8')).toContain(marker);

    const frame = { id: 'fixture-jpeg-frame', type: 'frame', text: 'Zone de diffusion', x: -120, y: -80, w: 240, h: 160 };
    const pastedFrame = await clipboard(canvas, 'paste', [[copyType, `Canevif/1\n${JSON.stringify([frame])}`]]);
    expect(pastedFrame.handled).toBe(true);
    await expect.poll(async () => (await snapshot()).objects.some(object => object.type === 'frame' && object.text === frame.text)).toBe(true);
    const beforeFrameExport = await snapshot();
    const beforeDownloads = [...editorDownloads];
    const properties = await showObjectProperties(editor, 'Exporter la zone');
    const frameExport = button(properties, jpegCommand);
    await expect(frameExport).toBeEnabled();
    await editor.evaluate(() => {
      const toBlob = HTMLCanvasElement.prototype.toBlob;
      window.releaseFrameJpeg = undefined;
      HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
        if (type !== 'image/jpeg') return toBlob.call(this, callback, type, quality);
        return toBlob.call(this, blob => {
          window.releaseFrameJpeg = () => {
            HTMLCanvasElement.prototype.toBlob = toBlob;
            callback(blob);
          };
        }, type, quality);
      };
    });
    await frameExport.click();
    await expect.poll(() => editor.evaluate(() => typeof window.releaseFrameJpeg)).toBe('function');
    const thirdRestrictedDraft = await saveCatalog(secondAllowed.version, { ...level, restrictReplication: true });
    await publishCatalog(thirdRestrictedDraft.version);
    await expect(frameExport).toHaveCount(0);
    await editor.evaluate(() => window.releaseFrameJpeg());
    await expect(editor.getByText(exportNotice, { exact: true })).toBeVisible();
    expect(editorDownloads).toEqual(beforeDownloads);
    expect(await snapshot()).toMatchObject({ revision: beforeFrameExport.revision, objects: beforeFrameExport.objects });
  } finally {
    releaseModule.resolve();
    releaseRetriedModule.resolve();
    await editorContext.unrouteAll({ behavior: 'wait' });
    await editorContext.close();
  }
});
