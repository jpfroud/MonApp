import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';

const viewport = { width: 1300, height: 840 };
const field = page => page.locator('.canevif-canvas__editor');
const returned = page => page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
const words = 'Une phrase pas encore finie';

/** Ce que l’appareil garde des saisies : leur nombre, et tout ce qui s’y lit en clair. */
const kept = view => view.evaluate(() => new Promise((resolve, reject) => {
  const opening = indexedDB.open('canevif-typing', 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore('texts', { keyPath: 'id' });
    opening.result.createObjectStore('departures');
  };
  opening.onerror = () => reject(opening.error);
  opening.onsuccess = () => {
    const reading = opening.result.transaction('texts').objectStore('texts').getAll();
    reading.onsuccess = () => {
      opening.result.close();
      const plain = reading.result.map(({ ciphertext, ...head }) => JSON.stringify(head) + new TextDecoder().decode(ciphertext)).join();
      resolve({ count: reading.result.length, plain });
    };
  };
}));
/** Trois heures passent pour toutes les saisies gardées. */
const age = view => view.evaluate(() => new Promise(resolve => {
  const opening = indexedDB.open('canevif-typing', 1);
  opening.onsuccess = () => {
    const store = opening.result.transaction('texts', 'readwrite').objectStore('texts');
    store.getAll().onsuccess = ({ target }) => {
      for (const record of target.result) store.put({ ...record, savedAt: record.savedAt - 3 * 60 * 60 * 1000 });
      store.transaction.oncomplete = () => { opening.result.close(); resolve(); };
    };
  };
}));

const count = async view => (await kept(view)).count;
/** La saisie s’enregistre au plus tard un quart de seconde après la dernière touche. */
async function settled(view) {
  await view.waitForTimeout(400);
  await expect.poll(() => count(view)).toBe(1);
}

/** Anne écrit dans l’objet du centre. Quitter la page est toujours accepté. */
async function writing(page, { type = 'sticky', text = 'Idee', ...fields } = {}, typed = ` ${words}`) {
  page.on('dialog', dialog => dialog.accept());
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const email = await registerByApi(page, 'Anne Saisie');
  const item = { id: randomUUID(), type, text, x: -100, y: -100, w: 200, h: 200, ...fields };
  const created = await page.request.post('/api/boards/import', { data: { name: 'Saisie gardée', objects: [item] } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  await openAtStartView(page, id);
  const saved = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(object => object.id === item.id)?.text;
  const open = async view => {
    const box = await view.getByTestId('board-canvas').boundingBox();
    await view.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  };
  await open(page);
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(typed);
  return { id, item, email, saved, open, value: `${text}${typed}` };
}

test('recharger pendant une saisie la rouvre au même endroit, et la valider l’efface de l’appareil', async ({ page }) => {
  const { value, saved } = await writing(page);
  await settled(page);
  expect((await kept(page)).plain).not.toContain('phrase');
  await page.reload();
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue(value);
  // Un second rechargement ne perd pas ce qui vient d’être rendu.
  await page.keyboard.type(' ici');
  await settled(page);
  await page.reload();
  await expect(field(page)).toHaveValue(`${value} ici`);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(field(page)).toHaveCount(0);
  await expect.poll(saved).toBe(`${value} ici`);
  await expect.poll(() => count(page)).toBe(0);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.waitForTimeout(800);
  await expect(field(page)).toHaveCount(0);
  await expect(returned(page)).toHaveCount(0);
});

test('un onglet fermé rend sa saisie au suivant, jamais à un onglet voisin pendant qu’on y écrit', async ({ page, context }) => {
  const { id, value } = await writing(page, { type: 'rect', color: '#ffffff' });
  await settled(page);
  const neighbour = await context.newPage();
  await neighbour.goto(`/?board=${id}`);
  await expect(neighbour.locator('#connection-status')).toContainText('En direct');
  await neighbour.waitForTimeout(2200);
  await expect(field(neighbour)).toHaveCount(0);
  await expect(returned(neighbour)).toHaveCount(0);
  await page.close();
  await neighbour.reload();
  await expect(field(neighbour)).toHaveValue(value);
  // Abandonner la saisie l’efface aussi.
  await neighbour.keyboard.press('Escape');
  await expect(field(neighbour)).toHaveCount(0);
  await expect.poll(() => count(neighbour)).toBe(0);
});

for (const [name, change] of [
  ['a changé', { kind: 'update', patch: { text: 'Texte de Bruno' }, expectedText: 'Idee' }],
  ['a disparu', { kind: 'delete' }],
]) test(`si l’objet ${name} entre-temps, le texte se propose à la copie sans rien écraser`, async ({ page, browser }) => {
  const { id, item, value, saved } = await writing(page);
  await settled(page);
  await page.goto('about:blank');
  const context = await browser.newContext({ viewport });
  try {
    const bruno = await context.newPage();
    const email = await registerByApi(bruno, 'Bruno Saisie');
    await grantByApi(page, id, email, 'editor');
    await openAtStartView(bruno, id, undefined, page);
    const box = await bruno.getByTestId('board-canvas').boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    if (change.kind === 'delete') {
      await bruno.mouse.click(x, y);
      await bruno.keyboard.press('Delete');
      await expect.poll(saved).toBeUndefined();
    } else {
      await bruno.mouse.dblclick(x, y);
      await expect(field(bruno)).toBeFocused();
      await bruno.keyboard.press('ControlOrMeta+a');
      await bruno.keyboard.type(change.patch.text);
      await bruno.keyboard.press('ControlOrMeta+Enter');
      await expect.poll(saved).toBe(change.patch.text);
    }
  } finally { await context.close(); }
  await page.goto(`/?board=${id}`);
  await expect(returned(page).getByLabel('Votre texte')).toHaveValue(value);
  await expect(field(page)).toHaveCount(0);
  // Le texte reste sur l’appareil tant que la fenêtre n’est pas fermée.
  expect(await count(page)).toBe(1);
  await returned(page).getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await expect.poll(() => count(page)).toBe(0);
  expect(await saved()).toBe(change.patch?.text);
  expect(item.text).toBe('Idee');
});

test('un mode privé efface la saisie gardée, et rien ne se garde avant la fermeture du champ', async ({ page }) => {
  const { id, open } = await writing(page);
  await settled(page);
  const workshop = data => page.request.post(`/api/boards/${id}/private-workshop`, { data });
  const started = await workshop({ action: 'start', anonymous: false, allowOthersToClose: false });
  expect(started.status()).toBe(200);
  await expect.poll(() => count(page)).toBe(0);
  if (await field(page).count()) await page.keyboard.type(' secret');
  await page.waitForTimeout(500);
  expect(await count(page)).toBe(0);
  const { round } = await started.json();
  expect((await workshop({ action: 'close', roundId: round.id })).status()).toBe(200);
  if (await field(page).count()) await page.keyboard.type(' encore');
  await page.waitForTimeout(500);
  expect(await count(page)).toBe(0);
  // Un champ ouvert puis fermé hors de la manche, la saisie se garde de nouveau : la même règle que la frappe en direct.
  if (!await field(page).count()) await open(page);
  await expect(field(page)).toBeFocused();
  // La première touche ferme l’annonce du mode privé, la seconde le champ.
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0, { timeout: 500 });
  }).toPass();
  await page.waitForTimeout(300);
  await open(page);
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(' après la manche');
  await settled(page);
});

