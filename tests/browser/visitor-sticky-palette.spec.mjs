import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { makeVisitorApp } from './visitor-app.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { armTool, contextCommand, createBoardByApi, registerByApi, replaceThroughMember, showObjectProperties } from './support.mjs';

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
    const paletteRequests = [];
    guest.on('request', request => {
      if (new URL(request.url()).pathname === '/api/account/color-palette') paletteRequests.push(request.method());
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
    await run({ owner, path, guest, canvas, scene, writes, paletteRequests, palette, revoke, field: guest.getByTestId('canvas-text-editor') });
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await db.close();
  }
}

async function dragColor(guest, palette, target, label = 'Post-it Rose') {
  const color = await button(palette, label).boundingBox();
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
    await expect(button(palette, 'Post-it Jaune')).toBeFocused();
    await expect(palette.getByRole('button', { name: /^Post-it /u })).toHaveCount(12);
    await expect(button(palette, 'Plus de couleurs')).toBeVisible();
    await expect(button(palette, 'Rond')).toBeVisible();
    await button(palette, 'Carré').click();
    await button(palette, 'Plus de couleurs').click();
    const box = await canvas.boundingBox();
    const target = { x: box.x + box.width / 2 - 140, y: box.y + Math.floor(box.height / 2) - 80 };
    const rect = await dragColor(guest, palette, target, 'Post-it Glacier');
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
      { type: 'sticky', text: 'Étape suivante', color: '#b7e5f4', w: 160, h: 160, x: -220, y: target.y - box.y - box.height / 2 - 80 },
    ]);
    // Guests keep their own defaults even 40 units from the square pink paper.
    await canvas.dblclick({ position: { x: box.width / 2 - 20, y: target.y - box.y } });
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects).toHaveLength(2);
    const next = (await scene()).objects.find(item => !item.text);
    expect(next).toMatchObject({ type: 'sticky', w: 160, h: 160 });
    expect(next.color).not.toBe('#b7e5f4');
  });
});

