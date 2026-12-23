import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createStore } from '../../server/store.mjs';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { manageOrganization } from './home-support.mjs';
import { registerByApi, showBoardOptionsGroup } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function look(page, name) {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map(({ id, nodes }) => `${id} ${nodes.map(({ html }) => html.slice(0, 160)).join(' ')}`)).toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` });
  }
}

test('an owner closes a type of file, and an open board closes it to its guest at once', async ({ browser }) => {
  test.setTimeout(90_000);
  const database = await temporaryDatabase();
  let app;
  const contexts = [];
  try {
    createStore(database.path).close();
    await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, { legacyDrained: true, rollbackReady: true });
    app = await startServer(database.path);
    const visit = async name => {
      const context = await browser.newContext({ baseURL: app.url, viewport: { width: 1440, height: 844 } });
      contexts.push(context);
      const page = await context.newPage();
      await registerByApi(page, name);
      const { user } = await (await page.request.get('/api/auth/me')).json();
      const send = async (method, path, data, headers) => {
        const answer = await page.request.fetch(path, { method, data, headers: { 'X-MonApp-Account': user.id, ...headers } });
        expect(answer.ok(), `${method} ${path} ${answer.status()}`).toBe(true);
        return answer.json();
      };
      return { page, user, send };
    };
    const [owner, guest] = [await visit('Camille Martin'), await visit('Lina Petit')];
    const { organization } = await owner.send('POST', '/api/organizations', { name: 'Studio Horizon' });
    const { token } = await owner.send('POST', `/api/organizations/${organization.id}/invites`, { role: 'guest' });
    await guest.send('POST', '/api/organization-invites/redeem', { token });
    const levels = `/api/organizations/${organization.id}/classification`;
    const { state } = await owner.send('PUT', levels, { expectedVersion: 0, catalog: { defaultId: 'open', labels: [{ id: 'open', name: 'Ouvert au projet', description: '', color: 'teal', guidelineUrl: null }] } });
    await owner.send('POST', `${levels}/publish`, { expectedVersion: state.version });
    const { space } = await owner.send('POST', `/api/organizations/${organization.id}/spaces`, { name: 'Recherche' });
    await owner.send('PUT', `/api/spaces/${space.id}/members/${guest.user.id}`, { role: 'editor', expectedRole: null });
    const { board } = await owner.send('POST', '/api/boards', { name: 'Plan de salle', spaceId: space.id });
    const { draftScope } = await owner.send('GET', `/api/boards/${board.id}`);
    for (const [name, content] of [['plan.pdf', '%PDF-1.4\n%%EOF\n'], ['notes.txt', 'Des notes.']]) {
      await owner.send('PUT', `/api/boards/${board.id}/attachments/${randomUUID()}`, Buffer.from(content),
        { 'X-MonApp-Draft-Scope': draftScope, 'X-MonApp-File-Name': name, 'Content-Type': 'application/octet-stream' });
    }

    await guest.page.goto(`/?board=${board.id}`);
    await expect(guest.page.locator('#connection-status')).toContainText('En direct');
    await button(guest.page, 'Options du tableau').click();
    await button(await showBoardOptionsGroup(guest.page, 'Insérer et importer'), 'Fichiers du tableau').click();
    const files = guest.page.getByRole('dialog', { name: 'Fichiers du tableau', exact: true });
    await expect(button(files, 'Télécharger plan.pdf')).toBeEnabled();

    await owner.page.goto('/');
    await manageOrganization(owner.page, { label: 'Studio Horizon' }, 'Partage et visiteurs');
    const setting = owner.page.getByRole('region', { name: 'Fichiers ouverts aux invités', exact: true });
    await expect(setting.getByRole('radio', { name: /^Tous les fichiers/ })).toBeChecked();
    await expect(button(setting, 'Enregistrer')).toBeDisabled();
    await setting.getByRole('radio', { name: /^Tous sauf certains types/ }).check();
    await expect(button(setting, 'Enregistrer')).toBeDisabled();
    await setting.getByRole('checkbox', { name: 'PDF', exact: true }).check();
    await look(owner.page, 'reglage-fichiers');
    await button(setting, 'Enregistrer').click();
    await expect(setting.getByText('Réglage enregistré.', { exact: true })).toBeVisible();
    await expect(setting.getByText(/Le réglage a changé/)).toHaveCount(0);

    const closed = files.getByRole('listitem').filter({ hasText: 'plan.pdf' });
    await expect(closed).toContainText('Bloqué pour les invités');
    await expect(closed.getByRole('button', { name: /^(?:Télécharger|Retirer|Extraire)/ })).toHaveCount(0);
    await expect(button(files, 'Télécharger notes.txt')).toBeEnabled();
    await look(guest.page, 'fichiers-invite');

    await guest.page.setViewportSize({ width: 1440, height: 844 });
    await button(files, 'Placer sur le tableau plan.pdf').click();
    await expect(files).toHaveCount(0);
    await button(guest.page, 'Ouvrir le fichier').click();
    const viewer = guest.page.getByRole('dialog', { name: 'Document PDF', exact: true });
    await expect(viewer.getByText(/ne permet pas aux invités/)).toBeVisible();
    await expect(button(viewer, 'Télécharger')).toHaveCount(0);
    await expect(button(viewer, 'Extraire les pages')).toHaveCount(0);
    await button(viewer, 'Fermer').click();

    // Ni niveau à choisir, ni copie liée à poser : le serveur les refuse à un invité.
    await button(guest.page, 'Options du tableau').click();
    const inserting = await showBoardOptionsGroup(guest.page, 'Insérer et importer');
    await expect(button(inserting, 'Fichiers du tableau')).toBeVisible();
    await expect(button(inserting, 'Insérer une copie liée')).toHaveCount(0);
    await guest.page.keyboard.press('Escape');
    await guest.page.reload();
    await expect(guest.page.locator('#connection-status')).toContainText('En direct');
    await showBoardOptionsGroup(guest.page, 'Accès et collaboration');
    await button(guest.page, 'Classification du tableau').click();
    const level = guest.page.getByRole('dialog', { name: 'Classification du tableau', exact: true });
    await expect(level.getByRole('combobox', { name: 'Niveau', exact: true })).toBeDisabled();
  } finally {
    for (const context of contexts) await context.close();
    await app?.close();
    await database.close();
  }
});
