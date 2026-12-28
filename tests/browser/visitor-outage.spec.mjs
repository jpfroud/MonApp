import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { canvasStage, enterVisit, leaveVisit, newId, visitorBoard, visitorCertificates, visitorNotesPath, visitorTool } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const note = (text, x, y, extra) => ({ id: newId(), type: 'sticky', text, x, y, w: 160, h: 160, color: '#fff1a5', ...extra });
const editor = page => page.getByTestId('canvas-text-editor');
const lost = page => page.getByLabel('Texte non enregistré');
const live = page => page.getByText('En direct', { exact: true });
const isWrite = ({ method, url }) => method === 'POST' && url === visitorNotesPath;
const isRead = ({ method, url }) => method === 'GET' && url.startsWith('/api/visitors/board');
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function visiting(browser, options, run) {
  const board = await visitorBoard(browser, options);
  try {
    const { address } = await board.link(options.reading ? { role: 'read' } : undefined);
    const guest = await board.open();
    const writes = board.watchWrites(guest);
    await enterVisit(guest, address, { name: options.reading ? undefined : 'Ana' });
    await expect(live(guest)).toBeAttached();
    const object = async id => (await board.scene()).objects.find(entry => entry.id === id);
    const refuse = status => {
      const refusals = { count: 0 };
      board.hooks.intercept = (request, response) => {
        if (!isWrite(request)) return false;
        refusals.count++;
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end('{"code":"unavailable"}');
        return true;
      };
      return refusals;
    };
    /** Panne de réseau : plus aucune requête ne part, et la liaison en direct tombe. */
    const cut = async () => {
      await guest.context().setOffline(true);
      board.liveSockets.at(-1).destroy();
      await expect(live(guest)).toHaveCount(0);
    };
    await run({ board, guest, writes, object, refuse, cut, stage: await canvasStage(guest), member: options.reading ? undefined : await board.member() });
  } finally { await board.close(); }
}

test('a cut keeps what is being typed on a line, and nothing typed is lost', async ({ browser }) => {
  const line = { id: newId(), type: 'connector', x: -220, y: 0, w: 440, h: 0, color: '#33404b', points: [{ x: 0, y: 0 }, { x: 440, y: 0 }], text: 'avant' };
  await visiting(browser, { objects: [line] }, async ({ board, guest, writes, object, stage, cut }) => {
    await stage.click(-100, 0);
    await guest.keyboard.press('Enter');
    await expect(editor(guest)).toHaveText('avant');
    await guest.keyboard.press('Control+a');
    await guest.keyboard.insertText('écrit pendant la coupure');
    await cut();
    await guest.keyboard.press('Escape');
    await expect(editor(guest)).toHaveCount(0);
    await guest.context().setOffline(false);
    // Le texte est soit enregistré à la reprise, soit rendu à copier ; il ne disparaît jamais.
    await expect(live(guest)).toBeAttached({ timeout: 20_000 });
    await expect.poll(async () => (await object(line.id)).text === 'écrit pendant la coupure'
      || await lost(guest).count() > 0 && await lost(guest).inputValue() === 'écrit pendant la coupure').toBe(true);
    expect(new Set(writes.map(({ id }) => id)).size).toBeLessThanOrEqual(1);
    expect((await board.scene()).objects).toHaveLength(1);
  });
});

