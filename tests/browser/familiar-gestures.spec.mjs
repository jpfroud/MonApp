// Lot 142 : ce qui surprendrait une personne habituée à Mural. Chaque essai échoue sur la 1.0.7.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { createBoardByApi, grantByApi, openAtStartView, openExport, registerByApi, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', actionTimeout: 10_000 });
test.beforeEach(({ page }) => withoutGuides(page));

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const read = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
const note = (text, x, y, fields = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 160, h: 160, color: '#fff1a5', ...fields });

async function open(page, objects, name = 'Gestes connus') {
  await registerByApi(page, 'Anne Habituée');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name, objects } })).json();
  await openAtStartView(page, id);
  return id;
}
/** Point de l’écran où se trouve ce point du tableau, dans la vue de départ. */
async function at(page, x, y) {
  const box = await canvas(page).boundingBox();
  return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
}
/** Ce que l’infobulle d’un bouton occupe à l’écran. */
const tip = target => target.evaluate(element => {
  const style = getComputedStyle(element, '::after'), box = element.getBoundingClientRect();
  const [top, height] = [Number.parseFloat(style.top), Number.parseFloat(style.height) + Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom)];
  return { shown: style.content !== 'none' && style.display !== 'none', top: box.top + top, bottom: box.top + top + height, button: { top: box.top, bottom: box.bottom } };
});

test('au clic droit, aucune ligne n’est encadrée ; au clavier, la première l’est', async ({ page }) => {
  await open(page, [note('Idée', -80, -80)]);
  await page.mouse.click(...await at(page, 0, 0));
  await page.keyboard.type('!');
  await page.keyboard.press('Escape');
  await page.mouse.click(...await at(page, 0, 0), { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await expect(menu).toBeFocused();
  await expect(menu.locator('button:focus-visible')).toHaveCount(0);
  await page.keyboard.press('ArrowUp');
  await expect(menu.getByRole('menuitem', { name: 'Supprimer', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Informations', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await page.keyboard.press('Shift+F10');
  await expect(menu.getByRole('menuitem', { name: 'Informations', exact: true })).toBeFocused();
});

test('l’outil Texte pose un paragraphe à la taille du panneau', async ({ page }) => {
  const id = await open(page, []);
  await canvas(page).focus();
  await page.keyboard.press('t');
  await page.mouse.click(...await at(page, 0, 100));
  await page.keyboard.type('Écrit avec T');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await read(page, id)).map(({ text, fontSize, w }) => [text, fontSize, w])).toEqual([['Écrit avec T', 46, 500]]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  await page.mouse.move(...await at(page, -300, -300));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 0, -200), { steps: 4 });
  await page.mouse.up();
  await page.keyboard.type('Tiré');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await read(page, id)).filter(({ text }) => text === 'Tiré').map(({ fontSize, w }) => [fontSize, Math.round(w)])).toEqual([[46, 300]]);
});

test('au clavier, T puis Entrée pose un paragraphe, comme un clic', async ({ page }) => {
  const id = await open(page, []);
  await canvas(page).focus();
  await page.keyboard.press('t');
  await expect(button(page.locator('.text-palette'), 'Paragraphe')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Écrit au clavier');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await read(page, id)).map(({ text, fontSize, w }) => [text, fontSize, w])).toEqual([['Écrit au clavier', 46, 500]]);
});

test('un paragraphe ajouté depuis le panneau ne grandit pas sur le titre voisin', async ({ page }) => {
  const id = await open(page, []);
  for (const [tile, text] of [['Titre', 'Mon grand titre'], ['Paragraphe', 'Trois lignes au moins, pour voir où il grandit une fois écrit en entier.']]) {
    await page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button', { name: /^Texte/u }).click();
    await button(page.locator('#text-panel, .tool-panel'), tile).click();
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await read(page, id)).some(object => object.text === text)).toBe(true);
    await page.keyboard.press('Escape');
  }
  // La hauteur s’enregistre après le texte.
  const height = async size => (await read(page, id)).find(({ fontSize }) => fontSize === size).h;
  await expect.poll(async () => await height(46) > await height(57) * 1.5).toBe(true);
  const objects = await read(page, id);
  const [title, body] = [objects.find(({ fontSize }) => fontSize === 57), objects.find(({ fontSize }) => fontSize === 46)];
  expect(body.h).toBeGreaterThan(title.h * 1.5);
  expect(body.y >= title.y + title.h || body.y + body.h <= title.y || body.x >= title.x + title.w || body.x + body.w <= title.x).toBe(true);
});

