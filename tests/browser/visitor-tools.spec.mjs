import { expect, test } from '@playwright/test';
import { contextCommand, expectBoardFocused } from './support.mjs';
import { canvasStage, enterVisit, newId, visitorBoard, visitorCertificates, visitorNotesPath, visitorTool } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function visit(browser, options, run) {
  const board = await visitorBoard(browser, options);
  try {
    if (options.bounds) {
      const { draftScope } = await board.scene();
      const bounded = await board.owner.request.patch(`${board.boardPath}/appearance/canvas-bounds`, { headers: board.headers,
        data: { expectedVersion: 0, bounds: options.bounds, draftScope } });
      expect(bounded.status(), await bounded.text()).toBe(200);
    }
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

test('un visiteur qui colle deux textes sans viser les retrouve côte à côte', async ({ browser }) => {
  await visit(browser, {}, async ({ guest, objects }) => {
    await guest.getByTestId('board-canvas').focus();
    for (const [index, text] of ['Première idée', 'Seconde idée'].entries()) {
      await pasteExternal(guest, text);
      await expect.poll(async () => (await objects('text')).length).toBe(index + 1);
      await guest.keyboard.press('Escape');
    }
    const [a, b] = await objects('text');
    expect(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h).toBe(true);
  });
});

test('un visiteur qui ajoute deux lignes et un connecteur au clavier ne les superpose pas', async ({ browser }) => {
  await visit(browser, {}, async ({ guest, objects }) => {
    for (const [index, key] of ['l', 'l', 'c'].entries()) {
      await guest.getByTestId('board-canvas').focus();
      await guest.keyboard.press(`Control+Alt+${key}`);
      await expect.poll(async () => (await objects()).length).toBe(index + 1);
      await guest.keyboard.press('Escape');
    }
    const lines = await objects();
    for (const [index, line] of lines.entries()) for (const other of lines.slice(index + 1)) {
      expect(Math.abs(line.x - other.x) + Math.abs(line.y - other.y)).toBeGreaterThanOrEqual(15);
    }
  });
});

test('the sticky panel creates by click, by drag and in a chosen colour, without reading an account palette', async ({ browser }) => {
  const area = { id: newId(), type: 'frame', text: 'Idées', x: 100, y: -300, w: 420, h: 300 };
  await visit(browser, { objects: [area] }, async ({ guest, objects, panel, requests, stage, writes }) => {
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
    // La note suit le pointeur, à sa taille, et rien ne part avant de la lâcher.
    const preview = guest.locator('.placement-preview');
    await expect(preview).toBeVisible();
    const { x, y, width, height } = await preview.boundingBox();
    expect([width, height, x + width / 2, y + height / 2].map(Math.round)).toEqual([160, 160, target.x, target.y].map(Math.round));
    const count = writes.length;
    expect(await objects('sticky')).toHaveLength(1);
    await guest.mouse.up();
    await expect(editor(guest)).toBeFocused();
    await expect.poll(() => writes.length).toBe(count + 1);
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
    await expect.poll(() => writes.length).toBe(sent + 1);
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
    // La touche annoncée est celle d’un membre : D prend le crayon et le range.
    await expect(visitorTool(guest, 'draw')).toHaveAccessibleName('Dessiner (D)');
    await visitorTool(guest, 'select').click();
    await visitorTool(guest, 'select').focus();
    const drawing = guest.getByRole('toolbar', { name: 'Outils de dessin', exact: true });
    await guest.keyboard.press('d');
    await expect(drawing).toBeVisible();
    await guest.keyboard.press('d');
    await expect(drawing).toHaveCount(0);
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
    // La gomme par touches enlève le milieu : deux morceaux d’un même dessin remplacent le trait.
    const rest = async () => (await objects('pen')).filter(({ opacity }) => (opacity ?? 1) === 1).sort((a, b) => a.x - b.x);
    await expect.poll(async () => (await rest()).length).toBe(2);
    const [left, right] = await rest();
    expect([left.id, right.id]).not.toContain(stroke.id);
    expect(left.groupId).toBe(right.groupId);
    expect(left.x + left.w).toBeLessThan(right.x);
    await guest.keyboard.press('Control+z');
    await expect.poll(rest).toEqual([stroke]);
    await bar.getByRole('button', { name: /^Réglages de la gomme/u }).click();
    await button(guest.getByRole('dialog', { name: 'Réglages de la gomme', exact: true }), 'Trait entier').click();
    await guest.keyboard.press('Escape');
    await stage.drag([-220, -60], [-180, 160]);
    await expect.poll(rest).toEqual([]);
    await guest.keyboard.press('Control+z');
    await expect.poll(rest).toEqual([stroke]);
    // Les traits d’une même séance forment un seul croquis.
    await button(bar, 'Crayon').click();
    await stage.drag([-300, 200], [-200, 200]);
    await stage.drag([-300, 230], [-200, 230]);
    const drawn = async () => (await objects('pen')).filter(({ y, groupId }) => y > 150 && groupId);
    await expect.poll(async () => (await drawn()).length).toBe(2);
    expect(new Set((await drawn()).map(({ groupId }) => groupId)).size).toBe(1);
    await button(bar, 'Terminer le dessin').click();
    await expect(bar).toHaveCount(0);
    await expect(visitorTool(guest, 'draw')).toBeVisible();
  });
});

test('a table a guest duplicates sits on the right, or below when the board ends there or another table is in the way', async ({ browser }) => {
  const table = { id: newId(), type: 'table', x: 60, y: -260, w: 300, h: 160, text: 'canevif/table\n[["Nom","Statut"],["Accueil",""]]',
    points: [{ x: 20100 * 256 + 1, y: 1024 }] };
  const other = { ...table, id: newId(), x: -420 };
  const bounds = { width: 1000, height: 1000 };
  await visit(browser, { objects: [table, other], bounds }, async ({ guest, objects, stage }) => {
    const places = async () => (await objects('table')).map(({ x, y, points }) => [x, y, points]).sort(([a, b], [c, d]) => a - c || b - d);
    await stage.click(table.x + 1, table.y + 1);
    await stage.canvas.press('Control+d');
    await expect.poll(places).toEqual([[-420, -260, table.points], [60, -260, table.points], [60, -76, table.points]]);
    await stage.click(other.x + 1, other.y + 1);
    await stage.canvas.press('Control+d');
    await expect.poll(async () => (await places()).map(([x, y]) => [x, y])).toEqual([[-420, -260], [-420, -76], [60, -260], [60, -76]]);
  });
});

test('a guest’s mind-map node grows with its text for everyone, and one undo gives everything back', async ({ browser }) => {
  const centre = { id: newId(), type: 'rect', shape: 'rounded-rectangle', mindMapParentId: null, text: 'Centre', x: -300, y: -28, w: 176, h: 56 };
  const branch = (text, y) => ({ ...centre, id: newId(), mindMapParentId: centre.id, text, x: 0, y });
  const first = branch('Première', -120), next = branch('Suivante', -40);
  await visit(browser, { objects: [centre, first, next] }, async ({ guest, objects, stage }) => {
    const read = async id => (await objects('rect')).find(object => object.id === id);
    const place = async () => Promise.all([first, next].map(({ id }) => read(id).then(({ text, x, y, w, h }) => [text, x, y, w, h])));
    const start = await place();
    await stage.dblclick(first.x + 12, first.y + 12);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Control+a');
    await guest.keyboard.insertText('Une idée bien plus longue, qui demande plusieurs lignes pour tenir dans la largeur du nœud sans recouvrir ses voisines');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await read(first.id)).h).toBeGreaterThan(56);
    const [large, below] = [await read(first.id), await read(next.id)];
    expect(below.y).toBeGreaterThanOrEqual(large.y + large.h);
    await stage.canvas.press('Control+z');
    await expect.poll(place).toEqual(start);
  });
});

