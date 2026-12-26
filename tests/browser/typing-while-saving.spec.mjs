import { expect, test } from '@playwright/test';
import { expectBoardFocused, gridAreaByApi, openAtStartView, openBoardSearch, registerByApi, slowReceipts, undoReady } from './support.mjs';

const surface = page => page.getByTestId('board-canvas');
const editor = page => page.getByTestId('canvas-text-editor');
const waiting = page => page.getByTestId('canvas-typing-field');
/** Frappe qui n’a pas trouvé d’objet : elle revient à la personne, à copier. */
const returned = page => page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
/** Vérifie le texte rendu, puis referme la fenêtre. */
async function takeBack(page, text) {
  await expect(returned(page).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue(text);
  await returned(page).getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await expect(returned(page)).toHaveCount(0);
}
const note = (id, fields) => ({ id, type: 'sticky', x: -260, y: -100, w: 200, h: 200, text: 'Première', color: '#ffeb84', fontSize: 26, ...fields });
const pair = [note('a'), note('b', { x: 40, text: 'Seconde ' })];
/** Touche accentuée d’un clavier français : Playwright insère ces lettres sans appuyer sur une touche. */
const pressAccent = (page, key) => page.evaluate(key => {
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}, key);

/** Tableau dont les réponses du serveur attendent : une note mise en forme reste alors « en cours d’enregistrement ». */
async function open(page, objects) {
  const network = await slowReceipts(page);
  await registerByApi(page, 'Anne Rapide');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Frappe pendant l’enregistrement', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, board.id);
  const area = await surface(page).boundingBox();
  const at = (x, y) => [area.x + area.width / 2 + x, area.y + area.height / 2 + y];
  const scene = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  return {
    network, board, at,
    texts: async () => (await scene()).map(({ text }) => text),
    formats: async () => {
      const { user } = await (await page.request.get('/api/auth/me')).json();
      return (await (await page.request.get(`/api/boards/${board.id}/native-archive`, {
        headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Version': '2' },
      })).json()).textFormats;
    },
    /** Met la première note en gras ; le geste suivant l’enregistre, et le serveur se tait. */
    async embolden() {
      await page.mouse.dblclick(...at(-160, 0));
      await expect(editor(page)).toBeFocused();
      await page.keyboard.press('Control+b');
      network.hold();
    },
    /** La note est partie vers le serveur, dont la réponse attend. */
    saving: async () => {
      await expect.poll(() => network.waiting('op')).toBeGreaterThan(0);
      await expect(editor(page)).toHaveAttribute('readonly');
    },
  };
}

test('choisir une autre note et taper aussitôt : rien ne se perd, et un seul « Annuler » efface la frappe', async ({ page }) => {
  const { network, at, texts, embolden, saving } = await open(page, pair);
  await embolden();
  await page.mouse.click(...at(140, 64));
  await saving();
  // « n » et « e » sont aussi des raccourcis d’outil ; l’espace déplace la vue.
  await page.keyboard.type('note ');
  await pressAccent(page, 'à');
  await page.keyboard.type(' voie');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('r');
  await expect(page.getByRole('group', { name: 'Créer un post-it', exact: true })).toHaveCount(0);
  network.resume();
  await expect(editor(page)).toHaveValue('Seconde note à voir');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(' vite');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Première', 'Seconde note à voir vite']);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(texts).toEqual(['Première', 'Seconde ']);
});

test('après Tab, la frappe attend la note suivante, même refermée ou suivie d’un autre Tab', async ({ page }) => {
  const { network, at, texts, saving } = await open(page, [note('a')]);
  await page.mouse.dblclick(...at(-160, 0));
  await expect(editor(page)).toBeFocused();
  network.hold();
  await page.keyboard.press('Tab');
  await saving();
  await pressAccent(page, 'É');
  await page.keyboard.type('tape');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Automne');
  await page.keyboard.press('Escape');
  network.resume();
  await expect.poll(texts).toEqual(['Première', 'Étape', 'Automne']);
  await expect(editor(page)).toHaveCount(0);
});

/** Tab dans une note écrite : la suivante s’ouvrira quand le serveur aura répondu. */
async function awaitNext(page) {
  const board = await open(page, [note('a')]);
  await page.mouse.dblclick(...board.at(-160, 0));
  await expect(editor(page)).toBeFocused();
  board.network.hold();
  await page.keyboard.press('Tab');
  await board.saving();
  return board;
}

for (const [name, typed, written, list] of [
  ['un plus', '+ rapide', '+ rapide'],
  ['un moins', '-10 %', '-10 %'],
  ['une espace', ' en retrait', ' en retrait'],
  // Comme dans un texte ouvert : le tiret suivi d’une espace devient une puce.
  ['une puce', '- cher\nlent', 'cher\nlent', [{ start: 0, kind: 'bullet', depth: 1 }, { start: 5, kind: 'bullet', depth: 1 }]],
]) {
  test(`après Tab, ${name} en tête de la frappe ne se perd pas`, async ({ page }) => {
    const { network, texts, formats } = await awaitNext(page);
    await page.keyboard.type(typed);
    network.resume();
    await expect(editor(page)).toHaveValue(written);
    await page.keyboard.press('Escape');
    await expect.poll(texts).toEqual(['Première', written]);
    expect((await formats()).map(({ format }) => format.label.list)).toEqual(list ? [list] : []);
  });
}

test('une liste tapée d’avance garde ses niveaux, et tout ce qui suit Tab ou Maj+Tab', async ({ page }) => {
  const { network, texts, formats } = await awaitNext(page);
  await page.keyboard.type('- Salle');
  // Première puce : ce Tab ne change rien.
  await page.keyboard.press('Tab');
  await page.keyboard.type(' haute\nSon');
  await page.keyboard.press('Tab');
  await page.keyboard.type(' clair\nMicro');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.type(' sans fil');
  network.resume();
  const written = 'Salle haute\nSon clair\nMicro sans fil';
  await expect(editor(page)).toHaveValue(written);
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Première', written]);
  expect((await formats()).map(({ format }) => format.label.list.map(({ depth }) => depth))).toEqual([[1, 2, 1]]);
});

for (const [name, first, key, later] of [
  ['Maj+Tab hors d’une liste', 'Suite', 'Shift+Tab', ' et fin'],
  ['Tab dans une note encore vide', ' ', 'Tab', 'Suite'],
]) {
  test(`${name}, tapé d’avance : la suite s’écrit dans la même note`, async ({ page }) => {
    const { network, texts } = await awaitNext(page);
    await page.keyboard.type(first);
    await page.keyboard.press(key);
    await page.keyboard.type(later);
    network.resume();
    await expect(editor(page)).toHaveValue(first + later);
    await page.keyboard.press('Escape');
    await expect.poll(texts).toEqual(['Première', first + later]);
    await expect(returned(page)).toHaveCount(0);
  });
}

test('Échap puis une lettre sur la même note : la suite s’ajoute au texte à peine confirmé', async ({ page }) => {
  const { network, texts, embolden, saving } = await open(page, [note('a')]);
  await embolden();
  await page.keyboard.press('End');
  await page.keyboard.type(' idée');
  await page.keyboard.press('Escape');
  await saving();
  await page.keyboard.type(' et suite');
  network.resume();
  // L’espace qui ouvre la frappe déplace la vue, comme partout : seule une lettre commence une saisie.
  await expect(editor(page)).toHaveValue('Première idéeet suite');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Première idéeet suite']);
});

test('des lettres après Échap, puis une ligne : tout s’ajoute à la même note, rien n’est remplacé', async ({ page }) => {
  const { network, at, texts, embolden, saving } = await open(page, pair);
  await embolden();
  await page.mouse.click(...at(140, 64));
  await saving();
  await page.keyboard.type('un');
  await page.keyboard.press('Escape');
  await page.keyboard.type('deux');
  await page.keyboard.press('Enter');
  await page.keyboard.type('trois');
  network.resume();
  await expect(editor(page)).toHaveValue('Seconde undeux\ntrois');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(' fois');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Première', 'Seconde undeux\ntrois fois']);
});

for (const [name, leave] of [
  ['une autre note choisie', (page, at) => page.mouse.click(...at(140, 64))],
  ['la même note, après Échap', page => page.keyboard.press('Escape')],
]) {
  test(`frappe tout effacée, ${name} : un Retour arrière de trop ne supprime pas la note, et elle reste fermée`, async ({ page }) => {
    const { network, at, texts, embolden, saving } = await open(page, pair);
    await embolden();
    await leave(page, at);
    await saving();
    await page.keyboard.type('x');
    for (let press = 0; press < 3; press++) await page.keyboard.press('Backspace');
    await page.keyboard.type('y');
    await page.keyboard.press('Control+z');
    network.resume();
    await expect(waiting(page)).toBeFocused();
    await expect(editor(page)).toHaveCount(0);
    expect(await texts()).toEqual(['Première', 'Seconde ']);
  });
}

test('quitter un texte par l’en-tête, puis taper : la frappe revient à la note restée choisie', async ({ page }) => {
  const { network, texts, embolden, saving } = await open(page, [note('a')]);
  await embolden();
  await page.locator('#connection-status').click();
  await saving();
  await page.keyboard.type('suite');
  network.resume();
  await expect(editor(page)).toHaveValue('Premièresuite');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Premièresuite']);
});

const root = { id: 'racine', type: 'rect', shape: 'rounded-rectangle', text: 'Stratégie', x: -90, y: -40, w: 180, h: 80, mindMapParentId: null };

/** Tab dans un nœud mis en forme : la branche attend que le serveur l’ait enregistré. */
async function awaitBranch(page, { network, at, saving }) {
  await page.mouse.dblclick(...at(0, 0));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+b');
  network.hold();
  await page.keyboard.press('Tab');
  await saving();
}

test('branche demandée, puis recherche ouverte avant la réponse : la recherche garde le curseur', async ({ page }) => {
  const board = await open(page, [root]);
  await awaitBranch(page, board);
  const search = (await openBoardSearch(page)).getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
  await search.focus();
  await page.keyboard.type('mot');
  board.network.resume();
  await expect(editor(page)).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('mot');
  expect(await board.texts()).toEqual(['Stratégie']);
});

test('branche demandée, puis autre objet choisi avant la réponse : la frappe va à cet objet', async ({ page }) => {
  const board = await open(page, [root, note('b', { x: 200, text: 'Seconde ' })]);
  await awaitBranch(page, board);
  await page.mouse.click(...board.at(300, 64));
  await page.keyboard.type('note');
  board.network.resume();
  await expect(editor(page)).toHaveValue('Seconde note');
  await page.keyboard.press('Escape');
  await expect.poll(board.texts).toEqual(['Stratégie', 'Seconde note']);
});

test('dans une carte mentale, Entrée tapée d’avance ajoute une branche, pas une ligne', async ({ page }) => {
  const board = await open(page, [root]);
  const { network, texts } = board;
  await awaitBranch(page, board);
  await page.keyboard.type('Un');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Deux');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Trois');
  network.resume();
  await expect(editor(page)).toHaveValue('Trois');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Stratégie', 'Un', 'Deux', 'Trois']);
});

