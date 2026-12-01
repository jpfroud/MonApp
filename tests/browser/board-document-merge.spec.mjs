import { randomUUID } from 'node:crypto';
import { expect, test as base } from '@playwright/test';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const titleField = editor => editor.getByRole('textbox', { name: 'Titre du document', exact: true });
const blockField = (editor, number) => editor.getByRole('textbox', { name: `Texte du bloc ${number}`, exact: true });
const merge = editor => button(editor, 'Fusionner les modifications');
const save = editor => button(editor, 'Enregistrer le document');
const conflict = editor => editor.getByText('Le document a changé sur le tableau. Votre brouillon est encore dans l’éditeur.', { exact: true });

async function openDocument(page) {
  await page.bringToFront();
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await button(properties, 'Modifier le document').click();
  const editor = page.getByRole('dialog', { name: 'Document', exact: true });
  await expect(titleField(editor)).toBeFocused();
  return editor;
}

async function readDocument(page, boardId, objectId) {
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  expect(objects).toHaveLength(1);
  expect(objects[0]).toMatchObject({ id: objectId, type: 'document' });
  return { revision, text: objects[0].text };
}

async function saveDocument(editor) {
  await save(editor).click();
  await expect(editor).toHaveCount(0);
}

async function holdMergedSave(page) {
  await page.evaluate(() => {
    const send = WebSocket.prototype.send;
    const gate = { held: false, expected: null, revision: null, release: null };
    window.documentWriteGate = gate;
    WebSocket.prototype.send = function (packet) {
      if (typeof packet === 'string') {
        const { type, op } = JSON.parse(packet);
        if (!gate.held && type === 'op-document-merge' && op?.kind === 'update' && op.patch?.text !== undefined) {
          gate.held = true;
          gate.expected = op.expectedText;
          gate.revision = op.expectedDocumentRevision;
          gate.release = () => {
            WebSocket.prototype.send = send;
            send.call(this, packet);
          };
          return;
        }
      }
      return send.call(this, packet);
    };
  });
  return {
    async held() {
      await expect.poll(() => page.evaluate(() => window.documentWriteGate.held)).toBe(true);
      return page.evaluate(() => ({ text: window.documentWriteGate.expected, revision: window.documentWriteGate.revision }));
    },
    release: () => page.evaluate(() => window.documentWriteGate.release()),
  };
}

const test = base.extend({
  documentBoard: async ({ page, browser, baseURL }, use) => {
    const peerContext = await browser.newContext({ baseURL });
    try {
      const peer = await peerContext.newPage();
      const [, email] = await Promise.all([registerByApi(page, 'Nora Rédactrice'), registerByApi(peer, 'Mika Éditeur')]);
      const original = {
        title: 'Relecture à deux',
        blocks: ['Première partie', 'Deuxième partie'].map(text => ({ id: randomUUID(), kind: 'paragraph', text })),
      };
      const id = randomUUID();
      const object = { id, type: 'document', x: 30, y: 50, w: 430, h: 278, text: encodeBoardDocument(original) };
      const response = await page.request.post('/api/boards/import', { data: { name: 'Fusion de document', objects: [object] } });
      expect(response.status()).toBe(201);
      const { board } = await response.json();
      await grantByApi(page, board.id, email, 'editor');
      const readCommitted = (reader = page) => readDocument(reader, board.id, id);
      const { revision } = await readCommitted();
      const url = `/?board=${board.id}#object=${id}`;
      const openBoard = async page => {
        await page.goto(url);
        await expect(page.locator('#connection-status')).toContainText('En direct');
      };
      await Promise.all([openBoard(page), openBoard(peer)]);
      const mine = await openDocument(page);
      const theirs = await openDocument(peer);
      const setPeerRole = role => grantByApi(page, board.id, email, role);
      await use({ original, revision, mine, theirs, peer, openBoard, readCommitted, setPeerRole });
    } finally {
      await peerContext.close();
    }
  },
});

