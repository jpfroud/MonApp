import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, slowReceipts, undoReady } from './support.mjs';

const editor = page => page.getByTestId('canvas-text-editor');
const button = (view, name) => view.getByRole('button', { name, exact: true });

async function embolden(page, at) {
  await page.mouse.dblclick(...at(-300, 0));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await undoReady(page);
}

const cases = [
  { name: 'note à peine posée puis annulée', removal: 'Control+z', shown: ['Source', ''], left: ['Source'], async act(page, at) {
    await page.keyboard.press('n');
    await page.mouse.click(...at(200, 0));
    await expect(editor(page)).toBeFocused();
  } },
  { name: 'note copiée en glissant avec Alt puis annulée', removal: 'Control+z', shown: ['Source', 'Source'], left: ['Source'], async act(page, at) {
    await page.keyboard.down('Alt');
    await page.mouse.move(...at(-340, 60));
    await page.mouse.down();
    await page.mouse.move(...at(60, 60), { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
  } },
  { name: 'forme en gras dupliquée puis annulée', type: 'rect', removal: 'Control+z', shown: ['Source', 'Source'], left: ['Source'], async act(page, at) {
    await embolden(page, at);
    await page.keyboard.press('Control+d');
  } },
  { name: 'collage réuni en un paragraphe puis annulé', removal: 'Control+z', shown: ['Source', 'Un\nDeux'], left: ['Source', 'Un', 'Deux'], async act(page) {
    const canvas = page.getByTestId('board-canvas');
    await canvas.focus();
    await canvas.evaluate(element => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', 'Un\nDeux');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: clipboardData });
      element.dispatchEvent(event);
    });
    await button(page.getByRole('dialog', { name: 'Options de collage', exact: true }), 'Coller en post-it').click();
    await button(page, 'Changer le collage').click();
    await page.getByRole('menu', { name: 'Changer le collage', exact: true }).getByRole('menuitemradio', { name: 'Un seul paragraphe', exact: true }).click();
  } },
  { name: 'note en gras supprimée', removal: 'Delete', shown: ['Source'], left: [], act: embolden },
];

// Un objet retiré peut rester à l’écran jusqu’à la réponse du serveur.
for (const { name, type = 'sticky', removal, shown, left, act } of cases) {
  test(`${name}, puis N : la lettre reprend l’outil au lieu de s’écrire dans l’objet qui part`, async ({ page }) => {
    const network = await slowReceipts(page);
    await registerByApi(page, 'Anne Retrait');
    const response = await page.request.post('/api/boards/import', { data: { name: 'Objet retiré',
      objects: [{ id: 'source', type, x: -400, y: -100, w: 200, h: 200, text: 'Source', color: '#ffeb84', fontSize: 26 }] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openAtStartView(page, board.id);
    const area = await page.getByTestId('board-canvas').boundingBox();
    const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
    const texts = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.map(({ text }) => text);
    await act(page, at);
    await expect.poll(texts).toEqual(shown);
    await undoReady(page);
    network.hold();
    await page.keyboard.press(removal);
    await expect.poll(texts).toEqual(left);
    await page.keyboard.press('n');
    await expect(page.getByRole('group', { name: 'Créer un post-it', exact: true })).toBeVisible();
    await expect(editor(page)).toHaveCount(0);
    network.resume();
    await page.mouse.click(...at(300, 200));
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type('Idée');
    await page.keyboard.press('Escape');
    await expect.poll(texts).toEqual([...left, 'Idée']);
  });
}
