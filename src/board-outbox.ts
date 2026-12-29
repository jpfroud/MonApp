import { carryFormerDrafts } from './former-database.ts';
import { atomicLifecycleOperations, operationInput } from '../server/validation.mjs';
import type { BoardOperation } from './model';
import type { ProtectedBoardLocalDataKey } from './board-local-data-key';
import { t } from './i18n/text.ts';

export interface DraftEntry {
  id: string;
  atomic: boolean;
  operations: BoardOperation[];
  requiresRowFormulas?: boolean;
  requiresRowRelations?: boolean;
  /** Écrit pendant une manche privée : la marque survit à un rechargement, sinon le texte se montrerait après elle. */
  privateRound?: boolean;
  /** Manches sans auteurs déjà connues de la page qui a écrit : s’il en est passé une depuis, ce texte revient à son auteur. */
  rounds?: number;
  /** Groupement : chaque écriture porte le groupe qu’elle remplace. Une page plus ancienne l’ignore et renvoie un lot ordinaire. */
  grouping?: true;
  /** Pour chaque écriture : révision vue, empreinte de ce qu’elle remplace, écritures précédentes sur le même objet. Une page plus ancienne l’ignore. */
  seen?: (readonly [id: string, revision: number, was: string | null, after: readonly string[] | null])[];
}

interface DraftRecord {
  userId: string;
  boardId: string;
  scope: string;
  id: string;
  iv: Uint8Array<ArrayBuffer>;
  ciphertext: ArrayBuffer;
  quarantined?: boolean;
  /** Page qui a écrit ce brouillon (tab-drafts.ts). */
  tab?: string;
}

interface StoredDraft extends DraftRecord {
  sequence: number;
}

const personalVersions = [1, 2, 4, 6] as const;
const ssoVersions = [3, 5, 7] as const;
type PersonalVersion = typeof personalVersions[number];
type SsoVersion = typeof ssoVersions[number];
type CipherVersion = PersonalVersion | SsoVersion;
const cipherVersions = [...personalVersions, ...ssoVersions];

const databaseName = 'canevif-drafts';
const storeName = 'operations';
const keys = new Map<string, Promise<CryptoKey>>();
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let openingDatabase: Promise<IDBDatabase> | undefined;

function openDatabase() {
  openingDatabase ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(storeName, { keyPath: 'sequence', autoIncrement: true });
      store.createIndex('board', ['userId', 'boardId', 'scope']);
      store.createIndex('draft', ['userId', 'boardId', 'scope', 'id'], { unique: true });
    };
    request.onerror = () => reject(request.error ?? new Error(t('Stockage local indisponible.')));
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => { database.close(); openingDatabase = undefined; };
      void carryFormerDrafts(database).then(() => resolve(database));
    };
  }).catch(error => { openingDatabase = undefined; throw error; });
  return openingDatabase;
}

// Older readers query the lanes they support. Every lane shares the IndexedDB sequence.
function personalScope(scope: string, version: PersonalVersion) {
  if (version === 1) return scope;
  if (version === 2) return `\u0000canevif-table-fields:${scope}`;
  return version === 4 ? `\u0000canevif-table-formulas:${scope}` : `\u0000canevif-table-relations:${scope}`;
}

function ssoPrefix(version: SsoVersion) {
  if (version === 3) return '\u0000canevif-sso:';
  return version === 5 ? '\u0000canevif-sso-formulas:' : '\u0000canevif-sso-relations:';
}

function isSsoVersion(version: CipherVersion): version is SsoVersion {
  return version === 3 || version === 5 || version === 7;
}

export function usesRowFormula(operation: BoardOperation) {
  return operation.kind === 'update' && (operation.patch.tableFields?.some(field => field.formula)
    || operation.expectedTableFields?.fields?.some(field => field.formula)) === true;
}

export function usesRowRelations(operation: BoardOperation) {
  return operation.kind === 'update' && (Object.hasOwn(operation.patch, 'tableRowLayout') || !!operation.expectedTableFields?.rowLayout);
}

function boardKey(userId: string, boardId: string, scope: string) {
  return IDBKeyRange.only([userId, boardId, scope]);
}

function write(database: IDBDatabase, run: (store: IDBObjectStore) => void, access?: ProtectedBoardLocalDataKey) {
  access?.assertCurrent();
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite', { durability: 'strict' });
    const abort = () => { try { transaction.abort(); } catch {} };
    const cleanup = () => access?.signal.removeEventListener('abort', abort);
    access?.signal.addEventListener('abort', abort, { once: true });
    transaction.oncomplete = () => { cleanup(); resolve(); };
    transaction.onabort = () => { cleanup(); reject(access?.signal.reason ?? transaction.error ?? new Error(t('Écriture locale interrompue.'))); };
    try { run(transaction.objectStore(storeName)); }
    catch (error) { cleanup(); abort(); reject(error); }
  });
}

