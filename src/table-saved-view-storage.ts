import { carryFormerTableViews } from './former-database.ts';
import { sealedName } from '../server/former-name.mjs';
import type { SharedTableViewAccess } from './TableSharedView';
import { requestBoardLocalDataKey } from './board-local-data-key';
import { localBoardDataKey } from './board-outbox';
import { tableViewLimit, validSavedTableView, type SavedTableView } from './table-saved-view';
import { locale, t } from './i18n/text.ts';

type LocalKeyMode = 'account' | 'board';
export type TableViewContext = {
  accountId: string;
  boardId: string;
  protectAccess: (signal: AbortSignal) => AbortSignal;
  localKeyMode?: LocalKeyMode;
  shared?: SharedTableViewAccess;
};
export type TableViewScope = Pick<TableViewContext, 'accountId' | 'boardId'> & { objectId: string; generation: number };
export type TableViewItem = (SavedTableView & { id: string; unreadable?: false }) | { id: string; name: string; unreadable: true };

type AccountScope = [string, string, string, number];
type RecordScope = AccountScope | [...AccountScope, 'sso', string];
type StoredView = { scope: RecordScope; id: string; iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer };
type Access = { signal: AbortSignal; assertCurrent: () => void };
type Guard = (operation: () => void) => void;

const storeName = 'views';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let opening: Promise<IDBDatabase> | undefined;

function openDatabase() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('canevif-table-views', 1);
    open.onupgradeneeded = () => open.result.createObjectStore(storeName, { keyPath: ['scope', 'id'] }).createIndex('table', 'scope');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      database.onversionchange = () => { database.close(); opening = undefined; };
      void carryFormerTableViews(database).then(() => resolve(database));
    };
  }).catch(error => { opening = undefined; throw error; });
  return opening;
}

function associatedData(scope: RecordScope, id: string) {
  return encoder.encode(JSON.stringify([`${sealedName}-table-view`, scope.length === 4 ? 1 : 2, scope, id]));
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function records(database: IDBDatabase, scope: RecordScope, access: Access) {
  access.assertCurrent();
  const index = database.transaction(storeName).objectStore(storeName).index('table');
  const found: StoredView[] = await result(index.getAll(scope, tableViewLimit));
  access.assertCurrent();
  return found;
}

function write(database: IDBDatabase, access: Access, apply: (store: IDBObjectStore, guarded: Guard) => void) {
  access.assertCurrent();
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite', { durability: 'strict' });
    let failure: unknown;
    const abort = () => { try { transaction.abort(); } catch {} };
    const cleanup = () => access.signal.removeEventListener('abort', abort);
    const guarded: Guard = run => {
      try { access.assertCurrent(); run(); }
      catch (error) { failure = error; abort(); }
    };
    access.signal.addEventListener('abort', abort, { once: true });
    transaction.oncomplete = () => { cleanup(); resolve(); };
    transaction.onabort = () => { cleanup(); reject(failure ?? access.signal.reason ?? transaction.error); };
    guarded(() => apply(transaction.objectStore(storeName), guarded));
  });
}

/** Départ d’un tableau : plus aucune vue personnelle de ses grilles. Un tableau de clés vient après tout texte. */
export async function forgetTableViews(accountId: string, boardId: string) {
  const index = (await openDatabase()).transaction(storeName, 'readwrite').objectStore(storeName).index('table');
  const request = index.openCursor(IDBKeyRange.bound([accountId, boardId], [accountId, boardId, []]));
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    cursor.delete();
    cursor.continue();
  };
}

async function decrypt(scope: RecordScope, row: StoredView, key: CryptoKey, access: Access): Promise<SavedTableView | null> {
  access.assertCurrent();
  let view: unknown;
  try {
    const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv, additionalData: associatedData(scope, row.id) },
      key, row.ciphertext);
    view = JSON.parse(decoder.decode(text));
  } catch {}
  access.assertCurrent();
  return validSavedTableView(view) ? view : null;
}

async function encrypt(scope: RecordScope, id: string, view: SavedTableView, key: CryptoKey, access: Access): Promise<StoredView> {
  access.assertCurrent();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: associatedData(scope, id) },
    key, encoder.encode(JSON.stringify(view)));
  access.assertCurrent();
  return { scope, id, iv, ciphertext };
}

