import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseBarCommand, createBoardByApi, expectBoardFocused, freeAreaCenter, grantByApi, openBoardSearch, openFacilitation, pastedText, presentInWindow, presentTogether, registerByApi } from './support.mjs';
import { announcedKeys, shortcutSearch, shortcutsPanel } from './shortcuts-support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const section = (page, name) => shortcutsPanel(page).getByRole('heading', { level: 3, name, exact: true }).getByRole('button');
const ctrl = '(?:Ctrl|⌘)';
const alt = '(?:Alt|Option)';

async function open(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return page.getByTestId('board-canvas');
}

async function openList(page) {
  await page.getByTestId('board-canvas').press('?');
  await expect(shortcutsPanel(page)).toBeVisible();
}

/** Toutes les actions annoncées, rubriques dépliées. */
async function listedActions(page) {
  const folded = shortcutsPanel(page).locator('h3 button[aria-expanded="false"]');
  await expect(folded).not.toHaveCount(0);
  while (await folded.count()) await folded.first().click();
  return shortcutsPanel(page).getByRole('term').allTextContents();
}

async function importBoard(page, name, objects) {
  const imported = await page.request.post('/api/boards/import', { data: { name, objects } });
  expect(imported.status(), await imported.text()).toBe(201);
  return (await imported.json()).board.id;
}

/** Deux formes sous le milieu du tableau, dont seule la première est colorée. */
const pink = '#ffb3c1';
const pair = () => [[-130, pink], [10, '#ffffff']].map(([x, fill]) => ({ id: randomUUID(), type: 'rect', x, y: 110, w: 120, h: 80, fill, stroke: '#2f4858' }));
/** Passe le style de la première à la seconde, avec les touches annoncées. `middle` : où la vue montre l’origine du tableau. */
async function carryStyle(page, middle = { x: 720, y: 450 }) {
  const canvas = page.getByTestId('board-canvas');
  const zoom = Number.parseInt(await page.locator('.zoom-percent').innerText(), 10) / 100;
  for (const [x, key] of [[-70, 'c'], [70, 'v']]) {
    await canvas.click({ position: { x: middle.x + x * zoom, y: middle.y + 150 * zoom } });
    await canvas.press(`Control+Alt+${key}`);
  }
}

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR' });

test('the list stands beside the board, which stays usable, and « ? » opens and closes it', async ({ page }) => {
  await registerByApi(page, 'Camille Touches');
  const board = await createBoardByApi(page, 'Raccourcis à essayer');
  const canvas = await open(page, board);
  await openList(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(shortcutSearch(page)).toBeFocused();
  await expect(shortcutsPanel(page).getByRole('heading', { level: 3 })).toHaveText(['Général', 'Outils', 'Ajouter', 'Écrire', 'Sélectionner', 'Modifier',
    'Se déplacer et zoomer', 'Présenter', 'Au clavier et avec un lecteur d’écran']);
  await expect(section(page, 'Général')).toHaveAttribute('aria-expanded', 'true');
  await expect(section(page, 'Ajouter')).toHaveAttribute('aria-expanded', 'false');
  await expect(shortcutsPanel(page).getByText('Post-it carré', { exact: true })).toHaveCount(0);
  await section(page, 'Ajouter').click();
  await expect(shortcutsPanel(page).getByText('Post-it carré', { exact: true })).toBeVisible();

  // On lit, puis on essaie, sans fermer la liste.
  await canvas.press('Control+Alt+n');
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await page.keyboard.type('Essayé');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects.map(({ text }) => text)).toEqual(['Essayé']);
  await expect(shortcutsPanel(page)).toBeVisible();

  await page.keyboard.press('Escape');
  await page.getByTestId('board-canvas').press('?');
  await expect(shortcutsPanel(page)).toHaveCount(0);
  await expectBoardFocused(page);
  // Les rubriques ouvertes le restent le temps de la visite.
  await openList(page);
  await expect(section(page, 'Ajouter')).toHaveAttribute('aria-expanded', 'true');
  await button(shortcutsPanel(page), 'Fermer le volet').click();
  await expect(shortcutsPanel(page)).toHaveCount(0);
});

test('a word or a key finds a shortcut, and Escape clears the search before it closes the list', async ({ page }) => {
  await registerByApi(page, 'Camille Recherche');
  await open(page, await createBoardByApi(page, 'Raccourcis à trouver'));
  await openList(page);
  await shortcutSearch(page).fill('style');
  await expect(shortcutsPanel(page).getByRole('term')).toHaveText(['Copier le style', 'Appliquer le style']);
  await expect(shortcutsPanel(page).getByRole('definition').first()).toHaveText(new RegExp(`^${ctrl} \\+ ${alt} \\+ C$`, 'u'));
  await expect(shortcutsPanel(page).getByRole('heading', { level: 3 })).toHaveText(['Modifier']);
  await shortcutSearch(page).fill('d');
  await expect(shortcutsPanel(page).getByRole('term')).toHaveText(['Passer de la flèche au crayon, et retour', 'Dupliquer', 'Dire l’objet sélectionné']);
  await shortcutSearch(page).fill('molette');
  await expect(shortcutsPanel(page).getByRole('term')).toHaveText(['Zoomer, dézoomer']);
  await shortcutSearch(page).fill('introuvable');
  await expect(shortcutsPanel(page)).toContainText('Aucun raccourci ne correspond.');
  await page.keyboard.press('Escape');
  await expect(shortcutSearch(page)).toHaveValue('');
  await expect(shortcutsPanel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shortcutsPanel(page)).toHaveCount(0);
  await expectBoardFocused(page);
});