test('expanded and custom guest note colors preserve the active field, refuse obsolete choices and never read an account palette', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ owner, path, guest, canvas, scene, palette, writes, paletteRequests, field, revoke }) => {
    await canvas.press('n');
    const more = button(palette, 'Plus de couleurs');
    await more.press('Enter');
    const extra = palette.getByRole('group', { name: 'Couleurs supplémentaires', exact: true });
    await expect(extra.getByRole('button', { name: /^Post-it /u })).toHaveCount(13);
    await expect(button(extra, 'Post-it Menthe')).toBeFocused();
    const colorChoice = button(extra, 'Post-it Glacier');
    await colorChoice.press('Escape');
    await expect(more).toBeFocused();
    await more.press('Enter');
    await colorChoice.press('Enter');
    await expect(field).toBeFocused();
    await field.fill('Note couleur visiteur');
    await field.press('Control+Enter');
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ color: '#b7e5f4', text: 'Note couleur visiteur' });
    const note = (await scene()).objects[0];
    const trigger = button(guest, 'Couleur du post-it');
    const picker = guest.getByRole('group', { name: 'Couleur du post-it', exact: true });
    await trigger.press('Enter');
    await expect(picker.getByRole('button', { name: /^Appliquer la couleur /u })).toHaveCount(8);
    await button(picker, 'Couleur personnalisée').press('Enter');
    const hex = picker.getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await hex.fill('#ggg');
    await expect(button(picker, 'Appliquer')).toBeDisabled();
    await hex.fill('#123');
    await expect(picker.getByLabel('Sélecteur de couleur', { exact: true })).toHaveValue('#112233');
    await expect(button(picker, 'Ajouter')).toHaveCount(0);
    await hex.press('Enter');
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ color: '#112233' });
    const saved = writes.find(command => command.patch?.color === '#112233');
    expect(saved).toMatchObject({ objectId: note.id, expected: { color: '#b7e5f4', fill: null }, patch: { color: '#112233' } });
    await expect(trigger).toBeFocused();
    await button(guest, 'Annuler').click();
    await expect.poll(async () => (await scene()).objects[0].color).toBe('#b7e5f4');
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene()).objects[0].color).toBe('#112233');

    // The guest opens a palette before a remote member changes the note's effective fill.
    await trigger.press('Enter');
    await owner.goto(`/?board=${path.split('/').at(-1)}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await owner.getByTestId('board-canvas').press('Control+f');
    await owner.getByRole('searchbox', { name: 'Rechercher un objet', exact: true }).fill(note.text);
    await owner.getByRole('complementary', { name: 'Rechercher', exact: true }).getByRole('button', { name: new RegExp(`^${note.text}`) }).click();
    const ownerBar = owner.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await button(ownerBar, 'Couleur du post-it').press('Enter');
    await button(ownerBar, 'Appliquer la couleur Rose').press('Enter');
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ fill: '#f5c8d3' });
    await guest.bringToFront();
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle rose.');
    const count = writes.length;
    // A replacement of the visitor capability snapshot can close the panel. If it stays open,
    // its captured color must be rejected before issuing a write.
    if (await picker.isVisible()) {
      await button(picker, 'Appliquer la couleur Menthe').click();
      await expect(picker.getByRole('alert')).toContainText('La couleur a changé');
      await button(picker, 'Appliquer la couleur Menthe').press('Escape');
      await expect(trigger).toBeFocused();
    } else await expect(picker).toHaveCount(0);
    expect(writes).toHaveLength(count);
    await trigger.press('Enter');
    await button(picker, 'Couleur personnalisée').press('Enter');
    await hex.fill('#456789');
    const beforeFill = (await scene()).objects[0];
    await hex.press('Enter');
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ fill: '#456789', color: beforeFill.color });
    const fillWrite = writes.find(command => command.patch?.fill === '#456789');
    expect(fillWrite).toMatchObject({ expected: { color: beforeFill.color, fill: beforeFill.fill }, patch: { fill: '#456789' } });
    await button(guest, 'Annuler').click();
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ fill: beforeFill.fill, color: beforeFill.color });
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    const confirmedCount = writes.length;
    await trigger.press('Enter');
    await button(picker, 'Couleur personnalisée').press('Enter');
    await hex.fill('#654321');
    expect((await revoke()).ok()).toBe(true);
    await expect(trigger).toHaveCount(0);
    await expect(hex).toHaveCount(0);
    expect(writes).toHaveLength(confirmedCount);
    expect(paletteRequests).toEqual([]);
  });
});

test('a guest palette draft stays open when a locally created note receives its confirmed incarnation', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ guest, canvas, scene, field, writes }) => {
    const release = Promise.withResolvers();
    let held = false;
    await guest.route('**/api/visitors/board*', async route => {
      const response = await route.fetch();
      const body = await response.json();
      if (body.objects?.some(object => object.type === 'sticky')) {
        held = true;
        await release.promise;
      }
      await route.fulfill({ response });
    });
    const creationReceipt = guest.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/api/visitors/notes' && response.request().postDataJSON().kind === 'create');
    try {
      await canvas.dblclick();
      await expect(field).toBeFocused();
      await field.press('Escape');
      expect((await creationReceipt).ok()).toBe(true);
      await expect.poll(() => held).toBe(true);
      const trigger = button(guest, 'Couleur du post-it');
      const picker = guest.getByRole('group', { name: 'Couleur du post-it', exact: true });
      await trigger.press('Enter');
      await button(picker, 'Couleur personnalisée').press('Enter');
      const hex = picker.getByRole('textbox', { name: 'Hexadécimal', exact: true });
      await hex.fill('#234567');
      await expect(button(guest, 'Taille du post-it')).toHaveCount(0);
      release.resolve();
      await expect(button(guest, 'Taille du post-it')).toBeVisible();
      await expect(hex).toHaveValue('#234567');
      await expect(hex).toBeFocused();
      await hex.press('Enter');
      await expect.poll(async () => (await scene()).objects[0].color).toBe('#234567');
      expect(writes.filter(command => command.patch?.color === '#234567')).toHaveLength(1);
    } finally {
      release.resolve();
      await guest.unrouteAll({ behavior: 'wait' });
    }
  });
});

test('a guest size draft stays open when the creation reaches the board before its receipt', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ guest, canvas, scene, field, writes }) => {
    const release = Promise.withResolvers();
    const held = Promise.withResolvers();
    await guest.route('**/api/visitors/notes', async route => {
      const response = await route.fetch();
      held.resolve();
      await release.promise;
      await route.fulfill({ response });
    }, { times: 1 });
    try {
      await canvas.dblclick();
      await expect(field).toBeFocused();
      await field.press('Escape');
      await held.promise;
      await expect.poll(async () => (await scene()).objects).toHaveLength(1);
      const trigger = button(guest, 'Taille du post-it');
      const form = guest.getByRole('form', { name: 'Dimensions du post-it', exact: true });
      const width = form.getByRole('spinbutton', { name: 'Largeur', exact: true });
      await trigger.click();
      await width.fill('228');
      await expect(button(guest, 'Annuler')).toBeDisabled();
      release.resolve();
      await expect(button(guest, 'Annuler')).toBeEnabled();
      await expect(width).toBeFocused();
      await expect(width).toHaveValue('228');
      await button(form, 'Appliquer la taille').click();
      await expect.poll(async () => (await scene()).objects[0].w).toBe(228);
      expect(writes.filter(command => command.patch?.w === 228)).toHaveLength(1);
    } finally {
      release.resolve();
      await guest.unrouteAll({ behavior: 'wait' });
    }
  });
});

test('a guest discards a pending size draft when the member replaces its note before the creation receipt', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ owner, path, guest, canvas, scene, field, writes }) => {
    await owner.goto('/');
    await guest.bringToFront();
    const release = Promise.withResolvers();
    await guest.route('**/api/visitors/notes', async route => {
      const response = await route.fetch();
      await release.promise;
      await route.fulfill({ response });
    }, { times: 1 });
    try {
      await canvas.dblclick();
      await expect(field).toBeFocused();
      await field.press('Escape');
      await expect.poll(async () => (await scene()).objects).toHaveLength(1);
      const note = (await scene()).objects[0];
      const trigger = button(guest, 'Taille du post-it');
      const form = guest.getByRole('form', { name: 'Dimensions du post-it', exact: true });
      await trigger.click();
      await form.getByRole('spinbutton', { name: 'Largeur', exact: true }).fill('228');
      const revision = await replaceThroughMember(owner, path.split('/').at(-1), note);
      await expect.poll(async () => (await scene()).revision).toBe(revision);
      await expect(form).toHaveCount(0);
      const creationReceipt = guest.waitForResponse(response => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/visitors/notes' && response.request().postDataJSON().kind === 'create');
      release.resolve();
      expect((await creationReceipt).ok()).toBe(true);
      await expect(form).toHaveCount(0);
      // La note reste choisie : la désélectionner d’abord, sinon ce clic place le curseur dans son texte.
      await canvas.press('Escape');
      await canvas.click();
      await trigger.click();
      await expect(form.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue(String(note.w));
      expect((await scene()).objects).toEqual([note]);
      expect(writes).toHaveLength(1);
    } finally {
      release.resolve();
      await guest.unrouteAll({ behavior: 'wait' });
    }
  });
});

test('a guest palette respects keyboard focus advanced before the toolbar is measured', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ guest, canvas, scene, field, writes }) => {
    await canvas.dblclick();
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    const trigger = button(guest, 'Couleur du post-it');
    const picker = guest.getByRole('group', { name: 'Couleur du post-it', exact: true });
    const active = await trigger.evaluate(async element => {
      element.focus();
      element.click();
      await Promise.resolve();
      const custom = [...element.closest('.visitor-note-actions').querySelectorAll('button')]
        .find(button => button.textContent.trim() === 'Couleur personnalisée');
      custom.focus();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return document.activeElement?.textContent.trim();
    });
    expect(active).toBe('Couleur personnalisée');
    await guest.keyboard.press('Enter');
    const hex = picker.getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await expect(hex).toBeFocused();
    const count = writes.length;
    await hex.fill('#234567');
    await hex.press('Enter');
    await expect.poll(async () => (await scene()).objects[0].color).toBe('#234567');
    expect(writes.slice(count)).toEqual([expect.objectContaining({ patch: { color: '#234567' } })]);
    await expect(trigger).toBeFocused();
  });
});

test('a guest chooses additional colors and a custom swatch with touch', async ({ browser }) => {
  await visit(browser, 'contribute', true, async ({ guest, scene, palette, paletteRequests, field }) => {
    await button(guest, 'Post-it').tap();
    await button(palette, 'Plus de couleurs').tap();
    const extra = palette.getByRole('group', { name: 'Couleurs supplémentaires', exact: true });
    const box = await palette.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await button(extra, 'Post-it Framboise').tap();
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects[0].color).toBe('#efa9c4');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    const trigger = button(guest, 'Couleur du post-it');
    await trigger.tap();
    const picker = guest.getByRole('group', { name: 'Couleur du post-it', exact: true });
    await button(picker, 'Couleur personnalisée').tap();
    const native = picker.getByLabel('Sélecteur de couleur', { exact: true });
    await native.fill('#abcdef');
    await expect(picker.getByRole('textbox', { name: 'Hexadécimal', exact: true })).toHaveValue('#abcdef');
    await button(picker, 'Appliquer').tap();
    await expect.poll(async () => (await scene()).objects[0].color).toBe('#abcdef');
    expect(paletteRequests).toEqual([]);
  });
});

test('guest text colors use the shared palette and keep field-level history and conflict checks', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ owner, path, guest, canvas, scene, writes, paletteRequests, field, revoke }) => {
    await canvas.dblclick();
    await field.fill('Texte à colorer');
    await field.press('Control+Enter');
    await expect.poll(async () => (await scene()).objects[0]?.text).toBe('Texte à colorer');
    const note = (await scene()).objects[0];
    await expect(button(guest, 'Annuler')).toBeEnabled();

    const format = button(guest, 'Format du texte du post-it');
    const panel = guest.getByRole('group', { name: 'Format du texte', exact: true });
    const trigger = button(panel, 'Couleur du texte');
    const picker = panel.getByRole('group', { name: 'Palette de couleur du texte', exact: true });
    const more = button(picker, 'Plus de couleurs');
    const custom = button(picker, 'Couleur personnalisée');
    const hex = picker.getByRole('textbox', { name: 'Hexadécimal', exact: true });
    async function openPalette() {
      if (!await panel.isVisible()) await format.press('Enter');
      await trigger.press('Enter');
      await expect(picker).toBeVisible();
    }
    await openPalette();
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle #29263d.');
    await expect(picker.getByRole('button', { name: /^Appliquer la couleur /u })).toHaveCount(8);
    await more.press('Enter');
    const extra = picker.getByRole('group', { name: 'Couleurs supplémentaires', exact: true });
    await expect(extra.getByRole('button', { name: /^Appliquer la couleur /u })).toHaveCount(17);
    await expect(button(extra, 'Appliquer la couleur Jaune')).toBeFocused();
    await button(extra, 'Appliquer la couleur Iris').press('Enter');
    await expect.poll(async () => (await scene()).objects[0].textColor).toBe('#b7c2ef');
    const colorWrite = writes.find(command => command.patch?.textColor === '#b7c2ef');
    expect(colorWrite).toMatchObject({ objectId: note.id, expected: { textColor: null }, patch: { textColor: '#b7c2ef' } });
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle iris.');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    const confirmedCount = writes.length;
    await openPalette();
    await more.press('Enter');
    await expect(button(extra, 'Appliquer la couleur Iris')).toBeFocused();
    await button(extra, 'Appliquer la couleur Iris').press('Enter');
    await expect(picker).toHaveCount(0);
    expect(writes).toHaveLength(confirmedCount);
    await button(guest, 'Annuler').click();
    await expect.poll(async () => (await scene()).objects[0].textColor ?? null).toBeNull();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene()).objects[0].textColor).toBe('#b7c2ef');
    await expect(button(guest, 'Annuler')).toBeEnabled();

    await owner.goto(`/?board=${path.split('/').at(-1)}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    await owner.evaluate(({ path, account }) => {
      const url = new URL(`${path}/live`, location.href);
      url.protocol = 'wss:';
      url.searchParams.set('account', account);
      const socket = new WebSocket(url);
      window.canevifPaletteMember = { socket, scope: null };
      socket.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.type === 'snapshot') window.canevifPaletteMember.scope = message.draftScope;
      });
    }, { path, account: user.id });
    await expect.poll(() => owner.evaluate(() => Boolean(window.canevifPaletteMember.scope))).toBe(true);
    async function memberPatch(patch) {
      await owner.evaluate(({ id, patch }) => {
        const { socket, scope } = window.canevifPaletteMember;
        socket.send(JSON.stringify({ type: 'op', draftScope: scope, op: { id: crypto.randomUUID(), kind: 'update', objectId: id, patch } }));
      }, { id: note.id, patch });
    }

    await guest.bringToFront();
    await openPalette();
    await custom.press('Enter');
    await hex.fill('#xyz');
    await expect(button(picker, 'Appliquer')).toBeDisabled();
    await hex.fill('#123');
    await expect(picker.getByLabel('Sélecteur de couleur', { exact: true })).toHaveValue('#112233');
    const count = writes.length;
    await memberPatch({ fontWeight: 'bold' });
    await expect(button(panel, 'Gras')).toHaveAttribute('aria-pressed', 'true');
    await expect(hex).toHaveValue('#123');
    expect(writes).toHaveLength(count);
    await hex.press('Enter');
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ fontWeight: 'bold', textColor: '#112233' });
    expect(writes.slice(count)).toEqual([expect.objectContaining({ expected: { textColor: '#b7c2ef' }, patch: { textColor: '#112233' } })]);
    await expect(button(guest, 'Annuler')).toBeEnabled();

    await openPalette();
    await custom.press('Enter');
    await hex.fill('#234567');
    await memberPatch({ textColor: '#345678' });
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle #345678.');
    const before = writes.length;
    if (await picker.isVisible()) {
      await hex.press('Enter');
      await expect(picker.getByRole('alert')).toContainText('La couleur a changé');
      await hex.press('Escape');
      await expect(custom).toBeFocused();
      await custom.press('Escape');
      await expect(trigger).toBeFocused();
    } else await expect(picker).toHaveCount(0);
    expect(writes).toHaveLength(before);
    expect((await scene()).objects[0]).toMatchObject({ fontWeight: 'bold', textColor: '#345678' });

    await openPalette();
    await custom.press('Enter');
    await expect(hex).toHaveValue('#345678');
    await hex.fill('#123456');
    expect((await revoke()).ok()).toBe(true);
    await expect(trigger).toHaveCount(0);
    await expect(hex).toHaveCount(0);
    expect(writes).toHaveLength(before);
    expect(paletteRequests).toEqual([]);
  });
});

