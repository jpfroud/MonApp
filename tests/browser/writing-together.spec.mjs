import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, slowReceipts, writeAs } from './support.mjs';

const viewport = { width: 1300, height: 840 };
const field = page => page.getByTestId('canvas-text-editor');
const returned = page => page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
const given = page => returned(page).getByRole('textbox', { name: 'Votre texte', exact: true });
const bold = (text, start, end) => ({ version: 1, label: { basis: text, runs: [{ start, end, bold: true }] } });

/** Anne et Bruno, éditeurs du même tableau ; Bruno n’agit que par le serveur. */
async function shared(page, browser, baseURL, objects, textFormats = []) {
  const network = await slowReceipts(page);
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Écrit');
  const context = await browser.newContext({ baseURL });
  const other = await context.newPage();
  const bruno = await registerByApi(other, 'Bruno Écrit');
  await other.goto('/');
  const items = objects.map(object => ({ id: randomUUID(), type: 'sticky', x: -100, y: -100, w: 200, h: 200, color: '#fff1aa', ...object }));
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const created = await page.request.post('/api/boards/import', { headers, data: { format: 'canevif-board', version: 2, name: 'Écrire à deux',
    scene: { objects: items, textFormats: textFormats.map((format, index) => ({ objectId: items[index].id, format })) } } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  await grantByApi(page, id, bruno, 'editor');
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x = 0, y = 0) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const scene = async () => (await (await page.request.get('/api/boards/' + id)).json()).objects;
  return { id, items, at, scene, network, close: () => context.close(),
    text: async (index = 0) => (await scene()).find(object => object.id === items[index].id)?.text,
    write: body => writeAs(other, id, body),
    async open(x, y) {
      await page.mouse.dblclick(...at(x, y));
      await expect(field(page)).toBeFocused();
      await page.keyboard.press('ControlOrMeta+End');
    } };
}

for (const [name, formats] of [['en gras', [bold('Idées', 0, 5)]], ['simple', []]]) {
  test(`objet verrouillé pendant la frappe d’un texte ${name} : le texte revient, et l’on peut écrire ailleurs (A66, A67)`, async ({ page, browser, baseURL }) => {
    const board = await shared(page, browser, baseURL, [{ text: 'Idées' }, { text: 'Autre', x: 160 }], formats);
    try {
      await board.open();
      // Le verrou arrive au milieu de la phrase.
      await Promise.all([board.write({ kind: 'update', objectId: board.items[0].id, patch: { locked: true } }), page.keyboard.type(' un deux trois quatre', { delay: 60 })]);
      await expect(given(page)).toHaveValue('Idées un deux trois quatre');
      await returned(page).getByRole('button', { name: 'Fermer', exact: true }).last().click();
      await expect(field(page)).toHaveCount(0);
      await board.open(260, 0);
      await page.keyboard.type(' suite');
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect.poll(() => board.text(1)).toBe('Autre suite');
    } finally { await board.close(); }
  });
}

test('post-it supprimé par quelqu’un, puis Tab et la suite : tout revient (A83)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }]);
  try {
    await board.open();
    await Promise.all([board.write({ kind: 'delete', objectId: board.items[0].id }), page.keyboard.type(' un deux trois quatre', { delay: 60 })]);
    await page.keyboard.press('Tab');
    await page.keyboard.type('suite');
    await expect(given(page)).toHaveValue('Idées un deux trois quatre\nsuite');
  } finally { await board.close(); }
});

test('Ctrl+Z dans un champ défait un mot, pas une lettre (H94)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }, { type: 'frame', text: 'Zone', x: 160, y: -100, w: 200, h: 200 }]);
  try {
    await board.open();
    await page.keyboard.type(' nouvelles', { delay: 60 });
    await page.keyboard.press('ControlOrMeta+z');
    await expect(field(page)).toHaveValue('Idées');
    await page.keyboard.press('Escape');
    await page.mouse.dblclick(...board.at(180, -110));
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('nouvelle', { delay: 60 });
    await page.keyboard.press('ControlOrMeta+z');
    await expect(field(page)).toHaveValue('Zone');
  } finally { await board.close(); }
});

