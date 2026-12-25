import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { registerByApi, showObjectProperties } from './support.mjs';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('a reader opens an explicitly published layout and loses that projection if replication is restricted', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    await registerByApi(page, 'Propriétaire de la grille partagée');
    const reader = await readerContext.newPage();
    await registerByApi(reader, 'Lectrice de la grille partagée');
    async function json(response, status = 200) {
      expect(response.status()).toBe(status);
      return response.json();
    }
    const { user: owner } = await json(await page.request.get('/api/auth/me'));
    const { user: observer } = await json(await reader.request.get('/api/auth/me'));
    const headers = { 'X-Canevif-Account': owner.id };
    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Équipe de la grille' } }), 201);
    const org = '/api/organizations/' + organization.id;
    const { space } = await json(await page.request.post(org + '/spaces', { data: { name: 'Vues de recette' } }), 201);
    const { token } = await json(await page.request.post(org + '/invites', { headers }), 201);
    await json(await reader.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put('/api/spaces/' + space.id + '/members/' + observer.id, { headers, data: { role: 'viewer' } }));
    async function publishPolicy(restrictReplication) {
      const policy = org + '/classification';
      const { state } = await json(await page.request.get(policy, { headers }));
      const label = { id: 'team', name: 'Usage équipe', color: 'blue', description: '', guidelineUrl: null, restrictReplication };
      const { state: draft } = await json(await page.request.put(policy, { headers, data: {
        expectedVersion: state.version, catalog: { labels: [label], defaultId: label.id },
      } }));
      return json(await page.request.post(policy + '/publish', { headers, data: { expectedVersion: draft.version } }));
    }
    await publishPolicy(false);
    const text = serializeTableText([['Projet', 'Statut'], ['Planification', 'Prête'], ['Publication', 'En attente']]);
    const object = { id: randomUUID(), type: 'table', x: 30, y: 30, w: 400, h: 220, text };
    const fields = [0, 1].map(() => ({ id: randomUUID(), kind: 'text' }));
    const { board } = await json(await page.request.post('/api/boards', { data: {
      name: 'Tableau de vues partagées', spaceId: space.id,
    } }), 201);
    const cookie = (await page.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
    const socket = connectBoard(baseURL, board.id, cookie.name + '=' + cookie.value);
    try {
      await socket.open;
      const { draftScope } = await socket.next(message => message.type === 'snapshot');
      async function apply(input) {
        const op = { id: randomUUID(), ...input };
        socket.send({ type: 'op', op, draftScope });
        return socket.next(message => message.type === 'op' && message.op.id === op.id);
      }
      const { revision: generation } = await apply({ kind: 'create', object });
      await apply({ kind: 'update', objectId: object.id, expectedText: text,
        expectedTableFields: { generation, fields: null }, patch: { text, tableFields: fields } });
      const confirmed = await json(await page.request.get('/api/boards/' + board.id + '/table-fields/' + object.id, { headers }));
      expect(confirmed).toMatchObject({ generation, fields });
    } finally { await socket.close(); }
    const url = '/?board=' + board.id + '#object=' + object.id;
    const shared = view => view.getByText('Vue partagée de la grille', { exact: true });
    const search = view => view.getByRole('searchbox', { name: 'Filtrer les lignes', exact: true });
    const sort = view => view.getByRole('combobox', { name: 'Colonne du tri', exact: true });
    const action = (view, name) => view.getByRole('button', { name, exact: true });
    const grid = current => current.getByRole('region', { name: 'Données du tableau', exact: true });

    await page.goto(url);
    await showObjectProperties(page);
    const ownerGrid = grid(page);
    await search(ownerGrid).fill('Planification');
    await sort(ownerGrid).selectOption('1');
    await shared(ownerGrid).click();
    await expect(ownerGrid.getByText('Aucune vue publiée.')).toBeVisible();
    await ownerGrid.getByLabel('Nom de la vue partagée', { exact: true }).fill('<Vue de livraison>');
    await action(ownerGrid, 'Publier la vue partagée').click();
    await expect(ownerGrid.getByText('Vue partagée publiée.')).toBeVisible();
    await expect(search(ownerGrid)).toHaveValue('Planification');

    await reader.goto(url);
    await showObjectProperties(reader);
    const readerGrid = grid(reader);
    await shared(readerGrid).click();
    await expect(readerGrid.getByText('<Vue de livraison>', { exact: true })).toBeVisible();
    await expect(readerGrid.getByLabel('Nom de la vue partagée', { exact: true })).toHaveCount(0);
    await search(readerGrid).fill('Publication');
    await action(readerGrid, 'Ouvrir la vue partagée').click();
    await expect(readerGrid.getByText('Vue partagée ouverte.')).toBeVisible();
    await expect(sort(readerGrid)).toHaveValue('1');
    await expect(search(readerGrid)).toHaveValue('');

    await shared(readerGrid).click();
    await search(readerGrid).fill('Publication');
    await publishPolicy(true);
    await expect(shared(readerGrid)).toHaveCount(0);
    await expect(sort(readerGrid)).toHaveValue('');
    await expect(search(readerGrid)).toHaveValue('Publication');
    await publishPolicy(false);
    await shared(readerGrid).click();
    await expect(readerGrid.getByText('<Vue de livraison>', { exact: true })).toBeVisible();

    await action(ownerGrid, 'Retirer la vue partagée').click();
    await expect(ownerGrid.getByText('Vue partagée retirée.')).toBeVisible();
    await action(readerGrid, 'Ouvrir la vue partagée').click();
    await expect(readerGrid.getByRole('alert')).toHaveText('La vue partagée a changé. Rechargez-la avant de l’ouvrir.');
    await action(readerGrid, 'Recharger la vue partagée').click();
    await expect(readerGrid.getByText('Aucune vue publiée.')).toBeVisible();
  } finally {
    await readerContext.close();
  }
});
