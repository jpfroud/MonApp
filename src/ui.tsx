import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { t } from './i18n/text.ts';
import { WindowWriting, WritingWindow } from './unsaved-writing';
import { personInitials } from './person-initials';

export type IconName = 'boards' | 'chevron' | 'chevrons' | 'plus' | 'minus' | 'close' | 'undo' | 'redo' | 'share' | 'more' | 'select' | 'hand' | 'note' | 'text' | 'alignText' | 'rectangle' | 'ellipse' | 'connector' | 'pen' | 'comment' | 'discussion' | 'frame' | 'layers' | 'settings' | 'history' | 'search' | 'expand' | 'keyboard' | 'arrow' | 'link' | 'logout' | 'check' | 'trash' | 'download' | 'upload' | 'copy' | 'edit' | 'people' | 'spark' | 'panel' | 'play' | 'star' | 'map' | 'bell' | 'marker' | 'eraser' | 'laser' | 'code' | 'document' | 'chart' | 'video' | 'ruler' | 'move' | 'shield' | 'lock' | 'unlock' | 'tag' | 'duplicate' | 'paste' | 'image' | 'archive';

const iconPaths: Record<IconName, ReactNode> = {
  archive: <><rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9m-9 4h4"/></>,
  duplicate: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M14 11v6m-3-3h6M16 4.5A2 2 0 0 0 14 3H5a2 2 0 0 0-2 2v9a2 2 0 0 0 1.5 1.9"/></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.75"/><path d="m21 16-4.5-4.5L7 20"/></>,
  paste: <><path d="M16 5h1a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1"/><rect x="8" y="3" width="8" height="4" rx="1"/><path d="M12 11v6m-2.5-2.5L12 17l2.5-2.5"/></>,
  tag: <><path d="M4 4h7l9 9-7 7-9-9V4Z"/><circle cx="7.5" cy="7.5" r="1"/></>,
  move: <path d="M12 3v18M3 12h18M9 6l3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"/>,
  alignText: <path d="M4 5h16M4 10h10M4 15h16M4 20h10"/>,
  shield: <><path d="M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5Z"/><path d="m8.5 11 2.5 2.5 5-5"/></>,
  lock: <><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v2"/></>,
  unlock: <><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2m-3.5 9v2"/></>,
  code: <path d="m7 7-5 5 5 5m10-10 5 5-5 5m-3-13-4 16"/>,
  document: <path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h4"/>,
  chart: <path d="M4 4v16h16M8 16v-4m5 4V8m5 8V5"/>,
  video: <><rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 5-3v10l-5-3"/></>,
  boards: <><rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/></>,
  chevron: <path d="m9 18 6-6-6-6"/>, chevrons: <path d="m8 9 4-4 4 4m-8 6 4 4 4-4"/>,
  plus: <path d="M12 5v14M5 12h14"/>, minus: <path d="M5 12h14"/>, close: <path d="m6 6 12 12M18 6 6 18"/>,
  ruler: <><rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 7v4m4-4v3m4-3v4m3-4v3"/></>,
  undo: <path d="m9 15-5-5 5-5M4 10h9a6 6 0 0 1 6 6v2"/>, redo: <path d="m15 15 5-5-5-5m5 5h-9a6 6 0 0 0-6 6v2"/>,
  share: <><path d="M12 15V3m-4 4 4-4 4 4M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"/></>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  select: <path d="m5 4 15 8-7 2-3 7-5-17Z"/>, hand: <path d="M8 13V6a1.5 1.5 0 0 1 3 0v5-6a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v4a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-2.7l-3-4.1a1.5 1.5 0 0 1 2.5-1.7l1.5 1.5"/>,
  note: <path d="M19 13V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h7l6-6Zm-6 6v-5a1 1 0 0 1 1-1h5M8 9h7m-7 4h2"/>,
  text: <path d="M5 7V4h14v3M12 4v16m-4 0h8"/>, rectangle: <rect x="4" y="5" width="16" height="14" rx="2"/>, ellipse: <ellipse cx="12" cy="12" rx="8" ry="7"/>, connector: <path d="M4 19h6a3 3 0 0 0 3-3v-6a3 3 0 0 1 3-3h4m-4-4 4 4-4 4"/>,
  pen: <path d="m4 20 4.5-1L20 7.5 16.5 4 5 15.5 4 20ZM14.5 6l3.5 3.5M5 15.5 8.5 19"/>,
  marker: <path d="m15.4 3.8 4.8 4.8-8.1 8.1-4.8-4.8 8.1-8.1ZM7.3 11.9l-1.4 4.3 2 2 4.2-1.5M5.9 16.2l-2 2v1.9h4.1M13.1 6.1l4.8 4.8"/>,
  eraser: <path d="M11 19H7.5a2 2 0 0 1-1.4-.6L3.6 16a2 2 0 0 1 0-2.8l9-9a2 2 0 0 1 2.8 0L20 8.8a2 2 0 0 1 0 2.8L12.6 19M7.5 9.3l8 8M11 19h10"/>,
  laser: <><path d="m4 20 3.4-3.4m1.8-1.8L12 12m3-3 1.1-1.1"/><circle cx="18.5" cy="5.5" r="2.5"/></>,
  comment: <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.6-3A7.5 7.5 0 1 1 20 11.5ZM9 10h7m-7 4h5"/>,
  discussion: <path d="M15 4H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h1v3l4-3h5a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm5 5h1v9a1 1 0 0 1-1 1h-1v2l-3-2h-5M7 9h6"/>,
  frame: <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 13h8m-8-3h8"/>, layers: <><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5"/></>,
  settings: <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5" fill="currentColor" stroke="none"/><circle cx="15" cy="17" r="2.5" fill="currentColor" stroke="none"/></>,
  history: <><path d="M4 12a8 8 0 1 0 2.4-5.7L3 10m0-5v5h5m4-2v5l3 2"/></>, search: <><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/></>,
  expand: <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>,
  keyboard: <><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h1m3 0h1m3 0h1M7 14h10"/></>, arrow: <path d="M3 12h17m-6-6 6 6-6 6"/>,
  link: <path d="m10 14 4-4m-6 6-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2 6a3 3 0 0 0 4 0l4-4a3 3 0 0 0-4-4l-1 1"/>,
  logout: <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4m4-3 5-5-5-5m5 5H9"/>,
  check: <path d="m5 12 4 4L19 6"/>, trash: <path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13m-8 4v5m4-5v5"/>,
  download: <path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>, copy: <><rect x="8" y="8" width="11" height="12" rx="2"/><path d="M15 7V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1"/></>,
  edit: <path d="m5 19 4-1L20 7l-3-3L6 15l-1 4Zm10-13 3 3"/>, people: <><circle cx="9" cy="8" r="3"/><path d="M3 19v-2a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v2m1-14a3 3 0 0 1 0 6m2 3a3 3 0 0 1 3 3v2"/></>,
  spark: <path d="M12 2c0 5.5 4.5 10 10 10-5.5 0-10 4.5-10 10 0-5.5-4.5-10-10-10 5.5 0 10-4.5 10-10Z"/>,
  panel: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M15 5v14"/></>,
  star: <path d="m12 3 2.8 5.7 6.3.9-4.5 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3L2.9 9.6l6.3-.9L12 3Z"/>,
  map: <><rect x="3" y="5" width="18" height="14" rx="2"/><rect x="7" y="8.5" width="8" height="6" rx=".8"/><path d="M17.5 15.5h.5"/></>,
  bell: <path d="M9 19a3 3 0 0 0 6 0M5 16h14l-1.4-2.4v-3.4a5.6 5.6 0 0 0-11.2 0v3.4L5 16Z"/>,
  upload: <path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4"/>, play: <path d="m8 5 11 7-11 7V5Z"/>,
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name]}</svg>;
}

