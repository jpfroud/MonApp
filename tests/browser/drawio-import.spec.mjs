import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const xmlPage = cells => '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' + cells + '</root></mxGraphModel>';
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
    await button(page, importButton).click();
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

    await button(page, 'Plan du tableau').click();
    await page.getByRole('complementary', { name: 'Plan du tableau', exact: true }).getByRole('button').filter({ hasText: 'Littéral' }).click();
    const position = page.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    await position.fill(String(rectangle.x + 24));
    await position.blur();
    await expect.poll(async () => (await json(await page.request.get(path))).objects.find(object => object.id === rectangle.id)?.x)
      .toBe(rectangle.x + 24);
    const changed = await json(await page.request.get(path));
    expect(changed.objects.find(object => object.id === connector.id)).toMatchObject({ fromId: rectangle.id, toId: circle.id });
    await button(page, 'Options du tableau').click();
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter en SVG').click()]);
    const svg = await readFile(await download.path(), 'utf8');
    expect(svg).toContain('&lt;mon-texte&gt;');
    expect(svg).not.toContain('<mon-texte>');
    expect(requestPaths).toHaveLength(0);
  } finally { await unrelated.close(); }
});
