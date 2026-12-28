import { useLayoutEffect, useRef, useState } from 'react';
import type { OutlineInstructionTarget } from './OutlineInstruction';
import { t } from './i18n/text.ts';
import { useUnsavedWriting } from './unsaved-writing';

export type OutlineTitleProof = { title: string | null; titleVersion: string | null; outlineVersion: string };
export type OutlineTitleAccess = {
  outlineVersion: string;
  read: (target: OutlineInstructionTarget, signal: AbortSignal) => Promise<OutlineTitleProof>;
  save: (target: OutlineInstructionTarget, proof: OutlineTitleProof, text: string | null, signal: AbortSignal) => Promise<void>;
};

export default function OutlineTitleEditor({ target, sourceLabel, initial, access, onClose, onSaved }: {
  target: OutlineInstructionTarget; sourceLabel: string; initial: OutlineTitleProof; access: OutlineTitleAccess;
  onClose: (restoreFocus?: boolean) => void; onSaved: (text: string | null, restoreFocus: boolean) => void;
}) {
  const [proof, setProof] = useState(initial);
  const [seed, setSeed] = useState(initial.title ?? sourceLabel);
  const [draft, setDraft] = useState(seed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editor = useRef<HTMLInputElement>(null);
  // Le plan peut se fermer sans son auteur, en tournant l’appareil par exemple.
  const writing = useUnsavedWriting(draft === seed ? '' : draft);
  const pending = useRef<AbortController>(null);
  useLayoutEffect(() => {
    editor.current?.focus();
    editor.current?.select();
    return () => pending.current?.abort();
  }, []);

  async function act(work: (signal: AbortSignal) => Promise<void>) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try { await work(controller.signal); }
    catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : t('Le titre est momentanément indisponible.'));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function save(text: string | null, restoreFocus = true) {
    void act(async signal => {
      writing.done();
      try { await access.save(target, proof, text, signal); } catch (failure) { writing.again(); throw failure; }
      if (!signal.aborted) onSaved(text, restoreFocus);
    });
  }

  function reload() {
    void act(async signal => {
      const current = await access.read(target, signal);
      if (signal.aborted) return;
      setProof(current);
      const currentLabel = current.title ?? sourceLabel;
      setSeed(currentLabel);
      setDraft(currentLabel);
    });
  }

  const value = draft.trim() || null;
  const changed = value !== proof.title && value !== seed;
  // Comme un titre sur le tableau : Entrée ou un clic ailleurs enregistre, Échap abandonne.
  return <form className="presentation-outline-title-editor" onSubmit={event => {
    event.preventDefault();
    if (changed) save(value);
    else if (!busy) onClose();
  }} onBlur={event => {
    if (busy || (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) return;
    if (changed && !error) save(value, false);
    else if (!changed) onClose(false);
  }} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); writing.done(); onClose(); }
  }}>
    <input ref={editor} aria-label={t('Titre de l’étape')} value={draft} placeholder={sourceLabel} maxLength={160} readOnly={busy}
      onChange={event => setDraft(event.currentTarget.value)}/>
    {proof.title !== null && <button type="button" className="button button-secondary" disabled={busy} onClick={() => save(null)}>
      {t('Revenir au texte de l’objet')}
    </button>}
    {error && <>
      <p className="form-error" role="alert">{error}</p>
      <button type="button" className="button button-secondary" disabled={busy} onClick={reload}>{t('Remplacer la saisie par le titre actuel')}</button>
    </>}
  </form>;
}
