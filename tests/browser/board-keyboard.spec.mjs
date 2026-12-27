import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { plannedBoard } from './planned-board.mjs';
import { expectBoardFocused, freeAreaCenter, openAtStartView, registerByApi, showObjectProperties } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const zoomLevel = page => page.getByRole('button', { name: /^Niveau de zoom/u });
const spoken = page => page.getByTestId('canvas-object-announcement');
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5R2LQAAAAASUVORK5CYII=';
const place = (type, x, y, fields = {}) => ({ id: randomUUID(), type, x, y, w: 120, h: 90, ...fields });

async function openBoard(page, objects = []) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Camille Clavier');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Tableau au clavier', objects } });
  expect(imported.status(), await imported.text()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  return { canvas: page.getByTestId('board-canvas'),
    saved: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects };
}

async function startVote(page) {
  await button(page, 'Animer').click();
  await page.getByRole('menuitem', { name: 'Vote', exact: true }).press('ArrowRight');
  await page.getByRole('menuitem', { name: 'Lancer un vote', exact: true }).click();
  const setup = page.getByRole('dialog', { name: 'Lancer un vote', exact: true });
  await setup.getByLabel('Nom du vote').fill('Que garder ?');
  await button(setup, 'Lancer le vote').click();
  await button(page, 'Commencer à voter').click();
  await expect(page.getByRole('region', { name: 'Vote en cours', exact: true })).toBeVisible();
}

test.use({ reducedMotion: 'reduce', locale: 'fr-FR' });

test('Alt and an arrow say the object reached, whatever its type', async ({ page }) => {
  const frame = place('frame', -400, -300, { text: 'Idées', w: 300, h: 260 });
  // Les zones passent sous le reste : elles se lisent d’abord.
  const objects = [
    [frame, 'Zone, couleur blanc. Idées. Contient 2 objets : Post-it (1) et Textes (1). Position -400, -300. 1 sur 17.'],
    [place('frame', 150, 200, { text: '' }), 'Zone, couleur blanc. Sans titre. Vide. Position 150, 200. 2 sur 17.'],
    [place('sticky', -380, -250, { text: 'Première idée', color: '#fff1a5', frameParentId: frame.id }), 'Post-it, couleur jaune. Première idée. Position -380, -250. 3 sur 17.'],
    [place('text', -240, -250, { text: 'Un titre', frameParentId: frame.id }), 'Texte. Un titre. Position -240, -250. 4 sur 17.'],
    [place('rect', 0, -300, { fill: '#2f66e8', locked: true }), 'Rectangle arrondi, couleur bleu roi. Sans texte. Position 0, -300. Verrouillé. 5 sur 17.'],
    [place('ellipse', 150, -300, { text: 'Oui ?', fill: '#ffffff' }), 'Ellipse, couleur blanc. Oui ? Position 150, -300. 6 sur 17.'],
    [place('rect', 300, -300, { text: 'Projet', shape: 'rounded-rectangle', mindMapParentId: null }), 'Nœud de carte mentale, couleur blanc. Projet. Position 300, -300. 7 sur 17.'],
    [place('line', 0, -150, { h: 0, color: '#d9413b', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }), 'Ligne, couleur rouge. Position 0, -150. 8 sur 17.'],
    [place('arrow', 150, -150, { h: 0, color: '#d9413b', text: 'vers', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }), 'Flèche, couleur rouge. vers. Position 150, -150. 9 sur 17.'],
    [place('pen', 300, -150, { h: 0, color: '#d9413b', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }), 'Tracé, couleur rouge. Position 300, -150. 10 sur 17.'],
    [place('image', 0, -80, { url: pixel, imageAlt: 'Plan du local' }), 'Image. Plan du local. Position 0, -80. 11 sur 17.'],
    [place('table', 150, -80, { text: serializeTableText([['Colonne'], ['Ligne']]) }), 'Tableau. 2 lignes, 1 colonne. Position 150, -80. 12 sur 17.'],
    [place('card', 300, -80, { text: 'Prévenir Lou' }), 'Carte, couleur blanc. Prévenir Lou. Position 300, -80. 13 sur 17.'],
    [place('document', 0, 60, { text: encodeBoardDocument({ title: 'Compte rendu', blocks: [{ id: 'texte', kind: 'paragraph', text: 'Suite' }] }) }), 'Document. Compte rendu. Position 0, 60. 14 sur 17.'],
    [place('code', 150, 60, { text: 'const x = 1;' }), 'Bloc de code. const x = 1; Position 150, 60. 15 sur 17.'],
    [place('chart', 300, 60, { text: encodeBoardChart({ kind: 'bar', title: 'Mesure', series: 'Série', unit: '', rows: [{ label: 'A', value: 1 }] }) }), 'Graphique. Mesure. Position 300, 60. 16 sur 17.'],
    [place('video', 0, 200, { text: 'Visite' }), 'Vidéo. Visite. Position 0, 200. 17 sur 17.'],
  ];
  const { canvas } = await openBoard(page, objects.map(([object], layer) => ({ ...object, layer })));
  await expect(spoken(page)).toHaveAttribute('aria-live', 'polite');
  await canvas.press('Alt+Home');
  for (const [index, [, sentence]] of objects.entries()) {
    if (index) await canvas.press('Alt+ArrowRight');
    await expect(spoken(page)).toHaveText(sentence);
  }
  // Le parcours fait le tour, dans les deux sens.
  await canvas.press('Alt+ArrowRight');
  await expect(spoken(page)).toHaveText(objects[0][1]);
  await canvas.press('Alt+ArrowLeft');
  await expect(spoken(page)).toHaveText(objects.at(-1)[1]);
  // Alt+D redit l’objet, sans sa place dans le parcours.
  await canvas.press('Alt+KeyD');
  await expect(spoken(page)).toHaveText('Vidéo. Visite. Position 0, 200.');
  // Plusieurs objets choisis se comptent.
  await canvas.press('Control+a');
  await canvas.press('Alt+KeyD');
  await expect(spoken(page)).toHaveText(/^\d+ objets sélectionnés : /u);
});

