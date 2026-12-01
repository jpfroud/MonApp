import { useState, type FormEvent } from 'react';
import type { CardDependency, ChangeDependency, DependencyChange } from './card-dependencies';
import type { BoardObject } from './model';

function cardName(card: BoardObject) {
  return card.text?.trim() || 'Carte';
}

export default function CardDependencyEditor({ card, cards, dependencies, canEdit, openObject, change }: {
  card: BoardObject;
  cards: ReadonlyMap<string, BoardObject>;
  dependencies: readonly CardDependency[];
  canEdit: boolean;
  openObject: (id: string) => void;
  change: ChangeDependency;
}) {
  const [direction, setDirection] = useState<'blocks' | 'blocked'>('blocks');
  const [query, setQuery] = useState('');
  const [otherId, setOtherId] = useState('');
  const [displayLimit, setDisplayLimit] = useState(20);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const linked = dependencies.flatMap(edge => {
    const blocks = edge.fromId === card.id;
    if (!blocks && edge.toId !== card.id) return [];
    const target = cards.get(blocks ? edge.toId : edge.fromId);
    return target ? [{ edge, target, blocks }] : [];
  });
  const excluded = new Set(linked.filter(({ blocks }) => blocks === (direction === 'blocks')).map(({ target }) => target.id));
  const term = query.trim().toLocaleLowerCase('fr');
  const choices = Array.from(cards.values()).filter(candidate => candidate.id !== card.id && !excluded.has(candidate.id)
    && (!term || cardName(candidate).toLocaleLowerCase('fr').includes(term))).sort((left, right) => cardName(left).localeCompare(cardName(right), 'fr'));
  const available = choices.slice(0, 60);
  const target = available.find(candidate => candidate.id === otherId);
  const editable = canEdit && !card.locked;

  function submit(changeRequest: DependencyChange) {
    if (!editable || pending) return;
    setPending(true);
    setFailure('');
    setNotice('');
    const queued = change(changeRequest, {
      accept: () => {
        setPending(false);
        if ('id' in changeRequest) setNotice('Dépendance retirée.');
        else {
          setOtherId('');
          setNotice('Dépendance ajoutée.');
        }
      },
      reject: message => {
        setPending(false);
        setFailure(message || 'La dépendance n’a pas pu être enregistrée.');
      },
    });
    if (!queued) {
      setPending(false);
      setFailure('Une carte est indisponible ou verrouillée.');
    }
  }

  function add(event: FormEvent) {
    event.preventDefault();
    if (!target || target.locked) return;
    submit(direction === 'blocks' ? { fromId: card.id, toId: otherId } : { fromId: otherId, toId: card.id });
  }

  return <section className="timeline-dependencies" aria-label="Dépendances">
    <h3>Dépendances</h3>
    {!linked.length && <p className="timeline-period">Aucune dépendance.</p>}
    {!!linked.length && <ul>{linked.slice(0, displayLimit).map(({ target, edge, blocks }) => <li key={edge.id}>
      <span>{blocks ? 'Bloque' : 'Bloquée par'} <strong>{cardName(target)}</strong></span>
      <div className="timeline-nav">
        <button type="button" className="text-button" aria-label={`Voir la dépendance avec ${cardName(target)} sur le canevas`} onClick={() => openObject(edge.id)}>Sur le canevas</button>
        {canEdit && <button type="button" className="text-button" aria-label={`Retirer la dépendance avec ${cardName(target)}`}
          disabled={pending || !editable || !!edge.locked || !!target.locked} onClick={() => submit({ id: edge.id })}>Retirer</button>}
      </div>
    </li>)}</ul>}
    {linked.length > displayLimit && <button type="button" className="text-button" onClick={() => setDisplayLimit(displayLimit + 20)}>Plus de dépendances</button>}
    {editable && <form className="timeline-filters" onSubmit={add}>
      <label>Rechercher une carte à relier<input type="search" value={query} maxLength={120} disabled={pending} onChange={event => {
        setQuery(event.currentTarget.value); setOtherId(''); setFailure('');
      }}/></label>
      <label>Sens<select value={direction} disabled={pending} onChange={event => {
        setDirection(event.currentTarget.value as typeof direction); setOtherId(''); setFailure('');
      }}><option value="blocks">Bloque</option><option value="blocked">Bloquée par</option></select></label>
      <label>Carte liée<select value={otherId} disabled={pending} onChange={event => setOtherId(event.currentTarget.value)}>
        <option value="">Choisir une carte</option>
        {available.map(candidate => <option key={candidate.id} value={candidate.id} disabled={!!candidate.locked}>{cardName(candidate)}</option>)}
      </select></label>
      <button type="submit" className="button button-primary" disabled={!target || !!target.locked || pending}>{pending ? 'Synchronisation…' : 'Ajouter la dépendance'}</button>
    </form>}
    {editable && choices.length > available.length && <p className="timeline-period">Affinez la recherche pour trouver une carte.</p>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    {notice && <p className="sr-only" role="status">{notice}</p>}
  </section>;
}
