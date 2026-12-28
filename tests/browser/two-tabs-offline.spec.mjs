// Le même compte ouvre deux fois un tableau, hors connexion : rien de ce qui s’y écrit ne se perd ni ne se double.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, writeAs } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const field = page => page.locator('.canevif-canvas__editor');

/** Deux pages du même navigateur devant les mêmes notes. Le réseau du direct se coupe et revient page par page. */
async function twoTabs(page, objects, owner = page) {
  const lines = new Map();
  async function line(view) {
    const state = { down: false, live: undefined };
    lines.set(view, state);
    await view.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      if (state.down) { socket.close(); return; }
      state.live = socket;
      socket.connectToServer();
    });
    return view;
  }
  await line(page);
  const email = await registerByApi(page, 'Anne Onglets');
  if (owner !== page) await registerByApi(owner, 'Olga Propriétaire');
  const { board: { id } } = await (await owner.request.post('/api/boards/import', { data: { name: 'Deux onglets', objects } })).json();
  if (owner !== page) await grantByApi(owner, id, email, 'editor');
  await openAtStartView(page, id, undefined, owner);
  const other = await line(await page.context().newPage());
  await openAtStartView(other, id, undefined, owner);
  const at = async (view, x, y) => {
    const box = await view.getByTestId('board-canvas').boundingBox();
    return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  };
  return { other, id, email,
    texts: async () => (await (await page.context().request.get(`/api/boards/${id}`)).json()).objects.map(({ text }) => text).sort(),
    async cut(view) {
      lines.get(view).down = true;
      await lines.get(view).live.close();
      await expect(view.locator('#connection-status')).not.toContainText('En direct');
    },
    restore(view) { lines.get(view).down = false; },
    /** Ajoute ces mots à la fin de la note placée là, puis referme le champ. */
    async add(view, words, x = 0, y = 0, key = 'ControlOrMeta+End') {
      await view.bringToFront();
      await view.mouse.dblclick(...await at(view, x, y));
      await expect(field(view)).toBeFocused();
      await view.keyboard.press(key);
      await view.keyboard.type(words);
      await view.mouse.click(...await at(view, 0, 330));
      await expect(field(view)).toHaveCount(0);
      await view.waitForTimeout(300);
    } };
}
const note = (x, text) => ({ id: randomUUID(), type: 'sticky', x: x - 90, y: -90, w: 180, h: 180, text, color: '#fff1a5' });

test('la même note écrite hors connexion dans deux onglets garde les deux textes, sans doublon', async ({ page, context }) => {
  const f = await twoTabs(page, [note(0, 'Base')]);
  const { other } = f;
  await f.cut(page);
  await f.cut(other);
  await f.add(page, ' A1');
  await f.add(other, ' B1');
  await f.add(page, ' A2');
  const later = await context.newPage();
  await page.close();
  await other.close();
  await later.goto(`/?board=${f.id}`);
  // La file de chaque onglet part à son tour : la seconde se réunit avec la première après le refus du serveur.
  await expect.poll(async () => (await f.texts())[0], { timeout: 15_000 }).toMatch(/^(?=.*A1)(?=.*A2)(?=.*B1)/u);
  await later.waitForTimeout(800);
  const [text] = await f.texts();
  expect(['A1', 'A2', 'B1'].map(word => text.split(word).length - 1), text).toEqual([1, 1, 1]);
});

for (const online of [false, true]) test(`le texte d’un onglet fermé hors connexion part de l’onglet resté ouvert${online ? ', toujours connecté' : ''}`, async ({ page }) => {
  const f = await twoTabs(page, [note(-200, 'Gauche'), note(200, 'Droite')]);
  if (!online) await f.cut(page);
  await f.cut(f.other);
  await f.add(page, ' ici', -200);
  await f.add(f.other, ' ailleurs', 200);
  await f.other.close();
  await page.waitForTimeout(500);
  f.restore(page);
  await expect.poll(f.texts, { timeout: 20_000 }).toEqual(['Droite ailleurs', 'Gauche ici']);
});

const times = (text, word) => text.split(word).length - 1;
/** Ferme les deux onglets, puis rouvre le tableau en ligne. */
async function reopen(f, page) {
  const later = await page.context().newPage();
  await page.close();
  await f.other.close();
  await later.goto(`/?board=${f.id}`);
  await expect(later.locator('#connection-status')).toContainText('En direct');
  return later;
}

for (const [name, order, someoneElse] of [
  ['deux écritures de suite dans le second onglet', ['A1', 'B1', 'B2', 'A2']],
  ['les deux onglets refusés, après le changement de quelqu’un d’autre', ['A1', 'B1', 'A2', 'B2'], ' C'],
  ['les deux suites entières l’une après l’autre, refusées aussi', ['A1', 'A2', 'B1'], ' C'],
]) test(`deux onglets hors connexion, ${name} : tous les mots restent, une seule fois`, async ({ page }) => {
  const base = note(0, 'Base');
  const f = await twoTabs(page, [base]);
  await f.cut(page);
  await f.cut(f.other);
  for (const word of order) await f.add(word[0] === 'A' ? page : f.other, ` ${word}`);
  if (someoneElse) {
    const third = await page.context().newPage();
    await third.goto('/');
    await writeAs(third, f.id, { kind: 'update', objectId: base.id, patch: { text: `Base${someoneElse}` }, expectedText: 'Base' });
    await third.close();
  }
  const later = await reopen(f, page);
  const words = [...order, ...someoneElse ? [someoneElse.trim()] : []];
  await expect.poll(async () => { const [text] = await f.texts(); return words.map(word => times(text, word)); }, { timeout: 20_000 }).toEqual(words.map(() => 1));
  await expect(later.getByRole('dialog', { name: /^Textes? non ajoutés?$/u })).toHaveCount(0);
});

