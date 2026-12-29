import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { button, everythingConfirmed, openBoard } from './slow-support.mjs';
import { chooseContextCommand, copyText, createBoardByApi, openAtStartView, openBoardSearch, registerByApi, showBoardOptionsGroup, undoReady, writeAs } from './support.mjs';

const unapplied = page => page.getByText('Commande non appliquée', { exact: false });
const note = (text, x, y, more) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 120, h: 120, ...more });
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==';
const account = async page => ({ 'X-Canevif-Account': (await (await page.request.get('/api/auth/me')).json()).user.id });

async function attach(page, boardId, name, bytes) {
  const { draftScope } = await (await page.request.get(`/api/boards/${boardId}`)).json();
  const sent = await page.request.put(`/api/boards/${boardId}/attachments/${randomUUID()}`, { data: bytes, headers: {
    ...await account(page), 'X-Canevif-Draft-Scope': draftScope, 'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length),
    'X-Canevif-File-Name': name,
  } });
  expect(sent.status()).toBe(201);
}

async function openFiles(page) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Insérer et importer');
  await button(page, 'Fichiers du tableau').click();
  return page.getByRole('dialog', { name: 'Fichiers du tableau', exact: true });
}

/** Une page rouge de 240 × 360. */
function pdfBytes() {
  const page = '0.75 0.16 0.26 rg 0 0 240 360 re f';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 360] /Contents 4 0 R /Resources << >> >>',
    `<< /Length ${page.length} >>\nstream\n${page}\nendstream`];
  let pdf = '%PDF-1.4\n';
  const xref = ['0000000000 65535 f \n'];
  for (const [index, object] of objects.entries()) {
    xref.push(String(pdf.length).padStart(10, '0') + ' 00000 n \n');
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  return Buffer.from(`${pdf}xref\n0 ${xref.length}\n${xref.join('')}trailer\n<< /Size ${xref.length} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`, 'ascii');
}

/** Le groupe se déplace, la réponse tarde, et « Suppr » attend : reste à faire arriver un contenu. */
async function holdRemoval({ canvas, receipts, step }) {
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await canvas.press('Delete');
}

test('« Suppr » retenu supprime la sélection avant la pose d’un contenu de la bibliothèque', async ({ page }) => {
  const board = await openBoard(page);
  const kept = await page.request.put(`/api/content-library/${randomUUID()}`, { headers: await account(page),
    data: { name: 'Duo', boardId: await createBoardByApi(page, 'Origine'), scene: { objects: [note('Avant', 900, 700), note('Après', 1100, 700)] } } });
  expect(kept.status()).toBe(201);
  await button(page, 'Bibliothèque de contenu').click();
  const item = page.locator('[data-library-item]').filter({ hasText: 'Duo' });
  await expect(item).toBeVisible();
  await holdRemoval(board);
  await item.click();
  await board.settle(async () => (await board.read()).map(({ text }) => text).sort(), ['Après', 'Avant', 'À part'].sort());
  await expect(unapplied(page)).toHaveCount(0);
});

test('« Suppr » retenu supprime la sélection avant le collage choisi dans sa fenêtre', async ({ page }) => {
  const board = await openBoard(page);
  await copyText(page, 'Ligne un\nLigne deux');
  await holdRemoval(board);
  await board.canvas.press('Control+v');
  await button(page.getByRole('dialog', { name: 'Options de collage', exact: true }), 'Coller en post-it').click();
  await board.settle(async () => (await board.read()).map(({ text }) => text).sort(), ['Ligne deux', 'Ligne un', 'À part'].sort());
  await expect(unapplied(page)).toHaveCount(0);
});

