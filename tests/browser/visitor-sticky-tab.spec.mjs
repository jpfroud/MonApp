import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { enterVisit, visitorBoard, visitorCertificates, visitorNotesPath, visitorTool } from './visitor-board.mjs';

/** Textes écrits par une commande : la création d’une note vide compte pour un texte vide. */
const writtenTexts = writes => writes.flatMap(({ operations }) => operations.map(({ kind, object, patch, text }) => kind === 'create' ? object.text ?? ''
  : kind === 'update' ? patch.text : text));
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function visit(browser, run, { text = 'Départ', list, paper, obstacle = false, lockedGrid = false } = {}) {
  const source = { id: randomUUID(), type: 'sticky', text, x: -320, y: -80, w: 160, h: 160, color: '#f5c8d3', ...paper };
  const objects = [source];
  const blocker = { id: randomUUID(), type: 'rect', x: -90, y: -88, w: 130, h: 160 };
  if (obstacle) objects.push(blocker);
  const gridAreas = [];
  if (lockedGrid) {
    const id = randomUUID();
    objects.push({ id, type: 'frame', text: 'Grille protégée', x: -145, y: -70, w: 420, h: 80, locked: true });
    gridAreas.push({ objectId: id, noteIds: [] });
  }
  const textFormats = list ? [{ objectId: source.id, format: { version: 1, label: { basis: text, runs: [], list } } }] : [];
  const board = await visitorBoard(browser, { objects, textFormats, gridAreas, viewport: { width: 1280, height: 840 } });
  try {
    async function scene() {
      const { revision, objects } = await board.scene();
      return { revision, objects: objects.sort((a, b) => a.x - b.x) };
    }
    const { address, id } = await board.link();
    const guest = await board.open({ serviceWorkers: 'block' });
    const writes = board.watchWrites(guest);
    await enterVisit(guest, address);
    await expect(visitorTool(guest, 'sticky')).toBeEnabled();
    expect((await (await guest.request.get('/api/auth/me')).json()).user).toBeNull();
    const canvas = guest.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    await canvas.dblclick({ position: { x: box.width / 2 + source.x + source.w / 2, y: box.height / 2 + source.y + source.h / 2 } });
    const field = guest.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(source.text);
    await run({ guest, field, source, scene, writes, revoke: () => board.revoke(id), blocker });
  } finally { await board.close(); }
}

test('a guest chains three distinct sticky notes with Tab, as the field announces', async ({ browser }) => {
  await visit(browser, async ({ guest, field, source, scene, writes }) => {
    await expect(field).toHaveAccessibleDescription(/Tab enregistre le post-it et ouvre le suivant/u);
    await field.fill('Première idée');
    await field.press('Tab');
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await guest.keyboard.insertText('Deuxième idée');
    await field.press('Tab');
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await guest.keyboard.insertText('Troisième idée');
    await guest.keyboard.press('Control+Enter');
    await expect(field).toHaveCount(0);
    await expect.poll(async () => (await scene()).objects.map(note => note.text))
      .toEqual(['Première idée', 'Deuxième idée', 'Troisième idée']);
    const { objects } = await scene();
    expect(objects[0].id).toBe(source.id);
    expect(new Set(objects.map(note => note.id)).size).toBe(3);
    for (const [index, note] of objects.entries()) {
      expect(note).toMatchObject({ type: 'sticky', w: source.w, h: source.h, color: source.color, y: source.y });
      if (index) expect(note.x).toBeGreaterThanOrEqual(objects[index - 1].x + source.w);
    }
    expect(writtenTexts(writes)).toEqual(['Première idée', '', 'Deuxième idée', '', 'Troisième idée']);
  });
});

