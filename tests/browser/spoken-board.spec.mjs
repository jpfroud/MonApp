import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';
import { enterVisit, newId, visitorBoard, visitorCertificates } from './visitor-board.mjs';

/** Ce qu’un lecteur d’écran reçoit : le texte des zones d’annonce, relevé à chaque changement. Aucun vrai lecteur n’est joué. */
test.use({ serviceWorkers: 'block', actionTimeout: 10_000, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
const canvas = page => page.getByTestId('board-canvas');
const spoken = page => page.getByTestId('canvas-object-announcement');
const note = (text, x, extra) => ({ id: randomUUID(), type: 'sticky', text, x, y: 0, w: 160, h: 160, color: '#fff1a5', ...extra });
const table = { id: randomUUID(), type: 'table', x: 300, y: 200, w: 660, h: 240, stroke: '#c9ccd8', strokeWidth: 1,
  text: `canevif/table\n${JSON.stringify([['Tâche', 'État'], ['Alpha', 'À faire']])}`,
  points: [[9500, 1], [9511, 17], [9512, 4], [9600, 0xc38971], [9601, 0x756970], [9602, 0x650000]].map(([address, y]) => ({ x: address * 256 + 1, y })) };

async function board(page, objects) {
  await registerByApi(page, 'Anne Clavier');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Annonces', objects } })).json();
  await openAtStartView(page, id);
  await canvas(page).focus();
  return id;
}

test('ajouter, déplacer, grouper, supprimer, annuler et tout choisir se disent (H29)', async ({ page }) => {
  await board(page, [note('Un', -300), note('Deux', -100)]);
  await page.keyboard.press('Control+a');
  await expect(spoken(page)).toHaveText('2 objets sélectionnés : Post-it (2).');
  await page.keyboard.press('Control+g');
  await expect(spoken(page)).toHaveText('2 objets groupés.');
  await page.keyboard.press('ArrowRight');
  await expect(spoken(page)).toHaveText('2 objets déplacés.');
  await page.keyboard.press('Control+d');
  await expect(spoken(page)).toHaveText(/^2 objets ajoutés/u);
  await page.keyboard.press('Control+z');
  await expect(spoken(page)).toHaveText(/^Action annulée\. 2 objets supprimés/u);
  await page.keyboard.press('Control+Shift+z');
  await expect(spoken(page)).toHaveText(/^Action rétablie\. 2 objets ajoutés/u);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect(spoken(page)).toHaveText('4 objets supprimés : Post-it (4).');
  await page.keyboard.press('Control+z');
  await expect(spoken(page)).toHaveText('Action annulée. 4 objets ajoutés : Post-it (4).');
});

test('chaque enregistrement ne se dit pas ; la connexion se dit quand elle tombe, puis revient (H29)', async ({ page, context }) => {
  await board(page, [note('Un', -300)]);
  await page.evaluate(() => {
    window.said = [];
    const live = node => (node instanceof Element ? node : node.parentElement)?.closest('[aria-live], [role="status"], [role="alert"]');
    new MutationObserver(changes => { for (const { target } of changes) { const zone = live(target); if (zone) window.said.push(zone.textContent); } })
      .observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.keyboard.press('Control+a');
  await page.keyboard.press('ArrowRight');
  await expect(spoken(page)).toHaveText(/^Objet déplacé\. Position -29\d, 0\.$/u);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  expect((await page.evaluate(() => window.said)).filter(text => /Synchronisation|En direct/u.test(text))).toEqual([]);
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.getByTestId('connection-announcement')).toHaveText('Hors ligne', { timeout: 30_000 });
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByTestId('connection-announcement')).toHaveText('Connexion rétablie.', { timeout: 30_000 });
});

test('un connecteur dit ce qu’il relie, un tableau dynamique son titre, un objet son dernier éditeur (H83, H106, K40)', async ({ page }) => {
  const from = note('Accueil', -400), to = note('Paiement', 0);
  const line = { id: randomUUID(), type: 'connector', x: -240, y: 80, w: 240, h: 1, fromId: from.id, toId: to.id };
  const id = await board(page, [from, to, line, table]);
  const read = async () => { await page.keyboard.press('Alt+ArrowRight'); return spoken(page).textContent(); };
  const texts = [];
  await page.keyboard.press('Alt+Home');
  texts.push(await spoken(page).textContent());
  for (let step = 0; step < 3; step++) { const before = texts.at(-1); await expect.poll(async () => { const text = await read(); return text !== before && text; }).toBeTruthy(); texts.push(await spoken(page).textContent()); }
  expect(texts.join('\n')).toContain('Relie « Accueil » à « Paiement ».');
  expect(texts.join('\n')).toMatch(/Tableau\. Équipe\./u);
  // Le contenu importé n’a pas d’éditeur connu : écrire dedans en donne un.
  await page.keyboard.press('Alt+Home');
  await page.keyboard.press('Enter');
  await page.keyboard.type('ici');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(object => object.id === from.id).text).toContain('ici');
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await page.keyboard.press('Alt+d');
  await expect(spoken(page)).toHaveText('Post-it, couleur jaune. ici. Position -400, 0. Dernier éditeur : Anne Clavier.');
  // Une demande plus récente passe devant : le nom, encore en route, ne la coupe pas.
  await page.route('**/note-last-editors*', async route => { await new Promise(done => { setTimeout(done, 250); }); await route.continue(); });
  await page.keyboard.press('Alt+d');
  await page.keyboard.press('Alt+i');
  await expect(spoken(page)).toHaveText(/dans cette vue/u);
  await page.waitForTimeout(700);
  await expect(spoken(page)).toHaveText(/dans cette vue/u);
});

/** Touches telles qu’un Mac les envoie. Émulé : à confirmer sur un vrai Mac. */
const macPress = (page, key, code, extra) => canvas(page).evaluate((target, { key, code, extra }) => {
  const { altGraph, ...rest } = extra;
  const event = new KeyboardEvent('keydown', { key, code, altKey: true, modifierAltGraph: altGraph, bubbles: true, cancelable: true, ...rest });
  document.activeElement.dispatchEvent(event);
  document.activeElement.dispatchEvent(new KeyboardEvent('keyup', { key, code, bubbles: true }));
}, { key, code, extra: { ...extra } });
const count = async (page, id) => page.evaluate(async id => (await (await fetch(`/api/boards/${id}`)).json()).objects.length, id);

test('Mac : Option change le signe, pas le raccourci ; Firefox y annonce AltGr (H4, H5, H6, H8, H30)', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'MacIntel' }));
  const id = await board(page, [note('Un', -300)]);
  await macPress(page, 'Dead', 'KeyN', { ctrlKey: true, altGraph: true });
  await expect.poll(() => count(page, id)).toBe(2);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await canvas(page).focus();
  await macPress(page, 'µ', 'Semicolon', { ctrlKey: true });
  await expect.poll(() => count(page, id)).toBe(3);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await canvas(page).focus();
  // Option + M : l’outil Main, même avec un objet choisi, sans rien écrire dedans.
  await page.keyboard.press('Alt+Home');
  const hand = page.locator('[data-tool="hand"], [data-id="hand"]').or(page.getByRole('button', { name: /^(Main|Déplacer la vue)/u })).first();
  await macPress(page, 'µ', 'Semicolon');
  await expect(hand).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.canevif-canvas__editor:not([data-typing-field])')).toHaveCount(0);
  await macPress(page, 'µ', 'Semicolon');
  await expect(hand).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Alt+Home');
  const size = () => page.evaluate(async id => (await (await fetch(`/api/boards/${id}`)).json()).objects.map(({ w }) => w).sort().join(), id);
  const before = await size();
  await macPress(page, '±', 'Equal', { ctrlKey: true, shiftKey: true });
  await expect.poll(size).not.toBe(before);
  await page.locator('.board-toolbar button').first().focus();
  await macPress(page, '≠', 'Slash');
  await expect.poll(() => page.evaluate(() => document.activeElement.matches('.canevif-canvas__surface, [data-typing-field]'))).toBe(true);
});

