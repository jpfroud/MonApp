import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiRequest } from './model';
import './inbox-assignment-preferences.css';
import { t } from './i18n/text.ts';

type Props = { accountId: string; request: ApiRequest };
export type NotificationKind = 'mention' | 'thread-reply' | 'board-comment' | 'board-entered' | 'invitation-used' | 'facilitator';
/** `choices` manque quand l’installation ne propose pas de couper chaque type d’avis. */
type Preferences = { cardAssignments: boolean; choices?: Record<NotificationKind, boolean> };
type Change = { cardAssignments: boolean } | { kind: NotificationKind; enabled: boolean };
type PreferenceState =
  | { phase: 'loading' }
  | Preferences & { phase: 'ready'; saved: boolean }
  | Preferences & { phase: 'saving' }
  | { phase: 'error'; message: string };

/** Préférence « cartes attribuées », lue et changée sur le serveur ; partagée par la cloche et les réglages du compte. */
export function useAssignmentPreference({ accountId, request }: Props) {
  const [state, setState] = useState<PreferenceState>({ phase: 'loading' });
  const [readAttempt, setReadAttempt] = useState(0);
  const active = useRef<AbortController | null>(null);

  const exchange = useCallback(async (method: 'GET' | 'PUT', body?: Change) => {
    const controller = new AbortController();
    active.current = controller;
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
      const result = await request<Preferences>('/notifications/preferences', method, body, signal, {
        'X-Canevif-Account': accountId,
      });
      if (controller.signal.aborted) return;
      if (typeof result?.cardAssignments !== 'boolean') throw new Error('Invalid activity preferences'); // hors traduction : jamais montré
      setState({ phase: 'ready', cardAssignments: result.cardAssignments, choices: result.choices, saved: method === 'PUT' });
    } catch {
      if (controller.signal.aborted) return;
      setState({
        phase: 'error',
        message: method === 'GET' ? t('Les préférences d’activité sont indisponibles.') : t('L’enregistrement des préférences n’a pas été confirmé.'),
      });
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, [accountId, request]);

  useEffect(() => {
    setState({ phase: 'loading' });
    void exchange('GET');
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [exchange, readAttempt]);

  function change(next: Change) {
    if (state.phase !== 'ready' || active.current) return;
    // La case suit le geste ; la réponse du serveur, ou son échec, a le dernier mot.
    setState({ phase: 'saving', cardAssignments: 'kind' in next ? state.cardAssignments : next.cardAssignments,
      choices: 'kind' in next && state.choices ? { ...state.choices, [next.kind]: next.enabled } : state.choices });
    void exchange('PUT', next);
  }
  const save = (cardAssignments: boolean) => change({ cardAssignments });
  const choose = (kind: NotificationKind, enabled: boolean) => change({ kind, enabled });

  const retry = () => { setState({ phase: 'loading' }); setReadAttempt(value => value + 1); };
  return { state, save, choose, retry };
}

function AssignmentPreference(props: Props) {
  const { state, save, retry } = useAssignmentPreference(props);
  return <div className="inbox-assignment-preference">
    {(state.phase === 'ready' || state.phase === 'saving') && <label className="checkbox-field">
      <input type="checkbox" checked={state.cardAssignments} aria-disabled={state.phase === 'saving' || undefined}
        onChange={event => save(event.currentTarget.checked)}/>
      {t('Recevoir les attributions de cartes')}
    </label>}
    <p className="muted" role="status">
      {state.phase === 'loading' && t('Chargement des préférences…')}
      {state.phase === 'saving' && t('Enregistrement…')}
      {state.phase === 'ready' && state.saved && t('Préférences enregistrées.')}
    </p>
    {state.phase === 'error' && <div className="form-error" role="alert">
      <p>{state.message}</p>
      <button type="button" className="text-button" onClick={retry}>{t('Actualiser les préférences')}</button>
    </div>}
  </div>;
}

export default function InboxAssignmentPreferences({ accountId, request }: Props) {
  const [expanded, setExpanded] = useState(false);
  return <details className="inbox-assignment-preferences" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{t('Préférences d’activité')}</summary>
    {expanded && <AssignmentPreference key={accountId} accountId={accountId} request={request}/>}
  </details>;
}
