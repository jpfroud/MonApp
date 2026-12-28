import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, chooseContextCommand, createBoardByApi, expectBoardFocused, grantByApi, openBoardSearch, registerByApi, showObjectProperties } from './support.mjs';

const editor = page => page.getByTestId('canvas-text-editor');
const canvas = page => page.getByTestId('board-canvas');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');

const objectBar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const formatPanel = page => objectBar(page).getByRole('group', { name: 'Format du texte', exact: true });

/** Commande du panneau « Format du texte », ouvert au besoin. */
async function textFormat(page, name) {
  const panel = formatPanel(page);
  if (!await panel.isVisible()) await button(objectBar(page), 'Format du texte').click();
  return button(panel, name);
}

/** Échap referme un panneau ouvert, puis termine la saisie en gardant le texte. */
async function finishEditing(page) {
  if (await formatPanel(page).isVisible()) {
    await page.keyboard.press('Escape');
    await expect(formatPanel(page)).toHaveCount(0);
  }
  await editor(page).press('Escape');
}

async function receiveRichText(page, boardId) {
  const messages = [];
  await page.exposeFunction('captureCanevifRichTextFrame', message => { messages.push(message); });
  await page.addInitScript(id => {
    const NativeWebSocket = window.WebSocket;
    window.WebSocket = class extends NativeWebSocket {
      constructor(...args) {
        super(...args);
        if (new URL(this.url).pathname !== `/api/boards/${id}/live`) return;
        this.addEventListener('message', ({ data }) => {
          if (typeof data !== 'string') return;
          const message = JSON.parse(data);
          if (message.type === 'snapshot' || (message.type === 'op' && Object.hasOwn(message, 'textFormat'))) {
            void window.captureCanevifRichTextFrame(message);
          }
        });
      }
    };
  }, boardId);
  return messages;
}

function observeCanvasText() {
  window.__richTextCanvasDraws = [];
  const context = CanvasRenderingContext2D.prototype;
  const { clearRect, fillText } = context;
  context.clearRect = function (...args) {
    if (this.canvas.dataset?.testid === 'board-canvas') window.__richTextCanvasDraws = [];
    return Reflect.apply(clearRect, this, args);
  };
  context.fillText = function (text, ...args) {
    if (this.canvas.dataset?.testid === 'board-canvas') window.__richTextCanvasDraws.push({ text, font: this.font, x: args[0], y: args[1] });
    return Reflect.apply(fillText, this, [text, ...args]);
  };
}

function expectPainted(page, text, family) {
  return expect.poll(() => page.evaluate(name => window.__richTextCanvasDraws.filter(draw => draw.font.includes(name))
    .map(draw => draw.text).join('').replace(/\s/gu, ''), family)).toContain(text.replace(/\s/gu, ''));
}

async function selectFragment(field, value, fragment) {
  await expect(field).toBeFocused();
  await field.fill(value);
  // Le double-clic a pu choisir déjà ce passage : le curseur bouge d’abord, sinon le navigateur ne signale aucun changement.
  await field.press('ArrowLeft');
  const start = value.indexOf(fragment);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = start + fragment.length;
  await field.evaluate((input, { start, end }) => input.setSelectionRange(start, end), { start, end });
  await field.press('Shift');
  await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe(fragment);
  return { start, end };
}

const settledFrames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function chooseInk(page, label) {
  await button(objectBar(page), 'Couleur du texte').click();
  await button(objectBar(page).getByRole('group', { name: 'Couleur du texte', exact: true }), `Appliquer la couleur ${label}`).click();
}

async function editFromMenu(page) {
  await canvas(page).press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Modifier le texte');
}

async function publishedObject(page, boardId, type, text) {
  async function find() {
    const response = await page.request.get(`/api/boards/${boardId}`);
    expect(response.ok()).toBe(true);
    return (await response.json()).objects.find(item => item.type === type && item.text === text);
  }
  await expect.poll(find).toMatchObject({ type, text });
  return find();
}

