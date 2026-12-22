import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup, showObjectProperties, openBoardSearch } from './support.mjs';

const label = 'Importer un organigramme CSV';
const button = (view, name) => view.getByRole('button', { name, exact: true });
const header = 'PersonID,SupervisorID,Name,Title\n';
const csv = header + 'a,,Aïcha,Direction\nb,a,Lina,Analyste\nc,b,Nassim,Études\n';

test('a CSV organigram publishes native relations in a single undoable edit', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Lou Édition'), registerByApi(reader, 'Camille Lecture')]);
    const id = await createBoardByApi(page, 'Organigramme de recette');
    await grantByApi(page, id, readerEmail, 'viewer');
    const path = '/api/boards/' + id;
    const remoteWrites = [];
    reader.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== path + '/live') return;
      socket.on('framereceived', ({ payload }) => {
        const frame = JSON.parse(payload.toString());
        if (frame.type === 'op' || frame.type === 'ops') remoteWrites.push(frame);
      });
    });
    const snapshot = async () => {
      const response = await reader.request.get(path);
      expect(response.status()).toBe(200);
      return response.json();
    };
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([page, reader].map(view => view.goto('/?board=' + id)));
    for (const view of [page, reader]) await expect(view.locator('#connection-status')).toContainText('En direct');

    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Insérer et importer');
    await expect(button(reader, label)).toHaveCount(0);
    await button(reader, 'Fermer les options').click();

    const options = button(page, 'Options du tableau');
    await options.press('Enter');
    await showBoardOptionsGroup(page, 'Insérer et importer', 'keyboard');
    await button(page, label).press('Enter');
    const dialog = page.getByRole('dialog', { name: label, exact: true });
    const source = dialog.getByRole('textbox', { name: 'Contenu CSV', exact: true });
    const confirm = button(dialog, 'Insérer l’organigramme');
    await expect(source).toBeFocused();
    await source.fill(header + 'a,b,Aïcha,\nb,a,Lina,');
    await button(dialog, 'Prévisualiser').press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText(/cycle/u);
    await expect(confirm).toBeDisabled();
    expect((await snapshot()).revision).toBe(0);
    expect(remoteWrites).toHaveLength(0);

    await dialog.getByLabel('Fichier CSV').setInputFiles({
      name: 'organigramme.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
    });
    await expect(source).toHaveValue(csv);
    await button(dialog, 'Prévisualiser').press('Enter');
    const image = dialog.getByRole('img', { name: 'Aperçu de l’organigramme', exact: true });
    await expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth > 0)).toBe(true);
    await expect(dialog.getByRole('status')).toHaveText('3 personnes');
    await dialog.getByText('Lire les relations hiérarchiques', { exact: true }).press('Enter');
    await expect(dialog.getByRole('list', { name: 'Relations hiérarchiques' })).toContainText('Lina · Analyste · Responsable Aïcha');
    expect((await snapshot()).revision).toBe(0);
    await confirm.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(options).toBeFocused();
    await expect.poll(() => remoteWrites.length).toBe(1);

    function checkObjects(objects) {
      expect(objects).toHaveLength(5);
      const root = objects.find(object => object.text === 'Aïcha\nDirection');
      const analyst = objects.find(object => object.text === 'Lina\nAnalyste');
      const report = objects.find(object => object.text === 'Nassim\nÉtudes');
      expect(root).toMatchObject({ type: 'rect' });
      expect(analyst).toMatchObject({ type: 'rect' });
      expect(report).toMatchObject({ type: 'rect' });
      expect(objects).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'connector', fromId: root.id, toId: analyst.id }),
        expect.objectContaining({ type: 'connector', fromId: analyst.id, toId: report.id }),
      ]));
      return analyst;
    }
    const original = await snapshot();
    expect(original.revision).toBe(5);
    const originalAnalyst = checkObjects(original.objects);
    expect(remoteWrites[0]).toMatchObject({ type: 'ops' });
    expect(remoteWrites[0].operations.map(({ op }) => op.kind)).toEqual(Array(5).fill('create'));

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(() => remoteWrites.length).toBe(2);
    expect(remoteWrites[1].operations.map(({ op }) => op.kind)).toEqual(Array(5).fill('delete'));
    expect(await snapshot()).toMatchObject({ revision: 10, objects: [] });

    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(() => remoteWrites.length).toBe(3);
    const restored = await snapshot();
    expect(restored.revision).toBe(15);
    const restoredAnalyst = checkObjects(restored.objects);
    expect(restoredAnalyst.id).not.toBe(originalAnalyst.id);

    const plan = view => view.getByRole('complementary', { name: 'Rechercher', exact: true });
    await openBoardSearch(page);
    await plan(page).getByRole('button', { name: /^Lina/u }).click();
    await showObjectProperties(page);
    const x = page.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    const nextX = restoredAnalyst.x + 96;
    await x.fill(String(nextX));
    await x.blur();
    await expect.poll(async () => (await snapshot()).revision).toBe(16);
    expect(checkObjects((await snapshot()).objects)).toMatchObject({ id: restoredAnalyst.id, x: nextX });
  } finally { await context.close(); }
});
