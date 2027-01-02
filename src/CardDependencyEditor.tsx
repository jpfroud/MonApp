import { useState, type FormEvent } from 'react';
import type { CardDependency, ChangeDependency, DependencyChange } from './card-dependencies';
import type { BoardObject } from './model';
import { locale, t } from './i18n/text.ts';
import { foldText } from '../server/fold-text.mjs';
import { rich } from './i18n/rich';

function cardName(card: BoardObject) {
  return card.text?.trim() || t('Carte');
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
  const term = foldText(query.trim());
  const choices = Array.from(cards.values()).filter(candidate => candidate.id !== card.id && !excluded.has(candidate.id)
    && (!term || foldText(cardName(candidate)).includes(term))).sort((left, right) => cardName(left).localeCompare(cardName(right), locale));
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
        if ('id' in changeRequest) setNotice(t('Dépendance retirée.'));
        else {
          setOtherId('');
          setNotice(t('Dépendance ajoutée.'));
        }
      },
      reject: message => {
        setPending(false);
        setFailure(message || t('La dépendance n’a pas pu être enregistrée.'));
      },
    });
    if (!queued) {
      setPending(false);
      setFailure(t('Une carte est indisponible ou verrouillée.'));
    }
  }

  function add(event: FormEvent) {
    event.preventDefault();
    if (!target || target.locked) return;
    submit(direction === 'blocks' ? { fromId: card.id, toId: otherId } : { fromId: otherId, toId: card.id });
  }

  return <section className="timeline-dependencies" aria-label={t('Dépendances')}>
    <h3>{t('Dépendances')}</h3>
    {!linked.length && <p className="timeline-period">{t('Aucune dépendance.')}</p>}
    {!!linked.length && <ul>{linked.slice(0, displayLimit).map(({ target, edge, blocks }) => <li key={edge.id}>
      <span>{blocks ? rich('Bloque <strong>{name}</strong>', { strong: text => <strong>{text}</strong>, name: cardName(target) })
        : rich('Bloquée par <strong>{name}</strong>', { strong: text => <strong>{text}</strong>, name: cardName(target) })}</span>
      <div className="timeline-nav">
        <button type="button" className="text-button" aria-label={t('Voir la dépendance avec {name} sur le canevas', { name: cardName(target) })} onClick={() => openObject(edge.id)}>{t('Sur le canevas')}</button>
        {canEdit && <button type="button" className="text-button" aria-label={t('Retirer la dépendance avec {name}', { name: cardName(target) })}
          disabled={pending || !editable || !!edge.locked || !!target.locked} onClick={() => submit({ id: edge.id })}>{t('Retirer')}</button>}
      </div>
    </li>)}</ul>}
    {linked.length > displayLimit && <button type="button" className="text-button" onClick={() => setDisplayLimit(displayLimit + 20)}>{t('Plus de dépendances')}</button>}
    {editable && <form className="timeline-filters" onSubmit={add}>
      <label>{t('Rechercher une carte à relier')}<input type="search" value={query} maxLength={120} disabled={pending} onChange={event => {
        setQuery(event.currentTarget.value); setOtherId(''); setFailure('');
      }}/></label>
      <label>{t('Sens')}<select value={direction} disabled={pending} onChange={event => {
        setDirection(event.currentTarget.value as typeof direction); setOtherId(''); setFailure('');
      }}><option value="blocks">{t('Bloque')}</option><option value="blocked">{t('Bloquée par')}</option></select></label>
      <label>{t('Carte liée')}<select value={otherId} disabled={pending} onChange={event => setOtherId(event.currentTarget.value)}>
        <option value="">{t('Choisir une carte')}</option>
        {available.map(candidate => <option key={candidate.id} value={candidate.id} disabled={!!candidate.locked}>{cardName(candidate)}</option>)}
      </select></label>
      <button type="submit" className="button button-primary" disabled={!target || !!target.locked || pending}>{pending ? t('Synchronisation…') : t('Ajouter la dépendance')}</button>
    </form>}
    {editable && choices.length > available.length && <p className="timeline-period">{t('Affinez la recherche pour trouver une carte.')}</p>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    {notice && <p className="sr-only" role="status">{notice}</p>}
  </section>;
}