async function loadKey(userId: string) {
  const response = await fetch('/api/auth/draft-key', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(t('Clé de récupération indisponible.'));
  const result: { userId?: unknown; key?: unknown } = await response.json();
  if (result.userId !== userId || typeof result.key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(result.key)) {
    throw new Error(t('Clé de récupération invalide.'));
  }
  const bytes = Uint8Array.from(atob(`${result.key.replaceAll('-', '+').replaceAll('_', '/')}=`), character => character.charCodeAt(0));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

function draftKey(userId: string) {
  const existing = keys.get(userId);
  if (existing) return existing;
  const loading = loadKey(userId).catch(error => {
    if (keys.get(userId) === loading) keys.delete(userId);
    throw error;
  });
  keys.set(userId, loading);
  return loading;
}

export { draftKey as localBoardDataKey };

export function forgetDraftKey(userId: string) {
  keys.delete(userId);
}

function sameStoredDraft(record: StoredDraft, current: StoredDraft | undefined) {
  return current && current.scope === record.scope && current.id === record.id
    && current.quarantined === record.quarantined && current.iv.length === record.iv.length
    && current.iv.every((byte, index) => byte === record.iv[index]);
}

const isSeen = (value: unknown): value is NonNullable<DraftEntry['seen']>[number] => Array.isArray(value) && typeof value[0] === 'string' && Number.isSafeInteger(value[1]) && value[1] >= 0
  && (value[2] === null || typeof value[2] === 'string') && (value[3] === null || Array.isArray(value[3]) && value[3].length > 0 && value[3].length <= 20 && value[3].every(id => typeof id === 'string'));

/** Groupes remplacés, dans l’ordre des écritures : rangés à part, pour que les écritures restent lisibles par une page plus ancienne. */
const replacedGroups = (operations: BoardOperation[]) => operations.map(operation => operation.kind === 'update' ? operation.expectedGroupId ?? null : null);
export const withoutReplacedGroup = (operation: BoardOperation): BoardOperation => {
  if (operation.kind !== 'update') return operation;
  const { expectedGroupId, ...rest } = operation;
  return rest;
};

function decodeEntry(raw: string, id: string): DraftEntry {
  const value: { atomic?: unknown; operations?: unknown; privateRound?: unknown; rounds?: unknown; seen?: unknown; groups?: unknown } = JSON.parse(raw);
  const mark = { ...(value?.privateRound === true && { privateRound: true }), ...(Number.isSafeInteger(value?.rounds) && { rounds: value.rounds as number }), ...(Array.isArray(value?.seen) && { seen: value.seen.filter(isSeen) }) };
  if (typeof value?.atomic !== 'boolean' || !Array.isArray(value.operations) || !value.operations.length || value.operations.length > 200) {
    throw new Error(t('Brouillon local invalide.'));
  }
  const first = value.operations[0] as { kind?: unknown } | null | undefined;
  if (value.atomic && (first?.kind === 'create' || first?.kind === 'delete')) {
    return { id, atomic: true, operations: atomicLifecycleOperations(value.operations, first.kind), ...mark };
  }
  // La validation commune ignore cette annonce : sans elle, un brouillon rouvert écraserait les réglages de tableau changés depuis par quelqu’un.
  const operations = value.operations.map((sent: BoardOperation) => {
    const operation = operationInput(sent), mark = sent.kind === 'update' ? sent.expectedTableExtras : undefined;
    return operation.kind === 'update' && operation.patch.points && typeof mark === 'string' && mark.length < 40 ? { ...operation, expectedTableExtras: mark } : operation;
  });
  if (new Set(operations.map(operation => operation.id)).size !== operations.length ||
    (value.atomic ? operations.some(operation => operation.kind !== 'update') : operations.length !== 1 || operations[0].id !== id)) {
    throw new Error(t('Opérations locales invalides.'));
  }
  const { groups } = value;
  if (value.atomic && Array.isArray(groups) && groups.length === operations.length && groups.every(group => group === null || typeof group === 'string')) {
    return { id, atomic: true, grouping: true, operations: operations.map((operation, index) => ({ ...operation, expectedGroupId: groups[index] })), ...mark };
  }
  return { id, atomic: value.atomic, operations, ...mark };
}

async function deleteDrafts(ranges: readonly IDBKeyRange[]) {
  await write(await openDatabase(), store => {
    const board = store.index('board');
    for (const range of ranges) {
      const request = board.openKeyCursor(range);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        store.delete(cursor.primaryKey);
        cursor.continue();
      };
    }
  });
}

/** Départ volontaire : plus aucun brouillon de ce compte pour ce tableau, quelle que soit sa portée. Un tableau de clés vient après tout texte. */
export function forgetBoardDrafts(userId: string, boardId: string) {
  return deleteDrafts([IDBKeyRange.bound([userId, boardId], [userId, boardId, []])]);
}

export async function clearBoardDrafts(userId: string, boardId: string, scope: string) {
  // On a confirmed scope revocation, every matching ciphertext can be deleted without opening its key.
  const ranges = personalVersions.map(version => boardKey(userId, boardId, personalScope(scope, version)));
  for (const version of ssoVersions) {
    const prefix = ssoPrefix(version) + JSON.stringify([scope]).slice(0, -1) + ',';
    ranges.push(IDBKeyRange.bound([userId, boardId, prefix], [userId, boardId, prefix + '\uffff']));
  }
  await deleteDrafts(ranges);
}

/** Écrite sous un droit d’écriture que cette personne n’a plus : la portée d’un brouillon change à chaque retrait. */
function strandedVersion(record: StoredDraft, currentScope: string | null): { version: CipherVersion; scope: string } | undefined {
  const sso = ssoVersions.find(version => record.scope.startsWith(ssoPrefix(version)));
  let version: CipherVersion = sso ?? 1;
  let scope = record.scope;
  if (sso) {
    const [former]: unknown[] = JSON.parse(record.scope.slice(ssoPrefix(sso).length));
    if (typeof former !== 'string') throw new Error(t('Portée locale invalide.'));
    scope = former;
  } else for (const candidate of personalVersions.slice(1)) {
    const prefix = personalScope('', candidate);
    if (record.scope.startsWith(prefix)) [version, scope] = [candidate, record.scope.slice(prefix.length)];
  }
  return scope === currentScope ? undefined : { version, scope };
}

/**
 * Brouillons que plus aucun droit ne peut envoyer : page fermée hors ligne, puis droit d’écriture retiré avant la réouverture. Ils ne se
 * renvoient jamais, ils se rendent à leur auteur. Un brouillon protégé par l’organisation perd sa clé avec le droit : il se compte seulement.
 */
export async function readStrandedDrafts(userId: string, boardId: string, currentScope: string | null, known: (id: string) => boolean) {
  const database = await openDatabase();
  const records = await new Promise<StoredDraft[]>((resolve, reject) => {
    const request = database.transaction(storeName, 'readonly').objectStore(storeName).index('board')
      .getAll(IDBKeyRange.bound([userId, boardId], [userId, boardId, []]));
    request.onsuccess = () => resolve(request.result as StoredDraft[]);
    request.onerror = () => reject(request.error ?? new Error(t('Lecture locale interrompue.')));
  });
  const stranded = records.sort((left, right) => left.sequence - right.sequence).flatMap(record => {
    if (known(record.id)) return [];
    try {
      const origin = strandedVersion(record, currentScope);
      return origin ? [{ record, ...origin }] : [];
    } catch { return []; }
  });
  const entries: DraftEntry[] = [];
  let unreadable = 0;
  if (stranded.length) {
    // Sans la clé, rien ne s’efface : la prochaine ouverture essaiera de nouveau.
    const key = stranded.some(({ version }) => !isSsoVersion(version)) ? await draftKey(userId) : undefined;
    for (const { record, version, scope } of stranded) {
      if (!key || isSsoVersion(version)) { unreadable++; continue; }
      try {
        const additionalData = encoder.encode(JSON.stringify([version, userId, boardId, scope, record.id]));
        entries.push(decodeEntry(decoder.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv, additionalData }, key, record.ciphertext)), record.id));
      } catch { unreadable++; }
    }
  }
  return { entries, unreadable, forget: () => write(database, store => { for (const { record } of stranded) store.delete(record.sequence); }) };
}

