import AxeBuilder from './axe.mjs';
import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chooseLibraryImport, registerByApi } from './support.mjs';

// Dossiers inventés, au format de tools/mural-export. Aucun contenu réel.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const digest = value => createHash('sha256').update(value).digest('hex').slice(0, 32);
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function exportFolder(folder, murals) {
  await mkdir(folder, { recursive: true });
  const index = { format: 'canevif-mural-export', version: 1, workspaces: [{ id: 'w', name: 'Mural' }], rooms: [{ id: '7', workspaceId: 'w', name: 'Recherche' }], murals: [], unreachable: [{ id: 'x' }] };
  for (const { id, title, email, text = title, updatedOn = 1, status = 'active' } of murals) {
    const directory = digest(id);
    index.murals.push({ id, directory, title, workspaceId: 'w', roomId: '7', status, updatedOn, state: 'saved' });
    const target = join(folder, 'murals', directory);
    await mkdir(join(target, 'images'), { recursive: true });
    await writeFile(join(target, 'images', `${digest('image')}.png`), png);
    const base = { x: 0, y: 0, width: 160, height: 160 };
    await writeFile(join(target, 'mural.json'), JSON.stringify({ format: 'canevif-mural', version: 1, mural: { id, title }, images: { photo: `${digest('image')}.png` },
      users: [{ email, permissions: { owner: true } }, { email: 'autre@example.test', permissions: { owner: false } }],
      widgets: [{ ...base, id: 'n', type: 'sticky note', text, style: {} }, { ...base, x: 300, id: 'photo', type: 'image', naturalWidth: 1, naturalHeight: 1 }, { ...base, id: 't', type: 'table' }] }));
  }
  await writeFile(join(folder, 'export.json'), JSON.stringify(index));
  return folder;
}

