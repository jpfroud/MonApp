import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TextLinks } from './links/ObjectLinks';
import InstructionEditor from './presentation/InstructionEditor';
import InstructionText from './presentation/InstructionText';
import { instructionLimit, sameInstruction, type InstructionContent, type InstructionMark } from './presentation/instruction-text';
import { errorText } from './error-text';
import { locale, t } from './i18n/text.ts';

export type OutlineInstructionTarget = { id: string; generation: number };
export type OutlineInstructionRecord = { instruction: {
  text: string | null; version: string | null;
  /** Absente quand le serveur ne garde pas la mise en forme. */
  marks?: readonly InstructionMark[];
}; outlineVersion: string };

export type OutlineInstructionAccess = {
  refresh: number;
  read: (id: string, generation: number, signal: AbortSignal) => Promise<OutlineInstructionRecord>;
  save?: (target: OutlineInstructionTarget, current: OutlineInstructionRecord, content: InstructionContent, signal: AbortSignal) => Promise<OutlineInstructionRecord>;
  /** Rend à son auteur un texte que le plan referme avant son enregistrement : droit perdu, connexion coupée, étape retirée. */
  giveBack: (text: string) => void;
};

const contentOf = ({ text, marks }: OutlineInstructionRecord['instruction']): InstructionContent => ({ text: text ?? '', marks: marks ?? [] });
const message = (error: unknown) => errorText(error, t('La consigne est momentanément indisponible.'));

export default function OutlineInstruction({ id, generation, label, written, access, onClose }: OutlineInstructionTarget & {
  /** `written` : le plan montre déjà une consigne pour cette étape. */
  label: string; written: boolean; access: OutlineInstructionAccess; onClose: () => void;
}) {
  const [record, setRecord] = useState<OutlineInstructionRecord>();
  const [draft, setDraft] = useState<InstructionContent>({ text: '', marks: [] });
  /** Le champ se redessine quand la consigne vient du serveur, jamais pendant la frappe. */
  const [drawn, setDrawn] = useState(0);
  const typed = useRef(draft);
  const [failure, setFailure] = useState('');
  const [confirmed, setConfirmed] = useState('');
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [existing] = useState(written);
  const heading = useRef<HTMLHeadingElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const write = useRef<AbortController>(null);
  const replacing = useRef(false);
  /** Consigne dont la saisie est partie. */
  const basis = useRef<OutlineInstructionRecord['instruction']>({ text: null, version: null });
  const { read, save } = access;
  const unsaved = !sameInstruction(draft, contentOf(basis.current));
  const tooLong = draft.text.length > instructionLimit;
  const liveRefresh = save ? 0 : access.refresh;
  const abandoned = useRef<() => void>(undefined);

  useLayoutEffect(() => { abandoned.current = unsaved && draft.text ? () => access.giveBack(draft.text) : undefined; });
  useLayoutEffect(() => {
    (editor.current ?? heading.current)?.focus();
    return () => {
      write.current?.abort();
      abandoned.current?.();
    };
  }, []);

  function change(content: InstructionContent) {
    typed.current = content;
    setDraft(content);
  }

  function show(content: InstructionContent) {
    change(content);
    setDrawn(value => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    void read(id, generation, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      // Un texte commencé reste, avec la consigne dont il part. Si elle a changé ailleurs entre-temps, cela se signale, sans rien remplacer en silence.
      const started = editor.current && !sameInstruction(typed.current, contentOf(basis.current));
      if (started && !replacing.current) {
        const { marks } = result.instruction;
        setRecord({ ...result, instruction: { ...basis.current, marks: marks && (basis.current.marks ?? []) } });
        setFailure(basis.current.version === result.instruction.version ? '' : t('Une autre personne vient d’écrire cette consigne.'));
        return;
      }
      replacing.current = false;
      basis.current = result.instruction;
      setRecord(result);
      show(contentOf(result.instruction));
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
    if (!save || !record || write.current || tooLong || !unsaved) return;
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
      show(contentOf(result.instruction));
      setConfirmed(result.instruction.text === null ? t('Consigne effacée.') : t('Consigne enregistrée.'));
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
      <h3 id="outline-instruction-title" tabIndex={-1} ref={heading}>{t('Consigne · {label}', { label })}</h3>
      <button type="button" className="button button-secondary" onClick={() => {
        abandoned.current = undefined;
        onClose();
      }}>{t('Fermer la consigne')}</button>
    </div>
    {save && <p className="field-hint">{t('Les membres qui peuvent lire le Plan voient cette consigne.')}</p>}
    {(!save || existing) && !record && !failure && <p className="field-hint" role="status">{t('Chargement de la consigne…')}</p>}
    {!save && unsaved && <p className="field-hint" role="status">{t('Vous ne pouvez plus modifier le plan pour le moment. Votre texte reste ici : copiez-le si besoin.')}</p>}
    {save || unsaved ? <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <InstructionEditor field={editor} label={t('Texte de la consigne')} describedBy="outline-instruction-title" content={draft} drawn={drawn}
        editable={Boolean(save) && !saving && Boolean(record || !existing)} formats={!record || record.instruction.marks !== undefined} onChange={change}/>
      {tooLong && <p className="form-error" role="alert">{t('{count} caractères : la consigne en accepte {limit}.', { count: draft.text.length.toLocaleString(locale), limit: instructionLimit.toLocaleString(locale) })}</p>}
      <TextLinks text={draft.text}/>
      {save && <button type="submit" className="button button-primary" disabled={saving || !record || tooLong || !unsaved}>
        {saving ? t('Enregistrement…') : t('Enregistrer la consigne')}
      </button>}
    </form> : record && <div className="instruction-text presentation-outline-instruction-text">
      {record.instruction.text ? <InstructionText content={contentOf(record.instruction)}/> : t('Aucune consigne.')}</div>}
    {failure && <>
      <p className="form-error" role="alert">{failure}</p>
      <div><button type="button" className="button button-secondary" onClick={reloadRecord}>
        {record ? t('Remplacer la saisie par la consigne actuelle') : t('Relire la consigne')}
      </button></div>
    </>}
    {confirmed && <p className="field-hint" role="status">{confirmed}</p>}
  </section>;
}
