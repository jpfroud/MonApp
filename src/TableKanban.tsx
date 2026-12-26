import { useId, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode, type RefObject } from 'react';
import { tableCellLimit, type TableRows } from './table';
import { t } from './i18n/text.ts';

type Lane = { value: string; label: string; indices: number[] };
type CardDrag = {
  token: string;
  index: number;
  id: string | number;
  rows: TableRows;
  rowIds?: readonly string[];
  visibleRows: readonly number[];
  groupColumn: number;
  titleColumn: number;
};
const dragType = 'text/plain';

function laneLabel(value: string) {
  if (!value) return t('Sans valeur');
  return value.trim() ? value : JSON.stringify(value);
}

function TableKanbanCard({ cells, index, titleColumn, lane, lanes, onMove, rename, titleRef, onDragStart, onDragEnd }: {
  cells: string[];
  index: number;
  titleColumn: number;
  lane: Lane;
  lanes: Lane[];
  onMove?: (value: string) => boolean;
  rename?: ReactNode;
  titleRef: (title: HTMLHeadingElement | null) => void;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}) {
  const title = cells[titleColumn].trim() || t('Ligne sans titre');
  const [selection, setSelection] = useState<{ cells: string[]; key: string } | null>(null);
  const choices = lanes.filter(target => target !== lane && target.value.length <= tableCellLimit);
  const current = selection?.cells === cells ? choices.find(target => JSON.stringify(target.value) === selection.key) : undefined;
  const row = t('{title} (ligne {number})', { title, number: index + 1 });
  return <article className="kanban-card" aria-label={row} draggable={Boolean(onMove)}
    onDragStart={onMove ? onDragStart : undefined} onDragEnd={onDragEnd}>
    <h4 className="kanban-card-title" ref={titleRef} tabIndex={-1}>{title}</h4>
    {rename}
    {onMove && choices.length > 0 && <div className="table-kanban-move">
      <label>{t('Vers la colonne')}<select aria-label={t('Destination de {row}', { row })} value={current ? JSON.stringify(current.value) : ''}
        onChange={event => setSelection({ cells, key: event.currentTarget.value })}>
        <option value="">{t('Choisir')}</option>
        {choices.map(({ value, label }) => <option key={value} value={JSON.stringify(value)}>{label}</option>)}
      </select></label>
      <button className="button button-secondary" type="button" aria-label={t('Déplacer {row}', { row })} disabled={!current}
        onClick={() => { if (current && onMove(current.value)) setSelection(null); }}>{t('Déplacer')}</button>
    </div>}
  </article>;
}

type CardRenaming = {
  fieldId: number;
  editable: boolean;
  disabled: boolean;
  apply: (index: number, before: string[], fieldId: number, value: string) => boolean;
};
type RenameDraft = { id: string | number; fieldId: number; before: string[]; beforeTitle: string; value: string };

function TableKanbanRenameForm({ input, restoreFocus, value, disabled, statusId, onChange, onApply, onResume, onCancel }: {
  input: RefObject<HTMLTextAreaElement | null>;
  restoreFocus: RefObject<boolean>;
  value: string;
  disabled: boolean;
  statusId?: string;
  onChange: (value: string) => void;
  onApply: () => void;
  onResume?: () => void;
  onCancel: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);

  useLayoutEffect(() => {
    if (restoreFocus.current) input.current?.focus();
    restoreFocus.current = false;
    const element = form.current;
    return () => {
      if (element?.contains(document.activeElement)) restoreFocus.current = true;
    };
  }, [input, restoreFocus]);

  return <form ref={form} className="table-editor-view" onSubmit={event => {
    event.preventDefault();
    if (!disabled) onApply();
  }} onKeyDown={event => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    } else if (event.key === 'Enter' && !event.shiftKey && event.target === input.current) {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  }}>
    <label>{t('Titre de la carte')}<textarea ref={input} rows={2} maxLength={tableCellLimit} value={value}
      aria-describedby={statusId} readOnly={disabled} onChange={event => onChange(event.currentTarget.value)}/></label>
    <div className="table-editor-actions">
      {onResume && <button className="button button-secondary" type="button" onClick={onResume}>{t('Reprendre la saisie')}</button>}
      <button className="button button-primary" type="submit" disabled={disabled}>{t('Appliquer au brouillon')}</button>
      <button className="text-button" type="button" onClick={onCancel}>{t('Annuler')}</button>
    </div>
  </form>;
}

