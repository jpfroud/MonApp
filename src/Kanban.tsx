import { useEffect, useMemo, useRef, useState } from 'react';
import { cardFields, cardPriorities, cardPriorityLabels, cardStatuses, cardStatusLabels, type CardFields, type CardPriority, type CardStatus } from './card-fields';
import { isPlanningCard } from './card-mirrors';
import type { BoardObject, Member } from './model';

export type CardUpdate = CardFields & Pick<BoardObject, 'cardAssigneeId'>;

const pageSize = 24;
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
const title = (card: BoardObject) => card.text?.trim().split('\n')[0].slice(0, 120) || 'Carte sans titre';

export function CardAssigneePicker({ object, members, update, disabled, focus = false }: {
  object: BoardObject;
  members: Member[];
  update: (patch: CardUpdate) => void;
  disabled: boolean;
  focus?: boolean;
}) {
  const select = useRef<HTMLSelectElement>(null);
  const choices = useMemo(() => [...members].sort((a, b) => a.name.localeCompare(b.name, 'fr')), [members]);
  const current = choices.find(member => member.userId === object.cardAssigneeId);
  useEffect(() => { if (focus) select.current?.focus(); }, [focus]);
  return <label className="card-assignee-picker">Responsable
    <select ref={select} value={current?.userId ?? ''} disabled={disabled}
      onChange={event => update({ cardAssigneeId: event.currentTarget.value || null })}>
      <option value="">Sans responsable</option>
      {choices.map(member => <option key={member.userId} value={member.userId}>{member.name} · {member.email}</option>)}
    </select>
  </label>;
}

export function CardFieldsEditor({ object, update, disabled, compact = false }: {
  object: BoardObject;
  update: (patch: CardFields) => void;
  disabled: boolean;
  compact?: boolean;
}) {
  const { cardStatus, cardPriority, cardStartDate, cardDueDate } = cardFields(object);
  const name = title(object);
  return <fieldset className={`card-metadata${compact ? ' card-metadata-compact' : ''}`} disabled={disabled}>
    <legend className={compact ? 'sr-only' : undefined}>Suivi de la carte</legend>
    <label>État<select value={cardStatus} aria-label={compact ? `État de ${name}` : undefined}
      onChange={event => update({ cardStatus: event.currentTarget.value as CardStatus })}>
      {cardStatuses.map(value => <option key={value} value={value}>{cardStatusLabels[value]}</option>)}
    </select></label>
    <label>Priorité<select value={cardPriority} aria-label={compact ? `Priorité de ${name}` : undefined}
      onChange={event => update({ cardPriority: event.currentTarget.value as CardPriority })}>
      {cardPriorities.map(value => <option key={value} value={value}>{cardPriorityLabels[value]}</option>)}
    </select></label>
    <label>Début<input type="date" value={cardStartDate ?? ''} max={cardDueDate ?? '9999-12-31'} min="0001-01-01" aria-label={compact ? `Début de ${name}` : undefined}
      onChange={event => update({ cardStartDate: event.currentTarget.value || null })}/></label>
    <label>Échéance<input type="date" value={cardDueDate ?? ''} max="9999-12-31" min={cardStartDate ?? '0001-01-01'} aria-label={compact ? `Échéance de ${name}` : undefined}
      onChange={event => update({ cardDueDate: event.currentTarget.value || null })}/></label>
  </fieldset>;
}

