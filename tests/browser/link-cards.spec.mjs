import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, createBoardByApi, grantByApi, openFacilitation, registerByApi, redoReady, undoReady, writeAs } from './support.mjs';

const canvasOf = page => page.getByTestId('board-canvas');
const openButton = (page, id) => page.locator(`.object-link-button[data-object-id="${id}"]`);
const warningOf = page => page.getByRole('dialog', { name: /^Ouvrir ce (?:site|lien Canevif) \?$/u });

async function snapshot(page, id) {
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.status()).toBe(200);
  return response.json();
}
const objectsOf = async (page, id) => (await snapshot(page, id)).objects;

async function openBoard(page, name, objects = []) {
  const id = await createBoardByApi(page, name);
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  for (const object of objects) await writeAs(page, id, { kind: 'create', object });
  return id;
}

async function paste(page, text) {
  await canvasOf(page).focus();
  await canvasOf(page).evaluate((element, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
    if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    element.dispatchEvent(event);
  }, text);
}

/** Toute demande faite à un autre site que Canevif. */
function outsideRequests(page, baseURL) {
  const seen = [];
  page.on('request', request => { if (/^https?:/u.test(request.url()) && new URL(request.url()).origin !== new URL(baseURL).origin) seen.push(request.url()); });
  return seen;
}

async function serveSites(context) {
  await context.route(/^https?:\/\/(?:[\w-]+\.)*(?:exemple\.fr|exemple\.org)(?:\/|$)/u, route => route.fulfill({ contentType: 'text/html', body: '<title>Site</title><p id="result"></p><script>result.textContent = String(window.opener) + document.referrer</script>' }));
}

test('a pasted address becomes a selected card, without contacting its site, and one undo removes it', async ({ page, baseURL }) => {
  const outside = outsideRequests(page, baseURL);
  await registerByApi(page, 'Lina Liens');
  const id = await openBoard(page, 'Liens');
  await paste(page, 'https://www.exemple.fr/guides/bien-d%C3%A9marrer?jeton=SECRET#SECRET');
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(1);
  const { objects: [card], textFormats } = await snapshot(page, id);
  expect(card).toMatchObject({ type: 'rect', shape: 'rounded-rectangle', text: 'Bien démarrer\nwww.exemple.fr',
    linkUrl: 'https://www.exemple.fr/guides/bien-d%C3%A9marrer?jeton=SECRET#SECRET' });
  if (textFormats) expect(textFormats[0].format.label.runs[0]).toMatchObject({ start: 0, bold: true });
  const button = openButton(page, card.id);
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('data-selected', 'true');
  await expect(button).toHaveAttribute('rel', 'noopener noreferrer');
  const [corner, surface] = await Promise.all([button.boundingBox(), canvasOf(page).boundingBox()]);
  expect(corner.x + corner.width).toBeLessThan(surface.x + surface.width / 2 + card.w / 2);
  expect(corner.y + corner.height).toBeLessThan(surface.y + surface.height / 2 + card.h / 2);
  await undoReady(page);
  await canvasOf(page).focus();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(0);
  await expect(button).toHaveCount(0);
  expect(outside).toEqual([]);
});

test('opening warns once per site, shows the real site, and gives the page no way back', async ({ page, context }) => {
  await serveSites(context);
  await registerByApi(page, 'Omar Ouvre');
  const id = randomUUID();
  await openBoard(page, 'Ouvrir', [{ id, type: 'rect', shape: 'rounded-rectangle', x: -150, y: -50, w: 300, h: 100,
    text: 'Votre banque\nwww.exemple.fr', linkUrl: 'https://xn--exmple-cua.exemple.fr/a' }]);
  await openButton(page, id).click();
  const warning = warningOf(page);
  await expect(warning.locator('.link-warning__site')).toHaveText('xn--exmple-cua.exemple.fr');
  await expect(warning).not.toContainText('Votre banque');
  await page.keyboard.press('Escape');
  await expect(warning).toHaveCount(0);
  await openButton(page, id).click();
  let opened = context.waitForEvent('page');
  await warning.getByRole('link', { name: /^Ouvrir/u }).click();
  const site = await opened;
  await expect(site.locator('#result')).toHaveText('null');
  await site.close();
  await expect(warning).toHaveCount(0);
  opened = context.waitForEvent('page');
  await openButton(page, id).click();
  await (await opened).close();
  await expect(warning).toHaveCount(0);
});

