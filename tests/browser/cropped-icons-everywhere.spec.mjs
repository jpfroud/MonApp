import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { unzipSync } from 'fflate';
import { iconPaths } from '../../server/icons/library.mjs';
import { encodeCroppedIcon } from '../../server/icons/png.mjs';
import { alwaysFirstVisit, chooseContextCommand, createBoardByApi, openAtStartView, openBoardMenu, openBoardSearch, openExport, openVersionDetails, registerByApi, searchChoice, showBoardOptionsGroup } from './support.mjs';

// Sous WebKit, un service worker ferait les demandes à la place de la page.
test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const blue = '#2664d7';
// Le bord gauche d’un carré, coupé : au milieu de la hauteur, un seul bord entre le trait et le fond.
const url = encodeCroppedIcon('square', iconPaths.get('square'), blue, { left: 24, top: 60, width: 84, height: 52 });
const icon = { id: randomUUID(), type: 'image', imageAlt: 'Repère bleu', x: -420, y: -260, w: 840, h: 520, url, fill: '#00000000', strokeWidth: 0 };
const zone = { id: randomUUID(), type: 'frame', text: 'Zone bleue', x: -480, y: -320, w: 960, h: 640 };

/** Sur la ligne du milieu : largeur du trait, et points entre lui et le fond, de chaque côté. Une image étirée en aligne plusieurs. */
const measure = (page, source) => page.evaluate(async address => {
  const picture = new Image();
  picture.src = address;
  await picture.decode();
  const surface = Object.assign(document.createElement('canvas'), { width: picture.naturalWidth, height: 1 }), context = surface.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, surface.width, 1);
  context.drawImage(picture, 0, -Math.floor(picture.naturalHeight / 2));
  const { data } = context.getImageData(0, 0, surface.width, 1);
  const red = Array.from({ length: surface.width }, (_, at) => data[4 * at]), tint = at => data[4 * at + 2] - red[at];
  const between = at => red[at] >= 70 && red[at] <= 215;
  let best = { stroke: 0, soft: 0 };
  for (let from = 0; from < red.length; from++) {
    if (red[from] >= 70 || tint(from) < 120) continue;
    let to = from, soft = 0;
    while (red[to + 1] < 70 && tint(to + 1) >= 120) to++;
    for (let at = to + 1; between(at); at++) soft++;
    for (let at = from - 1; between(at); at--) soft++;
    if (to - from >= best.stroke) best = { stroke: to - from + 1, soft };
    from = to;
  }
  return best;
}, source);
const png = bytes => 'data:image/png;base64,' + Buffer.from(bytes).toString('base64');
const shown = async (page, target) => measure(page, png(await target.screenshot()));
const drawn = async (page, target) => measure(page, await target.evaluate(async image => {
  await image.decode();
  const surface = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight });
  surface.getContext('2d').drawImage(image, 0, 0);
  return surface.toDataURL('image/png');
}));
async function sharp(name, read, most = 2) {
  let last;
  await expect.poll(async () => { last = await read(); return last.stroke >= 5 && last.soft <= most; }, { message: name + ' : un trait bleu au bord net' })
    .toBe(true).catch(error => { throw new Error(`${name} : ${JSON.stringify(last)}`, { cause: error }); });
  test.info().annotations.push({ type: name, description: JSON.stringify(last) });
}

