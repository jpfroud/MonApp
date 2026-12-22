import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { expectNoAdministration, manageOrganization, openAdminSection, openSpaceMenu } from './home-support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true, level: 1 });
const members = page => page.getByRole('table', { name: 'Membres de l’espace', exact: true });
const memberRows = page => members(page).locator('tbody').getByRole('row');
const memberRow = (page, name) => memberRows(page).filter({ hasText: name });
const memberNames = page => memberRows(page).locator('strong');
const address = page => Object.fromEntries(new URLSearchParams(new URL(page.url()).hash.slice(1)));
/** Chaque rubrique, avec ce qu’elle montre une fois ses données arrivées. */
const sections = page => ({
  'Vue d’ensemble': page.getByRole('list', { name: 'Chiffres de l’espace', exact: true }),
  Membres: memberRow(page, 'Malo Lefèvre'),
  'Groupes et connexion': page.getByText('Aucun groupe d’annuaire.', { exact: true }),
  'Partage et visiteurs': page.getByRole('combobox', { name: 'Accès par lien visiteur' }),
  'Données et classification': page.getByRole('button', { name: 'Ajouter une règle', exact: true }),
  'Journal d’audit': page.getByRole('list', { name: 'Actions de l’organisation', exact: true }),
});
async function openLoadedSection(page, name) {
  await openAdminSection(page, name);
  await expect(sections(page)[name]).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Chargement/u })).toHaveCount(0);
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

/** Un espace de trois personnes, deux salons, et un tableau que son propriétaire de l’espace ne peut pas ouvrir. */
async function studio(browser, baseURL, owner, name) {
  const contexts = await Promise.all([1, 2].map(() => browser.newContext({ baseURL })));
  const [lina, malo] = await Promise.all(contexts.map(context => context.newPage()));
  await Promise.all([registerByApi(owner, 'Camille Martin'), registerByApi(lina, 'Lina Moreau'), registerByApi(malo, 'Malo Lefèvre')]);
  const { organization } = await json(await owner.request.post('/api/organizations', { data: { name } }), 201);
  const path = `/api/organizations/${organization.id}`;
  const room = async label => (await json(await owner.request.post(`${path}/spaces`, { data: { name: label } }), 201)).space;
  const [produit, recherche] = [await room('Produit'), await room('Recherche')];
  async function join(page) {
    const { token } = await json(await owner.request.post(`${path}/invites`, { data: {} }), 201);
    await json(await page.request.post('/api/organization-invites/redeem', { data: { token } }));
    return (await json(await page.request.get('/api/auth/me'))).user;
  }
  const people = { lina: await join(lina), malo: await join(malo) };
  const grant = async (person, space, role) => json(await owner.request.put(`/api/spaces/${space.id}/members/${person.id}`, { data: { role } }));
  await grant(people.lina, produit, 'viewer');
  await grant(people.malo, produit, 'editor');
  const { board } = await json(await malo.request.post('/api/boards', { data: { name: 'Dossier confidentiel', spaceId: produit.id } }), 201);
  expect((await owner.request.get(`/api/boards/${board.id}`)).status()).toBe(404);
  return { organization, path, produit, recherche, lina, malo, people, board, close: () => Promise.all(contexts.map(context => context.close())) };
}

