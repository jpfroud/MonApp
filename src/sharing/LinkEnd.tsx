import { useId } from 'react';

const hour = 3_600_000;
const choices: [string, string, string][] = [['1', '1 heure', 'Dans 1 heure'], ['24', '24 heures', 'Dans 24 heures'], ['168', '7 jours', 'Dans 7 jours'],
  ['720', '30 jours', 'Dans 30 jours'], ['2160', '90 jours', 'Dans 90 jours'], ['8760', '1 an', 'Dans 1 an']];
/** Un tableau personnel n’a pas d’autre limite : la dire n’apprendrait rien. */
const longestHours = 8_760;

/** Un nombre d’heures, ou « date » avec son jour. */
export interface LinkEnd { choice: string; day: string }
/** Un mois, ou la durée la plus longue permise en dessous. */
const standardEnd = (maxHours: number): LinkEnd => ({ choice: choices.filter(([hours]) => Number(hours) <= Math.min(720, maxHours)).at(-1)?.[0] ?? 'date', day: '' });

const dayOf = (time: number) => {
  const date = new Date(time);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
};

/** Le jour choisi compte en entier, à l’heure de la personne qui le choisit. */
const endOfDay = (day: string) => new Date(`${day}T23:59:59`).getTime();

/** Ce que le serveur attend ; `null` tant qu’aucun jour valable n’est choisi. */
export function endRequest({ choice, day }: LinkEnd, maxHours: number) {
  if (choice !== 'date') return { durationHours: Number(choice) };
  const end = endOfDay(day);
  const latest = Date.now() + maxHours * hour;
  if (!Number.isFinite(end) || end <= Date.now() || dayOf(end) > dayOf(latest)) return null;
  // Le dernier jour permis s’arrête à l’heure du maximum, avec une marge pour l’horloge du serveur.
  return { expiresAt: new Date(Math.min(end, latest - 5 * 60_000)).toISOString() };
}

/** Ramène une durée devenue trop longue à celle du départ. */
export const allowedEnd = (end: LinkEnd, maxHours: number) => Number(end.choice) > maxHours ? standardEnd(maxHours) : end;

export function endOf(link: { createdAt: string; expiresAt: string }): LinkEnd {
  const hours = String(Math.round((Date.parse(link.expiresAt) - Date.parse(link.createdAt)) / hour));
  return choices.some(([value]) => value === hours) ? { choice: hours, day: '' } : { choice: 'date', day: dayOf(Date.parse(link.expiresAt)) };
}

/** Fin d’un lien visiteur : une durée ou un jour. `current` garde la fin en place tant que rien n’est choisi. */
export function LinkEndField({ label, value, maxHours, current, disabled, onChange }: {
  label: string; value: LinkEnd; maxHours: number; current?: string; disabled: boolean; onChange: (value: LinkEnd) => void;
}) {
  const hint = useId();
  const limited = maxHours < longestHours;
  const latest = Date.now() + maxHours * hour;
  return <>
    <label>{label}<select value={value.choice} disabled={disabled} aria-describedby={limited ? hint : undefined} onChange={event => onChange({ choice: event.currentTarget.value, day: value.day })}>
      {current && <option value="">{current}</option>}
      {choices.filter(([hours]) => Number(hours) <= maxHours).map(([hours, name, later]) => <option key={hours} value={hours}>{current ? later : name}</option>)}
      <option value="date">Choisir une date…</option>
    </select></label>
    {value.choice === 'date' && <label>Dernier jour<input type="date" required value={value.day} min={dayOf(Date.now())} max={dayOf(latest)} disabled={disabled}
      onChange={event => onChange({ choice: 'date', day: event.currentTarget.value })}/></label>}
    {limited && <p id={hint} className="field-hint">L’organisation limite un lien à {maxHours % 24 ? `${maxHours} heures` : maxHours === 24 ? '1 jour' : `${maxHours / 24} jours`}{current ? ', à partir de sa création' : ''}.</p>}
  </>;
}
