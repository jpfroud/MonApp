import { useLayoutEffect, useRef, useState } from 'react';
import type { OutlineInstructionTarget } from './OutlineInstruction';

export type OutlineTitleProof = { title: string | null; titleVersion: string | null; outlineVersion: string };
export type OutlineTitleAccess = {
  outlineVersion: string;
  read: (target: OutlineInstructionTarget, signal: AbortSignal) => Promise<OutlineTitleProof>;
  save: (target: OutlineInstructionTarget, proof: OutlineTitleProof, text: string | null, signal: AbortSignal) => Promise<void>;
};

export default function OutlineTitleEditor({ target, sourceLabel, initial, access, onClose, onSaved }: {
  target: OutlineInstructionTarget; sourceLabel: string; initial: OutlineTitleProof; access: OutlineTitleAccess;
  onClose: () => void; onSaved: (text: string | null) => void;
}) {
  const [proof, setProof] = useState(initial);
  const [seed, setSeed] = useState(initial.title ?? sourceLabel);
  const [draft, setDraft] = useState(seed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editor = useRef<HTMLInputElement>(null);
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
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Le titre est momentanément indisponible.');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function save(text: string | null) {
    void act(async signal => {
      await access.save(target, proof, text, signal);
      if (!signal.aborted) onSaved(text);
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
  return <form className="presentation-outline-instruction presentation-outline-title-editor" onSubmit={event => {
    event.preventDefault();
    if (changed) save(value);
  }} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
  }}>
    <label>Titre du repère<input ref={editor} value={draft} placeholder={sourceLabel} maxLength={160} readOnly={busy}
      onChange={event => setDraft(event.currentTarget.value)}/></label>
    <div className="presentation-sequence-controls">
      <button type="submit" className="button button-primary" disabled={busy || !changed}>Enregistrer le titre</button>
      {proof.title !== null && <button type="button" className="button button-secondary" disabled={busy} onClick={() => save(null)}>
        Revenir au texte de l’objet
      </button>}
      <button type="button" className="button button-secondary" onClick={onClose}>Fermer l’édition du titre</button>
    </div>
    {error && <>
      <p className="form-error" role="alert">{error}</p>
      <button type="button" className="button button-secondary" disabled={busy} onClick={reload}>Remplacer la saisie par le titre actuel</button>
    </>}
  </form>;
}