test('mind map, table and area: branches, cells and content stay together', async ({ browser }) => {
  const inside = { id: newId(), type: 'sticky', text: 'Dedans', x: -80, y: 180, w: 160, h: 160, color: '#fff1a5' };
  await visit(browser, { objects: [inside] }, async ({ guest, objects, panel, stage }) => {
    await visitorTool(guest, 'mind-map').click();
    await guest.getByTestId('board-canvas').click();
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
    // Aucun bouton autour des nœuds pour un invité ; retirer l’idée retire aussi son étape, en une annulation.
    await expect(guest.locator('.mind-map-tools')).toHaveCount(0);
    await stage.canvas.press('ArrowLeft');
    await stage.canvas.press('Delete');
    await expect.poll(async () => (await objects('rect')).length).toBe(0);
    const rootEdge = () => stage.painted(root.x + root.w / 2, root.y);
    await expect.poll(rootEdge).toBe(0);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await objects('rect')).length).toBe(2);
    await expect(guest.getByRole('button', { name: /^Rétablir/u })).toBeEnabled();
    // Le serveur a rendu les objets un peu avant que l’invité les revoie : `Ctrl+A` ne prend que ce qui est affiché.
    await expect.poll(rootEdge).not.toBe(0);
    await guest.keyboard.press('Escape');
    await stage.canvas.press('Control+a');
    await stage.canvas.press('Delete');
    await expect.poll(async () => (await objects()).length).toBe(0);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await objects()).length).toBe(3);

    await guest.keyboard.press('Escape');
    await visitorTool(guest, 'tables').click();
    await button(panel, 'Zone').click();
    // Le post-it dépasse de la zone posée au centre : il reste au tableau.
    await expect.poll(async () => (await objects('frame')).length).toBe(1);
    const [area] = await objects('frame');
    expect(inside.y + inside.h).toBeGreaterThan(area.y + area.h);
    expect((await objects('sticky'))[0].frameParentId ?? null).toBeNull();
    await guest.keyboard.press('Control+z');
    await expect.poll(async () => (await objects('frame')).length).toBe(0);
    expect((await objects('sticky'))[0].frameParentId ?? null).toBeNull();

    // Un tableau vide : le suivant se pose au milieu de la vue, où qu’elle soit.
    await stage.canvas.press('Control+a');
    await stage.canvas.press('Delete');
    await expect.poll(async () => (await objects()).length).toBe(0);
    await visitorTool(guest, 'tables').click();
    await button(panel, 'Tableau').click();
    await expect.poll(async () => (await objects('table')).length).toBe(1);
    const [table] = await objects('table');
    const cells = async () => JSON.parse((await objects('table'))[0].text.split('\n').slice(1).join('\n'));
    await stage.dblclick(40 - table.w / 2, table.h / 2 - 30);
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

/** Limites posées par l’animation, l’une après l’autre : `limit(['sticky'])` retire ces outils aux participants. */
async function toolLimits(board) {
  const { draftScope } = await board.scene();
  let expectedVersion = 0;
  return async hidden => {
    const response = await board.owner.request.patch(`${board.boardPath}/workshop/tools?participantTools=1`, { headers: board.headers,
      data: { active: true, hidden, expectedVersion: expectedVersion++, draftScope } });
    expect(response.status(), await response.text()).toBe(200);
  };
}

test('a guest keeps only the tools the facilitator leaves to participants, one tool at a time', async ({ browser }) => {
  const idea = { id: newId(), type: 'rect', shape: 'rounded-rectangle', text: 'Idée', mindMapParentId: null, x: 100, y: -200, w: 160, h: 80 };
  await visit(browser, { objects: [idea] }, async ({ board, guest, panel, stage, writes }) => {
    const limit = await toolLimits(board);
    const [hand, selection] = ['hand', 'select'].map(name => visitorTool(guest, name));
    await visitorTool(guest, 'sticky').click();
    await expect(panel.getByRole('heading', { name: 'Post-it', exact: true })).toBeVisible();
    // L’outil disparaît avec son volet ouvert ; ni la touche ni le double-clic ne le rendent.
    await limit(['sticky']);
    await expect(visitorTool(guest, 'sticky')).toHaveCount(0);
    await expect(panel).toHaveCount(0);
    await expect(selection).toHaveAttribute('aria-pressed', 'true');
    await hand.click();
    await expect(hand).toHaveAttribute('aria-pressed', 'true');
    await stage.canvas.press('n');
    await expect(hand).toHaveAttribute('aria-pressed', 'true');
    await selection.click();
    await stage.dblclick(-300, 200);
    await expect(editor(guest)).toHaveCount(0);
    await stage.canvas.press('Shift+F10');
    const menu = guest.getByRole('menu', { name: 'Actions du tableau', exact: true });
    await expect(await contextCommand(menu, 'Ajouter un titre')).toBeVisible();
    await expect(await contextCommand(menu, 'Ajouter un post-it')).toHaveCount(0);
    await guest.keyboard.press('Escape');
    await guest.keyboard.press('Escape');

    // Chaque case ne retire que son outil, à la même place que chez les membres.
    const bar = ['sticky', 'text', 'shapes', 'icons', 'images', 'mind-map', 'tables', 'draw', 'import'];
    for (const [hidden, gone] of [['text', ['text']], ['shapes', ['shapes']], ['icons', ['icons']], ['images', ['images', 'import']], ['mindMaps', ['mind-map']],
      ['tables', ['tables']], ['drawing', ['draw']], ['import', ['import']], ['library', []]]) {
      await limit([hidden]);
      for (const name of bar) await expect(visitorTool(guest, name), `${name} sans ${hidden}`).toHaveCount(gone.includes(name) ? 0 : 1);
    }
    // La branche d’une carte mentale suit la case des cartes mentales, pas celle des formes.
    await stage.click(180, -160);
    await expect(button(guest, 'Ajouter un nœud enfant')).toBeVisible();
    await limit(['mindMaps']);
    await expect(button(guest, 'Ajouter un nœud enfant')).toHaveCount(0);
    expect(writes).toEqual([]);
  });
});

