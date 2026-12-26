import { useEffect, useRef, useState } from 'react';
import type { BoardClassification, ClassificationLabel } from './board-classification';
import { locale, plural, t, tc } from './i18n/text.ts';
import { rich } from './i18n/rich';

export type ClassificationChange = { expectedVersion: number; catalogVersion: number; labelId: string | null; reason?: string };
type BoardDiscoverySuggestion = Pick<ClassificationLabel, 'id' | 'name' | 'color'> & {
  rank: number; currentRank: number | null; catalogVersion: number; boardRevision: number;
};
export type BoardDiscoveryResult = { version: number; matchedRules: number; matchedObjects: number; suggestion?: BoardDiscoverySuggestion };
export type ScheduledBoardDiscovery = {
  checkedAt: string; boardRevision: number; catalogVersion: number; current: boolean; result: BoardDiscoveryResult;
};
export type BoardClassificationView = { classification: BoardClassification; canAnalyzeDiscovery?: true };

interface Props {
  load: (signal: AbortSignal) => Promise<BoardClassificationView>;
  save: (input: ClassificationChange, signal: AbortSignal) => Promise<void>;
  scan: (signal: AbortSignal) => Promise<BoardDiscoveryResult>;
  loadScheduled: (signal: AbortSignal) => Promise<ScheduledBoardDiscovery | null>;
  scanScope?: string | null;
  revision: number;
  boardRevision: number;
  editorRole: boolean;
  canWrite: boolean;
  canLiftReplicationRestriction: boolean;
  onClose: () => void;
}

function statusOf(error: unknown) {
  return error !== null && typeof error === 'object' && 'status' in error ? error.status : undefined;
}

function DiscoveryCounts({ result }: { result: BoardDiscoveryResult }) {
  return <span>
    {plural(result.matchedRules, '1 règle correspondante', '{count} règles correspondantes', { count: result.matchedRules })}
    {' · '}{plural(result.matchedObjects, '1 objet concerné', '{count} objets concernés', { count: result.matchedObjects })}
  </span>;
}

function DiscoveryMinimum({ suggestion }: { suggestion: BoardDiscoverySuggestion | undefined }) {
  if (!suggestion) return null;
  return <>
    <p><strong>{t('Niveau minimal conseillé')}</strong>{' '}
      <span className="board-classification" data-color={suggestion.color}>{suggestion.name}</span>
    </p>
    <p className="field-hint">{(suggestion.currentRank ?? 0) >= suggestion.rank
      ? t('Lors de l’analyse, le niveau du tableau atteignait déjà ce minimum.')
      : t('Lors de l’analyse, le niveau du tableau était inférieur à ce minimum.')}</p>
  </>;
}

function BoardDiscoveryScan({ disabled, scan }: {
  disabled: boolean;
  scan: (signal: AbortSignal) => Promise<BoardDiscoveryResult>;
}) {
  const [result, setResult] = useState<BoardDiscoveryResult>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!disabled) return;
    active.current?.abort();
    active.current = null;
    setPending(false);
    setResult(undefined);
    setError('');
  }, [disabled]);

  async function analyse() {
    if (disabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setResult(undefined);
    setError('');
    try {
      const current = await scan(AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]));
      if (!controller.signal.aborted) setResult(current);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : t('L’analyse du tableau est indisponible.'));
    } finally {
      if (active.current === controller && !controller.signal.aborted) {
        active.current = null;
        setPending(false);
      }
    }
  }

  return <div className="board-classification-explanation">
    <p>{t('Vérifiez les textes enregistrés avec les règles de détection de l’organisation.')}</p>
    <button className="button button-secondary" type="button" disabled={disabled || pending} onClick={() => void analyse()}>
      {pending ? t('Analyse en cours…') : tc('classification', 'Analyser le tableau')}
    </button>
    {error && <p className="form-error" role="alert">{error}</p>}
    {result && <div role="status">
      <p>{t('Dernière analyse')}{' · '}<DiscoveryCounts result={result}/></p>
      <DiscoveryMinimum suggestion={result.suggestion}/>
    </div>}
  </div>;
}

const scheduleDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });

