import { Link2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { boardRichTextLinks } from './board-rich-text-links';

export default function BoardRichTextLinks({ links }: { links: ReturnType<typeof boardRichTextLinks> }) {
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  return <div className="monapp-text-links" onBlur={event => {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return;
    event.preventDefault();
    event.stopPropagation();
    trigger.current?.focus();
    setOpen(false);
  }}>
    <button ref={trigger} className="button button-secondary monapp-text-links__trigger" type="button"
      aria-controls={listId} aria-expanded={open} onClick={() => setOpen(previous => !previous)}>
      <Link2 aria-hidden="true" size={16}/> Liens du texte
    </button>
    <ul className="monapp-text-links__list" id={listId} aria-label="Destinations du texte" hidden={!open}>
      {open && links.map(({ start, end, href, label }) => <li key={`${start}:${end}`}>
        <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{label.trim() || 'Passage lié'}</a>
        <span className="monapp-text-links__destination">{href}</span>
      </li>)}
    </ul>
  </div>;
}
