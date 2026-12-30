import { expect, test } from '@playwright/test';
import { acknowledgePrivateMode, armTool, createBoardByApi, grantByApi, openAtStartView, openFacilitation, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const bar = page => page.getByRole('region', { name: 'Mode privé en cours', exact: true });
const outlines = page => page.getByTestId('private-outline');
const privateText = page => page.getByRole('group', { name: /^Mon texte privé/u });
const privateShape = page => page.getByRole('group', { name: /^Ma forme privée/u });
const privateLine = page => page.getByRole('group', { name: /^Mon trait privé/u });
const privateDrawing = page => page.getByRole('group', { name: /^Mon dessin privé/u });
test.use({ actionTimeout: 10_000 });

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** Un tableau vide, une personne qui anime et un membre. `received` : tout ce que la page qui anime a reçu. */
async function twoPeople(browser, baseURL, memberSize) {
  const desktop = { viewport: { width: 1440, height: 900 } };
  const contexts = await Promise.all([desktop, memberSize ?? desktop].map(size => browser.newContext({ baseURL, reducedMotion: 'reduce', locale: 'fr-FR', serviceWorkers: 'block', ...size })));
  await Promise.all(contexts.map(acknowledgePrivateMode));
  const [host, member] = await Promise.all(contexts.map(context => context.newPage()));
  const received = [];
  host.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(payload.toString())));
  host.on('response', response => { if (new URL(response.url()).pathname.startsWith('/api/')) response.text().then(text => received.push(text), () => undefined); });
  await registerByApi(host, 'Camille Atelier');
  const guest = await registerByApi(member, 'Noa Contribution');
  const board = await createBoardByApi(host, 'Idées à dessiner');
  await grantByApi(host, board, guest, 'editor');
  await openAtStartView(host, board);
  await openAtStartView(member, board, undefined, host);
  for (const page of [host, member]) await expect(page.locator('#connection-status')).toContainText('En direct');
  const read = async (page, suffix = '') => (await page.request.get(`/api/boards/${board}${suffix}`)).json();
  return { host, member, read, received, close: () => Promise.all(contexts.map(context => context.close())) };
}

async function startRound(page) {
  await openFacilitation(page, 'Mode privé');
  await button(page, 'Lancer le mode privé').click();
  await expect(bar(page)).toBeVisible();
}

async function drag(page, from, to) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, from[1] + 20, { steps: 4 });
  await page.mouse.move(...to, { steps: 4 });
  await page.mouse.up();
}

test('texts, shapes, lines and drawings stay with their author, then appear together as they were drawn', async ({ browser, baseURL }) => {
  test.setTimeout(75_000);
  const { host, member, read, received, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();

    await armTool(member, 't');
    await member.mouse.click(420, 300);
    await expect(member.getByRole('textbox', { name: 'Texte privé', exact: true })).toBeFocused();
    await member.keyboard.type('Texte réservé');
    await member.keyboard.press('Escape');
    await expect(privateText(member)).toHaveAttribute('aria-label', 'Mon texte privé : Texte réservé');

    await armTool(member, 'r');
    await drag(member, [980, 240], [1180, 360]);
    await expect(privateShape(member)).toHaveCount(1);
    await member.keyboard.type('Forme réservée');
    await member.keyboard.press('Escape');
    await expect(privateShape(member)).toHaveAttribute('aria-label', 'Ma forme privée : Forme réservée');

    await armTool(member, 'l');
    await drag(member, [420, 480], [620, 560]);
    await expect(privateLine(member)).toHaveCount(1);

    await armTool(member, 'p');
    await drag(member, [760, 500], [940, 600]);
    await drag(member, [980, 500], [1100, 600]);
    await expect(privateDrawing(member)).toHaveCount(2);

    const mine = async () => (await read(member, '/private-workshop')).notes;
    await expect.poll(async () => (await mine()).map(note => note.object?.type).sort()).toEqual(['arrow', 'pen', 'pen', 'rect', 'text']);
    await expect(outlines(host)).toHaveCount(5);
    expect((await read(host)).objects).toHaveLength(0);
    const seen = received.join('\n');
    expect(seen).not.toMatch(/réservée?/u);
    expect(seen).not.toContain('"points"');
    expect(JSON.stringify(await read(host, '/private-workshop'))).not.toMatch(/réservée?|"points"|"arrow"|"rect"/u);

    await armTool(member, 'v');
    const drawn = await mine();
    await button(host, 'Terminer').click();
    await button(host.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
    for (const page of [host, member]) await expect(bar(page)).toHaveCount(0);
    const { objects } = await read(host);
    expect(objects.map(({ type }) => type).sort()).toEqual(['arrow', 'pen', 'pen', 'rect', 'text']);
    expect(objects.flatMap(({ text }) => text ? [text] : []).sort()).toEqual(['Forme réservée', 'Texte réservé']);
    const shape = objects.find(({ type }) => type === 'rect');
    const note = drawn.find(({ object }) => object.type === 'rect');
    const before = { ...note, ...note.object };
    for (const side of ['x', 'y', 'w', 'h']) expect(Math.abs(shape[side] - before[side])).toBeLessThanOrEqual(10);
  } finally { await close(); }
});

test('a private text is typed and kept in a readable ink on a dark board', async ({ browser, baseURL }) => {
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    const id = new URL(host.url()).searchParams.get('board');
    const { draftScope } = await read(host);
    expect((await host.request.patch(`/api/boards/${id}/appearance`, { data: { background: 'night', draftScope } })).status()).toBe(200);
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await armTool(member, 't');
    await member.mouse.click(420, 300);
    const field = member.getByRole('textbox', { name: 'Texte privé', exact: true });
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS('color', 'rgb(242, 246, 252)');
  } finally { await close(); }
});

