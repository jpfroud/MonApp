import { expect, test } from '@playwright/test';
import { expectBoardFocused } from './support.mjs';
import { canvasStage, enterVisit, newId, phoneContext, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const sticky = (text, x, extra) => ({ id: newId(), type: 'sticky', text, x, y: -80, w: 160, h: 160, color: '#fff1a5', ...extra });
const reserved = ['Bordure du post-it', 'Étiquettes du post-it', 'Changer de type'];
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function visit(browser, options, run) {
  const board = await visitorBoard(browser, options);
  try {
    const { address } = await board.link();
    const guest = await board.open(options.context);
    const writes = board.watchWrites(guest);
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const note = async id => (await board.scene()).objects.find(object => object.id === id);
    await run({ board, guest, writes, note, stage: await canvasStage(guest) });
  } finally { await board.close(); }
}

test('without the reserved option, an existing note offers neither border, nor tags, nor format', async ({ browser }) => {
  const [first, second] = [sticky('Une', -200, { tags: ['À revoir'] }), sticky('Deux', 40)];
  await visit(browser, { objects: [first, second] }, async ({ board, guest, note, stage }) => {
    await stage.click(-120, 0);
    await expect(button(guest, 'Couleur du post-it')).toBeVisible();
    for (const name of reserved) await expect(button(guest, name)).toHaveCount(0);
    await guest.keyboard.down('Shift');
    await stage.click(120, 0);
    await guest.keyboard.up('Shift');
    await expect(button(guest, 'Couleur des post-it')).toBeVisible();
    for (const name of ['Bordure des post-it', 'Étiquettes de la sélection', 'Changer de type']) await expect(button(guest, name)).toHaveCount(0);
    // Le format d’un post-it neuf se choisit à la création, sans cette option.
    await guest.keyboard.press('Escape');
    await stage.click(300, 260);
    await guest.locator('[data-tool="sticky"]').click();
    const panel = guest.locator('.tool-panel');
    await panel.getByText('Rond', { exact: true }).click();
    await panel.getByRole('button', { name: /^Post-it Jaune/u }).click();
    await guest.keyboard.insertText('Rond');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await board.scene()).objects.filter(({ id }) => id !== first.id && id !== second.id)
      .map(({ type, shape, text }) => ({ type, shape, text }))).toEqual([{ type: 'sticky', shape: 'ellipse', text: 'Rond' }]);
    expect(await note(first.id)).toEqual(first);
    expect(await note(second.id)).toEqual(second);
  });
});

test('with the reserved option, border, tags and format of a note change, undo and redo like for a member', async ({ browser }) => {
  const source = sticky('Une', -200, { tags: ['À revoir'], fill: '#bde9e1' });
  await visit(browser, { objects: [source, sticky('Deux', 40, { tags: ['Client'] })], v13Styles: true }, async ({ guest, note, stage }) => {
    await stage.click(-120, 0);
    await button(guest, 'Bordure du post-it').click();
    await expect.poll(async () => (await note(source.id)).strokeWidth).toBe(2);
    // Masquer la bordure s’annule aussi : la largeur précédente revient.
    await button(guest, 'Bordure du post-it').click();
    await expect.poll(async () => (await note(source.id)).strokeWidth).toBe(0);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await note(source.id)).strokeWidth).toBe(2);
    const bordered = await note(source.id);
    await button(guest, 'Étiquettes du post-it').click();
    const tags = guest.getByRole('group', { name: 'Étiquettes du post-it', exact: true });
    await tags.getByRole('combobox').or(tags.getByRole('textbox')).first().fill('Priorité');
    await guest.keyboard.press('Enter');
    await expect.poll(async () => (await note(source.id)).tags).toEqual(['À revoir', 'Priorité']);
    await guest.keyboard.press('Escape');
    await button(guest, 'Changer de type').click();
    await guest.getByRole('menuitemradio', { name: 'Post-it rond', exact: true }).click();
    await expect.poll(async () => (await note(source.id)).shape).toBe('ellipse');
    const round = await note(source.id);
    expect(round).toMatchObject({ text: 'Une', fill: '#bde9e1', strokeWidth: 2, tags: ['À revoir', 'Priorité'] });

    // Trois gestes, trois annulations, dans l’ordre ; les champs absents au départ redeviennent absents.
    for (const expected of [{ ...bordered, tags: ['À revoir', 'Priorité'] }, bordered, source]) {
      await stage.canvas.press('Control+z');
      await expect.poll(() => note(source.id)).toEqual(expected);
    }
    for (const _ of [1, 2, 3]) await stage.canvas.press('Control+Shift+z');
    await expect.poll(() => note(source.id)).toEqual(round);
  });
});

