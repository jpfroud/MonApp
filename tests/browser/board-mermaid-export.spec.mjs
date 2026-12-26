import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { mindMapBranchStyles } from '../../server/mind-map-branch-style.mjs';
import { parseMermaidFlowchart } from '../../src/mermaid-flowchart.ts';
import {
  alwaysFirstVisit, chooseLibraryImport, createBoardByApi, grantByApi, openBoardSearch, openCommandPalette,
  registerByApi, openExport, showBoardOptionsGroup, showObjectProperties,
} from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const exportLabel = 'Exporter la sélection en Mermaid';
const importLabel = 'Insérer un diagramme Mermaid';
const startView = { x: 0, y: 0, zoom: 1 };

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function marquee(page, left, right, top = -70, bottom = 75) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  expect(box).toBeTruthy();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x + left, y + top);
  await page.mouse.down();
  await page.mouse.move(x + right, y + bottom, { steps: 6 });
  await page.mouse.up();
}

test('reader exports only the selected native Mermaid graph, then the owner imports it as editable objects', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, acceptDownloads: true, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Clara Diagrammes'), registerByApi(reader, 'Camille Lecture')]);
    const first = { id: randomUUID(), type: 'rect', x: -180, y: -35, w: 120, h: 70, text: '"Choisir" | 🚀\nRelire <b>avant</b> #34;',
      linkUrl: 'https://example.test/hidden-reference' };
    const next = { id: randomUUID(), type: 'rect', shape: 'diamond', x: 80, y: -35, w: 120, h: 70, text: 'Prêt' };
    const connection = { id: randomUUID(), type: 'connector', fromId: first.id, toId: next.id,
      x: -120, y: 0, w: 260, h: 0, lineAnchors: 'outline', layer: -1, text: 'Valider | poursuivre' };
    const unrelated = { id: randomUUID(), type: 'sticky', x: 10, y: 190, w: 100, h: 65, text: 'Note hors sélection' };
    const { board } = await json(await page.request.post('/api/boards/import', {
      data: { name: 'Nom interne exclu', objects: [first, next, connection, unrelated] },
    }), 201);
    const path = '/api/boards/' + board.id;
    await json(await page.request.put(path + '/start-view', { data: startView }));
    await grantByApi(page, board.id, email, 'viewer');
    await reader.goto('/?board=' + board.id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');

    const downloads = [];
    reader.on('download', file => downloads.push(file));
    await marquee(reader, -225, 15);
    await button(reader, 'Options du tableau').click();
    await openExport(reader, exportLabel);
    await button(reader, exportLabel).click();
    await expect(reader.getByText('Sélectionnez aussi les deux formes reliées par chaque connecteur.', { exact: true })).toBeVisible();
    expect(downloads).toHaveLength(0);

    await marquee(reader, -225, 235);
    await button(reader, 'Options du tableau').click();
    await openExport(reader, exportLabel);
    const [download] = await Promise.all([reader.waitForEvent('download'), button(reader, exportLabel).click()]);
    expect(download.suggestedFilename()).toBe('selection.mmd');
    const code = await readFile(await download.path(), 'utf8');
    for (const value of [first.id, next.id, connection.id, unrelated.id, unrelated.text, first.linkUrl, board.name]) {
      expect(code).not.toContain(value);
    }
    const graph = parseMermaidFlowchart(code);
    expect(graph.nodes.map(node => node.label)).toEqual(expect.arrayContaining([first.text, next.text]));
    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].label).toBe(connection.text);
    expect((await json(await reader.request.get(path))).revision).toBe(0);

    const other = await createBoardByApi(page, 'Destination de recette');
    await page.goto('/?board=' + other);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Insérer et importer');
    await button(page, importLabel).click();
    const dialog = page.getByRole('dialog', { name: importLabel, exact: true });
    await dialog.getByRole('textbox', { name: 'Source Mermaid', exact: true }).fill(code);
    await button(dialog, 'Prévisualiser').click();
    await expect(dialog.getByRole('status')).toHaveText('2 formes, 1 lien');
    await button(dialog, 'Insérer le diagramme').click();
    await expect(dialog).toHaveCount(0);
    const after = await json(await page.request.get('/api/boards/' + other));
    expect(after.revision).toBe(3);
    const from = after.objects.find(object => object.text === first.text);
    const to = after.objects.find(object => object.text === next.text);
    expect(from).toMatchObject({ type: 'rect' });
    expect(from.id).not.toBe(first.id);
    expect(from).not.toHaveProperty('linkUrl');
    expect(to).toMatchObject({ type: 'rect', shape: 'diamond' });
    expect(after.objects.find(object => object.text === connection.text)).toMatchObject({ type: 'connector', fromId: from.id, toId: to.id });
  } finally { await context.close(); }
});