test('« Suppr » retenu supprime la sélection avant l’arrivée de deux images déposées', async ({ page }) => {
  await page.addInitScript(() => {
    const { revokeObjectURL } = URL;
    window.readImages = 0;
    URL.revokeObjectURL = url => { revokeObjectURL.call(URL, url); window.readImages++; };
  });
  const board = await openBoard(page);
  await holdRemoval(board);
  await page.evaluate(() => { window.readImages = 0; });
  await board.canvas.evaluate((surface, png) => {
    const dataTransfer = new DataTransfer();
    const bytes = Uint8Array.from(atob(png), character => character.charCodeAt(0));
    for (const name of ['a.png', 'b.png']) dataTransfer.items.add(new File([bytes], name, { type: 'image/png' }));
    const box = surface.getBoundingClientRect();
    surface.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true, clientX: box.x + box.width / 2, clientY: box.y + box.height - 160 }));
  }, png);
  // Les images sont prêtes à partir avant que la réponse attendue n’arrive : l’adresse de chacune est rendue une fois l’image encodée.
  await page.waitForFunction(() => window.readImages >= 2);
  await board.settle(async () => (await board.read()).map(({ type }) => type).sort(), ['image', 'image', 'sticky']);
  await expect(unapplied(page)).toHaveCount(0);
});

test('une duplication retenue se fait avant la pose d’une vidéo', async ({ page }) => {
  const board = await openBoard(page);
  await attach(page, board.id, 'film.webm', Buffer.concat([Buffer.from('1a45dfa387428284', 'hex'), Buffer.from('webm')]));
  board.receipts.hold();
  await board.step('Shift+ArrowRight', [10, 0]);
  await board.canvas.press('Control+d');
  await button(await openFiles(page), 'Placer sur le tableau film.webm').click();
  await board.settle(async () => (await board.read()).map(({ type }) => type).sort(), ['sticky', 'sticky', 'sticky', 'sticky', 'sticky', 'video']);
  await expect(unapplied(page)).toHaveCount(0);
});

test('une vidéo retenue laisse à la personne ce qu’elle a choisi depuis', async ({ page }) => {
  const { apart, canvas, id, noted, pick, read, receipts, step } = await openBoard(page);
  await attach(page, id, 'film.webm', Buffer.concat([Buffer.from('1a45dfa387428284', 'hex'), Buffer.from('webm')]));
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await canvas.press('Control+z');
  const files = await openFiles(page);
  await button(files, 'Placer sur le tableau film.webm').click();
  await expect(files).toHaveCount(0);
  await pick(apart);
  await canvas.press('Delete');
  receipts.resume();
  await expect.poll(async () => await noted('À part') === undefined).toBe(true);
  await everythingConfirmed(page);
  expect((await read()).map(({ type }) => type).sort()).toEqual(['sticky', 'sticky', 'video']);
});

test('un post-it écrit dans une zone qu’une autre personne vient de supprimer reste une fois sur le tableau, sans rien demander', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const area = { id: randomUUID(), type: 'frame', text: 'Idées', x: -320, y: 160, w: 640, h: 230, fill: '#ffffff' };
    const { at, id, noted, read, receipts } = await openBoard(page, member, [area]);
    await guest.goto('/');
    // La page n’apprend la suppression qu’avec le refus de son post-it.
    receipts.hold();
    await writeAs(guest, id, { kind: 'delete', objectId: area.id });
    await page.mouse.dblclick(...at(0, 280));
    await expect(page.locator('.canevif-canvas__editor')).toBeFocused();
    await page.keyboard.type('Idée neuve');
    await page.mouse.click(...at(420, 100));
    await expect(page.locator('.canevif-canvas__editor')).toHaveCount(0);
    // La suppression de la zone, le refus de la création, celui du texte.
    await expect.poll(() => receipts.waiting('error')).toBe(2);
    receipts.resume();
    await expect.poll(async () => (await read()).filter(({ text }) => text === 'Idée neuve').length).toBe(1);
    await everythingConfirmed(page);
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
    await expect(page.getByRole('dialog', { name: 'Texte non ajouté', exact: true })).toHaveCount(0);
    expect((await noted('Idée neuve')).frameParentId ?? null).toBeNull();
  } finally { await peer.close(); }
});