test('typing goes on through a short cut, in a note, a line and a table cell', async ({ browser }) => {
  const [first, aside] = [note('Avant', -400, -80), note('À côté', 400, 180)];
  let moves = 0;
  const line = { id: newId(), type: 'connector', x: -180, y: 150, w: 360, h: 0, color: '#33404b', points: [{ x: 0, y: 0 }, { x: 360, y: 0 }], text: 'lien' };
  const table = { id: newId(), type: 'table', x: 60, y: -120, w: 300, h: 120, text: serializeTableText([['a', 'b'], ['c', 'd']]) };
  await visiting(browser, { objects: [first, line, table, aside] }, async ({ board, guest, object, stage, member }) => {
    /** La liaison tombe au milieu d’une phrase et revient d’elle-même : la personne n’a rien remarqué, elle continue. */
    async function through(open, id, end) {
      await open();
      await guest.keyboard.press('ControlOrMeta+End');
      await guest.keyboard.type(' début');
      board.hooks.refuseLive = true;
      board.liveSockets.at(-1).destroy();
      await expect(live(guest)).toHaveCount(0);
      // Quelqu’un change le tableau : la page le relit sans attendre le retour de la liaison.
      const reread = guest.waitForResponse(response => response.url().includes('/api/visitors/board') && response.ok(), { timeout: 20_000 });
      await member.write(aside.id, { x: aside.x + ++moves });
      await reread;
      await guest.keyboard.type(' et suite');
      board.hooks.refuseLive = false;
      await expect(live(guest)).toBeAttached({ timeout: 20_000 });
      await guest.keyboard.type(' puis fin');
      await guest.keyboard.press(end);
      await expect.poll(async () => (await object(id)).text).toContain('début et suite puis fin');
      await expect(lost(guest)).toHaveCount(0);
    }
    await through(() => stage.dblclick(-320, 0), first.id, 'Escape');
    await stage.click(-100, 150);
    await through(() => guest.keyboard.press('Enter'), line.id, 'Escape');
    await stage.click(135, -90);
    await through(() => stage.dblclick(135, -90), table.id, 'Tab');
  });
});

test('a cell left during a cut gives its text back once, and the page asks before closing on unsaved words', async ({ browser }) => {
  const line = { id: newId(), type: 'connector', x: -400, y: 150, w: 360, h: 0, color: '#33404b', points: [{ x: 0, y: 0 }, { x: 360, y: 0 }], text: 'lien' };
  const table = { id: newId(), type: 'table', x: 60, y: -120, w: 300, h: 120, text: serializeTableText([['a', 'b'], ['c', 'd']]) };
  await visiting(browser, { objects: [line, table] }, async ({ board, guest, object, stage }) => {
    const warns = () => guest.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })));
    const cut = async () => {
      board.hooks.refuseLive = true;
      board.liveSockets.at(-1).destroy();
      await expect(live(guest)).toHaveCount(0);
    };
    const back = async () => {
      board.hooks.refuseLive = false;
      await expect(live(guest)).toBeAttached({ timeout: 20_000 });
    };
    // Étiquette de ligne : tapée avant la coupure, encore ouverte.
    await stage.click(-300, 150);
    await guest.keyboard.press('Enter');
    await guest.keyboard.press('ControlOrMeta+End');
    await guest.keyboard.type(' coupé');
    await cut();
    await expect.poll(warns).toBe(true);
    await back();
    await guest.keyboard.press('Escape');
    await expect.poll(async () => (await object(line.id)).text).toBe('lien coupé');
    await expect.poll(warns).toBe(false);

    const cell = guest.getByTestId('table-cell-editor');
    await stage.click(135, -90);
    await stage.dblclick(135, -90);
    await guest.keyboard.press('ControlOrMeta+End');
    await cut();
    await guest.keyboard.type(' début');
    await expect.poll(warns).toBe(true);
    await guest.keyboard.press('Tab');
    await expect(lost(guest)).toHaveValue('a début');
    // De retour dans la cellule : ce que le tableau porte vraiment, pas le texte rendu.
    await guest.keyboard.press('Shift+Tab');
    await expect(cell).toHaveValue('a');
    await back();
    await button(guest, 'Fermer le brouillon').click();
    await stage.dblclick(135, -90);
    await guest.keyboard.press('ControlOrMeta+End');
    await guest.keyboard.type(' revu');
    await guest.keyboard.press('Tab');
    await expect.poll(async () => (await object(table.id)).text).toContain('a revu');
    await expect(lost(guest)).toHaveCount(0);
  });
});