export class BoardOutbox {
  private tail = Promise.resolve();

  private constructor(private userId: string, private boardId: string, private scope: string, private database: IDBDatabase,
    private key: CryptoKey, private access?: ProtectedBoardLocalDataKey, private tab?: string) {}

  static async open(userId: string, boardId: string, scope: string, access?: ProtectedBoardLocalDataKey, tab?: string) {
    access?.assertCurrent();
    const [database, key] = await Promise.all([openDatabase(), access?.key ?? draftKey(userId)]);
    access?.assertCurrent();
    return new BoardOutbox(userId, boardId, scope, database, key, access, tab);
  }

  private scopeFor(version: CipherVersion) {
    if (!isSsoVersion(version)) return personalScope(this.scope, version);
    if (!this.access) throw new Error(t('La clé du tableau protégé est indisponible.'));
    return ssoPrefix(version) + JSON.stringify([this.scope, this.access.keyId]);
  }

  private lanes() {
    return this.versions().map(version => this.scopeFor(version));
  }

  private versions(): readonly CipherVersion[] {
    return this.access ? ssoVersions : personalVersions;
  }

  private versionFor(record: DraftRecord): CipherVersion {
    const version = cipherVersions.find(version => (!isSsoVersion(version) || this.access) && record.scope === this.scopeFor(version));
    if (version === undefined) throw new Error(t('Portée locale invalide.'));
    return version;
  }

