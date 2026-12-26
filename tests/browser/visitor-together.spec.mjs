import { expect, test } from '@playwright/test';
import { canvasStage, enterVisit, newId, visitorBoard, visitorCertificates, visitorNotesPath } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const note = (text, x, y, extra) => ({ id: newId(), type: 'sticky', text, x, y, w: 160, h: 160, color: '#fff1a5', ...extra });
const editor = page => page.getByTestId('canvas-text-editor');
const palette = page => page.getByRole('group', { name: 'Couleur du post-it', exact: true });
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

/** Un invité et une personne membre qui écrit au moment choisi par le parcours. */
async function together(browser, options, run) {
  const board = await visitorBoard(browser, options);
  try {
    const { address, id } = await board.link();
    const guest = await board.open();
    const writes = board.watchWrites(guest);
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const object = async objectId => (await board.scene()).objects.find(entry => entry.id === objectId);
    await run({ board, guest, writes, object, linkId: id, member: await board.member(), stage: await canvasStage(guest) });
  } finally { await board.close(); }
}

test('a note replaced while its text is open keeps the guest’s draft and leaves the new note alone', async ({ browser }) => {
  const first = note('Avant', -80, -80);
  await together(browser, { objects: [first] }, async ({ guest, writes, stage, object, member }) => {
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Control+a');
    await guest.keyboard.insertText('Ma phrase en cours');
    await member.replace({ ...first, text: 'Remplacée', x: -28 });
    await expect.poll(() => stage.painted(first.x + 200, -66)).toBe('#fff1a5');
    await guest.keyboard.press('Control+Enter');
    await expect(guest.getByLabel('Texte non enregistré')).toHaveValue('Ma phrase en cours');
    await expect(guest.getByRole('alert')).toBeVisible();
    expect(await object(first.id)).toMatchObject({ text: 'Remplacée', x: -28 });
    await button(guest, 'Fermer le brouillon').click();
    await expect(guest.getByLabel('Texte non enregistré')).toHaveCount(0);
    // La note remplacée reste utilisable, et rien n’a été écrit à son insu.
    expect(writes.filter(({ operations }) => operations?.some(({ expected }) => expected?.text === 'Remplacée'))).toEqual([]);
    await stage.dblclick(52, 0);
    await expect(editor(guest)).toHaveText('Remplacée');
  });
});

test('a colour being typed survives someone else’s change, and both results stay', async ({ browser }) => {
  const first = note('Commun', -80, -80);
  await together(browser, { objects: [first] }, async ({ guest, writes, stage, object, member }) => {
    await stage.click(0, 0);
    await button(guest, 'Couleur du post-it').click();
    // Un invité n’a pas de couleurs de compte : la saisie s’applique, elle ne s’ajoute pas à une liste.
    await expect(palette(guest).getByText('Mes couleurs', { exact: true })).toHaveCount(0);
    const custom = button(palette(guest), 'Couleur personnalisée');
    await custom.click();
    const field = palette(guest).getByRole('textbox');
    const apply = button(palette(guest), 'Appliquer');
    await field.fill('#ggg');
    await expect(apply).toBeDisabled();
    await field.fill('#345');
    await member.write(first.id, { fontWeight: 'bold' });
    await member.write(first.id, { x: -40, y: -80 });
    await expect.poll(() => stage.painted(first.x + 190, -66)).toBe('#fff1a5');
    await expect(field).toHaveValue('#345');
    await expect(field).toBeFocused();
    expect(writes).toEqual([]);
    await field.press('Enter');
    await expect.poll(() => object(first.id)).toMatchObject({ fill: '#334455', fontWeight: 'bold', x: -40 });
    // Choisir une couleur ferme le volet et rend le focus à sa commande, comme pour un membre.
    await expect(custom).toHaveCount(0);
    await expect(button(guest, 'Couleur du post-it')).toBeFocused();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].operations).toEqual([expect.objectContaining({ kind: 'update', objectId: first.id, patch: { fill: '#334455' } })]);

    // Sur le même réglage, le dernier choix l’emporte, comme entre membres ; l’annulation rend la valeur de l’autre personne.
    await member.write(first.id, { fill: '#f9c9d8' });
    await expect.poll(() => stage.painted(first.x + 190, -66)).toBe('#f9c9d8');
    await guest.keyboard.press('Enter');
    await button(palette(guest), 'Appliquer la couleur Menthe').press('Enter');
    await expect.poll(async () => (await object(first.id)).fill).toBe('#bde9e1');
    // Rechoisir la couleur actuelle n’écrit rien.
    const count = writes.length;
    await expect(button(guest, 'Couleur du post-it')).toBeFocused();
    await guest.keyboard.press('Enter');
    await button(palette(guest), 'Appliquer la couleur Menthe').press('Enter');
    await expect(palette(guest)).toHaveCount(0);
    await guest.keyboard.press('Control+z');
    await expect.poll(async () => (await object(first.id)).fill).toBe('#f9c9d8');
    await expect.poll(() => writes.length).toBe(count + 1);
  });
});

