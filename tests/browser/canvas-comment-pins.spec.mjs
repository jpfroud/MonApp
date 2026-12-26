import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, grantByApi, registerByApi, setCanvasWheelMode, openVersionHistory, openVersionDetails, closeVersionHistory } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const panel = page => page.getByRole('complementary', { name: 'Commentaires', exact: true });
const card = page => page.getByRole('dialog', { name: /^Fil de /u });
const pins = page => page.getByTestId('canvas-comment-pin');
const pin = (page, object) => pins(page).and(page.locator(`[data-object-id="${object.id}"]`));
const threadPin = (page, thread) => pins(page).and(page.locator(`[data-comment-id="${thread.id}"]`));
const message = (scope, text) => scope.locator('.comment-message').filter({ hasText: text });
const pinName = (author, count, object, unread = false) => `Ouvrir le fil de ${author} : ${count} message${count === 1 ? '' : 's'}${unread ? ', non lu' : ''}, sur « ${object.text} »`;

async function fixture(page) {
  const first = { id: randomUUID(), type: 'sticky', text: 'Préparer l’accueil', x: -210, y: -108, w: 168, h: 126, fill: '#f9e1a9' };
  const second = { ...first, id: randomUUID(), text: 'Répartir les essais', x: 120, y: 82, fill: '#d6e5f4' };
  const response = await page.request.post('/api/boards/import', {
    data: { name: 'Coordination de l’atelier', objects: [first, second] },
  });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const path = `/api/boards/${board.id}`;
  const startView = await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(startView.ok()).toBe(true);
  return { board, path, first, second };
}

async function open(page, board) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const closePanel = button(page, 'Fermer le volet');
  if (await closePanel.isVisible()) await closePanel.click();
  await expect(page.getByRole('button', { name: /^Niveau de zoom/ })).toHaveText('100%');
  return page.getByTestId('board-canvas');
}

async function postComment(page, path, text, object, root) {
  const response = await page.request.post(`${path}/comments`, {
    data: { text, objectId: object?.id, parentId: root?.id },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).comment;
}

async function resolveComment(page, path, comment, resolved) {
  const response = await page.request.patch(`${path}/comments/${comment.id}`, { data: { resolved } });
  expect(response.ok()).toBe(true);
  const updated = (await response.json()).comment;
  expect(updated.resolved).toBe(resolved);
  return updated;
}

async function noteCenter(canvas, note) {
  const bounds = await canvas.boundingBox();
  expect(bounds).toBeTruthy();
  return { x: bounds.x + bounds.width / 2 + note.x + note.w / 2,
    y: bounds.y + bounds.height / 2 + note.y + note.h / 2 };
}

function paintedBounds(canvas, fill) {
  const color = [1, 3, 5].map(offset => Number.parseInt(fill.slice(offset, offset + 2), 16));
  return canvas.evaluate((surface, [red, green, blue]) => {
    const { width, height } = surface;
    const pixels = surface.getContext('2d').getImageData(0, 0, width, height).data;
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = (y * width + x) * 4;
        if (pixels[index] !== red || pixels[index + 1] !== green || pixels[index + 2] !== blue || pixels[index + 3] !== 255) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < 0) return null;
    const box = surface.getBoundingClientRect();
    return { x: box.x + left * box.width / width, y: box.y + top * box.height / height,
      width: (right + 1 - left) * box.width / width, height: (bottom + 1 - top) * box.height / height };
  }, color);
}

/** Écart entre la pastille et le coin en haut à droite de son objet. */
function cornerOffset(marker, painted) {
  return { x: marker.x - painted.x - painted.width, y: marker.y - painted.y };
}

