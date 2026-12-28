import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { bubble, button, card, expectTip, field, pin, pins, screenPoint, viewport, workshop } from './comment-support.mjs';
import { announcedKeys, shortcutsPanel } from './shortcuts-support.mjs';
import { openCommandPalette, openFacilitation } from './support.mjs';

const surface = view => view.getByTestId('board-canvas');
const tool = view => button(view, 'Commentaire (C)');
const selection = view => button(view, 'Sélection (V)');
const target = view => view.locator('.comment-drop-target');
const hint = view => view.getByRole('status').filter({ hasText: /Cliquez sur un objet ou à un endroit libre|Touchez un objet ou un endroit libre/u });
const toolNames = view => view.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button')
  .evaluateAll(list => list.map(element => element.getAttribute('aria-label')));
const middle = object => ({ x: object.x + object.w / 2, y: object.y + object.h / 2 });

test.use({ viewport, reducedMotion: 'reduce' });

async function expectArmed(view) {
  await expect(tool(view)).toHaveAttribute('aria-pressed', 'true');
  await expect(hint(view)).toBeVisible();
}

async function expectSelecting(view) {
  await expect(selection(view)).toHaveAttribute('aria-pressed', 'true');
  await expect(tool(view)).toHaveAttribute('aria-pressed', 'false');
  await expect(hint(view)).toHaveCount(0);
}

test('l’icône Commentaire marque l’objet visé, se pose d’un clic et rend la sélection', async ({ page }) => {
  const { note, zone, comments, post, open } = await workshop(page);
  const witness = await post(page, { text: 'Repère', position: { x: -60, y: 170 } });
  await open(page);
  const names = await toolNames(page);
  expect(names.indexOf('Commentaire (C)')).toBe(names.indexOf('Texte (T)') + 1);

  await tool(page).click();
  await expectArmed(page);
  await expect(surface(page)).toHaveCSS('cursor', /^url\(/u);
  const over = await screenPoint(page, middle(note));
  await page.mouse.move(over.x, over.y);
  await expect(target(page)).toBeVisible();
  const corner = await screenPoint(page, note);
  await expect.poll(async () => {
    const box = await target(page).boundingBox();
    return Math.max(Math.abs(box.x - corner.x), Math.abs(box.y - corner.y), Math.abs(box.width - note.w), Math.abs(box.height - note.h));
  }).toBeLessThanOrEqual(2);
  // Le vide d’une zone est un endroit libre.
  const inside = middle(zone);
  const free = await screenPoint(page, inside);
  await page.mouse.move(free.x, free.y);
  await expect(target(page)).toBeHidden();

  // Un glisser déplace la vue ; il ne pose rien et garde l’outil.
  const before = await pin(page, witness).boundingBox();
  await page.mouse.down();
  await page.mouse.move(free.x + 80, free.y + 40, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => {
    const box = await pin(page, witness).boundingBox();
    return [Math.round(box.x - before.x), Math.round(box.y - before.y)];
  }).toEqual([80, 40]);
  await expectArmed(page);
  await expect(bubble(page)).toHaveCount(0);
  await page.mouse.down();
  await page.mouse.move(free.x, free.y, { steps: 5 });
  await page.mouse.up();
  await expectTip(page, witness, witness.position);

  // Sur l’objet : le fil s’y attache.
  await page.mouse.click(over.x, over.y);
  await expect(bubble(page)).toHaveAccessibleName(`Nouveau commentaire sur « ${note.text} »`);
  await expect(field(bubble(page))).toBeFocused();
  await expectSelecting(page);
  await page.keyboard.type('Qui s’en charge ?');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await comments()).length).toBe(2);
  const linked = (await comments()).at(-1);
  expect(linked).toMatchObject({ text: 'Qui s’en charge ?', objectId: note.id });
  await expect(pin(page, linked)).toBeFocused();
  await expectSelecting(page);

  // Dans le vide : à cet endroit. Un double-clic n’ouvre qu’une bulle et garde sa saisie.
  await tool(page).click();
  await page.mouse.dblclick(free.x, free.y);
  await expect(field(bubble(page))).toBeFocused();
  await page.keyboard.type('Une décision par ligne');
  await expect(field(bubble(page))).toHaveValue('Une décision par ligne');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await comments()).length).toBe(3);
  const placed = (await comments()).at(-1);
  expect(placed).toMatchObject({ text: 'Une décision par ligne', objectId: null, position: inside });
  await expectTip(page, placed, inside);
  await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);

  // Cliquer une pastille pendant le mode lit son fil et quitte le mode.
  await tool(page).click();
  await pin(page, linked).click();
  await expect(card(page)).toBeVisible();
  await expectSelecting(page);
});

