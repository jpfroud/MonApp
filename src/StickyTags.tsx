import { useState, type FormEvent, type RefObject } from 'react';
import { stickyTagKey, stickyTagLabel, stickyTagLength, stickyTagLimit } from './sticky-tags';

export default function StickyTags({ tags, canEdit, available, update, inputRef, showHeading = true }: {
  tags: string[];
  canEdit: boolean;
  available: () => string[];
  update: (next: string[], expected: string[], accept?: () => void) => boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  showHeading?: boolean;
}) {
  const [input, setInput] = useState('');
  const [choices, setChoices] = useState<string[] | null>(null);
  const full = tags.length >= stickyTagLimit;
  const assigned = new Set(tags.map(stickyTagKey));
  const label = stickyTagLabel(input);
  const options = choices?.filter(choice => !assigned.has(stickyTagKey(choice)));

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || full || !label || assigned.has(stickyTagKey(label))) return;
    update([...tags, label], tags, () => setInput(current => current === input ? '' : current));
  }

  if (!canEdit && !tags.length) return null;
  return <section className="sticky-tags" aria-label="Étiquettes de la note">
    {showHeading && <h3>Étiquettes</h3>}
    {!!tags.length && <ul aria-label="Étiquettes appliquées">{tags.map(tag => <li key={stickyTagKey(tag)}>
      <span>{tag}</span>{canEdit && <button type="button" aria-label={`Retirer l’étiquette ${tag}`} onClick={() => update(tags.filter(value => value !== tag), tags)}><span aria-hidden="true">×</span></button>}
    </li>)}</ul>}
    {canEdit && <>
      <form className="sticky-tag-form" onSubmit={add}>
        <label>Nouvelle étiquette<input ref={inputRef} value={input} maxLength={stickyTagLength} disabled={full}
          onChange={event => setInput(event.currentTarget.value)}/></label>
        <button type="submit" className="button button-secondary" disabled={full || !label || assigned.has(stickyTagKey(label))}>Ajouter</button>
      </form>
      {!!input.trim() && !label && <small>Utilisez au moins une lettre ou un chiffre.</small>}
      {full ? <small>Cette note a déjà huit étiquettes.</small> : <>
        <button className="text-button sticky-tag-choices" type="button" aria-expanded={!!choices} onClick={() => setChoices(choices ? null : available())}>Étiquettes utilisées sur le tableau</button>
        {options && (options.length ? <label className="sticky-tag-reuse">Réutiliser une étiquette<select value="" onChange={event => {
          const value = event.currentTarget.value;
          if (value) update([...tags, value], tags);
        }}><option value="">Choisir une étiquette</option>{options.map(choice => <option key={stickyTagKey(choice)}>{choice}</option>)}</select></label>
          : <small>Aucune autre étiquette à réutiliser.</small>)}
      </>}
    </>}
  </section>;
}