test('un lecteur ouvre les fils au clavier et retrouve le focus après une résolution en direct', async ({ page, browser, baseURL }, testInfo) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Camille Atelier'), registerByApi(reader, 'Alex Lecture')]);
    const { board, path, first, second } = await fixture(page);
    await grantByApi(page, board.id, email, 'viewer');
    const closed = await postComment(page, path, 'Les horaires sont confirmés.', second);
    await resolveComment(page, path, closed, true);
    await postComment(page, path, 'Rappel général pour les participants.');
    const canvas = await open(reader, board);
    const firstThread = await postComment(page, path, 'Qui prépare les documents ?', first);
    const reply = await postComment(page, path, 'Je peux préparer les documents.', undefined, firstThread);
    const secondThread = await postComment(page, path, 'Quel matériel faut-il apporter ?', first);
    const trigger = threadPin(reader, firstThread);
    const secondTrigger = threadPin(reader, secondThread);
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveRole('button');
    await expect(trigger).toHaveAccessibleName(pinName('Camille Atelier', 2, first, true));
    await expect(secondTrigger).toHaveAccessibleName(pinName('Camille Atelier', 1, first, true));
    await expect(pin(reader, second)).toHaveCount(0);
    await expect(pins(reader).filter({ visible: true })).toHaveCount(2);
    // Deux fils sur un même objet se tiennent l’un sous l’autre.
    const [upper, lower] = await Promise.all([trigger.boundingBox(), secondTrigger.boundingBox()]);
    expect(lower.y).toBeGreaterThanOrEqual(upper.y + upper.height);

    await canvas.focus();
    for (let step = 0; step < 12 && !await trigger.evaluate(element => element === document.activeElement); step++) {
      await reader.keyboard.press('Tab');
    }
    await expect(trigger).toBeFocused();
    if (testInfo.project.name === 'chromium') {
      await reader.screenshot({ path: testInfo.outputPath('fils-sur-le-canevas.png') });
    }
    await reader.keyboard.press('Enter');
    await expect(card(reader)).toBeFocused();
    await expect(card(reader)).toHaveAccessibleName(`Fil de Camille Atelier sur « ${first.text} »`);
    await expect(message(card(reader), firstThread.text)).toBeVisible();
    await expect(message(card(reader), reply.text)).toBeVisible();
    await expect(message(card(reader), secondThread.text)).toHaveCount(0);
    await expect(panel(reader)).toHaveCount(0);
    await expect(card(reader).getByRole('textbox')).toHaveCount(0);
    await expect(button(card(reader), 'Résoudre le fil')).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await expect(card(reader)).toHaveCount(0);
    await expect(trigger).toBeFocused();

    // La lecture n’est pas coupée par une résolution venue d’ailleurs ; sans pastille, le clavier rejoint le canevas.
    await reader.keyboard.press('Enter');
    await resolveComment(page, path, firstThread, true);
    await expect(trigger).toHaveCount(0);
    await expect(card(reader).getByText('Résolu', { exact: true })).toBeVisible();
    await expect(card(reader)).toBeFocused();
    await expect(secondTrigger).toBeVisible();
    await reader.keyboard.press('Escape');
    await expect(card(reader)).toHaveCount(0);
    await expect(canvas).toBeFocused();

    await secondTrigger.press('Space');
    await expect(message(card(reader), secondThread.text)).toBeVisible();
    await resolveComment(page, path, secondThread, true);
    await expect(pins(reader)).toHaveCount(0);
    await button(card(reader), 'Fermer').click();
    await expect(canvas).toBeFocused();

    const reopened = await resolveComment(page, path, firstThread, false);
    await expect(trigger).toHaveAccessibleName(pinName('Camille Atelier', 2, first));
    const deletion = await page.request.delete(`${path}/comments/${reopened.id}?expectedVersion=${reopened.version}`);
    expect(deletion.ok()).toBe(true);
    await expect(trigger).toHaveAccessibleName(pinName('Camille Atelier', 1, first));
    await trigger.click();
    await expect(message(card(reader), 'Commentaire supprimé')).toBeVisible();
    await expect(message(card(reader), reply.text)).toBeVisible();
  } finally { await context.close(); }
});

