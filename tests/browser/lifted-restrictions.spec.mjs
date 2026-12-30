// Le journal de l’espace dit qu’une restriction est tombée, d’un niveau à l’autre, puis que le tableau est parti.
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { manageOrganization } from './home-support.mjs';

test('une restriction levée et le départ qui la suit se lisent dans le journal de l’espace', async ({ page }) => {
  await registerByApi(page, 'Léonie Responsable');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const send = async (method, path, data) => {
    const response = await page.request.fetch(path, { method, data, headers: { 'X-Canevif-Account': user.id } });
    expect(response.ok(), `${method} ${path} ${await response.text()}`).toBe(true);
    return response.json();
  };
  const place = async name => {
    const { organization } = await send('POST', '/api/organizations', { name });
    const path = `/api/organizations/${organization.id}`;
    return { id: organization.id, path, room: (await send('POST', `${path}/spaces`, { name: `Salon ${name}` })).space };
  };
  const [from, to] = [await place('Départ'), await place('Arrivée')];
  const level = (id, name, restrictReplication) => ({ id, name, description: '', color: 'red', guidelineUrl: null, restrictReplication });
  const { state } = await send('PUT', `${from.path}/classification`, { expectedVersion: 0, catalog: { labels: [level('libre', 'Libre', false), level('prive', 'Privé', true)], defaultId: 'prive' } });
  await send('POST', `${from.path}/classification/publish`, { expectedVersion: state.version });
  const { board } = await send('POST', '/api/boards', { name: 'Dossier', spaceId: from.room.id });
  const path = `/api/boards/${board.id}`;
  const { classification } = await send('GET', `${path}/classification`);
  const { draftScope } = await send('GET', path);
  await send('PUT', `${path}/classification`, { expectedVersion: classification.version, catalogVersion: classification.catalogVersion, labelId: 'libre', reason: 'Relu', draftScope });
  const { preview } = await send('POST', `${path}/space-move/preview`, { destinationSpaceId: to.room.id, draftScope });
  await send('POST', `${path}/space-move`, { destinationSpaceId: to.room.id, draftScope, previewToken: preview.token });

  await page.goto('/');
  await manageOrganization(page, from.id, 'Journal d’audit');
  const actions = page.getByRole('list', { name: 'Actions de l’organisation', exact: true }).getByRole('listitem');
  const lift = actions.filter({ hasText: 'Restriction levée sur un tableau' });
  await expect(lift).toContainText(board.id);
  await expect(lift).toContainText('Privé · Copie et sortie du contenu réservées');
  await expect(lift).toContainText('Libre · Restriction levée');
  const gone = actions.filter({ hasText: 'Tableau parti vers un autre espace' });
  await expect(gone).toContainText('Dernière restriction levée avant ce départ');
  await expect(gone).toContainText('Privé · Copie et sortie du contenu réservées');
  await expect(gone).toContainText(board.id);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await lift.scrollIntoViewIfNeeded();
    expect(await gone.evaluate(item => item.scrollWidth <= item.clientWidth)).toBe(true);
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/journal-${width}.png` });
  }
});