function mindMapNode(text, x, y, parent = null, shape = 'rounded-rectangle') {
  return { id: randomUUID(), type: 'rect', shape, x, y, w: 105, h: 40, text, mindMapParentId: parent?.id ?? null };
}

async function downloadMermaid(view, fromPalette = false) {
  let activate = () => button(view, exportLabel).press('Enter');
  if (fromPalette) {
    await openCommandPalette(view);
    const search = view.getByRole('searchbox', { name: 'Rechercher une action', exact: true });
    await search.fill(exportLabel);
    activate = () => search.press('Enter');
  } else {
    await openExport(view, exportLabel, 'keyboard');
  }
  const [download] = await Promise.all([view.waitForEvent('download'), activate()]);
  expect(download.suggestedFilename()).toBe('selection.mmd');
  return readFile(await download.path(), 'utf8');
}

async function refuseMindmap(view, message, downloads, count) {
  await button(view, 'Options du tableau').click();
  await openExport(view, exportLabel);
  await button(view, exportLabel).click();
  await expect(view.getByText(message, { exact: true })).toBeVisible();
  expect(downloads).toHaveLength(count);
}

function expectNativeTree(objects, labels, silhouettes, parents) {
  expect(objects.map(({ text, shape, mindMapParentId }) => [
    text, shape, mindMapParentId === null ? null : objects.findIndex(object => object.id === mindMapParentId),
  ])).toEqual(labels.map((label, index) => [label, silhouettes[index], parents[index]]));
}

async function branchCrossings(canvas, boardX, strokes) {
  return canvas.evaluate((surface, { x, inks }) => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const column = Math.round((surface.clientWidth / 2 + x) * ratio);
    const rgba = surface.getContext('2d').getImageData(column, 0, 1, surface.height).data;
    let count = 0;
    let colored = false;
    for (let index = 0; index < rgba.length; index += 4) {
      const [red, green, blue, alpha] = rgba.subarray(index, index + 4);
      const branchColor = alpha > 0 && inks.some(ink => Math.abs(red - ink[0]) + Math.abs(green - ink[1]) + Math.abs(blue - ink[2]) < 60);
      if (branchColor && !colored) count++;
      colored = branchColor;
    }
    return count;
  }, { x: boardX, inks: strokes.map(stroke => [1, 3, 5].map(at => parseInt(stroke.slice(at, at + 2), 16))) });
}