test('content pasted while a tool is hidden only offers the forms that remain, and nothing refused is drawn', async ({ browser }) => {
  await visit(browser, {}, async ({ board, guest, objects, stage, writes }) => {
    const limit = await toolLimits(board);
    await limit(['sticky']);
    await expect(visitorTool(guest, 'sticky')).toHaveCount(0);
    await stage.click(0, 0);
    await pasteExternal(guest, 'Un\nDeux');
    const options = guest.getByRole('dialog', { name: 'Options de collage', exact: true });
    await expect(button(options, 'Coller en post-it')).toBeDisabled();
    await expect(options.getByText('Outil retiré par l’animateur', { exact: true })).toBeVisible();
    // L’animation change pendant que le choix est ouvert : les formes offertes suivent.
    await limit(['text']);
    await expect(button(options, 'Coller en post-it')).toBeEnabled();
    await expect(button(options, 'Coller en paragraphes')).toBeDisabled();
    await limit(['sticky']);
    await expect(button(options, 'Coller en post-it')).toBeDisabled();
    await button(options, 'Coller en paragraphes').click();
    await expect(options).toHaveCount(0);
    await expect.poll(async () => (await objects()).map(({ type, text }) => [type, text]).sort()).toEqual([['text', 'Deux'], ['text', 'Un']]);

    // Un objet copié avant que son outil soit retiré ne se colle plus : rien ne s’affiche puis disparaît.
    await limit([]);
    await visitorTool(guest, 'sticky').click();
    await button(guest.locator('.tool-panel'), 'Post-it Bleu').click();
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Escape');
    await expect.poll(() => objects('sticky')).toHaveLength(1);
    await stage.canvas.press('Control+c');
    await limit(['sticky']);
    await expect(visitorTool(guest, 'sticky')).toHaveCount(0);
    const count = writes.length;
    await stage.canvas.press('Control+d');
    await expect(guest.getByText('L’animateur a retiré cet outil pendant l’atelier.', { exact: true })).toBeVisible();
    await expect.poll(() => writes.length).toBe(count);
    expect(await objects('sticky')).toHaveLength(1);
  });
});

test('a guest’s paste with no plain text uses the words shown, and says when there is nothing to paste', async ({ browser }) => {
  await visit(browser, {}, async ({ guest, objects, stage }) => {
    const before = (await objects()).length;
    await stage.click(0, 0);
    await pasteExternal(guest, '', '<p>Mots <span style="display:none">cachés</span>visibles</p><img src="https://site.test/logo.png">');
    await expect.poll(async () => (await objects()).map(({ text }) => text)).toContain('Mots visibles');
    await stage.click(420, 260);
    await pasteExternal(guest, '', '<span data-meta="contenu-d-un-autre-logiciel"></span>');
    await expect(guest.getByText('ne contient ni texte ni image')).toBeVisible();
    expect(await objects()).toHaveLength(before + 1);
  });
});

test('images come from a file and stay within the limits; tools closed by the member disappear', async ({ browser }) => {
  await visit(browser, {}, async ({ board, guest, objects, panel, writes }) => {
    // L’écoute reste ouverte d’un choix à l’autre : installée juste avant le clic, Firefox peut l’appliquer après lui.
    const choosers = [];
    guest.on('filechooser', chooser => choosers.push(chooser));
    await visitorTool(guest, 'images').click();
    const choose = async files => {
      const seen = choosers.length;
      await panel.getByRole('button', { name: /^Importer une image/u }).click();
      await expect.poll(() => choosers.length).toBe(seen + 1);
      await choosers.at(-1).setFiles(files);
    };
    await choose([{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('texte') }]);
    await expect(guest.getByRole('alert')).toContainText('PNG, JPEG, GIF, WebP, AVIF, SVG, ICO ou HEIC');
    expect(writes).toEqual([]);
    if (!await panel.isVisible()) await visitorTool(guest, 'images').click();
    await choose([{ name: 'plan.png', mimeType: 'image/png', buffer: pixel }]);
    await expect.poll(() => objects('image')).toMatchObject([{ url: expect.stringMatching(/^data:image\/(?:png|webp);base64,/u) }]);

    const { draftScope } = await board.scene();
    const closed = await board.owner.request.patch(`${board.boardPath}/workshop/tools?shapeTools=1`, { headers: board.headers,
      data: { active: true, images: false, drawing: false, shapes: false, expectedVersion: 0, draftScope } });
    expect(closed.status(), await closed.text()).toBe(200);
    for (const tool of ['images', 'draw', 'shapes', 'icons', 'mind-map']) await expect(visitorTool(guest, tool), tool).toHaveCount(0);
    await expect(visitorTool(guest, 'sticky')).toBeEnabled();
  });
});

test('une image déposée par un visiteur attend la fin de sa saisie et se pose, au lieu de disparaître', async ({ browser }) => {
  await visit(browser, {}, async ({ guest, objects, stage }) => {
    await guest.evaluate(() => {
      const decode = HTMLImageElement.prototype.decode;
      const gate = new Promise(resolve => { window.__release = resolve; });
      HTMLImageElement.prototype.decode = async function () { if (this.src.startsWith('blob:')) { window.__held = true; await gate; } return decode.call(this); };
    });
    const drop = () => guest.getByTestId('board-canvas').evaluate(surface => {
      const data = new DataTransfer();
      data.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60"/></svg>'], 'plan.svg', { type: 'image/svg+xml' }));
      const box = surface.getBoundingClientRect();
      surface.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.x + box.width * 0.7, clientY: box.y + box.height * 0.3 }));
    });
    await drop();
    await expect.poll(() => guest.evaluate(() => window.__held)).toBe(true);
    await drop();
    await expect(guest.getByText('Attendez la fin de l’ajout en cours, puis recommencez.', { exact: true })).toBeVisible();
    await visitorTool(guest, 'sticky').click();
    await guest.keyboard.press('Escape');
    await guest.keyboard.press('Escape');
    const box = await guest.getByTestId('board-canvas').boundingBox();
    await guest.mouse.dblclick(box.x + box.width * 0.4, box.y + box.height * 0.6);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.type('Bonjour');
    await guest.evaluate(() => window.__release());
    await expect(guest.getByText('Les images ajoutées se poseront à la fin de votre saisie.', { exact: true })).toBeVisible();
    await guest.keyboard.type(' à tous');
    await guest.keyboard.press('Escape');
    await expect.poll(async () => (await objects('image')).length).toBe(1);
    await expect.poll(async () => (await objects()).some(({ text }) => text === 'Bonjour à tous')).toBe(true);
  });
});

test('content copied from another application asks how to arrive, and a copied object keeps its place and style', async ({ browser }) => {
  const note = { id: newId(), type: 'sticky', text: 'Original', x: -460, y: -300, w: 160, h: 160, color: '#bde9e1' };
  await visit(browser, { objects: [note] }, async ({ guest, objects, stage, writes }) => {
    // Avant les collages : ils peuvent déplacer la vue, d’où part ce clic.
    await stage.click(-380, -220);
    await guest.keyboard.press('Control+d');
    await expect.poll(async () => (await objects('sticky')).length).toBe(2);
    expect((await objects('sticky')).find(({ id }) => id !== note.id)).toMatchObject({ text: 'Original', w: 160, h: 160, color: '#bde9e1' });
    await guest.keyboard.press('Control+z');
    await expect.poll(async () => (await objects('sticky')).length).toBe(1);
    await stage.click(300, 300);
    await pasteExternal(guest, 'Une idée collée');
    await expect.poll(() => objects('text')).toMatchObject([{ text: 'Une idée collée' }]);
    // Une invitation donnerait ses droits à tous les lecteurs du tableau.
    for (const [index, text] of ['', 'Entrez ici : '].entries()) {
      await guest.keyboard.press('Escape');
      await guest.keyboard.press('Escape');
      await stage.canvas.focus();
      await pasteExternal(guest, `${text}${new URL('/?invite=jeton-secret', guest.url()).href}`);
      await expect.poll(async () => (await objects('text')).length).toBe(index + 2);
    }
    expect(JSON.stringify(await objects('text'))).not.toContain('jeton-secret');
    await guest.keyboard.press('Escape');
    await guest.keyboard.press('Escape');
    await stage.canvas.focus();
    await pasteExternal(guest, 'Un\nDeux\nTrois');
    const options = guest.getByRole('dialog', { name: 'Options de collage', exact: true });
    await expect(button(options, 'Coller en un paragraphe')).toBeVisible();
    await button(options, 'Coller en post-it').click();
    await expect(options).toHaveCount(0);
    await expect.poll(async () => (await objects('sticky')).map(({ text }) => text).sort()).toEqual(['Deux', 'Original', 'Trois', 'Un']);
    await expect.poll(() => writes.at(-1)?.operations).toHaveLength(3);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await objects('sticky')).length).toBe(1);
  });
});

