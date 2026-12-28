import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { drawioPage as xmlPage, drawioDocumentationUrl, linkedGroupedDrawioFixture, cyclicDrawioFixture } from './fixtures/drawio.mjs';
import { chooseContextCommand, chooseLibraryImport, openBoardSearch, registerByApi, selectFromSearch, openExport, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const fixture = '<mxfile host="preuve-drawio-original">'
  + '<diagram id="id-page-source" name="Circuit principal">' + xmlPage(
    '<mxCell id="id-rect-source" parent="1" vertex="1" value="Littéral &lt;mon-texte&gt; &amp; réseau &#10;Ligne deux" style="rounded=1;whiteSpace=wrap;">'
      + '<mxGeometry x="-20" y="10" width="160" height="90" as="geometry"/></mxCell>'
    + '<mxCell id="id-ellipse-source" parent="1" vertex="1" value="Validé" style="ellipse;whiteSpace=wrap;">'
      + '<mxGeometry x="280" y="30" width="110" height="80" as="geometry"/></mxCell>'
    + '<mxCell id="id-connector-source" parent="1" edge="1" source="id-rect-source" target="id-ellipse-source" value="Relier | valider"'
      + ' style="edgeStyle=orthogonalEdgeStyle;endArrow=block;dashed=1;"><mxGeometry relative="1" as="geometry"/></mxCell>') + '</diagram>'
  + '<diagram id="id-other-source" name="Notes">' + deflateRawSync(Buffer.from(encodeURIComponent(xmlPage(
    '<mxCell id="id-rect-source" parent="1" vertex="1" value="Note décompressée ☀" style="text;html=1;">'
      + '<mxGeometry x="12" y="340" width="200" height="100" as="geometry"/></mxCell>')))).toString('base64') + '</diagram></mxfile>';

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

test('Draw.io previews ordered pages, creates one private board, and keeps text and anchors editable', async ({ page, browser, baseURL }) => {
  const unrelated = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await unrelated.newPage();
    await Promise.all([registerByApi(page, 'Élie Dessin'), registerByApi(reader, 'Camille Lecture privée')]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const requestPaths = [];
    const imports = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === '/preuve-drawio-externe') requestPaths.push(url.pathname);
      if (request.method() === 'POST' && url.pathname === '/api/boards/import') imports.push(request);
    });
    const importButton = 'Importer un dessin Draw.io';
    await chooseLibraryImport(page, 'Draw.io');
    const dialog = page.getByRole('dialog', { name: importButton, exact: true });
    const pick = (name, value) => dialog.getByLabel('Fichier Draw.io', { exact: true }).setInputFiles({
      name, mimeType: 'application/vnd.jgraph.mxfile', buffer: Buffer.from(value, 'utf8'),
    });
    const create = button(dialog, 'Créer le tableau');
    await pick('declaration.drawio', '<!DOCTYPE mxfile SYSTEM "' + baseURL + '/preuve-drawio-externe"><mxfile/>');
    await expect(dialog.getByRole('alert')).toHaveText(/déclarations XML actives/u);
    await expect(create).toBeDisabled();
    await pick('lien.drawio', '<mxGraphModel backgroundImage="{&quot;src&quot;:&quot;' + baseURL + '/preuve-drawio-externe&quot;}"><root/></mxGraphModel>');
    await expect(dialog.getByRole('alert')).toHaveText(/liens, images et contenus actifs/u);
    await expect(create).toBeDisabled();
    expect(imports).toHaveLength(0);
    expect(requestPaths).toHaveLength(0);

    await pick('suivi.drawio', fixture);
    const preview = dialog.getByRole('img', { name: 'Aperçu du dessin Draw.io', exact: true });
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
    await expect(dialog.getByRole('listitem')).toHaveText(['Circuit principal', 'Notes']);
    await expect(dialog.getByRole('textbox', { name: 'Nom du tableau' })).toHaveValue('suivi');
    expect(imports).toHaveLength(0);

    const [created] = await Promise.all([page.waitForResponse(item => item.request().method() === 'POST'
      && new URL(item.url()).pathname === '/api/boards/import'), create.click()]);
    const { board } = await json(created, 201);
    expect(imports).toHaveLength(1);
    expect(board).toMatchObject({ name: 'suivi', role: 'owner' });
    expect(board.organizationId).toBeUndefined();
    const path = '/api/boards/' + board.id;
    expect((await reader.request.get(path)).status()).toBe(404);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const snapshot = await json(await page.request.get(path));
    const find = value => snapshot.objects.find(object => object.text === value);
    const principal = find('Circuit principal');
    const other = find('Notes');
    const title = 'Littéral <mon-texte> & réseau \nLigne deux';
    const rectangle = find(title);
    const circle = find('Validé');
    const connector = find('Relier | valider');
    expect(snapshot.objects).toHaveLength(6);
    expect(rectangle).toMatchObject({ type: 'rect', shape: 'rounded-rectangle', frameParentId: principal.id });
    expect(circle).toMatchObject({ type: 'ellipse', frameParentId: principal.id });
    expect(connector).toMatchObject({ type: 'connector', fromId: rectangle.id, toId: circle.id, lineRoute: 'elbow',
      linePattern: 'dashed', frameParentId: principal.id });
    expect(find('Note décompressée ☀')).toMatchObject({ type: 'text', frameParentId: other.id });
    const payload = JSON.stringify(imports[0].postDataJSON());
    expect(payload).not.toMatch(/preuve-drawio-original|id-(rect|ellipse|connector|page)-source|lien\.drawio|<mxCell/u);

    await selectFromSearch(page, /^Littéral/u);
    const properties = await showObjectProperties(page);
    const position = properties.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    await position.fill(String(rectangle.x + 24));
    await position.blur();
    await expect.poll(async () => (await json(await page.request.get(path))).objects.find(object => object.id === rectangle.id)?.x)
      .toBe(rectangle.x + 24);
    const changed = await json(await page.request.get(path));
    expect(changed.objects.find(object => object.id === connector.id)).toMatchObject({ fromId: rectangle.id, toId: circle.id });
    await button(page, 'Options du tableau').click();
    await openExport(page, 'Exporter en SVG');
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter en SVG').click()]);
    const svg = await readFile(await download.path(), 'utf8');
    // Le mot passe à la ligne à son trait d’union.
    expect(svg.replace(/<\/tspan><tspan[^>]*>/gu, '')).toContain('&lt;mon-texte&gt;');
    expect(svg).not.toContain('<mon-');
    expect(requestPaths).toHaveLength(0);
  } finally { await unrelated.close(); }
});

