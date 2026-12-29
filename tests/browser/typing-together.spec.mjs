import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';

const viewport = { width: 1300, height: 840 };
const field = page => page.locator('.canevif-canvas__editor');
const returned = page => page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });

/** Coupe le direct de cette page, puis le rend. À poser avant d’ouvrir le tableau. */
async function network(page, { hold = () => false, refuse = () => false } = {}) {
  let down = false;
  let live;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    if (down) { socket.close(); return; }
    live = socket;
    const server = socket.connectToServer();
    socket.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (refuse(message)) socket.send(JSON.stringify({ type: 'error', opId: message.op.id, code: 'internal_error', message: 'Erreur interne.' }));
      else if (!hold(message)) server.send(wire);
    });
  });
  return { async cut() {
    down = true;
    live.close();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
  }, restore: () => { down = false; } };
}

/** Modifications gardées sur l’appareil. */
const stored = view => view.evaluate(() => new Promise((resolve, reject) => {
  const opening = indexedDB.open('canevif-drafts');
  opening.onerror = () => reject(opening.error);
  opening.onsuccess = () => {
    const counting = opening.result.transaction('operations').objectStore('operations').count();
    counting.onsuccess = () => { opening.result.close(); resolve(counting.result); };
  };
}));

/** Anne et Bruno, éditeurs du même tableau, chacun dans son navigateur, devant un seul objet au centre. */
async function together(page, browser, object, prepare, options) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce', ...options });
  const other = await context.newPage();
  await prepare?.(other);
  const received = [];
  other.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(String(payload))));
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Saisie');
  const bruno = await registerByApi(other, 'Bruno Saisie');
  const item = { id: randomUUID(), x: -100, y: -100, w: 200, h: 200, ...object };
  const created = await page.request.post('/api/boards/import', { data: { name: 'Écrire ensemble', objects: [item] } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  await grantByApi(page, id, bruno, 'editor');
  await openAtStartView(page, id);
  await openAtStartView(other, id, undefined, page);
  const text = async () => (await (await page.request.get('/api/boards/' + id)).json()).objects.find(({ id }) => id === item.id)?.text;
  const at = async (view, x = 0, y = 0) => {
    const box = await view.getByTestId('board-canvas').boundingBox();
    return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  };
  return { bruno, context, id, other, text,
    /** Bruno a reçu ces mots, sans accent : Firefox ne les décode pas dans les messages du direct. */
    seen: words => expect.poll(() => received.some(frame => frame.includes(words))).toBe(true),
    async write(view) {
      await view.mouse.dblclick(...await at(view));
      await expect(field(view)).toBeFocused();
      await view.keyboard.press('ControlOrMeta+End');
    },
    async finish(view) {
      await view.mouse.click(...await at(view, 420, 300));
      await expect(field(view)).toHaveCount(0);
    } };
}

for (const [name, object] of [
  ['un post-it', { type: 'sticky', color: '#fff1aa' }],
  ['un bloc de texte', { type: 'text', color: '#20243a' }],
  ['une forme', { type: 'rect', color: '#20243a' }],
]) test(`deux personnes écrivent dans ${name} : leurs deux textes restent`, async ({ page, browser }) => {
  const { context, other, text, write, finish } = await together(page, browser, { ...object, text: 'Idées' });
  try {
    await write(page);
    await write(other);
    await page.keyboard.type(' anciennes');
    await other.keyboard.type(' nouvelles');
    await finish(other);
    await expect.poll(text).toBe('Idées nouvelles');
    await finish(page);
    await expect.poll(text).toBe('Idées nouvelles anciennes');
    await expect(page.getByText('Une autre personne écrivait aussi ici : vos deux textes sont réunis.')).toBeVisible();
    await expect(returned(page)).toHaveCount(0);
    // Annuler ne retire que ses propres mots.
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(text).toBe('Idées nouvelles');
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(text).toBe('Idées nouvelles anciennes');
  } finally { await context.close(); }
});

test('deux personnes changent le même mot : le premier texte reste, le second revient à son auteur', async ({ page, browser }) => {
  const { context, other, text, write, finish } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: 'Titre' });
  try {
    for (const [view, words] of [[page, 'Chapitre'], [other, 'Partie']]) {
      await write(view);
      await view.keyboard.press('ControlOrMeta+a');
      await view.keyboard.type(words);
    }
    await finish(other);
    await expect.poll(text).toBe('Partie');
    await finish(page);
    await expect(returned(page).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Chapitre');
    expect(await text()).toBe('Partie');
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
  } finally { await context.close(); }
});