test('a lost reply on a reserved field is sent again unchanged, on a phone too', async ({ browser }) => {
  const source = sticky('Une', -80);
  await visit(browser, { objects: [source], v13Styles: true, context: phoneContext }, async ({ board, guest, note, stage, writes }) => {
    const { x, y } = stage.at(0, 0);
    await guest.touchscreen.tap(x, y);
    const border = button(guest, 'Bordure du post-it');
    await border.scrollIntoViewIfNeeded();
    const box = await border.boundingBox();
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(38);
    const lost = board.loseNextReply();
    await border.tap();
    await expect.poll(() => lost.status).toBe(200);
    await expect.poll(() => writes.length).toBeGreaterThan(1);
    await expect(button(guest, 'Réessayer l’enregistrement')).toHaveCount(0);
    expect(new Set(writes.map(command => JSON.stringify(command))).size).toBe(1);
    const { revision } = await board.scene();
    expect(revision).toBe(lost.data.revision);
    expect((await note(source.id)).strokeWidth).toBe(2);
    await button(guest, 'Annuler (Ctrl+Z)').tap();
    await expect.poll(() => note(source.id)).toEqual(source);
  });
});

test('a tag someone else adds at the same moment stays, and the same tag in another case adds nothing', async ({ browser }) => {
  const source = sticky('Une', -200, { tags: ['À revoir'] });
  await visit(browser, { objects: [source, sticky('Deux', 40, { tags: ['Client'] })], v13Styles: true }, async ({ board, guest, note, writes, stage }) => {
    const member = await board.member();
    await stage.click(-120, 0);
    const open = button(guest, 'Étiquettes du post-it');
    await open.click();
    const field = guest.getByRole('group', { name: 'Étiquettes du post-it', exact: true }).getByRole('textbox');
    await expect(field).toBeFocused();
    const held = board.holdNextWrite();
    await field.fill('Priorité');
    await field.press('Enter');
    await expect.poll(() => held.arrived).toBe(true);
    await member.write(source.id, { tags: ['À revoir', 'Urgent'] }, { expectedTags: ['À revoir'] });
    held.release();
    await expect.poll(async () => (await note(source.id)).tags).toEqual(['À revoir', 'Urgent', 'Priorité']);
    await expect(field).toHaveValue('');

    const count = writes.length;
    await field.fill('PRIORITÉ');
    await field.press('Enter');
    await expect(field).toHaveValue('');
    // Ouvert à la souris, le panneau rend le clavier au tableau.
    await guest.keyboard.press('Escape');
    await expect(field).toHaveCount(0);
    await expectBoardFocused(guest);
    await expect.poll(() => writes.length).toBe(count);
    // Annuler rend la liste d’avant ce geste, sans l’étiquette de l’invité.
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await note(source.id)).tags).toEqual(['À revoir', 'Urgent']);

    // Une étiquette déjà employée sur le tableau se reprend d’un clic sur une autre note.
    await stage.click(120, 0);
    await open.click();
    const known = button(guest.getByRole('group', { name: 'Étiquettes du post-it', exact: true }), 'Urgent');
    await expect(known).toHaveAttribute('aria-pressed', 'false');
    await known.click();
    const other = async () => (await board.scene()).objects.find(({ text }) => text === 'Deux').tags;
    await expect.poll(other).toEqual(['Client', 'Urgent']);
    // Retirer la première puis annuler rend les étiquettes dans leur ordre.
    await button(guest.getByRole('group', { name: 'Étiquettes du post-it', exact: true }), 'Client').click();
    await expect.poll(other).toEqual(['Urgent']);
    await guest.keyboard.press('Escape');
    await stage.canvas.press('Control+z');
    await expect.poll(other).toEqual(['Client', 'Urgent']);
  });
});