test('C bref passe au mode commentaire, C tenu trace toujours une liaison, et C s’écrit dans un post-it sélectionné', async ({ page }) => {
  const other = { id: randomUUID(), type: 'sticky', text: 'Répartir les essais', x: -100, y: -190, w: 160, h: 130 };
  const { path, note, open } = await workshop(page, [], [other]);
  await open(page);
  const canvas = surface(page);
  const objects = async () => (await (await page.request.get(path)).json()).objects;
  const connectors = async () => (await objects()).filter(({ type }) => type === 'connector').map(({ fromId, toId }) => [fromId, toId]);
  const from = await screenPoint(page, middle(note));
  const to = await screenPoint(page, middle(other));
  const empty = await screenPoint(page, { x: -60, y: 200 });

  // C, C de nouveau, Échap et un autre outil.
  await canvas.press('c');
  await expectArmed(page);
  await canvas.press('c');
  await expectSelecting(page);
  await canvas.press('c');
  await expectArmed(page);
  await canvas.press('Escape');
  await expectSelecting(page);
  await canvas.press('n');
  await expect(button(page, 'Post-it (N)')).toHaveAttribute('aria-expanded', 'true');
  await canvas.press('c');
  await expectArmed(page);
  await expect(button(page, 'Post-it (N)')).toHaveAttribute('aria-expanded', 'false');
  await canvas.press('h');
  await expect(button(page, 'Déplacer la vue (H)')).toHaveAttribute('aria-pressed', 'true');
  await expect(tool(page)).toHaveAttribute('aria-pressed', 'false');
  // Depuis la barre d’outils aussi, et jamais avec Ctrl.
  await selection(page).focus();
  await page.keyboard.press('c');
  await expectArmed(page);
  await page.keyboard.press('c');
  await expectSelecting(page);
  await canvas.press('Control+c');
  await expectSelecting(page);

  // Tenu : un clic sans tracé ne change pas d’outil, un tracé relie les deux objets.
  await page.mouse.move(empty.x, empty.y);
  await page.keyboard.down('c');
  await expect(button(page, 'Formes et connecteurs')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('c');
  await expectSelecting(page);
  await page.mouse.move(from.x, from.y);
  await page.keyboard.down('c');
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(connectors).toEqual([[note.id, other.id]]);
  await page.keyboard.up('c');
  await expectSelecting(page);
  await expect(bubble(page)).toHaveCount(0);

  // La liaison est sélectionnée : C n’entre pas en mode commentaire. Dans un post-it sélectionné, la lettre s’écrit.
  await canvas.press('c');
  await expectSelecting(page);
  await page.mouse.click(from.x, from.y);
  await expect(page.locator('.canevif-canvas__selection-toolbar[data-positioned]')).toBeVisible();
  await page.keyboard.press('c');
  await expect(page.getByTestId('canvas-text-editor')).toHaveValue(`${note.text}c`);
  await expectSelecting(page);
  await expect(bubble(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await objects()).find(({ id }) => id === note.id).text).toBe(`${note.text}c`);
  // L’icône reste un choix explicite ; Entrée commente alors l’objet sélectionné, et C quitte.
  await tool(page).click();
  await expectArmed(page);
  await canvas.press('c');
  await expectSelecting(page);
  await tool(page).click();
  await canvas.press('Enter');
  await expect(bubble(page)).toHaveAccessibleName(`Nouveau commentaire sur « ${note.text}c »`);
  await expectSelecting(page);
  await page.keyboard.type('cc');
  await expect(field(bubble(page))).toHaveValue('cc');
  await expectSelecting(page);
});

test('un commentateur n’a que l’outil Commentaire et C l’arme aussitôt ; un lecteur n’a rien', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' })));
  try {
    const [commenter, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const { note, comments, open } = await workshop(page, [
      { view: commenter, name: 'Alex Bernard', role: 'commenter' }, { view: reader, name: 'Noa Lecture', role: 'viewer' },
    ]);
    await open(commenter, reader);
    expect(await toolNames(commenter)).toEqual(['Sélection (V)', 'Déplacer la vue (H)', 'Commentaire (C)']);
    expect(await toolNames(reader)).toEqual(['Sélection (V)', 'Déplacer la vue (H)']);

    // Sans connecteur à tenir, la touche n’attend pas d’être relâchée.
    await surface(commenter).focus();
    await commenter.keyboard.down('c');
    await expectArmed(commenter);
    await commenter.keyboard.up('c');
    await expectArmed(commenter);
    const over = await screenPoint(commenter, middle(note));
    await commenter.mouse.move(over.x, over.y);
    await expect(target(commenter)).toBeVisible();
    await commenter.mouse.click(over.x, over.y);
    await expect(field(bubble(commenter))).toBeFocused();
    await commenter.keyboard.type('Je peux aider');
    await commenter.keyboard.press('Enter');
    await expect.poll(comments).toMatchObject([{ text: 'Je peux aider', objectId: note.id, authorName: 'Alex Bernard' }]);

    // Le serveur l’a, la page l’apprend ensuite : sa bulle se ferme et la pastille prend le curseur.
    await expect(bubble(commenter)).toHaveCount(0);
    await expect(pins(commenter).first()).toBeFocused();

    // Au clavier seul : Entrée pose le commentaire au centre de la vue.
    await surface(commenter).press('c');
    await surface(commenter).press('Enter');
    await expect(field(bubble(commenter))).toBeFocused();
    await commenter.keyboard.type('Au centre');
    await commenter.keyboard.press('Enter');
    await expect.poll(async () => (await comments()).at(-1)).toMatchObject({ text: 'Au centre', objectId: null, position: { x: 0, y: 0 } });
    await commenter.mouse.click(over.x, over.y);
    await surface(commenter).press('c');
    await expectSelecting(commenter);

    await surface(reader).press('c');
    const empty = await screenPoint(reader, { x: -60, y: 200 });
    await reader.mouse.click(empty.x, empty.y);
    await expect(bubble(reader)).toHaveCount(0);
    await expect(hint(reader)).toHaveCount(0);
    await expect(pins(reader)).toHaveCount(2);
    for (const view of [commenter, reader]) {
      await surface(view).press('?');
      await expect(await announcedKeys(view, 'Sélection')).toHaveText('V');
      const announced = await announcedKeys(view, 'Commentaire');
      if (view === commenter) await expect(announced).toHaveText('C');
      else await expect(announced).toHaveCount(0);
      await button(shortcutsPanel(view), 'Fermer le volet').click();
    }
    await openCommandPalette(reader);
    await expect(reader.getByRole('dialog', { name: 'Actions', exact: true }).getByRole('button', { name: 'Commentaire', exact: true })).toHaveCount(0);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

async function expectNothingPlaced(view) {
  await surface(view).press('c');
  const empty = await screenPoint(view, { x: -60, y: 200 });
  await view.mouse.click(empty.x, empty.y);
  await expect(hint(view)).toHaveCount(0);
  await expect(bubble(view)).toHaveCount(0);
}

test('l’outil se désarme pendant un mode privé et un vote', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' })));
  try {
    const [editor, commenter] = await Promise.all(contexts.map(context => context.newPage()));
    const { open, comments } = await workshop(page, [
      { view: editor, name: 'Alex Bernard', role: 'editor' }, { view: commenter, name: 'Noa Avis', role: 'commenter' },
    ]);
    await open(page, editor, commenter);
    for (const view of [editor, commenter]) {
      await surface(view).press('c');
      await expectArmed(view);
    }
    await openFacilitation(page, 'Mode privé');
    await button(page, 'Lancer le mode privé').click();
    for (const view of [editor, commenter]) {
      await expect(view.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
      await expect(tool(view)).toHaveCount(0);
      await expect(selection(view)).toHaveAttribute('aria-pressed', 'true');
      await expectNothingPlaced(view);
    }
    await button(page, 'Terminer').click();
    const reveal = page.getByRole('dialog', { name: 'Terminer le mode privé ?' });
    await button(reveal, 'Révéler').click();
    for (const view of [editor, commenter]) {
      await expect(tool(view)).toBeEnabled();
      await surface(view).press('c');
      await expectArmed(view);
    }

    // Vote : le clic y désigne un objet.
    await button(page, 'Animer').click();
    await page.getByRole('menuitem', { name: 'Vote', exact: true }).press('ArrowRight');
    await page.getByRole('menuitem', { name: 'Lancer un vote', exact: true }).click();
    await button(page.getByRole('dialog', { name: 'Lancer un vote', exact: true }), 'Lancer le vote').click();
    await button(page, 'Plus tard').click();
    for (const view of [editor, commenter]) {
      const vote = view.getByRole('region', { name: 'Vote en cours', exact: true });
      await button(view, 'Commencer à voter').click();
      await expect(tool(view)).toHaveCount(0);
      await expectNothingPlaced(view);
    }
    const vote = page.getByRole('region', { name: 'Vote en cours', exact: true });
    await button(vote, 'Terminer').click();
    await button(page.getByRole('dialog', { name: 'Terminer le vote ?', exact: true }), 'Terminer').click();
    for (const view of [editor, commenter]) await expect(tool(view)).toBeEnabled();
    expect(await comments()).toEqual([]);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('une coupure désarme l’outil, qui revient avec la connexion', async ({ page }) => {
  const { comments, open } = await workshop(page);
  const links = [];
  let online = true;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    if (!online) { void route.close({ code: 4001, reason: 'Coupure de recette' }); return; }
    links.push(route);
    route.connectToServer();
  });
  await open(page);
  await surface(page).press('c');
  await expectArmed(page);
  online = false;
  await links.at(-1).close({ code: 4001, reason: 'Coupure de recette' });
  await expect(tool(page)).toBeDisabled();
  await expect(selection(page)).toHaveAttribute('aria-pressed', 'true');
  await expectNothingPlaced(page);
  online = true;
  await expect(tool(page)).toBeEnabled({ timeout: 15_000 });
  await expect(selection(page)).toHaveAttribute('aria-pressed', 'true');
  await surface(page).press('c');
  await expectArmed(page);
  expect(await comments()).toEqual([]);
});

test('sur téléphone, l’outil se pose du doigt et la bulle du bas reste ouverte sous le même appui', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    const { note, comments, open } = await workshop(page);
    await open(page);
    await tool(page).tap();
    await expectArmed(page);
    const over = await screenPoint(page, { x: note.x + note.w - 20, y: note.y + note.h / 2 });
    await page.touchscreen.tap(over.x, over.y);
    await expect(bubble(page)).toHaveAccessibleName(`Nouveau commentaire sur « ${note.text} »`);
    const close = await button(bubble(page), 'Fermer').boundingBox();
    await button(bubble(page), 'Fermer').tap();
    await expect(bubble(page)).toHaveCount(0);

    // Au même endroit que ce bouton : le clic qui suit l’appui ne referme pas la bulle.
    await tool(page).tap();
    await page.touchscreen.tap(close.x + close.width / 2, close.y + close.height / 2);
    await expect(bubble(page)).toHaveAccessibleName('Nouveau commentaire');
    await expect(field(bubble(page))).toBeFocused();
    await field(bubble(page)).pressSequentially('Prévoir un second micro');
    await button(bubble(page), 'Envoyer').tap();
    await expect(bubble(page)).toHaveCount(0);
    await expect.poll(comments).toMatchObject([{ text: 'Prévoir un second micro', objectId: null }]);
    await expect(pins(page)).toHaveCount(1);
  } finally { await context.close(); }
});