test('each administration section has its address, keeps drafts and answers the browser history', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const s = await studio(browser, baseURL, page, 'Studio Horizon');
  try {
    await json(await page.request.post(`${s.path}/invites`, { data: {} }), 201);
    await page.goto('/');
    await expect(heading(page, 'Accueil')).toBeVisible();
    await (await openSpaceMenu(page)).getByRole('menuitem', { name: 'Gérer Studio Horizon', exact: true }).click();
    await expect(heading(page, 'Vue d’ensemble')).toBeFocused();
    expect(address(page)).toEqual({ administration: s.organization.id, rubrique: 'apercu' });
    await expect(page.getByRole('list', { name: 'Chiffres de l’espace', exact: true }).getByRole('listitem')).toHaveText([
      /^Membres3sur 200$/u, /^Salons2sur 20$/u, /^Tableaux actifs1sur 200$/u, /^Invitations en attente1expire le /u,
    ]);
    const checks = page.getByRole('region', { name: 'Réglages à vérifier', exact: true });
    await expect(checks).toContainText('Aucun niveau de classification n’est publié.');
    await expect(checks).toContainText('Un salon n’a aucun membre.');
    await expect(page.getByRole('main')).not.toContainText('Dossier confidentiel');

    // Le lien utilisé disparaît avec la vue d’ensemble : le focus suit le titre de la rubrique ouverte.
    await checks.getByRole('link', { name: 'Ouvrir Données et classification', exact: true }).click();
    await expect(heading(page, 'Données et classification')).toBeFocused();
    expect(address(page).rubrique).toBe('donnees');
    const level = page.getByRole('region', { name: 'Classification des tableaux', exact: true }).getByRole('textbox', { name: 'Nom du niveau', exact: true });
    await level.fill('Ouvert à tous');

    await openAdminSection(page, 'Membres');
    await expect(memberRows(page)).toHaveCount(3);
    await expect(level).toBeHidden();
    await page.goBack();
    await expect(level).toHaveValue('Ouvert à tous');
    await page.goBack();
    await expect(heading(page, 'Vue d’ensemble')).toBeVisible();
    await page.goBack();
    await expect(heading(page, 'Accueil')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
    await page.goForward();
    await expect(heading(page, 'Vue d’ensemble')).toBeVisible();

    await openAdminSection(page, 'Journal d’audit');
    await page.reload();
    await expect(heading(page, 'Journal d’audit')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Actions de l’organisation', exact: true })).toContainText('Produit');
    await page.goto(`/#administration=${s.organization.id}&rubrique=inconnue`);
    await expect(heading(page, 'Vue d’ensemble')).toBeVisible();
    await button(page, 'Retour à l’accueil').click();
    await expect(heading(page, 'Accueil')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
  } finally { await s.close(); }
});

test('the owner finds members, changes their rooms and removes one with its consequences', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const s = await studio(browser, baseURL, page, 'Studio Horizon');
  try {
    await page.goto('/');
    await manageOrganization(page, s.organization.id, 'Membres');
    await expect(memberNames(page)).toHaveText(['Camille Martin', 'Lina Moreau', 'Malo Lefèvre']);
    const name = members(page).getByRole('columnheader', { name: 'Nom', exact: true });
    await expect(name).toHaveAttribute('aria-sort', 'ascending');
    await button(name, 'Nom').click();
    await expect(name).toHaveAttribute('aria-sort', 'descending');
    await expect(memberNames(page)).toHaveText(['Malo Lefèvre', 'Lina Moreau', 'Camille Martin']);
    const search = page.getByRole('searchbox', { name: 'Rechercher un membre', exact: true });
    await search.fill('LEFEVRE');
    await expect(memberNames(page)).toHaveText(['Malo Lefèvre']);
    await expect(page.getByText('1 membre sur 3', { exact: true })).toBeVisible();
    await search.fill('personne');
    await expect(memberRows(page)).toHaveCount(0);
    await button(page, 'Effacer les filtres').click();
    await expect(memberRows(page)).toHaveCount(3);
    const role = page.getByRole('combobox', { name: 'Rôle', exact: true });
    await role.selectOption({ label: 'Lecteur dans un salon' });
    await expect(memberNames(page)).toHaveText(['Lina Moreau']);
    await role.selectOption({ index: 0 });

    // Une ligne du journal par changement réel : le salon laissé tel quel n’est pas réécrit.
    const writes = [];
    page.on('request', request => { if (/\/api\/(?:spaces|organizations)\/[^/]+\/members\//u.test(request.url())) writes.push(`${request.method()} ${new URL(request.url()).pathname}`); });
    await button(page, 'Modifier les accès de Lina Moreau').click();
    const access = page.getByRole('dialog', { name: 'Accès de Lina Moreau', exact: true });
    await expect(access.getByRole('combobox', { name: 'Produit', exact: true })).toHaveValue('viewer');
    await expect(button(access, 'Enregistrer les accès')).toBeDisabled();
    await access.getByRole('combobox', { name: 'Recherche', exact: true }).selectOption({ label: 'Éditeur' });
    await button(access, 'Enregistrer les accès').click();
    await expect(access).toHaveCount(0);
    await expect(page.getByText('Accès de Lina Moreau enregistrés.')).toBeVisible();
    await expect(memberRow(page, 'Lina Moreau')).toContainText(/Éditeur\s\(1\), Lecteur\s\(1\)/u);
    expect(writes).toEqual([`PUT /api/spaces/${s.recherche.id}/members/${s.people.lina.id}`]);
    const { members: room } = await json(await page.request.get(`/api/spaces/${s.recherche.id}/members`));
    expect(room).toEqual([expect.objectContaining({ userId: s.people.lina.id, role: 'editor' })]);

    // Tant qu’un tableau actif lui appartient, le retrait explique quoi faire et ne propose pas d’aller plus loin.
    const remove = async () => {
      await button(page, 'Actions pour Malo Lefèvre').click();
      await page.getByRole('menuitem', { name: 'Retirer de l’espace', exact: true }).click();
    };
    const removal = page.getByRole('dialog', { name: 'Retirer Malo Lefèvre de l’espace ?' });
    await remove();
    await expect(removal).toContainText('Malo Lefèvre possède encore un tableau actif');
    await expect(removal).not.toContainText('Dossier confidentiel');
    await expect(button(removal, 'Retirer de l’espace')).toHaveCount(0);
    await removal.getByRole('button', { name: 'Fermer', exact: true }).last().click();
    await expect(button(page, 'Actions pour Malo Lefèvre')).toBeFocused();
    expect((await page.request.delete(`${s.path}/members/${s.people.malo.id}`)).status()).toBe(409);

    await json(await s.malo.request.delete(`/api/boards/${s.board.id}`));
    await remove();
    await expect(removal).toContainText('Son tableau archivé reste dans l’espace.');
    await expect(button(removal, 'Annuler')).toBeFocused();
    await button(removal, 'Retirer de l’espace').click();
    await expect(memberNames(page)).toHaveText(['Lina Moreau', 'Camille Martin']);
    await expect(page.getByText('Malo Lefèvre n’a plus accès à l’espace.')).toBeVisible();
    expect((await json(await s.malo.request.get('/api/organizations'))).organizations).toEqual([]);
    expect((await s.malo.request.get(`/api/spaces/${s.produit.id}/members`)).status()).toBe(404);

    await button(page, 'Inviter').click();
    const invite = page.getByRole('dialog', { name: 'Inviter dans Studio Horizon', exact: true });
    await button(invite, 'Créer un lien d’invitation').click();
    const link = invite.getByLabel('Lien d’invitation à usage unique');
    await expect(link).toHaveValue(/#organization-invite=[a-f0-9]{64}$/u);
    await button(invite, 'Copier le lien').click();
    await expect(invite.getByRole('status').filter({ hasText: /Lien copié\.|Le lien est sélectionné\./u })).toBeVisible();
    await s.malo.goto(await link.inputValue());
    await expect(heading(s.malo, 'Salons')).toBeVisible();
    await expect(s.malo.getByRole('button', { name: 'Espace de travail : Studio Horizon', exact: true })).toBeVisible();
  } finally { await s.close(); }
});

test('members, outsiders and signed-out people reach neither the administration page nor its data', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const s = await studio(browser, baseURL, page, 'Studio Horizon');
  const others = await Promise.all([1, 2].map(() => browser.newContext({ baseURL })));
  try {
    const [outsider, anonymous] = await Promise.all(others.map(context => context.newPage()));
    await registerByApi(outsider, 'Zoé Extérieure');
    const target = `/#administration=${s.organization.id}&rubrique=membres`;
    const paths = ['/overview', '/members?details=1', '/audit', '/visitor-link-policy', '/classification', '/retention'].map(end => s.path + end);
    const reads = [];
    s.lina.on('request', request => { if (paths.some(path => request.url().endsWith(path))) reads.push(request.url()); });
    for (const [view, status] of [[s.lina, 403], [outsider, 404]]) {
      const { user } = await json(await view.request.get('/api/auth/me'));
      await view.goto(target);
      await expect(view.getByText('L’administration de cet espace est réservée à son propriétaire.', { exact: true })).toBeVisible();
      await expect(heading(view, 'Salons')).toBeVisible();
      await expect(members(view)).toHaveCount(0);
      expect(new URL(view.url()).hash).toBe('');
      await expectNoAdministration(view);
      for (const path of paths) {
        const refused = await view.request.get(path, { headers: { 'X-MonApp-Account': user.id } });
        expect(refused.status(), path).toBe(status);
        expect(await refused.text()).not.toMatch(/Malo|Produit|confidentiel/u);
      }
    }
    // La page elle-même n’a rien demandé que le serveur aurait eu à refuser.
    expect(reads).toEqual([]);

    await anonymous.goto(target);
    await expect(heading(anonymous, 'Ouvrez votre espace')).toBeVisible();
    for (const path of paths) expect((await anonymous.request.get(path)).status(), path).toBe(401);
  } finally { await Promise.all([s.close(), ...others.map(context => context.close())]); }
});

test('the administration works on a phone, with the keyboard, and passes accessibility checks', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const s = await studio(browser, baseURL, page, 'Studio Horizon');
  const accessible = async place => {
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map(({ id, nodes }) => `${place} ${id} ${nodes.map(node => node.target).join(' ')}`)).toEqual([]);
  };
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await manageOrganization(page, s.organization.id);
    for (const name of Object.keys(sections(page))) {
      await openLoadedSection(page, name);
      await fits();
      await accessible(name);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    for (const name of Object.keys(sections(page))) {
      await button(page, 'Ouvrir la navigation').press('Enter');
      await expect(button(page, 'Fermer la navigation')).toBeFocused();
      await openLoadedSection(page, name);
      await expect(button(page, 'Ouvrir la navigation')).toBeFocused();
      await fits();
    }
    await button(page, 'Ouvrir la navigation').click();
    await openLoadedSection(page, 'Membres');
    await accessible('Membres, 390 px');
    await expect(members(page).getByRole('columnheader')).toHaveText(['Membre', 'Actions']);
    await expect(memberRow(page, 'Malo Lefèvre')).toContainText(/Membre · Éditeur\s\(1\)/u);
    await page.getByRole('combobox', { name: 'Trier par', exact: true }).selectOption({ label: 'Tableaux possédés' });
    await expect(memberNames(page).last()).toHaveText('Malo Lefèvre');

    const actions = button(page, 'Actions pour Lina Moreau');
    await actions.press('Enter');
    const menu = page.getByRole('menu', { name: 'Actions pour Lina Moreau', exact: true });
    await expect(menu.getByRole('menuitem')).toHaveText(['Modifier les accès', 'Retirer de l’espace']);
    await page.keyboard.press('Escape');
    await expect(actions).toBeFocused();
    await actions.press('Enter');
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Enter');
    const access = page.getByRole('dialog', { name: 'Accès de Lina Moreau', exact: true });
    await expect(access.getByRole('combobox', { name: 'Recherche', exact: true })).toBeVisible();
    await accessible('Accès, 390 px');
    await page.keyboard.press('Escape');
    await expect(access).toHaveCount(0);
    await expect(actions).toBeFocused();
  } finally { await s.close(); }
});

test.describe('server answers', () => {
  test.use({ serviceWorkers: 'block' });
  test('the administration says what is missing, retries, and offers the identity check', async ({ page, browser, baseURL }) => {
    test.setTimeout(90_000);
    const s = await studio(browser, baseURL, page, 'Studio Horizon');
    try {
      const replies = { overview: [404, { code: 'not_found', message: 'Introuvable' }], members: [503, {}] };
      await page.route(url => url.pathname.startsWith(`${s.path}/`), async route => {
        const reply = replies[new URL(route.request().url()).pathname.split('/').pop()];
        if (!reply) return route.continue();
        return route.fulfill({ status: reply[0], json: reply[1] });
      });
      await page.route('**/api/auth/oidc/config', route => route.fulfill({ json: { enabled: true, linked: true } }));

      // Un serveur plus ancien ne connaît pas encore la vue d’ensemble : le reste fonctionne.
      await page.goto(`/#administration=${s.organization.id}`);
      await expect(page.getByText('La vue d’ensemble arrivera avec la prochaine mise à jour du serveur. Les autres rubriques sont disponibles.', { exact: true })).toBeVisible();
      await openAdminSection(page, 'Membres');
      await expect(page.getByRole('alert')).toContainText('Le service est indisponible pour le moment.');
      await expect(members(page)).toHaveCount(0);

      // Il ne donne pas non plus le détail des accès : les noms et les rôles restent, sans commande qui échouerait.
      const plain = [{ userId: 'a', name: 'Camille Martin', email: 'camille@example.test', role: 'owner' }, { userId: 'b', name: 'Lina Moreau', email: 'lina@example.test', role: 'member' }];
      replies.members = [200, { members: plain }];
      await button(page, 'Réessayer').click();
      await expect(memberNames(page)).toHaveText(['Camille Martin', 'Lina Moreau']);
      await expect(members(page).getByRole('columnheader')).toHaveText([/^Nom/u, /^Rôle/u, 'Actions']);
      await expect(button(page, 'Modifier les accès de Lina Moreau')).toHaveCount(0);
      await expect(page.getByRole('combobox', { name: 'Statut', exact: true })).toHaveCount(0);

      const proof = 'Vérifiez votre identité d’organisation pour accéder à cette ressource.';
      replies.overview = [403, { code: 'organization_sso_required', message: proof }];
      await openAdminSection(page, 'Vue d’ensemble');
      await expect(page.getByRole('alert')).toContainText(proof);
      await expect(page.getByRole('list', { name: 'Chiffres de l’espace', exact: true })).toHaveCount(0);
      await button(page, 'Vérifier mon identité').click();
      await expect(page.getByRole('dialog')).toContainText('identité');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);

      delete replies.overview;
      await button(page, 'Réessayer').click();
      await expect(page.getByRole('list', { name: 'Chiffres de l’espace', exact: true })).toBeVisible();
      await expect(button(page, 'Vérifier mon identité')).toHaveCount(0);
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await s.close();
    }
  });
});
