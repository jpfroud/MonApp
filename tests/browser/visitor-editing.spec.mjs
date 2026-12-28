import { expect, test } from '@playwright/test';
import { expectBoardFocused, openBoardHistory, openBoardSearch } from './support.mjs';
import { canvasStage, enterVisit, newId, visitorBoard, visitorCertificates, visitorTool } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const sticky = (text, x, y, extra) => ({ id: newId(), type: 'sticky', text, x, y, w: 160, h: 160, color: '#fff1a5', ...extra });
const editor = page => page.getByTestId('canvas-text-editor');
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

/** Un tableau ouvert par un invité, avec les gestes à la souris et la scène vue par les membres. */
async function visit(browser, options, run) {
  const board = await visitorBoard(browser, options);
  try {
    const { address, id } = await board.link(options.link);
    const guest = await board.open(options.context);
    const writes = board.watchWrites(guest);
    await enterVisit(guest, address, { name: options.name ?? 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const object = async objectId => (await board.scene()).objects.find(entry => entry.id === objectId);
    await run({ board, guest, writes, object, address, linkId: id, stage: await canvasStage(guest) });
  } finally { await board.close(); }
}

test('a guest writes, moves, colours and undoes without an account while a member follows', async ({ browser }) => {
  await visit(browser, {}, async ({ board, guest, writes, stage }) => {
    const { owner } = board;
    await expect(guest).toHaveURL(`${board.origin}/visiteur`);
    const cookies = await guest.context().cookies(board.origin);
    expect(cookies.map(({ name, secure, httpOnly, sameSite, path }) => ({ name, secure, httpOnly, sameSite, path })))
      .toEqual(['__Host-canevif_visitor', expect.stringMatching(/^__Host-canevif_visitor_[0-9a-f-]{36}$/u)]
        .map(name => ({ name, secure: true, httpOnly: true, sameSite: 'Strict', path: '/' })));
    expect(await (await guest.request.get('/api/auth/me')).json()).toEqual({ user: null });
    expect((await guest.request.get(board.boardPath)).status()).toBe(401);
    await owner.goto(`/?board=${board.boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');

    await stage.dblclick(-180, -90);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.insertText('Note rédigée sans compte');
    await guest.keyboard.press('Control+Enter');
    await expect(editor(guest)).toHaveCount(0);
    const list = (await openBoardSearch(owner)).locator('.outline-list');
    await expect(list.getByRole('button', { name: 'Note rédigée sans compte Post-it', exact: true })).toBeVisible();
    const notes = async () => (await board.scene()).objects;
    const [note] = await notes();
    expect(note).toMatchObject({ type: 'sticky', text: 'Note rédigée sans compte', x: -260, y: -170, w: 160, h: 160 });

    await stage.drag([-180, -90], [-58, -4]);
    const moved = { ...note, x: note.x + 122, y: note.y + 86 };
    await expect.poll(notes).toEqual([moved]);
    await expectBoardFocused(guest);
    await guest.keyboard.press('Control+z');
    await expect.poll(notes).toEqual([note]);
    await button(guest, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(notes).toEqual([moved]);
    await expect(button(guest, 'Rétablir (Ctrl+Maj+Z)')).toBeDisabled();

    // La couleur s’affiche avant la confirmation, puis le serveur et les membres ont la même.
    await button(guest, 'Couleur du post-it').click();
    const panel = guest.getByRole('group', { name: 'Couleur du post-it', exact: true });
    await button(panel, 'Appliquer la couleur Menthe').click();
    await expect.poll(async () => (await notes())[0].fill).toBe('#bde9e1');
    await expect.poll(() => stage.painted(moved.x + 14, moved.y + 14)).toBe('#bde9e1');
    expect(writes.every(({ kind }) => ['edit', 'undo', 'redo'].includes(kind))).toBe(true);

    await openBoardHistory(owner);
    const history = owner.getByRole('complementary', { name: 'Journal d’activité', exact: true });
    for (const action of ['a annulé une contribution', 'a rétabli une contribution']) {
      await expect(history.getByRole('listitem').filter({ hasText: action }).locator('strong')).toHaveText(/^Visiteur \S+$/u);
    }
  });
});

test('a guest shapes a connector twice by pulling its segments, and one undo takes back one gesture', async ({ browser }) => {
  const from = sticky('', -360, -120), to = sticky('', 160, 60);
  const line = { id: newId(), type: 'connector', x: -280, y: -40, w: 520, h: 180, points: [{ x: 0, y: 0 }, { x: 520, y: 180 }],
    fromId: from.id, toId: to.id, lineAnchors: 'outline', lineRoute: 'elbow', stroke: '#176a56', strokeWidth: 2.5 };
  await visit(browser, { objects: [from, to, line] }, async ({ stage, object, guest, writes }) => {
    const turns = async () => (await object(line.id)).handRoute?.turns?.length ?? 0;
    await stage.drag([-20, 40], [60, 40]);
    await expect.poll(turns).toBe(1);
    const first = (await object(line.id)).handRoute;
    await stage.drag([60, 40], [-90, 40]);
    await expect.poll(async () => JSON.stringify((await object(line.id)).handRoute)).not.toBe(JSON.stringify(first));
    expect(await object(line.id)).toMatchObject({ fromId: from.id, toId: to.id });
    expect(writes.filter(({ kind }) => kind === 'edit')).toHaveLength(2);
    await expectBoardFocused(guest);
    await guest.keyboard.press('Control+z');
    await expect.poll(async () => (await object(line.id)).handRoute).toEqual(first);
  });
});

for (const moment of ['typing', 'dragging', 'placing a note']) test(`withdrawing the link while a guest is ${moment} ends every right at once`, async ({ browser }) => {
  const note = sticky('Avant', -80, -80);
  await visit(browser, { objects: [note] }, async ({ board, guest, writes, stage, linkId }) => {
    const before = await board.scene();
    if (moment === 'typing') {
      await stage.dblclick(0, 0);
      await expect(editor(guest)).toBeFocused();
      await guest.keyboard.press('Control+a');
      await guest.keyboard.insertText('Pas encore enregistré');
    } else if (moment === 'dragging') await stage.grab([0, 0], [180, 90]);
    else {
      await visitorTool(guest, 'sticky').click();
      const { x, y, width, height } = await button(guest.locator('.tool-panel'), 'Post-it Jaune').boundingBox();
      const target = stage.at(260, 160);
      await guest.mouse.move(x + width / 2, y + height / 2);
      await guest.mouse.down();
      await guest.mouse.move(target.x, target.y, { steps: 5 });
    }
    expect((await board.revoke(linkId)).status()).toBe(200);
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible();
    await expect(stage.canvas).toHaveCount(0);
    await expect(guest.locator('.tool-panel')).toHaveCount(0);
    if (moment === 'typing') await expect(guest.getByLabel('Texte non enregistré')).toHaveValue('Pas encore enregistré');
    else await guest.mouse.up();
    expect((await guest.request.get('/api/visitors/board')).status()).toBe(401);
    const { revision, objects } = await board.scene();
    expect({ revision, objects }).toEqual({ revision: before.revision, objects: before.objects });
    expect(writes).toEqual([]);
  });
});

test('a lost reply is sent again with the same command and never duplicates the object', async ({ browser }) => {
  const model = sticky('Modèle', -80, -80);
  await visit(browser, { objects: [model] }, async ({ board, guest, writes, object, stage }) => {
    const member = await board.member();
    const lost = board.loseNextReply();
    await stage.click(0, 0);
    await guest.keyboard.press('Control+d');
    await expect.poll(() => lost.status).toBe(200);
    // Ce qu’une autre personne change pendant l’attente se voit et reste.
    await member.write(model.id, { fill: '#bde9e1' });
    await expect.poll(() => stage.painted(model.x + 14, model.y + 14)).toBe('#bde9e1');
    // La page renvoie la commande d’elle-même, sans attendre le bouton.
    await expect.poll(() => writes.length).toBeGreaterThan(1);
    await expect(button(guest, 'Réessayer l’enregistrement')).toHaveCount(0);
    expect(new Set(writes.map(command => JSON.stringify(command))).size).toBe(1);
    expect((await board.scene()).objects).toHaveLength(2);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await board.scene()).objects.length).toBe(1);
    expect((await object(model.id)).fill).toBe('#bde9e1');
  });
});

test('a guest and someone else changing the same object keep both gestures, and no text is overwritten', async ({ browser }) => {
  const note = sticky('Commun', -80, -80);
  await visit(browser, { objects: [note] }, async ({ board, guest, writes, stage, object, address }) => {
    const other = await board.open();
    await enterVisit(other, address, { name: 'Léo' });
    const theirs = await canvasStage(other);
    // Le déplacement part, mais la couleur de l’autre personne arrive avant lui.
    const held = board.holdNextWrite();
    await stage.drag([0, 0], [120, 60]);
    await expect.poll(() => held.arrived).toBe(true);
    await theirs.click(0, 0);
    await button(other, 'Couleur du post-it').click();
    await button(other.getByRole('group', { name: 'Couleur du post-it', exact: true }), 'Appliquer la couleur Menthe').click();
    await expect.poll(async () => (await object(note.id)).fill).toBe('#bde9e1');
    held.release();
    await expect.poll(async () => { const { x, y, fill } = await object(note.id); return { x, y, fill }; }).toEqual({ x: 40, y: -20, fill: '#bde9e1' });
    await expect.poll(() => stage.painted(note.x + 120 + 14, note.y + 60 + 14)).toBe('#bde9e1');

    await stage.dblclick(120, 60);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Control+a');
    await guest.keyboard.insertText('Ma version');
    await theirs.dblclick(120, 60);
    await expect(editor(other)).toBeFocused();
    await other.keyboard.press('Control+a');
    await other.keyboard.insertText('Leur version');
    await other.keyboard.press('Control+Enter');
    await expect.poll(async () => (await object(note.id)).text).toBe('Leur version');
    await guest.keyboard.press('Control+Enter');
    await expect(guest.getByLabel('Texte non enregistré')).toHaveValue('Ma version');
    await expect(guest.getByRole('alert')).toBeVisible();
    await expect.poll(() => writes.at(-1)?.operations?.[0]).toMatchObject({ kind: 'update', expected: { text: 'Commun' }, patch: { text: 'Ma version' } });
    expect((await object(note.id)).text).toBe('Leur version');
    await button(guest, 'Fermer le brouillon').click();
    await expect(guest.getByLabel('Texte non enregistré')).toHaveCount(0);
  });
});

test('a member’s lock stops the gesture in progress and closes the object to guests', async ({ browser }) => {
  const note = sticky('Décision', -80, -80);
  await visit(browser, { objects: [note, sticky('Libre', 200, -80)] }, async ({ board, guest, stage, object }) => {
    const { owner } = board;
    await owner.goto(`/?board=${board.boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const theirs = await canvasStage(owner);
    await theirs.click(0, 0);
    await stage.grab([0, 0], [150, 200]);
    await button(owner, 'Verrouiller le post-it').click();
    await expect.poll(async () => (await object(note.id)).locked).toBe(true);
    await guest.mouse.up();
    await expect.poll(async () => { const { x, y } = await object(note.id); return { x, y }; }).toEqual({ x: -80, y: -80 });
    await expect.poll(() => stage.painted(note.x + 14, note.y + 14)).toBe('#fff1a5');
    // Ni barre d’objet, ni suppression, ni saisie sur un objet verrouillé ; son voisin reste ouvert.
    await guest.keyboard.press('Escape');
    await stage.click(0, 0);
    await expect(button(guest, 'Couleur du post-it')).toHaveCount(0);
    await guest.keyboard.press('Delete');
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toHaveCount(0);
    await guest.keyboard.press('Escape');
    await stage.click(280, 0);
    await expect(button(guest, 'Couleur du post-it')).toBeVisible();
    expect(await object(note.id)).toMatchObject({ text: 'Décision', locked: true });

    // Un menu ouvert suit aussi le verrou : la suppression disparaît, la consultation reste.
    const free = (await board.scene()).objects.find(({ text }) => text === 'Libre');
    await guest.keyboard.press('Shift+F10');
    const menu = guest.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await expect(menu.getByRole('menuitem', { name: 'Supprimer', exact: true })).toBeVisible();
    await (await board.member()).write(free.id, { locked: true });
    await expect(menu.getByRole('menuitem', { name: 'Supprimer', exact: true })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: 'Zoomer sur la sélection', exact: true })).toBeVisible();
    await guest.keyboard.press('Escape');
    await expectBoardFocused(guest);
  });
});

test('a server without the general command leaves the board readable, says so, and receives no write', async ({ browser }) => {
  await visit(browser, { objects: [sticky('Une idée', -80, -80)] }, async ({ board, guest, writes, stage }) => {
    // Comme pendant une mise à jour en deux temps : la commande demandée par la page n’est pas annoncée en retour.
    board.hooks.intercept = request => { delete request.headersDistinct['x-canevif-visitor-edits']; return false; };
    await guest.reload();
    await expect(stage.canvas).toBeVisible();
    await expect(guest.getByRole('alert')).toHaveText('La modification n’est pas disponible pour le moment. Vous pouvez lire le tableau.');
    await expect(guest.getByText('Lecture seule', { exact: true })).toBeVisible();
    await expect(visitorTool(guest, 'hand')).toBeVisible();
    await expect(visitorTool(guest, 'sticky')).toHaveCount(0);
    await expect.poll(() => stage.painted(-60, -60)).toBe('#fff1a5');
    await stage.dblclick(0, 0);
    await stage.canvas.press('n');
    await stage.click(200, 200);
    await stage.canvas.press('Delete');
    await expect(editor(guest)).toHaveCount(0);
    await expect(guest.locator('.object-bar')).toHaveCount(0);
    expect(writes).toEqual([]);

    // La version suivante répond de nouveau : la même page retrouve ses outils.
    board.hooks.intercept = undefined;
    await guest.reload();
    await expect(visitorTool(guest, 'sticky')).toBeVisible();
  });
});

test('the selection menu opens from the keyboard without moving the view, and closes with the visit', async ({ browser }) => {
  const [chosen, mark] = [sticky('Choisie', -80, -80), sticky('Repère', -700, 240, { color: '#cbdcfa' })];
  await visit(browser, { objects: [chosen, mark] }, async ({ board, guest, writes, stage, linkId }) => {
    const menu = guest.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await stage.click(0, 0);
    await expect(button(guest, 'Couleur du post-it')).toBeVisible();
    // Espace maintenu : glisser déplace la vue, jamais un objet. L’objet choisi sort de l’écran.
    await guest.keyboard.down('Space');
    await stage.drag([-600, -300], [200, -300]);
    await guest.keyboard.up('Space');
    await expect.poll(() => stage.painted(114, 254)).toBe('#cbdcfa');
    await guest.keyboard.press('Shift+F10');
    await expect(menu.getByRole('menuitem', { name: 'Dupliquer', exact: true })).toBeVisible();
    expect(await stage.painted(114, 254)).toBe('#cbdcfa');
    await guest.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expectBoardFocused(guest);
    expect(await stage.painted(114, 254)).toBe('#cbdcfa');

    await stage.click(180, 320, { button: 'right' });
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    expect((await board.revoke(linkId)).status()).toBe(200);
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible();
    await expect(menu).toHaveCount(0);
    await expect(stage.canvas).toHaveCount(0);
    expect(writes).toEqual([]);
  });
});

test('a right reduced while a guest types gives the text back, keeps the board open in both tabs, and widens again without a reload', async ({ browser }) => {
  await visit(browser, {}, async ({ board, guest, linkId, stage }) => {
    const second = await guest.context().newPage();
    await second.goto('/visiteur');
    const pages = [guest, second];
    for (const page of pages) await expect(visitorTool(page, 'sticky')).toBeVisible();
    const loads = [];
    for (const page of pages) page.on('framenavigated', frame => { if (frame === page.mainFrame()) loads.push(frame.url()); });
    const change = async role => expect((await board.owner.request.patch(`${board.boardPath}/visitor-link/${linkId}`, { headers: board.headers, data: { role } })).status()).toBe(200);
    const notes = async () => (await board.scene()).objects;

    await stage.dblclick(-180, -90);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.insertText('Phrase en cours');
    // Le double-clic crée déjà la note : la compter avant sa réponse donnerait zéro.
    await expect.poll(async () => (await notes()).length).toBe(1);
    const before = (await notes()).length;
    await change('read');
    for (const page of pages) {
      await expect(page.getByText('Lecture seule', { exact: true })).toBeVisible();
      await expect(visitorTool(page, 'sticky')).toHaveCount(0);
      await expect(page.getByTestId('board-canvas')).toBeVisible();
    }
    await expect(editor(guest)).toHaveCount(0);
    await expect(guest.getByRole('textbox', { name: 'Texte non enregistré', exact: true })).toHaveValue('Phrase en cours');
    expect((await notes()).length).toBe(before);
    expect(JSON.stringify(await notes())).not.toContain('Phrase en cours');

    await change('contribute');
    await expect(guest.getByText('Vous pouvez maintenant modifier ce tableau. Les personnes présentes voient votre nom, votre vue et votre curseur.', { exact: true })).toBeVisible();
    for (const page of pages) await expect(visitorTool(page, 'sticky')).toBeVisible();
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    await stage.dblclick(180, 90);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.insertText('Phrase reprise');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => JSON.stringify(await notes())).toContain('Phrase reprise');
    expect(loads).toEqual([]);
  });
});

test('a gesture still on its way when the right is reduced is refused by the server, given back once, and never sent again', async ({ browser }) => {
  await visit(browser, {}, async ({ board, guest, writes, linkId, stage }) => {
    await stage.dblclick(-180, -90);
    await expect(editor(guest)).toBeFocused();
    const held = board.holdNextWrite();
    await guest.keyboard.insertText('Geste en route');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(() => held.arrived).toBe(true);
    const sent = writes.length;
    expect((await board.owner.request.patch(`${board.boardPath}/visitor-link/${linkId}`, { headers: board.headers, data: { role: 'read' } })).status()).toBe(200);
    held.release();
    await expect(guest.getByText('Lecture seule', { exact: true })).toBeVisible();
    await expect(guest.getByRole('textbox', { name: 'Texte non enregistré', exact: true })).toHaveValue('Geste en route');
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    expect(JSON.stringify((await board.scene()).objects)).not.toContain('Geste en route');
    // Une répétition du même envoi serait la preuve d’une boucle.
    expect(writes.length - sent).toBeLessThanOrEqual(1);
  });
});
