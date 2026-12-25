import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, copyText, createBoardByApi, openAtStartView, pastedText, registerByApi, undoReady, writeAs } from './support.mjs';

const canvasOf = page => page.getByTestId('board-canvas');
const sceneOf = async (page, id) => (await page.request.get('/api/boards/' + id)).json();
const objectsOf = async (page, id) => (await sceneOf(page, id)).objects;
const centerOf = object => ({ x: object.x + object.w / 2, y: object.y + object.h / 2 });
const settled = page => page.evaluate(() => new Promise(resolve => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));

function near(object, point) {
  const center = centerOf(object);
  expect(center.x).toBeCloseTo(point.x, 0);
  expect(center.y).toBeCloseTo(point.y, 0);
}

/** Dépose ou colle des fichiers dessinés sur place, ou du texte. */
async function send(page, type, { images = [], files = [], text, at }) {
  return canvasOf(page).evaluate(async (surface, { type, images, files, text, at }) => {
    const data = new DataTransfer();
    for (const [name, w, h] of images) {
      const sample = document.createElement('canvas');
      sample.width = w;
      sample.height = h;
      sample.getContext('2d').fillRect(0, 0, w, h);
      data.items.add(new File([await new Promise(resolve => sample.toBlob(resolve, 'image/png'))], name, { type: 'image/png' }));
    }
    for (const [name, mime, content] of files) data.items.add(new File([content], name, { type: mime }));
    if (text) data.setData('text/plain', text);
    const box = surface.getBoundingClientRect();
    const event = type === 'drop'
      ? new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.x + box.width * at.x, clientY: box.y + box.height * at.y })
      : new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    if (type === 'paste') Object.defineProperty(event, 'clipboardData', { value: data });
    surface.dispatchEvent(event);
    return { width: box.width, height: box.height, handled: event.defaultPrevented };
  }, { type, images, files, text, at });
}

const chosen = (count, name = 'photo') => Array.from({ length: count }, (_, index) => ({
  name: `${name}-${index}.svg`, mimeType: 'image/svg+xml', buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${100 + index * 20}" height="80"><rect width="60" height="60"/></svg>`),
}));

for (const zoom of [0.5, 1, 2]) {
  test(`sur un tableau vide, la première image reste où on la lâche, à ${zoom * 100} %`, async ({ page }) => {
    await registerByApi(page, 'Lou Première');
    const board = await createBoardByApi(page, 'Première image');
    const id = board;
    const view = { x: 310, y: -235, zoom };
    const views = await openAtStartView(page, id, view);
    const at = { x: 0.7, y: 0.4 };
    const box = await send(page, 'drop', { images: [['a.png', 300, 200]], at });
    await expect.poll(async () => (await objectsOf(page, id)).length).toBe(1);
    const [image] = await objectsOf(page, id);
    near(image, { x: view.x + (at.x - 0.5) * box.width / zoom, y: view.y + (at.y - 0.5) * box.height / zoom });
    await settled(page);
    await page.waitForTimeout(400);
    expect(views.at(-1)).toMatchObject(view);
  });
}

test('collée ou choisie, la première image se pose au centre de l’écran, et la suivante se décale', async ({ page }) => {
  await registerByApi(page, 'Lou Centre');
  const view = { x: 120, y: 60, zoom: 1.5 };
  for (const way of ['paste', 'choose']) {
    const board = await createBoardByApi(page, 'Au centre ' + way);
    const id = board;
    const views = await openAtStartView(page, id, view);
    const add = () => way === 'paste' ? send(page, 'paste', { images: [['a.png', 120, 80]] })
      : page.locator('input[type=file][accept*="image/png"]').first().setInputFiles(chosen(1));
    await add();
    await expect.poll(async () => (await objectsOf(page, id)).length).toBe(1);
    near((await objectsOf(page, id))[0], view);
    await page.waitForTimeout(400);
    expect(views.at(-1)).toMatchObject(view);
    if (way !== 'paste') continue;
    await add();
    await expect.poll(async () => (await objectsOf(page, id)).length).toBe(2);
    // La suivante se range à côté, sans la couvrir ni faire bouger la vue.
    const [first, second] = await objectsOf(page, id);
    expect(second.x + second.w <= first.x || first.x + first.w <= second.x || second.y + second.h <= first.y || first.y + first.h <= second.y).toBe(true);
    expect(Math.hypot(second.x - first.x, second.y - first.y)).toBeLessThan(200);
    expect(views.at(-1)).toMatchObject(view);
  }
});