function equalBytes(left: Uint8Array, right: Uint8Array) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameCiphertext(current: StoredView | undefined, prepared: StoredView) {
  return !!current && current.iv instanceof Uint8Array && current.ciphertext instanceof ArrayBuffer
    && equalBytes(current.iv, prepared.iv)
    && equalBytes(new Uint8Array(current.ciphertext), new Uint8Array(prepared.ciphertext));
}

async function migrateTableViews(database: IDBDatabase, legacy: AccountScope, target: RecordScope, key: CryptoKey, access: Access) {
  const sources = await records(database, legacy, access);
  if (!sources.length) return;
  // The account key is needed only for eligible pre-policy records, after obtaining the protected key.
  const legacyKey = await localBoardDataKey(legacy[0]).catch(() => undefined);
  access.assertCurrent();
  if (!legacyKey) return;
  const replacements = await Promise.all(sources.map(async source => {
    const view = await decrypt(legacy, source, legacyKey, access);
    return view ? { source, protectedRow: await encrypt(target, source.id, view, key, access) } : null;
  }));
  if (!replacements.some(Boolean)) return;

  // Encryption cannot run inside the transaction. Compare the old ciphertext before committing both writes.
  await write(database, access, (store, guarded) => {
    const index = store.index('table');
    const destination = index.getAll(target, tableViewLimit);
    const current = index.getAll(legacy, tableViewLimit);
    current.onsuccess = () => guarded(() => {
      const occupied = new Set((destination.result as StoredView[]).map(row => row.id));
      const remaining = new Map((current.result as StoredView[]).map(row => [row.id, row]));
      for (const replacement of replacements) {
        if (occupied.size >= tableViewLimit) break;
        if (!replacement) continue;
        const { source, protectedRow } = replacement;
        if (occupied.has(source.id) || !sameCiphertext(remaining.get(source.id), source)) continue;
        store.add(protectedRow);
        store.delete([legacy, source.id]);
        occupied.add(source.id);
      }
    });
  });
  access.assertCurrent();
}

export async function openTableViewStorage(scope: TableViewScope, mode: LocalKeyMode, signal: AbortSignal) {
  signal.throwIfAborted();
  const permission = mode === 'board' ? await requestBoardLocalDataKey({
    userId: scope.accountId, boardId: scope.boardId, purpose: 'table-views',
  }, signal) : { mode: 'account' as const };
  const protectedKey = permission.mode === 'sso' ? permission : undefined;
  const access: Access = protectedKey ?? { signal, assertCurrent: () => signal.throwIfAborted() };
  const accountScope: AccountScope = [scope.accountId, scope.boardId, scope.objectId, scope.generation];
  const lane: RecordScope = protectedKey ? [...accountScope, 'sso', protectedKey.keyId] : accountScope;
  access.assertCurrent();
  const database = await openDatabase();
  access.assertCurrent();
  const key = () => protectedKey?.key ?? localBoardDataKey(scope.accountId);

  return {
    mode: permission.mode, keyId: protectedKey?.keyId, signal: access.signal, assertCurrent: access.assertCurrent,
    async read(): Promise<TableViewItem[]> {
      if (protectedKey) await migrateTableViews(database, accountScope, lane, protectedKey.key, access);
      const stored = await records(database, lane, access);
      if (!stored.length) return [];
      const readKey = await key();
      const views = await Promise.all(stored.map(async (row, index): Promise<TableViewItem> => {
        const view = await decrypt(lane, row, readKey, access);
        return view ? { ...view, id: row.id } : { id: row.id, name: t('Vue illisible {number}', { number: index + 1 }), unreadable: true };
      }));
      access.assertCurrent();
      return views.sort((left, right) => left.name.localeCompare(right.name, locale));
    },
    async save(view: SavedTableView) {
      access.assertCurrent();
      const row = await encrypt(lane, crypto.randomUUID(), view, await key(), access);
      let added = false;
      await write(database, access, (store, guarded) => {
        const count = store.index('table').count(lane);
        count.onsuccess = () => guarded(() => {
          if (count.result >= tableViewLimit) return;
          store.add(row);
          added = true;
        });
      });
      access.assertCurrent();
      return added ? { ...view, id: row.id } : null;
    },
    async remove(id: string) {
      await write(database, access, store => { store.delete([lane, id]); });
      access.assertCurrent();
    },
  };
}

export type TableViewStorage = Awaited<ReturnType<typeof openTableViewStorage>>;
