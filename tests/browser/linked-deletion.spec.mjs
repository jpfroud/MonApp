// Supprimer un objet relié : ses liaisons restent où on les voit, et ni un refus, ni une autre personne, ni une coupure ne change le sort de l’objet.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { slowReceipts } from './support.mjs';
import { item, pair } from './undo-support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
const line = (from, to) => ({ id: randomUUID(), type: 'connector', x: 0, y: 0, w: 1, h: 1, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  fromId: from.id, toId: to.id, lineAnchors: 'outline', lineRoute: 'straight' });
const place = ({ x, y, w, h, points }) => ({ x, y, w, h, points });

/** Un post-it relié à un autre, prêt à être supprimé par Anne ; `network` coupe et rend sa liaison. */
async function linked(fixtures, area) {
  const a = item('sticky', -300, -80, 160, 160, { text: 'Départ', ...(area && { frameParentId: area.id }) }), b = item('sticky', 100, -80, 160, 160, { text: 'Arrivée' }), link = line(a, b);
  const sent = [];
  const network = await slowReceipts(fixtures.page, message => sent.push(message));
  const f = await pair(fixtures, [...(area ? [area] : []), a, b, link]);
  const one = async ({ id }) => (await f.read()).find(object => object.id === id);
  const remove = async () => { await fixtures.page.mouse.click(...f.at(-220)); await fixtures.page.keyboard.press('Delete'); };
  return { ...f, a, b, link, network, one, remove, first: await one(link), sentOn: id => sent.flatMap(message => message.operations ?? (message.op ? [message.op] : []))
    .filter(op => (op.objectId ?? op.object?.id) === id) };
}

test('l’objet supprimé revient, même si quelqu’un a changé, verrouillé ou supprimé ce qui le relie', async ({ page, browser, baseURL }) => {
  const f = await linked({ page, browser, baseURL });
  try {
    for (const change of [
      { kind: 'update', objectId: f.link.id, patch: { x: -40, y: 210, w: 200, h: 0, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }], toId: null } },
      { kind: 'update', objectId: f.link.id, patch: { locked: true } },
      { kind: 'delete', objectId: f.b.id },
    ]) {
      await f.remove();
      await expect.poll(() => f.one(f.a)).toBeUndefined();
      await f.write(change);
      const left = await f.one(f.link);
      await f.undo();
      await expect.poll(async () => (await f.one(f.a))?.text).toBe('Départ');
      await page.waitForTimeout(300);
      expect(place(await f.one(f.link)), 'le tracé de l’autre personne reste').toEqual(place(left));
      expect((await f.one(f.link)).fromId).toBe(f.a.id);
      if (change.patch?.locked) await f.write({ kind: 'update', objectId: f.link.id, patch: { locked: false } });
    }
  } finally { await f.close(); }
});

test('une suppression refusée ne détache aucune liaison', async ({ page, browser, baseURL }) => {
  const f = await linked({ page, browser, baseURL });
  try {
    await f.network.down();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await f.remove();
    await f.write({ kind: 'update', objectId: f.a.id, patch: { text: 'Écrit par Bruno' }, expectedText: 'Départ' });
    f.network.up();
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
    await expect.poll(() => f.sentOn(f.a.id).length, { timeout: 15_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    expect((await f.one(f.a))?.text).toBe('Écrit par Bruno');
    expect(await f.one(f.link)).toMatchObject({ fromId: f.a.id, toId: f.b.id });
  } finally { await f.close(); }
});

test('hors ligne, supprimer puis annuler n’envoie rien sur l’objet, qui garde ses réactions', async ({ page, browser, baseURL }) => {
  const f = await linked({ page, browser, baseURL });
  try {
    const { board } = { board: new URL(page.url()).searchParams.get('board') };
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id }, path = `/api/boards/${board}/sticky-reactions/${f.a.id}`;
    const reactions = async () => (await page.request.get(`${path}?revision=0`, { headers })).json();
    const { createdRevision } = await reactions();
    expect((await page.request.put(path, { headers, data: { kind: 'approve', createdRevision, present: true } })).status()).toBe(200);
    const before = await reactions();
    await f.network.down();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await f.remove();
    await f.undo();
    f.network.up();
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
    await page.waitForTimeout(500);
    expect(f.sentOn(f.a.id)).toEqual([]);
    expect(await reactions()).toEqual(before);
    expect(place(await f.one(f.link))).toEqual(place(f.first));
  } finally { await f.close(); }
});

test('rétablir puis annuler rend l’objet là où une autre personne l’a laissé dans sa zone', async ({ page, browser, baseURL }) => {
  const f = await linked({ page, browser, baseURL }, item('frame', -500, -200, 500, 450, { text: 'Zone', color: undefined, fill: '#eef3ff' }));
  try {
    await f.remove();
    await expect.poll(() => f.one(f.a)).toBeUndefined();
    await f.undo();
    await expect.poll(async () => (await f.one(f.a))?.x).toBe(f.a.x);
    await expect.poll(async () => place(await f.one(f.link))).toEqual(place(f.first));
    await f.write({ kind: 'update', objectId: f.a.id, patch: { x: -340, y: 60 } });
    await f.redo();
    await expect.poll(() => f.one(f.a)).toBeUndefined();
    await f.undo();
    await expect.poll(async () => { const a = await f.one(f.a); return a && [a.x, a.y]; }).toEqual([-340, 60]);
  } finally { await f.close(); }
});

test('une suppression n’empêche pas une autre personne d’annuler ce qu’elle a fait de la liaison', async ({ page, browser, baseURL }) => {
  const f = await linked({ page, browser, baseURL });
  try {
    // Anne copie la liaison avec ses deux objets, puis Bruno déplace et supprime l’un d’eux : la page de Bruno pose alors la copie où il la voyait.
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+d');
    await expect.poll(async () => (await f.read()).length).toBe(6);
    const copy = (await f.read()).find(({ id, type }) => type === 'connector' && id !== f.link.id);
    const { x, y, w, h, points } = copy;
    await f.write({ kind: 'delete', objectId: copy.fromId });
    await f.write({ kind: 'update', objectId: copy.id, patch: { x: x - 15, y: y + 20, w: w + 15, h, points: points.map((point, index) => index === 1 ? { ...point, x: point.x + 15 } : point) } });
    await f.undo();
    await expect.poll(async () => (await f.read()).map(({ id }) => id).sort()).toEqual([f.a, f.b, f.link].map(({ id }) => id).sort());
  } finally { await f.close(); }
});

test('hors ligne, la liaison changée par quelqu’un garde son tracé, sans message à son sujet', async ({ page, browser, baseURL }) => {
  const f = await linked({ page, browser, baseURL });
  try {
    await f.network.down();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await f.remove();
    const mine = { x: -40, y: 210, w: 200, h: 0, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }] };
    await f.write({ kind: 'update', objectId: f.link.id, patch: { ...mine, toId: null } });
    f.network.up();
    await expect.poll(() => f.one(f.a), { timeout: 20_000 }).toBeUndefined();
    await page.waitForTimeout(400);
    expect(place(await f.one(f.link))).toEqual(mine);
    await expect(page.getByText('Cet objet a changé depuis votre geste', { exact: false })).toHaveCount(0);
  } finally { await f.close(); }
});
