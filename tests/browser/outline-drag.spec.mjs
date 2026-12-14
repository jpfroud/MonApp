import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

test.use({ reducedMotion: 'reduce', viewport: { width: 1280, height: 1000 } });

const button = (where, name) => where.getByRole('button', { name, exact: true });
const list = plan => plan.getByRole('list', { name: 'Repères du plan de présentation' });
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
  const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Outline-Frames': '1',
    'X-MonApp-Outline-Paragraphs': '1', 'X-MonApp-Outline-Instructions': '1' };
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
    const plan = page.getByRole('dialog', { name: 'Plan de présentation', exact: true });
    await expectOrder(plan, steps);
    return { plan, writes };
  }
  return { steps, open, change, board, before, scene, outline, read, endpoint, headers, scope };
}

async function dragTo(page, plan, source, target, edge) {
  await handle(plan, source).hover();
  await page.mouse.down();
  const [x, y] = { top: [.5, .2], bottom: [.5, .8], left: [.2, .5], right: [.8, .5] }[edge];
  const box = await row(plan, target).boundingBox();
  await page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 8 });
}

test('glisser en liste puis en tuiles conserve les consignes et synchronise la lecture seule', async ({ browser, baseURL, page }) => {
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
  await button(plan, 'Monter ' + b.text).press('Enter');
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
  await button(plan, 'Retirer ' + b.text).click();
  await expectOrder(plan, [a]);
  const handles = plan.getByRole('button', { name: /^Déplacer / });
  await expect(handles).toHaveCount(0);
  await button(plan, 'Liste').click();
  await expect(button(plan, 'Liste')).toHaveAttribute('aria-pressed', 'true');
  await expect(handles).toHaveCount(0);
  expect(writes).toMatchObject([{ action: 'remove', objectId: b.id }]);
});

test('maintenir la poignée au bord fait défiler le plan jusqu’au dernier repère', async ({ page }) => {
  const { steps, open } = await prepare(page, 14);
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