test('a selected sticky formats its whole label without opening the editor', async ({ page, browser, baseURL }, testInfo) => {
  const reader = await browser.newPage({ baseURL });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await registerByApi(page, 'Anne Format direct');
    const readerEmail = await registerByApi(reader, 'Camille Lecture du format');
    const noteText = 'Décisions et suites';
    const note = { id: randomUUID(), type: 'sticky', text: noteText, x: -180, y: -70, w: 240, h: 150 };
    const created = await page.request.post('/api/boards/import', {
      data: { name: 'Format direct du post-it', objects: [note] },
    });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const boardPath = `/api/boards/${board.id}`;
    const revision = async () => (await (await page.request.get(boardPath)).json()).revision;
    const initialRevision = await revision();
    const delayed = [];
    let delay = true;
    await page.routeWebSocket(url => url.pathname === `${boardPath}/live`, downstream => {
      downstream.connectToServer().onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (delay && message.type === 'op' && message.op?.objectId === note.id && Object.hasOwn(message, 'textFormat')) {
          delayed.push(() => downstream.send(raw));
        } else downstream.send(raw);
      });
    });
    const messages = await receiveRichText(reader, board.id);
    const published = () => messages.filter(message => message.op?.objectId === note.id).at(-1)?.textFormat?.label;
    await Promise.all([page.goto(`/?board=${board.id}#object=${note.id}`), reader.goto(`/?board=${board.id}#object=${note.id}`)]);
    await Promise.all([live(page), live(reader)]);
    await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })).toHaveCount(0);
    await expect(button(reader, 'Format du texte')).toHaveCount(0);
    const selection = objectBar(page);
    const format = button(selection, 'Format du texte');
    const panel = formatPanel(page);
    await format.press('Enter');
    const families = panel.getByRole('group', { name: 'Police', exact: true });
    await expect(button(families, 'Sans sérif')).toBeFocused();
    await expect(button(families, 'Sans sérif')).toHaveAttribute('aria-pressed', 'true');
    expect(await revision()).toBe(initialRevision);
    await expect(editor(page)).toHaveCount(0);
    const menuBox = await panel.boundingBox();
    expect(menuBox.x).toBeGreaterThanOrEqual(0);
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(390);
    const serif = button(families, 'Sérif');
    await serif.press('Enter');
    await expect.poll(() => delayed.length).toBe(1);
    await expect(serif).toBeFocused();
    const underline = button(panel, 'Souligner');
    // La commande suivante attend la confirmation, puis part une seule fois.
    await underline.press('Enter');
    await settledFrames(page);
    expect(await revision()).toBe(initialRevision + 1);
    expect(published()?.runs).toEqual([{ start: 0, end: noteText.length, family: 'serif' }]);
    await underline.press('Escape');
    await expect(format).toBeFocused();
    await expect(panel).toHaveCount(0);
    delay = false;
    delayed.forEach(release => release());
    await expect.poll(() => published()?.runs).toEqual([{ start: 0, end: noteText.length, family: 'serif', underline: true }]);
    expect(await revision()).toBe(initialRevision + 2);
    await format.press('Enter');
    await expect(serif).toHaveAttribute('aria-pressed', 'true');
    await expect(underline).toHaveAttribute('aria-pressed', 'true');
    await button(panel, 'Barrer').click();
    await expect(button(panel, 'Barrer')).toHaveAttribute('aria-pressed', 'true');
    await button(panel, 'Liste à puces').click();
    await expect(button(panel, 'Liste à puces')).toHaveAttribute('aria-pressed', 'true');
    const beforeInk = {
      basis: noteText,
      runs: [{ start: 0, end: noteText.length, family: 'serif', underline: true, strikethrough: true }],
      list: [{ start: 0, kind: 'bullet', depth: 1 }],
    };
    await expect.poll(published).toEqual(beforeInk);
    // Une encre commune à tout le libellé reste sur le post-it, à côté du texte enrichi.
    await button(panel, 'Appliquer la couleur Bleu').click();
    const storedInk = async () => (await (await page.request.get(boardPath)).json()).objects[0].textColor;
    await expect.poll(storedInk).toBe('#174b86');
    expect(published()).toEqual(beforeInk);
    expect(await revision()).toBe(initialRevision + 5);
    await expect(editor(page)).toHaveCount(0);
    if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('format-depuis-selection.png') });
    await underline.press('Escape');
    await expect(format).toBeFocused();
    await expect(panel).toHaveCount(0);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(revision).toBe(initialRevision + 6);
    expect(await storedInk()).not.toBe('#174b86');
    expect(published()).toEqual(beforeInk);
    await publishedObject(page, board.id, 'sticky', noteText);
    await editFromMenu(page);
    const text = editor(page);
    await expect(text).toBeFocused();
    await text.press('Control+a');
    await expect.poll(() => text.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe(noteText);
    await expect(button(selection, 'Lien du texte')).toBeVisible();
    await expect(await textFormat(page, 'Souligner')).toHaveAttribute('aria-pressed', 'true');
  } finally { await reader.close(); }
});

