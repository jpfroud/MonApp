import { useId } from 'react';
import type { FieldKind } from '../server/table-field-data.mjs';
import { tableCellLimit, tableFilterOperators, validTableFilterValue, type TableFilterDraft, type TableFilterOperator } from './table';
import './table-filter-settings.css';

type FilterMode = 'all' | 'any';
type FilterColumn = { id: number; label: string; kind: FieldKind };
type Props = {
  columns: readonly FilterColumn[];
  rules: readonly TableFilterDraft[];
  mode: FilterMode;
  onModeChange: (mode: FilterMode) => void;
  onRuleChange: (rule: TableFilterDraft) => void;
  onAddRule: () => void;
  onRemoveRule: (id: number) => void;
};

const operatorLabels: Record<TableFilterOperator, string> = {
  contains: 'Contient',
  equals: 'Est égal à',
  less: 'Est inférieur à',
  greater: 'Est supérieur à',
  empty: 'Est vide',
  'not-empty': 'N’est pas vide',
};

const valueErrors: Record<FieldKind, string> = {
  text: 'Saisissez le texte à comparer.',
  decimal: 'Saisissez un nombre décimal, par exemple 2,5.',
  date: 'Choisissez une date valide.',
};

function operatorLabel(operator: TableFilterOperator, kind: FieldKind) {
  if (kind === 'date') {
    if (operator === 'less') return 'Est avant le';
    if (operator === 'greater') return 'Est après le';
  }
  return operatorLabels[operator];
}

function FilterRule({ rule, index, columns, onChange, onRemove }: {
  rule: TableFilterDraft;
  index: number;
  columns: readonly FilterColumn[];
  onChange: (rule: TableFilterDraft) => void;
  onRemove: () => void;
}) {
  const messageId = useId();
  const column = columns.find(item => item.id === rule.columnId);
  const operators = column ? tableFilterOperators(column.kind) : [];
  const supported = operators.includes(rule.operator);
  const hasValue = rule.operator !== 'empty' && rule.operator !== 'not-empty';
  const valueInvalid = column && supported && hasValue && !validTableFilterValue(column.kind, rule.operator, rule.value);

  function changeColumn(columnId: number) {
    const target = columns.find(item => item.id === columnId);
    if (!target) return;
    const allowed = tableFilterOperators(target.kind);
    const operator = allowed.find(candidate => candidate === rule.operator) ?? allowed[0];
    if (!operator) return;
    onChange({
      ...rule,
      columnId,
      operator,
      value: target.kind === column?.kind ? rule.value : '',
    });
  }

  return <fieldset className="table-filter-settings-rule">
    <legend>Filtre {index}</legend>
    <div className="table-editor-view">
      <label>Colonne
        <select aria-label={`Colonne du filtre ${index}`} value={rule.columnId}
          onChange={event => changeColumn(Number(event.currentTarget.value))}>
          {!column && <option value={rule.columnId} disabled>Colonne indisponible</option>}
          {columns.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      {column && <label>Opérateur
        <select aria-label={`Opérateur du filtre ${index}`} value={rule.operator} aria-invalid={!supported || undefined}
          onChange={event => {
            const operator = operators.find(item => item === event.currentTarget.value);
            if (operator) onChange({ ...rule, operator });
          }}>
          {!supported && <option value={rule.operator} disabled>Opérateur indisponible</option>}
          {operators.map(operator => <option key={operator} value={operator}>{operatorLabel(operator, column.kind)}</option>)}
        </select>
      </label>}
      {column && supported && hasValue && <label>Valeur
        <input aria-label={`Valeur du filtre ${index}`} aria-invalid={valueInvalid || undefined}
          aria-describedby={valueInvalid ? messageId : undefined}
          type={column.kind === 'date' ? 'date' : 'text'} inputMode={column.kind === 'decimal' ? 'decimal' : undefined}
          maxLength={column.kind === 'date' ? undefined : tableCellLimit} value={rule.value}
          onChange={event => onChange({ ...rule, value: event.currentTarget.value })}/>
      </label>}
    </div>
    {valueInvalid && column && <p className="form-error" id={messageId}>{valueErrors[column.kind]}</p>}
    <button className="text-button" type="button" aria-label={`Supprimer le filtre ${index}`} onClick={onRemove}>
      Supprimer le filtre
    </button>
  </fieldset>;
}

export default function TableFilterSettings({ columns, rules, mode, onModeChange, onRuleChange, onAddRule, onRemoveRule }: Props) {
  const atLimit = rules.length >= 10;
  return <details className="table-filter-settings">
    <summary>Filtres avancés</summary>
    <div className="table-filter-settings-content">
      <div className="table-editor-view">
        <label>Combiner les filtres
          <select value={mode} onChange={event => onModeChange(event.currentTarget.value === 'any' ? 'any' : 'all')}>
            <option value="all">Toutes les conditions</option>
            <option value="any">Au moins une condition</option>
          </select>
        </label>
      </div>
      {rules.map((rule, index) => <FilterRule key={rule.id} rule={rule} index={index + 1} columns={columns}
        onChange={onRuleChange} onRemove={() => onRemoveRule(rule.id)}/>)}
      <div className="table-filter-settings-actions">
        <button className="button button-secondary" type="button" disabled={atLimit || !columns.length} onClick={onAddRule}>Ajouter un filtre</button>
        {atLimit && <p className="muted">10 filtres maximum.</p>}
      </div>
    </div>
  </details>;
}
