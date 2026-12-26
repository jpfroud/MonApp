import { expect, test } from '@playwright/test';
import { makeBoard, registerByApi } from './support.mjs';
import { chooseOrganization } from './home-support.mjs';

const settingsTitle = 'Classification par défaut du salon';
const settingName = 'Niveau par défaut pour les nouveaux tableaux';
const organizationName = 'Organisation des projets classifiés';
const overrideName = 'Espace projet sensible';
const inheritedName = 'Espace projet courant';
const level = (id, name, color) => ({ id, name, color, description: '', guidelineUrl: null });
const publicLevel = level('public', 'Diffusion autorisée', 'blue');
const internalLevel = level('internal', 'Usage interne', 'teal');
const restrictedLevel = level('restricted', 'Accès restreint', 'red');
const describeLevel = ({ id, name }) => ({ id, name });
const catalog = { labels: [publicLevel, internalLevel, restrictedLevel], defaultId: internalLevel.id };
const pin = user => ({ 'X-Canevif-Account': user.id });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const spaceEndpoint = id => `/api/spaces/${id}/classification-default`;

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function chooseSpace(page, organizationId, name) {
  await chooseOrganization(page, organizationId);
  const spaces = page.getByRole('list', { name: 'Accès rapide aux salons', exact: true });
  const target = button(spaces, name);
  await target.click();
  await expect(target).toHaveAttribute('aria-current', 'true');
  const settings = page.getByRole('button', { name: 'Accès et réglages', exact: true });
  if (await settings.isVisible()) await settings.click();
}

test('a space default survives a stale owner edit and applies only to future boards in that space', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const editorContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const editorPage = await editorContext.newPage();
    await Promise.all([registerByApi(page, 'Nora Classification'), registerByApi(editorPage, 'Alix Espace')]);
    const [{ user: owner }, { user: editor }] = await Promise.all([
      page.request.get('/api/auth/me').then(jsonResponse => json(jsonResponse)),
      editorPage.request.get('/api/auth/me').then(jsonResponse => json(jsonResponse)),
    ]);
    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: organizationName } }), 201);
    const organizationPath = `/api/organizations/${organization.id}`;
    const catalogPath = `${organizationPath}/classification`;
    const { state: draft } = await json(await page.request.put(catalogPath, { headers: pin(owner), data: { expectedVersion: 0, catalog } }));
    const { state: published } = await json(await page.request.post(`${catalogPath}/publish`, { headers: pin(owner), data: { expectedVersion: draft.version } }));
    const { space: override } = await json(await page.request.post(`${organizationPath}/spaces`, { data: { name: overrideName } }), 201);
    const { space: inherited } = await json(await page.request.post(`${organizationPath}/spaces`, { data: { name: inheritedName } }), 201);
    const { token } = await json(await page.request.post(`${organizationPath}/invites`), 201);
    await json(await editorPage.request.post('/api/organization-invites/redeem', { data: { token } }));
    for (const spaceId of [override.id, inherited.id]) {
      await json(await page.request.put(`/api/spaces/${spaceId}/members/${editor.id}`, { data: { role: 'editor' } }));
    }
    const { board: existing } = await json(await page.request.post('/api/boards', { data: { name: 'Tableau avant le réglage', spaceId: override.id } }), 201);
    const readBoardLevel = async id => (await json(await page.request.get(`/api/boards/${id}/classification`, { headers: pin(owner) }))).classification.labelId;
    const path = spaceEndpoint(override.id);
    const readSpace = async id => (await json(await page.request.get(spaceEndpoint(id), { headers: pin(owner) }))).classification;
    const initial = await readSpace(override.id);
    expect(initial).toMatchObject({ version: 0, catalogVersion: published.publishedVersion, overrideId: null, organizationDefaultId: internalLevel.id });
    expect(await readBoardLevel(existing.id)).toBe(internalLevel.id);

    await page.goto('/');
    await chooseSpace(page, organization.id, overrideName);
    const title = page.getByText(settingsTitle, { exact: true });
    await title.click();
    const settings = page.locator('details').filter({ has: title });
    const selection = settings.getByRole('combobox', { name: settingName, exact: true });
    const save = button(settings, 'Enregistrer');
    await expect(selection).toHaveValue('');
    await expect(selection.getByRole('option', { name: `Hériter de l’organisation (${internalLevel.name})`, exact: true })).toHaveCount(1);
    await selection.selectOption(restrictedLevel.id);

    const { classification: competing } = await json(await page.context().request.put(path, {
      headers: pin(owner), data: { expectedVersion: initial.version, catalogVersion: initial.catalogVersion, labelId: publicLevel.id },
    }));
    expect(competing).toMatchObject({ version: 1, overrideId: publicLevel.id });

    const stale = page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === 'PUT');
    await save.click();
    const rejected = await stale;
    expect(rejected.status()).toBe(409);
    expect(await rejected.json()).toMatchObject({ code: 'space_classification_changed' });
    await expect(settings.getByRole('alert')).toContainText('Votre choix est conservé.');
    await expect(selection).toHaveValue(restrictedLevel.id);
    await expect(save).toBeDisabled();
    expect(await readSpace(override.id)).toEqual(competing);

    await button(settings, 'Actualiser').click();
    await expect(save).toBeEnabled();
    await expect(selection).toHaveValue(restrictedLevel.id);
    await save.click();
    await expect(settings.getByRole('status')).toHaveText('Classification par défaut enregistrée.');
    expect(await readSpace(override.id)).toMatchObject({ version: 2, overrideId: restrictedLevel.id });
    expect(await readSpace(inherited.id)).toMatchObject({ version: 0, overrideId: null, organizationDefaultId: internalLevel.id });

    const newer = await makeBoard(page, 'Tableau créé dans l’espace sensible');
    await expect(page.getByRole('banner').locator('.board-classification')).toHaveText(restrictedLevel.name);
    expect(await readBoardLevel(newer)).toBe(restrictedLevel.id);
    expect(await readBoardLevel(existing.id)).toBe(internalLevel.id);

    await editorPage.goto('/');
    await chooseSpace(editorPage, organization.id, inheritedName);
    await expect(editorPage.getByText(settingsTitle, { exact: true })).toHaveCount(0);
    await json(await editorPage.request.get(spaceEndpoint(inherited.id), { headers: pin(editor) }), 403);
    await json(await editorPage.request.put(spaceEndpoint(inherited.id), {
      headers: pin(editor), data: { expectedVersion: 0, catalogVersion: published.publishedVersion, labelId: publicLevel.id },
    }), 403);
    await makeBoard(editorPage, 'Tableau créé dans l’espace hérité');
    await expect(editorPage.getByRole('banner').locator('.board-classification')).toHaveText(internalLevel.name);

    const { events } = await json(await page.request.get(`${organizationPath}/audit?type=space.classification.default_changed&affected=${override.id}`));
    expect(events.map(event => ({ actorId: event.actorId, spaceId: event.spaceId, classification: event.classification }))).toEqual([
      { actorId: owner.id, spaceId: override.id, classification: { previous: describeLevel(publicLevel), label: describeLevel(restrictedLevel), reason: null } },
      { actorId: owner.id, spaceId: override.id, classification: { previous: null, label: describeLevel(publicLevel), reason: null } },
    ]);
  } finally {
    await editorContext.close();
  }
});
