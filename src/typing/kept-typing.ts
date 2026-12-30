import { formerStorage, sealedName } from '../../server/former-name.mjs';
import { carryFormerTyping, openFormerDatabase } from '../former-database.ts';
import { localBoardDataKey } from '../board-outbox';
import type { TableCell } from '../table-style';
import type { TypingPlace } from './typing-previews';

/** Une saisie que la page précédente n’a pas pu finir. `base` : le texte de l’objet quand elle a commencé, inconnu pour une cellule. */
export type KeptText = { objectId: string; text: string; base?: string; cell?: TableCell;
  /** Fini sans liaison : il attend de partir, son champ ne se rouvre pas. */
  held?: true;
  /** Manches anonymes déjà passées sur ce tableau quand il a été écrit. Une page 1.0.7 ne le dit pas : comme si aucune ne l’était. */
  rounds?: number } & Pick<TypingPlace, 'format' | 'savedFormat'>;
type KeptRecord = { id: string; userId: string; boardId: string; savedAt: number; iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer };

/** Assez pour rouvrir un onglet fermé par erreur ; au-delà, la saisie s’efface à la prochaine ouverture d’un tableau. */
export const keptTypingLifetime = 2 * 60 * 60 * 1000;
/** Un texte fini sans liaison n’est pas une saisie oubliée : il attend bien plus longtemps. */
const heldTextLifetime = 14 * 24 * 60 * 60 * 1000;
const heldPrefix = 'texte-';
const isHeld = (id: string) => id.startsWith(heldPrefix);
/** Une page 1.0.5 ouvre la même base et efface tout ce qui a plus de deux heures : un texte fini s’y date d’avance, pour durer ses quatorze jours. */
const ahead = (id: string) => isHeld(id) ? heldTextLifetime - keptTypingLifetime : 0;
const writtenAt = ({ id, savedAt }: Pick<KeptRecord, 'id' | 'savedAt'>) => savedAt - ahead(id);
const saveInterval = 250;
/** Au rechargement, l’ancienne page peut finir de se fermer après l’ouverture de la nouvelle. */
const departureDelay = 1500;
const storeName = 'texts';
/** Heure de la dernière déconnexion de chaque compte : une page ouverte avant elle n’écrit plus rien ici. */
const departuresName = 'departures';
const retryInterval = 1000;
const retryLimit = 10;
const lockName = (id: string) => `canevif-typing:${id}`;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let opening: Promise<IDBDatabase> | undefined;

const available = () => Boolean(globalThis.indexedDB && globalThis.crypto?.subtle && globalThis.navigator?.locks);

function openDatabase() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('canevif-typing', 1);
    request.onupgradeneeded = () => { 
      request.result.createObjectStore(storeName, { keyPath: 'id' });
      request.result.createObjectStore(departuresName);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => { database.close(); opening = undefined; };
      void carryFormerTyping(database).then(() => resolve(database));
    };
  }).catch(error => { opening = undefined; throw error; });
  return opening;
}

async function write(run: (texts: IDBObjectStore, departures: IDBObjectStore) => void, database?: IDBDatabase) {
  const transaction = (database ?? await openDatabase()).transaction([storeName, departuresName], 'readwrite');
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    run(transaction.objectStore(storeName), transaction.objectStore(departuresName));
  });
}
const erase = (id: string) => write(texts => { texts.delete(id); });

async function select<T>(run: (texts: IDBObjectStore) => IDBRequest<T>) {
  const request = run((await openDatabase()).transaction(storeName).objectStore(storeName));
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Ce qui identifie la saisie est scellé avec elle : une ligne déplacée vers un autre compte ou un autre tableau ne s’ouvre pas. */
const params = ({ id, userId, boardId, savedAt, iv }: Omit<KeptRecord, 'ciphertext'>) => ({ name: 'AES-GCM', iv,
  additionalData: encoder.encode(JSON.stringify([`${sealedName}-typing`, 1, id, userId, boardId, savedAt])) });

/** Gardiens de cette page. */
const keepers = new Set<{ stop: (account: unknown) => void }>();
const channelName = 'canevif-typing';
/** Prévient cette page qu’un compte vient de se déconnecter volontairement, ici ou dans un autre onglet. */
export function watchDepartures(left: (account: unknown) => void) {
  if (!globalThis.BroadcastChannel) return () => {};
  const channel = new BroadcastChannel(channelName);
  channel.onmessage = ({ data }) => left(data);
  return () => channel.close();
}
/** Déconnexion volontaire : plus aucune saisie de ce compte sur cet appareil, et ses autres onglets n’en gardent plus. Un texte fini qui attend la liaison reste,
 * comme le travail pas encore envoyé : la page l’a promis, et sa clé n’est rendue qu’à ce compte. */
export async function forgetKeptTyping(userId: string) {
  for (const keeper of keepers) keeper.stop(userId);
  if (globalThis.BroadcastChannel) {
    for (const name of [channelName, formerStorage.typing]) {
      const channel = new BroadcastChannel(name);
      channel.postMessage(userId);
      channel.close();
    }
  }
  if (!available()) return;
  const forget = (texts: IDBObjectStore, departures: IDBObjectStore) => {
    departures.put(Date.now(), userId);
    const request = texts.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if ((cursor.value as KeptRecord).userId === userId && !isHeld((cursor.value as KeptRecord).id)) cursor.delete();
      cursor.continue();
    };
  };
  await write(forget);
  // Un ancien onglet encore ouvert garde sa saisie dans l’ancienne base.
  const former = await openFormerDatabase(formerStorage.typing);
  if (former) try { await write(forget, former); } finally { former.close(); }
}