test('a slow network while reconnecting never says the link has expired', async ({ browser }) => {
  const board = await visitorBoard(browser, { objects: [note('Toujours là', -80, -80)] });
  try {
    const { address } = await board.link();
    const guest = await board.open({ serviceWorkers: 'block' });
    let slow = false;
    await guest.routeWebSocket(url => url.pathname === '/api/visitors/live', socket => {
      const server = socket.connectToServer(), late = slow ? 6_000 : 0;
      slow = false;
      socket.onMessage(message => { setTimeout(() => { try { server.send(message); } catch { /* liaison fermée */ } }, late); });
    });
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(live(guest)).toBeAttached();
    slow = true;
    board.liveSockets.at(-1).destroy();
    await expect(live(guest)).toHaveCount(0);
    await expect(live(guest)).toBeAttached({ timeout: 30_000 });
    await expect(guest.getByText(/^Votre accès a été fermé/u)).toHaveCount(0);
    await expect(guest.getByTestId('board-canvas')).toBeVisible();
  } finally { await board.close(); }
});

test('after a wrongly announced end, reloading brings the board back; a withdrawn link stays closed', async ({ browser }) => {
  const board = await visitorBoard(browser, { objects: [note('Toujours là', -80, -80)] });
  try {
    const { address, id } = await board.link();
    const guest = await board.open({ serviceWorkers: 'block' });
    // Ce qu’un serveur 1.0.0 ou 1.0.1 envoie à tort quand la page met trop longtemps à se présenter.
    let lying = false;
    await guest.routeWebSocket(url => url.pathname === '/api/visitors/live', socket => {
      if (lying) { socket.onMessage(() => { socket.send('{"type":"ended"}'); }); return; }
      const server = socket.connectToServer();
      socket.onMessage(message => server.send(message));
    });
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(live(guest)).toBeAttached();
    const closed = guest.getByText(/^Votre accès a été fermé/u);
    lying = true;
    board.liveSockets.at(-1).destroy();
    await expect(closed).toBeVisible({ timeout: 20_000 });
    lying = false;
    await guest.reload();
    await expect(live(guest)).toBeAttached();
    await expect(guest.getByTestId('board-canvas')).toBeVisible();

    // Lien vraiment retiré, liaison déjà tombée : ni le retour, ni un rechargement ne le rouvre.
    board.hooks.refuseLive = true;
    board.liveSockets.at(-1).destroy();
    expect((await board.revoke(id)).ok()).toBe(true);
    board.hooks.refuseLive = false;
    await expect(closed).toBeVisible({ timeout: 20_000 });
    await guest.reload();
    await expect(closed).toBeVisible();
    await expect(guest.getByTestId('board-canvas')).toHaveCount(0);
  } finally { await board.close(); }
});

test('a link withdrawn during a cut gives the text back and saves nothing', async ({ browser }) => {
  const first = note('Avant', -80, -80);
  const board = await visitorBoard(browser, { objects: [first] });
  try {
    const { address, id } = await board.link();
    const guest = await board.open();
    const writes = board.watchWrites(guest);
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(live(guest)).toBeAttached();
    const stage = await canvasStage(guest);
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('ControlOrMeta+End');
    board.hooks.refuseLive = true;
    await guest.context().setOffline(true);
    board.liveSockets.at(-1).destroy();
    await expect(live(guest)).toHaveCount(0);
    await guest.keyboard.type(' écrit sans liaison');
    expect((await board.revoke(id)).ok()).toBe(true);
    board.hooks.refuseLive = false;
    await guest.context().setOffline(false);
    await expect(guest.getByTestId('board-canvas')).toHaveCount(0, { timeout: 20_000 });
    await expect(lost(guest)).toHaveValue('Avant écrit sans liaison');
    expect(writes).toEqual([]);
    expect((await board.scene()).objects).toMatchObject([{ id: first.id, text: 'Avant' }]);
  } finally { await board.close(); }
});

