import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';

const viewport = { width: 1300, height: 840 };
const field = page => page.locator('.monapp-canvas__editor');
const returned = page => page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });

/** Coupe le direct de cette page, puis le rend. À poser avant d’ouvrir le tableau. */
async function network(page) {
  let down = false;
  let live;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    if (down) { socket.close(); return; }
    live = socket;
    socket.connectToServer();
  });
  return { async cut() {
    down = true;
    live.close();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
  }, restore: () => { down = false; } };
}

/** Anne et Bruno, éditeurs du même tableau, chacun dans son navigateur, devant un seul objet au centre. */
async function together(page, browser, object) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const other = await context.newPage();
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
