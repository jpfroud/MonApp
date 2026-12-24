import { useRef, type FormEvent } from 'react';
import { Dialog } from './ui';
import type { BoardObject } from './model';
import { rotatedShapeBounds, shapeRotationDegrees } from '../server/shape-rotation.mjs';
import { canTurn, roundedAngle, turnedSelection, type TurnedPlace } from './turn-selection';
import { t } from './i18n/text.ts';

const isLine = ({ type }: BoardObject) => type === 'line' || type === 'arrow' || type === 'connector';

/** Ce que la commande peut tourner : rien si un seul objet de la sélection ne le permet pas. */
export function turnableObjects(objects: readonly BoardObject[]) {
  const free = objects.filter(object => !(object.fromId && object.toId));
  return free.length && !(objects.length === 1 && isLine(objects[0])) && free.every(object => !object.locked && canTurn(object)) ? free : undefined;
}

export function turnLabel(objects: readonly BoardObject[]) {
  if (objects.length > 1) return t('Rotation de la sélection');
  const [{ type }] = objects;
  return type === 'image' ? t('Rotation de l’image') : type === 'sticky' ? t('Rotation du post-it') : type === 'text' ? t('Rotation du texte')
    : type === 'pen' ? t('Rotation du trait') : t('Rotation de la forme');
}

/** Le même geste que la poignée, au clavier. Un objet seul reçoit son angle ; un croquis ou un groupe tourne de la valeur donnée. */
export function TurnDialog({ objects, apply, close }: {
  objects: readonly BoardObject[]; apply: (places: Map<string, TurnedPlace>) => boolean; close: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const alone = objects.length === 1 && objects[0].type !== 'pen';
  const base = alone ? shapeRotationDegrees(objects[0]) : 0;
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const angle = input.current?.valueAsNumber;
    if (angle === undefined || !Number.isFinite(angle)) return;
    const boxes = objects.map(object => rotatedShapeBounds(object));
    const left = Math.min(...boxes.map(box => box.x));
    const top = Math.min(...boxes.map(box => box.y));
    const middle = { x: (left + Math.max(...boxes.map(box => box.x + box.w))) / 2, y: (top + Math.max(...boxes.map(box => box.y + box.h))) / 2 };
    if (roundedAngle(angle) === base || apply(turnedSelection(objects, middle, roundedAngle(angle) - base))) close();
  }
  return <Dialog title={turnLabel(objects)} icon="redo" initialFocus={input} onClose={close}>
    <form className="stack-form" onSubmit={save}>
      <label>{alone ? t('Angle en degrés') : t('Tourner de, en degrés')}
        <input ref={input} type="number" min={-180} max={180} step="any" required defaultValue={base}/>
      </label>
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" onClick={close}>{t('Annuler')}</button>
        <button className="button button-primary">{t('Appliquer')}</button>
      </div>
    </form>
  </Dialog>;
}