for (const [key, text] of [['Tab', ''], ['Shift+Tab', 'Départ']]) {
  test(`a guest leaves the editor with ${key} without adding a note (${text ? 'filled' : 'empty'})`, async ({ browser }) => {
    await visit(browser, async ({ guest, field, scene, writes }) => {
      const before = await scene();
      await field.press('Control+End');
      await field.press(key);
      await expect.poll(() => guest.evaluate(() => document.activeElement?.getAttribute('data-testid'))).not.toBe('canvas-text-editor');
      expect(await scene()).toEqual(before);
      expect(writes).toEqual([]);
    }, { text });
  });
}

test('Tab at the end of a guest list indents the last item instead of adding a note', async ({ browser }) => {
  const list = [{ start: 0, kind: 'bullet', depth: 1 }, { start: 6, kind: 'bullet', depth: 1 }];
  await visit(browser, async ({ guest, field, source, scene, writes }) => {
    const before = await scene();
    await field.press('Control+End');
    await field.press('Tab');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(source.text);
    await field.press('Control+Enter');
    await expect.poll(async () => (await scene()).revision).toBe(before.revision + 1);
    expect((await scene()).objects).toEqual(before.objects);
    await expect.poll(() => writes).toMatchObject([{ kind: 'edit', operations: [{ kind: 'text', objectId: source.id,
      format: { label: { list: [list[0], { ...list[1], depth: 2 }] } } }] }]);
  }, { text: 'Alpha\nBêta', list });
});

test('Tab where a guest list cannot be indented further leaves the note open and adds none', async ({ browser }) => {
  const list = [{ start: 0, kind: 'bullet', depth: 1 }];
  await visit(browser, async ({ guest, field, source, scene, writes }) => {
    const before = await scene();
    await field.press('Control+End');
    await field.press('Tab');
    await guest.keyboard.type(' et suite');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Alpha et suite');
    await field.press('Control+Enter');
    await expect.poll(async () => (await scene()).revision).toBe(before.revision + 1);
    expect((await scene()).objects).toEqual([{ ...before.objects[0], text: 'Alpha et suite' }]);
    await expect.poll(() => writes).toMatchObject([{ kind: 'edit', operations: [{ kind: 'text', objectId: source.id, format: { label: { list } } }] }]);
  }, { text: 'Alpha', list });
});

test('revoking a guest link during the first save prevents a second note even after repeated Tab', async ({ browser }) => {
  await visit(browser, async ({ guest, field, scene, writes, revoke }) => {
    const before = await scene();
    let pending;
    await guest.route('**' + visitorNotesPath, route => { pending = route; }, { times: 1 });
    await field.fill('Brouillon interrompu');
    await field.press('Tab');
    await expect.poll(() => Boolean(pending)).toBe(true);
    await guest.keyboard.press('Tab');
    expect((await revoke()).status()).toBe(200);
    await pending.continue();
    await expect(guest.getByRole('heading', { name: 'Visite indisponible' })).toBeVisible();
    // La même commande peut être renvoyée faute de réponse ; aucune autre ne part, et le texte reste à copier.
    expect(new Set(writes.map(({ id }) => id)).size).toBe(1);
    expect(new Set(writtenTexts(writes))).toEqual(new Set(['Brouillon interrompu']));
    await expect(guest.getByLabel('Texte non enregistré')).toHaveValue('Brouillon interrompu');
    expect(await scene()).toEqual(before);
  });
});

test('the following note keeps nonstandard round paper and leaves room around an intervening object', async ({ browser }) => {
  await visit(browser, async ({ field, source, scene, blocker }) => {
    await field.fill('Note ronde');
    await field.press('End');
    await field.press('Tab');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    await expect.poll(async () => (await scene()).objects.length).toBe(3);
    const follower = (await scene()).objects.find(note => note.id !== source.id && note.id !== blocker.id);
    expect(follower).toMatchObject({ type: 'sticky', shape: 'ellipse', y: source.y, w: 216, h: 134,
      color: source.color, fill: source.fill, x: blocker.x + blocker.w + 24 });
  }, { paper: { shape: 'ellipse', w: 216, h: 134, fill: '#dbefca' }, obstacle: true });
});

