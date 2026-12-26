import { plural, t } from '../i18n/text.ts';
import type { IconName } from '../ui';
import { actionGroup, type ActionItem } from './action-item.ts';
import { createManyLimit } from './create-many.ts';

export type ManyKind = 'sticky' | 'heading' | 'text' | 'frame' | 'shape' | 'connector';

/** Une phrase entière par objet : l’accord et la place du nombre changent d’une langue à l’autre. */
const manyKinds: Record<ManyKind, { icon: IconName; label: string; add: (count: number) => string; added: (count: number) => string; words?: string }> = {
  sticky: { icon: 'note', words: t('idee'), label: t('Ajouter des post-it'), add: count => plural(count, 'Ajouter {count} post-it', 'Ajouter {count} post-it', { count }),
    added: count => plural(count, '{count} post-it ajouté.', '{count} post-it ajoutés.', { count }) },
  heading: { icon: 'text', label: t('Ajouter des titres'), add: count => plural(count, 'Ajouter {count} titre', 'Ajouter {count} titres', { count }),
    added: count => plural(count, '{count} titre ajouté.', '{count} titres ajoutés.', { count }) },
  text: { icon: 'text', words: t('paragraphe'), label: t('Ajouter des textes'), add: count => plural(count, 'Ajouter {count} texte', 'Ajouter {count} textes', { count }),
    added: count => plural(count, '{count} texte ajouté.', '{count} textes ajoutés.', { count }) },
  frame: { icon: 'frame', label: t('Ajouter des zones'), add: count => plural(count, 'Ajouter {count} zone', 'Ajouter {count} zones', { count }),
    added: count => plural(count, '{count} zone ajoutée.', '{count} zones ajoutées.', { count }) },
  shape: { icon: 'rectangle', words: 'rectangle', label: t('Ajouter des formes'), add: count => plural(count, 'Ajouter {count} forme', 'Ajouter {count} formes', { count }),
    added: count => plural(count, '{count} forme ajoutée.', '{count} formes ajoutées.', { count }) },
  connector: { icon: 'connector', words: t('fleche ligne lien trait'), label: t('Ajouter des connecteurs'), add: count => plural(count, 'Ajouter {count} connecteur', 'Ajouter {count} connecteurs', { count }),
    added: count => plural(count, '{count} connecteur ajouté.', '{count} connecteurs ajoutés.', { count }) },
};

/** « Ajouter N … ». `kinds` : ce que la personne a le droit de créer maintenant. */
export function createManyActions(kinds: readonly ManyKind[], create: (kind: ManyKind, count: number) => void): ActionItem[] {
  return actionGroup('Créer', kinds.map(kind => {
    const { icon, label, add, words } = manyKinds[kind];
    return { icon, words, label, amount: {
      kind: 'count' as const, max: createManyLimit, initial: kind === 'sticky' ? 10 : 5, refusal: t('Choisissez un nombre entier de 1 à {createManyLimit}.', { createManyLimit }),
      label: add, run: (count: number) => create(kind, count),
    } };
  }));
}

export const createdNotice = (kind: ManyKind, count: number) => manyKinds[kind].added(count);

/** Un commentaire n’existe qu’avec son texte : la commande arme l’outil, pour un seul à la fois. */
export function commentAction(start: () => void): ActionItem {
  // hors traduction : catégorie.
  return { icon: 'comment', group: 'Créer', label: t('Ajouter un commentaire'), amount: { kind: 'count', max: 1, initial: 1,
    refusal: t('Un commentaire a besoin de son texte : ajoutez-les un par un.'), label: () => t('Ajouter un commentaire'), run: start } };
}

export function durationLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const rest = seconds % 60;
  return [
    hours && plural(hours, '{count} heure', '{count} heures', { count: hours }), minutes && plural(minutes, '{count} minute', '{count} minutes', { count: minutes }),
    rest && plural(rest, '{count} seconde', '{count} secondes', { count: rest }),
  ].filter(Boolean).join(' ');
}

