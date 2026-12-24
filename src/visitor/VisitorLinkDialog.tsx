import { useMemo, useRef, useState } from 'react';
import { votableKind, voteText } from '../../server/voting-objects.mjs';
import { voteKindLabels } from '../facilitation/voting-text';
import type { BoardObject } from '../model';
import { Dialog } from '../ui';
import { t } from '../i18n/text.ts';

/** Une ligne ou un tracé n’a pas de bord où accrocher un connecteur. */
export const canBeLinked = (object: BoardObject) => votableKind(object) !== null;

function namedObjects(objects: readonly BoardObject[]) {
  const seen = new Map<string, number>();
  const named = objects.map(object => {
    const kind = voteKindLabels[votableKind(object) ?? 'other'];
    const caption = voteText(object).slice(0, 72);
    const label = caption ? `${caption} · ${kind}` : kind;
    const rank = 1 + (seen.get(label) ?? 0);
    seen.set(label, rank);
    return { id: object.id, label, rank };
  });
  return named.map(({ id, label, rank }) => ({ id, label: seen.get(label) === 1 ? label : `${label} (${rank})` }));
}

/** Relier deux objets sans pointeur : le départ est l’objet sélectionné, l’arrivée se choisit dans la liste. */
export default function VisitorLinkDialog({ from, objects, connect, close }: {
  from: BoardObject;
  objects: readonly BoardObject[];
  connect: (to: BoardObject) => void;
  close: () => void;
}) {
  const field = useRef<HTMLSelectElement>(null);
  const [chosen, setChosen] = useState('');
  const options = useMemo(() => namedObjects(objects), [objects]);
  const start = options.find(({ id }) => id === from.id);
  const target = objects.find(({ id }) => id === chosen && id !== from.id);
  return <Dialog title={t('Relier à un autre objet')} icon="connector" onClose={close} initialFocus={field}>
    <form className="stack-form" onSubmit={event => {
      event.preventDefault();
      if (!start || !target) return;
      connect(target);
      close();
    }}>
      {start ? <p>{t('Départ : {label}', { label: start.label })}</p> : <p className="form-error" role="alert">{t('L’objet de départ n’est plus disponible.')}</p>}
      <label>{t('Arrivée')}
        <select ref={field} value={target ? chosen : ''} onChange={event => setChosen(event.currentTarget.value)}>
          <option value="">{t('Choisir un objet')}</option>
          {options.filter(({ id }) => id !== from.id).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" onClick={close}>{t('Annuler')}</button>
        <button type="submit" className="button button-primary" disabled={!start || !target}>{t('Relier')}</button>
      </div>
    </form>
  </Dialog>;
}
