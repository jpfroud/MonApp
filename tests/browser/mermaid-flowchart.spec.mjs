import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { chooseLibraryImport, grantByApi, openBoardSearch, registerByApi, selectFromSearch, showBoardOptionsGroup } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const plan = view => view.getByRole('complementary', { name: 'Rechercher', exact: true });
const position = view => view.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
const boardWrite = request => request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/api/boards');
const diagram = `flowchart LR
A[Préparer le lot]-->|À relire|B{Décision prête}
B-.->|Oui|C(Publication)
B-->|Reprendre|B`;

async function connectorLabels(page) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Exporter');
  const [download] = await Promise.all([
    page.waitForEvent('download'), button(page, 'Exporter en SVG').click(),
  ]);
  const xml = await readFile(await download.path(), 'utf8');
  return page.evaluate(source => {
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml');
    const texts = [...svg.querySelectorAll('text')];
    function locate(label) {
      const element = texts.find(node => node.textContent === label);
      return element ? { x: Number(element.getAttribute('x')), y: Number(element.getAttribute('y')) } : null;
    }
    return { arrow: locate('À relire'), loop: locate('Reprendre') };
  }, xml);
}

test('a Mermaid preview imports one private editable board and keeps its links attached after movement', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Lina'), registerByApi(reader, 'Noé')]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const creates = [];
    page.on('request', request => { if (boardWrite(request)) creates.push(new URL(request.url()).pathname); });
    await chooseLibraryImport(page, 'Mermaid');
    const dialog = page.getByRole('dialog', { name: 'Importer un diagramme Mermaid', exact: true });
    const source = dialog.getByRole('textbox', { name: 'Source Mermaid', exact: true });
    const name = 'Circuit des décisions';
    await dialog.getByLabel('Nom du tableau', { exact: true }).fill(name);
    await source.fill('flowchart LR\nsubgraph Groupe\nA-->B\nend');
    await button(dialog, 'Prévisualiser').click();
    await expect(dialog.getByText(/^Ligne 2 — /u)).toBeVisible();
    const preview = dialog.getByRole('img', { name: 'Aperçu du diagramme', exact: true });
    await expect(preview).toHaveCount(0);
    await expect(button(dialog, 'Créer le tableau')).toBeDisabled();
    expect(creates).toEqual([]);

    await source.fill(diagram);
    await button(dialog, 'Prévisualiser').click();
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
    await expect(dialog.getByRole('status')).toHaveText('3 formes, 3 liens');
    expect(creates).toEqual([]);
    const [created] = await Promise.all([
      page.waitForResponse(response => boardWrite(response.request())),
      button(dialog, 'Créer le tableau').click(),
    ]);
    expect(created.status()).toBe(201);
    const { boards } = await (await page.request.get('/api/boards')).json();
    const board = boards.find(item => item.name === name);
    expect(board).toMatchObject({ name, role: 'owner' });
    expect(board.organizationId).toBeUndefined();
    expect(creates).toEqual(['/api/boards/import']);
    const path = `/api/boards/${board.id}`;
    const relative = `/?board=${board.id}`;
    await expect(page).toHaveURL(new RegExp(`[?&]board=${board.id}(?:&|$)`, 'u'));
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect((await reader.request.get(path)).status()).toBe(404);
    const original = await (await page.request.get(path)).json();
    expect(original).toMatchObject({ board: { name }, revision: 0 });
    expect(original.objects).toHaveLength(6);
    const object = label => original.objects.find(item => item.text === label);
    const start = object('Préparer le lot');
    const decision = object('Décision prête');
    const finish = object('Publication');
    expect(start).toMatchObject({ type: 'rect', shape: 'rectangle' });
    expect(decision).toMatchObject({ type: 'rect', shape: 'diamond' });
    expect(finish).toMatchObject({ type: 'rect', shape: 'rounded-rectangle' });
    const arrow = object('À relire');
    const loop = object('Reprendre');
    expect(arrow).toMatchObject({ type: 'connector', fromId: start.id, toId: decision.id, lineAnchors: 'outline' });
    expect(object('Oui')).toMatchObject({ type: 'connector', fromId: decision.id, toId: finish.id, linePattern: 'dashed' });
    expect(loop).toMatchObject({ type: 'connector', fromId: decision.id, toId: decision.id });

    await grantByApi(page, board.id, readerEmail, 'viewer');
    await reader.goto(relative);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.getByRole('toolbar', { name: 'Outils de tableau', exact: true })).toBeVisible();
    await expect(button(reader, 'Post-it (N)')).toHaveCount(0);
    const shape = view => plan(view).getByRole('button', { name: /^Décision prête/u });
    await openBoardSearch(reader);
    await expect(shape(reader)).toBeVisible();
    const before = await connectorLabels(reader);
    expect(before.arrow).not.toBeNull();
    expect(before.loop).not.toBeNull();

    await selectFromSearch(page, /^Décision prête/u, { properties: true });
    const nextX = decision.x + 96;
    await position(page).fill(String(nextX));
    await position(page).blur();
    await expect.poll(async () => (await (await reader.request.get(path)).json()).revision).toBe(1);
    await selectFromSearch(reader, /^Décision prête/u, { properties: true });
    await expect(position(reader)).toHaveValue(String(nextX));
    await expect(position(reader)).toBeDisabled();
    const after = await connectorLabels(reader);
    expect(after.arrow.x).toBeGreaterThan(before.arrow.x);
    expect(after.loop.x - before.loop.x).toBeCloseTo(96, 1);
    expect(after.loop.y).toBeCloseTo(before.loop.y, 1);
    const current = await (await reader.request.get(path)).json();
    expect(current.objects.find(item => item.id === arrow.id)).toMatchObject({ fromId: start.id, toId: decision.id });
    expect(current.objects.find(item => item.id === loop.id)).toMatchObject({ fromId: decision.id, toId: decision.id });
  } finally {
    await readerContext.close();
  }
});

