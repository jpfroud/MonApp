import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LinkedText, TextLinks } from './links/ObjectLinks';
import { errorText } from './error-text';

export type OutlineInstructionTarget = { id: string; generation: number };
export type OutlineInstructionRecord = { instruction: { text: string | null; version: string | null }; outlineVersion: string };

export type OutlineInstructionAccess = {
  refresh: number;
  read: (id: string, generation: number, signal: AbortSignal) => Promise<OutlineInstructionRecord>;
  save?: (target: OutlineInstructionTarget, current: OutlineInstructionRecord, text: string, signal: AbortSignal) => Promise<OutlineInstructionRecord>;
  /** Rend à son auteur un texte que le plan referme avant son enregistrement : droit perdu, connexion coupée, étape retirée. */
  giveBack: (text: string) => void;
};

const message = (error: unknown) => errorText(error, 'La consigne est momentanément indisponible.');

export default function OutlineInstruction({ id, generation, label, written, access, onClose }: OutlineInstructionTarget & {
  /** `written` : le plan montre déjà une consigne pour cette étape. */
  label: string; written: boolean; access: OutlineInstructionAccess; onClose: () => void;
}) {
  const [record, setRecord] = useState<OutlineInstructionRecord>();
  const [draft, setDraft] = useState('');
  const [failure, setFailure] = useState('');
  const [confirmed, setConfirmed] = useState('');
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [existing] = useState(written);
  const heading = useRef<HTMLHeadingElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const write = useRef<AbortController>(null);
  const replacing = useRef(false);
  /** Consigne dont la saisie est partie. */
  const basis = useRef<OutlineInstructionRecord['instruction']>({ text: null, version: null });
  const { read, save } = access;
  const unsaved = draft !== (basis.current.text ?? '');
  const liveRefresh = save ? 0 : access.refresh;
  const abandoned = useRef<() => void>(undefined);

  useLayoutEffect(() => { abandoned.current = unsaved && draft.trim() ? () => access.giveBack(draft) : undefined; });
  useLayoutEffect(() => {
    (editor.current ?? heading.current)?.focus();
    return () => {
      write.current?.abort();
      abandoned.current?.();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void read(id, generation, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      // Un texte commencé reste, avec la consigne dont il part. Si elle a changé ailleurs entre-temps, cela se signale, sans rien remplacer en silence.
      const typed = editor.current && editor.current.value !== (basis.current.text ?? '');
      if (typed && !replacing.current) {
        setRecord({ ...result, instruction: basis.current });
        setFailure(basis.current.version === result.instruction.version ? '' : 'Une autre personne vient d’écrire cette consigne.');
        return;
      }
      replacing.current = false;
      basis.current = result.instruction;
      setRecord(result);
      setDraft(result.instruction.text ?? '');
      setFailure('');
    }, error => {
      if (controller.signal.aborted) return;
      replacing.current = false;
      setRecord(undefined);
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
      basis.current = result.instruction;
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
    replacing.current = Boolean(record);
    setFailure('');
    setConfirmed('');
    setRecord(undefined);
    setReload(value => value + 1);
  }

  return <section className="presentation-outline-instruction" aria-labelledby="outline-instruction-title">
    <div className="presentation-outline-instruction-heading">
      <h3 id="outline-instruction-title" tabIndex={-1} ref={heading}>{`Consigne · ${label}`}</h3>
      <button type="button" className="button button-secondary" onClick={() => {
        abandoned.current = undefined;
        onClose();
      }}>Fermer la consigne</button>
    </div>
    {save && <p className="field-hint">Les membres qui peuvent lire le Plan voient cette consigne.</p>}
    {(!save || existing) && !record && !failure && <p className="field-hint" role="status">Chargement de la consigne…</p>}
    {!save && unsaved && <p className="field-hint" role="status">Vous ne pouvez plus modifier le plan pour le moment. Votre texte reste ici : copiez-le si besoin.</p>}
    {save || unsaved ? <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <label>Texte de la consigne<textarea ref={editor} rows={5} maxLength={2000} value={draft} disabled={saving}
        readOnly={!save || !record && existing} aria-describedby="outline-instruction-title"
        onChange={event => setDraft(event.currentTarget.value)}/></label>
      <TextLinks text={draft}/>
      {save && <button type="submit" className="button button-primary" disabled={saving || !record || draft.trim() === (record.instruction.text ?? '')}>
        {saving ? 'Enregistrement…' : 'Enregistrer la consigne'}
      </button>}
    </form> : record && <p className="presentation-outline-instruction-text">{record.instruction.text ? <LinkedText text={record.instruction.text}/> : 'Aucune consigne.'}</p>}
    {failure && <>
      <p className="form-error" role="alert">{failure}</p>
      <div><button type="button" className="button button-secondary" onClick={reloadRecord}>
        {record ? 'Remplacer la saisie par la consigne actuelle' : 'Relire la consigne'}
      </button></div>
    </>}
    {confirmed && <p className="field-hint" role="status">{confirmed}</p>}
  </section>;
}
