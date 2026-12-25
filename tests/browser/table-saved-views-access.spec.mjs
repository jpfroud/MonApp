import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { sealedName } from '../../server/former-name.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { registerByApi, showObjectProperties } from './support.mjs';

test.use({ serviceWorkers: 'block', trace: 'off', screenshot: 'off', video: 'off' });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const savedViews = view => view.getByText('Vues sur cet appareil', { exact: true });
const nameInput = view => view.getByLabel('Nom de la nouvelle vue', { exact: true });
const selection = view => view.getByRole('combobox', { name: 'Vue enregistrée', exact: true });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function localRows(page, injectDamagedView = false) {
  return page.evaluate(inject => new Promise((resolve, reject) => {
    const open = indexedDB.open('canevif-table-views', 1);
    open.onupgradeneeded = () => open.transaction.abort();
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const transaction = database.transaction('views', inject ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('views');
      const read = store.getAll();
      read.onsuccess = () => {
        if (!inject) return;
        if (read.result.length !== 1) { transaction.abort(); return; }
        const original = read.result[0];
        const bytes = new Uint8Array(original.ciphertext.slice(0));
        bytes[0] ^= 0x80;
        store.add({ ...original, id: crypto.randomUUID(), ciphertext: bytes.buffer });
      };
      transaction.oncomplete = () => {
        database.close();
        resolve(read.result.map(record => ({ id: record.id, scope: record.scope })));
      };
      transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('Écriture de recette interrompue.')); };
    };
  }), injectDamagedView);
}

test('saved views cancel across a replication revocation and recover valid entries next to damaged ciphertext', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  let editor;
  let writer;
  try {
    editor = await context.newPage();
    await Promise.all([registerByApi(page, 'Maëlle Administre'), registerByApi(editor, 'Dario Organise')]);
    const { user: owner } = await json(await page.request.get('/api/auth/me'));
    const { user: author } = await json(await editor.request.get('/api/auth/me'));
    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Organisation des vues' } }), 201);
    const organizationPath = `/api/organizations/${organization.id}`;
    const { space } = await json(await page.request.post(`${organizationPath}/spaces`, { data: { name: 'Espace des vues' } }), 201);
    const { token } = await json(await page.request.post(`${organizationPath}/invites`), 201);
    await json(await editor.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put(`/api/spaces/${space.id}/members/${author.id}`, { data: { role: 'editor' } }));
    const classification = `${organizationPath}/classification`;
    const headers = { 'X-Canevif-Account': owner.id };
    const level = { id: 'team', name: 'Usage équipe', description: '', color: 'blue', guidelineUrl: null };
    async function publish(expectedVersion, restricted) {
      const catalog = { defaultId: level.id, labels: [restricted ? { ...level, restrictReplication: true } : level] };
      const { state: draft } = await json(await page.request.put(classification, { headers, data: { expectedVersion, catalog } }));
      const { state } = await json(await page.request.post(`${classification}/publish`, { headers, data: { expectedVersion: draft.version } }));
      return state.version;
    }
    const initialVersion = await publish(0, false);
    const { board } = await json(await page.request.post('/api/boards', { data: { name: 'Vues et droits', spaceId: space.id } }), 201);
    const table = { id: randomUUID(), type: 'table', x: 30, y: 30, w: 500, h: 300,
      text: serializeTableText([['Equipe', 'Priorité'], ['Azur', '1'], ['Ocre', '2']]) };
    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    writer = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    const operation = { kind: 'create', id: randomUUID(), object: table };
    writer.send({ type: 'op', draftScope, op: operation });
    const { revision } = await writer.next(message => message.type === 'op' && message.op.id === operation.id);
    await writer.close();
    writer = undefined;

    const destination = `/?board=${board.id}#object=${table.id}`;
    await editor.goto(destination);
    await editor.bringToFront();
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(editor);
    const view = editor.getByRole('region', { name: 'Données du tableau', exact: true });
    const excel = button(view, 'Exporter en Excel');
    await expect(excel).toBeEnabled();
    const search = view.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
    await savedViews(view).click();
    await expect(nameInput(view)).toBeEnabled();

    await editor.evaluate(sealed => {
      const release = Promise.withResolvers();
      const gate = { release: release.resolve, encrypted: false, writeAttempts: 0 };
      window.__tableViewGate = gate;
      const encrypt = SubtleCrypto.prototype.encrypt;
      SubtleCrypto.prototype.encrypt = async function(algorithm, key, data) {
        const ciphertext = await encrypt.call(this, algorithm, key, data);
        if (!gate.encrypted && typeof algorithm === 'object' && algorithm.additionalData &&
          new TextDecoder().decode(algorithm.additionalData).startsWith(`["${sealed}-table-view",`)) {
          gate.encrypted = true;
          await release.promise;
        }
        return ciphertext;
      };
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function(...args) {
        if (this.name === 'views' && this.transaction.db.name === 'canevif-table-views') gate.writeAttempts++;
        return add.apply(this, args);
      };
    }, sealedName);
    await search.fill('Ocre');
    await nameInput(view).fill('Tentative révoquée');
    await button(view, 'Enregistrer la vue actuelle').click();
    await expect.poll(() => editor.evaluate(() => window.__tableViewGate.encrypted)).toBe(true);

    const restrictedVersion = await publish(initialVersion, true);
    await expect(savedViews(view)).toHaveCount(0);
    await expect(excel).toBeDisabled();
    await expect(button(view, 'Exporter en CSV')).toBeDisabled();
    await expect(button(view, 'Enregistrer les cellules')).toBeVisible();
    await publish(restrictedVersion, false);
    await expect(savedViews(view)).toBeVisible();
    await expect(excel).toBeEnabled();
    await editor.evaluate(async () => {
      window.__tableViewGate.release();
      await new Promise(resolve => requestAnimationFrame(resolve));
    });
    expect(await localRows(editor)).toEqual([]);
    expect(await editor.evaluate(() => window.__tableViewGate.writeAttempts)).toBe(0);

    await savedViews(view).click();
    await search.fill('Azur');
    const validName = 'Vue autorisée';
    await nameInput(view).fill(validName);
    await button(view, 'Enregistrer la vue actuelle').click();
    await expect(view.getByRole('status').filter({ hasText: 'Vue enregistrée.' })).toBeVisible();
    const [valid] = await localRows(editor, true);
    expect(valid.scope).toEqual([author.id, board.id, table.id, revision]);

    await editor.reload();
    await showObjectProperties(editor);
    await savedViews(view).click();
    await expect(selection(view).getByRole('option', { name: validName, exact: true })).toHaveCount(1);
    const unreadable = selection(view).getByRole('option', { name: /^Vue illisible \d+$/u });
    await expect(unreadable).toHaveCount(1);
    await selection(view).selectOption(await unreadable.getAttribute('value'));
    await expect(button(view, 'Appliquer la vue')).toBeDisabled();
    await button(view, 'Supprimer la vue').click();
    await expect(unreadable).toHaveCount(0);

    await selection(view).selectOption({ label: validName });
    await button(view, 'Appliquer la vue').click();
    await expect(search).toHaveValue('Azur');
    expect(await localRows(editor)).toEqual([valid]);
    const snapshot = await json(await editor.request.get(`/api/boards/${board.id}`));
    expect(snapshot).toMatchObject({ revision, objects: [table], board: { role: 'editor' } });
  } finally {
    await editor?.evaluate(() => window.__tableViewGate?.release()).catch(() => {});
    await writer?.close();
    await context.close();
  }
});
