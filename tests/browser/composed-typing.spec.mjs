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

/** Saisie composée jouée dans la page : elle seule enchaîne deux fins et débuts dans la même tâche, sous les trois moteurs. */
const compose = (page, steps) => next(page).evaluate((input, played) => {
  for (const [type, value] of played) {
    if (type === 'compositionend') input.value = value;
    input.dispatchEvent(new CompositionEvent(type, { bubbles: true, data: value }));
  }
}, steps);

for (const [name, leave, expected] of ways) {
  test(`${name} : deux syllabes coréennes sans pause arrivent, même si la réponse tombe entre elles`, async ({ page }) => {
    const { network, at, texts } = await open(page);
    network.hold();
    await leave(page, at);
    await expect(next(page)).toBeFocused();
    await compose(page, [['compositionstart', ''], ['compositionend', '가'], ['compositionstart', '']]);
    network.resume();
    await expect.poll(texts).toHaveLength(expected.length);
    await page.waitForTimeout(150);
    await compose(page, [['compositionend', '가나']]);
    await expect(editor(page)).toHaveValue(expected.find(text => text.includes('fêté')).replace('être 😀 fêté', '가나'));
    await page.keyboard.press('Escape');
    await expect.poll(texts).toEqual(expected.map(text => text.replace('être 😀 fêté', '가나')));
    await expect(returned(page)).toHaveCount(0);
  });
}

test('une touche collée à la fin d’un accent, réponse déjà arrivée, va dans la saisie qui s’ouvre', async ({ page }) => {
  const { network, texts } = await open(page);
  network.hold();
  await page.keyboard.press('Tab');
  await expect(next(page)).toBeFocused();
  await compose(page, [['compositionstart', '']]);
  network.resume();
  await expect.poll(texts).toHaveLength(3);
  await page.waitForTimeout(150);
  // Un essai ne peut pas laisser le navigateur écrire la lettre lui-même : elle doit seulement rester permise, dans le bon champ.
  const outcome = await next(page).evaluate(input => {
    input.value = 'ê';
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'ê' }));
    const allowed = input.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', bubbles: true, cancelable: true }));
    return [allowed, document.activeElement.dataset.testid, document.activeElement.value];
  });
  expect(outcome).toEqual([true, 'canvas-text-editor', 'ê']);
  await page.keyboard.type('tre');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Un', 'Deux', 'être']);
});

test('Tab puis Ctrl+V avant la réponse : le texte collé suit la frappe, lignes comprises', async ({ page }) => {
  const { network, texts } = await open(page);
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('Un\nlong');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  network.hold();
  await page.keyboard.press('Tab');
  await expect(next(page)).toBeFocused();
  await page.keyboard.type('x');
  await page.keyboard.press('Control+v');
  await page.keyboard.type('y');
  network.resume();
  await expect(editor(page)).toHaveValue('xUn\nlongy');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Un\nlong', 'Deux', 'xUn\nlongy']);
});

test('petit écran : toucher « Post-it » avant la réponse rend la frappe destinée à une autre note', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { network, at, texts } = await open(page);
  network.hold();
  await page.mouse.click(...at(140, 64));
  await expect(next(page)).toBeFocused();
  await page.keyboard.type('note');
  // Safari ne donne pas le curseur au bouton touché : seul l’appui compte.
  await page.getByRole('button', { name: 'Post-it (N)', exact: true }).evaluate(button => button.click());
  await expect(returned(page).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('note');
  network.resume();
  await expect.poll(async () => (await texts()).slice(0, 2)).toEqual(['Un', 'Deux']);
});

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

test('un clic sur le tableau au milieu d’un accent, avant la réponse : le texte composé suit la frappe', async ({ page }) => {
  const { network, at, texts } = await open(page);
  network.hold();
  await page.keyboard.press('Tab');
  await expect(next(page)).toBeFocused();
  await page.keyboard.type('abc');
  await circumflex(page, () => page.mouse.click(...at(0, 300)));
  await expect(next(page)).toHaveValue('');
  network.resume();
  // Hors de Chromium, l’accent arrive d’un bloc après le clic : il ne va nulle part, comme avant.
  const composes = page.context().browser().browserType().name() === 'chromium';
  await expect.poll(texts).toEqual(['Un', 'Deux', composes ? 'abcê' : 'abc']);
  await expect(returned(page)).toHaveCount(0);
});
