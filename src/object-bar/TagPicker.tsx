import { useEffect, useState } from 'react';
import { Check, Minus, Plus, Tag } from 'lucide-react';
import { stickyTagKey, stickyTagLabel, stickyTagLength, stickyTagLimit } from '../sticky-tags';
import { usePressAction } from '../use-press-action';
import { navigateChoiceGrid } from '../board-shell/grid-navigation';

const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');

/** Étiquettes d’un ou de plusieurs post-it : chercher, créer, appliquer et retirer dans une même liste. */
export default function TagPicker({ notes, available, pending, error, open, close, change }: {
  notes: readonly { tags?: string[] }[];
  /** Étiquettes déjà utilisées sur le tableau, lues à l’ouverture. */
  available: () => string[];
  pending: boolean;
  error?: string;
  /** Observe la sélection à l’ouverture : une modification concurrente sera refusée plutôt qu’écrasée. */
  open: () => void;
  close: () => void;
  change: (label: string, remove: boolean, accept?: () => void) => boolean;
}) {
  const [input, setInput] = useState('');
  const [known] = useState(available);
  const press = usePressAction();
  useEffect(() => {
    open();
    return close;
  // L’observation appartient à cette ouverture, pas aux rendus suivants.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const options = new Map<string, { label: string; count: number }>();
  for (const note of notes) for (const tag of note.tags ?? []) {
    const key = stickyTagKey(tag);
    const entry = options.get(key);
    if (entry) entry.count++;
    else options.set(key, { label: tag, count: 1 });
  }
  const applied = options.size;
  for (const tag of known) if (!options.has(stickyTagKey(tag))) options.set(stickyTagKey(tag), { label: tag, count: 0 });
  const label = stickyTagLabel(input);
  const query = fold(input.trim());
  const shown = Array.from(options).filter(([, option]) => fold(option.label).includes(query));
  const full = (key: string) => notes.some(note => (note.tags?.length ?? 0) >= stickyTagLimit && !note.tags?.some(tag => stickyTagKey(tag) === key));
  const several = notes.length > 1;
  const created = label && !options.has(stickyTagKey(label)) ? label : undefined;

  function toggle(key: string, tag: string, count: number) {
    const remove = count === notes.length;
    if (pending || !stickyTagLabel(tag) || !remove && full(key)) return;
    change(tag, remove, () => setInput(current => stickyTagKey(current) === key ? '' : current));
  }

  function submit() {
    if (!label) return;
    const key = stickyTagKey(label);
    const option = options.get(key);
    if (option?.count === notes.length) setInput('');
    else toggle(key, option?.label ?? label, option?.count ?? 0);
  }

  return <section className="tag-picker" aria-label={several ? 'Étiquettes de la sélection' : 'Étiquettes de la note'} aria-busy={pending || undefined}>
    <form onSubmit={event => { event.preventDefault(); submit(); }}>
      <input data-autofocus type="text" aria-label="Nouvelle étiquette" placeholder="Ajouter une étiquette" autoComplete="off"
        maxLength={stickyTagLength} value={input} onChange={event => setInput(event.currentTarget.value)}/>
      <button type="submit" className="tag-picker__create" aria-label="Ajouter l’étiquette" title="Ajouter l’étiquette"
        disabled={!label}><Plus size={17} aria-hidden="true"/></button>
    </form>
    {(shown.length > 0 || created) && <div className="tag-picker__list" role="group" aria-label="Étiquettes" onKeyDown={navigateChoiceGrid}>
      {created && <button type="button" className="tag-picker__option" {...press(submit, pending || full(stickyTagKey(created)))}>
        <Plus size={15} aria-hidden="true"/><span>Créer « {created} »</span></button>}
      {shown.map(([key, { label: tag, count }]) => {
        const state = count === notes.length ? true : count ? 'mixed' : false;
        const refused = !stickyTagLabel(tag) || state !== true && full(key);
        return <button key={key} type="button" className="tag-picker__option" aria-pressed={state} aria-disabled={refused || undefined} aria-label={tag}
          title={state === true ? `Retirer l’étiquette ${tag}` : `Appliquer l’étiquette ${tag}`} {...press(() => toggle(key, tag, count), refused)}>
          <Tag size={14} aria-hidden="true"/><span>{tag}{several && count > 0 && <small> · {count}/{notes.length}</small>}</span>
          {state === true ? <Check size={16} aria-hidden="true"/> : state === 'mixed' ? <Minus size={16} aria-hidden="true"/> : null}
        </button>;
      })}
    </div>}
    {!shown.length && !created && <p className="tag-picker__hint">{input.trim() && !label ? 'Utilisez au moins une lettre ou un chiffre.'
      : 'Aucune étiquette pour l’instant.'}</p>}
    {applied > 0 && notes.some(note => (note.tags?.length ?? 0) >= stickyTagLimit)
      && <p className="tag-picker__hint">{several ? 'Un post-it' : 'Ce post-it'} a déjà {stickyTagLimit} étiquettes, le maximum.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
