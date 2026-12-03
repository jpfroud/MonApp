import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const workshop = page => page.getByRole('complementary', { name: 'Atelier', exact: true });
const globalTimer = page => page.getByRole('timer', { name: 'Temps restant de l’atelier' });
const frozen = page => page.locator('.workshop-live-timer[data-paused="true"]');

test('viewers see the same paused timer during presentation, clock advance and reconnection', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  const control = await page.context().newPage();
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Alix Animation'), registerByApi(reader, 'Camille Lecture')]);
    const frame = { id: randomUUID(), type: 'frame', text: 'Consigne', x: 0, y: 0, w: 420, h: 270 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Minuteur de présentation', objects: [frame] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const url = '/?board=' + board.id;
    await Promise.all([page, reader, control].map(view => view.goto(url)));
    for (const view of [page, reader, control]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await Promise.all([reader.clock.install(), control.clock.install()]);
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Lancer une présentation commune').click();
    await button(reader, 'Rejoindre la présentation').click();
    const shownFrame = reader.getByRole('combobox', { name: 'Cadre présenté', exact: true });
    await expect(shownFrame).toHaveValue(frame.id);
    await button(control, 'Atelier').click();
    await workshop(control).getByLabel('Durée (en secondes)', { exact: true }).fill('90');
    await button(workshop(control), 'Démarrer le minuteur').click();
    await expect(globalTimer(reader)).toBeVisible();

    const post = (label, action) => Promise.all([
      control.waitForResponse(response => new URL(response.url()).pathname === `/api/boards/${board.id}/workshop`
        && response.request().method() === 'POST' && response.request().postDataJSON()?.action === action),
      button(workshop(control), label).click(),
    ]).then(([response]) => response);
    const pause = await post('Mettre le minuteur en pause', 'timer-pause');
    expect(pause.status()).toBe(200);
    expect(pause.request().postDataJSON()).toMatchObject({ action: 'timer-pause', expectedTimerToken: expect.stringMatching(/^[a-f0-9]{32}$/u) });
    const { timer } = await pause.json();
    expect(timer.endsAt).toBeNull();
    expect(timer.pausedRemainingMs).toBeGreaterThan(0);
    const pausedSeconds = Math.ceil(timer.pausedRemainingMs / 1000);
    await expect(frozen(reader)).toBeVisible();
    await expect(globalTimer(reader)).toHaveAttribute('datetime', `PT${pausedSeconds}S`);
    await reader.clock.fastForward(120_000);
    await expect(globalTimer(reader)).toHaveAttribute('datetime', `PT${pausedSeconds}S`);
    await expect(shownFrame).toHaveValue(frame.id);

    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await button(reader, 'Rejoindre la présentation').click();
    await expect(shownFrame).toHaveValue(frame.id);
    await expect(globalTimer(reader)).toHaveAttribute('datetime', `PT${pausedSeconds}S`);
    await expect(frozen(reader)).toBeVisible();
    const workshopTimer = workshop(control).getByRole('timer', { name: 'Temps restant', exact: true });
    await control.clock.fastForward(120_000);
    await expect(workshopTimer).toHaveAttribute('datetime', `PT${pausedSeconds}S`);
    const painted = await workshopTimer.evaluateHandle(node => {
      const samples = [];
      const record = () => {
        if (samples.length < 60) samples.push(node.getAttribute('datetime'));
      };
      const observer = new MutationObserver(record);
      observer.observe(node, { attributes: true, attributeFilter: ['datetime'] });
      return { samples, disconnect: () => observer.disconnect() };
    });
    try {
      const resume = await post('Reprendre le minuteur', 'timer-resume');
      expect(resume.status()).toBe(200);
      expect(resume.request().postDataJSON()).toEqual({ action: 'timer-resume', expectedPauseToken: timer.pauseToken });
      await expect(button(workshop(control), 'Mettre le minuteur en pause')).toBeVisible();
      const samples = await painted.evaluate(({ samples }) => samples);
      expect(samples.every(value => Number(value?.match(/\d+/u)?.[0]) <= pausedSeconds)).toBe(true);
    } finally {
      await painted.evaluate(({ disconnect }) => disconnect());
      await painted.dispose();
    }
    await expect(frozen(reader)).toHaveCount(0);
    await expect(globalTimer(reader)).toBeVisible();
    await expect(shownFrame).toHaveValue(frame.id);
    await reader.clock.fastForward(3000);
    await expect.poll(async () => Number((await globalTimer(reader).getAttribute('datetime'))?.match(/\d+/u)?.[0]))
      .toBeLessThan(pausedSeconds);
    await button(workshop(control), 'Arrêter le minuteur').click();
    await expect(globalTimer(reader)).toHaveCount(0);
    const response = await reader.request.get(`/api/boards/${board.id}`);
    expect((await response.json()).revision).toBe(0);
  } finally { await Promise.all([control.close(), context.close()]); }
});

test('a late poll for the same timer keeps an expired countdown at zero', async ({ page }) => {
  await registerByApi(page, 'Alix Horloge');
  const response = await page.request.post('/api/boards', { data: { name: 'Horloge monotone' } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.clock.install();
  await button(page, 'Atelier').click();
  const panel = workshop(page);
  await panel.getByLabel('Durée (en secondes)', { exact: true }).fill('30');
  await button(panel, 'Démarrer le minuteur').click();
  const timer = panel.getByRole('timer', { name: 'Temps restant', exact: true });
  await expect(timer).toBeVisible();
  await page.clock.fastForward(26_000);
  await expect(timer).toHaveAttribute('datetime', /^PT[1-5]S$/u);

  const path = '/api/boards/' + board.id + '/workshop';
  const matches = url => url.pathname === path && url.searchParams.get('timerPause') === '1';
  const polled = Promise.withResolvers();
  const held = Promise.withResolvers();
  let activeRequest;
  const handler = async route => {
    if (route.request().method() !== 'GET' || activeRequest) return route.continue();
    activeRequest = route.request();
    try {
      const sample = await route.fetch();
      const { timer } = await sample.json();
      polled.resolve({ status: sample.status(), timer });
      await held.promise;
      await route.fulfill({ response: sample });
    } catch (error) {
      polled.reject(error);
    }
  };
  await page.route(matches, handler);
  try {
    await page.evaluate(() => dispatchEvent(new Event('online')));
    await page.clock.runFor(1_600);
    const sample = await Promise.race([
      polled.promise,
      new Promise((_, reject) => AbortSignal.timeout(6_000).addEventListener('abort', () => reject(new Error('No workshop poll to delay.')), { once: true })),
    ]);
    expect(sample.status).toBe(200);
    expect(sample.timer.endsAt).toBeGreaterThan(sample.timer.serverNow + 5_000);
    await page.clock.fastForward(4_000);
    await expect(timer).toHaveAttribute('datetime', 'PT0S');
    const delivered = page.waitForResponse(item => item.request() === activeRequest, { timeout: 5000 });
    held.resolve();
    expect((await delivered).status()).toBe(200);
    await page.clock.runFor(400);
    await expect(timer).toHaveAttribute('datetime', 'PT0S');
  } finally {
    held.resolve();
    await page.unroute(matches, handler);
  }
});
