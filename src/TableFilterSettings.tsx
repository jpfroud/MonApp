import { useId } from 'react';
import type { FieldKind } from '../server/table-field-data.mjs';
import { tableCellLimit, tableFilterOperators, validTableFilterValue, type TableFilterDraft, type TableFilterOperator } from './table';
import './table-filter-settings.css';
import { t } from './i18n/text.ts';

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
  contains: t('Contient'),
  equals: t('Est égal à'),
  less: t('Est inférieur à'),
  greater: t('Est supérieur à'),
  empty: t('Est vide'),
  'not-empty': t('N’est pas vide'),
};

const valueErrors: Record<FieldKind, string> = {
  text: t('Saisissez le texte à comparer.'),
  decimal: t('Saisissez un nombre décimal, par exemple 2,5.'),
  date: t('Choisissez une date valide.'),
};

function operatorLabel(operator: TableFilterOperator, kind: FieldKind) {
  if (kind === 'date') {
    if (operator === 'less') return t('Est avant le');
    if (operator === 'greater') return t('Est après le');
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
    <legend>{t('Filtre {number}', { number: index })}</legend>
    <div className="table-editor-view">
      <label>{t('Colonne')}
        <select aria-label={t('Colonne du filtre {number}', { number: index })} value={rule.columnId}
          onChange={event => changeColumn(Number(event.currentTarget.value))}>
          {!column && <option value={rule.columnId} disabled>{t('Colonne indisponible')}</option>}
          {columns.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      {column && <label>{t('Opérateur')}
        <select aria-label={t('Opérateur du filtre {number}', { number: index })} value={rule.operator} aria-invalid={!supported || undefined}
          onChange={event => {
            const operator = operators.find(item => item === event.currentTarget.value);
            if (operator) onChange({ ...rule, operator });
          }}>
          {!supported && <option value={rule.operator} disabled>{t('Opérateur indisponible')}</option>}
          {operators.map(operator => <option key={operator} value={operator}>{operatorLabel(operator, column.kind)}</option>)}
        </select>
      </label>}
      {column && supported && hasValue && <label>{t('Valeur')}
        <input aria-label={t('Valeur du filtre {number}', { number: index })} aria-invalid={valueInvalid || undefined}
          aria-describedby={valueInvalid ? messageId : undefined}
          type={column.kind === 'date' ? 'date' : 'text'} inputMode={column.kind === 'decimal' ? 'decimal' : undefined}
          maxLength={column.kind === 'date' ? undefined : tableCellLimit} value={rule.value}
          onChange={event => onChange({ ...rule, value: event.currentTarget.value })}/>
      </label>}
    </div>
    {valueInvalid && column && <p className="form-error" id={messageId}>{valueErrors[column.kind]}</p>}
    <button className="text-button" type="button" aria-label={t('Supprimer le filtre {number}', { number: index })} onClick={onRemove}>
      {t('Supprimer le filtre')}
    </button>
  </fieldset>;
}

export default function TableFilterSettings({ columns, rules, mode, onModeChange, onRuleChange, onAddRule, onRemoveRule }: Props) {
  const atLimit = rules.length >= 10;
  return <details className="table-filter-settings">
    <summary>{t('Filtres avancés')}</summary>
    <div className="table-filter-settings-content">
      <div className="table-editor-view">
        <label>{t('Combiner les filtres')}
          <select value={mode} onChange={event => onModeChange(event.currentTarget.value === 'any' ? 'any' : 'all')}>
            <option value="all">{t('Toutes les conditions')}</option>
            <option value="any">{t('Au moins une condition')}</option>
          </select>
        </label>
      </div>
      {rules.map((rule, index) => <FilterRule key={rule.id} rule={rule} index={index + 1} columns={columns}
        onChange={onRuleChange} onRemove={() => onRemoveRule(rule.id)}/>)}
      <div className="table-filter-settings-actions">
        <button className="button button-secondary" type="button" disabled={atLimit || !columns.length} onClick={onAddRule}>{t('Ajouter un filtre')}</button>
        {atLimit && <p className="muted">{t('10 filtres maximum.')}</p>}
      </div>
    </div>
  </details>;
}
