/** Ce qu’un poste sait faire (board-desks.mjs), le même travail dans un autre fil ou sur place, et le passage des erreurs d’un fil à l’autre. */
import { databaseLinkLost, databaseTaken } from './database.mjs';
import { readOpening } from './live-opening.mjs';
import { Phrase } from './phrase.mjs';
import { RequestError } from './validation.mjs';

/** Chaque travail est un appel synchrone du stockage. Une écriture ne sort pas de son tableau : ses droits se relisent dans sa transaction. */
export const deskWork = {
  group: (store, boardId, requests) => requests.length ? store.withinBoard(boardId, () => store.commitCanvasOperations(requests)) : [],
  apply: (store, boardId, ...args) => store.withinBoard(boardId, () => store.applyMemberOperation(boardId, ...args)),
  typing: (store, boardId, streams) => store.typingVerdicts(boardId, streams),
  motions: (store, boardId, streams) => store.motionVerdicts(boardId, streams),
  opening: readOpening,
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

/** Les réponses d’un envoi groupé portent leurs refus : { ok, value: { rejection } } ou { ok, error }. */
const outcomes = (name, value, convert) => name !== 'group' || !value ? value : value.map(outcome => (outcome.ok
  ? outcome.value?.rejection ? { ...outcome, value: { ...outcome.value, rejection: convert(outcome.value.rejection) } } : outcome
  : { ...outcome, error: convert(outcome.error) }));
export const sentValue = (name, value) => outcomes(name, value, sentError);
export const receivedValue = (name, value) => outcomes(name, value, receivedError);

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
