import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { parseMermaidFlowchart } from '../../src/mermaid-flowchart.ts';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const exportLabel = 'Exporter la sélection en Mermaid';
const importLabel = 'Insérer un diagramme Mermaid';
const startView = { x: 0, y: 0, zoom: 1 };

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function marquee(page, left, right) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  expect(box).toBeTruthy();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x + left, y - 70);
  await page.mouse.down();
  await page.mouse.move(x + right, y + 75, { steps: 6 });
  await page.mouse.up();
}

test('reader exports only the selected native Mermaid graph, then the owner imports it as editable objects', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, acceptDownloads: true, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Clara Diagrammes'), registerByApi(reader, 'Camille Lecture')]);
    const first = { id: randomUUID(), type: 'rect', x: -180, y: -35, w: 120, h: 70, text: '"Choisir" | 🚀\nRelire <b>avant</b> #34;',
      linkUrl: 'https://example.test/hidden-reference' };
    const next = { id: randomUUID(), type: 'rect', shape: 'diamond', x: 80, y: -35, w: 120, h: 70, text: 'Prêt' };
    const connection = { id: randomUUID(), type: 'connector', fromId: first.id, toId: next.id,
      x: -120, y: 0, w: 260, h: 0, lineAnchors: 'outline', layer: -1, text: 'Valider | poursuivre' };
    const unrelated = { id: randomUUID(), type: 'sticky', x: 10, y: 190, w: 100, h: 65, text: 'Note hors sélection' };
    const { board } = await json(await page.request.post('/api/boards/import', {
      data: { name: 'Nom interne exclu', objects: [first, next, connection, unrelated] },
    }), 201);
    const path = '/api/boards/' + board.id;
    await json(await page.request.put(path + '/start-view', { data: startView }));
    await grantByApi(page, board.id, email, 'viewer');
    await reader.goto('/?board=' + board.id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');

    const downloads = [];
    reader.on('download', file => downloads.push(file));
    await marquee(reader, -225, 15);
    await button(reader, 'Options du tableau').click();
    await button(reader, exportLabel).click();
    await expect(reader.getByText('Sélectionnez aussi les deux formes reliées par chaque connecteur.', { exact: true })).toBeVisible();
    expect(downloads).toHaveLength(0);

    await marquee(reader, -225, 235);
    await button(reader, 'Options du tableau').click();
    const [download] = await Promise.all([reader.waitForEvent('download'), button(reader, exportLabel).click()]);
    expect(download.suggestedFilename()).toBe('selection.mmd');
    const code = await readFile(await download.path(), 'utf8');
    for (const value of [first.id, next.id, connection.id, unrelated.id, unrelated.text, first.linkUrl, board.name]) {
      expect(code).not.toContain(value);
    }
    const graph = parseMermaidFlowchart(code);
    expect(graph.nodes.map(node => node.label)).toEqual(expect.arrayContaining([first.text, next.text]));
    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].label).toBe(connection.text);
    expect((await json(await reader.request.get(path))).revision).toBe(0);

    const other = await createBoardByApi(page, 'Destination de recette');
    await page.goto('/?board=' + other);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await button(page, importLabel).click();
    const dialog = page.getByRole('dialog', { name: importLabel, exact: true });
    await dialog.getByRole('textbox', { name: 'Source Mermaid', exact: true }).fill(code);
    await button(dialog, 'Prévisualiser').click();
    await expect(dialog.getByRole('status')).toHaveText('2 formes, 1 lien');
    await button(dialog, 'Insérer le diagramme').click();
    await expect(dialog).toHaveCount(0);
    const after = await json(await page.request.get('/api/boards/' + other));
    expect(after.revision).toBe(3);
    const from = after.objects.find(object => object.text === first.text);
    const to = after.objects.find(object => object.text === next.text);
    expect(from).toMatchObject({ type: 'rect' });
    expect(from.id).not.toBe(first.id);
    expect(from).not.toHaveProperty('linkUrl');
    expect(to).toMatchObject({ type: 'rect', shape: 'diamond' });
    expect(after.objects.find(object => object.text === connection.text)).toMatchObject({ type: 'connector', fromId: from.id, toId: to.id });
  } finally { await context.close(); }
});