test('mindmap selection exports complete branches, rejects hidden or mixed nodes, and reimports as visible native branches', async ({ page, browser, baseURL }, testInfo) => {
  const context = await browser.newContext({ baseURL, acceptDownloads: true, serviceWorkers: 'block', reducedMotion: 'reduce', colorScheme: 'light' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Cameron Atelier'), registerByApi(reader, 'Camille Lecture')]);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
    const root = { ...mindMapNode('Atelier d’été [I] ✨', -240, -22, null, 'ellipse'), linkUrl: 'https://excluded.example.test/' };
    const upper = mindMapNode('Critères (A) [1]', -58, -51, root, 'rectangle');
    const leaf = mindMapNode('Scénario favorable', 125, -51, upper);
    const lower = mindMapNode('Prochain rendez-vous', -58, 31, root);
    const unsupported = mindMapNode('**Refus**', 255, 25);
    const outside = { id: randomUUID(), type: 'rect', x: 255, y: -56, w: 105, h: 40, text: 'Forme hors carte' };
    const { board } = await json(await page.request.post('/api/boards/import', {
      data: { name: 'Métadonnée à exclure', objects: [root, lower, upper, leaf, outside, unsupported] },
    }), 201);
    const path = '/api/boards/' + board.id;
    await json(await page.request.put(path + '/start-view', { data: startView }));
    await grantByApi(page, board.id, email, 'viewer');
    // La recherche et l’insertion déplacent la vue ; après un rechargement, l’essai repart de la vue de départ.
    await Promise.all([alwaysFirstVisit(reader), alwaysFirstVisit(page)]);
    await reader.goto('/?board=' + board.id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');

    const downloads = [];
    reader.on('download', file => downloads.push(file));
    await marquee(reader, -281, 242);
    const complete = await downloadMermaid(reader);
    expect(complete).toBe([
      'mindmap',
      '  N1(("Atelier d’été [I] ✨"))',
      '    N2["Critères (A) [1]"]',
      '      N3("Scénario favorable")',
      '    N4("Prochain rendez-vous")',
      '',
    ].join('\n'));
    for (const omitted of [root.id, lower.id, upper.id, leaf.id, root.linkUrl, outside.text, unsupported.text, board.name]) {
      expect(complete).not.toContain(omitted);
    }
    await marquee(reader, -281, 374);
    await refuseMindmap(reader, 'Sélectionnez uniquement les nœuds natifs d’une carte mentale.', downloads, 1);

    // Select the branch from the visible plan, then fold it while its root is still selected.
    const outline = reader.getByRole('complementary', { name: 'Rechercher', exact: true });
    await openBoardSearch(reader);
    await outline.getByRole('button', { name: /^Critères/u }).click();
    await showObjectProperties(reader);
    await button(reader, 'Replier la branche').press('Enter');
    const expand = button(reader, 'Déplier la branche (1 nœud masqué)');
    await expect(expand).toHaveAttribute('aria-expanded', 'false');
    await refuseMindmap(reader, 'Sélectionnez tous les nœuds de la branche. Dépliez-la si nécessaire.', downloads, 1);
    await expand.press('Enter');

    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');
    await marquee(reader, -82, 242, -70, 0);
    const branchCode = await downloadMermaid(reader);
    expect(branchCode).toBe('mindmap\n  N1["Critères (A) [1]"]\n    N2("Scénario favorable")\n');

    await marquee(reader, 108, 242, -70, 0);
    const leafCode = await downloadMermaid(reader, true);
    expect(leafCode).toBe('mindmap\n  N1("Scénario favorable")\n');

    await marquee(reader, 245, 374);
    await refuseMindmap(reader, 'Sélectionnez uniquement les nœuds natifs d’une carte mentale.', downloads, 3);
    await openBoardSearch(reader);
    await outline.getByRole('button', { name: /Refus/u }).click();
    await refuseMindmap(reader, 'Un libellé de carte mentale ne peut pas être réimporté fidèlement en Mermaid.', downloads, 3);
    expect((await json(await reader.request.get(path))).revision).toBe(0);

    const other = await createBoardByApi(page, 'Carte mentale réimportée');
    const destination = '/api/boards/' + other;
    await json(await page.request.put(destination + '/start-view', { data: startView }));
    await page.goto('/?board=' + other);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Insérer et importer');
    await button(page, importLabel).click();
    const dialog = page.getByRole('dialog', { name: importLabel, exact: true });
    await dialog.getByLabel('Fichier Mermaid', { exact: true }).setInputFiles({
      name: 'selection.mmd', mimeType: 'text/plain', buffer: Buffer.from(complete),
    });
    await expect(dialog.getByRole('textbox', { name: 'Source Mermaid', exact: true })).toHaveValue(complete);
    await button(dialog, 'Prévisualiser').click();
    await expect(dialog.getByRole('status')).toHaveText('4 nœuds, 3 branches');
    const preview = dialog.getByRole('img', { name: 'Aperçu du diagramme', exact: true });
    await expect.poll(() => preview.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
    await button(dialog, 'Insérer le diagramme').click();
    await expect(dialog).toHaveCount(0);

    const read = () => page.request.get(destination).then(json);
    const expected = [[root.text, upper.text, leaf.text, lower.text], ['ellipse', 'rectangle', 'rounded-rectangle', 'rounded-rectangle'],
      [null, 0, 1, 0]];
    const inserted = await read();
    expect(inserted.revision).toBe(4);
    expectNativeTree(inserted.objects, ...expected);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await read()).objects).toEqual([]);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(async () => (await read()).revision).toBe(12);
    const restored = await read();
    expectNativeTree(restored.objects, ...expected);
    expect(restored.objects.every(object => inserted.objects.every(original => original.id !== object.id))).toBe(true);

    // Sample the empty horizontal gap on both sides of the first column of children.
    // The branch color in those empty strips proves the canvas drew all three branches.
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(page.locator('.zoom-percent')).toHaveText('100%');
    const surface = page.getByTestId('board-canvas');
    const [resolvedRoot, first, detail, last] = restored.objects;
    const beforeChildren = (resolvedRoot.x + resolvedRoot.w + Math.min(first.x, last.x)) / 2;
    const beforeDetail = (first.x + first.w + detail.x) / 2;
    const styles = mindMapBranchStyles(restored.objects);
    const strokes = [first, detail, last].map(({ id }) => styles.get(id).stroke);
    await expect.poll(() => branchCrossings(surface, beforeChildren, strokes)).toBe(2);
    await expect.poll(() => branchCrossings(surface, beforeDetail, strokes)).toBe(1);
    await testInfo.attach('branches de la carte réimportée', { body: await surface.screenshot(), contentType: 'image/png' });

    await page.goto('/');
    await chooseLibraryImport(page, 'Mermaid');
    const library = page.getByRole('dialog', { name: 'Importer un diagramme Mermaid', exact: true });
    await library.getByRole('textbox', { name: 'Source Mermaid', exact: true }).fill(complete);
    await button(library, 'Prévisualiser').click();
    await expect(library.getByRole('status')).toHaveText('4 nœuds, 3 branches');
  } finally { await context.close(); }
});

test('a live replication restriction removes mindmap export from the reader but keeps it for the owner', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, acceptDownloads: true, serviceWorkers: 'block' });
  try {
    const reader = await context.newPage();
    await Promise.all([registerByApi(page, 'Charlie Organisation'), registerByApi(reader, 'Malo Lecture')]);
    const [{ user: owner }, { user: observer }] = await Promise.all([
      page.request.get('/api/auth/me').then(json), reader.request.get('/api/auth/me').then(json),
    ]);
    const headers = { 'X-Canevif-Account': owner.id };
    const { organization } = await json(await page.request.post('/api/organizations', {
      headers, data: { name: 'Organisation des cartes mentales' },
    }), 201);
    const organizationPath = '/api/organizations/' + organization.id;
    const { space } = await json(await page.request.post(organizationPath + '/spaces', { headers, data: { name: 'Équipe' } }), 201);
    const { token } = await json(await page.request.post(organizationPath + '/invites', { headers }), 201);
    await json(await reader.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put('/api/spaces/' + space.id + '/members/' + observer.id, { headers, data: { role: 'viewer' } }));
    const policy = organizationPath + '/classification';
    const level = { id: 'mindmap', name: 'Diffusion interne', description: '', color: 'teal', guidelineUrl: null };
    async function publish(restrictReplication) {
      const { state } = await json(await page.request.get(policy, { headers }));
      const { state: draft } = await json(await page.request.put(policy, { headers, data: {
        expectedVersion: state.version, catalog: {
          labels: [{ ...level, ...(restrictReplication && { restrictReplication }) }], defaultId: level.id,
        },
      } }));
      await json(await page.request.post(policy + '/publish', { headers, data: { expectedVersion: draft.version } }));
    }

    await publish(false);
    const root = mindMapNode('Carte interne', -180, -20);
    const leaf = mindMapNode('Consignes', 25, -20, root);
    const { boards: [board] } = await json(await page.request.post('/api/boards/import-batch', { headers, data: {
      importId: randomUUID(), spaceId: space.id, boards: [{ name: 'Diffusion contrôlée', objects: [root, leaf] }],
    } }), 201);
    const path = '/api/boards/' + board.id;
    const before = await json(await reader.request.get(path));
    await Promise.all([page.goto('/?board=' + board.id), reader.goto('/?board=' + board.id)]);
    for (const view of [page, reader]) {
      await expect(view.locator('#connection-status')).toContainText('En direct');
      await view.getByTestId('board-canvas').press('ControlOrMeta+a');
    }
    const downloads = [];
    reader.on('download', file => downloads.push(file));
    const visible = await downloadMermaid(reader, true);
    expect(visible).toBe('mindmap\n  N1("Carte interne")\n    N2("Consignes")\n');

    await publish(true);
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Exporter');
    await expect(reader.getByText('Exports réservés au propriétaire du tableau.', { exact: true })).toBeVisible();
    await expect(button(reader, exportLabel)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await reader.keyboard.press('Escape');
    await expect(reader.locator('#board-options-panel')).toHaveCount(0);
    await openCommandPalette(reader);
    const search = reader.getByRole('searchbox', { name: 'Rechercher une action', exact: true });
    await search.fill(exportLabel);
    await expect(reader.getByText('Aucune action correspondante.', { exact: true })).toBeVisible();
    await search.press('Enter');
    expect(downloads).toHaveLength(1);
    expect(await downloadMermaid(page)).toBe(visible);
    const after = await json(await reader.request.get(path));
    expect(after.board.classification.restrictReplication).toBe(true);
    expect(after.revision).toBe(before.revision);
    expect(after.objects).toEqual(before.objects);
  } finally { await context.close(); }
});
