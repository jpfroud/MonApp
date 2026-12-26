import type { MouseEvent, ReactNode, Ref } from 'react';

/**
 * Bouton commun aux barres flottantes du tableau. Le nom annoncé reste complet ;
 * l’infobulle visible peut être plus courte.
 */
export default function BarButton({ label, hint, icon, text, active, expanded, popup, controls, badge, disabled, awaited, className, id, describedBy, onClick, ref }: {
  label: string;
  hint?: string;
  icon: ReactNode;
  text?: string;
  active?: boolean;
  expanded?: boolean;
  popup?: 'menu' | 'dialog';
  controls?: string;
  badge?: ReactNode;
  disabled?: boolean;
  /** Un enregistrement est en cours : le bouton garde son aspect et prend l’appui, qui partira ensuite. */
  awaited?: boolean;
  className?: string;
  id?: string;
  describedBy?: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  return <button ref={ref} type="button" id={id} className={`bar-button${text ? ' bar-button--text' : ''}${className ? ` ${className}` : ''}`}
    aria-label={label} aria-pressed={active} aria-expanded={expanded} aria-haspopup={popup} aria-controls={controls} aria-describedby={describedBy}
    aria-disabled={awaited && !disabled || undefined}
    data-tooltip={hint ?? label} disabled={disabled} onClick={onClick}>
    {icon}{text && <span className="bar-button__text">{text}</span>}{badge}
  </button>;
}
