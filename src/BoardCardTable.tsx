import { useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { cardFields, cardPriorityLabels, cardStatuses, cardStatusLabels, type CardTableEdit } from './card-fields';
import { isPlanningCard } from './card-mirrors';
import { cardTableCsv, cardTablePage, cardTableTitle, projectCardTable, type CardTableOptions, type CardTableStats } from './card-table';
import { downloadFile } from './board-files';
import { workshopToolUnavailable } from './facilitation/participant-limits';
import { CardAssigneePicker } from './Kanban';
import type { BoardObject, Member } from './model';
import './card-table.css';
import { useUnsavedWriting } from './unsaved-writing';
import { cutFromPaste, cutPasteNotice } from './pasted-length';
import { locale, plural, t, tc } from './i18n/text.ts';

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
  /** Ce que le fichier contiendra de plus que l’écran ne le laisse croire. */
  exportNote?: string;
  /** Absent quand l’animation a retiré les cartes. */
  addCard?: (name: string) => string | null;
  openCard: (id: string) => void;
  update: (id: string, edit: CardTableEdit, completion: CellCompletion) => boolean;
  assign: (id: string, userId: string | null, completion: CellCompletion) => boolean;
}

const initialOptions: CardTableOptions = { query: '', status: '', groupBy: 'none', sort: 'title', direction: 'asc' };
const fields: Record<Field, string> = { title: t('Titre'), description: t('Description'), estimate: t('Estimation') };
const editLabels: Record<Field, (title: string) => string> = {
  title: title => t('Modifier le titre de {title}', { title }),
  description: title => t('Modifier la description de {title}', { title }),
  estimate: title => t('Modifier l’estimation de {title}', { title }),
};
const metrics: Record<Metric, string> = { sum: t('Somme'), mean: tc('calcul', 'Moyenne'), minimum: t('Minimum'), maximum: t('Maximum'), median: t('Médiane') };
const numberFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

function valueOf(card: BoardObject, field: Field): CellValue {
  if (field === 'title') return card.text ?? null;
  if (field === 'description') return card.cardDescription ?? null;
  return card.cardEstimate ?? null;
}

function formattedMetric(stats: CardTableStats, metric: Metric) {
  const value = stats[metric];
  return value === null || !stats.estimated ? '—' : plural(value, '1 point', '{value} points', { value: numberFormat.format(value) });
}

