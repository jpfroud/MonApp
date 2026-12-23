import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, undoReady, writeAs } from './support.mjs';

const surface = page => page.getByTestId('board-canvas');
const editor = page => page.getByTestId('canvas-text-editor');
const button = (page, name) => page.getByRole('button', { name, exact: true });

/** Une note déplacée de 100 px, puis ouverte sans rien y écrire. */
async function openMovedNote(page) {
  await registerByApi(page, 'Anne Retour');
  const objects = [{ id: 'note', type: 'sticky', x: -260, y: -100, w: 200, h: 200, text: 'Première', color: '#ffeb84', fontSize: 26 }];
  const response = await page.request.post('/api/boards/import', { data: { name: 'Annuler dans un texte ouvert', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, board.id);
  const area = await surface(page).boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
  const note = async () => {
    const { x, text } = (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects[0];
    return { x, text };
  };
  await page.mouse.move(...at(-160, 60));
  await page.mouse.down();
  await page.mouse.move(...at(-60, 60), { steps: 5 });
  await page.mouse.up();
  await expect.poll(note).toEqual({ x: -160, text: 'Première' });
  await undoReady(page);
  await page.mouse.dblclick(...at(-60, 0));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  return { id: board.id, note };
}

/** Envoie une copie ou un collage au champ, et rend ce que le presse-papiers contient. Firefox sans écran ne garde que le texte simple. */
const clipboard = (page, type, content = {}) => editor(page).evaluate((field, { type, content }) => {
  const data = new DataTransfer();
  for (const [format, value] of Object.entries(content)) data.setData(format, value);
  const event = new ClipboardEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: data });
  field.dispatchEvent(event);
  return Object.fromEntries(data.types.map(format => [format, data.getData(format)]));
}, { type, content });

/** Colle le mot de la note en gras : ce collage passe par l’application, le champ n’en garde pas trace. */
async function pasteBoldWord(page) {
  await page.keyboard.press('Control+b');
  const copied = await clipboard(page, 'copy');
  await page.keyboard.press('Control+z');
  await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+End');
  await clipboard(page, 'paste', copied);
  await expect(editor(page)).toHaveValue('PremièrePremière');
}

const gestures = {
  'mettre en gras': {
    make: page => page.keyboard.press('Control+b'),
    done: page => expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'true'),
    undone: page => expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'false'),
  },
  'faire une liste': {
    make: async page => {
      await button(page, 'Format du texte').click();
      await button(page, 'Liste à puces').click();
    },
    done: page => expect(button(page, 'Liste à puces')).toHaveAttribute('aria-pressed', 'true'),
    undone: page => expect(button(page, 'Liste à puces')).toHaveAttribute('aria-pressed', 'false'),
  },
  'coller': {
    make: pasteBoldWord,
    done: async page => {
      await editor(page).evaluate(field => field.setSelectionRange(10, 14));
      await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'true');
    },
    undone: page => expect(editor(page)).toHaveValue('Première'),
  },
};
for (const [name, { make, done, undone }] of Object.entries(gestures)) {
  test(`${name} dans un texte ouvert : Annuler revient sur ce geste, et sur lui seul`, async ({ page }) => {
    const { note } = await openMovedNote(page);
    await make(page);
    await done(page);
    await editor(page).press('Control+z');
    await undone(page);
    await expect(editor(page)).toBeVisible();
    expect(await note()).toEqual({ x: -160, text: 'Première' });
  });
}

test('Annuler une seconde fois, texte revenu à l’identique, revient sur le geste d’avant', async ({ page }) => {
  const { note } = await openMovedNote(page);
  await page.keyboard.press('Control+b');
  await editor(page).press('Control+z');
  await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'false');
  await editor(page).press('Control+z');
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(note).toEqual({ x: -260, text: 'Première' });
});

test('gras choisi pour la frappe à venir : Annuler l’ôte, et la note à peine posée reste', async ({ page }) => {
  await openMovedNote(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const area = await surface(page).boundingBox();
  await page.keyboard.press('n');
  await page.mouse.click(area.x + area.width / 2 + 260, area.y + area.height / 2);
  await expect(editor(page)).toHaveValue('');
  await undoReady(page);
  await page.keyboard.press('Control+b');
  await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'true');
  await editor(page).press('Control+z');
  await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'false');
  await expect(editor(page)).toBeFocused();
  await editor(page).press('Control+z');
  await expect(editor(page)).toHaveCount(0);
});

test('un brouillon en conflit, à copier avant de le fermer, n’est pas effacé par Annuler', async ({ page }) => {
  const { id, note } = await openMovedNote(page);
  await pasteBoldWord(page);
  await writeAs(page, id, { kind: 'update', objectId: 'note', patch: { text: 'Écrit ailleurs' } });
  await page.keyboard.press('Escape');
  await expect(button(page, 'Fermer le brouillon').first()).toBeVisible();
  await editor(page).press('Control+z');
  await expect(editor(page)).toHaveValue('PremièrePremière');
  await expect(button(page, 'Fermer le brouillon').first()).toBeVisible();
  expect(await note()).toEqual({ x: -160, text: 'Écrit ailleurs' });
});