export default function Kanban({ objects, members, canEdit, openCard, addCard, update }: {
  objects: BoardObject[];
  members: Member[];
  canEdit: boolean;
  openCard: (id: string) => void;
  /** Absent quand l’animation a retiré les cartes. */
  addCard?: (status: CardStatus) => void;
  update: (id: string, patch: CardUpdate) => boolean;
}) {
  const [query, setQuery] = useState('');
  const [limits, setLimits] = useState<Record<CardStatus, number>>({ todo: pageSize, doing: pageSize, done: pageSize });
  const [notice, setNotice] = useState('');
  const [pinned, setPinned] = useState<string | null>(null);
  const [assignmentCard, setAssignmentCard] = useState<string | null>(null);
  const drag = useRef<string | null>(null);
  const wantedFocus = useRef<{ id: string; status: CardStatus } | null>(null);
  const cardButtons = useRef(new Map<string, HTMLButtonElement>());
  const membersById = useMemo(() => new Map(members.map(member => [member.userId, member])), [members]);
  const columns = useMemo(() => {
    const lanes: Record<CardStatus, BoardObject[]> = { todo: [], doing: [], done: [] };
    const text = fold(query.trim());
    for (const object of objects) {
      if (isPlanningCard(object) && (!text || fold(object.text ?? '').includes(text))) lanes[cardFields(object).cardStatus].push(object);
    }
    return lanes;
  }, [objects, query]);

  useEffect(() => {
    const pending = wantedFocus.current;
    if (pending && columns[pending.status].some(card => card.id === pending.id)) {
      wantedFocus.current = null;
      cardButtons.current.get(pending.id)?.focus({ preventScroll: true });
    }
  }, [columns, limits]);

  function patch(card: BoardObject, fields: CardUpdate) {
    if (!canEdit || card.locked) return;
    const status = fields.cardStatus;
    if (status && status !== cardFields(card).cardStatus) {
      if (!update(card.id, fields)) return;
      wantedFocus.current = { id: card.id, status };
      setPinned(card.id);
      setNotice(`${title(card)} · ${cardStatusLabels[status]}`);
      return;
    }
    update(card.id, fields);
  }

  function visibleCards(status: CardStatus) {
    const visible = columns[status].slice(0, limits[status]);
    if (!pinned || visible.some(card => card.id === pinned)) return visible;
    const moved = columns[status].find(card => card.id === pinned);
    return moved ? [moved, ...visible.slice(0, -1)] : visible;
  }

  return <div className="kanban">
    <label className="kanban-search">Filtrer les cartes<input type="search" maxLength={120} value={query} onChange={event => {
      setQuery(event.currentTarget.value);
      setPinned(null);
      setAssignmentCard(null);
      setLimits({ todo: pageSize, doing: pageSize, done: pageSize });
    }}/></label>
    <p className="sr-only" role="status">{notice}</p>
    <div className="kanban-columns">
      {cardStatuses.map(status => <section key={status} className={`kanban-column kanban-column-${status}`} aria-label={cardStatusLabels[status]}
        onDragOver={event => { if (drag.current && canEdit) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } }}
        onDrop={event => {
          if (!drag.current) return;
          event.preventDefault();
          const card = objects.find(object => object.id === drag.current);
          drag.current = null;
          if (isPlanningCard(card) && status !== cardFields(card).cardStatus) patch(card, { cardStatus: status });
        }}>
        <header><h3>{cardStatusLabels[status]}</h3><span>{columns[status].length}</span></header>
        <div className="kanban-column-content">
          {visibleCards(status).map(card => {
            const name = card.cardAssigneeId && membersById.get(card.cardAssigneeId)?.name;
            const canAssign = canEdit && !card.locked;
            const editingAssignee = canAssign && assignmentCard === card.id;
            return <article key={card.id} className="kanban-card" data-locked={Boolean(card.locked)} draggable={canAssign && !editingAssignee}
            onDragStart={event => {
              if (!canEdit || card.locked) { event.preventDefault(); return; }
              drag.current = card.id;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('application/x-monapp-card', card.id);
            }} onDragEnd={() => { drag.current = null; }}>
            <button type="button" className="text-button kanban-card-title" ref={button => {
              if (button) cardButtons.current.set(card.id, button);
              else cardButtons.current.delete(card.id);
            }} onClick={() => openCard(card.id)}>{title(card)}</button>
            {card.locked && <span className="kanban-lock">Verrouillée</span>}
            <CardFieldsEditor compact object={card} disabled={!canEdit || Boolean(card.locked)} update={fields => patch(card, fields)}/>
            <div className="kanban-assignee">
              <span>{name || 'Sans responsable'}</span>
              {canAssign && <button className="text-button" type="button" aria-label={`Modifier le responsable de ${title(card)}`}
                aria-expanded={editingAssignee} onClick={() => setAssignmentCard(editingAssignee ? null : card.id)}>Attribuer</button>}
            </div>
            {editingAssignee && <CardAssigneePicker object={card} members={members} update={fields => patch(card, fields)} disabled={false} focus/>}
          </article>;
          })}
          {columns[status].length > limits[status] && <button className="text-button" type="button" onClick={() => setLimits(previous => ({ ...previous, [status]: previous[status] + pageSize }))}>Afficher les cartes suivantes</button>}
          {!columns[status].length && <p className="kanban-empty">Aucune carte</p>}
        </div>
        {canEdit && addCard && <button className="button button-secondary" type="button" aria-label={`Ajouter une carte · ${cardStatusLabels[status]}`} onClick={() => addCard(status)}>Ajouter une carte</button>}
      </section>)}
    </div>
  </div>;
}
