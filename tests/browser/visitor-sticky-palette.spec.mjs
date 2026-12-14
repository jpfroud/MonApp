import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { makeVisitorApp } from './visitor-app.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { createBoardByApi, registerByApi } from './support.mjs';

const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
const button = (where, name) => where.getByRole('button', { name, exact: true });
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });

async function visit(browser, role, mobile, run, prepare) {
  test.skip(!certificates, 'Requires short-lived HTTPS certificates for the loopback fixture.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const db = await temporaryDatabase();
  let app;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  const contexts = [];
  try {
    tls.listen(0, '127.0.0.1');
    await once(tls, 'listening');
    const baseURL = 'https://127.0.0.1:' + tls.address().port;
    app = makeVisitorApp(baseURL, db.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    async function openContext(touch = false) {
      const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true, serviceWorkers: 'block',
        viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 840 }, hasTouch: touch, reducedMotion: 'reduce' });
      contexts.push(context);
      return context.newPage();
    }
    const owner = await openContext();
    await registerByApi(owner, 'Noa Atelier palette');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const path = '/api/boards/' + await createBoardByApi(owner, 'Post-it en visite');
    const headers = { 'X-MonApp-Account': user.id, Origin: baseURL };
    const scene = async () => (await owner.request.get(path, { headers })).json();
    if (prepare) await prepare(owner, path, scene);
    const link = await owner.request.post(path + '/visitor-link', { data: { role, durationHours: 1 }, headers });
    expect(link.status()).toBe(201);
    const grant = await link.json();
    const guest = await openContext(mobile);
    const writes = [];
    guest.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/visitors/notes') writes.push(request.postDataJSON());
    });
    const editable = role === 'contribute';
    await guest.goto('/visiteur#visiteur=' + grant.token + (editable ? '&contribution=1' : ''));
    await button(guest, editable ? 'Ouvrir pour contribuer' : 'Ouvrir en lecture seule').click();
    const canvas = guest.getByTestId('board-canvas');
    await expect(canvas).toBeVisible();
    if (editable) await expect(button(guest, 'Post-it')).toBeEnabled();
    expect((await (await guest.request.get('/api/auth/me')).json()).user).toBeNull();
    const palette = guest.getByRole('group', { name: 'Créer un post-it', exact: true });
    const revoke = () => owner.request.delete(path + '/visitor-link/' + grant.link.id, { headers });
    await run({ guest, canvas, scene, writes, palette, revoke, field: guest.getByTestId('canvas-text-editor') });
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await db.close();
  }
}

async function dragColor(guest, palette, target) {
  const color = await button(palette, 'Post-it Rose').boundingBox();
  await guest.mouse.move(color.x + color.width / 2, color.y + color.height / 2);
  await guest.mouse.down();
  await guest.mouse.move(target.x, target.y, { steps: 6 });
  const preview = guest.locator('.sticky-palette-preview');
  await expect(preview).toBeVisible();
  await expect.poll(async () => {
    const rect = await preview.boundingBox();
    return rect && { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }).toEqual(target);
  return preview.boundingBox();
}

test('a guest drags one square colored note, types immediately and the member sees its content', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ guest, canvas, scene, palette, writes, field }) => {
    await canvas.press('n');
    await expect(button(palette, 'Post-it Menthe')).toBeFocused();
    await expect(palette.getByRole('button', { name: /^Post-it /u })).toHaveCount(8);
    await expect(button(palette, 'Rond')).toHaveCount(0);
    await button(palette, 'Carré').click();
    const box = await canvas.boundingBox();
    const target = { x: box.x + box.width / 2 - 140, y: box.y + Math.floor(box.height / 2) - 80 };
    const rect = await dragColor(guest, palette, target);
    expect(rect.width).toBe(160);
    expect(rect.height).toBe(160);
    expect(rect.x + rect.width / 2).toBeCloseTo(target.x, 0);
    expect(rect.y + rect.height / 2).toBeCloseTo(target.y, 0);
    expect(writes).toHaveLength(0);
    await guest.mouse.up();
    await expect(field).toBeFocused();
    await expect(palette).toHaveCount(0);
    await field.fill('Étape suivante');
    await field.press('Control+Enter');
    await expect.poll(async () => (await scene()).objects).toMatchObject([
      { type: 'sticky', text: 'Étape suivante', color: '#f5c8d3', w: 160, h: 160, x: -220, y: target.y - box.y - box.height / 2 - 80 },
    ]);
  });
});

