import { expect, test } from '@playwright/test';
import { chooseContextCommand, createBoardByApi, openAtStartView, registerByApi, undoReady } from './support.mjs';

const canvasOf = page => page.getByTestId('board-canvas');
/** L’archive native est la seule lecture qui rend aussi la mise en forme. */
async function sceneOf(page, id) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const response = await page.request.get(`/api/boards/${id}/native-archive`, { headers: {
    'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1' } });
  expect(response.status()).toBe(200);
  return response.json();
}
const windowOf = page => page.getByRole('dialog', { name: 'Options de collage', exact: true });
const form = (page, name) => windowOf(page).getByRole('button', { name, exact: true });

function paste(target, text, { html, image } = {}) {
  return target.evaluate(async (element, payload) => {
    const data = new DataTransfer();
    if (payload.text) data.setData('text/plain', payload.text);
    if (payload.html) data.setData('text/html', payload.html);
    if (payload.image) {
      const sample = Object.assign(document.createElement('canvas'), { width: 120, height: 80 });
      sample.getContext('2d').fillRect(0, 0, 120, 80);
      data.items.add(new File([await new Promise(resolve => sample.toBlob(resolve, 'image/png'))], 'image.png', { type: 'image/png' }));
    }
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }, { text, html, image });
}

/** Ce que porte le texte d’un objet, mot par mot. */
function marks(scene, object) {
  const label = scene.textFormats.find(({ objectId }) => objectId === object.id)?.format.label;
  return { text: object.text,
    runs: (label?.runs ?? []).map(({ start, end, ...style }) => [object.text.slice(start, end), style]),
    list: (label?.list ?? []).map(({ start, kind, depth }) => [object.text.slice(start).split('\n')[0], kind, depth]) };
}

const word = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta name=Generator content="Microsoft Word 15">
<style><!-- p.MsoNormal {font-weight:bold; background:url(/piege-style.png)} --></style></head><body lang=FR><!--StartFragment-->
<h1>Compte rendu<o:p></o:p></h1>
<p class=MsoNormal>Une décision <b>ferme</b> et <i>partagée</i>, voir
<a href="https://guide.example.test/">le guide</a>.<img src="/piege-image.png" onerror="window.piege = true"><script>window.piege = true</script><o:p></o:p></p>
<p class=MsoListParagraphCxSpFirst style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span></span><![endif]>préparer<o:p></o:p></p>
<p class=MsoListParagraphCxSpLast style='text-indent:-18.0pt;mso-list:l0 level2 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>o&nbsp;&nbsp; </span><![endif]>relire<o:p></o:p></p>
<!--EndFragment--></body></html>`;
const wordText = 'Compte rendu\r\nUne décision ferme et partagée, voir le guide.\r\n·\tpréparer\r\no\trelire\r\n';

const docs = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><h2 dir="ltr"><span style="font-size:16pt;font-weight:400;white-space:pre-wrap;">Suite</span></h2>
<p dir="ltr"><span style="font-weight:700;font-style:normal;white-space:pre-wrap;">Gras</span><span style="font-weight:400;white-space:pre-wrap;"> et </span><span style="font-weight:400;font-style:italic;white-space:pre-wrap;">penché</span></p>
<ol><li dir="ltr" style="font-weight:400" aria-level="1"><p dir="ltr"><span style="font-weight:400;white-space:pre-wrap;">un</span></p></li><li dir="ltr"><p dir="ltr"><span>deux</span></p></li></ol></b>`;

async function board(page, person, name) {
  await registerByApi(page, person);
  const id = await createBoardByApi(page, name);
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 1 });
  await canvasOf(page).focus();
  return id;
}

test('un texte de Word garde titres, gras, listes et liens, sans rien charger ni exécuter', async ({ page }) => {
  const id = await board(page, 'Ambre Word', 'Collage de Word');
  const asked = [];
  page.on('request', request => { if (request.url().includes('piege')) asked.push(request.url()); });
  // Word ajoute une image de l’aperçu : le texte passe avant.
  expect(await paste(canvasOf(page), wordText, { html: word, image: true })).toBe(true);
  await expect(windowOf(page)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('options-1280.png') });
  await form(page, 'Coller en un paragraphe').click();
  await expect.poll(async () => (await sceneOf(page, id)).objects.length).toBe(1);
  let scene = await sceneOf(page, id);
  expect(marks(scene, scene.objects[0])).toEqual({ text: 'Compte rendu\nUne décision ferme et partagée, voir le guide.\npréparer\nrelire',
    runs: [['Compte rendu', { bold: true }], ['ferme', { bold: true }], ['partagée', { italic: true }], ['le guide', { link: 'https://guide.example.test/' }]],
    list: [['préparer', 'bullet', 1], ['relire', 'bullet', 2]] });
  expect(await page.evaluate(() => window.piege)).toBeUndefined();
  expect(asked).toEqual([]);

  await undoReady(page);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await sceneOf(page, id)).objects.length).toBe(0);
  await canvasOf(page).focus();
  await paste(canvasOf(page), wordText, { html: word, image: true });
  await form(page, 'Coller en paragraphes').click();
  await expect.poll(async () => (await sceneOf(page, id)).objects.length).toBe(4);
  scene = await sceneOf(page, id);
  const [title, ...rest] = scene.objects.toSorted((a, b) => a.y - b.y);
  expect(title).toMatchObject({ text: 'Compte rendu', fontSize: 64 });
  // Chaque bloc commence sous le précédent.
  for (const [index, object] of rest.entries()) expect(object.y).toBeGreaterThanOrEqual([title, ...rest][index].y + [title, ...rest][index].h);
  await page.screenshot({ path: test.info().outputPath('paragraphes-1280.png') });
});

