import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';
import { chooseAccountCommand } from './home-support.mjs';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const combo = (view, name) => view.getByRole('combobox', { name, exact: true });
const grid = view => view.getByRole('table', { name: 'Cellules du tableau', exact: true });
const summary = view => view.getByText('Vues sur cet appareil', { exact: true });
const choices = view => combo(view, 'Vue enregistrée');
const newName = view => view.getByLabel('Nom de la nouvelle vue', { exact: true });
const search = view => view.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });

async function openGrid(page, url) {
  await page.goto(url);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  const view = page.getByRole('region', { name: 'Données du tableau', exact: true });
  await expect(grid(view)).toBeVisible();
  await expect(summary(view)).toBeVisible();
  return view;
}

test('adding dependencies preserves an existing positional view until its columns lose their original identity', async ({ page }) => {
  await registerByApi(page, 'Vues historiques');
  const text = serializeTableText([['Projet', 'Statut'], ['Planification', 'Prête'], ['Publication', 'En attente']]);
  const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 540, h: 300, text };
  const entry = await page.request.post('/api/boards/import', { data: { name: 'Vue et dépendances', objects: [object] } });
  expect(entry.status()).toBe(201);
  const { board } = await entry.json();
  const url = '/?board=' + board.id + '#object=' + object.id;
  const view = await openGrid(page, url);
  const label = 'Vue de planification';
  await search(view).fill('Planification');
  await summary(view).click();
  await newName(view).fill(label);
  await button(view, 'Enregistrer la vue actuelle').click();
  await expect(view.getByRole('status').filter({ hasText: 'Vue enregistrée.' })).toBeVisible();

  await view.getByText('Dépendances entre les lignes', { exact: true }).click();
  await combo(view, 'Autre ligne').selectOption({ label: 'Ligne 2 · Publication' });
  await button(view, 'Ajouter la dépendance').click();
  await button(view, 'Enregistrer les cellules').click();
  const fieldsUrl = '/api/boards/' + board.id + '/table-fields/' + object.id;
  const readFields = async () => (await page.request.get(fieldsUrl, { headers: { 'X-Canevif-Table-Relations': '1' } })).json();
  await expect.poll(async () => (await readFields()).rowLayout?.legacyColumnIds.length).toBe(2);

  await page.reload();
  await showObjectProperties(page);
  await expect(summary(view)).toBeVisible();
  await expect(search(view)).toHaveValue('');
  await summary(view).click();
  await choices(view).selectOption({ label });
  await button(view, 'Appliquer la vue').click();
  await expect(search(view)).toHaveValue('Planification');

  await search(view).fill('');
  await view.getByText('Modifier les colonnes du tableau', { exact: true }).click();
  await button(view, 'Déplacer après').click();
  await button(view, 'Enregistrer les cellules').click();
  await expect.poll(async () => {
    const { fields, rowLayout } = await readFields();
    return fields[0].id === rowLayout.legacyColumnIds[1];
  }).toBe(true);
  await button(view, 'Appliquer la vue').click();
  await expect(view.getByText(/Les colonnes de cette vue ont changé/u)).toBeVisible();
  await expect(search(view)).toHaveValue('');
});

