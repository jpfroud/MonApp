import { expect, test } from '@playwright/test';
import { contextCommand, createBoardByApi, grantByApi, openAtStartView, registerByApi, showBoardOptionsGroup, slowReceipts, writeAs } from './support.mjs';
import { field, given, returned, shared } from './writing-support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const live = page => page.getByText('En direct', { exact: true });
/** Coupe la liaison d’Anne ; `up` la rend. */
async function offline(board, page) {
  await board.network.down();
  await expect(live(page)).toHaveCount(0);
}

test('texte mis en forme refusé, puis fermé par Échap : il revient à son auteur', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }]);
  try {
    await board.open();
    await page.keyboard.type(' un deux');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+b');
    await board.write({ kind: 'update', objectId: board.items[0].id, patch: { text: 'Écrit ailleurs' } });
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(button(page, 'Fermer le brouillon').first()).toBeVisible();
    await field(page).press('Escape');
    await expect(given(page)).toHaveValue('Idées un deux');
    await expect(field(page)).toHaveCount(0);
    expect(await board.text()).toBe('Écrit ailleurs');
  } finally { await board.close(); }
});

test('hors ligne, un texte mis en gras laisse écrire ailleurs et part seul au retour (D49)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }, { text: 'Autre', x: 160 }]);
  try {
    await offline(board, page);
    await board.open();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' un');
    await board.open(260, 0);
    await page.keyboard.type(' suite');
    await page.keyboard.press('Escape');
    board.network.up();
    await expect(live(page)).toBeAttached({ timeout: 20_000 });
    await expect.poll(() => board.text(1)).toBe('Autre suite');
    await expect.poll(() => board.text(0)).toBe('Idées un');
    await page.reload();
    await expect(live(page)).toBeAttached();
    await board.open();
    await page.keyboard.press('ControlOrMeta+a');
    await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'true');
    await expect(returned(page)).toHaveCount(0);
  } finally { await board.close(); }
});

for (const [name, arrive] of [['changé par une autre personne', async (page, board) => {
  await board.write({ kind: 'update', objectId: board.items[0].id, patch: { text: 'Écrit ailleurs' } });
  board.network.up();
}], ['quitté en fermant la page', async (page, board) => {
  const url = page.url();
  await expect.poll(() => page.evaluate(() => new Promise(resolve => {
    const request = indexedDB.open('canevif-typing');
    request.onsuccess = () => {
      const count = request.result.transaction('texts').objectStore('texts').count();
      count.onsuccess = () => { request.result.close(); resolve(count.result); };
    };
  }))).toBe(1);
  await page.goto('about:blank');
  await board.write({ kind: 'update', objectId: board.items[0].id, patch: { text: 'Écrit ailleurs' } });
  board.network.up();
  await page.goto(url);
}]]) test(`texte mis en gras hors ligne, puis ${name} : il revient à son auteur`, async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }]);
  try {
    await offline(board, page);
    await board.open();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' un');
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    page.on('dialog', dialog => dialog.accept());
    await arrive(page, board);
    await expect(given(page)).toHaveValue('Idées un', { timeout: 20_000 });
    expect(await board.text()).toBe('Écrit ailleurs');
  } finally { await board.close(); }
});

const picture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==';
for (const [name, change] of [['supprimée', { kind: 'delete' }], ['verrouillée', { kind: 'update', patch: { locked: true } }],
  ['légendée par une autre personne', { kind: 'update', patch: { text: 'Le port' } }]]) {
  test(`image ${name} pendant qu’on écrit sa légende : la légende et la description reviennent (D52)`, async ({ page, browser, baseURL }) => {
    const board = await shared(page, browser, baseURL, [{ type: 'image', url: picture, text: undefined, color: undefined }]);
    try {
      await page.mouse.click(...board.at());
      await button(page, 'Ajouter une légende').click();
      await page.getByRole('textbox', { name: 'Légende', exact: true }).fill('Vue du quai');
      await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Des bateaux');
      // La suppression et le verrou ferment le panneau ; la légende d’une autre personne n’est connue qu’avec le refus.
      if (change.patch?.text) board.network.hold();
      await board.write({ objectId: board.items[0].id, ...change });
      if (change.patch?.text) {
        await page.keyboard.press('Enter');
        await expect.poll(() => board.network.waiting('error')).toBeGreaterThan(0);
        board.network.resume();
      }
      await expect(given(page)).toHaveValue('Vue du quai\nDes bateaux');
    } finally { await board.close(); }
  });
}

