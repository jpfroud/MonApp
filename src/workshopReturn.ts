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

/** Ce que la règle ci-dessous lit d’une présentation, pour un membre comme pour un visiteur. */
interface Projection {
  id: string;
  step: number;
  veiled?: boolean;
  /** Nombre de fois où l’animateur a levé une pause. */
  lifts?: number;
  canControl?: boolean;
  frameIds?: string[];
  /** Finie sous sa pause, sans que l’animateur l’ait levée. */
  interrupted?: true;
  /** Le serveur a oublié cette pause dans une panne. */
  held?: true;
}

/**
 * Ce que la page montre ensuite. Une projection en pause ne se découvre que si l’animateur la lève ou termine (`ended`) : finie autrement, elle
 * reste couverte jusqu’à ce qu’on la quitte, et une autre présentation attend ce moment. Reprise d’avant la pause, elle ne se découvre pas non plus.
 */
export function nextPresentation<T extends Projection>(joined: string | null | undefined, shown: T | null, next: T | null, ended = false): T | null {
  if (!shown?.veiled || joined !== shown.id) return next;
  if (next?.id === shown.id) {
    if (next.veiled || shown.lifts === undefined || next.lifts === undefined || next.lifts > shown.lifts) return next;
    return { ...shown, step: next.step, lifts: next.lifts, canControl: next.canControl, interrupted: undefined, held: true };
  }
  if (next?.canControl || (ended && !shown.interrupted)) return next;
  return { ...shown, canControl: undefined, frameIds: undefined, commentsAvailable: undefined, commentsPosting: undefined, outlineTarget: undefined, held: undefined, interrupted: true };
}