test('a guest confirms a visual text color with touch without storing a palette', async ({ browser }) => {
  await visit(browser, 'contribute', true, async ({ guest, scene, palette, writes, paletteRequests, field }) => {
    await button(guest, 'Post-it').tap();
    await button(palette, 'Post-it Jaune').tap();
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(guest, 'Format du texte du post-it').tap();
    const trigger = button(guest, 'Couleur du texte');
    await expect(trigger).toBeVisible();
    expect((await trigger.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await trigger.tap();
    const picker = guest.getByRole('group', { name: 'Palette de couleur du texte' });
    await button(picker, 'Couleur personnalisée').tap();
    const count = writes.length;
    await picker.getByLabel('Sélecteur de couleur', { exact: true }).fill('#18375a');
    await expect(picker.getByRole('textbox', { name: 'Hexadécimal', exact: true })).toHaveValue('#18375a');
    expect(writes).toHaveLength(count);
    await button(picker, 'Appliquer').tap();
    await expect.poll(async () => (await scene()).objects[0].textColor).toBe('#18375a');
    expect(writes.slice(count)).toEqual([expect.objectContaining({ expected: { textColor: null }, patch: { textColor: '#18375a' } })]);
    await expect(trigger).toBeFocused();
    await button(guest, 'Annuler').tap();
    await expect.poll(async () => (await scene()).objects[0].textColor ?? null).toBeNull();
    expect(paletteRequests).toEqual([]);
  });
});

async function createFreeText(guest, canvas, scene, field, touch = false) {
  const tool = button(guest, 'Texte');
  if (touch) await tool.tap();
  else await tool.click();
  const { width, height } = await canvas.boundingBox();
  const position = { x: width / 2 - 100, y: height / 2 - 35 };
  if (touch) await canvas.tap({ position });
  else await canvas.click({ position });
  await expect(field).toBeFocused();
  await field.fill('Texte autonome en visite');
  await field.press('Control+Enter');
  await expect(field).toHaveCount(0);
  await expect.poll(async () => (await scene()).objects[0]?.text).toBe('Texte autonome en visite');
  await expect(button(guest, 'Annuler')).toBeEnabled();
  return (await scene()).objects[0];
}

test('a guest sets the complete autonomous text style from the context menu and keeps independent history', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ guest, canvas, scene, field, writes, paletteRequests, revoke }) => {
    const text = await createFreeText(guest, canvas, scene, field);
    expect(text.type).toBe('text');
    const { width, height } = await canvas.boundingBox();
    await canvas.click({ button: 'right', position: { x: width / 2 + text.x + 35, y: height / 2 + text.y + 20 } });
    const menu = guest.getByRole('menu', { name: 'Actions du texte autonome', exact: true });
    await expect(menu.getByRole('menuitem')).toHaveText(['Format du texte']);
    await (await contextCommand(menu, 'Format du texte')).press('Enter');
    const format = button(guest, 'Format du texte autonome');
    const panel = guest.getByRole('group', { name: 'Format du texte', exact: true });
    const size = panel.getByRole('spinbutton', { name: 'Taille du texte' });
    const alignment = panel.getByRole('combobox', { name: 'Alignement' });
    await expect(alignment).toBeFocused();
    await expect(alignment).toHaveValue('left');
    await expect(size).toHaveValue('23');
    await expect(panel.getByRole('combobox', { name: 'Mode de taille du texte' })).toHaveCount(0);
    async function apply(field, before, after, action) {
      const count = writes.length;
      await action();
      await expect.poll(async () => (await scene()).objects[0][field] ?? null).toBe(after);
      await expect(button(guest, 'Annuler')).toBeEnabled();
      expect(writes.slice(count)).toEqual([expect.objectContaining({ objectId: text.id, objectType: 'text', freeTextStyle: true,
        expected: { [field]: before }, patch: { [field]: after } })]);
    }
    await size.fill('36');
    await apply('fontSize', null, 36, () => button(panel, 'Appliquer').press('Enter'));
    await apply('fontSize', 36, null, () => button(panel, 'Taille par défaut').press('Enter'));
    await expect(size).toHaveValue('23');
    await apply('textAlign', null, 'right', () => alignment.selectOption('right'));
    await apply('fontWeight', null, 'bold', () => button(panel, 'Gras').press('Enter'));
    await apply('fontStyle', null, 'italic', () => button(panel, 'Italique').press('Enter'));
    const trigger = button(panel, 'Couleur du texte');
    await trigger.press('Enter');
    const palette = panel.getByRole('group', { name: 'Palette de couleur du texte', exact: true });
    await button(palette, 'Plus de couleurs').press('Enter');
    await expect(button(palette, 'Appliquer la couleur Iris')).toBeVisible();
    await apply('textColor', null, '#b7c2ef', () => button(palette, 'Appliquer la couleur Iris').press('Enter'));
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAccessibleDescription('Couleur actuelle iris.');
    await button(guest, 'Annuler').click();
    await expect.poll(async () => (await scene()).objects[0].textColor ?? null).toBeNull();
    const undo = writes.findLast(command => command.kind === 'undo');
    expect(undo).toMatchObject({ objectType: 'text', freeTextStyle: true });
    await expect(button(guest, 'Rétablir')).toBeEnabled();
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene()).objects[0].textColor).toBe('#b7c2ef');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    if (!await panel.isVisible()) await format.press('Enter');
    await trigger.press('Enter');
    await button(palette, 'Couleur personnalisée').press('Enter');
    const hex = palette.getByRole('textbox', { name: 'Hexadécimal' });
    await hex.fill('#abc');
    await apply('textColor', '#b7c2ef', '#aabbcc', () => hex.press('Enter'));
    const confirmed = (await scene()).objects[0];
    expect(confirmed).toMatchObject({ text: text.text, x: text.x, y: text.y, textAlign: 'right', fontWeight: 'bold', fontStyle: 'italic', textColor: '#aabbcc' });
    if (!await panel.isVisible()) await format.press('Enter');
    await trigger.press('Enter');
    await button(palette, 'Couleur personnalisée').press('Enter');
    await hex.fill('#123456');
    const count = writes.length;
    expect((await revoke()).ok()).toBe(true);
    await expect(hex).toHaveCount(0);
    expect(writes).toHaveLength(count);
    expect(paletteRequests).toEqual([]);
  });
});

