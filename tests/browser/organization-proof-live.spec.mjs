import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi, openBoardSearch, showObjectProperties } from './support.mjs';

for (const clock of ['monotonic', 'wall', 'clipboard', null]) {
  const name = clock === 'clipboard' ? 'copy refuses an expired organization proof before the timer runs'
    : clock ? 'a protected scene expires by the ' + clock + ' clock without a server closure' : 'a personal scene remains editable offline';
  test(name, async ({ context, page }) => {
    await registerByApi(page, 'Recette tableau hors ligne');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const marker = 'Note locale de recette';
    const note = { id: randomUUID(), type: 'sticky', text: marker, x: 40, y: 60, w: 180, h: 100 };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Tableau de recette', objects: [note] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();

    const budget = 30_000;
    const livePath = '/api/boards/' + board.id + '/live';
    let forwarding;
    let liveSnapshot;
    let networkLost = false;
    if (clock) {
      // The socket budget and browser clocks are controlled here. The real key endpoint is exercised in the OIDC scenario.
      await page.addInitScript(({ userId, boardId, organizationId, key, budget }) => {
        const fetchNetwork = window.fetch.bind(window);
        window.fetch = (input, init) => {
          const url = new URL(String(input), location.origin);
          if (url.origin === location.origin && url.pathname === '/api/auth/oidc/config') {
            return Promise.resolve(Response.json({ enabled: true, linked: true }));
          }
          if (window.denials !== undefined && url.pathname === '/api/boards/' + boardId) {
            window.denials++;
            return Promise.resolve(Response.json({ code: 'organization_sso_required', error: 'Preuve requise' }, { status: 403 }));
          }
          if (url.origin === location.origin && url.pathname === '/api/boards/' + boardId + '/local-data-key') {
            const { purpose, draftScope } = JSON.parse(init.body);
            if (purpose === 'outbox' && new Headers(init.headers).get('X-Canevif-Account') === userId) {
              return Promise.resolve(Response.json({ mode: 'sso', userId, boardId, organizationId, purpose, draftScope,
                keyId: 'clock-test-board-key', key, leaseMs: budget }));
            }
          }
          return fetchNetwork(input, init);
        };
      }, { userId: user.id, boardId: board.id, organizationId: randomUUID(), key: Buffer.alloc(32, 13).toString('base64url'), budget });
    }
    await page.routeWebSocket(url => url.pathname === livePath, route => {
      if (networkLost) return;
      forwarding = route;
      const upstream = route.connectToServer();
      upstream.onMessage(message => {
        const data = JSON.parse(String(message));
        if (data.type !== 'snapshot') return route.send(message);
        liveSnapshot = clock ? { ...data, organizationProofRemainingMs: budget } : data;
        route.send(JSON.stringify(liveSnapshot));
      });
    });


    await page.clock.install();
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(page.getByTestId('board-canvas')).toBeVisible();
    if (clock === 'clipboard') {
      await page.getByTestId('board-canvas').dblclick({ position: { x: 225, y: 170 } });
      const editor = page.getByTestId('canvas-text-editor');
      await editor.fill(marker);
      const result = await editor.evaluate((input, duration) => {
        input.select();
        const now = Date.now;
        const data = new DataTransfer();
        const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'clipboardData', { value: data });
        try {
          Date.now = () => now() + duration * 2;
          input.dispatchEvent(event);
          return { prevented: event.defaultPrevented, types: data.types };
        } finally { Date.now = now; }
      }, budget);
      expect(result).toEqual({ prevented: true, types: [] });
      await expect(page.getByRole('heading', { name: 'Vérifier l’identité d’organisation', exact: true })).toBeVisible();
      return;
    }
    const noteButton = page.locator('.outline-list').getByRole('button', { name: marker + ' Post-it', exact: true });
    await openBoardSearch(page);
    await noteButton.click();
    await showObjectProperties(page);
    const input = page.getByRole('textbox', { name: 'Texte', exact: true });
    await expect(input).toHaveValue(marker);

    if (clock) {
      // A later snapshot that repeats a longer budget must not extend the first deadline.
      forwarding.send(JSON.stringify({ ...liveSnapshot, organizationProofRemainingMs: budget * 4 }));
    }
    await context.setOffline(true);
    networkLost = true;
    await forwarding.close({ code: 4001, reason: 'Lien de recette interrompu' });
    await expect(page.locator('#connection-status')).toContainText('Hors ligne');
    await input.fill('Saisie locale confidentielle');
    await expect(input).toHaveValue('Saisie locale confidentielle');

    const wall = await page.evaluate(() => Date.now());
    if (clock === 'wall') {
      await page.clock.setSystemTime(new Date(wall + budget * 2));
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    } else {
      await page.clock.setSystemTime(new Date(wall - budget * 4));
      await page.clock.fastForward(budget + 500);
    }

    if (clock) {
      await expect(page.getByRole('heading', { name: 'Vérifier l’identité d’organisation', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Continuer vers mon organisation', exact: true })).toBeVisible();
      await expect(page.getByTestId('board-canvas')).toHaveCount(0);
      await expect(input).toHaveCount(0);
      // Le contenu protégé ne se montre plus, la saisie comprise ; sa perte se dit.
      await expect(page.getByText('Un texte que vous écriviez n’a pas été enregistré.')).toBeVisible();
      await expect(page.getByText('Saisie locale confidentielle')).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp('\\?board=' + board.id + '$'));
      await context.setOffline(false);
      // Une annonce ne prouve rien : le serveur refuse encore, le texte reste caché.
      await page.evaluate(() => { window.denials = 0; });
      const announce = () => page.evaluate(account => { (window.annonce ??= new BroadcastChannel('canevif-identity')).postMessage({ accountId: account, proven: true }); }, user.id);
      await announce();
      await expect.poll(() => page.evaluate(() => window.denials)).toBeGreaterThan(0);
      await expect(page.getByText('Un texte que vous écriviez n’a pas été enregistré.')).toBeVisible();
      await expect(page.getByText('Saisie locale confidentielle')).toHaveCount(0);
      // La page ne se vide pas : la vérification s’ouvre à part.
      const request = page.waitForRequest(item => new URL(item.url()).pathname === '/api/auth/oidc/verify');
      const popup = page.waitForEvent('popup');
      await page.getByRole('button', { name: 'Continuer vers mon organisation', exact: true }).click();
      expect(await (await request).headerValue('x-canevif-account')).toBe(user.id);
      await popup;
      // Aucune organisation n’est réglée ici : l’onglet se referme, le texte attend toujours.
      await expect(page.getByRole('alert').filter({ hasText: 'La connexion avec votre organisation est indisponible.' })).toBeVisible();
      await expect.poll(() => context.pages().length).toBe(1);
      // Onglet refusé par le navigateur : continuer ici reste possible, en le sachant.
      await page.evaluate(() => { window.open = () => null; });
      await page.getByRole('button', { name: 'Continuer vers mon organisation', exact: true }).click();
      await expect(page.getByText('Le navigateur a refusé d’ouvrir un onglet.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Oublier ce texte', exact: true })).toBeVisible();
      await page.evaluate(() => { delete window.denials; });
      networkLost = false;
      await announce();
      await expect(page.getByTestId('board-canvas')).toBeVisible();
      await expect(page.locator('body')).toContainText('Saisie locale confidentielle');
    } else {
      await expect(page.getByTestId('board-canvas')).toBeVisible();
      await expect(input).toHaveValue('Saisie locale confidentielle');
      await expect(page.locator('#board-app')).toBeVisible();
    }
  });
}
