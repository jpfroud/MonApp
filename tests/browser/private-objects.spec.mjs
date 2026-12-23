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
    await drag(member, [700, 260], [900, 380]);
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
    await button(host, 'Tout révéler').click();
    await button(host.getByRole('dialog', { name: 'Tout révéler ?' }), 'Révéler').click();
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
const kept = page => page.getByText('Les images se posent après le mode privé.', { exact: false });
const revealAll = async page => {
  await button(page, 'Tout révéler').click();
  await button(page.getByRole('dialog', { name: 'Tout révéler ?' }), 'Révéler').click();
};
const images = async (read, page) => (await read(page)).objects.filter(({ type }) => type === 'image');

for (const [size, name] of [[undefined, 'desktop'], [phone, 'phone']]) {
  test(`images brought during a round are never shown, and wait for its end: ${name}`, async ({ browser, baseURL }) => {
    test.setTimeout(75_000);
    const { host, member, read, received, close } = await twoPeople(browser, baseURL, size);
    try {
      await startRound(host);
      await expect(bar(member)).toBeVisible();
      received.length = 0;
      await bring(member, 'paste', ['colle.png']);
      await expect(kept(member)).toContainText('La vôtre est gardée');
      await bring(member, 'drop', ['a.png', 'b.png']);
      await expect(kept(member)).toContainText('Les vôtres sont gardées');
      const chooser = member.waitForEvent('filechooser');
      await member.locator('input[type=file][accept*="image/"][multiple]').last().evaluate(input => input.click());
      await (await chooser).setFiles({ name: 'choisie.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await expect(kept(member)).toContainText('La vôtre est gardée');
      expect(await images(read, host)).toEqual([]);
      expect(received.some(text => text.includes('data:image/'))).toBe(false);
      await expect(member.getByText('Vos 4 images attendent la fin du mode privé.')).toBeVisible();
      await expect(button(member, 'Poser mes images')).toHaveCount(0);

      await revealAll(host);
      await expect(bar(member)).toHaveCount(0);
      expect(await images(read, host)).toEqual([]);
      await expect(member.getByText('Vos 4 images attendaient la fin du mode privé.')).toBeVisible();
      // Un clic sur le tableau ne pose rien : seul le bouton le fait.
      await member.mouse.click(200, 400);
      await member.keyboard.press('Escape');
      expect(await images(read, host)).toEqual([]);
      await button(member, 'Poser mes images').click();
      await expect.poll(async () => (await images(read, host)).length).toBe(4);
    } finally { await close(); }
  });
}

test('an image refused once the round is over waits again instead of being lost', async ({ browser, baseURL }) => {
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
    await bring(member, 'paste', ['colle.png']);
    await expect(kept(member)).toBeVisible();
    await revealAll(host);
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

test('a table copied or placed around the start of a round waits for its end', async ({ browser, baseURL }) => {
  test.setTimeout(75_000);
  const { host, member, read, close } = await twoPeople(browser, baseURL);
  const tables = async () => (await read(host)).objects.filter(({ type }) => type === 'table').length;
  try {
    const waiting = [];
    let slow = false;
    await member.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      socket.connectToServer().onMessage(message => { if (slow) waiting.push(() => socket.send(message)); else socket.send(message); });
    });
    await member.reload();
    await expect(member.locator('#connection-status')).toContainText('En direct');
    const place = async () => {
      await button(member, 'Tableaux et zones').click();
      await member.getByRole('button', { name: /^Tableau(?! et)/u }).last().click();
    };
    slow = true;
    await startRound(host);
    const known = waiting.length;
    await place();
    await expect.poll(() => waiting.length).toBeGreaterThan(known);
    slow = false;
    for (const send of waiting.splice(0)) send();
    await expect(member.getByText('Les tableaux se posent après le mode privé.', { exact: false })).toContainText('Le vôtre est gardé');
    await expect(member.getByText('Votre tableau attend la fin du mode privé.')).toBeVisible();
    expect(await tables()).toBe(0);
    await revealAll(host);
    // Deux appuis de suite n’en posent qu’un.
    await button(member, 'Poser mon tableau').evaluate(element => { element.click(); element.click(); });
    await expect.poll(tables).toBe(1);

    // Le tableau posé est choisi, copié, puis collé pendant une autre manche.
    await member.keyboard.press('Escape');
    await member.keyboard.press('Control+a');
    await member.keyboard.press('Control+c');
    await startRound(host);
    await expect(bar(member)).toBeVisible();
    await member.keyboard.press('Control+v');
    await expect(member.getByText('Votre tableau attend la fin du mode privé.')).toBeVisible();
    expect(await tables()).toBe(1);
    await revealAll(host);
    await button(member, 'Poser mon tableau').click();
    await expect.poll(tables).toBe(2);
  } finally { await close(); }
});

for (const [how, names, place] of [['paste', ['colle.png'], 'Poser mon image'], ['drop', ['a.png', 'b.png'], 'Poser mes images']]) test(`${names.length} image(s) sent before the page learns about the round come back to their author`, async ({ browser, baseURL }) => {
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
    const known = waiting.length;
    await bring(member, how, names);
    await expect.poll(() => waiting.length).toBeGreaterThan(known);
    slow = false;
    for (const send of waiting.splice(0)) send();
    await expect(kept(member)).toContainText(names.length > 1 ? 'Les vôtres sont gardées' : 'La vôtre est gardée');
    expect(await images(read, host)).toEqual([]);
    await revealAll(host);
    await button(member, place).click();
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