test('a guest chooses a visual autonomous text color on a phone', async ({ browser }) => {
  await visit(browser, 'contribute', true, async ({ guest, canvas, scene, field, writes, paletteRequests }) => {
    await createFreeText(guest, canvas, scene, field, true);
    const format = button(guest, 'Format du texte autonome');
    await expect(format).toBeVisible();
    expect((await format.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await format.tap();
    const trigger = button(guest, 'Couleur du texte');
    await trigger.tap();
    const palette = guest.getByRole('group', { name: 'Palette de couleur du texte' });
    await button(palette, 'Couleur personnalisée').tap();
    const count = writes.length;
    await palette.getByLabel('Sélecteur de couleur', { exact: true }).fill('#18375a');
    expect(writes).toHaveLength(count);
    await button(palette, 'Appliquer').tap();
    await expect.poll(async () => (await scene()).objects[0].textColor).toBe('#18375a');
    expect(writes.slice(count)).toEqual([expect.objectContaining({ objectType: 'text', freeTextStyle: true, expected: { textColor: null }, patch: { textColor: '#18375a' } })]);
    await expect(trigger).toBeFocused();
    expect(paletteRequests).toEqual([]);
  });
});

test('a legacy server keeps autonomous text contribution with no new style controls', async ({ browser }) => {
  test.skip(!process.env.MONAPP_VISITOR_COLOR_PREVIOUS_SERVER, 'Set the exact historical server path to exercise the old protocol.');
  await visit(browser, 'contribute', false, async ({ guest, canvas, scene, field, writes, paletteRequests }) => {
    await createFreeText(guest, canvas, scene, field);
    await expect(button(guest, 'Format du texte autonome')).toHaveCount(0);
    const text = (await scene()).objects[0];
    const { width, height } = await canvas.boundingBox();
    await canvas.click({ button: 'right', position: { x: width / 2 + text.x + 35, y: height / 2 + text.y + 20 } });
    await expect(guest.getByRole('menu', { name: 'Actions du texte autonome' })).toHaveCount(0);
    expect(writes.some(command => command.freeTextStyle)).toBe(false);
    expect(paletteRequests).toEqual([]);
  });
});

test('a guest changes an additional shape fill and custom contour by touch', async ({ browser }) => {
  await visit(browser, 'contribute', true, async ({ guest, canvas, scene, paletteRequests }) => {
    const tools = guest.getByRole('toolbar', { name: 'Outils de contribution' });
    await tools.getByRole('combobox', { name: 'Formes' }).selectOption('rect');
    const canvasBox = await canvas.boundingBox();
    await canvas.tap({ position: { x: canvasBox.width / 2 - 60, y: canvasBox.height / 2 - 40 } });
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ type: 'rect' });
    await expect(button(guest, 'Annuler')).toBeEnabled();
    const shape = (await scene()).objects[0];
    await button(guest, 'Sélection').tap();
    await canvas.tap({ position: { x: canvasBox.width / 2 + shape.x + shape.w / 2, y: canvasBox.height / 2 + shape.y + shape.h / 2 } });
    const actions = guest.getByRole('group', { name: 'Actions de la forme', exact: true });
    const fill = button(actions, 'Remplissage');
    const contour = button(actions, 'Contour');
    for (const trigger of [fill, contour]) {
      await expect(trigger).toBeVisible();
      expect((await trigger.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await fill.tap();
    const fillPalette = actions.getByRole('group', { name: 'Palette de remplissage', exact: true });
    await button(fillPalette, 'Plus de couleurs').tap();
    const extra = fillPalette.getByRole('group', { name: 'Couleurs supplémentaires', exact: true });
    await button(extra, 'Appliquer la couleur Pistache').tap();
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ fill: '#bde4ae', stroke: shape.stroke });
    await expect(fill).toBeFocused();
    await contour.tap();
    const contourPalette = actions.getByRole('group', { name: 'Palette de contour', exact: true });
    await button(contourPalette, 'Couleur personnalisée').tap();
    await contourPalette.getByLabel('Sélecteur de couleur', { exact: true }).fill('#2468ac');
    await button(contourPalette, 'Appliquer').tap();
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ fill: '#bde4ae', stroke: '#2468ac' });
    await expect(contour).toBeFocused();
    await button(guest, 'Annuler').tap();
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ fill: '#bde4ae', stroke: shape.stroke });
    expect(paletteRequests).toEqual([]);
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
    await button(palette, 'Post-it Jaune').press('Escape');
    await expect(canvas).toBeFocused();
    expect(writes).toHaveLength(0);
    await button(guest, 'Post-it').tap();
    await button(palette, 'Post-it Abricot').tap();
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects).toMatchObject([
      { type: 'sticky', color: '#ffc89b', x: -80, y: -80, w: 160, h: 160 },
    ]);
    await button(guest, 'Post-it').tap();
    const area = await canvas.boundingBox();
    // Sous le panneau, qui couvre le milieu d’un téléphone.
    await dragColor(guest, palette, { x: area.x + area.width / 2, y: area.y + Math.floor(area.height * 0.85) });
    const before = await scene();
    const count = writes.length;
    expect((await revoke()).status()).toBe(200);
    await expect(palette).toHaveCount(0);
    await guest.mouse.up();
    expect(writes).toHaveLength(count);
    expect((await scene()).objects).toEqual(before.objects);
  });
});