test('à 1300 px, le volet du planificateur s’ouvre sur demande et laisse voir ses trois colonnes', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 800 });
  await registerByApi(page, 'Anne Habituée');
  const { id } = await createBoardByApi(page, 'Suivi').then(value => typeof value === 'string' ? { id: value } : value);
  await openAtStartView(page, id);
  await page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button', { name: /Tableaux et zones/u }).click();
  await button(page, 'Planificateur').click();
  await expect(button(page, 'Titre et colonnes')).toBeVisible();
  await expect(button(page, 'Fermer le volet')).toHaveCount(0);
  await button(page, 'Titre et colonnes').click();
  const panel = page.locator('.side-panel');
  await expect(panel).toBeVisible();
  // Le bord droit du planificateur : la poignée de son coin, juste avant le volet.
  const zone = (await read(page, id)).find(({ type, w }) => type === 'frame' && w > 600);
  const right = () => page.evaluate(() => Number.parseFloat(document.querySelector('.canevif-canvas__selection-toolbar').getBoundingClientRect().right));
  await expect.poll(async () => await right() <= (await panel.boundingBox()).x).toBe(true);
  // Double-clic au milieu de la troisième colonne, là où le volet la cachait : un post-it y naît.
  const box = await panel.boundingBox();
  // La vue a fini de glisser quand la barre ne bouge plus.
  await expect.poll(async () => { const first = await right(); await page.evaluate(() => new Promise(requestAnimationFrame)); return await right() === first; }).toBe(true);
  await page.mouse.dblclick(box.x - 60, 400);
  await expect.poll(async () => (await read(page, id)).filter(({ type, frameParentId }) => type === 'sticky' && frameParentId).length).toBe(1);
  const objects = await read(page, id), card = objects.find(({ type }) => type === 'sticky');
  expect(objects.find(({ id: parent }) => parent === card.frameParentId).text).toBe('Fait');
  expect(zone.w).toBeGreaterThan(600);
});

test('une infobulle reste entière contre la barre du haut, et ne couvre pas ses voisins en bas', async ({ page }) => {
  await open(page, [note('Haut', 200, -80)]);
  await page.mouse.click(...await at(page, 280, 0));
  await page.keyboard.press('Alt+2');
  const zoom = button(page, 'Zoomer sur le post-it');
  await expect.poll(() => zoom.evaluate(element => element.closest('[data-tips-below]') !== null)).toBe(true);
  await zoom.hover();
  await expect.poll(async () => { const { shown, top, button: { bottom } } = await tip(zoom); return shown && top >= bottom; }).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.mouse.click(5, 400);
  const draw = page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button', { name: /^Dessiner/u });
  await draw.hover();
  await expect.poll(async () => { const { shown, bottom, button: { top } } = await tip(draw); return shown && bottom <= top; }).toBe(true);
});

test('un message d’avant ne reste pas sur la présentation', async ({ page }) => {
  await open(page, [{ id: randomUUID(), type: 'frame', text: 'Une zone', x: -300, y: -200, w: 600, h: 400 }]);
  await canvas(page).focus();
  await page.keyboard.press('Shift+F');
  await page.keyboard.press('Escape');
  const message = page.locator('.toast', { hasText: 'Mode concentration terminé' });
  await expect(message).toBeVisible();
  await button(page, 'Présenter').click();
  await expect(button(page, 'Présenter')).toHaveCount(0);
  await expect(message).toHaveCount(0, { timeout: 500 });
});