test('« Disposition en grille » attend qu’un post-it de la zone s’enregistre', async ({ page }) => {
  const area = { id: randomUUID(), type: 'frame', text: 'Idées', x: -320, y: 160, w: 640, h: 230, fill: '#ffffff' };
  const inside = note('Dedans', -300, 200, { frameParentId: area.id });
  const { at, canvas, noted, pick, receipts, settle } = await openBoard(page, undefined, [area, inside]);
  receipts.hold();
  await pick(inside);
  await canvas.press('Shift+ArrowRight');
  await expect.poll(async () => (await noted('Dedans')).x).toBe(inside.x + 10);
  await page.mouse.click(...at(area.x + 600, area.y + 200));
  await button(page, 'Disposition de la zone').click();
  await page.getByRole('menuitemradio', { name: 'Disposition en grille', exact: true }).click();
  // Rien ne change encore à l’écran : redemandée, la grille ne redevient pas libre.
  await button(page, 'Disposition de la zone').click();
  await page.getByRole('menuitemradio', { name: 'Disposition en grille', exact: true }).click();
  await settle(async () => (await noted('Idées')).gridArea?.noteIds, [inside.id]);
  receipts.resume();
  await undoReady(page);
  expect((await noted('Idées')).gridArea?.noteIds).toEqual([inside.id]);
  await expect(page.getByText('Attendez la confirmation des objets avant de les ranger.')).toHaveCount(0);
});

test('un regroupement confirmé après coup laisse à la personne ce qu’elle a choisi depuis', async ({ page }) => {
  const notes = [note('Bleu', -300, 180, { fill: '#cbdcfa' }), note('Rose', -160, 180, { fill: '#fecaca' })];
  const { apart, canvas, count, noted, pick, receipts } = await openBoard(page, undefined, notes);
  await pick(notes[0]);
  await page.keyboard.down('Shift');
  await pick(notes[1]);
  await page.keyboard.up('Shift');
  await canvas.press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
  await button(page.getByRole('complementary', { name: 'Propriétés', exact: true }), 'Regrouper dans une zone').click();
  const dialog = page.getByRole('dialog', { name: 'Regrouper des post-it', exact: true });
  await dialog.getByRole('combobox', { name: 'Répartition des post-it', exact: true }).selectOption({ label: 'Par couleur' });
  await button(dialog, 'Prévisualiser le regroupement').click();
  receipts.hold();
  await button(dialog, 'Créer les zones').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => receipts.waiting('ops')).toBe(1);
  await pick(apart);
  receipts.resume();
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  await canvas.press('Delete');
  await expect.poll(async () => await noted('À part') === undefined).toBe(true);
  expect(await count()).toBe(6);
});

test('la page d’un PDF confirmée après coup laisse à la personne ce qu’elle a choisi depuis', async ({ page }) => {
  const { apart, canvas, id, noted, pick, read, receipts } = await openBoard(page);
  await attach(page, id, 'plan.pdf', pdfBytes());
  await button(await openFiles(page), 'Extraire les pages de plan.pdf').click();
  const place = button(page, 'Placer les pages');
  await expect(place).toBeEnabled();
  receipts.hold();
  await place.click();
  await expect(place).toHaveCount(0);
  await expect.poll(() => receipts.waiting('ops')).toBe(1);
  await pick(apart);
  receipts.resume();
  await expect.poll(async () => (await read()).filter(({ type }) => type === 'image').length).toBe(1);
  await undoReady(page);
  await everythingConfirmed(page);
  await canvas.press('Delete');
  await expect.poll(async () => await noted('À part') === undefined).toBe(true);
  expect((await read()).filter(({ type }) => type === 'image')).toHaveLength(1);
});

/** « Lot » cherché, « Phase » écrit, et le premier remplacement encore sans réponse. */
async function replaceFirst(page) {
  const board = await openBoard(page, undefined, [1, 2, 3].map(index => note(`Lot ${index}`, -480 + index * 160, 200)));
  const search = await openBoardSearch(page);
  await search.getByRole('searchbox', { name: 'Rechercher un objet' }).fill('Lot');
  await button(search, 'Remplacer du texte').click();
  const replacement = search.getByRole('textbox', { name: 'Remplacer par', exact: true });
  await replacement.fill('Phase');
  await button(search, 'Remplacer').click();
  await expect(search.locator('.search-results')).toContainText('Résultat 1 sur 3');
  board.receipts.hold();
  await button(search, 'Remplacer').click();
  await expect(search.locator('.search-results')).toContainText('Résultat 1 sur 2');
  const texts = async () => (await board.read()).map(({ text }) => text).filter(text => /^(?:Lot|Phase)/u.test(text)).sort();
  await expect.poll(async () => (await texts()).filter(text => text.startsWith('Phase')).length).toBe(1);
  return { ...board, replacement, search, texts };
}

