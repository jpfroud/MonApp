import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseOutlineAction, grantByApi, openOutlineActions, outlineActionsTrigger, presentationOutlinePanel, registerByApi, showBoardOptionsGroup } from './support.mjs';

test.use({ reducedMotion: 'reduce', viewport: { width: 1280, height: 1000 } });

const button = (where, name) => where.getByRole('button', { name, exact: true });
const list = plan => plan.getByRole('list', { name: 'Étapes du plan de présentation' });
const row = (plan, step) => list(plan).getByRole('listitem').filter({ has: button(plan.page(), 'Cadrer ' + step.text) });
const handle = (plan, step) => button(row(plan, step), 'Déplacer ' + step.text);

async function expectOrder(plan, steps) {
  const entries = list(plan).getByRole('button', { name: /^Cadrer / });
  await expect(entries).toHaveCount(steps.length);
  for (const [index, step] of steps.entries()) {
    await expect(entries.nth(index)).toHaveAccessibleName('Cadrer ' + step.text);
  }
  await expect(list(plan)).toHaveAttribute('aria-busy', 'false');
}

async function prepare(owner, count = 3) {
  await registerByApi(owner, 'Sacha Déplacement');
  const steps = Array.from({ length: count }, (_, index) => ({
    id: randomUUID(), type: ['sticky', 'text', 'frame'][index] ?? 'sticky',
    text: ['Départ', 'Contexte', 'Bilan'][index] ?? 'Étape ' + (index + 1),
    x: index * 260, y: 30, w: 200, h: 140,
  }));
  const imported = await owner.request.post('/api/boards/import', { data: { name: 'Atelier plan', objects: steps } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = '/api/boards/' + board.id;
  const endpoint = path + '/presentation-outline';
  const { user } = await (await owner.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Outline-Frames': '1',
    'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Instructions': '1' };
  const scene = async () => {
    const { revision, draftScope, objects } = await (await owner.request.get(path)).json();
    return { revision, draftScope, objects };
  };
  const before = await scene();
  const scope = { observedRevision: before.revision, draftScope: before.draftScope };
  async function read() {
    const response = await owner.request.get(endpoint, { headers });
    expect(response.status()).toBe(200);
    return (await response.json()).outline;
  }
  let outline = await read();
  async function change(data) {
    const response = await owner.request.patch(endpoint, { headers, data: { ...scope, expectedVersion: outline.version, ...data } });
    expect(response.status()).toBe(200);
    ({ outline } = await response.json());
  }
  for (const { id, type } of steps) await change({ action: 'add', objectId: id, kind: type });

  async function open(page) {
    const writes = [];
    page.on('request', request => {
      if (request.method() === 'PATCH' && new URL(request.url()).pathname === endpoint) writes.push(request.postDataJSON());
    });
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    const views = await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(views, 'Plan de présentation').click();
    const plan = presentationOutlinePanel(page);
    await expectOrder(plan, steps);
    return { plan, writes };
  }
  return { steps, open, change, board, before, scene, outline, read, endpoint, headers, scope };
}

async function dragTo(page, plan, source, target, edge) {
  await handle(plan, source).hover();
  await page.mouse.down();
  const [x, y] = { top: [.5, .2], bottom: [.5, .8], left: [.2, .25], right: [.8, .75] }[edge];
  const box = await row(plan, target).boundingBox();
  await page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 8 });
}

