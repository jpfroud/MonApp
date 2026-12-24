/** Ce qu’un poste sait faire (board-desks.mjs), le même travail dans un autre fil ou sur place, et le passage des erreurs d’un fil à l’autre. */
import { readFor } from './board-reads.mjs';
import { databaseLinkLost, databaseTaken } from './database.mjs';
import { readOpenings, readSessions } from './live-opening.mjs';
import { Phrase } from './phrase.mjs';
import { RequestError } from './validation.mjs';

/** Écritures d’un seul tableau qu’un poste accepte par leur nom. Chacune relit la session et les droits dans sa transaction, et ne demande rien à une salle. */
const commands = new Set(['applyMemberOperation', 'applyOperation', 'applyDiagramMove', 'applyDocumentMerge', 'applyRichText', 'applyRichCell', 'applyTextBackground',
  'applyColorBatch', 'applyRichCopyBatch', 'applyFrameDropBatch', 'applyAreaBatch', 'applyPasteChange', 'applyStrokeCut', 'applyHeldEdit', 'applyStickyClearBatch',
  'applyMindMapRichFontBatch', 'applyStickyRichFontBatch', 'applyObjectRichFontBatch', 'applyStickyStyleBatch', 'applyLayerStepBatch', 'applyImageSizeBatch',
  'applyStickyFormattingBatch', 'applyMindMapStyleBatch', 'applyConnectionStyleBatch', 'applyConnectedShapeBatch', 'applyOperationBatch',
  'changeIndependentTableCopy', 'changeIndependentTableCopyGroup']);
/**
 * Demandes HTTP d’un membre (board-requests.mjs). Une session ne se ferme que depuis le fil principal, qui attend la fin du travail en cours :
 * la relire avant l’écriture suffit donc. Les droits se relisent, eux, dans la transaction.
 */
const requests = {
  createComment: (store, boardId, userId, ...rest) => store.createComment(boardId, userId, ...rest),
  moveComment: (store, boardId, userId, ...rest) => store.moveComment(boardId, userId, ...rest),
  updateComment: (store, boardId, userId, ...rest) => store.updateComment(boardId, userId, ...rest),
  resolveComment: (store, boardId, userId, ...rest) => store.resolveComment(boardId, userId, ...rest),
  timer: (store, boardId, userId, ...rest) => store.workshop.change(boardId, userId, ...rest),
  toggleReaction: (store, boardId, userId, ...rest) => store.stickyReactions.toggle(boardId, userId, ...rest),
  writeReaction: (store, boardId, userId, ...rest) => store.stickyReactions.write(boardId, userId, ...rest),
};
function requireMember(store, { userId, sessionHash }) {
  if (store.sessionInfo(sessionHash)?.user.id !== userId) throw new RequestError(401, 'unauthorized', 'Connecte-toi pour continuer.');
}
/** Chaque travail est un appel synchrone du stockage. Une écriture ne sort pas de son tableau : ses droits se relisent dans sa transaction. */
export const deskWork = {
  group: (store, boardId, requests) => requests.length ? store.withinBoard(boardId, () => store.commitCanvasOperations(requests)) : [],
  command(store, boardId, name, ...args) {
    if (!commands.has(name)) throw new Error(`Écriture inconnue d’un poste : ${name}`);
    return store.withinBoard(boardId, () => store[name](boardId, ...args));
  },
  request(store, boardId, name, member, ...args) {
    if (!Object.hasOwn(requests, name)) throw new Error(`Demande inconnue d’un poste : ${name}`);
    requireMember(store, member);
    return store.withinBoard(boardId, () => requests[name](store, boardId, member.userId, ...args));
  },
  /** Des votes arrivés ensemble : un refus ne retient pas les autres. `changed` : un vote a commencé, fini ou disparu. */
  ballots: (store, boardId, ballots) => store.withinBoard(boardId, () => store.commitActivityRequests(ballots.map(({ member, input, principal }) => () => {
    requireMember(store, member);
    let changed = false;
    const state = store.voting.change(boardId, member.userId, input, principal, () => { changed = true; });
    return { state, changed };
  }))),
  typing: (store, boardId, streams) => store.typingVerdicts(boardId, streams),
  motions: (store, boardId, streams) => store.motionVerdicts(boardId, streams),
  openings: readOpenings,
  sessions: readSessions,
  reading: readFor,
};

const plainPhrase = value => value instanceof Phrase
  ? { template: value.template, values: Object.fromEntries(Object.entries(value.values).map(([name, item]) => [name, plainPhrase(item)])) } : value;
const livePhrase = value => value !== null && typeof value === 'object'
  ? new Phrase(value.template, Object.fromEntries(Object.entries(value.values).map(([name, item]) => [name, livePhrase(item)]))) : value;

/** Un refus garde sa classe, son code et sa phrase à traduire ; une autre erreur, son code et son texte pour le journal. */
export function sentError(error) {
  if (error instanceof RequestError) {
    const { message, stack, spoken, ...fields } = error;
    return { refusal: true, spoken: plainPhrase(spoken), fields };
  }
  return { message: String(error?.message ?? error), name: error?.name, code: error?.code, errcode: error?.errcode };
}
export function receivedError({ refusal, spoken, fields, message, name, code, errcode }) {
  if (refusal) return Object.assign(new RequestError(fields.status, fields.code, livePhrase(spoken)), fields);
  return Object.assign(new Error(message), { name, code, ...(errcode !== undefined && { errcode }) });
}

/** Les réponses d’un envoi groupé, gestes, bulletins ou arrivées, portent leurs refus : { ok, value: { rejection } } ou { ok, error }. */
const outcomes = (name, value, convert) => !['group', 'ballots', 'openings'].includes(name) || !value ? value : value.map(outcome => (outcome.ok
  ? outcome.value?.rejection ? { ...outcome, value: { ...outcome.value, rejection: convert(outcome.value.rejection) } } : outcome
  : { ...outcome, error: convert(outcome.error) }));
/** Un commentaire changé entre-temps revient avec son état et le refus à dire. */
const answered = (name, value, convert) => name === 'request' && value?.conflict ? { ...value, conflict: convert(value.conflict) } : outcomes(name, value, convert);
export const sentValue = (name, value) => answered(name, value, sentError);
export const receivedValue = (name, value) => answered(name, value, receivedError);

/** Ce qu’un autre fil vient d’apprendre et que ce stockage garde en mémoire. */
export function hearNews(store, events) {
  for (const [kind, value] of events) {
    if (kind === 'passages') store.recallPassages(value);
    else if (kind === 'covers') store.noteRestoredCovers(value);
    else if (kind === 'objects') store.forgetObjects(value);
  }
}

export const lostWith = reason => Object.assign(new Error(`Poste du serveur arrêté : ${reason}`), { code: databaseLinkLost });
export const isLost = error => error?.code === databaseLinkLost || error?.code === databaseTaken;