test('se déconnecter efface la saisie, et un autre compte du même poste ne la voit pas', async ({ page }) => {
  const { id } = await writing(page);
  await settled(page);
  // La session se perd sans déconnexion : la saisie reste chiffrée, et le compte suivant n’en apprend rien.
  await page.goto('about:blank');
  const cookies = await page.context().cookies();
  await page.context().clearCookies();
  const email = await registerByApi(page, 'Bruno Poste');
  const other = await page.context().cookies();
  await page.context().clearCookies();
  await page.context().addCookies(cookies);
  await grantByApi(page, id, email, 'editor');
  await page.context().clearCookies();
  await page.context().addCookies(other);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.waitForTimeout(1000);
  await expect(field(page)).toHaveCount(0);
  await expect(returned(page)).toHaveCount(0);
  expect(await count(page)).toBe(1);
  // Anne revient, retrouve son texte, l’abandonne, en commence un autre puis se déconnecte dans un second onglet.
  await page.context().clearCookies();
  await page.context().addCookies(cookies);
  await page.goto(`/?board=${id}`);
  await expect(field(page)).toHaveValue(/pas encore finie$/u);
  const second = await page.context().newPage();
  await second.goto('/');
  await second.getByRole('button', { name: /^Compte|Mon compte|Anne Saisie/u }).first().click();
  await second.getByRole('menuitem', { name: 'Se déconnecter' }).or(second.getByRole('button', { name: 'Se déconnecter' })).first().click();
  await expect.poll(() => count(second)).toBe(0);
  if (await field(page).count()) await page.keyboard.type(' après');
  await second.waitForTimeout(600);
  expect(await count(second)).toBe(0);
});