type CardCreation = { disabled: boolean; titleEditable: boolean; hasDraft: boolean; add: (value: string, title: string) => boolean };

function TableKanbanAdd({ disabled, titleEditable, onAdd }: {
  disabled: boolean;
  titleEditable: boolean;
  onAdd: (title: string) => boolean;
}) {
  const [title, setTitle] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const editing = title !== null;

  useLayoutEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);

  function close() {
    setTitle(null);
    trigger.current?.focus();
  }

  return <div className="table-kanban-add">
    <button className="button button-secondary" type="button" ref={trigger} disabled={disabled}
      aria-expanded={titleEditable ? editing : undefined} onClick={() => {
        if (!titleEditable) onAdd('');
        else if (editing) input.current?.focus();
        else setTitle('');
      }}>{t('Ajouter une carte')}</button>
    {editing && <form className="table-editor-view" onSubmit={event => {
      event.preventDefault();
      if (!disabled && onAdd(title)) close();
    }} onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}>
      <label>{t('Titre de la carte')}<input ref={input} value={title} maxLength={tableCellLimit} readOnly={disabled}
        onChange={event => setTitle(event.currentTarget.value)}/></label>
      <div className="table-editor-actions">
        <button className="button button-primary" type="submit" disabled={disabled}>{t('Ajouter au brouillon')}</button>
        <button className="text-button" type="button" onClick={close}>{t('Annuler')}</button>
      </div>
    </form>}
  </div>;
}