for (const reopened of [false, true]) test(`un texte fini hors ligne se réunit ${reopened ? 'après un rechargement de la page' : 'au retour du réseau'}`, async ({ page, browser }) => {
  const link = await network(page);
  const { context, other, text, write, finish } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: '' });
  try {
    await link.cut();
    for (const words of ['Hors ligne', ' et encore']) {
      await write(page);
      await page.keyboard.type(words);
      await finish(page);
    }
    await write(other);
    await other.keyboard.type('En ligne');
    await finish(other);
    await expect.poll(text).toBe('En ligne');
    if (reopened) {
      page.on('dialog', dialog => dialog.accept());
      await page.reload();
      await expect(page.getByTestId('board-canvas')).toBeVisible();
    }
    // Le réseau ne revient qu’ensuite : l’ancienne page n’a rien pu envoyer.
    link.restore();
    await expect.poll(text, { timeout: 20_000 }).toBe('En ligne\nHors ligne et encore');
    await expect(returned(page)).toHaveCount(0);
  } finally { await context.close(); }
});

test('annuler un texte qu’une autre personne a complété depuis ne lui retire rien', async ({ page, browser }) => {
  const { context, other, seen, text, write, finish } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: 'Départ' });
  try {
    await write(page);
    await page.keyboard.type(' Anne');
    await finish(page);
    await expect.poll(text).toBe('Départ Anne');
    await seen('part Anne');
    await write(other);
    await expect(field(other)).toHaveValue('Départ Anne');
    await other.keyboard.type(' Bruno');
    await finish(other);
    await expect.poll(text).toBe('Départ Anne Bruno');
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(page.getByText('Une autre personne a changé ce texte entre-temps : le sien est gardé.')).toBeVisible();
    expect(await text()).toBe('Départ Anne Bruno');
  } finally { await context.close(); }
});

test('droit d’écriture retiré pendant la saisie : le texte revient à son auteur', async ({ page, browser }) => {
  const { bruno, context, id, other, text, write } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: 'Avant' });
  try {
    await write(other);
    await other.keyboard.type(' et mes mots');
    await grantByApi(page, id, bruno, 'viewer');
    await expect(returned(other).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Avant et mes mots');
    expect(await text()).toBe('Avant');
  } finally { await context.close(); }
});

for (const [right, change] of [
  ['retiré', async (page, id, bruno) => grantByApi(page, id, bruno, 'viewer')],
  ['retiré puis rendu', async (page, id, bruno) => { for (const role of ['viewer', 'editor']) await grantByApi(page, id, bruno, role); }],
]) test(`texte fini hors ligne, droit ${right} avant le retour du réseau : le texte revient à son auteur`, async ({ page, browser }) => {
  let link;
  const { bruno, context, id, other, text, write, finish } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: 'Avant' },
    async view => { link = await network(view); });
  try {
    await link.cut();
    await write(other);
    await other.keyboard.type(' et mes mots');
    await finish(other);
    await change(page, id, bruno);
    link.restore();
    await expect(returned(other).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Avant et mes mots', { timeout: 20_000 });
    expect(await text()).toBe('Avant');
  } finally { await context.close(); }
});

for (const [right, roles] of [['retiré', ['viewer']], ['retiré puis rendu', ['viewer', 'editor']]]) test(`texte fini hors ligne, page fermée, droit ${right} avant la réouverture : le texte revient à son auteur, à lui seul`, async ({ page, browser }) => {
  let link;
  const { bruno, context, id, other, text, write, finish } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: 'Avant' },
    async view => { link = await network(view); });
  try {
    await link.cut();
    await write(other);
    await other.keyboard.type(' et mes mots');
    await finish(other);
    await expect.poll(() => stored(other)).toBe(1);
    other.on('dialog', dialog => dialog.accept());
    await other.close();
    for (const role of roles) await grantByApi(page, id, bruno, role);

    // Une autre personne ouvre le même tableau sur cet appareil : rien ne lui est montré, rien ne se perd.
    const session = await context.cookies();
    await context.clearCookies();
    const guest = await context.newPage();
    const chloe = await registerByApi(guest, 'Chloé Saisie');
    await grantByApi(page, id, chloe, 'viewer');
    await openAtStartView(guest, id, undefined, page);
    await guest.waitForTimeout(500);
    await expect(returned(guest)).toHaveCount(0);
    expect(await stored(guest)).toBe(1);
    await guest.close();
    await context.clearCookies();
    await context.addCookies(session);

    for (const visit of [1, 2]) {
      const reopened = await context.newPage();
      await openAtStartView(reopened, id, undefined, page);
      // Tant que la fenêtre n’est pas fermée, une nouvelle ouverture rend encore le texte.
      await expect(returned(reopened).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Avant et mes mots');
      if (visit === 2) {
        await returned(reopened).getByRole('button', { name: 'Fermer', exact: true }).last().click();
        await expect.poll(() => stored(reopened)).toBe(0);
        await openAtStartView(reopened, id, undefined, page);
        await expect(returned(reopened)).toHaveCount(0);
      }
      await reopened.close();
    }
    expect(await text()).toBe('Avant');
  } finally { await context.close(); }
});

