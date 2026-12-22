import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { OutlineInstructionAccess } from '../OutlineInstruction';

/** Consigne de l’étape présentée, lue en entier au-dessus de la barre. Le plan n’en garde que le début. */
export default function StepInstruction({ id, generation, preview, refresh, read }: {
  id: string; generation: number; preview: string; refresh: number; read: OutlineInstructionAccess['read'];
}) {
  const [text, setText] = useState(preview);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    // Sans réponse du serveur, le début de la consigne reste lisible.
    void read(id, generation, controller.signal).then(({ instruction }) => {
      if (!controller.signal.aborted) setText(instruction.text ?? preview);
    }, () => { if (!controller.signal.aborted) setText(preview); });
    return () => controller.abort();
  }, [read, id, generation, preview, refresh]);

  // Une longue consigne défile sur place : le clavier doit pouvoir y entrer.
  return closed ? null : <section className="step-instruction" aria-label="Consigne de l’étape" tabIndex={0}>
    <p>{text}</p>
    <button type="button" className="step-instruction__close" aria-label="Masquer la consigne" title="Masquer la consigne"
      onClick={() => setClosed(true)}><X size={16} aria-hidden="true"/></button>
  </section>;
}
