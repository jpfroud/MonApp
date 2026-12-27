// Croquis de post-it qui se referme sans son auteur : manche privée, enregistrement refusé ou coupure. Aucun trait ne se perd, aucun ne se montre.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { acknowledgePrivateMode, contextCommand, grantByApi, openAtStartView, openFacilitation, privateModeRead, registerByApi, slowReceipts } from './support.mjs';

test.use({ actionTimeout: 10_000 });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const bar = page => page.getByRole('region', { name: 'Mode privé en cours', exact: true });
const tools = page => page.getByRole('group', { name: 'Outils du croquis sur le post-it', exact: true });
const old = [[100, 100], [400, 100]];
const note = { id: randomUUID(), type: 'sticky', text: '', x: 0, y: -100, w: 200, h: 200, color: '#f4d284', stickySketch: [old] };

async function atelier(browser, baseURL) {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR', serviceWorkers: 'block' })));
  await Promise.all(contexts.map(acknowledgePrivateMode));
  const [host, member] = await Promise.all(contexts.map(context => context.newPage()));
  const received = [];
  host.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(payload.toString())));
  host.on('response', response => { if (new URL(response.url()).pathname.startsWith('/api/')) response.text().then(text => received.push(text), () => undefined); });
  const live = await slowReceipts(member);
  await registerByApi(host, 'Camille Atelier');
  const guest = await registerByApi(member, 'Noa Croquis');
  const created = await host.request.post('/api/boards/import', { data: { name: 'Croquis gardé', objects: [note] } });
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
    host, member, live, saved, received, read,
    objects: async () => (await read(host)).objects, mine: async () => (await read(member, '/private-workshop')).notes,
    async open() {
      await member.mouse.click(...at([500, 500]), { button: 'right' });
      await (await contextCommand(member.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Modifier le croquis')).click();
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
      await button(host, 'Tout révéler').click();
      await button(host.getByRole('dialog', { name: 'Tout révéler ?' }), 'Révéler').click();
      await expect(bar(host)).toHaveCount(0);
    },
    close: () => Promise.all(contexts.map(context => context.close())),
  };
}

/** Extrémités d’un dessin, en millièmes du post-it. */
const ends = ({ x, y, points, object }) => [(points ?? object.points)[0], (points ?? object.points).at(-1)]
  .map(point => [(x + point.x - note.x) / note.w * 1000, (y + point.y - note.y) / note.h * 1000]);
const near = (actual, expected) => actual.flat().every((value, index) => Math.abs(value - expected.flat()[index]) < 25);
const drawings = objects => objects.filter(({ type, object }) => (object?.type ?? type) === 'pen');
const held = page => page.locator('.held-images');

test('une manche commence pendant un croquis : ses traits deviennent des dessins privés, à leur place, puis se révèlent', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { host, member, saved, received, objects, mine, open, draw, round, reveal, close } = await atelier(browser, baseURL);
  try {
    await open();
    await draw([200, 300], [700, 300]);
    // Le second trait est encore sous le doigt.
    await draw([200, 800], [700, 800], false);
    await round(true);
    await expect(tools(member)).toHaveCount(0);
    await member.mouse.up();
    await expect(member.getByText('les traits de votre croquis sont devenus des dessins privés', { exact: false })).toBeVisible();
    await expect.poll(async () => drawings(await mine()).length).toBe(2);
    const kept = (await mine()).map(ends).sort((a, b) => a[0][1] - b[0][1]);
    expect(near(kept[0], [[200, 300], [700, 300]]), JSON.stringify(kept)).toBe(true);
    expect(near(kept[1], [[200, 800], [700, 800]]), JSON.stringify(kept)).toBe(true);
    // Rien ne s’en montre aux autres, et le croquis commun n’a pas bougé.
    expect(await objects()).toEqual([saved]);
    expect(received.filter(text => /"type":"pen"/u.test(text))).toEqual([]);
    // Gardés par le serveur : la page peut se recharger.
    await member.reload();
    await expect(member.getByRole('group', { name: /^Mon dessin privé/u })).toHaveCount(2);
    await reveal();
    await expect.poll(async () => drawings(await objects()).length).toBe(2);
    expect((await objects()).find(({ id }) => id === note.id)).toEqual(saved);
    await expect(host.locator('#connection-status')).toContainText('En direct');
  } finally { await close(); }
});

