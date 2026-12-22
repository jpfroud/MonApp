import { expect, test } from '@playwright/test';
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
  await visit(browser, { objects: [first, second] }, async ({ guest, note, stage }) => {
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
    await expect.poll(async () => (await note(second.id)).text).toBe('Deux');
    expect(await note(first.id)).toEqual(first);
  });
});

test('with the reserved option, border, tags and format of a note change, undo and redo like for a member', async ({ browser }) => {
  const source = sticky('Une', -200, { tags: ['À revoir'], fill: '#bde9e1' });
  await visit(browser, { objects: [source, sticky('Deux', 40, { tags: ['Client'] })], v13Styles: true }, async ({ guest, note, stage }) => {
    await stage.click(-120, 0);
    await button(guest, 'Bordure du post-it').click();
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
    await button(guest, 'Réessayer l’enregistrement').tap();
    await expect(button(guest, 'Réessayer l’enregistrement')).toHaveCount(0);
    expect(new Set(writes.map(command => JSON.stringify(command))).size).toBe(1);
    const { revision } = await board.scene();
    expect(revision).toBe(lost.data.revision);
    expect((await note(source.id)).strokeWidth).toBe(2);
    await button(guest, 'Annuler (Ctrl+Z)').tap();
    await expect.poll(() => note(source.id)).toEqual(source);
  });
});