test('a guest can dismiss the palette, tap a color on a phone and cannot complete a drag after revocation', async ({ browser }) => {
  await visit(browser, 'contribute', true, async ({ guest, canvas, scene, palette, writes, field, revoke }) => {
    await button(guest, 'Post-it').tap();
    await expect(palette).toBeVisible();
    if (process.env.CANEVIF_VISITOR_CAPTURE === '1') {
      await guest.locator('.visitor-board main').screenshot({ path: test.info().outputPath('palette-visiteur.png') });
    }
    const bounds = await palette.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    const tools = await guest.getByRole('toolbar', { name: 'Outils de contribution' }).boundingBox();
    expect(bounds.y).toBeGreaterThanOrEqual(tools.y + tools.height);
    await button(palette, 'Post-it Menthe').press('Escape');
    await expect(canvas).toBeFocused();
    expect(writes).toHaveLength(0);
    await button(guest, 'Post-it').tap();
    await button(palette, 'Post-it Sable').tap();
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects).toMatchObject([
      { type: 'sticky', color: '#f9e1a9', x: -94, y: -80, w: 188, h: 160 },
    ]);
    await button(guest, 'Post-it').tap();
    const area = await canvas.boundingBox();
    await dragColor(guest, palette, { x: area.x + area.width / 2, y: area.y + Math.floor(area.height * 0.65) });
    const before = await scene();
    const count = writes.length;
    expect((await revoke()).status()).toBe(200);
    await expect(palette).toHaveCount(0);
    await guest.mouse.up();
    expect(writes).toHaveLength(count);
    expect((await scene()).objects).toEqual(before.objects);
  });
});

test('a read-only guest never receives the palette or writes a note', async ({ browser }) => {
  await visit(browser, 'read', false, async ({ guest, canvas, scene, palette, writes }) => {
    await expect(button(guest, 'Post-it')).toHaveCount(0);
    await canvas.press('n');
    await expect(palette).toHaveCount(0);
    await canvas.dblclick({ position: { x: 350, y: 170 } });
    expect(writes).toHaveLength(0);
    expect((await scene()).objects).toEqual([]);
  });
});

test('a guest palette reuses a confirmed size for keyboard and canvas creation', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ guest, canvas, scene, palette, field }) => {
    await canvas.press('n');
    await button(palette, 'Post-it Lilas').press('Enter');
    await expect(field).toBeFocused();
    await field.fill('Réserver un créneau');
    await field.press('Control+Enter');
    await button(guest, 'Taille du post-it').click();
    const form = guest.getByRole('form', { name: 'Dimensions du post-it', exact: true });
    await form.getByRole('spinbutton', { name: 'Largeur', exact: true }).fill('232');
    await form.getByRole('spinbutton', { name: 'Hauteur', exact: true }).fill('126');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    // The board can already expose the new size while the guest is still waiting for its own receipt.
    const receipt = Promise.withResolvers();
    await guest.route('**/api/visitors/notes', async route => {
      const response = await route.fetch();
      await receipt.promise;
      await route.fulfill({ response });
    }, { times: 1 });
    try {
      await button(form, 'Appliquer la taille').click();
      await expect(form).toHaveCount(0);
      await expect.poll(async () => (await scene()).objects).toMatchObject([{ w: 232, h: 126, color: '#d8d2fc' }]);
      await expect(button(guest, 'Taille du post-it')).toBeEnabled();
      await canvas.press('n');
      await expect(palette).toBeVisible();
      await expect(button(guest, 'Annuler')).toBeDisabled();
    } finally { receipt.resolve(); }
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(palette, 'Post-it Menthe').press('ArrowRight');
    await expect(button(palette, 'Post-it Sable')).toBeFocused();
    await guest.keyboard.press('Enter');
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects).toMatchObject([
      { w: 232, h: 126 }, { w: 232, h: 126, x: -116, y: -63, color: '#f9e1a9' },
    ]);
    await button(guest, 'Post-it').click();
    await expect(palette).toBeVisible();
    await canvas.click({ position: { x: 82, y: 120 } });
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects.map(({ w, h }) => [w, h])).toEqual([[232, 126], [232, 126], [232, 126]]);
  });
});