/** Deux notes du membre, à 140 px de part et d’autre du centre : la vue du visiteur se cadre sur elles. */
const memberNotes = async (owner, path, scene) => {
  await owner.goto('/?board=' + path.split('/').at(-1));
  await expect(owner.locator('#connection-status')).toContainText('En direct');
  const canvas = owner.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  for (const [offset, text] of [[-140, 'Matin'], [140, 'Soir']]) {
    await canvas.dblclick({ position: { x: box.width / 2 + offset, y: box.height / 2 } });
    await owner.getByTestId('canvas-text-editor').fill(text);
    await owner.getByTestId('canvas-text-editor').press('Control+Enter');
  }
  await expect.poll(async () => (await scene()).objects.map(item => item.text)).toEqual(['Matin', 'Soir']);
};

test('a guest types on a chosen note, then places the caret where the text is clicked', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ guest, canvas, scene, field }) => {
    const texts = async () => (await scene()).objects.map(item => item.text);
    const box = await canvas.boundingBox();
    const at = (dx, dy) => ({ x: box.width / 2 + dx, y: box.height / 2 + dy });
    await canvas.click({ position: at(-140, 0) });
    await expect(guest.getByTestId('canvas-typing-field')).toBeFocused();
    await guest.keyboard.type('note');
    await expect(field).toHaveValue('Matinnote');
    await guest.keyboard.press('Escape');
    await expect.poll(texts).toEqual(['Matinnote', 'Soir']);

    await canvas.click({ position: at(140, 0) });
    await expect(guest.getByTestId('canvas-typing-field')).toBeFocused();
    await canvas.click({ position: at(140, 0) });
    await expect(field).toBeFocused();
    const caret = await field.evaluate(input => [input.selectionStart, input.selectionEnd]);
    expect(caret[0]).toBe(caret[1]);
    expect(caret[0]).toBeGreaterThan(0);
    expect(caret[0]).toBeLessThan(4);
  }, memberNotes);
});

