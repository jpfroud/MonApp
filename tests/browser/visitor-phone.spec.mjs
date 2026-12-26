import { expect, test } from '@playwright/test';
import { canvasStage, enterVisit, fingerStroke, newId, phoneContext, placeVisitorNote, tapVisitorNote, visitorBoard, visitorCertificates, visitorTool } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const sticky = (text, x, y, extra) => ({ id: newId(), type: 'sticky', text, x, y, w: 160, h: 160, color: '#fff1a5', ...extra });
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function visit(browser, options, run) {
  const board = await visitorBoard(browser, options);
  try {
    const { address } = await board.link(options.link);
    const guest = await board.open({ ...phoneContext, ...options.phone });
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
    await tap(0, -60);
    const bar = guest.locator('.object-bar');
    // Du plus étroit au plus large des téléphones courants, les deux barres tiennent chacune sur une ligne.
    for (const width of [360, 412, 390]) {
      await guest.setViewportSize({ width, height: 844 });
      await expect(bar).toBeVisible();
      await expect(async () => {
        await expectOneRow(tools, 36);
        await expectOneRow(bar, 38);
        expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }).toPass();
    }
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
    await visitorTool(guest, 'more').tap();
    await expect(button(panel, 'Tableaux et zones')).toBeVisible();
    await panel.getByRole('button', { name: /^(Fermer|Quitter)/u }).first().tap();
    await expect(panel).toHaveCount(0);

    await visitorTool(guest, 'draw').tap();
    const bar = guest.getByRole('toolbar', { name: 'Outils de dessin', exact: true });
    await expect(bar).toBeVisible();
    await expect(guest.getByRole('toolbar', { name: 'Outils de tableau', exact: true })).toBeHidden();
    await fingerStroke(guest, [-120, 120], [80, 160]);
    await expect.poll(async () => (await objects()).filter(({ type }) => type === 'pen').length).toBe(1);
    await button(bar, 'Terminer le dessin').tap();
    await expect(guest.getByRole('toolbar', { name: 'Outils de tableau', exact: true })).toBeVisible();
  });
});

test('on a phone touching the note tool writes at once, and a long press opens the colours', async ({ browser }) => {
  // Sous Firefox, l’émulation complète d’un téléphone ne transmet pas la souris qui tient l’appui long.
  await visit(browser, { phone: { isMobile: false } }, async ({ guest, objects, stage, writes }) => {
    const choosers = [];
    guest.on('filechooser', chooser => choosers.push(chooser));
    const zoom = guest.locator('.zoom-percent');
    const colours = guest.getByRole('group', { name: 'Créer un post-it', exact: true });
    await visitorTool(guest, 'sticky').tap();
    // Le curseur est pris pendant le toucher : sans cela, un téléphone n’ouvre pas son clavier.
    expect(await editor(guest).evaluate(field => field === document.activeElement)).toBe(true);
    await expect(colours).toHaveCount(0);
    await expect(zoom).toHaveText('200%');
    await guest.keyboard.insertText('Première');
    await guest.touchscreen.tap(195, 640);
    await expect(editor(guest)).toHaveCount(0);
    await expect(zoom).toHaveText('100%');
    await expect.poll(async () => (await objects()).map(({ text }) => text)).toEqual(['Première']);

    const box = await visitorTool(guest, 'sticky').boundingBox();
    await guest.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await guest.mouse.down();
    await expect(colours).toBeVisible();
    await guest.mouse.up();
    await button(colours, 'Post-it Bleu').tap();
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Escape');
    const fills = async () => (await objects()).map(({ fill, color }) => fill ?? color);
    await expect.poll(async () => (await fills()).length).toBe(2);
    const [first, blue] = await fills();
    expect(blue).not.toBe(first);
    // La note suivante reprend cette couleur.
    await visitorTool(guest, 'sticky').tap();
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Escape');
    await expect.poll(fills).toEqual([first, blue, blue]);
    await visitorTool(guest, 'more').tap();
    await button(guest, 'Post-it : couleurs et formats').tap();
    await expect(colours).toBeVisible();
    // Le bouton referme le panneau au lieu d’ajouter une note derrière lui.
    await visitorTool(guest, 'sticky').tap();
    await expect(colours).toHaveCount(0);
    await expect(editor(guest)).toHaveCount(0);
    expect(await objects()).toHaveLength(3);

    const count = writes.length;
    await visitorTool(guest, 'photo').tap();
    await guest.getByRole('menuitem', { name: 'Prendre une photo', exact: true }).tap();
    await expect.poll(() => choosers.length).toBe(1);
    await choosers[0].setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: pixel });
    await expect.poll(async () => (await objects()).at(-1).type).toBe('image');
    await expect.poll(() => writes.length).toBe(count + 1);
    await expect(stage.canvas).toBeVisible();
  });
});
