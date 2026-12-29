import { randomUUID } from 'node:crypto';
import { expect, test as base } from '@playwright/test';
import { chooseOutlineAction, grantByApi, inBarMenu, openOutlineActions, outlineActionsTrigger, presentationOutlinePanel, registerByApi, showBoardOptionsGroup } from './support.mjs';
import { connectBoard } from '../product/support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const list = plan => plan.getByRole('list', { name: 'Étapes du plan de présentation' });
const instruction = 'Recueillir les avis avant de décider.';
const title = 'Décision collective';

const test = base.extend({
  board: async ({ page, baseURL }, use) => {
    await registerByApi(page, 'Anne Atelier');
    const frame = (text, x, y, w, h) => ({ id: randomUUID(), type: 'frame', text, x, y, w, h });
    const root = frame('Atelier', 100, 100, 840, 480);
    const branch = frame('Idées', 150, 160, 360, 300);
    const leaf = frame('Vote', 190, 210, 210, 140);
    const sibling = frame('Bilan', 580, 150, 280, 220);
    const end = frame('Suite', 1010, 100, 200, 140);
    const note = { ...frame('Note intégrée', 630, 200, 130, 100), type: 'sticky' };
    const objects = [root, sibling, branch, leaf, note, end];
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Plan par niveaux', objects } });
    expect(imported.status()).toBe(201);
    const { board: { id } } = await imported.json();
    const path = '/api/boards/' + id;
    const endpoint = path + '/presentation-outline';
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Paragraphs': '1' };
    const scene = async () => (await page.request.get(path)).json();
    const { draftScope, revision } = await scene();
    // L’ancien client ne négocie que les cadres et les paragraphes.
    const flat = async () => (await (await page.request.get(endpoint, { headers })).json()).outline;
    async function patch(outline, data, observedRevision) {
      const response = await page.request.patch(endpoint, { headers, data: {
        ...data, draftScope, expectedVersion: outline.version, observedRevision,
      } });
      expect(response.status()).toBe(200);
      return (await response.json()).outline;
    }
    let outline = await flat();
    for (const object of [leaf, branch, root, note, sibling, end]) {
      outline = await patch(outline, { action: 'add', objectId: object.id, kind: object.type }, revision);
    }
    const session = (await page.context().cookies()).find(cookie => cookie.name === 'canevif_session');
    const writer = connectBoard(baseURL, id, session.name + '=' + session.value, [['account', user.id]]);
    async function apply(input) {
      const op = { id: randomUUID(), ...input };
      writer.send({ type: 'op', op, draftScope });
      const result = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(result.type).toBe('op');
      return result.revision;
    }
    try {
      await writer.open;
      await writer.next(message => message.type === 'snapshot');
      for (const [object, parent] of [[branch, root], [sibling, root], [leaf, branch], [note, sibling]]) {
        await apply({ kind: 'update', objectId: object.id, patch: { frameParentId: parent.id },
          expectedFrameLayout: { x: object.x, y: object.y, parentId: null } });
      }
      const before = await scene();
      const legacyChange = async data => patch(await flat(), data, before.revision);
      await use({ id, path, endpoint, headers, draftScope, flat, legacyChange, root, branch, leaf, sibling, note, end, before, scene, apply });
    } finally { await writer.close(); }
  },
});

async function open(page, board) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await button(page, 'Options du tableau').click();
  const views = await showBoardOptionsGroup(page, 'Vues et présentation');
  await button(views, 'Plan de présentation').click();
  const plan = presentationOutlinePanel(page);
  await expect(plan).toBeVisible();
  return plan;
}

async function order(plan, ...names) {
  const entries = list(plan).getByRole('button', { name: /^Cadrer / });
  await expect(entries).toHaveCount(names.length);
  for (const [index, name] of names.entries()) await expect(entries.nth(index)).toHaveAccessibleName('Cadrer ' + name);
  await expect(list(plan)).toHaveAttribute('aria-busy', 'false');
}

