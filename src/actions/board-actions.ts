import type { IconName } from '../ui';
import { actionGroup, type ActionItem } from './action-item.ts';
import { createManyLimit } from './create-many.ts';

export type ManyKind = 'sticky' | 'heading' | 'text' | 'frame' | 'shape' | 'connector';

const manyKinds: Record<ManyKind, { icon: IconName; one: string; many: string; words?: string }> = {
  sticky: { icon: 'note', one: 'post-it', many: 'post-it', words: 'idee' },
  heading: { icon: 'text', one: 'titre', many: 'titres' },
  text: { icon: 'text', one: 'texte', many: 'textes', words: 'paragraphe' },
  frame: { icon: 'frame', one: 'zone', many: 'zones' },
  shape: { icon: 'rectangle', one: 'forme', many: 'formes', words: 'rectangle' },
  connector: { icon: 'connector', one: 'connecteur', many: 'connecteurs', words: 'fleche ligne lien trait' },
};

/** « Ajouter N … ». `kinds` : ce que la personne a le droit de créer maintenant. */
export function createManyActions(kinds: readonly ManyKind[], create: (kind: ManyKind, count: number) => void): ActionItem[] {
  return actionGroup('Créer', kinds.map(kind => {
    const { icon, one, many, words } = manyKinds[kind];
    return { icon, words, label: `Ajouter des ${many}`, amount: {
      kind: 'count' as const, max: createManyLimit, initial: kind === 'sticky' ? 10 : 5, refusal: `Choisissez un nombre entier de 1 à ${createManyLimit}.`,
      label: (count: number) => `Ajouter ${count} ${count > 1 ? many : one}`, run: (count: number) => create(kind, count),
    } };
  }));
}

export function createdNotice(kind: ManyKind, count: number) {
  const { one, many } = manyKinds[kind];
  const feminine = kind === 'frame' || kind === 'shape' ? 'e' : '';
  return `${count} ${count > 1 ? many : one} ajouté${feminine}${count > 1 ? 's' : ''}.`;
}

/** Un commentaire n’existe qu’avec son texte : la commande arme l’outil, pour un seul à la fois. */
export function commentAction(start: () => void): ActionItem {
  return { icon: 'comment', group: 'Créer', label: 'Ajouter un commentaire', amount: { kind: 'count', max: 1, initial: 1,
    refusal: 'Un commentaire a besoin de son texte : ajoutez-les un par un.', label: () => 'Ajouter un commentaire', run: start } };
}

export function durationLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const rest = seconds % 60;
  const part = (count: number, name: string) => count ? [`${count} ${name}${count > 1 ? 's' : ''}`] : [];
  return [...part(hours, 'heure'), ...part(minutes, 'minute'), ...part(rest, 'seconde')].join(' ');
}

export type TimerCommand = { kind: 'start' | 'extend'; seconds: number } | { kind: 'pause' | 'resume' | 'stop' };

/** Minuteur, pour qui anime. `state` : ce que montre l’horloge du tableau. */
export function timerActions(state: 'idle' | 'running' | 'paused', maximum: number, run: (command: TimerCommand) => void): ActionItem[] {
  const refusal = 'Choisissez une durée de 1 seconde à 2 heures.';
  const idle = state === 'idle' ? 'Aucun minuteur en cours.' : undefined;
  return actionGroup('Animer', [
    { icon: 'history' as const, label: 'Lancer un minuteur', words: 'duree', unavailable: idle ? undefined : 'Un minuteur est déjà en cours : arrêtez-le d’abord.',
      amount: { kind: 'duration' as const, max: maximum, initial: 300, refusal, label: (seconds: number) => `Lancer un minuteur de ${durationLabel(seconds)}`,
        run: (seconds: number) => run({ kind: 'start', seconds }) } },
    { icon: 'plus' as const, label: 'Ajouter du temps au minuteur', words: 'prolonger rallonger', unavailable: idle,
      amount: { kind: 'duration' as const, max: maximum, initial: 60, refusal, label: (seconds: number) => `Ajouter ${durationLabel(seconds)} au minuteur`,
        run: (seconds: number) => run({ kind: 'extend', seconds }) } },
    { icon: 'history' as const, label: 'Mettre le minuteur en pause', words: 'suspendre', unavailable: idle ?? (state === 'paused' ? 'Le minuteur est déjà en pause.' : undefined),
      action: () => run({ kind: 'pause' }) },
    { icon: 'play' as const, label: 'Reprendre le minuteur', words: 'relancer continuer', unavailable: idle ?? (state === 'running' ? 'Le minuteur n’est pas en pause.' : undefined),
      action: () => run({ kind: 'resume' }) },
    { icon: 'close' as const, label: 'Arrêter le minuteur', unavailable: idle, action: () => run({ kind: 'stop' }) },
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
    unavailable: unavailable ?? (!state.locked && !state.free ? empty : !settling && !(locked ? state.free : state.locked) ? `Tout y est déjà ${locked ? 'verrouillé' : 'déverrouillé'}.` : undefined),
  });
  const noSelection = 'Sélectionnez d’abord un objet.';
  return actionGroup('Ranger', [
    one('selection', true, 'Verrouiller la sélection', selection, noSelection), one('selection', false, 'Déverrouiller la sélection', selection, noSelection),
    ...(board && !member ? [one('all', true, 'Tout verrouiller', board.all, 'Le tableau est vide.')] : []),
    ...(board ? [one('all', false, 'Tout déverrouiller', board.all, 'Le tableau est vide.')] : []),
    ...(board && !member ? [
      one('sticky', true, 'Verrouiller tous les post-it', board.sticky, 'Le tableau n’a pas de post-it.'),
      one('sticky', false, 'Déverrouiller tous les post-it', board.sticky, 'Le tableau n’a pas de post-it.'),
    ] : []),
  ]);
}
