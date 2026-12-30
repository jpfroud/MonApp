// Deux personnes écrivent en même temps dans un texte mis en forme : les deux textes se réunissent, styles compris.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { portableTableFields } from '../../server/table-field-data.mjs';
import { chooseCellCommand, grantByApi, openAtStartView, openFacilitation, registerByApi, undoReady } from './support.mjs';
import { bold, field, given, returned, viewport } from './writing-support.mjs';

test.use({ viewport, serviceWorkers: 'block' });
const joined = page => page.getByText('Une autre personne écrivait aussi ici : vos deux textes sont réunis.', { exact: true });

/** Anne et Bruno, le même post-it « Idées du jour », « Idées » en gras. */
async function together({ page, browser, baseURL, prepare }, { format = bold('Idées du jour', 0, 5), type = 'sticky', ...given } = {}) {
  const { text } = { text: 'Idées du jour', ...given };
  await prepare?.(page);
  await registerByApi(page, 'Anne Écrit');
  const context = await browser.newContext({ baseURL, viewport });
  const bruno = await context.newPage();
  const email = await registerByApi(bruno, 'Bruno Écrit');
  const note = { id: randomUUID(), type, x: -150, y: -150, w: 300, h: 300, color: '#fff1aa', text, fontSize: 24 };
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const response = await page.request.post('/api/boards/import', { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Cell-Formats': '1', 'X-Canevif-Native-Archive-Shape-Labels': '1' }, data: { format: 'canevif-board', version: 3, name: 'À deux',
    scene: { objects: [note], textFormats: format ? [{ objectId: note.id, format }] : [],
      ...portableTableFields([]), tableTextFormats: [], gridAreas: [] } } });
  expect(response.status(), await response.text()).toBe(201);
  const { board: { id } } = await response.json();
  await grantByApi(page, id, email, 'editor');
  await openAtStartView(page, id);
  await openAtStartView(bruno, id, undefined, page);
  const open = async (who, key) => {
    const box = await who.getByTestId('board-canvas').boundingBox();
    await who.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(field(who)).toBeFocused();
    await who.keyboard.press(key);
  };
  const finish = async who => { await who.mouse.click(120, 420); await expect(field(who)).toHaveCount(0); };
  const saved = async () => {
    const archive = await (await page.request.get(`/api/boards/${id}/native-archive`, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Version': '3',
      'X-Canevif-Native-Archive-Shape-Labels': '1', 'X-Canevif-Native-Archive-Cell-Formats': '1', 'X-Canevif-Native-Archive-Links': '1' } })).json();
    const { objects, textFormats } = archive.scene ?? archive;
    return { text: objects[0]?.text, runs: textFormats?.[0]?.format.label.runs ?? [] };
  };
  const objects = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  return { id, bruno, open, finish, saved, objects, context };
}

for (const type of ['sticky', 'text', 'rect']) test(`deux ajouts dans un même ${type} mis en forme se réunissent, gras compris`, async ({ page, browser, baseURL }) => {
  const f = await together({ page, browser, baseURL }, { type });
  try {
    await f.open(page, 'ControlOrMeta+End');
    await f.open(f.bruno, 'ControlOrMeta+Home');
    await f.bruno.keyboard.type('Nos ');
    await page.keyboard.type(' de juin');
    await f.finish(f.bruno);
    await expect.poll(async () => (await f.saved()).text).toBe('Nos Idées du jour');
    await f.finish(page);
    await expect.poll(async () => (await f.saved()).text).toBe('Nos Idées du jour de juin');
    expect((await f.saved()).runs.map(({ start, end, bold }) => [start, end, bold])).toEqual([[4, 9, true]]);
    await expect(joined(page)).toBeVisible();
    await expect(returned(page)).toHaveCount(0);
    // « Annuler » ne retire que l’ajout d’Anne.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await f.saved()).text).toBe('Nos Idées du jour');
  } finally { await f.context.close(); }
});

