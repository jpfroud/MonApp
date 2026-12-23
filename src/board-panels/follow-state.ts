import { markedName, type AvatarPerson } from '../visitor/identity';

/** Quitter une vue retenue se demande deux fois dans ce délai, en millisecondes : la première prévient. */
export const heldLeaveDelay = 5_000;
export const heldLeaveNotice = (name: string) => `${name} garde votre vue. Recommencez pour la quitter.`;

export type Follower = AvatarPerson & { id: string };

export type FollowControlMessage =
  | { type: 'followers'; count: number; people: Follower[]; hold: boolean }
  | { type: 'follow-hold'; userId: string; active: boolean }
  | { type: 'cursor-policy'; animatorsOnly: boolean };

export type FollowControlRequest =
  | { type: 'follow-release' }
  | { type: 'follow-hold'; active: boolean }
  | { type: 'cursor-policy'; animatorsOnly: boolean };

export type FollowControls = {
  /** Le serveur connaît proposer, rassembler, retenir, libérer et masquer les curseurs. */
  available: boolean;
  followers: Follower[];
  followerCount: number;
  holding: boolean;
  heldBy: string | null;
  cursorsRestricted: boolean;
};

export const noFollowControls: FollowControls = {
  available: false, followers: [], followerCount: 0, holding: false, heldBy: null, cursorsRestricted: false,
};

export function updateFollowControls(state: FollowControls, message: FollowControlMessage): FollowControls {
  switch (message.type) {
    case 'followers': return { ...state, followers: message.people, followerCount: message.count, holding: message.hold };
    case 'follow-hold': return { ...state, heldBy: message.active ? message.userId : null };
    case 'cursor-policy': return { ...state, cursorsRestricted: message.animatorsOnly };
  }
}

/** Ce que lit la personne dont le suivi s’arrête sans qu’elle l’ait demandé. */
export function followEndedNotice(person: AvatarPerson, reason?: string) {
  const name = markedName(person, 40);
  if (reason === 'released') return `${name} vous a rendu votre navigation.`;
  if (reason === 'cycle') return `${name} suit déjà votre vue.`;
  return reason === 'paused' ? 'Le suivi s’arrête pour cette activité. Vous retrouvez votre navigation.' : 'Cette vue n’est plus disponible.';
}

export function followersLabel(people: readonly Follower[], count: number) {
  if (count === 1) return `${people[0] ? markedName(people[0], 40) : 'Une personne'} suit votre vue`;
  if (count === 2 && people.length === 2) return `${markedName(people[0], 28)} et ${markedName(people[1], 28)} suivent votre vue`;
  return `${count} personnes suivent votre vue`;
}
