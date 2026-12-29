import { foldText as fold } from '../../server/fold-text.mjs';
import { giveWriting, lostWriting, useUnsavedWriting } from '../unsaved-writing';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Minus, MoreVertical, Pencil, Plus, SmilePlus, Trash2 } from 'lucide-react';
import type { BoardObject } from '../model';
import { boardTagChoices, boardTagLimit, newTagLength, type BoardTag } from '../board-tags';
import { gridColorName } from '../color-grid';
import { tagChipStyle } from '../sticky-tag-badge';
import TagChip from '../TagChip';
import { stickyTagKey, stickyTagLabel, stickyTagLength } from '../sticky-tags';
import { usePressAction } from '../use-press-action';
import { navigateChoiceGrid } from '../board-shell/grid-navigation';
import ColorPanel from './ColorPanel';
import { locale, t } from '../i18n/text.ts';

const icons = ['🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⭐', '🔥', '✅', '❓', '💡', '🚧', '🎯', '📌', '👍', '👎'];

/** L’icône ouvre le libellé enregistré : elle suit l’étiquette partout où son texte s’affiche. */
function splitIcon(tag: string) {
  const icon = icons.find(value => tag.startsWith(value + ' '));
  return { icon, text: icon ? tag.slice(icon.length + 1) : tag };
}
const joinIcon = (icon: string | undefined, text: string) => icon ? `${icon} ${text.trim()}` : text;