test('named table views survive reload on one device and remain private to the active account', async ({ page, browser, baseURL }) => {
  const memberContext = await browser.newContext({ baseURL });
  try {
    await registerByApi(page, 'Inès Organise');
    const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
    expect((await memberContext.request.post('/api/auth/register', { data: { ...credentials, name: 'Alma Consulte' } })).status()).toBe(201);
    const rows = [['Projet', 'Montant', 'Groupe'], ['Initiative Azur', '12,5', 'Nord'], ['Lot Ocre', '20', 'Sud']];
    const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 540, h: 300, text: serializeTableText(rows) };
    const fields = ['text', 'decimal', 'text'].map(kind => ({ id: randomUUID(), kind }));
    const imported = await page.request.post('/api/boards/import', { data: {
      name: 'Grille avec vues personnelles', objects: [object], tableFields: [{ objectId: object.id, fields }],
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, credentials.email, 'viewer');
    const url = `/?board=${board.id}#object=${object.id}`;
    const marker = 'Mes priorités Azur';
    const filter = 'Initiative Azur';
    const view = await openGrid(page, url);
    await search(view).fill(filter);
    await combo(view, 'Colonne du filtre').selectOption('0');
    await combo(view, 'Colonne du tri').selectOption('1');
    await combo(view, 'Sens du tri').selectOption('desc');
    await combo(view, 'Grouper les lignes').selectOption('2');
    await view.getByText('Colonnes affichées', { exact: true }).click();
    await view.getByRole('checkbox', { name: 'Afficher la colonne C', exact: true }).uncheck();
    await button(view, 'Monter la colonne B').click();
    await summary(view).click();
    await newName(view).fill(marker);
    await button(view, 'Enregistrer la vue actuelle').click();
    await expect(view.getByRole('status').filter({ hasText: 'Vue enregistrée.' })).toBeVisible();

    const encrypted = await page.evaluate(async ({ marker, filter }) => {
      const database = await new Promise((resolve, reject) => {
        const open = indexedDB.open('canevif-table-views', 1);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const records = await new Promise((resolve, reject) => {
          const read = database.transaction('views').objectStore('views').getAll();
          read.onsuccess = () => resolve(read.result);
          read.onerror = () => reject(read.error);
        });
        return records.length === 1 && records.every(record => {
          const ciphertext = new TextDecoder().decode(record.ciphertext);
          return record.iv.byteLength === 12 && record.ciphertext.byteLength > 0
            && !ciphertext.includes(marker) && !ciphertext.includes(filter)
            && Object.keys(record).sort().join(',') === 'ciphertext,id,iv,scope';
        });
      } finally { database.close(); }
    }, { marker, filter });
    expect(encrypted).toBe(true);

    await page.reload();
    await showObjectProperties(page);
    await expect(summary(view)).toBeVisible();
    await expect(search(view)).toHaveValue('');
    await summary(view).click();
    await choices(view).selectOption({ label: marker });
    await button(view, 'Appliquer la vue').click();
    await expect(search(view)).toHaveValue(filter);
    await expect(combo(view, 'Colonne du filtre')).toHaveValue('0');
    await expect(combo(view, 'Colonne du tri')).toHaveValue('1');
    await expect(combo(view, 'Sens du tri')).toHaveValue('desc');
    await expect(combo(view, 'Grouper les lignes')).toHaveValue('2');
    await expect(grid(view).getByRole('columnheader')).toHaveText([/^B\s*Décimal$/u, /^A\s*Texte$/u]);
    await expect(grid(view).getByRole('button', { name: 'Groupe « Nord »', exact: true })).toBeVisible();
    await expect(grid(view).getByRole('textbox', { name: 'Cellule A3', exact: true })).toHaveCount(0);

    await page.goto('/');
    await chooseAccountCommand(page, 'Se déconnecter');
    await expect(page.getByRole('heading', { name: 'Ouvrez votre espace' })).toBeVisible();
    await page.getByLabel('Adresse e-mail', { exact: true }).fill(credentials.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(credentials.password);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await expect(page.locator('#create-board')).toBeVisible();
    const readOnly = await openGrid(page, url);
    await expect(button(readOnly, 'Enregistrer les cellules')).toHaveCount(0);
    await summary(readOnly).click();
    await expect(newName(readOnly)).toBeEnabled();
    await expect(choices(readOnly).getByRole('option', { name: marker, exact: true })).toHaveCount(0);
    await newName(readOnly).fill('Ma vue de lecture');
    await button(readOnly, 'Enregistrer la vue actuelle').click();
    await expect(readOnly.getByRole('status').filter({ hasText: 'Vue enregistrée.' })).toBeVisible();
    await button(readOnly, 'Supprimer la vue').click();
    await expect(readOnly.getByRole('status').filter({ hasText: 'Vue supprimée.' })).toBeVisible();
    const snapshot = await page.request.get(`/api/boards/${board.id}`);
    expect(snapshot.status()).toBe(200);
    expect(await snapshot.json()).toMatchObject({ revision: 0, objects: [object] });
  } finally {
    await memberContext.close();
  }
});

test('two timeline settings given at once keep the proposed date, so the view can still be saved', async ({ page }) => {
  await registerByApi(page, 'Réglages rapprochés');
  const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 570, h: 320,
    text: serializeTableText([['Projet', 'Début', 'Livraison'], ['Alpha', '2032-02-20', '2032-04-04']]) };
  const fields = ['text', 'date', 'date'].map(kind => ({ id: randomUUID(), kind }));
  const imported = await page.request.post('/api/boards/import', { data: {
    name: 'Chronologie rapide', objects: [object], tableFields: [{ objectId: object.id, fields }],
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const view = await openGrid(page, '/?board=' + board.id + '#object=' + object.id);
  await summary(view).click();
  await view.getByRole('group', { name: 'Présentation des lignes', exact: true }).getByRole('button', { name: 'Chronologie', exact: true }).click();
  const timeline = view.getByRole('region', { name: 'Chronologie des lignes', exact: true });
  await expect(newName(view)).toBeEnabled();
  // Dans la même tâche : la date proposée par le premier réglage n’est pas encore retenue quand le second arrive.
  await timeline.evaluate(region => {
    const choose = (label, value) => {
      const select = [...region.querySelectorAll('label')].find(node => node.textContent.startsWith(label)).querySelector('select');
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    choose('Date de fin', '');
    choose('Échelle', 'week');
  });
  await expect(combo(view, 'Échelle')).toHaveValue('week');
  await expect(newName(view)).toBeEnabled();
  await newName(view).fill('Semaine');
  await button(view, 'Enregistrer la vue actuelle').click();
  await expect(view.getByRole('status').filter({ hasText: 'Vue enregistrée.' })).toBeVisible();
});

test('named Kanban and timeline views restore selection and period and reject incompatible fields atomically', async ({ page }) => {
  await registerByApi(page, 'Plans personnels');
  const rows = [
    ['Projet', 'Statut', 'Début', 'Livraison', 'Équipe', 'Alias'],
    ['Alpha', 'Prêt', '2032-02-20', '2032-04-04', 'Nord', 'Étape livraison'],
    ['Bêta', 'Ouvert', '2032-03-08', '2032-05-04', 'Sud', 'Étape formation'],
  ];
  const object = { id: randomUUID(), type: 'table', x: 35, y: 55, w: 570, h: 320, text: serializeTableText(rows) };
  const fields = ['text', 'text', 'date', 'date', 'text', 'text'].map(kind => ({ id: randomUUID(), kind }));
  const imported = await page.request.post('/api/boards/import', { data: {
    name: 'Modes de grille enregistrés', objects: [object], tableFields: [{ objectId: object.id, fields }],
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const url = '/?board=' + board.id + '#object=' + object.id;
  const laneName = 'Mon Kanban';
  const dateName = 'Ma semaine';
  const plainName = 'Mes cellules';
  const view = await openGrid(page, url);
  const mode = name => view.getByRole('group', { name: 'Présentation des lignes', exact: true })
    .getByRole('button', { name, exact: true });
  const save = async name => {
    await newName(view).fill(name);
    await button(view, 'Enregistrer la vue actuelle').click();
    await expect(view.getByRole('status').filter({ hasText: 'Vue enregistrée.' })).toBeVisible();
  };
  const apply = async name => {
    await choices(view).selectOption({ label: name });
    await button(view, 'Appliquer la vue').click();
  };
  const selectedLabel = (label, selected) => expect(combo(view, label).locator('option:checked')).toHaveText(selected);
  const lanes = view.getByRole('region', { name: 'Colonnes Kanban', exact: true });
  const timeline = view.getByRole('region', { name: 'Chronologie des lignes', exact: true });

  await summary(view).click();
  await save(plainName);
  await mode('Kanban').click();
  await combo(view, 'Colonne de regroupement').selectOption({ label: 'Équipe' });
  await combo(view, 'Titre des cartes').selectOption({ label: 'Alias' });
  await search(view).fill('Nord');
  await save(laneName);
  await mode('Chronologie').click();
  await search(view).fill('');
  await combo(view, 'Titre des lignes').selectOption({ label: 'Alias' });
  await combo(view, 'Date de début').selectOption({ label: 'Livraison' });
  await combo(view, 'Date de fin').selectOption({ label: 'Date unique' });
  await combo(view, 'Échelle').selectOption('week');
  await timeline.getByLabel('Aller à la date', { exact: true }).fill('2032-04-04');
  await save(dateName);
  expect((await (await page.request.get('/api/boards/' + board.id)).json()).revision).toBe(0);

  await page.reload();
  await showObjectProperties(page);
  await expect(grid(view)).toBeVisible();
  await summary(view).click();
  await apply(laneName);
  await expect(mode('Kanban')).toHaveAttribute('aria-pressed', 'true');
  await selectedLabel('Colonne de regroupement', 'Équipe');
  await selectedLabel('Titre des cartes', 'Alias');
  await expect(search(view)).toHaveValue('Nord');
  await expect(lanes.getByRole('heading', { name: 'Étape livraison', exact: true })).toBeVisible();
  await expect(lanes.getByRole('heading', { name: 'Étape formation', exact: true })).toHaveCount(0);
  await apply(dateName);
  await expect(mode('Chronologie')).toHaveAttribute('aria-pressed', 'true');
  await selectedLabel('Date de début', 'Livraison');
  await selectedLabel('Date de fin', 'Date unique');
  await selectedLabel('Titre des lignes', 'Alias');
  await expect(combo(view, 'Échelle')).toHaveValue('week');
  await expect(timeline.getByLabel('Aller à la date', { exact: true })).toHaveValue('2032-04-04');
  await expect(timeline.getByRole('listitem').filter({ hasText: 'Étape livraison' })).toBeVisible();

  await apply(plainName);
  await expect(mode('Grille')).toHaveAttribute('aria-pressed', 'true');
  await expect(grid(view)).toBeVisible();
  await view.getByText('Modifier les colonnes du tableau', { exact: true }).click();
  const structure = combo(view, 'Colonne à modifier dans le tableau');
  await structure.selectOption('4');
  await button(view, 'Déplacer avant').click();
  await button(view, 'Enregistrer les cellules').click();
  await expect(view.getByRole('status').filter({ hasText: 'Cellules enregistrées.' })).toBeVisible();

  await apply(dateName);
  await expect(mode('Chronologie')).toHaveAttribute('aria-pressed', 'true');
  await selectedLabel('Date de début', 'Livraison');
  await expect(timeline.getByLabel('Aller à la date', { exact: true })).toHaveValue('2032-04-04');
  await apply(laneName);
  await expect(mode('Kanban')).toHaveAttribute('aria-pressed', 'true');
  await selectedLabel('Colonne de regroupement', 'Équipe');
  await mode('Grille').click();
  await expect(structure).toBeVisible();
  await structure.selectOption('4');
  await view.getByRole('combobox', { name: 'Type de la colonne E', exact: true }).selectOption('text');
  await button(view, 'Enregistrer les cellules').click();
  await expect(view.getByRole('status').filter({ hasText: 'Cellules enregistrées.' })).toBeVisible();
  await mode('Kanban').click();
  await apply(dateName);
  await expect(view.getByRole('alert')).toContainText('Les colonnes de cette vue ont changé.');
  await expect(mode('Kanban')).toHaveAttribute('aria-pressed', 'true');
  await expect(search(view)).toHaveValue('Nord');
  expect((await (await page.request.get('/api/boards/' + board.id)).json()).revision).toBe(2);
});
