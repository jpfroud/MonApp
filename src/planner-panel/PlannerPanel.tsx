import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Plus } from 'lucide-react';
import type { BoardObject } from '../model';
import { t } from '../i18n/text.ts';
import './planner-panel.css';

export type PlannerCommands = {
  /** `from` : le nom lu au premier signe tapé. Changé depuis par une autre personne, il n’est pas écrasé. */
  rename?: (zone: BoardObject, text: string, from: string | null) => void;
  step: (column: BoardObject, by: -1 | 1) => void;
  /** Rend la colonne créée, dont le nom attend la frappe dans le volet. */
  add?: () => string | undefined;
};

/** Un nom écrit dans le volet : Entrée ou un clic ailleurs l’enregistre, Échap rend l’ancien. Il suit ce que les autres écrivent tant qu’on n’y touche pas. */
function NameField({ label, zone, readOnly, rename, fresh }: { label: string; zone: BoardObject; readOnly: boolean; rename?: PlannerCommands['rename']; fresh?: boolean }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (fresh) { field.current?.focus(); field.current?.select(); } }, [fresh]);
  const [draft, setDraft] = useState<string>();
  const from = useRef<string | null>(null);
  const name = zone.text ?? '';
  const save = () => {
    if (draft !== undefined && draft.trim() && draft.trim() !== name) rename?.(zone, draft.trim(), from.current);
    setDraft(undefined);
  };
  return <input ref={field} aria-label={label} value={draft ?? name} maxLength={200} readOnly={readOnly || !rename} onChange={event => { if (draft === undefined) from.current = zone.text ?? null; setDraft(event.target.value); }} onBlur={save}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Enter') { event.preventDefault(); save(); }
      else if (event.key === 'Escape' && draft !== undefined) { event.preventDefault(); event.stopPropagation(); setDraft(undefined); }
    }}/>;
}

/** Titre et colonnes du planificateur choisi, dans le volet Propriétés. */
export default function PlannerPanel({ zone, columns, busy, commands }: { zone: BoardObject; columns: readonly BoardObject[]; busy: boolean; commands?: PlannerCommands }) {
  const locked = !commands || Boolean(zone.locked);
  const [added, setAdded] = useState<string>();
  return <section className="planner-panel" aria-label={t('Planificateur')}>
    <label><span>{t('Titre')}</span><NameField key={zone.id} label={t('Titre du planificateur')} zone={zone} readOnly={locked} rename={commands?.rename}/></label>
    <h3>{t('Colonnes')}</h3>
    <ol>{columns.map((column, index) => {
      const name = column.text?.trim() || t('Colonne {number}', { number: index + 1 });
      return <li key={column.id}>
        <NameField label={t('Nom de la colonne {number}', { number: index + 1 })} zone={column} readOnly={locked || Boolean(column.locked)} fresh={column.id === added} rename={commands?.rename}/>
        {!locked && <>
          <button type="button" className="icon-button" disabled={busy || index === 0} aria-label={t('Déplacer {name} à gauche', { name })} title={t('Déplacer la colonne à gauche')}
            onClick={() => commands.step(column, -1)}><ArrowLeft size={16} aria-hidden="true"/></button>
          <button type="button" className="icon-button" disabled={busy || index === columns.length - 1} aria-label={t('Déplacer {name} à droite', { name })} title={t('Déplacer la colonne à droite')}
            onClick={() => commands.step(column, 1)}><ArrowRight size={16} aria-hidden="true"/></button>
        </>}
      </li>;
    })}</ol>
    {!locked && commands.add && <button type="button" className="button button-secondary" disabled={busy} onClick={() => setAdded(commands.add?.())}><Plus size={16} aria-hidden="true"/> {t('Ajouter une colonne')}</button>}
  </section>;
}
