import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

/** Vu à la main : chacun voyait sa pastille d’une couleur, et les autres la lui voyaient d’une autre. */
const color = (page, name) => page.locator('.presence-avatar', { has: page.locator(`[data-initials="${name}"]`) }).locator('.avatar')
  .evaluate(avatar => getComputedStyle(avatar).backgroundColor);

test('each person sees their own avatar in the colour the others see', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    await registerByApi(page, 'Nora');
    const email = await registerByApi(other, 'Lou');
    const created = await page.request.post('/api/boards/import', { data: { name: 'Couleurs', objects: [] } });
    const { board } = await created.json();
    await grantByApi(page, board.id, email, 'editor');
    for (const view of [page, other]) {
      await view.goto(`/?board=${board.id}`);
      await expect(view.locator('.presence-avatar')).toHaveCount(view === page ? 1 : 2);
    }
    await expect(page.locator('.presence-avatar')).toHaveCount(2);
    for (const initials of ['N', 'L']) await expect.poll(async () => await color(page, initials) === await color(other, initials)).toBe(true);
    expect(await color(page, 'N')).not.toBe(await color(page, 'L'));
    const account = view => view.locator('.account-button .avatar').evaluate(avatar => getComputedStyle(avatar).backgroundColor);
    expect(await account(other)).toBe(await color(page, 'L'));
  } finally { await context.close(); }
});
