import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const editor = page => page.getByTestId('canvas-text-editor');
const canvas = page => page.getByTestId('board-canvas');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');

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
  const start = value.indexOf(fragment);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = start + fragment.length;
  await field.evaluate((input, { start, end }) => input.setSelectionRange(start, end), { start, end });
  await field.press('Shift');
  await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe(fragment);
  return { start, end };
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

test('a selected sticky opens text formatting directly with the full label selected', async ({ page }, testInfo) => {
  await registerByApi(page, 'Anne Format direct');
  const noteText = 'Décisions et suites';
  const note = { id: randomUUID(), type: 'sticky', text: noteText, x: -180, y: -70, w: 240, h: 150 };
  const created = await page.request.post('/api/boards/import', {
    data: { name: 'Format direct du post-it', objects: [note] },
  });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  const messages = await receiveRichText(page, board.id);
  await page.goto(`/?board=${board.id}#object=${note.id}`);
  await live(page);
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await button(properties, 'Fermer le volet').click({ timeout: 5000 });
  const selection = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  await button(selection, 'Format du texte').press('Enter', { timeout: 5000 });
  const text = editor(page);
  await expect(text).toBeFocused();
  await expect.poll(() => text.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe(noteText);
  await page.getByRole('combobox', { name: 'Police', exact: true }).selectOption({ label: 'Sérif' });
  await button(page, 'Souligner').click();
  await button(page, 'Liste à puces').click();
  await page.screenshot({ path: testInfo.outputPath('format-depuis-selection.png') });
  await button(page, 'Terminer').click();
  await expect(text).toHaveCount(0);
  await expect(properties).toHaveCount(0);
  await expect.poll(() => messages.find(message => message.op?.objectId === note.id)?.textFormat?.label).toEqual({
    basis: noteText,
    runs: [{ start: 0, end: noteText.length, family: 'serif', underline: true }],
    list: [{ start: 0, kind: 'bullet', depth: 1 }],
  });
  await canvas(page).press('Shift+F10');
  const context = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await context.getByRole('menuitem', { name: 'Format du texte', exact: true }).press('Enter');
  await expect(text).toBeFocused();
  await expect(button(page, 'Souligner')).toHaveAttribute('aria-pressed', 'true');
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
    await page.getByRole('combobox', { name: 'Police', exact: true }).selectOption({ label: 'Sérif' });
    await button(page, 'Souligner').click();
    await button(page, 'Barrer').click();
    if (capture) await page.screenshot({ path: testInfo.outputPath('mise-en-forme.png') });
    await button(page, 'Terminer').click();
    await expect(editor(page)).toHaveCount(0);
    const note = await publishedObject(page, boardId, 'sticky', noteText);
    const noteFormat = { version: 1, label: { basis: noteText, runs: [
      { ...noteRange, family: 'serif', underline: true, strikethrough: true },
    ] } };
    await expect.poll(() => messages.find(message => message.op?.objectId === note.id)?.textFormat).toEqual(noteFormat);
    await expectPainted(reader, 'même', 'Canevif Noto Serif');

    const fragment = 'e\u0301👩‍💻';
    const freeText = `Équipe ${fragment} demain`;
    await button(page, 'Texte (T)').click();
    await canvas(page).click({ position: { x: 500, y: 330 } });
    const textRange = await selectFragment(editor(page), freeText, fragment);
    await page.getByRole('combobox', { name: 'Police', exact: true }).selectOption({ label: 'Monospace' });
    await button(page, 'Souligner').click();
    await button(page, 'Terminer').click();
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
    await button(page, 'Souligner').click();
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

    await button(page, 'Terminer').click();
    await expect(editor(page)).toHaveValue(original);
    await expect(page.getByText('Le texte ou sa mise en forme a changé. Relisez la version actuelle.', { exact: true })).toBeVisible();
    const home = page.locator('.breadcrumb-home');
    await home.click();
    await expect(editor(page)).toHaveValue(original);
    await expect(page).toHaveURL(new RegExp(`board=${boardId}`));
    await editor(page).press('Escape');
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
    await button(page, 'Liste numérotée').click();
    await expect(button(page, 'Liste numérotée')).toHaveAttribute('aria-pressed', 'true');
    await setCaret(field, initial.indexOf('Beta'));
    await field.press('Tab');
    await expect(field).toBeFocused();
    await setCaret(field, initial.length);
    await field.press('Tab');
    await expect(field).toBeFocused();
    await field.press('Tab');
    await expect(field).toBeFocused();
    await field.press('Tab');
    await expect(field).not.toBeFocused();

    await setCaret(field, initial.length);
    await field.press('Shift+Enter');
    await page.keyboard.insertText('Détail');
    await field.press('Enter');
    await page.keyboard.insertText('Suite');
    await field.press('Shift+Tab');
    const text = `${initial}\nDétail\nSuite`;
    await expect(field).toHaveValue(text);
    await button(page, 'Terminer').click();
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
  await button(page, 'Texte (T)').click();
  await canvas(page).click({ position: { x: 280, y: 240 } });
  const field = editor(page);
  await expect(field).toBeFocused();
  await field.press('-');
  await field.press('Space');
  await expect(field).toHaveValue('');
  await expect(button(page, 'Liste à puces')).toHaveAttribute('aria-pressed', 'true');

  const paste = text => field.evaluate((input, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  }, text);
  expect(await paste('- Niveau un\n      - Trop profond')).toBe(true);
  await expect(field).toHaveValue('');
  expect(await paste('- **Première**\n- _Seconde_')).toBe(true);
  const text = 'Première\nSeconde';
  await expect(field).toHaveValue(text);
  await button(page, 'Terminer').click();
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
    await button(page, 'Terminer').click();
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
  const published = { revision: original.revision + 3, objects: [{ ...title, text: 'Sommaire' }, { ...paragraph, text: nativeText }] };
  await expect.poll(scene).toEqual(published);
  const beforeUndo = messages.length;
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(scene).toEqual({ revision: published.revision + 1,
    objects: [{ ...title, text: 'Sommaire' }, { ...paragraph, text: edited }] });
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
  await button(page, 'Liste à puces').click();
  const keyDuringComposition = await field.evaluate(input => {
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', isComposing: true });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(keyDuringComposition).toBe(false);
  await expect(button(page, 'Terminer')).toBeDisabled();
  await page.keyboard.insertText('Café');
  await field.evaluate(input => input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'Café' })));
  await expect(button(page, 'Terminer')).toBeEnabled();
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
  await expect(button(page, 'Liste à puces')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.insertText('Suite');
  await button(page, 'Terminer').click();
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
  await button(selection, 'Format du texte').click();
  const field = editor(page);
  await expect(field).toBeFocused();
  await field.press('Control+a');
  await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe(noteText);
  await button(page, 'Liste numérotée').click();
  await setCaret(field, noteText.indexOf('Bravo'));
  await field.press('Tab');
  await button(page, 'Terminer').click();
  await expect(field).toHaveCount(0);
  await expect.poll(() => messages.find(message => message.op?.objectId === note.id)?.textFormat?.label.list)
    .toEqual([{ start: 0, depth: 1, kind: 'ordered' }, { start: 6, depth: 2, kind: 'ordered' }]);
  let size;
  await expect.poll(async () => {
    const markers = await page.evaluate(() => window.__richTextCanvasDraws.filter(draw => draw.text.trim() === '1.'));
    if (markers.length === 2) size = Math.round(Number(markers[0].font.match(/([\d.]+)px/u)[1]));
    return markers.length;
  }).toBe(2);
  const control = selection.getByRole('spinbutton', { name: 'Taille du texte de la note', exact: true });
  await expect(control).toHaveAttribute('placeholder', String(size));
  await showObjectProperties(page, 'Apparence et format du texte');
  const mode = page.getByRole('combobox', { name: 'Mode de taille du texte' });
  await mode.selectOption('manual');
  await expect(control).toHaveValue(String(size));
  await mode.selectOption('auto');
  await expect(control).toHaveValue('');
  await button(selection, 'Augmenter la taille du texte').click();
  await expect(control).toHaveValue(String(size + 2));
});
