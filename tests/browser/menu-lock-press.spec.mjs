import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, grantByApi, openBoardHistory, registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

for (const input of ['Espace', 'souris']) {
  test(`le menu conserve les verrous observés à l’appui même si le libellé reste identique (${input})`, async ({ page, request }, testInfo) => {
    // Anne modifie le tableau sans l’animer : son menu verrouille d’un geste, sans choix de niveau.
    const email = await registerByApi(page, 'Anne Sélection');
    await registerByApi({ request }, 'Lou Propriétaire');
    const { user } = await (await request.get('/api/auth/me')).json();
    const objects = ['rect', 'ellipse', 'text'].map((type, index) => ({
      id: randomUUID(), type, text: 'ABC'[index], locked: index !== 2,
      x: -265 + index * 190, y: -70, w: 150, h: 115,
    }));
    const imported = await request.post('/api/boards/import', { data: { name: 'Verrous du menu', objects } });
    expect(imported.status()).toBe(201);
    const { board: { id } } = await imported.json();
    await grantByApi({ request }, id, email, 'editor');
    const path = '/api/boards/' + id;
    const locks = path + '/object-lock';
    const read = async () => (await page.request.get(path)).json();
    const { revision } = await read();
    const { draftScope } = await (await request.get(path)).json();

    await page.goto('/?board=' + id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const canvas = page.getByTestId('board-canvas');
    await canvas.press('Control+Shift+a');
    await canvas.press('Shift+F10');
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
    await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true }).getByText('3 objets', { exact: true })).toBeVisible();
    await openBoardHistory(page);
    const activity = value => page.getByRole('heading', { name: 'Activité · Révision ' + value, exact: true });
    await expect(activity(revision)).toBeVisible();
    await canvas.press('Shift+F10');
    const lock = page.getByRole('menuitem', { name: 'Verrouiller', exact: true });
    if (input === 'Espace') {
      await page.keyboard.press('v');
      await expect(lock).toBeFocused();
      await page.keyboard.down('Space');
    } else {
      await lock.hover();
      await page.mouse.down();
    }

    // Lou déverrouille A. B reste verrouillé et C libre, le menu garde donc la même action.
    const remote = await request.post(locks, {
      headers: { 'X-Canevif-Account': user.id },
      data: { selection: true, requestId: randomUUID(), draftScope, observedRevision: revision,
        items: [objects[0], objects[2]].map(object => ({ objectId: object.id, expectedLocked: object.locked, locked: false })) },
    });
    expect(remote.status()).toBe(201);
    await expect(activity(revision + 1)).toBeVisible();
    await expect(lock).toBeVisible();
    if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('appui.png') });
    const result = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === locks);
    if (input === 'Espace') await page.keyboard.up('Space');
    else await page.mouse.up();
    const response = await result;
    const after = await read();
    expect({ status: response.status(), observed: response.request().postDataJSON().observedRevision,
      revision: after.revision, locks: after.objects.map(object => object.locked) })
      .toEqual({ status: 409, observed: revision, revision: revision + 1, locks: [false, true, false] });
    await expect(page.getByText('Un objet ou son verrou a changé. Relisez la sélection.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeDisabled();
    await expect(canvas).toBeFocused();
    if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('conflit.png') });

    await canvas.press('Shift+F10');
    await lock.press('Enter');
    await expect(activity(revision + 3)).toBeVisible();
    expect((await read()).objects.map(object => object.locked)).toEqual([true, true, true]);
  });
}
