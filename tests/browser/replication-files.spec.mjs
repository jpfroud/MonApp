import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { expectedDownloadFilename, registerByApi, showBoardOptionsGroup } from './support.mjs';
import { manageOrganization } from './home-support.mjs';

test.use({ serviceWorkers: 'block', acceptDownloads: true });

const filesTitle = 'Fichiers du tableau';
const classificationTitle = 'Classification du tableau';
const publicationTitle = 'Confirmer la publication';
const fileName = 'Compte rendu — atelier.txt';
const fileBytes = Buffer.from('Synthèse de l’atelier de recette.\n', 'utf8');
const button = (view, name) => view.getByRole('button', { name, exact: true });
const pin = user => ({ 'X-MonApp-Account': user.id });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function openBoard(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function openBoardDialog(page, name, group = 'Insérer et importer') {
  await button(page, 'Options du tableau').click();
  const options = await showBoardOptionsGroup(page, group);
  await button(options, name).click();
  const dialog = page.getByRole('dialog', { name, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('publishing a replication restriction disables a live editor download while board owners retain access', async ({ page, browser, baseURL, browserName }) => {
  test.setTimeout(120_000);
  const editorContext = await browser.newContext({ baseURL, serviceWorkers: 'block', acceptDownloads: true });
  try {
    const editor = await editorContext.newPage();
    await Promise.all([registerByApi(page, 'Nora Politique'), registerByApi(editor, 'Camille Édition')]);
    const { user: ownerAccount } = await json(await page.request.get('/api/auth/me'));
    const { user: editorAccount } = await json(await editor.request.get('/api/auth/me'));
    const ownerHeaders = pin(ownerAccount);
    const editorHeaders = pin(editorAccount);
    const { organization } = await json(await page.request.post('/api/organizations', { data: { name: 'Organisation de la recette' } }), 201);
    const organizationPath = `/api/organizations/${organization.id}`;
    const adminPath = `${organizationPath}/classification`;
    const { space } = await json(await page.request.post(`${organizationPath}/spaces`, { data: { name: 'Espace de l’atelier' } }), 201);
    const { token } = await json(await page.request.post(`${organizationPath}/invites`), 201);
    await json(await editor.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put(`/api/spaces/${space.id}/members/${editorAccount.id}`, { data: { role: 'editor' } }));

    const catalog = { defaultId: 'controlled', labels: [
      { id: 'open', name: 'Ouvert au projet', description: '', color: 'teal', guidelineUrl: null },
      { id: 'controlled', name: 'Diffusion ciblée', description: '', color: 'amber', guidelineUrl: null },
    ] };
    const { state: initialDraft } = await json(await page.request.put(adminPath, {
      headers: ownerHeaders, data: { expectedVersion: 0, catalog },
    }));
    await json(await page.request.post(`${adminPath}/publish`, { headers: ownerHeaders, data: { expectedVersion: initialDraft.version } }));
    const { board } = await json(await page.request.post('/api/boards', {
      data: { name: 'Fichiers et diffusion du projet', spaceId: space.id },
    }), 201);
    const boardPath = `/api/boards/${board.id}`;
    const filesPath = `${boardPath}/attachments`;
    const initial = await json(await editor.request.get(boardPath));
    expect(initial.board).toMatchObject({ role: 'editor', classification: { id: 'controlled' } });

    await Promise.all([openBoard(page, board.id), openBoard(editor, board.id)]);
    const [ownerFiles, editorFiles] = await Promise.all([openBoardDialog(page, filesTitle), openBoardDialog(editor, filesTitle)]);
    const picker = ownerFiles.getByLabel('Ajouter un fichier', { exact: true });
    await picker.setInputFiles({ name: fileName, mimeType: 'text/plain', buffer: fileBytes });
    const [upload] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'PUT' && new URL(response.url()).pathname.startsWith(`${filesPath}/`)),
      button(ownerFiles, 'Ajouter le fichier').click(),
    ]);
    expect(upload.status()).toBe(201);
    const filePath = new URL(upload.url()).pathname;
    const { files } = await json(await page.request.get(filesPath, { headers: ownerHeaders }));
    const file = files.find(candidate => `${filesPath}/${candidate.id}` === filePath);
    expect(file).toMatchObject({ name: fileName, byteLength: fileBytes.length });
    const editorList = editorFiles.getByRole('region', { name: 'Fichiers disponibles', exact: true });
    const editorDownload = button(editorList, `Télécharger ${fileName}`);
    const ownerDownload = button(ownerFiles, `Télécharger ${fileName}`);
    const blockedMessage = editorList.getByText('La classification réserve la lecture et le téléchargement des fichiers au propriétaire du tableau.', { exact: true });
    await expect(editorDownload).toBeEnabled();
    const whileOpen = await editor.request.get(filePath, { headers: editorHeaders });
    expect(whileOpen.status()).toBe(200);
    expect(await whileOpen.body()).toEqual(fileBytes);

    const administration = await page.context().newPage();
    await administration.goto('/');
    await manageOrganization(administration, organization.id);
    await administration.getByText('Classification des tableaux', { exact: true }).click();
    const catalogPanel = administration.locator('details.organization-classification');
    await catalogPanel.getByRole('button', { name: /^Diffusion ciblée\b/u }).click();
    const option = catalogPanel.getByRole('checkbox', { name: 'Restreindre la réplication', exact: true });
    const confirmation = catalogPanel.getByRole('group', { name: publicationTitle, exact: true });
    const publish = button(catalogPanel, 'Publier le catalogue');
    const confirm = button(confirmation, publicationTitle);

    async function saveDraft(restricted) {
      if (restricted) await option.check();
      else await option.uncheck();
      await button(catalogPanel, 'Enregistrer le brouillon').click();
      await expect(catalogPanel.getByText('Brouillon enregistré.', { exact: true })).toBeVisible();
    }

    async function publishDraft(impact) {
      await publish.click();
      await expect(confirmation.getByText(impact, { exact: true })).toBeVisible();
      await expect(confirm).toBeEnabled();
      await confirm.click();
      await expect(catalogPanel.getByText('Catalogue publié.', { exact: true })).toBeVisible();
      await expect(confirmation).toHaveCount(0);
    }

    await expect(option).not.toBeChecked();
    await saveDraft(true);
    await expect(editorDownload).toBeEnabled();
    await expect(blockedMessage).toHaveCount(0);
    await publishDraft('Réplication restreinte');

    await expect(editorDownload).toBeDisabled();
    await expect(blockedMessage).toBeVisible();
    await expect(editorList.getByText(fileName, { exact: true })).toBeVisible();
    await test.info().attach('panneau-fichiers-replication-restreinte', {
      body: await editorList.screenshot(), contentType: 'image/png',
    });
    const listing = await json(await editor.request.get(filesPath, { headers: editorHeaders }));
    expect(listing.files).toMatchObject([{ id: file.id, name: fileName, byteLength: fileBytes.length }]);
    const refused = await json(await editor.request.get(filePath, { headers: editorHeaders }), 403);
    expect(refused.code).toBe('board_replication_restricted');
    expect((await editor.request.head(filePath, { headers: editorHeaders })).status()).toBe(403);

    await expect(ownerDownload).toBeEnabled();
    const [download] = await Promise.all([page.waitForEvent('download'), ownerDownload.click()]);
    expect(download.suggestedFilename()).toBe(expectedDownloadFilename(fileName, browserName));
    expect(await readFile(await download.path())).toEqual(fileBytes);

    await button(editorFiles, 'Fermer').click();
    await expect(editorFiles).toHaveCount(0);
    const classification = await openBoardDialog(editor, classificationTitle, 'Gérer le tableau');
    const level = classification.getByRole('combobox', { name: 'Niveau', exact: true });
    await expect(level).toHaveValue('controlled');
    await expect(level).toBeEnabled();
    await expect(level.locator('option[value="open"]')).toBeDisabled();
    await expect(level.locator('option[value=""]')).toBeDisabled();
    await editor.keyboard.press('Escape');
    await expect(classification).toHaveCount(0);
    await openBoardDialog(editor, filesTitle);
    await expect(editorDownload).toBeDisabled();

    await saveDraft(false);
    await expect(editorDownload).toBeDisabled();
    await publishDraft('Restriction de réplication levée');
    await expect(editorDownload).toBeEnabled();
    await expect(blockedMessage).toHaveCount(0);
    const released = await editor.request.get(filePath, { headers: editorHeaders });
    expect(released.status()).toBe(200);
    expect(await released.body()).toEqual(fileBytes);

    const after = await json(await editor.request.get(boardPath));
    expect(after).toMatchObject({ revision: initial.revision, objects: initial.objects, board: { role: 'editor', classification: { id: 'controlled' } } });
  } finally {
    await editorContext.close();
  }
});