/** Icône, nom, couleur puis validation, dans cet ordre : la même ligne crée et modifie une étiquette. */
function TagForm({ focus = false, draft, colors, longest = newTagLength, label, adds = false, disabled, waiting = false, change, submit }: {
  /** Reprend le clavier en remplaçant une autre étape du panneau. */
  focus?: boolean;
  draft: TagDraft;
  /** Faux lorsque le serveur ne tient pas la liste des étiquettes. */
  colors: boolean;
  longest?: number;
  label: string;
  /** Formulaire d’une nouvelle étiquette ; sinon, d’une étiquette existante. */
  adds?: boolean;
  disabled: boolean;
  /** Demande en attente : rien ne se modifie plus, et le bouton garde le clavier pour qu’Échap agisse encore dans le panneau. */
  waiting?: boolean;
  change: (draft: TagDraft) => void;
  submit: () => void;
}) {
  const { icon, text, color } = draft;
  useUnsavedWriting(adds ? text : '', { brief: true });
  const submitLabel = adds ? t('Ajouter l’étiquette') : t('Enregistrer');
  const [picking, setPicking] = useState<'icon' | 'color'>();
  const field = useRef<HTMLInputElement>(null);
  const focusOnMount = useRef(focus);
  useEffect(() => { if (focusOnMount.current) field.current?.focus({ preventScroll: true }); }, []);
  const pick = (next: Partial<TagDraft>) => { change({ ...draft, ...next }); setPicking(undefined); field.current?.focus(); };
  const colorName = color && (gridColorName(color)?.toLocaleLowerCase(locale) ?? color);
  // Safari ne donne pas le clavier au bouton cliqué : le formulaire le reçoit alors, pour qu’Échap y ferme d’abord sa palette.
  return <div tabIndex={-1} {...(picking && { 'data-panel-step': '' })} onKeyDown={event => {
    if (event.key !== 'Escape' || !picking || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    pick({});
  }}>
    <form className={colors ? 'tag-picker__form--colors' : undefined} onSubmit={event => { event.preventDefault(); submit(); }}>
      <button type="button" className="tag-picker__icon" aria-label={icon ? t('Icône de l’étiquette : {icon}', { icon }) : t('Ajouter une icône')} title={t('Icône de l’étiquette')}
        aria-expanded={picking === 'icon'} onClick={() => setPicking(open => open === 'icon' ? undefined : 'icon')}>{icon ?? <SmilePlus size={17} aria-hidden="true"/>}</button>
      <input ref={field} data-autofocus type="text" aria-label={label} placeholder={label} autoComplete="off" readOnly={waiting}
        maxLength={Math.min(longest, stickyTagLength - (icon ? icon.length + 1 : 0))} value={text} onChange={event => change({ ...draft, text: event.currentTarget.value })}/>
      {colors && <button type="button" className="tag-picker__color" aria-label={colorName ? t('Couleur de l’étiquette : {color}', { color: colorName }) : t('Couleur de l’étiquette : aucune')} title={t('Couleur de l’étiquette')}
        aria-expanded={picking === 'color'} onClick={() => setPicking(open => open === 'color' ? undefined : 'color')}>
        <span style={{ background: tagChipStyle(color).fill }}/></button>}
      <button type="submit" className="tag-picker__create" aria-label={submitLabel} title={submitLabel} disabled={disabled} aria-disabled={waiting || undefined}>
        {adds ? <Plus size={17} aria-hidden="true"/> : <Check size={17} aria-hidden="true"/>}</button>
    </form>
    {picking === 'icon' && <div className="tag-picker__icons" role="group" aria-label={t('Icônes')} onKeyDown={navigateChoiceGrid}>
      {icons.map(value => <button key={value} type="button" aria-label={t('Icône {value}', { value })} aria-pressed={value === icon} onClick={() => pick({ icon: value })}>{value}</button>)}
      <button type="button" className="tag-picker__no-icon" aria-pressed={!icon} onClick={() => pick({ icon: undefined })}>{t('Sans icône')}</button>
    </div>}
    {picking === 'color' && <div className="tag-picker__palette" role="group" aria-label={t('Couleur de l’étiquette')}>
      <ColorPanel value={color ?? ''} automatic={{ label: t('Sans couleur'), none: true, active: !color, choose: () => pick({ color: undefined }) }}
        choose={value => pick({ color: value.slice(0, 7).toLowerCase() })}/>
    </div>}
  </div>;
}

type TagDraft = { icon?: string; text: string; color?: string };
const draftOf = ({ label, color }: BoardTag): TagDraft => ({ ...splitIcon(label), color });
function tagOf({ icon, text, color }: TagDraft): BoardTag | null {
  const label = stickyTagLabel(text.trim() ? joinIcon(icon, text) : '');
  return label === null ? null : { label, ...(color && { color }) };
}
function tagKeyOf(draft: TagDraft) {
  const tag = tagOf(draft);
  return tag && stickyTagKey(tag.label);
}

/** Étiquette à modifier sur tout le tableau, ou à supprimer si `next` vaut `null`. */
export type TagChange = {
  tag: BoardTag;
  next: BoardTag | null;
  done: () => void;
  refused: () => void;
};

/** Modification ou suppression d’une étiquette, pour tous les post-it du tableau. */
function TagEditor({ tag, removing, colors, close, save }: {
  tag: BoardTag;
  removing: boolean;
  colors: boolean;
  close: () => void;
  save: (change: TagChange) => () => void;
}) {
  const [draft, setDraft] = useState(() => draftOf(tag));
  // Demandée une seule fois : elle attend d’abord son tour, puis la réponse du tableau.
  const [waiting, setWaiting] = useState(false);
  const withdraw = useRef<() => void>(undefined);
  const next = tagOf(draft);
  const back = () => { if (waiting) withdraw.current?.(); close(); };
  const ask = (next: BoardTag | null) => {
    if (waiting) return;
    setWaiting(true);
    withdraw.current = save({ tag, next, done: close, refused: () => setWaiting(false) });
  };
  return <div className="tag-picker__editor" tabIndex={-1} data-panel-step="" aria-busy={waiting || undefined} onKeyDown={event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    back();
  }}>
    <div className="tag-picker__title"><button type="button" aria-label={t('Retour aux étiquettes')} title={t('Retour aux étiquettes')} onClick={back}><ArrowLeft size={16} aria-hidden="true"/></button>
      <strong>{removing ? t('Supprimer l’étiquette') : t('Modifier l’étiquette')}</strong></div>
    {removing ? <div role="alertdialog" aria-label={t('Supprimer l’étiquette {label}', { label: tag.label })}>
      <p className="tag-picker__hint">{t('Supprimer « {label} » de tous les post-it du tableau ?', { label: tag.label })}</p>
      <div className="tag-picker__confirm">
        <button type="button" className="button button-secondary" autoFocus onClick={back}>{t('Annuler')}</button>
        <button type="button" className="button button-danger" aria-disabled={waiting || undefined} onClick={() => ask(null)}>{t('Supprimer')}</button>
      </div>
    </div> : <>
      <TagForm focus draft={draft} colors={colors} longest={Math.max(newTagLength, splitIcon(tag.label).text.length)} label={t('Nom de l’étiquette')}
        disabled={!next} waiting={waiting} change={draft => { if (!waiting) setDraft(draft); }}
        submit={() => { if (next?.label === tag.label && next.color === tag.color) back(); else if (next) ask(next); }}/>
      <p className="tag-picker__hint">{t('Le changement s’applique à tous les post-it du tableau.')}</p>
    </>}
  </div>;
}

