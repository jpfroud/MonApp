import AxeBuilder from './axe.mjs';
import { expect, test } from '@playwright/test';
import { planBoard } from './planned-board.mjs';
import { recordNotes } from './support.mjs';
import { canvasStage, enterVisit, newId, phoneContext, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const clock = page => page.getByRole('timer', { name: 'Temps restant de l’atelier' });
const invitation = page => page.locator('.board-attention').filter({ hasText: 'présent' });
const live = page => page.getByText('En direct', { exact: true });
const area = (text, x, extra) => ({ id: newId(), type: 'frame', text, x, y: -160, w: 460, h: 320, ...extra });
const note = (text, x, y, extra) => ({ id: newId(), type: 'sticky', text, x, y, w: 140, h: 140, ...extra });

test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

/** Deux zones, un visiteur entré par le lien demandé, et la personne qui anime. */
async function session(browser, run, { role = 'contribute', context, prepare } = {}) {
  const areas = [area('Contexte', -520), area('Décision', 60)];
  const inside = note('Budget 2027', 120, -80, { frameParentId: areas[1].id });
  const board = await visitorBoard(browser, { objects: [...areas, inside] });
  try {
    const { address } = await board.link({ role });
    const guest = await board.open(context);
    await prepare?.(guest);
    await enterVisit(guest, address, role === 'read' ? {} : { name: 'Ana' });
    await expect(live(guest)).toBeAttached();
    const timer = async data => {
      const response = await board.owner.request.post(`${board.boardPath}/workshop?timerPause=1`, { headers: board.headers, data });
      expect(response.status(), await response.text()).toBe(200);
      return (await response.json()).timer;
    };
    await run({ board, guest, address, areas, timer, host: await board.animator() });
  } finally { await board.close(); }
}

test('a guest reads the timer, hears it end, and never sets it', async ({ browser }) => {
  await session(browser, async ({ guest, timer }) => {
    const running = await timer({ action: 'timer-start', durationSeconds: 600 });
    await expect(clock(guest)).toHaveText(/^(10:00|9:5\d)$/u);
    await expect(button(guest, 'Régler le minuteur')).toHaveCount(0);
    await timer({ action: 'timer-pause', expectedEndsAt: running.endsAt, expectedTimerToken: running.timerToken });
    await expect(guest.getByText('En pause', { exact: true })).toBeVisible();
    expect(await guest.evaluate(() => window.notes)).toEqual([]);
  }, { prepare: recordNotes });
  await session(browser, async ({ guest, timer }) => {
    await timer({ action: 'timer-start', durationSeconds: 2 });
    await expect(clock(guest)).toBeVisible();
    await expect(guest.getByText('Temps écoulé', { exact: true })).toBeVisible();
    await expect.poll(() => guest.evaluate(() => window.notes.length)).toBeGreaterThan(0);
    await button(guest, 'Masquer le minuteur').click();
    await expect(clock(guest)).toHaveCount(0);
  }, { prepare: recordNotes });
});

test('a guest follows the presentation without touching the board, leaves it and joins it again', async ({ browser }) => {
  await session(browser, async ({ guest, host, board, areas }) => {
    const stage = await canvasStage(guest);
    await host.present();
    await expect(invitation(guest)).toContainText('Lou Atelier présente ce tableau.');
    await button(guest, 'Rejoindre la présentation').click();
    await expect(guest.getByText('Zone 1 sur 2 · Contexte')).toBeAttached();
    await expect(guest.locator('.board-header')).toBeHidden();
    // Ni clic, ni raccourci ne change le tableau pendant la présentation.
    const before = (await board.scene()).objects;
    const writes = board.watchWrites(guest);
    await stage.dblclick(0, 0);
    await guest.keyboard.press('n');
    await guest.keyboard.press('Delete');
    await host.command('frame', { frameId: areas[1].id });
    await expect(guest.getByText('Zone 2 sur 2 · Décision')).toBeAttached();
    await host.command('veil', { veiled: true });
    await expect(guest.locator('.presentation__veil')).toBeVisible();
    await expect(guest.getByText('Projection en pause.').first()).toBeAttached();
    // Le voile cache le tableau aux yeux : le clavier et la voix n’y entrent pas non plus.
    const spoken = guest.getByTestId('canvas-object-announcement');
    const said = await spoken.textContent();
    await guest.getByTestId('board-canvas').focus();
    for (const key of ['Alt+ArrowRight', 'Alt+d', 'Alt+c']) await guest.keyboard.press(key);
    await guest.waitForTimeout(200);
    expect(await spoken.textContent()).toBe(said);
    expect(writes).toHaveLength(0);
    expect((await board.scene()).objects).toEqual(before);
    expect((await new AxeBuilder({ page: guest }).include('.presentation').analyze()).violations).toEqual([]);

    await button(guest, 'Quitter la présentation').click();
    await expect(guest.locator('.board-header')).toBeVisible();
    // L’invitation écartée se retrouve dans la barre du haut.
    await expect(invitation(guest)).toHaveCount(0);
    await button(guest, 'Rejoindre la présentation').click();
    await expect(guest.locator('.presentation__veil')).toBeVisible();
    await host.command('stop');
    await expect(guest.getByText('La présentation est terminée.', { exact: true })).toBeVisible();
    await expect(guest.locator('.board-header')).toBeVisible();
    await expect(button(guest, 'Rejoindre la présentation')).toHaveCount(0);
  });
});

test('a cut brings the guest back to the step reached meanwhile, with the timer still counting', async ({ browser }) => {
  await session(browser, async ({ guest, host, board, areas, timer }) => {
    await timer({ action: 'timer-start', durationSeconds: 600 });
    await host.present();
    await button(guest, 'Rejoindre la présentation').click();
    await expect(guest.getByText('Zone 1 sur 2 · Contexte')).toBeAttached();
    board.hooks.refuseLive = true;
    board.liveSockets.at(-1).destroy();
    await expect(live(guest)).toHaveCount(0);
    await expect(clock(guest)).toBeVisible();
    await host.command('frame', { frameId: areas[1].id });
    board.hooks.refuseLive = false;
    await expect(guest.getByText('Zone 2 sur 2 · Décision')).toBeAttached({ timeout: 20_000 });
    await expect(invitation(guest)).toHaveCount(0);
  });
});

test('a guest stays covered through a cut, a restart and a presenter who never comes back', async ({ browser }) => {
  const restarted = async (guest, board) => {
    board.switchServer({});
    await expect(live(guest)).toBeAttached({ timeout: 20_000 });
  };
  for (const role of ['contribute', 'read']) await session(browser, async ({ guest, host, board }) => {
    await host.present();
    await button(guest, 'Rejoindre la présentation').click();
    await host.command('veil', { veiled: true });
    const veil = guest.locator('.presentation__veil');
    await expect(veil).toHaveText('Projection en pause.');
    const seen = await guest.evaluateHandle(() => {
      const record = { uncovered: 0 };
      const look = () => { if (!document.querySelector('.canvas-area')?.hasAttribute('data-projection-veiled')) record.uncovered++; };
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
      return record;
    });
    board.liveSockets.at(-1).destroy();
    await expect(live(guest)).toHaveCount(0);
    await expect(live(guest)).toBeAttached({ timeout: 20_000 });
    await expect(veil).toHaveText('Projection en pause.');
    // Le serveur redémarre ; cette personne revient seule, et rien ne dit que la pause est levée.
    await restarted(guest, board);
    await expect(veil).toHaveText('Présentation interrompue. Quittez-la pour revoir le tableau.');
    expect((await seen.jsonValue()).uncovered).toBe(0);
    await button(guest, 'Quitter la présentation').click();
    await expect(veil).toHaveCount(0);
    await expect(invitation(guest)).toHaveCount(0);
  }, { role });
});

test('reactions and the laser reach a guest, who reacts too', async ({ browser }) => {
  await session(browser, async ({ guest, host }) => {
    const stage = await canvasStage(guest);
    // Une réaction ne dure qu’un instant : Ana doit déjà s’être présentée.
    await expect.poll(() => host.frames.some(({ type, peers }) => type === 'presence' && peers.some(({ name }) => name.startsWith('Ana')))).toBe(true);
    host.send({ type: 'reaction', kind: 'confetti' });
    await expect(guest.getByTestId('celebration')).toBeAttached();
    const pointing = setInterval(() => host.send({ type: 'laser', points: [{ x: -20, y: 240 }, { x: 0, y: 240 }, { x: 20, y: 240 }] }), 120);
    try {
      await expect.poll(() => guest.evaluate(({ x, y }) => [...document.querySelectorAll('canvas.canevif-canvas__surface[aria-hidden="true"]')].some(layer => {
        if (!layer.width) return false;
        const { left, top, width } = layer.getBoundingClientRect();
        const ratio = layer.width / width;
        const { data } = layer.getContext('2d').getImageData(Math.round((x - left - 6) * ratio), Math.round((y - top - 6) * ratio), Math.ceil(12 * ratio), Math.ceil(12 * ratio));
        return data.some((value, index) => index % 4 === 3 && value > 0);
      }), stage.at(0, 240))).toBe(true);
    } finally { clearInterval(pointing); }

    await button(guest, 'Réagir').click();
    await guest.getByRole('dialog', { name: 'Réagir' }).getByRole('button', { name: 'J’adore' }).click();
    await expect.poll(() => host.frames.flatMap(({ type, reactions }) => type === 'reactions' ? reactions : []).map(({ name, kind }) => `${name} ${kind}`))
      .toContain('Ana love');
  });
});

test('a reading link gets the timer and the step presented, and is told neither who presents nor what is hidden', async ({ browser }) => {
  await session(browser, async ({ guest, host, board, areas, timer }) => {
    await timer({ action: 'timer-start', durationSeconds: 600 });
    await expect(clock(guest)).toBeVisible();
    await expect(button(guest, 'Réagir')).toHaveCount(0);
    await expect(button(guest, 'Personnes')).toHaveCount(0);
    await host.present();
    await expect(invitation(guest)).toContainText('Une présentation est en cours.');
    await button(guest, 'Rejoindre la présentation').click();
    await expect(guest.getByText('Zone 1 sur 2 · Contexte')).toBeAttached();
    // Le plan commencé pendant la présentation remplace aussitôt l’ordre des zones.
    const plan = await planBoard(board.owner, board.boardId, areas);
    await expect(guest.getByText('Étape 1 sur 2 · Contexte')).toBeAttached();
    await plan.cover('hide', areas[1]);
    await host.command('frame', { frameId: areas[1].id });
    await expect(guest.getByText('Étape 2 sur 2 · Étape masquée')).toBeAttached();
    expect(await guest.content()).not.toMatch(/Lou Atelier|Décision|Budget/u);
    await plan.cover('reveal', areas[1]);
    await expect(guest.getByText('Étape 2 sur 2 · Décision')).toBeAttached();
  }, { role: 'read' });
});

test('a guest follows the steps of the plan, and a hidden one stays unnamed', async ({ browser }) => {
  for (const role of ['contribute', 'read']) await session(browser, async ({ guest, host, board, areas }) => {
    const { objects } = await board.scene();
    const budget = objects.find(({ type }) => type === 'sticky');
    const plan = await planBoard(board.owner, board.boardId, [budget, areas[0]]);
    await host.present();
    await button(guest, 'Rejoindre la présentation').click();
    await expect(guest.getByText('Étape 1 sur 2 · Budget 2027')).toBeAttached();
    await host.command('frame', { frameId: areas[0].id });
    await expect(guest.getByText('Étape 2 sur 2 · Contexte')).toBeAttached();
    await plan.cover('hide', budget);
    await host.command('frame', { frameId: budget.id });
    await expect(guest.getByText('Étape 1 sur 2 · Étape masquée')).toBeAttached();
    await expect(guest.getByText('Budget 2027')).toHaveCount(0);
  }, { role });
});

test('a private round ends the presentation, and a vote opened meanwhile welcomes who arrives', async ({ browser }) => {
  await session(browser, async ({ guest, host, board, address }) => {
    const post = async (path, data) => {
      const response = await board.owner.request.post(`${board.boardPath}/${path}`, { headers: board.headers, data });
      expect(response.status(), await response.text()).toBeLessThan(300);
      return response.json();
    };
    await host.present();
    await button(guest, 'Rejoindre la présentation').click();
    await expect(guest.getByText('Zone 1 sur 2 · Contexte')).toBeAttached();
    const { round } = await post('private-workshop', { action: 'start', anonymous: false, allowOthersToClose: false });
    await expect(guest.locator('.board-header')).toBeVisible();
    await expect(guest.getByText('Contribution en pause', { exact: true })).toBeVisible();
    await expect(button(guest, 'Réagir')).toBeDisabled();
    await post('private-workshop', { action: 'close', roundId: round.id });
    await expect(live(guest)).toBeAttached();

    await post('voting', { action: 'start', id: newId(), name: 'Priorités', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null });
    const late = await board.open();
    await enterVisit(late, address, { name: 'Nour' });
    await expect(late.locator('.voting-bar')).toBeVisible();
  });
});

test('a view still waiting to leave is dropped when the guest starts voting', async ({ browser }) => {
  await session(browser, async ({ guest, board }) => {
    // La vue bouge sans arrêt : au début du vote, un envoi attend toujours son tour.
    // Vingt coups dans un sens, puis dans l’autre : à chaque coup, deux coups dans la même image s’annuleraient.
    await guest.evaluate(() => {
      globalThis.sentViews = [];
      const { send } = WebSocket.prototype;
      WebSocket.prototype.send = function (wire) {
        if (JSON.parse(wire).type === 'visitor-view') globalThis.sentViews.push(document.querySelector('.voting-bar[data-joined]') !== null);
        return send.call(this, wire);
      };
      const canvas = document.querySelector('[data-testid="board-canvas"]');
      const { x, y, width, height } = canvas.getBoundingClientRect();
      let turn = 0;
      globalThis.moving = setInterval(() => canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: turn++ % 40 < 20 ? 30 : -30,
        clientX: x + width / 2, clientY: y + height / 2, bubbles: true, cancelable: true })), 15);
    });
    await expect.poll(() => guest.evaluate(() => globalThis.sentViews.length)).toBeGreaterThan(2);
    const response = await board.owner.request.post(`${board.boardPath}/voting`, { headers: board.headers,
      data: { action: 'start', id: newId(), name: 'Priorités', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null } });
    expect(response.status(), await response.text()).toBeLessThan(300);
    await guest.locator('.voting-invitation').getByRole('button', { name: 'Commencer à voter', exact: true }).click();
    await expect(guest.locator('.voting-bar[data-joined]')).toBeVisible();
    await guest.waitForTimeout(400);
    const sent = await guest.evaluate(() => { clearInterval(globalThis.moving); return globalThis.sentViews; });
    expect(sent.filter(voting => voting)).toEqual([]);
  });
});

test('at 390 px, the invitation, the timer and the presentation leave each other room', async ({ browser }) => {
  await session(browser, async ({ guest, host, timer }) => {
    await timer({ action: 'timer-start', durationSeconds: 600 });
    await host.present();
    const [invited, counted] = [await invitation(guest).boundingBox(), await guest.locator('.workshop-live-timer').boundingBox()];
    expect(invited.x).toBeGreaterThanOrEqual(0);
    expect(invited.x + invited.width).toBeLessThanOrEqual(390);
    expect(invited.y >= counted.y + counted.height || counted.y >= invited.y + invited.height).toBe(true);
    await button(guest, 'Rejoindre la présentation').tap();
    await expect(guest.getByText('Zone 1 sur 2 · Contexte')).toBeAttached();
    await expect(button(guest, 'Quitter la présentation')).toBeInViewport();
    expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  }, { context: phoneContext });
});
