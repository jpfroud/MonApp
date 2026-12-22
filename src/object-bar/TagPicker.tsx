import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Minus, MoreVertical, Plus, SmilePlus, Tag, Trash2 } from 'lucide-react';
import { stickyTagKey, stickyTagLabel, stickyTagLength, stickyTagLimit } from '../sticky-tags';
import { usePressAction } from '../use-press-action';
import { navigateChoiceGrid } from '../board-shell/grid-navigation';

const icons = ['🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⭐', '🔥', '✅', '❓', '💡', '🚧', '🎯', '📌', '👍', '👎'];

/** L’icône ouvre le libellé enregistré : elle suit l’étiquette partout où son texte s’affiche. */
function splitIcon(tag: string) {
  const icon = icons.find(value => tag.startsWith(value + ' '));
  return { icon, text: icon ? tag.slice(icon.length + 1) : tag };
}
const joinIcon = (icon: string | undefined, text: string) => icon ? `${icon} ${text.trim()}` : text;

function TagName({ focus = false, icon, text, label, submitLabel, disabled, error, choose, type, submit }: {
  /** Reprend le clavier en remplaçant une autre étape du panneau. */
  focus?: boolean;
  icon?: string;
  text: string;
  label: string;
  submitLabel: string;
  disabled: boolean;
  error?: boolean;
  choose: (icon?: string) => void;
  type: (text: string) => void;
  submit: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const focusOnMount = useRef(focus);
  useEffect(() => { if (focusOnMount.current) field.current?.focus({ preventScroll: true }); }, []);
  const pick = (value?: string) => { choose(value); setPicking(false); field.current?.focus(); };
  return <div {...(picking && { 'data-panel-step': '' })} onKeyDown={event => {
    if (event.key !== 'Escape' || !picking) return;
    event.preventDefault();
    event.stopPropagation();
    pick(icon);
  }}>
    <form onSubmit={event => { event.preventDefault(); submit(); }}>
      <button type="button" className="tag-picker__icon" aria-label={icon ? `Icône de l’étiquette : ${icon}` : 'Ajouter une icône'} title="Icône de l’étiquette"
        aria-expanded={picking} onClick={() => setPicking(open => !open)}>{icon ?? <SmilePlus size={17} aria-hidden="true"/>}</button>
      <input ref={field} data-autofocus type="text" aria-label={label} placeholder={label} autoComplete="off" aria-invalid={error || undefined}
        maxLength={stickyTagLength - (icon ? icon.length + 1 : 0)} value={text} onChange={event => type(event.currentTarget.value)}/>
      <button type="submit" className="tag-picker__create" aria-label={submitLabel} title={submitLabel} disabled={disabled}>
        {submitLabel === 'Enregistrer' ? <Check size={17} aria-hidden="true"/> : <Plus size={17} aria-hidden="true"/>}</button>
    </form>
    {picking && <div className="tag-picker__icons" role="group" aria-label="Icônes" onKeyDown={navigateChoiceGrid}>
      {icons.map(value => <button key={value} type="button" aria-label={`Icône ${value}`} aria-pressed={value === icon} onClick={() => pick(value)}>{value}</button>)}
      <button type="button" className="tag-picker__no-icon" aria-pressed={!icon} onClick={() => pick(undefined)}>Sans icône</button>
    </div>}
  </div>;
}

/** Nom et suppression d’une étiquette, pour toutes les notes du tableau. */
function TagEditor({ tag, pending, back, save }: {
  tag: string;
  pending: boolean;
  back: () => void;
  save: (next: string | null) => void;
}) {
  const before = splitIcon(tag);
  const [icon, setIcon] = useState(before.icon);
  const [text, setText] = useState(before.text);
  const [confirming, setConfirming] = useState(false);
  const label = stickyTagLabel(joinIcon(icon, text));
  return <div className="tag-picker__editor" data-panel-step="" onKeyDown={event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    back();
  }}>
    <div className="tag-picker__title"><button type="button" aria-label="Retour aux étiquettes" title="Retour aux étiquettes" onClick={back}><ArrowLeft size={16} aria-hidden="true"/></button>
      <strong>Modifier l’étiquette</strong></div>
    {confirming ? <div role="alertdialog" aria-label={`Supprimer l’étiquette ${tag}`}>
      <p className="tag-picker__hint">Supprimer « {tag} » de tous les post-it du tableau ?</p>
      <div className="tag-picker__confirm">
        <button type="button" className="button button-secondary" autoFocus onClick={() => setConfirming(false)}>Annuler</button>
        <button type="button" className="button button-danger" disabled={pending} onClick={() => save(null)}>Supprimer</button>
      </div>
    </div> : <>
      <TagName focus icon={icon} text={text} label="Nom de l’étiquette" submitLabel="Enregistrer" disabled={pending || !label} choose={setIcon} type={setText}
        submit={() => { if (label === tag) back(); else if (label && !pending) save(label); }}/>
      <p className="tag-picker__hint">Le changement s’applique à tous les post-it du tableau.</p>
      <button type="button" className="tag-picker__option tag-picker__delete" onClick={() => setConfirming(true)}>
        <Trash2 size={15} aria-hidden="true"/><span>Supprimer du tableau</span></button>
    </>}
  </div>;
}

const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');