test('connexion coupée avant l’ouverture de la note suivante : la frappe gardée est rendue, le tableau garde le clavier', async ({ page }) => {
  const { network, at, saving } = await open(page, [note('a')]);
  await page.mouse.dblclick(...at(-160, 0));
  await expect(editor(page)).toBeFocused();
  network.hold();
  await page.keyboard.press('Tab');
  await saving();
  await page.keyboard.type('suite');
  // La première note est confirmée ; la réponse qui apporte la suivante n’arrivera pas.
  network.confirm();
  await expect.poll(() => network.waiting('op')).toBeGreaterThan(0);
  network.cut();
  await takeBack(page, 'suite');
  await expect(editor(page)).toHaveCount(0);
  await expectBoardFocused(page);
});

test('une frappe qui n’a plus d’objet où aller est rendue, et ne s’écrit nulle part ailleurs', async ({ page }) => {
  const { network, at, texts, embolden, saving } = await open(page, pair);
  await embolden();
  await page.mouse.click(...at(140, 64));
  await saving();
  await page.keyboard.type('note');
  await page.mouse.click(...at(0, 260));
  network.resume();
  await takeBack(page, 'note');
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(texts).toEqual(['Première', 'Seconde ']);
  // Le tableau répond de nouveau comme d’habitude.
  await page.mouse.click(...at(140, 64));
  await expect(waiting(page)).toBeFocused();
  await page.keyboard.type('note');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Première', 'Seconde note']);
});

