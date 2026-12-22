import { useEffect, useMemo, useRef, useState } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, BoardObject } from '../model';
import { Avatar, Icon } from '../ui';
import { readableText } from '../object-text';
import { activityAction, activityDays, type ActivityEntry, type ActivityRow } from './activity-days';
import './activity-log.css';

const time = new Intl.DateTimeFormat('fr', { hour: '2-digit', minute: '2-digit' });
const unavailable = 'Le journal est momentanément indisponible.';

/** Journal d’activité : qui a fait quoi, quand ; un clic mène à l’objet, une suppression récente se récupère. */
export default function ActivityLog({ boardId, accountId, revision, objects, covered, describe, request, canRecover, openObject, recoverObject }: {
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
  recoverObject: (entry: ActivityEntry, operationId: string) => Promise<void>;
}) {
  const [entries, setEntries] = useState<ActivityEntry[]>();
  const [error, setError] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [filter, setFilter] = useState<'recent' | 'deleted'>('recent');
  const [updateList, setUpdateList] = useState(0);
  const [recovering, setRecovering] = useState(false);
  const pendingRecovery = useRef(false);
  const retries = useRef(new Map<number, string>());
  const lookup = useMemo(() => new Map(objects.map(object => [object.id, object])), [objects]);
  const days = useMemo(() => entries && activityDays(entries), [entries]);
  const deletedOnly = canRecover && filter === 'deleted';

  useEffect(() => {
    let active = true;
    let timer: number;
    async function refresh() {
      try {
        const { history } = await request<{ history: ActivityEntry[] }>(`/boards/${encodeURIComponent(boardId)}/history${deletedOnly ? '?kind=deleted' : ''}`,
          'GET', undefined, undefined, { 'X-MonApp-Account': accountId });
        if (active) { setEntries(history); setError(''); }
      } catch (failure) { if (active) setError(errorText(failure, unavailable)); }
      if (active) timer = window.setTimeout(refresh, 2000);
    }
    void refresh();
    return () => { active = false; window.clearTimeout(timer); };
  }, [accountId, boardId, deletedOnly, request, updateList]);

  async function recover(entry: ActivityEntry) {
    if (!canRecover || pendingRecovery.current) return;
    pendingRecovery.current = true;
    setRecovering(true);
    setRecoveryError('');
    // Une réponse perdue se rejoue avec le même identifiant : l’objet ne revient jamais deux fois.
    const id = retries.current.get(entry.revision) ?? crypto.randomUUID();
    retries.current.set(entry.revision, id);
    const earliest = retries.current.keys().next().value;
    if (retries.current.size > 100 && earliest !== undefined) retries.current.delete(earliest);
    try { await recoverObject(entry, id); setUpdateList(value => value + 1); }
    catch (failure) { setRecoveryError(errorText(failure, unavailable)); }
    finally { pendingRecovery.current = false; setRecovering(false); }
  }

  function subject(row: ActivityRow) {
    const object = lookup.get(row.objectId);
    if (!object) return undefined;
    if (covered.has(object.id)) return { label: 'Contenu masqué' };
    return { label: describe(object), title: readableText(object).slice(0, 80), open: () => openObject(object.id) };
  }

  return <div className="panel-body activity-log">
    <h3 className="revision-label">Activité · Révision {revision}</h3>
    {canRecover && <label className="activity-filter">Afficher l’activité<select value={filter} onChange={event => {
      setFilter(event.currentTarget.value === 'deleted' ? 'deleted' : 'recent');
      setEntries(undefined);
      setRecoveryError('');
    }}><option value="recent">Modifications récentes</option><option value="deleted">Suppressions récupérables</option></select></label>}
    {deletedOnly && <p className="field-hint">Un objet supprimé se récupère pendant 30 minutes. Il revient à sa place.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {recoveryError && <p className="form-error" role="alert">{recoveryError}</p>}
    {!days && !error && <p className="panel-empty" role="status">Chargement de l’activité…</p>}
    {days?.length === 0 && <p className="panel-empty">{deletedOnly ? 'Aucune suppression récupérable.' : 'Les modifications du tableau apparaîtront ici.'}</p>}
    {days?.map(day => <section key={day.key} aria-label={day.label}>
      <h4>{day.label}</h4>
      <ul className="activity-list">{day.rows.map(row => {
        const object = subject(row);
        const content = <>
          <Avatar name={row.authorName} decorative/>
          <span className="activity-text"><span><strong>{row.authorName}</strong> <span>{activityAction(row)}</span></span>
            {object && <span className="activity-object">{object.label}{object.title && <> · <q>{object.title}</q></>}</span>}
            <small><time dateTime={row.createdAt}>{time.format(new Date(row.createdAt))}</time>{row.changes > 1 && ` · ${row.changes} modifications`} · <span>#{row.revision}</span></small></span>
        </>;
        return <li key={row.since} data-revision={row.revision}>
          {object?.open ? <button type="button" className="activity-row" title="Aller à l’objet" onClick={object.open}>{content}</button> : <div className="activity-row">{content}</div>}
          {row.recovered ? <span className="activity-recovered"><Icon name="check" size={14}/> Récupéré</span>
            : row.restorable && canRecover && <button className="button button-secondary" type="button" disabled={recovering}
              aria-label={`Récupérer l’objet de la révision ${row.revision}`} onClick={() => void recover(row)}>Récupérer</button>}
        </li>;
      })}</ul>
    </section>)}
  </div>;
}