test('a double-click opens a card or an image, Enter rewrites the title and keeps the site', async ({ page, context }) => {
  await serveSites(context);
  await registerByApi(page, 'Dina Double');
  const image = randomUUID();
  const id = await openBoard(page, 'Double-clic', [{ id: image, type: 'image', x: -100, y: 120, w: 200, h: 120, linkUrl: 'https://exemple.org/image',
    url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' }]);
  await paste(page, 'https://exemple.fr/premier-titre');
  const cards = async () => (await objectsOf(page, id)).filter(({ type }) => type === 'rect');
  await expect.poll(async () => (await cards()).length).toBe(1);
  await undoReady(page);
  const box = await canvasOf(page).boundingBox();
  const middle = { x: box.width / 2, y: box.height / 2 };
  await canvasOf(page).dblclick({ position: middle });
  await expect(warningOf(page).locator('.link-warning__site')).toHaveText('exemple.fr');
  await page.keyboard.press('Escape');
  await canvasOf(page).dblclick({ position: { x: middle.x, y: middle.y + 170 } });
  await expect(warningOf(page).locator('.link-warning__site')).toHaveText('exemple.org');
  await page.keyboard.press('Escape');
  await canvasOf(page).click({ position: middle });
  await canvasOf(page).focus();
  await page.keyboard.press('Enter');
  const title = page.getByRole('dialog', { name: 'Titre de la carte' });
  await expect(title.getByLabel('Titre')).toHaveValue('Premier titre');
  await title.getByLabel('Titre').fill('Un autre titre');
  await title.getByRole('button', { name: 'Enregistrer le titre' }).click();
  await expect(title).toHaveCount(0);
  await expect.poll(async () => (await cards())[0].text).toBe('Un autre titre\nexemple.fr');
  await canvasOf(page).focus();
  await page.keyboard.press('Enter');
  await title.getByLabel('Titre').fill('Un titre bien plus long que le premier, qui demande plusieurs lignes à la carte');
  await title.getByRole('button', { name: 'Enregistrer le titre' }).click();
  await expect.poll(async () => (await cards())[0].h).toBeGreaterThan(100);
});

test('the card menu changes the link with its site, and converts the card to text', async ({ page }) => {
  await registerByApi(page, 'Mila Menu');
  const id = await openBoard(page, 'Menu de carte');
  await paste(page, 'exemple.fr/page-une');
  await expect.poll(async () => (await objectsOf(page, id))[0]?.linkUrl).toBe('https://exemple.fr/page-une');
  await undoReady(page);
  const box = await canvasOf(page).boundingBox();
  const position = { x: box.width / 2, y: box.height / 2 };
  await canvasOf(page).click({ button: 'right', position });
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Modifier le lien associé');
  const dialog = page.getByRole('dialog', { name: 'Lien associé à l’objet' });
  await dialog.getByRole('textbox').fill('javascript:alert(1)');
  await dialog.getByRole('button', { name: 'Enregistrer le lien' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('textbox').fill('exemple.org/page-deux');
  await dialog.getByRole('button', { name: 'Enregistrer le lien' }).click();
  await expect.poll(async () => { const [card] = await objectsOf(page, id); return [card.text, card.linkUrl]; })
    .toEqual(['Page deux\nexemple.org', 'https://exemple.org/page-deux']);
  await canvasOf(page).click({ button: 'right', position });
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Convertir en texte');
  await expect.poll(async () => { const [text] = await objectsOf(page, id); return [text.type, text.linkUrl]; })
    .toEqual(['text', 'https://exemple.org/page-deux']);
});

test('several addresses become one card each from the paste window', async ({ page }) => {
  await registerByApi(page, 'Paul Plusieurs');
  const id = await openBoard(page, 'Plusieurs liens');
  await paste(page, 'https://exemple.fr/un\nhttps://exemple.fr/deux\nwww.exemple.org');
  await page.getByRole('dialog', { name: 'Options de collage' }).getByRole('button', { name: 'Coller en cartes' }).click();
  await expect.poll(async () => (await objectsOf(page, id)).map(({ type, text }) => [type, text]).sort()).toEqual([
    ['rect', 'Deux\nexemple.fr'], ['rect', 'Un\nexemple.fr'], ['rect', 'www.exemple.org']]);
  await expect(page.locator('.object-link-button:visible')).toHaveCount(3);
  await undoReady(page);
  await canvasOf(page).focus();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(0);
});

test('an address in a sentence is a link, and an address dropped from another tab is a card', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
  const reader = await context.newPage();
  const [, email] = await Promise.all([registerByApi(page, 'Sara Phrase'), registerByApi(reader, 'Tom Lecteur')]);
  const id = await openBoard(page, 'Phrase et dépôt');
  await paste(page, 'Voir https://exemple.fr/a, puis conclure');
  await expect.poll(async () => (await objectsOf(page, id)).map(({ type, text }) => [type, text])).toEqual([['text', 'Voir https://exemple.fr/a, puis conclure']]);
  await grantByApi(page, id, email, 'viewer');
  await reader.goto(`/?board=${id}`);
  await expect(reader.locator('#connection-status')).toContainText('En direct');
  const view = await canvasOf(reader).boundingBox();
  await canvasOf(reader).click({ position: { x: view.width / 2 - 140, y: view.height / 2 - 20 } });
  await reader.getByRole('button', { name: 'Liens du texte', exact: true }).click();
  await expect(reader.getByRole('link', { name: /exemple\.fr\/a/u })).toHaveAttribute('href', 'https://exemple.fr/a');
  await undoReady(page);
  const effect = await canvasOf(page).evaluate(element => {
    const { left, top } = element.getBoundingClientRect();
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/uri-list', '# commentaire\r\nhttps://exemple.org/photo.png');
    const init = { dataTransfer, bubbles: true, cancelable: true, clientX: left + 300, clientY: top + 300 };
    const over = new DragEvent('dragover', init);
    element.dispatchEvent(over);
    element.dispatchEvent(new DragEvent('drop', init));
    return over.defaultPrevented;
  });
  expect(effect).toBe(true);
  await expect.poll(async () => (await objectsOf(page, id)).find(({ type }) => type === 'rect')?.text).toBe('Photo.png\nexemple.org');
  } finally { await context.close(); }
});

test('a pasted invitation never shows its token, and a board link shows the name only to those who can read it', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Nora Nom'), registerByApi(reader, 'Remi Lecteur')]);
    const secretName = 'Fusion confidentielle';
    const target = await createBoardByApi(page, secretName);
    const id = await openBoard(page, 'Liens Canevif');
    await grantByApi(page, id, email, 'viewer');
    const { origin, host } = new URL(baseURL);
    await paste(page, `${origin}/?board=${target}`);
    await expect.poll(async () => (await objectsOf(page, id)).map(({ text }) => text)).toEqual([`Tableau Canevif\n${host}`]);
    const [card] = await objectsOf(page, id);
    const received = [];
    reader.on('response', async response => { if (response.url().startsWith(origin)) received.push(await response.text().catch(() => '')); });
    reader.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(String(payload))));
    await reader.goto(`/?board=${id}`);
    await expect(openButton(reader, card.id)).toBeVisible();
    // Sous Firefox, Playwright manque parfois la fin d’une demande que la page a bien reçue : le réseau ne lui paraît alors jamais calme.
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => received.some(body => body.includes('Tableau Canevif'))).toBe(true);
    await reader.waitForTimeout(1500);
    expect(received.some(body => body.includes(secretName))).toBe(false);
    // Le nom n’est que dessiné : la carte change d’aspect chez son auteur, pas dans le tableau.
    expect(JSON.stringify(await snapshot(page, id))).not.toContain(secretName);
    await openButton(page, card.id).click();
    await expect(page).toHaveURL(new RegExp(`board=${target}`, 'u'));
    await expect(page.locator('#connection-status')).toContainText('En direct');

    await page.goto(`/?board=${id}`);
    await expect(openButton(page, card.id)).toBeVisible();
    await paste(page, `${origin}/#invite=JETON-secret-123`);
    await expect.poll(async () => (await objectsOf(page, id)).length).toBe(2);
    const invitation = (await objectsOf(page, id)).find(object => object.id !== card.id);
    expect(invitation.text).toBe(`Tableau Canevif\n${host}`);
    await expect(openButton(page, invitation.id)).toBeVisible();
    await expect(page.locator('body')).not.toContainText('JETON-secret-123');
    await openButton(page, invitation.id).click();
    await expect(page.getByRole('dialog', { name: 'Ouvrir ce lien Canevif ?' })).toContainText('l’utilise');
    await expect(page.locator('body')).not.toContainText('JETON-secret-123');
  } finally { await context.close(); }
});