/** Étiquettes d’un ou de plusieurs post-it : chercher, créer, appliquer et retirer dans une même liste. */
export default function TagPicker({ notes, available, pending, error, open, close, change, changeEverywhere }: {
  notes: readonly { tags?: string[] }[];
  /** Étiquettes déjà utilisées sur le tableau, lues à l’ouverture. */
  available: () => string[];
  pending: boolean;
  error?: string;
  /** Observe la sélection à l’ouverture : une modification concurrente sera refusée plutôt qu’écrasée. */
  open: () => void;
  close: () => void;
  change: (label: string, remove: boolean, accept?: () => void) => boolean;
  /** Renomme une étiquette sur tout le tableau, ou la supprime si `next` vaut `null`. */
  changeEverywhere: (label: string, next: string | null, accept: () => void) => boolean;
}) {
  const [icon, setIcon] = useState<string>();
  const [text, setText] = useState('');
  const [managed, setManaged] = useState<string>();
  const returning = useRef(false);
  const [known, setKnown] = useState(available);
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
  const input = text.trim() ? joinIcon(icon, text) : '';
  const label = stickyTagLabel(input);
  const query = fold(text.trim());
  const shown = Array.from(options).filter(([, option]) => fold(option.label).includes(query));
  const full = (key: string) => notes.some(note => (note.tags?.length ?? 0) >= stickyTagLimit && !note.tags?.some(tag => stickyTagKey(tag) === key));
  const several = notes.length > 1;
  const created = label && !options.has(stickyTagKey(label)) ? label : undefined;

  function toggle(key: string, tag: string, count: number) {
    const remove = count === notes.length;
    if (pending || !stickyTagLabel(tag) || !remove && full(key)) return;
    change(tag, remove, () => {
      if (stickyTagKey(input) === key) clear();
    });
  }

  function clear() {
    setIcon(undefined);
    setText('');
  }

  function submit() {
    if (!label) return;
    const key = stickyTagKey(label);
    const option = options.get(key);
    if (option?.count === notes.length) clear();
    else toggle(key, option?.label ?? label, option?.count ?? 0);
  }

  function saveEverywhere(tag: string, next: string | null) {
    changeEverywhere(tag, next, () => {
      setKnown(current => [...new Map(current.flatMap(value => stickyTagKey(value) !== stickyTagKey(tag) ? [value] : next ? [next] : [])
        .map(value => [stickyTagKey(value), value])).values()]);
      setManaged(undefined);
    });
  }

  if (managed !== undefined) return <section className="tag-picker" aria-label="Étiquettes du tableau" aria-busy={pending || undefined}>
    <TagEditor key={managed} tag={managed} pending={pending} back={() => setManaged(undefined)} save={next => saveEverywhere(managed, next)}/>
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;

  return <section className="tag-picker" aria-label={several ? 'Étiquettes de la sélection' : 'Étiquettes de la note'} aria-busy={pending || undefined}>
    <TagName focus={returning.current} icon={icon} text={text} label="Nouvelle étiquette" submitLabel="Ajouter l’étiquette" disabled={!label} choose={setIcon} type={setText} submit={submit}/>
    {(shown.length > 0 || created) && <div className="tag-picker__list" role="group" aria-label="Étiquettes" onKeyDown={navigateChoiceGrid}>
      {created && <button type="button" className="tag-picker__option" aria-disabled={full(stickyTagKey(created)) || undefined}
        {...press(submit, pending || full(stickyTagKey(created)))}>
        <Plus size={15} aria-hidden="true"/><span>Créer « {created} »</span></button>}
      {shown.map(([key, { label: tag, count }]) => {
        const state = count === notes.length ? true : count ? 'mixed' : false;
        const refused = !stickyTagLabel(tag) || state !== true && full(key);
        const { icon: tagIcon, text: tagText } = splitIcon(tag);
        return <div key={key} className="tag-picker__row"><button type="button" className="tag-picker__option" aria-pressed={state} aria-disabled={refused || undefined} aria-label={tag}
          title={state === true ? `Retirer l’étiquette ${tag}` : `Appliquer l’étiquette ${tag}`} {...press(() => toggle(key, tag, count), refused)}>
          {tagIcon ? <span aria-hidden="true">{tagIcon}</span> : <Tag size={14} aria-hidden="true"/>}<span>{tagText}{several && count > 0 && <small> · {count}/{notes.length}</small>}</span>
          {state === true ? <Check size={16} aria-hidden="true"/> : state === 'mixed' ? <Minus size={16} aria-hidden="true"/> : null}
        </button>
          <button type="button" className="tag-picker__more" aria-label={`Modifier ou supprimer l’étiquette ${tag}`} title="Modifier ou supprimer"
            onClick={() => { returning.current = true; setManaged(tag); }}><MoreVertical size={15} aria-hidden="true"/></button></div>;
      })}
    </div>}
    {!shown.length && !created && <p className="tag-picker__hint">{input.trim() && !label ? 'Utilisez au moins une lettre ou un chiffre.'
      : 'Aucune étiquette pour l’instant.'}</p>}
    {applied > 0 && notes.some(note => (note.tags?.length ?? 0) >= stickyTagLimit)
      && <p className="tag-picker__hint">{several ? 'Un post-it' : 'Ce post-it'} a déjà {stickyTagLimit} étiquettes, le maximum.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
