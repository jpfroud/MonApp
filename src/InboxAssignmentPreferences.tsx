import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiRequest } from './model';
import './inbox-assignment-preferences.css';

type Props = { accountId: string; request: ApiRequest };
type Preferences = { cardAssignments: boolean };
type PreferenceState =
  | { phase: 'loading' }
  | { phase: 'ready'; cardAssignments: boolean; saved: boolean }
  | { phase: 'saving'; cardAssignments: boolean }
  | { phase: 'error'; message: string };

/** Préférence « cartes attribuées », lue et changée sur le serveur ; partagée par la cloche et les réglages du compte. */
export function useAssignmentPreference({ accountId, request }: Props) {
  const [state, setState] = useState<PreferenceState>({ phase: 'loading' });
  const [readAttempt, setReadAttempt] = useState(0);
  const active = useRef<AbortController | null>(null);

  const exchange = useCallback(async (method: 'GET' | 'PUT', body?: Preferences) => {
    const controller = new AbortController();
    active.current = controller;
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
      const result = await request<Preferences>('/notifications/preferences', method, body, signal, {
        'X-MonApp-Account': accountId,
      });
      if (controller.signal.aborted) return;
      if (typeof result?.cardAssignments !== 'boolean') throw new Error('Invalid activity preferences');
      setState({ phase: 'ready', cardAssignments: result.cardAssignments, saved: method === 'PUT' });
    } catch {
      if (controller.signal.aborted) return;
      setState({
        phase: 'error',
        message: method === 'GET' ? 'Les préférences d’activité sont indisponibles.' : 'L’enregistrement des préférences n’a pas été confirmé.',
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

  function save(cardAssignments: boolean) {
    if (state.phase !== 'ready' || active.current) return;
    setState({ phase: 'saving', cardAssignments: state.cardAssignments });
    void exchange('PUT', { cardAssignments });
  }

  const retry = () => { setState({ phase: 'loading' }); setReadAttempt(value => value + 1); };
  return { state, save, retry };
}

function AssignmentPreference(props: Props) {
  const { state, save, retry } = useAssignmentPreference(props);
  return <div className="inbox-assignment-preference">
    {(state.phase === 'ready' || state.phase === 'saving') && <label className="checkbox-field">
      <input type="checkbox" checked={state.cardAssignments} aria-disabled={state.phase === 'saving' || undefined}
        onChange={event => save(event.currentTarget.checked)}/>
      Recevoir les attributions de cartes
    </label>}
    <p className="muted" role="status">
      {state.phase === 'loading' && 'Chargement des préférences…'}
      {state.phase === 'saving' && 'Enregistrement…'}
      {state.phase === 'ready' && state.saved && 'Préférences enregistrées.'}
    </p>
    {state.phase === 'error' && <div className="form-error" role="alert">
      <p>{state.message}</p>
      <button type="button" className="text-button" onClick={retry}>Actualiser les préférences</button>
    </div>}
  </div>;
}

export default function InboxAssignmentPreferences({ accountId, request }: Props) {
  const [expanded, setExpanded] = useState(false);
  return <details className="inbox-assignment-preferences" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Préférences d’activité</summary>
    {expanded && <AssignmentPreference key={accountId} accountId={accountId} request={request}/>}
  </details>;
}
