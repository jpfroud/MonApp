import { useUnsavedWriting } from './unsaved-writing';
import { useState, type CSSProperties, type FormEvent, type RefObject } from 'react';
import { newTagLength, type TagColors } from './board-tags';
import { tagChipStyle } from './sticky-tag-badge';
import { stickyTagKey, stickyTagLabel, stickyTagLimit } from './sticky-tags';
import { t } from './i18n/text.ts';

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
  useUnsavedWriting(input, { brief: true });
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
  return <section className="sticky-tags" aria-label={t('Étiquettes du post-it')} aria-busy={pending || undefined}>
    {showHeading && <h3>{t('Étiquettes')}</h3>}
    {!!tags.length && <ul aria-label={t('Étiquettes appliquées')}>{tags.map(tag => <li key={stickyTagKey(tag)} style={chipColors(colors?.get(stickyTagKey(tag)))}>
      <span>{tag}</span>{canEdit && <button type="button" aria-label={t('Retirer l’étiquette {tag}', { tag })} disabled={pending} onClick={() => update(tags.filter(value => value !== tag), tags)}><span aria-hidden="true">×</span></button>}
    </li>)}</ul>}
    {canEdit && <>
      <form className="sticky-tag-form" onSubmit={add}>
        <label>{t('Nouvelle étiquette')}<input ref={inputRef} value={input} maxLength={newTagLength} disabled={full}
          onChange={event => setInput(event.currentTarget.value)}/></label>
        <button type="submit" className="button button-secondary" disabled={pending || full || !label || assigned.has(stickyTagKey(label))}>{t('Ajouter')}</button>
      </form>
      {!!input.trim() && !label && <small>{t('Utilisez au moins une lettre ou un chiffre.')}</small>}
      {full ? <small>{t('Ce post-it a déjà {limit} étiquettes, le maximum.', { limit })}</small> : <>
        <button className="text-button sticky-tag-choices" type="button" aria-expanded={!!choices} onClick={() => setChoices(choices ? null : available())}>{t('Étiquettes utilisées sur le tableau')}</button>
        {options && (options.length ? <label className="sticky-tag-reuse">{t('Réutiliser une étiquette')}<select value="" disabled={pending} onChange={event => {
          const value = event.currentTarget.value;
          if (!pending && value) update([...tags, value], tags);
        }}><option value="">{t('Choisir une étiquette')}</option>{options.map(choice => <option key={stickyTagKey(choice)}>{choice}</option>)}</select></label>
          : <small>{t('Aucune autre étiquette à réutiliser.')}</small>)}
      </>}
    </>}
  </section>;
}