test('Ctrl+Entrée juste après Tab garde le second texte (A51)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un' }]);
  try {
    await board.open();
    await page.keyboard.type(' de plus');
    board.network.hold();
    await page.keyboard.press('Tab');
    await expect.poll(() => board.network.waiting()).toBeGreaterThan(0);
    await page.keyboard.type('Deux');
    await page.keyboard.press('ControlOrMeta+Enter');
    board.network.resume();
    await expect.poll(async () => (await board.scene()).map(({ text }) => text).sort()).toEqual(['Deux', 'Un de plus']);
    await expect(returned(page)).toHaveCount(0);
    await expect(field(page)).toHaveCount(0);
  } finally { await board.close(); }
});

test('Ctrl+Entrée, un clic à côté ou deux Échap juste après Tab gardent le second texte (A51, A16)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un' }]);
  try {
    for (const [text, finish] of [['Clic', () => page.mouse.click(...board.at(-400, -250))], ['Deux échap', async () => { await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); }]]) {
      await board.open();
      await page.keyboard.type('.');
      board.network.hold();
      await page.keyboard.press('Tab');
      await expect.poll(() => board.network.waiting()).toBeGreaterThan(0);
      await page.keyboard.type(text);
      await finish();
      await page.keyboard.type('vh');
      board.network.resume();
      await expect.poll(async () => (await board.scene()).map(({ text }) => text)).toContain(text);
      await expect(returned(page)).toHaveCount(0);
      await expect(field(page)).toHaveCount(0);
      await expect(page.locator('.object-bar')).toHaveCount(0);
    }
  } finally { await board.close(); }
});

test('une image collée pendant la frappe se pose sur le tableau (A41)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un' }]);
  try {
    await board.open();
    await field(page).evaluate(async area => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 40;
      const blob = await new Promise(done => canvas.toBlob(done));
      const data = new DataTransfer();
      data.items.add(new File([blob], 'image.png', { type: 'image/png' }));
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      area.dispatchEvent(event);
    });
    // Comme toute image ajoutée pendant une saisie, elle se pose à la fin.
    await expect(page.getByText('Les images ajoutées se poseront à la fin de votre saisie.')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(async () => (await board.scene()).map(({ type }) => type).sort()).toEqual(['image', 'sticky']);
  } finally { await board.close(); }
});

test('un post-it copié se colle dans un texte ouvert tel qu’il est écrit (A18)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: '+33 1 23\nlundi' }, { text: 'Tel ', x: 160 }]);
  try {
    await page.mouse.click(...board.at());
    // Le presse-papiers du Firefox d’essai ne garde que le texte : copie et collage partagent ici leurs données.
    const send = type => page.evaluate(name => {
      window.keptClipboard ??= new DataTransfer();
      const event = new Event(name, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: window.keptClipboard });
      document.activeElement.dispatchEvent(event);
    }, type);
    await send('copy');
    await board.open(260, 0);
    await send('paste');
    await expect(field(page)).toHaveValue('Tel +33 1 23\nlundi');
  } finally { await board.close(); }
});

test('clavier russe : Ctrl+Z annule, Ctrl+D double (A36)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un' }]);
  const press = (key, code) => page.evaluate(([key, code]) => document.activeElement.dispatchEvent(
    new KeyboardEvent('keydown', { key, code, ctrlKey: true, bubbles: true, cancelable: true })), [key, code]);
  try {
    await page.mouse.click(...board.at());
    await press('в', 'KeyD');
    await expect.poll(async () => (await board.scene()).length).toBe(2);
    await press('я', 'KeyZ');
    await expect.poll(async () => (await board.scene()).length).toBe(1);
  } finally { await board.close(); }
});

test('un document de trois pages se colle en plusieurs textes, et un seul « Annuler » les retire (K2)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un' }]);
  const text = Array.from({ length: 180 }, (_, index) => `Paragraphe ${index}. ${'Une phrase du compte rendu. '.repeat(4)}`.trim()).join('\n\n');
  try {
    await page.getByTestId('board-canvas').focus();
    await page.evaluate(value => {
      const data = new DataTransfer();
      data.setData('text/plain', value);
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      document.activeElement.dispatchEvent(event);
    }, text);
    await expect(page.getByText(/ses paragraphes se suivent dans \d+ textes/u)).toBeVisible();
    await page.getByRole('button', { name: 'Coller en paragraphes', exact: true }).click();
    const texts = async () => (await board.scene()).filter(({ type }) => type === 'text').sort((a, b) => a.y - b.y).map(({ text }) => text);
    await expect.poll(async () => (await texts()).join('\n').split('\n').length).toBe(180);
    expect((await texts()).join('\n')).toBe(text.replaceAll('\n\n', '\n'));
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await texts()).length).toBe(0);
  } finally { await board.close(); }
});