test('Draw.io imports linked shapes with native movement, ungrouping and links across groups', async ({ page, browser, baseURL }) => {
  const unrelated = await browser.newContext({ baseURL });
  try {
    const reader = await unrelated.newPage();
    await Promise.all([registerByApi(page, 'Camille Dessin'), registerByApi(reader, 'Compte sans accès')]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 844 });
    const destinationRequests = [];
    await page.context().route(drawioDocumentationUrl, route => {
      destinationRequests.push(route.request().url());
      return route.fulfill({ contentType: 'text/plain', body: 'Documentation de recette Draw.io' });
    });
    await page.addInitScript(() => {
      const create = URL.createObjectURL.bind(URL);
      window.drawioPreviews = new Map();
      URL.createObjectURL = blob => {
        const url = create(blob);
        if (blob.type === 'image/svg+xml') window.drawioPreviews.set(url, blob);
        return url;
      };
    });
    await page.goto('/');

    const imports = [];
    page.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/boards/import') imports.push(request);
    });
    const importButton = 'Importer un dessin Draw.io';
    await chooseLibraryImport(page, 'Draw.io');
    const dialog = page.getByRole('dialog', { name: importButton, exact: true });
    const file = dialog.getByLabel('Fichier Draw.io', { exact: true });
    const create = button(dialog, 'Créer le tableau');
    const pick = (name, source) => file.setInputFiles({ name, mimeType: 'application/vnd.jgraph.mxfile', buffer: Buffer.from(source) });
    const cell = '<mxCell vertex="1" parent="1"><mxGeometry width="40" height="24" as="geometry"/></mxCell>';
    const invalid = [
      [cyclicDrawioFixture, /cycle/u],
      [xmlPage(`<UserObject id="a" onfocus="refused" link="${drawioDocumentationUrl}">${cell}</UserObject>`), /attribut de l’enveloppe/u],
      [xmlPage(`<UserObject id="a" link="${drawioDocumentationUrl}">${cell.replace('vertex=', `href="${drawioDocumentationUrl}" vertex=`)}</UserObject>`), /contenus actifs/u],
      [xmlPage(`<UserObject xmlns="urn:test" id="a" link="${drawioDocumentationUrl}">${cell}</UserObject>`), /non pris en charge/u],
      [`<mxGraphModel><root/><object id="a" link="${drawioDocumentationUrl}">${cell}</object></mxGraphModel>`, /appartenir aux cellules/u],
      [`<mxfile><diagram>${linkedGroupedDrawioFixture}</diagram><diagram>${xmlPage(`<object id="a" link="data:page/id,previous">${cell}</object>`)}</diagram></mxfile>`, /adresse HTTP ou HTTPS/u],
    ];
    for (const [index, [source, error]] of invalid.entries()) {
      await pick(`invalide-${index}.drawio`, source);
      await expect(dialog.getByRole('alert')).toHaveText(error);
      await expect(create).toBeDisabled();
      await expect(dialog.getByRole('img', { name: 'Aperçu du dessin Draw.io', exact: true })).toHaveCount(0);
    }
    expect(imports).toHaveLength(0);
    expect(destinationRequests).toEqual([]);

    await pick('groupes.drawio', linkedGroupedDrawioFixture);
    const preview = dialog.getByRole('img', { name: 'Aperçu du dessin Draw.io', exact: true });
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
    const svg = await preview.evaluate(node => window.drawioPreviews.get(node.getAttribute('src')).text());
    expect(svg).toContain('>For</tspan>');
    expect(svg).not.toContain(drawioDocumentationUrl);
    expect(svg).not.toMatch(/<a[\s>]/u);
    expect(imports).toHaveLength(0);
    const [created] = await Promise.all([page.waitForResponse(item => item.request().method() === 'POST'
      && new URL(item.url()).pathname === '/api/boards/import'), create.click()]);
    const { board } = await json(created, 201);
    expect(imports).toHaveLength(1);
    expect(board).toMatchObject({ name: 'groupes', role: 'owner' });
    expect(board.organizationId).toBeUndefined();
    const path = `/api/boards/${board.id}`;
    expect((await reader.request.get(path)).status()).toBe(404);

    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const objects = async () => (await json(await page.request.get(path))).objects;
    const initial = await objects();
    const find = value => initial.find(object => object.text === value);
    const [a, b, c, d, e] = ['Forme A', 'Forme B', 'Forme C', 'Forme D', 'Forme E'].map(find);
    const inside = find('Lien interne');
    const across = find('Lien entre groupes');
    expect(initial).toHaveLength(8);
    expect(a.linkUrl).toBe(drawioDocumentationUrl);
    expect(a.groupId).toEqual(expect.any(String));
    expect([b.groupId, c.groupId, inside.groupId]).toEqual([a.groupId, a.groupId, a.groupId]);
    expect(d.groupId).toEqual(e.groupId);
    expect(d.groupId).toEqual(expect.any(String));
    expect(d.groupId).not.toEqual(a.groupId);
    expect([a.x - d.x, a.y - d.y, b.x - a.x, b.y - a.y]).toEqual([-288, 6, 60, 34]);
    expect(inside).toMatchObject({ type: 'connector', fromId: a.id, toId: b.id });
    expect(across).toMatchObject({ type: 'connector', fromId: a.id, toId: d.id });
    expect(across.groupId).toBeUndefined();

    let camera;
    page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
      const frame = JSON.parse(String(payload));
      if (frame.type === 'view') camera = frame.view;
    }));
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
    const selectA = async () => {
      const query = (await openBoardSearch(page)).getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
      await query.fill('Forme A');
      await query.press('Enter');
      await expect(page.getByRole('navigation', { name: 'Résultats de recherche', exact: true })).toContainText('Résultat 1 sur 1');
      await expect(query).toBeFocused();
      await showObjectProperties(page);
    };
    await selectA();
    const canvas = page.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    const centerOf = object => camera && {
      x: Math.floor(bounds.width / 2 + (object.x + object.w / 2 - camera.x) * camera.zoom),
      y: Math.floor(bounds.height / 2 + (object.y + object.h / 2 - camera.y) * camera.zoom),
    };
    await expect.poll(() => Math.abs((centerOf(a)?.x ?? 0) - bounds.width / 2)).toBeLessThan(400);
    await canvas.click({ position: centerOf(a) });
    await canvas.press('Shift+F10');
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
    await expect(properties.getByText('4 objets', { exact: true })).toBeVisible();
    const firstGroup = [a, b, c, inside];
    const firstGroupIds = firstGroup.map(object => object.id);
    const positions = async () => {
      const current = await objects();
      return [...firstGroup, d, e].map(object => current.find(item => item.id === object.id).x);
    };
    await canvas.press('ArrowRight');
    await expect.poll(positions).toEqual([...firstGroup.map(object => object.x + 1), d.x, e.x]);
    await button(properties, 'Dissocier').click();
    await expect.poll(async () => (await objects()).filter(object => firstGroupIds.includes(object.id)).map(object => object.groupId))
      .toEqual([null, null, null, null]);

    await selectA();
    const position = properties.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    await position.fill(String(a.x + 24));
    await position.blur();
    const finalPositions = [a.x + 24, b.x + 1, c.x + 1, inside.x + 1, d.x, e.x];
    await expect.poll(positions).toEqual(finalPositions);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(await positions()).toEqual(finalPositions);
    const final = await objects();
    expect(final.find(object => object.id === a.id).linkUrl).toBe(drawioDocumentationUrl);
    expect(final.find(object => object.id === inside.id)).toMatchObject({ fromId: a.id, toId: b.id, groupId: null });
    expect(final.find(object => object.id === across.id)).toMatchObject({ fromId: a.id, toId: d.id });
    expect(final.find(object => object.id === d.id).groupId).toBe(d.groupId);
    await selectA();
    await properties.locator('summary').filter({ hasText: /^Liens et actions$/u }).click();
    const destination = properties.getByRole('link', { name: /Ouvrir le lien associé/u });
    await expect(destination).toHaveAttribute('href', drawioDocumentationUrl);
    expect(destinationRequests).toEqual([]);
    await destination.click();
    const warning = page.getByRole('dialog', { name: /^Ouvrir ce/u });
    await expect(warning.locator('.link-warning__site')).toHaveText(new URL(await destination.getAttribute('href')).host);
    const [popup] = await Promise.all([page.waitForEvent('popup'), warning.getByRole('link', { name: /^Ouvrir/u }).click()]);
    try { await expect(popup.getByText('Documentation de recette Draw.io')).toBeVisible(); }
    finally { await popup.close(); }
    expect(destinationRequests).toEqual([drawioDocumentationUrl]);
  } finally { await unrelated.close(); }
});
