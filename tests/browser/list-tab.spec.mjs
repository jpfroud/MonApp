import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const bar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const surface = page => page.getByTestId('board-canvas');
const editor = page => page.getByTestId('canvas-text-editor');
const source = { id: 'liste', x: -150, y: -100, w: 300, h: 200, text: 'Avant', fontSize: 22 };

/** Ouvre l’objet et y écrit une liste comme au clavier : le tiret suivi d’une espace devient une puce. */
async function writeList(page, object, lines) {
  await registerByApi(page, 'Anne Liste');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Liste au clavier', objects: [{ ...source, ...object }] } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, board.id);
  const area = await surface(page).boundingBox();
  await page.mouse.dblclick(area.x + area.width / 2, area.y + area.height / 2);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(`- ${lines[0]}`);
  for (const line of lines.slice(1)) {
    await page.keyboard.press('Enter');
    await page.keyboard.type(line);
  }
  await expect(editor(page)).toHaveValue(lines.join('\n'));
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const archive = async () => (await page.request.get(`/api/boards/${board.id}/native-archive`, {
    headers: { 'X-MonApp-Account': user.id, 'X-MonApp-Native-Archive-Version': '2', 'X-MonApp-Native-Archive-Shape-Labels': '1' },
  })).json();
  return {
    texts: async () => (await archive()).objects.map(({ text }) => text),
    depths: async () => (await archive()).textFormats.map(({ format }) => format.label.list?.map(({ depth }) => depth)),
  };
}

for (const [name, object] of [['une note', { type: 'sticky', color: '#ffeb84' }], ['un texte', { type: 'text' }], ['une forme', { type: 'rect' }]]) {
  test(`première puce dans ${name} : Tab ne fait rien, la frappe continue au même endroit`, async ({ page }) => {
    const { texts, depths } = await writeList(page, object, ['Réserver']);
    await page.keyboard.press('Tab');
    await page.keyboard.type(' la salle');
    await expect(editor(page)).toBeFocused();
    await expect(editor(page)).toHaveValue('Réserver la salle');
    await page.keyboard.press('Escape');
    await expect.poll(texts).toEqual(['Réserver la salle']);
    expect(await depths()).toEqual([[1]]);
  });
}

test('au dernier niveau d’une liste, Tab ne change rien et le dit ; Échap puis Tab mènent à la barre', async ({ page }) => {
  const { texts, depths } = await writeList(page, { type: 'sticky', color: '#ffeb84' }, ['Salle', 'Son']);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Micro');
  await page.keyboard.press('Tab');
  // Deux fois : ni quatrième niveau, ni note suivante, ni départ vers la barre.
  await page.keyboard.press('Tab');
  await expect(page.getByText('La liste accepte jusqu’à trois niveaux.')).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.type(' sans fil');
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue('Salle\nSon\nMicro sans fil');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Salle\nSon\nMicro sans fil']);
  expect(await depths()).toEqual([[1, 2, 3]]);
  // Le clavier n’est pas retenu dans la liste.
  await expect(editor(page)).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(bar(page).locator('button:focus')).toHaveCount(1);
});

test('Tab dans la première puce d’une branche ajoute quand même un enfant', async ({ page }) => {
  const { texts } = await writeList(page, { type: 'rect', shape: 'rounded-rectangle', mindMapParentId: null }, ['Idée']);
  await page.keyboard.press('Tab');
  await expect(editor(page)).toHaveValue('');
  await page.keyboard.type('Suite');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Idée', 'Suite']);
  await expect(button(page, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
});