for (const [name, change] of [['supprimé', { kind: 'delete' }], ['verrouillé', { kind: 'update', patch: { locked: true } }]]) {
  test(`post-it ${name} pendant qu’on nomme une étiquette, puis Entrée : le nom revient (D52)`, async ({ page, browser, baseURL }) => {
    const board = await shared(page, browser, baseURL, [{ text: 'Idées' }]);
    try {
      await page.mouse.click(...board.at());
      await button(page, 'Étiquettes du post-it').click();
      const name = page.getByRole('textbox', { name: 'Nouvelle étiquette', exact: true });
      await name.fill('Urgent');
      board.network.hold();
      await board.write({ objectId: board.items[0].id, ...change });
      await name.press('Enter');
      await expect.poll(() => board.network.waiting('error')).toBeGreaterThan(0);
      board.network.resume();
      await expect(given(page)).toHaveValue('Urgent');
    } finally { await board.close(); }
  });
}

test('lien associé enregistré alors que l’objet vient d’être supprimé : l’adresse revient (D52)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }]);
  try {
    await page.mouse.click(...board.at());
    await page.getByTestId('board-canvas').press('Shift+F10');
    await (await contextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Lien associé')).click();
    const address = page.getByRole('textbox', { name: 'Lien associé', exact: true });
    await address.fill('https://exemple.fr/page');
    board.network.hold();
    await board.write({ objectId: board.items[0].id, kind: 'delete' });
    await address.press('Enter');
    await expect.poll(() => board.network.waiting('error')).toBeGreaterThan(0);
    board.network.resume();
    await expect(given(page)).toHaveValue('https://exemple.fr/page');
  } finally { await board.close(); }
});

test('deux objets déplacés ensemble hors ligne, page fermée, un supprimé ailleurs : l’autre garde sa nouvelle place (D47)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un', x: -300 }, { text: 'Deux', x: 0 }]);
  try {
    await offline(board, page);
    await page.mouse.click(...board.at(-200, 0));
    await page.keyboard.down('Shift');
    await page.mouse.click(...board.at(100, 0));
    await page.keyboard.up('Shift');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await page.waitForTimeout(500);
    const { url } = { url: page.url() };
    await page.goto('about:blank');
    await board.write({ objectId: board.items[0].id, kind: 'delete' });
    board.network.up();
    await page.goto(url);
    await expect(live(page)).toBeAttached({ timeout: 20_000 });
    await expect.poll(async () => (await board.scene()).map(({ text, y }) => [text, y])).toEqual([['Deux', -80]]);
  } finally { await board.close(); }
});

test('objet déplacé alors qu’il vient d’être supprimé : le message dit pourquoi (D24)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un' }]);
  try {
    await page.mouse.click(...board.at());
    board.network.hold();
    await board.write({ objectId: board.items[0].id, kind: 'delete' });
    await page.keyboard.press('Shift+ArrowDown');
    await expect.poll(() => board.network.waiting('error')).toBeGreaterThan(0);
    board.network.resume();
    await expect(page.getByText('Une modification n’a pas pu être enregistrée.')).toHaveCount(0);
    await expect(page.getByText('Cet objet a été supprimé', { exact: false })).toBeVisible();
  } finally { await board.close(); }
});