/** Prend un verrou que la page garde jusqu’à sa fermeture, ou rend avec la fonction reçue. Rien si une autre page ouverte tient cette saisie. */
function hold(id: string, wait: number) {
  return new Promise<(() => void) | undefined>(resolve => {
    navigator.locks.request(lockName(id), { signal: AbortSignal.timeout(wait) }, () => new Promise<void>(release => resolve(release)))
      .catch(() => resolve(undefined));
  });
}

/** Efface une saisie trop ancienne, sauf si la page qui l’écrit est encore ouverte. */
const expire = (id: string) => navigator.locks.request(lockName(id), { ifAvailable: true }, lock => lock ? erase(id) : undefined);

const keyOf = ({ objectId, cell }: TypingPlace | KeptText) => `${objectId}/${cell?.row ?? ''}/${cell?.column ?? ''}`;

/**
 * Le texte du champ ouvert, chiffré sur l’appareil avec la clé que le serveur ne rend qu’à ce compte. Une page n’en garde qu’un, celui
 * où l’on écrit. Rien pendant une manche privée ; fermer le champ l’efface, quelle qu’en soit l’issue. `allowed` refuse aussi les objets
 * que la frappe en direct tait depuis une manche.
 */
export function createTypingKeeper(userId: string, boardId: string, allowed: (objectId: string) => boolean, finished = false) {
  const unique = globalThis.crypto?.randomUUID?.() ?? '';
  const id = unique && finished ? heldPrefix + unique : unique;
  const since = Date.now();
  let held: Promise<(() => void) | undefined> | undefined;
  let place: KeptText | undefined;
  /** Saisie d’une page fermée, rouverte dans le champ : elle s’efface quand la nouvelle est gardée à sa place. */
  let replaced: (() => Promise<void>) | undefined;
  let privateRound = false;
  let stopped = !available() || !id;
  /** Change à chaque effacement : un chiffrement déjà lancé ne remet pas ce qui vient de partir. */
  let era = 0;
  let stored = false;
  let erasing = false;
  let failures = 0;
  let failed = false;
  let written: KeptText | undefined;
  let closed = false;
  /** Verrous des saisies lues ici : les rendre permet de les relire à la prochaine ouverture du tableau. */
  const borrowed = new Set<() => void>();
  let due = false;
  let running = false;
  let timer = 0;

  async function settle() {
    const forgetReplaced = replaced;
    await forgetReplaced?.();
    if (replaced === forgetReplaced) replaced = undefined;
  }
  async function flush() {
    if (running) return;
    running = true;
    try {
      while (due) {
        due = false;
        // Ce qui est fini s’efface d’abord : que la suite puisse se garder ou non n’y change rien.
        if (erasing) {
          erasing = false;
          try {
            if (stored) await erase(id);
            stored = false;
            await settle();
            failures = 0;
          } catch {
            erasing = true;
            if (!closed && ++failures <= retryLimit) timer ||= window.setTimeout(save, retryInterval);
            return;
          }
        }
        const kept = place;
        const started = era;
        if (!kept || !await (held ??= hold(id, departureDelay))) continue;
        const key = await localBoardDataKey(userId);
        const head = { id, userId, boardId, savedAt: Date.now() + ahead(id), iv: crypto.getRandomValues(new Uint8Array(12)) };
        const ciphertext = await crypto.subtle.encrypt(params(head), key, encoder.encode(JSON.stringify(kept)));
        if (started !== era) continue;
        stored = true;
        await write((texts, departures) => {
          const departure = departures.get(userId);
          departure.onsuccess = () => { if (started === era && !(departure.result >= since)) texts.put({ ...head, ciphertext }); };
        });
        failed = false;
        written = kept;
        if (started === era) await settle();
      }
    } catch { failed = true; /* Sans clé ou sans stockage, la page demande toujours avant de se fermer. */ } finally { running = false; }
    // Un effacement demandé pendant une écriture qui a échoué ne se perd pas.
    if (due && erasing && !timer) void flush();
  }
  function save() {
    window.clearTimeout(timer);
    timer = 0;
    due = true;
    void flush();
  }
  function forget() {
    era++;
    place = undefined;
    if (!stored && !running && !timer && !replaced) return;
    erasing = true;
    save();
  }
  const samePlace = (known: KeptText | undefined, next: TypingPlace) => known !== undefined && keyOf(known) === keyOf(next);

  const keeper = {
    write(next: TypingPlace & Pick<KeptText, 'rounds'>) {
      const { objectId, text, base, cell, format, savedFormat, rounds } = next;
      const { changed } = next;
      if (stopped || privateRound || !changed || !allowed(objectId)) {
        if (place) forget();
        return;
      }
      if (samePlace(place, next)) {
        if (place?.text === text && JSON.stringify(place.format) === JSON.stringify(format)) return;
      } else if (place) forget();
      place = { objectId, text, ...(finished && { held: true as const }), ...(base !== undefined && { base }), ...(cell && { cell }), ...(rounds !== undefined && { rounds }),
        ...(format !== undefined && { format, savedFormat }) };
      if (!timer) timer = window.setTimeout(save, saveInterval);
    },
    finish() {
      forget();
    },
    setPrivate(active: boolean) {
      privateRound = active;
      if (active) forget();
    },
    /** L’appareil a cette saisie, jusqu’au dernier mot. Faux : la page est seule à la tenir. */
    keeps: () => !stopped && place !== undefined && written === place,
    /** L’appareil la garde, ou va le faire. */
    willKeep: () => !stopped && !failed && place !== undefined,
    /** Cette saisie vient d’être rouverte dans son champ. */
    replaces(forgetOld: (() => Promise<void>) | undefined) { replaced = forgetOld; },
    /** Le tableau se ferme avec un champ ouvert, session expirée par exemple : la saisie reste, et la prochaine ouverture peut la reprendre. */
    async close() {
      closed = true;
      for (const release of borrowed) release();
      borrowed.clear();
      if (timer) save();
      while (running) await new Promise(resolve => { window.setTimeout(resolve, 20); });
      const release = await held;
      held = undefined;
      release?.();
      keepers.delete(keeper);
    },
    /** La page s’en va peut-être : ce qui attendait part tout de suite. */
    flush() { if (timer) save(); },
    stop(account: unknown) {
      if (account !== userId) return;
      stopped = true;
      // Déjà sur l’appareil, un texte fini y attend le retour de son auteur.
      if (!finished || written !== place) forget();
    },
    /** Saisies des pages fermées de ce compte sur ce tableau, la plus récente en dernier. Chacune s’efface avec son `forget`. */
    async read() {
      if (stopped) return [];
      closed = false;
      const expired = ({ savedAt }: KeptRecord) => savedAt < Date.now() - keptTypingLifetime;
      const records = (await select(texts => texts.getAll()) as KeptRecord[]).sort((a, b) => writtenAt(a) - writtenAt(b));
      await Promise.all(records.filter(expired).map(record => expire(record.id)));
      const mine = records.filter(item => !expired(item) && item.userId === userId && item.boardId === boardId && item.id !== id);
      const found: { kept: KeptText; forget: () => Promise<void> }[] = [];
      if (!mine.length) return found;
      // La clé d’abord : sans elle, aucune saisie n’est prise, et la prochaine ouverture du tableau les retrouve.
      const key = await localBoardDataKey(userId);
      for (const record of mine) {
        const release = await hold(record.id, departureDelay);
        if (!release) continue;
        const giveUp = () => { borrowed.delete(release); release(); };
        borrowed.add(release);
        if (closed || stopped) { giveUp(); return []; }
        const drop = async () => { await erase(record.id); giveUp(); };
        try {
          // Une autre page a pu la rendre ou la finir pendant l’attente du verrou.
          const latest = await select(texts => texts.get(record.id)) as KeptRecord | undefined;
          if (!latest) { giveUp(); continue; }
          const plain = await crypto.subtle.decrypt(params(latest), key, latest.ciphertext).catch(() => undefined);
          if (plain) found.push({ kept: JSON.parse(decoder.decode(plain)), forget: drop });
          else await drop();
        } catch { giveUp(); }
      }
      return closed || stopped ? [] : found;
    },
  };
  keepers.add(keeper);
  return keeper;
}

export type TypingKeeper = ReturnType<typeof createTypingKeeper>;

/** Efface la saisie quand un autre onglet déconnecte ce compte, et l’enregistre avant que la page s’en aille. */
export function watchKeeper(keeper: TypingKeeper) {
  const channel = globalThis.BroadcastChannel && new BroadcastChannel(channelName);
  if (channel) channel.onmessage = ({ data }) => keeper.stop(data);
  const hidden = () => { if (document.visibilityState === 'hidden') keeper.flush(); };
  window.addEventListener('beforeunload', keeper.flush);
  window.addEventListener('pagehide', keeper.flush);
  document.addEventListener('visibilitychange', hidden);
  return () => {
    channel?.close();
    window.removeEventListener('beforeunload', keeper.flush);
    window.removeEventListener('pagehide', keeper.flush);
    document.removeEventListener('visibilitychange', hidden);
  };
}