const sticky = (text, x, y, extra) => ({ id: newId(), type: 'sticky', text, x, y, w: 160, h: 160, color: '#fff1a5', ...extra });

test('a new area adopts the notes it covers, and undoing it leaves them where they were', async ({ browser }) => {
  const [covered, apart] = [sticky('Au centre', -80, -80), sticky('Plus loin', 400, -80)];
  await visit(browser, { objects: [covered, apart] }, async ({ guest, writes, objects, panel, stage }) => {
    const parents = async () => (await objects('sticky')).map(({ id, frameParentId }) => [id, frameParentId ?? null]).sort();
    await visitorTool(guest, 'tables').click();
    await button(panel, 'Zone').click();
    await expect.poll(async () => (await objects('frame')).length).toBe(1);
    const [area] = await objects('frame');
    expect(await parents()).toEqual([[covered.id, area.id], [apart.id, null]].sort());
    await expect.poll(() => writes.length).toBe(1);
    await guest.keyboard.press('Escape');
    // Déplacer la zone emporte ce qu’elle a adopté, et rien d’autre.
    await stage.drag([-200, 120], [-200, 180]);
    await expect.poll(async () => (await objects('sticky')).find(({ id }) => id === covered.id).y).toBe(-20);
    expect((await objects('sticky')).find(({ id }) => id === apart.id).y).toBe(-80);
    await stage.canvas.press('Control+z');
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await objects('frame')).length).toBe(0);
    expect((await objects('sticky')).map(({ id, x, y, frameParentId }) => [id, x, y, frameParentId ?? null]).sort())
      .toEqual([covered, apart].map(({ id, x, y }) => [id, x, y, null]).sort());
  });
});

test('a note keeps the size the guest gave the last one, by the handles or from the bar, one saved step each', async ({ browser }) => {
  const first = sticky('Modèle', -300, -80, { w: 200 });
  await visit(browser, { objects: [first] }, async ({ guest, writes, objects, panel, stage }) => {
    const model = async () => (await objects()).find(({ id }) => id === first.id);
    await stage.click(-220, 0);
    // Les poignées s’attrapent un peu au-delà du bord : le coin suit, et le post-it garde ses proportions.
    // La page ne retient une taille qu’une fois le geste accepté : chaque réponse est attendue avant la suite.
    for (const [from, to, saved] of [[[-96, 84], [-46, 124], { x: -300, y: -80, w: 250, h: 200 }], [[-304, -84], [-354, -124], { x: -350, y: -120, w: 300, h: 240 }]]) {
      const answered = guest.waitForResponse(response => response.url().endsWith(visitorNotesPath));
      await stage.drag(from, to);
      await expect.poll(model).toMatchObject(saved);
      await (await answered).finished();
    }
    await expect.poll(() => writes.length).toBe(2);
    await stage.dblclick(300, 200);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Escape');
    await expect.poll(async () => (await objects()).find(({ id }) => id !== first.id)).toMatchObject({ w: 300, h: 240, x: 150, y: 80 });
    await guest.keyboard.press('Control+z');
    await expect.poll(async () => (await objects()).length).toBe(1);

    await guest.keyboard.press('Escape');
    await stage.click(-220, 0);
    await button(guest, 'Redimensionner').click();
    const sizes = guest.getByRole('menu', { name: 'Redimensionner', exact: true });
    await sizes.getByText('Grand', { exact: true }).click();
    // La taille garde le format : ce post-it plus large que haut reste un rectangle.
    await expect.poll(model).toMatchObject({ x: -350, y: -120, w: 400, h: 240, color: '#fff1a5' });
    await button(guest, 'Redimensionner').click();
    const count = writes.length;
    // Choisir la taille déjà en place n’écrit rien.
    await sizes.getByText('Grand', { exact: true }).click();
    await visitorTool(guest, 'sticky').click();
    await button(panel, 'Post-it Bleu').click();
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Escape');
    await expect.poll(async () => (await objects()).find(({ id }) => id !== first.id)).toMatchObject({ w: 400, h: 240, color: '#cbdcfa' });
    await expect.poll(() => writes.length).toBe(count + 1);
    await guest.keyboard.press('Escape');
    await guest.keyboard.press('Control+z');
    await guest.keyboard.press('Control+z');
    await expect.poll(model).toMatchObject({ w: 300, h: 240 });
  });
});

for (const locked of [false, true]) test(locked ? 'a locked grid refuses the note and says why' : 'a note dropped on a grid lies on top without entering its layout', async ({ browser }) => {
  const grid = { id: newId(), type: 'frame', text: 'Tri', x: -360, y: -100, w: 720, h: 200, ...(locked && { locked }) };
  const inside = sticky('Rangée', -340, -80, { frameParentId: grid.id });
  await visit(browser, { objects: [grid, inside], gridAreas: [{ objectId: grid.id, noteIds: [inside.id] }] }, async ({ guest, writes, objects, panel, stage }) => {
    const layout = async () => (await objects()).filter(({ id }) => id === grid.id || id === inside.id);
    const added = async () => (await objects()).find(({ id }) => id !== grid.id && id !== inside.id);
    const before = await layout();
    await visitorTool(guest, 'sticky').click();
    const source = await button(panel, 'Post-it Bleu').boundingBox();
    await guest.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await guest.mouse.down();
    await guest.mouse.move(stage.at(0, 0).x, stage.at(0, 0).y, { steps: 8 });
    await guest.mouse.up();
    if (locked) {
      const refusal = guest.getByText('Cette zone en grille est verrouillée.', { exact: true });
      await expect(refusal).toBeVisible();
      await expect(button(panel, 'Post-it Bleu')).toBeVisible();
      await expect(refusal).toHaveCount(0);
      await stage.dblclick(220, 40);
      await expect(refusal).toBeVisible();
      await expect(editor(guest)).toHaveCount(0);
      expect(writes).toEqual([]);
      expect(await added()).toBe(undefined);
    } else {
      await expect(editor(guest)).toBeFocused();
      await guest.keyboard.press('Escape');
      await expect.poll(added).toMatchObject({ color: '#cbdcfa', w: 160, h: 160, x: -80, y: -80 });
      await guest.keyboard.press('Escape');
      await stage.drag([0, 0], [160, 10]);
      await expect.poll(added).toMatchObject({ x: 80, y: -70 });
      expect((await added()).frameParentId ?? null).toBeNull();
    }
    expect(await layout()).toEqual(before);
  });
});