test('a private shape and line are moved, recoloured, removed and restored like any object', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await armTool(member, 'r');
    await drag(member, [600, 300], [800, 420]);
    await member.keyboard.press('Escape');
    const saved = async () => (await read(member, '/private-workshop')).notes[0];
    await expect.poll(saved).toBeTruthy();
    const first = await saved();
    await drag(member, [700, 360], [760, 440]);
    await expect.poll(async () => { const { x, y } = await saved(); return [x - first.x, y - first.y]; }).toEqual([60, 80]);
    await member.getByRole('button', { name: /^Couleur de fond/u }).click();
    await member.getByRole('button', { name: 'Appliquer la couleur Bleu', exact: true }).click();
    await expect.poll(async () => (await saved()).object.fill !== first.object.fill).toBe(true);
    await privateShape(member).focus();
    await member.keyboard.press('Delete');
    await expect(privateShape(member)).toHaveCount(0);
    await member.keyboard.press('Control+z');
    await expect(privateShape(member)).toHaveCount(1);

    await armTool(member, 'l');
    await drag(member, [500, 600], [700, 600]);
    await expect(privateLine(member)).toHaveCount(1);
    const line = async () => (await read(member, '/private-workshop')).notes.find(note => note.object?.type === 'arrow');
    await expect.poll(line).toBeTruthy();
    const width = (await line()).object.w;
    const end = await privateLine(member).locator('[data-end="1"]').boundingBox();
    await drag(member, [end.x + end.width / 2, end.y + end.height / 2], [end.x + 100 + end.width / 2, end.y + end.height / 2]);
    await expect.poll(async () => (await line()).object.w).toBe(width + 100);
  } finally { await close(); }
});

test('the toolbar offers texts, shapes and the pencil during a round, and the eraser only outside', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    const tools = member.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
    await tools.getByRole('button', { name: /^Formes et connecteurs/u }).click();
    await member.getByRole('button', { name: 'Losange', exact: true }).click();
    await expect(privateShape(member)).toHaveCount(1);
    await tools.getByRole('button', { name: /^Texte/u }).click();
    await member.getByRole('button', { name: 'Titre', exact: true }).click();
    await expect(member.getByRole('textbox', { name: 'Texte privé', exact: true })).toBeFocused();
    await member.keyboard.type('Titre privé');
    await member.keyboard.press('Escape');
    await tools.getByRole('button', { name: /^Dessiner/u }).click();
    const brushes = member.getByRole('toolbar', { name: 'Outils de dessin', exact: true });
    await expect(button(brushes, 'Gomme')).toHaveCount(0);
    await drag(member, [300, 600], [460, 700]);
    await expect(privateDrawing(member)).toHaveCount(1);
    await button(brushes, 'Annuler (Ctrl+Z)').click();
    await expect(privateDrawing(member)).toHaveCount(0);
    await button(brushes, 'Terminer le dessin').click();
    await expect.poll(async () => (await read(member, '/private-workshop')).notes.map(note => note.object?.shape ?? note.object?.type).sort()).toEqual(['diamond', 'text']);
    expect((await read(host)).objects).toHaveLength(0);
    await expect(outlines(host)).toHaveCount(2);
  } finally { await close(); }
});

