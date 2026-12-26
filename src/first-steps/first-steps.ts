import type { BoardSummary } from '../model';

export const stepIds = ['name', 'note', 'shape', 'move', 'share'] as const;
export type StepId = (typeof stepIds)[number];
/** `end` est la dernière bulle, qui dit seulement où retrouver le guide. */
export type StepPlace = StepId | 'end';
export type GuideProgress = { board: string; step: StepId; done: StepId[] };
export type GuideView = { x: number; y: number; zoom: number };

const newBoardAge = 10 * 60_000;
const isStep = (value: unknown): value is StepId => stepIds.includes(value as StepId);

/** Seul le propriétaire renomme ; un atelier peut avoir retiré les post-it, les formes et les images. */
export function guideSteps({ canName, canNote, canIllustrate }: { canName: boolean; canNote: boolean; canIllustrate: boolean }): StepId[] {
  return stepIds.filter(id => (id !== 'name' || canName) && (id !== 'note' || canNote) && (id !== 'shape' || canIllustrate));
}

/** Étape suivante encore à faire, sinon la fin. */
export function followingStep(steps: readonly StepId[], step: StepPlace, done: readonly StepId[]): StepPlace {
  if (step === 'end') return 'end';
  return steps.slice(steps.indexOf(step) + 1).find(id => !done.includes(id)) ?? 'end';
}

type SeenBoard = Pick<BoardSummary, 'id' | 'role' | 'ownerId' | 'createdAt' | 'updatedAt' | 'lastEditor' | 'favorite'>;

/**
 * Vrai si rien ne dit que la personne a déjà travaillé dans Canevif : aucun autre tableau modifiable ouvert ici,
 * créé, modifié ou gardé en favori par elle, et celui-ci, ouvert pour la première fois, n’a pas encore reçu son travail.
 */
export function isNewcomer({ board, userId, opened, revisited, boards }: {
  board: SeenBoard; userId: string; opened: readonly string[]; revisited: boolean; boards: readonly SeenBoard[];
}) {
  if (revisited) return false;
  const others = new Map(boards.filter(other => other.id !== board.id).map(other => [other.id, other]));
  // Avoir seulement lu ou commenté un tableau n’apprend pas à en remplir un.
  if (opened.some(id => id !== board.id && !['viewer', 'commenter'].includes(others.get(id)?.role ?? ''))) return false;
  if ([...others.values()].some(other => other.ownerId === userId || other.lastEditor?.id === userId || other.favorite)) return false;
  const { ownerId, lastEditor, createdAt, updatedAt } = boards.find(({ id }) => id === board.id) ?? board;
  return ownerId === userId ? Date.parse(updatedAt) - Date.parse(createdAt) < newBoardAge : lastEditor?.id !== userId;
}

/** Étape accomplie par la création de ces objets, s’il y en a une. */
export function stepOfCreation(types: readonly string[]): StepId | undefined {
  if (types.includes('sticky')) return 'note';
  return types.some(type => ['rect', 'ellipse', 'line', 'arrow', 'connector', 'image'].includes(type)) ? 'shape' : undefined;
}

/** La vue a vraiment bougé : un clic sur le fond ne compte pas. */
export function viewMoved(from: GuideView, to: GuideView) {
  return Math.abs(Math.log(to.zoom / from.zoom)) > 0.04
    || Math.hypot(to.x - from.x, to.y - from.y) * Math.max(from.zoom, to.zoom) > 40;
}

export function parseProgress(raw: string | null, board: string): GuideProgress | undefined {
  try {
    const value = JSON.parse(raw ?? 'null') as Partial<GuideProgress> | null;
    if (value?.board !== board || !isStep(value.step) || !Array.isArray(value.done)) return undefined;
    return { board, step: value.step, done: value.done.filter(isStep) };
  } catch { return undefined; }
}

const guideKey = (accountId: string) => `canevif:first-steps:${accountId}`;
/** `due` : la personne découvre Canevif et le guide attend un moment calme. `seen` : il ne s’ouvrira plus de lui-même. */
export type GuideRecord = 'due' | 'seen';

