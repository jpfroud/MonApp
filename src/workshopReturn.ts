import type { SharedPresentation } from './model';

/** Nomme cette page auprès du serveur, le temps qu’elle reste ouverte : après une coupure, elle seule reprend sa place d’animation. */
export const pageTab: string = crypto.randomUUID();

/** Le serveur garde la place d’une page coupée ce temps (server/live-workshops.mjs) ; au-delà, elle quitte l’atelier. */
export const workshopReturnDelay = 30_000;

/** Fermetures que la page n’a pas voulues : coupure, tableau qui change de serveur, page trop en retard. */
export const workshopComesBack = (code: number) => code === 1006 || code === 1012 || code === 1013;

/** Pendant la coupure, plus rien ne dit que les commentaires de la zone sont ouverts. */
export function withoutPresentationComments({ commentsAvailable, commentsPosting, outlineTarget, ...presentation }: SharedPresentation): SharedPresentation {
  return presentation;
}

/**
 * Ce que la page montre ensuite. Une projection en pause ne se découvre que si l’animateur la lève ou termine : finie autrement, elle reste
 * couverte jusqu’à ce qu’on la quitte, et une autre présentation attend ce moment. Un état d’avant la pause, repris après une panne, ne la lève pas.
 */
export function nextPresentation(joined: string | null, shown: SharedPresentation | null, next: SharedPresentation | null, ended = false): SharedPresentation | null {
  if (!shown?.veiled || joined !== shown.id || next?.canControl) return next;
  if (next?.id === shown.id) return !next.veiled && next.step < shown.step ? shown : next;
  if (ended && !shown.interrupted) return next;
  const { canControl, frameIds, ...presentation } = withoutPresentationComments(shown);
  return { ...presentation, interrupted: true };
}
