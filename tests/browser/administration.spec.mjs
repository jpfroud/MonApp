import AxeBuilder from './axe.mjs';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { chooseOrganization, expectNoAdministration, manageOrganization, openAdminSection, openSpaceMenu, searchContents, spaceButton } from './home-support.mjs';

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

/** « Précédent » (-1) ou « Suivant » (1). Rend l’adresse une fois le pas traité : la page peut refuser de partir et remettre la sienne. */
const step = (page, delta = -1) => page.evaluate(delta => new Promise(resolve => {
  window.addEventListener('popstate', () => resolve(window.location.href), { once: true });
  window.history.go(delta);
}), delta);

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
  const { user: creator } = await json(await owner.request.get('/api/auth/me'));
  const room = async label => {
    const { space } = await json(await owner.request.post(`${path}/spaces`, { data: { name: label } }), 201);
    // Qui crée un salon en devient éditeur : cette personne en sort, pour administrer sans y avoir accès.
    await json(await owner.request.delete(`/api/spaces/${space.id}/members/${creator.id}`));
    return space;
  };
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
    // « Précédent » ferme la boîte avec sa rubrique : cachée mais ouverte, elle bloquerait toute la page.
    await button(page, 'Modifier les accès de Lina Moreau').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goBack();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(heading(page, 'Données et classification')).toBeFocused();
    await expect(level).toHaveValue('Ouvert à tous');
    await openAdminSection(page, 'Membres');
    await button(page, 'Inviter').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goBack();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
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
    const actions = page.getByRole('list', { name: 'Actions de l’organisation', exact: true });
    await expect(actions).toContainText('Produit');
    // Deux personnes peuvent porter le même nom : un identifiant court les distingue dans le journal, leur adresse dans le filtre.
    await expect(actions).toContainText(`Lina Moreau ${s.people.lina.id.slice(0, 8)}`);
    await expect(page.getByRole('combobox', { name: 'Acteur', exact: true })).toContainText(`Lina Moreau · ${s.people.lina.email}`);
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
    await expect(access).toContainText(s.people.lina.email);
    await expect(access.getByRole('combobox', { name: 'Produit', exact: true })).toHaveValue('viewer');
    await expect(button(access, 'Enregistrer les accès')).toBeDisabled();
    await access.getByRole('combobox', { name: 'Recherche', exact: true }).selectOption({ label: 'Éditeur' });
    await button(access, 'Enregistrer les accès').click();
    await expect(access).toHaveCount(0);
    await expect(page.getByText('Accès de Lina Moreau enregistrés.')).toBeVisible();
    await expect(memberRow(page, 'Lina Moreau')).toContainText(/Éditeur\s\(1\), Lecteur\s\(1\)Produit, Recherche/u);
    expect(writes).toEqual([`PUT /api/spaces/${s.recherche.id}/members/${s.people.lina.id}`]);
    const { members: room } = await json(await page.request.get(`/api/spaces/${s.recherche.id}/members`));
    expect(room).toEqual([expect.objectContaining({ userId: s.people.lina.id, role: 'editor' })]);

    // Le retrait demande qui reçoit les tableaux : un nombre, jamais un titre que le propriétaire de l’espace ne peut pas lire.
    const remove = async () => {
      await button(page, 'Actions pour Malo Lefèvre').click();
      await page.getByRole('menuitem', { name: 'Retirer de l’espace', exact: true }).click();
    };
    const removal = page.getByRole('dialog', { name: 'Retirer Malo Lefèvre de l’espace ?' });
    const heir = removal.getByRole('combobox', { name: 'Qui reçoit ses tableaux ?', exact: true });
    const boardPath = `/api/boards/${s.board.id}`;
    await remove();
    await expect(removal).toContainText(s.people.malo.email);
    await expect(removal).toContainText('Malo Lefèvre possède 1 tableau dans « Studio Horizon ». Aucun ne sera effacé.');
    await expect(removal).not.toContainText('Dossier confidentiel');
    await expect(heir).toHaveValue(/.+/u);
    await expect(heir.locator('option')).toHaveText(['Moi', `Lina Moreau · ${s.people.lina.email}`]);
    await expect(removal).toContainText('Vous en devenez propriétaire et pourrez l’ouvrir');
    await expect(button(removal, 'Annuler')).toBeFocused();
    await button(removal, 'Annuler').click();
    await expect(button(page, 'Actions pour Malo Lefèvre')).toBeFocused();
    expect((await page.request.delete(`${s.path}/members/${s.people.malo.id}`)).status(), 'sans choix, rien n’est transmis').toBe(409);
    expect((await s.malo.request.get(boardPath)).status()).toBe(200);

    // Un tableau créé pendant que la boîte est ouverte : elle le dit et relit, sans rien transmettre.
    await remove();
    await heir.selectOption({ index: 1 });
    await expect(button(removal, 'Retirer et transmettre')).toBeEnabled();
    await json(await s.malo.request.post('/api/boards', { data: { name: 'Second dossier', spaceId: s.produit.id } }), 201);
    await button(removal, 'Retirer et transmettre').click();
    await expect(removal.getByRole('alert')).toContainText('La situation a changé depuis cet aperçu.');
    await expect(removal).toContainText('possède 2 tableaux');
    await expect(removal).toContainText('La personne choisie en devient propriétaire et pourra les ouvrir');
    await button(removal, 'Retirer et transmettre').click();
    await expect(memberNames(page)).toHaveText(['Lina Moreau', 'Camille Martin']);
    // La ligne et son bouton ont disparu : le clavier reprend au résumé de la liste.
    await expect(page.getByRole('status').filter({ hasText: 'Malo Lefèvre n’a plus accès à l’espace.' })).toBeFocused();
    expect((await json(await s.malo.request.get('/api/organizations'))).organizations).toEqual([]);
    expect((await s.malo.request.get(`/api/spaces/${s.produit.id}/members`)).status()).toBe(404);
    expect((await json(await s.lina.request.get(boardPath))).board.role).toBe('owner');
    for (const person of [page, s.malo]) expect((await person.request.get(boardPath)).status()).toBe(404);
    await openAdminSection(page, 'Journal d’audit');
    const transfer = page.getByRole('list', { name: 'Actions de l’organisation', exact: true }).getByRole('listitem').filter({ hasText: 'Propriété du tableau transférée' });
    await expect(transfer).toHaveCount(2);
    await expect(transfer.first()).toContainText(s.people.malo.id);
    await openAdminSection(page, 'Membres');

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
      await expect(view.getByText(status === 403 ? 'L’administration de cet espace est réservée à son propriétaire.'
        : 'Cet espace n’est pas accessible avec cette session.', { exact: true })).toBeVisible();
      await expect(heading(view, 'Salons')).toBeVisible();
      await expect(members(view)).toHaveCount(0);
      expect(new URL(view.url()).hash).toBe('');
      await expectNoAdministration(view);
      for (const path of paths) {
        const refused = await view.request.get(path, { headers: { 'X-Canevif-Account': user.id } });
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
    // Des salons aux noms longs : la table garde ses colonnes sans pousser la page, puis passe à deux colonnes.
    for (const name of ['Accompagnement des équipes de terrain', 'Observatoire des usages et des pratiques', 'Programme de transformation numérique']) {
      const { space } = await json(await page.request.post(`${s.path}/spaces`, { data: { name } }), 201);
      await json(await page.request.put(`/api/spaces/${space.id}/members/${s.people.lina.id}`, { data: { role: 'commenter' } }));
    }
    await openLoadedSection(page, 'Membres');
    await page.reload();
    await page.setViewportSize({ width: 1240, height: 844 });
    await expect(memberRow(page, 'Lina Moreau')).toContainText('Observatoire des usages');
    for (const width of [1240, 1100, 900]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(members(page).getByRole('columnheader')).toHaveCount(width < 1240 ? 2 : 6);
      await fits();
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
    await button(page, 'Trier en ordre décroissant').press('Enter');
    await expect(memberNames(page).first()).toHaveText('Malo Lefèvre');
    await expect(button(page, 'Trier en ordre croissant')).toBeFocused();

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

      // Salons illisibles : la boîte le dit au lieu d’annoncer un espace sans salon. Personne suspendue : le retrait transmet ses tableaux sans attendre son retour.
      replies.members = [200, { members: [{ ...plain[0], rooms: [] }, { ...plain[1], directory: true, suspended: true, boards: { active: 2, archived: 0 },
        rooms: [{ id: s.produit.id, role: 'editor', direct: 'editor' }] }] }];
      replies.spaces = [503, {}];
      replies.b = [200, { active: 2, archived: 1, prepared: 1, notes: 0, token: 'jeton' }];
      await page.reload();
      await button(page, 'Modifier les accès de Lina Moreau').click();
      const access = page.getByRole('dialog', { name: 'Accès de Lina Moreau', exact: true });
      await expect(access.getByRole('alert')).toContainText('Les salons n’ont pas pu être chargés.');
      delete replies.spaces;
      await button(access, 'Réessayer').click();
      await expect(access.getByRole('combobox', { name: 'Produit', exact: true })).toHaveValue('editor');
      await page.keyboard.press('Escape');
      await button(page, 'Actions pour Lina Moreau').click();
      await page.getByRole('menuitem', { name: 'Retirer de l’espace', exact: true }).click();
      const removal = page.getByRole('dialog');
      await expect(removal).toContainText('possède 2 tableaux et 1 tableau archivé');
      await expect(removal).toContainText('Les post-it préparés en privé dans un tableau seront effacés.');
      await expect(button(removal, 'Retirer et transmettre')).toBeEnabled();
      await page.keyboard.press('Escape');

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

  test('the page waits for its space, then says when the session no longer opens it', async ({ page, browser, baseURL }) => {
    const s = await studio(browser, baseURL, page, 'Studio Horizon');
    try {
      const arrival = Promise.withResolvers();
      let listed = true;
      await page.route('**/api/organizations', async route => {
        await arrival.promise;
        // Sans preuve d’identité valable, le serveur retire l’espace de la liste.
        return listed ? route.continue() : route.fulfill({ json: { organizations: [] } });
      });
      await page.route('**/api/auth/oidc/config', route => route.fulfill({ json: { enabled: true, linked: true } }));
      await page.goto(`/#administration=${s.organization.id}&rubrique=membres`);
      await expect(page.getByText('Chargement de l’espace…', { exact: true })).toBeVisible();
      await expect(button(page, 'Retour à l’accueil')).toBeVisible();
      await expect(spaceButton(page)).toHaveCount(0);
      arrival.resolve();
      await expect(memberRows(page)).toHaveCount(3);
      await openLoadedSection(page, 'Journal d’audit');
      await openLoadedSection(page, 'Membres');

      listed = false;
      const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await focus();
      const refusal = page.getByRole('alert').filter({ hasText: 'Cet espace n’est pas accessible avec cette session.' });
      await expect(refusal).toBeVisible();
      await expect(members(page)).toHaveCount(0);
      expect(new URL(page.url()).hash).toBe('');
      await button(refusal, 'Vérifier mon identité').click();
      await expect(page.getByRole('dialog')).toContainText('identité');
      await page.keyboard.press('Escape');

      // « Précédent » ne ramène pas dans l’espace refusé, et le message part quand l’espace revient.
      await refusal.evaluate(node => { node.dataset.seen = 'before'; });
      expect(new URL(await step(page)).hash).toBe('');
      await expect(refusal).toHaveAttribute('data-seen', 'before');
      const rooms = Promise.withResolvers();
      await page.route(`**${s.path}/spaces`, async route => { await rooms.promise; return route.continue(); });
      listed = true;
      await focus();
      await expect(refusal).toHaveCount(0);
      await manageOrganization(page, s.organization.id);
      await openAdminSection(page, 'Membres');
      await button(page, 'Modifier les accès de Lina Moreau').click();
      const access = page.getByRole('dialog', { name: 'Accès de Lina Moreau', exact: true });
      await expect(access.getByRole('status')).toHaveText('Chargement des salons…');
      rooms.resolve();
      await expect(access.getByRole('combobox')).toHaveCount(2);
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await s.close();
    }
  });

  test('the sharing settings are read again when their section comes back, and keep an unsaved entry', async ({ page, browser, baseURL }) => {
    test.setTimeout(90_000);
    const s = await studio(browser, baseURL, page, 'Studio Horizon');
    try {
      const visitors = { mode: 'closed', version: 1, available: true, contributionAvailable: true, allowedLabelIds: [], labels: [{ id: 'interne', name: 'Interne' }] };
      const audience = { enabled: false, version: 1, available: true };
      let down = 0;
      await page.route(url => /\/(?:visitor-link|activity-audience)-policy$/u.test(url.pathname), route => down ? route.fulfill({ status: down, json: {} })
        : route.fulfill({ json: { policy: route.request().url().endsWith('/visitor-link-policy') ? visitors : audience } }));
      await page.goto(`/#administration=${s.organization.id}&rubrique=partage`);
      const mode = page.getByRole('combobox', { name: 'Accès par lien visiteur' });
      const level = page.getByRole('checkbox', { name: 'Interne', exact: true });
      const activity = page.getByRole('checkbox', { name: 'Autoriser les invitations à une activité', exact: true });
      const changed = page.getByText('La politique a changé. Vérifiez les réglages actualisés avant d’enregistrer de nouveau.', { exact: true });
      async function comeBack() {
        await openLoadedSection(page, 'Membres');
        const reads = ['/visitor-link-policy', '/activity-audience-policy'].map(end => page.waitForResponse(response => response.url().endsWith(end)));
        await openLoadedSection(page, 'Partage et visiteurs');
        await Promise.all(reads);
        await expect(mode).toBeEnabled();
        await expect(activity).toBeEnabled();
      }
      await mode.selectOption('read');
      await level.check();
      await activity.check();
      await comeBack();
      await expect(mode).toHaveValue('read');
      await expect(level).toBeChecked();
      await expect(activity).toBeChecked();

      // Le réglage a changé dans un autre onglet : l’écran montre le nouveau et le dit.
      Object.assign(visitors, { mode: 'contribute', version: 2, allowedLabelIds: ['interne'] });
      await comeBack();
      await expect(mode).toHaveValue('contribute');
      await expect(changed).toHaveCount(1);
      await expect(activity).toBeChecked();

      down = 503;
      await comeBack();
      await expect(page.getByRole('alert')).toHaveCount(2);
      await expect(mode).toHaveValue('contribute');
      down = 0;
      await button(page, 'Relire la politique').click();
      await expect(page.getByRole('alert')).toHaveCount(1);

      // Un droit retiré ne laisse aucun réglage à l’écran, à la différence d’une panne.
      down = 403;
      await openLoadedSection(page, 'Membres');
      await openAdminSection(page, 'Partage et visiteurs');
      await expect(page.getByRole('alert')).toHaveCount(2);
      await expect(mode).toHaveCount(0);
      await expect(activity).toHaveCount(0);
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await s.close();
    }
  });

  test('an unreadable neighbour space does not hide that this one has no room yet', async ({ page }) => {
    await registerByApi(page, 'Camille Martin');
    const create = async name => (await json(await page.request.post('/api/organizations', { data: { name } }), 201)).organization;
    const [empty, neighbour] = [await create('Atelier neuf'), await create('Voisin')];
    await page.route(`**/api/organizations/${neighbour.id}/spaces`, route => route.fulfill({ status: 503, json: {} }));
    await page.goto(`/#administration=${empty.id}&rubrique=membres`);
    await button(page, 'Modifier les accès de Camille Martin').click();
    const access = page.getByRole('dialog', { name: 'Accès de Camille Martin', exact: true });
    await expect(access).toContainText('Cet espace n’a pas encore de salon.');
    await page.keyboard.press('Escape');
    await expect(access).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);

    // La recherche porte sur tous les espaces, même quand un seul est choisi.
    await button(page, 'Retour à l’accueil').click();
    await expect(spaceButton(page, 'Atelier neuf')).toBeVisible();
    await searchContents(page, 'Salon du voisin');
    await expect(page.getByRole('alert').filter({ hasText: 'Le service est indisponible pour le moment.' })).toBeVisible();
  });

  test('the browser history leaves a dialog in place while it saves', async ({ page, browser, baseURL }) => {
    test.setTimeout(90_000);
    const s = await studio(browser, baseURL, page, 'Studio Horizon');
    const lina = `${s.path}/members/${s.people.lina.id}`;
    const dialog = page.getByRole('dialog');
    async function save(path, act, doing, delta) {
      const answer = Promise.withResolvers();
      await page.route(`**${path}`, async route => { await answer.promise; return route.continue(); }, { times: 1 });
      const shown = await page.evaluate(() => window.location.href);
      await act();
      await expect(doing).toBeDisabled();
      expect(await step(page, delta)).toBe(shown);
      await expect(dialog).toBeVisible();
      answer.resolve();
    }
    async function invite(delta) {
      const create = button(dialog, 'Créer un lien d’invitation');
      await save(`${s.path}/invites`, () => create.click(), create, delta);
      await expect(page.getByLabel('Lien d’invitation à usage unique')).toHaveValue(/#organization-invite=/u);
      await page.keyboard.press('Escape');
    }
    try {
      await page.goto('/');
      await manageOrganization(page, s.organization.id);
      await openAdminSection(page, 'Membres');
      await test.step('room access', async () => {
        await button(page, 'Modifier les accès de Lina Moreau').click();
        for (const name of ['Produit', 'Recherche']) await dialog.getByRole('combobox', { name, exact: true }).selectOption('commenter');
        await save(`/api/spaces/${s.produit.id}/members/${s.people.lina.id}`, () => button(dialog, 'Enregistrer les accès').click(), button(dialog, 'Enregistrement…'));
        await expect(dialog).toHaveCount(0);
        await expect(page.getByRole('status').filter({ hasText: 'Accès de Lina Moreau enregistrés.' })).toBeVisible();
        await expect(memberRow(page, 'Lina Moreau')).toContainText(/Commentateur\s\(2\)/u);
      });
      await test.step('invitation', async () => {
        await button(page, 'Inviter').click();
        await invite();
      });
      await test.step('removal', async () => {
        await button(page, 'Actions pour Lina Moreau').click();
        await page.getByRole('menuitem', { name: 'Retirer de l’espace', exact: true }).click();
        await save(lina, () => button(dialog, 'Retirer de l’espace').click(), button(dialog, 'Retrait…'));
        await expect(dialog).toHaveCount(0);
        await expect(memberRows(page)).toHaveCount(2);
      });
      await step(page);
      await expect(heading(page, 'Vue d’ensemble')).toBeVisible();
      await test.step('a board ahead in the history', async () => {
        await json(await page.request.post('/api/boards', { data: { name: 'Carnet de bord' } }), 201);
        await page.goto('/');
        // L’espace administré reste choisi au rechargement ; ce tableau est personnel.
        await chooseOrganization(page, '');
        await page.locator('.board-card').filter({ hasText: 'Carnet de bord' }).click();
        await expect(button(page, 'Mes tableaux')).toBeVisible();
        await step(page);
        await (await openSpaceMenu(page)).getByRole('menuitem', { name: 'Inviter dans Studio Horizon', exact: true }).click();
        await invite(1);
      });
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await s.close();
    }
  });

  for (const [first, second, slow] of [['organizations', 'boards'], ['boards', 'organizations'], ['organizations', 'boards', true]]) {
    test(`an account replaced during the administration leaves no address and no refusal when ${first} answer first${slow ? ', on a busy page' : ''}`, async ({ page }) => {
      // Une page occupée : ce que l’affichage prévoit pour plus tard passe après la réponse suivante.
      if (slow) await page.addInitScript(() => {
        const { postMessage } = MessagePort.prototype;
        MessagePort.prototype.postMessage = function (...args) { setTimeout(() => postMessage.apply(this, args), 150); };
      });
      await registerByApi(page, 'Camille Martin');
      const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Atelier neuf' } }), 201);
      const late = Promise.withResolvers();
      let replaced = false;
      await page.route(`**/api/${second}`, async route => { if (replaced) await late.promise; return route.continue(); });
      await page.goto(`/#administration=${organization.id}&rubrique=membres`);
      await expect(memberRows(page)).toHaveCount(1);
      const steps = await page.evaluate(() => window.history.length);
      await registerByApi(page, 'Robin Petit');
      replaced = true;
      const answered = page.waitForResponse(response => new URL(response.url()).pathname === `/api/${first}`);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect((await answered).status()).toBe(403);
      await expect(members(page)).toHaveCount(0);
      late.resolve();
      await expect(page.getByRole('alert').filter({ hasText: 'Le compte actif a changé.' })).toHaveCount(2);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Accueil');
      await expect(page.getByRole('alert').filter({ hasText: 'Cet espace n’est pas accessible' })).toHaveCount(0);
      expect(new URL(page.url()).hash).toBe('');
      expect(await page.evaluate(() => window.history.length)).toBe(steps);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    });
  }

  test('several room changes stop at a refusal, keep what is done and finish on a second try', async ({ page, browser, baseURL }) => {
    const s = await studio(browser, baseURL, page, 'Studio Horizon');
    try {
      const writes = [];
      let refusing = true;
      await page.route(url => url.pathname.endsWith(`/members/${s.people.lina.id}`), route => {
        writes.push(new URL(route.request().url()).pathname.split('/')[3]);
        return refusing && writes.length === 2 ? route.fulfill({ status: 503, json: {} }) : route.continue();
      });
      await page.goto(`/#administration=${s.organization.id}&rubrique=membres`);
      await button(page, 'Modifier les accès de Lina Moreau').click();
      const access = page.getByRole('dialog', { name: 'Accès de Lina Moreau', exact: true });
      for (const name of ['Produit', 'Recherche']) await access.getByRole('combobox', { name, exact: true }).selectOption('commenter');
      await button(access, 'Enregistrer les accès').dblclick();
      await expect(access.getByRole('alert')).toContainText(/Salon «\sRecherche\s»\s: Le service est indisponible/u);
      expect(writes).toEqual([s.produit.id, s.recherche.id]);
      // La relecture a montré ce qui est déjà enregistré : seul le reste repart.
      await expect(memberRow(page, 'Lina Moreau')).toContainText(/Commentateur\s\(1\)/u);
      refusing = false;
      await expect(button(access, 'Enregistrer les accès')).toBeEnabled();
      await button(access, 'Enregistrer les accès').click();
      await expect(access).toHaveCount(0);
      await expect(memberRow(page, 'Lina Moreau')).toContainText(/Commentateur\s\(2\)/u);
      expect(writes).toEqual([s.produit.id, s.recherche.id, s.recherche.id]);
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await s.close();
    }
  });
});