test('un connecteur ne nomme pas un bout caché', async ({ page }) => {
  const from = note('Accueil', -400), secret = note('Surprise', 0, { opacity: 0 });
  await board(page, [from, secret, { id: randomUUID(), type: 'connector', x: -240, y: 80, w: 240, h: 1, fromId: from.id, toId: secret.id }]);
  const texts = [];
  await page.keyboard.press('Alt+Home');
  for (let step = 0; step < 3; step++) { texts.push(await spoken(page).textContent()); await page.keyboard.press('Alt+ArrowRight'); await page.waitForTimeout(80); }
  expect(texts.join()).toContain('Relie « Accueil » à « un objet non accessible ».');
  expect(texts.join()).not.toContain('Surprise');
});

test('sur Mac, Cmd+Option+F, Z ou D n’est ni la recherche, ni l’annulation, ni la copie', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'MacIntel' }));
  const id = await board(page, [note('Un', -300)]);
  await canvas(page).focus();
  await page.keyboard.press('Alt+Home');
  for (const [sign, code] of [['ƒ', 'KeyF'], ['Ω', 'KeyZ'], ['∂', 'KeyD']]) {
    expect(await page.evaluate(([key, code]) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, code, metaKey: true, altKey: true, bubbles: true, cancelable: true })), [sign, code]), code).toBe(true);
  }
  await page.waitForTimeout(300);
  expect(await count(page, id)).toBe(1);
  await expect(page.getByRole('searchbox')).toHaveCount(0);
});