test('glisser en liste puis en tuiles conserve les consignes et synchronise la lecture seule', async ({ browser, baseURL, page }, testInfo) => {
  const reader = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  try {
    const setup = await prepare(page);
    const { board, steps: [a, b, c], outline, endpoint, headers, scope } = setup;
    await grantByApi(page, board.id, await registerByApi(reader, 'Camille Lecture'), 'viewer');
    const text = 'Partager le constat.';
    const saved = await page.request.patch(endpoint + '/instructions', { headers, data: {
      ...scope, objectId: a.id, generation: outline.steps[0].generation, text, expectedVersion: null, expectedOutlineVersion: outline.version,
    } });
    expect(saved.status()).toBe(200);
    const [{ plan, writes }, reading] = await Promise.all([setup.open(page), setup.open(reader)]);
    const handles = reading.plan.getByRole('button', { name: /^Déplacer / });
    await expect(handles).toHaveCount(0);
    await dragTo(page, plan, a, c, 'bottom');
    await expectOrder(reading.plan, [a, b, c]);
    await expect(row(plan, c)).toHaveAttribute('data-insert', 'after');
    if (testInfo.project.name === 'chromium') await plan.screenshot({ path: testInfo.outputPath('ordre-liste.png') });
    expect(writes).toEqual([]);
    await page.mouse.up();
    for (const panel of [plan, reading.plan]) {
      await expectOrder(panel, [b, c, a]);
      await expect(row(panel, a)).toContainText(text);
      await button(panel, 'Tuiles').click();
      await expect(button(panel, 'Tuiles')).toHaveAttribute('aria-pressed', 'true');
    }
    await expect(handles).toHaveCount(0);
    const moved = await setup.read();
    await dragTo(page, plan, a, b, 'left');
    await expect(row(plan, b)).toHaveAttribute('data-insert', 'before');
    if (testInfo.project.name === 'chromium') await plan.screenshot({ path: testInfo.outputPath('ordre-tuiles.png') });
    expect(writes).toHaveLength(1);
    await page.mouse.up();
    for (const panel of [plan, reading.plan]) await expectOrder(panel, [a, b, c]);
    expect(writes).toEqual([
      { ...scope, action: 'move', objectId: a.id, anchorId: c.id, side: 'after', expectedVersion: outline.version },
      { ...scope, action: 'move', objectId: a.id, anchorId: b.id, side: 'before', expectedVersion: moved.version },
    ]);
    expect(reading.writes).toEqual([]);
    expect((await setup.read()).steps[0]).toMatchObject({ ...outline.steps[0], instructionPreview: text });
    expect(await setup.scene()).toEqual(setup.before);
  } finally { await reader.close(); }
});

test('la poignée annonce la position et conserve le focus après confirmation ou annulation', async ({ page }) => {
  const { steps: [a, b, c], open } = await prepare(page);
  const { plan, writes } = await open(page);
  const grip = handle(plan, c);
  const position = index => plan.getByRole('status').filter({ hasText: 'Position ' + index + ' sur 3' });
  await grip.press('Space');
  await page.keyboard.press('Home');
  await expect(position(1)).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(position(2)).toBeVisible();
  await expect(grip).toBeFocused();
  expect(writes).toEqual([]);
  await page.keyboard.press('Enter');
  await expectOrder(plan, [a, c, b]);
  await expect(grip).toBeFocused();
  await grip.click();
  await page.keyboard.press('End');
  await expect(position(3)).toBeVisible();
  await page.keyboard.press('Escape');
  await expectOrder(plan, [a, c, b]);
  await expect(grip).toBeFocused();
  expect(writes).toHaveLength(1);
  await grip.click();
  await page.keyboard.press('ArrowUp');
  await expect(position(1)).toBeVisible();
  await page.keyboard.press('Space');
  await expectOrder(plan, [c, a, b]);
  await expect(grip).toBeFocused();
  expect(writes).toHaveLength(2);
});

