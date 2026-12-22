import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { chooseLibraryImport, openBoardSearch, registerByApi, selectFromSearch, showBoardOptionsGroup, showObjectProperties } from './support.mjs';
import { connectionGeometry, connectionLineBounds, isConnectionLine } from '../../src/connection-line.ts';
import { connectBoard } from '../product/support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const diagram = [
  '%% Demande et livraison',
  'stateDiagram-v2',
  'direction LR',
  '[*] --> Revision',
  'state "Vérification & relecture" as Revision',
  'Revision --> Revision: À revoir',
  'Revision --> Livraison: Accepté',
  'Livraison --> [*]',
].join('\n');

async function svgLabelPosition(page, text) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Exporter');
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter en SVG').click()]);
  const source = await readFile(await download.path(), 'utf8');
  return page.evaluate(({ source, text }) => {
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml');
    const label = [...svg.querySelectorAll('text')].find(item => item.textContent === text);
    return label ? Number(label.getAttribute('x')) : null;
  }, { source, text });
}

test('a Mermaid state file previews and creates editable states, markers and an attached self-loop', async ({ page }) => {
  await registerByApi(page, 'Lou');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const writes = [];
  const boardWrite = request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/boards/import';
  page.on('request', request => { if (boardWrite(request)) writes.push(request); });
  await chooseLibraryImport(page, 'Mermaid');
  const dialog = page.getByRole('dialog', { name: 'Importer un diagramme Mermaid', exact: true });
  const title = 'États de livraison';
  await dialog.getByLabel('Nom du tableau', { exact: true }).fill(title);
  const source = dialog.getByRole('textbox', { name: 'Source Mermaid', exact: true });
  await source.fill('stateDiagram-v2\n' + Array.from({ length: 9 }, () => 'A --> B').join('\n'));
  await button(dialog, 'Prévisualiser').click();
  await expect(dialog.getByRole('alert')).toHaveText(/Ligne 10 — Gardez au plus huit transitions/u);
  await expect(button(dialog, 'Créer le tableau')).toBeDisabled();
  expect(writes).toHaveLength(0);

  await dialog.getByLabel('Fichier Mermaid', { exact: true }).setInputFiles({
    name: 'livraison.mmd', mimeType: 'text/plain', buffer: Buffer.from(diagram, 'utf8'),
  });
  await expect(source).toHaveValue(diagram);
  await button(dialog, 'Prévisualiser').click();
  await expect(dialog.getByRole('status')).toHaveText('4 formes, 4 transitions');
  const preview = dialog.getByRole('img', { name: 'Aperçu du diagramme', exact: true });
  await expect.poll(() => preview.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  const [response] = await Promise.all([
    page.waitForResponse(item => boardWrite(item.request())),
    button(dialog, 'Créer le tableau').click(),
  ]);
  expect(response.status()).toBe(201);
  expect(writes).toHaveLength(1);
  const { boards } = await (await page.request.get('/api/boards')).json();
  const board = boards.find(item => item.name === title);
  expect(board).toMatchObject({ name: title, role: 'owner' });
  expect(board.organizationId).toBeUndefined();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const boardPath = '/api/boards/' + board.id;
  const original = await (await page.request.get(boardPath)).json();
  expect(original.objects).toHaveLength(8);
  const find = name => original.objects.find(object => object.text === name);
  const state = find('Vérification & relecture');
  expect(find('Début')).toMatchObject({ type: 'ellipse' });
  expect(find('Fin')).toMatchObject({ type: 'ellipse' });
  expect(find('Accepté')).toMatchObject({ type: 'connector', fromId: state.id, toId: find('Livraison').id, lineEndArrow: 'arrow' });
  const loop = find('À revoir');
  expect(loop).toMatchObject({ fromId: state.id, toId: state.id, lineAnchors: 'outline' });

  const previous = await svgLabelPosition(page, 'À revoir');
  expect(previous).not.toBeNull();
  await selectFromSearch(page, /^Vérification & relecture/u, { properties: true });
  const position = page.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
  await position.fill(String(state.x + 96));
  await position.blur();
  await expect.poll(async () => (await (await page.request.get(boardPath)).json()).revision).toBe(1);
  const after = await svgLabelPosition(page, 'À revoir');
  expect(after - previous).toBeCloseTo(96, 1);
});

async function svgLabelPositions(page, labels) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Exporter');
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter en SVG').click()]);
  const source = await readFile(await download.path(), 'utf8');
  return page.evaluate(({ source, labels }) => {
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml');
    return Object.fromEntries([...svg.querySelectorAll('text')].filter(item => labels.includes(item.textContent))
      .map(item => [item.textContent, [Number(item.getAttribute('x')), Number(item.getAttribute('y'))]]));
  }, { source, labels });
}

async function hitTransition(page, objects, name) {
  const edge = objects.find(object => object.text === name);
  const byId = new Map(objects.map(object => [object.id, object]));
  const geometry = connectionGeometry(edge, byId);
  expect(geometry.labelCenter).toBeTruthy();
  const bounds = objects.map(object => isConnectionLine(object) ? connectionLineBounds(object, byId) : object);
  const left = Math.min(...bounds.map(box => box.x)), top = Math.min(...bounds.map(box => box.y));
  const right = Math.max(...bounds.map(box => box.x + box.w)), bottom = Math.max(...bounds.map(box => box.y + box.h));
  const canvas = page.getByTestId('board-canvas');
  // Le volet flottant recouvre une partie du canevas.
  const close = button(page, 'Fermer le volet');
  if (await close.isVisible()) await close.click();
  await button(page, 'Tout afficher (0)').click();
  const free = await page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const canvas = box('[data-testid="board-canvas"]');
    const x = Math.ceil(box('.board-toolbar').right) - canvas.left, y = box('.board-header').bottom - canvas.top;
    return { x, y, width: canvas.width - x, height: box('.board-bottom').top - canvas.top - y };
  });
  const zoom = Math.max(.12, Math.min(1, (free.width - 64) / Math.max(1, right - left), (free.height - 64) / Math.max(1, bottom - top)));
  const { x, y } = geometry.labelCenter;
  await canvas.click({ position: { x: free.x + free.width / 2 + (x - (left + right) / 2) * zoom, y: free.y + free.height / 2 + (y - (top + bottom) / 2) * zoom } });
  await expect((await showObjectProperties(page)).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(name);
}

