import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { cardFields, cardPriorityLabels, cardStatuses, cardStatusLabels, type CardTableEdit } from './card-fields';
import { isPlanningCard } from './card-mirrors';
import { cardTableCsv, cardTablePage, cardTableTitle, projectCardTable, type CardTableOptions, type CardTableStats } from './card-table';
import { downloadFile } from './board-files';
import { workshopToolUnavailable } from './facilitation/participant-limits';
import { CardAssigneePicker } from './Kanban';
import type { BoardObject, Member } from './model';
import './card-table.css';

type Field = CardTableEdit['field'];
type CellValue = string | number | null;
type Metric = 'sum' | 'mean' | 'minimum' | 'maximum' | 'median';
interface EditDraft { id: string; field: Field; expected: CellValue; value: string }
interface CellCompletion { accept: () => void; reject: (reason?: string) => void }
interface CardTableProps {
  boardName: string;
  initialCardId?: string;
  objects: BoardObject[];
  members: Member[];
  canEdit: boolean;
  canReplicateContent?: boolean;
  /** Absent quand l’animation a retiré les cartes. */
  addCard?: (name: string) => string | null;
  openCard: (id: string) => void;
  update: (id: string, edit: CardTableEdit, completion: CellCompletion) => boolean;
  assign: (id: string, userId: string | null, completion: CellCompletion) => boolean;
}

const initialOptions: CardTableOptions = { query: '', status: '', groupBy: 'none', sort: 'title', direction: 'asc' };
const fields: Record<Field, string> = { title: 'Titre', description: 'Description', estimate: 'Estimation' };
const editLabels: Record<Field, string> = { title: 'le titre', description: 'la description', estimate: 'l’estimation' };
const metrics: Record<Metric, string> = { sum: 'Somme', mean: 'Moyenne', minimum: 'Minimum', maximum: 'Maximum', median: 'Médiane' };
const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

function valueOf(card: BoardObject, field: Field): CellValue {
  if (field === 'title') return card.text ?? null;
  if (field === 'description') return card.cardDescription ?? null;
  return card.cardEstimate ?? null;
}

function formattedMetric(stats: CardTableStats, metric: Metric) {
  const value = stats[metric];
  return value === null || !stats.estimated ? '—' : `${numberFormat.format(value)} ${value === 1 ? 'point' : 'points'}`;
}

