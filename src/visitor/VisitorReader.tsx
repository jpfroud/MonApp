import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import CodeBlockEditor from '../CodeBlockEditor';
import type { BoardObject } from '../model';
import { t } from '../i18n/text.ts';

export type VisitorTextObject = BoardObject & { type: 'code' | 'document' | 'chart' };
type Module = typeof import('../BoardDocumentEditor') | typeof import('../BoardChartPanel');
const noSave = () => false;

export const readingLabels = {
  code: { title: t('Bloc de code'), open: t('Lire le code'), close: t('Fermer le bloc de code') },
  document: { title: t('Document'), open: t('Lire le document'), close: t('Fermer le document') },
  chart: { title: t('Graphique'), open: t('Lire le graphique'), close: t('Fermer le graphique') },
};

export function isReadable(object: BoardObject | undefined): object is VisitorTextObject {
  return object?.type === 'code' || object?.type === 'document' || object?.type === 'chart';
}

function StructuredReader({ kind, text, close }: { kind: 'document' | 'chart'; text: string; close: () => void }) {
  const [module, setModule] = useState<Module>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const loading = kind === 'document' ? import('../BoardDocumentEditor') : import('../BoardChartPanel');
    void loading.then(value => { if (!cancelled) setModule(value); }, () => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [kind]);

  if (!module) return failed ? <p className="form-error" role="alert">{kind === 'document' ? t('Le document n’a pas pu être chargé.') : t('Le graphique n’a pas pu être chargé.')}</p> : <p role="status">{kind === 'document' ? t('Chargement du document…') : t('Chargement du graphique…')}</p>;
  const Reader = module.default;
  return <Reader text={text} readOnly save={noSave} close={close}/>;
}

/** Lecture seule d’un bloc de code, d’un document ou d’un graphique. */
export default function VisitorReader({ object, trigger, close }: { object: VisitorTextObject; trigger: HTMLElement | null; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const labels = readingLabels[object.type];
  const headingId = `visitor-${object.type}-title`;
  useLayoutEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    modal.showModal();
    return () => {
      if (modal.open) modal.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [trigger]);

  return <dialog ref={dialog} className="dialog dialog-wide" aria-labelledby={headingId} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="dialog-content">
      <div className="dialog-heading">
        <h2 id={headingId}>{labels.title}</h2>
        <button type="button" className="button button-secondary" onClick={close}>{labels.close}</button>
      </div>
      {object.type === 'code' ? <CodeBlockEditor text={object.text ?? null} readOnly save={noSave} close={close}/>
        : <StructuredReader kind={object.type} text={object.text ?? ''} close={close}/>}
    </div>
  </dialog>;
}
