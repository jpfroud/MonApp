import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import BoardContextMenu, { type BoardContextAction } from '../BoardContextMenu';
import { t } from '../i18n/text.ts';

export interface BarCommand {
  label: string;
  icon: ReactNode;
  /** Reçoit le bouton auquel accrocher la fenêtre qui s’ouvre. */
  run: (origin: HTMLButtonElement) => void;
  /** Commande qui s’allume et s’éteint. */
  on?: boolean;
  disabled?: boolean;
}

/** Commandes occasionnelles de la barre. Seule, une commande garde son bouton : un menu d’une ligne ne ferait qu’ajouter un clic. */
export default function BarMenu({ button, commands, host, onOpen }: {
  button: RefObject<HTMLButtonElement | null>;
  commands: readonly BarCommand[];
  host?: string;
  onOpen: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const listed = commands.length > 1;
  const shown = open && listed;
  useEffect(() => { onOpen(shown); }, [onOpen, shown]);
  useEffect(() => { if (!listed) setOpen(false); }, [listed]);
  const only = commands.length === 1 ? commands[0] : undefined;
  if (!commands.length) return null;
  if (only) return <button ref={button} className="presentation__button" type="button" title={only.label} aria-label={only.label}
    aria-pressed={only.on} disabled={only.disabled} onClick={event => only.run(event.currentTarget)}>{only.icon}</button>;
  const actions: BoardContextAction[] = commands.map(({ label, icon, run, on, disabled }) => ({
    label, icon, disabled, ...(on !== undefined && { checked: on, checkType: 'checkbox' as const }),
    run: () => { if (button.current) run(button.current); },
  }));
  return <>
    <button ref={button} className="presentation__button" type="button" title={t('Autres commandes')} aria-label={t('Autres commandes de présentation')}
      aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>
    </button>
    {open && button.current && <BoardContextMenu anchor={button.current} label={t('Autres commandes de présentation')} actions={actions}
      header={host && <p className="presentation__menu-host">{t('Présenté par {host}', { host })}</p>} close={restoreFocus => {
        setOpen(false);
        if (restoreFocus) button.current?.focus({ preventScroll: true });
      }}/>}
  </>;
}
