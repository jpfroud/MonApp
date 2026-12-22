import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { freeAreaCenter, grantByApi, openFacilitation, outlineActionsTrigger, presentationOutlinePanel, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
// La barre du haut garde le sien, désactivé pendant une présentation commune.
const outlineButton = view => view.getByRole('button', { name: 'Plan de présentation', exact: true, disabled: false });
const previousAssets = process.env.MONAPP_PARAGRAPH_FOCUS_PREVIOUS_DIST;

async function useHistoricalClient(page, baseURL, kind) {
  if (kind === 'text' && previousAssets) {
    const assets = resolve(previousAssets, 'assets');
    const legacy = new Set(await readdir(assets));
    const entry = html => /src="\/assets\/(index-[\w-]+\.js)"/u.exec(html)?.[1];
    const previousEntry = entry(await readFile(resolve(previousAssets, 'index.html'), 'utf8'));
    const currentEntry = entry(await (await page.request.get(baseURL)).text());
    expect(legacy.has(previousEntry)).toBe(true);
    expect(currentEntry).toBeTruthy();
    // Keep the main document on the real loopback response. Chromium checks its network origin for the WebSocket.
    await page.route(url => url.origin === baseURL && /^\/assets\/[\w.-]+$/u.test(url.pathname), async route => {
      const requested = new URL(route.request().url()).pathname.slice('/assets/'.length);
      if (requested === currentEntry && previousEntry !== currentEntry) {
        await route.fulfill({ contentType: 'text/javascript', body: `import ${JSON.stringify(`/assets/${previousEntry}`)};` });
      } else if (legacy.has(requested)) await route.fulfill({ path: resolve(assets, requested) });
      else await route.continue();
    });
    return;
  }
  await page.addInitScript(capability => {
    const Socket = window.WebSocket;
    window.WebSocket = class extends Socket {
      constructor(url, protocols) {
        const legacy = new URL(url, location.href);
        legacy.searchParams.delete(capability);
        super(legacy, protocols);
      }
    };
  }, kind === 'frame' ? 'presentationOutlineFrameFocus' : 'presentationOutlineParagraphFocus');
}

function watchPresentation(page, path) {
  const live = { writes: [], focusCommands: [], states: [] };
  page.on('websocket', socket => {
    const url = new URL(socket.url());
    if (url.pathname !== path + '/live') return;
    live.account = url.searchParams.get('account');
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'snapshot') live.snapshot = message;
      if (message.type === 'shared-presentation') {
        live.presentation = message.presentation;
        live.states.push(message.presentation);
      }
    });
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') live.view = message.view;
      if (message.type.startsWith('op')) live.writes.push(message.type);
      if (message.type.includes('outline') && message.type.endsWith('-focus')) live.focusCommands.push(message);
    });
  });
  return live;
}

