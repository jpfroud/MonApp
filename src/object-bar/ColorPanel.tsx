import { percentText } from '../percent.ts';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { personalColorLimit, useAccountColorPalette } from '../AccountColorPalette';
import { useSpaceColors } from '../SpaceColors';
import { navigateChoiceGrid } from '../board-shell/grid-navigation';
import { colorContrast, plainAreaFill } from '../canvas-object-style';
import { colorGrid } from '../color-grid';
import { useFocusOnceDrawn } from '../keyboard/use-focus-once-drawn';
import { usePressAction } from '../use-press-action';
import ColorEditor from './ColorEditor';
import './color-panel.css';
import { t } from '../i18n/text.ts';

export const transparentColor = '#00000000';

/** Couleur sans sa transparence, et part visible de 0 à 100. */
export function splitColor(value: string) {
  const alpha = /^#[\da-f]{8}$/iu.test(value) ? Number.parseInt(value.slice(7), 16) / 255 : 1;
  return { base: alpha < 1 && value !== transparentColor ? value.slice(0, 7) : value, opacity: Math.round(alpha * 100) };
}

function withOpacity(base: string, opacity: number) {
  return opacity >= 100 ? base : `${base}${Math.round(opacity * 255 / 100).toString(16).padStart(2, '0')}`;
}

/** Nouvelle teinte d’un objet, avec l’opacité déjà réglée sur lui. « Transparent » et le fond d’origine d’une zone n’en sont pas une. */
export function keptOpacity(next: string, previous: string) {
  return previous !== transparentColor && previous !== plainAreaFill && /^#[\da-f]{6}$/iu.test(next) && /^#[\da-f]{8}$/iu.test(previous)
    ? `${next}${previous.slice(7)}` : next;
}

/** Transparence de la couleur : la valeur part quand le geste se termine, pour ne faire qu’une étape à annuler. */
function OpacitySlider({ value, disabled, change }: { value: number; disabled?: boolean; change: (value: number) => void }) {
  const [draft, setDraft] = useState<number>();
  const sent = useRef<number>(undefined);
  const shown = draft ?? value;
  // Le curseur reste où on l’a mis jusqu’à ce que l’objet le rejoigne ; après un refus, il revient à la valeur réelle.
  useEffect(() => {
    if (draft === undefined) return;
    if (draft === value) { sent.current = undefined; setDraft(undefined); return; }
    const timer = setTimeout(() => { sent.current = undefined; setDraft(undefined); }, 4_000);
    return () => clearTimeout(timer);
  }, [draft, value]);
  const commit = () => {
    if (draft === undefined || draft === (sent.current ?? value)) return;
    sent.current = draft;
    change(draft);
  };
  return <label className="color-panel__opacity">
    <span>{t('Opacité')}</span>
    <input type="range" min={5} max={100} step={5} value={shown} disabled={disabled} aria-valuetext={percentText(shown)}
      onChange={event => setDraft(event.currentTarget.valueAsNumber)} onPointerUp={commit} onKeyUp={commit} onBlur={commit}/>
    <output>{percentText(shown)}</output>
  </label>;
}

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
 * Palette commune à toutes les couleurs du tableau : une grille unique, les couleurs de l’espace, puis celles du compte.
 * Le bouton « + » mémorise une nuance libre ; un clic droit la modifie ou la retire.
 */
