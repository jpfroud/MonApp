import { X } from 'lucide-react';
import { useId, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import './tool-panel.css';
import { t } from '../i18n/text.ts';

/** Panneau blanc ouvert à côté de la barre d’outils : titre, phrase d’usage, fermeture et contenu. */
export default function ToolPanel({ id, label, title, hint, closeLabel, close, onKeyDown, onMouseDown, className, children, ref }: {
  id?: string;
  /** Nom annoncé lorsque le titre visible ne suffit pas. */
  label?: string;
  title: string;
  hint?: ReactNode;
  closeLabel?: string;
  close: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  onMouseDown?: (event: React.MouseEvent<HTMLDivElement>) => void;
  className?: string;
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}) {
  const titleId = useId();
  const hintId = useId();
  return <div id={id} ref={ref} className={`tool-panel${className ? ` ${className}` : ''}`} role="group" tabIndex={-1}
    aria-label={label} aria-labelledby={label ? undefined : titleId} aria-describedby={hint ? hintId : undefined}
    onMouseDown={onMouseDown} onKeyDown={event => {
      onKeyDown?.(event);
      if (event.defaultPrevented || event.key !== 'Escape' || event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}>
    <div className="tool-panel__header"><h2 id={titleId}>{title}</h2>
      <button type="button" className="icon-button" aria-label={closeLabel ?? t('Fermer le panneau {title}', { title })} title={t('Fermer (Échap)')} onClick={close}>
        <X size={18} aria-hidden="true"/>
      </button>
    </div>
    {hint && <p id={hintId} className="tool-panel__hint">{hint}</p>}
    {children}
  </div>;
}
