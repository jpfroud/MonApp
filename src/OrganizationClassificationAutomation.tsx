import { useCallback, useEffect, useId, useRef, useState } from 'react';
import SettingsBlock from './admin/shared';
import { plural, t } from './i18n/text.ts';

type Automation = { version: number; publishedVersion: number; enabled: boolean; draftEnabled: boolean | null };
type ReviewedVersions = { catalogVersion: number; discoveryVersion: number; scheduleVersion: number };
type Impact = ReviewedVersions & {
  version: number;
  scheduleEnabled: boolean;
  draftEnabled: boolean | null;
  /** Tableaux que la personne n’ouvre pas : comptés en bloc. */
  closed?: number;
  total: number;
  current: number;
  promotions: number;
  demotions: number;
  unchanged: number;
  pending: number;
};
type Props = {
  path: string;
  request: <T>(path: string, signal?: AbortSignal, method?: string, body?: unknown) => Promise<T>;
};
type Action =
  | { type: 'load' }
  | { type: 'save'; version: number; enabled: boolean }
  | { type: 'discard'; version: number }
  | { type: 'review'; version: number; enabled: boolean }
  | { type: 'publish'; impact: Impact };

const pendingMessages: Record<Action['type'], string> = {
  load: t('Chargement de la politique…'),
  save: t('Enregistrement du brouillon…'),
  discard: t('Abandon du brouillon…'),
  review: t('Calcul de l’impact de la publication…'),
  publish: t('Publication de la politique…'),
};
const countLabels = {
  total: t('Tableaux actifs'), current: t('Résultats à jour'), promotions: t('Niveau à relever'),
  demotions: t('Niveau à abaisser'), unchanged: t('Niveau inchangé'), pending: t('À analyser ou à actualiser'),
} as const;
const countKeys = Object.keys(countLabels) as (keyof typeof countLabels)[];
const nonnegative = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function reviewMatches(impact: Impact | undefined, version: number, enabled: boolean) {
  return impact?.version === version && impact.draftEnabled === enabled && typeof impact.scheduleEnabled === 'boolean'
    && [impact.catalogVersion, impact.discoveryVersion, impact.scheduleVersion, ...countKeys.map(key => impact[key])].every(nonnegative)
    && impact.total === impact.current + impact.pending && impact.current === impact.promotions + impact.demotions + impact.unchanged;
}

