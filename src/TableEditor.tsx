import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import { normalizeTableFieldLayout, sameTableFieldLayout, sameTableFieldState, tableFieldKinds, validateTableFieldCells,
  type FieldKind, type TableField, type TableFieldLayout, type TableFieldState } from '../server/table-field-data.mjs';
import { normalizeTableRowLayout, projectTableRows, sameTableRowLayout, type TableRowLayout } from '../server/table-row-layout.mjs';
import { applyTableFormulas, formatTableFormula, parseTableFormula } from '../server/table-formula.mjs';
import { downloadFile } from './board-files';
import { gridToXlsx, gridWorkbookMime } from './excel-grid-export';
import TableFilterSettings from './TableFilterSettings';
import TableKanban from './TableKanban';
import TableTimeline, { defaultTableTimelineSettings, tableTimelineColumns, tableTimelineDatesAreValid, type TableTimelineDateEdit, type TableTimelineResizeAnchor } from './TableTimeline';
import TableRowRelations, { type TableRelationAnchor } from './TableRowRelations';
import TableSavedViews from './TableSavedViews';
import TableSharedView from './TableSharedView';
import TableRichCellEditor, { TableRichCellText, type TableEditorRichCells, type TableRichCellAnchor } from './TableRichCellEditor';
import BoardRichTextLinks from './BoardRichTextLinks';
import { boardRichTextLinks } from './board-rich-text-links';
import { tableViewPresentationFits } from '../server/table-view-schema.mjs';
import { captureTableView, projectTableView, remapTablePresentation, type SavedTableView, type SyncedTablePresentation,
  type TableViewGrid, type TableViewPresentation, type TableViewSettings } from './table-saved-view';
import { calendarDate, parseCalendarDay } from './timeline';
import type { TableViewContext } from './table-saved-view-storage';
import { readCopiedRows } from './table-cells/copied-rows';
import { cutFromPaste, cutPasteNotice } from './pasted-length';
import { calculateTableColumn, csvFileByteLimit, fieldKindLabels, groupTableRows, parseTableText, serializeTableText,
  tableCellLimit, tableColumnLimit, tableFilterOperators, tableToCsv, tableViewRowIndices, validTableFilterValue, type TableFilterDraft, type TableRows } from './table';
import { ordinaryTable } from '../server/table-text.mjs';
import { tableCapacity } from './table-capacity';
import './table-editor.css';
import { plural, t, tc } from './i18n/text.ts';
import { useUnsavedWriting } from './unsaved-writing';

interface Completion {
  accept: () => void;
  reject: (message?: string) => void;
}

export type TableEditorExpansion = {
  expanded: boolean;
  open: () => void;
  render: (content: ReactNode) => ReactNode;
};

export type { TableTimelineResizeAnchor } from './TableTimeline';

interface Props {
  text: string | undefined;
  canEdit: boolean;
  /** L’écriture est fermée un instant et va revenir : le brouillon attend sous les yeux. */
  paused?: boolean;
  canReplicateContent?: boolean;
  expansion?: TableEditorExpansion;
  columnFields?: TableFieldState;
  rowFormulas?: boolean;
  rowRelations?: boolean;
  richCells?: TableEditorRichCells;
  readTimelineResizeAnchor?: (fields: TableFieldState) => TableTimelineResizeAnchor | undefined;
  viewContext?: TableViewContext & { objectId: string };
  linkedView?: {
    adjustable: boolean;
    refreshing?: boolean;
    canStageEdit: () => boolean;
    finishEditing: () => void;
    savedPresentation?: SyncedTablePresentation;
    savePresentation?: (presentation: TableViewPresentation<string> | null) => Promise<void>;
    savingPresentation?: boolean;
  };
  onSave: (text: string, expectedText: string | null, completion: Completion, fieldChange?: TableFieldChange) => boolean;
}

export type TableFieldChange = { expected: TableFieldState; fields: TableFieldLayout; rowLayout?: TableRowLayout | null };
export type { TableEditorRichCells, TableRichCellCommand } from './TableRichCellEditor';
type RichCellSelection = { row: number; columnId: string; generation: number; rowId?: string };
type RichCellInitialization = { scope: string; source: string; observedRevision: number; rowId: string; columnId: string; state: TableFieldState };
interface Draft {
  source: string | null;
  sourceFields?: TableFieldState;
  rows: TableRows;
  reference: TableRows;
  columnIds: number[];
  fields: TableFieldLayout;
  rowLayout?: TableRowLayout;
}
interface ConfirmedColumns {
  ids: number[];
  fieldIds: Map<string, number>;
  nextFieldId: number;
  state?: TableFieldState;
}
interface RowSelection { indices: ReadonlySet<number>; column: number; value: string }
type ColumnCalculation = Parameters<typeof calculateTableColumn>[3];

const calculationLabels: Record<ColumnCalculation, string> = {
  count: t('Décompte'), sum: t('Somme'), average: tc('calcul', 'Moyenne'), min: t('Minimum'), max: t('Maximum'),
};

const emptyRowSelection: RowSelection = { indices: new Set(), column: 0, value: '' };
const noCollapsedGroups: ReadonlySet<string> = new Set();
const noHiddenColumns: ReadonlySet<number> = new Set();

function columnLabel(index: number) { return String.fromCharCode(65 + index); }
const saveFailure = t('Les cellules n’ont pas pu être enregistrées.');

// External text has no column IDs. Keep the known positions and assign IDs to appended columns.
function resizeColumnIds(ids: number[], columns: number) {
  if (ids.length === columns) return ids;
  const next = ids.slice(0, columns);
  for (let index = next.length; index < columns; index++) {
    let id = index;
    while (next.includes(id)) id += tableColumnLimit;
    next.push(id);
  }
  return next;
}

function reconcileColumns(current: ConfirmedColumns, width: number, incoming?: TableFieldState): ConfirmedColumns {
  const state = incoming ?? current.state;
  const replaced = !!current.state && !!incoming && current.state.generation !== incoming.generation;
  const stateChanged = !sameTableFieldState(current.state, state);
  let fieldIds = replaced ? new Map<string, number>() : current.fieldIds;
  if (stateChanged && !replaced) {
    // The preceding layout can still arrive while an acknowledgement reaches the editor.
    const retained = new Set([...(current.state?.fields ?? []), ...(state?.fields ?? [])].map(field => field.id));
    if ([...fieldIds.keys()].some(id => !retained.has(id))) fieldIds = new Map([...fieldIds].filter(([id]) => retained.has(id)));
  }
  const sized = resizeColumnIds(current.ids, width);
  let nextId = Math.max(current.nextFieldId, Math.max(0, ...sized) + 1);
  if (!state?.fields || state.fields.length !== width) {
    return sized === current.ids && !stateChanged ? current : { ids: sized, fieldIds, nextFieldId: nextId, state };
  }
  // On adoption, keep the current view positions. Afterwards, follow known UUIDs through moves.
  const adoptPositions = !replaced && fieldIds.size === 0;
  let resolved = fieldIds;
  const ids = state.fields.map(({ id }, column) => {
    const known = resolved.get(id);
    if (known !== undefined) return known;
    const assigned = adoptPositions ? sized[column] : nextId++;
    if (resolved === fieldIds) resolved = new Map(fieldIds);
    resolved.set(id, assigned);
    return assigned;
  });
  return resolved === current.fieldIds && !stateChanged
    && ids.length === current.ids.length && ids.every((id, index) => id === current.ids[index])
    ? current : { ids, fieldIds: resolved, nextFieldId: nextId, state };
}

function textField(): TableField { return { id: crypto.randomUUID(), kind: 'text' }; }

function TableFormulaControl({ expression, sourceColumns, disabled, onApply }: {
  expression: string; sourceColumns: { label: string; letter: string }[]; disabled: boolean; onApply: (value: string) => void;
}) {
  const [value, setValue] = useState(expression);
  const hint = useId();
  const input = useRef<HTMLInputElement>(null);
  return <div className="table-editor-formula">
    <label>{t('Formule par ligne')}<input ref={input} value={value} maxLength={240} disabled={disabled} aria-describedby={hint}
      onChange={event => setValue(event.currentTarget.value)}/></label>
    <p id={hint}>{t('Utilisez les lettres des colonnes décimales, des nombres et les signes + − × ÷.')}</p>
    <div className="table-editor-resize">
      {!!sourceColumns.length && <label>{t('Ajouter une colonne décimale')}<select value="" disabled={disabled} onChange={event => {
        const letter = event.currentTarget.value;
        setValue(current => (current.trimEnd() + ' ' + letter).trimStart().slice(0, 240));
        input.current?.focus();
      }}>
        <option value="" disabled>{t('Choisir une colonne')}</option>
        {sourceColumns.map(({ label, letter }) => <option key={letter} value={letter}>{letter} · {label}</option>)}
      </select></label>}
      <button className="button button-secondary" type="button" disabled={disabled || !value.trim() || value === expression}
        onClick={() => onApply(value)}>{t('Appliquer au brouillon')}</button>
      {expression && <button className="text-button" type="button" disabled={disabled}
        onClick={() => onApply('')}>{t('Retirer la formule')}</button>}
    </div>
  </div>;
}

function columnIndex(ids: number[], id: number | null) {
  const index = id === null ? -1 : ids.indexOf(id);
  return index < 0 ? null : index;
}

function selectedColumnId(ids: number[], value: string) {
  return value === '' ? null : ids[Number(value)] ?? null;
}