export type TaggedNote = { tags?: string[] };
export type TagPickerProps = {
  notes: readonly TaggedNote[];
  /** Étiquettes du tableau, avec leurs couleurs ; absentes si le serveur n’en tient pas la liste. */
  tags?: readonly BoardTag[];
  objects: readonly BoardObject[];
  /** Nombre d’étiquettes accepté par post-it. */
  limit: number;
  /** Un enregistrement de la sélection est en cours. */
  pending: boolean;
  error?: string;
  /** Étiquettes dont la demande n’a pas pu partir. */
  dropped: readonly string[];
  /** L’éditeur a été quitté alors que sa demande était déjà partie. */
  sent: boolean;
  /** Retient la sélection et la connexion de l’ouverture : une demande n’en vise pas d’autres. */
  open: () => void;
  /** Pose ou retire une étiquette ; `refused` : la demande a été refusée ou abandonnée. */
  apply: (tag: BoardTag, remove: boolean, refused?: () => void) => void;
  /** Rend de quoi renoncer à la demande : retirée si elle attend encore, signalée par `sent` sinon. Absent : la liste du tableau se consulte seulement. */
  save?: (change: TagChange) => () => void;
};

/** Étiquettes d’un ou de plusieurs post-it : chercher, créer, appliquer et retirer dans une même liste. */
export default function TagPicker({ notes, tags, objects, limit, pending, error, dropped, sent, open, apply, save }: TagPickerProps) {
  const [draft, setDraft] = useState<TagDraft>({ text: '' });
  const [recolored, setRecolored] = useState<string>();
  const [menu, setMenu] = useState<string>();
  const [managed, setManaged] = useState<{ tag: BoardTag; removing: boolean }>();
  const returning = useRef(false);
  /** Nom refusé que ce panneau n’a pas encore remis dans son champ. Fermé avant, avec le post-it par exemple, il le rend. */
  const refused = useRef<{ text?: string; closed?: true; place?: ReturnType<typeof lostWriting.guarded> }>({});
  useEffect(() => { refused.current.text = undefined; }, [draft]);
  useEffect(() => {
    const own = refused.current;
    own.closed = undefined;
    return () => {
      own.closed = true;
      if (own.text) giveWriting(own.text, own.place);
      own.text = undefined;
    };
  }, []);
  const press = usePressAction();
  useLayoutEffect(() => {
    open();
  // L’observation appartient à cette ouverture, pas aux rendus suivants.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const choices = useMemo(() => boardTagChoices(tags ?? [], objects), [tags, objects]);

  const colors = tags !== undefined && save !== undefined;
  const options = new Map(choices.map(tag => [stickyTagKey(tag.label), { tag, count: 0 }]));
  for (const note of notes) for (const label of note.tags ?? []) {
    const key = stickyTagKey(label);
    const entry = options.get(key);
    if (entry) entry.count++;
    else options.set(key, { tag: { label }, count: 1 });
  }
  const typed = tagOf(draft);
  const typedKey = tagKeyOf(draft);
  const query = fold(draft.text.trim());
  // Les étiquettes de la sélection d’abord, puis les autres, chacune par ordre alphabétique.
  const shown = Array.from(options).filter(([, { tag }]) => fold(tag.label).includes(query))
    .sort(([, left], [, right]) => Number(right.count > 0) - Number(left.count > 0)).slice(0, boardTagLimit);
  const full = (key: string) => notes.some(note => (note.tags?.length ?? 0) >= limit && !note.tags?.some(label => stickyTagKey(label) === key));
  const several = notes.length > 1;
  const created = typed && typedKey && !options.has(typedKey) ? typed : undefined;
  const boardFull = colors && tags.length >= boardTagLimit;
  const refusesCreation = boardFull || created !== undefined && full(stickyTagKey(created.label));

  function submit() {
    if (!typed || !typedKey) return;
    const option = options.get(typedKey);
    if (!option && refusesCreation) return;
    const recolors = colors && option && typed.color && typed.color !== option.tag.color;
    setRecolored(recolors ? option.tag.label : undefined);
    setDraft({ text: '' });
    const place = lostWriting.guarded();
    // Un refus rend le nom saisi, sauf si le suivant est déjà en cours de frappe.
    apply(recolors ? { ...option.tag, color: typed.color } : option?.tag ?? typed, false, () => {
      if (refused.current.closed) return giveWriting(typed.label, place);
      refused.current.text = typed.label;
      refused.current.place = place;
      setRecolored(undefined);
      setDraft(current => current.text ? current : { ...draft });
    });
  }

  function manage(tag: BoardTag, removing: boolean) {
    returning.current = true;
    setMenu(undefined);
    setManaged({ tag, removing });
  }

  if (managed && save) return <section className="tag-picker" aria-label={t('Étiquettes du tableau')}>
    <TagEditor tag={managed.tag} removing={managed.removing} colors={colors} save={save}
      close={() => setManaged(current => current === managed ? undefined : current)}/>
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;

  return <section className="tag-picker" aria-label={several ? t('Étiquettes de la sélection') : t('Étiquettes du post-it')} aria-busy={pending || undefined}>
    <TagForm focus={returning.current} draft={draft} colors={colors} label={t('Nouvelle étiquette')} adds
      disabled={!typed || created !== undefined && refusesCreation} change={setDraft} submit={submit}/>
    {(shown.length > 0 || created) && <div className="tag-picker__list" role="group" aria-label={t('Étiquettes')} onKeyDown={navigateChoiceGrid}>
      {created && <button type="button" className="tag-picker__option tag-picker__option--create" aria-disabled={refusesCreation || undefined}
        aria-label={t('Créer « {label} »', { label: created.label })} {...press(submit, refusesCreation)}>
        <Plus size={15} aria-hidden="true"/><span>{t('Créer')}</span><TagChip tag={created}/></button>}
      {shown.map(([key, { tag, count }]) => {
        const state = count === notes.length ? true : count ? 'mixed' : false;
        const refused = !stickyTagLabel(tag.label) || state !== true && full(key);
        const opened = menu === key;
        return <div key={key} className="tag-picker__row" {...(opened && { 'data-panel-step': '' })} onKeyDown={event => {
          if (event.key !== 'Escape' || !opened) return;
          event.preventDefault();
          event.stopPropagation();
          setMenu(undefined);
          event.currentTarget.querySelector<HTMLElement>('.tag-picker__more')?.focus();
        }}><button type="button" className="tag-picker__option" aria-pressed={state} aria-disabled={refused || undefined} aria-label={tag.label}
          title={state === true ? t('Retirer l’étiquette {label}', { label: tag.label }) : t('Appliquer l’étiquette {label}', { label: tag.label })} {...press(() => apply(tag, count === notes.length), refused)}>
          <TagChip tag={tag}/>{several && count > 0 && <small>{count}/{notes.length}</small>}
          {state === true ? <><Check size={16} aria-hidden="true"/><Minus className="tag-picker__remove" size={16} aria-hidden="true"/></>
            : state === 'mixed' ? <Minus size={16} aria-hidden="true"/> : null}
        </button>
          {save && <button type="button" className="tag-picker__more" aria-label={t('Modifier ou supprimer l’étiquette {label}', { label: tag.label })} title={t('Modifier ou supprimer')}
            aria-expanded={opened} onClick={() => setMenu(opened ? undefined : key)}><MoreVertical size={15} aria-hidden="true"/></button>}
          {opened && <div className="tag-picker__menu" role="group" aria-label={t('Actions sur l’étiquette {label}', { label: tag.label })}>
            <button type="button" autoFocus onClick={() => manage(tag, false)}><Pencil size={14} aria-hidden="true"/>{t('Modifier')}</button>
            <button type="button" className="tag-picker__delete" onClick={() => manage(tag, true)}><Trash2 size={14} aria-hidden="true"/>{t('Supprimer')}</button>
          </div>}</div>;
      })}
    </div>}
    {!shown.length && !created && <p className="tag-picker__hint">{draft.text.trim() && !typed ? t('Utilisez au moins une lettre ou un chiffre.')
      : t('Aucune étiquette pour l’instant.')}</p>}
    {notes.some(note => (note.tags?.length ?? 0) >= limit)
      && <p className="tag-picker__hint">{several ? t('Un post-it a déjà {limit} étiquettes, le maximum.', { limit }) : t('Ce post-it a déjà {limit} étiquettes, le maximum.', { limit })}</p>}
    {boardFull && <p className="tag-picker__hint">{t('Le tableau a déjà {limit} étiquettes, le maximum. Supprimez-en une pour en créer une autre.', { limit: boardTagLimit })}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {recolored && <p className="tag-picker__hint" role="status">{t('« {label} » existait déjà\u00a0: sa couleur a changé sur tout le tableau.', { label: recolored })}</p>}
    {sent && <p className="tag-picker__hint" role="status">{t('Le changement était déjà envoyé. Le bouton Annuler du tableau le défait.')}</p>}
    {dropped.length > 0 && <p className="form-error" role="alert">{t('Non enregistré : {names}. Réessayez.', { names: dropped.join(', ') })}</p>}
  </section>;
}
