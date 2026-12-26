import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { classificationColors, type ClassificationLabel } from './board-classification';
import { locale, plural, t } from './i18n/text.ts';

type Level = Pick<ClassificationLabel, 'id' | 'name' | 'color'>;
type Status = 'current' | 'stale' | 'pending';
type ReportRow = {
  id: string;
  name: string;
  classification: Level | null;
  analyzedAt: string | null;
  status: Status;
  matchedRules: number | null;
  matchedObjects: number | null;
};
type Report = { scheduleEnabled: boolean; levels: Level[]; rows: ReportRow[] };
type Filters = { q: string; status: 'all' | Status; matches: 'all' | 'present' | 'none'; level: string };
type Props = {
  path: string;
  request: <T>(path: string, signal?: AbortSignal, method?: string, body?: unknown) => Promise<T>;
};

const allFilters: Filters = { q: '', status: 'all', matches: 'all', level: '' };
const unclassified = '~unclassified';
const statusLabels: Record<Status, string> = { current: t('À jour'), stale: t('Périmée'), pending: t('En attente') };
const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function levelIsValid(level: Level) {
  return level && typeof level.id === 'string' && typeof level.name === 'string' && classificationColors.includes(level.color);
}

function readReport(report: Report | undefined) {
  if (!report || typeof report.scheduleEnabled !== 'boolean' || !Array.isArray(report.levels) || report.levels.length > 30
    || !report.levels.every(levelIsValid) || !Array.isArray(report.rows) || report.rows.length > 200
    || !report.rows.every(row => row && typeof row.id === 'string' && typeof row.name === 'string' && Object.hasOwn(statusLabels, row.status)
      && (row.classification === null || levelIsValid(row.classification))
      && (row.analyzedAt === null || (typeof row.analyzedAt === 'string' && Number.isFinite(Date.parse(row.analyzedAt))))
      && (row.status !== 'current' || (count(row.matchedRules) && count(row.matchedObjects))))) {
    throw new Error(t('Le rapport reçu est illisible.'));
  }
  return report;
}

function query(filters: Filters) {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.status !== 'all') params.set('status', filters.status);
  if (filters.matches !== 'all') params.set('matches', filters.matches);
  if (filters.level) params.set('level', filters.level);
  return params.size ? `?${params}` : '';
}