for (const example of [
  { name: 'an empty sticky only offers the styles kept by the note', text: '' },
  { name: 'an oversized whole-note list offers feedback without writing', text: Array.from({ length: 65 }, (_, i) => `Ligne ${i + 1}`).join('\n') },
]) {
  test(example.name, async ({ page }) => {
    await registerByApi(page, 'Anne Format et limites');
    const note = { id: randomUUID(), type: 'sticky', text: example.text, x: -110, y: -70, w: 220, h: 140 };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Limites du format', objects: [note] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const boardPath = `/api/boards/${board.id}`;
    const revision = async () => (await (await page.request.get(boardPath)).json()).revision;
    const before = await revision();
    await page.goto(`/?board=${board.id}#object=${note.id}`);
    await live(page);
    await button(page, 'Format du texte').press('Enter');
    const panel = formatPanel(page);
    if (example.text) {
      await button(panel, 'Liste à puces').click();
      await expect(page.getByRole('status').filter({ hasText: 'Ce changement ne peut pas conserver la structure de la liste.' })).toBeVisible();
      await expect(button(panel, 'Liste à puces')).toHaveAttribute('aria-pressed', 'false');
      await expect(editor(page)).toHaveCount(0);
    } else {
      await expect(button(panel, 'Italique')).toBeVisible();
      await expect(panel.locator('button:focus')).toHaveCount(1);
      for (const name of ['Souligner', 'Barrer', 'Liste à puces', 'Liste numérotée']) await expect(button(panel, name)).toHaveCount(0);
      await expect(panel.getByRole('group', { name: 'Police', exact: true })).toHaveCount(0);
      await expect(button(objectBar(page), 'Lien du texte')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await editFromMenu(page);
      await expect(editor(page)).toBeFocused();
    }
    expect(await revision()).toBe(before);
  });
}

test('whole-note formatting rejects a concurrent format and closes when editing rights are lost', async ({ page, browser, baseURL }) => {
  const member = await browser.newPage({ baseURL });
  try {
    await registerByApi(page, 'Anne Format concurrent');
    const email = await registerByApi(member, 'Camille Format concurrent');
    const note = { id: randomUUID(), type: 'sticky', text: 'Préparer la décision', x: -110, y: -70, w: 220, h: 140 };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Concurrence de format', objects: [note] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, email, 'editor');
    const delayed = [];
    let delay = false;
    const boardPath = `/api/boards/${board.id}`;
    const snapshot = async () => (await (await page.request.get(boardPath)).json());
    await member.routeWebSocket(url => url.pathname === `${boardPath}/live`, downstream => {
      downstream.connectToServer().onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (delay && message.type === 'op' && message.op?.objectId === note.id && Object.hasOwn(message, 'textFormat')) {
          delayed.push(() => downstream.send(raw));
        } else downstream.send(raw);
      });
    });
    const received = await receiveRichText(page, board.id);
    const open = async view => {
      await view.goto(`/?board=${board.id}#object=${note.id}`);
      await live(view);
      await button(view, 'Format du texte').press('Enter');
    };
    await Promise.all([open(page), open(member)]);
    const before = await snapshot();
    delay = true;
    await button(page, 'Souligner').click();
    await expect.poll(() => delayed.length).toBe(1);
    await button(member, 'Barrer').click();
    await expect(member.getByText('Le texte ou sa mise en forme a changé. Relisez la version actuelle.')).toBeVisible();
    delay = false;
    delayed.forEach(release => release());
    await expect(button(member, 'Souligner')).toHaveAttribute('aria-pressed', 'true');
    await expect(button(member, 'Barrer')).toHaveAttribute('aria-pressed', 'false');
    expect(await snapshot()).toMatchObject({ revision: before.revision + 1, objects: before.objects });
    await button(objectBar(member), 'Lien du texte').click();
    const address = member.getByRole('textbox', { name: 'Adresse du lien', exact: true });
    await address.fill('https://example.test/decisions');
    await button(page, 'Barrer').click();
    await expect.poll(() => snapshot()).toMatchObject({ revision: before.revision + 2, objects: before.objects });
    await expect.poll(() => received.at(-1)?.textFormat?.label.runs).toEqual([{ start: 0, end: note.text.length, underline: true, strikethrough: true }]);
    await button(member, 'Appliquer').click();
    await expect(address).toHaveCount(0);
    // Le lien s’ajoute à la mise en forme confirmée entre-temps, sans la remplacer.
    await expect.poll(() => received.at(-1)?.textFormat?.label.runs).toEqual([{ start: 0, end: note.text.length, underline: true, strikethrough: true,
      link: 'https://example.test/decisions' }]);
    expect(await snapshot()).toMatchObject({ revision: before.revision + 3, objects: before.objects });
    await (await textFormat(member, 'Souligner')).focus();
    await grantByApi(page, board.id, email, 'viewer');
    await expect(button(member, 'Format du texte')).toHaveCount(0);
    await expect(button(member, 'Souligner')).toHaveCount(0);
    await expect(canvas(member)).toBeFocused();
    expect(await snapshot()).toMatchObject({ revision: before.revision + 3, objects: before.objects });
  } finally { await member.close(); }
});

