import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import AxeBuilder from './axe.mjs';
import { expect, test } from '@playwright/test';
import { planBoard } from './planned-board.mjs';
import { presentInWindow, registerByApi } from './support.mjs';
import { canvasStage, enterVisit, newId, phoneContext, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const item = (page, name) => page.getByRole('menuitem', { name, exact: true }).or(page.getByRole('menuitemcheckbox', { name, exact: true }));
const area = (text, x) => ({ id: newId(), type: 'frame', text, x, y: -160, w: 460, h: 320 });
const note = (text, x, y) => ({ id: newId(), type: 'sticky', text, x, y, w: 140, h: 140 });

test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

/** Un plan de trois zones dont la dernière est masquée, deux post-it, un visiteur et, au besoin, un membre sans droit d’animation. */
async function session(browser, run, { role = 'contribute', context, member, noteComments = false } = {}) {
  const areas = [area('Contexte', -520), area('Décision', 60), area('Budget secret', 640)];
  const notes = [note('Vélo', -400, 260), note('Train', -200, 260)];
  const board = await visitorBoard(browser, { objects: [...areas, ...notes] });
  try {
    const plan = await planBoard(board.owner, board.boardId, areas);
    await plan.cover('hide', areas[2]);
    const link = await board.link({ role, noteComments });
    const guest = await board.open(context);
    await enterVisit(guest, link.address, role === 'read' ? {} : { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    let colleague;
    if (member) {
      colleague = await board.open(context);
      await registerByApi(colleague, 'Sam Membre');
      const { user } = await (await colleague.request.get('/api/auth/me')).json();
      const { token } = await (await board.owner.request.post(`${board.boardPath}/invite`, { headers: board.headers, data: { role: member } })).json();
      expect((await colleague.request.post('/api/invites/redeem', { headers: { 'X-Canevif-Account': user.id, Origin: board.origin }, data: { token } })).status()).toBe(200);
      await colleague.goto(`/?board=${board.boardId}`);
      await expect(colleague.locator('#connection-status')).toContainText('En direct');
    }
    const voting = async data => {
      const response = await board.owner.request.post(`${board.boardPath}/voting`, { headers: board.headers, data });
      expect(response.status(), await response.text()).toBe(200);
    };
    const open = async (name = 'Priorités') => {
      const id = randomUUID();
      await voting({ action: 'start', id, name, votes: 4, closers: 'owner', kinds: ['sticky'], objectIds: null });
      await voting({ action: 'vote', id, expectedVersion: 0, votes: [notes[0].id, notes[0].id, notes[1].id] });
      return id;
    };
    await run({ board, guest, colleague, link, plan, areas, notes, voting, open });
  } finally { await board.close(); }
}

/** Le menu « Vote », dans la barre du haut ou, au téléphone, dans celui de l’avatar. */
async function voteMenu(page, own) {
  if (page.viewportSize().width > 840) await button(page, 'Vote').click();
  else {
    await page.getByRole('button', { name: own }).click();
    await item(page, 'Vote').click();
  }
}

for (const [size, context] of [['1440', undefined], ['390', phoneContext]]) {
  test(`a guest and a member read finished votes without facilitating (${size})`, async ({ browser }) => {
    test.slow();
    await session(browser, async ({ guest, colleague, notes, voting, open }) => {
      const people = [[guest, /^Votre visite/u], [colleague, /^Plus de commandes/u]];
      for (const [page, own] of people) {
        await voteMenu(page, own);
        for (const name of ['Afficher la page de résultats', 'Afficher les votes']) await expect(item(page, name)).toBeDisabled();
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await expect(button(page, 'Animer')).toHaveCount(0);
      }
      const id = await open();
      await expect(button(guest, 'Plus tard')).toBeVisible();
      for (const [page] of people) await button(page, 'Plus tard').click();
      await voting({ action: 'close', id });

      for (const [page, own] of people) {
        // La page des résultats s’ouvre d’elle-même ; le menu la rouvre.
        await button(page.getByRole('dialog', { name: 'Résultats des votes' }), 'Fermer').click();
        await expect(page.locator('.voting-bar')).toContainText('Vote terminé');
        await expect(page.locator('.voting-bar')).toBeVisible();
        await voteMenu(page, own);
        await expect(item(page, 'Afficher la page de résultats')).toBeEnabled();
        await item(page, 'Afficher la page de résultats').click();
        const results = page.getByRole('dialog', { name: 'Résultats des votes' });
        await expect(results.getByRole('row')).toHaveCount(3);
        await expect(results.getByRole('row').nth(1)).toContainText('Vélo');
        await expect(results.getByRole('row').nth(1)).toContainText('2');
        await expect(results).toContainText('À un ou deux votants');
        await expect(results).not.toContainText('Lou Atelier');
        await expect(results.getByRole('button', { name: 'Supprimer ce vote' })).toHaveCount(0);
        await expect(results.getByRole('button', { name: 'Exporter en CSV' })).toHaveCount(page === guest ? 0 : 1);
        expect((await new AxeBuilder({ page }).include('.voting-results').analyze()).violations).toEqual([]);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/resultats-${size}-${page === guest ? 'visiteur' : 'membre'}.png` });
        await button(results, 'Afficher sur le tableau').click();
        await expect(results).toHaveCount(0);
        await expect(button(page, 'Masquer les votes')).toBeVisible();
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/votes-${size}-${page === guest ? 'visiteur' : 'membre'}.png` });
        await button(page, 'Masquer les votes').click();
        await voteMenu(page, own);
        await item(page, 'Afficher les votes').click();
        await expect(button(page, 'Masquer les votes')).toBeVisible();
      }
      // Un vote effacé emporte les totaux affichés, chez chacun.
      await voting({ action: 'delete', id });
      for (const [page] of people) await expect(button(page, 'Masquer les votes')).toHaveCount(0);
      expect(notes).toHaveLength(2);
    }, { context, member: 'editor' });
  });

  test(`a guest presents alone, step by step, and moves nobody (${size})`, async ({ browser }) => {
    test.slow();
    await session(browser, async ({ board, guest, colleague, areas, plan, open }) => {
      const wide = size === '1440';
      const present = async page => {
        if (wide) return button(page, 'Présenter').click();
        await page.getByRole('button', { name: page === guest ? /^Votre visite/u : /^Plus de commandes/u }).click();
        await item(page, 'Présenter').click();
      };
      const host = await board.animator();
      const zoom = colleague.getByRole('button', { name: /^Niveau de zoom/u });
      const before = await zoom.getAttribute('aria-label');
      await present(guest);
      const bar = guest.locator('.presentation');
      await expect(button(guest, 'Terminer la présentation')).toBeVisible();
      await expect(bar).toContainText('Contexte');
      await expect(bar).not.toContainText('Budget');
      await expect(guest.locator('.board-header')).toBeHidden();
      await expect(guest.locator('.board-tools')).toBeHidden();
      await expect(button(guest, 'Faire suivre')).toHaveCount(0);
      if (process.env.SHOTS) await guest.screenshot({ path: `${process.env.SHOTS}/presenter-${size}.png` });
      await guest.keyboard.press('ArrowRight');
      await expect(bar).toContainText('Décision');
      await guest.keyboard.press('ArrowRight');
      await expect(bar).toContainText('Décision');
      await guest.keyboard.press('ArrowLeft');
      await expect(bar).toContainText('Contexte');
      // Personne n’est invité, personne ne bouge.
      await expect(colleague.locator('.board-attention')).toHaveCount(0);
      expect(await zoom.getAttribute('aria-label')).toBe(before);
      expect(host.frames.filter(({ type }) => type === 'shared-presentation' ).every(({ presentation }) => !presentation)).toBe(true);
      // Une étape masquée pendant la présentation en sort aussitôt.
      await plan.cover('hide', areas[0]);
      await expect(bar).toContainText('Décision');
      await expect(bar).not.toContainText('Contexte');
      const vote = await open();
      await expect(button(guest, 'Terminer la présentation')).toBeVisible();
      await button(guest, 'Plus tard').click();
      expect((await (await board.owner.request.get(`${board.boardPath}/voting`, { headers: board.headers })).json()).active.id).toBe(vote);
      await button(guest, 'Terminer la présentation').click();
      await expect(bar).toHaveCount(0);
      await expect(guest.locator('.board-header')).toBeVisible();
    }, { context, member: 'editor' });
  });
}

test('a guest keeps presenting apart while the host presents to the room, then joins', async ({ browser }) => {
  await session(browser, async ({ board, guest }) => {
    const host = await board.animator();
    await host.present();
    await button(guest, 'Masquer l’invitation à présenter').click();
    await presentInWindow(guest);
    await expect(button(guest, 'Étape suivante')).toBeVisible();
    await guest.keyboard.press('ArrowRight');
    await expect(guest.locator('.presentation')).toContainText('Décision');
    expect(host.frames.findLast(({ type }) => type === 'shared-presentation').presentation.index).toBe(0);
    await guest.keyboard.press('Escape');
    await expect(guest.locator('.presentation')).toHaveCount(0);
    await button(guest, 'Rejoindre la présentation').click();
    // Le visiteur suit désormais l’animateur : il ne change plus d’étape lui-même.
    await expect(button(guest, 'Étape suivante')).toBeDisabled();
    await expect(guest.locator('.presentation')).toContainText('Contexte');
  });
});

test('a reading guest sees finished votes, and can neither vote nor present', async ({ browser }) => {
  await session(browser, async ({ guest, voting, open }) => {
    await expect(button(guest, 'Présenter')).toHaveCount(0);
    const id = await open();
    await voting({ action: 'close', id });
    // Arrivé après la fin : la page des résultats ne s’ouvre pas toute seule.
    await guest.reload();
    // Ouvrir le menu relit les votes : les voix se posent sans rien demander d’autre.
    await button(guest, 'Vote').click();
    await expect(guest.locator('.voting-bar')).toContainText('Vote terminé');
    await expect(guest.getByTestId('canvas-vote-mark')).toHaveText(['2', '1']);
    await guest.keyboard.press('Escape');
    await button(guest, 'Résultats').click();
    const results = guest.getByRole('dialog', { name: 'Résultats des votes' });
    await expect(results.getByRole('row').nth(1)).toContainText('Vélo');
    await expect(button(guest, 'Participer')).toHaveCount(0);
  }, { role: 'read' });
});

test('a reading guest loses the previous totals while a vote is open, then gets the new page', async ({ browser }) => {
  await session(browser, async ({ guest, notes, voting, open }) => {
    await voting({ action: 'close', id: await open('Premier') });
    await guest.reload();
    const marks = guest.getByTestId('canvas-vote-mark');
    await expect(marks).toHaveText(['2', '1']);
    const id = randomUUID();
    await voting({ action: 'start', id, name: 'Second', votes: 4, closers: 'owner', kinds: ['sticky'], objectIds: null });
    await voting({ action: 'vote', id, expectedVersion: 0, votes: [notes[1].id] });
    await expect(marks).toHaveCount(0);
    // Une lecture en échec passager n’arrête pas les suivantes.
    // La panne se joue dans la page : WebKit n’intercepte pas cette lecture.
    await guest.evaluate(() => {
      window.refused = 0;
      const real = window.fetch;
      window.fetch = (...input) => {
        if (window.refused || !String(input[0]?.url ?? input[0]).endsWith('/voting/history')) return real(...input);
        window.refused++;
        return Promise.resolve(new Response('{"error":"Indisponible"}', { status: 503, headers: { 'Content-Type': 'application/json' } }));
      };
    });
    await expect.poll(() => guest.evaluate(() => window.refused), { timeout: 15_000 }).toBe(1);
    await guest.waitForResponse(response => response.url().endsWith('/voting/history') && response.ok(), { timeout: 15_000 });
    // Rien du vote ouvert n’est arrivé, ni son nom.
    await expect(guest.locator('body')).not.toContainText('Second');
    await voting({ action: 'close', id });
    const results = guest.getByRole('dialog', { name: 'Résultats des votes' });
    await expect(results.getByRole('heading', { name: 'Second' })).toBeVisible({ timeout: 15_000 });
    await button(results, 'Fermer').click();
    await expect(marks).toHaveText(['1']);
  }, { role: 'read' });
});

test('the comment tool of a guest opens the comments of the sticky note chosen next', async ({ browser }) => {
  await session(browser, async ({ guest }) => {
    const stage = await canvasStage(guest);
    await expect(button(guest, 'Commentaire (C)')).toBeEnabled();
    await guest.keyboard.press('c');
    await expect(guest.getByText('Cliquez un post-it pour le commenter', { exact: false })).toBeVisible();
    await guest.keyboard.press('Escape');
    await expect(guest.getByText('Cliquez un post-it pour le commenter', { exact: false })).toHaveCount(0);
    // Un second appui sur C renonce aussi, même s’il dure comme celui d’un doigt.
    await guest.keyboard.press('c');
    await expect(button(guest, 'Commentaire (C)')).toHaveAttribute('aria-pressed', 'true');
    await guest.keyboard.press('c', { delay: 200 });
    await expect(button(guest, 'Commentaire (C)')).not.toHaveAttribute('aria-pressed', 'true');
    await button(guest, 'Commentaire (C)').click();
    await stage.click(-330, 330);
    await expect(guest.getByRole('dialog', { name: 'Commentaires de la note' })).toBeVisible();
  }, { noteComments: true });
});

test('without the comment permission of the link, the tool is not offered', async ({ browser }) => {
  await session(browser, async ({ guest }) => {
    await expect(button(guest, 'Commentaire (C)')).toHaveCount(0);
  });
});

test('the vote menu, its results and the presentation read in English for a guest', async ({ browser }) => {
  await session(browser, async ({ board, guest, voting, open }) => {
    await guest.context().addCookies([{ name: 'canevif_language', value: 'en', url: board.origin }]);
    await guest.reload();
    await expect(guest.locator('html')).toHaveAttribute('lang', 'en');
    const id = await open('Priorities');
    await button(guest, 'Later').click();
    await voting({ action: 'close', id });
    await button(guest.getByRole('dialog'), 'Close').click();
    await expect(guest.locator('.voting-bar')).toContainText('Voting ended');
    await button(guest, 'Voting session').click();
    await item(guest, 'Show results page').click();
    const results = guest.getByRole('dialog');
    await expect(results.getByRole('row').nth(1)).toContainText('Vélo');
    expect(await results.innerText()).not.toMatch(/votant|Résultats|Afficher|terminé/iu);
    await guest.keyboard.press('Escape');
    await button(guest, 'Present').click();
    await expect(button(guest, 'Next step')).toBeEnabled();
    await expect(button(guest, 'End the presentation')).toBeVisible();
  });
});

test('a member never reads a hidden step in the results page nor its export', async ({ browser }) => {
  await session(browser, async ({ colleague, areas, voting }) => {
    const id = randomUUID();
    await voting({ action: 'start', id, name: 'Zones', votes: 2, closers: 'owner', kinds: [areas[2].type], objectIds: null });
    await voting({ action: 'vote', id, expectedVersion: 0, votes: [areas[1].id, areas[2].id] });
    await button(colleague, 'Participer').or(button(colleague, 'Commencer à voter')).last().click();
    await button(colleague, 'Voter depuis une liste').click();
    const list = colleague.getByRole('dialog', { name: 'Mes votes' });
    await expect(list).toContainText('Décision');
    await expect(list).not.toContainText('Budget secret');
    await voting({ action: 'close', id });
    const results = colleague.getByRole('dialog', { name: 'Résultats des votes' });
    await expect(results).toContainText('Décision');
    await expect(results).toContainText('Contenu masqué');
    await expect(results).not.toContainText('Budget secret');
    const [download] = await Promise.all([colleague.waitForEvent('download'), button(results, 'Exporter en CSV').click()]);
    const csv = await readFile(await download.path(), 'utf8');
    expect(csv).toContain('Contenu masqué');
    expect(csv).not.toContain('Budget secret');
  }, { member: 'viewer' });
});