test('un texte simple ouvert, que l’autre récrit et met en gras, se réunit aussi', async ({ page, browser, baseURL }) => {
  const f = await together({ page, browser, baseURL }, { format: null });
  try {
    await f.open(page, 'ControlOrMeta+End');
    await page.keyboard.type(' de juin');
    await f.open(f.bruno, 'ControlOrMeta+Home');
    await f.bruno.keyboard.press('ControlOrMeta+b');
    await f.bruno.keyboard.type('Nos ');
    await f.finish(f.bruno);
    await expect.poll(async () => (await f.saved()).text).toBe('Nos Idées du jour');
    await f.finish(page);
    await expect.poll(async () => (await f.saved()).text).toBe('Nos Idées du jour de juin');
    expect((await f.saved()).runs[0]).toMatchObject({ start: 0, bold: true });
    await expect(returned(page)).toHaveCount(0);
  } finally { await f.context.close(); }
});

test('un texte simple fini à l’instant où arrive le gras de l’autre se réunit, sans revenir en fenêtre', async ({ page, browser, baseURL }) => {
  let waiting, forward;
  const f = await together({ page, browser, baseURL, prepare: view => view.routeWebSocket(/\/live/u, socket => {
    const server = socket.connectToServer();
    socket.onMessage(message => server.send(message));
    forward = message => socket.send(message);
    server.onMessage(message => { if (waiting) waiting.push(message); else socket.send(message); });
  }) }, { format: null });
  try {
    await f.open(page, 'ControlOrMeta+End');
    await page.keyboard.type(' de juin');
    waiting = [];
    await f.open(f.bruno, 'ControlOrMeta+Home');
    await f.bruno.keyboard.press('ControlOrMeta+b');
    await f.bruno.keyboard.type('Nos ');
    await f.finish(f.bruno);
    await expect.poll(async () => (await f.saved()).text).toBe('Nos Idées du jour');
    // Les messages et le clic arrivent pendant que la page est occupée : elle lit les uns, puis l’autre, avant de redessiner.
    const busy = page.evaluate(() => { const end = performance.now() + 500; while (performance.now() < end); });
    await new Promise(resolve => { setTimeout(resolve, 100); });
    for (const message of waiting) forward(message);
    waiting = undefined;
    await new Promise(resolve => { setTimeout(resolve, 100); });
    await Promise.all([busy, page.mouse.click(120, 420)]);
    await expect.poll(async () => (await f.saved()).text).toBe('Nos Idées du jour de juin');
    expect((await f.saved()).runs[0]).toMatchObject({ start: 0, bold: true });
    await expect(returned(page)).toHaveCount(0);
  } finally { await f.context.close(); }
});

test('deux personnes écrivent les mêmes mots, l’une en gras : le gras reste', async ({ page, browser, baseURL }) => {
  let waiting, forward;
  const f = await together({ page, browser, baseURL, prepare: view => view.routeWebSocket(/\/live/u, socket => {
    const server = socket.connectToServer();
    socket.onMessage(message => server.send(message));
    forward = message => socket.send(message);
    server.onMessage(message => { if (waiting) waiting.push(message); else socket.send(message); });
  }) }, { format: null });
  try {
    await f.open(page, 'ControlOrMeta+End');
    await page.keyboard.type(' de juin');
    waiting = [];
    await f.open(f.bruno, 'ControlOrMeta+End');
    await f.bruno.keyboard.press('ControlOrMeta+b');
    await f.bruno.keyboard.type(' de juin');
    await f.finish(f.bruno);
    await expect.poll(async () => (await f.saved()).text).toBe('Idées du jour de juin');
    // Les messages et le clic arrivent pendant que la page est occupée : elle lit les uns, puis l’autre, avant de redessiner.
    const busy = page.evaluate(() => { const end = performance.now() + 500; while (performance.now() < end); });
    await new Promise(resolve => { setTimeout(resolve, 100); });
    for (const message of waiting) forward(message);
    waiting = undefined;
    await new Promise(resolve => { setTimeout(resolve, 100); });
    await Promise.all([busy, page.mouse.click(120, 420)]);
    await expect(field(page)).toHaveCount(0);
    // Un geste de plus, enregistré après tout ce que ce texte pouvait encore envoyer.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await f.objects())[0].x).toBeGreaterThan(-150);
    expect(await f.saved()).toMatchObject({ text: 'Idées du jour de juin', runs: [{ bold: true }] });
    await expect(returned(page)).toHaveCount(0);
  } finally { await f.context.close(); }
});

