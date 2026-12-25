import { Link2 } from 'lucide-react';
import { useContext, useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import type { boardRichTextLinks } from './board-rich-text-links';
import { secretLink } from './links/link-card.ts';
import { OpenLinkContext } from './links/open-link';
import { siteOf } from './links/web-address.ts';
import { t } from './i18n/text.ts';

type TextLink = ReturnType<typeof boardRichTextLinks>[number] & { key?: string; navigationHref?: string; context?: string };

export default function BoardRichTextLinks({ links, label = t('Liens du texte'), preview, onClosePreview, authorize, authorizePreview,
  guardedActivation = false }: {
  links: TextLink[];
  label?: string;
  preview?: TextLink;
  onClosePreview?: () => void;
  authorize?: (range?: TextLink) => boolean;
  authorizePreview?: () => boolean;
  guardedActivation?: boolean;
}) {
  const listId = useId();
  const warnThenOpen = useContext(OpenLinkContext);
  const list = useRef<HTMLUListElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const keyboardOpening = useRef(false);
  const [open, setOpen] = useState(false);
  const expanded = open || Boolean(preview);
  const previewKey = preview ? `${preview.key ?? ''}:${preview.start}:${preview.end}:${preview.navigationHref ?? preview.href}` : null;

  useLayoutEffect(() => {
    if (previewKey) trigger.current?.focus({ preventScroll: true });
    else if (open && keyboardOpening.current) list.current?.querySelector<HTMLElement>('a, [role="link"]')?.focus();
    keyboardOpening.current = false;
  }, [open, previewKey]);

  function close() {
    setOpen(false);
    onClosePreview?.();
  }

  function canFollowLink(range: TextLink) {
    if (authorize?.(range) === false || (preview && authorizePreview?.() === false)) {
      close();
      return false;
    }
    return true;
  }

  function followLink(event: MouseEvent<HTMLAnchorElement>, range: TextLink) {
    if (!canFollowLink(range)) event.preventDefault();
    else if (secretLink(range.href) && event.button < 2) warnThenOpen?.(range.href, event);
  }

  return <div className="canevif-text-links" onBlur={event => {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) close();
  }} onKeyDown={event => {
    if (event.key !== 'Escape' || !expanded) return;
    event.preventDefault();
    event.stopPropagation();
    trigger.current?.focus();
    close();
  }}>
    <button ref={trigger} className="button button-secondary canevif-text-links__trigger" type="button"
      aria-controls={listId} aria-expanded={expanded} onClick={event => {
        if (authorize?.() === false) { close(); return; }
        keyboardOpening.current = !open && event.detail === 0;
        onClosePreview?.();
        setOpen(!open);
      }}>
      <Link2 aria-hidden="true" size={16}/> {label}
    </button>
    <ul ref={list} className="canevif-text-links__list" id={listId} aria-label={t('Destinations du texte')} hidden={!expanded} onKeyDown={event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const anchors = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a, [role="link"]'));
      const index = anchors.findIndex(anchor => anchor === event.target);
      if (index < 0) return;
      event.preventDefault();
      event.stopPropagation();
      anchors[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
    }}>
      {expanded && (preview ? [preview] : links).map(link => <li key={link.key ?? `${link.start}:${link.end}`}>
        {guardedActivation ? <button className="canevif-text-links__open" type="button" role="link" onClick={event => {
          if (!canFollowLink(link)) return;
          // Une invitation s’utilise en s’ouvrant : l’avertissement vient d’abord, comme depuis une carte.
          if (secretLink(link.href) && warnThenOpen) warnThenOpen(link.href, event);
          else window.open(link.navigationHref ?? link.href, '_blank', 'noopener,noreferrer');
        }}>{link.label.trim() || t('Passage lié')}</button> :
          <a href={link.navigationHref ?? link.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={event => followLink(event, link)}
            onAuxClick={event => followLink(event, link)} onPointerDown={event => {
              if (event.button === 0) event.preventDefault();
            }}>{link.label.trim() || t('Passage lié')}</a>}
        <span className="canevif-text-links__destination">{secretLink(link.href) ? siteOf(link.href) : link.href}</span>
        {link.context && <span className="canevif-text-links__destination">{link.context}</span>}
      </li>)}
    </ul>
  </div>;
}