test('sans auteurs, les traits quittent ensemble le post-it, qui dirait leur auteur', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { member, mine, open, draw, round, close } = await atelier(browser, baseURL);
  try {
    await open();
    await draw([200, 300], [700, 300]);
    await draw([200, 800], [700, 800]);
    await round();
    await expect(member.getByText('posés ailleurs', { exact: false })).toBeVisible();
    await expect.poll(async () => drawings(await mine()).length).toBe(2);
    const [one, two] = (await mine()).sort((a, b) => a.y - b.y);
    // Hors du post-it, et toujours l’un sous l’autre.
    expect(one.x + one.object.w < note.x || one.x > note.x + note.w || two.y + two.object.h < note.y || one.y > note.y + note.h, JSON.stringify([one, two])).toBe(true);
    expect(Math.abs(two.x - one.x)).toBeLessThan(6);
    expect(Math.abs(two.y - one.y - 100)).toBeLessThan(6);
  } finally { await close(); }
});

test('un croquis enregistré alors que la manche a déjà commencé, refusé, devient privé', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { member, live, saved, objects, mine, open, draw, round, close } = await atelier(browser, baseURL);
  try {
    await open();
    await draw([200, 300], [700, 300]);
    live.hold();
    await round(true);
    await button(tools(member), 'Terminer le croquis').click();
    await expect(button(tools(member), 'Terminer le croquis')).toBeDisabled();
    live.resume();
    await expect(tools(member)).toHaveCount(0);
    await expect.poll(async () => drawings(await mine()).length).toBe(1);
    expect(await objects()).toEqual([saved]);
    await expect(held(member)).toHaveCount(0);
  } finally { await close(); }
});

test('la liaison tombe pendant un croquis : ses traits attendent dans la page, puis se posent à la demande', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { member, live, saved, objects, open, draw, close } = await atelier(browser, baseURL);
  try {
    await open();
    await draw([200, 300], [700, 300]);
    await live.down();
    await expect(tools(member)).toHaveCount(0);
    await expect(held(member)).toContainText('Votre dessin n’a pas été confirmé.');
    live.up();
    await expect(member.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
    expect(await objects()).toEqual([saved]);
    await button(member, 'Poser mon dessin').click();
    await expect.poll(async () => drawings(await objects()).length).toBe(1);
    await expect(held(member)).toHaveCount(0);
  } finally { await close(); }
});

test('annuler un croquis, ou l’enregistrer, ne laisse rien derrière lui', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { member, objects, open, draw, round, mine, close } = await atelier(browser, baseURL);
  try {
    await open();
    // Rien n’est dessiné : rien ne retient la page. Un trait la retient.
    const retained = () => member.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
    expect(await retained()).toBe(false);
    await draw([200, 300], [700, 300]);
    expect(await retained()).toBe(true);
    await button(tools(member), 'Annuler le croquis').click();
    await expect(tools(member)).toHaveCount(0);
    await expect(held(member)).toHaveCount(0);
    expect(await retained()).toBe(false);
    await member.waitForTimeout(500);
    await open();
    await draw([200, 800], [700, 800]);
    await button(tools(member), 'Terminer le croquis').click();
    await expect(tools(member)).toHaveCount(0);
    await expect.poll(async () => (await objects())[0].stickySketch.length).toBe(2);
    await expect(held(member)).toHaveCount(0);
    await round(true);
    await privateModeRead(member);
    expect(await mine()).toEqual([]);
  } finally { await close(); }
});

test('un dessin privé jamais enregistré quand la manche finit reste à son auteur, qui peut le poser', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { member, objects, open, draw, round, reveal, close } = await atelier(browser, baseURL);
  try {
    await open();
    await draw([200, 300], [700, 300]);
    await member.route('**/private-workshop', route => route.request().method() === 'POST' ? route.abort('failed') : route.continue());
    await round(true);
    await expect(member.getByRole('group', { name: /^Mon dessin privé/u })).toHaveCount(1);
    await expect(bar(member).getByText(/Connexion interrompue/u)).toBeVisible();
    await reveal();
    await expect(held(member)).toContainText('Votre dessin n’a pas été confirmé. Regardez le tableau avant de le reposer.');
    expect(drawings(await objects())).toEqual([]);
    await button(member, 'Poser mon dessin').click();
    await expect.poll(async () => drawings(await objects()).length).toBe(1);
  } finally { await close(); }
});
