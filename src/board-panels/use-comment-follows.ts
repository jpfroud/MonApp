import { useEffect, useMemo, useRef, useState } from 'react';
import type { CommentFollowPreferences } from '../CommentNotificationPreferences';
import type { ApiRequest } from '../model';
import { t } from '../i18n/text.ts';

type Follows = CommentFollowPreferences & { commentIds: string[] };

/** Fils suivis par cette personne, lus dès qu’un fil est ouvert et relus à chaque annonce du serveur. */
export function useCommentFollows({ path, accountId, revision, enabled, request }: {
  path: string;
  accountId: string;
  revision: number;
  enabled: boolean;
  request: ApiRequest;
}) {
  const [follows, setFollows] = useState<Follows>();
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const writes = useRef(0);
  const explicit = useMemo(() => new Set(follows?.commentIds), [follows]);
  const muted = useMemo(() => new Set(follows?.mutedCommentIds), [follows]);
  const isFollowed = (id: string) => !muted.has(id) && (Boolean(follows?.followAll) || explicit.has(id));

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const started = writes.current;
    const current = () => !controller.signal.aborted && started === writes.current;
    request<Follows>(path, 'GET', undefined, controller.signal, { 'X-Canevif-Account': accountId }).then(result => {
      if (!current()) return;
      setFollows(result);
      setError('');
    }).catch(failure => {
      if (!current()) return;
      setFollows(undefined);
      setError(failure instanceof Error ? failure.message : t('Le suivi des fils est indisponible.'));
    });
    return () => controller.abort();
  }, [accountId, attempt, enabled, path, request, revision]);

  async function toggle(id: string) {
    if (!follows || updating) return;
    writes.current++;
    setUpdating(true);
    setError('');
    try {
      setFollows(await request<Follows>(`${path}/${encodeURIComponent(id)}`, isFollowed(id) ? 'DELETE' : 'PUT', undefined, undefined, { 'X-Canevif-Account': accountId }));
    } catch (failure) { setError(failure instanceof Error ? failure.message : t('Le suivi n’a pas pu être modifié.')); }
    finally { setUpdating(false); }
  }

  return { ready: Boolean(follows) && !updating, error, follows: isFollowed, toggle, retry: () => setAttempt(value => value + 1) };
}

export type CommentFollows = ReturnType<typeof useCommentFollows>;