for (const place of ['sur le tableau', 'sur l’en-tête']) {
  test(`rien de choisi pendant un enregistrement, dernier clic ${place} : signes et lettres restent des commandes, sans message`, async ({ page }) => {
    const { network, at, texts, embolden, saving } = await open(page, pair);
    await embolden();
    await page.mouse.click(...at(0, 260));
    if (place === 'sur l’en-tête') await page.locator('#connection-status').click();
    await saving();
    await page.keyboard.press('+');
    await expect(page.locator('.zoom-percent')).toHaveText('120%');
    await page.keyboard.press('n');
    await expect(page.getByRole('button', { name: 'Post-it (N)', exact: true })).toHaveAttribute('aria-expanded', 'true');
    await expect(returned(page)).toHaveCount(0);
    network.resume();
    // Le panneau de l’outil prend la place de la barre du texte dès que celui-ci se ferme.
    await expect(page.getByRole('group', { name: 'Créer un post-it', exact: true })).toBeVisible();
    await expect(editor(page)).toHaveCount(0);
    expect(await texts()).toEqual(['Première', 'Seconde ']);
  });
}

test('autre note choisie pendant un enregistrement : « + », « - » et l’espace commandent la vue, sans s’écrire', async ({ page }) => {
  const { network, at, texts, embolden, saving } = await open(page, pair);
  const zoom = page.locator('.zoom-percent');
  await embolden();
  await page.mouse.click(...at(140, 64));
  await saving();
  await page.keyboard.press('+');
  await expect(zoom).toHaveText('120%');
  await page.keyboard.press('-');
  await expect(zoom).toHaveText('100%');
  await page.keyboard.press('Space');
  await page.keyboard.type('note');
  network.resume();
  await expect(editor(page)).toHaveValue('Seconde note');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Première', 'Seconde note']);
});

