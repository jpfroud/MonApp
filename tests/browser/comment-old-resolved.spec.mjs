import { expect, test } from '@playwright/test';
import { button, panel, viewport, workshop } from './comment-support.mjs';

const unread = view => panel(view).locator('.comment-thread__unread');

test('un vieux fil résolu ne paraît pas « Non lu » après la mise à jour, une réponse neuve si', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    await page.setViewportSize(viewport);
    const other = await context.newPage();
    const room = await workshop(page, [{ view: other, name: 'Alex Nguyen', role: 'editor' }]);
    const old = await room.post(other, { text: 'Vieux sujet', objectId: room.note.id });
    expect((await page.request.patch(`${room.path}/comments/${old.id}`, { data: { resolved: true } })).ok()).toBe(true);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    // Ce que ce navigateur gardait avant la 1.0.5 : première ouverture d’avant ce fil, jamais ouvert ensuite.
    await page.goto('/');
    await page.evaluate(([key, value]) => { if (!localStorage.getItem(key)) localStorage.setItem(key, value); },
      [`canevif:comment-reads:${user.id}:${room.id}`, JSON.stringify({ since: '2026-01-01T00:00:00.000Z', read: {}, unread: [] })]);
    await room.open(page);
    await button(page, 'Commentaires').click();
    await panel(page).getByRole('tab', { name: /^Résolus 1/u }).click();
    await expect(panel(page)).toContainText('Vieux sujet');
    await expect(unread(page)).toHaveCount(0);
    await room.post(other, { text: 'Encore une question', parentId: old.id });
    await expect(unread(page)).toHaveCount(1);
    // Reçue et non lue, elle le reste après un rechargement : la reprise n’a lieu qu’une fois.
    await page.reload();
    await button(page, 'Commentaires').click();
    await panel(page).getByRole('tab', { name: /^Résolus 1/u }).click();
    await expect(unread(page)).toHaveCount(1);
  } finally { await context.close(); }
});
