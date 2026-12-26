import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const viewer = page => page.getByRole('region', { name: 'Lecteur du prototype', exact: true });
const screen = page => viewer(page).locator('.prototype-player__screen');
const button = (view, name) => view.getByRole('button', { name, exact: true });
const choose = (page, control) => screen(page).getByRole('checkbox', { name: control.text, exact: true });

function fixture() {
  const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 360, h: 250, text: 'Choix de la commande' };
  const next = { ...first, id: randomUUID(), x: 420, text: 'Récapitulatif' };
  const checked = { ...first, id: randomUUID(), x: 840, text: 'Avec l’option' };
  const unchecked = { ...first, id: randomUUID(), x: 1260, text: 'Sans l’option' };
  const checkbox = { id: randomUUID(), type: 'rect', x: 46, y: 40, w: 172, h: 50, text: 'Ajouter une option',
    prototypeControl: 'checkbox', frameParentId: first.id };
  const local = { id: randomUUID(), type: 'rect', x: 46, y: 110, w: 172, h: 46, text: 'Valider ici', frameParentId: first.id };
  const direct = { ...local, id: randomUUID(), y: 174, text: 'Voir le récapitulatif', prototypeTargetId: next.id };
  const remote = { ...local, id: randomUUID(), x: 466, text: 'Valider la commande', frameParentId: next.id };
  const branch = { checkboxId: checkbox.id, checkedTargetId: checked.id, uncheckedTargetId: unchecked.id };
  return { first, next, checked, unchecked, checkbox, local, direct, remote, branch,
    objects: [first, next, checked, unchecked, checkbox, local, direct, remote] };
}