test('a shape drawn before the page learns about the round is kept by its author instead of being shown', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    const waiting = [];
    let slow = false;
    await member.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      socket.connectToServer().onMessage(message => { if (slow) waiting.push(() => socket.send(message)); else socket.send(message); });
    });
    await member.reload();
    await expect(member.locator('#connection-status')).toContainText('En direct');
    slow = true;
    await startRound(host);
    await armTool(member, 'r');
    await drag(member, [600, 300], [800, 420]);
    await expect.poll(() => waiting.length).toBeGreaterThan(1);
    slow = false;
    for (const send of waiting.splice(0)) send();
    await expect(bar(member)).toBeVisible();
    await expect(privateShape(member)).toHaveCount(1);
    await expect.poll(async () => (await read(member, '/private-workshop')).notes.map(note => note.object?.type)).toEqual(['rect']);
    expect((await read(host)).objects).toHaveLength(0);
    await expect(outlines(host)).toHaveCount(1);
  } finally { await close(); }
});

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==';
/** Dépose ou colle des images de cet appareil, comme le ferait le navigateur. */
const bring = (page, how, names) => page.getByTestId('board-canvas').evaluate((surface, { how, names, png }) => {
  const data = new DataTransfer();
  const bytes = Uint8Array.from(atob(png), character => character.charCodeAt(0));
  for (const name of names) data.items.add(new File([bytes], name, { type: 'image/png' }));
  const box = surface.getBoundingClientRect();
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  if (how === 'drop') surface.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true, ...at }));
  else {
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    surface.dispatchEvent(event);
  }
}, { how, names, png });
const revealAll = async page => {
  await button(page, 'Terminer').click();
  await button(page.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
};
const objectsOf = async (read, page, wanted) => (await read(page)).objects.filter(({ type }) => type === wanted);
const images = (read, page) => objectsOf(read, page, 'image');
const privateImage = page => page.getByRole('group', { name: /^Mon image privée/u });
const privateTable = page => page.getByRole('group', { name: /^Mon tableau privé/u });
const mineOf = async (read, page) => (await read(page, '/private-workshop')).notes;
/** Retient ce que le direct envoie : la page ne sait pas encore que la manche a commencé. */
async function delayLive(page) {
  const waiting = [];
  let slow = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    socket.connectToServer().onMessage(message => { if (slow) waiting.push(() => socket.send(message)); else socket.send(message); });
  });
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return { waiting, hold: () => { slow = true; }, release: () => { slow = false; for (const send of waiting.splice(0)) send(); } };
}
const placeTable = async page => {
  await button(page, 'Tableaux et zones').click();
  // « Tableaux et zones » ne doit pas compter : le panneau s’ouvre parfois après ce clic.
  await page.getByRole('button', { name: /^Tableau(?!x)/u }).last().click();
};

