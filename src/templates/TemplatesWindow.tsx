import { isTouchScreen } from '../use-compact-board';
import { useUnsavedWriting } from '../unsaved-writing';
import { EllipsisVertical, LayoutTemplate, PencilLine, Star, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import BoardContextMenu from '../BoardContextMenu';
import { navigateByPlace } from '../board-shell/grid-navigation';
import PanelSearch, { matchesSearch } from '../board-shell/PanelSearch';
import { Dialog } from '../ui';
import TemplateFields, { readTemplateFields } from './TemplateFields';
import { categories as allCategories, categoryGroups, drawTemplate, inCategory, isGone, listTemplates, markTemplate, removeTemplate, templateMessage, updateTemplate, type BoardTemplate, type TemplateList } from './template-data';
import './templates.css';
import { plural, t } from '../i18n/text.ts';

type Shelf = { id: string; name: string; templates: BoardTemplate[] };

/** Le dessin se charge quand la vignette approche de l’écran. */
function Drawing({ accountId, template }: { accountId: string; template: BoardTemplate }) {
  const frame = useRef<HTMLSpanElement>(null);
  const [image, setImage] = useState<string | null>();
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let shown = true;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      drawTemplate(accountId, template).then(url => { if (shown) setImage(url ?? null); }, () => { if (shown) setImage(null); });
    }, { rootMargin: '120px' });
    observer.observe(element);
    return () => { shown = false; observer.disconnect(); };
  }, [accountId, template]);
  return <span ref={frame} className="template-card__art" aria-hidden="true" data-category={template.category} data-loading={image === undefined || undefined}>
    {image ? <img alt="" src={image} draggable={false}/> : image === null && <LayoutTemplate size={26}/>}
  </span>;
}

function EditTemplate({ accountId, template, saved, close }: { accountId: string; template: BoardTemplate; saved: (template?: BoardTemplate) => void; close: () => void }) {
  const writing = useUnsavedWriting('');
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const details = readTemplateFields(event.currentTarget);
    if (busy || !details.name) return;
    setBusy(true);
    setError('');
    try {
      const next = await updateTemplate(accountId, template.id, details, new AbortController().signal);
      writing.done();
      saved(next);
    }
    catch (failure) {
      if (isGone(failure)) { saved(); return; }
      setError(templateMessage(failure));
      setBusy(false);
    }
  }
  return <Dialog writing={writing} title={t('Modifier le modèle')} initialFocus={field} dismissible={!busy} onClose={close}>
    <form className="stack-form" onInput={writing.watch} onSubmit={save}>
      <TemplateFields field={field} values={template} busy={busy}/>
      <p className="field-hint">{t('Le contenu du modèle ne change pas. Pour le renouveler, publiez de nouveau le tableau.')}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={() => { writing.done(); close(); }}>{t('Annuler')}</button>
        <button className="button button-primary" disabled={busy}>{busy ? t('Enregistrement…') : t('Enregistrer')}</button></div>
    </form>
  </Dialog>;
}