test('a type chosen with Alt and a vertical arrow stays written at the bottom until Escape or a click', async ({ page }) => {
  const notes = [0, 1, 2].map(index => place('sticky', -300 + 200 * index, -100, { text: `Idée ${index + 1}`, layer: index * 2 }));
  const { canvas } = await openBoard(page, [...notes, place('text', -300, 100, { text: 'Titre', layer: 1 })]);
  const chip = page.getByTestId('walked-kind');
  await canvas.press('Alt+ArrowDown');
  await expect(spoken(page)).toHaveText('Post-it, 3 objets. Alt et flèche droite pour passer de l’un à l’autre.');
  await expect(chip).toContainText('Post-it');
  await expect(chip).toBeInViewport({ ratio: 1 });
  for (const index of [0, 1, 2, 0]) {
    await canvas.press('Alt+ArrowRight');
    await expect(spoken(page)).toHaveText(new RegExp(`Idée ${index + 1}\\. .+ ${index + 1} sur 3\\.$`, 'u'));
  }
  await canvas.press('Alt+ArrowDown');
  await expect(chip).toContainText('Textes');
  await canvas.press('Alt+ArrowRight');
  await expect(spoken(page)).toHaveText(/^Texte\. Titre\. .+ 1 sur 1\.$/u);
  await canvas.press('Alt+ArrowDown');
  await expect(chip).toHaveCount(0);
  await expect(spoken(page)).toHaveText('Tous les objets.');
  // Échap rend d’abord tous les types, puis désélectionne.
  await canvas.press('Alt+ArrowDown');
  await canvas.press('Escape');
  await expect(chip).toHaveCount(0);
  await canvas.press('Alt+KeyD');
  await expect(spoken(page)).toHaveText(/^Texte\. Titre\./u);
  await canvas.press('Escape');
  await canvas.press('Alt+KeyD');
  await expect(spoken(page)).toHaveText('Aucun objet accessible sélectionné.');
  // Une personne qui revient à la souris n’a rien à refermer.
  await canvas.press('Alt+ArrowUp');
  await expect(chip).toContainText('Textes');
  const middle = await freeAreaCenter(page);
  await canvas.click({ position: { x: middle.x, y: middle.y + 250 } });
  await expect(chip).toHaveCount(0);
});