for (const [size, name] of [[undefined, 'desktop'], [phone, 'phone']]) {
  test(`images brought during a round are kept by the server, seen by their author only: ${name}`, async ({ browser, baseURL }) => {
    test.setTimeout(75_000);
    const { host, member, read, received, close } = await twoPeople(browser, baseURL, size);
    try {
      await startRound(host);
      await expect(bar(member)).toBeVisible();
      received.length = 0;
      await bring(member, 'paste', ['colle-reservee.png']);
      await expect(privateImage(member)).toHaveCount(1);
      await bring(member, 'drop', ['a-reservee.png', 'b-reservee.png']);
      await expect(privateImage(member)).toHaveCount(3);
      const chooser = member.waitForEvent('filechooser');
      await member.locator('input[type=file][accept*="image/"][multiple]').last().evaluate(input => input.click());
      await (await chooser).setFiles({ name: 'choisie-reservee.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await expect(privateImage(member)).toHaveCount(4);
      await expect.poll(async () => (await mineOf(read, member)).length).toBe(4);
      await expect(outlines(host)).toHaveCount(4);
      // Aucune ne recouvre exactement une autre.
      expect(new Set((await mineOf(read, member)).map(({ x, y }) => `${x},${y}`)).size).toBe(4);
      expect((await read(host)).objects).toEqual([]);
      expect(JSON.stringify(await read(host, '/private-workshop'))).not.toMatch(/image|reservee/u);
      expect(received.join('\n')).not.toMatch(/data:image\/|reservee|"image"/u);

      // Recharger la page ne perd rien : les images se relisent.
      const before = await mineOf(read, member);
      await member.reload();
      await expect(privateImage(member)).toHaveCount(4);
      await expect(member.locator('[data-private-picture="ready"]')).toHaveCount(4);

      await revealAll(host);
      await expect(bar(member)).toHaveCount(0);
      await expect.poll(async () => (await images(read, host)).length).toBe(4);
      const placed = objects => objects.map(({ x, y, w, h }) => ({ x, y, w, h })).sort((a, b) => a.x - b.x || a.y - b.y);
      const shown = await images(read, host);
      const kept = placed(before.map(note => ({ ...note, ...note.object })));
      // Sans auteurs, la révélation aligne les places à dix unités près.
      placed(shown).forEach((image, index) => { for (const side of ['x', 'y', 'w', 'h']) expect(Math.abs(image[side] - kept[index][side])).toBeLessThanOrEqual(10); });
      for (const { url } of shown) expect(url).toMatch(/^data:image\//u);
      await expect(member.getByRole('button', { name: /^Poser m/u })).toHaveCount(0);
    } finally { await close(); }
  });
}

for (const [how, moment] of [['paste', 'finit'], ['choose', 'finit'], ['csv', 'finit'], ['paste', 'commence']]) {
  test(`un ajout en préparation quand la manche ${moment} reste à son auteur : ${how}`, async ({ browser, baseURL }) => {
    test.setTimeout(75_000);
    const { host, member, read, received, close } = await twoPeople(browser, baseURL);
    try {
      if (moment === 'finit') { await startRound(host); await expect(bar(member)).toBeVisible(); }
      await member.evaluate(() => {
        const decode = HTMLImageElement.prototype.decode;
        const gate = new Promise(resolve => { window.__release = resolve; });
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = async function () { if (this.name.endsWith('.csv')) { window.__held = true; await gate; } return read.call(this); };
        HTMLImageElement.prototype.decode = async function () { if (this.src.startsWith('blob:')) { window.__held = true; await gate; } return decode.call(this); };
      });
      if (how === 'paste') await bring(member, 'paste', ['lente-reservee.png']);
      else if (how === 'csv') await member.getByTestId('board-csv-file').setInputFiles({ name: 'lent.csv', mimeType: 'text/csv', buffer: Buffer.from('Nom,Avis\nLigne réservée,Non\n') });
      else await member.locator('input[type=file][accept*="image/"][multiple]').last().setInputFiles({ name: 'lente-reservee.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await expect.poll(() => member.evaluate(() => window.__held)).toBe(true);
      if (moment === 'finit') { await revealAll(host); await expect(bar(member)).toHaveCount(0); }
      else { await startRound(host); await expect(bar(member)).toBeVisible(); }
      received.length = 0;
      await member.evaluate(() => window.__release());
      if (moment === 'commence') await expect(privateImage(member)).toHaveCount(1);
      else await expect(button(member, how === 'csv' ? 'Poser mon tableau' : 'Poser mon image')).toBeVisible();
      await member.waitForTimeout(1_000);
      expect((await read(host)).objects).toEqual([]);
      expect(received.join('\n')).not.toMatch(/data:image\/|Ligne réservée/u);
    } finally { await close(); }
  });
}

test('an image still loading after a reload is neither removed nor lost', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await bring(member, 'paste', ['colle.png']);
    await expect.poll(async () => (await mineOf(read, member)).length).toBe(1);
    let release;
    const ready = new Promise(resolve => { release = resolve; });
    await member.route('**/private-workshop/*', async route => { await ready; await route.continue(); });
    await member.reload();
    await expect(privateImage(member)).toHaveCount(1);
    // Le tableau qui finit de s’ouvrir reprend le premier plan : viser l’image ensuite.
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await expect(async () => {
      await privateImage(member).focus();
      await member.keyboard.press('Delete');
      await expect(member.getByText('Ce contenu se charge encore. Réessayez dans un instant.').first()).toBeVisible({ timeout: 1000 });
      await expect(privateImage(member)).toBeFocused();
    }).toPass();
    await expect(privateImage(member)).toHaveCount(1);
    // Déplacée avant d’être relue, elle garde son contenu.
    const { x, id: first } = (await mineOf(read, member))[0];
    await member.keyboard.press('ArrowRight');
    await expect.poll(async () => (await mineOf(read, member))[0].x).toBe(x + 1);
    release();
    await expect(member.locator('[data-private-picture="ready"]')).toHaveCount(1);
    await privateImage(member).focus();
    await member.keyboard.press('Delete');
    await expect(privateImage(member)).toHaveCount(0);
    await member.keyboard.press('Control+z');
    await expect(member.locator('[data-private-picture="ready"]')).toHaveCount(1);
    // L’image rétablie porte un nouveau nom : l’ancienne ne compte pas.
    await expect.poll(async () => (await mineOf(read, member)).map(({ id }) => id !== first)).toEqual([true]);
    await revealAll(host);
    await expect.poll(async () => (await images(read, host)).length).toBe(1);
  } finally { await close(); }
});

test('a failed reading or a content lost by the server never loses the image', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await bring(member, 'paste', ['colle.png']);
    await expect.poll(async () => (await mineOf(read, member)).length).toBe(1);
    let failing = true;
    await member.route('**/private-workshop/*', route => failing ? route.fulfill({ status: 503, json: { error: 'Indisponible.' } }) : route.continue());
    const failed = member.waitForResponse(response => response.status() === 503);
    await member.reload();
    await failed;
    // Le tableau qui finit de s’ouvrir reprend le premier plan : viser l’image ensuite.
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await expect(async () => {
      await privateImage(member).focus();
      await member.keyboard.press('Delete');
      await expect(member.getByText('Ce contenu se charge encore. Réessayez dans un instant.').first()).toBeVisible({ timeout: 1000 });
      await expect(privateImage(member)).toBeFocused();
    }).toPass();
    await expect(privateImage(member)).toHaveCount(1);
    failing = false;
    await expect(member.locator('[data-private-picture="ready"]')).toHaveCount(1, { timeout: 20_000 });

    // Le serveur dit une fois ne plus avoir ce contenu : la page le renvoie entier, puis s’arrête.
    const sent = [];
    await member.route('**/private-workshop', route => {
      if (route.request().method() !== 'POST') return route.continue();
      sent.push(route.request().postDataJSON().object);
      return sent.length === 1 ? route.fulfill({ status: 409, json: { code: 'private_content_missing', error: 'Contenu manquant.' } }) : route.continue();
    });
    const { x } = (await mineOf(read, member))[0];
    await privateImage(member).focus();
    await member.keyboard.press('ArrowRight');
    await expect.poll(async () => (await mineOf(read, member))[0].x, { timeout: 15_000 }).toBe(x + 1);
    await member.waitForTimeout(1500);
    expect(sent.map(({ url, content }) => [Boolean(url), Boolean(content)])).toEqual([[false, true], [true, false]]);
    await revealAll(host);
    await expect.poll(async () => (await images(read, host)).length).toBe(1);
  } finally { await close(); }
});

/** Le même compte, sur un autre appareil, écrit la première case de son tableau privé. */
async function otherDevice(page) {
  const second = await page.context().newPage();
  await second.goto('/');
  const path = `/api/boards/${new URL(page.url()).searchParams.get('board')}/private-workshop`;
  return text => second.evaluate(async ([path, text]) => {
    const me = await (await fetch('/api/auth/me')).json();
    const accountId = (me.user ?? me).id;
    const headers = { 'Content-Type': 'application/json', 'X-Canevif-Account': accountId };
    const { round, notes: [note] } = await (await fetch(path, { headers })).json();
    const { object } = await (await fetch(`${path}/${note.id}`, { headers })).json();
    // Un en-tête, un retour, puis les lignes en JSON : la première case seule change.
    const [head, rows] = object.text.split('\n');
    const cells = JSON.parse(rows);
    cells[0][0] = text;
    const words = `${head}\n${JSON.stringify(cells)}`;
    const answer = await fetch(path, { method: 'POST', headers, body: JSON.stringify({ action: 'save-note', roundId: round.id, noteId: note.id, text: '', x: note.x, y: note.y,
      object: { ...object, w: note.object.w, h: note.object.h, text: words } }) });
    return { status: answer.status, content: (await answer.json()).notes?.[0].object.content };
  }, [path, text]);
}

test('a table moved offline keeps the words written meanwhile on another device', async ({ browser, baseURL }) => {
  test.setTimeout(75_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await placeTable(member);
    await expect(privateTable(member)).toHaveCount(1);
    await expect.poll(async () => (await mineOf(read, member)).length).toBe(1);
    const write = await otherDevice(member);
    const [{ x }] = await mineOf(read, member);
    // Aucune lecture ni écriture ne passe chez la première page pendant ce temps.
    await member.route('**/private-workshop', route => route.abort());
    await privateTable(member).focus();
    await member.keyboard.press('ArrowRight');
    const { status, content } = await write('Écrit ailleurs');
    expect(status).toBe(200);
    await member.waitForTimeout(500);
    await member.unroute('**/private-workshop');
    await expect.poll(async () => (await mineOf(read, member))[0].x, { timeout: 20_000 }).toBe(x + 1);
    expect((await mineOf(read, member))[0].object.content).toBe(content);
    await expect(privateTable(member)).toHaveAttribute('aria-label', /Écrit ailleurs/u, { timeout: 15_000 });
    // Annuler le déplacement ne ramène pas l’ancien texte.
    await privateTable(member).focus();
    await member.keyboard.press('Control+z');
    await expect.poll(async () => (await mineOf(read, member))[0].x, { timeout: 15_000 }).toBe(x);
    expect((await mineOf(read, member))[0].object.content).toBe(content);
  } finally { await close(); }
});

test('a cell being written keeps its words, and those written meanwhile on another device', async ({ browser, baseURL }) => {
  test.setTimeout(75_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await placeTable(member);
    await expect(privateTable(member)).toHaveCount(1);
    await expect.poll(async () => (await mineOf(read, member)).length).toBe(1);
    const write = await otherDevice(member);
    await privateTable(member).focus();
    await member.keyboard.press('Enter');
    await expect(member.locator('.private-cell')).toBeFocused();
    await member.keyboard.press('Tab');
    await member.keyboard.type('Écrit ici');
    const { status, content } = await write('Écrit ailleurs');
    expect(status).toBe(200);
    // Le contenu de l’autre appareil se lit sans fermer le champ.
    await expect(privateTable(member)).toHaveAttribute('aria-label', /Écrit ailleurs/u, { timeout: 15_000 });
    await expect(member.locator('.private-cell')).toBeFocused();
    await expect(member.locator('.private-cell')).toHaveValue('Écrit ici');
    await member.keyboard.press('Escape');
    await expect(privateTable(member)).toHaveAttribute('aria-label', /Écrit ailleurs, Écrit ici/u);
    await expect.poll(async () => (await mineOf(read, member))[0].object.content).not.toBe(content);
    await member.reload();
    await expect(privateTable(member)).toHaveAttribute('aria-label', /Écrit ailleurs, Écrit ici/u, { timeout: 15_000 });
  } finally { await close(); }
});

test('undoing a move made before the other device’s words arrive keeps those words', async ({ browser, baseURL }) => {
  test.setTimeout(75_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await placeTable(member);
    await expect(privateTable(member)).toHaveCount(1);
    await expect.poll(async () => (await mineOf(read, member)).length).toBe(1);
    const write = await otherDevice(member);
    const [{ x }] = await mineOf(read, member);
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await member.route('**/private-workshop/*', async route => { await held; await route.continue(); });
    const asked = member.waitForRequest(request => /\/private-workshop\/./u.test(request.url()));
    const { content } = await write('Écrit ailleurs');
    await asked;
    await privateTable(member).focus();
    await member.keyboard.press('ArrowRight');
    await expect.poll(async () => (await mineOf(read, member))[0].x).toBe(x + 1);
    release();
    await expect(privateTable(member)).toHaveAttribute('aria-label', /Écrit ailleurs/u, { timeout: 15_000 });
    await member.keyboard.press('Control+z');
    await expect.poll(async () => (await mineOf(read, member))[0].x).toBe(x);
    expect((await mineOf(read, member))[0].object.content).toBe(content);
    await member.keyboard.press('Control+y');
    await expect.poll(async () => (await mineOf(read, member))[0].x).toBe(x + 1);
    expect((await mineOf(read, member))[0].object.content).toBe(content);
  } finally { await close(); }
});

test('undoing a move made while a cell was being saved keeps the other device’s words', async ({ browser, baseURL }) => {
  test.setTimeout(75_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await placeTable(member);
    await expect(privateTable(member)).toHaveCount(1);
    await expect.poll(async () => (await mineOf(read, member)).length).toBe(1);
    const write = await otherDevice(member);
    const [{ x, object: { content: empty } }] = await mineOf(read, member);
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await member.route('**/private-workshop', async route => { if (route.request().method() === 'POST') await held; await route.continue(); });
    const saving = member.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/private-workshop'));
    await privateTable(member).focus();
    await member.keyboard.press('Enter');
    await member.keyboard.press('Tab');
    await member.keyboard.type('Écrit ici');
    await member.keyboard.press('Escape');
    await saving;
    await privateTable(member).focus();
    await member.keyboard.press('ArrowRight');
    release();
    await expect.poll(async () => (await mineOf(read, member))[0].x).toBe(x + 1);
    const { content } = await write('Écrit ailleurs');
    expect(content).not.toBe(empty);
    await expect(privateTable(member)).toHaveAttribute('aria-label', /Écrit ailleurs, Écrit ici/u, { timeout: 15_000 });
    await member.keyboard.press('Control+z');
    await expect.poll(async () => (await mineOf(read, member))[0].x).toBe(x);
    expect((await mineOf(read, member))[0].object.content).toBe(content);
    // Annuler ensuite sa propre case ramène bien le tableau d’avant.
    await member.keyboard.press('Control+z');
    await expect.poll(async () => (await mineOf(read, member))[0].object.content).toBe(empty);
  } finally { await close(); }
});

test('a removed image whose content the server lost blocks nothing once restored', async ({ browser, baseURL }) => {
  test.setTimeout(75_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await bring(member, 'paste', ['colle.png']);
    await expect.poll(async () => (await mineOf(read, member)).length).toBe(1);
    await member.route('**/private-workshop/*', route => route.fulfill({ status: 404, json: { code: 'private_note_not_found', error: 'Post-it privé introuvable.' } }));
    const lost = member.waitForResponse(response => response.status() === 404 && response.url().includes('/private-workshop/'));
    await member.reload();
    await lost;
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await expect(async () => {
      await privateImage(member).focus({ timeout: 1000 });
      await member.keyboard.press('Delete');
      await expect(privateImage(member)).toHaveCount(0, { timeout: 1000 });
    }).toPass();
    await expect.poll(async () => (await mineOf(read, member)).length).toBe(0);
    await member.keyboard.press('Control+z');
    await expect(privateImage(member)).toHaveCount(1);
    await armTool(member, 'r');
    await drag(member, [300, 300], [420, 380]);
    await expect.poll(async () => (await mineOf(read, member)).map(({ object }) => object?.type), { timeout: 15_000 }).toEqual(['rect']);
  } finally { await close(); }
});

test('an image brought while the network is down is sent when it returns', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    let down = true;
    await member.route('**/private-workshop', route => down && route.request().method() === 'POST' ? route.abort('connectionfailed') : route.continue());
    await bring(member, 'paste', ['colle.png']);
    await expect(privateImage(member)).toHaveCount(1);
    expect(await mineOf(read, member)).toEqual([]);
    expect(await images(read, host)).toEqual([]);
    down = false;
    await expect.poll(async () => (await mineOf(read, member)).length, { timeout: 20_000 }).toBe(1);
    await expect(privateImage(member)).toHaveCount(1);
    await revealAll(host);
    await expect.poll(async () => (await images(read, host)).length).toBe(1);
  } finally { await close(); }
});

