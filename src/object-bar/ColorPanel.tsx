import { useRef, useState, type CSSProperties } from 'react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { personalColorLimit, useAccountColorPalette } from '../AccountColorPalette';
import { navigateChoiceGrid } from '../board-shell/grid-navigation';
import { colorContrast } from '../canvas-object-style';
import { colorGrid } from '../color-grid';
import { usePressAction } from '../use-press-action';
import ColorEditor from './ColorEditor';
import './color-panel.css';

export const transparentColor = '#00000000';

function Swatch({ value, label, active, disabled, choose, manage }: {
  value: string;
  label: string;
  active: boolean;
  disabled?: boolean;
  choose: () => void;
  manage?: () => void;
}) {
  // La couleur vise l’état vu à l’appui : un autre membre peut la changer avant le relâchement.
  const bindPress = usePressAction();
  const clear = value === transparentColor;
  const mark = !clear && (colorContrast('#ffffff', value) ?? 1) > 2.6 ? '#ffffff' : '#1d2a35';
  return <button type="button" className={`color-swatch${clear ? ' color-swatch--clear' : ''}`} aria-label={label} title={label} aria-pressed={active}
    disabled={disabled} style={{ '--swatch': value, '--swatch-mark': mark } as CSSProperties} {...bindPress(choose, disabled)}
    onContextMenu={manage && (event => { event.preventDefault(); manage(); })}>
    {active && <Check size={14} strokeWidth={3} aria-hidden="true"/>}
  </button>;
}

/**
 * Palette commune à toutes les couleurs du tableau : une grille unique, puis les couleurs du compte.
 * Le bouton « + » mémorise une nuance libre ; un clic droit la modifie ou la retire.
 */
export default function ColorPanel({ value, transparent, automatic, disabled, choose }: {
  /** Couleur actuelle ; null lorsque la sélection en mélange plusieurs. */
  value: string | null;
  transparent?: boolean;
  /** Retour à la couleur d’origine, par exemple l’encre adaptée au fond, ou à l’absence de couleur (`none`). */
  automatic?: { label: string; active: boolean; none?: boolean; choose: () => void };
  disabled?: boolean;
  choose: (value: string) => void;
}) {
  const { available, palette, busy, message, save } = useAccountColorPalette(!disabled);
  const colors = palette?.colors ?? [];
  const [managing, setManaging] = useState(false);
  const [managed, setManaged] = useState<string>();
  const [editing, setEditing] = useState<{ color?: string }>();
  const add = useRef<HTMLButtonElement>(null);
  const modify = useRef<HTMLButtonElement>(null);
  const kept = managed && colors.includes(managed) ? managed : undefined;
  const full = colors.length >= personalColorLimit;

  function closeEditor() {
    // Le focus revient à la commande qui a ouvert la saisie.
    const origin = editing?.color ? modify : add;
    setEditing(undefined);
    requestAnimationFrame(() => (origin.current ?? add.current)?.focus({ preventScroll: true }));
  }

  if (editing) {
    const { color } = editing;
    const remembers = Boolean(palette) && (Boolean(color) || !full);
    return <ColorEditor initial={color ?? value?.slice(0, 7) ?? ''} title={color ? 'Modifier la couleur' : 'Couleur personnalisée'}
      action={color ? 'Enregistrer' : remembers ? 'Ajouter' : 'Appliquer'} busy={busy}
      refused={next => color && next !== color && colors.includes(next) ? 'Cette couleur figure déjà dans vos couleurs.' : undefined}
      cancel={closeEditor} submit={(next, current) => {
        if (color) {
          if (next === color) { closeEditor(); return; }
          void save(colors.map(entry => entry === color ? next : entry)).then(saved => {
            if (!saved) return;
            setManaged(next);
            // La saisie a continué : elle porte désormais sur la couleur enregistrée.
            if (!current()) { setEditing(open => open?.color === color ? { color: next } : open); return; }
            closeEditor();
          });
          return;
        }
        if (!remembers || colors.includes(next)) { choose(next); return; }
        // Fermer la palette annulerait l’enregistrement en cours. Une saisie reprise entre-temps garde la main.
        void save([...colors, next]).then(saved => { if (saved && current()) choose(next); });
      }} notice={message}/>;
  }

  // « Transparent » ouvre la première ligne, à la place d’un neutre clair, pour garder une grille pleine.
  const neutral = value === colorGrid[1].value ? 2 : 1;
  return <div className="color-panel">
    <div className="color-panel__grid" role="group" aria-label="Palette" onKeyDown={navigateChoiceGrid}>
      {transparent && <Swatch value={transparentColor} label="Transparent" active={value === transparentColor} disabled={disabled} choose={() => choose(transparentColor)}/>}
      {colorGrid.filter((_, index) => !transparent || index !== neutral).map(swatch => <Swatch key={swatch.value} value={swatch.value} label={`Appliquer la couleur ${swatch.label}`}
        active={value === swatch.value} disabled={disabled} choose={() => choose(swatch.value)}/>)}
    </div>
    {automatic && <div className="color-panel__special">
      <button type="button" aria-pressed={automatic.active} disabled={disabled} onClick={automatic.choose}>
        <span className={`color-swatch color-swatch--${automatic.none ? 'clear' : 'auto'}`} aria-hidden="true">{!automatic.none && 'A'}</span>{automatic.label}</button>
    </div>}
    <div className="color-panel__own" role="group" aria-label={available ? 'Mes couleurs' : 'Autre couleur'}>
      <div className="color-panel__heading">
        <strong>{available ? 'Mes couleurs' : 'Autre couleur'}</strong>
        {colors.length > 0 && <button type="button" aria-label="Gérer mes couleurs" title="Modifier ou retirer une couleur" aria-pressed={managing}
          disabled={disabled || busy} onClick={() => { setManaging(current => !current); setManaged(undefined); }}><Pencil size={14} aria-hidden="true"/></button>}
        <button ref={add} type="button" aria-label="Couleur personnalisée" title={full || !available ? 'Choisir une autre couleur' : 'Ajouter à mes couleurs'}
          disabled={disabled} onClick={() => setEditing({})}><Plus size={16} aria-hidden="true"/></button>
      </div>
      {colors.length > 0 && <div className="color-panel__grid" onKeyDown={navigateChoiceGrid}>
        {colors.map(color => <Swatch key={color} value={color} label={`${managing ? 'Sélectionner la couleur' : 'Appliquer ma couleur'} ${color}`}
          active={(managing ? kept : value) === color} disabled={disabled || managing && busy}
          choose={() => managing ? setManaged(color) : choose(color)} manage={() => { setManaging(true); setManaged(color); }}/>)}
      </div>}
      {managing && kept && <div className="color-panel__manage">
        <span>{kept}</span>
        <button ref={modify} type="button" aria-label={`Modifier la couleur ${kept}`} disabled={disabled || busy} onClick={() => setEditing({ color: kept })}>
          <Pencil size={14} aria-hidden="true"/>Modifier</button>
        <button type="button" aria-label={`Retirer la couleur ${kept}`} disabled={disabled || busy} onClick={() => {
          void save(colors.filter(color => color !== kept)).then(saved => {
            if (!saved) return;
            setManaged(undefined);
            if (colors.length === 1) setManaging(false);
            if (document.activeElement === document.body) add.current?.focus({ preventScroll: true });
          });
        }}><Trash2 size={14} aria-hidden="true"/>Retirer</button>
      </div>}
      {message && <p role="status">{message}</p>}
    </div>
  </div>;
}