test('visitor tools and note actions each stay on one row at common phone widths', async ({ browser }) => {
  await visit(browser, 'contribute', true, async ({ guest, field, palette }) => {
    const tools = guest.getByRole('toolbar', { name: 'Outils de contribution' });
    const shapes = tools.getByRole('combobox', { name: 'Formes' });
    const rows = group => group.evaluate(element => new Set(Array.from(element.querySelectorAll('button,select'))
      .map(item => item.getBoundingClientRect()).filter(box => box.width > 0)
      .map(box => Math.round(box.top + box.height / 2))).size);
    for (const width of [360, 390, 412]) {
      await guest.setViewportSize({ width, height: 844 });
      await expect(shapes).toBeVisible();
      await expect.poll(() => rows(tools)).toBe(1);
      await shapes.selectOption('rect');
      await expect(shapes).toHaveValue('rect');
      await expect.poll(() => rows(tools)).toBe(1);
      await button(tools, 'Sélection').tap();
    }
    await button(tools, 'Post-it').tap();
    await button(palette, 'Post-it Menthe').tap();
    await expect(field).toBeFocused();
    await field.fill('Réserver une salle');
    await field.press('Control+Enter');
    const actions = guest.getByRole('group', { name: 'Actions du post-it' });
    await expect(button(actions, 'Supprimer le post-it')).toBeEnabled();
    await expect.poll(() => rows(actions)).toBe(1);
    for (const width of [320, 390, 1280]) {
      await guest.setViewportSize({ width, height: 844 });
      await expect(actions).toBeVisible();
      await expect.poll(() => rows(actions)).toBe(1);
      await expect.poll(async () => (await actions.boundingBox())?.width).toBeLessThanOrEqual(width - 16);
    }
  });
});

for (const locked of [false, true]) test(locked
  ? 'a locked grid rejects the guest drop with visible feedback'
  : 'a guest can deposit a free note above a grid without changing its layout', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ guest, scene, palette, writes, field }) => {
    const before = await scene();
    if (locked) await guest.setViewportSize({ width: 390, height: 800 });
    const area = before.objects.find(item => item.gridArea);
    expect(area.x).toBeLessThan(0);
    expect(area.y).toBeLessThan(0);
    expect(area.x + area.w).toBeGreaterThan(0);
    expect(area.y + area.h).toBeGreaterThan(0);
    await button(guest, 'Post-it').click();
    await button(palette, 'Post-it Bleu').press('Enter');
    if (locked) {
      const alert = guest.getByText('Cette zone en grille est verrouillée.', { exact: true });
      await expect(alert).toBeVisible();
      await expect(palette).toBeVisible();
      for (const width of [390, 360]) {
        await guest.setViewportSize({ width, height: 800 });
        await expect.poll(async () => {
          const message = await guest.locator('.visitor-error').boundingBox();
          const tools = await palette.boundingBox();
          return message && tools && (message.y >= tools.y + tools.height || tools.y >= message.y + message.height);
        }).toBe(true);
      }
      await button(guest, 'Fermer le message').click();
      await expect(alert).toHaveCount(0);
      await expect(palette).toBeVisible();
      await expect(field).toHaveCount(0);
      expect(writes).toHaveLength(0);
      expect((await scene()).revision).toBe(before.revision);
    } else {
      await expect(field).toBeFocused();
      await field.press('Escape');
      await expect.poll(async () => (await scene()).objects).toHaveLength(2);
      const objects = (await scene()).objects;
      expect(objects.find(item => item.id === area.id)).toEqual(area);
      const note = objects.find(item => item.type === 'sticky');
      expect(note).toMatchObject({ color: '#cbdcfa', w: 188, h: 160 });
      expect(note.frameParentId).toBeUndefined();
    }
  }, async (owner, path, scene) => {
    await owner.goto('/?board=' + path.split('/').at(-1));
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await button(owner, 'Ajouter').click();
    await owner.getByRole('menuitem', { name: 'Zone en grille', exact: true }).click();
    const grid = async () => (await scene()).objects.find(item => item.gridArea);
    await expect.poll(grid).toMatchObject({ gridArea: { noteIds: [] } });
    if (locked) {
      await owner.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true }).click();
      await expect.poll(grid).toMatchObject({ locked: true });
    }
  });
});
