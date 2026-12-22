import type { CSSProperties, ReactNode } from 'react';
import { Baseline } from 'lucide-react';
import { gridColorName } from '../color-grid';
import ColorPanel, { transparentColor } from './ColorPanel';
import { BarPanel, useWhenReady } from './ObjectBar';

type Kind = 'fill' | 'stroke' | 'ink' | 'background';

function describe(value: string | null) {
  if (value === null) return 'Plusieurs couleurs sont sélectionnées.';
  if (!value) return 'Sans couleur.';
  if (value === transparentColor) return 'Couleur transparente.';
  return `Couleur actuelle ${gridColorName(value)?.toLowerCase() ?? value}.`;
}

function ColorIcon({ kind, value }: { kind: Kind; value: string | null }) {
  const style = value && value !== transparentColor ? { '--swatch': value } as CSSProperties : undefined;
  const state = value === null ? ' color-chip--mixed' : !value || value === transparentColor ? ' color-chip--none' : '';
  if (kind === 'ink') return <span className={`color-ink${state}`} style={style} aria-hidden="true"><Baseline size={18}/></span>;
  return <span className={`color-chip color-chip--${kind}${state}`} style={style} aria-hidden="true"/>;
}

/** Couleur d’un fond, d’un contour ou d’un texte : la pastille du bouton montre la valeur actuelle. */
export default function ColorControl({ id, label, kind, value, transparent, automatic, busy, disabled, description, choose, children }: {
  id: string;
  label: string;
  kind: Kind;
  /** Couleur actuelle ; null si plusieurs, vide si aucune. */
  value: string | null;
  transparent?: boolean;
  automatic?: { label: string; active: boolean; choose: () => void };
  busy?: boolean;
  disabled?: boolean;
  description?: string;
  choose: (value: string) => void;
  children?: ReactNode;
}) {
  const apply = useWhenReady(choose, { busy, disabled });
  return <BarPanel id={id} label={label} icon={<ColorIcon kind={kind} value={value}/>} disabled={disabled} description={description ?? describe(value)}>
    {close => <>
      <ColorPanel value={value === '' && transparent ? transparentColor : value} transparent={transparent} automatic={automatic && { ...automatic, choose: () => { close(true); automatic.choose(); } }}
        choose={next => {
          close(true);
          if (next !== value) apply(next);
        }}/>
      {children}
    </>}
  </BarPanel>;
}
