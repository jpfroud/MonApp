import { expect, test } from '@playwright/test';
import { canvasStage, enterVisit, newId, visitorBoard, visitorCertificates, visitorTool } from './visitor-board.mjs';
import { visitorAddress } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const visitorBoardPath = '/api/visitors/board';
const note = (text, x, y, extra) => ({ id: newId(), type: 'sticky', text, x, y, w: 160, h: 160, color: '#fff1a5', ...extra });
const editor = page => page.getByTestId('canvas-text-editor');
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function withBoard(browser, options, run) {
  const board = await visitorBoard(browser, options);
  try { await run(board); } finally { await board.close(); }
}

test('a contribution link from the share dialog opens one visit on one live channel, with a clean address', async ({ browser }) => {
  await withBoard(browser, { objects: [note('Idée', -80, -80)] }, async board => {
    const { owner, origin } = board;
    await owner.goto(`/?board=${board.boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await owner.locator('#share-board').click();
    const share = owner.getByRole('dialog', { name: /^Partager « /u });
    const links = share.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    const access = links.getByRole('combobox');
    await expect(access).toHaveValue('none');
    await access.selectOption({ label: 'Peut modifier' });
    const link = visitorAddress(share, 'Lien de contribution');
    await expect(link).not.toBeEditable();
    const address = await link.inputValue();
    const { origin: destination, pathname, search, hash } = new URL(address);
    expect({ destination, pathname, search }).toEqual({ destination: origin, pathname: '/visiteur', search: '' });
    expect(hash).toMatch(/^#visiteur=[\w-]{43}&tableau=[\da-f-]{36}$/u);

    const guest = await board.open();
    const sockets = [];
    guest.on('websocket', socket => sockets.push(socket.url()));
    await guest.goto(address);
    await expect(button(guest, 'Entrer en visiteur')).toBeVisible();
    // L’accès disparaît de l’adresse avant tout échange, et rien n’est ouvert tant que la personne n’est pas entrée.
    await expect(guest).toHaveURL(`${origin}/visiteur`);
    expect(await guest.context().cookies(origin)).toEqual([]);
    expect((await guest.request.get(visitorBoardPath)).status()).toBe(401);
    await button(guest, 'Entrer en visiteur').click();
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const stage = await canvasStage(guest);
    await expect(stage.canvas).toBeFocused();
    await stage.dblclick(300, 0);
    await guest.keyboard.insertText('Première contribution');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await board.scene()).objects.map(({ text }) => text)).toEqual(['Idée', 'Première contribution']);
    expect(sockets).toEqual([`${origin.replace('https', 'wss')}/api/visitors/live`]);

    await guest.reload();
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    await expect.poll(() => stage.painted(300 - 66, -66)).toBe('#fff1a5');
    await expect(visitorTool(guest, 'sticky')).toBeEnabled();
    expect(sockets).toHaveLength(2);

    await access.selectOption({ label: 'Aucun accès' });
    await expect(links.getByText('Lien retiré.', { exact: true })).toBeVisible();
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible();
    expect((await guest.request.get(visitorBoardPath)).status()).toBe(401);
  });
});

test('changes arrive without reading the board again; a refusal, a lost batch or a cut costs one read', async ({ browser }) => {
  const first = note('Avant', -80, -80);
  await withBoard(browser, { objects: [first] }, async board => {
    const reads = [];
    let limited = false;
    board.hooks.intercept = (request, response) => {
      if (request.method !== 'GET' || !request.url.startsWith(visitorBoardPath)) return false;
      const channel = request.headers['x-monapp-visit-projection-channel'];
      reads.push({ channel, time: performance.now(), conditional: request.url.includes('version=') });
      if (!limited) return false;
      limited = false;
      response.writeHead(429, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Retry-After': '1' });
      response.end('{"code":"rate_limited"}');
      return true;
    };
    const guest = await board.open();
    const received = [];
    const sent = [];
    let corrupt = false;
    await guest.routeWebSocket('**/api/visitors/live', socket => {
      const server = socket.connectToServer();
      socket.onMessage(message => { sent.push(JSON.parse(message).type); server.send(message); });
      server.onMessage(message => {
        const frame = JSON.parse(message);
        received.push(frame);
        const broken = corrupt && frame.type === 'projection-delta';
        if (broken) corrupt = false;
        socket.send(broken ? JSON.stringify({ ...frame, fromRevision: frame.fromRevision - 1 }) : message);
      });
    });
    const { address, id } = await board.link();
    await enterVisit(guest, address);
    const count = type => sent.filter(entry => entry === type).length;
    await expect.poll(() => count('projection-base')).toBe(1);
    expect(reads.map(({ channel }) => Boolean(channel))).toEqual([false, true]);
    const stage = await canvasStage(guest);
    const member = await board.member();

    const corner = (x, y) => expect.poll(() => stage.painted(x + 14, y + 14)).toBe('#fff1a5');

    // Ce qu’une autre personne déplace ou écrit, puis ce que l’invité déplace : seul l’objet changé circule, et rien n’est relu.
    await member.write(first.id, { x: -80, y: -200 });
    await corner(-80, -200);
    await stage.drag([0, -120], [120, 60]);
    await expect.poll(async () => (await board.scene()).objects[0]).toMatchObject({ x: 40, y: -20 });
    await expect.poll(() => count('projection-applied')).toBe(2);
    const deltas = received.filter(({ type }) => type === 'projection-delta');
    expect(deltas.map(({ objects }) => objects.map(object => object.id))).toEqual([[first.id], [first.id]]);
    expect(deltas[1].fromRevision).toBe(deltas[0].revision);
    expect(reads).toHaveLength(2);

    // Une limite du serveur s’attend : ni le retour sur l’onglet ni le réseau ne la contournent.
    limited = true;
    expect((await board.owner.request.put(`${board.boardPath}/start-view`, { data: { x: 0, y: 0, zoom: 1.1 } })).status()).toBe(200);
    await expect.poll(() => reads.length).toBe(3);
    await expect(guest.getByRole('alert')).toContainText('La synchronisation du tableau est en attente.');
    await guest.evaluate(() => {
      for (const type of ['focus', 'online']) window.dispatchEvent(new Event(type));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(() => count('projection-base')).toBe(2);
    expect(reads).toHaveLength(4);
    expect(reads[3]).toMatchObject({ channel: reads[1].channel, conditional: false });
    expect(reads[3].time - reads[2].time).toBeGreaterThanOrEqual(950);

    // Un lot arrivé dans le désordre n’est pas appliqué : la page redemande l’état complet, une fois.
    corrupt = true;
    await member.write(first.id, { x: 160, y: 100 });
    await expect.poll(() => count('projection-base')).toBe(3);
    await corner(160, 100);
    expect(count('projection-applied')).toBe(2);
    expect(count('projection-refresh')).toBe(1);
    expect(reads).toHaveLength(5);

    board.liveSockets[0].destroy();
    await expect.poll(() => count('projection-base')).toBe(4);
    expect(reads.at(-1).channel).not.toBe(reads[1].channel);
    await corner(160, 100);
    expect((await board.revoke(id)).status()).toBe(200);
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible();
    expect((await guest.request.get(visitorBoardPath)).status()).toBe(401);
  });
});

test('everyone sees a guest’s gesture where it lands, and a read-only guest can only look', async ({ browser }) => {
  const [box, target, distant] = [note('Départ', -300, -80), note('Arrivée', 140, -80), note('Témoin', -300, 160, { color: '#cbdcfa' })];
  await withBoard(browser, { objects: [box, target, distant] }, async board => {
    const contribution = await board.link();
    const guest = await board.open();
    await enterVisit(guest, contribution.address, { name: 'Ana' });
    const second = await board.open();
    await enterVisit(second, contribution.address, { name: 'Léo' });
    await board.owner.goto(`/?board=${board.boardId}`);
    await expect(board.owner.locator('#connection-status')).toContainText('En direct');
    const mine = await canvasStage(guest);
    const others = [await canvasStage(second), await canvasStage(board.owner)];
    const everywhere = async (x, y, color) => { for (const stage of [mine, ...others]) await expect.poll(() => stage.painted(x, y)).toBe(color); };

    // Le connecteur se voit avant d’être lâché, bord à bord, sans rien enregistrer. Les points mesurés évitent ceux de la grille.
    const empty = 0;
    expect(await mine.painted(7, 0)).toBe(empty);
    await mine.canvas.press('l');
    await mine.grab([-220, 0], [220, 0]);
    await expect.poll(() => mine.painted(7, 0)).not.toBe(empty);
    expect((await board.scene()).objects).toHaveLength(3);
    await guest.mouse.up();
    const line = async () => (await board.scene()).objects.find(({ type }) => type === 'connector');
    await expect.poll(line).toMatchObject({ fromId: box.id, toId: target.id, lineAnchors: 'outline' });
    expect(await line()).not.toHaveProperty('createdRevision');
    const { stroke, color } = await line();
    const ink = stroke ?? color;
    await everywhere(7, 0, ink);

    // Une autre personne déplace l’arrivée : la ligne suit chez tout le monde et quitte son ancienne place.
    await others[0].drag([220, 0], [220, 240]);
    await expect.poll(async () => (await board.scene()).objects.find(({ id }) => id === target.id).y).toBe(160);
    await everywhere(0, 126, ink);
    await everywhere(107, 0, empty);
    await expect(button(guest, 'Annuler (Ctrl+Z)')).toBeEnabled();
    await guest.keyboard.press('Control+z');
    await everywhere(0, 126, empty);
    await guest.keyboard.press('Control+Shift+z');
    await everywhere(0, 126, ink);
    // Chacun n’annule que ses propres gestes.
    expect((await board.scene()).objects.find(({ id }) => id === target.id).y).toBe(160);

    expect((await board.revoke(contribution.id)).status()).toBe(200);
    await expect(mine.canvas).toHaveCount(0);
    const reading = await board.link({ role: 'read' });
    const reader = await board.open();
    const writes = board.watchWrites(reader);
    let reads = 0;
    reader.on('request', request => { if (new URL(request.url()).pathname === visitorBoardPath) reads++; });
    await enterVisit(reader, reading.address);
    const looks = await canvasStage(reader);
    await expect(reader.getByText('Lecture seule', { exact: true })).toBeVisible();
    await expect(reader.getByText('En direct', { exact: true })).toBeAttached();
    await expect.poll(() => looks.painted(0, 126)).toBe(ink);
    for (const tool of ['sticky', 'text', 'shapes', 'pen', 'more']) await expect(visitorTool(reader, tool)).toHaveCount(0);
    const before = await board.scene();
    await looks.canvas.press('n');
    await looks.click(-420, 200);
    await looks.dblclick(-420, 200);
    await looks.dblclick(-220, 0);
    await looks.click(-220, 240);
    // Ni une lettre sur l’objet choisi, ni un second clic n’ouvrent sa saisie.
    await reader.keyboard.press('a');
    await looks.click(-220, 240);
    await expect(button(reader, 'Couleur du post-it')).toHaveCount(0);
    await reader.keyboard.press('Delete');
    await looks.drag([-220, 240], [-120, 300]);
    await reader.keyboard.press('Control+v');
    await expect(editor(reader)).toHaveCount(0);
    expect(writes).toEqual([]);
    expect((await board.scene()).revision).toBe(before.revision);

    // En lecture seule aussi, un déplacement arrive en direct, sans relire le tableau ; une suppression coûte une lecture.
    const member = await board.member();
    await expect.poll(() => reads).toBe(2);
    await member.write(box.id, { x: -500, y: -80 });
    await expect.poll(() => looks.painted(-486, -66)).toBe('#fff1a5');
    expect(reads).toBe(2);
    await member.erase(distant.id);
    await expect.poll(() => looks.painted(-286, 174)).toBe(empty);
    expect(reads).toBe(3);

    // Retirer le lien ferme la page aussitôt.
    expect((await board.revoke(reading.id)).status()).toBe(200);
    await expect(reader.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible();
    await expect(looks.canvas).toHaveCount(0);
  });
});

test('a cut connection keeps what the guest is typing, then the saved text follows once the link is back', async ({ browser }) => {
  const kept = note('Avant la coupure', -80, -80);
  await withBoard(browser, { objects: [kept] }, async board => {
    const { address } = await board.link();
    const guest = await board.open();
    const writes = board.watchWrites(guest);
    await enterVisit(guest, address);
    const stage = await canvasStage(guest);
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Control+a');
    await guest.keyboard.insertText('Tapé pendant la coupure');
    await guest.context().setOffline(true);
    board.liveSockets[0].destroy();
    await expect(guest.getByText('Reconnexion…', { exact: true })).toBeAttached();
    await expect(editor(guest)).toHaveText('Tapé pendant la coupure');
    expect(writes).toEqual([]);
    await guest.context().setOffline(false);
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached({ timeout: 20_000 });
    await editor(guest).press('Control+Enter');
    await expect.poll(async () => (await board.scene()).objects[0].text).toBe('Tapé pendant la coupure');
  });
});

/** Pixels d’une couleur dans un rectangle du tableau : ombres et poignées n’y comptent pas. */
const inkIn = (stage, box, color) => stage.canvas.evaluate((element, { x, y, w, h, color }) => {
  const { width, height } = element.getBoundingClientRect();
  const scale = element.width / width;
  const { data } = element.getContext('2d').getImageData(Math.floor((width / 2 + x) * scale), Math.floor((height / 2 + y) * scale), Math.ceil(w * scale), Math.ceil(h * scale));
  let painted = 0;
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] === 255 && `#${[0, 1, 2].map(channel => data[index + channel].toString(16).padStart(2, '0')).join('')}` === color) painted++;
  }
  return painted;
}, { ...box, color });

test('a stroke and the style of a line reach every canvas, and each guest undoes only their own gestures', async ({ browser }) => {
  const [from, to] = [note('Départ', -300, -80), note('Arrivée', 140, 80)];
  await withBoard(browser, { objects: [from, to] }, async board => {
    const { address } = await board.link();
    const guest = await board.open();
    await enterVisit(guest, address, { name: 'Ana' });
    const second = await board.open();
    await enterVisit(second, address, { name: 'Léo' });
    await board.owner.goto(`/?board=${board.boardId}`);
    await expect(board.owner.locator('#connection-status')).toContainText('En direct');
    const mine = await canvasStage(guest);
    const others = [await canvasStage(second), await canvasStage(board.owner)];
    const saved = async type => (await board.scene()).objects.find(object => object.type === type);
    const ink = async type => { const { stroke, color } = await saved(type); return stroke ?? color; };
    let color;
    const everywhere = async (box, expected) => {
      for (const stage of [mine, ...others]) await expect.poll(async () => await inkIn(stage, box, color) > 0).toBe(expected);
    };

    await visitorTool(guest, 'draw').click();
    await mine.drag([-303, 307], [297, 307]);
    await expect.poll(async () => (await saved('pen'))?.points.length ?? 0).toBeGreaterThan(1);
    color = await ink('pen');
    const stroke = { x: 3, y: 304, w: 6, h: 6 };
    await everywhere(stroke, true);
    await expect(button(second, 'Annuler (Ctrl+Z)')).toBeDisabled();
    await guest.keyboard.press('Control+z');
    await everywhere(stroke, false);
    await guest.keyboard.press('Control+Shift+z');
    await everywhere(stroke, true);
    await button(guest.getByRole('toolbar', { name: 'Outils de dessin', exact: true }), 'Terminer le dessin').click();

    await mine.canvas.press('l');
    await mine.drag([-220, 0], [220, 160]);
    await expect.poll(() => saved('connector')).toMatchObject({ fromId: from.id, toId: to.id });
    color = await ink('connector');
    const choose = async (setting, choice) => {
      await button(guest, setting).click();
      await guest.getByRole('menu', { name: setting, exact: true }).getByRole('menuitemradio', { name: choice, exact: true }).click();
    };
    // Mesures loin des bords : la montée du trajet à angle droit, et de part et d’autre du trait à ses deux bouts.
    const [corner, start, finish] = [{ x: -3, y: 23, w: 6, h: 10 }, { x: -137, y: 3, w: 14, h: 8 }, { x: 123, y: 163, w: 14, h: 8 }];
    await everywhere(corner, true);
    await everywhere(start, false);
    await everywhere(finish, true);
    await choose('Départ du trait', 'Flèche');
    await everywhere(start, true);
    await choose('Arrivée du trait', 'Sans flèche');
    await everywhere(finish, false);
    await choose('Trajet', 'Courbe');
    await everywhere(corner, false);
    await expect.poll(() => saved('connector')).toMatchObject({ lineRoute: 'curve', lineStartArrow: 'arrow', lineEndArrow: 'none' });
    await second.reload();
    others[0] = await canvasStage(second);
    await everywhere(start, true);
    await everywhere(finish, false);
    await everywhere(corner, false);
    await guest.keyboard.press('Control+z');
    await everywhere(corner, true);
    expect(await saved('connector')).toMatchObject({ lineStartArrow: 'arrow', lineEndArrow: 'none' });
    await expect(button(second, 'Annuler (Ctrl+Z)')).toBeDisabled();
  });
});

test('on an earlier server a read-only page has no live link and still finds what changed', async ({ browser }) => {
  const idea = note('Idée', -80, -80);
  await withBoard(browser, { objects: [idea] }, async board => {
    // Un serveur antérieur ne connaît pas l’annonce de la page et n’ouvre pas le direct en lecture seule.
    board.hooks.intercept = request => {
      delete request.headersDistinct['x-monapp-visitor-edits'];
      return false;
    };
    const reader = await board.open();
    await enterVisit(reader, (await board.link({ role: 'read' })).address);
    const looks = await canvasStage(reader);
    await expect.poll(() => looks.painted(-66, -66)).toBe('#fff1a5');
    await (await board.member()).write(idea.id, { x: 200, y: -80 });
    await expect.poll(() => looks.painted(214, -66), { timeout: 15_000 }).toBe('#fff1a5');
    expect(board.liveSockets).toHaveLength(0);
    await expect(reader.locator('#connection-status')).toHaveCount(0);
  });
});

test('un lien retiré pendant que la page ouvre sa liaison la ferme aussitôt', async ({ browser }) => {
  await withBoard(browser, { objects: [note('Idée', -80, -80)] }, async board => {
    const guest = await board.open();
    const { address, id } = await board.link();
    let refuse;
    const retired = new Promise(resolve => { refuse = resolve; });
    // Le tableau est affiché, la liaison pas encore : le serveur la refusera.
    await guest.routeWebSocket('**/api/visitors/live', async socket => { await retired; await socket.close(); });
    await enterVisit(guest, address);
    await expect(guest.getByText('Reconnexion…', { exact: true })).toBeAttached();
    expect((await board.revoke(id)).status()).toBe(200);
    refuse();
    // Bien avant la relecture périodique, toutes les 10 secondes.
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible({ timeout: 4000 });
  });
});