test('une carte synchronisée dit au visiteur le titre qu’elle montre', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const source = newId(), card = { type: 'card', y: -80, w: 240, h: 160 };
  const shared = await visitorBoard(browser, { objects: [{ ...card, id: source, x: -300, text: 'Prévenir la salle' }, { ...card, id: newId(), x: 100, cardMirrorOf: source }] });
  try {
    const { address } = await shared.link();
    const guest = await shared.open();
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    await canvas(guest).focus();
    await guest.keyboard.press('Alt+End');
    await expect(spoken(guest)).toHaveText(/Prévenir la salle.*2 sur 2/u);
  } finally { await shared.close(); }
});

test('un visiteur parcourt les objets au clavier et les entend (H46)', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const shared = await visitorBoard(browser, { objects: [note('Premier', -300, { id: newId() }), note('Second', 100, { id: newId() })] });
  try {
    const { address } = await shared.link();
    const guest = await shared.open();
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    await canvas(guest).focus();
    await guest.keyboard.press('Alt+ArrowRight');
    await expect(spoken(guest)).toHaveText(/Premier.*1 sur 2/u);
    await guest.keyboard.press('Alt+End');
    await expect(spoken(guest)).toHaveText(/Second.*2 sur 2/u);
    await guest.keyboard.press('Alt+c');
    await expect(spoken(guest)).toHaveText('Post-it. Second');
  } finally { await shared.close(); }
});

test('une description demandée juste après un déplacement n’est pas couverte par lui', async ({ page }) => {
  await registerByApi(page, 'Noé Pressé');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Vite dit', objects: [{ id: randomUUID(), type: 'sticky', text: 'Budget', x: -80, y: -80, w: 160, h: 160 }] } })).json();
  await openAtStartView(page, board.id);
  const canvas = page.getByTestId('board-canvas'), said = page.getByTestId('canvas-object-announcement');
  await canvas.press('ControlOrMeta+a');
  await canvas.press('ArrowRight');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects[0].x).toBeGreaterThan(-80);
  await canvas.press('Alt+KeyD');
  await expect(said).toHaveText(/^Post-it.*Budget/u);
  // Le déplacement se dirait après 0,4 s de calme.
  await page.waitForTimeout(700);
  await expect(said).toHaveText(/^Post-it.*Budget/u);
});