function DiscoveryReport({ path, request }: Props) {
  const [draft, setDraft] = useState(allFilters);
  const [applied, setApplied] = useState(allFilters);
  const [report, setReport] = useState<Report>();
  const [levels, setLevels] = useState<Level[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const currentRequest = useRef<AbortController | null>(null);
  const requestRef = useRef(request);
  requestRef.current = request;

  const load = useCallback(async (filters: Filters) => {
    currentRequest.current?.abort();
    const controller = new AbortController();
    currentRequest.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    setReport(undefined);
    setError('');
    setLoading(true);
    setApplied(filters);
    try {
      const { report: value } = await requestRef.current<{ report: Report }>(`${path}${query(filters)}`, signal);
      signal.throwIfAborted();
      const next = readReport(value);
      setLevels(next.levels);
      setReport(next);
    } catch (failure) {
      if (controller.signal.aborted) return;
      const status = typeof failure === 'object' && failure !== null && 'status' in failure ? failure.status : undefined;
      if (status === 401 || status === 403 || status === 404) {
        setDraft(allFilters);
        setApplied(allFilters);
        setLevels([]);
      }
      const timedOut = signal.aborted || (failure instanceof Error && failure.name === 'TimeoutError');
      setError(timedOut ? t('La demande a expiré. Actualisez le rapport pour réessayer.')
        : failure instanceof Error && !(failure instanceof TypeError) ? failure.message : t('Le rapport est momentanément indisponible.'));
    } finally {
      if (currentRequest.current === controller) {
        currentRequest.current = null;
        setLoading(false);
      }
    }
  }, [path]);

  useEffect(() => {
    void load(allFilters);
    return () => {
      currentRequest.current?.abort();
      currentRequest.current = null;
    };
  }, [load]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void load({ ...draft, q: draft.q.trim() });
  }

  const retiredLevel = draft.level && draft.level !== unclassified && !levels.some(level => level.id === draft.level);
  return <div className="workspace-details-content" aria-busy={loading}>
    <form className="workspace-details-content" aria-label={t('Filtres du rapport de détection')} onSubmit={submit}>
      <div className="workspace-form">
        <label>{t('Nom du tableau')}<input name="q" type="search" maxLength={80} value={draft.q}
          onChange={event => setDraft({ ...draft, q: event.target.value })}/></label>
        <label>{t('État de l’analyse')}<select name="status" value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value as Filters['status'] })}>
          <option value="all">{t('Tous les états')}</option>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>{t('Correspondances')}<select name="matches" value={draft.matches} onChange={event => setDraft({ ...draft, matches: event.target.value as Filters['matches'] })}>
          <option value="all">{t('Tous les résultats')}</option>
          <option value="present">{t('Avec correspondance')}</option>
          <option value="none">{t('Sans correspondance')}</option>
        </select></label>
        <label>{t('Niveau de classification')}<select name="level" value={draft.level} onChange={event => setDraft({ ...draft, level: event.target.value })}>
          <option value="">{t('Tous les niveaux')}</option>
          <option value={unclassified}>{t('Non classifié')}</option>
          {levels.map(level => <option key={level.id} value={level.id}>{level.name}</option>)}
          {retiredLevel && <option value={draft.level}>{t('Niveau sélectionné indisponible')}</option>}
        </select></label>
      </div>
      {draft.matches !== 'all' && <p className="workspace-help">{t('Le filtre de correspondances utilise les résultats à jour.')}</p>}
      <div className="workspace-actions">
        <button type="submit" className="button button-primary">{t('Appliquer les filtres')}</button>
        <button type="button" className="button button-secondary" onClick={() => void load(applied)}>{t('Actualiser le rapport')}</button>
      </div>
    </form>
    {loading && <p className="workspace-help" role="status">{t('Chargement du rapport…')}</p>}
    {error && <p className="workspace-error" role="alert">{error}</p>}
    {report && <>
      {!report.scheduleEnabled && <p className="workspace-help">{t('Les analyses planifiées sont désactivées.')}</p>}
      <p className="workspace-help" role="status">{report.rows.length === 0 ? t('Aucun tableau pour ces filtres.')
        : plural(report.rows.length, '1 tableau', '{count} tableaux', { count: report.rows.length })}</p>
      {report.rows.length > 0 && <div className="classification-impact classification-impact-scroll" tabIndex={0}
        role="region" aria-label={t('Résultats de la détection')}>
        <table aria-label={t('Rapport de détection')}>
          <thead><tr><th scope="col">{t('Tableau')}</th><th scope="col">{t('Classification')}</th><th scope="col">{t('Analyse')}</th>
            <th scope="col">{t('Dernière analyse (UTC)')}</th><th scope="col">{t('Règles correspondantes')}</th><th scope="col">{t('Objets correspondants')}</th></tr></thead>
          <tbody>{report.rows.map(row => <tr key={row.id}>
            <th scope="row"><a href={`/?board=${encodeURIComponent(row.id)}`}>{row.name}</a></th>
            <td>{row.classification ? <span className="board-classification" data-color={row.classification.color}>{row.classification.name}</span> : t('Non classifié')}</td>
            <td>{statusLabels[row.status]}</td>
            <td>{row.analyzedAt ? <time dateTime={row.analyzedAt}>{date.format(new Date(row.analyzedAt))}</time> : '—'}</td>
            <td>{row.status === 'current' ? row.matchedRules : '—'}</td>
            <td>{row.status === 'current' ? row.matchedObjects : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </>}
  </div>;
}

export default function OrganizationDiscoveryReport(props: Props) {
  const [open, setOpen] = useState(false);
  return <details className="workspace-details organization-discovery-report" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t('Rapport de détection')}</summary>
    {open && <DiscoveryReport key={props.path} {...props}/>}
  </details>;
}