async function setup(owner, baseURL, readers, scenario) {
  const [, ...emails] = await Promise.all([registerByApi(owner, 'Éditeur du parcours'),
    ...readers.map((reader, index) => registerByApi(reader, `Lecteur ${index + 1}`))]);
  const imported = await owner.request.post('/api/boards/import', { data: { name: 'Parcours conditionnel', objects: scenario.objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  for (const email of emails) await grantByApi(owner, board.id, email, 'viewer');
  const session = (await owner.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
  expect(Boolean(session)).toBe(true);
  const socket = connectBoard(baseURL, board.id, `canevif_session=${session.value}`);
  try {
    await socket.open;
    const snapshot = await socket.next(message => message.type === 'snapshot');
    const { draftScope } = snapshot;
    let revision = snapshot.revision;
    async function write(body) {
      const op = { id: randomUUID(), ...body };
      socket.send({ type: 'op', op, draftScope });
      const applied = await socket.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(applied).toMatchObject({ type: 'op' });
      revision = applied.revision;
    }
    for (const source of [scenario.local, scenario.remote]) {
      await write({ kind: 'update', objectId: source.id,
        patch: { prototypeTargetId: null, prototypeBranch: scenario.branch },
        expectedPrototypeTargetId: null, expectedPrototypeBranch: null, expectedPrototypeRevision: revision });
    }
    return { boardId: board.id, write, close: () => socket.close() };
  } catch (error) {
    await socket.close();
    throw error;
  }
}

async function actualScreen(page, frame) {
  const view = viewer(page);
  await expect(view.getByRole('combobox', { name: 'Écran du prototype', exact: true })).toHaveValue(frame.id);
  await expect(view.getByRole('heading', { name: frame.text, exact: true })).toBeVisible();
  const image = screen(page).getByRole('img', { name: `Aperçu de l’écran ${frame.text}`, exact: true });
  await expect(image).toHaveAttribute('src', /^blob:/u);
  return image;
}

async function boardState(owner, id) {
  const response = await owner.request.get(`/api/boards/${id}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

test('a checkbox plays both conditional paths locally with the keyboard, touch and the accessible list', async ({ page, browser, baseURL }) => {
  const [desktop, touch] = await Promise.all([
    browser.newContext({ baseURL }), browser.newContext({ baseURL, viewport: { width: 390, height: 800 }, hasTouch: true }),
  ]);
  let editor;
  try {
    await desktop.addInitScript(() => {
      const encode = HTMLCanvasElement.prototype.toBlob;
      window.prototypeJpegEncodes = 0;
      HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
        if (type === 'image/jpeg') window.prototypeJpegEncodes++;
        return encode.call(this, callback, type, quality);
      };
    });
    const [reader, other] = await Promise.all([desktop.newPage(), touch.newPage()]);
    await reader.clock.install();
    const scenario = fixture();
    const { first, next, checked, unchecked, checkbox, local, direct, remote } = scenario;
    editor = await setup(page, baseURL, [reader, other], scenario);
    const baseline = await boardState(page, editor.boardId);
    const url = `/?board=${editor.boardId}#prototype=`;
    await Promise.all([reader.goto(`${url}${first.id}`), other.goto(`${url}${next.id}`)]);
    const image = await actualScreen(reader, first);
    const blob = await image.getAttribute('src');
    const encodes = await reader.evaluate(() => window.prototypeJpegEncodes);
    expect(encodes).toBeGreaterThan(0);
    const control = choose(reader, checkbox);
    await expect(control).not.toBeChecked();
    await control.press('Space');
    await expect(control).toBeChecked();
    await expect(control).toBeFocused();
    // Let any queued raster render run before checking the encoder, even if its image is still pending.
    await reader.clock.runFor(80);
    expect(await reader.evaluate(() => window.prototypeJpegEncodes)).toBe(encodes);
    await expect(image).toHaveAttribute('src', blob);
    await expect(viewer(reader).getByRole('heading', { name: first.text, exact: true })).toBeVisible();

    await button(screen(reader), local.text).press('Enter');
    await actualScreen(reader, checked);
    await button(viewer(reader), 'Écran précédent').click();
    await actualScreen(reader, first);
    await expect(control).toBeChecked();
    await button(screen(reader), direct.text).press('Enter');
    await actualScreen(reader, next);
    await actualScreen(other, next);
    await button(screen(other), remote.text).tap();
    await actualScreen(other, unchecked);
    const list = viewer(reader).locator('.prototype-player__links');
    await list.locator('summary').press('Enter');
    await button(list, remote.text).press('Space');
    await actualScreen(reader, checked);
    await expect(viewer(reader).getByRole('heading', { name: checked.text, exact: true })).toBeFocused();
    await button(viewer(reader), 'Recommencer le prototype').click();
    await actualScreen(reader, first);
    await expect(control).not.toBeChecked();
    await button(screen(reader), local.text).press('Enter');
    await actualScreen(reader, unchecked);
    expect(await boardState(page, editor.boardId)).toEqual(baseline);
  } finally {
    await editor?.close();
    await Promise.all([desktop.close(), touch.close()]);
  }
});

test('a confirmed missing destination neutralizes only that branch while its previous raster is displayed', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let editor;
  try {
    await context.addInitScript(() => {
      let held = false;
      let waiting;
      const encode = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
        if (!held || type !== 'image/jpeg') return encode.call(this, callback, type, quality);
        held = false;
        encode.call(this, blob => { waiting = () => callback(blob); }, type, quality);
      };
      window.prototypeBranchRaster = {
        hold: () => { held = true; },
        waiting: () => Boolean(waiting),
        release: () => { const callback = waiting; waiting = undefined; callback?.(); },
      };
    });
    const reader = await context.newPage();
    const scenario = fixture();
    const { first, checkbox, local, checked, unchecked } = scenario;
    editor = await setup(page, baseURL, [reader], scenario);
    await reader.goto(`/?board=${editor.boardId}#prototype=${first.id}`);
    const image = await actualScreen(reader, first);
    const blob = await image.getAttribute('src');
    const control = choose(reader, checkbox);
    const action = button(screen(reader), local.text);
    await control.press('Space');
    await expect(control).toBeChecked();
    await expect(action).toBeEnabled();
    await reader.evaluate(() => window.prototypeBranchRaster.hold());
    await editor.write({ kind: 'delete', objectId: checked.id });
    await expect.poll(() => reader.evaluate(() => window.prototypeBranchRaster.waiting())).toBe(true);
    await expect(image).toHaveAttribute('src', blob);
    await expect(action).toBeDisabled();
    await action.evaluate(element => element.click());
    await expect(viewer(reader).getByRole('heading', { name: first.text, exact: true })).toBeVisible();

    await control.press('Space');
    await expect(control).not.toBeChecked();
    await expect(action).toBeEnabled();
    await expect(image).toHaveAttribute('src', blob);
    await action.press('Enter');
    await reader.evaluate(() => window.prototypeBranchRaster.release());
    await actualScreen(reader, unchecked);
  } finally {
    await editor?.close();
    await context.close();
  }
});
