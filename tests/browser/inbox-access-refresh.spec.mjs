import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

test('the inbox clears stale excerpts when paging or updating finds access changed', async ({ page }) => {
  await registerByApi(page, 'Loïc, activité');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const item = (snippet) => ({
    id: randomUUID(), boardId: randomUUID(), boardName: 'Recette activité',
    kind: 'mention', commentId: randomUUID(), objectId: null,
    authorName: 'Clara', snippet, createdAt: new Date().toISOString(), read: false,
  });
  const first = item('Extrait du périmètre précédent');
  const current = item('Extrait après actualisation');
  let phase = 'first';
  let cursorDenied = false;
  let writeDenied = false;
  const pins = [];
  await page.route(/\/api\/notifications(?:\?|\/|$)/u, async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === '/api/notifications/preferences') return route.continue();
    pins.push(req.headers()['x-canevif-account']);
    if (url.searchParams.has('cursor')) {
      cursorDenied = true;
      phase = 'second';
      return route.fulfill({ status: 409, json: { code: 'notification_cursor_changed', message: 'Actualisez l’activité.' } });
    }
    if (req.method() === 'PATCH') {
      writeDenied = true;
      phase = 'empty';
      return route.fulfill({ status: 404, json: { code: 'notification_not_found', message: 'Notification introuvable.' } });
    }
    const notifications = phase === 'first' ? [first] : phase === 'second' ? [current] : [];
    return route.fulfill({ json: { notifications, unreadCount: notifications.length,
      nextCursor: phase === 'first' ? 'recette-curseur' : null } });
  });

  await page.goto('/');
  const activity = page.getByRole('button', { name: /^Activité/ });
  await expect(activity).toHaveAccessibleName('Activité : 1 notification non lue');
  await activity.click();
  const inbox = page.getByRole('dialog', { name: 'Activité' });
  await expect(inbox.getByText(first.snippet)).toBeVisible();
  await inbox.getByRole('button', { name: 'Afficher la suite' }).click();
  await expect(inbox.getByText(current.snippet)).toBeVisible();
  await expect(inbox.getByText(first.snippet)).toHaveCount(0);
  expect(cursorDenied).toBe(true);

  await inbox.getByRole('button', { name: 'Marquer comme lue la notification de Clara' }).click();
  await expect(inbox.getByText('Vous n’avez aucune notification.')).toBeVisible();
  await expect(inbox.getByText(current.snippet)).toHaveCount(0);
  await expect(activity).toHaveAccessibleName('Activité');
  expect(writeDenied).toBe(true);
  expect(pins.length).toBeGreaterThanOrEqual(5);
  expect(new Set(pins)).toEqual(new Set([user.id]));
});