test('« Tout remplacer » demandé pendant un remplacement réécrit le reste', async ({ page }) => {
  const { search, settle, texts } = await replaceFirst(page);
  await button(search, 'Tout remplacer').click();
  await button(search, 'Tout remplacer').click();
  await settle(texts, ['Phase 1', 'Phase 2', 'Phase 3']);
  await expect(unapplied(page)).toHaveCount(0);
});

test('« Tout remplacer » retenu n’écrit pas un texte saisi après la demande', async ({ page }) => {
  const { receipts, replacement, search, texts } = await replaceFirst(page);
  await button(search, 'Tout remplacer').click();
  await replacement.fill('Étape');
  receipts.resume();
  // La réponse du premier remplacement ne recouvre pas le motif de l’abandon.
  await undoReady(page);
  await expect(unapplied(page)).toBeVisible();
  await everythingConfirmed(page);
  expect((await texts()).filter(text => text.startsWith('Lot'))).toHaveLength(2);
});

test('« Gras » ne retire pas le gras qu’une autre personne met pendant l’appui', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { each, id, left, receipts, right, step } = await openBoard(page, member);
    await guest.goto('/');
    const bold = button(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }), 'Gras');
    await bold.hover();
    await page.mouse.down();
    for (const { id: objectId } of [left, right]) await writeAs(guest, id, { kind: 'update', objectId, patch: { fontWeight: 'bold' } });
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    // Un déplacement en route fait attendre le clic : il partirait de l’état affiché ensuite, pas de celui de l’appui.
    receipts.hold();
    await step('Shift+ArrowRight', [10, 0]);
    await page.mouse.up();
    receipts.resume();
    await expect(unapplied(page)).toBeVisible();
    await everythingConfirmed(page);
    expect(await each('fontWeight')).toEqual(['bold', 'bold']);
  } finally { await peer.close(); }
});

for (const shared of [false, true]) {
  test(shared ? '« Verrouiller », pressé pendant un déplacement, ne lève pas les verrous qu’une autre personne pose'
    : '« Verrouiller » agit même si le déplacement est confirmé pendant l’appui', async ({ browser, page }) => {
    const peer = await browser.newContext();
    try {
      const guest = await peer.newPage();
      const member = await registerByApi(guest, 'Bruno Collègue');
      const [text, shape] = [['text', 'Titre', -300], ['rect', 'Cadre', -160]]
        .map(([type, text, x]) => ({ id: randomUUID(), type, text, x, y: -200, w: 120, h: 120 }));
      const { canvas, id, noted, pick, receipts } = await openBoard(page, member, [text, shape]);
      const both = field => Promise.all([text, shape].map(async object => (await noted(object.text))[field]));
      await guest.goto('/');
      await pick(text);
      await page.keyboard.down('Shift');
      await pick(shape);
      await page.keyboard.up('Shift');
      receipts.hold();
      await canvas.press('Shift+ArrowRight');
      await expect.poll(() => both('x')).toEqual([text.x + 10, shape.x + 10]);
      await button(page, 'Verrouiller la sélection').hover();
      await page.mouse.down();
      if (shared) for (const { id: objectId } of [text, shape]) await writeAs(guest, id, { kind: 'update', objectId, patch: { locked: true } });
      receipts.resume();
      if (shared) await expect(button(page, 'Déverrouiller la sélection')).toBeVisible();
      else await everythingConfirmed(page);
      await page.mouse.up();
      if (shared) await expect(page.getByText('Un objet ou son verrou a changé. Relisez la sélection.', { exact: true })).toBeVisible();
      else await expect(button(page, 'Déverrouiller la sélection')).toBeVisible();
      await everythingConfirmed(page);
      expect(await both('locked')).toEqual([true, true]);
    } finally { await peer.close(); }
  });
}

