import { LocateFixed } from 'lucide-react';

/** Un objet cité : un clic le montre sur le tableau. */
export function Source({ id, text, show }: { id: string; text: string; show: (id: string) => void }) {
  return <button type="button" className="ai-panel__source" onClick={() => show(id)} aria-label={`Montrer « ${text} » sur le tableau`}>
    <span>{text}</span><LocateFixed size={14} aria-hidden="true"/></button>;
}
