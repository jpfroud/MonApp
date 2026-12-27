import AxeBuilder from './axe.mjs';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openFacilitation, registerByApi, setTimerDuration } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const picker = page => page.getByRole('dialog', { name: 'Réagir', exact: true });
const flying = (page, kind) => page.locator(`[data-flying="${kind}"]`);
const introduction = page => page.getByRole('dialog', { name: 'Mode privé', exact: true });

test.use({ trace: 'off', screenshot: 'off', actionTimeout: 10_000 });

/** L’hôte et une personne qui modifie, sur le même tableau en direct ; chacune avec ses propres réglages. */
async function together({ page, browser, baseURL }, run, { host = {}, guest = {} } = {}) {
  const context = await browser.newContext({ baseURL, locale: 'fr-FR', ...guest });
  try {
    const other = await context.newPage();
    await page.emulateMedia({ reducedMotion: host.reducedMotion ?? 'no-preference' });
    // Texte dessiné sur les canevas : les noms des curseurs ne sont pas dans la page.
    for (const view of [page, other]) await view.addInitScript(() => {
      window.drawn = new Set();
      for (const type of [CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D].filter(Boolean)) {
        const { fillText } = type.prototype;
        type.prototype.fillText = function (text, ...rest) { window.drawn.add(text); return fillText.call(this, text, ...rest); };
      }
    });
    await registerByApi(page, 'Anne Pilote');
    const id = await createBoardByApi(page, 'Séance en direct');
    await grantByApi(page, id, await registerByApi(other, 'Émile Relecteur'), 'editor');
    for (const view of [page, other]) {
      await view.goto(`/?board=${id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }
    await run({ host: page, guest: other, id });
  } finally { await context.close(); }
}

test('reactions open on hover, multiply with fast clicks and rise for everyone, with the name once', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ host, guest }) => {
    await button(host, 'Réagir').hover();
    await expect(picker(host)).toBeVisible();
    await expect(picker(host).getByRole('button')).toHaveText(['😂Rire', '😮Surprise', '👍Approuver', '👏Applaudir', '❤️J’adore', '🎉Célébrer', '😢Tristesse', '👎Désapprouver', '🤔Réfléchir']);
    await host.mouse.move(640, 300);
    await expect(picker(host), 'ouverte au survol, la liste part avec la souris').toHaveCount(0);
    await button(host, 'Réagir').hover();
    await expect(picker(host)).toBeVisible();
    await host.keyboard.press('Escape');
    await expect(picker(host), 'Échap ferme aussi la liste ouverte au survol').toHaveCount(0);
    await host.mouse.move(640, 300);
    await button(host, 'Réagir').hover();
    await expect(picker(host)).toBeVisible();
    await button(host, 'Réagir').click();
    await host.mouse.move(640, 300);
    await expect(picker(host).getByRole('button', { name: 'Rire', exact: true }), 'un clic garde la liste et lui donne le clavier').toBeFocused();
    const applaud = picker(host).getByRole('button', { name: 'Applaudir', exact: true });
    await guest.evaluate(() => {
      window.risen = { emojis: 0, names: 0 };
      new MutationObserver(records => {
        for (const node of records.flatMap(({ addedNodes }) => [...addedNodes])) {
          const added = node.nodeType !== 1 ? [] : node.matches('[data-flying="applaud"]') ? [node] : [...node.querySelectorAll('[data-flying="applaud"]')];
          window.risen.emojis += added.length;
          window.risen.names += added.filter(emoji => emoji.textContent.includes('Anne Pilote')).length;
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await applaud.click({ clickCount: 6, delay: 20 });
    await expect(picker(host), 'la liste reste ouverte').toBeVisible();
    await expect.poll(() => guest.evaluate(() => window.risen.emojis)).toBe(6);
    expect(await guest.evaluate(() => window.risen.names)).toBe(1);
    await expect(flying(guest, 'applaud'), 'les émojis disparaissent d’eux-mêmes').toHaveCount(0, { timeout: 15_000 });
    await host.keyboard.press('Escape');
    await expect(picker(host)).toHaveCount(0);
  });
});

test('less motion replaces rising emojis with one counted badge', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ host, guest }) => {
    await button(host, 'Réagir').click();
    await picker(host).getByRole('button', { name: 'Rire', exact: true }).click({ clickCount: 3, delay: 20 });
    const badge = guest.locator('[data-reaction-kind="laugh"]');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText('😂Anne Pilote×3');
    await expect(guest.locator('.board-reaction-flight')).toBeHidden();
  }, { guest: { reducedMotion: 'reduce' } });
});

test('the facilitator launches confetti from their avatar, and nobody else is offered it', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ host, guest }) => {
    const launch = view => view.getByRole('menuitem', { name: 'Lancer des confettis', exact: true });
    await button(guest, 'Émile Relecteur (vous)').click();
    await expect(guest.getByRole('menu', { name: 'Vos options de présence', exact: true })).toBeVisible();
    await expect(launch(guest)).toHaveCount(0);
    await guest.keyboard.press('Escape');
    await button(host, 'Anne Pilote (vous)').click();
    await launch(host).click();
    for (const view of [host, guest]) await expect(view.getByTestId('celebration')).toBeAttached();
  });
});

test('the laser follows the bare mouse until Escape, and a star marks the facilitator cursor', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ host, guest }) => {
    const [sent, received] = [[], []];
    guest.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(JSON.parse(String(payload)))));
    await guest.reload();
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    host.on('websocket', socket => socket.on('framesent', ({ payload }) => sent.push(JSON.parse(String(payload)).type)));
    await host.reload();
    await expect(host.locator('#connection-status')).toContainText('En direct');
    const box = await host.getByTestId('board-canvas').boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 3];
    await host.mouse.move(x, y);
    await host.mouse.move(x + 40, y, { steps: 5 });
    await expect.poll(() => guest.evaluate(() => [...window.drawn])).toContain('★ Anne Pilote');
    await guest.mouse.move(x, y + 90);
    await guest.mouse.move(x + 40, y + 90, { steps: 5 });
    await expect.poll(() => host.evaluate(() => [...window.drawn])).toContain('Émile Relecteur');
    expect(await host.evaluate(() => [...window.drawn])).not.toContain('★ Émile Relecteur');
    expect(sent).not.toContain('laser');
    await openFacilitation(host, 'Pointeur laser');
    await expect(host.getByText('Bougez la souris pour tracer · Échap pour arrêter')).toBeVisible();
    await host.mouse.move(x, y);
    await host.mouse.move(x + 160, y + 30, { steps: 12 });
    await expect.poll(() => sent.includes('laser')).toBe(true);
    await expect.poll(() => received.some(message => message.type === 'laser' && JSON.stringify(message).includes('points'))).toBe(true);
    await host.keyboard.press('Escape');
    await expect(host.getByText('Bougez la souris pour tracer · Échap pour arrêter')).toHaveCount(0);
    const before = sent.filter(type => type === 'laser').length;
    const presences = () => sent.filter(type => type === 'presence').length;
    const moved = presences();
    await host.mouse.move(x, y, { steps: 12 });
    await expect.poll(presences).toBeGreaterThan(moved);
    expect(sent.filter(type => type === 'laser').length).toBe(before);
  });
});

test('time is added while running or paused, and the sound changes without stopping the countdown', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ host, id }) => {
    await openFacilitation(host, 'Minuteur');
    const card = host.getByRole('dialog', { name: 'Minuteur', exact: true });
    await setTimerDuration(card, 120);
    await button(card, 'Démarrer le minuteur').click();
    await button(host, 'Régler le minuteur').click();
    const duration = async () => (await (await host.request.get(`/api/boards/${id}/workshop?timerPause=1`)).json()).timer.durationSeconds;
    await button(card, 'Ajouter 1 minute').click();
    await expect.poll(duration).toBe(180);
    await button(card, 'Mettre en pause').click();
    await expect(card.getByText('En pause', { exact: true })).toBeVisible();
    await button(card, 'Ajouter 5 minutes').click();
    await expect.poll(duration).toBe(480);
    await expect(card.getByText('En pause', { exact: true })).toBeVisible();
    const sound = card.getByRole('combobox', { name: 'Son de fin', exact: true });
    await sound.selectOption({ index: 2 });
    await expect(sound).toHaveAttribute('aria-busy', 'false');
    await expect(card.getByText('En pause', { exact: true })).toBeVisible();
    await card.getByRole('textbox', { name: 'Minutes à ajouter', exact: true }).fill('12');
    await card.getByRole('textbox', { name: 'Minutes à ajouter', exact: true }).press('Enter');
    await expect.poll(duration).toBe(1200);
    await card.getByRole('textbox', { name: 'Minutes à ajouter', exact: true }).fill('0');
    await expect(button(card, 'Ajouter')).toBeDisabled();
  });
});

test('private mode explains itself to who writes, once, and never over a text being typed', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ host, guest }) => {
    await guest.getByTestId('board-canvas').press('n');
    const box = await guest.getByTestId('board-canvas').boundingBox();
    await guest.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(guest.getByTestId('canvas-text-editor')).toBeFocused();
    await openFacilitation(host, 'Mode privé');
    // Pouvoir terminer la manche n’en fait pas une personne qui anime : elle reçoit l’explication aussi.
    await host.getByRole('switch', { name: 'Les autres éditeurs peuvent terminer', exact: true }).check();
    await button(host, 'Lancer le mode privé').click();
    const bar = view => view.getByRole('region', { name: 'Mode privé en cours', exact: true });
    await expect(bar(guest)).toBeVisible();
    await expect(bar(host)).toBeVisible();
    // Plus long que l’attente de la fenêtre : elle ne coupe pas la saisie, ni une note privée déjà posée.
    await guest.keyboard.type('Je continue', { delay: 100 });
    await expect(introduction(guest)).toHaveCount(0);
    await guest.keyboard.press('Escape');
    await expect(guest.getByRole('group', { name: 'Mon post-it privé : Je continue', exact: true })).toBeVisible();
    await guest.keyboard.press('Delete');
    await expect(introduction(guest)).toBeVisible();
    await expect(introduction(host)).toHaveCount(0);
    // La fenêtre arrive en fondu : mesuré avant la fin, son contraste serait celui d’un texte à demi transparent.
    await guest.locator('.voting-invitation').evaluate(node => Promise.all(node.getAnimations().map(({ finished }) => finished)));
    const { violations } = await new AxeBuilder({ page: guest }).include('.voting-invitation').analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
    await button(guest, 'J’ai compris').click();
    await expect(introduction(guest)).toHaveCount(0);
  });
});

test('the tools window fits its width and says nothing about limits on a board never limited', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ host }) => {
    await openFacilitation(host, 'Outils des participants');
    const card = host.getByRole('dialog', { name: 'Outils des participants', exact: true });
    await expect(card.getByRole('switch').first()).toBeVisible();
    await expect(card).not.toContainText('Limites levées');
    for (const width of [1440, 390]) {
      await host.setViewportSize({ width, height: 844 });
      await expect.poll(() => card.evaluate(window => {
        const edge = window.getBoundingClientRect();
        return [...window.querySelectorAll('*')].filter(node => node.getBoundingClientRect().right > edge.right + 1).length + (edge.right > innerWidth ? 1 : 0);
      })).toBe(0);
    }
  });
});