for (const type of ['sticky', 'text', 'rect', 'ellipse']) {
  test(`whole-label formatting and links from the ${type} selection`, async ({ page, browser, baseURL }, testInfo) => {
    const reader = await browser.newPage({ baseURL });
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await registerByApi(page, 'Mise en forme directe');
      const email = await registerByApi(reader, 'Lecture de la mise en forme');
      const text = 'Décisions et suites';
      const object = { id: randomUUID(), type, text, x: -145, y: -70, w: 290, h: 140,
        ...(type === 'text' ? {} : { fill: '#fff3a5' }) };
      const created = await page.request.post('/api/boards/import', { data: { name: 'Police et lien de la sélection', objects: [object] } });
      expect(created.status()).toBe(201);
      const { board } = await created.json();
      await grantByApi(page, board.id, email, 'viewer');
      const path = `/api/boards/${board.id}`;
      if (type === 'text') {
        const { draftScope } = await (await page.request.get(path)).json();
        expect((await page.request.patch(path + '/appearance', { data: { background: 'night', draftScope } })).ok()).toBe(true);
      }
      let delayLink = false;
      const pendingFrames = [];
      await page.routeWebSocket(url => url.pathname === `${path}/live`, downstream => {
        downstream.connectToServer().onMessage(raw => {
          const message = JSON.parse(String(raw));
          if (delayLink && message.type === 'op' && message.op?.objectId === object.id && Object.hasOwn(message, 'textFormat')) {
            pendingFrames.push(() => downstream.send(raw));
          } else downstream.send(raw);
        });
      });
      const messages = await receiveRichText(reader, board.id);
      const published = () => messages.filter(message => message.op?.objectId === object.id).at(-1)?.textFormat?.label;
      await Promise.all([page.goto(`/?board=${board.id}#object=${object.id}`), reader.goto(`/?board=${board.id}#object=${object.id}`)]);
      await Promise.all([live(page), live(reader)]);
      await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })).toHaveCount(0);
      const selection = objectBar(page);
      const trigger = button(selection, 'Format du texte');
      const panel = formatPanel(page);
      await trigger.press('Enter');
      await expect(editor(page)).toHaveCount(0);
      await expect(button(reader, 'Format du texte')).toHaveCount(0);
      await expect(button(panel, 'Sans sérif')).toBeFocused();
      await button(panel, 'Sérif').press('Enter');
      await expect.poll(() => published()?.runs?.[0]?.family).toBe('serif');
      await expect(button(panel, 'Sérif')).toHaveAttribute('aria-pressed', 'true');
      await button(panel, 'Souligner').click();
      await expect(button(panel, 'Souligner')).toHaveAttribute('aria-pressed', 'true');
      await button(panel, 'Liste à puces').click();
      await expect(button(panel, 'Liste à puces')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => published()?.list).toEqual([{ start: 0, kind: 'bullet', depth: 1 }]);
      // La couleur reste sur l’objet tant qu’aucun passage n’en porte une.
      const color = { sticky: '#174b86', text: '#cbdcfa' }[type] ?? '#174b86';
      if (type === 'sticky') await button(panel, 'Appliquer la couleur Bleu').click();
      else await chooseInk(page, type === 'text' ? 'Bleu' : 'Marine');
      const storedColor = { textColor: color };
      await expect.poll(() => page.request.get(path).then(response => response.json())).toMatchObject({ objects: [storedColor] });
      const originalLabel = {
        basis: text,
        runs: [{ start: 0, end: text.length, family: 'serif', underline: true }],
        list: [{ start: 0, kind: 'bullet', depth: 1 }],
      };
      await expect.poll(published).toEqual(originalLabel);
      const linkButton = button(selection, 'Lien du texte');
      const linkPanel = selection.getByRole('group', { name: 'Lien du texte', exact: true });
      await expect(linkButton).not.toHaveAttribute('aria-disabled', 'true');
      await linkButton.click();
      const address = linkPanel.getByRole('textbox', { name: 'Adresse du lien', exact: true });
      await expect(address).toBeFocused();
      const bounds = await linkPanel.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
      await address.fill('javascript:alert(1)');
      await button(linkPanel, 'Appliquer').click();
      await expect(linkPanel.getByRole('alert')).toHaveText('Saisissez une adresse HTTP ou HTTPS complète.');
      const link = 'https://example.test/decisions';
      await address.fill(link);
      delayLink = true;
      await address.press('Enter');
      const linked = { ...originalLabel, runs: [{ ...originalLabel.runs[0], link }] };
      await expect.poll(published).toEqual(linked);
      await expect.poll(() => pendingFrames.length).toBe(1);
      await expect(address).toHaveValue(link);
      await expect(address).toHaveAttribute('readonly', '');
      await expect(address).toBeFocused();
      await expect(button(linkPanel, 'Appliquer')).toBeDisabled();
      delayLink = false;
      pendingFrames.forEach(release => release());
      await expect(address).toHaveCount(0);
      await expect(editor(page)).toHaveCount(0);
      await expect(linkButton).not.toHaveAttribute('aria-disabled', 'true');

      await linkButton.click();
      await expect(address).toHaveValue(link);
      await button(linkPanel, 'Retirer le lien').click();
      await expect.poll(published).toEqual(originalLabel);
      await expect(address).toHaveCount(0);
      await expect(linkButton).not.toHaveAttribute('aria-disabled', 'true');
      await linkButton.press('Escape');
      await expectBoardFocused(page);
      await expect(panel).toHaveCount(0);
      await button(page, 'Annuler (Ctrl+Z)').click();
      await expect.poll(published).toEqual(linked);
      await expect.poll(() => page.request.get(path).then(response => response.json())).toMatchObject({ objects: [expect.objectContaining({ id: object.id, text, ...storedColor })] });
      await trigger.press('Enter');
      if (type === 'rect' && testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('format-direct-forme.png') });
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await editFromMenu(page);
      await expect(editor(page)).toBeFocused();
      await editor(page).press('Control+a');
      await expect.poll(() => editor(page).evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe(text);
    } finally { await reader.close(); }
  });
}

test('revoking editing rights closes a pending whole-label link without replaying it on a later grant', async ({ page, browser, baseURL }) => {
  const member = await browser.newPage({ baseURL });
  try {
    await registerByApi(page, 'Propriétaire du lien');
    const email = await registerByApi(member, 'Éditeur du lien');
    const object = { id: randomUUID(), type: 'rect', text: 'Lien à confirmer', x: -145, y: -70, w: 290, h: 140 };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Révocation du lien', objects: [object] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const path = `/api/boards/${board.id}`;
    const before = (await (await page.request.get(path)).json()).revision;
    await grantByApi(page, board.id, email, 'editor');
    const messages = await receiveRichText(page, board.id);
    const held = [];
    let hold = true;
    await member.routeWebSocket(url => url.pathname === `${path}/live`, downstream => {
      downstream.connectToServer().onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (hold && message.type === 'op' && message.op?.objectId === object.id && Object.hasOwn(message, 'textFormat')) {
          held.push(() => downstream.send(raw));
        } else downstream.send(raw);
      });
    });
    const entry = `/?board=${board.id}#object=${object.id}`;
    await Promise.all([page.goto(entry), member.goto(`/?board=${board.id}`)]);
    await Promise.all([live(page), live(member)]);
    const plan = await openBoardSearch(member);
    await plan.getByRole('searchbox', { name: 'Rechercher un objet' }).fill(object.text);
    await plan.getByRole('button', { name: new RegExp(`^${object.text}`) }).click();
    const target = objectBar(member);
    await button(target, 'Lien du texte').click();
    const panel = target.getByRole('group', { name: 'Lien du texte', exact: true });
    const address = panel.getByRole('textbox', { name: 'Adresse du lien', exact: true });
    const url = 'https://example.test/decisions';
    await address.fill(url);
    await button(panel, 'Appliquer').click();
    await expect.poll(() => messages.find(message => message.op?.objectId === object.id)?.textFormat?.label.runs?.[0]?.link).toBe(url);
    await expect.poll(() => held.length).toBe(1);
    await expect(address).toHaveAttribute('readonly', '');
    await expect(address).toBeFocused();
    await grantByApi(page, board.id, email, 'viewer');
    await expect(panel).toHaveCount(0);
    await expect(button(member, 'Format du texte')).toHaveCount(0);
    hold = false;
    // The old socket may have been closed during the role change. Either way its receipt must not reopen an editor.
    held.forEach(deliver => deliver());
    await expect(canvas(member)).toBeFocused();
    expect((await (await page.request.get(path)).json()).revision).toBe(before + 1);

    await grantByApi(page, board.id, email, 'editor');
    await member.goto(entry);
    await live(member);
    await button(target, 'Lien du texte').click();
    await expect(address).toHaveValue(url);
    await expect(address).toBeEnabled();
    expect((await (await page.request.get(path)).json()).revision).toBe(before + 1);
  } finally { await member.close(); }
});

