// Un serveur calé quelques secondes lit ensuite d’un coup ce que la page a envoyé : ce retard n’est pas un abus, et la liaison reste ouverte.
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });
test.setTimeout(120_000); // Gel, coupure et retour, sous WebKit et sur une machine lente.
test.skip(process.platform !== 'linux', 'Le gel du serveur passe par /proc.');

/** Le serveur de ce parcours, reconnu à son port. */
function serverProcess(port) {
  return Number(readdirSync('/proc').filter(name => /^\d+$/u.test(name)).find(id => {
    try {
      return readFileSync(`/proc/${id}/cmdline`, 'utf8').split('\0').includes('server/index.mjs')
        && readFileSync(`/proc/${id}/environ`, 'utf8').split('\0').includes(`PORT=${port}`);
    } catch { return false; }
  }));
}
const operationsOf = message => (message.op ? [message.op] : message.operations?.map(item => item.op ?? item) ?? []);

const phrase = 'Pendant le blocage du serveur, cette phrase continue de s’écrire. ';

/** Une page qui écrit, une page témoin, et de quoi geler le serveur. `sent` et `committed` : ce qui part, ce que le témoin reçoit enregistré. */
async function stage({ page: observer, browser, baseURL }, run) {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  const pid = serverProcess(new URL(baseURL).port);
  expect(pid).toBeGreaterThan(0);
  try {
    const writer = await context.newPage();
    const [, address] = await Promise.all([registerByApi(observer, 'Alix Témoin'), registerByApi(writer, 'Camille Écrit')]);
    const moved = { id: randomUUID(), type: 'sticky', x: -400, y: -200, w: 120, h: 120, text: 'À déplacer' };
    const written = { id: randomUUID(), type: 'sticky', x: 100, y: -200, w: 160, h: 160, text: '' };
    const seeded = await observer.request.post('/api/boards/import', { data: { name: 'Serveur calé', objects: [moved, written] } });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json(), path = `/api/boards/${board.id}`;
    await grantByApi(observer, board.id, address, 'editor');
    await writer.addInitScript(() => {
      window.closures = [];
      window.live = [];
      const Native = window.WebSocket;
      window.WebSocket = class extends Native {
        constructor(...given) { super(...given); window.live.push(this); this.addEventListener('close', event => window.closures.push(`${event.code} ${event.reason}`)); }
      };
    });
    const sent = new Set(), committed = [];
    writer.on('websocket', socket => socket.on('framesent', ({ payload }) => { for (const { id } of operationsOf(JSON.parse(String(payload)))) if (id) sent.add(id); }));
    observer.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'ops' || message.type === 'op') for (const { id } of operationsOf(message)) committed.push(id);
    }));
    await openAtStartView(observer, board.id);
    await openAtStartView(writer, board.id, undefined, observer);
    const read = async () => (await observer.request.get(path)).json();
    const find = async ({ id }) => (await read()).objects.find(object => object.id === id);
    // À la vue de départ, l’origine du tableau est là dans une fenêtre de 1280 sur 720. Une erreur ne passe pas : le geste viserait à côté.
    const canvas = await writer.getByTestId('board-canvas').boundingBox();
    const place = object => ({ x: canvas.x + 592 + object.x + object.w / 2, y: canvas.y + 360 + object.y + object.h / 2 });
    const before = await read();
    const { least } = await run({
      writer, moved, written, place, find,
      async frozen(during) { process.kill(pid, 'SIGSTOP'); try { await during(); } finally { process.kill(pid, 'SIGCONT'); } },
      /** Le serveur a tout lu, sans prendre ce retard pour un abus. */
      async caughtUp() {
        await expect.poll(() => [...sent].filter(id => !committed.includes(id)).length, { timeout: 30_000 }).toBe(0);
        expect(await writer.evaluate(() => window.closures), 'liaisons fermées').toEqual([]);
        await expect(writer.locator('#connection-status')).toContainText('En direct');
      },
      /** Une vraie coupure, puis le retour. */
      async cut() {
        await writer.evaluate(() => window.live.at(-1).close());
        await expect.poll(() => writer.evaluate(() => window.closures.length)).toBeGreaterThan(0);
        await expect(writer.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
      },
    });
    // Tout ce qui est parti est enregistré, une fois et une seule.
    await expect.poll(() => [...sent].filter(id => !committed.includes(id)).length, { timeout: 30_000 }).toBe(0);
    await writer.waitForTimeout(1000);
    expect(sent.size).toBeGreaterThanOrEqual(least);
    expect(new Set(committed).size, 'une écriture diffusée deux fois').toBe(committed.length);
    const after = await read();
    expect(after.revision - before.revision, 'une révision par écriture').toBe(sent.size);
    expect(after.objects.map(({ id }) => id).sort()).toEqual([moved.id, written.id].sort());
  } finally { await context.close(); }
}
async function drag(writer, from, steps = 240) {
  await writer.mouse.move(from.x, from.y);
  await writer.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    await writer.mouse.move(from.x + step, from.y + 100 * step / steps);
    await writer.waitForTimeout(12);
  }
  await writer.mouse.up();
}

test('serveur calé : le texte et le déplacement faits entre-temps sont enregistrés une fois, sans coupure', async ({ page, browser, baseURL }) => {
  await stage({ page, browser, baseURL }, async ({ writer, moved, written, place, find, frozen, caughtUp }) => {
    await writer.mouse.dblclick(place(written).x, place(written).y);
    await writer.keyboard.type('Avant. ');
    await writer.waitForTimeout(500);
    await frozen(async () => {
      await writer.keyboard.type(phrase, { delay: 30 });
      await writer.keyboard.press('Escape');
      await drag(writer, place(moved));
    });
    await caughtUp();
    await expect.poll(async () => (await find(written)).text, { timeout: 15_000 }).toBe(`Avant. ${phrase}`);
    await expect.poll(async () => { const { x, y } = await find(moved); return { x, y }; }, { timeout: 15_000 }).toEqual({ x: moved.x + 240, y: moved.y + 100 });
    return { least: 2 };
  });
});

test('la frappe continue pendant la coupure et le retour : pas une lettre ne manque', async ({ page, browser, baseURL }) => {
  await stage({ page, browser, baseURL }, async ({ writer, moved, written, place, find, frozen, cut }) => {
    await frozen(() => drag(writer, place(moved), 330));
    await writer.mouse.dblclick(place(written).x, place(written).y);
    await writer.keyboard.type(phrase.repeat(3), { delay: 25 });
    await cut();
    await writer.keyboard.type('Fin.');
    await writer.keyboard.press('Escape');
    await expect.poll(async () => (await find(written)).text, { timeout: 15_000 }).toBe(`${phrase.repeat(3)}Fin.`);
    return { least: 2 };
  });
});

test('une longue file d’écritures en attente s’enregistre sans fermer la liaison', async ({ page, browser, baseURL }) => {
  await stage({ page, browser, baseURL }, async ({ writer, moved, place, find, frozen, caughtUp }) => {
    await writer.mouse.click(place(moved).x, place(moved).y);
    await frozen(async () => {
      // La pause court pendant le geste : après lui, une machine lente dépasse 20 s, et la page coupe alors d’elle-même une liaison sans réponse.
      for (let turn = 0; turn < 200; turn += 1) {
        const pace = writer.waitForTimeout(25);
        await writer.keyboard.press('ArrowRight');
        await writer.mouse.move(700 + turn, 500);
        await pace;
      }
    });
    await caughtUp();
    await expect.poll(async () => (await find(moved)).x, { timeout: 30_000 }).toBe(moved.x + 200);
    return { least: 200 };
  });
});
