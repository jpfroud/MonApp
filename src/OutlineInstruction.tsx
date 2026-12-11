import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type OutlineInstructionTarget = { id: string; generation: number };
export type OutlineInstructionRecord = { instruction: { text: string | null; version: string | null }; outlineVersion: string };

export type OutlineInstructionAccess = {
  refresh: number;
  read: (id: string, generation: number, signal: AbortSignal) => Promise<OutlineInstructionRecord>;
  save?: (target: OutlineInstructionTarget, current: OutlineInstructionRecord, text: string, signal: AbortSignal) => Promise<OutlineInstructionRecord>;
};

function message(error: unknown) {
  return error instanceof Error ? error.message : 'La consigne est momentanément indisponible.';
}

export default function OutlineInstruction({ id, generation, label, access, onClose }: OutlineInstructionTarget & {
  label: string; access: OutlineInstructionAccess; onClose: () => void;
}) {
  const [record, setRecord] = useState<OutlineInstructionRecord>();
  const [draft, setDraft] = useState('');
  const [failure, setFailure] = useState('');
  const [confirmed, setConfirmed] = useState('');
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const write = useRef<AbortController>(null);
  const { read, save } = access;
  const liveRefresh = save ? 0 : access.refresh;

  useLayoutEffect(() => {
    heading.current?.focus();
    return () => write.current?.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void read(id, generation, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setRecord(result);
      setDraft(result.instruction.text ?? '');
      setFailure('');
    }, error => {
      if (controller.signal.aborted) return;
      setRecord(undefined);
      setDraft('');
      setFailure(message(error));
    });
    return () => controller.abort();
  }, [read, id, generation, reload, liveRefresh]);

  async function submit() {
    if (!save || !record || write.current || draft.trim() === (record.instruction.text ?? '')) return;
    const controller = new AbortController();
    write.current = controller;
    setSaving(true);
    setFailure('');
    setConfirmed('');
    try {
      const result = await save({ id, generation }, record, draft, controller.signal);
      if (controller.signal.aborted) return;
      setRecord(result);
      setDraft(result.instruction.text ?? '');
      setConfirmed(result.instruction.text === null ? 'Consigne effacée.' : 'Consigne enregistrée.');
    } catch (error) {
      if (!controller.signal.aborted) setFailure(message(error));
    } finally {
      write.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  function reloadRecord() {
    setFailure('');
    setConfirmed('');
    setRecord(undefined);
    setReload(value => value + 1);
  }

  return <section className="presentation-outline-instruction" aria-labelledby="outline-instruction-title">
    <div className="presentation-outline-instruction-heading">
      <h3 id="outline-instruction-title" tabIndex={-1} ref={heading}>{`Consigne · ${label}`}</h3>
      <button type="button" className="button button-secondary" onClick={onClose}>Fermer la consigne</button>
    </div>
    {save && <p className="field-hint">Les membres qui peuvent lire le Plan voient cette consigne.</p>}
    {!record && !failure && <p className="field-hint" role="status">Chargement de la consigne…</p>}
    {record && (save ? <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <label>Texte de la consigne<textarea rows={5} maxLength={2000} value={draft} disabled={saving}
        onChange={event => setDraft(event.currentTarget.value)}/></label>
      <button type="submit" className="button button-primary" disabled={saving || draft.trim() === (record.instruction.text ?? '')}>
        {saving ? 'Enregistrement…' : 'Enregistrer la consigne'}
      </button>
    </form> : <p className="presentation-outline-instruction-text">{record.instruction.text ?? 'Aucune consigne.'}</p>)}
    {failure && <>
      <p className="form-error" role="alert">{failure}</p>
      <div><button type="button" className="button button-secondary" onClick={reloadRecord}>
        {record && save ? 'Remplacer la saisie par la consigne actuelle' : 'Relire la consigne'}
      </button></div>
    </>}
    {confirmed && <p className="field-hint" role="status">{confirmed}</p>}
  </section>;
}
