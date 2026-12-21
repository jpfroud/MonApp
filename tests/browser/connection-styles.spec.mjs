import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

test('connection routes, patterns and separate arrowheads synchronize and export as separate strokes', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const viewer = await context.newPage();
    const [email] = await Promise.all([registerByApi(viewer, 'Margot Lopez'), registerByApi(page, 'Charles Aubert')]);
    const first = { id: randomUUID(), type: 'rect', x: 50, y: 60, w: 100, h: 80, text: 'Préparer' };
    const last = { ...first, id: randomUUID(), x: 410, y: 300, text: 'Livrer' };
    const connector = { id: randomUUID(), type: 'connector', x: 100, y: 100, w: 360, h: 240, fromId: first.id, toId: last.id, text: 'Contrôle' };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Transmission', objects: [first, last, connector] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    const path = `/api/boards/${board.id}`;
    const url = `/?board=${board.id}#object=${connector.id}`;
    await grantByApi(page, board.id, email, 'viewer');
    await Promise.all([page.goto(url), viewer.goto(url)]);
    for (const view of [page, viewer]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await Promise.all([page, viewer].map(view => showObjectProperties(view, 'Apparence et format du texte')));

    const choice = (view, name) => view.getByRole('combobox', { name, exact: true });
    const route = choice(page, 'Trajet');
    const motif = choice(page, 'Trait');
    const start = choice(page, 'Flèche au départ');
    const end = choice(page, 'Flèche à l’arrivée');
    await expect(route).toHaveValue('straight');
    await expect(motif).toHaveValue('solid');
    await expect(start).toHaveValue('none');
    await expect(end).toHaveValue('arrow');
    await expect(choice(viewer, 'Trajet')).toBeDisabled();

    await route.selectOption('elbow');
    await motif.selectOption('dashed');
    await start.selectOption('arrow');
    await end.selectOption('none');
    const options = { lineRoute: 'elbow', linePattern: 'dashed', lineStartArrow: 'arrow', lineEndArrow: 'none' };
    const stored = async () => (await (await page.request.get(path)).json()).objects.find(object => object.id === connector.id);
    await expect.poll(stored).toMatchObject(options);
    await expect(choice(viewer, 'Trajet')).toHaveValue('elbow');
    await expect(choice(viewer, 'Flèche à l’arrivée')).toHaveValue('none');

    async function svgStrokes() {
      await viewer.getByRole('button', { name: 'Options du tableau', exact: true }).click();
      await showBoardOptionsGroup(viewer, 'Exporter');
      const [artifact] = await Promise.all([
        viewer.waitForEvent('download'), viewer.getByRole('button', { name: 'Exporter en SVG', exact: true }).click(),
      ]);
      const markup = await readFile(await artifact.path(), 'utf8');
      return viewer.evaluate(xml => Array.from(new DOMParser().parseFromString(xml, 'image/svg+xml').querySelectorAll('path'), element => ({
        path: element.getAttribute('d'), dash: element.getAttribute('stroke-dasharray'),
      })), markup);
    }

    const elbow = await svgStrokes();
    expect(elbow.filter(item => item.dash)).toHaveLength(1);
    expect(elbow.find(item => item.dash).path).toMatch(/M\s*100[ ,]+100\s*L[^L]+L[^L]+L\s*460[ ,]+340/);
    const head = elbow.find(item => !item.dash);
    expect(head?.path).toMatch(/L\s*100[ ,]+100/);
    expect(head?.path).not.toMatch(/L\s*460[ ,]+340/);

    await route.selectOption('curve');
    await expect.poll(stored).toMatchObject({ ...options, lineRoute: 'curve' });
    await expect(choice(viewer, 'Trajet')).toHaveValue('curve');
    const curve = await svgStrokes();
    expect(curve.find(item => item.dash)?.path).toContain('C');
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(stored).toMatchObject(options);
    await viewer.reload();
    await expect(viewer.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(viewer, 'Apparence et format du texte');
    await expect(choice(viewer, 'Trajet')).toHaveValue('elbow');
    await expect(choice(viewer, 'Flèche au départ')).toHaveValue('arrow');
  } finally { await context.close(); }
});
