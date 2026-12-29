import { readName } from '../visitor/visitor-names';
import { ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, BoardObject } from '../model';
import { Avatar, Icon } from '../ui';
import { readableText } from '../object-text';
import { objectKindLabels, type ObjectKind } from '../object-kinds';
import { activityAction, activityBatches, activityDays, batchAction, type ActivityEntry, type ActivityRow } from './activity-days';
import { activityAuthors, describedObjects, filterActivity, joinPages, type ActivityPage } from './activity-filters';
import ObjectThumb from './ObjectThumb';
import './activity-log.css';
import { locale, plural, t } from '../i18n/text.ts';

const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
// Sous un filtre, la suite se charge d’elle-même jusqu’à montrer quelques lignes, sans relire tout un long journal.
const enoughRows = 10;
const automaticPages = 10;
const unavailable = t('Le journal est momentanément indisponible.');

/** Objets récupérés d’un même clic : ils partagent leur rang dans l’historique d’annulation. */
export type RecoveryBatch = { order?: number };
/** Un membre garde son nom, même s’il ressemble à celui d’un visiteur. */
const authorShown = (userId: string | null, name: string) => userId === 'private-workshop' ? t('Participant anonyme') : userId ? name : readName(name);
type Log = { entries: ActivityEntry[]; more: boolean; expanded: boolean };

