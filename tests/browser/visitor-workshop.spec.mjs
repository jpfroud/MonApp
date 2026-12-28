import { expect, test } from '@playwright/test';
import { canvasStage, enterVisit, leaveVisit, newId, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const note = (text, x, y, extra) => ({ id: newId(), type: 'sticky', text, x, y, w: 160, h: 160, color: '#fff1a5', ...extra });
const live = page => expect(page.getByText('En direct', { exact: true })).toBeAttached();
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function visiting(browser, options, run) {
  const board = await visitorBoard(browser, options);
  try {
    const issued = await board.link();
    const guest = await board.open(options.guest);
    await enterVisit(guest, issued.address, { name: 'Ana' });
    await live(guest);
    const post = (path, data) => board.owner.request.post(`${board.boardPath}/${path}`, { headers: board.headers, data });
    await run({ board, guest, post, linkId: issued.id, address: issued.address });
  } finally { await board.close(); }
}
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('E18 · fermer sa visite se dit comme un départ, pas comme un lien expiré', async ({ browser }) => {
  await visiting(browser, {}, async ({ guest }) => {
    await leaveVisit(guest);
    await expect(guest.getByRole('heading', { name: 'Visite terminée', exact: true })).toBeVisible();
    await expect(guest.getByText('Ce lien a expiré ou a été retiré.')).toHaveCount(0);
  });
});

test('E40, E41 · une phrase secrète changée se comprend, et se lit à voix haute', async ({ browser }) => {
  await visiting(browser, {}, async ({ board, guest, linkId, address }) => {
    const changed = await board.owner.request.patch(`${board.boardPath}/visitor-link/${linkId}`, { headers: board.headers, data: { passphrase: 'Une phrase secrète neuve' } });
    expect(changed.status()).toBe(200);
    await expect(guest.getByRole('alert')).toContainText('sa phrase secrète changée. Rouvrez le lien reçu', { timeout: 20_000 });
    // La même adresse demande la nouvelle phrase.
    await guest.goto('about:blank');
    await guest.goto(address);
    await button(guest, 'Entrer en visiteur').click();
    await expect(guest.getByLabel('Phrase secrète du lien')).toBeVisible();
  });
});

test('E16 · ouvrir un second lien explique la fermeture du premier', async ({ browser }) => {
  await visiting(browser, {}, async ({ board, guest }) => {
    const other = await (await board.owner.request.post('/api/boards', { headers: board.headers, data: { name: 'Autre atelier' } })).json();
    const issued = await (await board.owner.request.post(`/api/boards/${other.board.id}/visitor-link`, { headers: board.headers, data: { durationHours: 24, role: 'contribute' } })).json();
    const second = await guest.context().newPage();
    await enterVisit(second, `/visiteur#visiteur=${issued.token}`, { name: 'Ana' });
    await expect(guest.getByText(/^Un autre lien visiteur a été ouvert dans ce navigateur/u)).toBeVisible({ timeout: 20_000 });
  });
});

test('E17 · un lien prolongé garde la visite ouverte au-delà de l’ancienne heure', async ({ browser }) => {
  const board = await visitorBoard(browser, { objects: [note('Toujours là', -80, -80)] });
  try {
    const { address, id } = await board.link({ durationHours: 1 });
    const guest = await board.open();
    await guest.clock.install();
    await enterVisit(guest, address, { name: 'Ana' });
    await live(guest);
    expect((await board.owner.request.patch(`${board.boardPath}/visitor-link/${id}`, { headers: board.headers, data: { durationHours: 24 } })).status()).toBe(200);
    await guest.clock.fastForward('01:05:00');
    await guest.waitForTimeout(1_500);
    await expect(guest.getByTestId('board-canvas')).toBeVisible();
    await expect(guest.getByRole('heading', { name: 'Visite indisponible' })).toHaveCount(0);
  } finally { await board.close(); }
});

test('à son terme, la visite dit qu’elle est finie, pas que l’accès a été retiré', async ({ browser }) => {
  const board = await visitorBoard(browser, {});
  try {
    const { address } = await board.link({ durationHours: 1 });
    const guest = await board.open();
    await guest.clock.install();
    await enterVisit(guest, address, { name: 'Ana' });
    await live(guest);
    // Le serveur ferme de son côté, sans dire pourquoi, au moment où l’horloge de la page atteint la fin.
    board.hooks.intercept = (request, response) => {
      if (!request.url.startsWith('/api/visitors/board')) return false;
      response.statusCode = 401;
      response.end('{}');
      return true;
    };
    await guest.clock.fastForward('01:00:01');
    await expect(guest.getByRole('alert')).toContainText('Votre visite est arrivée à son terme.');
  } finally { await board.close(); }
});

test('E21 · le minuteur d’un visiteur reste lisible sous la bande du vote', async ({ browser }) => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1024, height: 768 }]) {
    await visiting(browser, { objects: [note('Idée', -80, -80)], guest: { viewport } }, async ({ guest, post }) => {
      expect((await post('workshop', { action: 'timer-start', durationSeconds: 600 })).status()).toBe(200);
      expect((await post('voting', { action: 'start', id: newId(), name: 'Priorités', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null })).status()).toBe(200);
      const timer = guest.locator('.workshop-live-timer');
      const band = guest.getByRole('region', { name: 'Vote en cours', exact: true });
      await expect(timer).toBeVisible();
      await expect(band).toBeVisible({ timeout: 15_000 });
      expect(overlap(await timer.boundingBox(), await band.boundingBox())).toBe(false);
    });
  }
});

