import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { t } from './i18n/text.ts';

type Schedule = { version: number; enabled: boolean; intervalMinutes: number };
type Props = {
  path: string;
  request: <T>(path: string, signal?: AbortSignal, method?: string, body?: unknown) => Promise<T>;
};

function ScheduleSettings({ path, request }: Props) {
  const [schedule, setSchedule] = useState<Schedule>();
  const [proposal, setProposal] = useState<boolean>();
  const [activity, setActivity] = useState<'load' | 'save' | null>('load');
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const active = useRef<AbortController | null>(null);
  const requestRef = useRef(request);
  requestRef.current = request;
  const changeButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const confirmationHint = useId();

  const perform = useCallback(async (change?: { expectedVersion: number; enabled: boolean }) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setActivity(change ? 'save' : 'load');
    setError('');
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    try {
      const { schedule: next } = await requestRef.current<{ schedule: Schedule }>(path, signal, change ? 'PUT' : 'GET', change);
      signal.throwIfAborted();
      if (!next || !Number.isSafeInteger(next.version) || next.version < 0 || typeof next.enabled !== 'boolean'
        || !Number.isSafeInteger(next.intervalMinutes) || next.intervalMinutes < 1) {
        throw new Error(t('La planification reçue est illisible.'));
      }
      setSchedule(next);
      setConflict(false);
      setProposal(current => current === next.enabled ? undefined : current);
    } catch (failure) {
      if (controller.signal.aborted) return;
      const status = typeof failure === 'object' && failure !== null && 'status' in failure ? failure.status : undefined;
      if (status === 401 || status === 403 || status === 404) {
        setSchedule(undefined);
        setProposal(undefined);
        setConflict(false);
      } else if (status === 409) {
        setConflict(true);
      }
      setError(status === 409 ? t('La planification a changé. Actualisez-la avant de confirmer.')
        : failure instanceof Error && !(failure instanceof TypeError) && !signal.aborted ? failure.message
          : t('La planification est momentanément indisponible.'));
    } finally {
      if (active.current === controller) {
        active.current = null;
        setActivity(null);
      }
    }
  }, [path]);

  useEffect(() => {
    void perform();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [perform]);

  useEffect(() => {
    if (activity) return;
    if (proposal !== undefined) cancelButton.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      changeButton.current?.focus();
    }
  }, [activity, proposal]);

  const confirmation = proposal ? t('Confirmer l’activation') : t('Confirmer la désactivation');
  return <div className="workspace-details-content" aria-busy={activity !== null}>
    <p className="workspace-help">{t('Les analyses concernent les tableaux actifs de cette organisation. Leur application au classement dépend de la politique de classification automatique.')}</p>
    <p className="workspace-help">{t('Le propriétaire de l’organisation peut consulter le résultat s’il a le droit de modifier le tableau.')}</p>
    {schedule && <p className="workspace-help" role="status">
      <strong>{schedule.enabled ? t('Planification activée.') : t('Planification désactivée.')}</strong>
      {schedule.enabled && <span>{' '}{t('Une analyse est prévue toutes les {count} minutes.', { count: schedule.intervalMinutes })}</span>}
    </p>}
    {activity && <p className="workspace-help" role="status">{activity === 'save' ? t('Enregistrement de la planification…') : t('Chargement de la planification…')}</p>}
    {error && <p className="workspace-error" role="alert">{error}</p>}
    <div className="workspace-actions">
      {schedule && <button ref={changeButton} className="button button-secondary" type="button"
        disabled={activity !== null || proposal !== undefined || conflict} onClick={() => {
          restoreFocus.current = true;
          setProposal(!schedule.enabled);
        }}>{schedule.enabled ? t('Désactiver les analyses planifiées') : t('Activer les analyses planifiées')}</button>}
      <button type="button" className="text-button" disabled={activity !== null} onClick={() => void perform()}>{t('Actualiser la planification')}</button>
    </div>
    {schedule && proposal !== undefined && <div className="workspace-confirmation" role="group" aria-label={confirmation} aria-describedby={confirmationHint}
      onKeyDown={event => {
        if (event.key === 'Escape' && !activity) { event.stopPropagation(); setProposal(undefined); }
      }}>
      <p id={confirmationHint}>{proposal ? t('Prévoir une analyse toutes les {count} minutes pour les tableaux actifs ?', { count: schedule.intervalMinutes })
        : t('Arrêter les prochaines analyses planifiées ?')}</p>
      <div className="workspace-actions">
        <button ref={cancelButton} className="button button-secondary" type="button" disabled={activity !== null}
          onClick={() => setProposal(undefined)}>{t('Annuler')}</button>
        <button className="button button-primary" type="button" disabled={activity !== null || conflict}
          onClick={() => void perform({ expectedVersion: schedule.version, enabled: proposal })}>{confirmation}</button>
      </div>
    </div>}
  </div>;
}

export default function OrganizationDiscoverySchedule(props: Props) {
  const [visited, setVisited] = useState(false);
  return <details className="workspace-details organization-discovery-schedule" onToggle={event => {
    if (event.currentTarget.open) setVisited(true);
  }}>
    <summary>{t('Analyses planifiées')}</summary>
    {visited && <ScheduleSettings key={props.path} {...props}/>}
  </details>;
}
