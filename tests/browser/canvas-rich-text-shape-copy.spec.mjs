import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, redoReady, registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const startView = { x: 0, y: 0, zoom: 1 };
const byId = (a, b) => a.id.localeCompare(b.id);
const contents = ({ objects, textFormats }) => ({
  objects: [...objects].sort(byId),
  textFormats: [...textFormats].sort((a, b) => a.objectId.localeCompare(b.objectId)),
});

async function open(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const close = page.getByRole('button', { name: 'Fermer le volet', exact: true });
  if (await close.isVisible()) await close.click();
  return page.getByTestId('board-canvas');
}

async function selectShape(canvas, shape) {
  const { width, height } = await canvas.boundingBox();
  await canvas.click({ position: { x: width / 2 + shape.x + shape.w / 2, y: height / 2 + shape.y + shape.h / 2 } });
}

test('duplicate, paste and undo cut preserve the selected shape label and leave unrelated content out', async ({
  page, context, browserName, baseURL,
}) => {
  test.skip(browserName !== 'chromium', 'Cette recette utilise les permissions de presse-papiers de Chromium.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin });
  await registerByApi(page, 'Anne Copie de forme');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Shape-Labels': '1' };
  const shape = { id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', text: 'Plan visible\nPoint clé',
    x: -145, y: -70, w: 230, h: 140 };
  const unrelated = { id: randomUUID(), type: 'ellipse', text: 'Repère hors sélection', x: 1800, y: 1600, w: 230, h: 120 };
  const visibleLink = 'https://example.test/plan-visible';
  const unrelatedLink = 'https://example.test/hors-selection';
  const format = { version: 1, label: { basis: shape.text, runs: [
    { start: 0, end: 4, family: 'serif', bold: true },
    { start: 5, end: 12, underline: true, link: visibleLink },
  ], list: [{ start: 0, depth: 1, kind: 'ordered' }, { start: 13, depth: 2, kind: 'ordered' }] } };
  const unrelatedMark = { objectId: unrelated.id, format: { version: 1, label: { basis: unrelated.text,
    runs: [{ start: 0, end: 6, link: unrelatedLink }] } } };
  const original = { objects: [shape, unrelated], textFormats: [{ objectId: shape.id, format }, unrelatedMark] };
  const imported = await page.request.post('/api/boards/import', { headers, data: {
    format: 'canevif-board', version: 2, name: 'Source de forme enrichie', scene: original,
  } });
  expect(imported.status()).toBe(201);
  const { board: { id: source } } = await imported.json();
  const destination = await createBoardByApi(page, 'Destination de forme enrichie');
  for (const id of [source, destination]) {
    expect((await page.request.put(`/api/boards/${id}/start-view`, { data: startView })).status()).toBe(200);
  }

  async function archive(actor, id) {
    const response = await actor.request.get(`/api/boards/${id}/native-archive`, { headers: {
      ...headers, 'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1',
    } });
    expect(response.status()).toBe(200);
    const state = await response.json();
    expect(state.archiveVersion).toBe(2);
    return state;
  }

  const baseline = contents(await archive(page, source));
  expect(baseline).toEqual(contents(original));
  const canvas = await open(page, source);
  await selectShape(canvas, shape);
  await canvas.press('ControlOrMeta+d');
  await expect.poll(async () => (await archive(page, source)).objects.length,
    { message: 'Ctrl+D doit confirmer une unique copie de la forme sélectionnée' }).toBe(3);
  const duplicated = await archive(page, source);
  const copy = duplicated.objects.find(({ id }) => id !== shape.id && id !== unrelated.id);
  expect(copy).toMatchObject({ type: shape.type, shape: shape.shape, text: shape.text, w: shape.w, h: shape.h });
  expect(contents(duplicated).textFormats).toEqual(contents({
    objects: [], textFormats: [...original.textFormats, { objectId: copy.id, format }],
  }).textFormats);
  await undoReady(page);
  await canvas.press('ControlOrMeta+z');
  await expect.poll(async () => contents(await archive(page, source))).toEqual(baseline);

  await selectShape(canvas, shape);
  await page.evaluate(({ include, exclude }) => {
    window.addEventListener('copy', event => {
      // Le texte simple est lisible par tous ; le lien et la mise en forme voyagent dans le format interne. Rien d’autre ne sort, sous aucun format.
      const data = event.clipboardData;
      const inner = data?.getData('application/x-canevif-selection') ?? '';
      const all = Array.from(data?.types ?? [], type => data.getData(type)).join('\n');
      document.documentElement.dataset.shapeClipboardIsolated = String(
        include.every(value => inner.includes(value)) && exclude.every(value => !all.includes(value)),
      );
    }, { once: true });
  }, { include: ['Plan visible', visibleLink], exclude: [unrelated.id, unrelated.text, unrelatedLink] });
  await canvas.press('ControlOrMeta+c');
  await expect(page.locator('html')).toHaveAttribute('data-shape-clipboard-isolated', 'true');

  const recipient = await context.newPage();
  try {
    const targetCanvas = await open(recipient, destination);
    await recipient.bringToFront();
    await targetCanvas.press('ControlOrMeta+v');
    await expect.poll(async () => (await archive(recipient, destination)).objects.length).toBe(1);
    const pasted = await archive(recipient, destination);
    const [target] = pasted.objects;
    expect([shape.id, copy.id, unrelated.id]).not.toContain(target.id);
    expect(target).toMatchObject({ type: shape.type, shape: shape.shape, text: shape.text, w: shape.w, h: shape.h });
    expect(pasted.textFormats).toEqual([{ objectId: target.id, format }]);
  } finally { await recipient.close(); }
  await page.bringToFront();
  expect(contents(await archive(page, source))).toEqual(baseline);

  await selectShape(canvas, shape);
  await canvas.press('ControlOrMeta+x');
  await expect.poll(async () => contents(await archive(page, source))).toEqual({
    objects: [unrelated], textFormats: [unrelatedMark],
  });
  await undoReady(page);
  await canvas.press('ControlOrMeta+z');
  await expect.poll(async () => contents(await archive(page, source))).toEqual(baseline);
  await redoReady(page);

  const clipboardBeforeDelete = await page.evaluate(() => navigator.clipboard.readText());
  await selectShape(canvas, shape);
  await canvas.press('Delete');
  const removed = { objects: [unrelated], textFormats: [unrelatedMark] };
  await expect.poll(async () => contents(await archive(page, source))).toEqual(removed);
  await undoReady(page);
  await canvas.press('ControlOrMeta+z');
  await expect.poll(async () => contents(await archive(page, source))).toEqual(baseline);
  await redoReady(page);
  await canvas.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => contents(await archive(page, source))).toEqual(removed);
  await undoReady(page);
  await canvas.press('ControlOrMeta+z');
  await expect.poll(async () => contents(await archive(page, source))).toEqual(baseline);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(clipboardBeforeDelete);
});
