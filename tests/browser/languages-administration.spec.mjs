import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { manageAdministrators } from '../../server/manage-accounts.mjs';
import { createStore } from '../../server/store.mjs';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { button, reads, shoot } from './languages-support.mjs';
import { registerByApi, writeAs } from './support.mjs';

const own = ['Ana Stone', 'Max Reed', 'Lea Park', 'North Studio', 'Roadmap'];
const json = async (response, status = 200) => { expect(response.status(), response.url()).toBe(status); return response.json(); };

test.use({ actionTimeout: 10_000 });

/** Un espace anglais où chaque rubrique a de quoi s’afficher. */
async function studio(browser, execute) {
  const database = await temporaryDatabase();
  const contexts = [];
  let app;
  try {
    createStore(database.path).close();
    await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, { legacyDrained: true, rollbackReady: true, application: true });
    app = await startServer(database.path);
    const visit = async name => {
      const context = await browser.newContext({ baseURL: app.url, viewport: { width: 1440, height: 900 }, locale: 'en-US' });
      contexts.push(context);
      await context.addCookies([{ name: 'canevif_language', value: 'en', url: app.url }]);
      const page = await context.newPage();
      await registerByApi(page, name);
      return { page, user: (await json(await page.request.get('/api/auth/me'))).user };
    };
    const [ana, max, lea] = [await visit('Ana Stone'), await visit('Max Reed'), await visit('Lea Park')];
    const headers = { 'X-MonApp-Account': ana.user.id };
    const send = async (method, path, data, status = 200) => json(await ana.page.request.fetch(path, { method, headers, data }), status);
    const { organization } = await send('POST', '/api/organizations', { name: 'North Studio' }, 201);
    const root = `/api/organizations/${organization.id}`;
    for (const { page } of [max, lea]) {
      const { token } = await send('POST', `${root}/invites`, {}, 201);
      await json(await page.request.post('/api/organization-invites/redeem', { data: { token } }));
    }
    const { space } = await send('POST', `${root}/spaces`, { name: 'Roadmap room' }, 201);
    await send('PUT', `/api/spaces/${space.id}/members/${max.user.id}`, { role: 'editor', expectedRole: null });
    const labels = [['internal', 'blue'], ['secret', 'red']].map(([id, color]) => ({ id, name: `Roadmap ${id}`, color, description: '', guidelineUrl: null }));
    const { state } = await send('PUT', `${root}/classification`, { expectedVersion: 0, catalog: { defaultId: 'internal', labels } });
    const { state: published } = await send('POST', `${root}/classification/publish`, { expectedVersion: state.version });
    await send('PUT', `${root}/data-discovery`, { expectedVersion: 0, catalogVersion: published.publishedVersion,
      rules: [{ id: 'rule', name: 'Roadmap rule', phrases: ['Quartz'], objectTypes: ['sticky'], minimumLabelId: 'secret' }] });
    const { board } = await json(await ana.page.request.post('/api/boards', { data: { name: 'Roadmap', spaceId: space.id } }), 201);
    const { board: other } = await json(await max.page.request.post('/api/boards', { data: { name: 'Roadmap 2', spaceId: space.id } }), 201);
    await execute({ ana, max, lea, organization, board, other, database, send, root });
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await app?.close();
    await database.close();
  }
}

/** Regarde l’écran aux deux largeurs, volets ouverts. */
async function look(page, name, scope) {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect(page.getByRole('status').filter({ hasText: /^(Loading|Checking)/u })).toHaveCount(0);
    // La fenêtre vient de changer de largeur : la page se remet en place avant d’être mesurée.
    await expect.poll(() => page.evaluate(() => Math.max(document.documentElement.scrollWidth - window.innerWidth,
      ...[...document.querySelectorAll('dialog[open], [role="dialog"]')].map(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)))).toBeLessThanOrEqual(0);
    await reads(page, own, scope);
    await shoot(page, name);
  }
}
const heading = (page, name) => expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
const unfold = async page => {
  const closed = page.locator('main details:not([open]) > summary');
  for (let left = await closed.count(); left; left -= 1) await closed.first().click();
};

