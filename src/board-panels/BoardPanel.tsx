import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { Icon, IconButton, type IconName } from '../ui';
import { t } from '../i18n/text.ts';

const hasTypedText = (target: EventTarget) => target instanceof HTMLTextAreaElement && target.value !== ''
  || target instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(target.type) && target.value !== '';

/** Cadre commun des volets flottants de droite : titre, fermeture, et Échap quand rien n’est en cours de frappe. */
export default function BoardPanel({ title, icon, heading, closeButton, blockShortcuts, closeOnEscape, close, children }: {
  title: string;
  icon: IconName;
  /** Reçoit le clavier quand le volet doit s’annoncer à l’ouverture. */
  heading?: RefObject<HTMLHeadingElement | null>;
  closeButton?: RefObject<HTMLButtonElement | null>;
  /** `plain` ne retient que les touches seules. */
  blockShortcuts?: boolean | 'plain';
  /** `always` ferme même depuis un champ rempli. */
  closeOnEscape?: 'always' | 'idle';
  close: () => void;
  children: ReactNode;
}) {
  function leave(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (closeOnEscape === 'idle' && hasTypedText(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }

  return <aside className="side-panel" aria-label={title} data-block-canvas-shortcuts={blockShortcuts || undefined}
    onKeyDown={closeOnEscape && leave}>
    <div className="panel-header">
      <div><Icon name={icon} size={16}/><h2 ref={heading} tabIndex={heading ? -1 : undefined}>{title}</h2></div>
      <IconButton icon="close" label={t('Fermer le volet')} ref={closeButton} onClick={close}/>
    </div>
    {children}
  </aside>;
}