test('cellule envoyée sans réponse, page fermée, droit retiré avant la réouverture : son texte revient à son auteur', async ({ page, browser }) => {
  const { bruno, context, id, other } = await together(page, browser,
    { type: 'table', text: `canevif/table\n${JSON.stringify([['Un', 'Deux'], ['Trois', 'Quatre']])}`, w: 400, x: -200 }, view => network(view, { hold: ({ type }) => ['op', 'batch', 'ops'].includes(type) }));
  try {
    const box = await other.getByTestId('board-canvas').boundingBox();
    await other.mouse.dblclick(box.x + box.width / 2 - 100, box.y + box.height / 2 - 50);
    await expect(other.getByTestId('table-cell-editor')).toBeFocused();
    await other.keyboard.press('End');
    await other.keyboard.type(' et mes mots');
    await other.keyboard.press('Tab');
    await expect.poll(() => stored(other)).toBe(1);
    other.on('dialog', dialog => dialog.accept());
    await other.close();
    await grantByApi(page, id, bruno, 'viewer');
    const reopened = await context.newPage();
    await openAtStartView(reopened, id, undefined, page);
    await expect(returned(reopened).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Un et mes mots');
  } finally { await context.close(); }
});

const table = { type: 'table', text: `canevif/table\n${JSON.stringify([['Un', 'Deux'], ['Trois', 'Quatre']])}`, w: 400, x: -200 };
async function writeCell(view, words) {
  const box = await view.getByTestId('board-canvas').boundingBox();
  await view.mouse.dblclick(box.x + box.width / 2 - 100, box.y + box.height / 2 - 50);
  await expect(view.getByTestId('table-cell-editor')).toBeFocused();
  await view.keyboard.press('End');
  await view.keyboard.type(words);
}

for (const roles of [['viewer'], ['viewer', 'editor']]) test(`cellule finie hors ligne, droit ${roles.length > 1 ? 'retiré puis rendu' : 'retiré'} avant le retour du réseau : son texte revient à son auteur`, async ({ page, browser }) => {
  let link;
  const { bruno, context, id, other } = await together(page, browser, table, async view => { link = await network(view); });
  try {
    await link.cut();
    await writeCell(other, ' et mes mots');
    await other.keyboard.press('Tab');
    await expect(other.getByTestId('table-cell-editor')).not.toHaveValue(/mes mots/u);
    for (const role of roles) await grantByApi(page, id, bruno, role);
    link.restore();
    await expect(returned(other).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Un et mes mots', { timeout: 20_000 });
  } finally { await context.close(); }
});

test('accès au tableau supprimé pendant la saisie d’une cellule : son texte revient à son auteur', async ({ page, browser }) => {
  const { context, id, other } = await together(page, browser, table);
  try {
    await writeCell(other, ' et mes mots');
    const { user } = await (await other.request.get('/api/auth/me')).json();
    expect((await other.request.delete(`/api/boards/${id}/membership`, { headers: { 'X-Canevif-Account': user.id } })).ok()).toBe(true);
    await expect(other.getByText('Vous n’avez plus accès à ce tableau.')).toBeVisible();
    await expect(returned(other).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Un et mes mots');
  } finally { await context.close(); }
});

test('accès supprimé avant que la page ait pu relire un texte fini hors ligne : il revient à son auteur', async ({ page, browser }) => {
  let link;
  const { context, id, other, write, finish } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: 'Avant' },
    async view => { link = await network(view); }, { serviceWorkers: 'block' });
  try {
    await link.cut();
    await write(other);
    await other.keyboard.type(' et mes mots');
    await finish(other);
    await expect.poll(() => stored(other)).toBe(1);
    other.on('dialog', dialog => dialog.accept());
    await other.close();
    const reopened = await context.newPage();
    let blocked = true;
    let refusals = 0;
    await reopened.route('**/api/auth/draft-key', route => {
      if (!blocked) return route.continue();
      refusals++;
      return route.fulfill({ status: 503, json: { error: 'Indisponible.' } });
    });
    await reopened.goto(`/?board=${id}`);
    await expect.poll(() => refusals, { timeout: 15_000 }).toBeGreaterThan(3);
    blocked = false;
    const { user } = await (await reopened.request.get('/api/auth/me')).json();
    expect((await reopened.request.delete(`/api/boards/${id}/membership`, { headers: { 'X-Canevif-Account': user.id } })).ok()).toBe(true);
    await expect(reopened.getByText('Vous n’avez plus accès à ce tableau.')).toBeVisible();
    await expect(returned(reopened).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Avant et mes mots');
  } finally { await context.close(); }
});

for (const [name, object] of [['un titre de carte', { type: 'card', text: 'Avant' }], ['le libellé d’un trait', { type: 'arrow', text: 'Avant', x: -150, y: 0, w: 300, h: 0 }]]) {
  test(`${name} fini hors ligne, page rechargée, changé par l’autre : il revient à son auteur`, async ({ page, browser }) => {
    const link = await network(page);
    const { context, other, text, write, finish } = await together(page, browser, object);
    try {
      await link.cut();
      await write(page);
      await page.keyboard.type(' hors ligne');
      await finish(page);
      await write(other);
      await other.keyboard.type(' en ligne');
      await finish(other);
      await expect.poll(text).toBe('Avant en ligne');
      page.on('dialog', dialog => dialog.accept());
      await page.reload();
      await expect(page.getByTestId('board-canvas')).toBeVisible();
      link.restore();
      await expect(returned(page).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Avant hors ligne', { timeout: 20_000 });
      expect(await text()).toBe('Avant en ligne');
    } finally { await context.close(); }
  });
}

for (const [how, leave] of [['un clic à côté', async (view, x, y) => view.mouse.click(x, y)], ['Tab', async view => view.keyboard.press('Tab')]]) test(`texte en gras quitté par ${how}, en cours d’envoi quand le droit est retiré : il revient à son auteur`, async ({ page, browser }) => {
  let sent = 0;
  const { bruno, context, id, other, text, write } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: 'Avant' },
    view => network(view, { hold: ({ type }) => type === 'op-rich-text' && ++sent > 0 }));
  try {
    await write(other);
    await other.keyboard.press('ControlOrMeta+a');
    await other.keyboard.press('ControlOrMeta+b');
    await other.keyboard.press('ControlOrMeta+End');
    await other.keyboard.type(' en gras');
    const box = await other.getByTestId('board-canvas').boundingBox();
    await leave(other, box.x + box.width / 2 + 420, box.y + box.height / 2 + 300);
    await expect.poll(() => sent).toBe(1);
    await grantByApi(page, id, bruno, 'viewer');
    await expect(returned(other).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Avant en gras');
    expect(await text()).toBe('Avant');
  } finally { await context.close(); }
});

test('une première saisie à renvoyer ne fait pas perdre la suivante', async ({ page, browser }) => {
  let refused = 0;
  await network(page, { refuse: ({ type, op }) => type === 'op' && op.patch?.text === 'Début un' && ++refused === 1 });
  const { context, text, write, finish } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: 'Début' });
  try {
    for (const words of [' un', ' deux']) {
      await write(page);
      await page.keyboard.type(words);
      await finish(page);
    }
    await expect.poll(text).toBe('Début un deux');
    expect(refused).toBeGreaterThan(0);
    await expect(returned(page)).toHaveCount(0);
  } finally { await context.close(); }
});

