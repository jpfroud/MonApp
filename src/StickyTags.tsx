import { useState, type FormEvent, type RefObject } from 'react';
import { stickyTagKey, stickyTagLabel, stickyTagLength, stickyTagLimit } from './sticky-tags';

export default function StickyTags({ tags, canEdit, available, update, inputRef, showHeading = true, pending = false }: {
  tags: string[];
  canEdit: boolean;
  available: () => string[];
  update: (next: string[], expected: string[], accept?: () => void) => boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  showHeading?: boolean;
  pending?: boolean;
}) {
  const [input, setInput] = useState('');
  const [choices, setChoices] = useState<string[] | null>(null);
  const full = tags.length >= stickyTagLimit;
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
    {!!tags.length && <ul aria-label="Étiquettes appliquées">{tags.map(tag => <li key={stickyTagKey(tag)}>
      <span>{tag}</span>{canEdit && <button type="button" aria-label={`Retirer l’étiquette ${tag}`} disabled={pending} onClick={() => update(tags.filter(value => value !== tag), tags)}><span aria-hidden="true">×</span></button>}
    </li>)}</ul>}
    {canEdit && <>
      <form className="sticky-tag-form" onSubmit={add}>
        <label>Nouvelle étiquette<input ref={inputRef} value={input} maxLength={stickyTagLength} disabled={full}
          onChange={event => setInput(event.currentTarget.value)}/></label>
        <button type="submit" className="button button-secondary" disabled={pending || full || !label || assigned.has(stickyTagKey(label))}>Ajouter</button>
      </form>
      {!!input.trim() && !label && <small>Utilisez au moins une lettre ou un chiffre.</small>}
      {full ? <small>Cette note a déjà huit étiquettes.</small> : <>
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

export function StickySelectionTags({ notes, pending, available, change, inputRef }: {
  notes: readonly { tags?: string[] }[];
  pending: boolean;
  available: () => string[];
  change: (label: string, remove: boolean, accept?: () => void) => boolean;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const [input, setInput] = useState('');
  const [showChoices, setShowChoices] = useState(false);
  const counts = new Map<string, { label: string; count: number }>();
  for (const note of notes) {
    for (const tag of note.tags ?? []) {
      const key = stickyTagKey(tag);
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { label: tag, count: 1 });
    }
  }
  const needsTag = (tag: string) => counts.get(stickyTagKey(tag))?.count !== notes.length;
  const fits = (tag: string) => notes.every(note => (note.tags?.length ?? 0) < stickyTagLimit
    || note.tags?.some(value => stickyTagKey(value) === stickyTagKey(tag)));
  const canAdd = (tag: string | null): tag is string => !pending && !!tag && needsTag(tag) && fits(tag);
  const label = stickyTagLabel(input);
  const reuse = showChoices ? available().filter(tag => stickyTagLabel(tag) && needsTag(tag)) : [];

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canAdd(label)) change(label, false, () => setInput(current => current === input ? '' : current));
  }

  return <section className="sticky-tags sticky-selection-tags" aria-label="Étiquettes de la sélection" aria-busy={pending}>
    <p>{notes.length} post-it sélectionnés</p>
    {!!counts.size && <ul aria-label="Étiquettes appliquées">{Array.from(counts, ([key, { label: tag, count }]) => <li key={key}>
      <span>{tag} · {count}/{notes.length}</span>
      <button type="button" aria-label={`Retirer l’étiquette ${tag} de la sélection`}
        aria-disabled={pending || !stickyTagLabel(tag)} title={!stickyTagLabel(tag) ? 'Étiquette ancienne à retirer individuellement' : undefined}
        onClick={() => { if (!pending && stickyTagLabel(tag)) change(tag, true); }}><span aria-hidden="true">×</span></button>
    </li>)}</ul>}
    <form className="sticky-tag-form" onSubmit={add}>
      <label>Nouvelle étiquette<input ref={inputRef} value={input} maxLength={stickyTagLength}
        onChange={event => setInput(event.currentTarget.value)}/></label>
      <button type="submit" className="button button-secondary" aria-disabled={!canAdd(label)}>Ajouter à la sélection</button>
    </form>
    {!!input.trim() && !label && <small>Utilisez au moins une lettre ou un chiffre.</small>}
    {label && !fits(label) && <small>Au moins un post-it a déjà huit étiquettes. Retirez-en une avant d’ajouter celle-ci.</small>}
    <button className="text-button sticky-tag-choices" type="button" aria-expanded={showChoices}
      onClick={() => setShowChoices(value => !value)}>Étiquettes utilisées sur le tableau</button>
    {showChoices && (reuse.length ? <label className="sticky-tag-reuse">Réutiliser une étiquette<select value="" aria-disabled={pending} onChange={event => {
      const value = event.currentTarget.value;
      if (canAdd(value)) change(value, false);
    }}><option value="">Choisir une étiquette</option>{reuse.map(tag => <option key={stickyTagKey(tag)} disabled={!fits(tag)}>{tag}</option>)}</select></label>
      : <small>Aucune autre étiquette à réutiliser.</small>)}
    {pending && <small role="status">Enregistrement des étiquettes…</small>}
  </section>;
}