test('a sticky and a text selection keep their rich styles in the live reader and after reload', async ({ page, browser, baseURL }, testInfo) => {
  const context = await browser.newContext({ baseURL });
  const capture = process.env.CANEVIF_RICH_TEXT_CAPTURE === '1' && testInfo.project.name === 'chromium';
  try {
    const reader = await context.newPage();
    await registerByApi(page, 'Anne Mise en forme');
    const email = await registerByApi(reader, 'Camille Lecture enrichie');
    const boardId = await createBoardByApi(page, 'Post-it et texte enrichis');
    await grantByApi(page, boardId, email, 'viewer');
    const messages = await receiveRichText(reader, boardId);
    await reader.addInitScript(observeCanvasText);
    await Promise.all([page.goto(`/?board=${boardId}`), reader.goto(`/?board=${boardId}`)]);
    await Promise.all([live(page), live(reader)]);

    const noteText = 'C’est quand même pas mal';
    await canvas(page).dblclick({ position: { x: 265, y: 205 } });
    const noteRange = await selectFragment(editor(page), noteText, 'même');
    await (await textFormat(page, 'Sérif')).click();
    await (await textFormat(page, 'Souligner')).click();
    await (await textFormat(page, 'Barrer')).click();
    if (capture) await page.screenshot({ path: testInfo.outputPath('mise-en-forme.png') });
    await finishEditing(page);
    await expect(editor(page)).toHaveCount(0);
    const note = await publishedObject(page, boardId, 'sticky', noteText);
    const noteFormat = { version: 1, label: { basis: noteText, runs: [
      { ...noteRange, family: 'serif', underline: true, strikethrough: true },
    ] } };
    await expect.poll(() => messages.find(message => message.op?.objectId === note.id)?.textFormat).toEqual(noteFormat);
    await expectPainted(reader, 'même', 'Canevif Noto Serif');

    const fragment = 'e\u0301👩‍💻';
    const freeText = `Équipe ${fragment} demain`;
    await armTool(page, 't');
    await canvas(page).click({ position: { x: 500, y: 330 } });
    const textRange = await selectFragment(editor(page), freeText, fragment);
    await (await textFormat(page, 'Monospace')).click();
    await (await textFormat(page, 'Souligner')).click();
    await finishEditing(page);
    await expect(editor(page)).toHaveCount(0);
    const label = await publishedObject(page, boardId, 'text', freeText);
    const labelFormat = { version: 1, label: { basis: freeText, runs: [{ ...textRange, family: 'mono', underline: true }] } };
    await expect.poll(() => messages.find(message => message.op?.objectId === label.id)?.textFormat).toEqual(labelFormat);
    await expectPainted(reader, fragment, 'Canevif Noto Sans Mono');

    const beforeUndo = messages.length;
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(() => messages.slice(beforeUndo).find(message => message.op?.objectId === label.id))
      .toMatchObject({ op: { patch: { text: '' } }, textFormat: null });
    const beforeRedo = messages.length;
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(() => messages.slice(beforeRedo).find(message => message.op?.objectId === label.id))
      .toMatchObject({ op: { patch: { text: freeText } }, textFormat: labelFormat });

    const beforeReload = messages.length;
    await reader.reload();
    await live(reader);
    await expect.poll(() => messages.slice(beforeReload).find(message => message.type === 'snapshot')?.textFormats)
      .toEqual(expect.arrayContaining([{ objectId: note.id, format: noteFormat }, { objectId: label.id, format: labelFormat }]));
    await expectPainted(reader, 'même', 'Canevif Noto Serif');
    await expectPainted(reader, fragment, 'Canevif Noto Sans Mono');
    if (capture) await reader.screenshot({ path: testInfo.outputPath('texte-confirme.png') });
  } finally {
    await context.close();
  }
});

