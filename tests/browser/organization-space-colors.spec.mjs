import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createStore } from '../../server/store.mjs';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { manageOrganization } from './home-support.mjs';
import { openAtStartView, openBoardSettings, registerByApi, writeAs } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const spaceGroup = scope => scope.getByRole('group', { name: 'Couleurs de l’espace', exact: true });

/** `part` : ce que l’analyse d’accessibilité couvre, quand le reste de la page n’est pas l’objet de l’essai. */
async function look(page, name, part = 'html') {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const { violations } = await new AxeBuilder({ page }).include(part).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map(({ id, nodes }) => `${id} ${nodes.map(({ html }) => html.slice(0, 160)).join(' ')}`)).toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` });
  }
}

async function workspace(browser) {
  const database = await temporaryDatabase();
  createStore(database.path).close();
  await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, { legacyDrained: true, rollbackReady: true });
  const app = await startServer(database.path);
  const contexts = [];
  const visit = async name => {
    const context = await browser.newContext({ baseURL: app.url, viewport: { width: 1440, height: 844 } });
    contexts.push(context);
    const page = await context.newPage();
    await registerByApi(page, name);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const send = async (method, path, data) => {
      const answer = await page.request.fetch(path, { method, data, headers: { 'X-MonApp-Account': user.id } });
      expect(answer.ok(), `${method} ${path} ${answer.status()}`).toBe(true);
      return answer.json();
    };
    return { page, user, send };
  };
  const owner = await visit('Camille Martin');
  const { organization } = await owner.send('POST', '/api/organizations', { name: 'Studio Horizon' });
  const path = `/api/organizations/${organization.id}`;
  return { owner, visit, path, close: async () => { for (const context of contexts) await context.close(); await app.close(); await database.close(); } };
}

test('an owner arranges the colours of a space, by keyboard and by drag', async ({ browser }) => {
  test.setTimeout(60_000);
  const s = await workspace(browser);
  try {
    const { page, send } = s.owner;
    await page.goto('/');
    await manageOrganization(page, { label: 'Studio Horizon' }, 'Couleurs');
    const setting = page.getByRole('region', { name: 'Couleurs de l’espace', exact: true });
    const codes = setting.locator('li code');
    const saved = async () => (await send('GET', `${s.path}/color-palette`)).palette.colors;
    await expect(setting.getByText('Aucune couleur pour le moment.')).toBeVisible();
    await expect(button(setting, 'Enregistrer')).toBeDisabled();
    for (const color of ['#113355', '#c2185b', '#f4b400']) {
      await button(setting, 'Ajouter une couleur').click();
      await setting.getByLabel('Hexadécimal').fill(color);
      await setting.getByLabel('Hexadécimal').press('Enter');
    }
    await expect(codes).toHaveText(['#113355', '#c2185b', '#f4b400']);
    // Une couleur déjà présente est refusée avant l’envoi.
    await button(setting, 'Ajouter une couleur').click();
    await setting.getByLabel('Hexadécimal').fill('#C2185B');
    await expect(setting.getByText('Cette couleur figure déjà dans la liste.')).toBeVisible();
    await expect(button(setting, 'Ajouter')).toBeDisabled();
    await button(setting, 'Annuler').click();
    await expect(button(setting, 'Ajouter une couleur')).toBeFocused();

    // Au clavier, le focus suit la couleur, même en bout de liste.
    await button(setting, 'Monter #f4b400').press('Enter');
    await expect(button(setting, 'Monter #f4b400')).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(codes).toHaveText(['#f4b400', '#113355', '#c2185b']);
    await expect(button(setting, 'Monter #f4b400')).toBeFocused();
    await expect(setting.getByText('#f4b400 : position 1 sur 3.')).toBeVisible();
    expect(await saved()).toEqual([]);
    await button(setting, 'Enregistrer').click();
    await expect(setting.getByText('Couleurs enregistrées.', { exact: true })).toBeVisible();
    expect(await saved()).toEqual(['#f4b400', '#113355', '#c2185b']);

    const grip = await setting.locator('.admin-color-grip').first().boundingBox();
    const last = await setting.locator('li').last().boundingBox();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, last.y + last.height - 4, { steps: 5 });
    await expect(setting.locator('li[data-drop="after"]')).toContainText('#c2185b');
    await page.mouse.up();
    await expect(codes).toHaveText(['#113355', '#c2185b', '#f4b400']);

    await button(setting, 'Modifier #113355').click();
    await setting.getByLabel('Hexadécimal').fill('#0a7d5a');
    await button(setting, 'Modifier').click();
    await button(setting, 'Retirer #c2185b').click();
    await expect(codes).toHaveText(['#0a7d5a', '#f4b400']);
    await look(page, 'couleurs-administration');
    // Une panne garde la saisie, même après « Réessayer ».
    await page.setViewportSize({ width: 1440, height: 844 });
    const broken = route => route.request().method() === 'PUT' ? route.fulfill({ status: 503, json: {} }) : route.continue();
    await page.route('**/color-palette', broken);
    await button(setting, 'Enregistrer').click();
    await button(setting.getByRole('alert'), 'Réessayer').click();
    await expect(codes).toHaveText(['#0a7d5a', '#f4b400']);
    await expect(button(setting, 'Enregistrer')).toBeEnabled();
    await page.unroute('**/color-palette', broken);
    // Quelqu’un d’autre enregistre entre-temps : rien n’est écrasé.
    await send('PUT', `${s.path}/color-palette`, { colors: ['#000000'], revision: 1 });
    await button(setting, 'Enregistrer').click();
    await expect(setting.getByRole('alert')).toContainText('Les couleurs de l’espace ont changé.');
    await button(setting, 'Réessayer').click();
    await expect(codes).toHaveText(['#000000']);
    expect(await saved()).toEqual(['#000000']);
  } finally {
    await s.close();
  }
});

test('a guest who writes in a board finds the colours of its space in every selector', async ({ browser }) => {
  test.setTimeout(60_000);
  const s = await workspace(browser);
  try {
    const guest = await s.visit('Lina Petit');
    const { page } = guest;
    const { token } = await s.owner.send('POST', `${s.path}/invites`, { role: 'guest' });
    await guest.send('POST', '/api/organization-invites/redeem', { token });
    const { space } = await s.owner.send('POST', `${s.path}/spaces`, { name: 'Recherche' });
    await s.owner.send('PUT', `/api/spaces/${space.id}/members/${guest.user.id}`, { role: 'editor', expectedRole: null });
    const { board } = await s.owner.send('POST', '/api/boards', { name: 'Plan de salle', spaceId: space.id });
    await s.owner.send('PUT', `${s.path}/color-palette`, { colors: ['#c2185b', '#0a7d5a'], revision: 0 });
    const noteId = randomUUID();
    await s.owner.page.goto('/');
    await writeAs(s.owner.page, board.id, { kind: 'create', object: { id: noteId, type: 'sticky', x: 0, y: -90, w: 180, h: 180, text: 'Une note', color: '#fff1a5' } });
    const colour = async () => { const note = (await guest.send('GET', `/api/boards/${board.id}`)).objects.find(({ id }) => id === noteId); return note.fill ?? note.color; };
    await openAtStartView(page, board.id, undefined, s.owner.page);

    await button(page, 'Post-it (N)').click();
    const creation = page.getByRole('group', { name: 'Créer un post-it', exact: true });
    await expect(spaceGroup(creation).getByRole('button')).toHaveCount(2);
    await expect(button(spaceGroup(creation), 'Post-it #c2185b')).toBeVisible();
    await look(page, 'couleurs-post-it', '.sticky-palette');
    await page.setViewportSize({ width: 1440, height: 844 });
    await button(creation, 'Quitter l’outil Post-it').click();

    await page.mouse.click(810, 422);
    const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await button(bar, 'Couleur du post-it').click();
    const panel = page.getByRole('group', { name: 'Couleur du post-it', exact: true });
    await expect(spaceGroup(panel).getByRole('button')).toHaveCount(2);
    // Avant « Mes couleurs ».
    expect(await panel.getByRole('group').evaluateAll(groups => groups.map(group => group.getAttribute('aria-label')))).toEqual(['Palette', 'Couleurs de l’espace', 'Mes couleurs']);
    await look(page, 'couleurs-selecteur', '.color-panel');
    await page.setViewportSize({ width: 1440, height: 844 });
    // Une couleur ajoutée par l’administration arrive à l’ouverture suivante, sans recharger le tableau.
    await s.owner.send('PUT', `${s.path}/color-palette`, { colors: ['#0a7d5a', '#c2185b', '#113355'], revision: 1 });
    await button(spaceGroup(panel), 'Appliquer la couleur de l’espace #0a7d5a').click();
    await expect.poll(colour).toBe('#0a7d5a');
    await button(bar, 'Couleur du post-it').click();
    await expect(spaceGroup(panel).getByRole('button')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await button(page, 'Dessiner (D)').click();
    await button(page.getByRole('toolbar', { name: 'Outils de dessin', exact: true }), 'Couleur du tracé').click();
    const drawing = page.getByRole('dialog', { name: 'Couleur du tracé', exact: true });
    await button(spaceGroup(drawing), 'Couleur de l’espace #113355').click();
    await button(page.getByRole('toolbar', { name: 'Outils de dessin', exact: true }), 'Couleur du tracé').click();
    await expect(button(spaceGroup(drawing), 'Couleur de l’espace #113355')).toHaveAttribute('aria-pressed', 'true');
    await look(page, 'couleurs-dessin', '.draw-popover');

    // Un tableau personnel n’en montre pas, et ne les demande pas.
    const { board: own } = await guest.send('POST', '/api/boards', { name: 'Personnel' });
    const asked = [];
    page.on('request', request => { if (request.url().includes('space-colors')) asked.push(request.url()); });
    await page.setViewportSize({ width: 1440, height: 844 });
    await page.goto(`/?board=${own.id}`);
    await button(page, 'Post-it (N)').click();
    await expect(creation).toBeVisible();
    await expect(spaceGroup(creation)).toHaveCount(0);
    expect(asked).toEqual([]);
    await button(creation, 'Quitter l’outil Post-it').click();

    // Déplacé dans un salon, il les propose sans être rechargé.
    const owner = s.owner.page;
    const { board: moving } = await s.owner.send('POST', '/api/boards', { name: 'À déplacer' });
    await owner.goto(`/?board=${moving.id}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await openBoardSettings(owner, 'Accès et collaboration');
    await button(owner, 'Déplacer vers un salon').click();
    const move = owner.getByRole('dialog', { name: 'Déplacer vers un salon', exact: true });
    await move.getByLabel('Salon de destination').selectOption(space.id);
    await button(move, 'Examiner l’impact').click();
    await button(move, 'Confirmer le déplacement').click();
    await expect(move).toHaveCount(0);
    await button(owner, 'Post-it (N)').click();
    await expect(spaceGroup(owner).getByRole('button')).toHaveCount(3);
  } finally {
    await s.close();
  }
});
