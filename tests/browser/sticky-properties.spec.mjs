import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const exact = { exact: true };
const button = (where, name) => where.getByRole('button', { name, ...exact });

test('note properties keep frequent controls first and fold parent and prototype settings on narrow screens', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Note'), registerByApi(reader, 'Lecture Note')]);
    const frame = { id: randomUUID(), type: 'frame', text: 'Étape', x: -180, y: -100, w: 360, h: 220 };
    const note = { id: randomUUID(), type: 'sticky', text: 'Une note dans une zone', x: -100, y: -35, w: 180, h: 140, fill: '#fff1a5', frameParentId: frame.id };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Propriétés de note', objects: [frame, note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const url = `/?board=${board.id}#object=${note.id}`;
    await Promise.all([page.goto(url), reader.goto(url)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const owner = await showObjectProperties(page);
    const readOnly = await showObjectProperties(reader);
    const color = button(owner, 'Couleur');
    await expect(color).toBeVisible();
    await expect(owner.getByRole('checkbox', { name: 'Verrouiller l’objet', ...exact })).toBeVisible();
    await expect(readOnly.getByRole('checkbox', { name: 'Verrouiller l’objet', ...exact })).toHaveCount(0);
    await expect(readOnly.getByRole('textbox', { name: 'Texte', ...exact })).not.toBeEditable();
    for (const props of [owner, readOnly]) {
      await expect(props.getByRole('textbox', { name: 'Texte', ...exact })).toHaveValue(note.text);
      await expect(props.getByRole('spinbutton', { name: 'Largeur', ...exact })).toBeHidden();
      await expect(props.getByRole('group', { name: 'Cadre parent', ...exact })).toBeHidden();
      expect(await props.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    await expect(owner.getByRole('group', { name: 'Interaction du prototype', ...exact })).toBeHidden();
    await page.bringToFront();
    const layout = owner.locator('summary').getByText('Disposition et position', exact);
    await layout.press('Enter');
    const changeParent = button(owner, 'Modifier le cadre parent');
    await expect(changeParent).toBeVisible();
    await changeParent.press('Enter');
    const parent = owner.getByRole('combobox', { name: 'Cadre parent', ...exact });
    await expect(parent).toBeFocused();
    await parent.press('Escape');
    await expect(changeParent).toBeFocused();
    await showObjectProperties(page, 'Étiquettes, liens et actions');
    await expect(owner.getByRole('combobox', { name: 'Écran cible du prototype', ...exact })).toBeVisible();
    await reader.bringToFront();
    await showObjectProperties(reader, 'Disposition et position');
    await expect(readOnly.getByRole('group', { name: 'Cadre parent', ...exact })).toBeVisible();
    await expect(button(readOnly, 'Modifier le cadre parent')).toHaveCount(0);
  } finally { await context.close(); }
});