test('a server that no longer offers the command gives the open text back', async ({ browser }) => {
  const first = note('Avant', -80, -80);
  await visiting(browser, { objects: [first] }, async ({ board, guest, writes, object, stage }) => {
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Control+a');
    await guest.keyboard.insertText('Une phrase à garder');
    // Un serveur plus ancien prend le relais : il ignore l’en-tête qui annonce les modifications.
    board.hooks.intercept = request => {
      delete request.headers['x-canevif-visitor-edits'];
      delete request.headersDistinct['x-canevif-visitor-edits'];
      return false;
    };
    board.liveSockets.at(-1).destroy();
    await expect(editor(guest)).toHaveCount(0);
    await expect(lost(guest)).toHaveValue('Une phrase à garder');
    expect(writes).toEqual([]);
    expect(await object(first.id)).toMatchObject({ text: 'Avant' });
    await expect(guest.getByTestId('board-canvas')).toBeVisible();
  });
});

test('an undo pressed while the last gesture is being refused never undoes the one before', async ({ browser }) => {
  const [first, second] = [note('Un', -300, -80), note('Deux', 100, -80)];
  await visiting(browser, { objects: [first, second] }, async ({ board, guest, writes, object, stage, member }) => {
    await stage.drag([-220, 0], [-220, 120]);
    await expect.poll(async () => (await object(first.id)).y).toBe(40);
    await expect.poll(() => stage.painted(-286, 54)).toBe('#fff1a5');
    const held = board.holdNextWrite();
    await stage.drag([180, 0], [180, 120]);
    await expect.poll(() => held.arrived).toBe(true);
    await member.write(second.id, { locked: true });
    await stage.canvas.press('Control+z');
    held.release();
    await expect(guest.getByText('Cet objet est verrouillé.', { exact: true })).toBeVisible();
    await expect.poll(() => stage.painted(114, -66)).toBe('#fff1a5');
    await expect.poll(() => writes.map(({ kind }) => kind)).toEqual(['edit', 'edit']);
    expect((await object(first.id)).y).toBe(40);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await object(first.id)).y).toBe(-80);
  });
});

test('clicking undo again and again during an outage undoes nothing more once it is over', async ({ browser }) => {
  const first = note('Un', -80, -80);
  await visiting(browser, { objects: [first] }, async ({ board, guest, writes, object, stage, refuse }) => {
    const place = async () => { const { x, y } = await object(first.id); return [x, y]; };
    await stage.drag([0, 0], [160, 0]);
    await expect.poll(place).toEqual([80, -80]);
    await stage.drag([160, 0], [160, 120]);
    await expect.poll(place).toEqual([80, 40]);
    const undo = button(guest, 'Annuler (Ctrl+Z)');
    await expect(undo).toBeEnabled();
    const refusals = refuse(503);
    await undo.click();
    await expect(button(guest, 'Réessayer l’enregistrement')).toBeVisible();
    for (let click = 0; click < 4; click++) await undo.click({ force: true });
    await expect.poll(() => refusals.count).toBeGreaterThan(0);
    board.hooks.intercept = undefined;
    // La page réessaie aussi d’elle-même : le bouton peut disparaître avant le clic, et le résultat est le même.
    await button(guest, 'Réessayer l’enregistrement').click({ timeout: 3_000 }).catch(() => {});
    await expect.poll(place).toEqual([80, -80]);
    await expect(button(guest, 'Réessayer l’enregistrement')).toHaveCount(0);
    expect(new Set(writes.filter(({ kind }) => kind === 'undo').map(({ id }) => id)).size).toBe(1);
    // Le geste suivant passe et l’historique reste juste.
    await undo.click();
    await expect.poll(place).toEqual([-80, -80]);
  });
});

test('closing the visit waits for the last gesture, then closes by itself', async ({ browser }) => {
  const first = note('Un', -80, -80);
  await visiting(browser, { objects: [first] }, async ({ board, guest, object, stage }) => {
    const held = board.holdNextWrite();
    await stage.drag([0, 0], [160, 0]);
    await expect.poll(() => held.arrived).toBe(true);
    await leaveVisit(guest);
    const dialog = guest.getByRole('dialog', { name: 'Fermer la visite', exact: true });
    await expect(dialog).toBeVisible();
    await button(dialog, 'Rester sur le tableau').click();
    await expect(dialog).toHaveCount(0);
    await leaveVisit(guest);
    await expect(dialog).toBeVisible();
    held.release();
    await expect(guest.getByTestId('board-canvas')).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    expect((await object(first.id)).x).toBe(80);
  });
});

