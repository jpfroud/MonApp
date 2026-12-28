/**
 * Pour qui le serveur écrit en ce moment : { userId, sessionHash }, ou undefined.
 *
 * Chaque transaction qui écrit pour quelqu’un fait relire par PostgreSQL, sous ses verrous et sans aller-retour de plus, que cette session
 * est toujours ouverte et ce compte actif (postgres/connection.mjs). Fermer une session ou suspendre un compte prend le verrou unique : cela
 * passe donc tout entier avant ou après une écriture, sur quelque pod que ce soit.
 *
 * Une demande HTTP porte la personne que `auth.mjs` vient de reconnaître, jusqu’à sa réponse. Ce qui part d’elle mais sert d’autres personnes,
 * un envoi groupé par exemple, se joue dans `unasked` : chacun y est vérifié à part.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { RequestError } from './validation.mjs';

const context = new AsyncLocalStorage();

/** Ce que dit PostgreSQL quand la session ou le compte ne vaut plus. Rien n’a été écrit. */
export const askerGone = 'canevif_asker_gone';
export const goneError = () => Object.assign(new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.'), { settled: true });

/** Les demandes HTTP que sert le travail en cours. */
const served = current => current?.requests ?? (current?.open ? [current] : []);
export const askedBy = ({ userId, sessionHash }, work) => context.run({ member: { userId, sessionHash }, requests: served(context.getStore()) }, work);
/** `requests` : les demandes que ce travail commun sert ; la réponse de chacune attend les retraits qu’il fait. */
export const unasked = (work, requests) => context.run(requests && { requests: requests.filter(Boolean) }, work);
export const asker = () => context.getStore()?.member;

/**
 * Une demande HTTP : `asks` y dit qui l’a envoyée. Aucune écriture ne s’en réclame une fois `work` fini, même par une minuterie qu’il a lancée ;
 * `reader` reste, pour une réponse encore en route (pod-rights.mjs).
 */
export async function asking(work, request = {}) {
  request.open = true;
  try { return await context.run(request, work); }
  finally { request.open = false; request.member = undefined; }
}
export function asks(session) {
  const request = context.getStore();
  if (request?.open) request.member = request.reader = session ? { userId: session.user.id, sessionHash: session.hash } : undefined;
}
/** La route dit ce que sa réponse montre : ces tableaux, lus sous ce titre. Une fois la demande vérifiée seulement. */
export function reads(boardIds, principal) {
  const request = context.getStore();
  if (request?.open) request.reads = boardIds.map(boardId => ({ boardId, principal }));
}
/** Une demande sans compte, une visite par exemple : `still()` dit d’un trait si elle vaut encore ; `visit` permet d’en relire plusieurs ensemble. */
export function visits(still, visit) {
  const request = context.getStore();
  if (request?.open) Object.assign(request, { still, visit });
}
/** Tout ce que la réponse montre vient d’être relu : seul un retrait postérieur, compté par `epoch`, la remet en cause. */
export function readAt(epoch) {
  const request = context.getStore();
  if (request?.open) request.began = epoch;
}
/** Les demandes que sert le travail en cours, pour les nommer plus tard à `unasked`. */
export const servedRequests = () => served(context.getStore());
/** La réponse de la demande en cours, ou de celles que sert un travail commun, attend `promise`. */
export function holds(promise) {
  for (const request of served(context.getStore())) (request.removals ??= []).push(promise);
}
/** La demande HTTP en cours, telle que donnée à `asking`. */
export const currentRequest = () => { const request = context.getStore(); return request?.open ? request : undefined; };