test('a concurrent plain edit keeps the formatted draft local until its author discards it', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const collaborator = await context.newPage();
    await registerByApi(page, 'Anne Atelier');
    const email = await registerByApi(collaborator, 'Camille Atelier');
    const boardId = await createBoardByApi(page, 'Atelier collaboratif');
    await grantByApi(page, boardId, email, 'editor');
    await page.goto(`/?board=${boardId}`);
    await live(page);
    const position = { x: 255, y: 190 };
    const original = 'Lancement atelier';
    await canvas(page).dblclick({ position });
    await editor(page).fill(original);
    await editor(page).press('Control+Enter');
    const note = await publishedObject(page, boardId, 'sticky', original);

    const collaboratorState = await receiveRichText(collaborator, boardId);
    await collaborator.goto(`/?board=${boardId}`);
    await live(collaborator);
    await expect.poll(() => collaboratorState.some(message => message.type === 'snapshot')).toBe(true);
    const snapshot = collaboratorState.find(message => message.type === 'snapshot');
    expect(snapshot?.draftScope).toBeTruthy();
    const account = snapshot.members.find(member => member.role === 'editor')?.userId;
    expect(account).toBeTruthy();

    await canvas(page).dblclick({ position });
    await selectFragment(editor(page), original, 'atelier');
    await (await textFormat(page, 'Souligner')).click();
    const competingText = 'Lancement confirmé';
    await collaborator.evaluate(async ({ account, boardId, draftScope, objectId, text }) => {
      const wsProtocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${wsProtocol}//${location.host}/api/boards/${boardId}/live?account=${encodeURIComponent(account)}`);
      const op = { id: crypto.randomUUID(), kind: 'update', objectId, patch: { text } };
      await new Promise((resolve, reject) => {
        socket.addEventListener('open', () => socket.send(JSON.stringify({ type: 'op', draftScope, op })));
        socket.addEventListener('error', () => reject(new Error('Connexion collaborateur interrompue')));
        socket.addEventListener('message', ({ data }) => {
          const value = JSON.parse(data);
          if (value.op?.id !== op.id && value.opId !== op.id) return;
          socket.close();
          if (value.type === 'error') reject(new Error(value.code));
          else resolve();
        });
      });
    }, { account, boardId, draftScope: snapshot.draftScope, objectId: note.id, text: competingText });
    await publishedObject(page, boardId, 'sticky', competingText);

    await finishEditing(page);
    await expect(editor(page)).toHaveValue(original);
    await expect(page.getByText('Le texte ou sa mise en forme a changé. Relisez la version actuelle.', { exact: true })).toBeVisible();
    const home = button(page, 'Mes tableaux');
    await home.click();
    await expect(editor(page)).toHaveValue(original);
    await expect(page).toHaveURL(new RegExp(`board=${boardId}`));
    // Saisir la poignée n’abandonne pas le brouillon en conflit.
    await button(objectBar(page), 'Déplacer le post-it').click({ force: true });
    await expect(editor(page)).toHaveValue(original);
    // La version a changé : son auteur abandonne le brouillon.
    await editor(page).press('Escape');
    await expect(editor(page)).toHaveCount(0);
    await home.click();
    await expect(page.locator('#create-board')).toBeVisible();
  } finally {
    await context.close();
  }
});

async function setCaret(field, index) {
  await field.focus();
  await field.evaluate((input, at) => input.setSelectionRange(at, at), index);
  await field.press('Shift');
}

function paintedMarkers(page) {
  return page.evaluate(() => window.__richTextCanvasDraws.filter(draw => /^\d+\.$|^•$/u.test(draw.text.trim()))
    .map(draw => ({ text: draw.text.trim(), x: draw.x })));
}

test('ordered items keep three levels, continuation and counters after live confirmation and reload', async ({ page, browser, baseURL }, testInfo) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    await registerByApi(page, 'Anne Listes');
    const email = await registerByApi(reader, 'Camille Lecture listes');
    const boardId = await createBoardByApi(page, 'Liste structurée');
    await grantByApi(page, boardId, email, 'viewer');
    const messages = await receiveRichText(reader, boardId);
    await reader.addInitScript(observeCanvasText);
    await Promise.all([page.goto(`/?board=${boardId}`), reader.goto(`/?board=${boardId}`)]);
    await Promise.all([live(page), live(reader)]);
    await expect.poll(() => messages.find(message => message.type === 'snapshot')?.richText?.lists).toBe(true);

    const position = { x: 265, y: 205 };
    const initial = 'Alpha\nBeta\nGamma';
    await canvas(page).dblclick({ position });
    const field = editor(page);
    await selectFragment(field, initial, initial);
    await (await textFormat(page, 'Liste numérotée')).click();
    await expect(await textFormat(page, 'Liste numérotée')).toHaveAttribute('aria-pressed', 'true');
    await setCaret(field, initial.indexOf('Beta'));
    await field.press('Tab');
    await expect(field).toBeFocused();
    await setCaret(field, initial.length);
    await field.press('Tab');
    await expect(field).toBeFocused();
    await field.press('Tab');
    await expect(field).toBeFocused();
    // Pas de quatrième niveau : Tab le dit et laisse le curseur dans le texte.
    await field.press('Tab');
    await expect(page.getByText('La liste accepte jusqu’à trois niveaux.')).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(initial);

    await setCaret(field, initial.length);
    await field.press('Shift+Enter');
    await page.keyboard.insertText('Détail');
    await field.press('Enter');
    await page.keyboard.insertText('Suite');
    await field.press('Shift+Tab');
    const text = `${initial}\nDétail\nSuite`;
    await expect(field).toHaveValue(text);
    await finishEditing(page);
    await expect(field).toHaveCount(0);

    const note = await publishedObject(page, boardId, 'sticky', text);
    const list = [
      { start: 0, kind: 'ordered', depth: 1 },
      { start: text.indexOf('Beta'), kind: 'ordered', depth: 2 },
      { start: text.indexOf('Gamma'), kind: 'ordered', depth: 3 },
      { start: text.indexOf('Détail'), kind: 'ordered', depth: 3, continuation: true },
      { start: text.indexOf('Suite'), kind: 'ordered', depth: 2 },
    ];
    await expect.poll(() => messages.find(message => message.op?.objectId === note.id)?.textFormat?.label.list).toEqual(list);
    await expect.poll(async () => (await paintedMarkers(reader)).map(marker => marker.text)).toEqual(['1.', '1.', '1.', '2.']);
    const [parent, child, grandchild] = await paintedMarkers(reader);
    expect(child.x).toBeGreaterThan(parent.x);
    expect(grandchild.x).toBeGreaterThan(child.x);

    const beforeReload = messages.length;
    await reader.reload();
    await live(reader);
    await expect.poll(() => messages.slice(beforeReload).find(message => message.type === 'snapshot')?.textFormats
      .find(entry => entry.objectId === note.id)?.format.label.list).toEqual(list);
    await expect.poll(async () => (await paintedMarkers(reader)).map(marker => marker.text)).toEqual(['1.', '1.', '1.', '2.']);
    if (process.env.CANEVIF_RICH_TEXT_CAPTURE === '1' && testInfo.project.name === 'chromium') {
      await reader.screenshot({ path: testInfo.outputPath('liste-imbriquee.png') });
    }
  } finally {
    await context.close();
  }
});

