import { expect, test } from '@playwright/test';
import { gridAreaByApi, openAtStartView, registerByApi, slowReceipts } from './support.mjs';

const editor = page => page.getByTestId('canvas-text-editor');
const letters = 'abcdefghijklmnopqrstuvwxyz0123456789'.repeat(2);
const note = { id: 'note', type: 'sticky', x: -260, y: -100, w: 200, h: 200, text: 'Première', color: '#ffeb84', fontSize: 26 };
const node = { id: 'note', type: 'rect', shape: 'rounded-rectangle', text: 'Première', x: -250, y: -40, w: 180, h: 80, mindMapParentId: null };

for (const [name, source, grid] of [['une note', note], ['une note d’une zone en grille', note, true], ['un nœud de carte mentale', node]]) {
  test(`${name} puis Tab, sans cesser de taper : chaque signe arrive dans la suite, dans l’ordre`, async ({ page }) => {
    // Le premier règle le zoom quand rien ne s’écrit.
    const typed = `-${letters}`;
    const network = await slowReceipts(page);
    await registerByApi(page, 'Anne Rafale');
    const response = await page.request.post('/api/boards/import', { data: { name: 'Frappe sans pause', objects: [source] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    if (grid) await gridAreaByApi(page, board.id, [source.id], { x: -280, y: -160, w: 640, text: 'Zone' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openAtStartView(page, board.id);
    const area = await page.getByTestId('board-canvas').boundingBox();
    await page.mouse.dblclick(area.x + area.width / 2 - 160, area.y + area.height / 2);
    await expect(editor(page)).toHaveValue('Première');
    await expect(editor(page)).toBeFocused();
    // La réponse du serveur tombe chaque fois à un autre moment de la frappe.
    for (const delay of [5, 14, 23, 32]) {
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+b');
      network.hold();
      await page.keyboard.press('Tab');
      await expect.poll(network.waiting).toBeGreaterThan(0);
      const typing = page.keyboard.type(typed, { delay: 1 });
      await page.waitForTimeout(delay);
      network.resume();
      await typing;
      await expect(editor(page)).toHaveValue(typed);
    }
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects
      .filter(({ type }) => type === source.type).map(({ text }) => text)).toEqual(['Première', typed, typed, typed, typed]);
  });
}

for (const [name, leave, kept] of [
  ['clic sur une autre note', (page, at) => page.mouse.click(...at(140, 64)), 'Seconde'],
  ['Échap', page => page.keyboard.press('Escape'), 'Première'],
]) {
  test(`${name}, sans cesser de taper : chaque lettre s’ajoute à la note choisie, dans l’ordre`, async ({ page }) => {
    const network = await slowReceipts(page);
    await registerByApi(page, 'Anne Rafale');
    const response = await page.request.post('/api/boards/import', { data: { name: 'Frappe sans pause',
      objects: [note, { ...note, id: 'autre', x: 40, text: 'Seconde' }] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openAtStartView(page, board.id);
    const area = await page.getByTestId('board-canvas').boundingBox();
    const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
    const texts = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.map(({ text }) => text);
    let expected = kept;
    for (const delay of [5, 14, 23, 32]) {
      await page.mouse.dblclick(...at(-160, 0));
      await expect(editor(page)).toBeFocused();
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+b');
      network.hold();
      await leave(page, at);
      await expect.poll(network.waiting).toBeGreaterThan(0);
      const typing = page.keyboard.type(letters, { delay: 1 });
      await page.waitForTimeout(delay);
      network.resume();
      await typing;
      expected += letters;
      await expect(editor(page)).toHaveValue(expected);
      await page.keyboard.press('Escape');
      await expect.poll(texts).toEqual(kept === 'Première' ? [expected, 'Seconde'] : ['Première', expected]);
      await expect(editor(page)).toHaveCount(0);
    }
  });
}

test('double-cliquer une note pendant que la précédente s’enregistre, puis commencer par une espace : elle s’écrit', async ({ page }) => {
  const network = await slowReceipts(page);
  await registerByApi(page, 'Anne Rafale');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Espace en tête',
    objects: [note, { ...note, id: 'autre', x: 40, text: '' }] } });
  const { board } = await response.json();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, board.id);
  const area = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
  await page.mouse.dblclick(...at(-160, 0));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  network.hold();
  await page.mouse.dblclick(...at(140, 0));
  await expect.poll(network.waiting).toBeGreaterThan(0);
  await page.keyboard.type(' un deux', { delay: 5 });
  network.resume();
  await expect(editor(page)).toHaveValue(' un deux');
  await expect(editor(page)).toBeFocused();
});

test('un double-clic puis un clic ailleurs, pendant l’enregistrement : la frappe va à la dernière note choisie', async ({ page }) => {
  const network = await slowReceipts(page);
  await registerByApi(page, 'Anne Rafale');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Dernier choix',
    objects: [note, { ...note, id: 'deux', x: 40, text: 'Seconde' }, { ...note, id: 'trois', x: 280, text: 'Tierce' }] } });
  const { board } = await response.json();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, board.id);
  const area = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
  const texts = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.map(({ text }) => text);
  await page.mouse.dblclick(...at(-160, 0));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  network.hold();
  await page.mouse.dblclick(...at(140, 0));
  await expect.poll(network.waiting).toBeGreaterThan(0);
  // Assez loin du double-clic pour ne pas le prolonger.
  await page.waitForTimeout(600);
  await page.mouse.click(...at(380, 64));
  await page.keyboard.type('abc', { delay: 5 });
  network.resume();
  await expect(editor(page)).toHaveValue(/abc/u);
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Première', 'Seconde', expect.stringContaining('abc')]);
  expect((await texts())[2]).toContain('Tierce');
});

test('un double-clic puis un clic dans le vide, pendant l’enregistrement : la touche redevient un raccourci', async ({ page }) => {
  const network = await slowReceipts(page);
  await registerByApi(page, 'Anne Rafale');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Clic dans le vide', objects: [note, { ...note, id: 'deux', x: 40, text: 'Seconde' }] } });
  const { board } = await response.json();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, board.id);
  const area = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
  await page.mouse.dblclick(...at(-160, 0));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  network.hold();
  await page.mouse.dblclick(...at(140, 0));
  await expect.poll(network.waiting).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  await page.mouse.click(...at(0, 260));
  await page.keyboard.press('r');
  network.resume();
  await expect(page.getByRole('dialog', { name: /^Textes? non ajoutés?$/u })).toHaveCount(0);
  await expect(editor(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog', { name: /^Textes? non ajoutés?$/u })).toHaveCount(0);
  const { objects } = await (await page.request.get(`/api/boards/${board.id}`)).json();
  expect(objects.map(({ text }) => text)).toEqual(['Première', 'Seconde']);
});
