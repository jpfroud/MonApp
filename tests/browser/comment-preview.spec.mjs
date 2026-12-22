import { expect, test } from '@playwright/test';
import { answer, button, card, expectAccessible, message, panel, pin, pins, viewport, workshop } from './comment-support.mjs';

const preview = view => view.getByRole('tooltip').filter({ has: view.locator('.comment-preview__replies') });
const steps = view => card(view).getByRole('status');

test.use({ viewport, reducedMotion: 'reduce' });

test('l’aperçu d’un fil s’ouvre au survol et au clavier, reste sous le pointeur et se ferme avec Échap', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' })));
  try {
    const [commenter, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const { note, post, open } = await workshop(page, [
      { view: commenter, name: 'Alex Bernard', role: 'commenter' }, { view: reader, name: 'Noa Lecture', role: 'viewer' },
    ]);
    const long = `Qui prépare les documents d’accueil ? ${'Il nous faut une version relue avant jeudi. '.repeat(8)}`.trim();
    const first = await post(page, { text: long, objectId: note.id });
    await post(commenter, { text: 'Je m’en occupe.', parentId: first.id });
    await post(page, { text: 'Merci !', parentId: first.id });
    const second = await post(commenter, { text: 'On garde ce coin ?', position: { x: -60, y: 170 } });
    await open(page, commenter, reader);

    // Éditeur, commentateur et lecteur lisent la même chose que dans la carte.
    for (const view of [page, commenter, reader]) {
      await expect(pin(view, first)).toBeVisible();
      await expect(pin(view, first)).not.toHaveAttribute('title');
      await expect(preview(view)).toHaveCount(0);
      await pin(view, first).hover();
      await expect(preview(view)).toBeVisible();
      await expect(preview(view)).toContainText('Camille Martin');
      await expect(preview(view)).toContainText('Qui prépare les documents d’accueil ?');
      await expect(preview(view)).toContainText('2 réponses');
      await expect(preview(view).locator('time')).toHaveAttribute('datetime', first.createdAt);
      await expect(pin(view, first)).toHaveAccessibleDescription(/Camille Martin.*2 réponses/su);
      const [mark, bubble] = await Promise.all([pin(view, first).boundingBox(), preview(view).boundingBox()]);
      expect(bubble.x).toBeGreaterThanOrEqual(mark.x + mark.width);
      expect(bubble.height).toBeLessThan(160);
      expect(bubble.x + bubble.width).toBeLessThanOrEqual(viewport.width);
      await pin(view, second).hover();
      await expect(preview(view)).toContainText('On garde ce coin ?');
      await expect(preview(view)).toContainText('Aucune réponse');
      await expect(preview(view)).toHaveCount(1);
      await view.mouse.move(viewport.width / 2 + 200, 90);
      await expect(preview(view)).toHaveCount(0);
    }

    // Le pointeur passe de la pastille à la bulle sans la perdre ; Échap la ferme sans toucher au reste.
    await pin(page, first).hover();
    await expect(preview(page)).toBeVisible();
    await preview(page).hover();
    await expect(pin(page, first)).toHaveAttribute('aria-describedby', await preview(page).getAttribute('id'));
    await expectAccessible(page);
    await expect(preview(page)).toBeVisible();
    // La molette au-dessus de la bulle agit sur le tableau.
    const left = async () => (await pin(page, first).boundingBox()).x;
    const before = await left();
    await page.mouse.wheel(40, 0);
    await expect.poll(left).toBeLessThan(before - 20);
    await page.mouse.wheel(-40, 0);
    await expect.poll(left).toBe(before);
    await expect(preview(page)).toBeVisible();
    await button(page, 'Déplacer la vue (H)').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(preview(page)).toHaveCount(0);
    await expect(button(page, 'Déplacer la vue (H)')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(button(page, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');

    // Un clic sur la bulle ouvre le fil ; elle laisse la place à la carte.
    await page.mouse.move(viewport.width / 2 + 200, 90);
    await pin(page, first).hover();
    await preview(page).click();
    await expect(message(card(page), 'Je m’en occupe.')).toBeVisible();
    await expect(preview(page)).toHaveCount(0);
    // Le clavier rendu à la pastille ne rouvre pas l’aperçu de ce qui vient d’être lu.
    await page.mouse.move(viewport.width / 2 + 200, 90);
    await page.keyboard.press('Escape');
    await expect(pin(page, first)).toBeFocused();
    await expect(preview(page)).toHaveCount(0);

    // Au clavier : la pastille suivante montre son aperçu, Entrée ouvre le fil.
    const order = await pins(page).evaluateAll(list => list.map(element => element.dataset.commentId));
    await page.keyboard.press(order.indexOf(second.id) > order.indexOf(first.id) ? 'Tab' : 'Shift+Tab');
    await expect(pin(page, second)).toBeFocused();
    await expect(preview(page)).toContainText('On garde ce coin ?');
    await page.keyboard.press('Escape');
    await expect(preview(page)).toHaveCount(0);
    await expect(pin(page, second)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(card(page)).toHaveAccessibleName('Fil de Alex Bernard');
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('la carte passe au fil précédent ou suivant dans l’ordre du volet, amène la vue et garde le clavier', async ({ page }) => {
  const { path, note, post, open } = await workshop(page);
  const linked = await post(page, { text: 'Sur le post-it', objectId: note.id });
  const near = await post(page, { text: 'Tout près', position: { x: -60, y: 170 } });
  const closed = await post(page, { text: 'Déjà réglé', position: { x: 60, y: 170 } });
  const far = await post(page, { text: 'Loin du reste', position: { x: 4200, y: -2600 } });
  const resolved = await page.request.patch(`${path}/comments/${closed.id}`, { data: { resolved: true } });
  expect(resolved.status()).toBe(200);
  await open(page);
  await button(page, 'Commentaires').click();
  await expect(panel(page).getByRole('article')).toHaveCount(3);
  const order = await panel(page).getByRole('article').evaluateAll(list => list.map(element => element.dataset.threadId));
  await expectAccessible(page);
  await button(panel(page), 'Fermer le volet').click();
  const texts = new Map([linked, near, far].map(({ id, text }) => [id, text]));

  await pin(page, linked).click();
  await expect(answer(card(page))).toBeFocused();
  const start = order.indexOf(linked.id);
  await expect(steps(page)).toContainText(`${start + 1} sur 3`);
  await expectAccessible(page);
  await page.keyboard.type('Réponse commencée');
  await button(card(page), 'Fil suivant').focus();
  for (let move = 1; move <= 3; move++) {
    const id = order[(start + move) % 3];
    await page.keyboard.press('Enter');
    await expect(message(card(page), texts.get(id))).toBeVisible();
    await expect(steps(page)).toContainText(`${(start + move) % 3 + 1} sur 3`);
    await expect(button(card(page), 'Fil suivant')).toBeFocused();
    await expect(pin(page, { id })).toBeVisible();
    await expect(pin(page, { id })).toHaveAttribute('data-active', 'true');
    // La carte rejoint sa pastille, dans l’écran.
    await expect.poll(async () => {
      const [mark, opened] = await Promise.all([pin(page, { id }).boundingBox(), card(page).boundingBox()]);
      return mark.x >= 0 && mark.x + mark.width <= viewport.width && opened.x + opened.width <= viewport.width
        && Math.min(Math.abs(opened.x - mark.x - mark.width), Math.abs(mark.x - opened.x - opened.width)) < 16;
    }).toBe(true);
  }
  // De retour au premier fil, la réponse commencée est toujours là.
  await expect(answer(card(page))).toHaveValue('Réponse commencée');
  await button(card(page), 'Fil précédent').click();
  await expect(message(card(page), texts.get(order[(start + 2) % 3]))).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(pin(page, { id: order[(start + 2) % 3] })).toBeFocused();
});

test('sur téléphone, l’appui ouvre le fil sans aperçu et les flèches découvrent chaque repère', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    const { post, open } = await workshop(page);
    const low = await post(page, { text: 'En bas de la vue', position: { x: 40, y: 230 } });
    const far = await post(page, { text: 'Plus loin', position: { x: 1500, y: 900 } });
    await open(page);
    await pin(page, low).tap();
    await expect(message(card(page), low.text)).toBeVisible();
    await expect(preview(page)).toHaveCount(0);
    for (const thread of [far, low]) {
      await button(card(page), 'Fil suivant').tap();
      await expect(message(card(page), thread.text)).toBeVisible();
      await expect.poll(async () => {
        const [sheet, mark, arrow] = await Promise.all([card(page).boundingBox(), pin(page, thread).boundingBox(), button(card(page), 'Fil suivant').boundingBox()]);
        return Boolean(mark) && mark.y + mark.height <= sheet.y && mark.x >= 0 && mark.x + mark.width <= 390 && sheet.x >= 0 && sheet.x + sheet.width <= 390;
      }).toBe(true);
      await expect(preview(page)).toHaveCount(0);
    }
    await button(card(page), 'Fermer').tap();
    await expect(card(page)).toHaveCount(0);
  } finally { await context.close(); }
});