test('a click on a bar gives the keyboard back to the board, a key press does not', async ({ page }) => {
  const { saved } = await openBoard(page, [place('sticky', -60, -60, { text: 'Repère', w: 120, h: 120 })]);
  const level = async () => Number.parseInt((await zoomLevel(page).textContent()).replace(/\D/gu, ''), 10);
  await button(page, 'Augmenter le zoom').click();
  await expect.poll(level).toBeGreaterThan(100);
  await expectBoardFocused(page);
  await page.keyboard.press('Control+Alt+0');
  await expect.poll(level).toBe(100);

  const hand = button(page, 'Déplacer la vue (H)'), select = button(page, 'Sélection (V)');
  await hand.click();
  await expect(hand).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Alt+m');
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  // La main se quitte aussi par un second clic.
  await hand.click();
  await hand.click();
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  await expect(hand).toHaveAttribute('aria-pressed', 'false');

  await hand.click();
  await page.keyboard.press('Control+Alt+n');
  await expect.poll(async () => (await saved()).filter(object => object.type === 'sticky').length).toBe(2);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // Au clavier, le focus reste où la personne l’a mis.
  await button(page, 'Augmenter le zoom').focus();
  await page.keyboard.press('Enter');
  await expect.poll(level).toBeGreaterThan(100);
  await expect(button(page, 'Augmenter le zoom')).toBeFocused();
  // Un bouton qui ouvre un volet lui laisse le clavier.
  await button(page, 'Aide').click();
  await expect(page.getByRole('menu', { name: 'Aide', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[role="menu"]')))).toBe(true);
});

test('the keyboard is told when there is nowhere to go, and never leaves the page', async ({ page }) => {
  const { canvas } = await openBoard(page);
  const address = page.url();
  await canvas.press('Alt+ArrowRight');
  await expect(spoken(page)).toHaveText('Aucun objet accessible dans cette vue.');
  await canvas.press('Alt+KeyH');
  await expect(spoken(page)).toHaveText('Rien à ouvrir ici. Choisissez une zone ou un groupe.');
  // Outil armé : le parcours se tait, mais Alt et une flèche ne quittent toujours pas le tableau.
  await canvas.press('d');
  await canvas.press('Alt+ArrowLeft');
  await expect(canvas).toBeVisible();
  expect(page.url()).toBe(address);
});

test('the walk keeps the keyboard on the board while the properties are open', async ({ page }) => {
  const { canvas } = await openBoard(page, [0, 1, 2].map(index => place('sticky', -300 + 200 * index, -100, { text: `Idée ${index + 1}`, layer: index })));
  await canvas.press('Alt+Home');
  await showObjectProperties(page);
  await canvas.focus();
  for (const index of [2, 3]) {
    await canvas.press('Alt+ArrowRight');
    await expect(spoken(page)).toHaveText(new RegExp(`Idée ${index}\\.`, 'u'));
    await expectBoardFocused(page);
  }
});

test('the minimap, the zoom menu and the avatars give the keyboard back after a mouse click', async ({ page }) => {
  await openBoard(page, [place('sticky', -60, -60, { text: 'Repère' })]);
  await button(page, 'Vue d’ensemble').click();
  await page.getByTestId('board-minimap').click();
  await expectBoardFocused(page);
  await zoomLevel(page).click();
  await page.getByRole('menuitemradio', { name: '150 %', exact: true }).click();
  await expect(zoomLevel(page)).toHaveText('150%');
  await expectBoardFocused(page);
});

test('during a vote the walk goes on from the object reached and leaves nothing selected', async ({ page }) => {
  const { canvas } = await openBoard(page, [0, 1, 2].map(index => place('sticky', -300 + 200 * index, -100, { text: `Idée ${index + 1}`, layer: index })));
  await startVote(page);
  await canvas.focus();
  for (const index of [1, 2, 3]) {
    await canvas.press('Alt+ArrowRight');
    await expect(spoken(page)).toHaveText(new RegExp(`Idée ${index}\\.`, 'u'));
  }
  await canvas.press('Alt+KeyD');
  await expect(spoken(page)).toHaveText(/Idée 3\./u);
  await expect(page.locator('.object-bar')).toHaveCount(0);
});

test('a zone opened with the keyboard before a vote leaves nothing selected during it', async ({ page }) => {
  const frame = place('frame', -300, -200, { text: 'Zone', w: 420, h: 260, layer: 0 });
  const notes = [0, 1].map(index => place('sticky', -270 + 180 * index, -120, { text: `Idée ${index + 1}`, frameParentId: frame.id, layer: index + 1 }));
  const { canvas } = await openBoard(page, [frame, ...notes]);
  await canvas.press('Alt+Home');
  // Un titre égal au nom du type reste un titre.
  await expect(spoken(page)).toHaveText(/^Zone, couleur blanc\. Zone\. Contient 2 objets/u);
  await canvas.press('Alt+KeyH');
  await expect(spoken(page)).toHaveText('Dans la zone « Zone ».');
  await startVote(page);
  await canvas.focus();
  for (const index of [2, 1]) {
    await canvas.press('Alt+ArrowRight');
    await expect(spoken(page)).toHaveText(new RegExp(`Idée ${index}\\.`, 'u'));
    await expect(page.locator('.object-bar')).toHaveCount(0);
  }
  await canvas.press('Alt+Shift+KeyH');
  await expect(spoken(page)).toHaveText('Retour au niveau précédent.');
  await canvas.press('Alt+KeyH');
  await expect(spoken(page)).toHaveText('Dans la zone « Zone ».');
  await expect(page.locator('.object-bar')).toHaveCount(0);
});

test('a synced card says nothing of a source kept under a hidden step', async ({ page }) => {
  const area = place('frame', -400, -200, { text: 'Décision', w: 300, h: 260, layer: 0 });
  const source = place('card', -370, -120, { text: 'Réponse secrète', frameParentId: area.id, layer: 1 });
  const mirror = place('card', 100, -120, { cardMirrorOf: source.id, layer: 2 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Camille Clavier');
  const board = await plannedBoard(page, [area, source, mirror], [area]);
  await openAtStartView(page, board.id);
  const canvas = page.getByTestId('board-canvas');
  await canvas.press('Alt+End');
  await expect(spoken(page)).toHaveText(/Réponse secrète/u);
  await board.cover('hide', area);
  await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toHaveCount(1);
  for (const key of ['Alt+End', 'Alt+KeyD', 'Alt+KeyC']) {
    await canvas.press('Alt+KeyI');
    await expect(spoken(page)).toHaveText(/dans cette vue/u);
    await canvas.press(key);
    await expect(spoken(page)).toHaveText(/^Carte/u);
    await expect(spoken(page)).not.toContainText('Réponse secrète');
  }
});

test('Escape cancels a move being placed before it gives all kinds back', async ({ page }) => {
  const note = place('sticky', -60, -60, { text: 'Repère' });
  const { canvas, saved } = await openBoard(page, [note]);
  await canvas.press('Alt+ArrowDown');
  await canvas.press('Alt+ArrowRight');
  await page.locator('.object-bar').getByRole('button', { name: 'Déplacer le post-it', exact: true }).press('Enter');
  const waiting = page.getByText('Indiquez la nouvelle position', { exact: false });
  await expect(waiting).toBeVisible();
  const chip = page.getByTestId('walked-kind');
  await expect(chip).toBeInViewport({ ratio: 1 });
  await canvas.press('Escape');
  await expect(waiting).toHaveCount(0);
  await expect(chip).toBeVisible();
  await canvas.press('Escape');
  await expect(chip).toHaveCount(0);
  expect((await saved())[0]).toMatchObject({ x: note.x, y: note.y });
});

test('the pen says the key that arms it, and that key takes it back', async ({ page }) => {
  const { canvas } = await openBoard(page);
  const pen = button(page, 'Dessiner (D)'), bar = page.getByRole('toolbar', { name: 'Outils de dessin', exact: true });
  await expect(pen).toHaveAttribute('data-tooltip', /D/u);
  await canvas.press('d');
  await expect(bar).toBeVisible();
  await canvas.press('d');
  await expect(bar).toHaveCount(0);
  await expect(pen).toBeVisible();
});

test('objects keep landing on the grid when it is hidden', async ({ page }) => {
  const note = place('sticky', -51, -47, { text: 'À aligner', w: 100, h: 100 });
  const { canvas, saved } = await openBoard(page, [note]);
  const middle = await freeAreaCenter(page);
  const corner = async () => { const { x, y } = (await saved()).find(({ id }) => id === note.id); return [x, y]; };
  const openGridMenu = async () => {
    await canvas.click({ button: 'right', position: { x: middle.x + 300, y: middle.y + 200 } });
    const menu = page.getByRole('menu', { name: 'Actions du tableau', exact: true });
    await expect(menu).toBeVisible();
    return name => menu.getByRole('menuitemcheckbox', { name, exact: true });
  };
  let entry = await openGridMenu();
  if (await entry('Afficher la grille').getAttribute('aria-checked') === 'true') {
    await entry('Afficher la grille').click();
    entry = await openGridMenu();
  }
  await expect(entry('Afficher la grille')).toHaveAttribute('aria-checked', 'false');
  await expect(entry('Aligner sur la grille')).toBeEnabled();
  if (await entry('Aligner sur la grille').getAttribute('aria-checked') === 'false') await entry('Aligner sur la grille').click();
  else await page.keyboard.press('Escape');
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x + 70, middle.y + 45, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await corner()).every(value => Number.isInteger(value / 24))).toBe(true);
  expect(await corner()).not.toEqual([note.x, note.y]);
});