test('une pastille suit le post-it après un déplacement distant et reste ancrée au zoom', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Camille Déplacements'), registerByApi(reader, 'Alex Observation')]);
    const { board, path, first } = await fixture(page);
    await grantByApi(page, board.id, email, 'viewer');
    await postComment(page, path, 'Vérifier la liste de matériel.', first);
    const [ownerCanvas, canvas] = await Promise.all([open(page, board), open(reader, board)]);
    const trigger = pin(reader, first);
    await expect(trigger).toBeVisible();
    let initial;
    await expect.poll(async () => {
      const marker = await trigger.boundingBox();
      const painted = await paintedBounds(canvas, first.fill);
      if (!marker || !painted) return null;
      const offset = cornerOffset(marker, painted);
      initial = { marker, painted, offset };
      // La pastille mord sur le bord droit, sous le coin.
      return { overlaps: offset.x < 0 && offset.x > -marker.width / 2, below: offset.y > 0 && offset.y + marker.height < painted.height };
    }).toEqual({ overlaps: true, below: true });
    const { marker: before, painted: paintedBefore, offset } = initial;

    const from = await noteCenter(ownerCanvas, first);
    const shift = { x: 138, y: 48 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    try { await page.mouse.move(from.x + shift.x, from.y + shift.y, { steps: 6 }); }
    finally { await page.mouse.up(); }
    await expect.poll(async () => {
      const current = await trigger.boundingBox();
      return current && { x: Math.round(current.x - before.x), y: Math.round(current.y - before.y) };
    }).toEqual(shift);
    // Le déplacement arrive en mouvement : le dessin finit sa course un instant après la pastille.
    const paintedAfter = { ...paintedBefore, x: paintedBefore.x + shift.x, y: paintedBefore.y + shift.y };
    await expect.poll(() => paintedBounds(canvas, first.fill)).toEqual(paintedAfter);

    const zoom = reader.getByRole('button', { name: /^Niveau de zoom/ });
    await zoom.click();
    await reader.getByRole('menuitemradio', { name: '150 %', exact: true }).click();
    await expect(zoom).toHaveText('150%');
    await expect.poll(async () => {
      const painted = await paintedBounds(canvas, first.fill);
      const marker = await trigger.boundingBox();
      if (!painted || !marker) return Infinity;
      const zoomedOffset = cornerOffset(marker, painted);
      return Math.max(Math.abs(painted.width - paintedAfter.width * 1.5), Math.abs(marker.width - before.width),
        Math.abs(zoomedOffset.x - offset.x), Math.abs(zoomedOffset.y - offset.y));
    }).toBeLessThanOrEqual(1.5);

    await canvas.hover();
    await reader.mouse.wheel(1500, 0);
    await expect(trigger).toBeHidden();
    await reader.mouse.wheel(-1500, 0);
    await expect(trigger).toBeVisible();
  } finally { await context.close(); }
});

test('la pastille quitte la tabulation dès que la note sort entièrement du canevas', async ({ page }) => {
  await registerByApi(page, 'Camille Bord du canevas');
  const { board, path, first, second } = await fixture(page);
  await postComment(page, path, 'Regarder le bord de la fiche.', first);
  const canvas = await open(page, board);
  const trigger = pin(page, first);
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveAttribute('tabindex', '0');
  await expect.poll(async () => Boolean(await paintedBounds(canvas, first.fill)) && Boolean(await paintedBounds(canvas, second.fill))).toBe(true);
  const surface = await canvas.boundingBox();
  const before = await paintedBounds(canvas, first.fill);
  const witness = await paintedBounds(canvas, second.fill);
  expect(surface && before && witness).toBeTruthy();
  const noteRight = before.x + before.width;
  const gap = witness.x - noteRight;
  const outside = 16;
  const travel = Math.round(noteRight - surface.x + outside);

  await canvas.hover();
  await page.mouse.wheel(travel, 0);
  await expect.poll(async () => {
    const painted = await paintedBounds(canvas, second.fill);
    return painted && Math.round(painted.x - gap - surface.x);
  }).toBe(-outside);
  await expect.poll(() => paintedBounds(canvas, first.fill)).toBeNull();
  await expect(trigger).toBeHidden();
  await expect(trigger).toHaveAttribute('tabindex', '-1');

  await page.mouse.wheel(-travel, 0);
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveAttribute('tabindex', '0');
});

