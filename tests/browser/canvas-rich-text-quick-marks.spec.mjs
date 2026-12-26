import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

async function editFromMenu(page) {
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Modifier le texte');
}

test('whole-label quick marks and the detailed format menu agree with inherited and mixed rich text', async ({ page }) => {
  await registerByApi(page, 'Anne Format cohérent');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const note = { id: randomUUID(), type: 'sticky', text: 'ABCD', x: -180, y: -90, w: 230, h: 160, fontWeight: 'bold' };
  const plain = { ...note, id: randomUUID(), text: 'Texte hérité', x: 150, fontStyle: 'italic' };
  const original = { version: 1, label: { basis: note.text, runs: [
    { start: 0, end: 2, bold: false, underline: true },
    { start: 2, end: 4, italic: true, color: '#174b86' },
  ] } };
  const imported = await page.request.post('/api/boards/import', {
    headers: { 'X-Canevif-Account': user.id },
    data: { format: 'canevif-board', version: 2, name: 'Marques cohérentes', scene: { objects: [note, plain],
      textFormats: [{ objectId: note.id, format: original }] } },
  });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const archive = async () => {
    const response = await page.request.get(`/api/boards/${board.id}/native-archive`, {
      headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Version': '2' },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const rich = async () => (await archive()).textFormats.find(item => item.objectId === note.id)?.format;
  await page.goto(`/?board=${board.id}#object=${note.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const format = button(toolbar, 'Format du texte');
  const quickBold = button(toolbar, 'Gras');
  const panel = toolbar.getByRole('group', { name: 'Format du texte', exact: true });
  const italic = button(panel, 'Italique');
  await expect(quickBold).toHaveAttribute('aria-pressed', 'mixed');
  await format.click();
  await expect(button(panel, 'Souligner')).toHaveAttribute('aria-pressed', 'mixed');
  await expect(quickBold).toHaveAttribute('aria-pressed', 'mixed');
  await expect(italic).toHaveAttribute('aria-pressed', 'mixed');
  await quickBold.press('Enter');
  const bold = { version: 1, label: { basis: note.text, runs: original.label.runs.map(run => ({ ...run, bold: true })) } };
  await expect.poll(rich).toEqual(bold);
  await expect(quickBold).toHaveAttribute('aria-pressed', 'true');
  await expect(button(panel, 'Souligner')).toHaveAttribute('aria-pressed', 'mixed');
  await quickBold.press('Enter');
  const regular = { version: 1, label: { basis: note.text, runs: original.label.runs.map(run => ({ ...run, bold: false })) } };
  await expect.poll(rich).toEqual(regular);
  await expect(quickBold).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await editFromMenu(page);
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await editor.press('Control+a');
  await expect(quickBold).toHaveAttribute('aria-pressed', 'false');
  await format.click();
  await expect(italic).toHaveAttribute('aria-pressed', 'mixed');
  await editor.press('Control+Enter');
  const undo = button(page, 'Annuler (Ctrl+Z)');
  await undo.click();
  await expect.poll(rich).toEqual(bold);
  await undo.click();
  await expect.poll(rich).toEqual(original);
  await expect(quickBold).toHaveAttribute('aria-pressed', 'mixed');
  expect((await archive()).objects).toEqual([note, plain]);

  await page.goto(`/?board=${board.id}#object=${plain.id}`);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(quickBold).toHaveAttribute('aria-pressed', 'true');
  await format.click();
  await expect(italic).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await editFromMenu(page);
  await expect(editor).toBeFocused();
  await editor.press('Control+a');
  await expect(quickBold).toHaveAttribute('aria-pressed', 'true');
  await format.click();
  await expect(italic).toHaveAttribute('aria-pressed', 'true');
});