test('the keys typed in the list stay with it, the others keep acting on the board', async ({ page }) => {
  await registerByApi(page, 'Camille Clavier');
  const id = await importBoard(page, 'Raccourcis et saisie', [{ id: randomUUID(), type: 'sticky', text: 'À garder', x: -80, y: -80, w: 160, h: 160, color: '#fff1a8' }]);
  const canvas = await open(page, id);
  await openList(page);
  await shortcutSearch(page).press('Alt+Equal');
  await expectBoardFocused(page);
  await expect(shortcutsPanel(page)).toBeVisible();
  await canvas.press('Alt+Home');

  // Un « ? » tapé dans une recherche commencée s’écrit ; dans le champ vide, il referme la liste.
  await shortcutSearch(page).fill('quoi');
  await shortcutSearch(page).press('?');
  await expect(shortcutSearch(page)).toHaveValue('quoi?');
  await shortcutSearch(page).fill('');

  // Alt + ← ferait reculer le navigateur d’une page. Retour arrière, sur une rubrique, viserait l’objet sélectionné.
  await page.evaluate(() => { addEventListener('keydown', ({ key, defaultPrevented }) => { (window.kept ??= []).push([key, defaultPrevented]); }); });
  await shortcutSearch(page).press('Alt+ArrowLeft');
  await section(page, 'Outils').press('Backspace');
  await section(page, 'Outils').press('Delete');
  const kept = await page.evaluate(() => window.kept.filter(([key]) => key !== 'Alt'));
  expect(kept.every(([, prevented]) => prevented), JSON.stringify(kept)).toBe(true);
  await canvas.press('ArrowRight');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.map(({ text, x }) => [text, x])).toEqual([['À garder', -79]]);

  await shortcutSearch(page).press('?');
  await expect(shortcutsPanel(page)).toHaveCount(0);
  await expectBoardFocused(page);
});

test('every announced tool key arms its tool', async ({ page }) => {
  await registerByApi(page, 'Camille Outils');
  const canvas = await open(page, await createBoardByApi(page, 'Touches des outils'));
  await openList(page);
  await section(page, 'Outils').click();
  const rows = await shortcutsPanel(page).locator('section').filter({ has: page.getByRole('heading', { name: 'Outils', exact: true }) }).locator('dl > div')
    .evaluateAll(all => all.map(row => [row.querySelector('dt').textContent, row.querySelector('dd').textContent]));
  const keys = Object.fromEntries(rows.filter(([, key]) => /^[A-Z]$/u.test(key)).map(([label, key]) => [key, label]));
  const armed = { V: 'Sélection (V)', H: 'Déplacer la vue (H)', N: 'Post-it (N)', T: 'Texte (T)', C: 'Commentaire (C)', R: 'Formes et connecteurs', O: 'Formes et connecteurs',
    L: 'Formes et connecteurs', F: 'Tableaux et zones', P: 'Crayon', E: 'Gomme', D: 'Crayon' };
  expect(Object.keys(keys).sort()).toEqual(Object.keys(armed).sort());
  for (const [key, tool] of Object.entries(armed)) {
    await canvas.press('v');
    await canvas.press(key.toLowerCase());
    // Post-it et Texte ouvrent leur panneau ; le dessin remplace la barre par la sienne.
    const bar = page.locator('PED'.includes(key) ? '.draw-bar' : '.board-toolbar');
    await expect(bar.locator(':is([aria-pressed="true"], [aria-expanded="true"])'), `${key} · ${keys[key]}`).toHaveAccessibleName(tool);
  }
});