test('an image that never reached the round is handed back, and waits again when refused', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    let refuse = false;
    await member.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      const server = socket.connectToServer();
      socket.onMessage(message => {
        const { type, op } = JSON.parse(message.toString());
        if (refuse && type === 'op' && op.object?.type === 'image') socket.send(JSON.stringify({ type: 'error', opId: op.id, code: 'workshop_tool_restricted', message: 'L’animation a retiré cet outil.' }));
        else server.send(message);
      });
    });
    await member.reload();
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await member.route('**/private-workshop', route => route.request().method() === 'POST' ? route.abort('connectionfailed') : route.continue());
    await bring(member, 'paste', ['colle.png']);
    await expect(privateImage(member)).toHaveCount(1);
    await revealAll(host);
    await expect(button(member, 'Poser mon image')).toBeVisible();
    expect(await images(read, host)).toEqual([]);
    // Un clic sur le tableau ne pose rien : seul le bouton le fait.
    await member.mouse.click(200, 400);
    await member.keyboard.press('Escape');
    expect(await images(read, host)).toEqual([]);
    refuse = true;
    await button(member, 'Poser mon image').click();
    await expect(member.getByText('L’animation a retiré cet outil.')).toBeVisible();
    await expect(button(member, 'Poser mon image')).toBeVisible();
    refuse = false;
    await button(member, 'Poser mon image').click();
    await expect.poll(async () => (await images(read, host)).length).toBe(1);
    await expect(button(member, 'Poser mon image')).toHaveCount(0);
  } finally { await close(); }
});