function BoardScheduledDiscovery({ disabled, load, boardRevision, catalogVersion }: {
  disabled: boolean;
  load: Props['loadScheduled'];
  boardRevision: number;
  catalogVersion: number | undefined;
}) {
  const [scheduled, setScheduled] = useState<ScheduledBoardDiscovery | null>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!disabled) return;
    active.current?.abort();
    active.current = null;
    setPending(false);
    setScheduled(undefined);
    setError('');
  }, [disabled]);

  async function refresh() {
    if (disabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setScheduled(undefined);
    setError('');
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    try {
      const next = await load(signal);
      signal.throwIfAborted();
      if (next && !Number.isFinite(Date.parse(next.checkedAt))) throw new Error(t('La date de l’analyse est illisible.'));
      setScheduled(next);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : t('Le résultat planifié est indisponible.'));
    } finally {
      if (active.current === controller && !controller.signal.aborted) {
        active.current = null;
        setPending(false);
      }
    }
  }

  const stale = scheduled && (!scheduled.current || scheduled.boardRevision !== boardRevision
    || (catalogVersion !== undefined && scheduled.catalogVersion !== catalogVersion));
  return <section className="board-classification-explanation" aria-label={t('Dernière analyse planifiée')}>
    <h3>{t('Dernière analyse planifiée')}</h3>
    <div className="dialog-actions">
      <button className="button button-secondary" type="button" disabled={disabled || pending}
        onClick={() => void refresh()}>{t('Actualiser le résultat planifié')}</button>
    </div>
    {pending && <p role="status">{t('Chargement de l’analyse planifiée…')}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {!disabled && scheduled === null && <p role="status">{t('Aucune analyse planifiée enregistrée.')}</p>}
    {!disabled && scheduled && <div role="status">
      <p><time dateTime={scheduled.checkedAt}>{scheduleDate.format(new Date(scheduled.checkedAt))}</time>
        {' · '}<DiscoveryCounts result={scheduled.result}/>
      </p>
      {stale && <p className="field-hint">{t('Ce résultat ne reflète peut-être plus l’état actuel du tableau.')}</p>}
      <DiscoveryMinimum suggestion={scheduled.result.suggestion}/>
    </div>}
  </section>;
}

