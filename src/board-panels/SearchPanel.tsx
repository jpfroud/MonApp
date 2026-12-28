import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { CaseSensitive, ChevronDown, FileText, Frame, IdCard, Image as ImageIcon, Network, PenLine, Replace, Search, Shapes, Spline,
  SquareDashedMousePointer, StickyNote, Table2, Type, UserRound, WholeWord, X, type LucideIcon } from 'lucide-react';
import type { SearchColorMode } from '../board-find';
import { navigateChoiceGrid } from '../board-shell/grid-navigation';
import type { ObjectKind } from '../object-kinds';
import { stickyTagKey } from '../sticky-tags';
import { Avatar, Icon, IconButton } from '../ui';
import { catalogueChoices, catalogueLimit, colorChoices, editorChoices, emptySearch, hasFilter, isSearching, kindChoices, leadingChoices, tagChoices, withKind, withoutFilters,
  type BoardSearch, type Choice, type ObjectEditor, type SearchScene } from './search-filters';
import './search-panel.css';
import { locale, plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

const kindIcons: Record<ObjectKind, LucideIcon> = { sticky: StickyNote, text: Type, shape: Shapes, connector: Spline, mindMap: Network,
  frame: Frame, table: Table2, image: ImageIcon, pen: PenLine, card: IdCard, other: FileText };
const partNames: Record<SearchColorMode, string> = { fill: t('Remplissage'), ink: t('Encre'), stroke: t('Contour') };
/** Un connecteur et un dessin n’ont pas de contour : leur trait est leur couleur. */
const partName = (part: SearchColorMode, kind?: ObjectKind) => part === 'stroke' && (kind === 'connector' || kind === 'pen') ? t('Trait') : partNames[part];
const number = (value: number) => value.toLocaleString(locale);
const objectCount = (value: number) => plural(value, '{count} objet', '{count} objets', { count: number(value) });
const resultCount = (value: number) => plural(value, '{count} résultat', '{count} résultats', { count: number(value) });

/** Le champ, les filtres et le remplacement gardent les touches seules ; depuis les résultats, elles agissent sur la sélection. */
const ownKeys = { 'data-block-canvas-shortcuts': 'plain' };

/** Au-delà, la liste complète s’ouvre avec un champ pour y chercher. */
const longCatalogue = 24;

function Family({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const heading = useId();
  return <div className="search-family" role="group" aria-labelledby={heading} {...ownKeys}>
    <div className="search-family__heading"><h3 id={heading}>{title}</h3>{action}</div>
    {children}
  </div>;
}

/** Choix d’une famille. Une seule étape de tabulation : les flèches passent de l’un à l’autre. */
function Choices<T extends Choice>({ layout, find, limit, choices, active, toggle, children }: {
  layout: 'tiles' | 'swatches' | 'pills';
  /** Nom du champ qui parcourt un long catalogue. */
  find?: string;
  /** Nombre de choix montrés avant « Voir tout ». */
  limit: number;
  choices: readonly T[];
  active?: string;
  toggle: (choice: T) => void;
  children: (choice: T) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [reached, setReached] = useState<string>();
  const long = expanded && choices.length > longCatalogue;
  const shown = expanded ? catalogueChoices(choices, long ? query : '', active) : leadingChoices(choices, limit, active);
  const stop = [reached, active].find(key => shown.some(choice => choice.key === key)) ?? shown[0]?.key;
  return <>
    {long && <input className="search-find" type="search" aria-label={find} placeholder={find} value={query} maxLength={64}
      onChange={event => setQuery(event.target.value)} onKeyDown={event => {
        if (event.key !== 'Escape' || !query || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        setQuery('');
      }}/>}
    <div className={`search-choices search-choices--${layout}`} onKeyDown={navigateChoiceGrid}>
      {shown.map(choice => <button key={choice.key} type="button" aria-pressed={choice.key === active} aria-label={`${choice.label}, ${objectCount(choice.count)}`}
        title={layout === 'tiles' ? undefined : choice.hint ? `${choice.label} · ${choice.hint}` : choice.label} tabIndex={choice.key === stop ? 0 : -1}
        onFocus={() => setReached(choice.key)} onClick={() => toggle(choice)}>{children(choice)}<small>{number(choice.count)}</small></button>)}
    </div>
    {long && !shown.length && <p className="search-note">{t('Aucun choix ne correspond.')}</p>}
    {long && shown.length === catalogueLimit && <p className="search-note">{t('{number} choix au plus sont affichés. Précisez votre recherche.', { number: number(catalogueLimit) })}</p>}
    {choices.length > limit && <button type="button" className="search-more" aria-expanded={expanded}
      onClick={() => { setExpanded(!expanded); setQuery(''); }}>{expanded ? t('Voir moins') : t('Voir tout')}<ChevronDown size={14} aria-hidden="true"/></button>}
  </>;
}

function FieldToggle({ label, icon: Glyph, pressed, toggle }: { label: string; icon: LucideIcon; pressed: boolean; toggle: () => void }) {
  return <button type="button" className="icon-button" aria-label={label} title={label} aria-pressed={pressed} onClick={toggle}><Glyph size={17} aria-hidden="true"/></button>;
}

export interface ResultPages {
  current: number;
  count: number;
  show: (page: number) => void;
}

/** Au bout de la liste, un bouton désactivé perdrait le clavier : il reste en place et se dit indisponible. */
function Pages({ current, count, show }: ResultPages) {
  function turn(step: -1 | 1) {
    const end = step < 0 ? current === 1 : current === count;
    const label = step < 0 ? t('Page précédente') : t('Page suivante');
    return <button type="button" className={`icon-button ${step < 0 ? 'outline-prev' : ''}`} aria-label={label} title={label} aria-disabled={end || undefined}
      onClick={() => { if (!end) show(current + step); }}><Icon name="chevron"/></button>;
  }
  return <nav className="outline-pages" aria-label={t('Pages des objets')}>
    {turn(-1)}<span aria-live="polite">{t('Page {current} / {count}', { current, count })}</span>{turn(1)}
  </nav>;
}

export interface SearchResults {
  total: number;
  /** Rang de l’objet sélectionné parmi les résultats, ou -1. */
  index: number;
  /** Absent sans recherche en cours, sans résultat, ou quand un groupe est retenu dans sa zone. */
  step?: (direction: -1 | 1) => void;
  enter: (direction: -1 | 1) => void;
  selectAll?: (trigger: HTMLButtonElement) => void;
}

export interface TextReplacement {
  open: boolean;
  toggle: () => void;
  text: string;
  change: (text: string) => void;
  /** Absent quand aucun résultat ne peut être réécrit, ou pendant un envoi. */
  replace?: (all: boolean) => void;
  readOnly: number;
}

/** Ce que la recherche trouve dans ses propres objets privés, à part : ni compté, ni remplacé avec le tableau. */
export interface OwnResults { total: number; list: ReactNode }

/** Rechercher et remplacer : le champ et ses résultats, les filtres, puis la liste des objets trouvés. */
export default function SearchPanel({ field, ready, search, change, scene, editors, results, own, replacement, pages, children }: {
  field: RefObject<HTMLInputElement | null>;
  ready: boolean;
  search: BoardSearch;
  /** Seuls les champs donnés changent : un auteur choisi reste choisi pendant qu’il ne peut pas être lu. */
  change: (patch: Partial<BoardSearch>) => void;
  /** Objets que la recherche peut trouver et compter. */
  scene: SearchScene;
  /** Auteurs que le serveur accepte de nommer. Absent pendant un mode privé ou avant la première lecture. */
  editors?: ReadonlyMap<string, ObjectEditor>;
  results: SearchResults;
  /** Absent hors du mode privé. */
  own?: OwnResults;
  /** Absent pour qui ne peut pas modifier le tableau. */
  replacement?: TextReplacement;
  pages: ResultPages;
  children: ReactNode;
}) {
  const { kind, colorPart, color, tag, editor } = search;
  const { total, index, step, selectAll } = results;
  const kinds = useMemo(() => kindChoices(scene, kind), [kind, scene]);
  const colors = useMemo(() => colorChoices(scene, { kind, colorPart, color }), [color, colorPart, kind, scene]);
  const tags = useMemo(() => tagChoices(scene, { kind, tag }), [kind, scene, tag]);
  const people = useMemo(() => editors ? editorChoices(scene, editors, { kind, editor }) : [], [editor, editors, kind, scene]);
  const filtered = hasFilter(search);
  const searching = isSearching(search);
  const activeTag = tag && stickyTagKey(tag);

  // Un choix vidé ou un bouton devenu inutile disparaît quand on le presse : le clavier revient au champ, sans quitter le volet.
  const holdsFocus = useRef(false);
  useLayoutEffect(() => {
    if (holdsFocus.current && document.activeElement === document.body) field.current?.focus({ preventScroll: true });
  });

  function clear(patch: Partial<BoardSearch>) {
    change(patch);
    field.current?.focus();
  }

  function showColorPart(part: SearchColorMode) {
    if (part !== colors.part) change({ colorPart: part, color: undefined });
  }

  const replaceField = useRef<HTMLInputElement>(null);
  function toggleReplacement() {
    flushSync(() => replacement?.toggle());
    if (search.text) replaceField.current?.focus();
  }

  const picked = useRef(false);
  function stepWithArrows(event: KeyboardEvent) {
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : undefined;
    if (!direction || !step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    step(direction);
  }

  return <div className="search-panel" onFocus={() => { holdsFocus.current = true; }} onBlur={() => { holdsFocus.current = false; }} onClickCapture={event => {
    // Safari ne donne pas le clavier au bouton cliqué : les touches suivantes iraient au tableau.
    (event.target as Element).closest('button')?.focus({ preventScroll: true });
  }}>
    <div className="search-panel__head">
      <div className="search-field" {...ownKeys}>
        <Search size={16} aria-hidden="true"/>
        <input ref={field} type="search" aria-label={t('Rechercher un objet')} placeholder={t('Rechercher un objet')} maxLength={160} value={search.text}
          onChange={event => change({ text: event.target.value })} onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key === 'Escape' && (search.text || filtered)) {
              event.preventDefault();
              event.stopPropagation();
              change(emptySearch);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              results.enter(event.shiftKey ? -1 : 1);
            } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') stepWithArrows(event);
          }}/>
        {(search.text || search.matchCase) && <FieldToggle label={t('Respecter la casse')} icon={CaseSensitive} pressed={search.matchCase}
          toggle={() => change({ matchCase: !search.matchCase })}/>}
        {(search.text || search.wholeWord) && <FieldToggle label={t('Mot entier')} icon={WholeWord} pressed={search.wholeWord}
          toggle={() => change({ wholeWord: !search.wholeWord })}/>}
        {search.text && <button type="button" className="icon-button" aria-label={t('Effacer la recherche')} title={t('Effacer la recherche')}
          onClick={() => clear({ text: '' })}><X size={16} aria-hidden="true"/></button>}
      </div>
      <div className="search-line" onKeyDown={stepWithArrows}>
        <div className="search-results" role={step && 'navigation'} aria-label={step && t('Résultats de recherche')}>
          {ready && !searching && <span>{plural(total, '{count} élément', '{count} éléments', { count: number(total) })}</span>}
          <span aria-live="polite">{ready && searching && (!total ? own?.total ? plural(own.total, '{count} résultat dans vos objets privés', '{count} résultats dans vos objets privés', { count: number(own.total) }) : t('Aucun objet correspondant.')
            : index < 0 ? resultCount(total) : <>{rich('<hidden>Résultat </hidden>{number} sur {count}', { hidden: text => <span className="sr-only">{text}</span>, number: number(index + 1), count: number(total) })}</>)}</span>
          {step && ([-1, 1] as const).map(direction => <IconButton key={direction} icon="chevron" className={direction < 0 ? 'outline-prev' : ''}
            label={direction < 0 ? t('Résultat précédent') : t('Résultat suivant')} onClick={() => step(direction)}/>)}
        </div>
        <div className="search-actions">
          <button type="button" aria-disabled={!selectAll || undefined} onClick={event => selectAll?.(event.currentTarget)}>
            <SquareDashedMousePointer size={16} aria-hidden="true"/>{t('Tout sélectionner')}</button>
          {replacement && <button type="button" aria-label={t('Remplacer du texte')} aria-expanded={replacement.open} onClick={toggleReplacement} {...ownKeys}>
            <Replace size={16} aria-hidden="true"/>{t('Remplacer')}<ChevronDown size={14} aria-hidden="true"/></button>}
        </div>
      </div>
      {replacement?.open && <form className="search-replace" aria-label={t('Remplacer')} {...ownKeys} onSubmit={event => {
        event.preventDefault();
        replacement.replace?.(false);
      }}>
        <input ref={replaceField} aria-label={t('Remplacer par')} placeholder={t('Remplacer par')} value={replacement.text} maxLength={8192} autoComplete="off"
          onChange={event => replacement.change(event.currentTarget.value)}/>
        <div className="search-actions">
          <button type="submit" aria-disabled={!replacement.replace || undefined}>{t('Remplacer')}</button>
          <button type="button" aria-disabled={!replacement.replace || undefined} onClick={() => replacement.replace?.(true)}>{t('Tout remplacer')}</button>
        </div>
        {replacement.readOnly > 0 && <p className="search-note">{plural(replacement.readOnly, '{count} résultat en lecture seule.', '{count} résultats en lecture seule.', { count: number(replacement.readOnly) })}</p>}
      </form>}
    </div>
    <div className="search-panel__body" onPointerDownCapture={event => { picked.current = (event.target as Element).closest('.search-family button') !== null; }}
      onKeyDownCapture={event => {
        // Un filtre choisi au pointeur laisse les flèches aux résultats ; au clavier, elles parcourent les filtres.
        if (picked.current && event.key.startsWith('Arrow') && !(event.target as Element).closest('input, .outline-list')) stepWithArrows(event);
        else if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) picked.current = false;
      }}>
      {kinds.length > 0 && <Family title={t('Type')} action={filtered && <button type="button" className="search-clear"
        onClick={() => clear(withoutFilters)}>{t('Effacer les filtres')}</button>}>
        <Choices layout="tiles" limit={6} choices={kinds} active={kind} toggle={({ key }) => change(withKind(search, key === kind ? undefined : key))}>
          {choice => {
            const Glyph = kindIcons[choice.key];
            return <><Glyph size={19} strokeWidth={1.8} aria-hidden="true"/><span>{choice.label}</span></>;
          }}</Choices>
        {scene.unavailable.size > 0 && <p className="search-note">{plural(scene.unavailable.size, 'Une copie liée n’est pas lisible.', '{number} copies liées ne sont pas lisibles.', { number: number(scene.unavailable.size) })}</p>}
      </Family>}
      {colors.choices.length > 0 && <Family title={t('Couleur')} action={colors.parts.length > 1
        ? <div className="search-parts" role="radiogroup" aria-label={t('Partie colorée')} onKeyDown={navigateChoiceGrid}>
          {colors.parts.map(part => <button key={part} type="button" role="radio" aria-checked={part === colors.part} tabIndex={part === colors.part ? 0 : -1}
            onFocus={() => showColorPart(part)} onClick={() => showColorPart(part)}>{partName(part, kind)}</button>)}
        </div> : colors.part !== 'fill' && <span className="search-part">{partName(colors.part, kind)}</span>}>
        <Choices key={colors.part} layout="swatches" find={t('Chercher une couleur')} limit={14} choices={colors.choices} active={color}
          toggle={({ key }) => change({ colorPart: colors.part, color: key === color ? undefined : key })}>
          {({ key }) => <i data-part={colors.part} style={{ '--swatch': key } as CSSProperties}/>}</Choices>
      </Family>}
      {tags.length > 0 && <Family title={t('Étiquettes')}>
        <Choices layout="pills" find={t('Chercher une étiquette')} limit={8} choices={tags} active={activeTag}
          toggle={({ key, label }) => change({ tag: key === activeTag ? undefined : label })}>{({ label }) => <span>{label}</span>}</Choices>
      </Family>}
      {people.length > 0 && <Family title={t('Dernière modification par')}>
        <Choices layout="pills" find={t('Chercher une personne')} limit={5} choices={people} active={editor?.key}
          toggle={({ key, label, person }) => change({ editor: key === editor?.key ? undefined : { key, name: label, person } })}>
          {({ label, person }) => <>{person ? <Avatar name={label} small decorative/> : <UserRound size={16} aria-hidden="true"/>}<span>{label}</span></>}</Choices>
      </Family>}
      {own && own.total > 0 && <div className="search-family">
        <div className="search-family__heading"><h3>{t('Vos objets privés')}</h3><span className="search-part">{t('Vous seul les voyez')}</span></div>
        <ul className="outline-list" aria-label={t('Vos objets privés')}>{own.list}</ul>
      </div>}
      {total > 0 && <div className="search-family">
        <div className="search-family__heading"><h3>{searching ? t('Objets trouvés') : t('Objets')}</h3>{pages.count > 1 && <Pages {...pages}/>}</div>
        <ul className="outline-list">{children}</ul>
      </div>}
      {ready && !searching && !total && <p className="panel-empty">{t('Les objets apparaîtront ici.')}</p>}
    </div>
  </div>;
}
