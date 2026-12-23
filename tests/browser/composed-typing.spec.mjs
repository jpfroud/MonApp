import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, slowReceipts } from './support.mjs';

const editor = page => page.getByTestId('canvas-text-editor');
/** Champ ouvert sans attendre le serveur, sur cette page seulement. */
const next = page => page.getByTestId('canvas-next-field');
const returned = page => page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
const note = (id, x, text) => ({ id, type: 'sticky', x, y: -100, w: 200, h: 200, text, color: '#ffeb84', fontSize: 26 });

async function open(page) {
  const sent = [];
  const network = await slowReceipts(page, message => sent.push(JSON.stringify(message)));
  await registerByApi(page, 'Anne Accent');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Accents', objects: [note('a', -260, 'Un'), note('b', 40, 'Deux')] } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, board.id);
  const area = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  await page.mouse.dblclick(...at(-160, 0));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+b');
  return { network, sent, at, read, texts: async () => (await read()).map(({ text }) => text) };
}

/** Accent circonflexe puis « e » d’un clavier français. Seul Chromium laisse un essai composer ; ailleurs, le texte arrive déjà composé. */
async function circumflex(page, during = async () => undefined) {
  if (page.context().browser().browserType().name() !== 'chromium') {
    await during();
    await page.keyboard.insertText('ê');
    return;
  }
  const keyboard = await page.context().newCDPSession(page);
  await keyboard.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Dead', code: 'BracketLeft', windowsVirtualKeyCode: 229 });
  await keyboard.send('Input.imeSetComposition', { text: '^', selectionStart: 1, selectionEnd: 1 });
  await keyboard.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Dead', code: 'BracketLeft', windowsVirtualKeyCode: 219 });
  await during();
  await keyboard.send('Input.insertText', { text: 'ê' });
}

const ways = [
  ['Tab', page => page.keyboard.press('Tab'), ['Un', 'Deux', 'être 😀 fêté']],
  ['clic sur une autre note', (page, at) => page.mouse.click(...at(140, 64)), ['Un', 'Deuxêtre 😀 fêté']],
  ['Échap', page => page.keyboard.press('Escape'), ['Unêtre 😀 fêté', 'Deux']],
];
for (const [name, leave, expected] of ways) {
  test(`${name}, puis un accent composé, un émoji et des lettres avant la réponse : tout arrive, dans l’ordre, et rien ne part avant`, async ({ page }) => {
    const { network, sent, at, read, texts } = await open(page);
    network.hold();
    await leave(page, at);
    await expect(next(page)).toBeFocused();
    const objects = await read();
    await circumflex(page);
    await page.keyboard.type('tre ');
    await page.keyboard.insertText('😀');
    await page.keyboard.type(' f');
    await circumflex(page);
    await page.keyboard.insertText('té');
    await expect(next(page)).toHaveValue('');
    // Ni objet créé d’avance, ni texte montré aux autres.
    expect((await read()).length).toBe(objects.length);
    expect(sent.filter(message => message.includes('tre'))).toEqual([]);
    network.resume();
    await expect(editor(page)).toHaveValue(expected.find(text => text.includes('fêté')));
    await expect(editor(page)).toBeFocused();
    await expect(next(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect.poll(texts).toEqual(expected);
  });
}

for (const [name, leave, expected] of ways.slice(0, 2)) {
  test(`${name} : la réponse arrive au milieu d’un accent, qui se termine quand même`, async ({ page }) => {
    const { network, at, texts } = await open(page);
    network.hold();
    await leave(page, at);
    await expect(next(page)).toBeFocused();
    await page.keyboard.type('f');
    await circumflex(page, async () => {
      network.resume();
      await expect.poll(texts).toHaveLength(expected.length);
      await page.waitForTimeout(150);
    });
    await page.keyboard.type('te');
    await page.keyboard.press('Escape');
    await expect.poll(texts).toEqual(expected.map(text => text.replace('être 😀 fêté', 'fête')));
  });
}

test('le serveur ne répond plus : le texte composé est rendu, sans note fantôme', async ({ page }) => {
  const { network, texts } = await open(page);
  network.hold();
  await page.keyboard.press('Tab');
  await expect(next(page)).toBeFocused();
  await circumflex(page);
  await page.keyboard.type('tre');
  network.cut();
  const text = returned(page).getByRole('textbox', { name: 'Votre texte', exact: true });
  await expect(text).toHaveValue('être');
  expect((await texts()).length).toBe(2);
});

for (const bold of [false, true]) {
  test(`${bold ? 'texte mis en forme' : 'texte simple'} quitté, puis Ctrl+A, G, C, V, V sans attendre : deux copies groupées, l’une à côté de l’autre`, async ({ page }) => {
    const { network, read } = await open(page);
    if (!bold) await page.keyboard.press('Control+b');
    await page.keyboard.type('!');
    network.hold();
    await page.keyboard.press('Escape');
    for (const key of 'agcvv') await page.keyboard.press(`Control+${key}`);
    network.resume();
    await expect.poll(async () => (await read()).length).toBe(6);
    await expect.poll(async () => (await read()).every(({ groupId }) => groupId)).toBe(true);
    const objects = await read();
    expect(new Set(objects.map(({ groupId }) => groupId)).size).toBe(3);
    for (const [index, one] of objects.entries()) {
      for (const other of objects.slice(index + 1)) {
        expect(one.x + one.w <= other.x || other.x + other.w <= one.x || one.y + one.h <= other.y || other.y + other.h <= one.y).toBe(true);
      }
    }
  });
}
