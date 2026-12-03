import { useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import { tableCellLimit, type TableRows } from './table';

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
  if (!value) return 'Sans valeur';
  return value.trim() ? value : JSON.stringify(value);
}

function TableKanbanCard({ cells, index, titleColumn, lane, lanes, onMove, titleRef, onDragStart, onDragEnd }: {
  cells: string[];
  index: number;
  titleColumn: number;
  lane: Lane;
  lanes: Lane[];
  onMove?: (value: string) => boolean;
  titleRef: (title: HTMLHeadingElement | null) => void;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}) {
  const title = cells[titleColumn].trim() || 'Ligne sans titre';
  const [selection, setSelection] = useState<{ cells: string[]; key: string } | null>(null);
  const choices = lanes.filter(target => target !== lane && target.value.length <= tableCellLimit);
  const current = selection?.cells === cells ? choices.find(target => JSON.stringify(target.value) === selection.key) : undefined;
  const row = `${title} (ligne ${index + 1})`;
  return <article className="kanban-card" aria-label={row} draggable={Boolean(onMove)}
    onDragStart={onMove ? onDragStart : undefined} onDragEnd={onDragEnd}>
    <h4 className="kanban-card-title" ref={titleRef} tabIndex={-1}>{title}</h4>
    {onMove && choices.length > 0 && <div className="table-kanban-move">
      <label>Vers la colonne<select aria-label={`Destination de ${row}`} value={current ? JSON.stringify(current.value) : ''}
        onChange={event => setSelection({ cells, key: event.currentTarget.value })}>
        <option value="">Choisir</option>
        {choices.map(({ value, label }) => <option key={value} value={JSON.stringify(value)}>{label}</option>)}
      </select></label>
      <button className="button button-secondary" type="button" aria-label={`Déplacer ${row}`} disabled={!current}
        onClick={() => { if (current && onMove(current.value)) setSelection(null); }}>Déplacer</button>
    </div>}
  </article>;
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
      }}>Ajouter une carte</button>
    {editing && <form className="table-editor-view" onSubmit={event => {
      event.preventDefault();
      if (!disabled && onAdd(title)) close();
    }} onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}>
      <label>Titre de la carte<input ref={input} value={title} maxLength={tableCellLimit} readOnly={disabled}
        onChange={event => setTitle(event.currentTarget.value)}/></label>
      <div className="table-editor-actions">
        <button className="button button-primary" type="submit" disabled={disabled}>Ajouter au brouillon</button>
        <button className="text-button" type="button" onClick={close}>Annuler</button>
      </div>
    </form>}
  </div>;
}

export default function TableKanban({ rows, visibleRows, groupColumn, titleColumn, rowIds, onMove, creation }: {
  rows: TableRows;
  visibleRows: number[];
  groupColumn: number;
  titleColumn: number;
  rowIds?: readonly string[];
  onMove?: (index: number, value: string) => boolean;
  creation?: CardCreation;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const headings = useRef(new Map<string | number, HTMLHeadingElement>());
  const pendingFocus = useRef<string | number | null>(null);
  const pendingCreation = useRef<number | null>(null);
  const [addedRow, setAddedRow] = useState<{ index: number; id: string | number } | null>(null);
  const drag = useRef<CardDrag | null>(null);
  const [dropLane, setDropLane] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const byValue = new Map<string, Lane>();
  for (const cells of rows.slice(1)) {
    const value = cells[groupColumn];
    if (!byValue.has(value)) byValue.set(value, { value, label: laneLabel(value), indices: [] });
  }
  // Existing values remain available as destinations even when all their rows are filtered out.
  for (const index of visibleRows) byValue.get(rows[index][groupColumn])?.indices.push(index);
  const lanes = [...byValue.values()];
  const destinations = byValue.has('') ? lanes : [...lanes, { value: '', label: laneLabel(''), indices: [] }];

  function rowId(index: number) {
    return rowIds?.[index - 1] ?? index;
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
    setNotice(`Ligne ${index + 1} déplacée vers « ${laneLabel(value)} » dans le brouillon.`);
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
      ? `Carte ajoutée au brouillon.${addedIsHidden ? ' Elle est masquée par les filtres.' : ''}` : notice}</p>
    {lanes.length > 0 ? <div ref={scroll} className="kanban-columns" role="region" aria-label="Colonnes Kanban" tabIndex={0}>
      {lanes.map(lane => <section key={lane.value} className="kanban-column" aria-label={lane.label} data-drop-target={dropLane === lane.value || undefined}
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
              onDragStart={event => startDrag(event, index)} onDragEnd={cancelDrag}
              onMove={onMove && (value => move(index, value))}/>;
          })}
          {!lane.indices.length && <p className="kanban-empty">Aucune ligne</p>}
          {creation && <TableKanbanAdd key={titleColumn} disabled={creation.disabled || lane.value.length > tableCellLimit}
            titleEditable={creation.titleEditable} onAdd={title => {
              if (!creation.add(lane.value, title)) return false;
              pendingCreation.current = rows.length;
              setNotice('');
              return true;
            }}/>}
        </div>
      </section>)}
    </div> : <p className="panel-empty">La grille ne contient aucune ligne.</p>}
  </div>;
}