test('the browser asks before leaving a page that still holds a gesture', async ({ browser }) => {
  const first = note('Un', -80, -80);
  await visiting(browser, { objects: [first] }, async ({ board, guest, object, stage }) => {
    const held = board.holdNextWrite();
    await stage.drag([0, 0], [160, 0]);
    await expect.poll(() => held.arrived).toBe(true);
    // Recharger et non fermer : WebKit ferme sans la question une page qui tarde un peu à répondre.
    const asked = guest.waitForEvent('dialog');
    await guest.evaluate(() => { setTimeout(() => window.location.reload()); });
    const dialog = await asked;
    expect(dialog.type()).toBe('beforeunload');
    await dialog.dismiss();
    held.release();
    await expect.poll(async () => (await object(first.id)).x).toBe(80);
    await expect(guest.getByTestId('board-canvas')).toBeVisible();
    // Le geste enregistré, plus rien ne retient la page.
    await expect.poll(() => guest.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
  });
});

test('a gesture that never passes can be given up, and the next one is saved', async ({ browser }) => {
  const [first, second] = [note('Un', -300, -80), note('Deux', 100, -80)];
  await visiting(browser, { objects: [first, second] }, async ({ board, guest, object, stage, refuse }) => {
    refuse(503);
    await stage.drag([-220, 0], [-220, 120]);
    const [retry, abandon] = ['Réessayer l’enregistrement', 'Abandonner cette modification'].map(name => button(guest, name));
    await expect(retry).toBeVisible();
    await expect.poll(async () => {
      if (await abandon.count()) return true;
      await retry.click();
      return false;
    }).toBe(true);
    board.hooks.intercept = undefined;
    await abandon.click();
    await expect(retry).toHaveCount(0);
    await expect.poll(() => stage.painted(-286, -66)).toBe('#fff1a5');
    await stage.drag([180, 0], [180, 120]);
    await expect.poll(async () => (await object(second.id)).y).toBe(40);
    expect((await object(first.id)).y).toBe(-80);
  });
});

test('a gesture made just after the tab comes back is saved', async ({ browser }) => {
  const first = note('Un', -80, -80);
  await visiting(browser, { objects: [first] }, async ({ guest, object, stage, member }) => {
    const hide = hidden => guest.evaluate(value => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await hide(true);
    await member.create(note('', 300, -240, { color: '#cbdcfa' }));
    await stage.drag([0, 0], [160, 0]);
    await expect.poll(async () => (await object(first.id)).x).toBe(80);
    await hide(false);
    await expect.poll(() => stage.painted(314, -226)).toBe('#cbdcfa');
    await stage.drag([160, 0], [160, 120]);
    await expect.poll(async () => (await object(first.id)).y).toBe(40);
  });
});

// L’autre écriture paraît en direct pendant la frappe, ou se croise avec celle de l’invité : même issue.
for (const crossing of [false, true]) test(`a cell someone else rewrote ${crossing ? 'meanwhile' : 'before'} keeps their text and gives the guest’s back`, async ({ browser }) => {
  const table = { id: newId(), type: 'table', x: -240, y: -80, w: 480, h: 160, text: serializeTableText([['A', 'B'], ['C', 'D']]) };
  await visiting(browser, { objects: [table] }, async ({ board, guest, object, stage, member }) => {
    await stage.click(-120, 40);
    await stage.dblclick(-120, 40);
    const cell = guest.getByRole('textbox', { name: 'Cellule A2', exact: true });
    await expect(cell).toBeFocused();
    await guest.keyboard.press('Control+a');
    await guest.keyboard.insertText('Le mien');
    const theirs = serializeTableText([['A', 'B'], ['Le leur', 'D']]);
    const rewrite = () => member.write(table.id, { text: theirs }, { expectedText: table.text });
    if (crossing) {
      const held = board.holdNextWrite();
      await guest.keyboard.press('Tab');
      await expect.poll(() => held.arrived).toBe(true);
      await rewrite();
      held.release();
    } else {
      await rewrite();
      // Cette note arrive après l’autre écriture, sur la même liaison.
      await member.create(note('', 300, -240, { color: '#cbdcfa' }));
      await expect.poll(() => stage.painted(314, -226)).toBe('#cbdcfa');
      await guest.keyboard.press('Tab');
    }
    await expect(lost(guest)).toHaveValue('Le mien');
    expect((await object(table.id)).text).toBe(theirs);
  });
});

test('a reader keeps the board through an outage and a busy server, then catches up', async ({ browser }) => {
  const first = note('Avant', -80, -80);
  await visiting(browser, { objects: [first], reading: true }, async ({ board, guest, stage }) => {
    const owner = await board.member();
    const [canvas, waiting] = [guest.getByTestId('board-canvas'), guest.getByText('La synchronisation du tableau est en attente.', { exact: true })];
    const refusals = { count: 0 };
    board.hooks.intercept = (request, response) => {
      if (!isRead(request)) return false;
      refusals.count++;
      response.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '2' });
      response.end('{"code":"rate_limited"}');
      return true;
    };
    // Une étiquette demande de relire le tableau ; les autres créations arrivent en direct.
    await owner.create(note('', 300, -80, { color: '#cbdcfa', tags: ['Suivi'] }));
    await expect(waiting).toBeVisible();
    await expect(canvas).toBeVisible();
    expect(await stage.painted(-66, -66)).toBe('#fff1a5');
    board.hooks.intercept = undefined;
    await expect.poll(() => stage.painted(314, -66)).toBe('#cbdcfa');
    await expect(waiting).toHaveCount(0);

    await guest.context().setOffline(true);
    board.liveSockets.at(-1).destroy();
    await expect(live(guest)).toHaveCount(0);
    await expect(canvas).toBeVisible();
    await owner.write(first.id, { color: '#8ce99a' });
    expect(await stage.painted(-66, -66)).toBe('#fff1a5');
    await guest.context().setOffline(false);
    await expect.poll(() => stage.painted(-66, -66), { timeout: 20_000 }).toBe('#8ce99a');
  });
});

