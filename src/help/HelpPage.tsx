import { Accessibility, ArrowLeft, ArrowRight, BoxSelect, ChartColumn, CircleQuestionMark, Clock, Crosshair, Download, Eye, Frame, Hand, History, Image, Keyboard, LayoutGrid, LibraryBig, Lock, MapPin,
  MessageCircle, Network, Palette, PencilLine, Presentation, Search, Shapes, Smartphone, Smile, SmilePlus, Spline, Star, StickyNote, Table2, Tag, Type, Upload, UserRoundPlus, UsersRound,
  VenetianMask, Vote, X, type LucideIcon } from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type MouseEvent } from 'react';
import { Mark } from '../ui';
import { findTopics, highlighted, searchWords } from './find-topics';
import { Keys } from './Keys';
import ScreenMap from './ScreenMap';
import { helpSections, helpTopics, type HelpIcon, type HelpPart, type HelpTopic } from './topics';
import './help-page.css';

const icons: Record<HelpIcon, LucideIcon> = {
  boards: LayoutGrid, screen: MapPin, move: Hand, note: StickyNote, text: Type, shapes: Shapes, arrows: Spline, pen: PencilLine, image: Image, icons: Smile, area: Frame, tables: Table2,
  tree: Network, cards: ChartColumn, tag: Tag, select: BoxSelect, style: Palette, lock: Lock, import: Upload, share: UserRoundPlus, people: UsersRound, comment: MessageCircle, react: SmilePlus,
  clock: Clock, vote: Vote, mask: VenetianMask, quiz: CircleQuestionMark, workshop: Star, present: Presentation, laser: Crosshair, search: Search, history: History, export: Download, view: Eye,
  keyboard: Keyboard, access: Accessibility, phone: Smartphone, library: LibraryBig,
};

/** Les noms entre guillemets, tels qu’ils s’affichent dans l’application, ressortent du texte. */
const Words = ({ value }: { value: string }) => value.split(/(«[^»]+»)/u).map((part, index) => index % 2
  ? <strong key={index}>{part.slice(1, -1).trim()}</strong> : <Keys key={index} value={part}/>);

const Found = ({ text, words }: { text: string; words: readonly string[] }) => highlighted(text, words).map(({ text: part, hit }, index) =>
  hit ? <mark key={index}>{part}</mark> : <Fragment key={index}>{part}</Fragment>);

const TopicIcon = ({ topic }: { topic: HelpTopic }) => {
  const Shown = icons[topic.icon];
  return <span className="help-icon" aria-hidden="true"><Shown size={20}/></span>;
};

const currentId = () => window.location.hash.slice(1);
const linesOf = ({ lines }: HelpPart) => lines.map(line => <li key={line}><Words value={line}/></li>);