function RemoveTemplate({ accountId, template, removed, close }: { accountId: string; template: BoardTemplate; removed: () => void; close: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function remove() {
    setBusy(true);
    setError('');
    try { await removeTemplate(accountId, template.id, new AbortController().signal); }
    catch (failure) {
      if (!isGone(failure)) { setError(templateMessage(failure)); setBusy(false); return; }
    }
    removed();
  }
  return <Dialog title={t('Retirer le modèle')} initialFocus={cancel} dismissible={!busy} onClose={close}>
    <p>{template.scope === 'space' ? t('« {name} » disparaît pour tous les membres de l’espace. Les tableaux créés avec lui restent.', { name: template.name })
      : t('« {name} » disparaît de vos modèles. Les tableaux créés avec lui restent.', { name: template.name })}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={busy} onClick={close}>{t('Annuler')}</button>
      <button type="button" className="button button-danger" disabled={busy} onClick={() => void remove()}>{busy ? t('Retrait…') : t('Retirer')}</button></div>
  </Dialog>;
}

/** Une même fenêtre depuis l’accueil, la création d’un tableau et la barre d’outils : seul change ce que fait le choix d’un modèle. */
export default function TemplatesWindow({ accountId, hint, restoreFocus, choose, close }: {
  accountId: string;
  /** Ce que fait un clic sur un modèle. */
  hint: string;
  restoreFocus?: HTMLElement | null;
  choose: (template: BoardTemplate) => void;
  close: () => void;
}) {
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [list, setList] = useState<TemplateList>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [failure, setFailure] = useState('');
  const [query, setQuery] = useState('');
  const [shelf, setShelf] = useState('all');
  const [announcement, setAnnouncement] = useState('');
  const [menu, setMenu] = useState<{ template: BoardTemplate; anchor: HTMLButtonElement }>();
  const [dialog, setDialog] = useState<{ kind: 'edit' | 'remove'; template: BoardTemplate; anchor: HTMLButtonElement }>();
  const marking = useRef(new Set<string>());
  /** Où va le clavier une fois la page à jour et la fenêtre du dessus refermée. */
  const refocus = useRef<() => void>(undefined);
  useEffect(() => {
    if (dialog) return;
    refocus.current?.();
    refocus.current = undefined;
  });

  useEffect(() => {
    const reading = new AbortController();
    setError('');
    listTemplates(accountId, reading.signal).then(answer => { if (!reading.signal.aborted) setList(answer); },
      reason => { if (!reading.signal.aborted) setError(templateMessage(reason)); });
    return () => reading.abort();
  }, [accountId, attempt]);

  // Un autre rayon ou une autre recherche se lit depuis le début.
  useEffect(() => { results.current?.scrollTo(0, 0); }, [shelf, query]);

  const { shelves, groups } = useMemo(() => {
    const { templates = [], spaces = [], favorites = [] } = list ?? {};
    const known = new Map(templates.map(template => [template.id, template]));
    const all: Shelf[] = [
      { id: 'favorites', name: t('Favoris'), templates: favorites.flatMap(id => known.get(id) ?? []) },
      { id: 'mine', name: t('Mes modèles'), templates: templates.filter(({ scope }) => scope === 'mine') },
      ...spaces.map(({ id, name }) => ({ id: `space-${id}`, name, templates: templates.filter(({ organizationId }) => organizationId === id) })),
      { id: 'canevif', name: 'Canevif', templates: templates.filter(({ scope }) => scope === 'canevif') },
    ];
    return { shelves: all.filter(entry => entry.templates.length),
      groups: categoryGroups.map(group => ({ ...group, categories: group.categories.filter(({ id }) => templates.some(template => inCategory(template, id))) })).filter(({ categories }) => categories.length) };
  }, [list]);
  const categories = groups.flatMap(group => group.categories);
  // Le dernier modèle d’un rayon vient de partir : le rayon aussi.
  const current = shelf === 'all' || [...shelves, ...categories].some(({ id }) => id === shelf) ? shelf : 'all';
  const words = (template: BoardTemplate) => `${template.name} ${template.description} ${template.keywords ?? ''} ${allCategories.filter(({ id }) => inCategory(template, id)).map(({ name, goal }) => `${name} ${goal}`).join(' ')}`;
  const seen = new Set<string>();
  // Un favori se montre une fois : dans « Favoris », puis plus dans son propre rayon.
  const chosen = categories.find(({ id }) => id === current);
  // Les modèles de Canevif se lisent par but ; dans une catégorie ou une recherche, ils tiennent en une section, les plus proches d’abord :
  // ceux dont c’est la première catégorie ; ceux dont le nom répond, puis les mots voisins, puis le reste.
  const rank = ({ category, name, otherNames = '', keywords = '' }: BoardTemplate) => {
    if (chosen) return category === chosen.id ? 0 : 1;
    return matchesSearch(`${name} ${otherNames}`, query) ? 0 : matchesSearch(`${name} ${otherNames} ${keywords}`, query) ? 1 : 2;
  };
  const closest = (templates: BoardTemplate[]) => [...templates].sort((a, b) => rank(a) - rank(b));
  const sections: Shelf[] = shelves.filter(({ id }) => current === 'all' || current === id || chosen).flatMap(entry => entry.id !== 'canevif' ? [entry]
    : chosen ? [{ ...entry, name: chosen.goal, templates: closest(entry.templates) }]
      : query.trim() ? [{ ...entry, templates: closest(entry.templates) }]
        : allCategories.map(({ id, goal }) => ({ id: `goal-${id}`, name: goal, templates: entry.templates.filter(({ category }) => category === id) })));
  const shown = sections.map(entry => ({ ...entry,
    templates: entry.templates.filter(template => (!chosen || inCategory(template, chosen.id)) && matchesSearch(words(template), query)
      && !seen.has(template.id) && Boolean(seen.add(template.id))) })).filter(({ templates }) => templates.length);
  const found = shown.reduce((total, entry) => total + entry.templates.length, 0);
  const favorites = new Set(list?.favorites);

  const cards = () => [...results.current?.querySelectorAll<HTMLButtonElement>('[data-template]') ?? []];
  async function mark(template: BoardTemplate, favorite: boolean) {
    if (marking.current.has(template.id)) return;
    marking.current.add(template.id);
    setFailure('');
    const change = (kept: boolean) => setList(previous => previous && ({ ...previous,
      favorites: [...(kept ? [template.id] : []), ...previous.favorites.filter(id => id !== template.id)] }));
    change(favorite);
    // La vignette change de rayon : le clavier la suit.
    // Sortie du rayon « Favoris », elle laisse la place à sa voisine.
    const index = cards().findIndex(card => card.dataset.template === template.id);
    const follow = () => (results.current?.querySelector<HTMLButtonElement>(`[data-star="${CSS.escape(template.id)}"]`) ?? cards()[Math.max(0, index - 1)] ?? search.current)?.focus({ preventScroll: true });
    refocus.current = follow;
    try { await markTemplate(accountId, template.id, favorite, new AbortController().signal); }
    catch (reason) {
      if (isGone(reason)) forget(template);
      else { refocus.current = follow; change(!favorite); setFailure(templateMessage(reason)); }
    } finally { marking.current.delete(template.id); }
  }
  function forget(template: BoardTemplate) {
    const index = cards().findIndex(card => card.dataset.template === template.id);
    setList(previous => previous && ({ ...previous, templates: previous.templates.filter(({ id }) => id !== template.id), favorites: previous.favorites.filter(id => id !== template.id) }));
    setDialog(undefined);
    refocus.current = () => (cards()[Math.max(0, index - 1)] ?? search.current)?.focus();
  }

  const pick = (id: string, name: string, count?: number) => <li key={id}><button type="button" data-count={count || undefined} aria-description={count ? plural(count, '1 modèle', '{count} modèles', { count }) : undefined} aria-current={current === id ? 'true' : undefined} onClick={() => setShelf(id)}>{name}</button></li>;
  return <Dialog title={t('Modèles')} wide initialFocus={isTouchScreen() ? undefined : search} restoreFocus={restoreFocus} onClose={close}>
    <div className="templates">
      <PanelSearch ref={search} label={t('Rechercher un modèle')} placeholder={t('Nom, sujet ou catégorie')} value={query} change={value => { setQuery(value); if (value.trim()) setShelf('all'); }} onKeyDown={event => {
        if (event.key !== 'ArrowDown' || !cards().length) return;
        event.preventDefault();
        cards()[0].focus();
      }}/>
      <nav className="templates__shelves" aria-label={t('Rayons des modèles')}>
        <ul>{pick('all', t('Tous les modèles'), list?.templates.length)}{shelves.map(({ id, name, templates }) => pick(id, name, templates.length))}</ul>
        {groups.map(group => <Fragment key={group.id}><h3 id={`template-${group.id}`}>{group.name}</h3>
          <ul aria-labelledby={`template-${group.id}`}>{group.categories.map(({ id, name }) => pick(id, name, list?.templates.filter(template => inCategory(template, id)).length))}</ul></Fragment>)}
      </nav>
      <div className="templates__results" ref={results} onKeyDown={event => navigateByPlace(event, '[data-template]')}>
        <p className="field-hint">{hint}</p>
        {error && <div className="templates__message" role="alert"><p>{error}</p>
          <button type="button" className="button button-secondary" onClick={() => { setAttempt(value => value + 1); search.current?.focus(); }}>{t('Réessayer')}</button></div>}
        {failure && <p className="form-error" role="alert">{failure}</p>}
        {!list && !error && <><p className="sr-only" role="status">{t('Chargement…')}</p>
          <ul className="templates__grid" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <li key={index} className="template-card__art" data-loading=""/>)}</ul></>}
        {list && !shown.length && <p className="templates__message">{t('Aucun modèle ne correspond à cette recherche.')}</p>}
        {shown.map(entry => <section key={entry.id} aria-labelledby={`templates-${entry.id}`}>
          <h3 id={`templates-${entry.id}`}>{entry.name}</h3>
          <ul className="templates__grid">{entry.templates.map(template => <li key={template.id} className="template-card">
            <button type="button" className="template-card__choice" data-template={template.id} aria-disabled={template.suspended ?? template.unavailable} aria-describedby={template.suspended || template.unavailable ? `held-${template.id}` : [template.guide && `guide-${template.id}`, template.description && `about-${template.id}`].filter(Boolean).join(' ') || undefined} onClick={() => { if (!template.suspended && !template.unavailable) choose(template); }}>
              <Drawing accountId={accountId} template={template}/><strong>{template.name}</strong></button>
            {template.suspended && <p id={`held-${template.id}`} className="template-card__held">{t('Suspendu : le tableau d’où il vient ne permet plus la copie. Vous seul le voyez encore ; il reviendra si la restriction est levée.')}</p>}
            {template.unavailable && <p id={`held-${template.id}`} className="template-card__held">{template.withheld ? t('Indisponible pour le moment, il garde sa place dans l’espace. Vous pouvez le retirer, sans voir ce qu’il contient.')
              : t('Ce modèle n’est pas disponible pour le moment.')}</p>}
            {template.guide && <p id={`guide-${template.id}`} className="template-card__guide">{template.guide}</p>}
            {template.description && <p id={`about-${template.id}`}>{template.description}</p>}
            <div className="template-card__tools">
              {template.manage && <button type="button" className="icon-button" aria-label={t('Actions de « {name} »', { name: template.name })} title={t('Actions')} aria-haspopup="menu" aria-expanded={menu?.template.id === template.id}
                onClick={event => setMenu({ template, anchor: event.currentTarget })}><EllipsisVertical size={17} aria-hidden="true"/></button>}
              {!template.withheld && <button type="button" className="icon-button" data-star={template.id} aria-pressed={favorites.has(template.id)} aria-label={t('Garder « {name} » en favori', { name: template.name })}
                title={favorites.has(template.id) ? t('Retirer des favoris') : t('Ajouter aux favoris')} onClick={() => void mark(template, !favorites.has(template.id))}><Star size={17} aria-hidden="true"/></button>}
            </div>
          </li>)}</ul>
        </section>)}
        {Boolean(list?.restricted) && <p className="field-hint" role="note">{plural(list!.restricted!, 'Un modèle demande de prouver votre identité auprès de l’organisation.',
          '{count} modèles demandent de prouver votre identité auprès de l’organisation.', { count: list!.restricted! })}</p>}
        <p className="sr-only" role="status">{query.trim() && list ? plural(found, '1 résultat', '{count} résultats', { count: found }) : announcement}</p>
      </div>
    </div>
    {menu && <BoardContextMenu anchor={menu.anchor} align="end" downward label={t('Actions de « {name} »', { name: menu.template.name })} close={restore => { setMenu(undefined); if (restore) menu.anchor.focus({ preventScroll: true }); }} actions={[
      ...menu.template.withheld ? [] : [{ label: t('Modifier'), icon: <PencilLine size={16}/>, run: () => setDialog({ kind: 'edit', ...menu }) }],
      { label: t('Retirer'), icon: <Trash2 size={16}/>, danger: true, run: () => setDialog({ kind: 'remove', ...menu }) },
    ]}/>}
    {dialog?.kind === 'edit' && <EditTemplate accountId={accountId} template={dialog.template} close={() => { setDialog(undefined); dialog.anchor.focus(); }} saved={next => {
      if (!next) { setAnnouncement(t('Ce modèle n’est plus disponible.')); forget(dialog.template); return; }
      setList(previous => previous && ({ ...previous, templates: previous.templates.map(entry => entry.id === next.id ? next : entry) }));
      setAnnouncement(t('Modèle « {name} » modifié.', { name: next.name }));
      setDialog(undefined);
      refocus.current = () => (cards().find(card => card.dataset.template === next.id) ?? cards()[0] ?? search.current)?.focus();
    }}/>}
    {dialog?.kind === 'remove' && <RemoveTemplate accountId={accountId} template={dialog.template} close={() => { setDialog(undefined); dialog.anchor.focus(); }}
      removed={() => { setAnnouncement(t('Modèle « {name} » retiré.', { name: dialog.template.name })); forget(dialog.template); }}/>}
  </Dialog>;
}