test('deleting a note someone just rewrote removes it for everyone, and undoing gives back their words', async ({ browser }) => {
  const [first, near] = [note('Avant', -80, -80), note('Voisine', 200, -80)];
  await together(browser, { objects: [first, near] }, async ({ board, guest, stage, object, member, linkId }) => {
    // Dans le champ, Suppr et Retour arrière ne touchent que le texte.
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Delete');
    await guest.keyboard.press('Backspace');
    await guest.keyboard.press('Escape');
    await guest.keyboard.press('Escape');
    expect(await object(first.id)).toBeTruthy();

    const held = board.holdNextWrite();
    await stage.click(0, 0);
    await guest.keyboard.press('Delete');
    await expect.poll(() => held.arrived).toBe(true);
    await member.write(first.id, { text: 'Réécrite entre-temps' });
    held.release();
    await expect.poll(() => object(first.id)).toBe(undefined);
    await expect(stage.canvas).toBeFocused();
    await guest.keyboard.press('Control+z');
    await expect.poll(async () => (await object(first.id))?.text).toBe('Réécrite entre-temps');
    await guest.keyboard.press('Control+Shift+z');
    await expect.poll(() => object(first.id)).toBe(undefined);

    // Lien retiré : la suppression figure dans l’historique des membres, qui peuvent encore la défaire.
    const { revision } = await board.scene();
    expect((await board.revoke(linkId)).status()).toBe(200);
    const deleted = await (await board.owner.request.get(`${board.boardPath}/history?kind=deleted`, { headers: board.headers })).json();
    expect(deleted.history).toEqual([expect.objectContaining({ objectId: first.id, revision, kind: 'delete', restorable: true })]);
    const { draftScope } = await board.scene();
    const restored = await board.owner.request.post(`${board.boardPath}/history/${revision}`, { headers: board.headers, data: { operationId: newId(), draftScope } });
    expect(restored.status()).toBe(200);
    expect(await object(first.id)).toMatchObject({ text: 'Réécrite entre-temps', x: first.x, y: first.y, color: first.color });
  });
});

test('a refused gesture says why and does not hold back the next one', async ({ browser }) => {
  const [first, second] = [note('Bientôt verrouillée', -300, -80), note('Libre', 140, -80)];
  await together(browser, { objects: [first, second] }, async ({ board, guest, writes, stage, object, member }) => {
    const held = board.holdNextWrite();
    await stage.drag([-220, 0], [-220, 120]);
    await expect.poll(() => held.arrived).toBe(true);
    await stage.click(220, 0);
    await button(guest, 'Couleur du post-it').click();
    await button(palette(guest), 'Appliquer la couleur Menthe').click();
    // Les gestes attendent leur tour : la couleur se voit déjà, mais ne part qu’après la réponse au déplacement.
    await expect.poll(() => stage.painted(second.x + 14, second.y + 14)).toBe('#bde9e1');
    await expect.poll(() => writes.length).toBe(1);
    await member.write(first.id, { locked: true });
    held.release();
    await expect.poll(async () => (await object(second.id)).fill).toBe('#bde9e1');
    await expect(guest.getByRole('alert')).toContainText('Cet objet est verrouillé.');
    expect(await object(first.id)).toMatchObject({ x: first.x, y: first.y, locked: true });
    await expect.poll(() => stage.painted(first.x + 14, first.y + 14)).toBe('#fff1a5');
  });
});