test('E37 · un texte rendu ne se pose pas sur la bande « Mode privé »', async ({ browser }) => {
  const idea = note('Idée', -80, -80);
  await visiting(browser, { objects: [idea] }, async ({ board, guest, post }) => {
    const stage = await canvasStage(guest);
    await stage.dblclick(0, 0);
    await expect(guest.getByTestId('canvas-text-editor')).toBeFocused();
    await guest.keyboard.type('Ma suite');
    // Son post-it est remplacé : le texte lui revient, puis la manche commence.
    await (await board.member()).replace({ ...idea, text: 'Remplacée', x: 200 });
    await guest.waitForTimeout(500);
    await guest.keyboard.press('Control+Enter');
    await expect(guest.getByLabel('Texte non enregistré')).toBeVisible();
    expect((await post('private-workshop', { action: 'start', anonymous: true, allowOthersToClose: false })).status()).toBe(200);
    const band = guest.getByRole('region', { name: 'Mode privé en cours', exact: true });
    await expect(band).toBeVisible();
    const kept = guest.locator('.visitor-messages[data-open]');
    await expect(kept).toBeVisible();
    expect(overlap(await kept.boundingBox(), await band.boundingBox())).toBe(false);
  });
});

test('E51 · un tracé interrompu par le mode privé se dit au visiteur', async ({ browser }) => {
  await visiting(browser, {}, async ({ board, guest, post }) => {
    const stage = await canvasStage(guest);
    await stage.canvas.press('d');
    await stage.grab([-200, 0], [100, 60]);
    expect((await post('private-workshop', { action: 'start', anonymous: true, allowOthersToClose: false })).status()).toBe(200);
    await expect(guest.getByText(/^Votre tracé n’a pas été gardé/u)).toBeVisible();
    await guest.mouse.up();
    expect((await board.scene()).objects).toEqual([]);
  });
});

test('E14 · un visiteur retrouve sa vue après sa présentation', async ({ browser }) => {
  await visiting(browser, { objects: [note('Accueil', -900, -80, { type: 'frame', w: 600, h: 400 }), note('Bilan', 700, -80, { type: 'frame', w: 600, h: 400 })] }, async ({ guest }) => {
    await guest.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }));
    const zoom = guest.getByRole('button', { name: /^Niveau de zoom/u });
    await guest.getByTestId('board-canvas').press('+');
    await guest.waitForTimeout(500);
    const before = await zoom.textContent();
    await button(guest, 'Présenter').click();
    await expect(guest.getByRole('region', { name: 'Commandes de présentation', exact: true })).toBeVisible();
    await button(guest, 'Terminer la présentation').click();
    await expect(zoom).toHaveText(before);
  });
});