/** Documentation : une rubrique par outil, dont l’adresse finit par le nom. Elle s’ouvre à côté du tableau et sans compte. */
export default function HelpPage() {
  const [id, setId] = useState(currentId);
  const [query, setQuery] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  /** Rubriques ouvertes depuis l’arrivée. La première laisse le clavier et la page où le navigateur les met. */
  const [visits, setVisits] = useState(0);
  const shown = useRef(id);
  /** Un lien de la page a été suivi ; sinon, c’est l’historique du navigateur qui avance ou recule. */
  const followed = useRef(false);
  const at = helpTopics.findIndex(topic => topic.id === id);
  const topic = helpTopics[at];
  const words = searchWords(query);
  const found = query.trim() ? findTopics(helpTopics, query) : undefined;

  function show() {
    setQuery('');
    setId(currentId());
    setVisits(count => count + 1);
  }
  useEffect(() => {
    window.addEventListener('hashchange', show);
    return () => window.removeEventListener('hashchange', show);
  }, []);
  useEffect(() => { document.title = `${topic ? `${topic.title} — ` : ''}Aide de Canevif`; }, [topic]);
  useEffect(() => {
    if (!visits) return;
    const back = !followed.current && [...document.querySelectorAll<HTMLAnchorElement>('.help-main a')].find(({ hash }) => hash === `#${shown.current}`);
    followed.current = false;
    shown.current = currentId();
    // Un retour en arrière revient au lien suivi, au milieu de la liste.
    if (back) { back.focus(); return; }
    window.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, [visits]);

  function go(next: string) {
    followed.current = true;
    // Un résultat peut mener à la rubrique déjà ouverte derrière la recherche : l’adresse ne change pas, seuls les résultats se referment.
    if (next === currentId()) show();
    else window.location.hash = next;
  }
  const link = (next: string) => ({ href: `#${next}`, onClick: (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    go(next);
  } });

  return <div className="help-page">
    <a className="help-skip" href="#contenu-aide" onClick={event => { event.preventDefault(); title.current?.focus(); }}>Aller au texte</a>
    <header className="help-header">
      <a className="help-brand" {...link('')}><Mark/><span><strong>Canevif</strong> Aide</span></a>
      <div className="help-search" role="search">
        <Search size={18} aria-hidden="true"/>
        <input ref={search} type="search" aria-label="Rechercher dans l’aide" placeholder="Que voulez-vous faire ?" value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Escape' && query) { event.preventDefault(); setQuery(''); }
            if (event.key === 'Enter' && found?.length) go(found[0].topic.id);
          }}/>
        {query && <button type="button" className="icon-button" aria-label="Effacer la recherche" onClick={() => { setQuery(''); search.current?.focus(); }}>
          <X size={16} aria-hidden="true"/></button>}
      </div>
      <a className="button button-secondary help-home" href="/">Mes tableaux</a>
    </header>

    <nav className="help-topics" aria-label="Rubriques">
      {helpSections.map(section => <section key={section.title}>
        <h2>{section.title}</h2>
        <ul>{section.topics.map(entry => <li key={entry.id}><a {...link(entry.id)} aria-current={entry === topic ? 'page' : undefined}>{entry.title}</a></li>)}</ul>
      </section>)}
    </nav>

    <main className="help-main">
      {found ? <section aria-label="Résultats">
        <h1 ref={title} tabIndex={-1}>{found.length ? 'Résultats' : 'Aucune rubrique ne correspond'}</h1>
        <p role="status" className="help-summary">{found.length > 1 ? `${found.length} rubriques trouvées.` : found.length ? 'Une rubrique trouvée.' : 'Essayez un autre mot, ou parcourez les rubriques.'}</p>
        <ul className="help-found">{found.map(({ topic: entry, excerpt }) => <li key={entry.id}><a {...link(entry.id)}>
          <TopicIcon topic={entry}/><span><strong><Found text={entry.title} words={words}/></strong> <Found text={excerpt} words={words}/></span></a></li>)}</ul>
        {!found.length && <p><button type="button" className="text-button" onClick={() => go('')}>Voir toutes les rubriques</button></p>}
      </section> : topic ? <article>
        <p className="help-back"><a {...link('')}><ArrowLeft size={16} aria-hidden="true"/>Toutes les rubriques</a></p>
        <h1 ref={title} tabIndex={-1}><TopicIcon topic={topic}/>{topic.title}</h1>
        <p className="help-summary"><Words value={topic.summary}/></p>
        {topic.id === 'ecran' && <ScreenMap/>}
        {topic.parts.map(part => <section key={part.title}>
          <h2>{part.title}</h2>
          {part.numbered ? <ol>{linesOf(part)}</ol> : <ul>{linesOf(part)}</ul>}
        </section>)}
        {topic.who && <p className="help-who"><Words value={topic.who}/></p>}
        {topic.see && <p className="help-see">À lire aussi : {topic.see.map((other, index) => {
          const entry = helpTopics.find(({ id: known }) => known === other)!;
          return <Fragment key={other}>{index > 0 && ', '}<a {...link(other)}>{entry.title}</a></Fragment>;
        })}.</p>}
        <nav className="help-next" aria-label="Rubriques voisines">
          {helpTopics[at - 1] && <a {...link(helpTopics[at - 1].id)}><ArrowLeft size={16} aria-hidden="true"/>{helpTopics[at - 1].title}</a>}
          {helpTopics[at + 1] && <a className="help-next__after" {...link(helpTopics[at + 1].id)}>{helpTopics[at + 1].title}<ArrowRight size={16} aria-hidden="true"/></a>}
        </nav>
      </article> : <>
        <h1 ref={title} tabIndex={-1}>Que voulez-vous faire ?</h1>
        <p className="help-summary">Choisissez une rubrique, ou cherchez un mot dans toute l’aide.</p>
        {helpSections.map(section => <section key={section.title}>
          <h2>{section.title}</h2>
          <ul className="help-cards">{section.topics.map(entry => <li key={entry.id}><a {...link(entry.id)}><TopicIcon topic={entry}/><span><strong>{entry.title}</strong> <Words value={entry.summary}/></span></a></li>)}</ul>
        </section>)}
      </>}
    </main>
  </div>;
}
