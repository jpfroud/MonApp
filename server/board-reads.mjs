/**
 * Les lectures demandées par HTTP — tableau entier, versions, exports, recherche, accueil, journal — jouées par un poste (board-desks.mjs) :
 * une longue lecture n’endort plus le fil principal. Chacune lit la session, les droits et le contenu sur un même instantané, et rend sa
 * réponse déjà écrite. Avant de l’envoyer, le fil principal relit la session et l’accès : un droit retiré pendant la lecture la retient.
 * Sans poste, chacune se joue sur place, comme avant.
 */
import { readAt } from './asker.mjs';
import { resolveSyncedCellLink } from './board-synced-copies.mjs';
import { RequestError } from './validation.mjs';

const written = value => ({ body: Buffer.from(JSON.stringify(value)) });
const interrupted = () => Object.assign(new RequestError(503, 'read_interrupted', 'Les droits changent en ce moment. Réessayez dans un instant.'), { retryAfter: 1 });
/** Une copie liée montre d’autres tableaux que celui de la demande : eux aussi doivent rester lisibles à l’envoi. */
function confirmSources(store, { userId, principal }, { sources }) {
  if (sources.length && store.stillReadable(sources, userId, principal).size !== sources.length) throw interrupted();
}

function confirmVeil(store, { boardId, userId }, { veil }) { if (store.exportVeil(boardId, userId) !== veil) throw interrupted(); }
/** Le fichier de plusieurs tableaux, juste avant l’envoi : ni l’accès, ni ce que cette personne peut révéler, n’a changé pour aucun d’eux. */
export function confirmArchives(store, { boardIds, userId, principal, busy }, { veils }) {
  store.requireNativeArchiveBatch(boardIds, principal, busy);
  if (boardIds.some((id, index) => store.exportVeil(id, userId) !== veils[index])) throw interrupted();
}

/**
 * `long` : peut prendre une seconde, parfois selon la demande ; une partie des postes seulement s’en charge.
 * `right`, ou `right(demande)` : ce que la lecture exige de plus que l’accès, relu à l’envoi : `owner`, `edit`, `replicate` ou `open` (aucun mode privé). Une salle vit dans le fil principal : ce qu’elle dit arrive en argument.
 * `lists` : rend des tableaux que personne ne relit ensuite un à un ; un retrait pendant la lecture la fait refaire.
 */
export const reads = {
  board: { long: ({ metadataOnly }) => !metadataOnly, play(store, { boardId, userId, principal, metadataOnly, includeMembers, extra, grants, ai }) {
    const { boardNoteGrants, ...snapshot } = store.snapshot(boardId, userId, { metadataOnly, includeMembers, proof: true }, principal);
    return written({ ...snapshot, ...extra,
      ...(store.generalAccess.raises(boardId, userId, snapshot.board.role) && { generalAccessRaise: true }),
      // Dès la première image : sans cela, le contenu d’une étape masquée se verrait un instant à l’ouverture.
      ...(!metadataOnly && { outlineCovers: store.presentationOutline.covers(boardId) }),
      ...(grants && { boardNoteGrants }),
      ...(ai && store.boardAi.offered(boardId, userId, ai.where) && { ai: ai.offer }) });
  } },
  boards: { lists: true, play: (store, { userId, principal, extra }) => written({ boards: store.boards(userId, principal), ...extra }) },
  preview: { play(store, { boardId, userId, principal }) {
    let spent = 0;
    const body = store.boardPreview(boardId, userId, principal, time => { spent += time; });
    return { body, spent };
  } },
  versions: { right: 'owner', play: (store, { boardId, userId, principal }) => written({ versions: store.versions.list(boardId, userId, principal), manage: true }) },
  version: { long: true, right: 'owner', play: (store, { boardId, userId, versionId, principal, options }) => written(store.versions.preview(boardId, userId, versionId, principal, options)) },
  replay: { long: true, play: (store, { boardId, userId, replayId, principal }) => ({ body: store.versionReplays.read(boardId, userId, replayId, {}, principal) }),
    // Le partage du parcours a pu se retirer pendant la lecture ; l’accès au tableau, lui, demeure.
    confirm: (store, { boardId, userId, replayId, principal }) => store.versionReplays.read(boardId, userId, replayId, { metadataOnly: true }, principal) },
  /** Une sauvegarde n’emporte les étapes masquées que pour qui peut les révéler : ce droit, ou un masque, a pu changer pendant la lecture. */
  archive: { long: true, right: 'replicate', confirm: confirmVeil,
    play: (store, { boardId, userId, principal, version, options }) => ({ veil: store.exportVeil(boardId, userId), ...written(store.nativeArchiveScene(boardId, userId, principal, version, options)) }) },
  archives: { long: true, play: (store, { boardIds, userId, principal, busy }) => ({ veils: boardIds.map(id => store.exportVeil(id, userId)), omitted: store.omittedSteps(boardIds, userId),
    body: store.nativeArchiveBatch(boardIds, principal, id => busy.includes(id), 'DEFERRED') }) },
  /** Le PowerPoint modifiable. Masquer ou révéler une étape pendant la lecture change ce que cette personne peut en recevoir. */
  editable: { long: true, right: 'replicate', play: (store, { boardId, userId, principal, options }) => ({ veil: store.exportVeil(boardId, userId), ...written(store.editablePresentationScene(boardId, userId, principal, options)) }),
    confirm: confirmVeil },
  search: { long: true, play(store, { userId, query, principal, filter }) {
    const results = store.searchLibrary(userId, query, principal, filter);
    return { results };
  } },
  history: { right: ({ filter }) => filter ? 'edit' : undefined, play: (store, { boardId, userId, filter, principal, before }) => written(store.history(boardId, userId, filter, principal, before)) },
  /** L’aperçu de « tout déverrouiller » : il parcourt tous les post-it verrouillés. */
  unlockPreview: { long: true, right: 'edit', play: (store, { boardId, userId, scope, principal, breakoutActive }) => written({ preview: store.previewStickyUnlockAll(boardId, userId, scope, principal, breakoutActive) }) },
  /** Les copies liées d’un tableau, contenu d’origine compris ; sans `body`, la page a déjà cette réponse. */
  linkedCopies: { long: ({ validator }) => !validator, lists: true, confirm: confirmSources,
    play(store, { boardId, userId, validator, compact, frames, principal, richText, highlights }) {
      const { etag, copies, materials, ssoLease, textFormatsOmitted, sources = [] } = store.syncedCopies.read(boardId, userId, validator, compact, frames, principal, richText, highlights);
      return { etag, ssoLease, sources, ...(copies && written({ copies, ...(materials && { materials }), ...(textFormatsOmitted && { textFormatsOmitted }) })) };
    } },
  /**
   * L’adresse d’un lien de cellule. La page prouve ce qu’elle affiche par l’empreinte de sa lecture ; une page d’avant l’a reçue sans
   * courbure ni bouts, sans tracé façonné, ou sans surlignage. Le contenu ne se prépare que pour une copie d’ici et une empreinte reconnue.
   */
  cellLink: { long: true, lists: true, confirm: confirmSources, play(store, { boardId, userId, copyId, link, principal }) {
    let projection = {};
    for (const [version, highlights] of [['11', true], ['11', false], ['10', true], ['10', false], ['9', true], ['9', false]]) {
      projection = store.syncedCopies.read(boardId, userId, undefined, true, version, principal, true, highlights, { copyId, witness: link.witness });
      if (projection.copies || projection.unknown) break;
    }
    return { href: resolveSyncedCellLink(projection, copyId, link), sources: projection.sources };
  } },
  /** Page « Personnes » : la dernière modification de chacun se cherche dans tout le journal du tableau. */
  people: { right: 'owner', play: (store, { boardId, userId, principal }) => written(store.boardPeople.list(boardId, userId, principal)) },
  presentationSequence: { play: (store, { boardId, userId, principal }) => written({ sequence: store.presentationSequences.read(boardId, userId, principal) }) },
  editors: { right: ({ native }) => native ? 'open' : undefined, play: (store, { boardId, userId, principal, badgesOnly, native, blocked }) => written(store.readNoteLastEditors(boardId, userId, principal, badgesOnly, native, blocked)) },
};

