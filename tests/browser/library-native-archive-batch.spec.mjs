import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { createBoardByApi, registerByApi } from './support.mjs';
import { showHome } from './home-support.mjs';

test.use({ serviceWorkers: 'block' });

test('cancels a library archive before any download and retries the same selected boards', async ({ page }) => {
  await registerByApi(page, 'Anne Sauvegarde');
  await createBoardByApi(page, 'Atelier Azur');
  await createBoardByApi(page, 'Atelier Opale');
  await createBoardByApi(page, 'Cahier Quartz');
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let settle;
  const settled = new Promise(resolve => { settle = resolve; });
  const path = '**/api/boards/native-archive-batch';
  await page.route(path, async route => {
    try {
      const online = await route.fetch();
      await held;
      try { await route.fulfill({ response: online }); } catch { /* The browser may have closed the request. */ }
    } finally { settle(); }
  }, { times: 1 });
  const downloads = [];
  page.on('download', download => downloads.push(download));
  await page.goto('/');
  await showHome(page, 'Tableaux');
  await page.getByRole('button', { name: 'Sélectionner des tableaux', exact: true }).click();
  const select = name => page.getByRole('checkbox', { name: `Sélectionner « ${name} »`, exact: true });
  const panel = page.getByRole('group', { name: 'Sauvegarder les tableaux sélectionnés' });
  const backup = panel.getByRole('button', { name: 'Télécharger les sauvegardes' });
  const progress = panel.getByRole('progressbar', { name: 'Téléchargement des sauvegardes' });
  await expect(backup).toBeDisabled();
  await select('Atelier Azur').check();
  await expect(backup).toBeDisabled();
  await select('Atelier Opale').check();
  try {
    const first = page.waitForRequest(request => request.url().endsWith('/api/boards/native-archive-batch'));
    await backup.press('Enter');
    await first;
    await expect(progress).toBeVisible();
    await expect(select('Cahier Quartz')).toBeDisabled();
    const cancel = panel.getByRole('button', { name: 'Annuler le téléchargement' });
    await cancel.press('Escape');
    await expect(progress).toBeVisible();
    await expect(select('Atelier Azur')).toBeChecked();
    await cancel.click();
    await expect(panel.getByRole('status')).toHaveText('Téléchargement annulé.');
    await expect(progress).toHaveCount(0);
  } finally { release(); }
  await settled;
  expect(downloads).toHaveLength(0);
  await expect(select('Atelier Azur')).toBeChecked();
  await expect(select('Atelier Opale')).toBeChecked();
  await expect(select('Cahier Quartz')).not.toBeChecked();
  const saved = page.waitForEvent('download');
  await backup.click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe('sauvegardes-canevif.zip');
  const entries = unzipSync(await readFile(await download.path()));
  expect(Object.values(entries).map(bytes => JSON.parse(strFromU8(bytes)).name).sort()).toEqual(['Atelier Azur', 'Atelier Opale']);
  await expect(panel.getByRole('status')).toHaveText('2 sauvegardes prêtes.');
  expect(downloads).toHaveLength(1);
});
