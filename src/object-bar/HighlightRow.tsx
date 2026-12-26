import { useContext, type CSSProperties } from 'react';
import { Check, Highlighter } from 'lucide-react';
import { highlightColors, highlightShortcut, rememberHighlight } from '../text-highlight';
import { usePressAction } from '../use-press-action';
import { TextEditingContext } from './text-target';
import './highlight-row.css';
import { t } from '../i18n/text.ts';

/** Surligneur du passage choisi, ou du texte entier. */
export default function HighlightRow({ value, disabled, choose }: { value: string | boolean; disabled: boolean; choose: (color: string | null) => void }) {
  const press = usePressAction();
  // Le raccourci agit sur le passage en cours de saisie, pas sur un objet seulement choisi.
  const typing = Boolean(useContext(TextEditingContext)?.target);
  return <div className="text-highlight" role="group" aria-label={t('Surligner')}>
    <Highlighter size={17} aria-hidden="true"/>
    {highlightColors.map(({ label, value: color }) => <button key={color} type="button" className="color-swatch" style={{ '--swatch': color } as CSSProperties}
      aria-label={t('Surligner en {color}', { color: label.toLowerCase() })} title={typing ? t('{color} ({shortcut} reprend la dernière couleur)', { color: label, shortcut: highlightShortcut.label }) : label} aria-keyshortcuts={typing ? highlightShortcut.keys : undefined}
      aria-pressed={value === color} aria-disabled={disabled || undefined}
      {...press(() => { rememberHighlight(color); choose(color); }, disabled)}>{value === color && <Check size={14} strokeWidth={3} aria-hidden="true"/>}</button>)}
    <button type="button" className="color-swatch color-swatch--clear" aria-label={t('Sans surlignage')} title={t('Sans surlignage')}
      aria-pressed={value === ''} aria-disabled={disabled || undefined} {...press(() => choose(null), disabled)}/>
  </div>;
}