test('le même mot récrit par les deux : le brouillon reste, rien n’est écrasé', async ({ page, browser, baseURL }) => {
  const f = await together({ page, browser, baseURL });
  try {
    await f.open(page, 'ControlOrMeta+End');
    await f.open(f.bruno, 'ControlOrMeta+End');
    await f.bruno.keyboard.type('née');
    await page.keyboard.type('nal');
    await f.finish(f.bruno);
    await expect.poll(async () => (await f.saved()).text).toBe('Idées du journée');
    await page.mouse.click(120, 420);
    await expect(page.getByText('Vous pouvez copier votre brouillon avant de le fermer', { exact: false }).first()).toBeVisible();
    expect((await f.saved()).text).toBe('Idées du journée');
    await field(page).press('Escape');
    await expect(field(page)).toHaveCount(0);
  } finally { await f.context.close(); }
});

test('la même cellule d’un tableau, complétée par deux personnes, garde les deux textes', async ({ page, browser, baseURL }) => {
  const rows = [['Qui', 'Quoi'], ['Léa', 'relire'], ['', '']];
  const f = await together({ page, browser, baseURL }, { type: 'table', format: null, text: `canevif/table\n${JSON.stringify(rows)}` });
  const last = async () => JSON.parse((await f.saved()).text.slice('canevif/table\n'.length))[1][1];
  // Le tableau, 300 × 300, est centré : troisième quart en largeur, deuxième rangée sur trois.
  const cell = async who => { const box = await who.getByTestId('board-canvas').boundingBox(); await who.mouse.dblclick(box.x + box.width / 2 + 75, box.y + box.height / 2); };
  try {
    await cell(page);
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' le plan');
    await cell(f.bruno);
    await f.bruno.keyboard.press('ControlOrMeta+Home');
    await f.bruno.keyboard.type('Bien ');
    await f.bruno.keyboard.press('Tab');
    await expect.poll(last).toBe('Bien relire');
    await page.keyboard.press('Tab');
    await expect.poll(last).toBe('Bien relire le plan');
    await expect(joined(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(last).toBe('Bien relire');
  } finally { await f.context.close(); }
});

/** `lose` perd la réponse au premier texte réuni, enregistré pourtant, et coupe la liaison ; `hold` la retient jusqu’à `resume()`. */
async function firstAnswer(page, mode, mine = ({ patch }) => patch.text?.includes('Nos ') && patch.text.includes('juin')) {
  const link = { sent: [], lost: false, away: false, close: () => {}, resume: () => {} };
  await page.routeWebSocket(/\/live/u, socket => {
    if (link.away) { void socket.close({ code: 1001 }); return; }
    const server = socket.connectToServer();
    let awaited, waiting;
    link.close = () => { link.away = true; void socket.close({ code: 1001 }); void server.close(); };
    socket.onMessage(message => {
      const { type, op } = JSON.parse(String(message));
      if (type === 'op-rich-text') {
        link.sent.push(op.id);
        if (!link.lost && mine(op)) awaited = op.id;
      }
      server.send(message);
    });
    server.onMessage(message => {
      if (waiting) { waiting.push(message); return; }
      if (!awaited || !String(message).includes(awaited)) { socket.send(message); return; }
      link.lost = true;
      if (mode === 'lose') { link.close(); return; }
      waiting = [message];
      link.resume = () => { const kept = waiting; waiting = awaited = undefined; for (const one of kept) socket.send(one); };
    });
  });
  return link;
}
/** Anne écrit « de juin » ; Bruno ajoute « Nos » avant que son texte parte. */
async function racing(f, page, link, held) {
  await f.open(page, 'ControlOrMeta+End');
  await page.keyboard.type(' de juin');
  if (held) {
    link.close();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await f.finish(page);
  }
  await f.open(f.bruno, 'ControlOrMeta+Home');
  await f.bruno.keyboard.type('Nos ');
  await f.finish(f.bruno);
  await expect.poll(async () => (await f.saved()).text).toBe('Nos Idées du jour');
  if (held) link.away = false;
  else await page.mouse.click(120, 420);
  await expect.poll(() => link.lost, { timeout: 30_000 }).toBe(true);
}
for (const held of [false, true]) for (const changed of [false, true]) test(`réponse perdue après la réunion${held ? ' d’un texte gardé sans liaison' : ''}${changed ? ', que l’autre change encore' : ''} : aucun mot effacé, aucun doublé`, async ({ page, browser, baseURL }) => {
  let link;
  const f = await together({ page, browser, baseURL, prepare: async view => { link = await firstAnswer(view, 'lose'); } });
  try {
    await racing(f, page, link, held);
    const merged = link.sent.at(-1);
    if (changed) {
      await expect.poll(async () => (await f.saved()).text).toBe('Nos Idées du jour de juin');
      await f.open(f.bruno, 'ControlOrMeta+End');
      for (let letters = 0; letters < 4; letters++) await f.bruno.keyboard.press('Backspace');
      await f.bruno.keyboard.type('juillet');
      await f.finish(f.bruno);
      await expect.poll(async () => (await f.saved()).text).toBe('Nos Idées du jour de juillet');
    }
    link.away = false;
    // Le même envoi repart, sous le même numéro : le serveur dit s’il l’avait déjà.
    await expect.poll(() => link.sent.length, { timeout: 30_000 }).toBeGreaterThan(link.sent.indexOf(merged) + 1);
    expect(link.sent[link.sent.indexOf(merged) + 1]).toBe(merged);
    await expect(field(page)).toHaveCount(0, { timeout: 15_000 });
    // Rien d’autre ne part : un nouveau geste, ordinaire, s’enregistre après lui.
    await expect.poll(async () => (await f.saved()).text).toBe(changed ? 'Nos Idées du jour de juillet' : 'Nos Idées du jour de juin');
    expect(link.sent.lastIndexOf(merged)).toBe(link.sent.length - 1);
    expect((await f.saved()).runs).toMatchObject([{ start: 4, end: 9, bold: true }]);
    await expect(returned(page)).toHaveCount(0);
  } finally { await f.context.close(); }
});

test('un texte gardé, repris pendant que sa réunion s’enregistre, garde aussi les mots de l’autre', async ({ page, browser, baseURL }) => {
  let link;
  const f = await together({ page, browser, baseURL, prepare: async view => { link = await firstAnswer(view, 'hold'); } });
  try {
    await racing(f, page, link, true);
    await f.open(page, 'ControlOrMeta+End');
    await page.keyboard.type(' 2025');
    await f.finish(page);
    link.resume();
    await expect.poll(async () => (await f.saved()).text, { timeout: 15_000 }).toBe('Nos Idées du jour de juin 2025');
    await expect(returned(page)).toHaveCount(0);
  } finally { await f.context.close(); }
});

test('deux ajouts au même endroit : le gras de l’un ne prend pas les mots de l’autre', async ({ page, browser, baseURL }) => {
  const f = await together({ page, browser, baseURL }, { format: null });
  try {
    await f.open(page, 'ControlOrMeta+End');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.type(' de juin');
    await f.open(f.bruno, 'ControlOrMeta+End');
    await f.bruno.keyboard.type(' à Lyon');
    await f.finish(f.bruno);
    await expect.poll(async () => (await f.saved()).text).toBe('Idées du jour à Lyon');
    await f.finish(page);
    await expect.poll(async () => (await f.saved()).text).toBe('Idées du jour à Lyon de juin');
    expect((await f.saved()).runs).toEqual([{ start: 20, end: 28, bold: true }]);
  } finally { await f.context.close(); }
});

test('un mot corrigé pendant qu’un premier envoi tarde ne se double pas, et chaque envoi s’annule', async ({ page, browser, baseURL }) => {
  test.slow();
  let held = [], send;
  const f = await together({ page, browser, baseURL, prepare: view => view.routeWebSocket(/\/live/u, socket => {
    const server = socket.connectToServer();
    send = message => server.send(message);
    socket.onMessage(message => { if (held && JSON.parse(String(message)).type === 'op-rich-text') held.push(message); else server.send(message); });
    server.onMessage(message => socket.send(message));
  }) }, { text: 'Idées', format: bold('Idées', 0, 5) });
  try {
    await f.open(page, 'ControlOrMeta+End');
    await page.keyboard.type(' de jiun');
    await page.mouse.click(120, 420);
    await expect.poll(() => held.length).toBe(1);
    // Huit secondes sans réponse : le champ se rouvre à la frappe.
    await expect(page.getByText('L’enregistrement du texte n’a pas pu être confirmé.', { exact: false }).first()).toBeVisible({ timeout: 15_000 });
    await expect(field(page)).toBeEditable();
    await field(page).focus();
    await page.keyboard.press('ControlOrMeta+End');
    for (let letters = 0; letters < 4; letters++) await page.keyboard.press('Backspace');
    await page.keyboard.type('juin');
    await page.getByRole('button', { name: 'Terminer', exact: true }).click();
    await expect.poll(() => held.length).toBe(2);
    const late = held;
    held = undefined;
    for (const message of late) send(message);
    await expect.poll(async () => (await f.saved()).text, { timeout: 15_000 }).toMatch(/juin/u);
    await expect(field(page)).toHaveCount(0);
    expect((await f.saved()).text).toBe('Idées de juin');
    await undoReady(page);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await f.saved()).text).toBe('Idées de jiun');
    await undoReady(page);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await f.saved()).text).toBe('Idées');
  } finally { await f.context.close(); }
});

