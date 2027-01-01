import AxeBuilder from './axe.mjs';
import { expect, test } from '@playwright/test';
import { canvasStage, enterVisit, newId, phoneContext, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const face = (page, name) => button(page.locator('.board-presence'), name);
const status = (page, text) => page.getByRole('status').filter({ hasText: text });
const people = page => page.getByRole('complementary', { name: 'Personnes', exact: true });
const note = (text, x, y, extra) => ({ id: newId(), type: 'sticky', text, x, y, w: 160, h: 160, color: '#fff1a5', ...extra });
const yellow = '#fff1a5';
/** Personne n’a vérifié le nom d’un visiteur : sa qualité le suit partout où il s’écrit seul. */
const ana = 'Ana (visiteur)';

test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

/** Un tableau ouvert par sa propriétaire et par Ana, venue avec le lien ; une note jaune au centre. */
async function together(browser, run, { objects = [note('', -80, -80)], context } = {}) {
  const board = await visitorBoard(browser, { objects });
  try {
    const { address, id } = await board.link();
    const { owner } = board;
    await owner.goto(`/?board=${board.boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const guest = await board.open(context);
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(face(owner, ana)).toBeVisible();
    await expect(face(guest, 'Lou Atelier')).toBeVisible();
    const post = async (path, data) => {
      const response = await owner.request.post(`${board.boardPath}/${path}`, { headers: board.headers, data });
      expect(response.status(), await response.text()).toBe(200);
      return response.json();
    };
    await run({ board, owner, guest, address, linkId: id, post, theirs: await canvasStage(owner), mine: await canvasStage(guest) });
  } finally { await board.close(); }
}

/** Un curseur est-il dessiné à cet endroit du tableau, à la vue de départ ? Sans curseur à montrer, la couche n’existe pas. */
const cursorAt = (page, x, y) => page.evaluate(point => {
  const layer = document.querySelector('canvas.canevif-canvas__surface[aria-hidden="true"]');
  if (!layer?.width) return false;
  const { clientWidth, clientHeight } = layer.parentElement;
  const ratio = layer.width / layer.clientWidth;
  const size = Math.ceil(8 * ratio);
  const { data } = layer.getContext('2d').getImageData(Math.floor((clientWidth / 2 + point.x + 1 - layer.offsetLeft) * ratio), Math.floor((clientHeight / 2 + point.y + 4 - layer.offsetTop) * ratio), size, size);
  return data.some((value, index) => index % 4 === 3 && value >= 128);
}, { x, y });
async function point(page, { at }, x, y) {
  const place = at(x, y);
  await page.mouse.move(place.x - 20, place.y - 20);
  await page.mouse.move(place.x, place.y);
}
/** La liaison d’Ana tombe, reste coupée le temps voulu, puis revient d’elle-même. */
async function interrupt({ board, guest, socket = board.liveSockets.at(-1) }, meanwhile) {
  const live = guest.getByText('En direct', { exact: true });
  board.hooks.refuseLive = true;
  socket.destroy();
  await expect(live).toHaveCount(0);
  await meanwhile?.();
  board.hooks.refuseLive = false;
  await expect(live).toBeAttached({ timeout: 20_000 });
}
/** Déplace la vue de la page, comme avec deux doigts sur un pavé. */
async function pan(page, { at }, dx) {
  const place = at(0, 300);
  await page.mouse.move(place.x, place.y);
  await page.mouse.wheel(dx, 0);
}

async function gather(owner) {
  await face(owner, ana).hover();
  await owner.getByRole('menuitem', { name: 'Amener Ana ici' }).click();
}

test('a member and a guest see each other: a name, a drawing or initials, and a cursor', async ({ browser }) => {
  await together(browser, async ({ board, owner, guest, address, linkId, theirs, mine }) => {
    // Le nom du curseur est dessiné, pas écrit dans la page : on relève ce que le canevas trace.
    await owner.evaluate(() => {
      const { fillText } = CanvasRenderingContext2D.prototype;
      globalThis.drawnNames = [];
      CanvasRenderingContext2D.prototype.fillText = function (text, ...place) { globalThis.drawnNames.push(text); return fillText.call(this, text, ...place); };
    });
    await point(guest, mine, 200, 100);
    await expect.poll(() => cursorAt(owner, 200, 100)).toBe(true);
    await expect.poll(() => owner.evaluate(name => globalThis.drawnNames.includes(name), ana)).toBe(true);
    expect(await owner.evaluate(() => globalThis.drawnNames.includes('Ana'))).toBe(false);
    await point(owner, theirs, -300, 60);
    await expect.poll(() => cursorAt(guest, -300, 60)).toBe(true);

    // Une seconde visite, au nom d’animal, se joint aux deux premières.
    const second = await board.open();
    await enterVisit(second, address);
    const passing = second.locator('.board-presence .presence-avatar').first();
    await expect(passing).toHaveAccessibleName(/ de passage/u);
    const name = (await passing.getAttribute('aria-label')).replace(/ \(vous\)$/u, ' (visiteur)');
    await expect(face(owner, name)).toBeVisible();
    await expect(face(guest, name)).toBeVisible();
    await expect(face(second, ana)).toBeVisible();

    // Un nouveau nom suit partout ; la personne garde la couleur sous laquelle les autres la voient.
    await guest.evaluate(() => {
      globalThis.sentViews = [];
      const { send } = WebSocket.prototype;
      WebSocket.prototype.send = function (wire) {
        const message = JSON.parse(wire);
        if (message.type === 'visitor-view') globalThis.sentViews.push(message);
        return send.call(this, wire);
      };
    });
    await button(guest, 'Votre visite : Ana').click();
    await guest.getByRole('menuitem', { name: 'Changer de nom' }).click();
    const dialog = guest.getByRole('dialog', { name: 'Votre nom' });
    await dialog.getByRole('textbox').fill('Ana B.');
    await button(dialog, 'Enregistrer').click();
    await expect(face(owner, 'Ana B. (visiteur)')).toBeVisible();
    await expect(face(owner, ana)).toHaveCount(0);
    // La vue renvoyée garde la taille de l’écran : qui la suit en voit toujours tout le contour.
    await expect.poll(() => guest.evaluate(() => globalThis.sentViews.length)).toBeGreaterThan(0);
    for (const view of await guest.evaluate(() => globalThis.sentViews)) expect(view).toMatchObject({ width: expect.any(Number), height: expect.any(Number) });
    const color = page => page.locator('.board-presence .visitor-avatar').first().evaluate(avatar => avatar.style.getPropertyValue('--visitor-color'));
    expect(await color(guest)).toBe(await color(owner));

    // Lien retiré : plus aucune trace des visites chez les membres.
    await point(guest, mine, 200, 100);
    await expect.poll(() => cursorAt(owner, 200, 100)).toBe(true);
    expect((await board.revoke(linkId)).status()).toBe(200);
    await expect(owner.locator('.board-presence .visitor-avatar')).toHaveCount(0);
    await expect.poll(() => cursorAt(owner, 200, 100)).toBe(false);
  });
});

test('a guest follows a member and takes their own view back by moving it', async ({ browser }) => {
  await together(browser, async ({ owner, guest, theirs, mine }) => {
    await face(guest, 'Lou Atelier').click();
    await expect(status(guest, 'Vous suivez Lou Atelier')).toBeVisible();
    await expect(guest.locator('.follow-frame')).toBeAttached();
    await expect(status(owner, `${ana} suit votre vue`)).toBeVisible();

    await pan(owner, theirs, 300);
    await expect.poll(() => theirs.painted(-366, -66)).toBe(yellow);
    await expect.poll(() => mine.painted(-366, -66)).toBe(yellow);

    await pan(guest, mine, -300);
    await expect(status(guest, 'Vous suivez')).toHaveCount(0);
    await expect(guest.locator('.follow-frame')).toHaveCount(0);
    await expect(status(owner, 'suit votre vue')).toHaveCount(0);
    await expect.poll(() => mine.painted(-66, -66)).toBe(yellow);
    expect(await theirs.painted(-366, -66)).toBe(yellow);
  });
});

test('a guest keeps the latest of two followed views received at once', async ({ browser }) => {
  await together(browser, async ({ guest, mine }) => {
    await guest.evaluate(() => {
      const { send } = WebSocket.prototype;
      WebSocket.prototype.send = function (wire) {
        if (globalThis.fixtureSocket !== this) this.addEventListener('message', ({ data }) => { if (String(data).includes('"visitor-follow-view"')) globalThis.fixtureView = JSON.parse(data); });
        globalThis.fixtureSocket = this;
        return send.call(this, wire);
      };
    });
    await face(guest, 'Lou Atelier').click();
    await expect.poll(() => guest.evaluate(() => Boolean(globalThis.fixtureView))).toBe(true);
    await guest.evaluate(async () => {
      const { fixtureSocket: socket, fixtureView: { view, at, ...message } } = globalThis;
      const receive = (x, more) => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ ...message, view: { ...view, x }, ...more }) }));
      receive(0);
      receive(300, { at: Math.round(performance.now()) });
      for (let frame = 0; frame < 30; frame++) await new Promise(requestAnimationFrame);
    });
    await expect.poll(() => mine.painted(-366, -66)).toBe(yellow);
  });
});

test('a member follows a guest, who can let them go', async ({ browser }) => {
  await together(browser, async ({ owner, guest, theirs, mine }) => {
    await face(owner, ana).click();
    await expect(status(owner, `Vous suivez ${ana}`)).toBeVisible();
    await expect(button(owner, `Arrêter de suivre ${ana}`)).toBeVisible();
    await expect(status(guest, 'Lou Atelier suit votre vue')).toBeVisible();
    await pan(guest, mine, 300);
    await expect.poll(() => mine.painted(-366, -66)).toBe(yellow);
    await expect.poll(() => theirs.painted(-366, -66)).toBe(yellow);

    // On ne se suit pas en rond.
    await face(guest, 'Lou Atelier').click();
    await expect(guest.getByText('Lou Atelier suit déjà votre vue.', { exact: true })).toBeVisible();
    await expect(status(owner, `Vous suivez ${ana}`)).toBeVisible();

    // Un second onglet de la même visite le dit aussi, et n’a pas rebaptisé la personne.
    const twin = await guest.context().newPage();
    await twin.goto('/visiteur');
    await expect(status(twin, 'Lou Atelier suit votre vue')).toBeVisible();
    await expect(face(owner, ana)).toBeVisible();
    await twin.close();

    // En mode concentration, la liste des personnes fait revenir les barres.
    await button(guest, 'Mode concentration').click();
    await button(guest, 'Voir les personnes qui suivent votre vue').click();
    await expect(people(guest).getByRole('button', { name: /^Lou Atelier/u })).toBeVisible();
    await expect(face(guest, 'Lou Atelier')).toBeVisible();
    await button(people(guest), 'Fermer le volet').click();

    await button(guest, 'Arrêter le suivi').click();
    await expect(owner.getByText(`${ana} vous a rendu votre navigation.`, { exact: true })).toBeVisible();
    await expect(status(owner, 'Vous suivez')).toHaveCount(0);
    await expect(status(guest, 'suit votre vue')).toHaveCount(0);
  });
});

test('gathering everyone brings the guests, holds their view, then gives it back', async ({ browser }) => {
  await together(browser, async ({ board, owner, guest, address, theirs, mine }) => {
    const socket = board.liveSockets.at(-1);
    await button(owner, 'Personnes').click();
    await button(people(owner), 'Rassembler tout le monde ici').click();
    await expect(status(guest, 'Vous suivez Lou Atelier')).toBeVisible();
    await button(owner, 'Garder les vues avec moi').click();
    await expect(status(guest, 'Lou Atelier guide votre vue')).toBeVisible();
    await pan(guest, mine, -300);
    await button(guest, 'Augmenter le zoom').click();
    await expect(guest.getByText('Lou Atelier guide votre vue.', { exact: true })).toBeVisible();
    expect(await mine.painted(-66, -66)).toBe(yellow);
    await pan(owner, theirs, 300);
    await expect.poll(() => mine.painted(-366, -66)).toBe(yellow);

    // Une personne qui arrive rejoint le groupe ; sous le nom d’un membre, elle ne passe pas pour lui.
    const late = await board.open();
    await enterVisit(late, address, { name: 'Lou Atelier' });
    await expect(status(late, 'Lou Atelier guide votre vue')).toBeVisible();
    await expect(face(owner, 'Lou Atelier (visiteur)')).toBeVisible();
    await expect.poll(() => status(owner, 'suivent votre vue').innerText()).toMatch(/^(Ana|Lou Atelier) \(visiteur\) et (Ana|Lou Atelier) \(visiteur\) suivent votre vue$/u);
    // Les boutons de l’animatrice gardent leur place quand quelqu’un part ou revient, sur un petit écran aussi.
    const places = () => Promise.all(['Les libérer', 'Arrêter le suivi'].map(name => button(owner, name).boundingBox()));
    const wide = owner.viewportSize();
    const before = await places();
    // La liaison revenue, qui était guidé l’est de nouveau.
    await interrupt({ board, guest, socket }, async () => {
      await expect(guest.locator('.follow-frame')).toHaveCount(0);
      await expect(status(owner, 'suit votre vue')).toBeVisible();
      expect(await places()).toEqual(before);
      await owner.setViewportSize({ width: 390, height: 844 });
    });
    await expect(status(guest, 'Lou Atelier guide votre vue')).toBeVisible();
    await expect(status(owner, 'suivent votre vue')).toBeVisible();
    const small = await places();
    await late.close();
    await expect(status(owner, 'suit votre vue')).toBeVisible();
    expect(await places()).toEqual(small);
    await owner.setViewportSize(wide);
    await button(owner, 'Les libérer').click();
    await expect(status(guest, 'Vous suivez Lou Atelier')).toBeVisible();
    await pan(guest, mine, -300);
    await expect(status(guest, 'Vous suivez')).toHaveCount(0);
    await expect.poll(() => mine.painted(-66, -66)).toBe(yellow);
  });
});

test('a guest who is typing is asked before their view moves', async ({ browser }) => {
  await together(browser, async ({ board, owner, guest, mine }) => {
    await mine.dblclick(0, 0);
    const editor = guest.getByTestId('canvas-text-editor');
    await expect(editor).toBeFocused();
    await guest.keyboard.insertText('Une idée en cours');
    await gather(owner);
    await expect(status(guest, 'Lou Atelier vous propose de suivre sa vue.')).toBeVisible();
    await expect(editor).toHaveText('Une idée en cours');
    await expect(guest.locator('.follow-frame')).toHaveCount(0);
    await button(guest, 'Suivre').click();
    await expect(status(guest, 'Vous suivez Lou Atelier')).toBeVisible();
    await expect.poll(async () => (await board.scene()).objects[0].text).toBe('Une idée en cours');
  });
});

test('a cut empties the room, and coming back fills it again without taking the keyboard', async ({ browser }) => {
  await together(browser, async ({ board, owner, guest, theirs, mine }) => {
    await point(owner, theirs, -300, 60);
    await expect.poll(() => cursorAt(guest, -300, 60)).toBe(true);
    await button(guest, 'Personnes').click();
    const listed = people(guest).getByRole('button', { name: /^Lou Atelier/u });
    await listed.click();
    await button(people(guest), 'Suivre sa vue').click();
    await expect(guest.locator('.follow-frame')).toBeAttached();
    await mine.dblclick(0, 0);
    const editor = guest.getByTestId('canvas-text-editor');
    await expect(editor).toBeFocused();
    await guest.keyboard.insertText('Écrit avant');

    // Ce que la page ne sait plus, elle cesse de le montrer ; le volet, lui, reste ouvert.
    await interrupt({ board, guest }, async () => {
      await expect(guest.locator('.follow-frame')).toHaveCount(0);
      await expect(listed).toHaveCount(0);
      await expect.poll(() => cursorAt(guest, -300, 60)).toBe(false);
      await expect(people(guest)).toBeVisible();
    });
    await expect(listed).toBeVisible();
    await expect(editor).toBeFocused();
    await guest.keyboard.insertText(' et après');
    await expect(editor).toHaveText('Écrit avant et après');
    await point(owner, theirs, -300, 90);
    await expect.poll(() => cursorAt(guest, -300, 90)).toBe(true);
    await guest.keyboard.press('Escape');
    await expect.poll(async () => (await board.scene()).objects[0].text).toBe('Écrit avant et après');
  });
});

test('an offer to follow does not come back after the activity that stopped it', async ({ browser }) => {
  await together(browser, async ({ owner, guest, mine, post }) => {
    await mine.dblclick(0, 0);
    await expect(guest.getByTestId('canvas-text-editor')).toBeFocused();
    await gather(owner);
    const offer = status(guest, 'Lou Atelier vous propose de suivre sa vue.');
    await expect(offer).toBeVisible();
    const { round } = await post('private-workshop', { action: 'start', anonymous: false, allowOthersToClose: false });
    await expect(offer).toHaveCount(0);
    const paused = guest.getByText('Votre contribution reprend à la fin');
    await expect(paused).toBeVisible();
    await post('private-workshop', { action: 'close', roundId: round.id });
    await expect(paused).toHaveCount(0);
    await face(guest, 'Lou Atelier').click();
    await expect(status(guest, 'Vous suivez Lou Atelier')).toBeVisible();
    await expect(offer).toHaveCount(0);
  });
});

test('a private round hides the guests’ cursors and stops every follow', async ({ browser }) => {
  await together(browser, async ({ owner, guest, mine, post }) => {
    await point(guest, mine, 200, 100);
    await expect.poll(() => cursorAt(owner, 200, 100)).toBe(true);
    await face(guest, 'Lou Atelier').click();
    await expect(status(guest, 'Vous suivez Lou Atelier')).toBeVisible();
    const { round } = await post('private-workshop', { action: 'start', anonymous: false, allowOthersToClose: false });
    await expect(guest.locator('.follow-frame')).toHaveCount(0);
    await expect.poll(() => cursorAt(owner, 200, 100)).toBe(false);
    await expect(guest.getByText('Contribution en pause', { exact: true })).toBeAttached();
    await face(guest, 'Lou Atelier').click();
    await expect(guest.getByRole('menuitem', { name: 'Suivre Lou Atelier' })).toBeDisabled();
    await guest.keyboard.press('Escape');

    await post('private-workshop', { action: 'close', roundId: round.id });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    await expect(async () => {
      await point(guest, mine, 200, 100);
      expect(await cursorAt(owner, 200, 100)).toBe(true);
    }).toPass();
  });
});

test('a guest chooses what they show and what they see of the cursors', async ({ browser }) => {
  await together(browser, async ({ owner, guest, theirs, mine }) => {
    const option = async name => {
      await face(guest, 'Ana (vous)').click();
      await guest.getByRole('menuitemcheckbox', { name }).click();
      if (await guest.getByRole('menuitemcheckbox', { name }).count()) await guest.keyboard.press('Escape');
      await expect(guest.getByRole('menuitemcheckbox', { name })).toHaveCount(0);
    };
    await point(guest, mine, 200, 100);
    await expect.poll(() => cursorAt(owner, 200, 100)).toBe(true);
    await point(owner, theirs, -300, 60);
    await expect.poll(() => cursorAt(guest, -300, 60)).toBe(true);

    await option('Partager mon curseur');
    await expect.poll(() => cursorAt(owner, 200, 100)).toBe(false);
    await option('Afficher les curseurs');
    await expect.poll(() => cursorAt(guest, -300, 60)).toBe(false);
    await point(guest, mine, 200, 100);
    await point(owner, theirs, -300, 90);
    await option('Afficher les curseurs');
    await expect.poll(() => cursorAt(guest, -300, 90)).toBe(true);
    expect(await cursorAt(owner, 200, 100)).toBe(false);
    await option('Partager mon curseur');
    await point(guest, mine, 200, 100);
    await expect.poll(() => cursorAt(owner, 200, 100)).toBe(true);
  });
});

test('the people panel lists who is here, without an account or an address, and stays accessible', async ({ browser }) => {
  await together(browser, async ({ owner, guest }) => {
    await button(guest, 'Personnes').click();
    const panel = people(guest);
    await expect(panel.getByText('En ligne')).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Personnes' })).toBeFocused();
    await expect(panel.getByRole('button', { name: /^Lou Atelier/u })).toContainText('Membre');
    await expect(panel.getByRole('button', { name: /^Ana \(vous\)/u })).toContainText('Visiteur');
    await expect(panel.getByText('@')).toHaveCount(0);
    await expect(button(panel, 'Rassembler tout le monde ici')).toHaveCount(0);
    await panel.getByRole('button', { name: /^Lou Atelier/u }).click();
    await button(panel, 'Suivre sa vue').click();
    await expect(status(guest, 'Vous suivez Lou Atelier')).toBeVisible();
    const { violations } = await new AxeBuilder({ page: guest }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
    await guest.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);

    await button(owner, 'Personnes').click();
    await expect(people(owner).getByRole('button', { name: /^Ana/u })).toContainText('Visiteur');
  });
});

test('on a phone, a tap offers to follow and the menu lists everyone', async ({ browser }) => {
  await together(browser, async ({ owner, guest }) => {
    // Un toucher ne fait pas sauter la vue : il ouvre le menu, qui le propose.
    await face(guest, 'Lou Atelier').tap();
    await expect(status(guest, 'Vous suivez')).toHaveCount(0);
    await guest.getByRole('menuitem', { name: 'Suivre Lou Atelier', exact: true }).tap();
    await expect(status(guest, 'Vous suivez Lou Atelier')).toBeVisible();
    await expect(status(owner, `${ana} suit votre vue`)).toBeVisible();
    await button(guest, 'Arrêter de suivre Lou Atelier').tap();
    await expect(status(guest, 'Vous suivez')).toHaveCount(0);
    await button(guest, 'Votre visite : Ana').tap();
    await guest.getByRole('menuitem', { name: 'Personnes' }).tap();
    await expect(people(guest).getByRole('button', { name: /^Lou Atelier/u })).toBeVisible();
    const { x, width } = await people(guest).boundingBox();
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(390);
    await button(people(guest), 'Fermer le volet').tap();
    await expect(people(guest)).toHaveCount(0);

    // Suivre depuis le volet rend le tableau à la vue.
    await button(guest, 'Votre visite : Ana').tap();
    await guest.getByRole('menuitem', { name: 'Personnes' }).tap();
    await people(guest).getByRole('button', { name: /^Lou Atelier/u }).tap();
    await button(people(guest), 'Suivre sa vue').tap();
    await expect(people(guest)).toHaveCount(0);
    await expect(status(guest, 'Vous suivez Lou Atelier')).toBeVisible();
  }, { context: { ...phoneContext } });
});