function AutomationSettings({ path, request }: Props) {
  const [automation, setAutomation] = useState<Automation>();
  const [choice, setChoice] = useState<boolean>();
  const [impact, setImpact] = useState<Impact>();
  const [activity, setActivity] = useState<Action['type'] | null>('load');
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'success'; message: string }>();
  const [conflict, setConflict] = useState(false);
  const currentRequest = useRef<AbortController | null>(null);
  const requestRef = useRef(request);
  requestRef.current = request;
  const reviewButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<'review' | 'cancel' | 'refresh' | null>(null);
  const reviewDescription = useId();

  const perform = useCallback(async (action: Action) => {
    if (currentRequest.current) return;
    const controller = new AbortController();
    currentRequest.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    setActivity(action.type);
    setFeedback(undefined);
    setImpact(undefined);
    try {
      if (action.type === 'review') {
        const { impact: next } = await requestRef.current<{ impact: Impact }>(`${path}-impact?version=${action.version}`, signal);
        signal.throwIfAborted();
        if (!reviewMatches(next, action.version, action.enabled)) throw new Error(t('L’aperçu reçu est illisible.'));
        focusAfter.current = 'cancel';
        setImpact(next);
        return;
      }
      const method = action.type === 'save' ? 'PUT' : action.type === 'discard' ? 'DELETE' : action.type === 'publish' ? 'POST' : 'GET';
      const body = action.type === 'save' ? { expectedVersion: action.version, enabled: action.enabled }
        : action.type === 'discard' ? { expectedVersion: action.version }
          : action.type === 'publish' ? { expectedVersion: action.impact.version, catalogVersion: action.impact.catalogVersion,
            discoveryVersion: action.impact.discoveryVersion, scheduleVersion: action.impact.scheduleVersion } : undefined;
      const { automation: next } = await requestRef.current<{ automation: Automation }>(path, signal, method, body);
      signal.throwIfAborted();
      if (!next || !nonnegative(next.version) || !nonnegative(next.publishedVersion) || next.publishedVersion > next.version
        || typeof next.enabled !== 'boolean' || (next.draftEnabled !== null && (typeof next.draftEnabled !== 'boolean' || next.draftEnabled === next.enabled))) {
        throw new Error(t('La politique reçue est illisible.'));
      }
      setAutomation(next);
      setConflict(false);
      if (action.type !== 'load') {
        setChoice(undefined);
        if (action.type === 'publish' || next.draftEnabled === null) {
          setFeedback({ kind: 'success', message: action.type === 'publish' ? t('Politique publiée.') : t('Brouillon abandonné.') });
        }
      }
      if (action.type === 'publish') focusAfter.current = 'refresh';
    } catch (failure) {
      if (controller.signal.aborted) return;
      const details = typeof failure === 'object' && failure !== null ? failure : undefined;
      const status = details && 'status' in details ? details.status : undefined;
      const code = details && 'code' in details ? details.code : undefined;
      const timedOut = signal.aborted || (failure instanceof Error && failure.name === 'TimeoutError');
      const uncertainWrite = timedOut && action.type !== 'load' && action.type !== 'review';
      const stale = code === 'automation_changed' || (status === 409 && !code);
      if (status === 401 || status === 403 || status === 404) {
        setAutomation(undefined);
        setChoice(undefined);
        setConflict(false);
      } else if (stale || uncertainWrite) {
        setConflict(true);
        if (action.type === 'review') setChoice(current => current ?? action.enabled);
        if (action.type === 'publish' && action.impact.draftEnabled !== null) {
          const { draftEnabled } = action.impact;
          setChoice(current => current ?? draftEnabled);
        }
      }
      if (action.type === 'review' || action.type === 'publish' || uncertainWrite) focusAfter.current = 'refresh';
      let message = failure instanceof Error && !(failure instanceof TypeError) ? failure.message : t('La politique est momentanément indisponible.');
      if (uncertainWrite) message = t('La demande a expiré. Actualisez la politique pour vérifier si elle a été enregistrée.');
      else if (timedOut) message = t('La demande a expiré. Réessayez.');
      else if (stale) message = t('Les réglages examinés ont changé. Actualisez la politique et examinez à nouveau l’impact.');
      else if (code === 'automation_schedule_required') message = t('Activez les analyses planifiées avant de poursuivre.');
      setFeedback({ kind: 'error', message });
    } finally {
      if (currentRequest.current === controller) {
        currentRequest.current = null;
        setActivity(null);
      }
    }
  }, [path]);

  useEffect(() => {
    void perform({ type: 'load' });
    return () => {
      currentRequest.current?.abort();
      currentRequest.current = null;
    };
  }, [perform]);

  useEffect(() => {
    if (activity || focusAfter.current === null) return;
    const target = focusAfter.current;
    focusAfter.current = null;
    if (target === 'cancel') {
      if (document.activeElement === document.body || document.activeElement === reviewButton.current) cancelButton.current?.focus();
    } else if (target === 'review') reviewButton.current?.focus();
    else if (document.activeElement === document.body) refreshButton.current?.focus();
  }, [activity, impact]);

  const enabled = automation?.draftEnabled ?? automation?.enabled;
  const edited = choice ?? enabled;
  const dirty = edited !== enabled;
  const draft = automation?.draftEnabled;
  const busy = activity !== null;
  const editingDisabled = busy || conflict || !!impact;
  const requiresSchedule = impact?.draftEnabled === true && !impact.scheduleEnabled;

  function cancelReview() {
    focusAfter.current = 'review';
    setImpact(undefined);
  }

  return <div className="workspace-details-content" aria-busy={busy}>
    <p className="workspace-help">{t('Après activation, les analyses planifiées peuvent relever ou abaisser le niveau d’un tableau selon son contenu et les règles publiées. Le niveau défini manuellement reste le minimum.')}</p>
    <p className="workspace-help">{t('La désactivation laisse en place le dernier niveau attribué.')}</p>
    {automation && <p className="workspace-help" role="status">
      <strong>{automation.enabled ? t('Politique publiée activée.') : t('Politique publiée désactivée.')}</strong>
      {draft != null && <span> {draft ? t('Brouillon d’activation enregistré.') : t('Brouillon de désactivation enregistré.')}</span>}
    </p>}
    {activity && <p className="workspace-help" role="status">{pendingMessages[activity]}</p>}
    {feedback && <p className={feedback.kind === 'error' ? 'workspace-error' : 'workspace-help'}
      role={feedback.kind === 'error' ? 'alert' : 'status'}>{feedback.message}</p>}
    {automation && <>
      <div className="workspace-form">
        <label>{t('Politique à préparer')}
          <select value={edited ? 'enabled' : 'disabled'} disabled={editingDisabled} onChange={event => setChoice(event.target.value === 'enabled')}>
            <option value="disabled">{t('Désactivée')}</option>
            <option value="enabled">{t('Activée')}</option>
          </select>
        </label>
      </div>
      <div className="workspace-actions">
        <button type="button" className="button button-secondary" disabled={!dirty || editingDisabled}
          onClick={() => edited !== undefined && void perform({ type: 'save', version: automation.version, enabled: edited })}>{t('Enregistrer le brouillon')}</button>
        {draft != null && <>
          <button type="button" className="text-button" disabled={editingDisabled}
            onClick={() => void perform({ type: 'discard', version: automation.version })}>{t('Abandonner le brouillon')}</button>
          <button ref={reviewButton} type="button" className="button button-primary" disabled={dirty || editingDisabled}
            onClick={() => void perform({ type: 'review', version: automation.version, enabled: draft })}>{t('Examiner l’impact de la publication')}</button>
        </>}
      </div>
    </>}
    <button ref={refreshButton} type="button" className="text-button" disabled={busy || !!impact}
      onClick={() => void perform({ type: 'load' })}>{t('Actualiser la politique')}</button>
    {impact && <div className="workspace-confirmation" role="group" aria-label={t('Impact de la classification automatique')} aria-describedby={reviewDescription}
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy) {
          event.stopPropagation();
          event.preventDefault();
          cancelReview();
        }
      }}>
      <p id={reviewDescription}>{impact.draftEnabled ? t('Estimation selon les résultats planifiés à jour. Les autres tableaux seront évalués lors de leur analyse.')
        : t('Après désactivation, les tableaux conserveront leur dernier niveau attribué.')}</p>
      <div className="classification-impact">
        <table aria-label={t('Tableaux concernés')}>
          <tbody>{countKeys.map(key => <tr key={key}><th scope="row">{countLabels[key]}</th><td>{impact[key]}</td></tr>)}</tbody>
        </table>
      </div>
      {!!impact.closed && <p className="workspace-help">{plural(impact.closed, '{count} tableau que vous n’ouvrez pas n’est pas compté : son analyse reste entre les personnes qui l’ouvrent.', '{count} tableaux que vous n’ouvrez pas ne sont pas comptés : leur analyse reste entre les personnes qui les ouvrent.', { count: impact.closed })}</p>}
      {requiresSchedule && <p className="workspace-error" role="alert">{t('Activez les analyses planifiées avant de publier.')}</p>}
      <div className="workspace-actions">
        <button ref={cancelButton} type="button" className="button button-secondary" onClick={cancelReview}>{t('Annuler')}</button>
        <button type="button" className="button button-primary" disabled={busy || conflict || requiresSchedule}
          onClick={() => void perform({ type: 'publish', impact })}>{t('Confirmer la publication')}</button>
      </div>
    </div>}
  </div>;
}

export default function OrganizationClassificationAutomation(props: Props) {
  return <SettingsBlock title={t('Classification automatique')} className="organization-classification-automation">
    <AutomationSettings key={props.path} {...props}/>
  </SettingsBlock>;
}
