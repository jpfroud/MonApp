import { formerStorage } from '../server/former-name.mjs';

const finished = (transaction: IDBTransaction) => new Promise<void>((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onabort = () => reject(transaction.error);
});

/** Une base de l’ancienne version, ou undefined : la chercher ne la crée pas. */
export function openFormerDatabase(name: string) {
  return new Promise<IDBDatabase | undefined>(resolve => {
    const request = indexedDB.open(name);
    request.onupgradeneeded = () => request.transaction!.abort();
    request.onerror = event => { event.preventDefault(); resolve(undefined); };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

/**
 * Les lignes d’une ancienne base passent dans la nouvelle, telles quelles : leur texte reste scellé, et se relit parce que le mot scellé avec lui
 * n’a pas changé (`sealedName`). Une ligne ne s’efface qu’une fois l’autre enregistrée. Une page à la fois : sans ce verrou, une seconde
 * remettrait un brouillon que la première vient d’envoyer. La base vide reste, car un ancien onglet peut encore y écrire.
 */
async function carry(from: string, target: IDBDatabase, storeName: string, put: (store: IDBObjectStore, row: any) => void, free: (row: any, move: () => Promise<void>) => Promise<void>) {
  await navigator.locks.request(`canevif-former:${from}`, async () => {
    const source = await openFormerDatabase(from);
    if (!source) return;
    try {
      const reading = source.transaction(storeName).objectStore(storeName);
      const [keys, rows] = await Promise.all([reading.getAllKeys(), reading.getAll()].map(request => new Promise<any[]>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      })));
      // Dans l’ordre : un brouillon se renvoie après ceux qui le précèdent.
      for (const [index, row] of rows.entries()) await free(row, async () => {
        const writing = target.transaction(storeName, 'readwrite', { durability: 'strict' });
        put(writing.objectStore(storeName), row);
        await finished(writing);
        const erasing = source.transaction(storeName, 'readwrite', { durability: 'strict' });
        erasing.objectStore(storeName).delete(keys[index]);
        await finished(erasing);
      });
    } finally { source.close(); }
  });
}

const always = (_row: unknown, move: () => Promise<void>) => move();
/** Une base illisible ou un navigateur sans verrou n’empêche pas d’ouvrir la nouvelle : la prochaine page réessaie. */
const quietly = (work: Promise<void>) => work.catch(() => {});

export const carryFormerDrafts = (target: IDBDatabase) => quietly(carry(formerStorage.drafts, target, 'operations', (store, { sequence: _, ...row }) => {
  const draft = { ...row, scope: row.scope.replace(formerStorage.draftScope, '\u0000canevif-') };
  const known = store.index('draft').getKey([draft.userId, draft.boardId, draft.scope, draft.id]);
  known.onsuccess = () => { if (known.result === undefined) store.add(draft); };
}, always));

export const carryFormerTableViews = (target: IDBDatabase) => quietly(carry(formerStorage.tableViews, target, 'views', (store, row) => { store.put(row); }, always));

/** Une saisie qu’un ancien onglet encore ouvert est en train d’écrire lui reste : il tient son verrou, qu’une page rechargée rend en se fermant. */
export function carryFormerTyping(target: IDBDatabase) {
  const signal = AbortSignal.timeout(1500);
  return quietly(carry(formerStorage.typing, target, 'texts', (store, row) => { store.put(row); },
    (row, move) => navigator.locks.request(`${formerStorage.typing}:${row.id}`, { signal }, move)
      .catch(error => { if (!signal.aborted) throw error; })));
}