export default function BoardCardTable({ boardName, initialCardId, objects, members, canEdit, canReplicateContent = true, addCard, openCard, update, assign }: CardTableProps) {
  const [options, setOptions] = useState(initialOptions);
  const [page, setPage] = useState(1);
  const [metric, setMetric] = useState<Metric>('sum');
  const [draft, setDraft] = useState<EditDraft | null>(() => {
    const card = initialCardId ? objects.find(object => isPlanningCard(object) && object.id === initialCardId) : undefined;
    if (!card || card.locked || !canEdit) return null;
    const expected = card.cardDescription ?? null;
    return { id: card.id, field: 'description', expected, value: expected ?? '' };
  });
  const [pending, setPending] = useState(false);
  const [createTitle, setCreateTitle] = useState<string | null>(null);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [assignment, setAssignment] = useState<{ cardId: string; pending: boolean } | null>(null);
  const [assignmentError, setAssignmentError] = useState('');
  const editHeading = useRef<HTMLHeadingElement>(null);
  const assignmentTrigger = useRef<HTMLButtonElement>(null);
  const assignmentEditor = useRef<HTMLDivElement>(null);
  const assignmentFocus = useRef<HTMLElement>(null);
  const assignmentAttempt = useRef<symbol>(null);
  const projection = useMemo(() => projectCardTable(objects, options), [objects, options]);
  const memberNames = useMemo(() => new Map(members.map(member => [member.userId, member.name])), [members]);
  const visible = cardTablePage(projection, page);
  const active = draft ? objects.find(object => isPlanningCard(object) && object.id === draft.id) : undefined;
  const authoritative = active && draft ? valueOf(active, draft.field) : null;
  const canChange = canEdit && !!active && !active.locked;
  const dirty = !!draft && draft.value !== String(draft.expected ?? '');
  const stale = !!draft && !!active && !pending && draft.expected !== authoritative;
  const assignmentCard = assignment ? objects.find(card => card.id === assignment.cardId && isPlanningCard(card)) : undefined;
  useLayoutEffect(() => { if (draft) editHeading.current?.focus(); }, [draft?.id, draft?.field]);
  useLayoutEffect(() => {
    if (!assignment || (canEdit && assignmentCard && !assignmentCard.locked)) return;
    assignmentAttempt.current = null;
    setAssignment(null);
    setAssignmentError('');
  }, [assignment, assignmentCard, canEdit]);
  useLayoutEffect(() => {
    const target = assignmentFocus.current;
    assignmentFocus.current = null;
    if (target?.isConnected) target.focus();
  }, [assignment]);

  function changeOptions(patch: Partial<CardTableOptions>) {
    setOptions(previous => ({ ...previous, ...patch }));
    setPage(1);
  }

  function begin(card: BoardObject, field: Field) {
    if (!canEdit || card.locked || pending || (draft?.id === card.id && draft.field === field)) return;
    if (dirty) { setFailure('Enregistrez ou fermez la cellule en cours avant d’en choisir une autre.'); return; }
    const expected = valueOf(card, field);
    setDraft({ id: card.id, field, expected, value: String(expected ?? '') });
    setFailure('');
    setNotice('');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || !canChange || !dirty || pending || stale) return;
    let edit: CardTableEdit;
    if (draft.field === 'estimate') {
      const next = draft.value === '' ? null : Number(draft.value);
      if (next !== null && (!Number.isInteger(next) || next < 0 || next > 10000)) {
        setFailure('L’estimation doit être un entier entre 0 et 10 000.');
        return;
      }
      edit = { field: 'estimate', before: typeof draft.expected === 'number' ? draft.expected : null, next };
    } else if (draft.field === 'description') {
      edit = { field: 'description', before: typeof draft.expected === 'string' ? draft.expected : null,
        next: draft.value.replace(/\r\n?/gu, '\n').trim() || null };
    } else {
      edit = { field: 'title', before: typeof draft.expected === 'string' ? draft.expected : null, next: draft.value };
    }
    if (edit.next === edit.before) { setDraft(null); return; }
    setPending(true);
    setFailure('');
    setNotice('');
    const accepted = update(draft.id, edit, {
      accept: () => { setPending(false); setDraft(null); setNotice('Cellule enregistrée.'); },
      reject: reason => { setPending(false); setFailure(reason || 'La cellule n’a pas pu être enregistrée.'); },
    });
    if (!accepted) {
      setPending(false);
      setFailure('La carte est indisponible ou attend la fin d’une synchronisation.');
    }
  }

  function create(event: FormEvent) {
    event.preventDefault();
    const name = createTitle?.trim();
    if (!name || !canEdit || !addCard) return;
    if (!addCard(name)) { setFailure('La carte n’a pas pu être créée.'); return; }
    setCreateTitle(null);
    changeOptions({ query: '', status: '' });
    setFailure('');
    setNotice('Carte créée.');
  }

  function exportCsv() {
    if (!canReplicateContent) return;
    try {
      const csv = cardTableCsv(projection);
      downloadFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${boardName}-cartes.csv`);
    } catch (error) { setFailure(error instanceof Error ? error.message : 'L’export CSV n’a pas pu être produit.'); }
  }

  function returnAssignmentFocus(target: HTMLElement | null) {
    const editor = assignmentEditor.current;
    if (editor && (editor.contains(document.activeElement) || document.activeElement === document.body)) {
      assignmentFocus.current = target;
    }
  }

  function closeAssignment() {
    returnAssignmentFocus(assignmentTrigger.current);
    setAssignment(null);
    setAssignmentError('');
  }

  function chooseAssignee(card: BoardObject, userId: string | null) {
    if (!canEdit || card.locked || assignment?.cardId !== card.id || assignmentAttempt.current || (card.cardAssigneeId ?? null) === userId) return;
    const attempt = Symbol();
    assignmentAttempt.current = attempt;
    setAssignment({ cardId: card.id, pending: true });
    setNotice('');
    setAssignmentError('');
    function finish(error?: string) {
      if (assignmentAttempt.current !== attempt) return;
      assignmentAttempt.current = null;
      if (error) {
        returnAssignmentFocus(assignmentEditor.current?.querySelector('select') ?? null);
        setAssignment({ cardId: card.id, pending: false });
        setAssignmentError(error);
      } else {
        closeAssignment();
        setNotice('Responsable enregistré.');
      }
    }
    if (!assign(card.id, userId, {
      accept: () => finish(),
      reject: reason => finish(reason || 'Le responsable n’a pas pu être modifié.'),
    })) finish('La carte est indisponible ou attend la fin d’une synchronisation.');
  }

  function cell(card: BoardObject, field: Field) {
    const raw = valueOf(card, field);
    const content = field === 'title' ? cardTableTitle(card) : raw ?? '—';
    if (canEdit && !card.locked) return <button type="button" className="card-table-cell" disabled={pending} onClick={() => begin(card, field)}
      aria-label={`Modifier ${editLabels[field]} de ${cardTableTitle(card)}`}>{content}</button>;
    return <span className="card-table-cell">{content}</span>;
  }

  return <div className="card-table">
    <div className="card-table-controls">
      <label>Rechercher des cartes<input type="search" value={options.query} maxLength={120} onChange={event => changeOptions({ query: event.currentTarget.value })}/></label>
      <label>État<select value={options.status} onChange={event => changeOptions({ status: event.currentTarget.value as CardTableOptions['status'] })}>
        <option value="">Tous les états</option>{cardStatuses.map(status => <option key={status} value={status}>{cardStatusLabels[status]}</option>)}
      </select></label>
      <label>Trier<select value={options.sort} onChange={event => changeOptions({ sort: event.currentTarget.value as CardTableOptions['sort'] })}>
        <option value="title">Titre</option><option value="estimate">Estimation</option><option value="status">État</option>
        <option value="start-date">Début</option><option value="due-date">Échéance</option>
      </select></label>
      <label>Ordre<select value={options.direction} onChange={event => changeOptions({ direction: event.currentTarget.value as CardTableOptions['direction'] })}>
        <option value="asc">Croissant</option><option value="desc">Décroissant</option>
      </select></label>
      <label>Grouper<select value={options.groupBy} onChange={event => changeOptions({ groupBy: event.currentTarget.value as CardTableOptions['groupBy'] })}>
        <option value="none">Aucun groupe</option><option value="status">État</option><option value="priority">Priorité</option>
      </select></label>
      <button type="button" className="button button-secondary" disabled={!canReplicateContent || !projection.cards.length} onClick={exportCsv}>Exporter les cartes en CSV</button>
      {canEdit && addCard && createTitle === null && <button type="button" className="button button-primary" disabled={dirty || pending}
        onClick={() => { setCreateTitle(''); setFailure(''); }}>Ajouter une carte</button>}
    </div>
    {canEdit && createTitle !== null && <form className="card-table-controls card-table-form" onSubmit={create}>
      <label>Titre de la nouvelle carte<input value={createTitle} autoFocus maxLength={200} onChange={event => setCreateTitle(event.currentTarget.value)}/></label>
      <button type="button" className="button button-secondary" onClick={() => setCreateTitle(null)}>Annuler</button>
      <button type="submit" className="button button-primary" disabled={!createTitle.trim() || !addCard}>Créer la carte</button>
      {!addCard && <p className="field-hint" role="status">{workshopToolUnavailable}</p>}
    </form>}
    {projection.cards.length ? <>
      <div className="card-table-scroll">
        <table aria-label="Cartes du tableau">
          <thead><tr><th scope="col">Titre</th><th scope="col">Description</th><th scope="col">Estimation</th><th scope="col">État</th>
            <th scope="col">Début</th><th scope="col">Échéance</th><th scope="col">Priorité</th><th scope="col">Responsable</th>
            <th scope="col"><span className="sr-only">Canevas</span></th></tr></thead>
          {visible.groups.map(group => <tbody key={group.key}>
            {group.label && <tr className="card-table-group"><th scope="rowgroup" colSpan={9}>{group.label} · {group.stats.count}</th></tr>}
            {group.cards.map(card => {
              const metadata = cardFields(card);
              const assigneeName = memberNames.get(card.cardAssigneeId ?? '') ?? 'Sans responsable';
              const editingAssignee = assignment?.cardId === card.id;
              return <tr key={card.id}>
                <th scope="row">{cell(card, 'title')}</th><td>{cell(card, 'description')}</td><td>{cell(card, 'estimate')}</td>
                <td>{cardStatusLabels[metadata.cardStatus]}</td><td>{metadata.cardStartDate ?? '—'}</td><td>{metadata.cardDueDate ?? '—'}</td>
                <td>{cardPriorityLabels[metadata.cardPriority]}</td>
                <td className="card-table-assignee">{canEdit && !card.locked ? <>
                  <button type="button" className="card-table-cell" aria-label={'Modifier le responsable de ' + cardTableTitle(card)}
                    ref={editingAssignee ? assignmentTrigger : undefined}
                    aria-expanded={editingAssignee} disabled={assignment?.pending} onClick={() => {
                      if (editingAssignee) { closeAssignment(); return; }
                      setAssignment({ cardId: card.id, pending: false });
                      setAssignmentError('');
                    }}>{assigneeName}</button>
                  {editingAssignee && <div ref={assignmentEditor} className="card-table-assignment-editor"
                    onKeyDown={event => {
                      if (event.key !== 'Escape' || assignment.pending) return;
                      event.preventDefault();
                      event.stopPropagation();
                      closeAssignment();
                    }}>
                    <CardAssigneePicker object={card} members={members} disabled={assignment.pending} focus
                      update={patch => chooseAssignee(card, patch.cardAssigneeId ?? null)}/>
                    {assignment.pending && <p role="status">Synchronisation du responsable…</p>}
                  </div>}
                </> : <span className="card-table-cell">{assigneeName}</span>}</td>
                <td><button type="button" className="text-button" aria-label={`Afficher ${cardTableTitle(card)} sur le canevas`}
                  onClick={() => openCard(card.id)}>Ouvrir</button></td>
              </tr>;
            })}
          </tbody>)}
        </table>
      </div>
      <div className="card-table-summary">
        <p aria-live="polite">{projection.stats.count} {projection.stats.count === 1 ? 'carte' : 'cartes'} · {projection.stats.estimated} {projection.stats.estimated === 1 ? 'estimée' : 'estimées'}</p>
        <label>Calcul des estimations<select value={metric} onChange={event => setMetric(event.currentTarget.value as Metric)}>
          {Object.entries(metrics).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <output aria-label="Résultat du calcul">{formattedMetric(projection.stats, metric)}</output>
      </div>
    </> : <p className="card-table-empty">Aucune carte ne correspond à cette vue.</p>}
    {visible.pageCount > 1 && <nav className="card-table-pagination" aria-label="Pages de la table des cartes">
      <button type="button" className="text-button" onClick={() => setPage(visible.page - 1)} disabled={visible.page === 1}>Page précédente</button>
      <span>Page {visible.page} / {visible.pageCount}</span>
      <button type="button" className="text-button" onClick={() => setPage(visible.page + 1)} disabled={visible.page === visible.pageCount}>Page suivante</button>
    </nav>}
    {draft && <form className="card-table-form card-table-edit" onSubmit={submit}>
      <div className="card-table-summary"><h3 tabIndex={-1} ref={editHeading}>{active ? cardTableTitle(active) : 'Carte indisponible'}</h3>
        <button type="button" className="text-button" disabled={pending} onClick={() => { setDraft(null); setFailure(''); }}>Fermer la cellule</button></div>
      {active && <><label>{fields[draft.field]}
        {draft.field === 'estimate' ? <input type="number" min={0} max={10000} step={1} value={draft.value} readOnly={!canChange || pending}
          onChange={event => setDraft({ ...draft, value: event.currentTarget.value })}/>
          : <textarea rows={draft.field === 'description' ? 4 : 2} value={draft.value} maxLength={draft.field === 'description' ? 4096 : 8192}
            readOnly={!canChange || pending} onChange={event => setDraft({ ...draft, value: event.currentTarget.value })}/>}
      </label>
      {stale && <div className="card-table-conflict" role="alert"><p>Cette cellule a changé pendant votre saisie.</p>
        <button type="button" className="text-button" onClick={() => setDraft({ ...draft, expected: authoritative, value: String(authoritative ?? '') })}>Reprendre la valeur enregistrée</button>
        {canChange && <button type="button" className="text-button" onClick={() => setDraft({ ...draft, expected: authoritative })}>Garder ma saisie</button>}
      </div>}
      {canChange && <button type="submit" className="button button-primary" disabled={!dirty || stale || pending}>{pending ? 'Synchronisation…' : 'Enregistrer la cellule'}</button>}</>}
    </form>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    {assignmentError && <p className="form-error" role="alert">{assignmentError}</p>}
    {notice && <p className="sr-only" role="status">{notice}</p>}
  </div>;
}