test('a table is written cell by cell in private, then revealed where it was', async ({ browser, baseURL }) => {
  test.setTimeout(75_000);
  const { host, member, read, received, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    received.length = 0;
    await placeTable(member);
    await expect(privateTable(member)).toHaveCount(1);
    await member.keyboard.press('Escape');
    const box = await privateTable(member).boundingBox();
    await member.mouse.dblclick(box.x + 30, box.y + 20);
    const cell = member.getByRole('textbox', { name: /^Cellule/u });
    await expect(cell).toBeFocused();
    await member.keyboard.press('Control+a');
    await member.keyboard.type('Case réservée');
    await member.keyboard.press('Tab');
    await expect(cell).toBeFocused();
    await member.keyboard.press('Control+a');
    await member.keyboard.type('Suite réservée');
    await member.keyboard.press('Escape');
    await expect(cell).toHaveCount(0);
    const [note] = await mineOf(read, member);
    await expect(outlines(host)).toHaveCount(1);
    const content = async () => JSON.stringify(await read(member, `/private-workshop/${note.id}`));
    await expect.poll(content).toContain('Suite réservée');
    expect(await content()).toContain('Case réservée');
    expect(received.join('\n')).not.toMatch(/réservée|"table"/u);
    const refused = await host.request.get(`/api/boards/${new URL(host.url()).searchParams.get('board')}/private-workshop/${note.id}`);
    expect(refused.status()).toBe(404);

    await member.reload();
    await expect(privateTable(member)).toHaveCount(1);
    await expect(privateTable(member)).toHaveAttribute('aria-label', /Case réservée, Suite réservée/u);
    await revealAll(host);
    await expect.poll(async () => (await objectsOf(read, host, 'table')).length).toBe(1);
    const [table] = await objectsOf(read, host, 'table');
    expect(table.text).toContain('Case réservée');
    expect(table.text).toContain('Suite réservée');
    for (const side of ['x', 'y']) expect(Math.abs(table[side] - note[side])).toBeLessThanOrEqual(10);
  } finally { await close(); }
});