test('typed and pasted bullet markers become editable list structure on a free text object', async ({ page }) => {
  await registerByApi(page, 'Anne Collage liste');
  const boardId = await createBoardByApi(page, 'Collage structuré');
  const messages = await receiveRichText(page, boardId);
  await page.addInitScript(observeCanvasText);
  await page.goto(`/?board=${boardId}`);
  await live(page);
  await armTool(page, 't');
  await canvas(page).click({ position: { x: 560, y: 240 } });
  const field = editor(page);
  await expect(field).toBeFocused();
  await field.press('-');
  await field.press('Space');
  await expect(field).toHaveValue('');
  await expect(await textFormat(page, 'Liste à puces')).toHaveAttribute('aria-pressed', 'true');

  const paste = text => field.evaluate((input, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  }, text);
  expect(await paste('- Un\n  - Deux\n    - Trois\n      - Trop profond')).toBe(true);
  await expect(field).toHaveValue('');
  expect(await paste('- **Première**\n- _Seconde_')).toBe(true);
  const text = 'Première\nSeconde';
  await expect(field).toHaveValue(text);
  await finishEditing(page);
  await expect(field).toHaveCount(0);
  const object = await publishedObject(page, boardId, 'text', text);
  await expect.poll(() => messages.find(message => message.op?.objectId === object.id)?.textFormat?.label).toEqual({
    basis: text,
    runs: [{ start: 0, end: 'Première'.length, bold: true }, { start: text.indexOf('Seconde'), end: text.length, italic: true }],
    list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: text.indexOf('Seconde'), kind: 'bullet', depth: 1 }],
  });
  await expect.poll(async () => (await paintedMarkers(page)).map(marker => marker.text)).toEqual(['•', '•']);
});

test('pasting Markdown into an existing title or paragraph keeps safe links and prioritizes native fragments', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Collage Markdown');
  const title = { id: randomUUID(), type: 'text', text: 'Titre initial', x: -270, y: -86, w: 230, h: 66,
    fontSize: 30, fontWeight: 'bold' };
  const paragraph = { id: randomUUID(), type: 'text', text: 'Avant | après.', x: 45, y: 25, w: 280, h: 168 };
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Collage dans la rédaction', objects: [title, paragraph] },
  });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = `/api/boards/${id}`;
  const startView = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { data: startView })).status()).toBe(200);
  const messages = await receiveRichText(page, id);
  let view;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
    });
  });
  async function scene() {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  }
  const original = await scene();
  await page.goto(`/?board=${id}`);
  await live(page);
  await expect.poll(() => view).toMatchObject(startView);
  const field = editor(page);

  async function startEdit(object, start, end) {
    const box = await canvas(page).boundingBox();
    await canvas(page).dblclick({ position: { x: box.width / 2 + object.x + 30, y: box.height / 2 + object.y + 26 } });
    await expect(field).toBeFocused();
    await field.evaluate((input, range) => input.setSelectionRange(...range), [start, end]);
    await field.press('Shift');
  }
  const paste = data => field.evaluate((input, payload) => {
    const clipboard = new DataTransfer();
    for (const [type, value] of Object.entries(payload)) clipboard.setData(type, value);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboard });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  }, data);
  const save = async () => {
    await finishEditing(page);
    await expect(field).toHaveCount(0);
  };
  const formatFor = (object, basis) => messages.find(message => message.op?.objectId === object.id
    && message.textFormat?.label.basis === basis)?.textFormat.label;
  const guide = 'https://example.test/guide_(fr)';

  await startEdit(title, 0, title.text.length);
  const manyLinks = Array.from({ length: 33 }, (_, index) => `[Guide ${index}](https://example.test/guide/${index})`).join(' ');
  expect(await paste({ 'text/plain': manyLinks })).toBe(true);
  await expect(field).toHaveValue(title.text);
  await expect(page.getByText('Ce collage ne peut pas conserver la mise en forme. Essayez un passage plus court.', { exact: true })).toBeVisible();
  expect(await paste({ 'text/plain': `[**Sommaire**](${guide})` })).toBe(true);
  await expect(field).toHaveValue('Sommaire');
  expect(await scene()).toEqual(original);
  await save();
  await expect.poll(() => formatFor(title, 'Sommaire')).toEqual({ basis: 'Sommaire',
    runs: [{ start: 0, end: 8, bold: true, link: guide }] });

  await startEdit(paragraph, 6, 7);
  const literal = '[contact](mailto:contact@example.test) <strong>texte</strong>';
  expect(await paste({ 'text/plain': `[_Guide_](${guide}) ${literal}`, 'text/html': '<strong>Autre représentation</strong>' })).toBe(true);
  const edited = `Avant Guide ${literal} après.`;
  await expect(field).toHaveValue(edited);
  await save();
  await expect.poll(() => formatFor(paragraph, edited)).toEqual({ basis: edited,
    runs: [{ start: 6, end: 11, italic: true, link: guide }] });

  await startEdit(paragraph, 0, edited.length);
  const nativeText = `[Passage Canevif](${guide})`;
  const nativeRun = { start: 0, end: nativeText.length, underline: true };
  expect(await paste({ 'text/plain': nativeText, 'application/x-canevif-rich-text+json': JSON.stringify({
    version: 1, text: nativeText, format: { version: 1, label: { basis: nativeText, runs: [nativeRun] } },
  }) })).toBe(true);
  await expect(field).toHaveValue(nativeText);
  await save();
  await expect.poll(() => formatFor(paragraph, nativeText)).toEqual({ basis: nativeText, runs: [nativeRun] });
  // Chaque saisie ajuste aussi la hauteur du texte, dans la même étape d’historique.
  const published = { revision: original.revision + 6,
    objects: [{ ...title, text: 'Sommaire', h: 45 }, { ...paragraph, text: nativeText, h: 98 }] };
  await expect.poll(scene).toEqual(published);
  const beforeUndo = messages.length;
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(scene).toEqual({ revision: published.revision + 2,
    objects: [{ ...title, text: 'Sommaire', h: 45 }, { ...paragraph, text: edited, h: 160 }] });
  await expect.poll(() => messages.slice(beforeUndo).find(message => message.op?.objectId === paragraph.id)?.textFormat?.label?.runs)
    .toEqual([{ start: 6, end: 11, italic: true, link: guide }]);
});

