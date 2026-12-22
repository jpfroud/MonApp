import { expect, test } from '@playwright/test';
import { canvasStage, enterVisit, newId, visitorBoard, visitorCertificates, visitorTool } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function visit(browser, options, run) {
  const board = await visitorBoard(browser, options);
  try {
    const { address } = await board.link();
    const guest = await board.open(options.context);
    const writes = board.watchWrites(guest);
    const requests = [];
    guest.on('request', request => requests.push(new URL(request.url()).pathname));
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const objects = async type => (await board.scene()).objects.filter(object => !type || object.type === type);
    await run({ board, guest, writes, requests, objects, panel: guest.locator('.tool-panel'), stage: await canvasStage(guest) });
  } finally { await board.close(); }
}

/** Colle un contenu venu d’une autre application, sans dépendre du presse-papiers du système. */
const pasteExternal = (page, plain, html = '') => page.evaluate(({ plain, html }) => {
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', plain);
  if (html) clipboardData.setData('text/html', html);
  const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
  // Firefox n’accepte pas de contenu à la construction de l’événement.
  if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  document.activeElement.dispatchEvent(event);
}, { plain, html });

test('the sticky panel creates by click, by drag and in a chosen colour, without reading an account palette', async ({ browser }) => {
  const area = { id: newId(), type: 'frame', text: 'Idées', x: 100, y: -300, w: 420, h: 300 };
  await visit(browser, { objects: [area] }, async ({ guest, objects, panel, requests, stage }) => {
    await visitorTool(guest, 'sticky').click();
    await expect(panel.getByRole('heading', { name: 'Post-it', exact: true })).toBeVisible();
    await button(panel, 'Post-it Turquoise').click();
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.insertText('Au centre');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(() => objects('sticky')).toMatchObject([{ text: 'Au centre', w: 160, h: 160 }]);
    const [first] = await objects('sticky');
    expect(first.color).not.toBe('#fff1a5');

    // Glissé depuis le volet jusque dans la zone : le serveur le rattache à elle.
    await visitorTool(guest, 'sticky').click();
    const source = await button(panel, 'Post-it Jaune').boundingBox();
    const target = stage.at(300, -160);
    await guest.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await guest.mouse.down();
    await guest.mouse.move(target.x - 60, target.y, { steps: 4 });
    await guest.mouse.move(target.x, target.y, { steps: 4 });
    await guest.mouse.up();
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.insertText('Dans la zone');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await objects('sticky')).find(({ text }) => text === 'Dans la zone')?.frameParentId).toBe(area.id);
    expect((await objects('sticky')).find(({ id }) => id === first.id).frameParentId ?? null).toBeNull();
    expect(requests.filter(path => path.startsWith('/api/') && !path.startsWith('/api/visitors/'))).toEqual([]);
  });
});

test('shapes, connectors and labels: a guest links two objects, styles the line and removes an end', async ({ browser }) => {
  const [from, to] = [[-420, 'Départ'], [40, 'Arrivée']].map(([x, text]) => ({ id: newId(), type: 'sticky', text, x, y: -80, w: 160, h: 160, color: '#fff1a5' }));
  await visit(browser, { objects: [from, to] }, async ({ guest, objects, panel, stage, writes }) => {
    await stage.click(-340, 0);
    // Le point d’accroche apparaît au bord droit du post-it choisi.
    await stage.drag([-244, 0], [40, 0]);
    await expect.poll(() => objects('connector')).toMatchObject([{ fromId: from.id, toId: to.id }]);
    const [{ id }] = await objects('connector');
    const line = async () => (await objects('connector')).find(object => object.id === id);
    await button(guest, 'Épaisseur du trait').click();
    await guest.getByRole('menu', { name: 'Épaisseur du trait', exact: true }).getByText('8 px', { exact: true }).click();
    await expect.poll(async () => (await line()).strokeWidth).toBe(8);
    await button(guest, 'Modifier le libellé').click();
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.insertText('puis');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await line()).text).toBe('puis');

    // L’extrémité suit l’objet déplacé, chez l’invité comme dans la scène enregistrée.
    await guest.keyboard.press('Escape');
    await stage.drag([60, -60], [60, 90]);
    await expect.poll(async () => (await objects('sticky')).find(object => object.id === to.id).y).toBe(70);
    expect(await line()).toMatchObject({ fromId: from.id, toId: to.id });

    // Supprimer une extrémité détache le trait dans le même geste ; annuler rend les deux.
    const sent = writes.length;
    await guest.keyboard.press('Delete');
    await expect.poll(async () => (await objects()).length).toBe(2);
    expect((await line()).toId ?? null).toBeNull();
    expect(writes.length).toBe(sent + 1);
    await guest.keyboard.press('Control+z');
    await expect.poll(async () => (await objects()).length).toBe(3);
    expect(await line()).toMatchObject({ fromId: from.id, toId: to.id, text: 'puis' });

    await guest.keyboard.press('Escape');
    await visitorTool(guest, 'shapes').click();
    await button(panel, 'Losange').click();
    await expect.poll(() => objects('rect')).toMatchObject([{ shape: 'diamond' }]);
  });
});

