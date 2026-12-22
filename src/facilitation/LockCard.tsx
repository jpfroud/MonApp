import { useId, useRef, useState } from 'react';
import type { BoardObject } from '../model';
import { countKinds, objectKind, objectKindLabels, type ObjectKind } from '../object-kinds';
import { kindSummary, lockQuantity, lockTargets } from './lock-plan';

export type BoardLockLevel = 'member' | 'facilitator';
export type LockCardProps = {
  read: () => BoardObject[];
  /** Une écriture est en cours : la liste des objets n’est pas encore sûre. */
  waiting: boolean;
  /** Absent si le serveur ou la situation ne permet pas de réserver un verrou aux animateurs. */
  accepts?: (object: BoardObject) => boolean;
  apply: (objects: BoardObject[], locked: boolean, level: BoardLockLevel) => void;
};

const same = (items: BoardObject[], others: BoardObject[]) => items.length === others.length && items.every((object, index) => object === others[index]);
// Le dernier choix est proposé à nouveau, comme dans la barre d’objet.
let lastLevel: BoardLockLevel = 'member';

/** Verrouille ou libère tout le tableau, ou certaines familles d’objets. */
export default function LockCard({ locked, read, waiting, accepts, apply }: LockCardProps & { locked: boolean }) {
  const [everything, setEverything] = useState(true);
  const [kinds, setKinds] = useState<ReadonlySet<ObjectKind>>(new Set());
  const [level, setLevel] = useState(lastLevel);
  const [changed, setChanged] = useState(false);
  const pressed = useRef<BoardObject[] | null>(null);
  const group = useId();
  const hint = useId();
  const scope = everything ? 'all' : kinds;
  const objects = read();
  const items = lockTargets(objects, scope, locked);
  const free = countKinds(lockTargets(objects, 'all', locked));
  // Une famille déjà verrouillée reste proposée, avec zéro : la faire disparaître laisserait croire qu’elle manque.
  const available = locked ? [...countKinds(objects).keys()] : [...free.keys()];
  const already = locked ? objects.filter(object => object.locked && (everything || kinds.has(objectKind(object)))).length : 0;
  const refused = accepts ? items.filter(object => !accepts(object)) : items;
  const reservable = Boolean(accepts) && !refused.length;
  const chosenLevel = level === 'facilitator' && (reservable || !items.length) ? 'facilitator' : 'member';

  function submit() {
    // Un objet reçu entre l’appui et le relâchement changerait la portée annoncée par le bouton.
    const intended = pressed.current ?? items;
    pressed.current = null;
    const current = same(intended, lockTargets(read(), scope, locked));
    setChanged(!current);
    if (waiting || !items.length || !current) return;
    lastLevel = level;
    apply(intended, locked, chosenLevel);
  }

  return <div className="facilitation-form" onKeyDown={event => {
    if (event.key === 'Delete' || event.key === 'Backspace') event.preventDefault();
  }}>
    <fieldset className="facilitation-choices">
      <legend>{locked ? 'Objets à verrouiller' : 'Objets à déverrouiller'}</legend>
      <label><input type="radio" name={`${group}-scope`} data-initial-focus checked={everything} onChange={() => setEverything(true)}/>Tous les objets du tableau</label>
      <label><input type="radio" name={`${group}-scope`} checked={!everything} onChange={() => setEverything(false)}/>Seulement certains types</label>
      {!everything && <div className="facilitation-kinds" role="group" aria-label="Types d’objets">
        {available.length ? available.map(kind => <label key={kind}>
          <input type="checkbox" aria-label={objectKindLabels[kind]} checked={kinds.has(kind)} onChange={event => {
            const next = new Set(kinds);
            if (event.target.checked) next.add(kind);
            else next.delete(kind);
            setKinds(next);
          }}/>{objectKindLabels[kind]}<span>{free.get(kind) ?? 0}</span></label>)
          : <p className="field-hint">{locked ? 'Aucun objet à verrouiller.' : 'Aucun objet verrouillé.'}</p>}
      </div>}
    </fieldset>
    {locked && <fieldset className="facilitation-choices">
      <legend>Qui pourra déverrouiller</legend>
      <label><input type="radio" name={`${group}-level`} checked={chosenLevel === 'member'} onChange={() => setLevel('member')}/>Tout membre</label>
      <label data-disabled={!reservable || undefined}><input type="radio" name={`${group}-level`} checked={chosenLevel === 'facilitator'} disabled={!reservable}
        aria-describedby={!reservable && items.length ? hint : undefined} onChange={() => setLevel('facilitator')}/>Seulement les animateurs</label>
      {!reservable && items.length > 0 && <p className="field-hint" id={hint}>{accepts
        ? `Réservé aux post-it, textes et ellipses posés directement sur le tableau. À retirer du choix : ${kindSummary(refused)}.`
        : 'Ce choix n’est pas disponible pour le moment.'}</p>}
    </fieldset>}
    {already > 0 && <p className="field-hint">{lockQuantity(already)} déjà verrouillé{already > 1 ? 's' : ''}, sans changement.</p>}
    <p className="form-error" role="status" hidden={!changed}>{changed && 'Le tableau vient de changer. Vérifiez le nombre d’objets, puis recommencez.'}</p>
    <button type="button" className="button button-primary" disabled={waiting || !items.length}
      onPointerDown={() => { pressed.current = items; }} onPointerCancel={() => { pressed.current = null; }} onBlur={() => { pressed.current = null; }}
      onKeyDown={event => { if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) pressed.current = items; }}
      onClick={submit}>{waiting ? 'Enregistrement en cours…' : !items.length ? locked ? 'Rien à verrouiller' : 'Rien à déverrouiller'
        : `${locked ? 'Verrouiller' : 'Déverrouiller'} ${lockQuantity(items.length)}`}</button>
  </div>;
}