test('without network or without shapes, a pasted address still arrives', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Hugo Hôte'), registerByApi(member, 'Mia Membre')]);
    const id = await openBoard(page, 'Cas limités');
    await grantByApi(page, id, email, 'editor');
    const sockets = [];
    await member.routeWebSocket(/\/live(?:\?|$)/u, socket => {
      sockets.push(socket);
      socket.connectToServer();
    });
    await member.goto(`/?board=${id}`);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await member.context().setOffline(true);
    await sockets.at(-1).close({ code: 4001, reason: 'Lien interrompu' });
    await expect(member.locator('#connection-status')).toContainText('Hors ligne');
    await paste(member, 'https://exemple.fr/hors-ligne');
    await expect(member.locator('.object-link-button')).toHaveCount(1);
    await member.context().setOffline(false);
    await expect.poll(async () => (await objectsOf(page, id)).map(({ text }) => text), { timeout: 30_000 }).toEqual(['Hors ligne\nexemple.fr']);
  } finally { await context.close(); }
});

test('the button follows every kind of object, turned, locked, in a zone, for readers and at every zoom', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Zoé Zoom'), registerByApi(reader, 'Léo Lecteur')]);
    const linkUrl = 'https://exemple.fr/x';
    const frame = randomUUID();
    const base = { w: 160, h: 110, linkUrl };
    const objects = [
      { id: frame, type: 'frame', text: 'Zone', x: -420, y: -260, w: 260, h: 220, linkUrl },
      { ...base, id: randomUUID(), type: 'sticky', text: 'Note', x: -380, y: -180, frameParentId: frame },
      { ...base, id: randomUUID(), type: 'text', text: 'Texte', x: -120, y: -200 },
      { ...base, id: randomUUID(), type: 'ellipse', text: 'Ellipse', x: 80, y: -200, rotation: 30, rotationActive: true },
      { ...base, id: randomUUID(), type: 'card', text: 'Carte', x: 270, y: -200 },
      { ...base, id: randomUUID(), type: 'rect', text: 'Fermé', x: -120, y: 20, locked: true },
    ];
    const id = await openBoard(page, 'Boutons', objects);
    await grantByApi(page, id, email, 'viewer');
    await reader.goto(`/?board=${id}`);
    for (const view of [page, reader]) {
      for (const { id: objectId } of objects) await expect(openButton(view, objectId)).toBeVisible();
    }
    const placed = async () => {
      const canvas = await canvasOf(page).boundingBox();
      const button = await openButton(page, objects[2].id).boundingBox();
      return { x: button.x + button.width - canvas.x - canvas.width / 2, y: button.y + button.height - canvas.y - canvas.height / 2 };
    };
    const at = await placed();
    expect(at.x).toBeLessThan(40);
    expect(at.x).toBeGreaterThan(20);
    expect(at.y).toBeLessThan(-90);
    expect(at.y).toBeGreaterThan(-110);
    await canvasOf(page).focus();
    for (let step = 0; step < 14; step += 1) await page.getByRole('button', { name: 'Réduire le zoom', exact: true }).click();
    await expect(openButton(page, objects[2].id)).toBeHidden();
  } finally { await context.close(); }
});

