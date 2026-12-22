import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, undoReady } from './support.mjs';

const surface = page => page.getByTestId('board-canvas');
const editor = page => page.getByTestId('canvas-text-editor');
const waiting = page => page.getByTestId('canvas-typing-field');
const picked = page => editor(page).evaluate(field => field.value.slice(field.selectionStart, field.selectionEnd));
const caret = page => editor(page).evaluate(field => field.selectionStart === field.selectionEnd ? field.selectionStart : `${field.selectionStart}-${field.selectionEnd}`);
/** Deux lignes de texte aligné à gauche, assez grandes pour viser un mot sans dépendre de la police. */
const label = (id, fields) => ({ id, type: 'text', x: -300, y: -40, w: 600, h: 100, text: 'Ouvrir la porte\nensuite', fontSize: 32, textAlign: 'left', ...fields });

async function open(page, objects) {
  await registerByApi(page, 'Anne Curseur');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Curseur au clic', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, board.id);
  const area = await surface(page).boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
  return {
    id: board.id, at,
    text: async id => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(object => object.id === id)?.text,
    object: async id => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(object => object.id === id),
  };
}
/** Assez long pour que deux clics ne fassent pas un double-clic. */
const pause = page => page.waitForTimeout(600);

test('un clic sélectionne, le suivant place le curseur là où l’on clique', async ({ page }) => {
  const { at, text } = await open(page, [label('curseur')]);
  await page.mouse.click(...at(-290, -18));
  await expect(waiting(page)).toBeFocused();
  await expect(editor(page)).toHaveCount(0);
  await pause(page);
  await page.mouse.click(...at(-296, -18));
  await expect(editor(page)).toBeFocused();
  expect(await caret(page)).toBe(0);
  await page.keyboard.type('À ');
  await expect(editor(page)).toHaveValue('À Ouvrir la porte\nensuite');
  await page.keyboard.press('Escape');
  await expect.poll(() => text('curseur')).toBe('À Ouvrir la porte\nensuite');

  // Au bout d’une ligne, à sa hauteur : la fin de cette ligne.
  await pause(page);
  await page.mouse.click(...at(250, -18));
  await expect(editor(page)).toBeFocused();
  expect(await caret(page)).toBe('À Ouvrir la porte'.length);
  await page.keyboard.type(' bleue');
  await page.keyboard.press('Escape');
  await expect.poll(() => text('curseur')).toBe('À Ouvrir la porte bleue\nensuite');
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => text('curseur')).toBe('À Ouvrir la porte\nensuite');
});

test('deux clics prennent le mot, trois tout le texte, et taper remplace seulement ce qui est choisi', async ({ page }) => {
  const { at, text } = await open(page, [label('mot')]);
  await page.mouse.dblclick(...at(-270, -18));
  await expect(editor(page)).toBeFocused();
  expect(await picked(page)).toBe('Ouvrir');
  await page.keyboard.type('Fermer');
  await page.keyboard.press('Escape');
  await expect.poll(() => text('mot')).toBe('Fermer la porte\nensuite');

  // Objet déjà choisi : le premier clic ouvre la saisie, le deuxième prend le mot.
  await pause(page);
  await page.mouse.dblclick(...at(-280, 24));
  await expect.poll(() => picked(page)).toBe('ensuite');
  await page.keyboard.press('Escape');
  await pause(page);
  await page.mouse.click(...at(-270, -18), { clickCount: 3 });
  await expect.poll(() => picked(page)).toBe('Fermer la porte\nensuite');
  await page.keyboard.press('Escape');
});

test('glisser par le texte déplace l’objet, un clic à côté des lignes n’ouvre rien', async ({ page }) => {
  const { at, object } = await open(page, [{ id: 'note', type: 'sticky', x: -80, y: -80, w: 160, h: 160, text: 'Idée', fontSize: 24, color: '#ffeb84' }]);
  await page.mouse.click(...at(0, 0));
  await expect(waiting(page)).toBeFocused();
  await pause(page);
  await page.mouse.click(...at(0, 64));
  await pause(page);
  await expect(editor(page)).toHaveCount(0);
  await page.mouse.move(...at(0, 0));
  await page.mouse.down();
  await page.mouse.move(...at(120, 40), { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await object('note')).x).toBe(40);
  await expect(editor(page)).toHaveCount(0);
  // Double-clic à côté des lignes : la saisie reprend à la fin, rien n’est effacé.
  await page.mouse.dblclick(...at(120, 104));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(' neuve');
  await expect(editor(page)).toHaveValue('Idée neuve');
});

test('un objet tourné, une forme et une note suivent le même geste ; verrouillé ou en lecture seule, rien ne s’ouvre', async ({ page, browser, baseURL }) => {
  const objects = [
    // Tourné d’un quart de tour : son texte descend, de -120 à 120, contre le bord droit.
    label('tourne', { x: -420, y: -30, w: 240, h: 60, rotation: 90, rotationActive: true, text: 'Tourner' }),
    { id: 'forme', type: 'rect', x: -80, y: -60, w: 220, h: 110, text: 'Forme', fontSize: 28, textAlign: 'center' },
    label('verrou', { y: 150, h: 50, text: 'Verrou', locked: true }),
  ];
  const { id, at } = await open(page, objects);
  for (const [x, y, value, expected] of [[-290, -118, 'Tourner', 0], [-290, 60, 'Tourner', 7], [-40, -5, 'Forme', 0], [100, -5, 'Forme', 5]]) {
    await page.mouse.click(...at(x, y));
    await expect(waiting(page)).toBeFocused();
    await pause(page);
    await page.mouse.click(...at(x, y));
    await expect(editor(page)).toHaveValue(value);
    expect(await caret(page)).toBe(expected);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await pause(page);
  }
  await page.mouse.click(...at(-280, 172));
  await pause(page);
  await page.mouse.click(...at(-280, 172));
  await pause(page);
  await expect(editor(page)).toHaveCount(0);

  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    await grantByApi(page, id, await registerByApi(reader, 'Lou Lecture'), 'viewer');
    await reader.goto(`/?board=${id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.mouse.click(...at(30, -5));
    await pause(reader);
    await reader.mouse.click(...at(30, -5));
    await pause(reader);
    await expect(editor(reader)).toHaveCount(0);
  } finally { await context.close(); }
});

test('double-clic sur une note écrite puis Tab : la note suivante s’ouvre, autant de fois que voulu', async ({ page }) => {
  const note = { id: 'depart', type: 'sticky', x: -300, y: -80, w: 160, h: 160, text: 'Une idée', fontSize: 24, color: '#bde9e1' };
  const { id, at } = await open(page, [note]);
  const notes = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.sort((a, b) => a.x - b.x);
  const texts = async () => (await notes()).map(object => object.text ?? '');
  await page.mouse.dblclick(...at(-220, 0));
  await expect(editor(page)).toBeFocused();
  expect(['Une', 'idée']).toContain(await picked(page));
  await page.keyboard.press('Tab');
  await expect(editor(page)).toHaveValue('');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Deux');
  // Le curseur n’a pas besoin d’être à la fin.
  await page.keyboard.press('Home');
  await page.keyboard.press('Tab');
  await expect(editor(page)).toHaveValue('');
  await page.keyboard.type('Trois');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Une idée', 'Deux', 'Trois']);
  for (const object of await notes()) expect(object).toMatchObject({ type: 'sticky', y: note.y, w: note.w, h: note.h, color: note.color });

  // Échap rend la main au tableau : Tab n’ajoute alors plus rien.
  await page.keyboard.press('Tab');
  await expect(editor(page)).toHaveCount(0);
  expect(await texts()).toHaveLength(3);
});