/** Journal d’activité : qui a fait quoi, quand ; un clic mène à l’objet, une suppression récente se récupère. */
export default function ActivityLog({ boardId, accountId, revision, objects, covered, describe, request, canRecover, openObject, recoverObject, report }: {
  boardId: string;
  accountId: string;
  revision: number;
  objects: readonly BoardObject[];
  /** Étapes masquées du plan et leur contenu : ils ne se lisent pas non plus dans le journal. */
  covered: ReadonlySet<string>;
  describe: (object: BoardObject) => string;
  request: ApiRequest;
  canRecover: boolean;
  openObject: (id: string) => boolean;
  recoverObject: (entry: ActivityEntry, operationId: string, together?: RecoveryBatch) => Promise<void>;
  report: (message: string) => void;
}) {
  const [log, setLog] = useState<Log>();
  const [error, setError] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [filter, setFilter] = useState<'recent' | 'deleted'>('recent');
  const [author, setAuthor] = useState('');
  const [kind, setKind] = useState<ObjectKind | ''>('');
  const [loadingMore, setLoadingMore] = useState(false);
  const loading = useRef<AbortController | null>(null);
  const automatic = useRef(0);
  /** Lots dépliés, connus par une de leurs révisions : un lot grandit par le haut, et par le bas avec « Afficher la suite ». */
  const [unfolded, setUnfolded] = useState<ReadonlySet<number>>(new Set());
  const [updateList, setUpdateList] = useState(0);
  const [recovering, setRecovering] = useState(false);
  const pendingRecovery = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const retries = useRef(new Map<number, string>());
  const lookup = useMemo(() => new Map(objects.map(object => [object.id, object])), [objects]);
  const deletedOnly = canRecover && filter === 'deleted';
  const entries = log?.entries;
  const known = useMemo(() => describedObjects(entries ?? []), [entries]);
  const authors = useMemo(() => activityAuthors(entries ?? []), [entries]);
  const filtered = Boolean(author || kind);
  const shown = useMemo(() => entries && filterActivity(entries, { author, kind },
    // Le type d’un contenu masqué ne se devine pas non plus par le filtre.
    id => covered.has(id) ? undefined : lookup.get(id) ?? known.get(id)), [author, covered, entries, kind, known, lookup]);
  const days = useMemo(() => shown && activityDays(shown), [shown]);
  const rows = days?.reduce((total, day) => total + day.rows.length, 0) ?? 0;

  useEffect(() => {
    let active = true;
    let timer: number;
    async function refresh() {
      try {
        const page = await request<ActivityPage>(`/boards/${encodeURIComponent(boardId)}/history${deletedOnly ? '?kind=deleted' : ''}`,
          'GET', undefined, undefined, { 'X-Canevif-Account': accountId });
        // Une suite en route garde son point de départ : la relecture attend le tour d’après.
        if (active && !loading.current) {
          setLog(previous => {
            const joined = previous?.expanded ? joinPages(page, previous.entries) : undefined;
            return joined ? { entries: joined, more: previous!.more, expanded: true } : { entries: page.history, more: page.more === true, expanded: false };
          });
          setError('');
        }
      } catch (failure) { if (active) setError(errorText(failure, unavailable)); }
      if (active) timer = window.setTimeout(refresh, 2000);
    }
    void refresh();
    return () => { active = false; window.clearTimeout(timer); };
  }, [accountId, boardId, deletedOnly, request, updateList]);

  // Changer de liste, de tableau ou de compte abandonne la suite demandée pour la précédente.
  useEffect(() => () => {
    loading.current?.abort();
    loading.current = null;
    setLoadingMore(false);
  }, [accountId, boardId, deletedOnly]);

  const last = log?.more ? log.entries.at(-1)?.revision : undefined;
  const loadMore = useCallback(async () => {
    if (loading.current || last === undefined) return;
    const controller = new AbortController();
    loading.current = controller;
    setLoadingMore(true);
    try {
      const page = await request<ActivityPage>(`/boards/${encodeURIComponent(boardId)}/history?before=${last}`,
        'GET', undefined, controller.signal, { 'X-Canevif-Account': accountId });
      if (controller.signal.aborted) return;
      setLog(previous => previous?.entries.at(-1)?.revision !== last ? previous
        : { entries: [...previous.entries, ...page.history], more: page.more === true, expanded: true });
      setError('');
    } catch (failure) { if (!controller.signal.aborted) { automatic.current = automaticPages; setError(errorText(failure, unavailable)); } }
    finally {
      if (loading.current === controller) {
        loading.current = null;
        setLoadingMore(false);
      }
    }
  }, [accountId, boardId, last, request]);

  useEffect(() => { automatic.current = 0; }, [author, kind]);
  useEffect(() => {
    if (!filtered || rows >= enoughRows || last === undefined || automatic.current >= automaticPages) return;
    automatic.current++;
    void loadMore();
  }, [filtered, last, loadMore, rows]);

  /** Récupère ces objets l’un après l’autre, le dernier supprimé d’abord. Un objet déjà récupéré ailleurs n’arrête pas les autres. */
  async function recover(recoverable: readonly ActivityEntry[], keepFocus: HTMLElement | null | undefined) {
    if (!canRecover || pendingRecovery.current) return;
    // Le bouton va disparaître : le clavier garde sa place dans le volet.
    keepFocus?.focus({ preventScroll: true });
    const together: RecoveryBatch | undefined = recoverable.length > 1 ? {} : undefined;
    let done = 0;
    pendingRecovery.current = true;
    setRecovering(true);
    setRecoveryError('');
    try {
      for (const entry of recoverable) {
        // Une réponse perdue se rejoue avec le même identifiant : l’objet ne revient jamais deux fois.
        const id = retries.current.get(entry.revision) ?? crypto.randomUUID();
        retries.current.set(entry.revision, id);
        const earliest = retries.current.keys().next().value;
        if (retries.current.size > 100 && earliest !== undefined) retries.current.delete(earliest);
        try { await recoverObject(entry, id, together); done++; }
        catch (failure) { if (!together || (failure as { status?: number }).status !== 404) throw failure; }
      }
      if (together && done < recoverable.length) setRecoveryError(plural(done, '{done} objet récupéré sur {count}. Les autres ne sont plus récupérables.', '{done} objets récupérés sur {count}. Les autres ne sont plus récupérables.', { done, count: recoverable.length }));
      else if (together) report(plural(done, '{done} objet récupéré sur le tableau.', '{done} objets récupérés sur le tableau.', { done }));
    } catch (failure) {
      const reason = errorText(failure, unavailable);
      setRecoveryError(done ? plural(done, '{done} objet récupéré sur {count}. {reason}', '{done} objets récupérés sur {count}. {reason}', { done, count: recoverable.length, reason }) : reason);
    } finally { pendingRecovery.current = false; setRecovering(false); setUpdateList(value => value + 1); }
  }

  function subject(row: ActivityRow) {
    const object = lookup.get(row.objectId);
    if (!object) {
      const removed = known.get(row.objectId);
      return removed && { label: describe(removed), picture: removed };
    }
    if (covered.has(object.id)) return { label: t('Contenu masqué') };
    return { label: describe(object), picture: object, title: readableText(object).slice(0, 80), open: () => openObject(object.id) };
  }

  function line(row: ActivityRow) {
    const object = subject(row);
    // La vignette dit ce qui est venu ou parti ; une modification garde le portrait de son auteur.
    const picture = row.kind === 'update' ? undefined : object?.picture;
    const content = <>
      {picture ? <ObjectThumb object={picture}/> : <Avatar name={row.authorName} decorative/>}
      <span className="activity-text"><span><strong>{authorShown(row.userId, row.authorName)}</strong> <span>{activityAction(row)}</span></span>
        {object && <span className="activity-object">{object.label}{object.title && <> · <q>{object.title}</q></>}</span>}
        <small><time dateTime={row.createdAt}>{time.format(new Date(row.createdAt))}</time>{row.changes > 1 && ` · ${t('{count} modifications', { count: row.changes })}`}</small></span>
    </>;
    return <li key={row.since} data-revision={row.revision}>
      {object?.open ? <button type="button" className="activity-row" title={t('Aller à l’objet')} onClick={object.open}>{content}</button> : <div className="activity-row">{content}</div>}
      {row.recovered ? <span className="activity-recovered"><Icon name="check" size={14}/>{' '}{t('Récupéré')}</span>
        : row.restorable && canRecover && <button className="button button-secondary" type="button" disabled={recovering}
          aria-label={t('Récupérer l’objet de la révision {revision}', { revision: row.revision })} onClick={() => void recover([row], heading.current)}>{t('Récupérer')}</button>}
    </li>;
  }

  function batchLine(rows: ActivityRow[]) {
    const open = rows.some(({ revision }) => unfolded.has(revision));
    const [latest] = rows;
    const lost = rows.filter(row => row.restorable && !row.recovered);
    const pictures = rows.flatMap(row => subject(row)?.picture ?? []).slice(0, 3);
    return <li key={`lot-${rows.at(-1)!.revision}`} className="activity-batch" data-open={open || undefined}>
      <div className="activity-batch__head">
        <button type="button" className="activity-row" aria-expanded={open} onClick={() => setUnfolded(current => {
          const next = new Set(current);
          for (const { revision } of rows) next.delete(revision);
          if (!open) next.add(latest.revision);
          return next;
        })}>
          {pictures.length ? <span className="activity-pile" aria-hidden="true">{pictures.map((picture, index) => <ObjectThumb key={index} object={picture}/>)}</span>
            : <Avatar name={latest.authorName} decorative/>}
          <span className="activity-text"><span><strong>{authorShown(latest.userId, latest.authorName)}</strong> <span>{batchAction(rows, rows.length)}</span></span>
            <small><time dateTime={latest.createdAt}>{time.format(new Date(latest.createdAt))}</time></small></span>
          <ChevronRight className="activity-chevron" size={16} aria-hidden="true"/>
        </button>
        {canRecover && lost.length > 1 && <button className="button button-secondary" type="button" disabled={recovering}
          aria-label={lost.length < rows.length ? t('Récupérer {number} objets sur {count}', { number: lost.length, count: rows.length }) : t('Récupérer les {count} objets', { count: lost.length })}
          onClick={event => void recover(lost, event.currentTarget.parentElement?.querySelector('button'))}>
          {lost.length < rows.length ? t('Récupérer {number} sur {count}', { number: lost.length, count: rows.length }) : t('Récupérer')}</button>}
      </div>
      {open && <ul className="activity-list">{rows.map(line)}</ul>}
    </li>;
  }

  return <div className="panel-body activity-log">
    <h3 ref={heading} tabIndex={-1} className="revision-label sr-only" data-revision={revision}>{t('Activité')}</h3>
    {canRecover && <label className="activity-filter">{t('Afficher l’activité')}<select value={filter} onChange={event => {
      setFilter(event.currentTarget.value === 'deleted' ? 'deleted' : 'recent');
      setLog(undefined);
      setAuthor('');
      setKind('');
      setRecoveryError('');
    }}><option value="recent">{t('Modifications récentes')}</option><option value="deleted">{t('Suppressions récupérables')}</option></select></label>}
    {entries && (entries.length > 0 || filtered) && <div className="activity-filters">
      <label className="activity-filter">{t('Personne')}<select value={author} onChange={event => setAuthor(event.currentTarget.value)}>
        <option value="">{t('Tout le monde')}</option>
        {authors.map(({ key, name }) => <option key={key} value={key}>{authorShown(key.startsWith(':') ? null : key, name)}</option>)}
      </select></label>
      <label className="activity-filter">{t('Type d’objet')}<select value={kind} onChange={event => setKind(event.currentTarget.value as ObjectKind | '')}>
        <option value="">{t('Tous les types')}</option>
        {Object.entries(objectKindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
    </div>}
    {deletedOnly && <p className="field-hint">{t('Un objet supprimé se récupère pendant 30 minutes. Il revient à sa place.')}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {recoveryError && <p className="form-error" role="alert">{recoveryError}</p>}
    {!days && !error && <p className="panel-empty" role="status">{t('Chargement de l’activité…')}</p>}
    {days?.length === 0 && <p className="panel-empty">{filtered ? loadingMore ? t('Recherche dans l’activité plus ancienne…') : t('Rien de tel dans les {count} derniers changements.', { count: entries!.length })
      : deletedOnly ? t('Aucune suppression récupérable.') : t('Les modifications du tableau apparaîtront ici.')}</p>}
    {days?.map(day => <section key={day.key} aria-label={day.label}>
      <h4>{day.label}</h4>
      <ul className="activity-list">{activityBatches(day.rows).map(entry => 'batch' in entry ? batchLine(entry.batch) : line(entry))}</ul>
    </section>)}
    {log?.more && <button type="button" className="button button-secondary activity-more" disabled={loadingMore} onClick={() => void loadMore()}>
      {loadingMore ? t('Chargement…') : t('Afficher la suite')}</button>}
  </div>;
}
