import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkStickyClearContent } from '../../server/sticky-clear.mjs';
import { originalStickyLook, stickyLook } from '../../server/sticky-look.mjs';

const note = { type: 'sticky', text: 'Mon texte', w: 160, h: 160 };
const look = stickyLook(note, true), item = { text: note.text, tags: [], linkUrl: null, textFormat: null, look };
const emptied = { ...note, text: '', tags: [], linkUrl: null, ...originalStickyLook(look) };
const restore = object => checkStickyClearContent(object, null, item, false, { text: note.text, ...look });

test('un style changé puis annulé n’empêche pas de rendre le texte d’un post-it vidé', () => {
  for (const undone of [{}, { fontWeight: 'normal' }, { fontStyle: 'normal' }, { textAlign: 'center' }, { textColor: '#29263d' }]) restore({ ...emptied, ...undone });
  for (const changed of [{ fontWeight: 'bold' }, { fontStyle: 'italic' }, { textAlign: 'left' }, { textColor: '#aa3322' }, { fontSize: 20 }, { w: 200 }]) {
    assert.throws(() => restore({ ...emptied, ...changed }), { code: 'sticky_clear_changed' }, JSON.stringify(changed));
  }
});