test('an undo that would overfill the board says who can make room, and stays available', async ({ browser }) => {
  await visiting(browser, { objects: [note('', -80, -80)] }, async ({ board, guest, stage }) => {
    await stage.drag([0, 0], [240, 0]);
    await expect.poll(() => stage.painted(294, -66)).toBe('#fff1a5');
    await expect(button(guest, 'Annuler (Ctrl+Z)')).toBeEnabled();
    let refusals = 0;
    board.hooks.intercept = (request, response) => {
      if (!isWrite(request)) return false;
      refusals++;
      response.writeHead(409, { 'Content-Type': 'application/json' });
      response.end('{"code":"visitor_board_full"}');
      return true;
    };
    await stage.canvas.press('Control+z');
    await expect(guest.getByText(/Cette action pourra être reprise quand une autre personne aura supprimé du contenu\./u)).toBeVisible();
    expect(refusals).toBe(1);
    board.hooks.intercept = undefined;
    await expect(button(guest, 'Annuler (Ctrl+Z)')).toBeEnabled();
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await board.scene()).objects[0].x).toBe(-80);
  });
});

test('refused live connections do not make the page read the board at every attempt', async ({ browser }) => {
  await visiting(browser, { objects: [note('Un', -80, -80)] }, async ({ board, guest }) => {
    let reads = 0;
    board.hooks.intercept = request => {
      if (isRead(request)) reads++;
      return false;
    };
    board.hooks.refuseLive = true;
    const attempts = board.liveSockets.length;
    board.liveSockets.at(-1).destroy();
    await expect.poll(() => board.liveSockets.length - attempts).toBeGreaterThan(3);
    // Une lecture après la coupure, et au plus une lecture périodique.
    expect(reads).toBeLessThanOrEqual(2);
    board.hooks.refuseLive = false;
    await expect(live(guest)).toBeAttached({ timeout: 20_000 });
  });
});