test('Google Docs et Markdown donnent la même mise en forme, sur le tableau et dans un texte ouvert', async ({ page }) => {
  const id = await board(page, 'Basile Docs', 'Collage de Docs');
  const expected = { text: 'Suite\nGras et penché\nun\ndeux', runs: [['Suite', { bold: true }], ['Gras', { bold: true }], ['penché', { italic: true }]],
    list: [['un', 'ordered', 1], ['deux', 'ordered', 1]] };
  const markdown = '## Suite\n**Gras** et *penché*\n1. un\n2. deux';
  for (const [text, html, count] of [['Suite\nGras et penché\n1. un\n2. deux', docs, 1], [markdown, undefined, 2]]) {
    await canvasOf(page).focus();
    await paste(canvasOf(page), text, { html });
    await form(page, 'Coller en un paragraphe').click();
    await expect.poll(async () => (await sceneOf(page, id)).objects.length).toBe(count);
    const scene = await sceneOf(page, id);
    expect(marks(scene, scene.objects.at(-1))).toEqual(expected);
    await undoReady(page);
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  const editor = page.locator('textarea[aria-label]').last();
  await canvasOf(page).click({ position: { x: 700, y: 560 } });
  await expect(editor).toBeFocused();
  expect(await paste(editor, 'Suite\nGras et penché\n1. un\n2. deux', { html: docs })).toBe(true);
  await expect(editor).toHaveValue(expected.text);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect.poll(async () => { const scene = await sceneOf(page, id); const note = scene.objects.find(({ type }) => type === 'sticky'); return note && marks(scene, note); }).toEqual(expected);
});

test('« Coller comme image » prend l’image du même presse-papiers, au clic droit comme dans la fenêtre', async ({ page }) => {
  const id = await board(page, 'Célia Image', 'Coller comme image');
  const types = async () => (await sceneOf(page, id)).objects.map(({ type }) => type);
  await paste(canvasOf(page), wordText, { html: word, image: true });
  await windowOf(page).getByRole('button', { name: 'Coller comme image', exact: true }).click();
  await expect.poll(types).toEqual(['image']);

  // Une image copiée depuis une page porte un HTML sans texte : elle reste une image.
  await undoReady(page);
  await canvasOf(page).focus();
  await paste(canvasOf(page), 'https://site.example.test/a.png', { html: '<img src="https://site.example.test/a.png">', image: true });
  await expect.poll(types).toEqual(['image', 'image']);

  const clipboard = withImage => page.evaluate(async ({ html, withImage }) => {
    const sample = Object.assign(document.createElement('canvas'), { width: 60, height: 60 });
    sample.getContext('2d').fillRect(0, 0, 60, 60);
    const png = await new Promise(resolve => sample.toBlob(resolve, 'image/png'));
    const entries = { 'text/plain': new Blob(['a\nb']), 'text/html': new Blob([html]), ...(withImage && { 'image/png': png }) };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [{ types: Object.keys(entries), getType: async type => entries[type] }] } });
  }, { html: word, withImage });
  const pasteImage = async x => {
    await canvasOf(page).click({ button: 'right', position: { x, y: 160 } });
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions du tableau', exact: true }), 'Coller comme image');
  };
  await clipboard(true);
  await pasteImage(200);
  await expect.poll(types).toEqual(['image', 'image', 'image']);
  await clipboard(false);
  await pasteImage(700);
  await expect(page.getByText('Le presse-papiers ne contient pas d’image.')).toBeVisible();
});