test('les pastilles réapparaissent au relâchement d’un pincement déjà affiché', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Le pincement natif est injecté avec le protocole DevTools de Chromium.');
  await page.setViewportSize({ width: 760, height: 650 });
  await registerByApi(page, 'Camille Pincement');
  const { board, path, first } = await fixture(page);
  await postComment(page, path, 'Revoir la fiche après le zoom.', first);
  const canvas = await open(page, board);
  const trigger = pin(page, first);
  await expect(trigger).toBeVisible();
  const surface = await canvas.boundingBox();
  expect(surface).toBeTruthy();
  const center = { x: Math.round(surface.x + surface.width / 2), y: Math.round(surface.y + surface.height * 0.57) };
  const points = span => [{ id: 1, x: center.x - span / 2, y: center.y }, { id: 2, x: center.x + span / 2, y: center.y }];
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, touchPoints = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const zoom = page.getByRole('button', { name: /^Niveau de zoom/ });
  try {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await touch('touchStart', points(100));
    await touch('touchMove', points(120));
    await expect(zoom).toHaveText('120%');
    await touch('touchMove', points(150));
    await expect(zoom).toHaveText('150%');
    await expect(trigger).toBeHidden();
    await expect(trigger).toHaveAttribute('tabindex', '-1');
  } finally { await touch('touchEnd'); }

  await expect(zoom).toHaveText('150%');
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveAttribute('tabindex', '0');
});

test('à 390 px, la pastille reste accessible à côté de la commande Tout afficher', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Camille Vue compacte');
  const { board, path, first } = await fixture(page);
  const comment = await postComment(page, path, 'Relire cette fiche de préparation.', first);
  const canvas = await open(page, board);
  await setCanvasWheelMode(page, 'trackpad');
  const search = button(page, 'Tout afficher (0)');
  const trigger = pin(page, first);
  await expect(search).toBeVisible();
  await expect(trigger).toBeVisible();
  const searchBox = await search.boundingBox();
  const before = await paintedBounds(canvas, first.fill);
  expect(searchBox && before).toBeTruthy();
  const target = { x: searchBox.x + searchBox.width / 2, y: searchBox.y + searchBox.height / 2 };
  const mark = await trigger.boundingBox();
  const offset = cornerOffset(mark, before);
  const defaultAnchor = painted => ({ x: painted.x + painted.width + offset.x + mark.width / 2, y: painted.y + offset.y + mark.height / 2 });
  const initial = defaultAnchor(before);

  await canvas.hover();
  await page.mouse.wheel(Math.round(initial.x - target.x), Math.round(initial.y - target.y));
  await expect.poll(async () => {
    const painted = await paintedBounds(canvas, first.fill);
    if (!painted) return Infinity;
    const anchor = defaultAnchor(painted);
    return Math.max(Math.abs(anchor.x - target.x), Math.abs(anchor.y - target.y));
  }).toBeLessThanOrEqual(1);
  await expect(trigger).toBeVisible();
  await expect.poll(async () => {
    const mark = await trigger.boundingBox();
    return !!mark && (mark.x + mark.width <= searchBox.x || mark.x >= searchBox.x + searchBox.width
      || mark.y + mark.height <= searchBox.y || mark.y >= searchBox.y + searchBox.height);
  }).toBe(true);
  if (testInfo.project.name === 'chromium') {
    await page.screenshot({ path: testInfo.outputPath('fils-et-recherche-390.png') });
  }
  await trigger.click();
  await expect(message(card(page), comment.text)).toBeVisible();
  // Sur un petit écran, la carte tient en bas et laisse sa pastille à découvert.
  await expect.poll(async () => {
    const [sheet, opened] = await Promise.all([card(page).boundingBox(), trigger.boundingBox()]);
    return { covered: opened.y + opened.height > sheet.y, bottom: sheet.y + sheet.height <= 844 && sheet.y + sheet.height > 844 - 24 };
  }).toEqual({ covered: false, bottom: true });
});