test('plusieurs images choisies ou collées ensemble se posent côte à côte, en une seule annulation', async ({ page }) => {
  await registerByApi(page, 'Lou Plusieurs');
  const board = await createBoardByApi(page, 'Plusieurs images');
  const id = board;
  await openAtStartView(page, id);
  const sideBySide = images => {
    for (const [index, a] of images.entries()) for (const b of images.slice(index + 1)) {
      expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
    }
  };
  await page.locator('input[type=file][accept*="image/png"]').first().setInputFiles(chosen(3));
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(3);
  sideBySide(await objectsOf(page, id));
  await undoReady(page);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(0);
  await send(page, 'paste', { images: [['a.png', 120, 80], ['b.png', 60, 90]] });
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(2);
  sideBySide(await objectsOf(page, id));
  await page.locator('input[type=file][accept*="image/png"]').first().setInputFiles(chosen(7));
  await expect(page.getByText('Ajoutez jusqu’à 6 images à la fois', { exact: false })).toBeVisible();
  expect(await objectsOf(page, id)).toHaveLength(2);
});

test('un dessin SVG, en fichier ou en code collé, devient une image nette et n’exécute ni ne charge rien', async ({ page }) => {
  await registerByApi(page, 'Lou Dessin');
  const board = await createBoardByApi(page, 'Dessin vectoriel');
  const id = board;
  await openAtStartView(page, id);
  const outside = [];
  page.on('request', request => { if (request.url().includes('piege')) outside.push(request.url()); });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" onload="window.piege=1"><script>window.piege = 1</script>'
    + '<image href="/piege.png" width="10" height="10"/><foreignObject width="50" height="50"><p xmlns="http://www.w3.org/1999/xhtml">x</p></foreignObject>'
    + '<circle cx="100" cy="50" r="40" fill="red"/></svg>';
  await send(page, 'drop', { files: [['dessin.svg', 'image/svg+xml', svg]], at: { x: 0.5, y: 0.5 } });
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(1);
  await send(page, 'paste', { text: svg.replace('viewBox="0 0 200 100"', 'width="90000" height="45000"') });
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(2);
  const [file, code] = await objectsOf(page, id);
  expect(file).toMatchObject({ type: 'image', w: 200, h: 100 });
  expect(code).toMatchObject({ type: 'image', w: 360, h: 180 });
  const drawn = await page.evaluate(async url => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return { width: canvas.width, height: canvas.height, middle: context.getImageData(1440, 720, 1, 1).data[0], corner: context.getImageData(2860, 20, 1, 1).data[3], piege: window.piege };
  }, file.url);
  expect(drawn).toMatchObject({ width: 2880, height: 1440, corner: 0 });
  expect(drawn.middle).toBeGreaterThan(240);
  expect(drawn.piege).toBeUndefined();
  expect(outside).toEqual([]);
  // Tel qu’une page web l’écrit, sans espace de noms.
  await send(page, 'paste', { text: '<svg viewBox="0 0 50 40"><rect width="50" height="40"/></svg>' });
  await expect.poll(async () => (await objectsOf(page, id)).at(-1)).toMatchObject({ type: 'image', w: 50, h: 40 });
  const layers = Array.from({ length: 30 }, (_, index) => `<g id="g${index + 1}"><use href="#g${index}"/><use href="#g${index}"/></g>`).join('');
  await send(page, 'paste', { text: `<svg xmlns="http://www.w3.org/2000/svg"><g id="g0"><rect width="1" height="1"/></g>${layers}</svg>` });
  const refusal = page.getByText('Ce dessin SVG est trop complexe. Enregistrez-le en PNG pour l’ajouter.', { exact: true });
  await expect(refusal).toBeVisible();
  // Un dessin dans le dessin échapperait au compte de ses éléments : il est refusé de même.
  const kept = (await objectsOf(page, id)).length;
  await send(page, 'paste', { text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><image width="9" height="9" href="data:image/svg+xml,%3Csvg/%3E"/></svg>' });
  await page.waitForTimeout(500);
  expect(await objectsOf(page, id)).toHaveLength(kept);
  // Un code coupé en route reste un texte.
  await send(page, 'paste', { text: '<svg xmlns="http://www.w3.org/2000/svg"><g></svg>' });
  await expect.poll(async () => (await objectsOf(page, id)).at(-1)?.type).toBe('text');
  await send(page, 'drop', { files: [['photo.heic', '', 'illisible']], at: { x: 0.3, y: 0.3 } });
  await expect(page.getByText('Ce navigateur ne lit pas les photos HEIC. Enregistrez la photo en JPEG, puis ajoutez-la.', { exact: true })).toBeVisible();
});

test('un dessin SVG se recadre sans perdre sa netteté, et l’annulation rend l’image entière', async ({ page }) => {
  await registerByApi(page, 'Lou Recadrage');
  const id = await createBoardByApi(page, 'Dessin recadré');
  await openAtStartView(page, id);
  await send(page, 'drop', { files: [['dessin.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="100" height="100" fill="red"/><rect x="100" width="100" height="100" fill="blue"/></svg>']], at: { x: 0.5, y: 0.5 } });
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(1);
  const [whole] = await objectsOf(page, id);
  await undoReady(page);
  await page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }).getByRole('button', { name: /^Recadrer/u }).click();
  const cropper = page.getByTestId('image-cropper');
  const bar = page.getByRole('group', { name: 'Recadrage', exact: true });
  await expect(bar.getByText('2880 × 1440 px')).toBeVisible();
  const box = await cropper.boundingBox();
  await page.mouse.move(box.x, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(bar.getByText('1440 × 1440 px')).toBeVisible();
  await bar.getByRole('button', { name: 'Valider', exact: true }).click();
  await expect(cropper).toHaveCount(0);
  await expect.poll(async () => (await objectsOf(page, id))[0]).toMatchObject({ x: whole.x + whole.w / 2, y: whole.y, w: whole.w / 2, h: whole.h });
  const [cropped] = await objectsOf(page, id);
  expect(await page.evaluate(async url => { const image = new Image(); image.src = url; await image.decode(); return [image.naturalWidth, image.naturalHeight]; }, cropped.url)).toEqual([1440, 1440]);
  await undoReady(page);
  await canvasOf(page).press('Control+z');
  await expect.poll(async () => (await objectsOf(page, id))[0]).toMatchObject({ x: whole.x, w: whole.w, url: whole.url });
});