test('disjoint edits are merged by keyboard and a later confirmed edit requires a new merge before saving', async ({ documentBoard }) => {
  const { original, revision, mine, theirs, peer, openBoard, readCommitted } = documentBoard;
  const localText = 'Décision locale, première partie';
  const remoteText = 'Texte de Mika, deuxième partie';
  const finalTitle = 'Relecture et décisions';

  await blockField(mine, 1).fill(localText);
  await blockField(theirs, 2).fill(remoteText);
  await saveDocument(theirs);
  const remote = { ...original, blocks: [original.blocks[0], { ...original.blocks[1], text: remoteText }] };

  await expect(conflict(mine)).toBeVisible();
  await expect(save(mine)).toBeDisabled();
  await merge(mine).press('Enter');
  await expect(mine.getByText('Les modifications ont été réunies dans le brouillon.', { exact: true })).toBeVisible();
  await expect(blockField(mine, 1)).toBeFocused();
  await expect(blockField(mine, 1)).toHaveValue(localText);
  await expect(blockField(mine, 2)).toHaveValue(remoteText);
  await expect(save(mine)).toBeEnabled();
  expect(await readCommitted()).toEqual({ revision: revision + 1, text: encodeBoardDocument(remote) });

  const nextRemoteEditor = await openDocument(peer);
  await expect(blockField(nextRemoteEditor, 1)).toHaveValue(original.blocks[0].text);
  await titleField(nextRemoteEditor).fill(finalTitle);
  await saveDocument(nextRemoteEditor);
  const updatedRemote = { ...remote, title: finalTitle };

  await expect(conflict(mine)).toBeVisible();
  await expect(save(mine)).toBeDisabled();
  await blockField(mine, 1).press('Control+Enter');
  expect(await readCommitted()).toEqual({ revision: revision + 2, text: encodeBoardDocument(updatedRemote) });
  await expect(titleField(mine)).toHaveValue(original.title);
  await merge(mine).press('Enter');
  await expect(blockField(mine, 1)).toBeFocused();
  await expect(titleField(mine)).toHaveValue(finalTitle);
  await expect(blockField(mine, 1)).toHaveValue(localText);
  await expect(blockField(mine, 2)).toHaveValue(remoteText);
  expect(await readCommitted()).toEqual({ revision: revision + 2, text: encodeBoardDocument(updatedRemote) });

  await saveDocument(mine);
  const finalDocument = { ...updatedRemote, blocks: [{ ...original.blocks[0], text: localText }, remote.blocks[1]] };
  expect(await readCommitted(peer)).toEqual({ revision: revision + 3, text: encodeBoardDocument(finalDocument) });
  await openBoard(peer);
  const reopened = await openDocument(peer);
  await expect(titleField(reopened)).toHaveValue(finalTitle);
  await expect(blockField(reopened, 1)).toHaveValue(localText);
  await expect(blockField(reopened, 2)).toHaveValue(remoteText);
});

test('a concurrent write after a merged save has been dispatched is kept by the server', async ({ page, documentBoard }) => {
  const { original, revision, mine, theirs, peer, readCommitted } = documentBoard;
  const localText = 'Bloc modifié localement';
  const remoteText = 'Bloc modifié à distance';
  const remoteTitle = 'Titre enregistré pendant l’envoi';
  await blockField(mine, 1).fill(localText);
  await blockField(theirs, 2).fill(remoteText);
  await saveDocument(theirs);
  await merge(mine).click();

  const remote = { ...original, blocks: [original.blocks[0], { ...original.blocks[1], text: remoteText }] };
  const gate = await holdMergedSave(page);
  await save(mine).click();
  expect(await gate.held()).toEqual({ text: encodeBoardDocument(remote), revision: revision + 1 });
  await expect(save(mine)).toBeDisabled();

  const remoteEditor = await openDocument(peer);
  await titleField(remoteEditor).fill(remoteTitle);
  await saveDocument(remoteEditor);
  const updatedRemote = { ...remote, title: remoteTitle };
  expect(await readCommitted()).toEqual({ revision: revision + 2, text: encodeBoardDocument(updatedRemote) });

  await gate.release();
  await expect(mine.getByRole('alert').filter({ hasText: 'Le texte d’un objet a changé.' })).toBeVisible();
  await expect(conflict(mine)).toBeVisible();
  await expect(blockField(mine, 1)).toHaveValue(localText);
  await expect(titleField(mine)).toHaveValue(original.title);
  expect(await readCommitted()).toEqual({ revision: revision + 2, text: encodeBoardDocument(updatedRemote) });
  await merge(mine).click();
  await expect(titleField(mine)).toHaveValue(remoteTitle);
  await saveDocument(mine);
  const finalDocument = { ...updatedRemote, blocks: [{ ...original.blocks[0], text: localText }, remote.blocks[1]] };
  expect(await readCommitted()).toEqual({ revision: revision + 3, text: encodeBoardDocument(finalDocument) });
});