test('drawing, highlighting and erasing: each stroke can be undone', async ({ browser }) => {
  await visit(browser, {}, async ({ guest, objects, stage }) => {
    await visitorTool(guest, 'draw').click();
    const bar = guest.getByRole('toolbar', { name: 'Outils de dessin', exact: true });
    await stage.drag([-300, 0], [-100, 80]);
    await expect.poll(async () => (await objects('pen')).length).toBe(1);
    const [stroke] = await objects('pen');
    expect(stroke).toMatchObject({ x: -300, y: 0, w: 200, h: 80 });
    expect(stroke.points.length).toBeGreaterThan(2);
    await button(bar, 'Surligneur').click();
    await stage.drag([100, 0], [300, 80]);
    await expect.poll(async () => (await objects('pen')).length).toBe(2);
    expect((await objects('pen')).find(({ id }) => id !== stroke.id).opacity).toBeLessThan(1);
    await bar.getByRole('button', { name: /^Gomme/u }).click();
    await stage.drag([-220, -60], [-180, 160]);
    await expect.poll(async () => (await objects('pen')).map(({ id }) => id)).not.toContain(stroke.id);
    await guest.keyboard.press('Control+z');
    await expect.poll(async () => (await objects('pen')).find(({ id }) => id === stroke.id)).toEqual(stroke);
    await button(bar, 'Terminer le dessin').click();
    await expect(bar).toHaveCount(0);
    await expect(visitorTool(guest, 'draw')).toBeVisible();
  });
});

test('mind map, table and area: branches, cells and content stay together', async ({ browser }) => {
  const inside = { id: newId(), type: 'sticky', text: 'Dedans', x: -80, y: 120, w: 160, h: 160, color: '#fff1a5' };
  await visit(browser, { objects: [inside] }, async ({ guest, objects, panel, stage }) => {
    await visitorTool(guest, 'mind-map').click();
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.insertText('Projet');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(() => objects('rect')).toMatchObject([{ text: 'Projet', mindMapParentId: null }]);
    const [root] = await objects('rect');
    await button(guest, 'Ajouter un nœud enfant').click();
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.insertText('Étape');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await objects('rect')).find(({ text }) => text === 'Étape')?.mindMapParentId).toBe(root.id);
    await guest.keyboard.press('Escape');
    await stage.canvas.press('Control+a');
    await stage.canvas.press('Delete');
    await expect.poll(async () => (await objects()).length).toBe(0);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await objects()).length).toBe(3);

    await guest.keyboard.press('Escape');
    await visitorTool(guest, 'tables').click();
    await button(panel, 'Zone libre').click();
    // La zone posée autour du post-it l’adopte ; la supprimer demande ce que devient son contenu.
    await expect.poll(async () => (await objects('frame')).length).toBe(1);
    const [area] = await objects('frame');
    await expect.poll(async () => (await objects('sticky'))[0].frameParentId ?? null)
      .toBe(inside.y + inside.h <= area.y + area.h ? area.id : null);
    await guest.keyboard.press('Control+z');
    await expect.poll(async () => (await objects('frame')).length).toBe(0);
    expect((await objects('sticky'))[0].frameParentId ?? null).toBeNull();

    await visitorTool(guest, 'tables').click();
    await button(panel, 'Tableau').click();
    await expect.poll(async () => (await objects('table')).length).toBe(1);
    const [table] = await objects('table');
    const cells = async () => JSON.parse((await objects('table'))[0].text.split('\n').slice(1).join('\n'));
    await stage.dblclick(table.x + 40, table.y + table.h - 30);
    const cell = guest.getByRole('textbox', { name: 'Cellule A3', exact: true });
    await expect(cell).toBeFocused();
    await guest.keyboard.type('Ana');
    await guest.keyboard.press('Tab');
    await expect(guest.getByRole('textbox', { name: 'Cellule B3', exact: true })).toBeFocused();
    await guest.keyboard.type('Prêt');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await cells()).at(-1).slice(0, 2)).toEqual(['Ana', 'Prêt']);
  });
});

