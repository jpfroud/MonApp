import { expect, test } from '@playwright/test';
import { canvasStage, enterVisit, fingerStroke, newId, phoneContext, placeVisitorNote, tapVisitorNote, visitorBoard, visitorCertificates, visitorTool } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const sticky = (text, x, y, extra) => ({ id: newId(), type: 'sticky', text, x, y, w: 160, h: 160, color: '#fff1a5', ...extra });
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function visit(browser, options, run) {
  const board = await visitorBoard(browser, options);
  try {
    const { address } = await board.link(options.link);
    const guest = await board.open(phoneContext);
    const writes = board.watchWrites(guest);
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const stage = await canvasStage(guest);
    const tap = async (x, y) => { const point = stage.at(x, y); await guest.touchscreen.tap(point.x, point.y); };
    await run({ board, guest, writes, stage, tap, objects: async () => (await board.scene()).objects });
  } finally { await board.close(); }
}

/** Chaque commande visible tient dans l’écran, sur une seule ligne, avec une cible d’au moins `size` pixels de haut. */
async function expectOneRow(bar, size) {
  const boxes = (await Promise.all((await bar.getByRole('button').all()).map(one => one.boundingBox()))).filter(Boolean);
  expect(boxes.length).toBeGreaterThan(1);
  for (const { height, width } of boxes) expect(Math.min(height, width)).toBeGreaterThanOrEqual(size);
  expect(new Set(boxes.map(({ y, height }) => Math.round(y + height / 2))).size).toBe(1);
}

test('on a phone the guest finds the member bars, picks a colour and undoes with a finger', async ({ browser }) => {
  const note = sticky('Une idée', -80, -140);
  await visit(browser, { objects: [note] }, async ({ guest, objects, stage, tap }) => {
    const tools = guest.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
    await expectOneRow(tools, 36);
    expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await tap(0, -60);
    const bar = guest.locator('.object-bar');
    await expect(bar).toBeVisible();
    await expectOneRow(bar, 38);
    for (const one of await bar.getByRole('button').all()) expect((await one.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await button(bar, 'Couleur du post-it').tap();
    const palette = guest.getByRole('group', { name: 'Couleur du post-it', exact: true });
    const mint = button(palette, 'Appliquer la couleur Menthe');
    const box = await mint.boundingBox();
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(36);
    await mint.tap();
    await expect.poll(async () => (await objects())[0].fill).toBe('#bde9e1');
    await guest.keyboard.press('Escape');
    await expect.poll(() => stage.painted(note.x + 14, note.y + 14)).toBe('#bde9e1');
    await button(guest, 'Annuler (Ctrl+Z)').tap();
    await expect.poll(async () => (await objects())[0].fill ?? null).toBeNull();
    // Les commandes qui ne tiennent pas dans la barre restent dans son menu.
    await tap(0, -60);
    await button(bar, 'Autres actions').tap();
    await guest.getByRole('menuitem', { name: /^Supprimer/u }).tap();
    await expect.poll(objects).toEqual([]);
    await button(guest, 'Annuler (Ctrl+Z)').tap();
    await expect.poll(objects).toEqual([note]);
  });
});

test('on a phone a guest writes notes with a finger: a tap elsewhere saves, a double tap reopens', async ({ browser }) => {
  await visit(browser, {}, async ({ guest, objects, stage, tap }) => {
    await placeVisitorNote(guest, { x: 60, y: 260 }, { touch: true });
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.insertText('Premier');
    await tap(100, 260);
    await expect(editor(guest)).toHaveCount(0);
    await expect.poll(async () => (await objects()).map(({ text }) => text)).toEqual(['Premier']);
    const [first] = await objects();
    await tapVisitorNote(guest, stage.at(first.x + first.w / 2, first.y + first.h / 2));
    await expect(editor(guest)).toHaveValue('Premier');
    await guest.keyboard.press('Control+End');
    await guest.keyboard.insertText(' jet');
    await tap(100, 260);
    await expect.poll(async () => (await objects())[0].text).toBe('Premier jet');
    await button(guest, 'Annuler (Ctrl+Z)').tap();
    await expect.poll(async () => (await objects())[0].text).toBe('Premier');
  });
});

test('on a phone the panels open above the tools, close with their own button, and drawing keeps one bar', async ({ browser }) => {
  await visit(browser, {}, async ({ guest, objects }) => {
    await visitorTool(guest, 'shapes').tap();
    const panel = guest.locator('.tool-panel');
    await expect(panel.getByRole('heading').first()).toBeVisible();
    const [sheet, tools] = await Promise.all([panel.boundingBox(), guest.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).boundingBox()]);
    expect(sheet.x).toBeGreaterThanOrEqual(0);
    expect(sheet.x + sheet.width).toBeLessThanOrEqual(390);
    expect(sheet.y + sheet.height).toBeLessThanOrEqual(tools.y + 1);
    await button(panel, 'Rectangle arrondi').tap();
    await expect.poll(async () => (await objects()).map(({ type }) => type)).toEqual(['rect']);
    await visitorTool(guest, 'sticky').tap();
    await panel.getByRole('button', { name: /^(Fermer|Quitter)/u }).first().tap();
    await expect(panel).toHaveCount(0);

    await visitorTool(guest, 'more').tap();
    await button(panel, 'Dessiner').tap();
    const bar = guest.getByRole('toolbar', { name: 'Outils de dessin', exact: true });
    await expect(bar).toBeVisible();
    await expect(guest.getByRole('toolbar', { name: 'Outils de tableau', exact: true })).toBeHidden();
    await fingerStroke(guest, [-120, 120], [80, 160]);
    await expect.poll(async () => (await objects()).filter(({ type }) => type === 'pen').length).toBe(1);
    await button(bar, 'Terminer le dessin').tap();
    await expect(guest.getByRole('toolbar', { name: 'Outils de tableau', exact: true })).toBeVisible();
  });
});