test('two objects can be linked without a pointer, and Escape drops a link being drawn', async ({ browser }) => {
  const [from, first, second] = [sticky('Préparer', -300, -80), sticky('Valider', 140, -200), sticky('Valider', 140, 60)];
  await visit(browser, { objects: [from, first, second] }, async ({ guest, writes, objects, stage }) => {
    await stage.click(-220, 0);
    await guest.keyboard.press('Shift+F10');
    const menu = guest.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await menu.getByRole('menuitem', { name: 'Relier à un autre objet', exact: true }).press('Enter');
    const dialog = guest.getByRole('dialog', { name: 'Relier à un autre objet', exact: true });
    const target = dialog.getByRole('combobox', { name: 'Arrivée', exact: true });
    await expect(target).toBeFocused();
    await expect(dialog.getByText('Départ : Préparer · Post-it', { exact: true })).toBeVisible();
    // Deux objets de même nom se distinguent, et le départ n’est pas proposé à l’arrivée.
    await expect(target.getByRole('option')).toHaveText(['Choisir un objet', 'Valider · Post-it (1)', 'Valider · Post-it (2)']);
    await expect(button(dialog, 'Relier')).toBeDisabled();
    await target.selectOption(second.id);
    await button(dialog, 'Relier').press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => objects('connector')).toMatchObject([{ fromId: from.id, toId: second.id, lineAnchors: 'outline' }]);
    await expectBoardFocused(guest);
    await guest.keyboard.press('Control+z');
    await expect.poll(() => objects('connector')).toEqual([]);

    const count = writes.length;
    await guest.keyboard.press('Escape');
    await stage.canvas.press('l');
    await stage.grab([-220, 0], [220, -120]);
    await guest.keyboard.press('Escape');
    await guest.mouse.up();
    await stage.canvas.press('l');
    await stage.drag([-220, 0], [220, -120]);
    await expect.poll(() => objects('connector')).toMatchObject([{ fromId: from.id, toId: first.id }]);
    await expect.poll(() => writes.length).toBe(count + 1);
  });
});

test('between two chosen objects, the middle line sets the gap and the rest drags those the guest may move', async ({ browser }) => {
  const [free, held] = [sticky('Libre', -300, -80), sticky('Retenu', 140, -80)];
  await visit(browser, { objects: [free, held] }, async ({ board, guest, writes, objects, stage }) => {
    const places = async () => (await objects()).map(({ id, x, y }) => [id === free.id ? 'libre' : 'retenu', x, y]).sort();
    async function chooseBoth(x, y) {
      await stage.click(x - 220, y);
      await guest.keyboard.down('Shift');
      await stage.click(x + 220, y);
      await guest.keyboard.up('Shift');
    }
    const member = await board.member();
    await chooseBoth(0, 0);
    await stage.drag([-90, -60], [-60, -20]);
    await expect.poll(places).toEqual([['libre', -270, -40], ['retenu', 170, -40]]);
    await expect.poll(() => writes.length).toBe(1);
    // Au milieu, le trait règle l’écart : seul l’objet de droite recule, en une commande qui s’annule d’un coup.
    await stage.drag([30, 40], [60, 40]);
    await expect.poll(async () => (await places())[1][1]).toBeGreaterThan(200);
    expect(await places()).toEqual([['libre', -270, -40], ['retenu', expect.any(Number), -40]]);
    await expect.poll(() => writes.length).toBe(2);
    await guest.keyboard.press('Control+z');
    await expect.poll(places).toEqual([['libre', -270, -40], ['retenu', 170, -40]]);

    // Le verrou est connu de la page quand la barre du post-it disparaît.
    await stage.canvas.press('Escape');
    await stage.click(250, 40);
    await expect(button(guest, 'Couleur du post-it')).toBeVisible();
    await member.write(held.id, { locked: true });
    await expect(button(guest, 'Couleur du post-it')).toHaveCount(0);
    await stage.canvas.press('Escape');
    await chooseBoth(30, 40);
    await stage.drag([-60, -20], [-90, -60]);
    await expect.poll(places).toEqual([['libre', -300, -80], ['retenu', 170, -40]]);
    await expect.poll(() => writes.at(-1)?.operations).toMatchObject([{ kind: 'update', objectId: free.id }]);
    await expect.poll(() => writes.at(-1)?.operations).toHaveLength(1);
  });
});

test('a shape takes a fill and an outline apart, and undoing leaves no trace of them', async ({ browser }) => {
  const shape = { id: newId(), type: 'rect', x: -90, y: -53, w: 180, h: 106, color: '#8065e9' };
  await visit(browser, { objects: [shape] }, async ({ board, guest, writes, objects, stage }) => {
    const current = async () => (await objects())[0];
    const pick = async (name, color) => {
      await button(guest, name).click();
      const colors = guest.getByRole('group', { name, exact: true });
      await button(colors, 'Couleur personnalisée').click();
      await colors.getByRole('textbox').fill(color);
      await colors.getByRole('textbox').press('Enter');
      await expect(colors).toHaveCount(0);
    };
    await stage.click(0, 0);
    await pick('Couleur de remplissage', '#bde4ae');
    await expect.poll(current).toMatchObject({ fill: '#bde4ae' });
    expect(await current()).not.toHaveProperty('stroke');
    await pick('Couleur du contour', '#2468ac');
    await expect.poll(current).toMatchObject({ fill: '#bde4ae', stroke: '#2468ac' });
    await expect.poll(() => stage.painted(-60, 30)).toBe('#bde4ae');
    await expect.poll(() => writes.map(({ operations }) => Object.keys(operations[0].patch))).toEqual([['fill'], ['stroke']]);

    // Un membre déplace la forme : annuler rend la couleur précédente sans défaire son geste.
    const member = await board.member();
    await member.write(shape.id, { x: -40, y: -20 });
    await guest.keyboard.press('Control+z');
    await guest.keyboard.press('Control+z');
    await expect.poll(async () => (await current()).fill).toBe(undefined);
    expect(await current()).toEqual({ ...shape, x: -40, y: -20 });
    await guest.keyboard.press('Control+Shift+z');
    await expect.poll(current).toEqual({ ...shape, x: -40, y: -20, fill: '#bde4ae' });
  });
});

test('the note panel offers more colours and a round format, and a double click still gives a square note', async ({ browser }) => {
  await visit(browser, {}, async ({ guest, objects, panel, stage }) => {
    await visitorTool(guest, 'sticky').click();
    await button(panel, 'Rond').click();
    await expect(button(panel, 'Rond')).toHaveAttribute('aria-pressed', 'true');
    const more = button(panel, 'Plus de couleurs');
    await more.click();
    await expect(button(panel, 'Post-it Menthe')).toBeFocused();
    await guest.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await expect(button(panel, 'Post-it Menthe')).toHaveCount(0);
    await more.click();
    await button(panel, 'Post-it Framboise').click();
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Escape');
    await expect.poll(() => objects('sticky')).toMatchObject([{ shape: 'ellipse', w: 160, h: 160, color: '#efa9c4' }]);
    await stage.dblclick(400, 200);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Escape');
    await expect.poll(async () => (await objects('sticky')).map(({ shape = 'carré' }) => shape).sort()).toEqual(['carré', 'ellipse']);
    await visitorTool(guest, 'sticky').click();
    await expect(button(panel, 'Carré')).toHaveAttribute('aria-pressed', 'true');
  });
});