for (const key of ['Tab', 'Enter']) test(`hors ligne, ${key === 'Tab' ? 'Tab' : 'Entrée'} ouvre la branche suivante d’une carte mentale (D44)`, async ({ page, browser, baseURL }) => {
  const node = { type: 'rect', color: undefined, w: 180, h: 64, fill: '#ffffff', stroke: '#424b78', frameParentId: null };
  const board = await shared(page, browser, baseURL, [{ ...node, id: 'racine', text: 'Racine', x: -400, y: -30, mindMapParentId: null },
    { ...node, id: 'feuille', text: 'Feuille', x: -100, y: -30, mindMapParentId: 'racine' }]);
  try {
    await offline(board, page);
    await board.open(-10, 2);
    await page.keyboard.type(' un');
    await page.keyboard.press(key);
    await expect(field(page)).toHaveValue('');
    await page.keyboard.type('Deux');
    await page.keyboard.press(key);
    await expect(field(page)).toHaveValue('');
    await page.keyboard.type('Trois');
    await page.keyboard.press('Escape');
    board.network.up();
    await expect(live(page)).toBeAttached({ timeout: 20_000 });
    await expect.poll(async () => (await board.scene()).map(({ text }) => text).sort()).toEqual(['Deux', 'Feuille un', 'Racine', 'Trois']);
  } finally { await board.close(); }
});

async function openCardTable(page, board) {
  await page.mouse.click(...board.at());
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Vues et présentation');
  await button(page, 'Table des cartes').click();
  const table = page.getByRole('dialog', { name: 'Table des cartes', exact: true });
  await expect(table).toBeVisible();
  return table;
}

test('table des cartes : Échap demande avant de jeter une description commencée (A85)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ type: 'card', text: 'Livrer', color: undefined }]);
  try {
    const table = await openCardTable(page, board);
    await button(table, 'Modifier la description de Livrer').click();
    const description = table.getByRole('textbox', { name: 'Description', exact: true });
    await description.fill('Avant vendredi');
    await description.press('Escape');
    const question = page.getByRole('dialog', { name: 'Fermer sans enregistrer ?', exact: true });
    await expect(question).toBeVisible();
    await question.press('Escape');
    await expect(description).toHaveValue('Avant vendredi');
    // Supprimée par quelqu’un : la description revient.
    await board.write({ objectId: board.items[0].id, kind: 'delete' });
    await expect(given(page)).toHaveValue('Avant vendredi');
  } finally { await board.close(); }
});

test('titre de carte trop long collé : la coupe se dit (A86)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ type: 'card', text: 'Livrer', color: undefined }]);
  try {
    const table = await openCardTable(page, board);
    await button(table, 'Ajouter une carte').click();
    const title = table.getByRole('textbox', { name: 'Titre de la nouvelle carte', exact: true });
    await title.evaluate((field, text) => {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      field.dispatchEvent(event);
    }, 'a'.repeat(230));
    await expect(table.getByText('Collage coupé : 30 caractères n’ont pas tenu.', { exact: false })).toBeVisible();
  } finally { await board.close(); }
});

/** Met tout le texte ouvert en gras, puis écrit à la fin. */
async function boldThenType(page, text) {
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.press('ControlOrMeta+End');
  if (text) await page.keyboard.type(text);
}
const kept = page => page.evaluate(() => new Promise(resolve => {
  const request = indexedDB.open('canevif-typing');
  request.onsuccess = () => {
    const count = request.result.transaction('texts').objectStore('texts').count();
    count.onsuccess = () => { request.result.close(); resolve(count.result); };
  };
}));

test('droit d’écrire retiré pendant la coupure : le texte en gras revient, et la page peut se quitter', async ({ page, browser, baseURL }) => {
  const network = await slowReceipts(page);
  await page.setViewportSize({ width: 1300, height: 840 });
  const context = await browser.newContext({ baseURL });
  try {
    const owner = await context.newPage();
    await registerByApi(owner, 'Olga Propriétaire');
    const id = await createBoardByApi(owner, 'Droit retiré');
    await owner.goto('/');
    await writeAs(owner, id, { kind: 'create', object: { id: 'note', type: 'sticky', text: 'Idées', x: -100, y: -100, w: 200, h: 200, color: '#fff1aa' } });
    const anne = await registerByApi(page, 'Anne Écrit');
    await grantByApi(owner, id, anne, 'editor');
    await openAtStartView(page, id, undefined, owner);
    const box = await page.getByTestId('board-canvas').boundingBox();
    await network.down();
    await expect(live(page)).toHaveCount(0);
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(field(page)).toBeFocused();
    await boldThenType(page, ' un');
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    await grantByApi(owner, id, anne, 'viewer');
    network.up();
    await expect(given(page)).toHaveValue('Idées un', { timeout: 20_000 });
    await returned(page).getByRole('button', { name: 'Fermer', exact: true }).last().click();
    let asked = false;
    page.on('dialog', dialog => { asked = true; void dialog.accept(); });
    await page.goto('about:blank');
    expect(asked).toBe(false);
  } finally { await context.close(); }
});