test('un clic sur un point de connexion ouvre le nouvel objet, son curseur visible', async ({ page }) => {
  const id = await open(page, [note('Départ', -300, -80)]);
  await page.mouse.click(...await at(page, -220, 0));
  await page.mouse.click(...await at(page, -124, 0));
  const editor = page.getByTestId('canvas-text-editor').or(page.locator('textarea.canvas-text-editor, textarea.canevif-canvas__editor')).first();
  await expect(editor).toBeFocused();
  await expect(page.locator('.canevif-canvas__caret-layer *').first()).toBeAttached();
  await page.keyboard.type('Suite');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await read(page, id)).filter(({ type }) => type === 'sticky').map(({ text }) => text)).toEqual(['Départ', 'Suite']);
});

test('Ctrl+D ne cache aucun post-it voisin', async ({ page }) => {
  const id = await open(page, [note('A', -400, -80), note('B', -180, -80), note('C', 50, -80)]);
  await page.mouse.click(...await at(page, -100, 0));
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await read(page, id)).length).toBe(4);
  const objects = await read(page, id), copy = objects.at(-1);
  expect(copy.text).toBe('B');
  for (const other of objects.slice(0, -1)) expect(Math.abs(copy.x - other.x) >= 160 || Math.abs(copy.y - other.y) >= 160, other.text).toBe(true);
  expect(Math.hypot(copy.x + 180, copy.y + 80)).toBeLessThan(600);
});

test('un volet ouvert sur une grande zone ne déplace pas la vue', async ({ page }) => {
  await open(page, [{ id: randomUUID(), type: 'frame', text: 'Très grande', x: -1500, y: -1200, w: 3000, h: 2400 }, note('Repère', -80, -80)]);
  await page.mouse.click(...await at(page, 300, 250));
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Informations', exact: true }).hover();
  await page.getByRole('menuitem', { name: 'Propriétés', exact: true }).click();
  await expect(page.locator('.side-panel')).toBeVisible();
  // Le post-it est resté sous le même point de l’écran.
  await page.mouse.click(...await at(page, 0, 0));
  await expect(button(page, 'Couleur du post-it')).toBeVisible();
});

test('un texte collé a la taille d’un paragraphe', async ({ page }) => {
  const id = await open(page, []);
  await page.mouse.move(...await at(page, 0, 0));
  await canvas(page).focus();
  await canvas(page).evaluate(element => {
    const data = new DataTransfer(), event = new Event('paste', { bubbles: true, cancelable: true });
    data.setData('text/plain', 'Une phrase copiée ailleurs');
    // Firefox vide le presse-papiers d’un collage fabriqué.
    Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
  });
  await expect.poll(async () => (await read(page, id)).map(({ type, fontSize, w }) => [type, fontSize, w])).toEqual([['text', 46, 500]]);
});

test('le premier post-it d’une autre personne ne déplace pas la vue', async ({ page, browser, baseURL }) => {
  // Sans vue de départ : c’est elle qui, sinon, tiendrait la vue de l’autre personne.
  await registerByApi(page, 'Anne Habituée');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Vide', objects: [] } })).json();
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const other = await (await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' })).newPage();
  try {
    await withoutGuides(other);
    await grantByApi(page, id, await registerByApi(other, 'Bruno Spectateur'), 'editor');
    await other.goto(`/?board=${id}`);
    await expect(other.locator('#connection-status')).toContainText('En direct');
    await page.mouse.dblclick(...await at(page, -350, -150));
    await page.keyboard.type('Premier');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await read(page, id)).map(({ text }) => text)).toEqual(['Premier']);
    await expect.poll(async () => (await read(other, id)).length).toBe(1);
    // Le post-it est arrivé et peint : le tableau n’annonce plus qu’il est vide.
    await expect(other.locator('.canvas-empty')).toHaveCount(0);
    // Il est au même endroit chez l’autre personne : un clic là le choisit.
    await other.mouse.click(...await at(other, -350, -150));
    await expect(button(other, 'Couleur du post-it')).toBeVisible();
  } finally { await other.context().close(); }
});

