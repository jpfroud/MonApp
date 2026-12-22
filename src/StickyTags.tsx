import { useState, type CSSProperties, type FormEvent, type RefObject } from 'react';
import { newTagLength, type TagColors } from './board-tags';
import { tagChipStyle } from './sticky-tag-badge';
import { stickyTagKey, stickyTagLabel, stickyTagLimit } from './sticky-tags';

function chipColors(color?: string) {
  if (!color) return;
  const { fill, ink } = tagChipStyle(color);
  return { '--tag-fill': fill, '--tag-ink': ink } as CSSProperties;
}

export default function StickyTags({ tags, colors, limit = stickyTagLimit, canEdit, available, update, inputRef, showHeading = true, pending = false }: {
  tags: string[];
  colors?: TagColors;
  /** Nombre d’étiquettes accepté par post-it. */
  limit?: number;
  canEdit: boolean;
  available: () => string[];
  update: (next: string[], expected: string[], accept?: () => void) => boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  showHeading?: boolean;
  pending?: boolean;
}) {
  const [input, setInput] = useState('');
  const [choices, setChoices] = useState<string[] | null>(null);
  const full = tags.length >= limit;
  const assigned = new Set(tags.map(stickyTagKey));
  const label = stickyTagLabel(input);
  const options = choices?.filter(choice => !assigned.has(stickyTagKey(choice)));

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || pending || full || !label || assigned.has(stickyTagKey(label))) return;
    update([...tags, label], tags, () => setInput(current => current === input ? '' : current));
  }

  if (!canEdit && !tags.length) return null;
  return <section className="sticky-tags" aria-label="Étiquettes de la note" aria-busy={pending || undefined}>
    {showHeading && <h3>Étiquettes</h3>}
    {!!tags.length && <ul aria-label="Étiquettes appliquées">{tags.map(tag => <li key={stickyTagKey(tag)} style={chipColors(colors?.get(stickyTagKey(tag)))}>
      <span>{tag}</span>{canEdit && <button type="button" aria-label={`Retirer l’étiquette ${tag}`} disabled={pending} onClick={() => update(tags.filter(value => value !== tag), tags)}><span aria-hidden="true">×</span></button>}
    </li>)}</ul>}
    {canEdit && <>
      <form className="sticky-tag-form" onSubmit={add}>
        <label>Nouvelle étiquette<input ref={inputRef} value={input} maxLength={newTagLength} disabled={full}
          onChange={event => setInput(event.currentTarget.value)}/></label>
        <button type="submit" className="button button-secondary" disabled={pending || full || !label || assigned.has(stickyTagKey(label))}>Ajouter</button>
      </form>
      {!!input.trim() && !label && <small>Utilisez au moins une lettre ou un chiffre.</small>}
      {full ? <small>Cette note a déjà {limit} étiquettes, le maximum.</small> : <>
        <button className="text-button sticky-tag-choices" type="button" aria-expanded={!!choices} onClick={() => setChoices(choices ? null : available())}>Étiquettes utilisées sur le tableau</button>
        {options && (options.length ? <label className="sticky-tag-reuse">Réutiliser une étiquette<select value="" disabled={pending} onChange={event => {
          const value = event.currentTarget.value;
          if (!pending && value) update([...tags, value], tags);
        }}><option value="">Choisir une étiquette</option>{options.map(choice => <option key={stickyTagKey(choice)}>{choice}</option>)}</select></label>
          : <small>Aucune autre étiquette à réutiliser.</small>)}
      </>}
    </>}
  </section>;
}