test('retrying a Mermaid file import after a lost response opens the single committed board', async ({ page }) => {
  await registerByApi(page, 'Alix');
  await page.goto('/');
  await chooseLibraryImport(page, 'Mermaid');
  const dialog = page.getByRole('dialog', { name: 'Importer un diagramme Mermaid', exact: true });
  const title = dialog.getByLabel('Nom du tableau', { exact: true });
  const source = dialog.getByRole('textbox', { name: 'Source Mermaid', exact: true });
  const name = 'Un seul circuit enregistré';
  await title.fill(name);
  await dialog.getByLabel('Fichier Mermaid', { exact: true }).setInputFiles({
    name: 'circuit.mmd', mimeType: 'text/plain', buffer: Buffer.from(diagram, 'utf8'),
  });
  await expect(source).toHaveValue(diagram.replace(/\r\n/gu, '\n'));
  await button(dialog, 'Prévisualiser').click();
  const preview = dialog.getByRole('img', { name: 'Aperçu du diagramme', exact: true });
  await expect(preview).toBeVisible();
  const imageUrl = await preview.getAttribute('src');

  const importPath = '/api/boards/import';
  await page.evaluate(path => {
    const fetchOriginal = window.fetch.bind(window);
    window.importReceipts = [];
    window.fetch = async (url, init) => {
      const response = await fetchOriginal(url, init);
      if (new URL(url, location.href).pathname !== path || init?.method !== 'POST') return response;
      window.importReceipts.push({ payload: JSON.parse(init.body), status: response.status, body: await response.clone().json() });
      if (window.importReceipts.length === 1) throw new TypeError('Réponse perdue dans la recette.');
      return response;
    };
  }, importPath);
  const matchingBoards = async () => {
    const response = await page.request.get('/api/boards');
    expect(response.ok()).toBeTruthy();
    return (await response.json()).boards.filter(board => board.name === name).map(board => board.id);
  };
  expect(await matchingBoards()).toEqual([]);
  const create = button(dialog, 'Créer le tableau');
  await create.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(create).toBeEnabled();
  await expect(title).toHaveValue(name);
  await expect(preview).toHaveAttribute('src', imageUrl);
  const receipts = () => page.evaluate(() => window.importReceipts);
  const [first, extra] = await receipts();
  expect(extra).toBeUndefined();
  expect(first.status).toBe(201);
  const { id } = first.body.board;
  expect(first.payload).toMatchObject({ name, importId: expect.stringMatching(/^[0-9a-f-]{36}$/iu) });
  expect(first.payload.objects).toHaveLength(6);
  expect(await matchingBoards()).toEqual([id]);

  await create.click();
  await expect(page).toHaveURL(new RegExp(`[?&]board=${id}(?:&|$)`, 'u'));
  expect(await receipts()).toEqual([first, first]);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect(await matchingBoards()).toEqual([id]);
});