test('page fermée avant le retour : chaque texte gardé repart seul, avec sa mise en forme, même sans un mot de plus', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }, { text: 'Autre', x: 160 }]);
  try {
    await offline(board, page);
    await board.open();
    await boldThenType(page, ' un');
    await page.keyboard.press('Escape');
    await board.open(260, 0);
    await boldThenType(page);
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    await expect.poll(() => kept(page)).toBe(2);
    page.on('dialog', dialog => dialog.accept());
    const url = page.url();
    await page.goto('about:blank');
    board.network.up();
    await page.goto(url);
    await expect.poll(() => board.text(0), { timeout: 20_000 }).toBe('Idées un');
    await expect.poll(() => kept(page), { timeout: 10_000 }).toBe(0);
    await expect(returned(page)).toHaveCount(0);
    await page.reload();
    await expect(live(page)).toBeAttached();
    for (const x of [0, 260]) {
      await page.mouse.click(...board.at(x, 60));
      await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'true');
    }
  } finally { await board.close(); }
});

test('sans liaison, un texte dont on ôte la puce puis que l’on complète garde sa suite', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }], [{ version: 1, label: { basis: 'Idées', list: [{ start: 0, kind: 'bullet', depth: 1 }] } }]);
  try {
    await offline(board, page);
    await board.open();
    await button(page, 'Format du texte').click();
    await button(page, 'Liste à puces').click();
    await page.keyboard.press('Escape');
    await expect(field(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    await board.open();
    await page.keyboard.type(' un');
    await page.keyboard.press('Escape');
    await board.open();
    await expect(field(page)).toHaveValue('Idées un');
    await page.keyboard.press('Escape');
    board.network.up();
    await expect.poll(() => board.text(), { timeout: 20_000 }).toBe('Idées un');
    await expect(returned(page)).toHaveCount(0);
  } finally { await board.close(); }
});

for (const refused of [true, false]) test(`texte en gras puis objet supprimé sans liaison, suppression ${refused ? 'refusée : le texte n’est pas perdu' : 'acceptée : rien ne revient'}`, async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }]);
  try {
    await offline(board, page);
    await board.open();
    await boldThenType(page, ' un');
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    await page.getByTestId('board-canvas').press('Delete');
    if (refused) await board.write({ kind: 'update', objectId: board.items[0].id, patch: { locked: true } });
    board.network.up();
    await expect(live(page)).toBeAttached({ timeout: 20_000 });
    if (refused) await expect(given(page)).toHaveValue('Idées un', { timeout: 15_000 });
    else {
      await expect.poll(async () => (await board.scene()).length).toBe(0);
      await expect.poll(() => kept(page), { timeout: 10_000 }).toBe(0);
      await expect(returned(page)).toHaveCount(0);
    }
  } finally { await board.close(); }
});

test('réponse perdue, puis suite écrite sans liaison : tout s’enregistre, et l’objet se copie', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }]);
  try {
    await board.open();
    board.network.hold();
    await boldThenType(page, ' un');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => board.text()).toBe('Idées un');
    await offline(board, page);
    await expect(field(page)).toHaveCount(0);
    await board.open();
    await page.keyboard.type(' deux');
    await page.keyboard.press('Escape');
    board.network.up();
    await expect.poll(() => board.text(), { timeout: 20_000 }).toBe('Idées un deux');
    await expect(returned(page)).toHaveCount(0);
    await page.getByTestId('board-canvas').press('ControlOrMeta+d');
    await expect.poll(async () => (await board.scene()).map(({ text }) => text)).toEqual(['Idées un deux', 'Idées un deux']);
  } finally { await board.close(); }
});

