import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { button } from './comment-support.mjs';
import { chooseContextCommand, openAtStartView, registerByApi, undoReady, writeAs } from './support.mjs';

const line = (w, h) => ({ w, h, points: [{ x: 0, y: 0 }, { x: w, y: h }] });
for (const [label, width, height] of [['ordinateur', 1440, 900], ['téléphone', 390, 844]]) {
  test(`le dernier éditeur se lit sur tous les types d’objets, sur ${label}`, async ({ page, browserName }) => {
    await page.setViewportSize({ width, height });
    await registerByApi(page, 'Lou Atelier');
    const objects = [
      { id: 'zone', type: 'frame', text: 'Zone', x: -170, y: -260, w: 340, h: 150 },
      { id: 'forme', type: 'rect', text: 'Étape', x: -150, y: -200, w: 110, h: 60, fill: '#cbdcfa' },
      { id: 'texte', type: 'text', text: 'Titre', x: 20, y: -200, w: 120, h: 50 },
      { id: 'fleche', type: 'arrow', x: -160, y: -70, ...line(130, 40) },
      { id: 'carte', type: 'card', text: 'Carte', x: 10, y: -80, w: 150, h: 90 },
      { id: 'note', type: 'sticky', text: 'Idée', x: -160, y: 20, w: 110, h: 110 },
      { id: 'tableau', type: 'table', text: 'a\tb\nc\td', x: -20, y: 50, w: 180, h: 80 },
    ];
    const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Éditeurs', objects } })).json();
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const editors = async () => (await (await page.request.get(`/api/boards/${board.id}/note-last-editors?badges=all`,
      { headers: { 'X-Canevif-Account': user.id } })).json()).editors;
    await openAtStartView(page, board.id);
    const canvas = page.getByTestId('board-canvas');
    const ink = (x, y, w, h) => canvas.evaluate((node, area) => {
      const box = node.getBoundingClientRect(), ratio = node.width / box.width;
      const { data } = node.getContext('2d').getImageData((box.width / 2 + area.x) * ratio, (box.height / 2 + area.y) * ratio, area.w * ratio, area.h * ratio);
      let violet = 0;
      for (let index = 0; index < data.length; index += 4) violet += Number(data[index] === 0xf5 && data[index + 1] === 0xf2 && data[index + 2] === 0xff);
      return violet;
    }, { x, y, w, h });
    // Sous l’étape, sous le titre, au milieu de la flèche, sous la carte et sous le tableau.
    const places = [[-150, -139, 120, 20], [20, -149, 120, 20], [-215, -48, 120, 20], [10, 11, 120, 20], [-20, 131, 120, 20]];
    const shown = async () => (await Promise.all(places.map(place => ink(...place)))).every(count => count > 40);
    const hidden = async () => (await Promise.all(places.map(place => ink(...place)))).every(count => count === 0);
    expect(await hidden()).toBe(true);

    await canvas.focus();
    await page.keyboard.press('ControlOrMeta+a');
    const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await button(bar, 'Afficher le dernier éditeur').click();
    await expect(button(bar, 'Masquer le dernier éditeur')).toHaveAttribute('aria-pressed', 'true');
    expect((await editors()).map(({ kind }) => kind)).toEqual(objects.map(() => 'unknown'));
    await expect.poll(shown).toBe(true);

    // Une seule forme : sa barre porte la commande, et sa fiche nomme la personne qui l’a modifiée.
    await page.keyboard.press('Escape');
    const box = await canvas.boundingBox();
    const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
    await page.mouse.click(...at(85, 60));
    await expect(button(bar, 'Masquer le dernier éditeur')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.click(...at(-95, -170));
    await button(bar, 'Couleur de remplissage').click();
    await bar.getByRole('group', { name: 'Palette' }).getByRole('button').nth(12).click();
    await expect.poll(async () => (await editors()).filter(({ name }) => name === 'Lou Atelier').length).toBe(1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect.poll(shown).toBe(true);
    if (process.env.SHOTS && browserName === 'chromium') await page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/editeurs-${width}.png` }));

    await page.mouse.click(...at(85, -30), { button: 'right' });
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection' }), 'Auteur et dimensions');
    const card = page.getByRole('dialog', { name: 'Informations de l’objet' });
    await expect(card).toContainText('Carte');
    await expect(card).toContainText('Dernière modification par Attribution indisponible');
    await page.keyboard.press('Escape');

    await canvas.focus();
    await page.keyboard.press('ControlOrMeta+a');
    await button(bar, 'Masquer le dernier éditeur').click();
    await expect.poll(async () => (await editors()).length).toBe(0);
    await expect.poll(hidden).toBe(true);
  });
}

test('une flèche supprimée puis remise ne garde pas l’étiquette que le tableau n’a plus', async ({ page }) => {
  await registerByApi(page, 'Lou Atelier');
  const arrow = { id: randomUUID(), type: 'connector', x: -150, y: 0, w: 300, h: 0, color: '#33404b', points: [{ x: 0, y: 0 }, { x: 300, y: 0 }] };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Étiquette', objects: [arrow] } })).json();
  await openAtStartView(page, board.id);
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const choose = () => page.mouse.click(box.x + box.width / 2 - 100, box.y + box.height / 2);
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  await choose();
  await button(bar, 'Afficher le dernier éditeur').click();
  await expect(button(bar, 'Masquer le dernier éditeur')).toBeVisible();
  // Un objet sans étiquette ne fait pas relire celles des autres, qui s’effaceraient le temps de la réponse.
  let reads = 0;
  page.on('request', request => { if (request.url().includes('/note-last-editors')) reads += 1; });
  await writeAs(page, board.id, { kind: 'create', object: { ...arrow, id: randomUUID(), y: 200 } });
  await page.waitForTimeout(600);
  expect(reads).toBe(0);
  await canvas.press('Delete');
  await undoReady(page);
  await canvas.press('ControlOrMeta+z');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.length).toBe(2);
  await page.waitForTimeout(500);
  await choose();
  await expect(button(bar, 'Afficher le dernier éditeur')).toBeVisible();
});