test('a label typed on a line that a member locks closes and stays available to copy', async ({ browser }) => {
  const [from, to] = [note('Départ', -300, -80), note('Arrivée', 140, -80)];
  const line = { id: newId(), type: 'connector', x: -220, y: 0, w: 440, h: 0, color: '#33404b', points: [{ x: 0, y: 0 }, { x: 440, y: 0 }],
    fromId: from.id, toId: to.id, lineAnchors: 'outline', lineEndArrow: 'arrow', text: 'avant' };
  await together(browser, { objects: [from, to, line] }, async ({ guest, writes, stage, object, member }) => {
    await stage.click(-100, 0);
    await guest.keyboard.press('Enter');
    await expect(editor(guest)).toBeFocused();
    await expect(editor(guest)).toHaveText('avant');
    await guest.keyboard.press('Control+a');
    await guest.keyboard.insertText('après validation');
    await member.write(line.id, { locked: true });
    await expect(editor(guest)).toHaveCount(0);
    await expect(guest.getByLabel('Texte non enregistré')).toHaveValue('après validation');
    expect(writes).toEqual([]);
    expect(await object(line.id)).toMatchObject({ text: 'avant', locked: true });
  });
});

test('an unavailable server keeps the gesture and sends it once the guest asks', async ({ browser }) => {
  const first = note('À déplacer', -80, -80);
  await together(browser, { objects: [first] }, async ({ board, guest, writes, stage, object }) => {
    let refusals = 0;
    board.hooks.intercept = (request, response) => {
      if (request.method !== 'POST' || request.url !== visitorNotesPath) return false;
      refusals++;
      response.writeHead(503, { 'Content-Type': 'application/json' });
      response.end('{"code":"unavailable"}');
      return true;
    };
    await stage.drag([0, 0], [120, 60]);
    const retry = button(guest, 'Réessayer l’enregistrement');
    await expect(retry).toBeVisible();
    await expect.poll(() => refusals).toBeGreaterThan(0);
    expect(await object(first.id)).toMatchObject({ x: first.x, y: first.y });
    // Ce que l’invité a fait reste affiché tant que l’enregistrement attend.
    await expect.poll(() => stage.painted(first.x + 134, first.y + 74)).toBe('#fff1a5');
    board.hooks.intercept = undefined;
    await retry.click();
    await expect.poll(() => object(first.id)).toMatchObject({ x: 40, y: -20 });
    await expect(retry).toHaveCount(0);
    expect(new Set(writes.map(({ id }) => id)).size).toBe(1);
    expect(new Set(writes.map(({ operations }) => JSON.stringify(operations))).size).toBe(1);
  });
});

test('a colour typed while a new note is being saved stays in its field, and is written once', async ({ browser }) => {
  await together(browser, {}, async ({ board, guest, writes, stage }) => {
    const held = board.holdNextWrite();
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await expect.poll(() => held.arrived).toBe(true);
    await button(guest, 'Couleur du post-it').click();
    await button(palette(guest), 'Couleur personnalisée').click();
    const field = palette(guest).getByRole('textbox');
    await field.fill('#228');
    held.release();
    await expect.poll(async () => (await board.scene()).objects.length).toBe(1);
    await expect(field).toHaveValue('#228');
    await expect(field).toBeFocused();
    await field.press('Enter');
    await expect.poll(async () => (await board.scene()).objects[0].fill).toBe('#222288');
    await expect.poll(() => writes.map(({ operations }) => operations.map(({ kind }) => kind))).toEqual([['create'], ['update']]);
  });
});