test('with shapes withdrawn an address stays a text, and an invitation keeps its token out of it', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Hana Hôte'), registerByApi(member, 'Mia Membre')]);
    const id = await openBoard(page, 'Outils limités');
    await grantByApi(page, id, email, 'editor');
    await openFacilitation(page, 'Outils des participants');
    await page.getByRole('switch', { name: 'Limiter les outils', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Formes et connecteurs', exact: true }).uncheck();
    await member.goto(`/?board=${id}`);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await expect(member.getByRole('button', { name: 'Formes', exact: true })).toHaveCount(0);
    await paste(member, 'https://exemple.fr/page');
    await expect.poll(async () => (await objectsOf(page, id)).map(({ type, text }) => [type, text])).toEqual([['text', 'https://exemple.fr/page']]);
    const invitation = `${new URL(baseURL).origin}/#invite=JETON-secret-123`;
    await paste(member, invitation);
    await expect.poll(async () => (await objectsOf(page, id)).find(({ linkUrl }) => linkUrl)).toMatchObject({ type: 'text', text: 'Tableau Canevif', linkUrl: invitation });
  } finally { await context.close(); }
});

test('an invitation pasted among lines or in private mode never leaves its token in a text', async ({ page, baseURL }) => {
  await registerByApi(page, 'Inès Invitation');
  const id = await openBoard(page, 'Invitations');
  const invitation = `${new URL(baseURL).origin}/#invite=JETON-secret-123`;
  await paste(page, `Rejoignez-nous :\n${invitation}`);
  const dialog = page.getByRole('dialog', { name: 'Options de collage' });
  await expect(dialog).not.toContainText('JETON');
  await dialog.getByRole('button', { name: 'Coller en un paragraphe' }).click();
  await expect.poll(async () => (await objectsOf(page, id)).map(({ text }) => text)).toEqual(['Rejoignez-nous :\nTableau Canevif']);
  await expect(page.locator('body')).toContainText('Collez son adresse seule');
  await openFacilitation(page, 'Mode privé');
  await page.getByRole('button', { name: 'Lancer le mode privé', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Terminer', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await paste(page, `Venez ici ${invitation}`);
  await expect(page.locator('body')).toContainText('Venez ici Tableau Canevif');
  await expect(page.locator('body')).not.toContainText('JETON');
});

test('a text link to an invitation hides its address and warns before opening', async ({ page, context, baseURL }) => {
  await registerByApi(page, 'Théo Texte');
  const id = await openBoard(page, 'Invitation dans une phrase');
  await paste(page, `Venez ici ${new URL(baseURL).origin}/#invite=JETON-secret-123`);
  await expect.poll(async () => (await objectsOf(page, id)).map(({ text }) => text)).toEqual(['Venez ici Tableau Canevif']);
  const reader = await context.newPage();
  await reader.goto(`/?board=${id}`);
  await expect(reader.locator('#connection-status')).toContainText('En direct');
  const box = await canvasOf(reader).boundingBox();
  await canvasOf(reader).click({ position: { x: box.width / 2 - 140, y: box.height / 2 - 20 } });
  await reader.getByRole('button', { name: 'Liens du texte', exact: true }).click();
  await expect(reader.locator('body')).not.toContainText('JETON');
  const pages = context.pages().length;
  await reader.locator('.canevif-text-links a').click();
  await expect(warningOf(reader)).toBeVisible();
  expect(context.pages()).toHaveLength(pages);
});

// L’estimation d’avant la 1.0.6 donnait trop de hauteur au premier texte, trop peu au second.
for (const [size, text] of [['court', 'Voir https://exemple.fr/a, puis conclure avant la fin de la journée'], ['aux mots larges', 'VOIR https://exemple.fr/MMMMMMMMWWWWWWWWMMMMMMMMWWWWWWWW?x=1&y=2 WWWWWWWWWWWW']]) {
  test(`un texte ${size}, collé avec une adresse puis repris, s’annule et se rétablit en entier`, async ({ page }) => {
    await registerByApi(page, 'Lia Collage');
    const id = await openBoard(page, 'Collage repris');
    const texts = async () => (await objectsOf(page, id)).map(object => object.text);
    await paste(page, text);
    await expect.poll(texts).toEqual([text]);
    await undoReady(page);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' demain, avec toute l’équipe réunie');
    await page.keyboard.press('Escape');
    await expect.poll(texts).toEqual([`${text} demain, avec toute l’équipe réunie`]);
    for (const [key, ready, state] of [['Control+z', undoReady, [text]], ['Control+z', undoReady, []], ['Control+Shift+z', redoReady, [text]], ['Control+Shift+z', redoReady, [`${text} demain, avec toute l’équipe réunie`]]]) {
      await ready(page);
      await page.keyboard.press(key);
      await expect.poll(texts).toEqual(state);
    }
  });
}

test('un texte collé avec une adresse, que quelqu’un verrouille puis déverrouille, s’annule et se rétablit encore', async ({ page }) => {
  await registerByApi(page, 'Lia Verrou');
  const id = await openBoard(page, 'Collage verrouillé');
  const texts = async () => (await objectsOf(page, id)).map(object => object.text);
  const text = 'Voir https://exemple.fr/a, puis conclure';
  await paste(page, text);
  await expect.poll(texts).toEqual([text]);
  await undoReady(page);
  const [{ id: objectId }] = await objectsOf(page, id);
  for (const locked of [true, false]) await writeAs(page, id, { kind: 'update', objectId, patch: { locked } });
  await expect.poll(async () => (await objectsOf(page, id))[0].locked).toBe(false);
  await page.keyboard.press('Control+z');
  await expect.poll(texts).toEqual([]);
  await redoReady(page);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(texts).toEqual([text]);
});