test('réponse perdue après un texte écrit sans liaison : le gras posé par l’autre entre-temps reste', async ({ page, browser, baseURL }) => {
  let link;
  const f = await together({ page, browser, baseURL, prepare: async view => { link = await firstAnswer(view, 'lose', ({ patch }) => patch.text?.includes('juin')); } }, { format: null });
  try {
    await f.open(page, 'ControlOrMeta+End');
    await page.keyboard.type(' de juin');
    link.close();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await f.finish(page);
    await f.open(f.bruno, 'ControlOrMeta+a');
    await f.bruno.keyboard.press('ControlOrMeta+b');
    await f.finish(f.bruno);
    await expect.poll(async () => (await f.saved()).runs.length).toBe(1);
    link.away = false;
    await expect.poll(() => link.lost, { timeout: 30_000 }).toBe(true);
    link.away = false;
    const { length } = link.sent;
    await expect.poll(() => link.sent.length, { timeout: 30_000 }).toBeGreaterThan(length);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    // Un geste de plus, enregistré après tout ce que ce texte pouvait encore envoyer.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await f.objects())[0].x).toBeGreaterThan(-150);
    expect(new Set(link.sent).size).toBe(1);
    expect(await f.saved()).toMatchObject({ text: 'Idées du jour de juin', runs: [{ start: 0, bold: true }] });
  } finally { await f.context.close(); }
});