test('a link being drawn is dropped when its start disappears or when it ends during a cut, never when the cut is over', async ({ browser }) => {
  const [from, other, to] = [note('Départ', -300, -80), note('Autre départ', -300, 160), note('Arrivée', 140, -80)];
  await together(browser, { objects: [from, other, to] }, async ({ board, guest, writes, stage, member }) => {
    const lines = async () => (await board.scene()).objects.filter(({ type }) => type === 'connector');
    await stage.canvas.press('l');
    await stage.grab([-220, 0], [220, 0]);
    await expect.poll(() => stage.painted(7, 0)).not.toBe(0);
    await member.erase(from.id);
    await expect.poll(() => stage.painted(-286, -66)).toBe(0);
    await guest.mouse.up();
    await expect.poll(() => stage.painted(7, 0)).toBe(0);

    // L’outil reste en main, comme pour un membre. Relâché pendant une coupure, le tracé suivant ne s’enregistre pas et la page le dit.
    let down = true;
    board.hooks.intercept = (request, response) => {
      if (!down || request.url !== '/api/visitors/board') return false;
      response.statusCode = 503;
      response.end('{}');
      return true;
    };
    await stage.grab([-220, 240], [220, 0]);
    await expect.poll(() => stage.painted(0, 126)).not.toBe(0);
    board.liveSockets.at(-1).destroy();
    await expect(guest.getByText('Reconnexion…', { exact: true })).toBeAttached();
    await guest.mouse.up();
    await expect(guest.getByRole('alert')).toContainText('La synchronisation du tableau est en attente.');
    down = false;
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    await expect.poll(() => stage.painted(0, 126)).toBe(0);
    expect(writes).toEqual([]);
    expect(await lines()).toEqual([]);

    // Une coupure déjà réparée au moment de relâcher ne coûte rien.
    await stage.grab([-220, 240], [220, 0]);
    const opened = board.liveSockets.length;
    board.liveSockets.at(-1).destroy();
    await expect.poll(() => board.liveSockets.length).toBe(opened + 1);
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    await guest.mouse.up();
    await expect.poll(lines).toMatchObject([{ fromId: other.id, toId: to.id }]);
    await expect.poll(() => writes.length).toBe(1);
  });
});

test('a note replaced before its creation is confirmed belongs to the person who replaced it', async ({ browser }) => {
  await together(browser, {}, async ({ board, guest, writes, stage, member }) => {
    const held = board.holdNextReply();
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await expect.poll(() => held.saved).toBe(true);
    const [created] = (await board.scene()).objects;
    await button(guest, 'Couleur du post-it').click();
    await expect(palette(guest)).toBeVisible();
    const replaced = { id: created.id, type: 'sticky', text: 'Remplacée', x: created.x, y: created.y, w: created.w, h: created.h, color: '#bde9e1' };
    await member.replace(replaced);
    await expect.poll(() => stage.painted(created.x + 14, created.y + 14)).toBe('#bde9e1');
    held.release();
    await expect(button(guest, 'Annuler (Ctrl+Z)')).toBeEnabled();
    await guest.keyboard.press('Escape');
    await editor(guest).press('Escape');
    await expect(editor(guest)).toHaveCount(0);
    expect((await board.scene()).objects).toMatchObject([replaced]);
    await expect.poll(() => writes.length).toBe(1);
  });
});

test('undo and redo do not wait for the change of another person to load', async ({ browser }) => {
  const mine = note('Idée', -80, -80);
  await together(browser, { objects: [mine] }, async ({ board, guest, member, object, stage, writes }) => {
    const place = async () => (await object(mine.id)).x;
    await stage.drag([0, 0], [160, 0]);
    await expect.poll(place).toBe(80);
    await expect(button(guest, 'Annuler (Ctrl+Z)')).toBeEnabled();
    for (const [kind, act, x] of [['undo', () => guest.keyboard.press('Control+z'), -80],
      ['redo', () => button(guest, 'Rétablir (Ctrl+Maj+Z)').click(), 80]]) {
      const reading = board.holdNextRead();
      // Une étiquette demande de relire le tableau ; les autres créations arrivent en direct.
      await member.create(note('', 300, x, { color: '#cbdcfa', tags: ['Suivi'] }));
      await expect.poll(() => reading.arrived).toBe(true);
      await act();
      await expect.poll(() => writes.at(-1).kind).toBe(kind);
      await expect.poll(place).toBe(x);
      reading.release();
      await expect.poll(() => stage.painted(x + 14, -66)).toBe('#fff1a5');
      await expect(button(guest, kind === 'undo' ? 'Rétablir (Ctrl+Maj+Z)' : 'Annuler (Ctrl+Z)')).toBeEnabled();
    }
  });
});