test('in a very small window every colour of a note stays within reach of the keyboard', async ({ browser }) => {
  await visit(browser, { objects: [sticky('Idée', -80, -80)], context: { viewport: { width: 414, height: 320 } } }, async ({ guest, stage, objects }) => {
    await stage.click(0, 0);
    await button(guest, 'Couleur du post-it').press('Enter');
    const palette = guest.getByRole('group', { name: 'Couleur du post-it', exact: true });
    const swatches = palette.getByRole('button');
    await expect(palette.locator(':focus')).toHaveCount(1);
    for (const swatch of await swatches.all()) {
      await swatch.focus();
      await expect.poll(() => swatch.evaluate(element => {
        const [inner, outer] = [element, element.closest('[role="group"][aria-label="Couleur du post-it"]')].map(one => one.getBoundingClientRect());
        return inner.top >= Math.max(0, outer.top) && inner.bottom <= Math.min(innerHeight, outer.bottom) && inner.left >= Math.max(0, outer.left) && inner.right <= Math.min(innerWidth, outer.right);
      }), await swatch.getAttribute('aria-label')).toBe(true);
    }
    await button(palette, 'Appliquer la couleur Menthe').press('Enter');
    await expect.poll(async () => (await objects('sticky'))[0].fill).toBe('#bde9e1');
    await expect(button(guest, 'Couleur du post-it')).toBeFocused();
  });
});

test('typing on a selected note writes in it, while a note with a link leaves the key to the board', async ({ browser }) => {
  const [open, linked] = [sticky('Une ', -300, -80), sticky('Voir la page', 60, -80)];
  await visit(browser, { objects: [open, linked] }, async ({ board, guest, objects, panel, stage, writes }) => {
    const words = async id => (await objects()).find(object => object.id === id).text;
    await (await board.member()).format(linked.id, null, { version: 1, label: { basis: linked.text, runs: [{ start: 0, end: 4, link: 'https://interne.example.test/' }] } });
    await stage.click(-220, 0);
    await expect(guest.getByTestId('canvas-typing-field')).toBeFocused();
    // « n » est aussi le raccourci du post-it.
    await guest.keyboard.type('nouvelle idée');
    await expect(editor(guest)).toHaveValue('Une nouvelle idée');
    await expect(panel).toHaveCount(0);
    await guest.keyboard.press('Escape');
    await expect.poll(() => words(open.id)).toBe('Une nouvelle idée');
    await expect.poll(() => writes.length).toBe(1);
    await button(guest, 'Annuler (Ctrl+Z)').click();
    await expect.poll(() => words(open.id)).toBe('Une ');

    const count = writes.length;
    await stage.click(140, 0);
    await expect(guest.locator('.object-bar')).toBeVisible();
    await expect(guest.getByTestId('canvas-typing-field')).toHaveCount(0);
    await guest.keyboard.press('n');
    await expect(button(panel, 'Post-it Bleu')).toBeVisible();
    await expect(editor(guest)).toHaveCount(0);
    expect(await words(linked.id)).toBe(linked.text);
    await expect.poll(() => writes.length).toBe(count);
  });
});

test('a tool dragged from the bar drops its last choice where the guest lets go', async ({ browser }) => {
  await visit(browser, {}, async ({ guest, objects, panel, stage, writes }) => {
    const preview = guest.getByTestId('placement-preview');
    async function pull(tool, x, y) {
      const box = await visitorTool(guest, tool).boundingBox();
      const target = stage.at(x, y);
      await guest.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await guest.mouse.down();
      await guest.mouse.move(target.x, target.y, { steps: 5 });
      await expect(preview).toBeVisible();
    }
    const middle = ({ x, y, w, h }) => [Math.round(x + w / 2), Math.round(y + h / 2)];
    await pull('sticky', -300, -120);
    await expect.poll(() => writes.length).toBe(0);
    await guest.mouse.up();
    await expect(preview).toHaveCount(0);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.type('Posé');
    await guest.keyboard.press('Escape');
    await expect.poll(async () => (await objects('sticky')).map(note => [note.text, ...middle(note)])).toEqual([['Posé', -300, -120]]);

    await visitorTool(guest, 'shapes').click();
    await button(panel, 'Losange').click();
    await expect.poll(async () => (await objects('rect')).map(({ shape }) => shape)).toEqual(['diamond']);
    await guest.keyboard.press('Escape');
    await pull('shapes', 260, 160);
    await guest.mouse.up();
    await expect.poll(async () => (await objects('rect')).map(({ shape }) => shape)).toEqual(['diamond', 'diamond']);
    expect(middle((await objects('rect')).at(-1))).toEqual([260, 160]);
    await guest.keyboard.press('Escape');

    // Relâché hors du tableau, l’outil ne pose rien.
    const count = writes.length;
    const box = await visitorTool(guest, 'text').boundingBox();
    await guest.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await guest.mouse.down();
    await guest.mouse.move(box.x + 4, box.y + 60, { steps: 4 });
    await guest.mouse.up();
    await expect(editor(guest)).toHaveCount(0);
    await expect.poll(() => writes.length).toBe(count);
  });
});

test('« Coller ici » reads the clipboard of the device, and falls back on what was copied during the visit', async ({ browser }) => {
  const note = sticky('Modèle', -300, -80);
  await visit(browser, { objects: [note] }, async ({ guest, objects, stage }) => {
    // Chaque moteur demande son accord à sa façon : le parcours fournit lui-même la réponse du presse-papiers.
    const clipboard = content => guest.evaluate(entries => {
      const items = entries && [{ types: Object.keys(entries), getType: async type => new Blob([entries[type]], { type }) }];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        read: async () => { if (!items) throw new DOMException('Refusé', 'NotAllowedError'); return items; }, writeText: async () => {} } });
    }, content);
    const paste = async (x, y) => {
      await stage.click(x, y, { button: 'right' });
      await guest.getByRole('menuitem', { name: 'Coller ici', exact: true }).click();
    };
    await clipboard({ 'text/plain': 'Venu d’ailleurs' });
    await paste(200, 160);
    await expect.poll(async () => (await objects('text')).map(({ text }) => text)).toEqual(['Venu d’ailleurs']);

    // Un invité garde aussi la mise en forme, et choisit l’image quand le presse-papiers porte les deux.
    await clipboard({ 'text/plain': 'Bilan\nfait', 'text/html': '<h1>Bilan</h1><p><b>fait</b></p>',
      'image/svg+xml': '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60"/></svg>' });
    await paste(-420, 200);
    await guest.getByRole('button', { name: 'Coller en paragraphes', exact: true }).click();
    await expect.poll(async () => (await objects('text')).map(({ text, fontSize }) => [text, fontSize])).toEqual([['Venu d’ailleurs', 46], ['Bilan', 64], ['fait', 46]]);
    await stage.click(420, -260, { button: 'right' });
    await guest.getByRole('menuitem', { name: 'Coller comme image', exact: true }).click();
    await expect.poll(async () => (await objects('image')).length).toBe(1);

    await clipboard(null);
    // La vue s’est centrée sur les paragraphes collés : le modèle est maintenant à droite.
    await paste(-300, -200);
    await expect(guest.getByText('Utilisez Ctrl+V ou ⌘V pour coller depuis le presse-papiers.')).toBeVisible();
    await stage.click(230, -198, { button: 'right' });
    await guest.getByRole('menuitem', { name: 'Copier', exact: true }).click();
    await paste(-300, -200);
    await expect.poll(async () => (await objects('sticky')).map(({ text }) => text)).toEqual(['Modèle', 'Modèle']);
  });
});