test('annuler le texte d’une forme complétée par une autre personne lui laisse ses mots', async ({ page, browser }) => {
  const { context, other, seen, text, write, finish } = await together(page, browser, { type: 'rect', color: '#20243a', text: 'Forme' });
  try {
    await write(page);
    await page.keyboard.type(' Anne');
    await finish(page);
    await seen('Forme Anne');
    await write(other);
    await other.keyboard.type(' Bruno');
    await finish(other);
    await expect.poll(text).toBe('Forme Anne Bruno');
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(page.getByText('Une autre personne a changé ce texte entre-temps : le sien est gardé.')).toBeVisible();
    expect(await text()).toBe('Forme Anne Bruno');
  } finally { await context.close(); }
});

for (const open of [true, false]) test(`accès au tableau supprimé ${open ? 'pendant la saisie' : 'pendant l’envoi d’un texte'} : le texte revient à son auteur`, async ({ page, browser }) => {
  let sent = 0;
  const { context, id, other, text, write, finish } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: 'Avant' },
    view => network(view, { hold: ({ type, op }) => type === 'op' && op.patch?.text !== undefined && ++sent > 0 }));
  try {
    await write(other);
    await other.keyboard.type(' et mes mots');
    if (!open) {
      await finish(other);
      await expect.poll(() => sent).toBe(1);
    }
    const { user } = await (await other.request.get('/api/auth/me')).json();
    expect((await other.request.delete(`/api/boards/${id}/membership`, { headers: { 'X-Canevif-Account': user.id } })).ok()).toBe(true);
    await expect(other.getByText('Vous n’avez plus accès à ce tableau.')).toBeVisible();
    await expect(returned(other).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Avant et mes mots');
    expect(await text()).toBe('Avant');
  } finally { await context.close(); }
});