for (const width of [1440, 390, 320]) {
  test(`le propriétaire d’un espace essaie, importe, relance et annule, à ${width} px`, async ({ page, browser, browserName, baseURL }, info) => {
    await page.setViewportSize({ width, height: 844 });
    const context = await browser.newContext({ baseURL });
    try {
      const guest = await context.newPage();
      const [, email] = [await registerByApi(page, 'Camille Martin'), await registerByApi(guest, 'Lina Moreau')];
      const { organization } = await (await page.request.post('/api/organizations', { data: { name: 'Studio Horizon' } })).json();
      const { token } = await (await page.request.post(`/api/organizations/${organization.id}/invites`, { data: {} })).json();
      expect((await guest.request.post('/api/organization-invites/redeem', { data: { token } })).ok()).toBe(true);
      const murals = [{ id: 'm1', title: 'Atelier de Lina', email }, { id: 'm2', title: 'Orphelin', email: 'partie@example.test' }, { id: 'm3', title: 'Vieux', email, status: 'archived' }];
      const folder = await exportFolder(info.outputPath('export'), murals);

      await page.goto(`/#administration=${organization.id}&rubrique=mural`);
      const input = page.getByLabel('Dossier produit par l’outil d’extraction');
      await input.setInputFiles(folder);
      const trial = page.getByRole('region', { name: 'Essai à blanc', exact: true });
      await expect(trial.getByRole('listitem').filter({ hasText: 'Lina Moreau : 1 tableau' })).toBeVisible();
      await expect(trial.getByRole('listitem').filter({ hasText: 'partie@example.test : 1 tableau, sans compte dans cet espace' })).toBeVisible();
      await expect(trial).toContainText('1 tableau est hors de l’accès');
      await expect(trial.getByLabel(/^Recherche/u)).toHaveValue('new:Recherche');
      expect((await (await guest.request.get('/api/boards')).json()).boards).toHaveLength(0);
      // Sous Firefox, les règles ARIA d’Axe font tomber le processus du navigateur sur cette page (libxul, cause inconnue) : le reste du parcours y est joué.
      if (browserName !== 'firefox') {
        const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        expect(violations.map(({ id }) => id)).toEqual([]);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mural-essai-${width}.png`, fullPage: true });

      await button(trial, 'Importer 2 tableaux').click();
      const result = page.getByRole('region', { name: 'Résultat de l’import', exact: true });
      await expect(result).toContainText('2 tableaux importés.');
      const mine = (await (await guest.request.get('/api/boards')).json()).boards;
      expect(mine.map(({ name }) => name)).toEqual(['Atelier de Lina']);
      const own = (await (await page.request.get('/api/boards')).json()).boards;
      expect(own.map(({ name }) => name)).toEqual(['Orphelin']);
      const { board: opened } = await (await guest.request.get(`/api/boards/${mine[0].id}`)).json();
      expect(opened.name).toBe('Atelier de Lina');

      // Le même dossier, choisi de nouveau : rien à refaire.
      await input.setInputFiles(folder);
      await expect(trial).toContainText('Déjà importés');
      await expect(trial.getByRole('button', { name: /^Importer/u })).toHaveCount(0);

      expect((await guest.request.patch(`/api/boards/${mine[0].id}`, { data: { name: 'Repris par Lina' } })).ok()).toBe(true);
      const undo = button(page.getByRole('region', { name: 'Imports précédents', exact: true }), 'Annuler cet import');
      await undo.click();
      const dialog = page.getByRole('dialog', { name: 'Annuler cet import ?', exact: true });
      await button(dialog, 'Annuler l’import').click();
      await expect(page.getByRole('status').filter({ hasText: '1 tableau archivé. 1 tableau gardé' })).toBeVisible();
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mural-annule-${width}.png`, fullPage: true });
      expect((await (await guest.request.get('/api/boards')).json()).boards).toHaveLength(1);
      expect((await (await page.request.get('/api/boards')).json()).boards).toHaveLength(0);
    } finally { await context.close(); }
  });

  test(`une personne seule reprend ses tableaux sans double, à ${width} px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    const email = await registerByApi(page, 'Camille Martin');
    const folder = await exportFolder(info.outputPath('export'), [{ id: 'm1', title: 'Atelier', email }, { id: 'm2', title: 'Rétrospective', email }]);
    await page.goto('/');
    await chooseLibraryImport(page, 'Depuis Mural');
    const dialog = page.getByRole('dialog', { name: 'Venir de Mural', exact: true });
    await dialog.getByText('Autres façons de faire', { exact: true }).click();
    await button(dialog, 'Importer ce dossier').click();
    const input = dialog.getByLabel('Dossier produit par l’outil d’extraction');
    await input.setInputFiles(folder);
    await dialog.getByLabel(/^Atelier/u).check();
    await button(dialog, 'Importer 1 tableau').click();
    const report = dialog.getByRole('region', { name: 'Compte rendu', exact: true });
    await expect(report.getByRole('listitem')).toContainText('Repris à l’identique : 2. Simplifiés : 0. Perdus : 1.');
    const download = page.waitForEvent('download');
    await button(report, 'Télécharger le compte rendu détaillé').click();
    expect(await readFile(await (await download).path(), 'utf8')).toContain('Type d’élément inconnu : « table »');
    const { violations } = await new AxeBuilder({ page }).include('dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mural-personne-${width}.png` });

    // Tout reprendre : le premier est reconnu ; modifié depuis dans Mural, il n’est doublé que sur demande.
    await input.setInputFiles(folder);
    await dialog.getByLabel('Tout choisir').check();
    await button(dialog, 'Importer 2 tableaux').click();
    await expect(report.getByRole('listitem').filter({ hasText: 'Atelier' })).toContainText('Déjà importé, sans changement.');
    // Le second tableau s’importe encore : le champ ne sert qu’une fois tout fini.
    await expect(input).toBeEnabled();
    await exportFolder(folder, [{ id: 'm1', title: 'Atelier', email, text: 'Modifié', updatedOn: 2 }]);
    await input.setInputFiles(folder);
    await button(dialog, 'Importer 1 tableau').click();
    await expect(report.getByRole('listitem')).toContainText('Déjà importé, et différent de ce dossier.');
    const count = async () => (await (await page.request.get('/api/boards')).json()).boards.length;
    expect(await count()).toBe(2);
    await button(report, 'Importer une nouvelle copie de Atelier').click();
    await expect(report.getByRole('listitem')).toContainText('Repris à l’identique : 2.');
    expect(await count()).toBe(3);
    await button(report, 'Ouvrir Atelier').click();
    await expect(page.locator('#connection-status')).toContainText('En direct');
  });
}