export function Mark({ large = false }: { large?: boolean }) {
  return <span className={`brand-mark${large ? ' brand-mark-large' : ''}`} aria-hidden="true">
    <svg viewBox="0 0 36 36" fill="none"><path d="M8 13.5 17.8 8 28 13.5 17.8 19 8 13.5Z" fill="currentColor"/><path d="m8 18 9.8 5.5L28 18m-20 4.5 9.8 5.5L28 22.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"/></svg>
  </span>;
}

export function IconButton({ icon, label, onClick, active, disabled, ref, className = '' }: { icon: IconName; label: string; onClick?: (event: MouseEvent<HTMLButtonElement>) => void; active?: boolean; disabled?: boolean; ref?: RefObject<HTMLButtonElement | null>; className?: string }) {
  return <button ref={ref} type="button" className={`icon-button ${active ? 'is-active' : ''} ${className}`} title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick}><Icon name={icon}/></button>;
}

/** `decorative` : le nom est annoncé à côté ; les initiales sont alors peintes, pas ajoutées au texte. */
export function Avatar({ name, color, small = false, decorative = false }: { name: string; color?: string; small?: boolean; decorative?: boolean }) {
  const initials = personInitials(name);
  return <span className={`avatar${small ? ' avatar-small' : ''}`} style={color ? { '--avatar-color': color } as CSSProperties : undefined}
    title={decorative ? undefined : name} aria-label={decorative ? undefined : name} aria-hidden={decorative || undefined}
    data-initials={decorative ? initials : undefined}>{!decorative && initials}</span>;
}