test('a read-only guest never receives the palette or writes a note', async ({ browser }) => {
  await visit(browser, 'read', false, async ({ guest, canvas, scene, palette, writes, paletteRequests, field }) => {
    const before = (await scene()).objects;
    expect(before).toHaveLength(1);
    await expect(button(guest, 'Post-it')).toHaveCount(0);
    await canvas.press('n');
    await expect(palette).toHaveCount(0);
    await canvas.click();
    await expect(button(guest, 'Format du texte du post-it')).toHaveCount(0);
    await expect(button(guest, 'Couleur du texte')).toHaveCount(0);
    // La note est sous le clic : ni la frappe, ni un second clic dans son texte n’ouvrent rien.
    await guest.keyboard.type('note');
    await canvas.click();
    await expect(guest.getByTestId('canvas-typing-field')).toHaveCount(0);
    await expect(field).toHaveCount(0);
    await canvas.dblclick({ position: { x: 350, y: 170 } });
    expect(writes).toHaveLength(0);
    expect(paletteRequests).toEqual([]);
    expect((await scene()).objects).toEqual(before);
  }, async (owner, path, scene) => {
    await owner.goto('/?board=' + path.split('/').at(-1));
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await owner.getByTestId('board-canvas').dblclick();
    const editor = owner.getByTestId('canvas-text-editor');
    await editor.fill('En lecture');
    await editor.press('Control+Enter');
    await expect.poll(async () => (await scene()).objects[0]?.text).toBe('En lecture');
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
      await armTool(guest, 'n');
      await expect(palette).toBeVisible();
      await expect(button(guest, 'Annuler')).toBeDisabled();
    } finally { receipt.resolve(); }
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(palette, 'Post-it Jaune').press('ArrowRight');
    await expect(button(palette, 'Post-it Abricot')).toBeFocused();
    await guest.keyboard.press('Enter');
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects).toMatchObject([
      { w: 232, h: 126 }, { w: 232, h: 126, x: -116, y: -63, color: '#ffc89b' },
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
    await button(palette, 'Post-it Jaune').tap();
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
      expect(note).toMatchObject({ color: '#cbdcfa', w: 160, h: 160 });
      expect(note.frameParentId).toBeUndefined();
    }
  }, async (owner, path, scene) => {
    await owner.goto('/?board=' + path.split('/').at(-1));
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await button(owner, 'Tableaux et zones').click();
    await button(owner.locator('#tables-panel'), 'Zone en grille').click();
    const grid = async () => (await scene()).objects.find(item => item.gridArea);
    await expect.poll(grid).toMatchObject({ gridArea: { noteIds: [] } });
    if (locked) {
      await (await showObjectProperties(owner)).getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true }).click();
      await expect.poll(grid).toMatchObject({ locked: true });
    }
  });
});

test('a guest round note keeps its confirmed geometry for the palette and double-click', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ guest, canvas, scene, palette, writes, field }) => {
    await canvas.press('n');
    await button(palette, 'Rond').click();
    const box = await canvas.boundingBox();
    const target = { x: box.x + 242, y: box.y + 190 };
    const preview = await dragColor(guest, palette, target);
    expect([preview.width, preview.height]).toEqual([160, 160]);
    await expect(guest.locator('.sticky-palette-preview')).toHaveCSS('border-radius', '50%');
    await guest.mouse.up();
    await expect(field).toBeFocused();
    await field.fill('Réserver une salle');
    await field.press('Control+Enter');
    const note = { type: 'sticky', shape: 'ellipse', w: 160, h: 160, text: 'Réserver une salle', color: '#f5c8d3' };
    await expect.poll(async () => (await scene()).objects).toMatchObject([note]);
    await button(guest, 'Taille du post-it').click();
    const form = guest.getByRole('form', { name: 'Dimensions du post-it', exact: true });
    await form.getByRole('spinbutton', { name: 'Largeur', exact: true }).fill('228');
    await form.getByRole('spinbutton', { name: 'Hauteur', exact: true }).fill('124');
    await button(form, 'Appliquer la taille').click();
    await expect(form).toHaveCount(0);
    const size = { type: 'sticky', shape: 'ellipse', w: 228, h: 124 };
    await expect.poll(async () => (await scene()).objects).toMatchObject([{ ...note, ...size }]);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await armTool(guest, 'n');
    await expect(button(palette, 'Rond')).toHaveAttribute('aria-pressed', 'true');
    await button(palette, 'Post-it Abricot').press('Enter');
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects).toMatchObject([
      size, { ...size, color: '#ffc89b', x: -114, y: -62 },
    ]);
    await canvas.dblclick({ position: { x: 875, y: 170 } });
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects).toMatchObject([size, size, size]);
    expect(writes.filter(entry => entry.kind === 'create')).toHaveLength(3);
    await guest.reload();
    await button(guest, 'Post-it').click();
    await expect(button(palette, 'Rond')).toBeVisible();
    await expect(button(palette, 'Carré')).toHaveAttribute('aria-pressed', 'true');
  });
});

test('a guest can draw a round note, undo and redo it without changing the saved format', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ guest, canvas, scene, palette, field }) => {
    await canvas.press('n');
    await button(palette, 'Rond').press('Enter');
    const box = await canvas.boundingBox();
    await guest.mouse.move(box.x + 240, box.y + 174);
    await guest.mouse.down();
    await guest.mouse.move(box.x + 436, box.y + 260, { steps: 4 });
    await guest.mouse.up();
    await expect(field).toBeFocused();
    await field.press('Escape');
    const note = { type: 'sticky', shape: 'ellipse', w: 196, h: 196 };
    await expect.poll(async () => (await scene()).objects).toMatchObject([note]);
    await button(guest, 'Annuler').click();
    await expect.poll(async () => (await scene()).objects).toEqual([]);
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene()).objects).toMatchObject([note]);
    await button(guest, 'Post-it').click();
    await expect(button(palette, 'Carré')).toHaveAttribute('aria-pressed', 'true');
    await button(palette, 'Rond').click();
    await canvas.click({ position: { x: 840, y: 180 } });
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects).toMatchObject([note, { ...note, w: 160, h: 160 }]);
  });
});

async function withoutRoundNotes(route) {
  const headers = { ...route.request().headers() };
  delete headers['x-monapp-visitor-round-notes'];
  await route.continue({ headers });
}

async function visitWithMember(browser, run) {
  let member;
  await visit(browser, 'contribute', false, context => run({ ...context, member }), async (owner, path) => {
    member = owner;
    await owner.goto('/?board=' + path.split('/').at(-1));
    await expect(owner.locator('#connection-status')).toContainText('En direct');
  });
}

