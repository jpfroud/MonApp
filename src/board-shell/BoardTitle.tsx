import { useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n/text.ts';

/** Nom du tableau, modifiable sur place : Entrée ou un clic ailleurs enregistre, Échap annule. */
export default function BoardTitle({ name, rename }: { name: string; rename?: (name: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const cancelled = useRef(false);
  const editing = draft !== undefined && Boolean(rename);

  useLayoutEffect(() => {
    if (editing) input.current?.select();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [editing]);

  async function save(keepFocus: boolean) {
    if (!rename || draft === undefined || busy || cancelled.current) return;
    const next = draft.trim();
    if (!next || next === name) {
      restoreFocus.current = keepFocus;
      setDraft(undefined);
      return;
    }
    setBusy(true);
    const saved = await rename(next);
    setBusy(false);
    if (!saved) {
      input.current?.focus({ preventScroll: true });
      return;
    }
    restoreFocus.current = keepFocus;
    setDraft(undefined);
  }

  if (!editing) return <h1 className="board-title" dir={rename ? undefined : 'auto'}>{rename
    ? <button ref={trigger} type="button" data-tooltip={t('Cliquer pour renommer')} onClick={() => {
      cancelled.current = false;
      setDraft(name);
    }}><span dir="auto">{name}</span></button>
    : name}</h1>;
  return <>
    <h1 className="sr-only">{name}</h1>
    <input ref={input} className="board-title-input" aria-label={t('Nom du tableau')} value={draft} maxLength={120} readOnly={busy} autoFocus
      style={{ width: `${Math.min(34, Math.max(10, (draft ?? '').length + 2))}ch` }}
      onChange={event => setDraft(event.target.value)} onBlur={() => void save(false)} onKeyDown={event => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          void save(true);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          // La disparition du champ peut encore émettre une perte de focus : elle ne doit rien enregistrer.
          cancelled.current = true;
          restoreFocus.current = true;
          setDraft(undefined);
        }
      }}/>
  </>;
}