/** Deux post-it choisis, déplacés, et la réponse du serveur retenue ; `press` appuie sur un bouton de la barre, `release` relâche. */
async function movePair(page, member) {
  const pair = [note('Un', -300, -200, { fill: '#fff1a5' }), note('Deux', -160, -200, { fill: '#fff1a5' })];
  const board = await openBoard(page, member, pair);
  const { canvas, noted, pick, receipts } = board;
  const both = field => Promise.all(pair.map(async ({ text }) => (await noted(text))[field]));
  const choose = async () => {
    await pick(pair[0]);
    await page.keyboard.down('Shift');
    await pick(pair[1]);
    await page.keyboard.up('Shift');
  };
  const press = async target => {
    receipts.hold();
    const before = await both('x');
    await canvas.press('Shift+ArrowRight');
    await expect.poll(() => both('x')).toEqual(before.map(x => x + 10));
    await target.hover();
    await page.mouse.down();
  };
  const confirmed = async () => {
    receipts.resume();
    await everythingConfirmed(page);
  };
  await choose();
  return { ...board, both, confirmed, pair, press };
}

test('un bouton de la barre agit même si le déplacement est confirmé pendant l’appui', async ({ page }) => {
  const { both, confirmed, press } = await movePair(page);
  const inBar = name => button(page.locator('.object-bar'), name);
  for (const [open, name, field, value] of [
    [null, 'Gras', 'fontWeight', 'bold'],
    [null, 'Augmenter la taille du texte', 'fontSize', 24],
    ['Couleur des post-it', 'Appliquer la couleur Lin', 'fill', '#efe8d6'],
  ]) {
    if (open) await inBar(open).click();
    await press(inBar(name));
    await confirmed();
    await page.mouse.up();
    await expect.poll(() => both(field), name).toEqual([value, value]);
    await everythingConfirmed(page);
    await undoReady(page);
  }
  // Le relâchement ailleurs renonce toujours.
  await press(inBar('Gras'));
  await confirmed();
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await everythingConfirmed(page);
  expect(await both('fontWeight')).toEqual(['bold', 'bold']);
  await expect(unapplied(page)).toHaveCount(0);
});

test('un bouton pressé pendant un déplacement n’écrase pas ce qu’une autre personne change, et le dit', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { both, confirmed, id, pair, press } = await movePair(page, member);
    await guest.goto('/');
    await button(page, 'Couleur des post-it').click();
    await press(button(page, 'Appliquer la couleur Lin'));
    await writeAs(guest, id, { kind: 'update', objectId: pair[0].id, patch: { fill: '#cbdcfa' } });
    await confirmed();
    await page.waitForFunction(() => !document.querySelector('.object-bar .color-swatch[aria-pressed="true"]'));
    await page.mouse.up();
    await expect(page.getByText('Commande non appliquée : une autre personne a modifié cet objet entre-temps.')).toBeVisible();
    await everythingConfirmed(page);
    expect(await both('fill')).toEqual(['#cbdcfa', '#fff1a5']);
  } finally { await peer.close(); }
});

test('supprimer ce qu’une autre personne venait de changer : l’objet reste avec son changement, et la page le dit', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { apart, canvas, id, noted, pick, receipts } = await openBoard(page, member);
    await guest.goto('/');
    await pick(apart);
    receipts.hold();
    // Mon déplacement part d’abord : le sien, enregistré avant, ne le reprend pas.
    await writeAs(guest, id, { kind: 'update', objectId: apart.id, patch: { fill: '#fecaca', x: apart.x + 200 } });
    await expect.poll(() => receipts.waiting('op')).toBe(1);
    await canvas.press('Shift+ArrowRight');
    await expect.poll(async () => (await noted('À part')).x).toBe(apart.x + 10);
    await canvas.press('Delete');
    receipts.resume();
    await expect(page.getByText('Cet objet a changé depuis votre geste : il reste tel quel.')).toBeVisible();
    await everythingConfirmed(page);
    expect(await noted('À part')).toMatchObject({ fill: '#fecaca', x: apart.x + 10, y: apart.y });
  } finally { await peer.close(); }
});