test('a click in the text of a selected object places the caret, except in a text with a link; + and - zoom', async ({ browser }) => {
  const label = (text, y) => ({ id: newId(), type: 'text', x: -300, y, w: 600, h: 60, text, fontSize: 32, textAlign: 'left', color: 'transparent' });
  const [open, linked] = [label('Ouvrir la porte', -160), label('Ouvrir le guide', 60)];
  await visit(browser, { objects: [open, linked] }, async ({ board, guest, objects, stage }) => {
    await (await board.member()).format(linked.id, null, { version: 1, label: { basis: linked.text, runs: [{ start: 0, end: 6, link: 'https://interne.example.test/' }] } });
    const zoom = guest.locator('.zoom-percent');
    const again = async (x, y) => {
      await stage.click(x, y);
      await expect(guest.locator('.object-bar')).toBeVisible();
      await expect(editor(guest)).toHaveCount(0);
      await guest.keyboard.press('+');
      await expect(zoom).not.toHaveText('100%');
      await guest.keyboard.press('-');
      await expect(zoom).toHaveText('100%');
      await stage.click(x, y);
    };
    await again(-296, -140);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.type('Bien ');
    await guest.keyboard.press('Escape');
    const words = async id => (await objects()).find(object => object.id === id).text;
    await expect.poll(() => words(open.id)).toBe('Bien Ouvrir la porte');

    await guest.keyboard.press('Escape');
    await again(-296, 80);
    await expect(guest.locator('.object-bar')).toBeVisible();
    await expect(editor(guest)).toHaveCount(0);
    expect(await words(linked.id)).toBe(linked.text);
  });
});

test('a guest cuts a stroke pasted by a member and leaves a mixed group whole', async ({ browser }) => {
  const pen = (y, extra) => ({ id: newId(), type: 'pen', x: -200, y, w: 400, h: 0, points: [{ x: 0, y: 0 }, { x: 400, y: 0 }], color: '#223344', strokeWidth: 4, ...extra });
  const groupId = newId();
  const pasted = pen(-60, { locked: false });
  const grouped = pen(60, { groupId });
  const note = { id: newId(), type: 'sticky', x: 260, y: 40, w: 160, h: 160, text: 'Groupé', color: '#fff1a5', groupId };
  await visit(browser, { objects: [pasted, grouped, note] }, async ({ guest, objects, stage }) => {
    await visitorTool(guest, 'draw').click();
    await guest.getByRole('toolbar', { name: 'Outils de dessin', exact: true }).getByRole('button', { name: 'Gomme', exact: true }).click();
    await stage.drag([0, -90], [0, 90]);
    await expect.poll(async () => (await objects('pen')).length).toBe(3);
    expect((await objects('pen')).find(({ id }) => id === grouped.id)).toMatchObject({ w: 400, groupId });
    await expect(guest.getByText('Un trait d’une zone fermée ou d’un groupe mixte ne se coupe pas. Choisissez « Trait entier » pour l’effacer.', { exact: true })).toBeVisible();
  });
});

test('when the board is slow to come back, history waits and a field opened on a linked text closes', async ({ browser }) => {
  const linked = { id: newId(), type: 'text', x: -300, y: -60, w: 600, h: 60, text: 'Ouvrir le guide', fontSize: 32, textAlign: 'left', color: 'transparent' };
  const note = { id: newId(), type: 'sticky', x: -80, y: 100, w: 160, h: 160, text: 'Rendu', color: '#fff1a5', tags: ['Suivi'] };
  await visit(browser, { objects: [linked, note], context: { serviceWorkers: 'block' } }, async ({ board, guest, objects, stage }) => {
    // Le serveur répond aux gestes, mais la relecture du tableau attend. Rendre un post-it étiqueté la demande ; le reste arrive en direct.
    let fetched = 0;
    let release;
    const late = () => { const held = Promise.withResolvers(); release = held.resolve; return held.promise; };
    let gate = Promise.resolve();
    await guest.route(url => url.pathname === '/api/visitors/board', async route => {
      const response = await route.fetch();
      fetched++;
      await gate;
      await route.fulfill({ response });
    });
    const redo = guest.getByRole('button', { name: /^Rétablir/u });
    await stage.click(0, 180);
    await expect(guest.locator('.object-bar')).toBeVisible();
    await stage.canvas.press('Delete');
    await expect.poll(async () => (await objects('sticky')).length).toBe(0);
    await expect(guest.getByRole('button', { name: /^Annuler/u })).toBeEnabled();
    gate = late();
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await objects('sticky')).length).toBe(1);
    await expect(redo).toHaveAttribute('aria-disabled', 'true');
    release();
    await expect(redo).toBeEnabled();
    await stage.canvas.press('Control+a');
    await stage.canvas.press('Delete');
    await expect.poll(async () => (await objects()).length).toBe(0);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await objects()).length).toBe(2);
    await expect(redo).toBeEnabled();

    await guest.keyboard.press('Escape');
    gate = late();
    const member = await board.member();
    const before = fetched;
    await member.create({ ...note, id: newId(), x: 400 });
    await expect.poll(() => fetched).toBeGreaterThan(before);
    await member.format(linked.id, null, { version: 1, label: { basis: linked.text, runs: [{ start: 0, end: 6, link: 'https://interne.example.test/' }] } });
    await stage.click(-296, -40);
    await expect(guest.locator('.object-bar')).toBeVisible();
    await guest.waitForTimeout(600);
    await stage.click(-296, -40);
    await expect(editor(guest)).toBeFocused();
    release();
    await expect(editor(guest)).toHaveCount(0);
    await expectBoardFocused(guest);
  });
});

test('a letter typed right after undoing an empty note picks a tool instead of writing in the note about to go', async ({ browser }) => {
  await visit(browser, { context: { serviceWorkers: 'block' } }, async ({ guest, objects, stage }) => {
    await guest.getByTestId('board-canvas').focus();
    await guest.keyboard.press('n');
    await stage.click(0, 0);
    await expect(editor(guest)).toBeFocused();
    await expect.poll(async () => (await objects('sticky')).length).toBe(1);
    await expect(button(guest, 'Annuler (Ctrl+Z)')).toBeEnabled();
    const held = Promise.withResolvers();
    await guest.route('**/api/visitors/notes', async route => { await held.promise; await route.continue(); }, { times: 1 });
    await guest.keyboard.press('Control+z');
    await expect(editor(guest)).toHaveCount(0);
    await guest.keyboard.press('n');
    await expect(editor(guest)).toHaveCount(0);
    held.resolve();
    await expect.poll(() => objects('sticky')).toEqual([]);
    await expect(visitorTool(guest, 'sticky')).toHaveAttribute('data-open', 'true');
  });
});