for (const [name, theirs] of [['le même mot tapé d’abord', ' ok'], ['la même phrase tapée en une fois', ' ok suite']]) test(`${name} dans l’autre onglet ne se double pas`, async ({ page }) => {
  const f = await twoTabs(page, [note(0, 'Base')]);
  await f.cut(page);
  await f.cut(f.other);
  await f.add(f.other, theirs);
  await f.add(page, ' ok');
  await f.add(page, ' suite');
  const later = await reopen(f, page);
  await expect.poll(async () => (await f.texts())[0], { timeout: 15_000 }).toContain('suite');
  await later.waitForTimeout(1500);
  expect((await f.texts())[0]).toBe('Base ok suite');
});

for (const closed of [true, false]) test(`droit d’écrire retiré ${closed ? 'pages fermées' : 'page ouverte'} : les deux textes écrits hors connexion reviennent`, async ({ page, browser }) => {
  const context = await browser.newContext();
  try {
    const owner = await context.newPage();
    const f = await twoTabs(page, [note(0, 'Base')], owner);
    await f.cut(page);
    await f.cut(f.other);
    await f.add(page, ' A1');
    await f.add(f.other, ' B1');
    let later = page;
    if (!closed) {
      // L’onglet resté ouvert, encore hors connexion, reprend la file de l’autre.
      await f.other.close();
      await page.waitForTimeout(800);
    }
    await grantByApi(owner, f.id, f.email, 'viewer');
    if (closed) later = await reopen({ ...f }, page);
    else f.restore(page);
    const dialog = later.getByRole('dialog', { name: /^Textes? non ajoutés?$/u });
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    const back = await dialog.locator('textarea').evaluateAll(fields => fields.map(({ value }) => value).join('\n'));
    expect(['A1', 'B1'].map(word => times(back, word)), back).toEqual([1, 1]);
  } finally { await context.close(); }
});

test('droit d’écrire retiré page ouverte : les cellules écrites dans les deux onglets reviennent', async ({ page, browser }) => {
  const context = await browser.newContext();
  try {
    const owner = await context.newPage();
    const text = `canevif/table\n${JSON.stringify([['Nom', 'État'], ['Accueil', ''], ['Paiement', '']])}`;
    const f = await twoTabs(page, [{ id: randomUUID(), type: 'table', x: -240, y: -90, w: 480, h: 180, text }], owner);
    await f.cut(page);
    await f.cut(f.other);
    for (const [view, row, words] of [[page, 1, 'En cours'], [f.other, 2, 'Bloqué']]) {
      await view.bringToFront();
      const box = await view.getByTestId('board-canvas').boundingBox();
      await view.mouse.dblclick(box.x + box.width / 2 + 60, box.y + box.height / 2 - 90 + 60 * row + 30);
      await view.keyboard.type(words);
      await view.keyboard.press('Tab');
      await view.waitForTimeout(400);
    }
    await f.other.close();
    await page.waitForTimeout(800);
    await grantByApi(owner, f.id, f.email, 'viewer');
    f.restore(page);
    const dialog = page.getByRole('dialog', { name: /^Textes? non ajoutés?$/u });
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    const back = await dialog.locator('textarea').evaluateAll(fields => fields.map(({ value }) => value).join('\n'));
    expect(['En cours', 'Bloqué'].map(word => times(back, word)), back).toEqual([1, 1]);
  } finally { await context.close(); }
});

test('dernière réponse reçue pendant que la page s’en va : le texte refusé revient à la page suivante', async ({ page, context }) => {
  const f = await twoTabs(page, [note(0, 'Bonjour à tous')]);
  await f.cut(page);
  await f.cut(f.other);
  await f.add(page, 'Salut à tous', 0, 0, 'ControlOrMeta+a');
  await f.add(f.other, 'Bonsoir à tous', 0, 0, 'ControlOrMeta+a');
  await f.add(page, ' ce matin');
  const later = await context.newPage();
  let refused = false, release;
  await later.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    server.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (message.type === 'error' && message.code === 'text_changed') refused = true;
      // La réponse à la dernière écriture attend : la réunion ne peut pas encore se faire.
      if (message.type === 'op' && message.op?.patch?.text === 'Salut à tous ce matin') release = () => socket.send(wire);
      else socket.send(wire);
    });
  });
  await page.close();
  await f.other.close();
  await later.goto(`/?board=${f.id}`);
  await expect.poll(() => refused && Boolean(release)).toBe(true);
  later.on('dialog', dialog => void dialog.accept());
  // Un téléchargement annonce le même départ qu’une fermeture, et laisse voir ce que la page fait ensuite.
  await later.route('**/fichier', route => route.fulfill({ contentType: 'application/octet-stream', headers: { 'Content-Disposition': 'attachment; filename="essai.bin"' }, body: 'essai' }));
  await later.evaluate(() => { window.addEventListener('beforeunload', () => { window.departs = true; }); setTimeout(() => { location.href = '/fichier'; }); });
  await expect.poll(() => later.evaluate(() => window.departs)).toBe(true);
  release();
  await later.waitForTimeout(700);
  await later.close();
  const next = await context.newPage();
  await next.goto(`/?board=${f.id}`);
  await expect(next.getByRole('dialog', { name: /^Textes? non ajoutés?$/u }).getByRole('textbox')).toHaveValue('Bonsoir à tous', { timeout: 20_000 });
  expect(await f.texts()).toEqual(['Salut à tous ce matin']);
});