/** L’état reste dans ce navigateur, par compte. Sans stockage, le guide ne s’ouvre pas de lui-même. */
export function guideRecord(accountId: string): GuideRecord | undefined {
  try {
    const kept = window.localStorage.getItem(guideKey(accountId));
    return kept === null ? undefined : kept === 'due' ? 'due' : 'seen';
  } catch { return 'seen'; }
}

export function recordGuide(accountId: string, record: GuideRecord) {
  try { window.localStorage.setItem(guideKey(accountId), record); } catch { /* Voir `guideRecord`. */ }
}

/** L’étape en cours appartient à l’onglet : un rechargement la reprend, un autre jour non. */
export function readProgress(accountId: string, board: string) {
  try { return parseProgress(window.sessionStorage.getItem(guideKey(accountId)), board); } catch { return undefined; }
}

export function saveProgress(accountId: string, progress: { board: string; step: StepPlace; done: readonly StepId[] } | undefined) {
  try {
    if (progress && progress.step !== 'end') window.sessionStorage.setItem(guideKey(accountId), JSON.stringify(progress));
    else window.sessionStorage.removeItem(guideKey(accountId));
  } catch { /* Le guide continue sans survivre à un rechargement. */ }
}

export type Box = { left: number; top: number; width: number; height: number };
export type Side = 'right' | 'left' | 'below' | 'above';
export type Placement = { left: number; top: number; /** Côté de la cible où se trouve la bulle, ou à côté de son panneau. */ side: Side | 'panel'; arrow: number; maxHeight: number };

const gap = 14;
const arrowInset = 20;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));

export function around(first: Box, second: Box): Box {
  const left = Math.min(first.left, second.left);
  const top = Math.min(first.top, second.top);
  return { left, top, width: Math.max(first.left + first.width, second.left + second.width) - left,
    height: Math.max(first.top + first.height, second.top + second.height) - top };
}

/**
 * Pose la bulle contre la cible, du premier côté où elle tient. Elle ne couvre jamais la cible : si aucun côté
 * n’a la place, elle prend le plus large et son contenu défile. Le panneau ouvert par la cible reste libre lui aussi.
 */
export function placeCallout({ target, size, area, sides, panel }: {
  target: Box; size: { width: number; height: number }; area: Box; sides: readonly Side[]; panel?: Box;
}): Placement {
  const right = area.left + area.width;
  const bottom = area.top + area.height;
  if (panel) return { side: 'panel', left: panel.left + panel.width + gap, arrow: 0, maxHeight: area.height,
    top: clamp(panel.top, area.top, bottom - Math.min(size.height, area.height)) };
  const room: Record<Side, number> = {
    right: right - (target.left + target.width + gap),
    left: target.left - gap - area.left,
    below: bottom - (target.top + target.height + gap),
    above: target.top - gap - area.top,
  };
  const across = (side: Side) => side === 'right' || side === 'left';
  const fits = (side: Side) => room[side] >= (across(side) ? size.width : size.height);
  const side = sides.find(fits) ?? (['right', 'left', 'below', 'above'] as const).find(fits)
    ?? (room.below >= room.above ? 'below' : 'above');
  const center = { x: target.left + target.width / 2, y: target.top + target.height / 2 };
  if (across(side)) {
    const height = Math.min(size.height, area.height);
    const top = clamp(center.y - height / 2, area.top, bottom - height);
    return { side, top, left: side === 'right' ? target.left + target.width + gap : target.left - gap - size.width,
      arrow: clamp(center.y - top, arrowInset, height - arrowInset), maxHeight: area.height };
  }
  const maxHeight = Math.max(0, Math.min(area.height, room[side]));
  const height = Math.min(size.height, maxHeight);
  const left = clamp(center.x - size.width / 2, area.left, Math.max(area.left, right - size.width));
  return { side, left, top: side === 'below' ? target.top + target.height + gap : target.top - gap - height,
    arrow: clamp(center.x - left, arrowInset, size.width - arrowInset), maxHeight };
}