test('a guest loses the round option during a drag and can still use the legacy palette', async ({ browser }) => {
  await visitWithMember(browser, async ({ guest, canvas, scene, palette, writes, field, member }) => {
    await canvas.press('n');
    await button(palette, 'Rond').click();
    const box = await canvas.boundingBox();
    await dragColor(guest, palette, { x: box.x + 243, y: box.y + 165 });
    await guest.route('**/api/visitors/board*', withoutRoundNotes);
    await member.getByTestId('board-canvas').dblclick({ position: { x: 140, y: 165 } });
    await expect.poll(async () => (await scene()).objects).toHaveLength(1);
    await expect(button(palette, 'Rond')).toHaveCount(0);
    await expect(guest.locator('.sticky-palette-preview')).toHaveCount(0);
    await guest.mouse.up();
    expect(writes).toHaveLength(0);
    await button(palette, 'Carré').click();
    await button(palette, 'Post-it Jaune').click();
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects).toHaveLength(2);
    expect(writes[0].object).toMatchObject({ type: 'sticky', w: 160, h: 160 });
    expect(writes[0].object.shape).toBeUndefined();
  });
});

test('a round resize confirmed without the option is remembered when it returns in the same visit', async ({ browser }) => {
  await visitWithMember(browser, async ({ guest, canvas, scene, palette, field, member }) => {
    await canvas.press('n');
    await button(palette, 'Rond').click();
    await button(palette, 'Post-it Rose').press('Enter');
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects).toMatchObject([{ type: 'sticky', shape: 'ellipse' }]);
    await guest.route('**/api/visitors/board*', withoutRoundNotes);
    await member.getByTestId('board-canvas').dblclick({ position: { x: 140, y: 165 } });
    await member.getByTestId('canvas-text-editor').press('Escape');
    await armTool(guest, 'n');
    await expect(palette).toBeVisible();
    await expect(button(palette, 'Rond')).toHaveCount(0);
    await button(palette, 'Post-it Jaune').press('Escape');
    await canvas.click();
    await button(guest, 'Taille du post-it').click();
    const form = guest.getByRole('form', { name: 'Dimensions du post-it', exact: true });
    await form.getByRole('spinbutton', { name: 'Largeur', exact: true }).fill('218');
    await form.getByRole('spinbutton', { name: 'Hauteur', exact: true }).fill('116');
    await button(form, 'Appliquer la taille').click();
    const size = { type: 'sticky', shape: 'ellipse', w: 218, h: 116 };
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject(size);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await armTool(guest, 'n');
    await expect(palette).toBeVisible();
    await expect(button(palette, 'Rond')).toHaveCount(0);
    await expect(button(palette, 'Rectangle')).toHaveAttribute('aria-pressed', 'true');
    await guest.unroute('**/api/visitors/board*', withoutRoundNotes);
    await member.getByTestId('board-canvas').dblclick({ position: { x: 450, y: 165 } });
    await expect(button(palette, 'Rond')).toBeVisible();
    await expect.soft(button(palette, 'Rond')).toHaveAttribute('aria-pressed', 'true');
    await button(palette, 'Post-it Jaune').press('Escape');
    await canvas.dblclick({ position: { x: 913, y: 205 } });
    await expect(field).toBeFocused();
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects.at(3)).toMatchObject(size);
  });
});

for (const format of ['Carré', 'Rond']) test('losing round notes preserves keyboard access after choosing ' + format, async ({ browser }) => {
  await visitWithMember(browser, async ({ guest, canvas, palette, member, writes }) => {
    await canvas.press('n');
    await button(palette, format).press('Enter');
    if (format === 'Carré') await button(palette, 'Post-it Jaune').press('ArrowRight');
    const focused = button(palette, format === 'Carré' ? 'Post-it Abricot' : 'Post-it Jaune');
    await guest.route('**/api/visitors/board*', withoutRoundNotes);
    await member.getByTestId('board-canvas').dblclick({ position: { x: 140, y: 165 } });
    await expect(button(palette, 'Rond')).toHaveCount(0);
    await expect.soft(button(palette, 'Carré')).toHaveAttribute('aria-pressed', 'true');
    await expect(focused).toBeFocused();
    await guest.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);
    await expect(canvas).toBeFocused();
    expect(writes).toHaveLength(0);
  });
});


test('guest note size presets preserve outline, coordinates, history and confirmed creation size', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ guest, canvas, scene, palette, writes, field }) => {
    await canvas.press('n');
    await button(palette, 'Rond').click();
    await button(palette, 'Post-it Lilas').press('Enter');
    await field.fill('Réserver un créneau');
    await field.press('Control+Enter');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    const note = (await scene()).objects[0];
    expect(note).toMatchObject({ shape: 'ellipse', w: 160, h: 160 });
    const size = button(guest, 'Taille du post-it');
    const form = guest.getByRole('form', { name: 'Dimensions du post-it', exact: true });
    const presets = form.getByRole('group', { name: 'Tailles prédéfinies du post-it' });
    await size.press('Enter');
    await expect(form.getByRole('spinbutton', { name: 'Largeur', exact: true })).toBeFocused();
    const count = writes.length;
    await button(presets, 'Grand').press('Enter');
    await expect(form).toHaveCount(0);
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ ...note, w: 240, h: 240 });
    expect(writes.slice(count)).toEqual([expect.objectContaining({ objectId: note.id,
      expected: { x: note.x, y: note.y, w: 160, h: 160 }, patch: { x: note.x, y: note.y, w: 240, h: 240 } })]);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await button(guest, 'Annuler').click();
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject(note);
    await button(guest, 'Rétablir').click();
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ ...note, w: 240, h: 240 });
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await size.press('Enter');
    await expect(button(presets, 'Grand')).toHaveAttribute('aria-pressed', 'true');
    const before = writes.length;
    await button(presets, 'Grand').press('Escape');
    await expect(size).toBeFocused();
    expect(writes).toHaveLength(before);
    await size.press('Enter');
    await button(presets, 'Taille par défaut').press('Enter');
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject(note);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await armTool(guest, 'n');
    await expect(button(palette, 'Rond')).toHaveAttribute('aria-pressed', 'true');
    await button(palette, 'Post-it Abricot').press('Enter');
    await field.press('Escape');
    await expect.poll(async () => (await scene()).objects.at(1)).toMatchObject({ shape: 'ellipse', w: 160, h: 160 });
  });
});

