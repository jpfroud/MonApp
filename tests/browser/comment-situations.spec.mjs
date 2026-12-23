import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { answer, button, card, drag, expectTip, message, pin, pins, screenPoint, viewport, workshop } from './comment-support.mjs';
import { openFacilitation } from './support.mjs';

test.use({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });

test('déplacer un fil pendant qu’une autre personne y répond garde son texte et emporte la réponse', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const { comments, post, open } = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'commenter' }]);
    const thread = await post(page, { text: 'Qui s’en charge ?', position: { x: -60, y: 60 } });
    await open(page, other);
    await pin(other, thread).click();
    await expect(answer(card(other))).toBeFocused();
    await answer(card(other)).pressSequentially('Je prends ');

    const moved = { x: 40, y: -90 };
    await drag(page, pin(page, thread), await screenPoint(page, moved));
    for (const view of [page, other]) await expectTip(view, thread, moved);
    await expect(answer(card(other))).toBeFocused();
    await expect(answer(card(other))).toHaveValue('Je prends ');
    await other.keyboard.type('la suite.');
    await other.keyboard.press('Enter');
    await expect(message(card(other), 'Je prends la suite.')).toBeVisible();
    await expect.poll(async () => (await comments()).map(({ text, position }) => [text, position]))
      .toEqual([[thread.text, moved], ['Je prends la suite.', moved]]);
    await expect(pin(page, thread)).toHaveAccessibleName('Ouvrir le fil de Camille Martin : 2 messages');
  } finally { await context.close(); }
});

test('une présentation commune retire les pastilles de chacun, puis les rend avec la réponse commencée', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const { note, post, open } = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'editor' }]);
    const free = await post(page, { text: 'À trancher ensemble', position: { x: 60, y: 120 } });
    await post(page, { text: 'Sur la note', objectId: note.id });
    await open(page, other);
    for (const view of [page, other]) await expect(pins(view)).toHaveCount(2);
    await pin(other, free).click();
    await answer(card(other)).fill('Réponse commencée');

    await openFacilitation(page, 'Lancer une présentation commune');
    const join = button(other, 'Rejoindre la présentation');
    await expect(join).toBeVisible();
    for (const view of [page, other]) {
      await expect(pins(view)).toHaveCount(0);
      await expect(card(view)).toHaveCount(0);
    }
    await join.click();
    await expect(button(other, 'Quitter la présentation')).toBeVisible();
    await expect(pins(other)).toHaveCount(0);

    await button(page, 'Arrêter la présentation commune').click();
    for (const view of [page, other]) await expect(pins(view)).toHaveCount(2);
    await pin(other, free).click();
    await expect(answer(card(other))).toHaveValue('Réponse commencée');
  } finally { await context.close(); }
});

test('supprimer deux notes avec leur lien laisse le commentaire au milieu du trait, et annuler rend le tout', async ({ page }) => {
  const notes = [-260, 100].map((x, index) => ({ id: randomUUID(), type: 'sticky', text: `Étape ${index + 1}`, x, y: 60, w: 120, h: 120 }));
  // Le trait suit ses notes : la place enregistrée avec lui est ancienne, et ne doit pas servir.
  const link = { id: randomUUID(), type: 'connector', x: 300, y: -200, w: 10, h: 10, fromId: notes[0].id, toId: notes[1].id };
  const { path, comments, post, open } = await workshop(page, [], [...notes, link]);
  const thread = await post(page, { text: 'À confirmer', objectId: link.id });
  await open(page);
  const scene = async () => (await (await page.request.get(path)).json()).objects.map(({ id }) => id);
  const before = (await scene()).sort();
  const place = async () => (await comments()).map(({ objectId, position }) => ({ objectId, position }));

  await expect(pin(page, thread)).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await expect.poll(scene).toEqual([]);
  await expect.poll(place).toEqual([{ objectId: null, position: { x: -20, y: 120 } }]);
  await expectTip(page, thread, { x: -20, y: 120 });

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(place).toEqual([{ objectId: link.id, position: undefined }]);
  await expect.poll(async () => (await scene()).sort()).toEqual(before);
  await expect(pin(page, thread)).toBeVisible();
});

test('une pastille suit son post-it quand une autre personne range la zone en grille', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const other = await context.newPage();
    const notes = ['Idée A', 'Idée B'].map((text, index) => ({ id: randomUUID(), type: 'sticky', text, x: -330 + index * 180, y: 90, w: 150, h: 60 }));
    const { path, post, open } = await workshop(page, [{ view: other, name: 'Alex Bernard', role: 'editor' }], notes);
    const thread = await post(page, { text: 'Première idée', objectId: notes[0].id });
    await open(page, other);

    const scene = async () => new Map((await (await other.request.get(path)).json()).objects.map(object => [object.id, object]));
    await button(page, 'Tableaux et zones').click();
    await button(page.locator('#tables-panel'), 'Zone en grille').click();
    const readGrid = async () => [...(await scene()).values()].find(object => object.gridArea);
    await expect.poll(async () => (await readGrid())?.gridArea.noteIds).toEqual([]);
    await page.keyboard.press('Escape');

    // L’ajout de la zone peut déplacer la vue : tout se mesure depuis une note dont la place est connue.
    const boardToScreen = async view => {
      const [mark, objects] = [await pin(view, thread).boundingBox(), await scene()];
      const { x, y, w } = objects.get(notes[0].id);
      return point => ({ x: mark.x + point.x - (x + w), y: mark.y + point.y - y });
    };
    async function drop(note, target) {
      const toScreen = await boardToScreen(page);
      const { x, y, w, h } = (await scene()).get(note.id);
      const [start, end] = [toScreen({ x: x + w / 2 + 12, y: y + h / 2 - 12 }), toScreen({ x: target.x + 12, y: target.y - 12 })];
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      try { await page.mouse.move(end.x, end.y, { steps: 6 }); } finally { await page.mouse.up(); }
    }
    const grid = await readGrid();
    const order = async () => (await readGrid()).gridArea.noteIds;
    await drop(notes[0], { x: grid.x + 90, y: grid.y + 45 });
    await expect.poll(order).toEqual([notes[0].id]);
    // La barre du post-it posé passe sous la zone, par-dessus l’autre post-it : on la range avant de le saisir.
    const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await expect(bar).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
    await drop(notes[1], { x: grid.x + 300, y: grid.y + 45 });
    await expect.poll(order).toEqual([notes[0].id, notes[1].id]);

    const settled = async view => ({ note: (await scene()).get(notes[0].id), mark: await pin(view, thread).boundingBox() });
    const before = await Promise.all([page, other].map(settled));
    await drop(notes[1], { x: grid.x + 30, y: grid.y + 40 });
    await expect.poll(order).toEqual([notes[1].id, notes[0].id]);
    for (const [index, view] of [page, other].entries()) {
      await expect.poll(async () => {
        const { note, mark } = await settled(view);
        const travelled = note.x - before[index].note.x;
        return travelled > 0 ? Math.round(mark.x - before[index].mark.x - travelled) : NaN;
      }).toBe(0);
      await expect(pin(view, thread)).toHaveAttribute('data-object-id', notes[0].id);
    }
  } finally { await context.close(); }
});
