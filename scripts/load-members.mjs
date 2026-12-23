import { createStore } from '../server/store.mjs';

/** Donne le droit de modifier sans passer par l’invitation : le serveur en limite le nombre par minute, et un banc en ajoute plus de cent. */
export function grantEditors(dbPath, boardId, owner, people) {
  const store = createStore(dbPath);
  try {
    for (const { email } of people) store.grant(boardId, owner.id, email, 'editor');
  } finally { store.close(); }
}
