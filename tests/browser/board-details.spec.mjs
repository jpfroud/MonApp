import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

test('board details update live, appear in the library and respect editing rights', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [editor, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const [editorEmail, readerEmail] = await Promise.all([
      registerByApi(editor, 'Inès Rahmani'), registerByApi(reader, 'Tom Lenoir'), registerByApi(page, 'Lucie Fortin'),
    ]);
    const name = 'Étude du secteur nord';
    const id = await createBoardByApi(page, name);
    const path = `/api/boards/${id}`;
    const url = `/?board=${id}`;
    const description = 'Relevé hydrologique de la Bruyère';
    await Promise.all([grantByApi(page, id, editorEmail, 'editor'), grantByApi(page, id, readerEmail, 'viewer')]);
    await Promise.all([page.goto(url), editor.goto(url), reader.goto(url)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const openDetails = async view => {
      await view.getByRole('button', { name: 'Options du tableau', exact: true }).click();
      await showBoardOptionsGroup(view, 'Gérer le tableau');
      await view.getByRole('button', { name: 'Informations du tableau', exact: true }).click();
      return view.getByRole('dialog', { name: 'Informations du tableau', exact: true });
    };
    const readerDetails = await openDetails(reader);
    await expect(readerDetails.getByText('Lucie Fortin', { exact: true })).toBeVisible();
    await expect(readerDetails.getByRole('button', { name: 'Enregistrer', exact: true })).toHaveCount(0);
    const editorDetails = await openDetails(editor);
    await expect(editorDetails.getByRole('button', { name: 'Enregistrer', exact: true })).toBeDisabled();
    await editorDetails.getByRole('textbox', { name: 'Description', exact: true }).fill(description);
    await editorDetails.getByRole('combobox', { name: 'Statut du tableau', exact: true }).selectOption('in-review');
    await editorDetails.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(editorDetails).toHaveCount(0);
    await expect(editor.getByRole('button', { name: 'Options du tableau', exact: true })).toBeFocused();
    await expect(page.locator('.board-status-identity')).toHaveText('En révision');
    await expect(readerDetails.getByText(description, { exact: true })).toBeVisible();
    await expect(readerDetails.getByText('En révision', { exact: true })).toBeVisible();
    const stored = await (await page.request.get(path)).json();
    expect(stored.board).toMatchObject({ name, description, status: 'in-review' });
    expect(stored.revision).toBe(0);
    expect((await reader.request.patch(path, { data: { status: 'approved' } })).status()).toBe(403);

    await readerDetails.getByRole('button', { name: 'Terminé', exact: true }).click();
    await reader.locator('.home-mark').click();
    const filter = reader.getByRole('combobox', { name: 'Filtrer par statut', exact: true });
    await filter.selectOption('draft');
    await expect(reader.locator('.board-card')).toHaveCount(0);
    await filter.selectOption('in-review');
    await expect(reader.locator('.board-card')).toContainText(name);
    await reader.getByRole('searchbox', { name: 'Rechercher un tableau' }).fill('hydrologique');
    await expect(reader.locator('.board-card')).toContainText('En révision');
    await reader.getByRole('button', { name: 'Rechercher dans les contenus', exact: true }).click();
    const search = reader.getByRole('dialog', { name: 'Rechercher dans les contenus' });
    await search.getByRole('searchbox', { name: 'Mots à rechercher' }).fill('bruyere');
    await search.getByRole('button', { name: 'Rechercher', exact: true }).click();
    await expect(search.getByRole('listitem')).toContainText(description);
    await expect(search.getByRole('listitem')).toContainText('En révision');
    await search.getByRole('button', { name: new RegExp(name) }).click();
    await expect(reader.locator('.board-status-identity')).toHaveText('En révision');
    await openDetails(editor);
    await editorDetails.getByRole('textbox', { name: 'Description', exact: true }).fill('');
    await editorDetails.getByRole('combobox', { name: 'Statut du tableau', exact: true }).selectOption('');
    await editorDetails.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(reader.locator('.board-status-identity')).toHaveCount(0);
    await openDetails(reader);
    await expect(readerDetails.getByText('Sans statut', { exact: true })).toBeVisible();
    await expect(readerDetails.getByText(description, { exact: true })).toHaveCount(0);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