async function expand(plan, label) {
  const toggle = button(plan, 'Déplier ' + label);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.press('Enter');
  await expect(button(plan, 'Replier ' + label)).toHaveAttribute('aria-expanded', 'true');
}

async function addInstruction(editor) {
  await chooseOutlineAction(editor, 'Vote', 'Ajouter la consigne', 'keyboard');
  await editor.getByRole('textbox', { name: 'Texte de la consigne' }).fill(instruction);
  await button(editor, 'Enregistrer la consigne').click();
  await expect(editor.getByText('Consigne enregistrée.', { exact: true })).toBeVisible();
  await button(editor, 'Fermer la consigne').press('Enter');
  await expect(outlineActionsTrigger(editor, 'Vote')).toBeFocused();
}

test('le lecteur déplie les trois niveaux, lit la consigne et zone la zone intérieure', async ({ browser, baseURL, page, board }) => {
  const reader = await browser.newPage({ baseURL, reducedMotion: 'reduce', viewport: { width: 340, height: 760 } });
  try {
    await grantByApi(page, board.id, await registerByApi(reader, 'Camille Lecture'), 'viewer');
    const editor = await open(page, board);
    await expand(editor, 'Atelier');
    await expand(editor, 'Idées');
    await addInstruction(editor);

    let view;
    reader.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== board.path + '/live') return;
      socket.on('framesent', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (message.type === 'view') view = message.view;
      });
    });
    const plan = await open(reader, board);
    // La note reste une étape du plan même si une zone l’a prise.
    await order(plan, 'Atelier', 'Note intégrée', 'Suite');
    await expand(plan, 'Atelier');
    await order(plan, 'Atelier', 'Idées', 'Bilan', 'Note intégrée', 'Suite');
    await expand(plan, 'Idées');
    await order(plan, 'Atelier', 'Idées', 'Vote', 'Bilan', 'Note intégrée', 'Suite');
    await expect(list(plan).getByRole('button', { name: /^Déplacer / })).toHaveCount(0);
    for (const [index, level] of ['1', '2', '3', '2', '1', '1'].entries()) {
      await expect(list(plan).getByRole('listitem').nth(index)).toHaveAttribute('aria-level', level);
    }
    expect(await list(plan).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    const readerActions = await openOutlineActions(plan, 'Vote', 'keyboard');
    await expect(readerActions.getByRole('menuitem', { name: /^(Renommer|Retirer du plan|Monter|Descendre|Modifier la consigne)$/ })).toHaveCount(0);
    await readerActions.getByRole('menuitem', { name: 'Lire la consigne', exact: true }).press('Enter');
    const reading = plan.getByRole('region', { name: 'Consigne · Vote' });
    await expect(reading).toContainText(instruction);
    await expect(reading.getByRole('textbox')).toHaveCount(0);
    await button(reading, 'Fermer la consigne').press('Enter');
    await expect(outlineActionsTrigger(plan, 'Vote')).toBeFocused();
    await button(plan, 'Cadrer Vote').getByText('Vote', { exact: true }).click();
    await expect(reader.getByTestId('board-canvas')).toBeFocused();
    const { x, y, w, h } = board.leaf;
    // À 340 px, la zone est centrée entre l’en-tête et les barres du bas, pas au milieu de la fenêtre.
    await expect.poll(() => view && [Math.abs(view.x - x - w / 2) * view.zoom < 32, Math.abs(view.y - y - h / 2) * view.zoom < 60]).toEqual([true, true]);
  } finally { await reader.close(); }
});