test('the list follows what each person may do, and changes with a private round', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    const reader = await context.newPage();
    await registerByApi(page, 'Camille Rôles');
    const email = await registerByApi(reader, 'Sacha Lecture');
    const board = await createBoardByApi(page, 'Raccourcis par rôle');
    await grantByApi(page, board, email, 'viewer');
    await open(reader, board);
    await openList(reader);
    for (const action of ['Passer de la flèche à la main, et retour', 'Copier la sélection', 'Voir tout le contenu', 'Dire tout son texte']) await expect(await announcedKeys(reader, action), action).toBeVisible();
    for (const action of ['Post-it carré', 'Dupliquer', 'Annuler', 'Pointer au laser']) await expect(await announcedKeys(reader, action), action).toHaveCount(0);

    await open(page, board);
    await openList(page);
    const settled = ['Titre', 'Verrouiller ou déverrouiller', 'Verrou d’animateur', 'Tirer une copie', 'Dupliquer une zone sans son contenu', 'Pointer au laser', 'Copier le style', 'Appliquer le style'];
    for (const action of settled) await expect(await announcedKeys(page, action), action).toBeVisible();
    await openFacilitation(page, 'Mode privé');
    await button(page, 'Lancer le mode privé').click();
    await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    if (!await shortcutsPanel(page).isVisible()) await openList(page);
    for (const action of ['Post-it carré', 'Dupliquer', 'Grouper', 'Copier le style d’une forme ou d’un texte', 'Appliquer le style à une forme ou à un texte']) await expect(await announcedKeys(page, action), action).toBeVisible();
    await expectAbsent(page, settled);
    // Pendant la manche, personne ne verrait le laser : « Animer » ne le propose plus non plus.
    await button(page, 'Animer').click();
    await expect(page.getByRole('menuitem', { name: 'Mode privé', exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Pointeur laser', exact: true })).toHaveCount(0);
  } finally { await context.close(); }
});

test('every action the list announces to a reader answers', async ({ page: owner, browser, baseURL }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    const page = await context.newPage();
    await registerByApi(owner, 'Camille Partage');
    const email = await registerByApi(page, 'Sacha Essai');
    // La vue de départ place le point 0, 0 au milieu de l’écran.
    const at = (x, y) => ({ x: 720 + x, y: 450 + y });
    const area = { id: randomUUID(), type: 'frame', text: 'Première', x: -420, y: -210, w: 330, h: 270 };
    // Plus long que l’annonce courte, qui s’arrête avant le dernier mot.
    const long = 'Dedans, une idée assez longue pour que l’annonce courte s’arrête en chemin, et que seule l’annonce complète aille jusqu’au tout dernier mot : girafe';
    const board = await importBoard(owner, 'Touches d’un lecteur', [area,
      { id: randomUUID(), type: 'frame', text: 'Seconde', x: -420, y: 110, w: 330, h: 160 },
      { id: randomUUID(), type: 'sticky', text: long, x: -396, y: -140, w: 145, h: 95, color: '#fff1a8', frameParentId: area.id },
      { id: randomUUID(), type: 'sticky', text: 'Verrouillé', x: 60, y: -87, w: 153, h: 95, color: '#ffb3c1', locked: true },
      { id: randomUUID(), type: 'code', text: 'let somme = 0;', x: 60, y: 80, w: 260, h: 120 }]);
    expect((await owner.request.put(`/api/boards/${board}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(owner, board, email, 'viewer');
    const views = [];
    page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') views.push(message.view);
    }));
    const canvas = await open(page, board);
    await expect.poll(() => views.at(-1)).toMatchObject({ x: 0, y: 0, zoom: 1 });
    await openList(page);
    const actions = await listedActions(page);

    const found = page.getByRole('complementary', { name: 'Rechercher', exact: true });
    const chosen = found.locator('.is-selected');
    const said = page.getByTestId('canvas-object-announcement');
    const zoom = async () => Number.parseInt(await page.locator('.zoom-percent').textContent(), 10);
    const start = async () => { await canvas.press('Control+Alt+0'); await expect.poll(zoom).toBe(100); };
    /** Vue du moment, à 100 %. La page n’envoie la sienne que toutes les 125 ms : la dernière reçue peut dater d’avant un geste.
     *  Un aller-retour du zoom, qui garde le centre, en fait partir une à jour. */
    const here = async () => {
      await canvas.press('+');
      await expect.poll(() => views.at(-1).zoom).toBeGreaterThan(1);
      await start();
      await expect.poll(() => views.at(-1).zoom).toBe(1);
      return views.at(-1);
    };
    const hold = async (keys, act) => {
      for (const key of keys) await page.keyboard.down(key);
      await act();
      for (const key of keys.toReversed()) await page.keyboard.up(key);
    };
    const drag = async (from, to) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 5 }); await page.mouse.up(); };
    const click = ({ x, y }) => page.mouse.click(x, y);
    const none = async () => { await canvas.press('Escape'); await expect(chosen).toHaveCount(0); };
    const presented = page.getByRole('region', { name: 'Commandes de présentation', exact: true });
    const zone = presented.getByRole('combobox', { name: 'Zone présentée', exact: true }).locator('option:checked');
    const opensDialog = async (key, name) => {
      await canvas.press(key);
      const dialog = page.getByRole('dialog', name && { name, exact: true });
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    };
    const proofs = {
      'Trouver une action et la lancer': () => opensDialog('Control+k', 'Actions'),
      'Exporter le tableau': () => opensDialog('Control+e', 'Exporter'),
      'Ouvrir ou fermer cette liste': async () => { await canvas.press('?'); await expect(shortcutsPanel(page)).toHaveCount(0); },
      'Rechercher un objet': async () => { await canvas.press('Control+f'); await expect(found.getByRole('searchbox').first()).toBeFocused(); },
      'Sélection': async () => { await canvas.press('h'); await canvas.press('v'); await expect(button(page, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true'); },
      'Déplacer la vue': async () => { await canvas.press('h'); await expect(button(page, 'Déplacer la vue (H)')).toHaveAttribute('aria-pressed', 'true'); },
      'Passer de la flèche à la main, et retour': async () => { await canvas.press('Alt+m'); await expect(button(page, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true'); },
      'Tout, sauf ce qui est verrouillé': async () => { await canvas.press('Control+a'); await expect(chosen).toHaveCount(4); },
      'Fermer, désélectionner': none,
      'Tout, verrous compris': async () => { await canvas.press('Control+Shift+a'); await expect(chosen).toHaveCount(5); await none(); },
      'Ajouter ou retirer un objet': async () => {
        await click(at(-330, -90));
        await expect(chosen).toHaveText(/Dedans/u);
        await hold(['Shift'], () => click(at(190, 140)));
        await expect(chosen).toHaveCount(2);
        await hold(['Control'], () => click(at(190, 140)));
        await expect(chosen).toHaveText(/Dedans/u);
        await none();
      },
      'Entourer des objets': async () => { await hold(['Shift'], () => drag(at(20, -120), at(350, 230))); await expect(chosen).toHaveCount(1); await none(); },
      'Entourer, verrous compris': async () => { await hold(['Control', 'Shift'], () => drag(at(20, -120), at(350, 230))); await expect(chosen).toHaveCount(2); await none(); },
      'Ouvrir un document, un code, un graphique ou une vidéo': async () => { await click(at(190, 140)); await opensDialog('Enter'); },
      'Menu de la sélection ou du tableau': async () => {
        const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
        for (const key of ['Shift+F10', 'Control+Enter']) {
          await canvas.press(key);
          await expect(menu).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(menu).toHaveCount(0);
        }
      },
      'Copier la sélection': async () => { await canvas.press('Control+c'); await expect.poll(() => pastedText(page)).toContain('let somme = 0;'); },
      'Zoomer, dézoomer': async () => {
        await canvas.press('+');
        await expect.poll(zoom).toBeGreaterThan(100);
        await canvas.press('-');
        await expect.poll(zoom).toBe(100);
        await page.mouse.move(720, 450);
        await hold(['Control'], () => page.mouse.wheel(0, -240));
        await expect.poll(zoom).toBeGreaterThan(100);
      },
      'Revenir à 100 %': start,
      'Voir tout le contenu': async () => {
        for (const key of ['0', 'Alt+1']) {
          await canvas.press('+');
          await expect.poll(zoom).toBeGreaterThan(100);
          await canvas.press(key);
          await expect.poll(zoom).toBeLessThanOrEqual(100);
        }
        await start();
      },
      'Voir la sélection de près': async () => { await canvas.press('Alt+2'); await expect.poll(zoom).toBeGreaterThan(100); await start(); await none(); },
      'Zoomer sur un point ou une zone': async () => { await canvas.focus(); await hold(['z'], () => click(at(0, 0))); await expect.poll(zoom).toBeGreaterThan(100); await start(); },
      'Dézoomer depuis un point ou une zone': async () => { await canvas.focus(); await hold(['Alt', 'z'], () => click(at(0, 0))); await expect.poll(zoom).toBeLessThan(100); await start(); },
      'Déplacer la vue à la souris': async () => {
        const { x } = await here();
        await canvas.focus();
        await hold([' '], () => drag(at(0, 300), at(-150, 300)));
        await expect.poll(() => Math.round(views.at(-1).x - x)).toBe(150);
      },
      'Masquer ou afficher les commentaires': async () => {
        await canvas.press('Shift+C');
        await expect(page.getByText('Commentaires masqués pour vous.')).toBeVisible();
        await canvas.press('Shift+C');
        await expect(page.getByText('Commentaires affichés.')).toBeVisible();
      },
      'Mode concentration : moins de barres': async () => {
        const focused = page.getByRole('button', { name: 'Mode concentration', exact: true, pressed: true });
        await canvas.press('Shift+F');
        await expect(focused).toBeVisible();
        await canvas.press('Shift+F');
        await expect(focused).toHaveCount(0);
        await canvas.focus();
      },
      'Regarder un objet de près': async () => {
        const preview = page.getByTestId('canvas-object-preview');
        await canvas.press('Control+Alt+0');
        await canvas.press('Alt+1');
        await canvas.focus();
        await page.mouse.move(720, 450);
        await hold(['x'], async () => {
          // La pièce visée ne dépend pas du zoom choisi pour tout montrer.
          for (let step = 0; step < 60 && !await preview.isVisible(); step++) await page.mouse.move(300 + step * 12, 420);
          await expect(preview).toBeVisible();
        });
        await expect(preview).toBeHidden();
        await start();
      },
      'Étape suivante ou précédente': async () => {
        await presentInWindow(page);
        await expect(zone).toHaveText('Première');
        for (const [key, title] of [['ArrowRight', 'Seconde'], ['ArrowLeft', 'Première'], ['ArrowDown', 'Seconde'], ['ArrowUp', 'Première'], ['PageDown', 'Seconde'], ['PageUp', 'Première']]) {
          await page.keyboard.press(key);
          await expect(zone, key).toHaveText(title);
        }
      },
      'Première ou dernière étape': async () => {
        await page.keyboard.press('End');
        await expect(zone).toHaveText('Seconde');
        await page.keyboard.press('Home');
        await expect(zone).toHaveText('Première');
      },
      'Quitter la présentation': async () => { await page.keyboard.press('Escape'); await expect(presented).toHaveCount(0); },
      'Revenir au tableau': async () => {
        await openBoardSearch(page);
        await button(page, 'Présenter').press('Alt+Equal');
        await expectBoardFocused(page);
      },
      'Premier ou dernier objet': async () => {
        await canvas.press('Alt+End');
        await expect(chosen).toHaveCount(1);
        const last = await chosen.textContent();
        await canvas.press('Alt+Home');
        await expect(chosen).not.toHaveText(last);
      },
      'Objet suivant ou précédent': async () => {
        const first = await chosen.textContent();
        await canvas.press('Alt+ArrowRight');
        await expect(chosen).not.toHaveText(first);
        await canvas.press('Alt+ArrowLeft');
        await expect(chosen).toHaveText(first);
      },
      'Ne parcourir qu’un type d’objet': async () => {
        await canvas.press('Alt+ArrowDown');
        await expect(page.getByTestId('walked-kind')).toBeVisible();
        await canvas.press('Escape');
        await expect(page.getByTestId('walked-kind')).toHaveCount(0);
      },
      'Changer l’ordre de lecture': async () => { await canvas.press('Alt+r'); await expect(said).toHaveText(/^Ordre de lecture par/u); },
      'Entrer dans une zone ou un groupe': async () => {
        await found.getByRole('button', { name: 'Première Zone', exact: true }).click();
        await canvas.press('Alt+h');
        await expect(said).toHaveText('Dans la zone « Première ».');
      },
      'Dire l’objet sélectionné': async () => { await canvas.press('Alt+Home'); await canvas.press('Alt+d'); await expect(said).toHaveText(/^Post-it, couleur jaune\. Dedans, (?!.*girafe)/u); },
      'Résumer le tableau': async () => { await canvas.press('Alt+i'); await expect(said).toHaveText('1 objet accessible dans cette vue. Post-it (1).'); },
      'Dire tout son texte': async () => { await canvas.press('Alt+c'); await expect(said).toHaveText(`Post-it. ${long}`); },
      'En sortir': async () => { await canvas.press('Alt+Shift+h'); await expect(said).toHaveText('Retour au niveau précédent.'); },
      'Parcourir à plat ou par niveau': async () => { await canvas.press('Alt+n'); await expect(said).toHaveText(/^Navigation (?:à plat|par niveau)\.$/u); },
    };
    // Une action annoncée sans essai ici, ou l’inverse, fait échouer ce parcours. « Déplacer la vue » nomme l’outil et les flèches.
    expect([...new Set(actions)].sort()).toEqual(Object.keys(proofs).sort());
    for (const [action, prove] of Object.entries(proofs)) await test.step(action, prove);
    await none();
    const { x } = await here();
    await canvas.press('ArrowRight');
    await expect.poll(() => views.at(-1).x).toBeGreaterThan(x);
    expect((await (await page.request.get(`/api/boards/${board}`)).json()).revision).toBe(0);
  } finally { await context.close(); }
});

test('a private round keeps the shortcuts it announces and refuses the others', async ({ page }) => {
  await registerByApi(page, 'Camille Manche');
  const note = { id: randomUUID(), type: 'sticky', text: 'Commun', x: -80, y: -80, w: 160, h: 160, color: '#fff1a8' };
  const shapes = pair();
  const id = await importBoard(page, 'Raccourcis en mode privé', [note, ...shapes]);
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const read = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  const common = async () => (await read()).find(object => object.id === note.id);
  const canvas = await open(page, id);
  await openFacilitation(page, 'Mode privé');
  await button(page, 'Lancer le mode privé').click();
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
  await canvas.press('Alt+Home');
  await canvas.press('ArrowRight');
  await expect.poll(async () => (await common()).x).toBe(-79);
  // Verrou et vidage attendent la fin de la manche : la liste ne les montre pas, la touche ne fait rien.
  await canvas.press('Control+Shift+l');
  await canvas.press('Control+Backspace');
  await canvas.press('ArrowRight');
  await expect.poll(common).toMatchObject({ x: -78, text: 'Commun' });
  expect((await common()).locked ?? false).toBe(false);
  // Le style d’une forme, le groupe et la suppression restent annoncés, et agissent.
  await carryStyle(page);
  await expect.poll(async () => (await read()).find(object => object.id === shapes[1].id).fill).toBe(pink);
  const groups = async () => new Set((await read()).map(({ groupId }) => groupId ?? 'seul'));
  await canvas.press('Control+a');
  await canvas.press('Control+g');
  await expect.poll(async () => (await groups()).has('seul')).toBe(false);
  await canvas.press('Control+Shift+g');
  await expect.poll(async () => [...await groups()]).toEqual(['seul']);
  await canvas.press('Alt+Home');
  await canvas.press('Delete');
  await expect.poll(common).toBeUndefined();
  await canvas.press('Control+z');
  await expect.poll(common).toMatchObject({ text: 'Commun' });
});

test('an area dragged by its title with Alt and Shift leaves its content behind', async ({ page }) => {
  await registerByApi(page, 'Camille Zone');
  const area = { id: randomUUID(), type: 'frame', text: 'À refaire', x: -400, y: -200, w: 300, h: 200 };
  const note = { id: randomUUID(), type: 'sticky', text: 'Dedans', x: -380, y: -180, w: 120, h: 80, color: '#fff1a8', frameParentId: area.id };
  const id = await importBoard(page, 'Zone à refaire', [area, note]);
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const canvas = await open(page, id);
  await openList(page);
  await expect(await announcedKeys(page, 'Dupliquer une zone sans son contenu')).toHaveText(new RegExp(`^${alt} \\+ Maj \\+ glisser la zone$`, 'u'));
  const title = { x: 720 + area.x + 20, y: 450 + area.y - 14 };
  await canvas.focus();
  await page.keyboard.down('Alt');
  await page.keyboard.down('Shift');
  await page.mouse.move(title.x, title.y);
  await page.mouse.down();
  await page.mouse.move(title.x + 420, title.y + 60, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await page.keyboard.up('Alt');
  const placed = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.map(({ type, text, x, y }) => [type, text, Math.round(x), Math.round(y)]);
  await expect.poll(placed).toEqual([['frame', 'À refaire', -400, -200], ['sticky', 'Dedans', -380, -180], ['frame', 'À refaire', 20, -140]]);
});

test('without a connection the list drops the note that waits for the one before', async ({ page }) => {
  let live, down = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    if (down) return void socket.close();
    socket.connectToServer();
    live = socket;
  });
  await registerByApi(page, 'Camille Réseau');
  await open(page, await createBoardByApi(page, 'Raccourcis hors ligne'));
  await openList(page);
  await expect(await announcedKeys(page, 'Post-it suivant, hors d’une liste')).toHaveText('Tab');
  for (const action of ['Copier le style', 'Dupliquer une zone sans son contenu']) await expect(await announcedKeys(page, action), action).toBeVisible();
  down = true;
  await live.close();
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  await expectAbsent(page, ['Post-it suivant, hors d’une liste', 'Copier le style', 'Dupliquer une zone sans son contenu']);
  await expect(await announcedKeys(page, 'Dupliquer')).toBeVisible();
});

/** Une personne qui anime et une autre qui édite, toutes deux sur le tableau. */
async function workshop(host, { browser, baseURL }, objects, act) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    const guest = await context.newPage();
    await registerByApi(host, 'Camille Atelier');
    const email = await registerByApi(guest, 'Sacha Atelier');
    const board = await importBoard(host, 'Raccourcis en atelier', objects);
    expect((await host.request.put(`/api/boards/${board}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(host, board, email, 'editor');
    await Promise.all([open(host, board), open(guest, board)]);
    await act({ guest, canvas: guest.getByTestId('board-canvas'), read: async () => (await (await host.request.get(`/api/boards/${board}`)).json()).objects });
  } finally { await context.close(); }
}
/** Fenêtre des groupes, une zone par groupe et la personne invitée dans le premier. */
async function prepareGroups(host, areas) {
  await openFacilitation(host, 'Groupes d’atelier');
  const groups = host.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
  for (const { text } of areas) await groups.getByRole('checkbox', { name: text, exact: true }).check();
  await groups.getByRole('combobox', { name: 'Groupe de Sacha Atelier', exact: true }).selectOption(areas[0].id);
  return groups;
}
const titles = page => shortcutsPanel(page).getByRole('heading', { level: 3 });
async function expectAbsent(page, actions) {
  for (const action of actions) await expect(await announcedKeys(page, action), action).toHaveCount(0);
}

test('someone who votes reads the gestures of the vote, which work', async ({ page: host, browser, baseURL }) => {
  const note = { id: randomUUID(), type: 'sticky', text: 'À départager', x: -80, y: -80, w: 160, h: 160, color: '#fff1a8' };
  await workshop(host, { browser, baseURL }, [note], async ({ guest, canvas }) => {
    await button(host, 'Animer').click();
    await host.getByRole('menuitem', { name: 'Vote', exact: true }).press('ArrowRight');
    await host.getByRole('menuitem', { name: 'Lancer un vote', exact: true }).click();
    await button(host.getByRole('dialog', { name: 'Lancer un vote', exact: true }), 'Lancer le vote').click();
    await expect(button(host, 'Commencer à voter')).toBeVisible();
    await button(guest, 'Commencer à voter').click();
    await openList(guest);
    await expect(titles(guest)).toHaveText(['Général', 'Voter', 'Se déplacer et zoomer', 'Présenter', 'Au clavier et avec un lecteur d’écran']);
    await expect(await announcedKeys(guest, 'Voter pour un objet')).toHaveText('Clic');
    await expect(await announcedKeys(guest, 'Retirer un vote')).toHaveText('Maj + clic');
    await expectAbsent(guest, ['Post-it', 'Copier la sélection', 'Tout, sauf ce qui est verrouillé']);
    await expect(await announcedKeys(guest, 'Menu du tableau')).toHaveText(new RegExp(`^${ctrl} \\+ Entrée ou Maj \\+ F10$`, 'u'));
    const menu = guest.getByRole('menu', { name: 'Actions du tableau', exact: true });
    for (const key of ['Control+Enter', 'Shift+F10']) {
      await canvas.press(key);
      await expect(menu, key).toBeVisible();
      await guest.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    }
    const mark = guest.getByTestId('canvas-vote-mark');
    await canvas.click();
    await expect(mark).toHaveText('1');
    await canvas.click({ modifiers: ['Shift'] });
    await expect(mark).toHaveCount(0);
    // Le parcours au clavier marche aussi pendant un vote : la liste le dit, et il ne sélectionne rien.
    await expect(await announcedKeys(guest, 'Objet suivant ou précédent')).toHaveText('Alt + → ou ←');
    await canvas.press('Alt+ArrowRight');
    await expect(guest.getByTestId('canvas-object-announcement')).toHaveText(/^Post-it, couleur jaune\. À départager\./u);
    await expect(guest.locator('.object-bar')).toHaveCount(0);
  });
});

test('in a workshop group held to its area the list drops what stays without effect', async ({ page: host, browser, baseURL }) => {
  const area = { id: randomUUID(), type: 'frame', text: 'Groupe du matin', x: -400, y: -250, w: 800, h: 500 };
  const other = { ...area, id: randomUUID(), text: 'Groupe du soir', x: 600 };
  const note = { id: randomUUID(), type: 'sticky', text: 'Du groupe', x: -80, y: -80, w: 160, h: 160, color: '#fff1a8', frameParentId: area.id };
  await workshop(host, { browser, baseURL }, [area, other, note, ...pair()], async ({ guest, canvas, read }) => {
    const groups = await prepareGroups(host, [area, other]);
    await groups.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
    await button(groups, 'Démarrer les groupes').click();
    await expect(guest.getByText('Navigation limitée à la zone du groupe.', { exact: true })).toBeVisible();
    await openList(guest);
    await expect(titles(guest)).toHaveText(['Général', 'Outils', 'Ajouter', 'Écrire', 'Sélectionner', 'Modifier', 'Se déplacer et zoomer', 'Au clavier et avec un lecteur d’écran']);
    for (const action of ['Post-it carré', 'Dupliquer', 'Objet suivant ou précédent']) await expect(await announcedKeys(guest, action), action).toBeVisible();
    await expectAbsent(guest, ['Verrouiller ou déverrouiller', 'Verrou d’animateur', 'Vider les post-it sélectionnés', 'Gras, italique, souligné', 'Commencer une liste',
      'Changer le niveau d’une liste', 'Post-it suivant, hors d’une liste', 'Tirer une copie', 'Dupliquer une zone sans son contenu', 'Copier le style', 'Étape suivante ou précédente']);
    await expect(button(guest, 'Présenter')).toHaveCount(0);

    const middle = await freeAreaCenter(guest);
    await carryStyle(guest, middle);
    // Hors du groupe, une forme ne se choisit pas : sans sélection, Ctrl+Alt+C ne copie aucun style et pose une liaison au centre.
    const connectors = async () => (await read()).filter(({ type }) => type === 'connector').length;
    await expect.poll(connectors).toBe(1);
    await canvas.press('Control+z');
    await expect.poll(connectors).toBe(0);
    await canvas.click();
    await canvas.press('Control+Shift+l');
    await canvas.press('Control+Backspace');
    await canvas.press('ArrowRight');
    const kept = async () => (await read()).filter(({ type }) => type === 'sticky').map(({ x, text, locked = false }) => ({ x, text, locked }));
    await expect.poll(kept).toEqual([{ x: -79, text: 'Du groupe', locked: false }]);
    // Le texte s’écrit sans mise en forme : « - » reste un tiret, et Tab quitte le champ sans ouvrir de post-it.
    await canvas.press('Enter');
    const editor = guest.getByTestId('canvas-text-editor');
    await editor.fill('');
    await editor.pressSequentially('- un');
    await expect(editor).toHaveValue('- un');
    await expect(guest.getByRole('toolbar', { name: /mise en forme/iu })).toHaveCount(0);
    await editor.press('Tab');
    await expect(editor).toHaveCount(0);
    await expect.poll(kept).toEqual([{ x: -79, text: '- un', locked: false }]);
    expect((await read()).filter(({ type }) => type === 'rect').map(({ fill }) => fill)).toEqual([pink, '#ffffff']);
  });
});

test('in a workshop group free to move, the style still goes from one shape to another', async ({ page: host, browser, baseURL }) => {
  const area = { id: randomUUID(), type: 'frame', text: 'Groupe du matin', x: -400, y: -250, w: 800, h: 500 };
  const other = { ...area, id: randomUUID(), text: 'Groupe du soir', x: 600 };
  await workshop(host, { browser, baseURL }, [area, other, ...pair()], async ({ guest, read }) => {
    const groups = await prepareGroups(host, [area, other]);
    await openList(guest);
    await expect(await announcedKeys(guest, 'Verrouiller ou déverrouiller')).toBeVisible();
    await button(groups, 'Démarrer les groupes').click();
    await expectAbsent(guest, ['Verrouiller ou déverrouiller', 'Vider les post-it sélectionnés']);
    for (const action of ['Copier le style d’une forme ou d’un texte', 'Appliquer le style à une forme ou à un texte', 'Dupliquer une zone sans son contenu']) await expect(await announcedKeys(guest, action), action).toBeVisible();
    // La vue vient d’abord à la zone du groupe, cadrée à côté de la liste ouverte.
    await expect(guest.locator('.zoom-percent')).not.toHaveText(/^100/u);
    await carryStyle(guest, await freeAreaCenter(guest));
    await expect.poll(async () => (await read()).filter(({ type }) => type === 'rect').map(({ fill }) => fill)).toEqual([pink, pink]);
  });
});

test('the canvas opened during a shared presentation keeps the keys the list announces', async ({ page: host, browser, baseURL }) => {
  const areas = ['Ouverture', 'Suite'].map((text, index) => ({ id: randomUUID(), type: 'frame', text, x: index * 500 - 200, y: -200, w: 400, h: 400 }));
  await workshop(host, { browser, baseURL }, [...areas, ...pair()], async ({ guest, canvas, read }) => {
    const fills = async () => (await read()).filter(({ type }) => type === 'rect').map(({ fill }) => fill);
    await presentTogether(host);
    await expect(button(guest, 'Rejoindre la présentation')).toBeVisible();
    // Sans la suivre, on garde le style mais pas la copie tirée, qui attend la fin de la présentation.
    await openList(guest);
    await expect(await announcedKeys(guest, 'Copier le style d’une forme ou d’un texte')).toBeVisible();
    await expectAbsent(guest, ['Tirer une copie', 'Vider les post-it sélectionnés']);
    await carryStyle(guest);
    await expect.poll(fills).toEqual([pink, pink]);
    await canvas.press('Control+z');
    await expect.poll(fills).toEqual([pink, '#ffffff']);
    // Une forme sélectionnée recevrait le « ? » : Échap le rend à la liste.
    await canvas.press('Escape');
    await canvas.press('?');
    await expect(shortcutsPanel(guest)).toHaveCount(0);
    await button(guest, 'Rejoindre la présentation').click();
    await chooseBarCommand(host, 'Ouvrir le canevas');
    const opened = guest.getByRole('status').filter({ hasText: 'Camille Atelier a ouvert le canevas.' });
    await expect(opened).toBeVisible();
    await openList(guest);
    await expect(titles(guest)).toHaveText(['Général', 'Outils', 'Ajouter', 'Écrire', 'Sélectionner', 'Modifier', 'Se déplacer et zoomer']);
    await expectAbsent(guest, ['Passer de la flèche à la main, et retour', 'Post-it carré', 'Exporter le tableau', 'Verrouiller ou déverrouiller', 'Revenir au tableau',
      'Gras, italique, souligné', 'Tirer une copie', 'Quitter la présentation']);
    await expect(await announcedKeys(guest, 'Appliquer le style à une forme ou à un texte')).toBeVisible();
    await carryStyle(guest);
    await expect.poll(fills).toEqual([pink, pink]);
    await expect(await announcedKeys(guest, 'Post-it à l’endroit voulu')).toHaveText('Double-clic dans le vide');
    await canvas.dblclick({ position: { x: 720, y: 300 } });
    await guest.getByTestId('canvas-text-editor').fill('Ajouté d’un double-clic');
    await guest.keyboard.press('Control+Enter');
    const written = async () => (await read()).filter(({ type }) => type === 'sticky').map(({ text }) => text).sort();
    await expect.poll(written).toEqual(['Ajouté d’un double-clic']);
    // Sélectionné, le post-it recevrait la lettre : Échap la rend à l’outil, et laisse la personne dans la présentation.
    await canvas.press('Escape');
    await canvas.press('Escape');
    await expect(opened).toBeVisible();
    await canvas.press('n');
    await canvas.click({ position: { x: 420, y: 300 } });
    await guest.getByTestId('canvas-text-editor').fill('Posé avec N');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(written).toEqual(['Ajouté d’un double-clic', 'Posé avec N']);
    await button(guest, 'Quitter la présentation').click();
    await expect(opened).toHaveCount(0);
    await expect(await announcedKeys(guest, 'Quitter la présentation')).toHaveText('Échap, deux fois en plein écran');
  });
});

test('while someone holds the view the list drops the keys that would move it', async ({ page: host, browser, baseURL }) => {
  const note = { id: randomUUID(), type: 'sticky', text: 'À suivre', x: -80, y: -80, w: 160, h: 160, color: '#fff1a8' };
  await workshop(host, { browser, baseURL }, [note], async ({ guest, canvas }) => {
    await button(host, 'Camille Atelier (vous)').click();
    await host.getByRole('menuitem', { name: 'Rassembler les participants ici', exact: true }).click();
    await button(host, 'Garder les vues avec moi').click();
    await expect(guest.getByRole('status').filter({ hasText: 'Camille Atelier guide votre vue' })).toBeVisible();
    await openList(guest);
    await expect(titles(guest)).toHaveText(['Général', 'Outils', 'Ajouter', 'Écrire', 'Sélectionner', 'Modifier', 'Se déplacer et zoomer', 'Au clavier et avec un lecteur d’écran']);
    await expect(await announcedKeys(guest, 'Regarder un objet de près')).toHaveText('Maintenir X et survoler');
    await expectAbsent(guest, ['Zoomer, dézoomer', 'Voir tout le contenu', 'Revenir à 100 %', 'Déplacer la vue à la souris', 'Passer de la flèche à la main, et retour', 'Étape suivante ou précédente']);
    const zoom = guest.locator('.zoom-percent');
    const held = await zoom.innerText();
    await canvas.press('+');
    // La liste s’est refermée : la touche d’avant a eu son effet, ou n’en a pas.
    await canvas.press('?');
    await expect(shortcutsPanel(guest)).toHaveCount(0);
    await expect(zoom).toHaveText(held);
    await button(host, 'Les libérer').click();
    await openList(guest);
    await expect(await announcedKeys(guest, 'Voir tout le contenu')).toHaveText(new RegExp(`^0 ou ${alt} \\+ 1$`, 'u'));
    await expect(titles(guest)).toHaveText(['Se déplacer et zoomer']);
    await canvas.press('+');
    await expect(zoom).not.toHaveText(held);
  });
});

test('on a phone the list stays in the window and does not open the on-screen keyboard', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    const page = await context.newPage();
    await registerByApi(page, 'Camille Téléphone');
    await open(page, await createBoardByApi(page, 'Raccourcis au téléphone'));
    await page.getByRole('button', { name: /^Plus de commandes/u }).tap();
    await page.getByRole('menu', { name: 'Plus de commandes', exact: true }).getByRole('menuitem', { name: 'Aide', exact: true }).tap();
    await page.getByRole('menuitem', { name: 'Raccourcis clavier', exact: true }).tap();
    await expect(shortcutsPanel(page)).toBeVisible();
    const box = await shortcutsPanel(page).boundingBox();
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, JSON.stringify(box)).toBe(true);
    await expect(shortcutSearch(page)).not.toBeFocused();
    await expect(shortcutsPanel(page).getByRole('heading', { level: 2, name: 'Raccourcis clavier', exact: true })).toBeFocused();
    await expect(await announcedKeys(page, 'Annuler')).toBeInViewport();
  } finally { await context.close(); }
});
