import { useEffect, useRef, useState } from 'react';
import { t } from './i18n/text.ts';

export interface CommentFollowPreferences {
  followAll: boolean;
  mutedCommentIds: string[];
}

interface Props {
  boardId: string;
  accountId: string;
  revision: number;
  request: <T>(path: string, method?: string, body?: unknown, signal?: AbortSignal, headers?: Record<string, string>) => Promise<T>;
}

export default function CommentNotificationPreferences({ boardId, accountId, revision, request }: Props) {
  const path = `/boards/${encodeURIComponent(boardId)}/comment-follows`;
  const [preferences, setPreferences] = useState<CommentFollowPreferences | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);
  const writing = useRef<AbortController | null>(null);

  useEffect(() => () => writing.current?.abort(), []);

  useEffect(() => {
    if (writing.current) return;
    const controller = new AbortController();
    const started = generation.current;
    void request<CommentFollowPreferences>(path, 'GET', undefined, controller.signal, { 'X-Canevif-Account': accountId })
      .then(result => {
        if (controller.signal.aborted || started !== generation.current) return;
        setPreferences(result);
      })
      .catch(error => {
        if (controller.signal.aborted || started !== generation.current) return;
        setFailure(error instanceof Error ? error.message : t('Les préférences sont indisponibles.'));
      });
    return () => controller.abort();
  }, [accountId, path, request, retry, revision]);

  async function update(followAll: boolean) {
    if (!preferences || writing.current) return;
    const controller = new AbortController();
    writing.current = controller;
    generation.current++;
    setSaving(true);
    setFailure('');
    try {
      const result = await request<CommentFollowPreferences>(path, 'PATCH', { followAll }, controller.signal, { 'X-Canevif-Account': accountId });
      if (!controller.signal.aborted) setPreferences(result);
    } catch (error) {
      if (!controller.signal.aborted) setFailure(error instanceof Error ? error.message : t('Le suivi n’a pas pu être modifié.'));
    } finally {
      writing.current = null;
      if (!controller.signal.aborted) {
        setSaving(false);
        setRetry(value => value + 1);
      }
    }
  }

  return <div className="comment-notification-preferences">
    {preferences && <label className="checkbox-field">
      <input type="checkbox" checked={preferences.followAll} disabled={saving} onChange={event => void update(event.target.checked)}/>
      {t('Suivre tous les fils du tableau')}
    </label>}
    {preferences && <p className="muted">{t('Recevez une notification quand un membre ouvre un fil ou y répond. Vous pouvez arrêter de suivre un fil depuis les commentaires.')}</p>}
    {saving && <p className="muted" role="status">{t('Enregistrement…')}</p>}
    {!preferences && !failure && <p className="muted" role="status">{t('Chargement des préférences…')}</p>}
    {failure && <p className="form-error" role="alert">{failure} <button type="button" className="text-button" onClick={() => { setFailure(''); setRetry(value => value + 1); }}>{t('Réessayer')}</button></p>}
  </div>;
}
