import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LinkedText } from '../links/ObjectLinks';
import type { OutlineInstructionAccess } from '../OutlineInstruction';

/** Consigne de l’étape présentée, lue en entier au-dessus de la barre. Le plan n’en garde que le début. */
export default function StepInstruction({ id, generation, preview, refresh, read }: {
  id: string; generation: number; preview: string; refresh: number; read: OutlineInstructionAccess['read'];
}) {
  const [shown, setShown] = useState({ preview, text: preview });
  const [closed, setClosed] = useState(false);
  const card = useRef<HTMLElement>(null);

  // Changer d’étape retire la consigne : le clavier qui s’y trouvait reste dans la présentation.
  useLayoutEffect(() => {
    const shownCard = card.current;
    return () => {
      if (shownCard?.contains(document.activeElement)) shownCard.closest<HTMLElement>('.presentation')?.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void read(id, generation, controller.signal).then(({ instruction }) => {
      if (!controller.signal.aborted) setShown({ preview, text: instruction.text ?? preview });
    }, () => {
      // Sans réponse du serveur, la consigne déjà lue reste entière ; si elle vient de changer, son début reste lisible.
      if (!controller.signal.aborted) setShown(last => last.preview === preview ? last : { preview, text: preview });
    });
    return () => controller.abort();
  }, [read, id, generation, preview, refresh]);

  // Une longue consigne défile sur place : le clavier doit pouvoir y entrer.
  return closed ? null : <section ref={card} className="step-instruction" aria-label="Consigne de l’étape" tabIndex={0}>
    <p><LinkedText text={shown.text}/></p>
    <button type="button" className="step-instruction__close" aria-label="Masquer la consigne" title="Masquer la consigne"
      onClick={event => {
        event.currentTarget.closest<HTMLElement>('.presentation')?.focus({ preventScroll: true });
        setClosed(true);
      }}><X size={16} aria-hidden="true"/></button>
  </section>;
}