test('passer dans un autre champ pendant l’enregistrement : l’objet choisi ne reprend pas le curseur', async ({ page }) => {
  const { network, at, texts, embolden, saving } = await open(page, pair);
  await embolden();
  await page.mouse.click(...at(140, 64));
  await saving();
  await page.keyboard.type('note');
  // Partir vers un autre champ rend d’abord la frappe restée sans objet.
  await page.getByRole('button', { name: 'Post-it (N)', exact: true }).focus();
  await takeBack(page, 'note');
  const search = (await openBoardSearch(page)).getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
  await search.focus();
  await expect(search).toBeFocused();
  await page.keyboard.type('mot');
  network.resume();
  await expect(editor(page)).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('mot');
  expect(await texts()).toEqual(['Première', 'Seconde ']);
});

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('Post-it, touché pendant qu’une note mise en forme s’enregistre, ajoute quand même la note', async ({ page }) => {
    const { network, texts, saving } = await open(page, [note('a', { y: -500 })]);
    const sticky = page.getByRole('button', { name: 'Post-it (N)', exact: true });
    await sticky.tap();
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type('Une');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+b');
    network.hold();
    await sticky.tap();
    await saving();
    network.resume();
    await expect(editor(page)).toHaveValue('');
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type('Deux');
    await page.keyboard.press('Escape');
    await expect.poll(texts).toEqual(['Première', 'Une', 'Deux']);
  });

  test('Post-it, touché au-dessus d’une zone en grille pendant un enregistrement : la note s’y ajoute sans message', async ({ page }) => {
    const { network, board, texts, saving } = await open(page, [note('a', { x: -90, y: -60, w: 120, h: 120 }), note('b', { x: -90, y: 260, w: 120, h: 120 })]);
    await gridAreaByApi(page, board.id, ['a'], { x: -110, y: -120, w: 300, text: 'Zone' });
    const sticky = page.getByRole('button', { name: 'Post-it (N)', exact: true });
    await page.touchscreen.tap(195, 844 / 2 + 340);
    await page.keyboard.press('Enter');
    await expect(editor(page)).toBeFocused();
    await page.keyboard.press('Control+b');
    network.hold();
    await sticky.tap();
    await saving();
    network.resume();
    await expect.poll(async () => (await texts()).sort()).toEqual(['', 'Première', 'Première', 'Zone']);
    await expect(editor(page)).toHaveValue('');
    await expect(page.getByText('Terminez la saisie en cours avant d’en commencer une autre.', { exact: true })).toHaveCount(0);
  });
});
