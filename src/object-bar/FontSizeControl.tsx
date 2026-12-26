import { useId, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { maximumTextSize, minimumTextSize } from '../../server/text-size.mjs';
import { BarAction, ChoiceList, PanelSurface, useObjectBar, useWhenReady, type BarChoice } from './ObjectBar';
import { t } from '../i18n/text.ts';

export const fontSizes = [8, 16, 24, 36, 48, 60, 72, 96, 128, 160, 192, 256];
export const minimumFontSize = minimumTextSize;
export const maximumFontSize: number = maximumTextSize;
/** Limite d’un serveur plus ancien, qui n’annonce pas `largeText`. */
export const formerMaximumFontSize = 128;

/**
 * Palier suivant de la liste, quelle que soit la taille exacte de départ ; rien quand la limite est atteinte ou déjà passée,
 * car une taille automatique descend sous le plus petit palier et réduire l’agrandirait.
 */
export function steppedFontSize(size: number, direction: 1 | -1, maximum = maximumFontSize) {
  if (direction > 0 ? size >= maximum : size <= minimumFontSize) return undefined;
  // Le champ montre un dixième : 23,97 s’y lit 24 et passe au palier suivant, 23,7 s’arrête d’abord à 24.
  return direction > 0 ? Math.min(maximum, fontSizes.find(step => step > size + 0.05) ?? maximum)
    : [...fontSizes].reverse().find(step => step < size - 0.05) ?? minimumFontSize;
}

const autoLabel = t('Ajuster automatiquement la taille du texte');

/** Taille du texte : − , valeur ou liste, +. Une valeur vide suit la place disponible. */
export default function FontSizeControl({ id = 'font-size', label, value, shown, mixed = false, auto = false, busy, title = false, maximum = maximumFontSize, change, step }: {
  id?: string;
  label: string;
  /** Taille commune choisie ; absente en ajustement automatique ou si les objets diffèrent. */
  value?: number;
  /** Taille réellement affichée, utile aux paliers. */
  shown?: number;
  mixed?: boolean;
  /** Propose l’ajustement automatique. */
  auto?: boolean;
  /** Absent si la taille s’applique sans attendre les enregistrements en cours. */
  busy?: boolean;
  /** Ce que règle la commande : le texte ou le titre d’une zone. */
  /** La taille est celle d’un titre, et non d’un texte. */
  title?: boolean;
  maximum?: number;
  change: (size: number | null) => void;
  /** Paliers propres à chaque objet d’une sélection. */
  step?: (direction: 1 | -1) => void;
}) {
  const bar = useObjectBar();
  const field = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const [draft, setDraft] = useState<string>();
  const expanded = bar.open?.id === id;
  const size = value ?? shown;
  const automatic = auto && value === undefined && !mixed;

  // Comparaison faite au départ de la commande : pendant une attente, la taille affichée au clic peut déjà être remplacée.
  const apply = useWhenReady((next: number | null) => { if (next === null ? !automatic : next !== value) change(next); }, { busy });
  const advanceNow = useWhenReady((direction: 1 | -1) => {
    if (step) step(direction);
    else if (size !== undefined) {
      const next = steppedFontSize(size, direction, maximum);
      if (next !== undefined && next !== value) change(next);
    }
  }, { busy });

  function advance(direction: 1 | -1) {
    setDraft(undefined);
    advanceNow(direction);
  }

  function done() {
    setDraft(undefined);
    bar.close();
    if (document.activeElement === field.current || document.activeElement === document.body) bar.leave();
  }

  const choices: BarChoice[] = [
    ...(auto ? [{ label: autoLabel, text: t('Auto'), checked: automatic, run: () => { apply(null); bar.leave(); } }] : []),
    ...fontSizes.filter(option => option <= maximum).map(option => ({ label: `${option}`, checked: value === option, group: 'sizes',
      run: () => { apply(option); bar.leave(); } })),
  ];

  return <div className="object-bar__size" role="group" aria-label={title ? t('Taille du titre') : t('Taille du texte')}>
    <BarAction label={title ? t('Réduire la taille du titre') : t('Réduire la taille du texte')} icon={<Minus size={15} aria-hidden="true"/>}
      disabled={!step && (size === undefined || size <= minimumFontSize)} run={() => advance(-1)}/>
    <input ref={field} type="number" className="object-bar__size-field" min={minimumFontSize} max={maximum} step={1} inputMode="numeric"
      aria-label={label} title={t('Choisir une taille ou en saisir une, puis Entrée')}
      aria-description={mixed ? t('Plusieurs tailles sont sélectionnées.') : undefined}
      aria-controls={expanded ? panelId : undefined} value={draft ?? (value === undefined ? '' : Math.round(value * 10) / 10)}
      placeholder={mixed ? '–' : automatic ? t('Auto') : shown === undefined ? '' : `${Math.round(shown)}`}
      onChange={event => setDraft(event.currentTarget.value)}
      onClick={event => {
        event.currentTarget.select();
        if (!expanded) bar.show(id, false);
      }}
      onBlur={() => setDraft(undefined)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          if (event.altKey) bar.show(id, true);
          else if (!expanded) advance(event.key === 'ArrowUp' ? 1 : -1);
          else document.getElementById(panelId)?.querySelector<HTMLElement>('[aria-checked="true"], button')?.focus({ preventScroll: true });
          return;
        }
        if (event.key !== 'Enter' || event.repeat) return;
        event.preventDefault();
        const input = event.currentTarget;
        if (!input.value) { done(); return; }
        if (!input.reportValidity()) return;
        apply(input.valueAsNumber);
        done();
      }}/>
    <BarAction label={title ? t('Augmenter la taille du titre') : t('Augmenter la taille du texte')} icon={<Plus size={15} aria-hidden="true"/>}
      disabled={!step && (size === undefined || size >= maximum)} run={() => advance(1)}/>
    {expanded && <PanelSurface id={panelId} role="menu" trigger={field} label={title ? t('Tailles du titre') : t('Tailles du texte')} className="object-bar__menu object-bar__sizes"
      onKeyDown={event => {
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
        const index = items.findIndex(item => item === document.activeElement);
        const move = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
        if (!move) return;
        event.preventDefault();
        items[(index + move + items.length) % items.length].focus();
      }}><ChoiceList choices={choices} done={() => { setDraft(undefined); bar.close(true); }}/></PanelSurface>}
  </div>;
}