const joinedInterlude = (kind, capableObserver) => async ({ browser, baseURL, page: owner }, testInfo) => {
  const contexts = await Promise.all([
    browser.newContext({ baseURL, reducedMotion: 'reduce' }),
    browser.newContext({ baseURL, reducedMotion: 'reduce', ...(!capableObserver && previousAssets && { serviceWorkers: 'block' }) }),
  ]);
  try {
    const [reader, observer] = await Promise.all(contexts.map(context => context.newPage()));
    const [, readerEmail, observerEmail] = await Promise.all([
      registerByApi(owner, 'Sacha Animation'), registerByApi(reader, 'Camille Lecture'), registerByApi(observer, 'Dany Observation'),
    ]);
    if (!capableObserver) await useHistoricalClient(observer, baseURL, kind);
    const frame = { id: randomUUID(), type: 'frame', text: 'Introduction', x: -850, y: -350, w: 360, h: 240 };
    const note = { id: randomUUID(), type: kind, x: 700, y: 430, ...(kind === 'frame'
      ? { text: 'Étude en groupe', w: 1400, h: 940 }
      : { text: kind === 'text' ? 'Rappel des décisions' : 'Point de décision', w: 220, h: 110, rotation: 40, rotationActive: true }) };
    const children = kind === 'frame' ? [{ id: randomUUID(), type: 'sticky', text: 'Relire ensemble', x: 780, y: 480,
      w: 190, h: 160, frameParentId: note.id }] : [];
    const center = { x: note.x + note.w / 2, y: note.y + note.h / 2 };
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Présentation commune', objects: [frame, note, ...children] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const url = `/?board=${board.id}`;
    await Promise.all([
      grantByApi(owner, board.id, readerEmail, 'viewer'), grantByApi(owner, board.id, observerEmail, 'viewer'),
    ]);
    expect((await owner.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const scene = async () => {
      const response = await owner.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    };
    const before = await scene();
    const [hosting, reading, observing] = [owner, reader, observer].map(page => watchPresentation(page, path));
    await owner.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([owner, reader, observer].map(page => page.goto(url)));
    await expect.poll(() => hosting.snapshot?.presentationOutlineFocus).toBe(true);
    await expect.poll(() => hosting.snapshot?.presentationOutlineParagraphFocus).toBe(true);
    await expect.poll(() => reading.snapshot?.presentationOutlineParagraphFocus).toBe(true);
    if (kind === 'frame') {
      expect(hosting.snapshot.presentationOutlineFrameFocus).toBe(true);
      expect(reading.snapshot.presentationOutlineFrameFocus).toBe(true);
    }
    const headers = { 'X-MonApp-Account': hosting.account, ...(kind !== 'sticky' && { 'X-MonApp-Outline-Paragraphs': '1' }),
      ...(kind === 'frame' && { 'X-MonApp-Outline-Frames': '1' }) };
    const outlinePath = path + '/presentation-outline';
    const outlineResponse = await owner.request.get(outlinePath, { headers });
    expect(outlineResponse.status()).toBe(200);
    const { outline } = await outlineResponse.json();
    const added = await owner.request.patch(outlinePath, { headers, data: {
      action: 'add', objectId: note.id, observedRevision: before.revision, expectedVersion: outline.version,
      draftScope: hosting.snapshot.draftScope, ...(kind !== 'sticky' && { kind }),
    } });
    expect(added.status()).toBe(200);
    const { outline: pinned } = await added.json();
    await expect.poll(() => observing.view).toMatchObject({ x: 0, y: 0, zoom: 1 });
    const beforeInvitation = observing.view;
    await openFacilitation(owner, 'Lancer une présentation commune');
    await button(reader, 'Rejoindre la présentation').click();
    await button(owner, 'Ouvrir le canevas').click();
    await expect(button(reader, 'Quitter la présentation')).toBeVisible();
    await expect(outlineButton(reader)).toHaveCount(0);
    await outlineButton(owner).click();
    const plan = owner.getByRole('dialog', { name: 'Plan de présentation', exact: true });
    const actions = outlineActionsTrigger(plan, note.text);
    if (kind === 'frame' && hosting.snapshot.presentationOutlineFrameVeil) await expect(actions).toBeVisible();
    else await expect(actions).toHaveCount(0);
    const target = button(plan, `Présenter ${note.text}`);
    await expect(target).toBeVisible();
    if (kind === 'frame') {
      await button(plan, 'Tuiles').click();
      await expect(target.locator('.presentation-outline-area rect')).toHaveCount(children.length);
    }
    if (testInfo.project.name === 'chromium') await owner.screenshot({ path: testInfo.outputPath('plan-pendant-interlude.png') });
    await target.press('Enter');
    await expect(plan).toHaveCount(0);
    await expect.poll(() => reading.presentation?.outlineTarget).toEqual({ id: note.id,
      generation: expect.any(Number), sourceRevision: before.revision, ...(kind !== 'sticky' && { kind }) });
    const command = kind === 'frame' ? 'shared-presentation-outline-frame-focus'
      : kind === 'text' ? 'shared-presentation-outline-paragraph-focus' : 'shared-presentation-outline-focus';
    expect(hosting.focusCommands).toEqual([{ type: command,
      id: reading.presentation.id, step: reading.presentation.step - 1, generation: expect.any(Number), objectId: note.id,
      draftScope: hosting.snapshot.draftScope }]);
    async function cameraError(live, page) {
      const { x, y, width, height } = await freeAreaCenter(page);
      return live.view && Math.hypot(live.view.x + (x - width / 2) / live.view.zoom - center.x,
        live.view.y + (y - height / 2) / live.view.zoom - center.y) * live.view.zoom;
    }
    await expect.poll(() => cameraError(reading, reader)).toBeLessThan(32);
    await expect.poll(() => cameraError(hosting, owner)).toBeLessThan(32);
    if (kind === 'frame') {
      const viewport = await reader.getByTestId('board-canvas').boundingBox();
      expect(note.w * reading.view.zoom).toBeLessThanOrEqual(viewport.width);
      expect(note.h * reading.view.zoom).toBeLessThanOrEqual(viewport.height);
    }
    await expect.poll(() => observing.presentation?.step).toBe(reading.presentation.step);
    expect(observing.presentation.canvas).toBe(true);
    expect(observing.presentation.outlineTarget?.id).toBe(capableObserver ? note.id : undefined);
    expect(observing.view).toEqual(beforeInvitation);
    if (kind === 'sticky') {
      const { id, generation } = pinned.steps[0];
      const renamed = await owner.request.patch(outlinePath, { headers: { ...headers, 'X-MonApp-Outline-Titles': '1' }, data: {
        action: 'rename', objectId: id, generation, text: 'Décision pendant la présentation', expectedTitleVersion: null,
        expectedVersion: pinned.version, observedRevision: before.revision, draftScope: hosting.snapshot.draftScope,
      } });
      expect(renamed.status()).toBe(200);
      expect((await renamed.json()).outline.steps[0].title).toBe('Décision pendant la présentation');
    }
    if (testInfo.project.name === 'chromium') await reader.screenshot({ path: testInfo.outputPath('repere-cadre-en-direct.png') });
    await button(observer, 'Rejoindre la présentation').click();
    if (capableObserver) await expect.poll(() => cameraError(observing, observer)).toBeLessThan(32);
    else {
      await expect(button(observer, 'Quitter la présentation')).toBeVisible();
      expect(observing.snapshot.presentationOutlineFocus).toBe(true);
      if (kind === 'frame') {
        expect(observing.snapshot.presentationOutlineParagraphFocus).toBe(true);
        expect(observing.snapshot.presentationOutlineFrameFocus).toBeUndefined();
      } else expect(observing.snapshot.presentationOutlineParagraphFocus).toBeUndefined();
      expect(observing.view).toEqual(beforeInvitation);
    }
    await button(owner, 'Revenir aux zones').click();
    await expect(reader.getByRole('combobox', { name: 'Zone présentée', exact: true })).toHaveValue(frame.id);
    await expect.poll(() => reading.presentation?.outlineTarget).toBeUndefined();
    expect([hosting.writes, reading.writes, observing.writes]).toEqual([[], [], []]);
    expect(await scene()).toEqual(before);
  } finally { await Promise.all(contexts.map(context => context.close())); }
};

test('only joined participants frame a pinned sticky during the live canvas interlude', joinedInterlude('sticky', true));
test('the live canvas interlude frames a paragraph for capable viewers and stays neutral for legacy viewers', joinedInterlude('text', false));
test('le cadrage de zone montre toute la zone et laisse la caméra des clients précédents intacte', joinedInterlude('frame', false));
test('un lecteur qui rejoint la présentation en cours retrouve la zone entière', joinedInterlude('frame', true));

for (const variant of ['eye', 'tiles', 'unsupported']) {
  const supported = variant !== 'unsupported';
  const title = variant === 'eye' ? "L’œil du Plan couvre la zone dès son affichage en présentation"
    : variant === 'tiles' ? 'les tuiles conservent la commande de projection sous voile dans leur menu'
      : 'le Plan conserve ses commandes quand la capacité voilée est absente';
  test(title, async ({ browser, baseURL, page: owner }, testInfo) => {
    const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
    try {
      const reader = await context.newPage();
      const [, readerEmail] = await Promise.all([
        registerByApi(owner, 'Sacha Animation'), registerByApi(reader, 'Camille Lecture'),
      ]);
      const intro = { id: randomUUID(), type: 'frame', text: 'Introduction', x: -420, y: -140, w: 360, h: 240 };
      const target = { ...intro, id: randomUUID(), text: 'Résultats de l’atelier', x: 180 };
      const imported = await owner.request.post('/api/boards/import', {
        data: { name: 'Présentation des résultats', objects: [intro, target] },
      });
      expect(imported.status()).toBe(201);
      const { board } = await imported.json();
      const path = `/api/boards/${board.id}`;
      const url = `/?board=${board.id}`;
      await grantByApi(owner, board.id, readerEmail, 'viewer');
      if (!supported) await owner.addInitScript(() => {
        const Socket = window.WebSocket;
        window.WebSocket = class extends Socket {
          constructor(url, protocols) {
            const legacy = new URL(url, location.href);
            legacy.searchParams.delete('presentationOutlineFrameVeil');
            super(legacy, protocols);
          }
        };
      });
      const hosting = watchPresentation(owner, path);
      const reading = watchPresentation(reader, path);
      await owner.emulateMedia({ reducedMotion: 'reduce' });
      await Promise.all([owner.goto(url), reader.goto(url)]);
      await expect.poll(() => hosting.snapshot?.presentationOutlineFrameFocus).toBe(true);
      expect(hosting.snapshot.presentationOutlineFrameVeil).toBe(supported ? true : undefined);
      const scene = async () => {
        const response = await owner.request.get(path);
        expect(response.ok()).toBe(true);
        const { revision, objects } = await response.json();
        return { revision, objects };
      };
      const before = await scene();
      const headers = { 'X-MonApp-Account': hosting.account, 'X-MonApp-Outline-Paragraphs': '1', 'X-MonApp-Outline-Frames': '1' };
      const planPath = path + '/presentation-outline';
      const planResponse = await owner.request.get(planPath, { headers });
      expect(planResponse.ok()).toBe(true);
      const { outline } = await planResponse.json();
      const pinned = await owner.request.patch(planPath, { headers, data: {
        action: 'add', kind: 'frame', objectId: target.id, observedRevision: before.revision,
        expectedVersion: outline.version, draftScope: hosting.snapshot.draftScope,
      } });
      expect(pinned.ok()).toBe(true);
      if (variant === 'eye') {
        await button(owner, 'Options du tableau').click();
        const views = await showBoardOptionsGroup(owner, 'Vues et présentation');
        await outlineButton(views).click();
        const ordinaryPlan = presentationOutlinePanel(owner);
        await expect(button(ordinaryPlan, `Cadrer ${target.text}`)).toBeVisible();
        await expect(button(ordinaryPlan, `Présenter ${target.text} sous voile`)).toHaveCount(0);
        await button(ordinaryPlan, 'Fermer le volet').click();
      }

      await openFacilitation(owner, 'Lancer une présentation commune');
      await button(reader, 'Rejoindre la présentation').click();
      await button(owner, 'Ouvrir le canevas').click();
      await outlineButton(owner).click();
      const plan = owner.getByRole('dialog', { name: 'Plan de présentation', exact: true });
      await expect(button(plan, `Présenter ${target.text}`)).toBeVisible();
      const actions = outlineActionsTrigger(plan, target.text);
      const eye = button(plan, `Présenter ${target.text} sous voile`);
      const scope = plan.getByText('Le voile concerne uniquement les personnes qui suivent la présentation commune.', { exact: true });
      if (!supported) {
        await expect(actions).toHaveCount(0);
        await expect(eye).toHaveCount(0);
        await expect(scope).toHaveCount(0);
        await expect.poll(() => reading.presentation?.canvas).toBe(true);
        return;
      }

      const step = hosting.presentation.step;
      const last = reading.states.length;
      await expect(scope).toBeVisible();
      if (variant === 'eye') {
        await expect(eye).toBeVisible();
        await expect(eye).toHaveAttribute('title', 'Présenter sous voile dans la projection commune');
        await eye.focus();
        await expect(eye).toBeFocused();
        await eye.press('Enter');
      } else {
        await button(plan, 'Tuiles').click();
        await expect(eye).toHaveCount(0);
        await actions.press('Enter');
        const menu = owner.getByRole('menu', { name: `Actions pour ${target.text}`, exact: true });
        const cover = menu.getByRole('menuitem', { name: 'Présenter sous voile', exact: true });
        await expect(cover).toBeFocused();
        await cover.press('Enter');
      }

      const readerCanvas = reader.locator('.canvas-area');
      await expect(readerCanvas).toHaveAttribute('data-projection-veiled', 'true');
      await expect.poll(() => reading.presentation).toMatchObject({ frameId: target.id, step: step + 1, veiled: true });
      const transitions = reading.states.slice(last).filter(state => state?.frameId === target.id);
      expect(transitions.length).toBeGreaterThan(0);
      expect(transitions.every(state => state.veiled && state.canvas !== true && state.outlineTarget === undefined)).toBe(true);
      await expect(plan).toHaveCount(0);
      await expect(reader.locator('.presentation__veil')).toHaveText('Projection en pause.');
      if (testInfo.project.name === 'chromium') await owner.screenshot({ path: testInfo.outputPath('zone-sous-voile.png') });

      const veil = button(owner, 'Voile de projection');
      await expect(veil).toHaveAttribute('aria-pressed', 'true');
      await veil.click();
      await expect(reader.getByRole('combobox', { name: 'Zone présentée', exact: true })).toHaveValue(target.id);
      await expect.poll(() => reading.presentation?.veiled).toBeUndefined();
      await expect(reader.locator('.presentation__veil')).toHaveCount(0);
      expect([hosting.writes, reading.writes]).toEqual([[], []]);
      expect(await scene()).toEqual(before);
    } finally { await context.close(); }
  });
}
