import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import Popover from '../board-shell/Popover';
import './facilitation.css';

/** Petite fenêtre d’un réglage d’animation, posée sous le bouton qui l’ouvre. */
export default function FacilitationWindow({ anchor, title, align, close, children }: {
  anchor: HTMLElement; title: string; align: 'start' | 'center' | 'end'; close: (restoreFocus: boolean) => void; children: ReactNode;
}) {
  return <Popover anchor={anchor} label={title} align={align} className="facilitation-window" close={close}>
    <header><h2>{title}</h2><button type="button" className="facilitation-icon" aria-label="Fermer" onClick={() => close(true)}><X size={18} aria-hidden="true"/></button></header>
    {children}
  </Popover>;
}
