import { useState, type FormEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import { votableKind, votableKinds, votersToReveal, votesPerPersonLimit, votingNameLimit, votingSelectionLimit, type VotableKind } from '../../server/voting-objects.mjs';
import type { BoardObject } from '../model';
import { objectKindLabels } from '../object-kinds';
import type { VotingStart } from './voting-api';

/** Objets visés par la sélection : une zone désigne son contenu, ou elle-même si elle est vide. */
export function votableSelection(objects: readonly BoardObject[], selectedIds: readonly string[]) {
  const chosen = new Set(selectedIds);
  const parents = new Map(objects.map(object => [object.id, object.frameParentId ?? null]));
  const filled = new Set<string>();
  const inside = objects.filter(object => {
    if (object.type === 'frame' || votableKind(object) === null) return false;
    if (chosen.has(object.id)) return true;
    const visited = new Set<string>();
    for (let parent = parents.get(object.id); parent && !visited.has(parent); parent = parents.get(parent)) {
      visited.add(parent);
      if (chosen.has(parent)) { filled.add(parent); return true; }
    }
    return false;
  });
  return [...inside, ...objects.filter(object => object.type === 'frame' && chosen.has(object.id) && !filled.has(object.id))].map(object => object.id);
}

/** Réglage d’un vote : nom, voix par personne, objets et personnes qui peuvent terminer. */
export default function VotingSetup({ objects, selectedIds, busy, error, blocked, start }: {
  objects: readonly BoardObject[]; selectedIds: readonly string[]; busy: boolean; error: string; blocked?: string; start: (round: VotingStart) => void;
}) {
  const [name, setName] = useState('');
  const [votes, setVotes] = useState(3);
  const [closers, setClosers] = useState<'owner' | 'editors'>('owner');
  const [kinds, setKinds] = useState<ReadonlySet<VotableKind>>(() => new Set(votableKinds.filter(kind => kind !== 'frame')));
  const [selection] = useState(() => votableSelection(objects, selectedIds));
  const [scope, setScope] = useState<'board' | 'selection'>(selection.length > 1 && selection.length <= votingSelectionLimit ? 'selection' : 'board');
  const [id] = useState(() => crypto.randomUUID());
  const counts = new Map<VotableKind, number>();
  for (const object of objects) {
    const kind = votableKind(object);
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const present = votableKinds.filter(kind => counts.has(kind));
  const targets = scope === 'selection' ? selection.length : present.reduce((total, kind) => total + (kinds.has(kind) ? counts.get(kind)! : 0), 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !targets) return;
    start({ action: 'start', id, name: name.trim() || 'Vote', votes, closers, kinds: scope === 'selection' ? [] : votableKinds.filter(kind => kinds.has(kind)),
      objectIds: scope === 'selection' ? selection : null });
  }

  if (blocked) return <p className="field-hint">{blocked}</p>;
  return <form className="facilitation-form voting-setup" onSubmit={submit} aria-busy={busy}>
    <label className="facilitation-field"><span>Nom du vote</span>
      <input type="text" value={name} maxLength={votingNameLimit} placeholder="Que choisir en premier ?" data-initial-focus onChange={event => setName(event.target.value)}/></label>
    <div className="voting-stepper" role="group" aria-label="Votes par personne"><span>Votes par personne</span>
      <button type="button" className="facilitation-icon" aria-label="Un vote de moins" disabled={votes <= 1} onClick={() => setVotes(votes - 1)}><Minus size={16} aria-hidden="true"/></button>
      <output aria-live="polite">{votes}</output>
      <button type="button" className="facilitation-icon" aria-label="Un vote de plus" disabled={votes >= votesPerPersonLimit} onClick={() => setVotes(votes + 1)}><Plus size={16} aria-hidden="true"/></button></div>
    <fieldset className="facilitation-choices">
      <legend>Voter sur</legend>
      <label><input type="radio" name="voting-scope" checked={scope === 'board'} onChange={() => setScope('board')}/>Tout le tableau</label>
      {scope === 'board' && present.length > 0 && <div className="facilitation-kinds">{present.map(kind => <label key={kind}>
        <input type="checkbox" checked={kinds.has(kind)} onChange={event => setKinds(current => {
          const next = new Set(current);
          if (event.target.checked) next.add(kind); else next.delete(kind);
          return next;
        })}/>{objectKindLabels[kind]}<span>{counts.get(kind)}</span></label>)}</div>}
      <label data-disabled={!selection.length || selection.length > votingSelectionLimit || undefined}>
        <input type="radio" name="voting-scope" checked={scope === 'selection'} disabled={!selection.length || selection.length > votingSelectionLimit} onChange={() => setScope('selection')}/>
        La sélection{selection.length ? ` (${selection.length})` : ''}</label>
      {!selection.length && <p className="field-hint">Sélectionnez des objets ou une zone avant d’ouvrir ce réglage pour limiter le vote.</p>}
      {selection.length > votingSelectionLimit && <p className="field-hint">Un vote accepte {votingSelectionLimit} objets choisis au plus.</p>}
    </fieldset>
    <fieldset className="facilitation-choices">
      <legend>Qui peut terminer le vote</legend>
      <label><input type="radio" name="voting-closers" checked={closers === 'owner'} onChange={() => setClosers('owner')}/>Moi seulement</label>
      <label><input type="radio" name="voting-closers" checked={closers === 'editors'} onChange={() => setClosers('editors')}/>Toute personne qui modifie le tableau</label>
    </fieldset>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button type="submit" className="button button-primary" disabled={busy || !targets}>{busy ? 'Lancement…' : 'Lancer le vote'}</button>
    <p className="field-hint">{targets ? `Le vote est anonyme : personne ne voit qui a choisi quoi. Le classement s’affiche à partir de ${votersToReveal} votants.` : 'Aucun objet du tableau ne correspond.'}</p>
  </form>;
}
