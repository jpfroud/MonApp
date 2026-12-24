import { Accessibility, ArrowLeft, ArrowRight, BoxSelect, ChartColumn, CircleQuestionMark, Clock, Crosshair, Download, Eye, Frame, Hand, History, Image, Keyboard, LayoutGrid, LibraryBig, Lock, MapPin,
  MessageCircle, Network, Palette, PencilLine, Presentation, Search, Shapes, Smartphone, Smile, SmilePlus, Spline, Star, StickyNote, Table2, Tag, Type, Upload, UserRoundPlus, UsersRound,
  VenetianMask, Vote, X, type LucideIcon } from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Mark } from '../ui';
import { findTopics, highlighted } from './find-topics';
import { helpAddress } from './help-address';
import { Keys } from './Keys';
import ScreenMap from './ScreenMap';
import { helpSections, helpTopics, type HelpIcon, type HelpPart, type HelpTopic } from './topics';
import './help-page.css';
import { plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

const icons: Record<HelpIcon, LucideIcon> = {
  boards: LayoutGrid, screen: MapPin, move: Hand, note: StickyNote, text: Type, shapes: Shapes, arrows: Spline, pen: PencilLine, image: Image, icons: Smile, area: Frame, tables: Table2,
  tree: Network, cards: ChartColumn, tag: Tag, select: BoxSelect, style: Palette, lock: Lock, import: Upload, share: UserRoundPlus, people: UsersRound, comment: MessageCircle, react: SmilePlus,
  clock: Clock, vote: Vote, mask: VenetianMask, quiz: CircleQuestionMark, workshop: Star, present: Presentation, laser: Crosshair, search: Search, history: History, export: Download, view: Eye,
  keyboard: Keyboard, access: Accessibility, phone: Smartphone, library: LibraryBig,
};

/** Les noms entre guillemets, tels qu’ils s’affichent dans l’application, ressortent du texte. */
const Words = ({ value }: { value: string }) => value.split(/(«[^»]+»|“[^”]+”)/u).map((part, index) => index % 2
  ? <strong key={index}>{part.slice(1, -1).trim()}</strong> : <Keys key={index} value={part}/>);

const Found = ({ text, words }: { text: string; words: readonly string[] }) => highlighted(text, words).map(({ text: part, hit }, index) =>
  hit ? <mark key={index}>{part}</mark> : <Fragment key={index}>{part}</Fragment>);

const TopicIcon = ({ topic }: { topic: HelpTopic }) => {
  const Shown = icons[topic.icon];
  return <span className="help-icon" aria-hidden="true"><Shown size={20}/></span>;
};

const currentId = () => window.location.hash.slice(1);
const linesOf = ({ lines }: HelpPart) => lines.map(line => <li key={line}><Words value={line}/></li>);

/** Ce que l’on quitte en suivant un lien : l’historique du navigateur le garde, et un retour en arrière le retrouve. */
type Left = { query: string; scroll: number; /** Rang du lien suivi dans la page ; -1 si la réponse s’est ouverte depuis le champ. */ link: number };
const linksOfPage = () => [...document.querySelectorAll('.help-page a')] as HTMLAnchorElement[];

/** Une lettre seule qui n’est pas une touche ne dit encore rien : la page attend la suivante au lieu d’annoncer une recherche vaine. */
function resultsOf(query: string) {
  const answers = findTopics(helpTopics, query);
  return answers.length || query.trim().length > 1 ? answers : undefined;
}

/** Documentation : une rubrique par outil, dont l’adresse finit par le nom. Elle s’ouvre à côté du tableau et sans compte. */
export default function HelpPage() {
  const [id, setId] = useState(currentId);
  const [query, setQuery] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const opened = useRef<HTMLAnchorElement>(null);
  /** Absent à l’arrivée : le navigateur place alors lui-même le clavier et la page. */
  const [visit, setVisit] = useState<{ left?: Left }>();
  const at = helpTopics.findIndex(topic => topic.id === id);
  const topic = helpTopics[at];
  const found = resultsOf(query);
  const count = !found ? '' : found.length ? plural(found.length, 'Une rubrique trouvée.', '{count} rubriques trouvées.', { count: found.length }) : t('Aucune rubrique ne correspond.');

  function show(left?: Left) {
    setQuery(left?.query ?? '');
    setId(currentId());
    setVisit({ left });
  }
  useEffect(() => {
    const travel = ({ state }: PopStateEvent) => show(state?.left);
    window.addEventListener('popstate', travel);
    return () => window.removeEventListener('popstate', travel);
  }, []);
  useEffect(() => { document.title = topic ? t('{topic} — Aide de Canevif', { topic: topic.title }) : t('Aide de Canevif'); }, [topic]);
  // La liste de gauche défile à part : la rubrique ouverte y reste visible.
  useEffect(() => { opened.current?.scrollIntoView({ block: 'nearest' }); }, [topic]);
  useEffect(() => {
    if (!visit) return;
    const { left } = visit;
    window.scrollTo(0, left?.scroll ?? 0);
    (left ? linksOfPage()[left.link] ?? search.current : title.current)?.focus();
  }, [visit]);

  function go(next: string, from?: HTMLAnchorElement) {
    if (next !== currentId() || query) {
      const left: Left = { query, scroll: window.scrollY, link: from ? linksOfPage().indexOf(from) : -1 };
      window.history.replaceState({ left }, '');
      window.history.pushState(null, '', helpAddress(next));
    }
    show();
  }
  const link = (next: string) => ({ href: `#${next}`, onClick: (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(next, event.currentTarget);
  } });
  /** Les réponses se lisent depuis le haut, comme la page qu’elles rendent. Sans réponse à montrer, la lecture en cours ne bouge pas. */
  function look(next: string) {
    setQuery(next);
    if (found || resultsOf(next)) window.scrollTo(0, 0);
  }
  /** ↓ et ↑ passent du champ aux réponses, et d’une réponse à l’autre. */
  function browse(event: KeyboardEvent<HTMLElement>) {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const stops = [search.current, ...document.querySelectorAll<HTMLElement>('.help-found a')];
    const next = stops[stops.indexOf(event.target as HTMLElement) + step];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  return <div className="help-page">
    <a className="help-skip" href="#contenu-aide" onClick={event => { event.preventDefault(); title.current?.focus(); }}>{t('Aller au texte')}</a>
    <header className="help-header">
      <a className="help-brand" {...link('')}><Mark/><span>{rich('<strong>Canevif</strong> Aide', { strong: text => <strong>{text}</strong> })}</span></a>
      <div className="help-search" role="search">
        <Search size={18} aria-hidden="true"/>
        <input ref={search} type="search" aria-label={t('Rechercher dans l’aide')} placeholder={t('Que voulez-vous faire ?')} value={query} onChange={event => look(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Escape' && query) { event.preventDefault(); look(''); }
            if (event.key === 'Enter' && found?.length) go(found[0].topic.id);
            browse(event);
          }}/>
        {query && <button type="button" className="icon-button" aria-label={t('Effacer la recherche')} onClick={() => { look(''); search.current?.focus(); }}>
          <X size={16} aria-hidden="true"/></button>}
      </div>
      <a className="button button-secondary help-home" href="/">{t('Mes tableaux')}</a>
    </header>

    <nav className="help-topics" aria-label={t('Rubriques')}>
      {helpSections.map(section => <section key={section.title}>
        <h2>{section.title}</h2>
        <ul role="list">{section.topics.map(entry => <li key={entry.id}><a {...link(entry.id)} ref={entry === topic ? opened : undefined}
          aria-current={entry === topic ? 'page' : undefined}>{entry.title}</a></li>)}</ul>
      </section>)}
    </nav>

    <main className="help-main">
      {/* Toujours présent : une zone qui naît avec son texte n’est pas lue. */}
      <p className="sr-only" role="status">{count}</p>
      {found ? <section aria-label={t('Résultats')}>
        <h1 ref={title} tabIndex={-1}>{found.length ? t('Résultats') : t('Aucune rubrique ne correspond')}</h1>
        {found.length ? <p className="help-summary" aria-hidden="true">{count}</p> : <p className="help-summary">{t('Essayez un autre mot, ou parcourez les rubriques.')}</p>}
        <ul className="help-found" role="list" onKeyDown={browse}>{found.map(({ topic: entry, excerpt, words }) => <li key={entry.id}><a {...link(entry.id)}>
          <TopicIcon topic={entry}/><span><strong><Found text={entry.title} words={words}/></strong> <Found text={excerpt} words={words}/></span></a></li>)}</ul>
        {!found.length && <p><button type="button" className="text-button" onClick={() => go('')}>{t('Voir toutes les rubriques')}</button></p>}
      </section> : topic ? <article>
        <p className="help-back"><a {...link('')}><ArrowLeft size={16} aria-hidden="true"/>{t('Toutes les rubriques')}</a></p>
        <h1 ref={title} tabIndex={-1}><TopicIcon topic={topic}/>{topic.title}</h1>
        <p className="help-summary"><Words value={topic.summary}/></p>
        {topic.id === 'ecran' && <ScreenMap/>}
        {topic.parts.map(part => <section key={part.title}>
          <h2>{part.title}</h2>
          {part.numbered ? <ol>{linesOf(part)}</ol> : <ul>{linesOf(part)}</ul>}
        </section>)}
        {topic.who && <p className="help-who"><Words value={topic.who}/></p>}
        {topic.see && <p className="help-see">{rich('À lire aussi : {topics}.', { topics: topic.see.map((other, index) => {
          const entry = helpTopics.find(({ id: known }) => known === other)!;
          return <Fragment key={other}>{index > 0 && ', '}<a {...link(other)}>{entry.title}</a></Fragment>;
        }) })}</p>}
        <nav className="help-next" aria-label={t('Rubriques voisines')}>
          {helpTopics[at - 1] && <a {...link(helpTopics[at - 1].id)}><ArrowLeft size={16} aria-hidden="true"/>{helpTopics[at - 1].title}</a>}
          {helpTopics[at + 1] && <a className="help-next__after" {...link(helpTopics[at + 1].id)}>{helpTopics[at + 1].title}<ArrowRight size={16} aria-hidden="true"/></a>}
        </nav>
      </article> : <>
        <h1 ref={title} tabIndex={-1}>{t('Que voulez-vous faire ?')}</h1>
        <p className="help-summary">{id ? t('Cette rubrique n’existe plus. Voici les autres.') : t('Choisissez une rubrique, ou cherchez un mot dans toute l’aide.')}</p>
        {helpSections.map(section => <section key={section.title}>
          <h2>{section.title}</h2>
          <ul className="help-cards" role="list">{section.topics.map(entry => <li key={entry.id}><a {...link(entry.id)}><TopicIcon topic={entry}/><span><strong>{entry.title}</strong> <Words value={entry.summary}/></span></a></li>)}</ul>
        </section>)}
      </>}
    </main>
  </div>;
}