/** Premier enfant de la fenêtre : il l’ouvre avant que les suivants ne prennent le focus. Un `autoFocus` reste sans effet dans une fenêtre fermée. */
function OpenFirst() {
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const dialog = mark.current?.closest('dialog');
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return <span ref={mark} hidden/>;
}

/** Un champ rempli : un clic à côté de la fenêtre ne le jette pas. Une recherche ne compte pas. */
const typedField = 'input:not([type=search], [type=radio], [type=checkbox], [readonly]), textarea:not([readonly])';

/** L’enregistrement a changé pendant la saisie : la personne choisit, rien ne s’écrase tout seul. */
export function ChangedElsewhere({ reload, keep }: { reload: () => void; keep: () => void }) {
  return <div className="stack-form">
    <p className="form-error" role="alert">{t('Ce texte a changé pendant votre saisie. Rien n’est encore enregistré.')}</p>
    <button type="button" className="button button-secondary" onClick={reload}>{t('Reprendre le texte enregistré')}</button>
    <button type="button" className="button button-secondary" onClick={keep}>{t('Garder ma saisie')}</button>
  </div>;
}

/** Fermer jetterait une saisie : la personne choisit. Échap revient à la saisie. */
export function DiscardQuestion({ keep, discard }: { keep: () => void; discard: () => void }) {
  const stay = useRef<HTMLButtonElement>(null);
  return <Dialog title={t('Fermer sans enregistrer ?')} icon="edit" initialFocus={stay} onClose={keep}>
    <p className="dialog-subtitle">{t('Ce que vous avez saisi n’est pas enregistré et sera perdu.')}</p>
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" onClick={discard}>{t('Fermer sans enregistrer')}</button>
      <button type="button" ref={stay} className="button button-primary" onClick={keep}>{t('Continuer la saisie')}</button>
    </div>
  </Dialog>;
}

/**
 * `guarded` : un clic à côté ne ferme pas la fenêtre ; Échap et « Fermer » le font toujours. `byButton` : seul un bouton la ferme, car son contenu serait perdu.
 * `writing` : la saisie du composant qui rend cette fenêtre.
 * Une saisie déclarée par `useUnsavedWriting`, ou `unsaved`, fait poser la question avant toute fermeture.
 */