test('forme neuve écrite puis vidée sans liaison, après une réponse perdue : elle reste vide', async ({ page, browser, baseURL }) => {
  let link;
  const f = await together({ page, browser, baseURL, prepare: async view => { link = await firstAnswer(view, 'lose', ({ patch }) => patch.text === 'Plan'); } }, { type: 'rect', text: undefined, format: null });
  try {
    await f.open(page, 'ControlOrMeta+b');
    await page.keyboard.type('Plan');
    await page.mouse.click(120, 420);
    await expect.poll(() => link.lost).toBe(true);
    await expect.poll(async () => (await f.saved()).text).toBe('Plan');
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await f.finish(page);
    await f.open(page, 'ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await f.finish(page);
    link.away = false;
    await expect.poll(async () => (await f.saved()).text ?? '', { timeout: 30_000 }).toBe('');
  } finally { await f.context.close(); }
});

test('cellule dont la ligne est supprimée pendant la frappe : le texte revient, sans aller dans la ligne d’une autre personne', async ({ page, browser, baseURL }) => {
  const rows = [['Qui', 'Quoi'], ['Léa', 'relire'], ['Paul', 'relire'], ['Zoé', 'appeler']];
  const f = await together({ page, browser, baseURL }, { type: 'table', format: null, text: `canevif/table\n${JSON.stringify(rows)}` });
  const last = async () => JSON.parse((await f.saved()).text.slice('canevif/table\n'.length));
  // Quatre rangées de 75 dans un tableau de 300, centré.
  const cell = async (who, row) => { const box = await who.getByTestId('board-canvas').boundingBox(); await who.mouse.dblclick(box.x + box.width / 2 + 75, box.y + box.height / 2 - 112 + row * 75); };
  try {
    await cell(page, 2);
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' le plan');
    await cell(f.bruno, 1);
    await f.bruno.keyboard.press('ControlOrMeta+Home');
    await f.bruno.keyboard.type('Bien ');
    await f.bruno.keyboard.press('Tab');
    await expect.poll(async () => (await last())[1][1]).toBe('Bien relire');
    await f.bruno.keyboard.press('Escape');
    await f.bruno.keyboard.press('Escape');
    const box = await f.bruno.getByTestId('board-canvas').boundingBox();
    await f.bruno.mouse.click(box.x + box.width / 2 - 75, box.y + box.height / 2 + 38);
    await f.bruno.mouse.click(box.x + box.width / 2 - 75, box.y + box.height / 2 + 38, { button: 'right' });
    await chooseCellCommand(f.bruno, 'Supprimer la ligne');
    await expect.poll(async () => (await last()).length).toBe(3);
    await page.keyboard.press('Tab');
    await expect(page.getByText('Cette cellule vient d’être modifiée par quelqu’un d’autre.', { exact: false }).first()).toBeVisible();
    expect(await last()).toEqual([rows[0], ['Léa', 'Bien relire'], rows[3]]);
    await expect(joined(page)).toHaveCount(0);
  } finally { await f.context.close(); }
});