export default function ColorPanel({ value: shown, transparent, opacity, automatic, disabled, choose: apply, fade }: {
  /** Couleur actuelle ; null lorsque la sélection en mélange plusieurs. */
  value: string | null;
  transparent?: boolean;
  /** Retour à la couleur d’origine, par exemple l’encre adaptée au fond, ou à l’absence de couleur (`none`). */
  automatic?: { label: string; active: boolean; none?: boolean; choose: () => void };
  disabled?: boolean;
  /** Propose de régler la transparence de la couleur. */
  opacity?: boolean;
  choose: (value: string) => void;
  /** Même couleur, autre transparence : le panneau reste ouvert. */
  fade?: (value: string) => void;
}) {
  const current = opacity && shown ? splitColor(shown) : undefined;
  const value = current?.base ?? shown;
  const clear = value === transparentColor;
  // Une autre teinte garde la transparence réglée ; quitter « Transparent » rend une couleur pleine.
  const choose = (next: string) => apply(opacity && shown ? keptOpacity(next, shown) : next);
  const { available, palette, busy, message, save } = useAccountColorPalette(!disabled);
  const colors = palette?.colors ?? [];
  const spaceColors = useSpaceColors(!disabled);
  const [managing, setManaging] = useState(false);
  const [managed, setManaged] = useState<string>();
  const [editing, setEditing] = useState<{ color?: string }>();
  const add = useRef<HTMLButtonElement>(null);
  const modify = useRef<HTMLButtonElement>(null);
  const focusOnceDrawn = useFocusOnceDrawn();
  const kept = managed && colors.includes(managed) ? managed : undefined;
  const full = colors.length >= personalColorLimit;

  function closeEditor() {
    // Le focus revient à la commande qui a ouvert la saisie.
    const origin = editing?.color ? modify : add;
    setEditing(undefined);
    focusOnceDrawn(() => origin.current ?? add.current, true);
  }

  if (editing) {
    const { color } = editing;
    const remembers = Boolean(palette) && (Boolean(color) || !full);
    return <ColorEditor initial={color ?? value?.slice(0, 7) ?? ''} title={color ? t('Modifier la couleur') : t('Couleur personnalisée')}
      action={color ? t('Enregistrer') : remembers ? t('Ajouter') : t('Appliquer')} busy={busy}
      refused={next => color && next !== color && colors.includes(next) ? t('Cette couleur figure déjà dans vos couleurs.') : undefined}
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
    <div className="color-panel__grid" role="group" aria-label={t('Palette')} onKeyDown={navigateChoiceGrid}>
      {transparent && <Swatch value={transparentColor} label={t('Transparent')} active={value === transparentColor} disabled={disabled} choose={() => choose(transparentColor)}/>}
      {colorGrid.filter((_, index) => !transparent || index !== neutral).map(swatch => <Swatch key={swatch.value} value={swatch.value} label={t('Appliquer la couleur {label}', { label: swatch.label })}
        active={value === swatch.value} disabled={disabled} choose={() => choose(swatch.value)}/>)}
    </div>
    {current && !clear && fade && /^#[\da-f]{6}$/iu.test(current.base) && <OpacitySlider value={current.opacity} disabled={disabled}
      change={next => fade(withOpacity(current.base, next))}/>}
    {automatic && <div className="color-panel__special">
      <button type="button" aria-pressed={automatic.active} disabled={disabled} onClick={automatic.choose}>
        <span className={`color-swatch color-swatch--${automatic.none ? 'clear' : 'auto'}`} aria-hidden="true">{!automatic.none && 'A'}</span>{automatic.label}</button>
    </div>}
    {spaceColors.length > 0 && <div className="color-panel__own" role="group" aria-label={t('Couleurs de l’espace')}>
      <div className="color-panel__heading"><strong>{t('Couleurs de l’espace')}</strong></div>
      <div className="color-panel__grid" onKeyDown={navigateChoiceGrid}>
        {spaceColors.map(color => <Swatch key={color} value={color} label={t('Appliquer la couleur de l’espace {color}', { color })} active={value === color}
          disabled={disabled} choose={() => choose(color)}/>)}
      </div>
    </div>}
    <div className="color-panel__own" role="group" aria-label={available ? t('Mes couleurs') : t('Autre couleur')}>
      <div className="color-panel__heading">
        <strong>{available ? t('Mes couleurs') : t('Autre couleur')}</strong>
        {colors.length > 0 && <button type="button" aria-label={t('Gérer mes couleurs')} title={t('Modifier ou retirer une couleur')} aria-pressed={managing}
          disabled={disabled || busy} onClick={() => { setManaging(current => !current); setManaged(undefined); }}><Pencil size={14} aria-hidden="true"/></button>}
        <button ref={add} type="button" aria-label={t('Couleur personnalisée')} title={full || !available ? t('Choisir une autre couleur') : t('Ajouter à mes couleurs')}
          disabled={disabled} onClick={() => setEditing({})}><Plus size={16} aria-hidden="true"/></button>
      </div>
      {colors.length > 0 && <div className="color-panel__grid" onKeyDown={navigateChoiceGrid}>
        {colors.map(color => <Swatch key={color} value={color} label={managing ? t('Sélectionner la couleur {color}', { color }) : t('Appliquer ma couleur {color}', { color })}
          active={(managing ? kept : value) === color} disabled={disabled || managing && busy}
          choose={() => managing ? setManaged(color) : choose(color)} manage={() => { setManaging(true); setManaged(color); }}/>)}
      </div>}
      {managing && kept && <div className="color-panel__manage">
        <span>{kept}</span>
        <button ref={modify} type="button" aria-label={t('Modifier la couleur {color}', { color: kept })} disabled={disabled || busy} onClick={() => setEditing({ color: kept })}>
          <Pencil size={14} aria-hidden="true"/>{t('Modifier')}</button>
        <button type="button" aria-label={t('Retirer la couleur {color}', { color: kept })} disabled={disabled || busy} onClick={() => {
          void save(colors.filter(color => color !== kept)).then(saved => {
            if (!saved) return;
            setManaged(undefined);
            if (colors.length === 1) setManaging(false);
            focusOnceDrawn(() => add.current, true);
          });
        }}><Trash2 size={14} aria-hidden="true"/>{t('Retirer')}</button>
      </div>}
      {message && <p role="status">{message}</p>}
    </div>
  </div>;
}