test('a deletion that had to wait leaves what a member rewrote meanwhile, and says so; the last place given wins', async ({ browser }) => {
  const [rewritten, moved] = [note('Un', -300, -80), note('Deux', 100, -80)];
  await visiting(browser, { objects: [rewritten, moved] }, async ({ board, guest, object, stage, refuse, member }) => {
    const refusals = refuse(503);
    await stage.click(-220, 0);
    await guest.keyboard.press('Delete');
    await stage.drag([180, 0], [180, 120]);
    await expect.poll(() => refusals.count).toBeGreaterThan(0);
    await member.write(rewritten.id, { text: 'Récrit' }, { expectedText: 'Un' });
    await member.write(moved.id, { x: 140 });
    await guest.waitForTimeout(1600);
    board.hooks.intercept = undefined;
    const retry = button(guest, 'Réessayer l’enregistrement');
    if (await retry.count()) await retry.click();
    await expect(guest.getByText('Cet objet a changé depuis votre geste', { exact: false })).toBeVisible({ timeout: 15_000 });
    await expect(retry).toHaveCount(0, { timeout: 15_000 });
    await guest.waitForTimeout(500);
    expect([(await object(rewritten.id))?.text, (await object(moved.id)).y]).toEqual(['Récrit', 40]);
  });
});

test('two objects deleted together after a wait both stay when a member rewrote one, and the queue goes on', async ({ browser }) => {
  const [first, second, third] = [note('Un', -400, -80), note('Deux', -200, -80), note('Trois', 200, -80)];
  await visiting(browser, { objects: [first, second, third] }, async ({ board, guest, object, stage, refuse, member }) => {
    const refusals = refuse(503);
    await stage.click(-320, 0);
    await guest.keyboard.down('Shift');
    await stage.click(-120, 0);
    await guest.keyboard.up('Shift');
    await guest.keyboard.press('Delete');
    await stage.drag([280, 0], [280, 120]);
    await expect.poll(() => refusals.count).toBeGreaterThan(0);
    await member.write(first.id, { text: 'Récrit' }, { expectedText: 'Un' });
    await guest.waitForTimeout(1600);
    board.hooks.intercept = undefined;
    const retry = button(guest, 'Réessayer l’enregistrement');
    if (await retry.count()) await retry.click();
    await expect(guest.getByText('Rien n’a été modifié', { exact: false })).toBeVisible({ timeout: 15_000 });
    await expect.poll(async () => (await object(third.id)).y).toBe(40);
    expect([(await object(first.id))?.text, (await object(second.id))?.text]).toEqual(['Récrit', 'Deux']);
  });
});

test('an eraser stroke that had to wait never leaves the pieces beside a drawing a member recoloured', async ({ browser }) => {
  const stroke = { id: newId(), type: 'pen', x: -300, y: 0, w: 200, h: 0, color: '#33404b', strokeWidth: 6, points: [0, 50, 100, 150, 200].map(x => ({ x, y: 0 })) };
  await visiting(browser, { objects: [stroke] }, async ({ board, guest, stage, refuse, member }) => {
    await visitorTool(guest, 'draw').click();
    await guest.getByRole('toolbar', { name: 'Outils de dessin', exact: true }).getByRole('button', { name: /^Gomme/u }).click();
    const refusals = refuse(503);
    await stage.drag([-200, -60], [-200, 60]);
    await expect.poll(() => refusals.count).toBeGreaterThan(0);
    await member.write(stroke.id, { color: '#c0392b' });
    await guest.waitForTimeout(1600);
    board.hooks.intercept = undefined;
    const retry = button(guest, 'Réessayer l’enregistrement');
    if (await retry.count()) await retry.click();
    await expect(guest.getByText('Rien n’a été modifié', { exact: false })).toBeVisible({ timeout: 15_000 });
    await guest.waitForTimeout(500);
    expect((await board.scene()).objects.filter(({ type }) => type === 'pen').map(({ id, color }) => [id, color])).toEqual([[stroke.id, '#c0392b']]);
  });
});