test('the reserved settings follow the server during a visit, and an unconfirmed gesture is still resolved', async ({ browser }) => {
  const source = sticky('Une', -80);
  await visit(browser, { objects: [source] }, async ({ board, guest, note, writes, stage }) => {
    const border = button(guest, 'Bordure du post-it');
    await stage.click(0, 0);
    await expect(button(guest, 'Couleur du post-it')).toBeVisible();
    await expect(border).toHaveCount(0);
    // Une autre version prend le relais : les réglages arrivent sans recharger la page.
    board.switchServer({ v13Styles: true });
    await expect(border).toBeVisible({ timeout: 20_000 });
    const lost = board.loseNextReply();
    await border.click();
    await expect.poll(() => lost.status).toBe(200);
    board.switchServer({ v13Styles: false });
    await expect(border).toHaveCount(0, { timeout: 20_000 });
    // La reprise part seule avec la nouvelle liaison, identique : le serveur reconnaît le geste déjà enregistré.
    await expect.poll(() => writes.length).toBe(2);
    await expect(button(guest, 'Réessayer l’enregistrement')).toHaveCount(0);
    expect(new Set(writes.map(command => JSON.stringify(command))).size).toBe(1);
    expect((await board.scene()).revision).toBe(lost.data.revision);
    expect((await note(source.id)).strokeWidth).toBe(2);
    await stage.canvas.press('Control+z');
    await expect.poll(() => note(source.id)).toEqual(source);
    await stage.canvas.press('Control+Shift+z');
    await expect.poll(async () => (await note(source.id)).strokeWidth).toBe(2);
  });
});

test('a guest sees the colour of each tag as it changes, and leaves the list of the board to its members', async ({ browser }) => {
  const source = sticky('Une', -200, { tags: ['Client'] });
  await visit(browser, { objects: [source, sticky('Deux', 40)], v13Styles: true }, async ({ board, guest, note, stage }) => {
    // La puce se peint en bas à gauche du post-it, avant le nom.
    const chip = () => stage.painted(source.x + 16, source.y + source.h - 17);
    const member = await board.member();
    const blue = { label: 'Client', color: '#2563eb' };
    await member.write(source.id, { tags: ['Client'] }, { expectedTags: ['Client'], boardTags: { expected: [{ label: 'Client' }], next: [blue] } });
    await expect.poll(chip).toBe(blue.color);

    await stage.click(120, 0);
    await button(guest, 'Étiquettes du post-it').click();
    const panel = guest.getByRole('group', { name: 'Étiquettes du post-it', exact: true });
    const known = button(panel, 'Client');
    await expect(known.locator('.tag-chip')).toHaveCSS('background-color', 'rgb(37, 99, 235)');
    await expect(panel.getByRole('button', { name: /^(Couleur de l’étiquette|Modifier ou supprimer)/u })).toHaveCount(0);
    await known.click();
    const other = async () => (await board.scene()).objects.find(({ text }) => text === 'Deux');
    await expect.poll(async () => (await other()).tags).toEqual(['Client']);
    await expect.poll(() => stage.painted(40 + 16, source.y + source.h - 17)).toBe(blue.color);

    const green = { label: 'Client', color: '#15803d' };
    await member.write(source.id, { tags: ['Client'] }, { expectedTags: ['Client'], boardTags: { expected: [blue], next: [green] } });
    await expect.poll(chip).toBe(green.color);
    await expect(known.locator('.tag-chip')).toHaveCSS('background-color', 'rgb(21, 128, 61)');
    expect((await note(source.id)).tags).toEqual(['Client']);
  });
});

test('la taille « Auto » d’une forme se rend aussi depuis un lien invité', async ({ browser }) => {
  const shape = { id: newId(), type: 'rect', shape: 'rounded-rectangle', text: 'Forme', x: -100, y: -60, w: 200, h: 120, fontSize: 40, fill: '#ffffff' };
  await visit(browser, { objects: [shape] }, async ({ guest, note, stage }) => {
    await stage.click(0, 40);
    const field = guest.getByRole('spinbutton', { name: 'Taille du texte', exact: true });
    await expect(field).toHaveValue('40');
    await field.click();
    await guest.getByRole('menuitemradio', { name: 'Ajuster automatiquement la taille du texte', exact: true }).click();
    await expect.poll(async () => (await note(shape.id)).fontSize).toBe(undefined);
    await expect(field).toHaveAttribute('placeholder', 'Auto');
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await note(shape.id)).fontSize).toBe(40);
  });
});
