import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { syntheticXlsx } from './fixtures/xlsx.mjs';
import { openAtStartView, registerByApi, showBoardOptionsGroup } from './support.mjs';

const viewport = { width: 1440, height: 900 };
const button = (view, name) => view.getByRole('button', { name, exact: true });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const note = fields => ({ id: randomUUID(), type: 'sticky', text: '', x: -100, y: -100, w: 200, h: 200, color: '#ff5d8f', ...fields });

async function open(page, objects = []) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await registerByApi(page, 'Anne Place');
  const created = await page.request.post('/api/boards/import', { data: { name: 'Place libre', objects } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  let view;
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const message = JSON.parse(String(payload));
    if (message.type === 'view') view = message.view;
  }));
  await openAtStartView(page, id);
  const scene = async () => (await (await page.request.get('/api/boards/' + id)).json()).objects;
  return { errors, scene, view: () => view,
    count: async wanted => { await expect.poll(async () => (await scene()).length).toBe(wanted); return scene(); } };
}

const paste = (page, text) => page.getByTestId('board-canvas').evaluate((canvas, value) => {
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', value);
  const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
  // Firefox n’accepte pas de contenu à la construction de l’événement.
  if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  canvas.dispatchEvent(event);
}, text);

function expectApart(objects) {
  objects.forEach((object, index) => objects.slice(index + 1).forEach(other =>
    expect(overlap(object, other), `${object.type} ${object.x},${object.y} sur ${other.type} ${other.x},${other.y}`).toBe(false)));
}