test('consulter un autre fil garde le brouillon pour le prochain commentaire', async ({ page }) => {
  await registerByApi(page, 'Camille Commentaires');
  const { board, path, first, second } = await fixture(page);
  const thread = await postComment(page, path, 'L’ordre des essais est-il définitif ?', second);
  const canvas = await open(page, board);
  const point = await noteCenter(canvas, first);
  const bubble = page.getByRole('dialog', { name: `Nouveau commentaire sur « ${first.text} »`, exact: true });
  const compose = bubble.getByRole('textbox', { name: 'Commentaire', exact: true });
  const comment = async () => {
    await page.mouse.click(point.x, point.y, { button: 'right' });
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Ajouter un commentaire');
    await expect(compose).toBeFocused();
  };
  await comment();
  const draft = 'Les documents d’accueil sont prêts.';
  await compose.fill(draft);
  const zoom = page.getByRole('button', { name: /^Niveau de zoom/ });
  await expect(zoom).toHaveText('100%');
  await pin(page, second).click();
  await expect(message(card(page), thread.text)).toBeVisible();
  await expect(bubble).toHaveCount(0);
  await expect(page.getByText('Brouillon gardé : il revient au prochain commentaire.', { exact: true })).toBeVisible();
  await expect(zoom).toHaveText('100%');
  await comment();
  await expect(compose).toHaveValue(draft);

  const posted = page.waitForResponse(response => new URL(response.url()).pathname === `${path}/comments`
    && response.request().method() === 'POST');
  await button(bubble, 'Envoyer').click();
  const response = await posted;
  expect(response.status()).toBe(201);
  expect((await response.json()).comment).toMatchObject({ objectId: first.id, text: draft });
  // Le commentaire arrive aussi par la liaison en direct : jusqu’à la réponse, sa pastille côtoie celle de la bulle.
  await expect(bubble).toHaveCount(0);
  await expect(pin(page, first)).toHaveAccessibleName(pinName('Camille Commentaires', 1, first));
  await expect(pin(page, first)).toBeFocused();
  await button(page, 'Commentaires').click();
  await expect(message(panel(page), thread.text)).toBeVisible();
  await panel(page).getByRole('checkbox', { name: 'Objet sélectionné uniquement', exact: true }).check();
  await expect(message(panel(page), draft)).toBeVisible();
  await expect(message(panel(page), thread.text)).toHaveCount(0);
});

test('l’aperçu d’une version conserve un canevas sans pastille du tableau courant', async ({ page }) => {
  await registerByApi(page, 'Camille Versions');
  const { board, path, first } = await fixture(page);
  await postComment(page, path, 'Relire la fiche de préparation.', first);
  const saved = await page.request.post(`${path}/versions`, { data: { name: 'Avant l’atelier' } });
  expect(saved.status()).toBe(201);
  await open(page, board);
  await expect(pin(page, first)).toBeVisible();

  const preview = await openVersionDetails(page, 'Avant l’atelier');
  await expect(preview.getByTestId('board-canvas')).toBeVisible();
  await expect(pins(preview)).toHaveCount(0);
  await button(preview, 'Fermer').click();
  await expect(pins(await openVersionHistory(page))).toHaveCount(0);
  await closeVersionHistory(page);
  await expect(pin(page, first)).toBeVisible();
});