test('une icône recadrée et recolorée reste nette et bleue partout où le tableau se montre', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Partout');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const send = async (path, data) => {
    const response = await page.request.post(path, { data, headers: { 'X-Canevif-Account': user.id } });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const { board: { id } } = await send('/api/boards/import', { name: 'Origine', objects: [zone, { ...icon, frameParentId: zone.id }] });
  const canvas = page.getByTestId('board-canvas');
  const show = board => openAtStartView(page, board, { x: 0, y: 0, zoom: .5 });
  await alwaysFirstVisit(page);
  const objects = async board => (await (await page.request.get('/api/boards/' + board)).json()).objects;
  const images = async board => (await objects(board)).filter(({ type }) => type === 'image');
  await page.goto('/');

  await test.step('miniature', async () => {
    const tile = page.locator('.board-card').filter({ has: page.getByText('Origine', { exact: true }) }).locator('[data-preview] img');
    await sharp('miniature', () => drawn(page, tile));
  });

  await show(id);
  await sharp('tableau', () => shown(page, canvas));

  await test.step('recherche', async () => {
    const search = await openBoardSearch(page);
    await searchChoice(search, 'Type', 'Images et icônes').click();
    const row = search.locator('.outline-list li');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Repère bleu');
    await row.getByRole('button').first().click();
    await sharp('recherche', () => shown(page, canvas));
    await page.keyboard.press('Escape');
  });

  await test.step('PowerPoint en image', async () => {
    await button(page, 'Options du tableau').click();
    await openExport(page, 'Exporter les zones en PowerPoint');
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter les zones en PowerPoint').click()]);
    const slide = unzipSync(await readFile(await file.path()))['ppt/media/slide1.jpg'];
    await sharp('PowerPoint', () => measure(page, 'data:image/jpeg;base64,' + Buffer.from(slide).toString('base64')));
  });

  await test.step('présentation', async () => {
    await show(id);
    await page.locator('#present-board').click();
    await expect(page.getByRole('combobox', { name: 'Zone présentée', exact: true })).toHaveValue(zone.id);
    await sharp('présentation', () => shown(page, canvas));
    await button(page, 'Terminer la présentation').click();
  });

  await test.step('version', async () => {
    await send(`/api/boards/${id}/versions`, { name: 'Repère gardé' });
    await show(id);
    const dialog = await openVersionDetails(page, 'Repère gardé');
    const saved = dialog.getByRole('region', { name: 'Canevas de la version' }).getByTestId('board-canvas');
    for (let step = 0; step < 4; step += 1) await button(dialog, 'Augmenter le zoom de la version').click();
    await sharp('version', () => shown(page, saved));
  });

  await test.step('bibliothèque', async () => {
    const box = await show(id).then(() => canvas.boundingBox());
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Bibliothèque de contenu');
    const naming = page.getByRole('dialog', { name: 'Ajouter à la bibliothèque', exact: true });
    await sharp('aperçu avant la bibliothèque', () => drawn(page, naming.getByRole('img', { name: 'Aperçu du contenu', exact: true })));
    await naming.getByLabel('Nom du contenu').fill('Repère gardé');
    await page.keyboard.press('Enter');
    await expect(naming).toHaveCount(0);
    const target = await createBoardByApi(page, 'Arrivée');
    await show(target);
    await button(page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Bibliothèque de contenu').click();
    const tile = page.locator('[data-library-item]').filter({ hasText: 'Repère gardé' });
    await sharp('tuile de la bibliothèque', () => drawn(page, tile.locator('img')));
    await tile.click();
    await expect.poll(async () => (await images(target)).map(image => image.url)).toEqual([url]);
    await sharp('contenu posé', () => shown(page, canvas));
  });

  await test.step('modèle', async () => {
    await show(id);
    await button(await openBoardMenu(page), 'Publier comme modèle').click();
    const publishing = page.getByRole('dialog', { name: 'Publier comme modèle', exact: true });
    await publishing.getByLabel('Nom du modèle').fill('Repère à refaire');
    await button(publishing, 'Publier').click();
    await expect(publishing).toHaveCount(0);
    const target = await createBoardByApi(page, 'Depuis le modèle');
    await show(target);
    await button(page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Modèles').click();
    const card = page.locator('.template-card').filter({ hasText: 'Repère à refaire' });
    await sharp('carte du modèle', () => drawn(page, card.locator('img')));
    await card.locator('[data-template]').click();
    await expect.poll(async () => (await images(target)).map(image => image.url)).toEqual([url]);
    await sharp('modèle posé', () => shown(page, canvas));
  });

  await test.step('copie liée : aucune image n’y entre, recadrée ou non', async () => {
    const target = await createBoardByApi(page, 'Copie');
    await show(target);
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Insérer et importer');
    await button(page, 'Insérer une copie liée').click();
    const insertion = page.getByRole('dialog', { name: 'Insérer une copie liée', exact: true });
    await insertion.getByRole('textbox', { name: 'Lien vers l’objet', exact: true }).fill(new URL(`/?board=${id}#object=${icon.id}`, page.url()).href);
    await button(insertion, 'Insérer la copie').click();
    await expect(insertion.getByRole('alert')).toHaveText('L’objet d’origine est indisponible pour cette copie.');
    expect(await objects(target)).toEqual([]);
  });
});
