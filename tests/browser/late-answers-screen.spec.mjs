// Chaque geste change l’écran une fois : ni son auteur ni les autres ne voient revenir l’état d’avant pendant que le serveur répond lentement.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
test.setTimeout(120_000);
const delay = 700;

/** Relève, à chaque image, si un post-it rose couvre chaque point suivi. */
const watch = (view, points) => view.evaluate(points => {
  const canvas = document.querySelector('[data-testid="board-canvas"]'), context = canvas.getContext('2d', { willReadFrequently: true });
  const states = [];
  window.seen = { states, stop: false };
  const read = () => {
    if (window.seen.stop || window.seen.states !== states) return;
    const ratio = canvas.width / canvas.clientWidth;
    const state = points.map(([x, y]) => {
      const [red, green, blue] = context.getImageData(canvas.width / 2 + x * ratio, canvas.height / 2 + y * ratio, 1, 1).data;
      return red > 230 && green < 140 && blue < 190 ? 'x' : '.';
    }).join('');
    if (states.at(-1) !== state) states.push(state);
    requestAnimationFrame(read);
  };
  read();
}, points);
const seen = view => view.evaluate(() => { window.seen.stop = true; return window.seen.states; });

test('création, déplacement, suppression et annulation : une seule transition à l’écran, chez l’auteur et chez les autres', async ({ page, browser, baseURL }) => {
  const item = { id: randomUUID(), type: 'sticky', x: -80, y: -80, w: 160, h: 160, color: '#ff5d8f', text: '' };
  let slow = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const server = route.connectToServer();
    const later = (send, raw) => slow ? setTimeout(() => { try { send(raw); } catch { /* page fermée */ } }, delay) : send(raw);
    route.onMessage(raw => later(message => server.send(message), raw));
    server.onMessage(raw => later(message => route.send(message), raw));
  });
  await page.route(url => url.pathname.startsWith('/api/boards/'), async route => {
    if (slow) await new Promise(resolve => { setTimeout(resolve, 2 * delay); });
    await route.continue().catch(() => {});
  });
  await registerByApi(page, 'Anne Geste');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Réponses retardées', objects: [item] } })).json();
  const context = await browser.newContext({ baseURL, viewport: { width: 1300, height: 840 } });
  try {
    const other = await context.newPage();
    await grantByApi(page, id, await registerByApi(other, 'Bruno Regard'), 'editor');
    await openAtStartView(page, id);
    await openAtStartView(other, id, undefined, page);
    const canvas = page.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
    const count = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.length;
    await page.mouse.click(...at(-60, 60));
    await canvas.focus();
    slow = true;
    const problems = [];
    /** Le bord gauche et le centre d’abord : ce sont les places d’avant et d’après. */
    const step = async (name, points, act, wait = 5 * delay) => {
      await Promise.all([watch(page, points), watch(other, points)]);
      await act();
      await page.waitForTimeout(wait);
      for (const [who, view] of [['auteur', page], ['autre', other]]) {
        const states = await seen(view);
        if (new Set(states).size !== states.length || states.length !== 2) problems.push(`${name}, ${who} : ${states.join(' → ')}`);
      }
    };
    // Relevé des changements d’un seul tenant ; un déplacement continu passe par ses places intermédiaires.
    await step('supprimer', [[-60, 60]], () => canvas.press('Delete'));
    await step('annuler la suppression', [[-60, 60]], () => canvas.press('ControlOrMeta+z'));
    await step('rétablir la suppression', [[-60, 60]], () => canvas.press('ControlOrMeta+Shift+z'));
    await step('annuler encore', [[-60, 60]], () => canvas.press('ControlOrMeta+z'));
    await page.mouse.click(...at(-60, 60));
    await step('déplacer', [[-60, 60], [240, 60]], async () => {
      await page.mouse.move(...at(-60, 60));
      await page.mouse.down();
      await page.mouse.move(...at(240, 60));
      await page.mouse.up();
    });
    await step('annuler le déplacement', [[-60, 60], [240, 60]], () => canvas.press('ControlOrMeta+z'));
    await step('rétablir le déplacement', [[-60, 60], [240, 60]], () => canvas.press('ControlOrMeta+Shift+z'));
    // Une création annulée avant la réponse du serveur ne revient pas.
    await page.mouse.click(...at(240, 60));
    await step('créer puis annuler aussitôt', [[240, 60]], async () => {
      await canvas.press('Delete');
    });
    await step('annuler puis rétablir sans attendre', [[240, 60]], async () => {
      await canvas.press('ControlOrMeta+z');
    });
    expect(problems).toEqual([]);
    expect(await count()).toBe(1);
  } finally { await context.close(); }
});
