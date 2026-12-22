import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const people = view => view.getByRole('complementary', { name: 'Personnes', exact: true });
const ownMenu = view => view.getByRole('menu', { name: 'Vos options de présence', exact: true });
const status = (view, text) => view.getByRole('status').filter({ hasText: text });
const zoom = view => view.locator('.zoom-percent');

test.use({ screenshot: 'off' });

async function expectAccessible(view) {
  const { violations } = await new AxeBuilder({ page: view }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
}

/** Un tableau d’« Anne Pilote » ouvert par chaque personne invitée dans son propre contexte. */
async function openTogether({ page, browser, baseURL }, guests, options = {}) {
  const contexts = [];
  const close = () => Promise.all(contexts.map(context => context.close()));
  try {
    await registerByApi(page, 'Anne Pilote');
    const id = await createBoardByApi(page, 'Atelier guidé');
    const views = [];
    for (const [name, role] of guests) {
      const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', locale: 'fr-FR', ...options });
      contexts.push(context);
      const view = await context.newPage();
      await grantByApi(page, id, await registerByApi(view, name), role);
      views.push(view);
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const view of [page, ...views]) {
      await view.goto(`/?board=${id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }
    return { id, views, contexts, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function chooseOwn(view, name, item, role = 'menuitem') {
  await button(view, `${name} (vous)`).click();
  await ownMenu(view).getByRole(role, { name: item, exact: true }).click();
  await expect(ownMenu(view)).toHaveCount(0);
}

test('le volet Personnes montre qui est là, le rôle de chacun et laisse le tableau utilisable', async ({ page, browser, baseURL, browserName }) => {
  const room = await openTogether({ page, browser, baseURL }, [['Émile Relecteur', 'editor'], ['Zoé Absente', 'commenter']]);
  try {
    const [emile] = room.views;
    await room.contexts[1].close();
    await expect(button(page, 'Zoé Absente')).toHaveCount(0);
    const trigger = button(page.getByRole('banner'), 'Personnes');
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-pressed', 'true');
    const panel = people(page);
    const [online, offline] = ['En ligne', 'Hors ligne'].map(name => panel.getByRole('region', { name, exact: true }));
    await expect(online.getByRole('listitem')).toHaveText([/Anne Pilote \(vous\)Propriétaire/u, /Émile RelecteurÉditeur/u]);
    await expect(offline.getByRole('listitem')).toHaveText([/Zoé AbsenteCommentateur/u]);
    await expect(panel).not.toContainText('@');

    const zoe = offline.getByRole('button', { name: /Zoé Absente/u });
    await zoe.click();
    await expect(zoe).toHaveAttribute('aria-expanded', 'true');
    await expect(offline).toContainText('Peut voir et commenter');
    await expect(button(offline, 'Suivre sa vue')).toHaveCount(0);
    await online.getByRole('button', { name: /Émile Relecteur/u }).click();
    await expect(zoe).toHaveAttribute('aria-expanded', 'false');
    await button(online, 'Suivre sa vue').click();
    await expect(status(page, 'Vous suivez Émile Relecteur')).toBeVisible();
    await expect(online.getByRole('button', { name: /Émile Relecteur/u })).toContainText('vous suivez sa vue');
    await expect(status(emile, 'Anne Pilote suit votre vue')).toBeVisible();
    await expect(button(emile, 'Prendre la main'), 'guider reste réservé à la personne qui anime').toHaveCount(0);
    if (browserName === 'chromium') await expectAccessible(page);
    await button(online, 'Arrêter de suivre').click();
    await expect(status(emile, 'suit votre vue')).toHaveCount(0);

    await page.getByTestId('board-canvas').click({ position: { x: 300, y: 400 } });
    await expect(panel, 'un clic sur le tableau garde le volet').toBeVisible();
    await button(online, 'Gérer les accès').click();
    await expect(page.getByRole('dialog', { name: /Partager/u })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeVisible();
    await trigger.click();
    await expect(panel).toHaveCount(0);
  } finally { await room.close(); }
});

test('proposer, rassembler, prendre la main puis libérer', async ({ page, browser, baseURL, browserName }) => {
  const room = await openTogether({ page, browser, baseURL }, [['Émile Relecteur', 'editor'], ['Lila Lectrice', 'viewer']]);
  try {
    const [emile, lila] = room.views;
    await button(emile, 'Émile Relecteur (vous)').click();
    await expect(ownMenu(emile).getByRole('menuitem', { name: 'Rassembler les participants ici' })).toHaveCount(0);
    await expect(ownMenu(emile).getByRole('menuitemcheckbox', { name: /Masquer les curseurs/u })).toHaveCount(0);
    await ownMenu(emile).getByRole('menuitem', { name: 'Demander à être suivi', exact: true }).click();
    for (const view of [page, lila]) await expect(status(view, 'Émile Relecteur vous propose de suivre sa vue.')).toBeVisible();
    await button(page, 'Ignorer la proposition').click();
    await expect(status(page, 'vous propose de suivre')).toHaveCount(0);
    await button(lila, 'Suivre').click();
    await expect(status(emile, 'Lila Lectrice suit votre vue')).toBeVisible();
    await button(emile, 'Libérer les personnes qui suivent votre vue').click();
    await expect(status(lila, 'Vous suivez Émile Relecteur')).toHaveCount(0);
    await expect(status(lila, 'Émile Relecteur vous a rendu votre navigation.')).toBeVisible();
    await expect(status(emile, 'suit votre vue')).toHaveCount(0);

    await chooseOwn(page, 'Anne Pilote', 'Rassembler les participants ici');
    for (const view of [emile, lila]) await expect(status(view, 'Vous suivez Anne Pilote')).toBeVisible();
    await expect(status(page, 'Émile Relecteur et Lila Lectrice suivent votre vue')).toBeVisible();
    await button(page, 'Augmenter le zoom').click();
    await expect(zoom(page)).not.toHaveText('100 %');
    const [first] = await zoom(page).allInnerTexts();
    for (const view of [emile, lila]) await expect(zoom(view)).toHaveText(first);

    await button(page, 'Prendre la main').click();
    for (const view of [emile, lila]) await expect(status(view, 'Anne Pilote guide votre vue')).toBeVisible();
    if (browserName === 'chromium') for (const view of [page, lila]) await expectAccessible(view);
    const seen = await lila.evaluateHandle(() => {
      const label = document.querySelector('.zoom-percent');
      const values = [label.textContent];
      new MutationObserver(() => values.push(label.textContent)).observe(label, { childList: true, characterData: true, subtree: true });
      return values;
    });
    const canvas = lila.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    await lila.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
    await lila.keyboard.down('Control');
    await lila.mouse.wheel(0, -400);
    await lila.keyboard.up('Control');
    await button(lila, 'Réduire le zoom').click();
    await canvas.press('Control+0');
    await button(lila, 'Anne Pilote').click();
    await expect(lila.getByRole('menu', { name: 'Options pour Anne Pilote' }).getByRole('menuitem', { name: 'Arrêter de suivre Anne Pilote', exact: true })).toBeDisabled();
    await lila.keyboard.press('Escape');
    await button(page, 'Augmenter le zoom').click();
    await expect(zoom(page)).not.toHaveText(first);
    const [second] = await zoom(page).allInnerTexts();
    await expect(zoom(lila)).toHaveText(second);
    expect([...new Set(await seen.jsonValue())], 'aucun geste ne déplace une vue guidée').toEqual([first, second]);
    await expect(status(lila, 'Anne Pilote guide votre vue')).toBeVisible();

    await button(page, 'Rendre la main').click();
    await expect(status(lila, 'Vous suivez Anne Pilote')).toBeVisible();
    await button(lila, 'Réduire le zoom').click();
    await expect(status(lila, 'Vous suivez Anne Pilote'), 'naviguer arrête de suivre').toHaveCount(0);
    await expect(status(page, 'Émile Relecteur suit votre vue')).toBeVisible();

    await button(page, 'Prendre la main').click();
    await expect(status(emile, 'Anne Pilote guide votre vue')).toBeVisible();
    await button(page, 'Libérer les personnes qui suivent votre vue').click();
    await expect(status(emile, 'Anne Pilote vous a rendu votre navigation.')).toBeVisible();
    await button(emile, 'Anne Pilote').click();
    await expect(status(emile, 'Vous suivez Anne Pilote'), 'une retenue finie ne revient pas').toBeVisible();
    await button(emile, 'Arrêter de suivre Anne Pilote').click();
    await expect(status(page, 'suit votre vue')).toHaveCount(0);
  } finally { await room.close(); }
});

test('la personne qui anime masque les curseurs des autres, puis les rend', async ({ page, browser, baseURL }) => {
  const room = await openTogether({ page, browser, baseURL }, [['Émile Relecteur', 'editor']]);
  try {
    const [emile] = room.views;
    const hidden = 'Masquer les curseurs des participants';
    const own = view => ownMenu(view).getByRole('menuitemcheckbox', { name: /^(Partager mon curseur|Curseur masqué)/u });
    await chooseOwn(page, 'Anne Pilote', hidden, 'menuitemcheckbox');
    await button(page, 'Anne Pilote (vous)').click();
    await expect(ownMenu(page).getByRole('menuitemcheckbox', { name: hidden, exact: true })).toBeChecked();
    await expect(own(page), 'son propre curseur reste partagé').toBeChecked();
    await page.keyboard.press('Escape');
    await button(emile, 'Émile Relecteur (vous)').click();
    await expect(own(emile)).toHaveAccessibleName('Curseur masqué par l’animation');
    await expect(own(emile)).toBeDisabled();
    await emile.keyboard.press('Escape');
    await chooseOwn(page, 'Anne Pilote', hidden, 'menuitemcheckbox');
    await button(emile, 'Émile Relecteur (vous)').click();
    await expect(own(emile)).toHaveAccessibleName('Partager mon curseur');
    await expect(own(emile)).toBeChecked();
  } finally { await room.close(); }
});

test('au survol, au clavier et au téléphone, chaque avatar mène aux mêmes options', async ({ page, browser, baseURL }) => {
  const room = await openTogether({ page, browser, baseURL }, [['Émile Relecteur', 'editor'], ['Lila Lectrice', 'viewer']],
    { viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const [emile] = room.views;
    const avatar = button(page, 'Émile Relecteur');
    const options = page.getByRole('menu', { name: 'Options pour Émile Relecteur', exact: true });
    const canvas = page.getByTestId('board-canvas');
    await canvas.focus();
    await avatar.hover();
    await expect(options).toBeVisible();
    await expect(canvas, 'le survol ne prend pas le clavier').toBeFocused();
    await options.getByRole('menuitem', { name: 'Suivre Émile Relecteur', exact: true }).hover();
    await page.mouse.move(700, 300);
    await expect(options).toHaveCount(0);
    await avatar.click({ button: 'right' });
    await options.getByRole('menuitem', { name: 'Amener Émile Relecteur ici', exact: true }).click();
    await expect(status(emile, 'Vous suivez Anne Pilote')).toBeVisible();

    const more = button(emile, '3 participants en ligne');
    await more.tap();
    const panel = people(emile);
    await panel.getByRole('button', { name: /Anne Pilote/u }).tap();
    await button(panel, 'Arrêter de suivre').tap();
    await expect(status(emile, 'Vous suivez Anne Pilote')).toHaveCount(0);
    await expect(panel, 'au téléphone, le volet rend la place au tableau').toHaveCount(0);
    const touches = await emile.evaluate(() => [...document.querySelectorAll('.board-presence button')].map(node => node.getBoundingClientRect().height));
    expect(Math.min(...touches)).toBeGreaterThanOrEqual(36);
    await more.tap();
    await button(panel, 'Demander à être suivi').tap();
    await expect(status(page, 'Émile Relecteur vous propose de suivre sa vue.')).toBeVisible();
  } finally { await room.close(); }
});

test('un mode privé arrête les suivis, et le volet dit pourquoi', async ({ page, browser, baseURL }) => {
  const room = await openTogether({ page, browser, baseURL }, [['Lila Lectrice', 'viewer']]);
  try {
    const [lila] = room.views;
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const command = async (endpoint, data) => {
      const response = await page.request.post(`/api/boards/${room.id}/${endpoint}`, { headers: { 'X-MonApp-Account': user.id }, data });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    await chooseOwn(page, 'Anne Pilote', 'Rassembler les participants ici');
    await expect(status(lila, 'Vous suivez Anne Pilote')).toBeVisible();
    await button(page, 'Prendre la main').click();
    await expect(status(lila, 'Anne Pilote guide votre vue')).toBeVisible();

    const { round } = await command('private-workshop', { action: 'start', anonymous: true, allowOthersToClose: false });
    await expect(status(lila, 'Anne Pilote guide votre vue'), 'chacun retrouve sa navigation').toHaveCount(0);
    await expect(status(page, 'suit votre vue')).toHaveCount(0);
    await button(page.getByRole('banner'), 'Personnes').click();
    const row = people(page).getByRole('region', { name: 'En ligne', exact: true });
    await row.getByRole('button', { name: /Lila Lectrice/u }).click();
    await expect(row).toContainText('Le suivi reprend à la fin du mode privé.');
    for (const name of ['Suivre sa vue', 'Amener ici']) await expect(button(row, name)).toBeDisabled();
    await expect(button(people(page), 'Rassembler tout le monde ici')).toBeDisabled();
    await command('private-workshop', { action: 'close', roundId: round.id });
    await expect(button(row, 'Amener ici')).toBeEnabled();
    await expect(row).not.toContainText('mode privé');
  } finally { await room.close(); }
});