test('l’invitation à voter nomme la personne qui la lance, chez qui la voit déjà présente', async ({ page, browser, baseURL }) => {
  const id = await open(page, [note('Un choix', -80, -80)]);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const other = await context.newPage();
    await withoutGuides(other);
    await grantByApi(page, id, await registerByApi(other, 'Bruno Votant'), 'editor');
    await other.goto(`/?board=${id}`);
    await expect(other.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Animer').click();
    await page.getByRole('menuitem', { name: 'Vote', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Lancer un vote', exact: true }).click();
    await button(page, 'Lancer le vote').click();
    await expect(page.getByText('Vous lancez un vote', { exact: true })).toBeVisible();
    await expect(other.getByText('Anne Habituée lance un vote', { exact: true })).toBeVisible();
    // Arrivée après le départ, la page ne sait plus qui l’a lancé.
    await other.reload();
    await expect(other.getByText('L’animation du tableau lance un vote', { exact: true })).toBeVisible();
  } finally { await context.close(); }
});

test('un outil choisi dans « Actions » se pose au clavier avec Entrée, sans rien cacher', async ({ page }) => {
  const id = await open(page, []);
  for (const [count, [name, type]] of [['Rectangle', 'rect'], ['Tableau', 'table'], ['Zone', 'frame'], ['Ligne', 'line'], ['Flèche', 'arrow'], ['Flèche', 'arrow']].entries()) {
    await canvas(page).focus();
    await page.keyboard.press('Control+/');
    const search = page.getByRole('dialog').getByRole('combobox').or(page.getByRole('dialog').getByRole('searchbox')).first();
    await search.fill(name);
    await expect(page.getByRole('dialog').getByRole('option', { name, exact: true }).or(page.getByRole('dialog').getByRole('button', { name, exact: true })).first()).toBeVisible();
    await search.press('Enter');
    await expect(page.locator('.board-lens')).toContainText('Entrée pour poser');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await read(page, id)).map(object => object.type)).toHaveLength(count + 1);
    expect((await read(page, id)).map(object => object.type), name).toContain(type);
    await expect(page.locator('.board-lens')).toHaveCount(0);
    // Un titre ou une cellule prend le curseur : Échap en sort, puis lâche l’objet.
    for (let turn = 0; turn < 3; turn++) await page.keyboard.press('Escape');
  }
  const all = await read(page, id);
  // Un trait n’en cache pas un autre, même répété sans bouger la vue.
  const strokes = all.filter(({ type }) => type === 'line' || type === 'arrow');
  expect(new Set(strokes.map(({ x, y }) => `${Math.round(x)} ${Math.round(y / 10)}`)).size).toBe(3);
  const placed = Object.fromEntries(all.map(object => [object.type, object]));
  for (const [one, other] of [['rect', 'table'], ['rect', 'frame'], ['table', 'frame']]) {
    const [a, b] = [placed[one], placed[other]];
    expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y ? '' : JSON.stringify(all.map(({ type, x, y, w, h }) => [type, x, y, w, h]))).toBe('');
  }
});

test('un connecteur posé au clavier ne se colle pas à la ligne d’avant', async ({ page }) => {
  const id = await open(page, []);
  await canvas(page).focus();
  for (const [count, key] of ['l', 'c'].entries()) {
    await page.keyboard.press(`Control+Alt+${key}`);
    await expect.poll(async () => (await read(page, id)).length).toBe(count + 1);
    await page.keyboard.press('Escape');
  }
  const [line, connector] = await read(page, id);
  expect(Math.abs(line.y - connector.y) + Math.abs(line.x - connector.x)).toBeGreaterThanOrEqual(20);
});