export default function TableKanban({ rows, visibleRows, groupColumn, groupId, titleColumn, rowIds, onMove, creation, rename }: {
  groupId: number | null;
  rows: TableRows;
  visibleRows: number[];
  groupColumn: number;
  titleColumn: number;
  rowIds?: readonly string[];
  onMove?: (index: number, value: string) => boolean;
  creation?: CardCreation;
  rename?: CardRenaming;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const empty = useRef<HTMLParagraphElement>(null);
  const headings = useRef(new Map<string | number, HTMLHeadingElement>());
  const renameTriggers = useRef(new Map<string | number, HTMLButtonElement>());
  const renameInput = useRef<HTMLTextAreaElement>(null);
  const renameFocus = useRef(false);
  const renameStatusId = useId();
  const [renameDraft, setRenameDraft] = useState<RenameDraft | null>(null);
  const pendingFocus = useRef<string | number | null>(null);
  const pendingCreation = useRef<number | null>(null);
  const [addedRow, setAddedRow] = useState<{ index: number; id: string | number } | null>(null);
  const drag = useRef<CardDrag | null>(null);
  const [dropLane, setDropLane] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const byValue = new Map<string, Lane>();
  if (groupId !== null) {
    for (const cells of rows.slice(1)) {
      const value = cells[groupColumn];
      if (!byValue.has(value)) byValue.set(value, { value, label: laneLabel(value), indices: [] });
    }
    // Existing values remain available as destinations even when all their rows are filtered out.
    for (const index of visibleRows) byValue.get(rows[index][groupColumn])?.indices.push(index);
  }
  const lanes = [...byValue.values()];
  const destinations = byValue.has('') ? lanes : [...lanes, { value: '', label: laneLabel(''), indices: [] }];

  function rowId(index: number) {
    return rowIds?.[index - 1] ?? index;
  }

  const writable = !!rename;
  const editing = writable ? renameDraft : null;
  const renameIndex = !editing ? 0 : typeof editing.id === 'string'
    ? (rowIds?.indexOf(editing.id) ?? -1) + 1 : rows[editing.id] === editing.before ? editing.id : 0;
  const renameRow = renameIndex ? rows[renameIndex] : undefined;
  const sameTitleField = !!editing && rename?.fieldId === editing.fieldId;
  const renameVisible = !!renameRow && visibleRows.includes(renameIndex);
  const renameInCard = groupId !== null && renameVisible && sameTitleField && !!rename?.editable;
  const titleChanged = !!renameRow && sameTitleField && renameRow[titleColumn] !== editing?.beforeTitle;
  let renameStatus = '';
  if (editing) {
    if (groupId === null) renameStatus = t('Le Kanban n’a plus de colonne de regroupement. La saisie est conservée.');
    else if (!sameTitleField) renameStatus = t('Le champ du titre a changé. La saisie est conservée.');
    else if (!renameRow) renameStatus = t('La ligne a changé ou a disparu. La saisie est conservée.');
    else if (!renameVisible) renameStatus = t('La carte est masquée par le filtre. Affichez-la pour poursuivre.');
    else if (!rename?.editable) renameStatus = t('Le champ du titre est en lecture seule. La saisie est conservée.');
    else if (rename.disabled) renameStatus = t('La grille ne permet pas de modifier le titre pour le moment.');
    else if (titleChanged) renameStatus = t('Le titre a changé. Vérifiez le titre affiché avant de reprendre.');
  }

  useLayoutEffect(() => {
    if (!writable && renameDraft) {
      renameFocus.current = false;
      setRenameDraft(null);
    }
  }, [renameDraft, writable]);

  function closeRename() {
    if (!editing) return;
    setRenameDraft(null);
    const trigger = renameTriggers.current.get(editing.id);
    const target = trigger && !trigger.disabled ? trigger : headings.current.get(editing.id) ?? scroll.current ?? empty.current;
    target?.focus();
    renameFocus.current = false;
  }

  const renameForm = editing && <TableKanbanRenameForm input={renameInput} restoreFocus={renameFocus} value={editing.value}
    disabled={!!renameStatus} statusId={renameStatus ? renameStatusId : undefined}
    onChange={value => setRenameDraft({ ...editing, value })} onCancel={closeRename}
    onApply={() => {
      if (renameRow && !renameStatus && rename?.apply(renameIndex, renameRow, editing.fieldId, editing.value)) closeRename();
    }} onResume={titleChanged && renameInCard && !rename?.disabled && renameRow ? () => {
      setRenameDraft({ ...editing, before: renameRow, beforeTitle: renameRow[titleColumn] });
      renameInput.current?.focus();
    } : undefined}/>;

  function renameControls(index: number, id: string | number) {
    if (!rename?.editable) return null;
    const cells = rows[index];
    const expanded = !!editing && renameInCard && index === renameIndex;
    const title = cells[titleColumn].trim() || t('Ligne sans titre');
    return <div className="table-kanban-rename">
      <button className="text-button" type="button" ref={button => {
        if (button) renameTriggers.current.set(id, button);
        else renameTriggers.current.delete(id);
      }} aria-label={t('Modifier le titre de {title} (ligne {number})', { title, number: index + 1 })} aria-expanded={expanded}
        disabled={!expanded && (rename.disabled || !!editing)} onClick={() => {
          if (expanded) renameInput.current?.focus();
          else if (!editing) {
            renameFocus.current = true;
            setRenameDraft({ id, fieldId: rename.fieldId, before: cells, beforeTitle: cells[titleColumn], value: cells[titleColumn] });
          }
        }}>{t('Modifier le titre')}</button>
      {expanded && renameForm}
    </div>;
  }

  function cancelDrag() {
    drag.current = null;
    setDropLane(null);
  }

  function currentDrag() {
    const current = drag.current;
    if (!onMove || !current || current.rows !== rows || current.rowIds !== rowIds || current.groupColumn !== groupColumn
      || current.titleColumn !== titleColumn || current.id !== rowId(current.index)
      || current.visibleRows.length !== visibleRows.length
      || current.visibleRows.some((index, position) => visibleRows[position] !== index)) return null;
    return current;
  }

  function startDrag(event: DragEvent<HTMLElement>, index: number) {
    if (!onMove || !event.dataTransfer || event.target !== event.currentTarget) {
      event.preventDefault();
      return;
    }
    cancelDrag();
    // Only the in-memory gesture knows the row. The browser transfers an opaque, one-use token.
    const token = crypto.randomUUID();
    event.dataTransfer.clearData();
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(dragType, token);
    drag.current = { token, index, id: rowId(index), rows, rowIds, visibleRows, groupColumn, titleColumn };
  }

  function dropFrom(event: DragEvent<HTMLElement>, value: string) {
    const current = currentDrag();
    if (!current || !event.dataTransfer?.types.includes(dragType) || value.length > tableCellLimit
      || rows[current.index][groupColumn] === value) return null;
    return current;
  }

  function move(index: number, value: string) {
    if (!onMove?.(index, value)) return false;
    pendingFocus.current = rowId(index);
    setAddedRow(null);
    setNotice(t('Ligne {number} déplacée vers « {name} » dans le brouillon.', { number: index + 1, name: laneLabel(value) }));
    return true;
  }

  useLayoutEffect(() => {
    if (drag.current && !currentDrag()) cancelDrag();
  });

  useLayoutEffect(() => {
    const index = pendingCreation.current;
    if (index !== null && index < rows.length) {
      pendingCreation.current = null;
      const id = rowId(index);
      setAddedRow({ index, id });
      headings.current.get(id)?.focus();
    }
    const id = pendingFocus.current;
    if (id === null) return;
    pendingFocus.current = null;
    (headings.current.get(id) ?? scroll.current)?.focus();
  }, [rows]);

  const addedToDraft = creation?.hasDraft && addedRow && addedRow.index < rows.length && rowId(addedRow.index) === addedRow.id;
  const addedIsHidden = addedToDraft && !visibleRows.includes(addedRow.index);
  return <div className="kanban table-kanban">
    <p className={addedIsHidden ? 'field-hint' : 'sr-only'} role="status">{addedToDraft
      ? addedIsHidden ? t('Carte ajoutée au brouillon. Elle est masquée par les filtres.') : t('Carte ajoutée au brouillon.') : notice}</p>
    <p id={renameStatusId} className={renameStatus ? 'field-hint' : 'sr-only'} role="status" aria-atomic="true">{renameStatus}</p>
    {editing && !renameInCard && <div className="table-kanban-rename">{renameForm}</div>}
    {lanes.length > 0 ? <div ref={scroll} className="kanban-columns" role="region" aria-label={t('Colonnes Kanban')} tabIndex={0}>
      {lanes.map(lane => <section key={`${groupId}:${lane.value}`} className="kanban-column" aria-label={lane.label} data-drop-target={dropLane === lane.value || undefined}
        onDragOver={event => {
          if (!dropFrom(event, lane.value)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setDropLane(lane.value);
        }}
        onDragLeave={event => {
          if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
          setDropLane(current => current === lane.value ? null : current);
        }}
        onDrop={event => {
          const current = dropFrom(event, lane.value);
          if (!current || event.dataTransfer.getData(dragType) !== current.token) return;
          event.preventDefault();
          cancelDrag();
          move(current.index, lane.value);
        }}>
        <header><h4>{lane.label}</h4><span>{lane.indices.length}</span></header>
        <div className="kanban-column-content">
          {lane.indices.map(index => {
            const id = rowId(index);
            return <TableKanbanCard key={id} cells={rows[index]} index={index} titleColumn={titleColumn} lane={lane} lanes={destinations}
              titleRef={heading => {
                if (heading) headings.current.set(id, heading);
                else headings.current.delete(id);
              }}
              rename={renameControls(index, id)} onDragStart={event => startDrag(event, index)} onDragEnd={cancelDrag}
              onMove={onMove && (value => move(index, value))}/>;
          })}
          {!lane.indices.length && <p className="kanban-empty">{t('Aucune ligne')}</p>}
          {creation && <TableKanbanAdd key={titleColumn} disabled={creation.disabled || lane.value.length > tableCellLimit}
            titleEditable={creation.titleEditable} onAdd={title => {
              if (!creation.add(lane.value, title)) return false;
              pendingCreation.current = rows.length;
              setNotice('');
              return true;
            }}/>}
        </div>
      </section>)}
    </div> : <p ref={empty} tabIndex={-1} className="panel-empty">{groupId === null
      ? t('Cette grille ne contient aucune colonne de type Texte.') : t('La grille ne contient aucune ligne.')}</p>}
  </div>;
}