test('à 340 px les flèches et la poignée déplacent une branche parmi ses frères et les tuiles gardent les racines', async ({ page, board }) => {
  await page.setViewportSize({ width: 340, height: 760 });
  const plan = await open(page, board);
  await expand(plan, 'Atelier');
  await expand(plan, 'Idées');
  await expect(button(plan, 'Déplacer Vote')).toHaveCount(0);
  const firstActions = await openOutlineActions(plan, 'Idées');
  await expect(firstActions.getByRole('menuitem', { name: 'Monter', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  const lastActions = await openOutlineActions(plan, 'Bilan');
  await expect(lastActions.getByRole('menuitem', { name: 'Descendre', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  expect(await list(plan).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  const grip = button(plan, 'Déplacer Idées');
  await grip.press('Space');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await order(plan, 'Atelier', 'Bilan', 'Idées', 'Vote', 'Note intégrée', 'Suite');
  await expect(grip).toBeFocused();
  await chooseOutlineAction(plan, 'Atelier', 'Descendre', 'keyboard');
  await order(plan, 'Note intégrée', 'Atelier', 'Bilan', 'Idées', 'Vote', 'Suite');
  await chooseOutlineAction(plan, 'Atelier', 'Descendre', 'keyboard');
  await order(plan, 'Note intégrée', 'Suite', 'Atelier', 'Bilan', 'Idées', 'Vote');
  await expect(outlineActionsTrigger(plan, 'Atelier')).toBeFocused();
  await button(plan, 'Tuiles').press('Enter');
  await order(plan, 'Note intégrée', 'Suite', 'Atelier');
  await button(plan, 'Liste').press('Enter');
  await order(plan, 'Note intégrée', 'Suite', 'Atelier', 'Bilan', 'Idées', 'Vote');
  await button(plan, 'Replier Idées').press('Space');
  await order(plan, 'Note intégrée', 'Suite', 'Atelier', 'Bilan', 'Idées');
  const { revision, objects } = await board.scene();
  expect({ revision, objects }).toEqual({ revision: board.before.revision, objects: board.before.objects });
});

test('le menu d’un repère ne se ferme pas pour un défilement antérieur à son ouverture', async ({ page, board }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  const plan = await open(page, board);
  await expand(plan, 'Atelier');
  await expand(plan, 'Idées');
  const menu = page.getByRole('menu', { name: 'Actions pour Vote', exact: true });
  // Le clic suit le défilement avant que le navigateur ne l’annonce, à l’image suivante.
  await outlineActionsTrigger(plan, 'Vote').evaluate(async trigger => {
    const area = trigger.closest('ol');
    area.scrollTop = area.scrollHeight;
    if (!area.scrollTop) throw new Error('La liste tient en entier : rien ne défile.');
    trigger.click();
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  });
  await expect(menu).toBeVisible();
  await list(plan).evaluate(area => { area.scrollTop = 0; });
  await expect(menu).toHaveCount(0);
  await expect(outlineActionsTrigger(plan, 'Vote')).toBeFocused();
});

test('une réorganisation du plan plat puis le retrait et le réépinglage du parent préservent les repères intérieurs', async ({ page, board }) => {
  const plan = await open(page, board);
  await expand(plan, 'Atelier');
  await expand(plan, 'Idées');
  await addInstruction(plan);
  await chooseOutlineAction(plan, 'Vote', 'Renommer', 'keyboard');
  const input = plan.getByRole('textbox', { name: 'Titre de l’étape' });
  await input.fill(title);
  await input.press('Enter');
  await order(plan, 'Atelier', 'Idées', title, 'Bilan', 'Note intégrée', 'Suite');
  await expect(outlineActionsTrigger(plan, title)).toBeFocused();

  const flat = await board.flat();
  expect(flat.steps.map(step => step.id)).toEqual([board.root.id, board.note.id, board.end.id]);
  expect(flat.nestingSupported).toBeUndefined();
  await board.legacyChange({ action: 'move', objectId: board.end.id, anchorId: board.root.id, side: 'before' });
  await order(plan, 'Suite', 'Atelier', 'Idées', title, 'Bilan', 'Note intégrée');
  await chooseOutlineAction(plan, 'Atelier', 'Retirer du plan', 'keyboard');
  await order(plan, 'Suite', 'Note intégrée');
  await expect(plan).not.toContainText(instruction);
  await board.legacyChange({ action: 'add', kind: 'frame', objectId: board.root.id });
  await order(plan, 'Suite', 'Note intégrée', 'Atelier');
  await expand(plan, 'Atelier');
  await expand(plan, 'Idées');
  await order(plan, 'Suite', 'Note intégrée', 'Atelier', 'Idées', title, 'Bilan');
  await chooseOutlineAction(plan, title, 'Modifier la consigne', 'keyboard');
  await expect(plan.getByRole('textbox', { name: 'Texte de la consigne' })).toHaveText(instruction);
});

test('un glissement garde les enfants avec leur branche et refuse un autre parent', async ({ page, board }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 1100 });
  const plan = await open(page, board);
  await expand(plan, 'Atelier');
  await expand(plan, 'Idées');
  const writes = [];
  page.on('request', request => {
    if (request.method() === 'PATCH' && new URL(request.url()).pathname === board.endpoint) writes.push(request.postDataJSON());
  });
  const drag = async target => {
    await button(plan, 'Déplacer Bilan').hover();
    await page.mouse.down();
    const box = await list(plan).getByRole('listitem').filter({ has: button(page, 'Cadrer ' + target) }).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * .25, { steps: 6 });
  };
  await drag('Vote');
  await expect(plan.getByRole('status').filter({ hasText: 'Relâchez pour annuler.' })).toBeVisible();
  await page.mouse.up();
  await order(plan, 'Atelier', 'Idées', 'Vote', 'Bilan', 'Note intégrée', 'Suite');
  expect(writes).toEqual([]);
  await drag('Idées');
  await expect(plan.getByRole('status').filter({ hasText: 'Position 1 sur 2' })).toBeVisible();
  await page.mouse.up();
  await order(plan, 'Atelier', 'Bilan', 'Idées', 'Vote', 'Note intégrée', 'Suite');
  expect(writes).toMatchObject([{ action: 'move', side: 'before', objectId: board.sibling.id, anchorId: board.branch.id }]);
  if (testInfo.project.name === 'chromium') await plan.screenshot({ path: testInfo.outputPath('plan-par-zones.png') });
});

test('un détachement rend la zone déplaçable avec les autres racines du plan', async ({ page, board }) => {
  const plan = await open(page, board);
  await expand(plan, 'Atelier');
  const { branch, root } = board;
  await board.apply({ kind: 'update', objectId: branch.id, patch: { frameParentId: null },
    expectedFrameLayout: { x: branch.x, y: branch.y, parentId: root.id } });
  await order(plan, 'Idées', 'Atelier', 'Bilan', 'Note intégrée', 'Suite');
  await chooseOutlineAction(plan, 'Idées', 'Descendre');
  await order(plan, 'Atelier', 'Bilan', 'Idées', 'Note intégrée', 'Suite');
});

test('replier un parent ou passer aux tuiles conserve la consigne en cours de rédaction', async ({ page, board }) => {
  const plan = await open(page, board);
  await expand(plan, 'Atelier');
  await expand(plan, 'Idées');
  await chooseOutlineAction(plan, 'Vote', 'Ajouter la consigne', 'keyboard');
  const draft = plan.getByRole('textbox', { name: 'Texte de la consigne' });
  await draft.fill(instruction);
  await button(plan, 'Replier Atelier').press('Enter');
  await expect(draft).toHaveText(instruction);
  await button(plan, 'Tuiles').press('Enter');
  await expect(draft).toHaveText(instruction);
  await board.legacyChange({ action: 'remove', objectId: board.root.id });
  await expect(draft).toHaveCount(0);
});

test.describe('Inversion des réponses du plan', () => {
  // Playwright must hold the response before the offline worker can receive it.
  test.use({ serviceWorkers: 'block' });

  // Depuis la 1.0.6, l’étape suit l’objet que le journal remet ; un autre objet du même identifiant n’en hérite pas.
  for (const same of [true, false]) test(same ? 'une zone intérieure supprimée puis restaurée retrouve son étape, malgré une réponse tardive'
    : 'une réponse tardive ne rattache pas le repère à une autre zone du même identifiant', async ({ page, board }) => {
    const release = Promise.withResolvers();
    let fetched, revision;
    page.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== board.path + '/live') return;
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (message.type === 'op') revision = message.revision;
      });
    });
    await page.route('**' + board.endpoint, async route => {
      const response = await route.fetch();
      fetched = (await response.json()).outline;
      await release.promise;
      await route.fulfill({ response });
    }, { times: 1 });
    try {
      const plan = await open(page, board);
      await expect.poll(() => fetched).toMatchObject({ nestingSupported: true, steps: [
        { id: board.root.id }, { id: board.branch.id, parentId: board.root.id }, { id: board.leaf.id, parentId: board.branch.id },
        { id: board.sibling.id, parentId: board.root.id }, { id: board.note.id }, { id: board.end.id },
      ] });
      const deletion = await board.apply({ kind: 'delete', objectId: board.leaf.id });
      if (same) {
        const restore = await page.request.post(board.path + '/history/' + deletion, {
          headers: board.headers, data: { operationId: randomUUID(), draftScope: board.draftScope },
        });
        expect(restore.status()).toBe(200);
      } else await board.apply({ kind: 'create', object: { ...board.leaf, text: 'Autre zone', frameParentId: board.branch.id } });
      await expect.poll(() => revision).toBe(deletion + 1);
      release.resolve();
      await expand(plan, 'Atelier');
      await order(plan, 'Atelier', 'Idées', 'Bilan', 'Note intégrée', 'Suite');
      if (same) {
        await expand(plan, 'Idées');
        await expect(button(plan, 'Cadrer Vote')).toBeEnabled();
      } else await expect(button(plan, 'Déplier Idées')).toHaveCount(0);
    } finally { release.resolve(); }
  });

  test('un retrait reçu pendant le cadrage de la zone intérieure empêche une ancienne réponse de faire naviguer', async ({ page, board }) => {
    const plan = await open(page, board);
    await expand(plan, 'Atelier');
    await expand(plan, 'Idées');
    let held;
    const release = Promise.withResolvers();
    await page.route('**' + board.endpoint, async route => {
      const response = await route.fetch();
      held = response.status();
      await release.promise;
      await route.fulfill({ response });
    }, { times: 1 });
    try {
      await button(plan, 'Cadrer Vote').click();
      await expect.poll(() => held).toBe(200);
      await board.legacyChange({ action: 'remove', objectId: board.root.id });
      await expect(button(plan, 'Cadrer Atelier')).toHaveCount(0);
    } finally { release.resolve(); }
    await order(plan, 'Note intégrée', 'Suite');
    await expect(button(plan, 'Cadrer Suite')).toBeEnabled();
    await expect(plan).toBeVisible();
  });
});

test('presenting walks through the sub-steps, in the order of the plan', async ({ page, board }) => {
  const plan = await open(page, board);
  await button(plan, 'Présenter').click();
  const steps = page.getByRole('combobox', { name: 'Étape présentée', exact: true });
  await expect(steps.locator('option')).toHaveText(['Atelier', 'Idées', 'Vote', 'Bilan', 'Note intégrée', 'Suite']);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(steps.locator('option:checked')).toHaveText('Vote');
  // Les notes du présentateur appartiennent aux zones de premier niveau.
  await inBarMenu(page, command => expect(command('Notes du présentateur')).toHaveCount(0));
  await button(page, 'Plan de présentation').click();
  await button(plan, 'Présenter Suite').click();
  await expect(steps.locator('option:checked')).toHaveText('Suite');
  await inBarMenu(page, command => expect(command('Notes du présentateur')).toBeVisible());
});
