import { useId, useRef, useState } from 'react';
import type { BoardObject } from '../model';
import { countKinds, objectKindLabels, type ObjectKind } from '../object-kinds';
import { inLockScope, kindSummary, lockQuantity, lockTargets, type LockScope } from './lock-plan';
import { plural, t } from '../i18n/text.ts';

export type BoardLockLevel = 'member' | 'facilitator';
export type LockCardProps = {
  read: () => BoardObject[];
  selectedIds: readonly string[];
  /** Une écriture est en cours : la liste des objets n’est pas encore sûre. */
  waiting: boolean;
  /** Absent si le serveur ou la situation ne permet pas de réserver un verrou aux animateurs. */
  accepts?: (object: BoardObject) => boolean;
  apply: (objects: BoardObject[], locked: boolean, level: BoardLockLevel) => void;
};

const same = (items: BoardObject[], others: BoardObject[]) => items.length === others.length && items.every((object, index) => object === others[index]);
// Le dernier choix est proposé à nouveau, comme dans la barre d’objet.
let lastLevel: BoardLockLevel = 'member';

/** Verrouille ou libère tout le tableau, la sélection ou certaines familles d’objets. */
export default function LockCard({ locked, read, selectedIds, waiting, accepts, apply }: LockCardProps & { locked: boolean }) {
  const [choice, setChoice] = useState<'all' | 'selection' | 'kinds'>('all');
  const [kinds, setKinds] = useState<ReadonlySet<ObjectKind>>(new Set());
  const [level, setLevel] = useState(lastLevel);
  const [changed, setChanged] = useState(false);
  const pressed = useRef<BoardObject[] | null>(null);
  const group = useId();
  const hint = useId();
  const objects = read();
  const scope: LockScope = choice === 'all' ? 'all' : choice === 'kinds' ? kinds : { selected: new Set(selectedIds) };
  const selection = objects.filter(object => selectedIds.includes(object.id)).length;
  const items = lockTargets(objects, scope, locked);
  const free = countKinds(lockTargets(objects, 'all', locked));
  // Une famille déjà verrouillée reste proposée, avec zéro : la faire disparaître laisserait croire qu’elle manque.
  const available = locked ? [...countKinds(objects).keys()] : [...free.keys()];
  const already = locked ? objects.filter(object => object.locked && inLockScope(object, scope)).length : 0;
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
      <legend>{locked ? t('Objets à verrouiller') : t('Objets à déverrouiller')}</legend>
      <label><input type="radio" name={`${group}-scope`} data-initial-focus checked={choice === 'all'} onChange={() => setChoice('all')}/>{t('Tous les objets du tableau')}</label>
      <label data-disabled={!selection || undefined}><input type="radio" name={`${group}-scope`} checked={choice === 'selection'} disabled={!selection && choice !== 'selection'}
        onChange={() => setChoice('selection')}/>{selection ? t('La sélection ({objects})', { objects: lockQuantity(selection) }) : t('La sélection (rien de sélectionné)')}</label>
      <label><input type="radio" name={`${group}-scope`} checked={choice === 'kinds'} onChange={() => setChoice('kinds')}/>{t('Seulement certains types')}</label>
      {choice === 'kinds' && <div className="facilitation-kinds" role="group" aria-label={t('Types d’objets')}>
        {available.length ? available.map(kind => <label key={kind}>
          <input type="checkbox" aria-label={objectKindLabels[kind]} checked={kinds.has(kind)} onChange={event => {
            const next = new Set(kinds);
            if (event.target.checked) next.add(kind);
            else next.delete(kind);
            setKinds(next);
          }}/>{objectKindLabels[kind]}<span>{free.get(kind) ?? 0}</span></label>)
          : <p className="field-hint">{locked ? t('Aucun objet à verrouiller.') : t('Aucun objet verrouillé.')}</p>}
      </div>}
    </fieldset>
    {locked && <fieldset className="facilitation-choices">
      <legend>{t('Qui pourra déverrouiller')}</legend>
      <label><input type="radio" name={`${group}-level`} checked={chosenLevel === 'member'} onChange={() => setLevel('member')}/>{t('Tout membre')}</label>
      <label data-disabled={!reservable || undefined}><input type="radio" name={`${group}-level`} checked={chosenLevel === 'facilitator'} disabled={!reservable}
        aria-describedby={!reservable && items.length ? hint : undefined} onChange={() => setLevel('facilitator')}/>{t('Seulement les animateurs')}</label>
      {!reservable && items.length > 0 && <p className="field-hint" id={hint}>{accepts
        ? t('Réservé aux post-it, textes et ellipses posés directement sur le tableau. À retirer du choix : {kindSummary}.', { kindSummary: kindSummary(refused) })
        : t('Ce choix n’est pas disponible pour le moment.')}</p>}
    </fieldset>}
    {already > 0 && <p className="field-hint">{plural(already, '{count} objet déjà verrouillé, sans changement.', '{count} objets déjà verrouillés, sans changement.', { count: already })}</p>}
    <p className="form-error" role="status" hidden={!changed}>{changed && t('Le tableau vient de changer. Vérifiez le nombre d’objets, puis recommencez.')}</p>
    <button type="button" className="button button-primary" disabled={waiting || !items.length}
      onPointerDown={() => { pressed.current = items; }} onPointerCancel={() => { pressed.current = null; }} onBlur={() => { pressed.current = null; }}
      onKeyDown={event => { if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) pressed.current = items; }}
      onClick={submit}>{waiting ? t('Enregistrement en cours…') : !items.length ? locked ? t('Rien à verrouiller') : t('Rien à déverrouiller')
        : locked ? t('Verrouiller {objects}', { objects: lockQuantity(items.length) }) : t('Déverrouiller {objects}', { objects: lockQuantity(items.length) })}</button>
  </div>;
}