test('a refused rich text write keeps the guest draft without creating a follower', async ({ browser }) => {
  await visit(browser, async ({ guest, field, scene, writes }) => {
    const before = await scene();
    await guest.route('**' + visitorNotesPath, route => route.fulfill({
      status: 409, json: { code: 'visitor_edit_changed' },
    }), { times: 1 });
    await field.fill('À copier avant de fermer');
    await field.press('End');
    await field.press('Tab');
    await expect(guest.getByText('Le post-it a changé. Vous pouvez copier votre brouillon avant de le fermer.').first()).toBeVisible();
    await expect(field).toHaveValue('À copier avant de fermer');
    expect(writtenTexts(writes)).toEqual(['À copier avant de fermer']);
    expect(await scene()).toEqual(before);
  });
});

test('a guest saves the source and cannot add the following note to a locked grid', async ({ browser }) => {
  await visit(browser, async ({ guest, field, source, scene, writes }) => {
    const before = await scene();
    await field.fill('Texte confirmé');
    await field.press('End');
    await field.press('Tab');
    await expect(guest.getByText('Le post-it est enregistré. La note suivante n’a pas pu être ouverte.')).toBeVisible();
    await expect(field).toHaveCount(0);
    const saved = await scene();
    expect(saved.revision).toBe(before.revision + 1);
    expect(saved.objects).toEqual(before.objects.map(object => object.id === source.id ? { ...object, text: 'Texte confirmé' } : object));
    expect(writtenTexts(writes)).toEqual(['Texte confirmé']);
  }, { lockedGrid: true });
});

test('in a grid of blank notes, Tab opens the next blank one: the second idea is not typed into the tool bar', async ({ browser }) => {
  const id = randomUUID();
  const texts = ['', 'Déjà écrite', '', ''];
  const notes = texts.map((text, index) => ({ id: randomUUID(), type: 'sticky', text, x: -376 + index * 184, y: -100, w: 160, h: 160, fill: '#cfe3fb', frameParentId: id }));
  const frame = { id, type: 'frame', text: 'Toutes les idées', x: -400, y: -160, w: 760, h: 260 };
  const { w, h, placements } = layoutGridArea(frame, notes);
  const area = { ...frame, w, h };
  notes.forEach((note, index) => Object.assign(note, placements[index]));
  const board = await visitorBoard(browser, { objects: [area, ...notes], gridAreas: [{ objectId: id, noteIds: notes.map(note => note.id) }], viewport: { width: 1280, height: 840 } });
  try {
    const { address } = await board.link();
    const guest = await board.open({ serviceWorkers: 'block' });
    await enterVisit(guest, address);
    await expect(visitorTool(guest, 'sticky')).toBeEnabled();
    const first = (await board.scene()).objects.find(note => note.id === notes[0].id);
    const box = await guest.getByTestId('board-canvas').boundingBox();
    await guest.mouse.dblclick(box.x + box.width / 2 + first.x + first.w / 2, box.y + box.height / 2 + first.y + first.h / 2);
    const field = guest.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    for (const text of ['Un concours', 'Une fanfare', 'Un film']) {
      await expect(field).toHaveValue('');
      await guest.keyboard.type(text);
      await guest.keyboard.press('Tab');
    }
    // Plus aucune note vide : la dernière est gardée, et le clavier reste au tableau.
    await expect(guest.getByText('Le post-it est enregistré. La note suivante n’a pas pu être ouverte.')).toBeVisible();
    expect(await guest.evaluate(() => Boolean(document.activeElement?.closest('.canevif-canvas')))).toBe(true);
    await expect.poll(async () => { const { objects } = await board.scene(); return notes.map(note => objects.find(object => object.id === note.id)?.text); })
      .toEqual(['Un concours', 'Déjà écrite', 'Une fanfare', 'Un film']);
    expect((await board.scene()).objects).toHaveLength(5);
  } finally { await board.close(); }
});