for (const [how, offline] of [['arrive entre-temps', false], ['s’apprend au retour du direct', true]]) {
  test(`une suppression ne retire pas le texte d’autrui, même si le mien est refusé, quand son changement ${how}`, async ({ browser, page }) => {
    const peer = await browser.newContext();
    try {
      const guest = await peer.newPage();
      const member = await registerByApi(guest, 'Bruno Collègue');
      const { apart, at, canvas, id, noted, pick, read, receipts } = await openBoard(page, member);
      const shown = async () => (await read()).find(object => object.id === apart.id);
      await guest.goto('/');
      await pick(apart);
      if (offline) {
        await receipts.down();
        await expect(page.locator('#connection-status')).not.toContainText('En direct');
      } else receipts.hold();
      await writeAs(guest, id, { kind: 'update', objectId: apart.id, patch: { text: 'De Bruno', fill: '#fecaca' }, expectedText: 'À part' });
      if (!offline) await expect.poll(() => receipts.waiting('op')).toBe(1);
      await page.mouse.dblclick(...at(apart.x + 60, apart.y + 60));
      await expect(page.locator('.canevif-canvas__editor')).toBeFocused();
      await page.keyboard.press('Control+a');
      await page.keyboard.type('De moi');
      await page.mouse.click(...at(0, 300));
      await expect(page.locator('.canevif-canvas__editor')).toHaveCount(0);
      if (!offline) await expect.poll(() => receipts.waiting('error')).toBe(1);
      await pick(apart);
      await expect(page.locator('.object-bar')).toBeVisible();
      await canvas.press('Delete');
      await expect(page.locator('.object-bar')).toHaveCount(0);
      if (offline) receipts.up(); else receipts.resume();
      const returned = page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
      await expect(returned.getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('De moi');
      await returned.locator('.dialog-actions').getByRole('button', { name: 'Fermer', exact: true }).click();
      await expect(returned).toHaveCount(0);
      await everythingConfirmed(page);
      expect(await shown()).toMatchObject({ text: 'De Bruno', fill: '#fecaca' });
      expect(await noted('De moi')).toBeUndefined();
    } finally { await peer.close(); }
  });
}

test('un texte refusé pendant que j’écris ailleurs : la fenêtre attend la fin de ma phrase', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { apart, at, id, noted, receipts } = await openBoard(page, member);
    await guest.goto('/');
    const editor = page.locator('.canevif-canvas__editor');
    receipts.hold();
    await writeAs(guest, id, { kind: 'delete', objectId: apart.id });
    await page.mouse.dblclick(...at(apart.x + 60, apart.y + 60));
    await expect(editor).toBeFocused();
    await page.keyboard.type('Refusé');
    await page.mouse.click(...at(0, 300));
    await expect.poll(() => receipts.waiting('error')).toBe(1);
    await page.mouse.dblclick(...at(-240, 60));
    await expect(editor).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Ma phrase');
    receipts.resume();
    await page.keyboard.type(' toute la suite', { delay: 90 });
    const returned = page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
    await expect(returned.getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue(/Refusé/u);
    await returned.locator('.dialog-actions').getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect.poll(() => noted('Ma phrase toute la suite')).toBeTruthy();
  } finally { await peer.close(); }
});

for (const [formatted, sameWord] of [[false], [true], [true, true]]) test(`mot ajouté pendant qu’un déplacement s’enregistre, texte changé ailleurs entre-temps : ${sameWord ? 'mis en forme, sur le même mot, il reste sous les yeux de son auteur' : 'les deux textes sont réunis'}${formatted && !sameWord ? ', gras compris' : ''}`, async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { apart, at, id, left, read, receipts, step } = await openBoard(page, member);
    await guest.goto('/');
    const editor = page.locator('.canevif-canvas__editor');
    const text = async () => (await read()).find(object => object.id === left.id).text;
    // Deux post-it groupés partent en un lot, dont la réponse tarde.
    receipts.hold();
    await step('Shift+ArrowRight', [10, 0]);
    await page.mouse.dblclick(...at(left.x + 70, left.y + 60));
    await expect(editor).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    if (formatted) await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.type(sameWord ? 'neuve' : ' neuve');
    // Elle quitte le champ ; son texte attend la réponse au déplacement.
    await page.mouse.click(...at(-300, 300));
    await writeAs(guest, id, { kind: 'update', objectId: left.id, patch: { text: sameWord ? 'Gauches' : 'Bruno. Gauche' }, expectedText: 'Gauche' });
    receipts.resume();
    if (!sameWord) {
      await expect.poll(text).toBe('Bruno. Gauche neuve');
      await expect(editor).toHaveCount(0);
      return;
    }
    await expect(page.getByRole('button', { name: 'Fermer le brouillon', exact: true })).toBeVisible();
    // Un geste ailleurs ne le ferme pas.
    await page.mouse.dblclick(...at(apart.x + 60, apart.y + 60));
    await expect(editor).toHaveValue('Gaucheneuve');
    expect(await text()).toBe('Gauches');
  } finally { await peer.close(); }
});