test('undoing a move leaves an empty shape ready to be written in while the answer is on its way', async ({ browser }) => {
  const shape = { id: newId(), type: 'rect', x: -80, y: -60, w: 160, h: 120, text: '', fill: '#ffffff', stroke: '#176b68', strokeWidth: 2 };
  await visit(browser, { objects: [shape], context: { serviceWorkers: 'block' } }, async ({ guest, objects, stage }) => {
    await stage.click(0, 0);
    await guest.keyboard.press('Shift+ArrowRight');
    await expect.poll(async () => (await objects('rect'))[0].x).toBe(-70);
    await expect(button(guest, 'Annuler (Ctrl+Z)')).toBeEnabled();
    const held = Promise.withResolvers();
    await guest.route('**/api/visitors/notes', async route => { await held.promise; await route.continue(); }, { times: 1 });
    await guest.keyboard.press('Control+z');
    await guest.keyboard.type('elan');
    await expect(editor(guest)).toHaveValue('elan');
    held.resolve();
    await guest.keyboard.press('Escape');
    await expect.poll(async () => (await objects('rect')).map(({ x, text }) => [x, text])).toEqual([[-80, 'elan']]);
  });
});

test('an undo pressed while the previous one is still being saved says so', async ({ browser }) => {
  const notes = ['Un', 'Deux'].map((text, index) => ({ id: newId(), type: 'sticky', x: index * 200 - 180, y: 0, w: 160, h: 160, text, color: '#fff1a5' }));
  await visit(browser, { objects: notes, context: { serviceWorkers: 'block' } }, async ({ guest, objects, stage }) => {
    const left = async () => (await objects('sticky')).length;
    for (const [index, { x }] of notes.entries()) {
      await stage.click(x + 80, 130);
      await stage.canvas.press('Delete');
      await expect.poll(left).toBe(1 - index);
      await expect(guest.getByRole('button', { name: /^Annuler/u })).toBeEnabled();
    }
    const held = Promise.withResolvers();
    await guest.route('**/api/visitors/notes', async route => {
      const response = await route.fetch();
      await held.promise;
      await route.fulfill({ response });
    }, { times: 1 });
    const waits = guest.getByText('Une étape précédente s’enregistre encore. Réessayez dans un instant.', { exact: true });
    await stage.canvas.press('Control+z');
    await expect.poll(left).toBe(1);
    // Au-delà d’une seconde, un nouvel appui ne prend plus rang.
    await guest.waitForTimeout(1100);
    await stage.canvas.press('Control+z');
    await expect(waits).toBeVisible();
    held.resolve();
    await expect(guest.getByRole('button', { name: /^Rétablir/u })).toBeEnabled();
    expect(await left()).toBe(1);
    await stage.canvas.press('Control+z');
    await expect.poll(left).toBe(2);
  });
});

test('Maj + F met l’invité en mode concentration sans prendre l’outil Zone', async ({ browser }) => {
  await visit(browser, {}, async ({ guest }) => {
    const active = guest.getByRole('button', { name: 'Mode concentration', exact: true, pressed: true });
    const canvas = guest.getByTestId('board-canvas');
    await canvas.press('Shift+F');
    await expect(active).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Tableaux et zones', exact: true, pressed: true })).toHaveCount(0);
    await canvas.press('Shift+F');
    await expect(active).toHaveCount(0);
  });
});

for (const width of [1440, 390]) test(`« Plus d’outils » ne se montre à un visiteur que s’il a quelque chose à offrir, à ${width} px`, async ({ browser }) => {
  await visit(browser, { viewport: { width, height: width === 390 ? 844 : 900 } }, async ({ guest, panel }) => {
    const more = guest.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button', { name: 'Plus d’outils', exact: true });
    const offers = async () => {
      await more.click();
      await expect(panel.locator('.tool-panel__action').first()).toBeVisible();
      await more.click();
      await expect(panel).toHaveCount(0);
    };
    if (width === 390) return offers();
    await expect(more).toHaveCount(0);
    // Une fenêtre basse ou la concentration rangent des outils : le bouton revient, puis repart avec son panneau.
    await guest.setViewportSize({ width, height: 420 });
    await offers();
    await more.click();
    await guest.setViewportSize({ width, height: 900 });
    await expect(more).toHaveCount(0);
    await expect(panel).toHaveCount(0);
    await guest.setViewportSize({ width, height: 420 });
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await guest.setViewportSize({ width, height: 900 });
    await guest.getByRole('button', { name: 'Mode concentration', exact: true }).click();
    await offers();
  });
});

for (const width of [1440, 390]) test(`le premier cadrage d’un visiteur ne cache rien sous sa barre d’outils, à ${width} px`, async ({ browser }) => {
  const objects = ['Accueil', 'Freins', 'Pistes', 'Actions'].map((text, index) => ({ id: newId(), type: 'sticky', text, x: index * 1200, y: 0, w: 900, h: 900, color: '#fff1a5' }));
  const board = await visitorBoard(browser, { objects, startView: null, viewport: { width, height: 844 } });
  try {
    const guest = await board.open(width === 390 ? { hasTouch: true, isMobile: true } : {});
    await enterVisit(guest, (await board.link()).address);
    await expect(visitorTool(guest, 'sticky')).toBeEnabled();
    /** Premier point de la rangée des notes, à l’écran, d’après les pixels du tableau ; et le bord des barres. */
    const free = () => guest.evaluate(() => {
      const canvas = document.querySelector('[data-testid="board-canvas"]');
      const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      const scale = canvas.getBoundingClientRect().width / width;
      let left = width, bottom = 0;
      for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
        const at = (y * width + x) * 4;
        if (data[at] > 250 && data[at + 1] > 235 && data[at + 1] < 246 && data[at + 2] < 175) { left = Math.min(left, x); bottom = Math.max(bottom, y); }
      }
      const bar = document.querySelector('.board-toolbar').getBoundingClientRect();
      return bar.width < bar.height ? left * scale - bar.right : bar.top - bottom * scale;
    });
    await expect.poll(free).toBeGreaterThan(0);
    await guest.getByRole('button', { name: /^Tout afficher/u }).click();
    await expect.poll(free).toBeGreaterThan(0);
  } finally { await board.close(); }
});

test('la suite reliée créée au clavier se dit au lecteur d’écran d’un visiteur', async ({ browser }) => {
  const source = { id: newId(), type: 'sticky', text: 'Départ', x: -80, y: -80, w: 160, h: 160, color: '#f5c8d3' };
  await visit(browser, { objects: [source] }, async ({ guest, objects }) => {
    const box = await guest.getByTestId('board-canvas').boundingBox();
    await guest.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await guest.keyboard.press('Alt+Shift+ArrowRight');
    await expect.poll(async () => (await objects('connector')).length).toBe(1);
    await expect(guest.getByTestId('canvas-object-announcement')).toHaveText('Objet relié créé.');
  });
});
