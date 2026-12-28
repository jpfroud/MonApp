// Deux personnes devant le même post-it dessiné : ce que partagent les parcours du croquis.
import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { acknowledgePrivateMode, contextCommand, grantByApi, openAtStartView, openFacilitation, registerByApi, slowReceipts } from './support.mjs';

export const button = (scope, name) => scope.getByRole('button', { name, exact: true });
export const bar = page => page.getByRole('region', { name: 'Mode privé en cours', exact: true });
export const tools = page => page.getByRole('group', { name: 'Outils du croquis sur le post-it', exact: true });
const old = [[100, 100], [400, 100]];
export const note = { id: randomUUID(), type: 'sticky', text: '', x: 0, y: -100, w: 200, h: 200, color: '#f4d284', stickySketch: [old] };

export async function atelier(browser, baseURL, look = {}) {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR', serviceWorkers: 'block' })));
  await Promise.all(contexts.map(acknowledgePrivateMode));
  const [host, member] = await Promise.all(contexts.map(context => context.newPage()));
  const received = [];
  host.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(payload.toString())));
  host.on('response', response => { if (new URL(response.url()).pathname.startsWith('/api/')) response.text().then(text => received.push(text), () => undefined); });
  const live = await slowReceipts(member);
  await registerByApi(host, 'Camille Atelier');
  const guest = await registerByApi(member, 'Noa Croquis');
  const created = await host.request.post('/api/boards/import', { data: { name: 'Croquis gardé', objects: [{ ...note, ...look }] } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  await grantByApi(host, id, guest, 'editor');
  let view = { x: 0, y: 0, zoom: 1 };
  member.on('websocket', socket => socket.on('framesent', ({ payload }) => { const sent = JSON.parse(String(payload)); if (sent.type === 'view') view = sent.view; }));
  await openAtStartView(host, id);
  await openAtStartView(member, id, undefined, host);
  const [saved] = (await (await host.request.get(`/api/boards/${id}`)).json()).objects;
  const box = await member.getByTestId('board-canvas').boundingBox();
  /** Point du croquis, en millièmes du post-it, à l’écran. */
  const at = ([x, y]) => [box.x + box.width / 2 + (note.x + x / 1000 * note.w - view.x) * view.zoom, box.y + box.height / 2 + (note.y + y / 1000 * note.h - view.y) * view.zoom];
  const read = async (page, suffix = '') => (await page.request.get(`/api/boards/${id}${suffix}`)).json();
  return {
    id, guest, at, host, member, live, saved, received, read,
    objects: async () => (await read(host)).objects, mine: async () => (await read(member, '/private-workshop')).notes,
    async open(command = 'Modifier le croquis') {
      await member.mouse.click(...at([500, 500]), { button: 'right' });
      await (await contextCommand(member.getByRole('menu', { name: 'Actions de la sélection', exact: true }), command)).click();
      await expect(tools(member)).toBeVisible();
      await expect.poll(() => view.zoom).toBeGreaterThan(1);
      // La vue s’est posée : deux lectures de suite sont les mêmes.
      let last;
      await expect.poll(() => { const same = last === JSON.stringify(view); last = JSON.stringify(view); return same; }, { intervals: [150] }).toBe(true);
    },
    async draw(from, to, release = true) {
      await member.mouse.move(...at(from));
      await member.mouse.down();
      await member.mouse.move(...at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]), { steps: 3 });
      await member.mouse.move(...at(to), { steps: 3 });
      if (release) await member.mouse.up();
    },
    async round(authors) {
      await openFacilitation(host, 'Mode privé');
      if (authors) await host.getByRole('switch', { name: 'Afficher les auteurs à la fin' }).click();
      await button(host, 'Lancer le mode privé').click();
      await expect(bar(host)).toBeVisible();
    },
    async reveal() {
      await button(host, 'Terminer').click();
      await button(host.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
      await expect(bar(host)).toHaveCount(0);
    },
    close: () => Promise.all(contexts.map(context => context.close())),
  };
}

/** Extrémités d’un dessin, en millièmes du post-it. */
export const ends = ({ x, y, points, object }) => [(points ?? object.points)[0], (points ?? object.points).at(-1)]
  .map(point => [(x + point.x - note.x) / note.w * 1000, (y + point.y - note.y) / note.h * 1000]);
export const near = (actual, expected) => actual.flat().every((value, index) => Math.abs(value - expected.flat()[index]) < 25);
export const drawings = objects => objects.filter(({ type, object }) => (object?.type ?? type) === 'pen');
export const held = page => page.locator('.held-images');
