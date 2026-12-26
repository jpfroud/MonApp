import type { VotableKind, VotingScope } from '../../server/voting-objects.mjs';
import { getApiError } from '../model';
import { t } from '../i18n/text.ts';

export type VotingRound = VotingScope & {
  id: string; name: string; votes: number; closers: 'owner' | 'editors'; openedAt: number;
  /** Nombre de personnes ayant voté ; jamais leur nom, ni leur choix. */
  voters: number;
  /** Personnes présentes à qui il reste des votes. */
  remaining?: number;
  mine: { version: number; votes: string[]; /** Voix que compte le serveur, si un objet supprimé en a rendu. */ spent?: number };
  canClose?: boolean;
};
export type VoteTotal = { objectId: string; count: number; voters: number };
export type VoteEntry = VoteTotal & { label: string; kind: VotableKind };
export type VotingSummary = { id: string; name: string; openedAt: number; closedAt: number;
  /** Absents pour un visiteur. */
  voters?: number | null; voteCount?: number | null };
export type VotingResults = VotingSummary & { voters: number | null; voteCount: number | null; votes: number; entries: VoteEntry[] | null; omitted: number;
  /** Session close quand les totaux de moins de trois votants n’étaient pas gardés. */
  withheld: boolean };
export type VisitorVotingResults = { id: string; name: string; voters: number | null; voteCount: number | null; withheld: boolean; entries: VoteTotal[] };
export type VotingState = {
  active: VotingRound | null;
  canManage?: boolean;
  last?: { id: string; name: string; closedAt: number } | null;
  closed?: VisitorVotingResults | null;
};
export type VotingStart = VotingScope & { action: 'start'; id: string; name: string; votes: number; closers: 'owner' | 'editors' };
export type VotingAction = VotingStart
  | { action: 'vote'; id: string; expectedVersion: number; votes: string[] }
  | { action: 'close' | 'delete'; id: string };

/** Accès au vote : un membre par son compte, un visiteur par son lien. */
export type VotingAccess = { path: string; headers: Record<string, string> };

export class VotingRequestError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}

export async function requestVoting<T = VotingState>({ path, headers }: VotingAccess, signal: AbortSignal, action?: VotingAction): Promise<T> {
  const response = await fetch(path, {
    cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    headers: { ...headers, ...(action && { 'Content-Type': 'application/json' }) },
    ...(action && { method: 'POST', body: JSON.stringify(action) }),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new VotingRequestError(response.status, getApiError(data, t('Le vote est momentanément indisponible.')), (data as { code?: string } | null)?.code);
  }
  return data as T;
}

export function visitorVoting(linkId: string, scope: string): VotingAccess {
  return { path: '/api/visitors/voting', headers: { 'X-Canevif-Visit': linkId, 'X-Canevif-Visit-Scope': scope } };
}

export function memberVoting(boardId: string, accountId: string): VotingAccess {
  return { path: `/api/boards/${encodeURIComponent(boardId)}/voting`, headers: { 'X-Canevif-Account': accountId } };
}