export default function BoardClassificationDialog({ load, save, scan, loadScheduled, scanScope, revision, boardRevision, editorRole, canWrite, canLiftReplicationRestriction, onClose }: Props) {
  const [view, setView] = useState<BoardClassificationView>();
  const [draft, setDraft] = useState<{ labelId: string | null; reason: string }>();
  const [observed, setObserved] = useState<{ revision: number; retry: number }>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(false);
  const saveController = useRef<AbortController | null>(null);

  const classification = view?.classification;
  const edits = editorRole ? draft : undefined;
  const labelId = edits ? edits.labelId : classification?.labelId ?? null;
  const reason = edits?.reason ?? '';
  const newRevision = observed?.revision !== revision;
  const refreshRequested = (observed?.retry ?? 0) !== retry;
  const editedWhileStale = Boolean(edits && newRevision);
  const loading = !busy && (refreshRequested || (newRevision && !edits));

  useEffect(() => {
    if (!editorRole) setDraft(undefined);
  }, [editorRole]);

  useEffect(() => () => saveController.current?.abort(), []);

  useEffect(() => {
    if (!loading) return;
    const controller = new AbortController();
    setError('');
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    void load(signal).then(current => {
      if (controller.signal.aborted) return;
      setView(current);
      setDraft(undefined);
      setReload(false);
    }).catch(failure => {
      if (controller.signal.aborted) return;
      if ([401, 403, 404].some(status => status === statusOf(failure))) {
        setView(undefined);
        setDraft(undefined);
      }
      setError(failure instanceof Error ? failure.message : t('La classification est indisponible.'));
      setReload(true);
    }).finally(() => {
      if (!controller.signal.aborted) setObserved({ revision, retry });
    });
    return () => controller.abort();
  }, [load, loading, revision, retry]);

  const current = classification?.labels.findIndex(label => label.id === classification.labelId) ?? -1;
  const next = classification?.labels.findIndex(label => label.id === labelId) ?? -1;
  const selected = classification?.labels[next];
  const automatic = classification?.automatic;
  const floor = automatic && classification?.labels.find(label => label.id === automatic.baseLabelId);
  const retainingAutomaticLevel = Boolean(automatic && labelId === classification?.labelId);
  const lowersLevel = next < current;
  const needsReason = lowersLevel || Boolean(automatic?.restrictReplication && !selected?.restrictReplication);
  const restrictionProtected = !canLiftReplicationRestriction && Boolean(classification?.labels[current]?.restrictReplication || automatic?.restrictReplication);
  const editDisabled = !canWrite || busy || loading || reload || editedWhileStale;
  const canSave = !editDisabled && classification && (labelId !== classification.labelId || retainingAutomaticLevel) && (!needsReason || !!reason.trim())
    && (!restrictionProtected || selected?.restrictReplication);

  async function submit() {
    if (!canSave || !classification || saveController.current) return;
    const controller = new AbortController();
    saveController.current = controller;
    setBusy(true);
    setError('');
    try {
      await save({ expectedVersion: classification.version, catalogVersion: classification.catalogVersion, labelId,
        ...(needsReason && { reason: reason.trim() }) }, AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]));
      if (!controller.signal.aborted) onClose();
    } catch (failure) {
      if (controller.signal.aborted) return;
      const status = statusOf(failure);
      if (status === 401 || status === 403 || status === 404) {
        setView(undefined);
        setDraft(undefined);
        setReload(true);
      }
      setError(failure instanceof Error ? failure.message : t('La classification n’a pas pu être enregistrée.'));
      if (status === 409) setReload(true);
    } finally {
      saveController.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <><form className="stack-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
    {loading && <p className="field-hint" role="status">{classification ? t('Actualisation des niveaux…') : t('Chargement des niveaux…')}</p>}
    {editedWhileStale && !busy && !loading && <p className="field-hint" role="status">{t('La classification a changé. Actualisez pour repartir du niveau en vigueur.')}</p>}
    {classification && classification.labels.length === 0 && <p className="dialog-subtitle">
      {t('Le catalogue de l’organisation apparaîtra ici après sa publication.')}
    </p>}
    {!!classification?.labels.length && <>
      {automatic && <p className="field-hint">{rich('Niveau appliqué automatiquement. Niveau de départ {name}.', { name: <strong>{floor?.name ?? t('Non classifié')}</strong> })}</p>}
      <label>{t('Niveau')}<select value={labelId ?? ''} disabled={editDisabled} onChange={event => {
        const value = event.currentTarget.value || null;
        setDraft(value === classification?.labelId ? undefined : { labelId: value, reason });
      }}>
        <option value="" disabled={restrictionProtected}>{t('Non classifié')}</option>
        {classification.labels.map(label => <option key={label.id} value={label.id}
          disabled={restrictionProtected && !label.restrictReplication}>{label.name}</option>)}
      </select></label>
      {editorRole && restrictionProtected && <p className="field-hint">{t('Le propriétaire peut choisir un niveau qui lève la restriction de réplication.')}</p>}
      {selected && <div className="board-classification-explanation">
        <span className="board-classification" data-color={selected.color}>{selected.name}</span>
        {selected.description && <p>{selected.description}</p>}
        {selected.guidelineUrl && <a href={selected.guidelineUrl} target="_blank" rel="noopener noreferrer">{t('Consulter le guide')}</a>}
      </div>}
      {needsReason && <label>{lowersLevel ? t('Motif de l’abaissement') : t('Motif de la levée de la restriction')}<textarea rows={3} maxLength={240} required value={reason} disabled={editDisabled}
        onChange={event => setDraft({ labelId, reason: event.currentTarget.value })}/></label>}
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      {(reload || editedWhileStale) && <button type="button" className="button button-secondary" disabled={busy || loading}
        onClick={() => setRetry(value => value + 1)}>{t('Actualiser les niveaux')}</button>}
      <button type="button" className="button button-secondary" disabled={busy} onClick={onClose}>{t('Fermer')}</button>
    {!!classification?.labels.length && <button className="button button-primary" disabled={!canSave}>{busy ? t('Enregistrement…')
      : retainingAutomaticLevel ? t('Choisir ce niveau manuellement') : t('Enregistrer le niveau')}</button>}
    </div>
  </form>
    {editorRole && view?.canAnalyzeDiscovery && <>
      <BoardDiscoveryScan key={`manual:${scanScope ?? ''}:${revision}`} disabled={!canWrite || !scanScope} scan={scan}/>
      <BoardScheduledDiscovery key={`scheduled:${scanScope ?? ''}:${revision}`} disabled={!canWrite || !scanScope} load={loadScheduled}
        boardRevision={boardRevision} catalogVersion={classification?.catalogVersion}/>
    </>}
  </>;
}