  private queue(task: () => Promise<void>) {
    const operation = this.tail.then(task);
    this.tail = operation.catch(() => {});
    return operation;
  }

  private params(version: CipherVersion, id: string, iv: Uint8Array<ArrayBuffer>) {
    const data = isSsoVersion(version) ? [version, 'board-outbox', this.userId, this.boardId, this.scope, this.access!.keyId, id]
      : [version, this.userId, this.boardId, this.scope, id];
    return { name: 'AES-GCM', iv, additionalData: encoder.encode(JSON.stringify(data)) };
  }

  private seal(entries: DraftEntry[], version: CipherVersion): Promise<DraftRecord[]> {
    this.access?.assertCurrent();
    const scope = this.scopeFor(version);
    return Promise.all(entries.map(async ({ id, atomic, operations, privateRound, rounds, grouping, seen }) => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const clear = encoder.encode(JSON.stringify({ atomic, operations: grouping ? operations.map(withoutReplacedGroup) : operations,
        ...(grouping && { groups: replacedGroups(operations) }), ...(privateRound && { privateRound }), ...(rounds !== undefined && { rounds }), ...(seen && { seen }) }));
      const ciphertext = await crypto.subtle.encrypt(this.params(version, id, iv), this.key, clear);
      this.access?.assertCurrent();
      return { userId: this.userId, boardId: this.boardId, scope, id, iv, ciphertext, ...(this.tab && { tab: this.tab }) };
    }));
  }

  private records(lanes: string[]) {
    this.access?.assertCurrent();
    return new Promise<StoredDraft[]>((resolve, reject) => {
      const transaction = this.database.transaction(storeName, 'readonly');
      const board = transaction.objectStore(storeName).index('board');
      const requests = lanes.map(scope => board.getAll(boardKey(this.userId, this.boardId, scope)));
      transaction.onabort = () => reject(transaction.error ?? new Error(t('Lecture locale interrompue.')));
      transaction.oncomplete = () => resolve(requests.flatMap(request => request.result as StoredDraft[]));
    });
  }

  private async openRecord(record: DraftRecord, key: CryptoKey) {
    this.access?.assertCurrent();
    const version = this.versionFor(record);
    const clear = await crypto.subtle.decrypt(this.params(version, record.id, record.iv), key, record.ciphertext);
    this.access?.assertCurrent();
    const entry = decodeEntry(decoder.decode(clear), record.id);
    return { ...entry, ...(version >= 4 && { requiresRowFormulas: true }), ...(version >= 6 && { requiresRowRelations: true }) };
  }

  private async migrateLegacy() {
    const records = await this.records(cipherVersions.map(version => this.scopeFor(version)));
    this.access?.assertCurrent();
    const pending = records.filter(record => !record.quarantined)
      .sort((left, right) => left.sequence - right.sequence)
      .map(record => ({ record, version: this.versionFor(record) }));
    const firstFormula = pending.find(({ version }) => version === 4 || version === 5)?.record.sequence ?? Infinity;
    const firstRelation = pending.find(({ version }) => version === 6 || version === 7)?.record.sequence ?? Infinity;
    const targetVersion = (sequence: number) => sequence >= firstRelation ? 7 : sequence >= firstFormula ? 5 : 3;
    const migration = pending.filter(({ record, version }) => !isSsoVersion(version) || version < targetVersion(record.sequence));
    if (!migration.length) return 0;
    const legacyKey = migration.some(({ version }) => !isSsoVersion(version)) ? await draftKey(this.userId) : this.key;
    const replacements: { old: StoredDraft; next?: DraftRecord }[] = [];
    let unreadable = 0;
    for (const { record: old, version } of migration) {
      let entry: DraftEntry;
      try { entry = await this.openRecord(old, isSsoVersion(version) ? this.key : legacyKey); }
      catch {
        this.access?.assertCurrent();
        replacements.push({ old });
        unreadable++;
        continue;
      }
      // Keep later edits in the lane of the earliest operation the previous release cannot replay.
      const [next] = await this.seal([entry], targetVersion(old.sequence));
      replacements.push({ old, next });
    }
    await write(this.database, store => {
      const drafts = store.index('draft');
      for (const { old, next } of replacements) {
        const request = store.openCursor(old.sequence);
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor || !sameStoredDraft(old, cursor.value as StoredDraft)) return;
          if (!next) {
            cursor.update({ ...old, quarantined: true });
            return;
          }
          const existing = drafts.getKey([this.userId, this.boardId, next.scope, next.id]);
          existing.onsuccess = () => {
            try { this.access?.assertCurrent(); } catch { return; }
            if (existing.result === undefined) cursor.update({ ...next, sequence: old.sequence, ...(old.tab && { tab: old.tab }) });
            else cursor.delete();
          };
        };
      }
    }, this.access);
    return unreadable;
  }

  /** File d’une page disparue : elle passe à celle-ci, qui la rend à relire. */
  async take(tab: string) {
    const taken = (await this.records(this.lanes())).filter(record => record.tab === tab && !record.quarantined);
    if (!taken.length) return [];
    await write(this.database, store => {
      for (const record of taken) {
        const request = store.openCursor(record.sequence);
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor && sameStoredDraft(record, cursor.value as StoredDraft)) cursor.update({ ...record, tab: this.tab });
        };
      }
    }, this.access);
    const ids = new Set(taken.map(({ id }) => id));
    return (await this.read()).entries.filter(({ id }) => ids.has(id));
  }

  async read() {
    await this.tail;
    const legacyUnreadable = this.access ? await this.migrateLegacy() : 0;
    const records = await this.records(this.lanes());
    const entries: DraftEntry[] = [];
    const unreadable: StoredDraft[] = [];
    for (const record of records.sort((first, second) => first.sequence - second.sequence)) {
      if (record.quarantined) continue;
      try { entries.push(await this.openRecord(record, this.key)); }
      catch { this.access?.assertCurrent(); unreadable.push(record); }
    }
    this.access?.assertCurrent();
    if (unreadable.length) {
      await write(this.database, store => {
        for (const record of unreadable) {
          const request = store.openCursor(record.sequence);
          request.onsuccess = () => {
            const cursor = request.result;
            if (cursor && sameStoredDraft(record, cursor.value as StoredDraft)) cursor.update({ ...record, quarantined: true });
          };
        }
      }, this.access);
    }
    this.access?.assertCurrent();
    return { entries, unreadable: legacyUnreadable + unreadable.length };
  }

  append(entries: DraftEntry[]) {
    return this.queue(async () => {
      const operations = entries.flatMap(entry => entry.operations);
      const formula = operations.some(usesRowFormula);
      const relations = operations.some(usesRowRelations);
      let version: CipherVersion = this.access ? (relations ? 7 : formula ? 5 : 3) : (relations ? 6 : formula ? 4 : 1);
      if (version === 1 && operations.some(operation => operation.kind === 'update' && operation.expectedTableFields !== undefined)) version = 2;
      for (;;) {
        const records = await this.seal(entries, version);
        const higher = this.versions().filter(candidate => candidate > version).reverse();
        let pending: CipherVersion | undefined;
        await write(this.database, store => {
          const board = store.index('board');
          const findPending = (index: number) => {
            const candidate = higher[index];
            if (candidate === undefined) {
              for (const record of records) store.add(record);
              return;
            }
            const request = board.openCursor(boardKey(this.userId, this.boardId, this.scopeFor(candidate)));
            request.onsuccess = () => {
              const cursor = request.result;
              if (!cursor) findPending(index + 1);
              else if ((cursor.value as StoredDraft).quarantined) cursor.continue();
              else pending = candidate;
            };
          };
          findPending(0);
        }, this.access);
        // Keep the entire suffix in the first lane an older release cannot read.
        if (pending === undefined) return;
        version = pending;
      }
    });
  }

  remove(id: string) {
    return this.queue(() => write(this.database, store => {
      const drafts = store.index('draft');
      for (const scope of this.lanes()) {
        const request = drafts.getKey([this.userId, this.boardId, scope, id]);
        request.onsuccess = () => { if (request.result !== undefined) store.delete(request.result); };
      }
    }, this.access));
  }

  clear() {
    return this.queue(() => clearBoardDrafts(this.userId, this.boardId, this.scope));
  }
}