test('nothing of an account stays on screen or in the address after it leaves', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const s = await studio(browser, baseURL, page, 'Studio Horizon');
  try {
    await page.goto('/');
    await (await openSpaceMenu(page)).getByRole('menuitem', { name: 'Inviter dans Studio Horizon', exact: true }).click();
    await button(page, 'Créer un lien d’invitation').click();
    await expect(page.getByLabel('Lien d’invitation à usage unique')).toHaveValue(/#organization-invite=/u);
    await registerByApi(page, 'Robin Petit');
    const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await focus();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Tout ce qui montre des données du compte se ferme de même. Chaque étape repart du compte arrivé à la précédente.
    const account = () => button(page, 'Mon compte').click();
    for (const [name, open, content = '', shown = page.getByRole('dialog', { name, exact: true })] of [
      ['Tableaux archivés', () => button(page, 'Tableaux archivés').click(), 'Ancien projet'],
      ['Sessions du compte', async () => { await account(); await page.getByRole('menuitem', { name: 'Gérer mes sessions', exact: true }).click(); }],
      ['Activité', () => button(page, 'Activité').click()],
      ['Mon compte', account, '@example.test', page.locator('.home-account-card')],
    ]) await test.step(name, async () => {
      const { board } = await json(await page.request.post('/api/boards', { data: { name: 'Ancien projet' } }), 201);
      await json(await page.request.delete(`/api/boards/${board.id}`));
      await page.goto('about:blank');
      await page.goto('/');
      await expect(page.getByText('Créez un tableau pour commencer à poser vos idées.', { exact: true })).toBeVisible();
      await open();
      await expect(shown).toContainText(content);
      await registerByApi(page, 'Noa Garnier');
      await focus();
      await expect(shown).toHaveCount(0);
    });

    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Atelier Robin' } }), 201);
    await page.goto('about:blank');
    await page.goto(`/#administration=${organization.id}&rubrique=journal`);
    await expect(heading(page, 'Journal d’audit')).toBeVisible();
    await button(page, 'Mon compte').click();
    await page.getByRole('menuitem', { name: 'Se déconnecter', exact: true }).click();
    await expect(heading(page, 'Ouvrez votre espace')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
  } finally { await s.close(); }
});

test('an accepted invitation shows in the members and by name in the journal without reloading', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const guest = await context.newPage();
    await Promise.all([registerByApi(owner, 'Camille Martin'), registerByApi(guest, 'Lou Bernard')]);
    const { organization } = await json(await owner.request.post('/api/organizations', { data: { name: 'Studio Nord' } }), 201);
    await owner.goto('/');
    await manageOrganization(owner, organization.id);
    await openAdminSection(owner, 'Membres');
    await expect(memberRows(owner)).toHaveCount(1);
    await openAdminSection(owner, 'Vue d’ensemble');
    const { token } = await json(await owner.request.post(`/api/organizations/${organization.id}/invites`, { data: {} }), 201);
    await json(await guest.request.post('/api/organization-invites/redeem', { data: { token } }));
    await openAdminSection(owner, 'Journal d’audit');
    await expect(sections(owner)['Journal d’audit'].getByText('Lou Bernard').first()).toBeVisible();
    await openAdminSection(owner, 'Membres');
    await expect(memberRow(owner, 'Lou Bernard')).toBeVisible();
  } finally { await context.close(); }
});
