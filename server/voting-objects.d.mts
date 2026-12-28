export type VotableKind = 'sticky' | 'text' | 'shape' | 'image' | 'card' | 'table' | 'frame' | 'other';
type VotableObject = { id: string; type: string; text?: string };
export type VotingScope = { kinds: readonly VotableKind[]; objectIds: readonly string[] | null };

export const votesPerPersonLimit: 20;
export const votingSelectionLimit: 200;
export const votingNameLimit: 80;
export const votableKinds: readonly VotableKind[];
export function votableKind(object: { type: string }): VotableKind | null;
export function acceptsVote(scope: VotingScope, object: VotableObject): boolean;
export function voteText(object: VotableObject): string;
export function cutText(text: string, limit: number): string;
