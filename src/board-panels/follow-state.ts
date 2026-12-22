export type Follower = { id: string; name: string; color: string };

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
    case 'follow-hold':
      if (!message.active && state.heldBy !== message.userId) return state;
      return { ...state, heldBy: message.active ? message.userId : null };
    case 'cursor-policy': return { ...state, cursorsRestricted: message.animatorsOnly };
  }
}

export function followersLabel(people: Follower[], count: number) {
  if (count === 1) return `${people[0]?.name ?? 'Une personne'} suit votre vue`;
  if (count === 2 && people.length === 2) return `${people[0].name} et ${people[1].name} suivent votre vue`;
  return `${count} personnes suivent votre vue`;
}