test('composition keeps its text and a keyboard line-break event starts the next list item', async ({ page }) => {
  await registerByApi(page, 'Anne Saisie de liste');
  const boardId = await createBoardByApi(page, 'Liste et composition');
  const messages = await receiveRichText(page, boardId);
  await page.goto(`/?board=${boardId}`);
  await live(page);
  await canvas(page).dblclick({ position: { x: 265, y: 205 } });
  const field = editor(page);
  await expect(field).toBeFocused();
  await (await textFormat(page, 'Liste à puces')).click();
  const keyDuringComposition = await field.evaluate(input => {
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', isComposing: true });
    input.dispatchEvent(event);
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', isComposing: true }));
    return event.defaultPrevented;
  });
  expect(keyDuringComposition).toBe(false);
  await expect(field).toBeFocused();
  await expect(button(objectBar(page), 'Format du texte')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.insertText('Café');
  await field.evaluate(input => input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'Café' })));
  await expect(button(objectBar(page), 'Format du texte')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(field).toHaveValue('Café');

  await setCaret(field, 'Café'.length);
  await field.evaluate(input => {
    const options = { bubbles: true, inputType: 'insertLineBreak' };
    input.dispatchEvent(new InputEvent('beforeinput', { ...options, cancelable: true }));
    const next = `${input.value}\n`;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, next);
    input.setSelectionRange(next.length, next.length);
    input.dispatchEvent(new InputEvent('input', options));
  });
  await expect(field).toHaveValue('Café\n');
  await expect(await textFormat(page, 'Liste à puces')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.insertText('Suite');
  // Sous Firefox, cette saisie passe par une composition, qui cache le panneau un instant : le fermer demande qu’il soit revenu.
  await expect(field).toHaveValue('Café\nSuite');
  await expect(formatPanel(page)).toBeVisible();
  await finishEditing(page);
  const object = await publishedObject(page, boardId, 'sticky', 'Café\nSuite');
  await expect.poll(() => messages.find(message => message.op?.objectId === object.id)?.textFormat?.label.list).toEqual([
    { start: 0, kind: 'bullet', depth: 1 }, { start: 'Café\n'.length, kind: 'bullet', depth: 1 },
  ]);
});

test('automatic note controls use the painted size of a nested list for manual mode and size steps', async ({ page }) => {
  await page.setViewportSize({ width: 1370, height: 840 });
  await registerByApi(page, 'Anne Taille de liste');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const noteText = 'Alpha\nBravo';
  const note = { id: randomUUID(), type: 'sticky', text: noteText, x: -94, y: -80, w: 188, h: 160 };
  const created = await page.request.post('/api/boards/import', {
    data: { name: 'Taille de la liste', objects: [note] },
  });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  const messages = await receiveRichText(page, board.id);
  await page.addInitScript(observeCanvasText);
  await page.goto(`/?board=${board.id}#object=${note.id}`);
  await live(page);
  const selection = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  await editFromMenu(page);
  const field = editor(page);
  await expect(field).toBeFocused();
  await field.press('Control+a');
  await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe(noteText);
  await (await textFormat(page, 'Liste numérotée')).click();
  await setCaret(field, noteText.indexOf('Bravo'));
  await field.press('Tab');
  await finishEditing(page);
  await expect(field).toHaveCount(0);
  await expect.poll(() => messages.find(message => message.op?.objectId === note.id)?.textFormat?.label.list)
    .toEqual([{ start: 0, depth: 1, kind: 'ordered' }, { start: 6, depth: 2, kind: 'ordered' }]);
  let size;
  await expect.poll(async () => {
    const markers = await page.evaluate(() => window.__richTextCanvasDraws.filter(draw => draw.text.trim() === '1.'));
    if (markers.length === 2) size = Math.round(Number(markers[0].font.match(/([\d.]+)px/u)[1]));
    return markers.length;
  }).toBe(2);
  const control = selection.getByRole('spinbutton', { name: 'Taille du texte du post-it', exact: true });
  await expect(control).toHaveAttribute('placeholder', 'Auto');
  await showObjectProperties(page, 'Apparence et format du texte');
  const mode = page.getByRole('combobox', { name: 'Mode de taille du texte' });
  await mode.selectOption('manual');
  await expect(control).toHaveValue(String(size));
  await mode.selectOption('auto');
  await expect(control).toHaveValue('');
  await button(selection, 'Augmenter la taille du texte').click();
  const step = [8, 16, 24, 36, 48, 60, 72, 96, 128].find(value => value > size + 0.5);
  await expect(control).toHaveValue(String(step));
});