test('a role downgrade ends a held merged save and keeps the editor draft', async ({ documentBoard }) => {
  const { original, revision, mine, theirs, peer, readCommitted, setPeerRole } = documentBoard;
  const localText = 'Bloc du brouillon de l’éditeur';
  const remoteText = 'Bloc publié par la propriétaire';
  await blockField(theirs, 2).fill(localText);
  await blockField(mine, 1).fill(remoteText);
  await saveDocument(mine);
  await merge(theirs).click();

  const remote = { ...original, blocks: [{ ...original.blocks[0], text: remoteText }, original.blocks[1]] };
  const gate = await holdMergedSave(peer);
  await save(theirs).click();
  expect(await gate.held()).toEqual({ text: encodeBoardDocument(remote), revision: revision + 1 });
  await expect(theirs.getByText('Enregistrement…', { exact: true })).toBeVisible();
  await setPeerRole('viewer');
  await expect(titleField(theirs)).toHaveCount(0);
  await expect(theirs.getByText('Enregistrement…', { exact: true })).toHaveCount(0);
  await expect(theirs.getByRole('alert').filter({ hasText: 'Votre brouillon est conservé.' })).toBeVisible();
  await gate.release();
  expect(await readCommitted()).toEqual({ revision: revision + 1, text: encodeBoardDocument(remote) });

  await setPeerRole('editor');
  await expect(blockField(theirs, 1)).toHaveValue(remoteText);
  await expect(blockField(theirs, 2)).toHaveValue(localText);
  await expect(conflict(theirs)).toBeVisible();
  await expect(save(theirs)).toBeDisabled();
  await expect(merge(theirs)).toHaveCount(0);
  await button(theirs, 'Conserver mon document').click();
  await saveDocument(theirs);
  const finalDocument = { ...remote, blocks: [remote.blocks[0], { ...original.blocks[1], text: localText }] };
  expect(await readCommitted()).toEqual({ revision: revision + 2, text: encodeBoardDocument(finalDocument) });
});

test('different edits to the same block leave only the existing manual conflict actions', async ({ documentBoard }) => {
  const { original, revision, mine, theirs, readCommitted } = documentBoard;
  await blockField(mine, 1).fill('Texte local du même bloc');
  const remoteText = 'Texte distant du même bloc';
  await blockField(theirs, 1).fill(remoteText);
  await saveDocument(theirs);

  await expect(conflict(mine)).toBeVisible();
  await expect(merge(mine)).toHaveCount(0);
  await expect(save(mine)).toBeDisabled();
  await expect(blockField(mine, 1)).toHaveValue('Texte local du même bloc');
  await expect(button(mine, 'Charger le document actuel')).toBeEnabled();
  await expect(button(mine, 'Conserver mon document')).toBeEnabled();
  const remote = { ...original, blocks: [{ ...original.blocks[0], text: remoteText }, original.blocks[1]] };
  expect(await readCommitted()).toEqual({ revision: revision + 1, text: encodeBoardDocument(remote) });
});

test('a change already confirmed by the second editor clears the merged draft without writing', async ({ documentBoard }) => {
  const { original, revision, mine, theirs, readCommitted } = documentBoard;
  const commonTitle = 'Relecture confirmée';
  const remoteText = 'Deuxième partie relue par Mika';
  await titleField(mine).fill(commonTitle);
  await titleField(theirs).fill(commonTitle);
  await blockField(theirs, 2).fill(remoteText);
  await saveDocument(theirs);

  await expect(conflict(mine)).toBeVisible();
  await merge(mine).press('Enter');
  await expect(mine.getByText('Vos modifications sont déjà enregistrées.', { exact: true })).toBeVisible();
  await expect(titleField(mine)).toBeFocused();
  await expect(titleField(mine)).toHaveValue(commonTitle);
  await expect(blockField(mine, 2)).toHaveValue(remoteText);
  await expect(save(mine)).toBeDisabled();
  const remote = { title: commonTitle, blocks: [original.blocks[0], { ...original.blocks[1], text: remoteText }] };
  expect(await readCommitted()).toEqual({ revision: revision + 1, text: encodeBoardDocument(remote) });
});
