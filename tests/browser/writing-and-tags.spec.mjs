import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { choosePaletteCommand, contextCommand, openAtStartView, openBoardSearch, registerByApi, searchChoice, writeAs } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (where, name) => where.getByRole('button', { name, exact: true });
const box = (where, name) => where.getByRole('textbox', { name, exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const red = '#d9413b';

async function open(page, objects, stickyTags, name = 'Textes et étiquettes') {
  await registerByApi(page, 'Anne Étiquette');
  const items = objects.map(object => ({ id: randomUUID(), type: 'sticky', y: -75, w: 150, h: 150, ...object }));
  const response = await page.request.post('/api/boards/import', { data: { name, objects: items, ...(stickyTags && { stickyTags }) } });
  expect(response.status()).toBe(201);
  const { board: { id } } = await response.json();
  await openAtStartView(page, id);
  const area = await page.getByTestId('board-canvas').boundingBox();
  const at = ({ x, y, w, h }) => [area.x + area.width / 2 + x + w / 2, area.y + area.height / 2 + y + h / 2];
  const scene = async () => (await page.request.get(`/api/boards/${id}`)).json();
  return { id, items, at, scene, tags: async () => (await scene()).boardTags.tags };
}

async function editTag(page, name) {
  await button(page, `Modifier ou supprimer l’étiquette ${name}`).click();
  await button(page.getByRole('group', { name: `Actions sur l’étiquette ${name}`, exact: true }), 'Modifier').click();
}

test('renommer une étiquette que l’autre vient de renommer est refusé, sans étiquette fantôme (A27)', async ({ page }) => {
  const { id, items: [note], at, scene, tags } = await open(page, [{ text: 'Un', x: -400, tags: ['Urgent'] }]);
  await page.mouse.click(...at(note));
  await button(page, 'Étiquettes du post-it').click();
  await editTag(page, 'Urgent');
  await writeAs(page, id, { kind: 'update', objectId: note.id, patch: { tags: ['Suivi'] }, expectedTags: ['Urgent'],
    boardTags: { expected: [{ label: 'Urgent' }], next: [{ label: 'Suivi' }] } });
  await box(page, 'Nom de l’étiquette').fill('Prioritaire');
  await button(page, 'Enregistrer').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Cette étiquette vient d’être renommée ou supprimée par une autre personne.' })).toBeVisible();
  expect((await scene()).objects[0].tags).toEqual(['Suivi']);
  expect((await tags()).map(({ label }) => label)).toEqual(['Suivi']);
});

test('la recherche filtrée par une étiquette suit son nouveau nom (A48)', async ({ page }) => {
  const { items: [note], at, tags } = await open(page, [{ text: 'Un', x: -200, tags: ['Urgent'] }, { text: 'Deux', x: 0 }]);
  const panel = await openBoardSearch(page);
  await searchChoice(panel, 'Étiquettes', 'Urgent').click();
  await page.mouse.click(...at(note));
  await button(page, 'Étiquettes du post-it').click();
  await editTag(page, 'Urgent');
  await box(page, 'Nom de l’étiquette').fill('Prioritaire');
  await button(page, 'Enregistrer').click();
  await expect.poll(async () => (await tags()).map(({ label }) => label)).toContain('Prioritaire');
  await expect(searchChoice(panel, 'Étiquettes', 'Prioritaire')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.locator('.outline-row')).toHaveCount(1);
});

test('une couleur choisie en retapant un nom connu s’applique, et l’écran le dit (A11)', async ({ page }) => {
  const { items: [, note], at, tags } = await open(page, [{ text: 'Un', x: -400, tags: ['Urgent'] }, { text: 'Deux', x: -200 }], [{ label: 'Urgent', color: '#2f66e8' }]);
  await page.mouse.click(...at(note));
  await button(page, 'Étiquettes du post-it').click();
  await page.getByRole('button', { name: /^Couleur de l’étiquette/u }).click();
  await button(page.getByRole('group', { name: 'Palette', exact: true }), 'Appliquer la couleur Rouge').click();
  await page.keyboard.type('urgent');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'existait déjà' })).toHaveText(/« Urgent » existait déjà.*sa couleur a changé sur tout le tableau/u);
  await expect.poll(tags).toEqual([{ label: 'Urgent', color: red }]);
});

test('le gras choisi avant « - » reste sur la première puce (A31)', async ({ page }) => {
  const { id, items: [note], at } = await open(page, [{ text: '', x: -75 }]);
  await page.mouse.dblclick(...at(note));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type('- Oui');
  await expect(editor(page)).toHaveValue('Oui');
  await page.keyboard.press('ControlOrMeta+Enter');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  await expect.poll(async () => {
    const { textFormats } = await (await page.request.get(`/api/boards/${id}/native-archive`, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Version': '2' } })).json();
    const { runs, list } = textFormats?.[0]?.format.label ?? {};
    return { runs, list: list?.length };
  }).toEqual({ runs: [{ start: 0, end: 3, bold: true }], list: 1 });
});

test('la recherche montre la couleur d’un post-it qui n’en a pas choisi d’autre (A21)', async ({ page }) => {
  await open(page, [{ text: 'Menthe', x: -75, color: '#bde9e1' }]);
  const panel = await openBoardSearch(page);
  await expect(panel.locator('.outline-row', { hasText: 'Menthe' }).locator('.outline-icon')).toHaveCSS('background-color', 'rgb(189, 233, 225)');
});

test('un nom de tableau trop long se propose sans émoji coupé (A39)', async ({ page }) => {
  await open(page, [{ text: 'Un', x: -75 }], undefined, `${'a'.repeat(79)}😀 suite`);
  await choosePaletteCommand(page, 'Publier comme modèle');
  await expect(page.getByRole('dialog', { name: 'Publier comme modèle', exact: true }).getByRole('textbox').first()).toHaveValue('a'.repeat(79));
});

test('une copie refusée par le navigateur se dit en français (A55)', async ({ page }) => {
  await page.addInitScript(() => {
    const refuse = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
    for (const name of ['write', 'writeText']) Object.defineProperty(Clipboard.prototype, name, { configurable: true, value: refuse });
    document.execCommand = () => false;
  });
  const { items: [note], at } = await open(page, [{ text: 'Un', x: -75 }]);
  await page.mouse.click(...at(note), { button: 'right' });
  await (await contextCommand(page.getByRole('menu').first(), 'Copier')).click();
  await expect(page.getByText('Le navigateur a refusé la copie. Utilisez Ctrl+C ou ⌘C.', { exact: true })).toBeVisible();
  await expect(page.getByText('Write permission denied.')).toHaveCount(0);
});
