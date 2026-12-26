import type { CSSProperties, ReactNode } from 'react';
import { Baseline } from 'lucide-react';
import { isAutomaticInk } from '../canvas-object-style';
import { gridColorName } from '../color-grid';
import ColorPanel, { splitColor, transparentColor } from './ColorPanel';
import { BarPanel, useWhenReady } from './ObjectBar';
import { t } from '../i18n/text.ts';

type Kind = 'fill' | 'stroke' | 'ink' | 'background';

function describe(value: string | null) {
  if (value === null) return t('Plusieurs couleurs sont sélectionnées.');
  if (!value) return t('Sans couleur.');
  if (value === transparentColor) return t('Couleur transparente.');
  const { base, opacity } = splitColor(value);
  const color = gridColorName(base)?.toLowerCase() ?? base;
  return opacity < 100 ? t('Couleur actuelle {color}, opacité {opacity} %.', { color, opacity }) : t('Couleur actuelle {color}.', { color });
}

function ColorIcon({ kind, value }: { kind: Kind; value: string | null }) {
  const style = value && value !== transparentColor ? { '--swatch': value } as CSSProperties : undefined;
  const state = value === null ? ' color-chip--mixed' : !value || value === transparentColor ? ' color-chip--none' : '';
  if (kind === 'ink') return <span className={`color-ink${state}`} style={style} aria-hidden="true"><Baseline size={18}/></span>;
  return <span className={`color-chip color-chip--${kind}${state}`} style={style} aria-hidden="true"/>;
}

/** Couleur d’un fond, d’un contour ou d’un texte : la pastille du bouton montre la valeur actuelle. */
export default function ColorControl<Aim = undefined>({ id, label, kind, value, aim, transparent, opacity, automatic, busy, disabled, description, choose, children }: {
  id: string;
  label: string;
  kind: Kind;
  /** Couleur actuelle ; null si plusieurs, vide si aucune. */
  value: string | null;
  /** Portée du choix, prise au clic : la commande peut partir après un changement de portée. */
  aim?: Aim;
  transparent?: boolean;
  /** Propose de régler la transparence. */
  opacity?: boolean;
  automatic?: { label: string; active: boolean; choose: () => void };
  busy?: boolean;
  disabled?: boolean;
  description?: string;
  choose: (value: string, aim?: Aim) => void;
  children?: ReactNode;
}) {
  // Comparaison faite au départ de la commande : pendant une attente, la couleur affichée au clic peut déjà être remplacée.
  // Choisir la couleur que montre déjà l’encre automatique la fixe.
  const apply = useWhenReady((next: string, chosen?: Aim) => { if (next !== value || chosen !== aim || automatic?.active && !isAutomaticInk(next)) choose(next, chosen); }, { busy, disabled });
  return <BarPanel id={id} label={label} icon={<ColorIcon kind={kind} value={value}/>} disabled={disabled} description={description ?? describe(value)}>
    {close => <>
      <ColorPanel value={value === '' && transparent ? transparentColor : value} transparent={transparent} opacity={opacity} fade={next => apply(next, aim)} automatic={automatic && { ...automatic, choose: () => { close(true); automatic.choose(); } }}
        choose={next => {
          close(true);
          apply(next, aim);
        }}/>
      {children}
    </>}
  </BarPanel>;
}
