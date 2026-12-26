import { useEffect, useState } from 'react';
import type { TableRowLayout } from '../server/table-row-layout.mjs';
import type { TableRows } from '../server/table-text.mjs';
import { t } from './i18n/text.ts';

type Direction = 'blockedBy' | 'blocks';
export type TableRelationAnchor = { id: string; index: number; cells: readonly string[] };
type Choice = Pick<TableRelationAnchor, 'id' | 'cells'>;
export type TableRelationChange = (prerequisite: TableRelationAnchor, blocked: TableRelationAnchor, add: boolean) => TableRowLayout | undefined;
interface Props {
  rows: TableRows;
  layout?: TableRowLayout;
  editable: boolean;
  onChange: TableRelationChange;
  candidates?: readonly { index: number; label: string }[];
}

export default function TableRowRelations({ rows, layout, editable, onChange, candidates }: Props) {
  const [selected, setSelected] = useState<Choice>();
  const [other, setOther] = useState<Choice>();
  const [direction, setDirection] = useState<Direction>('blockedBy');
  const scoped = candidates !== undefined;
  const choices = candidates ?? rows.slice(1).map((cells, index) => {
    const title = cells.find(value => value.trim())?.trim().slice(0, 100);
    return { index, label: title ? t('Ligne {number} · {title}', { number: index + 1, title }) : t('Ligne {number}', { number: index + 1 }) };
  });
  const records = choices.map(({ index, label }) => ({ id: layout?.ids[index] ?? String(index), index, cells: rows[index + 1], label }));
  const matches = (record: TableRelationAnchor, choice: Choice | undefined) => record.id === choice?.id && (!scoped || record.cells === choice.cells);
  const focus = records.find(record => matches(record, selected)) ?? (scoped ? undefined : records[0]);
  const edges = layout?.edges ?? [];
  const before = new Set(edges.filter(([, to]) => to === focus?.id).map(([from]) => from));
  const after = new Set(edges.filter(([from]) => from === focus?.id).map(([, to]) => to));
  const alreadyLinked = direction === 'blockedBy' ? before : after;
  const targets = records.filter(record => record !== focus && !alreadyLinked.has(record.id));
  const candidate = focus && targets.find(record => matches(record, other));
  const resetSelection = scoped && !!selected && !focus;
  const resetTarget = scoped && !!other && !candidate;

  useEffect(() => {
    if (resetSelection) setSelected(undefined);
    if (resetTarget) setOther(undefined);
  }, [resetSelection, resetTarget]);

  function modify(relation: Direction, record: (typeof records)[number], add: boolean) {
    if (!editable || !focus) return;
    const [before, after] = relation === 'blockedBy' ? [record, focus] : [focus, record];
    const next = onChange(before, after, add);
    if (next) {
      setSelected({ id: next.ids[focus.index], cells: focus.cells });
      setOther(undefined);
    }
  }

  return <details className="table-editor-structure">
    <summary>{t('Dépendances entre les lignes')}</summary>
    {records.length ? <div className="table-editor-column-settings">
      <label className="table-editor-structure-column">{t('Ligne suivie')}
        <select value={focus?.id ?? ''} onChange={event => {
          setSelected(records.find(record => record.id === event.currentTarget.value));
          setOther(undefined);
        }}>
          {scoped && <option value="">{t('Choisir une ligne')}</option>}
          {records.map(record => <option key={record.id} value={record.id}>{record.label}</option>)}
        </select>
      </label>
      {focus && <dl className="table-editor-row-relations">
        {([['blockedBy', t('Bloquée par'), before], ['blocks', t('Bloque'), after]] as const).map(([relation, label, related]) => (
          <div key={relation}><dt>{label}</dt>
            {records.some(record => related.has(record.id)) ? records.filter(record => related.has(record.id)).map(record => (
              <dd key={record.id}>{record.label}{editable && <button className="text-button" type="button"
                aria-label={relation === 'blocks' ? t('Retirer la dépendance : bloque {row}', { row: record.label }) : t('Retirer la dépendance : bloquée par {row}', { row: record.label })}
                onClick={() => modify(relation, record, false)}>{t('Retirer')}</button>}</dd>
            )) : <dd>{t('Aucune ligne')}</dd>}
          </div>
        ))}
      </dl>}
      {editable && focus && <div className="table-editor-bulk-fields">
        <label>{t('Sens de la dépendance')}
          <select value={direction} onChange={event => { setDirection(event.currentTarget.value === 'blocks' ? 'blocks' : 'blockedBy'); setOther(undefined); }}>
            <option value="blockedBy">{t('Bloquée par')}</option><option value="blocks">{t('Bloque')}</option>
          </select>
        </label>
        <label>{t('Autre ligne')}
          <select value={candidate?.id ?? ''} onChange={event => setOther(targets.find(record => record.id === event.currentTarget.value))}>
            <option value="">{t('Choisir une ligne')}</option>
            {targets.map(record => <option key={record.id} value={record.id}>{record.label}</option>)}
          </select>
        </label>
        <button className="button button-secondary" type="button" disabled={!candidate}
          onClick={() => { if (candidate) modify(direction, candidate, true); }}>{t('Ajouter la dépendance')}</button>
      </div>}
    </div> : <p>{t('Aucune ligne dans cette grille.')}</p>}
  </details>;
}