export type TimerCommand = { kind: 'start' | 'extend'; seconds: number } | { kind: 'pause' | 'resume' | 'stop' };

/** Minuteur, pour qui anime. `state` : ce que montre l’horloge du tableau. */
export function timerActions(state: 'idle' | 'running' | 'paused', maximum: number, run: (command: TimerCommand) => void): ActionItem[] {
  const refusal = t('Choisissez une durée de 1 seconde à 2 heures.');
  const idle = state === 'idle' ? t('Aucun minuteur en cours.') : undefined;
  return actionGroup('Animer', [
    { icon: 'history' as const, label: t('Lancer un minuteur'), words: t('duree'), unavailable: idle ? undefined : t('Un minuteur est déjà en cours : arrêtez-le d’abord.'),
      amount: { kind: 'duration' as const, max: maximum, initial: 300, refusal, label: (seconds: number) => t('Lancer un minuteur de {duration}', { duration: durationLabel(seconds) }),
        run: (seconds: number) => run({ kind: 'start', seconds }) } },
    { icon: 'plus' as const, label: t('Ajouter du temps au minuteur'), words: t('prolonger rallonger'), unavailable: idle,
      amount: { kind: 'duration' as const, max: maximum, initial: 60, refusal, label: (seconds: number) => t('Ajouter {duration} au minuteur', { duration: durationLabel(seconds) }),
        run: (seconds: number) => run({ kind: 'extend', seconds }) } },
    { icon: 'history' as const, label: t('Mettre le minuteur en pause'), words: t('suspendre'), unavailable: idle ?? (state === 'paused' ? t('Le minuteur est déjà en pause.') : undefined),
      action: () => run({ kind: 'pause' }) },
    { icon: 'play' as const, label: t('Reprendre le minuteur'), words: t('relancer continuer'), unavailable: idle ?? (state === 'running' ? t('Le minuteur n’est pas en pause.') : undefined),
      action: () => run({ kind: 'resume' }) },
    { icon: 'close' as const, label: t('Arrêter le minuteur'), unavailable: idle, action: () => run({ kind: 'stop' }) },
  ]);
}

export type LockScope = 'selection' | 'sticky' | 'all';
type LockState = { locked: number; free: number };

/** Verrous. `board` : état du tableau entier et des post-it. `settling` : un verrou change peut-être encore, l’état donné ne refuse rien. `member` : n’anime pas ; peut tout déverrouiller, comme dans le menu, mais pas verrouiller le tableau. */
export function lockActions({ selection, board, unavailable, settling, member, run }: {
  selection: LockState; board?: { all: LockState; sticky: LockState }; unavailable?: string; settling?: boolean; member?: boolean; run: (scope: LockScope, locked: boolean) => void;
}): ActionItem[] {
  const one = (scope: LockScope, locked: boolean, label: string, state: LockState, empty: string) => ({
    icon: locked ? 'lock' as const : 'unlock' as const, label, action: () => run(scope, locked),
    unavailable: unavailable ?? (!state.locked && !state.free ? empty : !settling && !(locked ? state.free : state.locked) ? locked ? t('Tout y est déjà verrouillé.') : t('Tout y est déjà déverrouillé.') : undefined),
  });
  const noSelection = t('Sélectionnez d’abord un objet.');
  return actionGroup('Ranger', [
    one('selection', true, t('Verrouiller la sélection'), selection, noSelection), one('selection', false, t('Déverrouiller la sélection'), selection, noSelection),
    ...(board && !member ? [one('all', true, t('Tout verrouiller'), board.all, t('Le tableau est vide.'))] : []),
    ...(board ? [one('all', false, t('Tout déverrouiller'), board.all, t('Le tableau est vide.'))] : []),
    ...(board && !member ? [
      one('sticky', true, t('Verrouiller tous les post-it'), board.sticky, t('Le tableau n’a pas de post-it.')),
      one('sticky', false, t('Déverrouiller tous les post-it'), board.sticky, t('Le tableau n’a pas de post-it.')),
    ] : []),
  ]);
}
