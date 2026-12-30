import { useCallback, useEffect, useRef, useState } from 'react';
import { plural, t } from '../i18n/text.ts';
import type { BoardObject, BoardOperation } from '../model';
import { listKinds } from './describe-object.ts';

type Body = { kind: 'create'; object: BoardObject } | { kind: 'update'; objectId: string; patch: Extract<BoardOperation, { kind: 'update' }>['patch'] } | { kind: 'delete'; objectId: string };
/** Ce qu’il faut savoir d’une étape de l’historique pour la dire. */
export interface SpokenStep {
  order: number;
  /** Suite automatique d’un autre geste : elle ne se dit pas. */
  follows?: number;
  undo: readonly Body[];
  redo: readonly Body[];
  /** Objets posés d’un bloc : modèle, contenu collé. */
  placed?: readonly BoardObject[];
  /** Nombre de copies demandées au serveur. */
  copies?: number;
}

/** Une flèche tenue ou plusieurs gestes de suite ne se disent qu’une fois finis. */
const settled = 400;
const sameBodies = (first: SpokenStep, second: SpokenStep) => JSON.stringify(first.redo) === JSON.stringify(second.redo);

/** Effet d’une étape en une phrase, ou rien si un lecteur d’écran l’apprend autrement : une saisie, un réglage de couleur. */
export function sayEffect(step: SpokenStep, direction: 'undo' | 'redo', projected: (id: string) => BoardObject | undefined) {
  const bodies = step[direction], opposite = step[direction === 'undo' ? 'redo' : 'undo'];
  const objects = (count: number, known: readonly BoardObject[]) => ({ count, kinds: known.length ? listKinds(known) : '' });
  const added = (count: number, known: readonly BoardObject[]) => known.length
    ? plural(count, '{count} objet ajouté : {kinds}.', '{count} objets ajoutés : {kinds}.', objects(count, known)) : plural(count, '{count} objet ajouté.', '{count} objets ajoutés.', { count });
  const removed = (count: number, known: readonly BoardObject[]) => known.length
    ? plural(count, '{count} objet supprimé : {kinds}.', '{count} objets supprimés : {kinds}.', objects(count, known)) : plural(count, '{count} objet supprimé.', '{count} objets supprimés.', { count });
  if (step.placed?.length || step.copies) {
    const count = step.placed?.length ?? step.copies!;
    return (direction === 'redo' ? added : removed)(count, step.placed ?? []);
  }
  const deleted = bodies.flatMap(body => body.kind === 'delete' ? [body.objectId] : []);
  if (deleted.length) return removed(deleted.length, opposite.flatMap(body => body.kind === 'create' && deleted.includes(body.object.id) ? [body.object] : []));
  const created = bodies.flatMap(body => body.kind === 'create' ? [body.object] : []);
  if (created.length) return added(created.length, created);
  const updates = bodies.flatMap(body => body.kind === 'update' ? [body] : []);
  const grouping = updates.filter(({ patch }) => Object.hasOwn(patch, 'groupId'));
  if (grouping.length) return grouping.some(({ patch }) => patch.groupId) ? plural(grouping.length, '{count} objet groupé.', '{count} objets groupés.', { count: grouping.length })
    : plural(grouping.length, '{count} objet dissocié.', '{count} objets dissociés.', { count: grouping.length });
  const moved = updates.filter(({ patch }) => (patch.x !== undefined || patch.y !== undefined) && patch.w === undefined && patch.h === undefined);
  if (!moved.length || moved.length !== updates.length) return undefined;
  const single = moved.length === 1 ? projected(moved[0].objectId) : undefined;
  return single ? t('Objet déplacé. Position {x}, {y}.', { x: Math.round(moved[0].patch.x ?? single.x), y: Math.round(moved[0].patch.y ?? single.y) })
    : plural(moved.length, '{count} objet déplacé.', '{count} objets déplacés.', { count: moved.length });
}

/** Ce qui vient de changer dans l’historique de la personne, en une phrase. Le travail des autres n’y passe jamais. */
export function sayHistory(before: { undo: readonly SpokenStep[]; redo: readonly SpokenStep[] }, after: { undo: readonly SpokenStep[]; redo: readonly SpokenStep[] },
  projected: (id: string) => BoardObject | undefined) {
  const undone = [...after.redo].reverse().find(step => step.follows === undefined && !before.redo.some(({ order }) => order === step.order) && before.undo.some(({ order }) => order === step.order));
  if (undone) return [t('Action annulée.'), sayEffect(undone, 'undo', projected)].filter(Boolean).join(' ');
  const last = [...after.undo].reverse().find(({ follows }) => follows === undefined);
  if (!last) return undefined;
  const known = before.undo.find(({ order }) => order === last.order);
  if (known && sameBodies(known, last)) return undefined;
  const redone = !known && before.redo.some(step => !after.redo.includes(step) && (step.order === last.order || sameBodies(step, last)));
  const effect = sayEffect(last, 'redo', projected);
  return redone ? [t('Action rétablie.'), effect].filter(Boolean).join(' ') : effect;
}

/** Dit à un lecteur d’écran ce que la personne vient de faire au tableau : ajouter, supprimer, déplacer, grouper, annuler. */
export function useSpokenHistory(undo: readonly SpokenStep[], redo: readonly SpokenStep[], projected: (id: string) => BoardObject | undefined, say: (text: string) => void) {
  const before = useRef({ undo, redo });
  const timer = useRef<number>(undefined);
  const latest = useRef({ projected, say });
  useEffect(() => { latest.current = { projected, say }; });
  useEffect(() => {
    const known = before.current;
    before.current = { undo, redo };
    if (known.undo === undo && known.redo === redo) return;
    const text = sayHistory(known, before.current, latest.current.projected);
    if (!text) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => latest.current.say(text), settled);
  }, [undo, redo]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  /** La personne vient de demander autre chose, comme une description : la phrase en attente ne la couvre pas. */
  return useCallback(() => window.clearTimeout(timer.current), []);
}

/** La connexion ne se dit que quand elle tombe, puis quand elle revient : chaque enregistrement n’a pas à être lu. */
export function useSpokenConnection(status: string, label: string) {
  const [said, setSaid] = useState('');
  const lost = useRef(false);
  useEffect(() => {
    if (status === 'offline') { lost.current = true; setSaid(label); }
    else if (status === 'live' && lost.current) { lost.current = false; setSaid(t('Connexion rétablie.')); }
  }, [status, label]);
  return said;
}