export default function BoardCardTable({ boardName, initialCardId, objects, members, canEdit, canReplicateContent = true, exportNote, addCard, openCard, update, assign }: CardTableProps) {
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
  // Le titre d’une carte à créer compte aussi : la fenêtre demande avant de jeter l’un ou l’autre.
  const writing = useUnsavedWriting([dirty ? draft.value : '', createTitle ?? ''].filter(text => text.trim()).join('\n\n'));
  const gone = !!draft && !active;
  useLayoutEffect(() => { if (gone) writing.giveBack(); }, [gone, writing]);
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

  /** Le navigateur coupe un collage à la limite du champ sans rien dire. Le message suit la frappe que ce collage produit. */
  function tellCut({ currentTarget, clipboardData }: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>, limit: number) {
    const cut = currentTarget.readOnly ? 0 : cutFromPaste(currentTarget, clipboardData.getData('text/plain'), limit);
    if (cut) window.setTimeout(() => setFailure(cutPasteNotice(cut, limit)));
  }

  function begin(card: BoardObject, field: Field) {
    if (!canEdit || card.locked || pending || (draft?.id === card.id && draft.field === field)) return;
    if (dirty) { setFailure(t('Enregistrez ou fermez la cellule en cours avant d’en choisir une autre.')); return; }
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
        setFailure(t('L’estimation doit être un entier entre 0 et 10 000.'));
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
      accept: () => { setPending(false); setDraft(null); setNotice(t('Cellule enregistrée.')); },
      reject: reason => { setPending(false); setFailure(reason || t('La cellule n’a pas pu être enregistrée.')); },
    });
    if (!accepted) {
      setPending(false);
      setFailure(t('La carte est indisponible ou attend la fin d’une synchronisation.'));
    }
  }

  function create(event: FormEvent) {
    event.preventDefault();
    const name = createTitle?.trim();
    if (!name || !canEdit || !addCard) return;
    if (!addCard(name)) { setFailure(t('La carte n’a pas pu être créée.')); return; }
    setCreateTitle(null);
    changeOptions({ query: '', status: '' });
    setFailure('');
    setNotice(t('Carte créée.'));
  }

  function exportCsv() {
    if (!canReplicateContent) return;
    try {
      const csv = cardTableCsv(projection);
      downloadFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), t('{name}-cartes.csv', { name: boardName }));
    } catch (error) { setFailure(error instanceof Error ? error.message : t('L’export CSV n’a pas pu être produit.')); }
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
        setNotice(t('Responsable enregistré.'));
      }
    }
    if (!assign(card.id, userId, {
      accept: () => finish(),
      reject: reason => finish(reason || t('Le responsable n’a pas pu être modifié.')),
    })) finish(t('La carte est indisponible ou attend la fin d’une synchronisation.'));
  }

  function cell(card: BoardObject, field: Field) {
    const raw = valueOf(card, field);
    const content = field === 'title' ? cardTableTitle(card) : raw ?? '—';
    if (canEdit && !card.locked) return <button type="button" className="card-table-cell" disabled={pending} onClick={() => begin(card, field)}
      aria-label={editLabels[field](cardTableTitle(card))}>{content}</button>;
    return <span className="card-table-cell">{content}</span>;
  }

  return <div className="card-table">
    <div className="card-table-controls">
      <label>{t('Rechercher des cartes')}<input type="search" value={options.query} maxLength={120} onChange={event => changeOptions({ query: event.currentTarget.value })}/></label>
      <label>{t('État')}<select value={options.status} onChange={event => changeOptions({ status: event.currentTarget.value as CardTableOptions['status'] })}>
        <option value="">{t('Tous les états')}</option>{cardStatuses.map(status => <option key={status} value={status}>{cardStatusLabels[status]}</option>)}
      </select></label>
      <label>{t('Trier')}<select value={options.sort} onChange={event => changeOptions({ sort: event.currentTarget.value as CardTableOptions['sort'] })}>
        <option value="title">{t('Titre')}</option><option value="estimate">{t('Estimation')}</option><option value="status">{t('État')}</option>
        <option value="start-date">{t('Début')}</option><option value="due-date">{t('Échéance')}</option>
      </select></label>
      <label>{t('Ordre')}<select value={options.direction} onChange={event => changeOptions({ direction: event.currentTarget.value as CardTableOptions['direction'] })}>
        <option value="asc">{t('Croissant')}</option><option value="desc">{t('Décroissant')}</option>
      </select></label>
      <label>{t('Grouper')}<select value={options.groupBy} onChange={event => changeOptions({ groupBy: event.currentTarget.value as CardTableOptions['groupBy'] })}>
        <option value="none">{t('Aucun groupe')}</option><option value="status">{t('État')}</option><option value="priority">{t('Priorité')}</option>
      </select></label>
      <button type="button" className="button button-secondary" disabled={!canReplicateContent || !projection.cards.length} onClick={exportCsv}>{t('Exporter les cartes en CSV')}</button>
      {exportNote && canReplicateContent && <p>{exportNote}</p>}
      {canEdit && addCard && createTitle === null && <button type="button" className="button button-primary" disabled={dirty || pending}
        onClick={() => { setCreateTitle(''); setFailure(''); }}>{t('Ajouter une carte')}</button>}
    </div>
    {canEdit && createTitle !== null && <form className="card-table-controls card-table-form" onSubmit={create}>
      <label>{t('Titre de la nouvelle carte')}<input value={createTitle} autoFocus maxLength={200} onChange={event => { setCreateTitle(event.currentTarget.value); setFailure(''); }}
        onPaste={event => tellCut(event, 200)}/></label>
      <button type="button" className="button button-secondary" onClick={() => setCreateTitle(null)}>{t('Annuler')}</button>
      <button type="submit" className="button button-primary" disabled={!createTitle.trim() || !addCard}>{t('Créer la carte')}</button>
      {!addCard && <p className="field-hint" role="status">{workshopToolUnavailable}</p>}
    </form>}
    {projection.cards.length ? <>
      <div className="card-table-scroll">
        <table aria-label={t('Cartes du tableau')}>
          <thead><tr><th scope="col">{t('Titre')}</th><th scope="col">{t('Description')}</th><th scope="col">{t('Estimation')}</th><th scope="col">{t('État')}</th>
            <th scope="col">{t('Début')}</th><th scope="col">{t('Échéance')}</th><th scope="col">{t('Priorité')}</th><th scope="col">{t('Responsable')}</th>
            <th scope="col"><span className="sr-only">{t('Canevas')}</span></th></tr></thead>
          {visible.groups.map(group => <tbody key={group.key}>
            {group.label && <tr className="card-table-group"><th scope="rowgroup" colSpan={9}>{group.label} · {group.stats.count}</th></tr>}
            {group.cards.map(card => {
              const metadata = cardFields(card);
              const assigneeName = memberNames.get(card.cardAssigneeId ?? '') ?? t('Sans responsable');
              const editingAssignee = assignment?.cardId === card.id;
              return <tr key={card.id}>
                <th scope="row">{cell(card, 'title')}</th><td>{cell(card, 'description')}</td><td>{cell(card, 'estimate')}</td>
                <td>{cardStatusLabels[metadata.cardStatus]}</td><td>{metadata.cardStartDate ?? '—'}</td><td>{metadata.cardDueDate ?? '—'}</td>
                <td>{cardPriorityLabels[metadata.cardPriority]}</td>
                <td className="card-table-assignee">{canEdit && !card.locked ? <>
                  <button type="button" className="card-table-cell" aria-label={t('Modifier le responsable de {title}', { title: cardTableTitle(card) })}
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
                    {assignment.pending && <p role="status">{t('Synchronisation du responsable…')}</p>}
                  </div>}
                </> : <span className="card-table-cell">{assigneeName}</span>}</td>
                <td><button type="button" className="text-button" aria-label={t('Afficher {label} sur le canevas', { label: cardTableTitle(card) })}
                  onClick={() => openCard(card.id)}>{t('Ouvrir')}</button></td>
              </tr>;
            })}
          </tbody>)}
        </table>
      </div>
      <div className="card-table-summary">
        <p aria-live="polite">{plural(projection.stats.count, '1 carte', '{count} cartes', { count: projection.stats.count })} · {plural(projection.stats.estimated, '1 estimée', '{count} estimées', { count: projection.stats.estimated })}</p>
        <label>{t('Calcul des estimations')}<select value={metric} onChange={event => setMetric(event.currentTarget.value as Metric)}>
          {Object.entries(metrics).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <output aria-label={t('Résultat du calcul')}>{formattedMetric(projection.stats, metric)}</output>
      </div>
    </> : <p className="card-table-empty">{t('Aucune carte ne correspond à cette vue.')}</p>}
    {visible.pageCount > 1 && <nav className="card-table-pagination" aria-label={t('Pages de la table des cartes')}>
      <button type="button" className="text-button" onClick={() => setPage(visible.page - 1)} disabled={visible.page === 1}>{t('Page précédente')}</button>
      <span>{t('Page {page} / {pageCount}', { page: visible.page, pageCount: visible.pageCount })}</span>
      <button type="button" className="text-button" onClick={() => setPage(visible.page + 1)} disabled={visible.page === visible.pageCount}>{t('Page suivante')}</button>
    </nav>}
    {draft && <form className="card-table-form card-table-edit" onSubmit={submit}>
      <div className="card-table-summary"><h3 tabIndex={-1} ref={editHeading}>{active ? cardTableTitle(active) : t('Carte indisponible')}</h3>
        <button type="button" className="text-button" disabled={pending} onClick={() => { setDraft(null); setFailure(''); }}>{t('Fermer la cellule')}</button></div>
      {active && <><label>{fields[draft.field]}
        {draft.field === 'estimate' ? <input type="number" min={0} max={10000} step={1} value={draft.value} readOnly={!canChange || pending}
          onChange={event => setDraft({ ...draft, value: event.currentTarget.value })}/>
          : <textarea rows={draft.field === 'description' ? 4 : 2} value={draft.value} maxLength={draft.field === 'description' ? 4096 : 8192}
            readOnly={!canChange || pending} onPaste={event => tellCut(event, draft.field === 'description' ? 4096 : 8192)}
            onChange={event => { setDraft({ ...draft, value: event.currentTarget.value }); setFailure(''); }}/>}
      </label>
      {stale && <div className="card-table-conflict" role="alert"><p>{t('Cette cellule a changé pendant votre saisie.')}</p>
        <button type="button" className="text-button" onClick={() => setDraft({ ...draft, expected: authoritative, value: String(authoritative ?? '') })}>{t('Reprendre la valeur enregistrée')}</button>
        {canChange && <button type="button" className="text-button" onClick={() => setDraft({ ...draft, expected: authoritative })}>{t('Garder ma saisie')}</button>}
      </div>}
      {canChange && <button type="submit" className="button button-primary" disabled={!dirty || stale || pending}>{pending ? t('Synchronisation…') : t('Enregistrer la cellule')}</button>}</>}
    </form>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    {assignmentError && <p className="form-error" role="alert">{assignmentError}</p>}
    {notice && <p className="sr-only" role="status">{notice}</p>}
  </div>;
}
