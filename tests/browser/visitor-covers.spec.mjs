import { expect, test } from '@playwright/test';
import { planBoard } from './planned-board.mjs';
import { canvasStage, enterVisit, newId, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const curtains = page => page.getByRole('img', { name: 'Étape masquée', exact: true });
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

test('a guest works around a hidden step: nothing under the curtain is chosen, copied, uncovered or lost', async ({ browser }) => {
  const area = { id: newId(), type: 'frame', text: 'Décision', x: -420, y: -160, w: 420, h: 300 };
  const inside = { id: newId(), type: 'sticky', text: 'On garde le pilote', x: -380, y: -80, w: 140, h: 140, frameParentId: area.id };
  const beside = { ...inside, id: newId(), text: 'Budget 2027', x: -200 };
  const answer = { id: newId(), type: 'sticky', text: 'Réponse 42', x: 200, y: -80, w: 140, h: 140 };
  const free = { id: newId(), type: 'text', text: 'Libre', x: 220, y: 120, w: 100, h: 40 };
  const board = await visitorBoard(browser, { objects: [area, inside, beside, answer, free] });
  try {
    const plan = await planBoard(board.owner, board.boardId, [inside]);
    const guest = await board.open();
    const writes = board.watchWrites(guest);
    const { address } = await board.link();
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const stage = await canvasStage(guest);
    const texts = async () => (await board.scene()).objects.map(({ text }) => text).sort();
    const whole = ['Budget 2027', 'Décision', 'Libre', 'On garde le pilote', 'Réponse 42'];
    const bar = guest.locator('.object-bar');

    // Choisi avant le rideau, l’objet quitte la sélection quand il se cache.
    await stage.click(-310, -10);
    await expect(bar).toBeVisible();
    await plan.cover('hide', inside);
    await expect(curtains(guest)).toHaveCount(1);
    await expect(bar).toHaveCount(0);
    // Le clic traverse le rideau jusqu’à la zone, que l’on n’efface pas sans le demander.
    await stage.click(-310, -10);
    await guest.keyboard.press('Delete');
    await button(guest.getByRole('dialog'), 'Annuler').click();
    await stage.canvas.press('Escape');
    await expect(bar).toHaveCount(0);

    // Rien ne glisse sous un rideau : l’objet y disparaîtrait pour tous. Le geste s’arrête avant de partir.
    await stage.drag([270, 140], [-310, -10]);
    await expect(guest.getByText('Rien ne peut être ajouté ici tant que cette étape est masquée.', { exact: true })).toBeVisible();

    // La zone voyage avec ce qu’elle cache, sans le montrer.
    await stage.canvas.press('Escape');
    await stage.drag([-210, -150], [-210, 50]);
    await expect.poll(async () => (await board.scene()).objects.find(({ id }) => id === inside.id).y).toBe(inside.y + 200);
    await expect(curtains(guest)).toHaveCount(1);
    await stage.canvas.press('ControlOrMeta+z');
    await expect.poll(async () => (await board.scene()).objects.find(({ id }) => id === inside.id).y).toBe(inside.y);
    expect(writes).toHaveLength(2);

    await stage.canvas.press('ControlOrMeta+a');
    await stage.canvas.press('ControlOrMeta+x');
    await expect(guest.getByText('Le plan masque une partie de la zone. Faites-la révéler avant de la couper.', { exact: true })).toBeVisible();
    expect(await texts()).toEqual(whole);
    await stage.canvas.press('ControlOrMeta+d');
    await expect(guest.getByText('Zone dupliquée sans le contenu que le plan masque.', { exact: true })).toBeVisible();
    await expect.poll(texts).toEqual(['Budget 2027', 'Budget 2027', 'Décision', 'Décision', 'Libre', 'Libre', 'On garde le pilote', 'Réponse 42', 'Réponse 42']);
    await expect(curtains(guest)).toHaveCount(1);
    await stage.canvas.press('ControlOrMeta+z');
    await expect.poll(texts).toEqual(whole);
    // Les copies choisies quittent l’écran après le serveur : le clic suivant viserait l’une d’elles.
    await expect(bar).toHaveCount(0);

    // Une annulation que le rideau empêche le dit, puis redevient possible une fois l’étape montrée.
    await stage.click(270, -10);
    await stage.canvas.press('Delete');
    await expect.poll(texts).toEqual(whole.filter(text => text !== answer.text));
    await plan.cover('reveal', inside);
    await expect(curtains(guest)).toHaveCount(0);
    await stage.click(-310, -10);
    await expect(bar).toBeVisible();
    await stage.canvas.press('Delete');
    await expect.poll(texts).toEqual(['Budget 2027', 'Décision', 'Libre']);
    await stage.canvas.press('ControlOrMeta+z');
    await expect.poll(texts).toEqual(whole.filter(text => text !== answer.text));
    await expect(button(guest, 'Annuler (Ctrl+Z)')).toBeEnabled();
  } finally { await board.close(); }
});

test('a step hidden while a guest pulls a copy of its area stays out of the copy', async ({ browser }) => {
  const area = { id: newId(), type: 'frame', text: 'Décision', x: -420, y: -160, w: 420, h: 300 };
  const inside = { id: newId(), type: 'sticky', text: 'On garde le pilote', x: -380, y: -80, w: 140, h: 140, frameParentId: area.id };
  const beside = { ...inside, id: newId(), text: 'Budget 2027', x: -200 };
  const board = await visitorBoard(browser, { objects: [area, inside, beside] });
  try {
    const plan = await planBoard(board.owner, board.boardId, [inside]);
    const guest = await board.open();
    const { address } = await board.link();
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const stage = await canvasStage(guest);
    await guest.keyboard.down('Alt');
    await stage.grab([-210, 100], [250, 130]);
    await plan.cover('hide', inside);
    await expect(curtains(guest)).toHaveCount(1);
    await guest.mouse.up();
    await guest.keyboard.up('Alt');
    await expect.poll(async () => (await board.scene()).objects.map(({ text }) => text).sort())
      .toEqual(['Budget 2027', 'Budget 2027', 'Décision', 'Décision', 'On garde le pilote']);
  } finally { await board.close(); }
});

test('la liste « Mes votes » d’un visiteur suit ce que le tableau lui montre', async ({ browser }) => {
  const shown = { id: newId(), type: 'sticky', text: 'Budget 2027', x: -200, y: -80, w: 140, h: 140 };
  const later = { ...shown, id: newId(), text: 'Étape suivante', x: 100 };
  const board = await visitorBoard(browser, { objects: [shown, later] });
  try {
    const plan = await planBoard(board.owner, board.boardId, [later]);
    await plan.cover('hide', later);
    const { user } = await (await board.owner.request.get('/api/auth/me')).json();
    const started = await board.owner.request.post(`/api/boards/${board.boardId}/voting`, { headers: { 'X-Canevif-Account': user.id },
      data: { action: 'start', id: newId(), name: 'Priorités', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null } });
    expect(started.ok(), await started.text()).toBe(true);
    const guest = await board.open();
    const { address } = await board.link();
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(curtains(guest)).toHaveCount(1);
    await guest.locator('dialog.voting-invitation').getByRole('button', { name: 'Commencer à voter', exact: true }).click();
    await guest.getByRole('button', { name: 'Voter depuis une liste', exact: true }).click();
    const list = guest.getByRole('dialog', { name: 'Mes votes', exact: true });
    await expect(list).toContainText('Budget 2027');
    await expect(list).not.toContainText('Étape suivante');
  } finally { await board.close(); }
});
