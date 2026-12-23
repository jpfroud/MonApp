import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, registerByApi } from './support.mjs';

test('la molette zoome et fait avancer le tableau même sur un texte en cours, un tableau dynamique ou la barre d’objet', async ({ page }) => {
  await registerByApi(page, 'Anouk Molette');
  const id = await createBoardByApi(page, 'Molette');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, id);
  const canvas = await page.getByTestId('board-canvas').boundingBox();
  const middle = [canvas.x + canvas.width / 2, canvas.y + canvas.height / 2];
  const level = async () => parseInt(await page.getByRole('button', { name: /^Niveau de zoom/ }).innerText(), 10);
  async function zoom(direction) {
    const before = await level();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, direction * 120);
    await page.keyboard.up('Control');
    if (direction > 0) await expect.poll(level).toBeLessThan(before);
    else await expect.poll(level).toBeGreaterThan(before);
  }

  await page.mouse.dblclick(...middle);
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await page.keyboard.type('avant ');
  await page.mouse.move(...middle);
  await zoom(-1);
  await page.keyboard.type('après');
  await expect(editor).toHaveValue('avant après');
  const top = async () => (await editor.boundingBox()).y;
  const before = await top();
  await page.mouse.wheel(0, 60);
  await expect.poll(async () => Math.abs(await top() - before)).toBeGreaterThan(10);
  await page.keyboard.press('Escape');

  const size = await page.getByRole('button', { name: 'Augmenter la taille du texte', exact: true }).boundingBox();
  await page.mouse.move(size.x + size.width / 2, size.y + size.height / 2);
  await zoom(1);
  await page.keyboard.press('Delete');

  await page.getByRole('button', { name: 'Tableaux et zones', exact: true }).click();
  await page.getByRole('button', { name: /^Tableau dynamique/ }).click();
  const question = await page.getByRole('group', { name: 'Commencer le tableau', exact: true }).boundingBox();
  await page.mouse.move(question.x + question.width / 2, question.y + question.height / 2);
  await zoom(-1);
});