test('Ctrl+C donne du texte aux autres logiciels ; dans un autre tableau, les post-it gardent la couleur de leurs étiquettes', async ({ page }) => {
  await registerByApi(page, 'Lou Étiquettes');
  const source = await createBoardByApi(page, 'Départ');
  const target = await createBoardByApi(page, 'Arrivée');
  const from = source;
  const to = target;
  const note = (text, x, tags) => ({ id: randomUUID(), type: 'sticky', text, x, y: 0, w: 160, h: 160, color: '#ffe16b', tags });
  await page.goto('/');
  const [first, second, known] = [note('=Coût', -200, ['Budget', 'Urgent']), note('Délai', 0, ['Budget']), note('Ici', 400, ['Urgent'])];
  for (const object of [first, second]) await writeAs(page, from, { kind: 'create', object });
  await writeAs(page, to, { kind: 'create', object: known });
  await writeAs(page, from, { kind: 'update', objectId: first.id, patch: { tags: first.tags }, expectedTags: first.tags,
    boardTags: { expected: [], next: [{ label: 'Budget', color: '#aa3300' }, { label: 'Urgent', color: '#113355' }] } });
  await writeAs(page, to, { kind: 'update', objectId: known.id, patch: { tags: known.tags }, expectedTags: known.tags,
    boardTags: { expected: [], next: [{ label: 'Urgent', color: '#22aa44' }] } });

  await openAtStartView(page, from);
  await canvasOf(page).press('ControlOrMeta+a');
  await canvasOf(page).press('ControlOrMeta+c');
  expect(await pastedText(page)).toBe("'=Coût\nDélai");
  const views = await openAtStartView(page, to);
  expect(views.length).toBeGreaterThan(0);
  await canvasOf(page).press('ControlOrMeta+v');
  await expect.poll(async () => (await objectsOf(page, to)).length).toBe(3);
  const colors = async () => Object.fromEntries((await sceneOf(page, to)).boardTags.tags.map(({ label, color }) => [label, color]));
  await expect.poll(colors).toEqual({ Urgent: '#22aa44', Budget: '#aa3300' });
  await undoReady(page);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await objectsOf(page, to)).length).toBe(1);

  await copyText(page, 'Texte d’ailleurs');
  await canvasOf(page).press('ControlOrMeta+v');
  await expect.poll(async () => (await objectsOf(page, to)).some(({ text }) => text === 'Texte d’ailleurs')).toBe(true);
});