test('suppression annulée sans liaison, objet supprimé par quelqu’un : le texte ne se perd pas', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }]);
  try {
    await offline(board, page);
    await board.open();
    await boldThenType(page, ' un');
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    await page.getByTestId('board-canvas').press('Delete');
    await page.getByTestId('board-canvas').press('ControlOrMeta+z');
    await board.write({ kind: 'delete', objectId: board.items[0].id });
    board.network.up();
    await expect(live(page)).toBeAttached({ timeout: 20_000 });
    // Recréé par « Annuler », ou rendu à copier : le texte est quelque part.
    await expect.poll(async () => await board.text() === 'Idées un' || await returned(page).count() === 1 && await given(page).inputValue() === 'Idées un', { timeout: 15_000 }).toBe(true);
  } finally { await board.close(); }
});

test('post-it créé et mis en gras sans liaison, page rouverte : il arrive en gras', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées', x: -500 }]);
  try {
    await offline(board, page);
    await page.mouse.dblclick(...board.at(200, 100));
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('Neuf');
    await boldThenType(page, ' et gras');
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    await expect.poll(() => kept(page)).toBe(1);
    page.on('dialog', dialog => dialog.accept());
    const url = page.url();
    await page.goto('about:blank');
    board.network.up();
    await page.goto(url);
    await expect.poll(async () => (await board.scene()).map(({ text }) => text).sort(), { timeout: 20_000 }).toEqual(['Idées', 'Neuf et gras']);
    await expect.poll(() => kept(page), { timeout: 10_000 }).toBe(0);
    await expect(returned(page)).toHaveCount(0);
  } finally { await board.close(); }
});

for (const ends of [false, true]) test(`appareil sans stockage, texte en gras sans liaison : ${ends ? 'session finie, il revient à la connexion' : 'il se dit gardé par la page, puis part au retour'}`, async ({ page, browser, baseURL }) => {
  await page.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined }); });
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }]);
  try {
    await offline(board, page);
    await board.open();
    await boldThenType(page, ' un');
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    let asked = false;
    page.on('dialog', dialog => { asked = true; void dialog.dismiss(); });
    await page.reload({ timeout: 1500 }).catch(() => {});
    expect(asked).toBe(true);
    if (ends) await page.request.post('/api/auth/logout');
    board.network.up();
    if (ends) {
      await expect(page.getByRole('heading', { name: 'Ouvrez votre espace' })).toBeVisible({ timeout: 20_000 });
      await expect(given(page)).toHaveValue('Idées un');
    } else await expect.poll(() => board.text(), { timeout: 20_000 }).toBe('Idées un');
  } finally { await board.close(); }
});

test('texte gardé sans liaison, page fermée, puis déconnexion depuis l’accueil : il attend le retour de son auteur, et part', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Idées' }]);
  try {
    await offline(board, page);
    await board.open();
    await boldThenType(page, ' un');
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    await expect.poll(() => kept(page)).toBe(1);
    // Une page 1.0.5 du même navigateur efface toute ligne datée de plus de deux heures : celle-ci n’en a pas l’air avant quatorze jours.
    const savedAt = await page.evaluate(() => new Promise(resolve => {
      const request = indexedDB.open('canevif-typing');
      request.onsuccess = () => { const all = request.result.transaction('texts').objectStore('texts').getAll(); all.onsuccess = () => { request.result.close(); resolve(all.result[0].savedAt); }; };
    }));
    expect(savedAt - Date.now()).toBeGreaterThan(13.8 * 24 * 3_600_000);
    page.on('dialog', dialog => dialog.accept());
    await page.goto('about:blank');
    board.network.up();
    await page.goto('/');
    await page.getByRole('button', { name: /^Compte|Mon compte|Anne Écrit/u }).first().click();
    await page.getByRole('menuitem', { name: 'Se déconnecter' }).or(page.getByRole('button', { name: 'Se déconnecter' })).first().click();
    await expect(page.getByRole('heading', { name: 'Ouvrez votre espace' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Idées un');
    await page.waitForTimeout(500);
    expect(await kept(page)).toBe(1);
    expect((await page.request.post('/api/auth/login', { data: board.credentials })).ok()).toBe(true);
    await page.goto(`/?board=${board.id}`);
    await expect.poll(() => board.text(0), { timeout: 20_000 }).toBe('Idées un');
    await expect.poll(() => kept(page), { timeout: 10_000 }).toBe(0);
  } finally { await board.close(); }
});
