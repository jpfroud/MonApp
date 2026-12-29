import { markedName, type AvatarPerson } from '../visitor/identity';
import { t } from '../i18n/text.ts';

/** Quitter une vue retenue se demande deux fois dans ce délai, en millisecondes : la première prévient. */
export const heldLeaveDelay = 5_000;
export const heldLeaveNotice = (name: string) => t('{name} garde votre vue. Recommencez pour la quitter.', { name });

export type Follower = AvatarPerson & { id: string };

export type FollowControlMessage =
  | { type: 'followers'; count: number; people: Follower[]; hold: boolean }
  | { type: 'follow-hold'; userId: string; active: boolean }
  | { type: 'cursor-policy' | 'reaction-policy'; animatorsOnly: boolean };

export type FollowControlRequest =
  | { type: 'follow-release' }
  | { type: 'follow-hold'; active: boolean }
  | { type: 'cursor-policy' | 'reaction-policy'; animatorsOnly: boolean };

export type FollowControls = {
  /** Le serveur connaît proposer, rassembler, retenir, libérer et masquer les curseurs. */
  available: boolean;
  followers: Follower[];
  followerCount: number;
  holding: boolean;
  heldBy: string | null;
  cursorsRestricted: boolean;
  /** Le serveur sait couper les réactions des participants ; elles le sont. */
  reactionPolicy: boolean;
  reactionsMuted: boolean;
};

export const noFollowControls: FollowControls = {
  available: false, followers: [], followerCount: 0, holding: false, heldBy: null, cursorsRestricted: false, reactionPolicy: false, reactionsMuted: false,
};

export function updateFollowControls(state: FollowControls, message: FollowControlMessage): FollowControls {
  switch (message.type) {
    case 'followers': return { ...state, followers: message.people, followerCount: message.count, holding: message.hold };
    case 'follow-hold': return { ...state, heldBy: message.active ? message.userId : null };
    case 'reaction-policy': return { ...state, reactionsMuted: message.animatorsOnly };
    case 'cursor-policy': return { ...state, cursorsRestricted: message.animatorsOnly };
  }
}

/** Ce que lit la personne dont le suivi s’arrête sans qu’elle l’ait demandé. */
export function followEndedNotice(person: AvatarPerson, reason?: string) {
  const name = markedName(person, 40);
  if (reason === 'released') return t('{name} vous a rendu votre navigation.', { name });
  if (reason === 'cycle') return t('{name} suit déjà votre vue.', { name });
  return reason === 'paused' ? t('Le suivi s’arrête pour cette activité. Vous retrouvez votre navigation.') : t('Cette vue n’est plus disponible.');
}

export function followersLabel(people: readonly Follower[], count: number) {
  if (count === 1) return t('{name} suit votre vue', { name: people[0] ? markedName(people[0], 40) : t('Une personne') });
  if (count === 2 && people.length === 2) return t('{first} et {second} suivent votre vue', { first: markedName(people[0], 28), second: markedName(people[1], 28) });
  return t('{count} personnes suivent votre vue', { count });
}