test.describe('sur un écran large', () => {
  test.use({ viewport, reducedMotion: 'reduce' });

  test('liens et textes collés au clavier se rangent à côté du contenu, dans la vue', async ({ page }, testInfo) => {
    const f = await open(page, [note()]);
    await page.getByTestId('board-canvas').focus();
    for (const [index, text] of ['https://example.test/un', 'Une idée', 'https://example.test/deux', 'Une autre idée'].entries()) {
      await paste(page, text);
      await f.count(index + 2);
      await page.keyboard.press('Escape');
    }
    const objects = await f.scene();
    expectApart(objects);
    for (const { x, y, w, h } of objects) {
      expect(x).toBeGreaterThan(-720); expect(x + w).toBeLessThan(720);
      expect(y).toBeGreaterThan(-450); expect(y + h).toBeLessThan(450);
    }
    await page.screenshot({ path: testInfo.outputPath('place-libre-1440.png') });
    expect(f.errors).toEqual([]);
  });

  test('un tableau choisi d’un clic se pose à côté, et la vue y va quand elle est pleine', async ({ page }) => {
    // Une seule grande note déborde de l’écran sans le couvrir : aucune place n’y reste.
    const wall = [note({ x: -900, y: -600, w: 880, h: 1200 }), note({ x: 0, y: -600, w: 900, h: 1200 })];
    const f = await open(page, wall);
    await button(page, 'Tableaux et zones').click();
    await button(page.getByRole('group', { name: 'Tableaux et zones', exact: true }), 'Tableau').click();
    const table = (await f.count(3)).find(({ type }) => type === 'table');
    for (const other of wall) expect(overlap(table, other)).toBe(false);
    await expect.poll(() => Math.abs(f.view().x - table.x - table.w / 2) + Math.abs(f.view().y - table.y - table.h / 2)).toBeLessThan(120);
    expect(f.errors).toEqual([]);
  });

  test('deux liens mis en forme collés coup sur coup ne se couvrent pas, même avant la réponse du serveur', async ({ page }) => {
    const f = await open(page);
    await page.getByTestId('board-canvas').focus();
    await paste(page, 'https://example.test/premier');
    await paste(page, 'https://example.test/second');
    const objects = await f.count(2);
    expectApart(objects);
    expect(f.errors).toEqual([]);
  });

  test('une feuille Excel importée se pose à côté du tableau et de la zone, jamais dedans', async ({ page }) => {
    const text = serializeTableText([['Projet', 'Suivi'], ['Un', ''], ['Deux', '']]);
    const table = { id: randomUUID(), type: 'table', x: -270, y: -150, w: 540, h: 300, text };
    // Plus grande que l’écran : la vue doit en sortir.
    const zone = { id: randomUUID(), type: 'frame', x: -900, y: -600, w: 1800, h: 1200, text: 'Zone' };
    const f = await open(page, [zone, table]);
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Insérer et importer');
    await button(page, 'Importer un classeur Excel').click();
    const dialog = page.getByRole('dialog', { name: 'Importer un classeur Excel', exact: true });
    await dialog.getByLabel('Classeur Excel', { exact: true }).setInputFiles({
      name: 'suivi.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(syntheticXlsx({ sheets: [{ name: 'Suivi', rows: '<row><c t="inlineStr"><is><t>Lot</t></is></c><c><v>12</v></c></row>' }] })),
    });
    await button(dialog, 'Importer la feuille').click();
    const objects = await f.count(3);
    const added = objects.find(({ id }) => id !== zone.id && id !== table.id);
    expect(overlap(added, zone)).toBe(false);
    expect(objects.find(({ id }) => id === table.id)).toMatchObject({ x: -270, y: -150, w: 540, h: 300, text });
    await expect.poll(() => Math.abs(f.view().x - added.x - added.w / 2) + Math.abs(f.view().y - added.y - added.h / 2)).toBeLessThan(120);
    expect(f.errors).toEqual([]);
  });

  test('Ctrl+V pose sous la souris, à côté de l’original et de la copie d’avant', async ({ page }) => {
    const source = note({ x: -500, y: -200, w: 160, h: 160, text: 'Origine' });
    // Assez grand pour recevoir la copie : la souris le vise, elle s’y pose.
    const card = { id: randomUUID(), type: 'rect', x: 100, y: -350, w: 500, h: 500, text: '' };
    const f = await open(page, [source, card]);
    const box = await page.getByTestId('board-canvas').boundingBox();
    const over = (x, y) => page.mouse.move(box.x + box.width / 2 + x, box.y + box.height / 2 + y, { steps: 3 });
    const at = ({ x, y, w, h }) => ({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) });
    await over(-420, -120);
    await page.mouse.down();
    await page.mouse.up();
    await page.keyboard.press('ControlOrMeta+c');
    // Souris restée sur l’original : la copie se range à côté.
    await page.keyboard.press('ControlOrMeta+v');
    expectApart(await f.count(3).then(all => all.filter(({ type }) => type === 'sticky')));
    // Souris déplacée : la copie arrive dessous, puis la suivante à côté.
    await over(-300, 200);
    await page.keyboard.press('ControlOrMeta+v');
    let notes = (await f.count(4)).filter(({ type }) => type === 'sticky');
    expect(at(notes.at(-1))).toEqual({ x: -300, y: 200 });
    await page.keyboard.press('ControlOrMeta+v');
    notes = (await f.count(5)).filter(({ type }) => type === 'sticky');
    expectApart(notes);
    await over(350, -100);
    await page.keyboard.press('ControlOrMeta+v');
    expect(at((await f.count(6)).at(-1))).toEqual({ x: 350, y: -100 });
    // Souris sur une barre : place libre près du milieu, comme avant.
    await page.mouse.move(box.x + 36, box.y + box.height / 2);
    await page.keyboard.press('ControlOrMeta+v');
    const last = (await f.count(7)).at(-1);
    expect(Math.abs(at(last).x)).toBeLessThan(400);
    expectApart((await f.scene()).filter(({ type }) => type === 'sticky'));
    expect(f.errors).toEqual([]);
  });

  test('des lignes collées proposent d’abord un post-it par ligne, sous la souris', async ({ page }) => {
    const f = await open(page);
    const box = await page.getByTestId('board-canvas').boundingBox();
    await page.mouse.click(box.x + box.width / 2 - 250, box.y + box.height / 2 + 150);
    await paste(page, 'Un\nDeux\nTrois');
    const options = page.getByRole('dialog', { name: 'Options de collage', exact: true });
    await expect(button(options, 'Coller en post-it')).toBeFocused();
    await expect(options.getByRole('listitem').first()).toContainText('Coller en post-it');
    await page.keyboard.press('Enter');
    const notes = await f.count(3);
    expect(notes.map(({ type, text }) => `${type} ${text}`).sort()).toEqual(['sticky Deux', 'sticky Trois', 'sticky Un']);
    const middle = notes.reduce((total, { x, w }) => total + x + w / 2, 0) / 3;
    expect(Math.abs(middle + 250)).toBeLessThan(160);
    expect(f.errors).toEqual([]);
  });

  test('deux flèches collées sans bouger ne se cachent pas', async ({ page }) => {
    const f = await open(page, [{ id: randomUUID(), type: 'arrow', x: -400, y: -100, w: 200, h: 0, text: '' }]);
    const box = await page.getByTestId('board-canvas').boundingBox();
    await page.mouse.click(box.x + box.width / 2 - 300, box.y + box.height / 2 - 100);
    await page.keyboard.press('ControlOrMeta+c');
    await page.mouse.move(box.x + box.width / 2 + 150, box.y + box.height / 2 + 100, { steps: 3 });
    await page.keyboard.press('ControlOrMeta+v');
    await f.count(2);
    await page.keyboard.press('ControlOrMeta+v');
    const [, first, second] = await f.count(3);
    expect(Math.round(first.x + first.w / 2)).toBe(150);
    expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeGreaterThan(10);
    expect(f.errors).toEqual([]);
  });

  test('plusieurs images collées, souris dans la marge du canevas, entrent dans le canevas', async ({ page }) => {
    const f = await open(page);
    const id = new URL(page.url()).searchParams.get('board');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const path = `/api/boards/${id}/appearance/canvas-bounds`;
    const headers = { 'X-MonApp-Account': user.id };
    const { canvasBounds } = await (await page.request.get(path, { headers })).json();
    const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
    const changed = await page.request.patch(path, { headers, data: { expectedVersion: canvasBounds.version, bounds: { width: 1000, height: 600 }, draftScope } });
    expect(changed.ok(), await changed.text()).toBe(true);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Tout afficher (0)').click();
    const canvas = page.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    await canvas.focus();
    await page.mouse.move(box.x + box.width - 12, box.y + box.height / 2, { steps: 3 });
    await canvas.evaluate(async target => {
      const data = new DataTransfer();
      for (const [name, color] of [['a', 'red'], ['b', 'blue']]) {
        const drawn = document.createElement('canvas');
        [drawn.width, drawn.height] = [40, 40];
        const pen = drawn.getContext('2d');
        pen.fillStyle = color;
        pen.fillRect(0, 0, 40, 40);
        data.items.add(new File([await new Promise(done => drawn.toBlob(done))], `${name}.png`, { type: 'image/png' }));
      }
      const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
      if (event.clipboardData !== data) Object.defineProperty(event, 'clipboardData', { value: data });
      target.dispatchEvent(event);
    });
    for (const { x, y, w, h } of await f.count(2)) {
      expect(x).toBeGreaterThanOrEqual(-500); expect(x + w).toBeLessThanOrEqual(500);
      expect(y).toBeGreaterThanOrEqual(-300); expect(y + h).toBeLessThanOrEqual(300);
    }
    expect(f.errors).toEqual([]);
  });

  test('« Coller ici » garde la place du pointeur, même occupée', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'La lecture du presse-papiers par le menu demande une permission propre à Chromium.');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const zone = { id: randomUUID(), type: 'rect', x: -300, y: -200, w: 200, h: 200, text: '' };
    const f = await open(page, [zone]);
    await page.evaluate(() => navigator.clipboard.writeText('Posé exactement là'));
    const box = await page.getByTestId('board-canvas').boundingBox();
    // Tout près du rectangle : le texte le recouvre en partie.
    await page.mouse.click(box.x + box.width / 2 - 60, box.y + box.height / 2 - 100, { button: 'right' });
    await page.getByRole('menuitem', { name: /Coller ici/u }).click();
    const text = (await f.count(2)).find(({ type }) => type === 'text');
    expect(Math.abs(text.x + text.w / 2 + 60)).toBeLessThan(8);
    expect(overlap(text, zone)).toBe(true);
    expect(f.errors).toEqual([]);
  });
});

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  test.skip(({ browserName }) => browserName === 'firefox', 'Firefox n’émule pas un téléphone.');

  test('des post-it ajoutés l’un après l’autre ne se couvrent pas', async ({ page }, testInfo) => {
    const f = await open(page, [note({ x: -80, y: -80, w: 160, h: 160 })]);
    for (let index = 0; index < 4; index += 1) {
      await page.locator('[data-tool="sticky"], .phone-sticky, button[aria-label^="Post-it"], button[aria-label="Écrire un post-it"]').first().tap();
      await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
      await page.keyboard.type(`Idée ${index + 1}`);
      await page.keyboard.press('Escape');
      await f.count(index + 2);
    }
    expectApart(await f.scene());
    await page.screenshot({ path: testInfo.outputPath('place-libre-390.png') });
    expect(f.errors).toEqual([]);
  });
});