test('a table placed around the start of a round, or copied during it, becomes private', async ({ browser, baseURL }) => {
  test.setTimeout(75_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  const tables = async () => (await objectsOf(read, host, 'table')).length;
  try {
    const live = await delayLive(member);
    live.hold();
    await startRound(host);
    const known = live.waiting.length;
    await placeTable(member);
    await expect.poll(() => live.waiting.length).toBeGreaterThan(known);
    live.release();
    await expect(privateTable(member)).toHaveCount(1);
    await expect.poll(async () => (await mineOf(read, member)).length).toBe(1);
    expect(await tables()).toBe(0);
    await revealAll(host);
    await expect.poll(tables).toBe(1);

    // Le tableau révélé est choisi, copié, puis collé pendant une autre manche.
    await expect(bar(member)).toHaveCount(0);
    await expect(member.getByRole('heading', { name: 'Un tableau à remplir' })).toHaveCount(0);
    // Firefox et WebKit ne copient qu’avec le tableau au premier plan, comme après un clic.
    await member.getByTestId('board-canvas').focus();
    await member.keyboard.press('Escape');
    await member.keyboard.press('Control+a');
    await member.keyboard.press('Control+c');
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await member.keyboard.press('Control+v');
    await expect(privateTable(member)).toHaveCount(1);
    await expect.poll(async () => (await mineOf(read, member)).length).toBe(1);
    expect(await tables()).toBe(1);
    await revealAll(host);
    await expect.poll(tables).toBe(2);
  } finally { await close(); }
});

for (const [how, names] of [['paste', ['colle.png']], ['drop', ['a.png', 'b.png']]]) test(`${names.length} image(s) sent before the page learns about the round become private`, async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    const live = await delayLive(member);
    live.hold();
    await startRound(host);
    const known = live.waiting.length;
    await bring(member, how, names);
    await expect.poll(() => live.waiting.length).toBeGreaterThan(known);
    live.release();
    await expect(privateImage(member)).toHaveCount(names.length);
    await expect.poll(async () => (await mineOf(read, member)).length).toBe(names.length);
    expect(await images(read, host)).toEqual([]);
    await revealAll(host);
    await expect.poll(async () => (await images(read, host)).length).toBe(names.length);
  } finally { await close(); }
});

