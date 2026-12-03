import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi } from './support.mjs';

async function seed(owner) {
  const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 400, h: 270, text: 'Choisir une option' };
  const unchecked = { ...first, id: randomUUID(), x: 540, text: 'Sans notification' };
  const checked = { ...first, id: randomUUID(), x: 1080, text: 'Avec notification' };
  const checkbox = { id: randomUUID(), type: 'rect', x: 40, y: 50, w: 170, h: 60,
    text: 'Recevoir un rappel', prototypeControl: 'checkbox', frameParentId: first.id };
  const source = { id: randomUUID(), type: 'rect', x: 40, y: 135, w: 170, h: 60,
    text: 'Continuer', frameParentId: first.id, prototypeTargetId: unchecked.id };
  const imported = await owner.request.post('/api/boards/import', {
    data: { name: 'Parcours de création', objects: [first, unchecked, checked, checkbox, source] },
  });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  return { boardId: board.id, source, first, checkbox, checked, unchecked };
}

async function routing(owner, seed) {
  const response = await owner.request.get(`/api/boards/${seed.boardId}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  const object = objects.find(item => item.id === seed.source.id);
  return { revision, targetId: object.prototypeTargetId ?? null, branch: object.prototypeBranch ?? null };
}

function inspector(page) {
  return page.getByRole('group', { name: 'Interaction du prototype', exact: true });
}

async function openSource(page, seed) {
  await page.goto(`/?board=${seed.boardId}#object=${seed.source.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(inspector(page)).toBeVisible();
}

async function completeBranchForm(group, seed) {
  await expect(group.getByRole('combobox', { name: 'Écran si décochée', exact: true })).toHaveValue(seed.unchecked.id);
  await group.getByRole('combobox', { name: 'Case à vérifier', exact: true }).selectOption(seed.checkbox.id);
  await group.getByRole('combobox', { name: 'Écran si cochée', exact: true }).selectOption(seed.checked.id);
}

test('the inspector converts a direct link to a conditional one and back in single revisions', async ({ page, browser, baseURL }) => {
  const viewerContext = await browser.newContext({ baseURL });
  try {
    const viewer = await viewerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Autrice de prototype'), registerByApi(viewer, 'Lectrice du scénario')]);
    const setup = await seed(page);
    await grantByApi(page, setup.boardId, email, 'viewer');
    await openSource(page, setup);
    const group = inspector(page);
    const direct = group.getByRole('combobox', { name: 'Écran cible du prototype', exact: true });
    const create = group.getByRole('button', { name: 'Ajouter une condition', exact: true });
    await expect(direct).toHaveValue(setup.unchecked.id);
    const before = await routing(page, setup);

    await create.click();
    await expect(group.getByRole('combobox', { name: 'Case à vérifier', exact: true })).toBeFocused();
    await expect(group.getByRole('button', { name: 'Appliquer', exact: true })).toBeDisabled();
    await completeBranchForm(group, setup);
    await group.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(create).toBeFocused();
    expect(await routing(page, setup)).toEqual(before);

    await create.click();
    await completeBranchForm(group, setup);
    await group.getByRole('button', { name: 'Appliquer', exact: true }).click();
    await expect.poll(() => routing(page, setup)).toEqual({
      revision: before.revision + 1,
      targetId: null,
      branch: { checkboxId: setup.checkbox.id, checkedTargetId: setup.checked.id, uncheckedTargetId: setup.unchecked.id },
    });
    await expect(group.getByRole('button', { name: 'Modifier la condition', exact: true })).toBeFocused();
    await expect(direct).toHaveCount(0);

    await openSource(viewer, setup);
    const readOnly = inspector(viewer);
    await expect(readOnly.getByText('Cochée · Avec notification', { exact: true })).toBeVisible();
    await expect(readOnly.getByText('Décochée · Sans notification', { exact: true })).toBeVisible();
    await expect(readOnly.getByRole('button', { name: 'Modifier la condition', exact: true })).toHaveCount(0);
    await expect(readOnly.getByRole('button', { name: 'Relier sur le canevas', exact: true })).toHaveCount(0);

    await group.getByRole('button', { name: 'Revenir au lien direct', exact: true }).click();
    await expect(group.getByRole('combobox', { name: 'Écran du lien direct', exact: true })).toHaveValue(setup.unchecked.id);
    await group.getByRole('button', { name: 'Appliquer', exact: true }).click();
    await expect.poll(() => routing(page, setup)).toEqual({
      revision: before.revision + 2, targetId: setup.unchecked.id, branch: null,
    });
    await expect(direct).toHaveValue(setup.unchecked.id);
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(() => routing(page, setup)).toEqual({
      revision: before.revision + 3, targetId: null,
      branch: { checkboxId: setup.checkbox.id, checkedTargetId: setup.checked.id, uncheckedTargetId: setup.unchecked.id },
    });
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await expect.poll(() => routing(page, setup)).toEqual({
      revision: before.revision + 4, targetId: setup.unchecked.id, branch: null,
    });
  } finally { await viewerContext.close(); }
});

test('an inspector draft cannot overwrite a direct link changed remotely', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  let peer;
  try {
    const editor = await editorContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Propriétaire du lien'), registerByApi(editor, 'Éditeur distant')]);
    const setup = await seed(page);
    await grantByApi(page, setup.boardId, email, 'editor');
    await openSource(page, setup);
    const before = await routing(page, setup);
    const group = inspector(page);
    await group.getByRole('button', { name: 'Ajouter une condition', exact: true }).click();
    await completeBranchForm(group, setup);
    await expect(group.getByRole('button', { name: 'Appliquer', exact: true })).toBeEnabled();

    const cookie = (await editorContext.cookies(baseURL)).map(({ name, value }) => `${name}=${value}`).join('; ');
    peer = connectBoard(baseURL, setup.boardId, cookie);
    const { draftScope, board } = await peer.next(message => message.type === 'snapshot');
    expect(board.role).toBe('editor');
    const change = { id: randomUUID(), kind: 'update', objectId: setup.source.id,
      patch: { prototypeTargetId: setup.checked.id }, expectedPrototypeTargetId: setup.unchecked.id };
    peer.send({ type: 'op', op: change, draftScope });
    expect(await peer.next(message => message.op?.id === change.id || message.opId === change.id)).toMatchObject({
      type: 'op', op: { id: change.id, patch: { prototypeTargetId: setup.checked.id } },
    });
    await expect(group.getByRole('alert')).toContainText('La liaison a changé.');
    await expect(group.getByRole('button', { name: 'Appliquer', exact: true })).toBeDisabled();
    await group.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(group.getByRole('combobox', { name: 'Écran cible du prototype', exact: true })).toHaveValue(setup.checked.id);
    expect(await routing(page, setup)).toEqual({ revision: before.revision + 1, targetId: setup.checked.id, branch: null });
  } finally {
    await peer?.close();
    await editorContext.close();
  }
});