test('guest note size presets and text resizing are available with touch and preserve automatic font sizing', async ({ browser }) => {
  await visit(browser, 'contribute', true, async ({ guest, scene, palette, writes, field }) => {
    const tools = guest.getByRole('toolbar', { name: 'Outils de contribution' });
    await button(tools, 'Post-it').tap();
    await button(palette, 'Post-it Jaune').tap();
    await field.fill('Texte à dimensionner');
    await field.press('Control+Enter');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    const note = (await scene()).objects[0];
    const size = button(guest, 'Taille du post-it');
    const form = guest.getByRole('form', { name: 'Dimensions du post-it', exact: true });
    await size.tap();
    await button(form, 'Petit').tap();
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ w: 120, h: 120 });
    await expect(button(guest, 'Annuler')).toBeEnabled();
    const format = button(guest, 'Format du texte du post-it');
    const panel = guest.getByRole('group', { name: 'Format du texte', exact: true });
    const quickSize = panel.getByRole('group', { name: 'Taille rapide du texte' });
    const enlarge = button(quickSize, 'Augmenter la taille du texte');
    const reduce = button(quickSize, 'Réduire la taille du texte');
    const auto = button(quickSize, 'Ajuster automatiquement la taille du texte');
    await format.tap();
    await expect(auto).toHaveAttribute('aria-pressed', 'true');
    await enlarge.tap();
    await expect.poll(async () => (await scene()).objects[0].fontSize).toBeGreaterThan(8);
    const increased = (await scene()).objects[0].fontSize;
    const manual = panel.getByRole('spinbutton', { name: 'Taille du texte', exact: true });
    await expect(manual).toHaveValue(String(increased));
    await reduce.tap();
    await expect.poll(async () => (await scene()).objects[0].fontSize).toBe(increased - 2);
    await expect(manual).toHaveValue(String(increased - 2));
    await auto.tap();
    await expect.poll(async () => (await scene()).objects[0].fontSize).toBeUndefined();
    await expect(auto).toHaveAttribute('aria-pressed', 'true');
    expect(writes.filter(command => command.patch && 'fontSize' in command.patch)).toEqual([
      expect.objectContaining({ objectId: note.id, expected: { fontSize: null }, patch: { fontSize: increased } }),
      expect.objectContaining({ expected: { fontSize: increased }, patch: { fontSize: increased - 2 } }),
      expect.objectContaining({ expected: { fontSize: increased - 2 }, patch: { fontSize: null } }),
    ]);
    await expect(button(guest, 'Annuler')).toBeEnabled();
    await auto.press('Escape');
    await expect(format).toBeFocused();
    await button(guest, 'Annuler').tap();
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ w: 120, h: 120, fontSize: increased - 2, color: note.color, text: note.text });
  });
});

test('guest note size presets reject stale geometry from a concurrent member and vanish on older capabilities', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ owner, path, guest, canvas, scene, writes, field }) => {
    await canvas.dblclick();
    await field.fill('Atelier');
    await field.press('Control+Enter');
    await expect(button(guest, 'Annuler')).toBeEnabled();
    const note = (await scene()).objects[0];
    const size = button(guest, 'Taille du post-it');
    const form = guest.getByRole('form', { name: 'Dimensions du post-it', exact: true });
    await size.press('Enter');
    await owner.goto('/?board=' + path.split('/').at(-1));
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    await owner.evaluate(({ path, account, id }) => new Promise(resolve => {
      const url = new URL(`${path}/live`, location.href);
      url.protocol = 'wss:';
      url.searchParams.set('account', account);
      const socket = new WebSocket(url);
      socket.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.type !== 'snapshot') return;
        socket.send(JSON.stringify({ type: 'op', draftScope: message.draftScope,
          op: { id: crypto.randomUUID(), kind: 'update', objectId: id, patch: { w: 240, h: 240 } } }));
        resolve();
      }, { once: false });
      window.canevifPresetMember = socket;
    }), { path, account: user.id, id: note.id });
    await expect.poll(async () => (await scene()).objects[0]).toMatchObject({ w: 240, h: 240 });
    await guest.bringToFront();
    await expect(button(form, 'Grand')).toHaveAttribute('aria-pressed', 'true');
    const count = writes.length;
    await button(form, 'Petit').press('Enter');
    await expect(form.getByRole('alert')).toContainText('actualiser la note');
    expect(writes).toHaveLength(count);
    await button(form, 'Petit').press('Escape');
    await size.press('Enter');
    await expect(form.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue('240');
    // Older servers omit these independent contribution capabilities. No fallback write is allowed.
    const oldCapabilities = async route => {
      const response = await route.fetch();
      const body = await response.json();
      if (body.contribution) {
        delete body.contribution.noteResize;
        delete body.contribution.noteTextStyle;
      }
      await route.fulfill({ response, json: body });
    };
    await guest.route('**/api/visitors/board*', oldCapabilities);
    await guest.reload();
    await expect(canvas).toBeVisible();
    await canvas.click();
    await expect(size).toHaveCount(0);
    await expect(button(guest, 'Format du texte du post-it')).toHaveCount(0);
    await expect(button(guest, 'Couleur du post-it')).toBeVisible();
    expect(writes).toHaveLength(count);
  });
});

test('a guest keeps only the tools the facilitator leaves to participants', async ({ browser }) => {
  await visit(browser, 'contribute', false, async ({ owner, path, guest, canvas, scene, palette }) => {
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const { draftScope } = await scene();
    const limit = async (expectedVersion, hidden) => expect((await owner.request.patch(path + '/workshop/tools?participantTools=1', {
      headers: { 'X-MonApp-Account': user.id, Origin: new URL(guest.url()).origin },
      data: { draftScope, expectedVersion, active: true, hidden },
    })).status()).toBe(200);
    const tools = guest.getByRole('toolbar', { name: 'Outils de contribution', exact: true });
    await button(tools, 'Post-it').click();
    await expect(palette).toBeVisible();
    await limit(0, ['sticky']);
    await expect(button(tools, 'Post-it')).toHaveCount(0);
    await expect(palette).toHaveCount(0);
    const selection = button(tools, 'Sélection');
    await expect(selection).toHaveAttribute('aria-pressed', 'true');
    await button(tools, 'Main').click();
    await expect(button(tools, 'Main')).toHaveAttribute('aria-pressed', 'true');
    await canvas.press('n');
    await expect(button(tools, 'Main')).toHaveAttribute('aria-pressed', 'true');
    await limit(1, ['shapes']);
    await expect(button(tools, 'Post-it')).toBeEnabled();
  });
});
