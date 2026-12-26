import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openAtStartView, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const wide = { width: 1440, height: 900 }, phone = { width: 390, height: 844 };
test.use({ viewport: wide, reducedMotion: 'reduce' });

/** Ce que l’écran montre, en coordonnées du tableau. */
const frame = ({ x, y, zoom, width, height }) => ({ x, y, w: width / zoom, h: height / zoom });

async function openPair({ page, browser, baseURL }, previousServer = false) {
  await registerByApi(page, 'Anne Pilote');
  const id = await createBoardByApi(page, 'Même cadre');
  const context = await browser.newContext({ baseURL, viewport: phone, hasTouch: true, reducedMotion: 'reduce', locale: 'fr-FR' });
  const mobile = await context.newPage();
  // Le serveur précédent ne relaie que le centre et le zoom.
  if (previousServer) await mobile.routeWebSocket(/\/live/u, socket => {
    const server = socket.connectToServer();
    server.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'follow-view') { delete message.view.width; delete message.view.height; }
      socket.send(JSON.stringify(message));
    });
  });
  await grantByApi(page, id, await registerByApi(mobile, 'Émile Mobile'), 'editor');
  return { id, mobile, own: await openAtStartView(page, id), seen: await openAtStartView(mobile, id, undefined, page), close: () => context.close() };
}

async function follow(view, name, compact) {
  if (compact) {
    await view.getByRole('button', { name: /^Plus de commandes/u }).click();
    await view.getByRole('menuitem', { name: 'Personnes', exact: true }).click();
  } else await button(view.getByRole('banner'), 'Personnes').click();
  const panel = view.getByRole('complementary', { name: 'Personnes', exact: true });
  await panel.getByRole('button', { name: new RegExp(name, 'u') }).click();
  await button(panel, 'Suivre sa vue').click();
  // Sur un téléphone, le volet s’efface pour laisser voir la vue suivie.
  if (compact) await expect(panel).toHaveCount(0);
}

/** Tout le cadre du guide tient dans l’écran, au plus grand zoom possible. */
async function expectWholeFrame(guide, follower) {
  await expect.poll(() => {
    const [shown, seen] = [frame(guide.at(-1)), frame(follower.at(-1))];
    const centered = Math.abs(shown.x - seen.x) < 1 && Math.abs(shown.y - seen.y) < 1;
    const [across, down] = [seen.w / shown.w, seen.h / shown.h];
    return centered && Math.abs(Math.min(across, down) - 1) < .01 ? 'même cadre' : JSON.stringify({ shown, seen });
  }).toBe('même cadre');
}

test('un téléphone montre tout l’écran de l’ordinateur suivi, même tourné', async ({ page, browser, baseURL }) => {
  const pair = await openPair({ page, browser, baseURL });
  try {
    await follow(pair.mobile, 'Anne Pilote', true);
    await expectWholeFrame(pair.own, pair.seen);
    await button(page, 'Augmenter le zoom').click();
    await expectWholeFrame(pair.own, pair.seen);
    await pair.mobile.setViewportSize({ width: 844, height: 390 });
    await expectWholeFrame(pair.own, pair.seen);
    await page.setViewportSize({ width: 1024, height: 900 });
    await expect.poll(() => pair.own.at(-1).width).toBe(1024);
    await expectWholeFrame(pair.own, pair.seen);
  } finally { await pair.close(); }
});

test('un ordinateur montre tout l’écran du téléphone suivi', async ({ page, browser, baseURL }) => {
  const pair = await openPair({ page, browser, baseURL });
  try {
    await follow(page, 'Émile Mobile');
    await expectWholeFrame(pair.seen, pair.own);
  } finally { await pair.close(); }
});

test('avec le serveur précédent, le centre et le zoom sont suivis comme avant', async ({ page, browser, baseURL }) => {
  const pair = await openPair({ page, browser, baseURL }, true);
  try {
    await follow(pair.mobile, 'Anne Pilote', true);
    await button(page, 'Augmenter le zoom').click();
    await expect.poll(() => pair.own.at(-1).zoom).toBeGreaterThan(1);
    await expect.poll(() => pair.seen.at(-1).zoom).toBeCloseTo(pair.own.at(-1).zoom, 3);
  } finally { await pair.close(); }
});