test('« PowerPoint modifiable » garde images et connecteurs', async ({ page }, testInfo) => {
  const png = await page.evaluate(() => { const area = document.createElement('canvas'); [area.width, area.height] = [60, 30]; const pen = area.getContext('2d'); pen.fillStyle = '#c33'; pen.fillRect(0, 0, 60, 30); return area.toDataURL('image/png'); });
  const webp = await page.evaluate(() => { const area = document.createElement('canvas'); [area.width, area.height] = [20, 20]; area.getContext('2d').fillRect(0, 0, 20, 20); const url = area.toDataURL('image/webp'); return url.startsWith('data:image/webp') ? url : undefined; });
  const veiled = webp && await page.evaluate(() => { const area = document.createElement('canvas'); [area.width, area.height] = [20, 20]; area.getContext('2d').fillRect(0, 0, 10, 20); return area.toDataURL('image/webp'); });
  const zone = { id: randomUUID(), type: 'frame', text: 'Parcours', x: -450, y: -250, w: 900, h: 500 };
  const inZone = { frameParentId: zone.id };
  const [from, to] = [note('Départ', -400, -150, inZone), note('Arrivée', 100, 40, inZone)];
  const picture = { id: randomUUID(), type: 'image', url: png, x: -400, y: 60, w: 160, h: 160, imageAlt: 'Un repère rouge', text: 'Légende gardée', ...inZone };
  const line = { id: randomUUID(), type: 'connector', x: -240, y: -70, w: 340, h: 190, fromId: from.id, toId: to.id, lineRoute: 'elbow', color: '#33404b', text: 'ensuite',
    points: [{ x: 0, y: 0 }, { x: 340, y: 190 }, { x: 1, y: 0 }, { x: -1, y: 0 }], ...inZone };
  await open(page, [zone, from, to, picture, line, ...webp ? [{ ...picture, id: randomUUID(), url: webp, x: -200, text: undefined, imageAlt: '' }, { ...picture, id: randomUUID(), url: veiled, x: 270, text: undefined, imageAlt: '' }] : []], 'Parcours');
  await openExport(page, 'Exporter en PowerPoint modifiable');
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter en PowerPoint modifiable').click()]);
  const output = testInfo.outputPath('parcours.pptx');
  await file.saveAs(output);
  const parts = unzipSync(await readFile(output));
  const slide = strFromU8(parts['ppt/slides/slide1.xml']);
  expect(slide.match(/<p:pic>/gu)).toHaveLength(webp ? 3 : 1);
  expect(slide).toContain('descr="Un repère rouge"');
  for (const text of ['Départ', 'Arrivée', 'ensuite', 'Légende gardée']) expect(slide).toContain(text);
  expect(slide).toMatch(/<p:cxnSp>.*prst="bentConnector3"/u);
  // PowerPoint garde le connecteur attaché aux deux post-it.
  expect(slide).toMatch(/<a:stCxn id="\d+" idx="3"\/><a:endCxn id="\d+" idx="1"\/>/u);
  const media = Object.keys(parts).filter(name => name.startsWith('ppt/media/'));
  expect(media).toHaveLength(webp ? 3 : 1);
  // Une photo opaque devient un JPEG, bien plus léger qu’un PNG ; une image transparente reste un PNG.
  const signatures = media.map(name => `${name.split('.').at(-1)} ${Array.from(parts[name].slice(0, 2), code => code.toString(16)).join('')}`).sort();
  expect(signatures).toEqual(webp ? ['jpg ffd8', 'png 8950', 'png 8950'] : ['png 8950']);
  expect(strFromU8(parts['ppt/slides/_rels/slide1.xml.rels'])).toContain('media/');
});
