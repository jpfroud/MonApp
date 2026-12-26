import { useId, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n/text.ts';

/**
 * Droit appliqué dès son choix, à la souris ou dans la liste ouverte. Sur une liste fermée, chaque flèche change déjà la valeur :
 * ce choix-là attend Entrée, sinon la parcourir au clavier ouvrirait le tableau au public ou changerait plusieurs fois un droit.
 */
export function AccessSelect<Value extends string>({ value, busy, onChoose, children, 'aria-describedby': description, ...naming }: {
  value: Value; busy: boolean; onChoose: (value: Value) => void; children: ReactNode;
  'aria-label'?: string; 'aria-labelledby'?: string; 'aria-describedby'?: string;
}) {
  const hint = useId();
  const [draft, setDraft] = useState<Value | null>(null);
  const typing = useRef(false);
  return <span className="share-access">
    {/* `disabled` ferait perdre sa place à qui navigue au clavier, le temps de chaque enregistrement. */}
    <select {...naming} value={draft ?? value} aria-disabled={busy || undefined}
      aria-describedby={[description, draft !== null && hint].filter(Boolean).join(' ') || undefined}
      onMouseDown={event => { if (busy) event.preventDefault(); }}
      onKeyDown={event => {
        if (busy) { if (event.key !== 'Tab' && event.key !== 'Escape') event.preventDefault(); return; }
        if (draft !== null && (event.key === 'Enter' || event.key === 'Escape')) {
          event.preventDefault();
          event.stopPropagation();
          setDraft(null);
          if (event.key === 'Enter') onChoose(draft);
          return;
        }
        // Une liste fermée change de valeur pendant la frappe elle-même ; une liste ouverte, une fois le choix fait.
        typing.current = true;
        window.setTimeout(() => { typing.current = false; });
      }}
      onChange={event => {
        const next = event.currentTarget.value as Value;
        if (busy) return;
        if (typing.current) setDraft(next === value ? null : next);
        else {
          setDraft(null);
          if (next !== value) onChoose(next);
        }
      }}
      onBlur={() => setDraft(null)}>{children}</select>
    {draft !== null && <small id={hint} role="status">{t('Entrée pour appliquer')}</small>}
  </span>;
}