test('« Copier » et « Coller ici » du menu gardent les objets et leurs couleurs, et laissent un texte lisible', async ({ page, browserName, context }) => {
  test.skip(browserName !== 'chromium', 'Seul Chromium laisse un essai autoriser la lecture du presse-papiers.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await registerByApi(page, 'Lou Menu');
  const [from, to] = [await createBoardByApi(page, 'Menu de départ'), await createBoardByApi(page, 'Menu d’arrivée')];
  await page.goto('/');
  const note = { id: randomUUID(), type: 'sticky', text: 'À <relire> & "signer"', x: -80, y: -80, w: 160, h: 160, color: '#ffe16b', tags: ['Budget'] };
  await writeAs(page, from, { kind: 'create', object: note });
  await writeAs(page, from, { kind: 'update', objectId: note.id, patch: { tags: note.tags }, expectedTags: note.tags,
    boardTags: { expected: [], next: [{ label: 'Budget', color: '#aa3300' }] } });
  await openAtStartView(page, from);
  const box = await canvasOf(page).boundingBox();
  await canvasOf(page).click({ button: 'right', position: { x: box.width / 2, y: box.height / 2 } });
  await chooseContextCommand(page.getByRole('menu', { name: /^Actions/ }).first(), 'Copier');
  await expect(page.getByText('Sélection copiée.', { exact: true })).toBeVisible();
  expect(await pastedText(page)).toBe(note.text);
  await openAtStartView(page, to);
  await canvasOf(page).click({ button: 'right', position: { x: box.width / 2 + 100, y: box.height / 2 + 50 } });
  await chooseContextCommand(page.getByRole('menu').first(), 'Coller ici');
  await expect.poll(async () => (await objectsOf(page, to)).length).toBe(1);
  const [pasted] = await objectsOf(page, to);
  expect(pasted).toMatchObject({ type: 'sticky', text: note.text, tags: ['Budget'] });
  near(pasted, { x: 100, y: 50 });
  await expect.poll(async () => (await sceneOf(page, to)).boardTags.tags).toEqual([{ label: 'Budget', color: '#aa3300' }]);
});

test('un texte mis en forme, coupé puis collé au clavier, revient entier, espaces insécables comprises', async ({ page }) => {
  await registerByApi(page, 'Lou Coupe');
  const id = await createBoardByApi(page, 'Couper');
  await openAtStartView(page, id);
  const words = 'Budget\u00a0: voir https://example.test/guide «\u00a0ici\u00a0»';
  await send(page, 'paste', { text: words });
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(1);
  const formats = async () => {
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const archive = await (await page.request.get(`/api/boards/${id}/native-archive`, { headers: { 'X-Canevif-Account': user.id,
      'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1' } })).json();
    return JSON.stringify(archive).match(/"runs":\[.*?\]/gu);
  };
  const before = { text: (await objectsOf(page, id))[0].text, formats: await formats() };
  expect(before.formats).toHaveLength(1);
  await expect(canvasOf(page)).toBeVisible();
  await undoReady(page);
  await canvasOf(page).press('ControlOrMeta+x');
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(0);
  await canvasOf(page).press('ControlOrMeta+v');
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(1);
  expect({ text: (await objectsOf(page, id))[0].text, formats: await formats() }).toEqual(before);
});