test('images come from a file and stay within the limits; tools closed by the member disappear', async ({ browser }) => {
  await visit(browser, {}, async ({ board, guest, objects, panel, writes }) => {
    await visitorTool(guest, 'images').click();
    const choose = async files => {
      const [chooser] = await Promise.all([guest.waitForEvent('filechooser'), panel.getByRole('button', { name: /^Importer une image/u }).click()]);
      await chooser.setFiles(files);
    };
    await choose([{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('texte') }]);
    await expect(guest.getByRole('alert')).toContainText('images PNG, JPEG, GIF, WebP ou AVIF');
    expect(writes).toEqual([]);
    if (!await panel.isVisible()) await visitorTool(guest, 'images').click();
    await choose([{ name: 'plan.png', mimeType: 'image/png', buffer: pixel }]);
    await expect.poll(() => objects('image')).toMatchObject([{ url: expect.stringMatching(/^data:image\/(?:png|webp);base64,/u) }]);

    const { draftScope } = await board.scene();
    const closed = await board.owner.request.patch(`${board.boardPath}/workshop/tools?shapeTools=1`, { headers: board.headers,
      data: { active: true, images: false, drawing: false, shapes: false, expectedVersion: 0, draftScope } });
    expect(closed.status(), await closed.text()).toBe(200);
    for (const tool of ['images', 'draw', 'shapes', 'icons', 'mind-map']) {
      await expect.poll(async () => await visitorTool(guest, tool).count() === 0 || await visitorTool(guest, tool).isDisabled(), tool).toBe(true);
    }
    await expect(visitorTool(guest, 'sticky')).toBeEnabled();
  });
});

test('content copied from another application asks how to arrive, and a copied object keeps its place and style', async ({ browser }) => {
  const note = { id: newId(), type: 'sticky', text: 'Original', x: -460, y: -300, w: 160, h: 160, color: '#bde9e1' };
  await visit(browser, { objects: [note] }, async ({ guest, objects, stage, writes }) => {
    await stage.click(300, 300);
    await pasteExternal(guest, 'Une idée collée');
    await expect.poll(() => objects('text')).toMatchObject([{ text: 'Une idée collée' }]);
    await guest.keyboard.press('Escape');
    await guest.keyboard.press('Escape');
    await stage.canvas.focus();
    await pasteExternal(guest, 'Un\nDeux\nTrois');
    await guest.getByRole('button', { name: /^Un post-it par ligne/u }).or(guest.getByRole('menuitem', { name: /^Un post-it par ligne/u })).click();
    await expect.poll(async () => (await objects('sticky')).map(({ text }) => text).sort()).toEqual(['Deux', 'Original', 'Trois', 'Un']);
    expect(writes.at(-1).operations).toHaveLength(3);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await objects('sticky')).length).toBe(1);

    await guest.keyboard.press('Escape');
    await stage.click(-380, -220);
    await guest.keyboard.press('Control+d');
    await expect.poll(async () => (await objects('sticky')).length).toBe(2);
    expect((await objects('sticky')).find(({ id }) => id !== note.id)).toMatchObject({ text: 'Original', w: 160, h: 160, color: '#bde9e1' });
  });
});
