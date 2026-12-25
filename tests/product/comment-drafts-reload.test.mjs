import assert from 'node:assert/strict';
import test from 'node:test';

test('un commentaire jamais envoyé retient un rechargement proposé, pas la fermeture de la page', async () => {
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  const { commentsTyped, forgetCommentDrafts, keptCommentDrafts } = await import('../../src/board-panels/comment-drafts.ts');
  const drafts = keptCommentDrafts('compte', 'tableau');
  assert.equal(commentsTyped(), false);
  drafts.set('nouveau', { text: 'Trois paragraphes', mentions: [] });
  assert.deepEqual([commentsTyped(), drafts.atRisk()], [true, false]);
  drafts.set('nouveau');
  assert.equal(commentsTyped(), false);
  drafts.set('réponse', { text: 'Encore', mentions: [] });
  forgetCommentDrafts('compte');
  assert.equal(commentsTyped(), false);
});