const unauthorized = () => new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');

/** Le travail d’un poste : tout sur le même instantané. */
export function readFor(store, _line, name, sessionHash, input) {
  if (!Object.hasOwn(reads, name)) throw new Error(`Lecture inconnue d’un poste : ${name}`);
  return store.readTogether({ kind: name }, { sessionHash, input }, () => {
    if (store.sessionInfo(sessionHash)?.user.id !== input.userId) throw unauthorized();
    return reads[name].play(store, input);
  });
}

/** Demandes d’un compte qui attendent déjà : au-delà, il insiste sans rien gagner. */
const mostWaiting = 100;

/** `epoch()` : change à chaque droit retiré, sur quelque pod que ce soit (pod-rights.mjs). */
export function createBoardReads({ store, desks, epoch = () => 0 }) {
  const waiting = new Map();
  function release(userId) {
    const left = waiting.get(userId) - 1;
    if (left) waiting.set(userId, left); else waiting.delete(userId);
  }
  /**
   * `input` ou `input()` : ce que la lecture demande, lu à son départ. Rend undefined si la page n’attend plus. Une personne n’a qu’une
   * lecture à la fois : ses autres attendent derrière, pas celles de ses voisins.
   */
  return async function read(name, reader, input) {
    for (let turn = 0; ; turn++) {
      const began = epoch();
      const value = await readOnce(name, reader, input);
      if (!desks.parallel || !reads[name].lists || value === undefined || epoch() === began) { readAt(epoch()); return value; }
      if (turn === 4) throw interrupted();
    }
  };
  async function readOnce(name, { response, userId, sessionHash }, input) {
    const { long, right } = reads[name];
    const asked = typeof input === 'function' ? input : () => input;
    if (!desks.parallel) return reads[name].play(store, { ...asked(), userId });
    const count = waiting.get(userId) ?? 0;
    if (count >= mostWaiting) throw Object.assign(new RequestError(429, 'rate_limited', 'Trop de lectures en peu de temps. Réessayez dans une minute.'), { retryAfter: 1 });
    waiting.set(userId, count + 1);
    const { promise, resolve, reject } = Promise.withResolvers();
    let given;
    desks.run(userId, 'reading', () => {
      if (response.destroyed) throw new URIError('gone');
      given = { ...asked(), userId };
      return [name, sessionHash, given];
    }, (error, value) => { release(userId); if (error) reject(error); else resolve(value); }, (typeof long === 'function' ? long(input) : long) ? 'long' : 'short');
    let value;
    try { value = await promise; } catch (error) { if (error instanceof URIError) return undefined; throw error; }
    if (response.destroyed) return undefined;
    // Écrit depuis : une session fermée, un accès retiré, un tableau rendu ou archivé.
    store.confirmRead({ userId, sessionHash, boardId: given.boardId, principal: given.principal, right: typeof right === 'function' ? right(given) : right });
    reads[name].confirm?.(store, given, value);
    return value;
  }
}