test('sans la clé à l’ouverture, la saisie attend la prochaine ouverture du tableau', async ({ page }) => {
  // Sous WebKit, les demandes d’une page servie par le service hors connexion échappent à l’essai.
  await page.route('**/sw.js', route => route.abort());
  const { id, value } = await writing(page);
  await settled(page);
  let refused = 0;
  const refuse = route => { refused++; return route.fulfill({ status: 503, body: '{}' }); };
  await page.route('**/api/auth/draft-key', refuse);
  await page.reload();
  await expect.poll(() => refused).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  await expect(field(page)).toHaveCount(0);
  expect(await count(page)).toBe(1);
  await page.unroute('**/api/auth/draft-key', refuse);
  // Sans recharger la page : la bibliothèque, puis le même tableau.
  await page.evaluate(() => { history.pushState(null, '', '/'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.getByTestId('board-canvas')).toHaveCount(0);
  await page.evaluate(address => { history.pushState(null, '', address); dispatchEvent(new PopStateEvent('popstate')); }, `/?board=${id}`);
  await expect(field(page)).toHaveValue(value);
});

test('un champ ouvert depuis longtemps garde sa saisie quand un autre onglet fait le ménage', async ({ page, context }) => {
  const { id } = await writing(page);
  await settled(page);
  await age(page);
  const neighbour = await context.newPage();
  await neighbour.goto(`/?board=${id}`);
  await expect(neighbour.locator('#connection-status')).toContainText('En direct');
  await neighbour.waitForTimeout(1000);
  expect(await count(page)).toBe(1);
});

test('une saisie trop ancienne s’efface sans se montrer', async ({ page }) => {
  const { id, value } = await writing(page);
  await settled(page);
  await page.goto('about:blank');
  await page.goto('/');
  await age(page);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => count(page)).toBe(0);
  await expect(field(page)).toHaveCount(0);
  expect(value).toContain(words);
});

test('la saisie d’une cellule interrompue revient à copier', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await page.setViewportSize(viewport);
  await registerByApi(page, 'Anne Cellule');
  const item = { id: randomUUID(), type: 'table', text: `canevif/table\n${JSON.stringify([['Un', 'Deux'], ['Trois', 'Quatre']])}`, x: -200, y: -100, w: 400, h: 200 };
  const created = await page.request.post('/api/boards/import', { data: { name: 'Cellule gardée', objects: [item] } });
  const { board: { id } } = await created.json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2 - 100, box.y + box.height / 2 + 50);
  await expect(page.locator('textarea:focus, input:focus, [contenteditable]:focus')).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+End');
  // Une cellule ouverte sans rien y changer ne garde rien.
  await page.waitForTimeout(400);
  expect(await count(page)).toBe(0);
  // Une seule modification, comme un collage, suffit à la garder.
  await page.keyboard.insertText(' en cours');
  await settled(page);
  await page.reload();
  await expect(returned(page).getByLabel('Votre texte')).toHaveValue(/en cours$/u);
});

test('recharger pendant une saisie garde la mise en forme : celle d’avant, et celle posée en écrivant', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await page.setViewportSize(viewport);
  await registerByApi(page, 'Anne Gras');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const text = 'Une idee claire';
  const item = { id: randomUUID(), type: 'sticky', text, x: -100, y: -100, w: 200, h: 200 };
  const imported = await page.request.post('/api/boards/import', { headers: { 'X-Canevif-Account': user.id }, data: { format: 'canevif-board', version: 2, name: 'Gras gardé',
    scene: { objects: [item], textFormats: [{ objectId: item.id, format: { version: 1, label: { basis: text, runs: [{ start: 4, end: 8, bold: true }] } } }] } } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(field(page)).toBeFocused();
  // Écrire au début puis à la fin : tout ce qui est entre les deux n’a pourtant pas changé.
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.type('Oui. ');
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.press('ControlOrMeta+i');
  await page.keyboard.type(' ici');
  await settled(page);
  await page.reload();
  await expect(field(page)).toHaveValue('Oui. Une idee claire ici');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(field(page)).toHaveCount(0);
  const format = async () => {
    const archive = await page.request.get(`/api/boards/${id}/native-archive`, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Version': '2' } });
    return JSON.stringify((await archive.json()).textFormats[0]?.format);
  };
  await expect.poll(format).toContain('"basis":"Oui. Une idee claire ici"');
  expect(await format()).toContain('"runs":[{"start":9,"end":13,"bold":true},{"start":20,"end":24,"italic":true}]');
});

test('un stockage qui ne répond pas laisse le tableau en lecture, et le dit', async ({ page }) => {
  await registerByApi(page, 'Anne Bloquée');
  const { board } = await (await page.request.post('/api/boards', { data: { name: 'Bloqué' } })).json();
  // Un autre onglet qui garde la base : la demande d’ouverture reste sans réponse.
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, ...rest) { return name === 'canevif-drafts' ? new EventTarget() : open.call(this, name, ...rest); };
  });
  await page.goto('/?board=' + board.id);
  await expect(page.getByText('Le stockage de ce navigateur ne répond pas', { exact: false })).toBeVisible({ timeout: 15_000 });
});
