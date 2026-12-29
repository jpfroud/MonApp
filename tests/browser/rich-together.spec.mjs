// Deux personnes écrivent en même temps dans un texte mis en forme : les deux textes se réunissent, styles compris.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { portableTableFields } from '../../server/table-field-data.mjs';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';
import { bold, field, returned, viewport } from './writing-support.mjs';

test.use({ viewport, serviceWorkers: 'block' });
const joined = page => page.getByText('Une autre personne écrivait aussi ici : vos deux textes sont réunis.', { exact: true });

/** Anne et Bruno, le même post-it « Idées du jour », « Idées » en gras. */
async function together({ page, browser, baseURL, prepare }, { text = 'Idées du jour', format = bold(text, 0, 5), type = 'sticky' } = {}) {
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
  return { id, bruno, open, finish, saved, context };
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

/** Perd la réponse au premier texte réuni, enregistré pourtant ; `closed()` ferme la liaison d’ici là. */
async function lostAnswer(page) {
  const link = { sent: 0, lost: false, away: false, close: () => {} };
  await page.routeWebSocket(/\/live/u, socket => {
    if (link.away) { void socket.close({ code: 1001 }); return; }
    const server = socket.connectToServer();
    let awaited;
    link.close = () => { link.away = true; void socket.close({ code: 1001 }); void server.close(); };
    socket.onMessage(message => {
      const { type, op } = JSON.parse(String(message));
      if (type === 'op-rich-text') {
        link.sent++;
        if (!link.lost && op.patch.text?.includes('Nos ') && op.patch.text.includes('juin')) awaited = op.id;
      }
      server.send(message);
    });
    server.onMessage(message => {
      if (awaited && String(message).includes(awaited)) {
        link.lost = true;
        void socket.close({ code: 1001 });
        void server.close();
      } else socket.send(message);
    });
  });
  return link;
}
for (const held of [false, true]) test(`réponse perdue après la réunion${held ? ' d’un texte gardé sans liaison' : ''} : aucun mot effacé, aucun doublé`, async ({ page, browser, baseURL }) => {
  let link;
  const f = await together({ page, browser, baseURL, prepare: async view => { link = await lostAnswer(view); } });
  try {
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
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 30_000 });
    await expect(field(page)).toHaveCount(0, { timeout: 15_000 });
    // Laisse passer les renvois : le texte gardé se présente chaque seconde.
    await page.waitForTimeout(3000);
    expect(await f.saved()).toMatchObject({ text: 'Nos Idées du jour de juin', runs: [{ start: 4, end: 9, bold: true }] });
    await expect(returned(page)).toHaveCount(0);
  } finally { await f.context.close(); }
});
