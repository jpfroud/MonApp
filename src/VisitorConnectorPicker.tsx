import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { BoardObject } from './model';
import type { VisitorConnectorAnchor } from './visitor-board-api';

const anchorLabels = { sticky: 'Post-it', rect: 'Rectangle', ellipse: 'Ellipse' };

export default function VisitorConnectorPicker({ objects, anchors, connect, close, restoreFocus }: {
  objects: readonly BoardObject[];
  anchors: ReadonlyMap<string, VisitorConnectorAnchor>;
  connect: (from: VisitorConnectorAnchor, to: VisitorConnectorAnchor) => boolean;
  close: () => void;
  restoreFocus: () => void;
}) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const origin = useRef<HTMLSelectElement>(null);
  const [from, setFrom] = useState<VisitorConnectorAnchor>();
  const [to, setTo] = useState<VisitorConnectorAnchor>();
  const [failed, setFailed] = useState(false);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    origin.current?.focus({ preventScroll: true });
    return () => {
      if (element.open) element.close();
      restoreFocus();
    };
  }, [restoreFocus]);

  const options = objects.flatMap(object => {
    if (!anchors.has(object.id) || (object.type !== 'sticky' && object.type !== 'rect' && object.type !== 'ellipse')) return [];
    const caption = object.text?.replace(/\s+/gu, ' ').trim().slice(0, 72);
    return [{ id: object.id, label: caption ? `${caption} · ${anchorLabels[object.type]}` : anchorLabels[object.type] }];
  });
  const counts = new Map<string, number>();
  for (const { label } of options) counts.set(label, 1 + (counts.get(label) ?? 0));
  const ordinal = new Map<string, number>();
  const labelled = options.map(option => {
    if (counts.get(option.label) === 1) return option;
    const number = 1 + (ordinal.get(option.label) ?? 0);
    ordinal.set(option.label, number);
    return { ...option, label: `${option.label} (${number})` };
  });
  const fromCurrent = from && anchors.get(from.objectId)?.createdRevision === from.createdRevision;
  const toCurrent = to && anchors.get(to.objectId)?.createdRevision === to.createdRevision;
  const canConnect = Boolean(fromCurrent && toCurrent && from?.objectId !== to?.objectId);
  const stale = Boolean(from && !fromCurrent || to && !toCurrent);

  return <dialog ref={dialog} className="dialog visitor-connector-picker" aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); close(); }}>
    <div className="dialog-content">
      <div className="dialog-heading">
        <h2 id={heading}>Relier au clavier</h2>
        <button type="button" className="button button-secondary" onClick={close}>Fermer</button>
      </div>
      <form className="visitor-connector-picker__fields" onSubmit={event => {
        event.preventDefault();
        if (canConnect && from && to && !connect(from, to)) setFailed(true);
      }}>
        <label>Départ<select ref={origin} value={fromCurrent ? from?.objectId : ''} onChange={event => {
          setFailed(false);
          const next = anchors.get(event.currentTarget.value);
          setFrom(next);
          if (next?.objectId === to?.objectId) setTo(undefined);
        }}>
          <option value="">Choisir un objet</option>
          {labelled.map(({ id, label }) => <option value={id} key={id}>{label}</option>)}
        </select></label>
        <label>Arrivée<select value={toCurrent ? to?.objectId : ''} onChange={event => {
          setFailed(false);
          setTo(anchors.get(event.currentTarget.value));
        }}>
          <option value="">Choisir un autre objet</option>
          {labelled.filter(({ id }) => !fromCurrent || id !== from?.objectId).map(({ id, label }) =>
            <option value={id} key={id}>{label}</option>)}
        </select></label>
        {(stale || failed) && <p className="form-error" role="alert">Les extrémités ont changé. Sélectionnez de nouveau les objets.</p>}
        <button type="submit" className="button button-primary" disabled={!canConnect}>Relier</button>
      </form>
    </div>
  </dialog>;
}
