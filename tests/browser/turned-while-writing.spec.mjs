import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseOutlineAction, openAtStartView, presentationOutlinePanel, registerByApi } from './support.mjs';

const upright = { width: 390, height: 844 }, lying = { width: 844, height: 390 };
test.use({ viewport: upright, hasTouch: true, serviceWorkers: 'block', actionTimeout: 10_000, reducedMotion: 'reduce', locale: 'fr-FR' });
const editor = page => page.locator('.canevif-canvas__editor:not([data-typing-field])');

async function board(page, objects) {
  await registerByApi(page, 'Anne Rotation');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Rotation', objects } })).json();
  await openAtStartView(page, id);
  return { id, view: () => page.evaluate(id => { const key = Object.keys(localStorage).find(name => name.startsWith('canevif:last-views:')); return key && JSON.parse(localStorage.getItem(key))[id]?.slice(0, 3); }, id) };
}
/** L’éditeur se voit en entier, entre les barres du haut et du bas. */
async function shown(page, middle = false) {
  await expect.poll(() => editor(page).evaluate((field, middle) => {
    const box = field.getBoundingClientRect();
    const points = [[box.x + box.width / 2, box.y + box.height / 2], ...middle ? [] : [[box.x + 6, box.y + 6], [box.right - 6, box.y + 6], [box.x + box.width / 2, box.bottom - 6]]];
    return points.every(([x, y]) => x > 0 && y > 0 && x < innerWidth && y < innerHeight
      && document.elementFromPoint(x, y) === field);
  }, middle)).toBe(true);
}

test('tourner le téléphone en écrivant dans un post-it du bas garde l’éditeur visible (H20)', async ({ page }) => {
  await board(page, [{ id: randomUUID(), type: 'sticky', x: -80, y: 170, w: 160, h: 160, text: 'En bas', color: '#fff1a5' }]);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2 + 240);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(' encore');
  await page.setViewportSize(lying);
  await shown(page);
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue(/encore/u);
  await page.setViewportSize(upright);
  await shown(page);
});

test('tourner en écrivant dans un post-it déjà là : toucher le vide rend la vue d’avant', async ({ page }) => {
  const { view } = await board(page, [{ id: randomUUID(), type: 'sticky', x: -80, y: 170, w: 160, h: 160, text: 'En bas', color: '#fff1a5' }]);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2 + 240);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(' encore');
  await page.setViewportSize(lying);
  await shown(page);
  await page.waitForTimeout(300);
  await page.touchscreen.tap(lying.width - 120, 150);
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(async () => { const [x, y, zoom] = await view() ?? []; return Math.abs(x) < 12 && Math.abs(y) < 40 && Math.abs(zoom - 1) < .01; }).toBe(true);
});

test('tourner pendant la saisie d’un post-it neuf : toucher le vide rend la vue d’avant (H120)', async ({ page }) => {
  const { view } = await board(page, [{ id: randomUUID(), type: 'sticky', x: -160, y: -300, w: 80, h: 80, text: 'Repère', color: '#fff1a5' }]);
  await page.getByRole('button', { name: 'Post-it (N)', exact: true }).tap();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Neuf');
  await page.waitForTimeout(400);
  await page.setViewportSize(lying);
  // Couché, la place au-dessus du clavier est plus basse que la note : son milieu, où l’on écrit, se voit.
  await shown(page, true);
  await page.waitForTimeout(300);
  await page.touchscreen.tap(lying.width - 120, 150);
  await expect(editor(page)).toHaveCount(0);

  await expect.poll(async () => { const [x, y, zoom] = await view() ?? []; return Math.abs(x) < 12 && Math.abs(y) < 40 && Math.abs(zoom - 1) < .01; }).toBe(true);
});

for (const [action, field, words] of [['Renommer', 'Titre de l’étape', 'Un autre titre'], ['Ajouter la consigne', 'Texte de la consigne', 'Écrivez vos idées']]) {
  test(`tourner pendant « ${action} » dans le plan garde le champ et son texte (H21, H55)`, async ({ page }) => {
    // Une petite tablette : la disposition d’un ordinateur couchée, celle d’un téléphone droite.
    await page.setViewportSize({ width: 960, height: 700 });
    const area = { id: randomUUID(), type: 'frame', text: 'Accueil', x: -200, y: -120, w: 400, h: 240 };
    const { id } = await board(page, [area]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Paragraphs': '1' };
    const { revision, draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
    const endpoint = `/api/boards/${id}/presentation-outline`;
    const { outline } = await (await page.request.get(endpoint, { headers })).json();
    expect((await page.request.patch(endpoint, { headers, data: { action: 'add', kind: 'frame', objectId: area.id, expectedVersion: outline.version, observedRevision: revision, draftScope } })).ok()).toBe(true);
    await page.getByRole('button', { name: 'Plan de présentation', exact: true }).click();
    const plan = presentationOutlinePanel(page);
    await chooseOutlineAction(plan, 'Accueil', action);
    const input = page.getByRole('textbox', { name: field });
    await input.fill(words);
    for (const size of [{ width: 600, height: 960 }, { width: 960, height: 700 }, { width: 600, height: 960 }]) {
      await page.setViewportSize(size);
      await page.waitForTimeout(150);
      await expect(input).toBeVisible();
      expect(await input.evaluate(element => element.value ?? element.textContent)).toBe(words);
      const box = await input.boundingBox();
      expect(box.x >= 0 && box.x + box.width <= size.width).toBe(true);
    }
    await expect(page.getByRole('dialog', { name: 'Texte non ajouté' })).toHaveCount(0);
  });
}