test('a drawing restored after its tool was removed stays on screen, and the next object is still saved', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await member.route('**/private-workshop', async route => {
      const sent = route.request().method() === 'POST' ? route.request().postDataJSON() : {};
      if (sent.object?.type === 'pen') return route.fulfill({ status: 403, json: { code: 'workshop_tool_restricted', error: 'L’animation a retiré cet outil.' } });
      return route.continue();
    });
    await armTool(member, 'p');
    await drag(member, [760, 500], [940, 600]);
    await expect(privateDrawing(member)).toHaveCount(1);
    await armTool(member, 'r');
    await drag(member, [500, 300], [640, 400]);
    await expect.poll(async () => (await read(member, '/private-workshop')).notes.map(note => note.object?.type)).toEqual(['rect']);
    await expect(privateDrawing(member)).toHaveAttribute('aria-label', 'Mon dessin privé, enregistrement en attente');
    await expect(privateShape(member)).toHaveCount(1);
  } finally { await close(); }
});

test('a phone reads its private drawing from the list and removes it there', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL, phone);
  try {
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await armTool(member, 'r');
    await member.touchscreen.tap(195, 420);
    await expect(privateShape(member)).toHaveCount(1);
    await expect.poll(async () => (await read(member, '/private-workshop')).notes.length).toBe(1);
    await member.keyboard.press('Escape');
    await button(bar(member), 'Mes objets en liste').click();
    const list = member.getByRole('list', { name: 'Mes objets privés' });
    await list.getByRole('textbox', { name: 'Texte de la forme 1' }).fill('Écrit au téléphone');
    await list.getByRole('textbox', { name: 'Texte de la forme 1' }).blur();
    await expect.poll(async () => (await read(member, '/private-workshop')).notes[0].text).toBe('Écrit au téléphone');
    expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await button(list, 'Supprimer la forme 1').click();
    await expect.poll(async () => (await read(member, '/private-workshop')).notes.length).toBe(0);
  } finally { await close(); }
});