for (const arrived of [true, false]) test(`liaison coupée pendant l’envoi d’un mot ${arrived ? 'déjà enregistré, et complété par une autre personne' : 'qui n’est pas arrivé'} : il est là une fois au retour`, async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const { at, id, left, read, receipts, step, writes } = await openBoard(page, await registerByApi(guest, 'Bruno Collègue'));
    const editor = page.locator('.canevif-canvas__editor');
    receipts.hold();
    await step('Shift+ArrowRight', [10, 0]);
    await page.mouse.dblclick(...at(left.x + 70, left.y + 60));
    await expect(editor).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' neuve');
    // Le mot attend la réponse au déplacement, puis part ; la liaison tombe avant sa réponse.
    await page.mouse.click(...at(-300, 300));
    if (!arrived) receipts.lose('op');
    await expect.poll(() => { receipts.confirm(); return writes.some(({ op }) => op?.patch?.text === 'Gauche neuve'); }).toBe(true);
    if (arrived) await expect.poll(async () => (await read()).find(object => object.id === left.id).text).toBe('Gauche neuve');
    await receipts.down();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    if (arrived) await guest.goto('/');
    if (arrived) await writeAs(guest, id, { kind: 'update', objectId: left.id, patch: { text: 'Gauche neuve Bruno' }, expectedText: 'Gauche neuve' });
    receipts.up();
    await expect.poll(async () => (await read()).find(object => object.id === left.id).text, { timeout: 20_000 }).toBe(arrived ? 'Gauche neuve Bruno' : 'Gauche neuve');
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await everythingConfirmed(page);
    expect((await read()).find(object => object.id === left.id).text).toBe(arrived ? 'Gauche neuve Bruno' : 'Gauche neuve');
    await expect(editor).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Texte non ajouté', exact: true })).toHaveCount(0);
  } finally { await peer.close(); }
});

test('droit d’écrire retiré au milieu d’un mot : le mot entier revient', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { at, id, left } = await openBoard(page, member);
    await openAtStartView(guest, id, undefined, page);
    const box = await guest.getByTestId('board-canvas').boundingBox();
    const [x, y] = at(left.x + 60, left.y + 60);
    const own = await page.getByTestId('board-canvas').boundingBox();
    await guest.mouse.dblclick(x - own.x - own.width / 2 + box.x + box.width / 2, y - own.y - own.height / 2 + box.y + box.height / 2);
    await expect(guest.locator('.canevif-canvas__editor')).toBeFocused();
    await guest.keyboard.press('ControlOrMeta+a');
    await guest.keyboard.type('Un');
    const shared = page.request.post(`/api/boards/${id}/share`, { data: { email: member, role: 'viewer' } });
    await guest.keyboard.type(' mot entier', { delay: 120 });
    expect((await shared).ok()).toBe(true);
    await expect(guest.getByRole('dialog', { name: 'Texte non ajouté', exact: true }).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Un mot entier');
  } finally { await peer.close(); }
});

test('annuler une suppression rend aussi ce que la même personne venait de changer dans un autre onglet', async ({ page }) => {
  const { apart, canvas, id, noted, pick, receipts } = await openBoard(page);
  const other = await page.context().newPage();
  await other.goto('/');
  await pick(apart);
  receipts.hold();
  await writeAs(other, id, { kind: 'update', objectId: apart.id, patch: { fill: '#fecaca' } });
  await expect.poll(() => receipts.waiting('op')).toBe(1);
  await canvas.press('Delete');
  receipts.resume();
  await expect.poll(async () => await noted('À part') === undefined).toBe(true);
  await everythingConfirmed(page);
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(() => noted('À part')).toMatchObject({ fill: '#fecaca' });
});
