import { useId } from 'react';

const hour = 3_600_000;
const choices: [string, string, string][] = [['1', '1 heure', 'Dans 1 heure'], ['24', '24 heures', 'Dans 24 heures'], ['168', '7 jours', 'Dans 7 jours'],
  ['720', '30 jours', 'Dans 30 jours'], ['2160', '90 jours', 'Dans 90 jours'], ['8760', '1 an', 'Dans 1 an']];
const longestHours = 87_600;

/** Un nombre d’heures, « date » avec son jour, ou « never ». */
export interface LinkEnd { choice: string; day: string }
export const standardEnd: LinkEnd = { choice: '24', day: '' };

const dayOf = (time: number) => {
  const date = new Date(time);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
};

/** Le jour choisi compte en entier, à l’heure de la personne qui le choisit. */
const endOfDay = (day: string) => new Date(`${day}T23:59:59`).getTime();

/** Ce que le serveur attend ; `null` tant qu’aucun jour valable n’est choisi. */
export function endRequest({ choice, day }: LinkEnd, maxHours: number) {
  if (choice === 'never') return { expiresAt: null };
  if (choice !== 'date') return { durationHours: Number(choice) };
  const end = endOfDay(day);
  const latest = Date.now() + (maxHours || longestHours) * hour;
  if (!Number.isFinite(end) || end <= Date.now() || dayOf(end) > dayOf(latest)) return null;
  // Le dernier jour permis s’arrête à l’heure du maximum, avec une marge pour l’horloge du serveur.
  return { expiresAt: new Date(Math.min(end, latest - 5 * 60_000)).toISOString() };
}

/** Ramène une fin devenue trop longue à la durée de départ. */
export const allowedEnd = (end: LinkEnd, maxHours: number) => maxHours && (end.choice === 'never' || Number(end.choice) > maxHours) ? standardEnd : end;

export function endOf(link: { createdAt: string; expiresAt: string; endless?: true }): LinkEnd {
  if (link.endless) return { choice: 'never', day: '' };
  const hours = String(Math.round((Date.parse(link.expiresAt) - Date.parse(link.createdAt)) / hour));
  return choices.some(([value]) => value === hours) ? { choice: hours, day: '' } : { choice: 'date', day: dayOf(Date.parse(link.expiresAt)) };
}

/** Fin d’un lien visiteur : une durée, un jour, ou jamais. `current` garde la fin en place tant que rien n’est choisi. */
export function LinkEndField({ label, value, maxHours, current, disabled, onChange }: {
  label: string; value: LinkEnd; maxHours: number; current?: string; disabled: boolean; onChange: (value: LinkEnd) => void;
}) {
  const hint = useId();
  const latest = Date.now() + (maxHours || longestHours) * hour;
  return <>
    <label>{label}<select value={value.choice} disabled={disabled} aria-describedby={maxHours ? hint : undefined} onChange={event => onChange({ choice: event.currentTarget.value, day: value.day })}>
      {current && <option value="">{current}</option>}
      {choices.filter(([hours]) => !maxHours || Number(hours) <= maxHours).map(([hours, name, later]) => <option key={hours} value={hours}>{current ? later : name}</option>)}
      <option value="date">Choisir une date…</option>
      {!maxHours && <option value="never">Sans date de fin</option>}
    </select></label>
    {value.choice === 'date' && <label>Dernier jour<input type="date" required value={value.day} min={dayOf(Date.now())} max={dayOf(latest)} disabled={disabled}
      onChange={event => onChange({ choice: 'date', day: event.currentTarget.value })}/></label>}
    {maxHours > 0 && <p id={hint} className="field-hint">L’organisation limite un lien à {maxHours % 24 ? `${maxHours} heures` : maxHours === 24 ? '1 jour' : `${maxHours / 24} jours`}{current ? ', à partir de sa création' : ''}.</p>}
  </>;
}
