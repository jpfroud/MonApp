import { useId, useState } from 'react';
import { t } from './i18n/text.ts';

export interface AuditFilters {
  from: string;
  to: string;
  actor: string;
  type: string;
  affected: string;
}

interface Props {
  applied: AuditFilters;
  members: { userId: string; name: string; email: string }[] | null;
  eventLabels: Record<string, string>;
  busy: boolean;
  onApply: (filters: AuditFilters) => void;
  onExport: () => void;
}

export const emptyAuditFilters: Readonly<AuditFilters> = Object.freeze({ from: '', to: '', actor: '', type: '', affected: '' });
const filterKeys = ['from', 'to', 'actor', 'type', 'affected'] as const;
const uuidPattern = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const manualActorOption = 'manual';

export function appendAuditFilters(params: URLSearchParams, filters: AuditFilters) {
  for (const key of filterKeys) {
    const value = filters[key].trim();
    if (value) params.set(key, value);
  }
  return params;
}

function sameFilters(first: AuditFilters, second: AuditFilters) {
  return filterKeys.every(key => first[key] === second[key]);
}

export default function OrganizationAuditFilters({ applied, members, eventLabels, busy, onApply, onExport }: Props) {
  const datesHint = useId();
  const exportHint = useId();
  const [draft, setDraft] = useState(applied);
  const [lastApplied, setLastApplied] = useState(applied);
  const [manualActor, setManualActor] = useState(false);
  if (!sameFilters(lastApplied, applied)) {
    setLastApplied(applied);
    setDraft(applied);
    setManualActor(false);
  }
  const unapplied = !sameFilters(applied, draft);
  const showActorId = manualActor || (Boolean(draft.actor) && !members?.some(member => member.userId === draft.actor));

  function edit(filter: keyof AuditFilters, value: string) {
    setDraft(values => ({ ...values, [filter]: value }));
  }

  return <form className="workspace-details-content" aria-label={t('Filtres du journal d’audit')} onSubmit={event => {
    event.preventDefault();
    if (!busy) onApply(draft);
  }}>
    <div className="workspace-form">
      <label>{t('Date de début (UTC)')}
        <input type="date" name="from" min="0001-01-01" max={draft.to || '9999-12-31'} value={draft.from}
          aria-describedby={datesHint} disabled={busy} onChange={event => edit('from', event.target.value)}/>
      </label>
      <label>{t('Date de fin (UTC)')}
        <input type="date" name="to" min={draft.from || '0001-01-01'} max="9999-12-31" value={draft.to}
          aria-describedby={datesHint} disabled={busy} onChange={event => edit('to', event.target.value)}/>
      </label>
      <label>{t('Acteur')}
        <select value={showActorId ? manualActorOption : draft.actor} disabled={busy} onChange={event => {
          const value = event.target.value;
          setManualActor(value === manualActorOption);
          if (value !== manualActorOption) edit('actor', value);
        }}>
          <option value="">{t('Tous les acteurs')}</option>
          {members?.map(member => <option key={member.userId} value={member.userId}>{member.name} · {member.email}</option>)}
          <option value={manualActorOption}>{t('Saisir un UUID')}</option>
        </select>
      </label>
      {showActorId && <label>{t('UUID de l’acteur')}
        <input value={draft.actor} pattern={uuidPattern} maxLength={36} spellCheck={false} autoCapitalize="none"
          autoComplete="off" required disabled={busy} onChange={event => {
            setManualActor(true);
            edit('actor', event.target.value);
          }}/>
      </label>}
      <label>{t('Type d’action')}
        <select name="type" value={draft.type} disabled={busy} onChange={event => edit('type', event.target.value)}>
          <option value="">{t('Tous les types')}</option>
          {Object.entries(eventLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
        </select>
      </label>
      <label>{t('Objet (UUID)')}
        <input name="affected" value={draft.affected} pattern={uuidPattern} maxLength={36} spellCheck={false}
          autoCapitalize="none" autoComplete="off" disabled={busy} onChange={event => edit('affected', event.target.value)}/>
      </label>
    </div>
    <p id={datesHint} className="workspace-help">{t('Les deux dates sont incluses.')}</p>
    <div className="workspace-actions">
      <button className="button button-primary" type="submit" disabled={busy}>{t('Filtrer')}</button>
      <button className="button button-secondary" type="button" disabled={busy} onClick={() => {
        setManualActor(false);
        setDraft(emptyAuditFilters);
        onApply(emptyAuditFilters);
      }}>{t('Réinitialiser')}</button>
      <button className="button button-secondary" type="button" disabled={busy} onClick={onExport}
        aria-describedby={unapplied ? exportHint : undefined}>{t('Télécharger le CSV')}</button>
    </div>
    {unapplied && <p id={exportHint} className="workspace-help">{t('Le CSV utilise les filtres déjà appliqués.')}</p>}
  </form>;
}