export function Dialog({ title, icon, onClose, dismissible = true, guarded = false, byButton = false, unsaved = false, writing: outer, restoreFocus, initialFocus, wide = false, side = false, children }: { side?: boolean; title: string; icon?: IconName; onClose: () => void; dismissible?: boolean; guarded?: boolean; byButton?: boolean; unsaved?: boolean; writing?: { join: (own: WindowWriting) => () => void }; restoreFocus?: HTMLElement | null; initialFocus?: RefObject<HTMLElement | null>; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [writing] = useState(() => new WindowWriting());
  useLayoutEffect(() => outer?.join(writing), [outer, writing]);
  const [asking, setAsking] = useState(false);
  /** Rouverte, la fenêtre passerait devant sa question : la question se rouvre après elle. */
  const [raised, setRaised] = useState(0);
  /** Un glisser commencé dans un champ et lâché dehors finit aussi par un clic sur le fond. */
  const pressedBeside = useRef(false);
  /** Champs touchés, avec leur valeur d’avant. */
  const touched = useRef(new Map<HTMLInputElement | HTMLTextAreaElement, string>());
  // Une fenêtre peut s’ouvrir au-dessus d’une autre : chacune garde son titre.
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    initialFocus?.current?.focus({ preventScroll: true });
    return () => {
      if (dialog?.open) dialog.close();
      if (!restoreFocus?.isConnected) return;
      restoreFocus.focus({ preventScroll: true });
      // Safari ignore parfois ce retour quand la fenêtre se ferme à peine ouverte : il croit encore la page inerte.
      if (document.activeElement === restoreFocus) return;
      const again = () => { if (document.activeElement === document.body && restoreFocus.isConnected) restoreFocus.focus({ preventScroll: true }); };
      // Dès que possible : sur une machine lente, `keep-focus` choisirait sinon un bouton voisin avant l’image suivante.
      window.setTimeout(again);
      requestAnimationFrame(again);
    };
  }, [initialFocus, restoreFocus]);
  const held = () => unsaved || writing.holds();
  const leave = () => { if (held()) setAsking(true); else onClose(); };
  const typed = () => [...touched.current].some(([field, before]) => field.isConnected && field.value !== before && field.value.trim());
  function beside() {
    if (!dismissible || guarded || byButton) return;
    if (held()) setAsking(true);
    else if (!typed()) onClose();
  }
  return <dialog className={`dialog${wide ? ' dialog-wide' : ''}${side ? ' dialog-side' : ''}`} ref={ref} aria-labelledby={titleId} onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); if (dismissible && !byButton) leave(); }}
    onKeyDown={byButton ? event => { if (event.key === 'Escape') event.preventDefault(); } : undefined}
    onClose={event => {
      // Un second Échap ferme parfois la fenêtre sans rien demander à la page.
      if (event.target !== event.currentTarget || !event.currentTarget.isConnected || event.currentTarget.open) return;
      if (dismissible && !byButton && !held()) { onClose(); return; }
      event.currentTarget.showModal();
      setRaised(count => count + 1);
      if (dismissible && !byButton) setAsking(true);
    }}
    onFocusCapture={({ target }) => { if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && target.matches(typedField) && !touched.current.has(target)) touched.current.set(target, target.value); }}
    onPointerDownCapture={event => { pressedBeside.current = event.target === event.currentTarget; }}
    onClick={event => { if (event.target === event.currentTarget && pressedBeside.current) beside(); }}>
    <OpenFirst/>
    <WritingWindow value={writing}>
      <div className="dialog-content">
        <div className="dialog-heading"><div>{icon && <span className="dialog-icon"><Icon name={icon}/></span>}<h2 id={titleId}>{title}</h2></div><IconButton icon="close" label={t('Fermer')} disabled={!dismissible} onClick={leave}/></div>
        {children}
      </div>
    </WritingWindow>
    {asking && <DiscardQuestion key={raised} keep={() => setAsking(false)} discard={() => { writing.drop(); setAsking(false); onClose(); }}/>}
  </dialog>;
}