test('parallel transitions and loops are selectable and follow remote geometry and topology changes', async ({ page, baseURL }) => {
  await registerByApi(page, 'Rémy Transitions');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const diagram = [
    'stateDiagram-v2',
    'direction LR',
    'Alpha --> Oméga: Passage direct',
    'Alpha --> Oméga: Passage bis',
    'Oméga --> Alpha: Retour',
    'Alpha --> Alpha: Pause',
    'Alpha --> Alpha: Relance',
  ].join('\n');
  await chooseLibraryImport(page, 'Mermaid');
  const importDialog = page.getByRole('dialog', { name: 'Importer un diagramme Mermaid', exact: true });
  await importDialog.getByLabel('Nom du tableau', { exact: true }).fill('Voies des transitions');
  await importDialog.getByRole('textbox', { name: 'Source Mermaid', exact: true }).fill(diagram);
  await button(importDialog, 'Prévisualiser').click();
  await expect(importDialog.getByRole('status')).toHaveText('2 formes, 5 transitions');
  const boardWrite = page.waitForResponse(item => item.request().method() === 'POST'
    && new URL(item.url()).pathname === '/api/boards/import');
  await button(importDialog, 'Créer le tableau').click();
  const imported = await boardWrite;
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const boardPath = '/api/boards/' + board.id;
  const snapshot = async () => (await (await page.request.get(boardPath)).json());
  const first = await snapshot();
  const state = first.objects.find(object => object.text === 'Alpha');
  const forward = first.objects.find(object => object.text === 'Passage direct');
  const backward = first.objects.find(object => object.text === 'Retour');
  const removed = first.objects.find(object => object.text === 'Passage bis');
  expect(forward).toMatchObject({ type: 'connector', fromId: state.id, lineRoute: 'curve' });
  expect(backward).toMatchObject({ type: 'connector', toId: state.id, lineRoute: 'curve' });
  expect(first.objects.filter(object => object.fromId === state.id && object.toId === state.id)).toHaveLength(2);

  const names = ['Passage direct', 'Passage bis', 'Retour', 'Pause', 'Relance'];
  const labels = await svgLabelPositions(page, names);
  expect(Object.keys(labels)).toHaveLength(names.length);
  expect(new Set(Object.values(labels).map(point => point.join(':'))).size).toBe(names.length);
  await hitTransition(page, first.objects, 'Passage direct');
  await hitTransition(page, first.objects, 'Passage bis');
  await hitTransition(page, first.objects, 'Retour');
  await hitTransition(page, first.objects, 'Pause');
  await hitTransition(page, first.objects, 'Relance');

  const cookie = (await page.context().cookies(baseURL)).find(item => item.name === 'monapp_session');
  const writer = connectBoard(baseURL, board.id, cookie.name + '=' + cookie.value);
  try {
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    async function write(fields) {
      const op = { id: randomUUID(), ...fields };
      writer.send({ type: 'op', op, draftScope });
      const accepted = await writer.next(event => event.op?.id === op.id || event.opId === op.id);
      expect(accepted.type, accepted.code).toBe('op');
      await expect.poll(async () => (await snapshot()).revision).toBe(accepted.revision);
      return snapshot();
    }
    const moved = await write({ kind: 'update', objectId: state.id, patch: { x: state.x + 95, y: state.y + 110 } });
    await expect.poll(async () => (await svgLabelPositions(page, ['Pause'])).Pause).toEqual([
      labels.Pause[0] + 95, labels.Pause[1] + 110,
    ]);
    await hitTransition(page, moved.objects, 'Passage direct');
    await hitTransition(page, moved.objects, 'Relance');

    const reduced = await write({ kind: 'delete', objectId: removed.id });
    await openBoardSearch(page);
    await expect(page.locator('.outline-list').getByRole('button', { name: /^Passage bis/u })).toHaveCount(0);
    const reducedLabels = await svgLabelPositions(page, ['Passage direct', 'Retour']);
    expect(Object.keys(reducedLabels)).toHaveLength(2);
    await hitTransition(page, reduced.objects, 'Passage direct');
    await hitTransition(page, reduced.objects, 'Retour');

    const enlarged = await write({ kind: 'create', object: { ...removed, id: randomUUID(), text: 'Passage rétabli' } });
    await openBoardSearch(page);
    await expect(page.locator('.outline-list').getByRole('button', { name: /^Passage rétabli/u })).toBeVisible();
    const expandedLabels = await svgLabelPositions(page, ['Passage direct', 'Retour', 'Passage rétabli']);
    expect(Object.keys(expandedLabels)).toHaveLength(3);
    const shifts = ['Passage direct', 'Retour'].some(name => expandedLabels[name].join(':') !== reducedLabels[name].join(':'));
    expect(shifts).toBe(true);
    await hitTransition(page, enlarged.objects, 'Passage rétabli');
    await hitTransition(page, enlarged.objects, 'Retour');
    expect((await snapshot()).revision).toBe(3);
  } finally { await writer.close(); }
});