test('le relâchement hors liste, la place initiale, Échap et une modification concurrente annulent le geste', async ({ page }) => {
  const { steps: [a, b, c], open, change } = await prepare(page);
  const { plan, writes } = await open(page);
  await dragTo(page, plan, a, c, 'bottom');
  await page.mouse.move(2, 2);
  await page.mouse.up();
  await expectOrder(plan, [a, b, c]);
  await dragTo(page, plan, a, b, 'top');
  await page.mouse.up();
  await expectOrder(plan, [a, b, c]);
  await dragTo(page, plan, c, a, 'top');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expectOrder(plan, [a, b, c]);
  expect(writes).toEqual([]);

  await dragTo(page, plan, a, c, 'bottom');
  await change({ action: 'move', objectId: c.id, anchorId: b.id, side: 'before' });
  await expectOrder(plan, [a, c, b]);
  await page.mouse.up();
  await expectOrder(plan, [a, c, b]);
  await chooseOutlineAction(plan, b.text, 'Monter', 'keyboard');
  await expectOrder(plan, [a, b, c]);
  expect(writes).toMatchObject([{ action: 'move', objectId: b.id, anchorId: c.id, side: 'before' }]);
});

test('changer de vue interrompt la proposition et un repère isolé ne propose plus le déplacement', async ({ page }) => {
  const { steps: [a, b], open } = await prepare(page, 2);
  const { plan, writes } = await open(page);
  await handle(plan, a).press('Space');
  await page.keyboard.press('End');
  const proposal = plan.getByRole('status').filter({ hasText: 'Position 2 sur 2' });
  await expect(proposal).toBeVisible();
  await button(plan, 'Tuiles').click();
  await expect(button(plan, 'Tuiles')).toHaveAttribute('aria-pressed', 'true');
  await expect(proposal).toHaveCount(0);
  await expectOrder(plan, [a, b]);
  expect(writes).toEqual([]);
  await chooseOutlineAction(plan, b.text, 'Retirer du plan');
  await expectOrder(plan, [a]);
  const handles = plan.getByRole('button', { name: /^Déplacer / });
  await expect(handles).toHaveCount(0);
  const menu = await openOutlineActions(plan, a.text);
  await expect(menu.getByRole('menuitem', { name: /^(Monter|Descendre)$/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(outlineActionsTrigger(plan, a.text)).toBeFocused();
  await button(plan, 'Liste').click();
  await expect(button(plan, 'Liste')).toHaveAttribute('aria-pressed', 'true');
  await expect(handles).toHaveCount(0);
  expect(writes).toMatchObject([{ action: 'remove', objectId: b.id }]);
});

test('maintenir la poignée au bord fait défiler le plan jusqu’au dernier repère', async ({ page }) => {
  const { steps, open } = await prepare(page, 22);
  const { plan, writes } = await open(page);
  const last = row(plan, steps.at(-1));
  await expect(last).not.toBeInViewport();
  await handle(plan, steps[0]).hover();
  await page.mouse.down();
  const box = await list(plan).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 6, { steps: 8 });
  await expect(last).toBeInViewport({ ratio: .95 });
  expect(writes).toEqual([]);
  const target = await last.boundingBox();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height * .8);
  await page.mouse.up();
  await expectOrder(plan, [...steps.slice(1), steps[0]]);
  expect(writes).toHaveLength(1);
});

test('modifier une consigne pendant le glissement annule le geste même quand la version du plan est inchangée', async ({ page }) => {
  const { open, steps: [a, b, c], outline, endpoint, headers, scope, read } = await prepare(page);
  const { plan, writes } = await open(page);
  await dragTo(page, plan, a, c, 'bottom');
  await expect(row(plan, c)).toHaveAttribute('data-insert', 'after');
  const text = 'Demander un exemple avant le vote puis noter les questions à reprendre à la prochaine séance.';
  const edit = await page.request.patch(endpoint + '/instructions', { headers, data: {
    ...scope, objectId: a.id, generation: outline.steps[0].generation, text, expectedVersion: null, expectedOutlineVersion: outline.version,
  } });
  expect(edit.status()).toBe(200);
  await expect(row(plan, a)).toContainText('Demander un exemple');
  expect((await read()).version).toBe(outline.version);
  await page.mouse.up();
  await expectOrder(plan, [a, b, c]);
  expect(writes).toEqual([]);
});

test('après Fin, Échap rend visible la poignée qui porte le focus', async ({ page }) => {
  const { steps, open } = await prepare(page, 11);
  const { plan, writes } = await open(page);
  const first = handle(plan, steps[0]);
  await first.press('Space');
  await page.keyboard.press('End');
  await expect(row(plan, steps.at(-1))).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport();
  expect(writes).toEqual([]);
});

test('une perte de pointeur ou Échap hors de la fenêtre annule sans fermer le plan', async ({ page }) => {
  const { steps: [a, b, c], open } = await prepare(page);
  const { plan, writes } = await open(page);
  const grip = handle(plan, a);
  await grip.evaluate(element => element.addEventListener('pointerdown', event => {
    element.dataset.pointer = String(event.pointerId);
  }, { once: true }));
  await dragTo(page, plan, a, c, 'bottom');
  await expect(row(plan, c)).toHaveAttribute('data-insert', 'after');
  await grip.evaluate(element => element.dispatchEvent(new PointerEvent('pointercancel', {
    bubbles: true, pointerId: Number(element.dataset.pointer), pointerType: 'mouse', isPrimary: true,
  })));
  await expect(grip).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.up();
  await expectOrder(plan, [a, b, c]);
  await dragTo(page, plan, a, c, 'bottom');
  await page.mouse.move(2, 2);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expectOrder(plan, [a, b, c]);
  expect(writes).toEqual([]);
});

test.describe('Plan sur petit écran tactile', () => {
  test.use({ hasTouch: true, viewport: { width: 340, height: 760 } });
  test('la poignée reste accessible, le toucher alterne le déplacement sans cadrer la source', async ({ page }) => {
    const { steps, open } = await prepare(page);
    const { plan, writes } = await open(page);
    for (const mode of ['Liste', 'Tuiles']) {
      await button(plan, mode).tap();
      const grip = handle(plan, steps[0]);
      await grip.tap();
      await expect(grip).toHaveAttribute('aria-pressed', 'true');
      await expect(plan.getByRole('status').filter({ hasText: 'Position 1 sur 3' })).toBeVisible();
      await grip.tap();
      await expect(grip).toHaveAttribute('aria-pressed', 'false');
      expect(await list(plan).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    }
    await expectOrder(plan, steps);
    expect(writes).toEqual([]);
  });
});

test('une étape se glisse par toute sa ligne ou sa tuile ; un clic la montre toujours', async ({ page }) => {
  const setup = await prepare(page);
  const { steps: [a, b, c] } = setup;
  const { plan } = await setup.open(page);
  const grab = async (step, target, edge) => {
    await button(row(plan, step), 'Cadrer ' + step.text).hover();
    await page.mouse.down();
    const [x, y] = { bottom: [.5, .8], left: [.2, .25] }[edge];
    const box = await row(plan, target).boundingBox();
    await page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 8 });
    await page.mouse.up();
  };
  await grab(a, c, 'bottom');
  await expectOrder(plan, [b, c, a]);
  await expect(row(plan, a).locator('[aria-current]')).toHaveCount(0);
  await button(plan, 'Tuiles').click();
  await grab(a, b, 'left');
  await expectOrder(plan, [a, b, c]);
  await button(row(plan, c), 'Cadrer ' + c.text).click();
  await expect(row(plan, c).locator('[aria-current]')).toHaveCount(1);
});

test('un geste rapide déplace l’étape sous laquelle on a appuyé, jamais sa voisine', async ({ page }) => {
  const setup = await prepare(page);
  const { steps: [a, b, c] } = setup;
  const { plan } = await setup.open(page);
  await button(row(plan, a), 'Cadrer ' + a.text).hover();
  await page.mouse.down();
  for (const step of [b, c]) {
    const box = await button(row(plan, step), 'Cadrer ' + step.text).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * .8);
  }
  await page.mouse.up();
  await expectOrder(plan, [b, c, a]);
});