test('un collage volumineux avertit, puis est refusé avec sa taille ; la fenêtre tient sur un téléphone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const id = await board(page, 'Dorian Volume', 'Collage volumineux');
  await paste(canvasOf(page), Array.from({ length: 60 }, () => '**Mot** ' + 'a'.repeat(2500)).join('\n'), { image: true });
  // Sans HTML, une image de fichier passe avant le nom qui l’accompagne.
  await expect.poll(async () => (await sceneOf(page, id)).objects.map(({ type }) => type)).toEqual(['image']);
  await canvasOf(page).focus();
  await paste(canvasOf(page), Array.from({ length: 60 }, () => '**Mot** ' + 'a'.repeat(2500)).join('\n'));
  await expect(windowOf(page).getByRole('note')).toContainText('Ce collage est volumineux (148 Ko)');
  await page.screenshot({ path: test.info().outputPath('options-390.png') });
  await form(page, 'Coller en paragraphes').click();
  await expect.poll(async () => (await sceneOf(page, id)).objects.length).toBe(61);
  await expect.poll(async () => (await sceneOf(page, id)).textFormats.length).toBe(60);
  await canvasOf(page).focus();
  await paste(canvasOf(page), 'a'.repeat(300_000) + '\nb');
  await expect(page.getByText('Ce collage pèse 293 Ko. Canevif en accepte 256 à la fois : collez-le en plusieurs parties.')).toBeVisible();
});

test('une invitation collée dans un texte ouvert y perd son jeton, seule, dans une phrase ou derrière un lien', async ({ page }) => {
  await board(page, 'Capucine Jeton', 'Collage dans un texte');
  const secret = new URL('/?invite=jeton-secret', page.url()).href;
  await page.keyboard.press('n');
  await canvasOf(page).click({ position: { x: 640, y: 380 } });
  const editor = page.locator('.canevif-canvas textarea');
  await expect(editor).toBeFocused();
  for (const text of [secret, `Rejoignez-nous : ${secret}.`, `[entrer](${secret})`]) {
    await editor.fill('');
    await paste(editor, text);
    await expect(editor).toHaveValue(/Tableau Canevif/u);
    expect(await editor.inputValue()).not.toContain('jeton-secret');
  }
});

test('le souligné reste, la fin de ligne copiée n’ajoute rien, et un contenu sans texte simple se colle aussi ou dit pourquoi il ne le peut pas', async ({ page }) => {
  const id = await board(page, 'Dina Souligné', 'Collages courants');
  const last = async count => {
    await expect.poll(async () => (await sceneOf(page, id)).objects.length).toBe(count);
    const scene = await sceneOf(page, id);
    return marks(scene, scene.objects.at(-1));
  };
  // Le trait que Google Docs met sous un lien n’est pas un choix de la personne.
  await paste(canvasOf(page), 'Un mot souligné et un lien\r\n', { html: `<p>Un mot <u>souligné</u> et <a href="https://guide.example.test/" style="text-decoration:none"><span style="text-decoration:underline">un lien</span></a></p>` });
  expect(await last(1)).toMatchObject({ text: 'Un mot souligné et un lien', runs: [['souligné', { underline: true }], ['un lien', { link: 'https://guide.example.test/' }]] });
  await undoReady(page);
  // Une ligne entière se copie avec sa fin.
  await canvasOf(page).focus();
  await paste(canvasOf(page), 'Une ligne entière\r\n');
  expect((await last(2)).text).toBe('Une ligne entière');
  await undoReady(page);

  await canvasOf(page).focus();
  await paste(canvasOf(page), '', { html: '<p>Sans <b>version</b> simple</p><script>window.piege = true</script>' });
  expect(await last(3)).toMatchObject({ text: 'Sans version simple', runs: [['version', { bold: true }]] });
  expect(await page.evaluate(() => window.piege)).toBeUndefined();
  await undoReady(page);
  await canvasOf(page).focus();
  await paste(canvasOf(page), '', { html: '<table><tr><td>a</td><td><p>b</p></td></tr><tr><td>c</td><td>d</td></tr></table>' });
  await expect(form(page, 'Coller en tableau')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(windowOf(page)).toHaveCount(0);

  // Le texte passe avant une image qui l’accompagne, et rien de ce que la page cachait n’arrive.
  await canvasOf(page).focus();
  await paste(canvasOf(page), '', { html: '<p>Montré <span hidden>secret</span><span style="display:none">caché un deux trois</span></p><svg><style>.a{}</style><title>dessin</title></svg><img src="https://site.test/logo.png">' });
  expect((await last(4)).text).toBe('Montré');
  await undoReady(page);
  await canvasOf(page).focus();
  await paste(canvasOf(page), '', { html: '<pre>un\n  deux</pre>' });
  await form(page, 'Coller en un paragraphe').click();
  expect((await last(5)).text).toBe('un\n  deux');

  await canvasOf(page).focus();
  await paste(canvasOf(page), '', { html: '<span data-meta="contenu-d-un-autre-logiciel"></span>' });
  await expect(page.locator('.toast')).toContainText('ne contient ni texte ni image');
  expect((await sceneOf(page, id)).objects.length).toBe(5);
});