test('workspace administration reads in English, dialogs included', async ({ browser }) => {
  test.setTimeout(180_000);
  await studio(browser, async ({ ana: { page }, organization }) => {
    const at = async (section, title) => { await page.goto(`/#administration=${organization.id}&rubrique=${section}`); await page.reload(); await heading(page, title); };
    for (const [section, title] of [['apercu', 'Overview'], ['connexion', 'Groups and sign-in'], ['partage', 'Sharing and visitors'],
      ['donnees', 'Data and classification'], ['couleurs', 'Colors'], ['journal', 'Audit log']]) {
      await at(section, title);
      await unfold(page);
      await look(page, `admin-${section}`);
    }
    await at('membres', 'Members');
    await look(page, 'admin-membres');
    const actions = button(page, 'Actions for Max Reed');
    // Le menu se referme quand la fenêtre change : il se rouvre à chaque largeur.
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await actions.click();
      await reads(page, own, page.getByRole('menu'));
      await shoot(page, 'admin-menu');
      await page.keyboard.press('Escape');
    }
    await actions.click();
    const names = await page.getByRole('menuitem').allTextContents();
    expect(names.length).toBeGreaterThan(4);
    await page.keyboard.press('Escape');
    for (const name of names) {
      await actions.click();
      await page.getByRole('menuitem', { name, exact: true }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await look(page, `admin-${name}`, page.getByRole('dialog'));
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await button(page, 'Invite').click();
    const invite = page.getByRole('dialog', { name: 'Invite to North Studio' });
    await button(invite, 'Create an invitation link').click();
    await expect(invite.getByLabel('Single-use invitation link')).toBeVisible();
    await look(page, 'admin-inviter', invite);
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: /^Invitations/u }).click();
    await look(page, 'admin-invitations');
    await page.getByRole('button', { name: /^Revoke invitation/u }).first().click();
    await look(page, 'admin-revoquer', page.getByRole('dialog'));
    await page.keyboard.press('Escape');

    await page.getByRole('tab', { name: /^Members/u }).click();
    await page.getByRole('checkbox', { name: 'Select Max Reed' }).check();
    await button(page.getByRole('group', { name: 'Selected members' }), 'Deactivate').click();
    await button(page.getByRole('dialog', { name: 'Deactivate Max Reed?' }), 'Deactivate').click();
    await expect(page.getByText('Access is deactivated for Max Reed.')).toBeVisible();
    await page.getByRole('tab', { name: /^Deactivated/u }).click();
    await look(page, 'admin-desactives');
    await button(page, 'Reactivate Max Reed').click();
    await expect(page.getByRole('dialog').getByText('1 board they own')).toBeVisible();
    await look(page, 'admin-reactiver', page.getByRole('dialog'));
  });
});

test('general administration reads in English, its log included', async ({ browser }) => {
  test.setTimeout(120_000);
  await studio(browser, async ({ lea, database }) => {
    const { page } = lea;
    manageAdministrators(database.path, { email: lea.user.email });
    const at = async (section, title) => { await page.goto(`/#administration-generale=${section}`); await page.reload(); await heading(page, title); };
    await at('visiteurs', 'Visitors');
    await look(page, 'generale-visiteurs');
    await at('espaces', 'Workspaces');
    await button(page, 'Assign North Studio').click();
    await expect(page.getByText('Current owner: Ana Stone')).toBeVisible();
    await look(page, 'generale-confier');
    await button(page, 'Close').click();
    await button(page, 'Create a workspace').click();
    await look(page, 'generale-creer');
    await page.getByLabel('Workspace creation').selectOption({ label: 'People who administer Canevif' });
    await expect(page.getByText('Setting saved.')).toBeVisible();
    await at('comptes', 'Accounts');
    await button(page, 'View Ana Stone').click();
    await button(page, 'Suspend…').click();
    await look(page, 'generale-compte');
    await button(page, 'Suspend account').click();
    await expect(page.getByText('The account of Ana Stone is suspended.')).toBeVisible();
    await at('connexion', 'Sign-in and directory');
    await look(page, 'generale-connexion');
    await at('journal', 'Log');
    await expect(page.getByText('Workspace creation: everyone, then general administration')).toBeVisible();
    await look(page, 'generale-journal');
  });
});

test('people, tokens, classification and the activity log read in the language of the reader', async ({ browser }) => {
  test.setTimeout(150_000);
  await studio(browser, async ({ ana: { page }, max, board }) => {
    await max.page.goto('/');
    for (let index = 0; index < 5; index += 1) {
      await writeAs(max.page, board.id, { kind: 'create', object: { id: randomUUID(), type: 'sticky', x: index * 200, y: 0, w: 160, h: 160, text: 'Roadmap', color: '#fff1a5' } });
    }
    await page.goto(`/#personnes=${board.id}`);
    await expect(page.getByRole('table', { name: 'People with access' })).toBeVisible();
    await look(page, 'personnes');
    const download = page.waitForEvent('download');
    await button(page, 'Export as CSV').click();
    const file = await download;
    // WebKit remplace les espaces du nom proposé.
    expect(file.suggestedFilename().replaceAll('_', ' ')).toBe('People - Roadmap.csv');
    expect(await new Response((await file.createReadStream())).text()).toContain('"Name";"Email";"Type";"Status";"Last edit";"Permission";"Download";"Duplicate";"Invite"');

    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('Live');
    const menu = page.locator('#board-options-panel');
    const setting = async name => {
      await button(page, 'Board options').click();
      await button(menu, 'Options').click();
      await button(menu, 'Board settings').click();
      const settings = page.getByRole('dialog');
      await button(settings, 'Access and collaboration').click();
      await button(settings, name).click();
    };
    await setting('Board classification');
    await look(page, 'tableau-classification', page.getByRole('dialog', { name: 'Board classification' }));
    await page.keyboard.press('Escape');
    await setting('API read tokens');
    const tokens = page.getByRole('dialog', { name: 'API read tokens' });
    await tokens.getByRole('textbox', { name: 'Token name' }).fill('Roadmap');
    await button(tokens, 'Create token').click();
    await expect(tokens.getByRole('list', { name: 'Active tokens' }).getByText('Roadmap', { exact: true })).toBeVisible();
    await look(page, 'tableau-jetons', tokens);
    await page.keyboard.press('Escape');
    await button(page, 'Board options').click();
    await button(menu, 'Activity log').click();
    const log = page.locator('.activity-log');
    await expect(log.getByText('added 5 objects')).toBeVisible();
    await log.locator('.activity-batch__head .activity-row').first().click();
    await look(page, 'tableau-journal', log);
  });
});
