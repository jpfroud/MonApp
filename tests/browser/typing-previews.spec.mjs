import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, showBoardOptionsGroup } from './support.mjs';
import { enterVisit, newId, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const viewport = { width: 1300, height: 840 };
const field = page => page.locator('.canevif-canvas__editor');
async function setDisplayOption(page, name, shown) {
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  const option = (await showBoardOptionsGroup(page, 'Affichage')).getByRole('button', { name, exact: true });
  await option.click();
  await expect(option).toHaveAttribute('aria-pressed', String(shown));
  const options = page.locator('#board-options-panel, .board-settings');
  await page.keyboard.press('Escape');
  // Échap referme d’abord le groupe ouvert.
  if (await options.isVisible()) await page.keyboard.press('Escape');
  await expect(options).toBeHidden();
}
const cells = rows => `canevif/table\n${JSON.stringify(rows)}`;

/** Anne écrit, Bruno regarde : le texte reçu se lit sur son réseau, et son tableau se compare à l’image près. */
async function together(page, browser, object, { role = 'editor', prepare } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const other = await context.newPage();
  const received = [];
  const errors = [];
  for (const view of [page, other]) view.on('pageerror', error => errors.push(error.message));
  other.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(String(payload))));
  await prepare?.(page);
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Saisie');
  const bruno = await registerByApi(other, 'Bruno Lecture');
  const item = { id: randomUUID(), x: -100, y: -100, w: 200, h: 200, ...object };
  const created = await page.request.post('/api/boards/import', { data: { name: 'Voir écrire', objects: [item] } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  await grantByApi(page, id, bruno, role);
  await openAtStartView(page, id);
  await openAtStartView(other, id, undefined, page);
  const canvas = other.getByTestId('board-canvas');
  const picture = async () => (await canvas.screenshot()).toString('base64');
  const steady = async () => {
    let last = await picture();
    await expect.poll(async () => { const before = last; last = await picture(); return last === before; }).toBe(true);
    return last;
  };
  const at = async (x, y) => {
    const box = await page.getByTestId('board-canvas').boundingBox();
    return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  };
  const frames = () => received.flatMap(raw => { try { return [JSON.parse(raw)]; } catch { return []; } });
  const updates = () => frames().filter(({ type }) => type === 'typing').flatMap(({ updates }) => updates);
  return { at, bruno, context, errors, id, item, other, picture, steady, received, updates,
    cursors: shown => setDisplayOption(other, 'Afficher les curseurs', shown),
    text: async () => (await (await page.request.get('/api/boards/' + id)).json()).objects.find(({ id }) => id === item.id)?.text,
    seen: words => expect.poll(() => updates().some(({ text }) => text.includes(words)), { timeout: 5000 }).toBe(true),
    gone: () => expect.poll(() => {
      const shown = new Set();
      for (const frame of frames()) {
        if (frame.type !== 'typing') continue;
        if (frame.reset) shown.clear();
        for (const { id } of frame.updates) shown.add(id);
        for (const id of frame.removed) shown.delete(id);
      }
      return shown.size;
    }, { timeout: 9000 }).toBe(0),
    async write(x = 0, y = 0) {
      await page.mouse.dblclick(...await at(x, y));
      await expect(field(page)).toBeFocused();
      await page.keyboard.press('ControlOrMeta+End');
    },
    async finish() {
      await page.mouse.click(...await at(420, 300));
      await expect(field(page)).toHaveCount(0);
    } };
}

for (const [name, object] of [
  ['un post-it', { type: 'sticky', color: '#fff1aa', text: 'Idees' }],
  ['un texte', { type: 'text', color: '#20243a', text: 'Idees' }],
  ['une forme', { type: 'rect', color: '#20243a', text: 'Idees' }],
  ['un noeud vide', { type: 'rect', color: '#20243a', text: '', mindMapParentId: null }],
]) test(`le texte tapé dans ${name} apparaît chez l’autre, puis l’enregistrement prend sa place sans changer l’image`, async ({ page, browser }) => {
  const { context, errors, other, cursors, picture, steady, seen, gone, text, write, finish } = await together(page, browser, object);
  try {
    await cursors(false);
    await other.mouse.move(5, 5);
    const before = await steady();
    await write();
    await page.keyboard.type(' en train de naitre');
    await seen('en train de naitre');
    const during = await steady();
    expect(during).not.toBe(before);
    expect(await text()).toBe(object.text);
    // La personne qui regarde garde le texte enregistré dans son propre tableau : rien n’est modifié.
    await finish();
    await expect.poll(text).toBe(`${object.text} en train de naitre`);
    await gone();
    await expect.poll(picture).toBe(during);
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('un champ ouvert sans rien y taper laisse voir le style posé par un collègue', async ({ page, browser }) => {
  const { context, errors, other, cursors, steady, picture, write, finish, received, at } = await together(page, browser, { type: 'rect', color: '#20243a', text: 'Idees' });
  try {
    await cursors(false);
    const typed = () => received.filter(frame => frame.includes('"type":"typing"')).flatMap(frame => JSON.parse(frame).updates).at(-1);
    await other.mouse.click(...await at(0, 0));
    const bar = other.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await expect(bar).toBeVisible();
    await write();
    await expect.poll(() => typed()?.text).toBe('Idees');
    expect('format' in typed()).toBe(false);
    const before = await steady();
    await bar.getByRole('button', { name: /^Gras/u }).click();
    await expect.poll(picture).not.toBe(before);
    await finish();
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

for (const [name, object] of [
  ['un post-it', { type: 'sticky', color: '#fff1aa', text: 'Idees' }],
  ['une forme', { type: 'rect', color: '#20243a', text: 'Idees' }],
]) test(`le gras écrit dans ${name} se voit pendant la frappe, et l’enregistrement ne change rien`, async ({ page, browser }) => {
  const { context, errors, other, cursors, picture, steady, seen, gone, text, write, finish, received } = await together(page, browser, object);
  try {
    await cursors(false);
    await other.mouse.move(5, 5);
    await write();
    await page.keyboard.type(' et');
    await seen('Idees et');
    const plain = await steady();
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.type(' fortes');
    await expect.poll(() => received.filter(frame => frame.includes('"type":"typing"')).flatMap(frame => JSON.parse(frame).updates).at(-1))
      .toMatchObject({ text: 'Idees et fortes', format: { runs: [{ start: 8, end: 15, bold: true }] } });
    const during = await steady();
    expect(during).not.toBe(plain);
    await finish();
    await expect.poll(text).toBe('Idees et fortes');
    await gone();
    await expect.poll(picture).toBe(during);
    // Changer seulement le style d’un texte déjà écrit se voit aussi.
    await write();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+u');
    await expect.poll(() => received.filter(frame => frame.includes('"type":"typing"')).flatMap(frame => JSON.parse(frame).updates).at(-1)?.format?.runs?.every(({ underline }) => underline)).toBe(true);
    await expect.poll(picture).not.toBe(during);
    const underlined = await steady();
    await finish();
    await gone();
    await expect.poll(picture).toBe(underlined);
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('le nom de la personne qui écrit se montre dès l’ouverture du champ, et reste pendant une pause', async ({ page, browser }) => {
  const { context, other, steady, picture, updates, write, gone } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: 'Idees' }, { role: 'viewer' });
  try {
    await other.mouse.move(5, 5);
    const before = await steady();
    await write();
    await expect.poll(() => updates().length).toBeGreaterThan(0);
    expect(updates()[0]).toMatchObject({ name: 'Anne Saisie', text: 'Idees' });
    await expect.poll(picture).not.toBe(before);
    await page.keyboard.type(' long');
    await expect.poll(() => updates().at(-1).text).toBe('Idees long');
    const count = updates().length;
    // Plus que les cinq secondes après lesquelles un aperçu sans nouvelles s’efface.
    await other.waitForTimeout(6500);
    expect(updates()).toHaveLength(count);
    await expect(gone()).rejects.toThrow();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('Idees');
    await page.keyboard.press('Escape');
    await gone();
  } finally { await context.close(); }
});

test('masquer son curseur retire l’aperçu, et le rendre le montre de nouveau', async ({ page, browser }) => {
  const { context, updates, seen, gone, write } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: '' });
  try {
    await setDisplayOption(page, 'Partager mon curseur', false);
    await write();
    await page.keyboard.type('Discret');
    await page.waitForTimeout(800);
    expect(updates()).toEqual([]);
    await page.keyboard.press('Escape');
    await setDisplayOption(page, 'Partager mon curseur', true);
    await write();
    await page.keyboard.type(' montre');
    await seen('montre');
    await page.close();
    await gone();
  } finally { await context.close(); }
});

test('une manche privée lancée en pleine frappe efface l’aperçu, et la suite ne part jamais', async ({ page, browser }) => {
  const { context, id, received, updates, seen, gone, write, picture, steady, cursors, other } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: 'Commun' });
  try {
    await cursors(false);
    await other.mouse.move(5, 5);
    await steady();
    await write();
    await page.keyboard.type(' avant');
    await seen('avant');
    const typing = page.keyboard.type(' secret secret secret secret', { delay: 40 });
    const started = await page.request.post(`/api/boards/${id}/private-workshop`, { data: { action: 'start', anonymous: false, allowOthersToClose: false } });
    expect(started.status()).toBe(200);
    await typing;
    await gone();
    const start = received.findIndex(raw => raw.includes('private-workshop-changed'));
    expect(start).toBeGreaterThan(0);
    await page.keyboard.type('encore');
    await page.waitForTimeout(700);
    const { round } = await started.json();
    await page.request.post(`/api/boards/${id}/private-workshop`, { data: { action: 'close', roundId: round.id } });
    await page.waitForTimeout(700);
    expect(received.slice(start).filter(raw => raw.includes('"type":"typing"') && raw.includes('"text"'))).toEqual([]);
    expect(updates().some(({ text }) => text.includes('encore'))).toBe(false);
    expect(await picture()).toBeTruthy();
  } finally { await context.close(); }
});

test('une cellule écrite pendant une manche privée ne se montre pas en la reprenant après, puis se montre de nouveau', async ({ page, browser }) => {
  const { context, id, other, text, updates, seen } = await together(page, browser, { type: 'table', text: cells([['Un', 'Deux'], ['Trois', 'Quatre']]), w: 400, h: 200, x: -200 });
  const editor = page.getByTestId('table-cell-editor');
  const box = await page.getByTestId('board-canvas').boundingBox();
  const open = async () => {
    await page.mouse.dblclick(box.x + box.width / 2 - 100, box.y + box.height / 2 - 50);
    await expect(editor).toBeFocused();
    await page.keyboard.press('End');
  };
  try {
    await open();
    const started = await page.request.post(`/api/boards/${id}/private-workshop`, { data: { action: 'start', anonymous: false, allowOthersToClose: false } });
    expect(started.status()).toBe(200);
    await expect(page.getByText('Mode privé', { exact: false }).first()).toBeVisible();
    await page.keyboard.type(' secret');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(700);
    const { round } = await started.json();
    const closed = await page.request.post(`/api/boards/${id}/private-workshop`, { data: { action: 'close', roundId: round.id } });
    expect(closed.status()).toBe(200);
    await page.waitForTimeout(700);
    // Refusé pendant la manche, le texte est revenu dans sa cellule.
    await expect(editor).toHaveValue('Un secret');
    await editor.focus();
    await page.keyboard.press('End');
    await page.keyboard.type(' repris');
    await expect(editor).toHaveValue('Un secret repris');
    await page.waitForTimeout(700);
    // Une ligne insérée au-dessus par l’autre déplace la cellule : elle reste muette.
    const surface = await other.getByTestId('board-canvas').boundingBox();
    await other.mouse.dblclick(surface.x + surface.width / 2 + 100, surface.y + surface.height / 2 - 50);
    await expect(other.getByTestId('table-cell-editor')).toBeFocused();
    await other.getByRole('button', { name: 'Lignes et colonnes' }).click();
    await other.getByRole('menuitem', { name: 'Insérer une ligne au-dessus' }).click();
    await expect.poll(async () => JSON.parse((await text()).split('\n')[1]).length).toBe(3);
    await page.waitForTimeout(500);
    await editor.focus();
    await page.keyboard.type(' encore');
    await expect(editor).toHaveValue(/repris.*encore|encore.*repris/u);
    await page.waitForTimeout(700);
    expect(updates().filter(({ text }) => /secret|repris/u.test(text))).toEqual([]);
    await page.mouse.click(box.x + box.width / 2 + 420, box.y + box.height / 2 + 300);
    await expect(editor).toHaveCount(0);
    await open();
    await page.keyboard.type(' ouvert');
    await seen('ouvert');
  } finally { await context.close(); }
});

test('le réseau coupé efface l’aperçu chez l’autre, et le retour le montre avec tout le texte', async ({ page, browser }) => {
  let down = false;
  let live;
  const { context, seen, gone, write, finish, text } = await together(page, browser, { type: 'sticky', color: '#fff1aa', text: '' }, {
    prepare: view => view.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      if (down) { socket.close(); return; }
      live = socket;
      socket.connectToServer();
    }) });
  try {
    await write();
    await page.keyboard.type('Avant');
    await seen('Avant');
    down = true;
    live.close();
    await gone();
    await page.keyboard.type(' pendant');
    down = false;
    await seen('Avant pendant');
    await finish();
    await expect.poll(text).toBe('Avant pendant');
  } finally { await context.close(); }
});

test('une cellule, un titre de zone et un libellé de liaison se voient aussi pendant la frappe', async ({ page, browser }) => {
  const { context, updates, seen, gone, steady, cursors, other } = await together(page, browser, { type: 'table', text: cells([['Un', 'Deux'], ['Trois', 'Quatre']]), w: 400, h: 200, x: -200 });
  try {
    await cursors(false);
    await other.mouse.move(5, 5);
    const before = await steady();
    const box = await page.getByTestId('board-canvas').boundingBox();
    await page.mouse.dblclick(box.x + box.width / 2 - 100, box.y + box.height / 2 - 50);
    await expect(page.getByTestId('table-cell-editor')).toBeFocused();
    await page.keyboard.type(' cellule');
    await seen('cellule');
    expect(updates().at(-1).cell).toEqual({ row: 0, column: 0 });
    expect(await steady()).not.toBe(before);
    await page.keyboard.press('Escape');
    await gone();
  } finally { await context.close(); }
  for (const object of [{ type: 'frame', text: 'Zone', w: 400, h: 300, x: -200 }, { type: 'arrow', text: 'Lien', w: 300, h: 0, x: -150, y: 0 }]) {
    const view = await browser.newContext({ viewport });
    const scene = await together(await view.newPage(), browser, object);
    try {
      const writer = view.pages()[0];
      const surface = await writer.getByTestId('board-canvas').boundingBox();
      const [x, y] = object.type === 'frame' ? [-170, -112] : [0, 0];
      await writer.mouse.dblclick(surface.x + surface.width / 2 + x, surface.y + surface.height / 2 + y);
      await expect(field(writer)).toBeFocused();
      await writer.keyboard.press('ControlOrMeta+End');
      await writer.keyboard.type(' bis');
      await scene.seen(`${object.text} bis`);
    } finally { await scene.context.close(); await view.close(); }
  }
});

test('un visiteur voit le texte s’écrire, et plus rien dès qu’une manche privée commence', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Demande les certificats jetables des parcours visiteurs.');
  const board = await visitorBoard(browser, { objects: [{ id: newId(), type: 'sticky', text: 'Idee', x: -80, y: -80, w: 160, h: 160, color: '#fff1a5' }] });
  try {
    const { address } = await board.link();
    const { owner } = board;
    await owner.goto(`/?board=${board.boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const guest = await board.open();
    const received = [];
    guest.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(String(payload))));
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(owner.locator('.board-presence').getByRole('button', { name: 'Ana (visiteur)', exact: true })).toBeVisible();
    const canvas = guest.getByTestId('board-canvas');
    const before = (await canvas.screenshot()).toString('base64');
    const box = await owner.getByTestId('board-canvas').boundingBox();
    await owner.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(field(owner)).toBeFocused();
    await owner.keyboard.press('ControlOrMeta+End');
    await owner.keyboard.type(' vue du visiteur');
    await expect.poll(() => received.some(raw => raw.includes('vue du visiteur'))).toBe(true);
    await expect.poll(async () => (await canvas.screenshot()).toString('base64')).not.toBe(before);
    const started = await owner.request.post(`${board.boardPath}/private-workshop`, { headers: board.headers, data: { action: 'start', anonymous: false, allowOthersToClose: false } });
    expect(started.status()).toBe(200);
    await expect.poll(() => received.some(raw => raw.includes('visitor-typing-end'))).toBe(true);
    await owner.keyboard.type(' secret');
    await owner.waitForTimeout(700);
    expect(received.some(raw => raw.includes('secret'))).toBe(false);
  } finally { await board.close(); }
});

test('un membre voit un visiteur écrire, sous son nom, jamais ce qu’il tape pendant une manche privée', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Demande les certificats jetables des parcours visiteurs.');
  const board = await visitorBoard(browser, { objects: [{ id: newId(), type: 'sticky', text: 'Idee', x: -80, y: -80, w: 160, h: 160, color: '#fff1a5' }] });
  try {
    const { address } = await board.link();
    const { owner } = board;
    const received = [];
    owner.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(String(payload))));
    await owner.goto(`/?board=${board.boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const guest = await board.open();
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(owner.locator('.board-presence').getByRole('button', { name: 'Ana (visiteur)', exact: true })).toBeVisible();
    const canvas = owner.getByTestId('board-canvas');
    const before = (await canvas.screenshot()).toString('base64');
    const box = await guest.getByTestId('board-canvas').boundingBox();
    await guest.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(field(guest)).toBeFocused();
    await guest.keyboard.press('ControlOrMeta+End');
    await guest.keyboard.type(' vue du membre');
    const typed = () => received.map(raw => JSON.parse(raw)).filter(({ type }) => type === 'typing');
    await expect.poll(() => typed().flatMap(({ updates }) => updates).at(-1)).toMatchObject({ text: 'Idee vue du membre', name: 'Ana', animal: expect.any(String) });
    await expect.poll(async () => (await canvas.screenshot()).toString('base64')).not.toBe(before);
    // Un texte trop long pour la liaison d’un visiteur se verra à l’enregistrement, sans laisser l’ancien aperçu.
    const gone = typed().length;
    await guest.keyboard.insertText(` ${'long '.repeat(220)}`);
    await expect.poll(() => typed().slice(gone).some(({ removed }) => removed.length)).toBe(true);
    await guest.keyboard.press('ControlOrMeta+z');
    await guest.keyboard.type(' et la suite');
    await expect.poll(() => received.some(raw => raw.includes('et la suite'))).toBe(true);
    const started = await owner.request.post(`${board.boardPath}/private-workshop`, { headers: board.headers, data: { action: 'start', anonymous: false, allowOthersToClose: false } });
    expect(started.status()).toBe(200);
    const { round } = await started.json();
    await guest.keyboard.type(' secret');
    await guest.waitForTimeout(700);
    const closed = await owner.request.post(`${board.boardPath}/private-workshop`, { headers: board.headers, data: { action: 'close', roundId: round.id } });
    expect(closed.status()).toBe(200);
    await guest.waitForTimeout(900);
    expect(received.some(raw => raw.includes('secret'))).toBe(false);
  } finally { await board.close(); }
});

for (const [open, name] of [['', ''], ['gardé', ' : son champ est resté ouvert'], ['rouvert', ' : son champ est fermé puis aussitôt rouvert']]) test(`après une manche privée, la frappe d’un visiteur se montre de nouveau en direct${name}`, async ({ browser }) => {
  test.skip(!visitorCertificates, 'Demande les certificats jetables des parcours visiteurs.');
  const board = await visitorBoard(browser, { objects: [{ id: newId(), type: 'sticky', text: 'Idee', x: -80, y: -80, w: 160, h: 160, color: '#fff1a5' }] });
  try {
    const { address } = await board.link();
    const { owner } = board;
    const received = [];
    owner.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(String(payload))));
    await owner.goto(`/?board=${board.boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const guest = await board.open();
    await enterVisit(guest, address, { name: 'Ana' });
    const canvas = await guest.getByTestId('board-canvas').boundingBox();
    const write = async () => {
      await guest.mouse.dblclick(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
      await expect(field(guest)).toBeFocused();
      await guest.keyboard.press('ControlOrMeta+End');
    };
    if (open) {
      await write();
      await guest.keyboard.type(' avant');
      await expect.poll(() => received.some(raw => raw.includes('"typing"') && raw.includes('avant'))).toBe(true);
    }
    const workshop = async data => {
      const answer = await owner.request.post(`${board.boardPath}/private-workshop`, { headers: board.headers, data });
      expect(answer.status()).toBe(200);
      return answer.json();
    };
    const { round } = await workshop({ action: 'start', anonymous: false, allowOthersToClose: false });
    const paused = guest.getByText('Votre contribution reprend à la fin');
    await expect(paused).toBeVisible();
    if (open) await guest.keyboard.type(' secret');
    await guest.waitForTimeout(500);
    await workshop({ action: 'close', roundId: round.id });
    await expect(paused).toHaveCount(0);
    const shown = text => received.some(raw => raw.includes('"typing"') && raw.includes(text));
    await guest.waitForTimeout(500);
    // La révélation ne montre rien d’elle-même : il faut une nouvelle frappe, ou fermer le champ.
    expect(shown('secret')).toBe(false);
    if (open === 'rouvert') await guest.keyboard.press('Escape');
    if (open !== 'gardé') await write();
    await expect(field(guest)).toBeEditable();
    await expect(field(guest)).toBeFocused();
    await guest.keyboard.type(' reprise');
    await expect.poll(() => shown('reprise')).toBe(true);
    // Vu avant l’enregistrement.
    if (open !== 'rouvert') expect((await board.scene()).objects[0].text).not.toContain('reprise');
  } finally { await board.close(); }
});