export default function TableEditor({ text, canEdit, paused = false, canReplicateContent = true, expansion, columnFields, rowFormulas, rowRelations, richCells,
  readTimelineResizeAnchor, viewContext, linkedView, onSave }: Props) {
  const expanded = expansion?.expanded ?? false;
  const canAdjustView = linkedView?.adjustable !== false;
  const canChangeStructure = canEdit && !linkedView;
  const source = text ?? null;
  const original = useMemo(() => parseTableText(text), [text]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [presentation, setPresentation] = useState<'grid' | 'kanban' | 'timeline'>('grid');
  const [linkedEditMode, setLinkedEditMode] = useState<typeof presentation>();
  const [kanbanGroupId, setKanbanGroupId] = useState<number | null>(null);
  const [kanbanTitleId, setKanbanTitleId] = useState<number | null>(null);
  const [timelineSettings, setTimelineSettings] = useState(defaultTableTimelineSettings);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [workbookError, setWorkbookError] = useState('');
  const [query, setQuery] = useState('');
  const [filterColumnId, setFilterColumnId] = useState<number | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'any'>('all');
  const [filterRules, setFilterRules] = useState<TableFilterDraft[]>([]);
  const nextFilterId = useRef(0);
  const [sortColumnId, setSortColumnId] = useState<number | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [groupColumnId, setGroupColumnId] = useState<number | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState(noCollapsedGroups);
  const [rowSelection, setRowSelection] = useState(emptyRowSelection);
  const [columnCalculations, setColumnCalculations] = useState(() => new Map<number, ColumnCalculation>());
  const [confirmed, setConfirmed] = useState<ConfirmedColumns>(() => ({
    ids: resizeColumnIds([], original[0].length), fieldIds: new Map(), nextFieldId: original[0].length,
  }));
  const [columnDisplayOrder, setColumnDisplayOrder] = useState<number[] | null>(null);
  const [hiddenColumnIds, setHiddenColumnIds] = useState(noHiddenColumns);
  const [structureColumnId, setStructureColumnId] = useState<number | null>(null);
  const nextDraftColumnId = useRef(-1);
  const [displaySettingsOpen, setDisplaySettingsOpen] = useState(false);
  const [calculationsOpen, setCalculationsOpen] = useState(false);
  const [structureOpen, setStructureOpen] = useState(false);
  const expansionTrigger = useRef<HTMLButtonElement>(null);
  const wasExpanded = useRef(expanded);
  const submission = useRef<{ text: string; fieldChange?: TableFieldChange } | null>(null);
  const gridScroll = useRef<HTMLDivElement>(null);
  const [richSelection, setRichSelection] = useState<RichCellSelection>();
  /** Cellule choisie avant l’arrivée des types de colonnes, dans le contenu affiché alors. */
  const awaitingRichCell = useRef<{ row: number; column: number; source: string | null } | null>(null);
  const [richCellDraft, setRichCellDraft] = useState<{ anchor: TableRichCellAnchor; address: string; scope: string }>();
  const [richInitialization, setRichInitialization] = useState<RichCellInitialization>();
  const richCellOrigin = useRef<HTMLElement | null>(null);
  const restoreRichCellFocus = useRef<TableRichCellAnchor | null>(null);
  const selectVisibleRows = useRef<HTMLInputElement>(null);
  const groupId = useId();
  const editingGroupCell = useRef<HTMLTextAreaElement | null>(null);
  const reorderedColumnButton = useRef<HTMLButtonElement | null>(null);
  const activeDraft = canEdit || paused ? draft : null;
  // Les cellules changées et pas encore enregistrées reviennent à leur auteur si le volet se ferme ou passe en lecture.
  const writing = useUnsavedWriting(useMemo(() => draft?.rows.flatMap((row, index) =>
    row.filter((cell, column) => cell.trim() && cell !== draft.reference[index]?.[column])).join('\n') ?? '', [draft]));
  useLayoutEffect(() => {
    if (canEdit || paused || !draft || pending) return;
    writing.giveBack();
    setDraft(null);
  }, [canEdit, draft, paused, pending, writing]);
  const rows = activeDraft?.rows ?? original;
  const columns = rows[0].length;
  const originalWidth = original[0].length;
  const availableFields = columnFields?.fields && columnFields.fields.length !== originalWidth ? undefined : columnFields;
  const linkedFieldsUnavailable = Boolean(linkedView && !availableFields?.fields);
  const canChoosePresentation = !linkedView || (canAdjustView && !canEdit && !linkedFieldsUnavailable);
  const canEditLinkedViews = !!linkedView && canEdit && canAdjustView && !linkedFieldsUnavailable
    && availableFields?.rowLayout?.ids.length === original.length - 1;
  const canEditLinkedTimeline = canEditLinkedViews && availableFields?.fields?.some(field => field.kind === 'date');
  const linkedMode = linkedEditMode ?? presentation;
  const mode = canEditLinkedViews ? (linkedMode === 'timeline' && !canEditLinkedTimeline ? 'grid' : linkedMode)
    : canChoosePresentation ? presentation : 'grid';
  const gridMode = mode === 'grid';
  const kanban = mode === 'kanban';
  const confirmedColumns = useMemo(() => reconcileColumns(confirmed, originalWidth, availableFields), [confirmed, originalWidth, availableFields]);
  const confirmedColumnIds = confirmedColumns.ids;
  const confirmedLayout = confirmedColumns.state?.fields;
  const fields = activeDraft ? activeDraft.fields : confirmedLayout?.length === columns ? confirmedLayout : null;
  const rowLayout = activeDraft ? activeDraft.rowLayout : confirmedColumns.state?.rowLayout;
  const cellFormats = linkedView ? undefined : richCells?.formats;
  const formatsByCell = useMemo(() => new Map(cellFormats?.cells.map(entry => [`${entry.rowId}/${entry.columnId}`, entry.format])), [cellFormats]);
  const richDraftScope = !linkedView && richCells?.save ? richCells.scope : undefined;
  const richScope = canEdit ? richDraftScope : undefined;
  const activeCellEditor = richCellDraft?.scope === richDraftScope ? richCellDraft : undefined;
  const draftColumnIds = activeDraft?.columnIds;
  const columnIds = draftColumnIds ?? confirmedColumnIds;
  const displayOrder = columnDisplayOrder
    ? [...columnDisplayOrder, ...columnIds.filter(id => !columnDisplayOrder.includes(id))]
    : columnIds;
  const displayedColumnIds = displayOrder.filter(id => columnIds.includes(id));
  const shownColumnIds = displayedColumnIds.filter(id => !hiddenColumnIds.has(id));
  const fallbackColumnId = shownColumnIds.length ? null : displayedColumnIds[0];
  const visibleColumnIds = fallbackColumnId === null ? shownColumnIds : [fallbackColumnId];
  const visibleColumns = visibleColumnIds.map(id => columnIds.indexOf(id));
  const activeFilterColumn = columnIndex(columnIds, filterColumnId);
  const activeSortColumn = columnIndex(columnIds, sortColumnId);
  const activeGroupColumn = columnIndex(columnIds, groupColumnId);
  const structureColumn = columnIndex(columnIds, structureColumnId) ?? 0;
  const filterColumns = columnIds.map((id, index) => ({ id, label: rows[0][index]?.trim() || t('Colonne {letter}', { letter: columnLabel(index) }),
    kind: fields?.[index]?.kind ?? 'text' as const, fieldId: fields?.[index]?.id }));
  const textColumns = filterColumns.filter(column => column.kind === 'text');
  const kanbanGroup = textColumns.find(column => column.id === kanbanGroupId) ?? textColumns[1] ?? textColumns[0];
  const kanbanTitle = filterColumns.find(column => column.id === kanbanTitleId)
    ?? filterColumns.find(column => column.id !== kanbanGroup?.id) ?? filterColumns[0];
  const kanbanGroupColumn = kanbanGroup ? columnIds.indexOf(kanbanGroup.id) : -1;
  const kanbanTitleColumn = kanbanTitle ? columnIds.indexOf(kanbanTitle.id) : -1;
  const kanbanTitleEditable = kanbanGroupColumn >= 0 && kanbanTitleColumn >= 0
    && kanbanTitleColumn !== kanbanGroupColumn && !fields?.[kanbanTitleColumn]?.formula;
  const visibleFilterRules = filterRules.flatMap(rule => {
    const column = filterColumns.findIndex(column => column.id === rule.columnId);
    if (column === -1) return [];
    const kind = filterColumns[column].kind;
    const operators = tableFilterOperators(kind);
    const operator = operators.includes(rule.operator) ? rule.operator : operators[0];
    return [{ ...rule, column, kind, operator }];
  });
  const rememberedFields = viewContext?.localKeyMode === 'account' ? confirmed.state : undefined;
  const viewFields = availableFields ?? (rememberedFields?.fields && rememberedFields.fields.length !== originalWidth ? undefined : rememberedFields);
  const stableViewLayout = !activeDraft || !!viewFields && sameTableFieldLayout(activeDraft.fields, viewFields.fields)
    && columnIds.length === confirmedColumnIds.length && columnIds.every((id, index) => id === confirmedColumnIds[index])
    && (viewFields.fields !== null || rows[0].every((label, index) => label === original[0][index]));
  const savedViewGrid = useMemo<TableViewGrid | null>(() => viewFields && canReplicateContent && stableViewLayout
    ? { columnIds: confirmedColumnIds, headers: original[0], fields: viewFields.fields, legacyColumnIds: viewFields.rowLayout?.legacyColumnIds, source } : null,
  [viewFields, canReplicateContent, confirmedColumnIds, original, source, stableViewLayout]);
  const currentViewGrid = useRef(savedViewGrid);
  currentViewGrid.current = savedViewGrid;
  const visible = tableViewRowIndices(rows, { query, filterColumn: activeFilterColumn, sortColumn: activeSortColumn, sortDirection,
    filters: { mode: filterMode, rules: visibleFilterRules } }, activeDraft?.reference);
  const submittedFields = submission.current?.fieldChange;
  const currentIsSubmitted = pending && submission.current?.text === source && (!submittedFields || !!availableFields
    && availableFields.generation === submittedFields.expected.generation && sameTableFieldLayout(availableFields.fields, submittedFields.fields)
    && sameTableRowLayout(availableFields.rowLayout, submittedFields.rowLayout ?? undefined));
  const fieldsChanged = !!activeDraft && !!availableFields && (activeDraft.sourceFields
    ? !sameTableFieldState(activeDraft.sourceFields, availableFields) : availableFields.fields !== null);
  const conflict = !!activeDraft && (activeDraft.source !== source || fieldsChanged) && !currentIsSubmitted;
  const waitingForFields = !!activeDraft && (activeDraft.fields !== null || !!activeDraft.sourceFields?.fields) && !availableFields;
  const canStageCellChange = canEdit && !pending && !conflict && !!availableFields;
  const matchingRows = visible.slice(1);
  const groups = activeGroupColumn === null ? null : [...groupTableRows(rows, matchingRows, activeGroupColumn, activeDraft?.reference)];
  const visibleDataRows = groups ? groups.flatMap(([value, indices]) => collapsedGroups.has(value) ? [] : indices) : matchingRows;
  const selectedRows = visibleDataRows.filter(index => rowSelection.indices.has(index)).sort((left, right) => left - right);
  const selectedCount = selectedRows.length;
  const allVisibleSelected = selectedCount > 0 && selectedCount === visibleDataRows.length;
  const partiallySelected = selectedCount > 0 && !allVisibleSelected;
  // Les colonnes typées gardent les bornes que leur donne la base de données.
  const { rows: rowLimit, columns: columnLimit } = fields ? ordinaryTable : tableCapacity;
  const duplicateFits = rows.length + selectedCount <= rowLimit;
  const valueChangesRows = !fields?.[rowSelection.column]?.formula
    && selectedRows.some(index => rows[index][rowSelection.column] !== rowSelection.value);
  const richCandidate = richSelection && availableFields?.generation === richSelection.generation ? richSelection : undefined;
  const richCandidateColumn = availableFields?.fields?.findIndex(field => field.id === richCandidate?.columnId && field.kind === 'text' && !field.formula) ?? -1;
  const richCandidateRow = richCandidate?.rowId ? (availableFields?.rowLayout?.ids.indexOf(richCandidate.rowId) ?? -1) + 1
    : richCandidate?.row ?? 0;
  const richCandidateVisible = richCandidateColumn >= 0 && visibleColumns.includes(richCandidateColumn) && visibleDataRows.includes(richCandidateRow);

  function cellFormat(row: number, column: number) {
    const rowId = rowLayout?.ids[row - 1];
    const columnId = fields?.[column]?.id;
    return rowId && columnId ? formatsByCell.get(`${rowId}/${columnId}`) : undefined;
  }

  function rememberRichCell(row: number, column: number) {
    awaitingRichCell.current = availableFields ? null : { row, column, source };
    const field = availableFields?.fields?.[column];
    setRichSelection(richScope && availableFields && !activeDraft && row > 0 && field?.kind === 'text' && !field.formula
      ? { row, columnId: field.id, generation: availableFields.generation, rowId: availableFields.rowLayout?.ids[row - 1] } : undefined);
  }

  useEffect(() => {
    const awaiting = awaitingRichCell.current;
    if (!awaiting || !availableFields) return;
    awaitingRichCell.current = null;
    if (awaiting.source === source && !activeDraft) rememberRichCell(awaiting.row, awaiting.column);
  });

  function openConfirmedRichCell(state: TableFieldState, rowId: string, columnId: string, scope: string, observedRevision: number) {
    const row = (state.rowLayout?.ids.indexOf(rowId) ?? -1) + 1;
    const column = state.fields?.findIndex(field => field.id === columnId && field.kind === 'text' && !field.formula) ?? -1;
    const expectedText = row > 0 && column >= 0 ? original[row]?.[column] : undefined;
    if (expectedText === undefined) return;
    if (richCells?.ownWords?.(row, column)) { setError(t('Cette cellule a déjà des mots mis en forme sur le tableau blanc. Modifiez-les là-bas, dans la cellule.')); return; }
    const format = formatsByCell.get(`${rowId}/${columnId}`);
    if (format && format.basis !== expectedText.replace(/\r\n?/gu, '\n')) {
      setError(t('Attendez la synchronisation du format de la cellule.'));
      return;
    }
    setRichCellDraft({ scope, address: `${columnLabel(column)}${row + 1}`, anchor: {
      observedRevision, expectedTableFields: state, rowId, columnId, expectedText,
      expectedTextFormat: format ? { version: 1, label: format } : null,
    } });
  }

  function requestRichCell(row: number, column: number, trigger: HTMLElement) {
    const state = availableFields;
    const field = state?.fields?.[column];
    if (!richScope || !richCells || !state?.fields || activeCellEditor || richInitialization || activeDraft || submission.current
      || row <= 0 || !original[row] || field?.kind !== 'text' || field.formula) return;
    richCellOrigin.current = trigger;
    if (state.rowLayout) {
      const rowId = state.rowLayout.ids[row - 1];
      if (rowId) openConfirmedRichCell(state, rowId, field.id, richScope, richCells.observedRevision);
      return;
    }
    if (source === null) return;
    const rowLayout = { ids: original.slice(1).map(() => crypto.randomUUID()), edges: [] };
    const fieldChange = { expected: state, fields: state.fields, rowLayout };
    const attempt = { text: source, fieldChange };
    const needsIdentity = { scope: richScope, source, observedRevision: richCells.observedRevision,
      rowId: rowLayout.ids[row - 1], columnId: field.id, state: { ...state, rowLayout } };
    const finish = (accepted: boolean, message = saveFailure) => {
      if (submission.current !== attempt) return;
      submission.current = null;
      setPending(false);
      if (accepted) setRichInitialization(needsIdentity);
      else setError(message);
    };
    submission.current = attempt;
    setPending(true);
    setError('');
    try {
      if (!onSave(source, source, { accept: () => finish(true), reject: message => finish(false, message) }, fieldChange)) {
        finish(false, t('Attendez la synchronisation de la grille, puis réessayez.'));
      }
    } catch (cause) { finish(false, cause instanceof Error ? cause.message : saveFailure); }
  }

  function closeRichCell() {
    if (activeCellEditor) restoreRichCellFocus.current = activeCellEditor.anchor;
    setRichCellDraft(undefined);
  }

  useLayoutEffect(() => {
    if (richCellDraft && richCellDraft.scope !== richDraftScope) {
      setRichCellDraft(undefined);
      richCellOrigin.current = null;
    }
    if (!activeCellEditor && restoreRichCellFocus.current) {
      const { rowId, columnId } = restoreRichCellFocus.current;
      restoreRichCellFocus.current = null;
      const origin = richCellOrigin.current;
      richCellOrigin.current = null;
      const cell = gridScroll.current?.querySelector<HTMLElement>(`[data-rich-cell-target="${CSS.escape(`${rowId}/${columnId}`)}"]`);
      const target = origin?.isConnected && !origin.matches(':disabled') ? origin : cell ?? gridScroll.current;
      target?.focus({ preventScroll: true });
    }
    if (!richInitialization) return;
    const { state, rowId, columnId, scope, source: requestedSource, observedRevision } = richInitialization;
    if (!richCells || scope !== richScope || source !== requestedSource || (availableFields && availableFields.generation !== state.generation)) {
      setRichInitialization(undefined);
      if (scope === richScope) setError(t('La grille a changé. Sélectionnez de nouveau la cellule.'));
      return;
    }
    if (richCells.observedRevision > observedRevision && availableFields?.rowLayout) {
      setRichInitialization(undefined);
      if (sameTableFieldState(state, availableFields)) openConfirmedRichCell(availableFields, rowId, columnId, scope, richCells.observedRevision);
      else setError(t('La disposition a changé. Sélectionnez de nouveau la cellule.'));
    }
  });

  useLayoutEffect(() => {
    setRowSelection(emptyRowSelection);
  }, [source, canEdit]);

  useLayoutEffect(() => {
    if (selectedCount === rowSelection.indices.size) return;
    const visibleIndices = new Set(visibleDataRows);
    setRowSelection(current => {
      const indices = new Set([...current.indices].filter(index => visibleIndices.has(index)));
      return indices.size ? { ...current, indices } : emptyRowSelection;
    });
  }, [rowSelection.indices, selectedCount, visibleDataRows]);

  useLayoutEffect(() => {
    if (selectVisibleRows.current) selectVisibleRows.current.indeterminate = partiallySelected;
  }, [partiallySelected, canEdit, expanded, gridMode]);

  useLayoutEffect(() => {
    if (wasExpanded.current && !expanded) expansionTrigger.current?.focus({ preventScroll: true });
    wasExpanded.current = expanded;
  }, [expanded]);

  useLayoutEffect(() => {
    // Un brouillon pas encore envoyé attend la fin d’une pause ; un envoi en cours suit son chemin sans le volet.
    if (!canEdit && (!paused || pending)) {
      setDraft(null);
      setLinkedEditMode(undefined);
      setPending(false);
      setSaved(false);
      setError('');
    }
    return () => { submission.current = null; };
  }, [canEdit, paused]);

  useLayoutEffect(() => {
    if (confirmedColumns !== confirmed) setConfirmed(confirmedColumns);
  }, [confirmed, confirmedColumns]);

  useLayoutEffect(() => {
    // Keep confirmed-column preferences available while a structural draft can still be cancelled.
    const retained = new Set([...confirmedColumnIds, ...(draftColumnIds ?? [])]);
    const keep = (id: number | null) => id !== null && retained.has(id) ? id : null;
    setFilterColumnId(keep);
    setSortColumnId(keep);
    setStructureColumnId(keep);
    setKanbanGroupId(keep);
    setKanbanTitleId(keep);
    if (groupColumnId !== null && !retained.has(groupColumnId)) {
      setGroupColumnId(null);
      setCollapsedGroups(noCollapsedGroups);
    }
    setColumnCalculations(current => {
      if ([...current.keys()].every(id => retained.has(id))) return current;
      return new Map([...current].filter(([id]) => retained.has(id)));
    });
    setColumnDisplayOrder(current => current?.some(id => !retained.has(id)) ? current.filter(id => retained.has(id)) : current);
    setHiddenColumnIds(current => {
      const next = [...current].filter(id => retained.has(id) && (draftColumnIds || id !== fallbackColumnId));
      return next.length === current.size ? current : new Set(next);
    });
  }, [confirmedColumnIds, draftColumnIds, fallbackColumnId, groupColumnId]);

  useLayoutEffect(() => {
    const input = editingGroupCell.current;
    editingGroupCell.current = null;
    if (!input?.isConnected || document.activeElement === input) return;
    const { selectionStart, selectionEnd, selectionDirection } = input;
    input.focus();
    input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
  });

  useLayoutEffect(() => {
    const button = reorderedColumnButton.current;
    reorderedColumnButton.current = null;
    if (button?.isConnected && document.activeElement !== button) button.focus();
  }, [columnDisplayOrder]);

  function changeColumnVisibility(id: number, visible: boolean) {
    if (!visible && visibleColumnIds.length === 1) return;
    setHiddenColumnIds(current => {
      const next = new Set(current);
      if (visible) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function moveDisplayedColumn(id: number, offset: -1 | 1, button: HTMLButtonElement) {
    const neighbour = visibleColumnIds[visibleColumnIds.indexOf(id) + offset];
    if (neighbour === undefined) return;
    const next = displayOrder.slice();
    const from = next.indexOf(id);
    const to = next.indexOf(neighbour);
    [next[from], next[to]] = [next[to], next[from]];
    if (document.activeElement === button) reorderedColumnButton.current = button;
    setColumnDisplayOrder(next.length === columns && next.every((id, index) => id === columnIds[index]) ? null : next);
  }

  function change(next: TableRows, reference = activeDraft?.reference ?? original, nextColumnIds = columnIds,
    nextFields = fields, sourceFields = activeDraft ? activeDraft.sourceFields : confirmedColumns.state, nextRowLayout = rowLayout) {
    if (!canEdit || submission.current) return;
    setDraft({ source: activeDraft ? activeDraft.source : source, sourceFields,
      rows: applyTableFormulas(next, nextFields), reference, columnIds: nextColumnIds, fields: nextFields, rowLayout: nextRowLayout });
    setError('');
    setSaved(false);
  }

  function changeStructure(next: TableRows, reference?: TableRows, nextColumnIds?: number[], nextFields?: TableFieldLayout) {
    if (!canChangeStructure || submission.current) return;
    change(next, reference, nextColumnIds, nextFields);
    setRowSelection(emptyRowSelection);
  }

  function changeRows(next: TableRows, retained: (number | null)[], reference?: TableRows) {
    if (!canChangeStructure || submission.current) return;
    change(next, reference, undefined, undefined, undefined, projectTableRows(rowLayout, retained));
    setRowSelection(emptyRowSelection);
  }

  function changeRelation(prerequisite: TableRelationAnchor, blocked: TableRelationAnchor, add: boolean) {
    if (!rowRelations || !canChangeStructure || !availableFields || conflict || submission.current) return;
    const isCurrent = ({ index, id, cells }: TableRelationAnchor) => rows[index + 1] === cells
      && (rowLayout?.ids[index] ?? String(index)) === id;
    if (!isCurrent(prerequisite) || !isCurrent(blocked)) {
      setError(t('Une ligne a changé. Choisissez de nouveau les lignes à relier.'));
      return;
    }
    const nextFields = fields ?? rows[0].map(textField);
    const preservesColumns = !availableFields.fields && !fields && columnIds.length === confirmedColumnIds.length
      && columnIds.every((id, index) => id === confirmedColumnIds[index] && rows[0][index] === original[0][index]);
    const current = rowLayout ?? { ids: rows.slice(1).map(() => crypto.randomUUID()), edges: [],
      ...(preservesColumns && { legacyColumnIds: nextFields.map(field => field.id) }) };
    const from = current.ids[prerequisite.index];
    const to = current.ids[blocked.index];
    const edges = add ? [...current.edges, [from, to]] : current.edges.filter(edge => edge[0] !== from || edge[1] !== to);
    try {
      const next = normalizeTableRowLayout({ ...current, edges });
      change(rows, undefined, undefined, nextFields, undefined, next);
      return next;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('La dépendance n’a pas pu être ajoutée.'));
    }
  }

  function appendRow(cells = Array<string>(columns).fill(''), reference?: TableRows) {
    if (!canChangeStructure || pending || submission.current || rows.length >= rowLimit) return false;
    changeRows([...rows, cells], [...rows.slice(1).map((_, index) => index), null], reference);
    return true;
  }

  function createKanbanCard(groupValue: string, title: string) {
    if (!canChangeStructure || !canStageCellChange || kanbanGroupColumn < 0 || fields?.[kanbanGroupColumn]?.formula
      || !rows.slice(1).some(cells => cells[kanbanGroupColumn] === groupValue)) return false;
    const cells = Array<string>(columns).fill('');
    cells[kanbanGroupColumn] = groupValue;
    if (kanbanTitleEditable) cells[kanbanTitleColumn] = title;
    try {
      const next = applyTableFormulas([...rows, cells], fields);
      validateTableFieldCells(serializeTableText(next), fields);
      const reference = (activeDraft?.reference ?? original).slice();
      // Kanban cards start with values the current view can filter and sort.
      reference[rows.length] = next[rows.length];
      return appendRow(cells, reference);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : saveFailure);
      return false;
    }
  }

  function renameKanbanCard(index: number, before: string[], fieldId: number, title: string) {
    if (!canChangeStructure || !canStageCellChange || submission.current || !kanbanTitleEditable
      || columnIds[kanbanTitleColumn] !== fieldId || !matchingRows.includes(index) || rows[index] !== before || title.length > tableCellLimit) return false;
    if (before[kanbanTitleColumn] === title) return true;
    const next = rows.slice();
    next[index] = before.slice();
    next[index][kanbanTitleColumn] = title;
    change(next);
    return true;
  }

  function moveKanbanRow(index: number, value: string) {
    if (!canStageCellChange || submission.current || kanbanGroupColumn < 0 || value.length > tableCellLimit
      || !matchingRows.includes(index) || rows[index][kanbanGroupColumn] === value) return false;
    if (linkedView && (!canEditLinkedViews || !rowLayout?.ids[index - 1] || !linkedView.canStageEdit())) return false;
    const next = rows.slice();
    next[index] = rows[index].slice();
    next[index][kanbanGroupColumn] = value;
    change(next);
    return true;
  }

  function changeTimelineDates({ index, rowId, before, startId, endId, start, end }: TableTimelineDateEdit) {
    if (!canStageCellChange || submission.current || !matchingRows.includes(index) || rows[index] !== before
      || (rowLayout?.ids[index - 1] ?? index) !== rowId) return false;
    if (linkedView && (!canEditLinkedTimeline || typeof rowId !== 'string' || !linkedView.canStageEdit())) return false;
    const first = columnIndex(columnIds, startId);
    const last = columnIndex(columnIds, endId);
    if (first === null || fields?.[first]?.kind !== 'date') return false;
    if (endId !== null && (last === null || last === first || fields?.[last]?.kind !== 'date')) return false;
    if (!tableTimelineDatesAreValid(start.trim(), end.trim()) || last === null && end !== '') return false;
    const next = rows.slice();
    const updated = before.slice();
    updated[first] = start;
    if (last !== null) updated[last] = end;
    if (updated.every((value, column) => value === before[column])) return false;
    next[index] = updated;
    change(next);
    return true;
  }

  function addColumn() {
    if (!canEdit || submission.current || columns >= columnLimit) return;
    const id = nextDraftColumnId.current--;
    changeStructure(rows.map(row => [...row, '']), undefined, [...columnIds, id], fields ? [...fields, textField()] : null);
  }

  function projectColumns(order: number[]) {
    const project = (row: string[]) => order.map(index => row[index] ?? '');
    changeStructure(rows.map(project), (activeDraft?.reference ?? original).map(project),
      order.map(index => columnIds[index]), fields && order.map(index => fields[index]));
  }

  function moveColumn(index: number, offset: -1 | 1) {
    const target = index + offset;
    if (!canEdit || submission.current || target < 0 || target >= columns) return;
    const order = columnIds.map((_, position) => position);
    [order[index], order[target]] = [order[target], order[index]];
    setStructureColumnId(columnIds[index]);
    projectColumns(order);
  }

  function removeColumn(index: number) {
    if (!canEdit || submission.current || columns <= 1) return;
    if (fields?.some(field => field.formula?.some(token => typeof token === 'object' && 'fieldId' in token && token.fieldId === fields[index].id))) {
      setError(t('Modifiez les formules qui utilisent cette colonne avant de la retirer.'));
      return;
    }
    projectColumns(columnIds.map((_, position) => position).filter(position => position !== index));
  }

  function changeColumnName(index: number, name: string) {
    if (rows[0][index] === name) return;
    const heading = rows[0].slice();
    heading[index] = name;
    change([heading, ...rows.slice(1)]);
  }

  function changeColumnKind(index: number, kind: FieldKind) {
    if (!canEdit || submission.current || !availableFields || conflict || (fields?.[index].kind ?? 'text') === kind) return;
    const next = fields?.slice() ?? columnIds.map(textField);
    next[index] = { id: next[index].id, kind };
    changeFieldLayout(next);
  }

  function changeFieldLayout(next: TableField[]) {
    try {
      change(rows, undefined, undefined, normalizeTableFieldLayout(next), activeDraft?.sourceFields ?? availableFields);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('La formule est invalide.'));
    }
  }

  function editFormula(index: number, expression: string) {
    if (!canChangeStructure || !availableFields || !rowFormulas || submission.current || conflict) return;
    const next = fields?.slice() ?? columnIds.map(textField);
    try {
      const formula = expression.trim() ? parseTableFormula(expression, next, index) : undefined;
      if (!formula && !next[index].formula) return;
      next[index] = { id: next[index].id, kind: 'decimal', ...(formula && { formula }) };
      changeFieldLayout(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('La formule est invalide.'));
    }
  }

  function selectRow(index: number, checked: boolean) {
    setRowSelection(current => {
      const indices = new Set(current.indices);
      if (checked) indices.add(index);
      else indices.delete(index);
      return { ...current, indices };
    });
  }

  function applyRowValue() {
    if (!valueChangesRows || rowSelection.value.length > tableCellLimit) return;
    if (selectedRows.some(index => rows[index][rowSelection.column] !== rowSelection.value && cellFormat(index, rowSelection.column))) {
      setError(t('Modifiez les cellules enrichies dans leur éditeur dédié.'));
      return;
    }
    const next = rows.slice();
    for (const index of selectedRows) {
      const row = rows[index].slice();
      row[rowSelection.column] = rowSelection.value;
      next[index] = row;
    }
    change(next);
  }

  function duplicateRows() {
    if (!selectedCount || !duplicateFits) return;
    if (cellFormats && selectedRows.some(row => rows[row].some((_, column) => cellFormat(row, column)))) {
      setError(t('La duplication de lignes ne conserve pas encore les formats des cellules enrichies.'));
      return;
    }
    changeRows([...rows, ...selectedRows.map(index => rows[index].slice())],
      [...rows.slice(1).map((_, index) => index), ...selectedRows.map(() => null)]);
    gridScroll.current?.focus();
  }

  function removeRows() {
    if (!selectedCount) return;
    const indices = new Set(selectedRows);
    const keep = (_row: string[], index: number) => !indices.has(index);
    const reference = (activeDraft?.reference ?? original).slice();
    // Splice keeps reference gaps for any rows previously added from the grid.
    for (const index of selectedRows.slice().reverse()) reference.splice(index, 1);
    changeRows(rows.filter(keep), rows.slice(1).flatMap((_, index) => indices.has(index + 1) ? [] : [index]), reference);
    gridScroll.current?.focus();
  }

  function edit(row: number, column: number, input: HTMLTextAreaElement) {
    if (!canEdit || submission.current || row > 0 && fields?.[column]?.formula) return;
    const next = rows.slice();
    next[row] = rows[row].slice();
    next[row][column] = input.value;
    if (row > 0 && column === activeGroupColumn && activeDraft && !activeDraft.reference[row]) {
      // A new row can move between groups while its value is still being typed.
      if (document.activeElement === input) editingGroupCell.current = input;
      const value = input.value.trim();
      if (collapsedGroups.has(value)) setCollapsedGroups(current => {
        const groups = new Set(current);
        groups.delete(value);
        return groups;
      });
    }
    change(next);
  }

  function pasteRange(row: number, column: number, event: ClipboardEvent<HTMLTextAreaElement>) {
    if (!canEdit || submission.current) return;
    const text = event.clipboardData.getData('text/plain');
    const tellCut = (pasted: string) => {
      const cut = cutFromPaste(event.currentTarget, pasted, tableCellLimit);
      if (cut) setError(cutPasteNotice(cut, tableCellLimit));
    };
    if (!text.includes('\t') && (!/[\r\n]/u.test(text) || !/<table(?:\s|>)/iu.test(event.clipboardData.getData('text/html')))) { if (!event.currentTarget.readOnly) tellCut(text); return; }
    const fitsClipboard = text.length <= csvFileByteLimit && new TextEncoder().encode(text).byteLength <= csvFileByteLimit;
    const block = fitsClipboard ? readCopiedRows(text.replace(/^\uFEFF/u, '')) : null;
    event.preventDefault();
    // Une cellule seule arrive du tableur avec un saut de ligne à lui.
    if (block?.length === 1 && block[0].length === 1) { tellCut(block[0][0]); document.execCommand('insertText', false, block[0][0]); return; }
    if (!fitsClipboard) { setError(t('Le bloc à coller dépasse la taille maximale.')); return; }
    if (!block?.length) { setError(t('Les guillemets du bloc à coller sont mal formés.')); return; }
    const width = block[0].length;
    if (block.some(cells => cells.length !== width)) { setError(t('Les lignes du bloc doivent avoir le même nombre de cellules.')); return; }

    const displayedRows = [0, ...visibleDataRows];
    const startRow = displayedRows.indexOf(row);
    const startColumn = visibleColumns.indexOf(column);
    if (startRow < 0 || startColumn < 0 || startRow + block.length > displayedRows.length || startColumn + width > visibleColumns.length) {
      setError(t('Le bloc dépasse les cellules visibles. Affichez plus de lignes ou de colonnes.'));
      return;
    }
    if (startRow + block.length > 1 && visibleColumns.slice(startColumn, startColumn + width).some(index => fields?.[index]?.formula)) {
      setError(t('Le bloc recouvre une colonne à formule. Collez-le dans des colonnes à saisir.'));
      return;
    }
    if (cellFormats && block.some((cells, rowOffset) =>
      cells.some((value, columnOffset) => {
        const row = displayedRows[startRow + rowOffset];
        const column = visibleColumns[startColumn + columnOffset];
        return value.replace(/\r\n?/gu, '\n') !== rows[row][column] && cellFormat(row, column);
      }))) {
      setError(t('Le bloc recouvre une cellule enrichie. Modifiez-la dans son éditeur dédié.'));
      return;
    }
    const next = rows.slice();
    block.forEach((cells, offset) => {
      const rowIndex = displayedRows[startRow + offset];
      const updated = rows[rowIndex].slice();
      cells.forEach((cell, index) => { updated[visibleColumns[startColumn + index]] = cell.replace(/\r\n?/gu, '\n'); });
      next[rowIndex] = updated;
    });
    try {
      serializeTableText(next);
      change(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Le bloc n’a pas pu être collé.'));
    }
  }

  function toggleGroup(value: string) {
    setCollapsedGroups(current => {
      const groups = new Set(current);
      if (!groups.delete(value)) groups.add(value);
      return groups;
    });
  }

  function undoDraft() {
    if (submission.current) return;
    setDraft(null);
    setRowSelection(emptyRowSelection);
    setError('');
    setSaved(false);
  }

  function save() {
    if (!canEdit || !activeDraft || conflict || waitingForFields || linkedView?.refreshing || submission.current) return;
    const fieldChange = activeDraft.fields && activeDraft.sourceFields ? { expected: activeDraft.sourceFields, fields: activeDraft.fields,
      ...(activeDraft.rowLayout && { rowLayout: activeDraft.rowLayout }) } : undefined;
    if (activeDraft.fields && !fieldChange) {
      setError(t('Rechargez les types de colonnes avant d’enregistrer.'));
      return;
    }
    let next: string;
    try {
      next = serializeTableText(activeDraft.rows);
      if (fieldChange) validateTableFieldCells(next, fieldChange.fields);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : saveFailure);
      return;
    }
    if (next === source && (!fieldChange || sameTableFieldLayout(fieldChange.expected.fields, fieldChange.fields)
      && sameTableRowLayout(fieldChange.expected.rowLayout, fieldChange.rowLayout))) {
      undoDraft();
      return;
    }
    const attempt = { text: next, columnIds: activeDraft.columnIds, fieldChange };
    writing.done();
    submission.current = attempt;
    setPending(true);
    setError('');
    function finish(accepted: boolean, message = saveFailure) {
      if (submission.current !== attempt) return;
      submission.current = null;
      setPending(false);
      if (accepted) {
        setConfirmed(current => {
          if (!fieldChange) return { ...current, ids: attempt.columnIds };
          const state = { generation: fieldChange.expected.generation, fields: fieldChange.fields,
            ...(fieldChange.rowLayout && { rowLayout: fieldChange.rowLayout }) };
          const fieldIds = new Map(current.state?.generation === state.generation ? current.fieldIds : undefined);
          state.fields.forEach(({ id }, index) => fieldIds.set(id, attempt.columnIds[index]));
          return { ...current, ids: attempt.columnIds, fieldIds, state };
        });
        setDraft(null);
        setRowSelection(emptyRowSelection);
        setSaved(true);
      } else {
        writing.again();
        setError(message);
      }
    }
    try {
      const completion: Completion = { accept: () => finish(true), reject: message => finish(false, message) };
      const started = fieldChange ? onSave(next, activeDraft.source, completion, fieldChange) : onSave(next, activeDraft.source, completion);
      if (!started) {
        finish(false, t('Attendez la synchronisation du tableau, puis réessayez.'));
      }
    } catch (cause) {
      finish(false, cause instanceof Error ? cause.message : saveFailure);
    }
  }

  function canExportCells() {
    return !linkedView && canReplicateContent && !viewContext?.protectAccess(new AbortController().signal).aborted;
  }

  function exportCsv() {
    if (!canExportCells()) return;
    downloadFile(new Blob([tableToCsv(rows)], { type: 'text/csv;charset=utf-8' }), t('tableau.csv'));
  }

  function exportExcel() {
    if (!canExportCells()) return;
    try {
      const bytes = gridToXlsx(rows, fields);
      downloadFile(new Blob([bytes], { type: gridWorkbookMime }), t('tableau.xlsx'));
      setWorkbookError('');
    } catch (cause) {
      setWorkbookError(cause instanceof Error ? cause.message : t('Le classeur Excel n’a pas pu être créé.'));
    }
  }

  const columnOptions = rows[0].map((_, column) => <option key={column} value={column}>{t('Colonne {letter}', { letter: columnLabel(column) })}</option>);
  function renderRow(rowIndex: number) {
    const selected = canEdit && rowSelection.indices.has(rowIndex);
    return <tr key={rowIndex} data-selected={selected || undefined}>
      <th scope="row">{canEdit && rowIndex > 0
        ? <label className="table-editor-row-select">
            <input type="checkbox" aria-label={t('Sélectionner la ligne {number}', { number: rowIndex + 1 })} checked={selected} disabled={pending}
              onChange={event => selectRow(rowIndex, event.currentTarget.checked)}/>
            {rowIndex + 1}
          </label>
        : rowIndex + 1}</th>
      {visibleColumns.map(column => {
        const cell = rows[rowIndex][column];
        const calculated = rowIndex > 0 && Boolean(fields?.[column]?.formula);
        const format = cellFormat(rowIndex, column);
        const address = `${columnLabel(column)}${rowIndex + 1}`;
        const rowId = rowLayout?.ids[rowIndex - 1];
        const columnId = fields?.[column]?.id;
        const key = rowId && columnId ? `${rowId}/${columnId}` : undefined;
        const generation = availableFields?.generation;
        const authorize = richCells?.authorizeLink;
        const cellLinks = format && authorize && rowId && columnId && generation !== undefined && !activeDraft
          ? boardRichTextLinks(cell, { version: 1, label: format }) : [];
        const richAction = richScope && richCandidateVisible && richCandidateRow === rowIndex && richCandidateColumn === column && !activeCellEditor;
        return <td key={columnIds[column]}>
          {format ? <>
            <span className="table-rich-cell-value">
              <TableRichCellText text={cell} format={format}/>
            </span>
            {cellLinks.length > 0 && authorize && rowId && columnId && generation !== undefined &&
              <BoardRichTextLinks key={`${key}/${generation}`} links={cellLinks} label={t('Liens de la cellule {address}', { address })} guardedActivation
                authorize={range => authorize({ rowId, columnId, generation }, range)}/>}
            {richScope && <button className="text-button table-rich-cell-action" type="button" aria-label={t('Modifier la cellule {address}', { address })}
              data-rich-cell-target={key}
              disabled={pending || Boolean(activeDraft || activeCellEditor || richInitialization)}
              onClick={event => requestRichCell(rowIndex, column, event.currentTarget)}>{t('Modifier')}</button>}
          </> : canEdit
            ? <><textarea aria-label={t('Cellule {name}', { name: address })} rows={1} maxLength={Math.max(tableCellLimit, cell.length)}
                data-rich-cell-target={key}
                value={cell} readOnly={pending || calculated} onFocus={() => rememberRichCell(rowIndex, column)}
                onChange={event => edit(rowIndex, column, event.currentTarget)}
                onPaste={event => pasteRange(rowIndex, column, event)}/>
              {richAction && <button className="text-button table-rich-cell-action" type="button"
                disabled={pending || Boolean(activeDraft || richInitialization)}
                onClick={event => requestRichCell(rowIndex, column, event.currentTarget)}>{t('Mettre en forme la cellule {address}', { address })}</button>}
            </>
            : <span>{cell}</span>}
        </td>;
      })}
    </tr>;
  }

  function renderGroup([value, indices]: [string, number[]], index: number) {
    const expanded = !collapsedGroups.has(value);
    const label = value || t('Sans valeur');
    const captionId = `${groupId}-${index}`;
    const heading = <tr key={`group:${value}`} className="table-editor-group-row">
      <td colSpan={visibleColumns.length + 1}>
        <button className="table-editor-group-toggle" type="button" aria-expanded={expanded}
          aria-label={value ? t('Groupe « {value} »', { value }) : t('Groupe Sans valeur')} aria-describedby={captionId}
          onClick={() => toggleGroup(value)}>
          <span className="table-editor-group-chevron" aria-hidden="true"/>
          <bdi className="table-editor-group-name" data-empty={!value || undefined} title={label}>{label}</bdi>
          <span id={captionId} className="table-editor-group-count">{plural(indices.length, '1 ligne', '{count} lignes', { count: indices.length })}</span>
        </button>
      </td>
    </tr>;
    return expanded ? [heading, ...indices.map(renderRow)] : [heading];
  }

  function currentPresentation(): TableViewSettings<number>['presentation'] {
    if (kanban && kanbanGroup && kanbanTitle) return { mode: 'kanban', group: kanbanGroup.id, title: kanbanTitle.id };
    if (mode !== 'timeline' || timelineSettings.anchor === null) return;
    const { title, start, end } = tableTimelineColumns(filterColumns, timelineSettings);
    const anchor = calendarDate(timelineSettings.anchor);
    if (title && start && anchor) return {
      mode: 'timeline', title: title.id, start: start.id, end: end?.id ?? null, scale: timelineSettings.scale, anchor,
    };
  }
  const presentationForView = currentPresentation();
  const viewReady = !!savedViewGrid && (gridMode || !!presentationForView);

  function choosePresentation(next: typeof presentation) {
    if (presentation === 'timeline' && next !== 'timeline') setTimelineSettings(defaultTableTimelineSettings);
    setPresentation(next);
  }

  async function saveView(name: string, shared = false) {
    if (!savedViewGrid || !viewReady || (shared ? !savedViewGrid.fields
      : visibleFilterRules.some(rule => !validTableFilterValue(rule.kind, rule.operator, rule.value)))) return null;
    return captureTableView(name, savedViewGrid, {
      query: shared ? '' : query, filterColumn: shared ? null : filterColumnId, sortColumn: sortColumnId, sortDirection, groupColumn: groupColumnId,
      filterMode: shared ? 'all' : filterMode,
      rules: shared ? [] : visibleFilterRules.map(rule => ({ column: rule.columnId, kind: rule.kind, operator: rule.operator, value: rule.value })),
      order: displayedColumnIds, hidden: displayedColumnIds.filter(id => !visibleColumnIds.includes(id)), presentation: presentationForView,
    });
  }

  const appliedViewOrigin = useRef<'personal' | 'shared' | null>(null);
  const clearViewLayout = useCallback(() => {
    appliedViewOrigin.current = null;
    setPresentation('grid');
    setKanbanGroupId(null);
    setKanbanTitleId(null);
    setTimelineSettings(defaultTableTimelineSettings);
    setSortColumnId(null);
    setSortDirection('asc');
    setGroupColumnId(null);
    setCollapsedGroups(noCollapsedGroups);
    setColumnDisplayOrder(null);
    setHiddenColumnIds(noHiddenColumns);
    setRowSelection(emptyRowSelection);
  }, []);

  useLayoutEffect(() => {
    if (linkedFieldsUnavailable && presentation !== 'grid') clearViewLayout();
  }, [linkedFieldsUnavailable, presentation, clearViewLayout]);

  const applyPresentation = useCallback((target?: TableViewPresentation<number>) => {
    setPresentation(target?.mode ?? 'grid');
    setKanbanGroupId(target?.mode === 'kanban' ? target.group : null);
    setKanbanTitleId(target?.mode === 'kanban' ? target.title : null);
    setTimelineSettings(target?.mode === 'timeline' ? {
      titleId: target.title, startId: target.start, endId: target.end, scale: target.scale, anchor: parseCalendarDay(target.anchor),
    } : defaultTableTimelineSettings);
  }, []);

  const initializedLinkedPresentation = useRef<string | null>(null);
  const savedLinkedPresentation = linkedView?.savedPresentation;
  const confirmedLinkedFields = availableFields?.fields;
  useLayoutEffect(() => {
    if (!savedLinkedPresentation || !confirmedLinkedFields || !canChoosePresentation) return;
    const { copyGeneration, sourceGeneration, presentation: saved } = savedLinkedPresentation;
    const basis = copyGeneration + ':' + sourceGeneration;
    if (initializedLinkedPresentation.current === basis) return;
    initializedLinkedPresentation.current = basis;
    const currentFields = new Map(confirmedLinkedFields.map((field, index) => [field.id, confirmedColumnIds[index]]));
    const projected = saved && tableViewPresentationFits(saved, id => confirmedLinkedFields.find(field => field.id === id)?.kind)
      ? remapTablePresentation(saved, currentFields) : null;
    applyPresentation(projected ?? undefined);
  }, [applyPresentation, canChoosePresentation, confirmedColumnIds, confirmedLinkedFields, savedLinkedPresentation]);

  const clearSavedProjection = useCallback(() => {
    if (appliedViewOrigin.current !== 'personal') return;
    clearViewLayout();
    setQuery('');
    setFilterColumnId(null);
    setFilterMode('all');
    setFilterRules([]);
  }, [clearViewLayout]);

  const clearSharedProjection = useCallback(() => {
    if (appliedViewOrigin.current === 'shared') clearViewLayout();
  }, [clearViewLayout]);

  async function applyView(view: SavedTableView, assertCurrent: () => void, origin: 'personal' | 'shared' = 'personal') {
    if (!savedViewGrid) return false;
    const restored = await projectTableView(view, savedViewGrid);
    assertCurrent();
    if (!restored || currentViewGrid.current !== savedViewGrid) return false;
    appliedViewOrigin.current = origin;
    applyPresentation(restored.presentation);
    setQuery(restored.query);
    setFilterColumnId(restored.filterColumn);
    setFilterMode(restored.filterMode);
    setFilterRules(restored.rules.map(rule => ({
      id: nextFilterId.current++, columnId: rule.column, value: rule.value, operator: rule.operator,
    })));
    setSortColumnId(restored.sortColumn);
    setSortDirection(restored.sortDirection);
    setGroupColumnId(restored.groupColumn);
    setCollapsedGroups(noCollapsedGroups);
    setColumnDisplayOrder(restored.order);
    setHiddenColumnIds(new Set(restored.hidden));
    setRowSelection(emptyRowSelection);
    return true;
  }

  const linkedLayoutToSave = linkedView?.savePresentation && confirmedLinkedFields && presentationForView
    ? remapTablePresentation(presentationForView, new Map(confirmedLinkedFields.map((field, index) => [confirmedColumnIds[index], field.id])))
    : null;

  const body = <div className="table-editor-body">
    <div className="table-editor-heading">
      <h3>{t('Cellules')}</h3>
      <div className="table-editor-heading-actions">
        <span>{rows.length} × {columns}</span>
        {expansion && !expanded && <button ref={expansionTrigger} className="button button-secondary" type="button"
          aria-haspopup="dialog" onClick={expansion.open}>{t('Agrandir la grille')}</button>}
      </div>
    </div>
    {(canChoosePresentation || canEditLinkedViews) && <div className="table-editor-mode" role="group" aria-label={t('Présentation des lignes')}>
      <button className="button button-secondary" type="button" aria-pressed={gridMode}
        onClick={() => canEditLinkedViews ? setLinkedEditMode('grid') : choosePresentation('grid')}>{tc('vue', 'Grille')}</button>
      <button className="button button-secondary" type="button" aria-pressed={kanban}
        onClick={() => canEditLinkedViews ? setLinkedEditMode('kanban') : choosePresentation('kanban')}>{t('Kanban')}</button>
      {(canChoosePresentation || canEditLinkedTimeline) && <button className="button button-secondary" type="button" aria-pressed={mode === 'timeline'}
        onClick={() => canEditLinkedTimeline ? setLinkedEditMode('timeline') : choosePresentation('timeline')}>{t('Chronologie')}</button>}
    </div>}
    {canChoosePresentation && linkedView?.savePresentation && <div className="table-editor-actions">
      <button className="button button-secondary" type="button"
        disabled={linkedView.refreshing || linkedView.savingPresentation || (!gridMode && !linkedLayoutToSave)}
        onClick={() => void linkedView.savePresentation?.(gridMode ? null : linkedLayoutToSave)}>
        {t('Enregistrer la disposition de cette copie')}
      </button>
    </div>}
    {!linkedView && viewContext && canReplicateContent && viewFields && <TableSavedViews
      key={JSON.stringify([viewContext.accountId, viewContext.boardId, viewContext.objectId, viewFields.generation, viewContext.localKeyMode])}
      scope={{ accountId: viewContext.accountId, boardId: viewContext.boardId, objectId: viewContext.objectId, generation: viewFields.generation }}
      protectAccess={viewContext.protectAccess} localKeyMode={viewContext.localKeyMode ?? 'board'}
      ready={!!savedViewGrid} saveReady={viewReady} capture={saveView} project={applyView} clearProjection={clearSavedProjection}/>}
    {!linkedView && viewContext?.shared && canReplicateContent && availableFields?.fields && <TableSharedView
      key={JSON.stringify([viewContext.accountId, viewContext.boardId, viewContext.objectId, availableFields.generation])}
      access={viewContext.shared} objectId={viewContext.objectId} generation={availableFields.generation}
      ready={viewReady} writable={canEdit} capture={name => saveView(name, true)}
      project={(view, assertCurrent) => applyView(view, assertCurrent, 'shared')} clearProjection={clearSharedProjection}/>}
    {canAdjustView && <><div className="table-editor-view" role="group" aria-label={t('Vue des cellules')}>
      <label>{t('Filtrer les lignes')}
        <input type="search" maxLength={tableCellLimit} value={query} onChange={event => {
          setQuery(event.currentTarget.value);
          setRowSelection(emptyRowSelection);
        }}/>
      </label>
      <label>{t('Colonne du filtre')}
        <select value={activeFilterColumn ?? ''} onChange={event => {
          setFilterColumnId(selectedColumnId(columnIds, event.currentTarget.value));
          setRowSelection(emptyRowSelection);
        }}>
          <option value="">{t('Toutes les colonnes')}</option>{columnOptions}
        </select>
      </label>
      <label>{t('Colonne du tri')}
        <select value={activeSortColumn ?? ''} onChange={event => setSortColumnId(selectedColumnId(columnIds, event.currentTarget.value))}>
          <option value="">{t('Ordre d’origine')}</option>{columnOptions}
        </select>
      </label>
      <label>{t('Sens du tri')}
        <select value={sortDirection} disabled={activeSortColumn === null} onChange={event => setSortDirection(event.currentTarget.value === 'desc' ? 'desc' : 'asc')}>
          <option value="asc">{t('Croissant')}</option><option value="desc">{t('Décroissant')}</option>
        </select>
      </label>
      {gridMode && <label>{t('Grouper les lignes')}
        <select value={activeGroupColumn ?? ''} onChange={event => {
          setGroupColumnId(selectedColumnId(columnIds, event.currentTarget.value));
          setCollapsedGroups(noCollapsedGroups);
          setRowSelection(emptyRowSelection);
        }}>
          <option value="">{t('Aucun regroupement')}</option>{columnOptions}
        </select>
      </label>}
    </div>
    <TableFilterSettings columns={filterColumns} rules={visibleFilterRules} mode={filterMode}
      onModeChange={mode => { setFilterMode(mode); setRowSelection(emptyRowSelection); }}
      onRuleChange={rule => {
        setFilterRules(previous => previous.map(current => current.id === rule.id ? rule : current));
        setRowSelection(emptyRowSelection);
      }}
      onAddRule={() => {
        if (visibleFilterRules.length >= ordinaryTable.columns || !filterColumns.length) return;
        const column = filterColumns.find(item => !visibleFilterRules.some(rule => rule.columnId === item.id)) ?? filterColumns[0];
        const rule = { id: nextFilterId.current++, columnId: column.id, operator: tableFilterOperators(column.kind)[0], value: '' };
        setFilterRules(previous => [...previous, rule]);
        setRowSelection(emptyRowSelection);
      }}
      onRemoveRule={id => {
        setFilterRules(previous => previous.filter(rule => rule.id !== id));
        setRowSelection(emptyRowSelection);
      }}/>
    {gridMode && <details className="table-editor-columns" open={displaySettingsOpen} onToggle={event => setDisplaySettingsOpen(event.currentTarget.open)}>
      <summary>{t('Colonnes affichées')}</summary>
      <div className="table-editor-column-settings">
        <ul className="table-editor-column-list" aria-label={t('Ordre d’affichage des colonnes')}>
          {displayedColumnIds.map(id => {
            const label = columnLabel(columnIds.indexOf(id));
            const position = visibleColumnIds.indexOf(id);
            const visible = position >= 0;
            return <li className="table-editor-column-choice" key={id}>
              <label>
                <input type="checkbox" aria-label={t('Afficher la colonne {name}', { name: label })} checked={visible}
                  disabled={visible && visibleColumns.length === 1}
                  onChange={event => changeColumnVisibility(id, event.currentTarget.checked)}/>
                {t('Colonne {letter}', { letter: label })}
              </label>
              {visible && <div className="table-editor-column-moves">
                <button className="button button-secondary" type="button" aria-label={t('Monter la colonne {label}', { label })}
                  aria-disabled={position === 0} onClick={event => moveDisplayedColumn(id, -1, event.currentTarget)}>↑</button>
                <button className="button button-secondary" type="button" aria-label={t('Descendre la colonne {label}', { label })}
                  aria-disabled={position === visibleColumns.length - 1} onClick={event => moveDisplayedColumn(id, 1, event.currentTarget)}>↓</button>
              </div>}
            </li>;
          })}
        </ul>
        {columns > 1 && <button className="text-button" type="button" aria-disabled={visibleColumns.length === columns}
          onClick={() => {
            if (visibleColumns.length < columns) setHiddenColumnIds(current => new Set([...current].filter(id => !columnIds.includes(id))));
          }}>{t('Tout réafficher')}</button>}
        {visibleColumns.length === 1 && columns > 1 && <p>{t('Au moins une colonne reste affichée.')}</p>}
      </div>
    </details>}</>}
    {visible.length === 1 && query.trim() && rows.length > 1 && <p className="panel-empty" role="status">{t('Aucune ligne correspondante.')}</p>}
    {kanban && <>
      {kanbanGroup && kanbanTitle && <div className="table-editor-view" role="group" aria-label={t('Champs du Kanban')}>
        <label>{t('Colonne de regroupement')}<select value={kanbanGroup.id} disabled={canEditLinkedViews}
          onChange={event => setKanbanGroupId(Number(event.currentTarget.value))}>
          {textColumns.map(column => <option key={column.id} value={column.id}>{column.label}</option>)}
        </select></label>
        <label>{t('Titre des cartes')}<select value={kanbanTitle.id} disabled={canEditLinkedViews}
          onChange={event => setKanbanTitleId(Number(event.currentTarget.value))}>
          {filterColumns.map(column => <option key={column.id} value={column.id}>{column.label}</option>)}
        </select></label>
      </div>}
      <TableKanban groupId={kanbanGroup?.id ?? null} rows={rows} visibleRows={matchingRows} groupColumn={kanbanGroupColumn}
        titleColumn={kanbanTitleColumn} rowIds={rowLayout?.ids}
        onMove={kanbanGroup && canStageCellChange && (!linkedView || (canEditLinkedViews && !linkedView.refreshing)) ? moveKanbanRow : undefined}
        rename={canChangeStructure && kanbanTitle ? { fieldId: kanbanTitle.id, editable: kanbanTitleEditable,
          disabled: !canStageCellChange, apply: renameKanbanCard } : undefined}
        creation={kanbanGroup && canChangeStructure && !fields?.[kanbanGroupColumn]?.formula ? {
          disabled: !canStageCellChange || rows.length >= rowLimit, titleEditable: kanbanTitleEditable,
          hasDraft: !!activeDraft, add: createKanbanCard,
        } : undefined}/>
    </>}
    {mode === 'timeline' && <TableTimeline rows={rows} visibleRows={matchingRows} columns={filterColumns} rowLayout={rowLayout}
      settings={timelineSettings} setSettings={setTimelineSettings}
      editRelations={rowRelations && canChangeStructure && availableFields
        ? { generation: availableFields.generation, ready: !pending && !conflict, change: changeRelation } : undefined}
      editDates={canEdit && (!linkedView || canEditLinkedTimeline)
        ? { ready: canStageCellChange && !linkedView?.refreshing, change: changeTimelineDates,
          resize: !linkedView && readTimelineResizeAnchor && availableFields?.fields
            ? { fields: availableFields.fields, rowIds: availableFields.rowLayout?.ids,
              readAnchor: () => readTimelineResizeAnchor(availableFields) } : undefined } : undefined}/>}
    {gridMode && <>
    {activeCellEditor && richCells?.save && <TableRichCellEditor anchor={activeCellEditor.anchor} address={activeCellEditor.address}
      save={richCells.save} onDraftChange={richCells.onDraftChange} lists={richCells.lists === true} links={richCells.links === true}
      locked={!canEdit} close={closeRichCell} canCopy={canExportCells}/>}
    <div ref={gridScroll} className="table-editor-scroll" role="region" aria-label={t('Grille défilante')} tabIndex={0}>
      <table className="table-editor-grid" aria-label={t('Cellules du tableau')}>
        <thead><tr><td className={canEdit ? 'table-editor-select-all' : undefined}>{canEdit && <label className="table-editor-row-select">
          <input ref={selectVisibleRows} type="checkbox" aria-label={t('Sélectionner les lignes visibles')} checked={allVisibleSelected}
            disabled={pending || !visibleDataRows.length} onChange={event => {
              const indices = event.currentTarget.checked ? new Set(visibleDataRows) : emptyRowSelection.indices;
              setRowSelection(current => ({ ...current, indices }));
            }}/>
        </label>}</td>{visibleColumns.map(column => <th key={columnIds[column]} scope="col"
          aria-sort={column === activeSortColumn ? sortDirection === 'asc' ? 'ascending' : 'descending' : undefined}>
          {columnLabel(column)}
          {availableFields && fields && <span className="table-editor-field-kind">{fields[column].formula ? t('Formule') : fieldKindLabels[fields[column].kind]}</span>}
        </th>)}</tr>
          {renderRow(0)}</thead>
        <tbody>{groups ? groups.flatMap(renderGroup) : visibleDataRows.map(renderRow)}</tbody>
      </table>
    </div>
    {canEdit && selectedCount > 0 && <div className="table-editor-bulk" role="group" aria-label={t('Actions sur les lignes sélectionnées')}>
      <span className="table-editor-bulk-count" role="status">
        {plural(selectedCount, '1 ligne sélectionnée', '{count} lignes sélectionnées', { count: selectedCount })}
      </span>
      <div className="table-editor-bulk-fields">
        <label>{t('Colonne à modifier')}
          <select value={rowSelection.column} disabled={pending} onChange={event => {
            const column = Number(event.currentTarget.value);
            setRowSelection(current => ({ ...current, column }));
          }}>{columnOptions}</select>
        </label>
        <label>{t('Valeur à appliquer')}
          <textarea rows={1} maxLength={tableCellLimit} value={rowSelection.value} readOnly={pending} onChange={event => {
            const value = event.currentTarget.value;
            setRowSelection(current => ({ ...current, value }));
          }}/>
        </label>
      </div>
      <div className="table-editor-resize">
        <button className="button button-secondary" type="button" disabled={pending || !valueChangesRows} onClick={applyRowValue}>{t('Appliquer la valeur')}</button>
        {canChangeStructure && <>
          <button className="button button-secondary" type="button" disabled={pending || !duplicateFits} onClick={duplicateRows}>{t('Dupliquer les lignes')}</button>
          <button className="text-button" type="button" disabled={pending} onClick={removeRows}>{t('Retirer les lignes')}</button>
        </>}
      </div>
      {canChangeStructure && !duplicateFits && <p>{t('La grille accepte jusqu’à {count} lignes.', { count: rowLimit })}</p>}
    </div>}
    {canChangeStructure && <div className="table-editor-resize">
      <button className="button button-secondary" type="button" disabled={pending || rows.length >= rowLimit}
        onClick={() => appendRow()}>{t('Ajouter une ligne')}</button>
      <button className="button button-secondary" type="button" disabled={pending || columns >= columnLimit}
        onClick={addColumn}>{t('Ajouter une colonne')}</button>
      <button className="text-button" type="button" disabled={pending || !visibleDataRows.length}
        title={visibleDataRows.length === rows.length - 1 ? t('Retire la dernière ligne dans l’ordre d’origine.') : t('Retire la dernière ligne affichée, dans l’ordre d’origine.')}
        onClick={() => {
          // Une ligne que le filtre cache ne part pas à la place de celle qu’on voit.
          const last = Math.max(...visibleDataRows), others = (_: unknown, index: number) => index !== last;
          changeRows(rows.filter(others), rows.slice(1).map((_, index) => index).filter(index => index !== last - 1), (activeDraft?.reference ?? original).filter(others));
        }}>{t('Retirer la dernière ligne')}</button>
      <button className="text-button" type="button" disabled={pending || columns === 1}
        onClick={() => removeColumn(columns - 1)}>{t('Retirer la dernière colonne')}</button>
    </div>}
    {(rowLayout || rowRelations && canChangeStructure && !!availableFields && rows.length > 2) && <TableRowRelations rows={rows}
      layout={rowLayout} editable={!!rowRelations && canChangeStructure && !!availableFields && !pending && !conflict} onChange={changeRelation}/>}
    {canChangeStructure && <details className="table-editor-structure" open={structureOpen} onToggle={event => setStructureOpen(event.currentTarget.open)}>
      <summary>{t('Modifier les colonnes du tableau')}</summary>
      <div className="table-editor-column-settings">
        <p>{t('Ces changements seront partagés après l’enregistrement.')}</p>
        <label className="table-editor-structure-column">{t('Colonne à modifier dans le tableau')}
          <select value={structureColumn} disabled={pending} onChange={event => setStructureColumnId(selectedColumnId(columnIds, event.currentTarget.value))}>
            {columnOptions}
          </select>
        </label>
        {availableFields && <div className="table-editor-bulk-fields table-editor-field-settings">
          <label>{t('Nom de la colonne {label}', { label: columnLabel(structureColumn) })}
            <textarea rows={1} value={rows[0][structureColumn]} maxLength={Math.max(tableCellLimit, rows[0][structureColumn].length)} readOnly={pending}
              onChange={event => changeColumnName(structureColumn, event.currentTarget.value)}/>
          </label>
          <label>{t('Type de la colonne {label}', { label: columnLabel(structureColumn) })}
            <select value={fields?.[structureColumn].kind ?? 'text'} disabled={pending || conflict} onChange={event => {
              const kind = tableFieldKinds.find(value => value === event.currentTarget.value);
              if (kind) changeColumnKind(structureColumn, kind);
            }}>
              {tableFieldKinds.map(kind => <option key={kind} value={kind}>{fieldKindLabels[kind]}</option>)}
            </select>
          </label>
        </div>}
        {availableFields && rowFormulas && <TableFormulaControl key={JSON.stringify([columnIds[structureColumn], fields])}
          expression={fields ? formatTableFormula(fields[structureColumn]?.formula, fields) : ''}
          sourceColumns={fields?.flatMap((field, index) => field.kind === 'decimal' && !field.formula && index !== structureColumn
            ? [{ label: rows[0][index].trim() || t('Colonne {letter}', { letter: columnLabel(index) }), letter: columnLabel(index) }] : []) ?? []}
          disabled={pending || conflict} onApply={value => editFormula(structureColumn, value)}/>}
        <div className="table-editor-resize">
          <button className="button button-secondary" type="button" aria-disabled={pending || structureColumn === 0}
            onClick={() => moveColumn(structureColumn, -1)}>{t('Déplacer avant')}</button>
          <button className="button button-secondary" type="button" aria-disabled={pending || structureColumn === columns - 1}
            onClick={() => moveColumn(structureColumn, 1)}>{t('Déplacer après')}</button>
          <button className="text-button" type="button" aria-disabled={pending || columns === 1}
            onClick={() => removeColumn(structureColumn)}>{t('Supprimer la colonne')}</button>
        </div>
      </div>
    </details>}
    {canAdjustView && <details className="table-editor-calculations" open={calculationsOpen} onToggle={event => setCalculationsOpen(event.currentTarget.open)}>
      <summary>{t('Calculs de colonnes')}</summary>
      <div className="table-editor-calculation-list">
        {visibleColumns.map(column => {
          const label = columnLabel(column);
          const id = columnIds[column];
          const mode = columnCalculations.get(id) ?? '';
          const result = mode ? calculateTableColumn(rows, visibleDataRows, column, mode) : null;
          return <div className="table-editor-calculation" key={id}>
            <label>{t('Colonne {letter}', { letter: label })}
              <select aria-label={t('Calcul de la colonne {label}', { label })} value={mode} onChange={event => {
                const nextMode = event.currentTarget.value as ColumnCalculation | '';
                setColumnCalculations(current => {
                  const next = new Map(current);
                  if (nextMode) next.set(id, nextMode);
                  else next.delete(id);
                  return next;
                });
              }}>
                <option value="">{t('Aucun calcul')}</option>
                {Object.entries(calculationLabels).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
            </label>
            {mode && <output className="table-editor-calculation-result" aria-label={t('Résultat de la colonne {label}', { label })}>
              {result ? <>
                <strong>{result.text}</strong>
                {result.approximate && <span>{mode === 'average' ? t('Moyenne arrondie') : t('Valeur arrondie')}</span>}
              </> : t('Aucune valeur numérique')}
            </output>}
          </div>;
        })}
      </div>
    </details>}
    </>}
  </div>;

  const footer = <div className="table-editor-footer">
    {canEdit && error && <p className="form-error" role="alert">{error}</p>}
    {canReplicateContent && workbookError && <p className="form-error" role="alert">{workbookError}</p>}
    {waitingForFields && <p className="field-hint" role="status">{t('Les types de colonnes sont en cours de synchronisation.')}</p>}
    {conflict && <p className="form-error" role="alert">{t('Le tableau a changé depuis le début de votre saisie.')}{' '}
      {canReplicateContent ? t('Vous pouvez exporter votre brouillon, puis recharger les cellules.') : t('Rechargez les cellules pour reprendre.')}</p>}
    {(!linkedView || canEdit) && <div className="table-editor-actions">
      {canEdit && <button className="button button-primary" type="button" disabled={!activeDraft || conflict || pending || waitingForFields || linkedView?.refreshing}
        onClick={save}>{t('Enregistrer les cellules')}</button>}
      {!linkedView && <>
        <button className="button button-secondary" type="button" disabled={!canReplicateContent} onClick={exportCsv}>{t('Exporter en CSV')}</button>
        <button className="button button-secondary" type="button" disabled={!canReplicateContent} onClick={exportExcel}>{t('Exporter en Excel')}</button>
      </>}
      {activeDraft && <button className="text-button" type="button" disabled={pending || linkedView?.refreshing} onClick={undoDraft}>{conflict ? t('Recharger les cellules') : t('Annuler le brouillon')}</button>}
      {linkedView && !activeDraft && <button className="text-button" type="button" onClick={linkedView.finishEditing}>{t('Terminer l’édition')}</button>}
    </div>}
    {canEdit && <span className="table-editor-status" role="status">
      {pending ? t('Enregistrement des cellules…') : linkedView?.refreshing ? t('Actualisation des cellules…') : saved ? t('Cellules enregistrées.') : ''}
    </span>}
  </div>;
  const content = <section className={expanded ? 'table-editor table-editor-expanded' : 'table-editor'} aria-label={t('Données du tableau')}
    onCopy={event => { if (cellFormats && !canExportCells()) event.preventDefault(); }}
    onCut={event => { if (cellFormats && !canExportCells()) event.preventDefault(); }}>
    {body}
    {footer}
  </section>;

  return expanded && expansion ? expansion.render(content) : content;
}