test('en sous-groupe à navigation limitée, un texte mis en forme qui ne peut pas partir revient aussitôt à son auteur', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport });
  try {
    const bruno = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Écrit'), registerByApi(bruno, 'Bruno Écrit')]);
    const frame = { id: randomUUID(), type: 'frame', x: -600, y: -400, w: 1200, h: 800, text: 'Matin' };
    const note = { id: randomUUID(), type: 'sticky', x: -100, y: -100, w: 200, h: 200, color: '#fff1aa', text: 'Idées du jour', frameParentId: frame.id };
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const imported = await page.request.post('/api/boards/import', { headers: { 'X-Canevif-Account': user.id }, data: { format: 'canevif-board', version: 2, name: 'En groupe', scene: { objects: [frame, { ...frame, id: randomUUID(), x: 4000, text: 'Soir' }, note], textFormats: [{ objectId: note.id, format: bold(note.text, 0, 5) }] } } });
    expect(imported.status(), await imported.text()).toBe(201);
    const { board: { id } } = await imported.json();
    await grantByApi(page, id, email, 'editor');
    await openAtStartView(page, id);
    await openAtStartView(bruno, id, undefined, page);
    await openFacilitation(page, 'Groupes d’atelier');
    const groups = page.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
    for (const name of ['Matin', 'Soir']) await groups.getByRole('checkbox', { name, exact: true }).check();
    await groups.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
    await groups.getByRole('combobox', { name: 'Groupe de Bruno Écrit', exact: true }).selectOption(frame.id);
    await groups.getByRole('button', { name: 'Démarrer les groupes', exact: true }).click();
    await expect(bruno.getByText('Navigation limitée à la zone du groupe.', { exact: true })).toBeVisible();
    const box = await bruno.getByTestId('board-canvas').boundingBox();
    await bruno.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(field(bruno)).toBeFocused();
    await bruno.keyboard.press('ControlOrMeta+End');
    await bruno.keyboard.type(' de juin');
    await bruno.keyboard.press('Escape');
    await expect(returned(bruno)).toBeVisible();
    await expect(given(bruno)).toHaveValue('Idées du jour de juin');
  } finally { await context.close(); }
});
