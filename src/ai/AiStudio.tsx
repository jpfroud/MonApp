import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { ChevronDown, ClipboardList, GitBranch, MessageCircleQuestionMark, Network, Pencil, RefreshCw, Sparkles, StickyNote, Table2, Trash2, Workflow, X, ZoomIn } from 'lucide-react';
import { renderBoardSvg } from '../board-svg';
import type { BoardObject } from '../model';
import { aiNoticeOf, aiNoticeRead, rememberAiNotice, type AiCreation } from './ai-request';
import { diagramObjects, gridObject, ideaNotes, treeObjects } from './ai-scene';
import type { AiKept } from './ai-kept';
import AiQuestions from './AiQuestions';
import AiReport, { type AiReportSection } from './AiReport';
import { useAiRequest, type AiQuery } from './use-ai-request';
import './ai-panel.css';

/** Ouvert depuis la barre de gauche, sans objet choisi, ou depuis un nœud de carte mentale à prolonger. */
export type AiStart = { kind: 'home' } | { kind: 'branch'; ids: readonly string[] };
type Choice = 'ideas' | 'mindmap' | 'flow' | 'org' | 'grid' | 'report' | 'question';

const creations: { id: Choice; feature: AiCreation; label: string; icon: typeof Sparkles; example: string; working: string }[] = [
  { id: 'ideas', feature: 'ideas', label: 'Idées en post-it', icon: StickyNote, example: 'Des idées pour accueillir une nouvelle personne dans l’équipe', working: 'L’IA cherche des idées…' },
  { id: 'mindmap', feature: 'mindmap', label: 'Carte mentale', icon: Network, example: 'Organiser une journée portes ouvertes', working: 'L’IA dessine la carte…' },
  { id: 'flow', feature: 'diagram', label: 'Schéma', icon: Workflow, example: 'Le circuit d’une demande d’achat, avec validation au-delà de 500 €', working: 'L’IA dessine le schéma…' },
  { id: 'org', feature: 'diagram', label: 'Organigramme', icon: GitBranch, example: 'Une direction, trois services et leurs équipes', working: 'L’IA dessine l’organigramme…' },
  { id: 'grid', feature: 'grid', label: 'Tableau', icon: Table2, example: 'Comparer trois lieux de séminaire : prix, accès, capacité', working: 'L’IA prépare le tableau…' },
];
const readings: { id: Choice; label: string; icon: typeof Sparkles }[] = [
  { id: 'report', label: 'Compte rendu', icon: ClipboardList }, { id: 'question', label: 'Question', icon: MessageCircleQuestionMark },
];
const counts = [5, 8, 12, 20];
const count = (total: number, one: string, many: string) => `${total} ${total > 1 ? many : one}`;

export default function AiStudio({ memory, start, labels, available, boardId, accountId, heading, blocked, scope, excerpt, show, copy, stickyColor, pose, grow, poseReport, placeText, close }: {
  memory: AiKept;
  start: AiStart;
  labels?: Readonly<Record<string, string>>;
  /** L’installation propose la fonction, et la personne peut poser ce qu’elle crée. */
  available: (feature: string) => boolean;
  boardId: string;
  accountId: string;
  heading: RefObject<HTMLHeadingElement | null>;
  blocked?: string;
  scope: () => string | undefined;
  excerpt: (id: string) => string | undefined;
  show: (id: string) => void;
  copy?: (text: string) => void;
  stickyColor: string;
  /** Pose les objets en une étape ; refuse en disant pourquoi. */
  pose: (objects: BoardObject[]) => Promise<void>;
  grow: (nodeId: string, texts: string[]) => Promise<void>;
  poseReport?: (sections: AiReportSection[]) => Promise<void>;
  placeText?: (text: string) => boolean;
  close: () => void;
}) {
  const offers = creations.filter(({ feature }) => available(feature));
  const branch = start.kind === 'branch' ? start.ids : undefined;
  const [choice, setChoice] = useState<Choice | undefined>(memory.last && available(memory.last) && (memory.last === 'question' ? memory.thread : memory.report) ? memory.last : offers[0]?.id ?? readings.find(({ id }) => available(id))?.id);
  const [prompt, setPrompt] = useState('');
  const [ideas, setIdeas] = useState(8);
  const [texts, setTexts] = useState<string[]>([]);
  const [placing, setPlacing] = useState(false);
  const [problem, setProblem] = useState('');
  const { state, ask, stop, reset } = useAiRequest({ boardId, accountId, scope, blocked });
  const latest = useRef<AiQuery>(undefined);
  const choices = useId();
  const picked = offers.find(({ id }) => id === choice);
  const label = labels?.[branch ? 'branch' : picked?.feature ?? ''];
  // Prolonger envoie du texte du tableau, comme les fonctions de la sélection : le même avis suffit.
  const notice = branch ? label : aiNoticeOf(label, 'prompt');
  const [noticed, setNoticed] = useState(() => aiNoticeRead(accountId, notice));
  useEffect(() => setNoticed(aiNoticeRead(accountId, notice)), [accountId, notice]);
  const focusHeading = () => heading.current?.focus({ preventScroll: true });
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [heading]);

  async function send(query: AiQuery) {
    latest.current = query;
    setProblem('');
    rememberAiNotice(accountId, notice);
    setNoticed(true);
    focusHeading();
    const answer = await ask(query);
    if (answer) setTexts(answer.ideas ?? answer.branches ?? []);
  }
  const growQuery = branch && { feature: 'branch', objectIds: branch };
  const opening = useRef(() => { if (growQuery && noticed) void send(growQuery); });
  useEffect(() => opening.current(), []);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!picked || !prompt.trim() || blocked) return;
    void send({ feature: picked.feature, prompt: prompt.trim(), options: picked.id === 'ideas' ? { count: ideas } : picked.feature === 'diagram' ? { kind: picked.id } : undefined });
  }

  const answer = state.kind === 'ready' ? state.answer : undefined;
  const scene = useMemo(() => answer?.tree ? treeObjects(answer.tree) : answer?.diagram ? diagramObjects(answer.diagram) : answer?.grid ? [gridObject(answer.grid)] : undefined, [answer]);
  const kept = texts.map(text => text.trim()).filter(Boolean);
  async function place() {
    setPlacing(true);
    setProblem('');
    try {
      if (picked && !branch && !available(picked.feature)) throw new Error('L’animation a retiré l’outil nécessaire. Rien n’a été posé.');
      if (branch) await grow(branch[0], kept);
      else await pose(scene ?? ideaNotes(kept, stickyColor));
      close();
    } catch (error) {
      setProblem(error instanceof Error && error.message || 'La proposition n’a pas pu être posée. Réessayez.');
      setPlacing(false);
    }
  }

  if (state.kind === 'asking') return <div className="ai-panel" aria-busy="true">
    <p className="ai-panel__lead" role="status"><Sparkles size={16} className="ai-panel__spark" aria-hidden="true"/>{branch ? 'L’IA prolonge la branche…' : picked?.working}</p>
    {!branch && <p className="ai-panel__asked">{prompt}</p>}
    <div className="ai-panel__actions"><button type="button" className="button button-secondary" onClick={() => { stop(); focusHeading(); }}><X size={15} aria-hidden="true"/>Annuler</button></div>
  </div>;

  const retry = () => { if (latest.current) void send(latest.current); };
  if (state.kind === 'failed') return <div className="ai-panel">
    <p role="alert">{state.message}</p>
    <div className="ai-panel__actions">
      <button type="button" className="button button-primary" disabled={Boolean(blocked)} onClick={retry}><RefreshCw size={15} aria-hidden="true"/>Réessayer</button>
      {!branch && <button type="button" className="button button-secondary" onClick={() => { reset(); focusHeading(); }}><Pencil size={15} aria-hidden="true"/>Modifier la demande</button>}
      <button type="button" className="button button-secondary" onClick={close}>Fermer</button>
    </div>
    {blocked && <p className="field-hint">{blocked}</p>}
  </div>;

  const target = <>{label ? <>l’IA « {label} », choisie par votre organisation</> : 'l’IA choisie par votre organisation'}</>;
  const facts = (sent: ReactNode) => <ul className="ai-panel__facts">
    <li>{sent}</li>
    <li>Canevif ne garde ni la demande ni la réponse dans ses journaux.</li>
    <li>L’IA propose et peut se tromper. Rien n’entre sur le tableau sans votre accord.</li>
  </ul>;

  if (!answer && growQuery) return <div className="ai-panel">
    <p className="ai-panel__lead"><Sparkles size={16} aria-hidden="true"/>Prolonger « {excerpt(growQuery.objectIds[0])} »</p>
    {facts(<>Le texte de ce nœud, des nœuds qui mènent à lui et de ses sous-nœuds va partir vers {target}. Rien d’autre du tableau ne part.</>)}
    {blocked && <p className="ai-panel__problem" role="alert">{blocked}</p>}
    <div className="ai-panel__actions">
      <button type="button" className="button button-primary" disabled={Boolean(blocked)} onClick={() => void send(growQuery)}>Envoyer</button>
      <button type="button" className="button button-secondary" onClick={close}>Annuler</button>
    </div>
  </div>;

  const group = (legend: string, list: readonly { id: Choice; label: string; icon: typeof Sparkles }[]) => list.length > 0 && <fieldset className="ai-panel__choices">
    <legend>{legend}</legend>
    {list.map(({ id, label: name, icon: Icon }) => <label key={id} className="ai-panel__choice">
      <input type="radio" name={choices} value={id} checked={id === choice} onChange={() => setChoice(id)}/>
      <Icon size={17} aria-hidden="true"/><span>{name}</span></label>)}
  </fieldset>;
  const chooser = <>{group('Créer sur le tableau', offers)}{group('Comprendre le tableau', readings.filter(({ id }) => available(id)))}</>;
  const reading = { kept: memory, chooser, label: labels?.[choice ?? ''], boardId, accountId, blocked, scope, excerpt, show, copy };
  if (choice === 'report') return <AiReport {...reading} heading={heading} pose={poseReport} close={close}/>;
  if (choice === 'question') return <AiQuestions {...reading} place={placeText}/>;

  if (!answer) return picked ? <form className="ai-panel" onSubmit={submit}>
    {chooser}
    <label className="ai-panel__prompt">Votre demande
      <textarea rows={4} maxLength={2000} value={prompt} placeholder={`Par exemple : ${picked?.example}`} onChange={event => setPrompt(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }}/>
    </label>
    {choice === 'ideas' && <label className="ai-panel__language">Nombre d’idées
      <select value={ideas} onChange={event => setIdeas(Number(event.target.value))}>{counts.map(value => <option key={value}>{value}</option>)}</select></label>}
    {!noticed && facts(<>Votre demande va partir vers {target}. Le contenu du tableau ne part pas.</>)}
    {blocked && <p className="ai-panel__problem" role="alert">{blocked}</p>}
    <div className="ai-panel__actions"><button className="button button-primary" disabled={Boolean(blocked) || !prompt.trim()}><Sparkles size={15} aria-hidden="true"/>Proposer</button></div>
  </form> : <p className="panel-empty">L’animation a retiré les outils que l’IA utilise ici.</p>;

  const editable = answer.ideas ?? answer.branches;
  const [one, many] = branch ? ['sous-nœud', 'sous-nœuds'] : ['post-it', 'post-it'];
  return <div className="ai-panel">
    <p className="sr-only" role="status">{editable ? `${count(editable.length, `${one} proposé`, `${many} proposés`)}.` : 'Proposition prête.'}</p>
    <p className="ai-panel__origin"><Sparkles size={14} aria-hidden="true"/>Proposé par l’IA, à vérifier</p>
    {editable ? <ul className="ai-panel__texts">{texts.map((text, index) => <li key={index}>
      <textarea rows={branch ? 1 : 2} maxLength={branch ? 120 : 600} value={text} aria-label={`${branch ? 'Sous-nœud' : 'Post-it'} ${index + 1}, modifiable`}
        onChange={event => setTexts(texts.map((other, at) => at === index ? event.target.value : other))}/>
      <button type="button" className="icon-button" aria-label={`Retirer ${branch ? 'le sous-nœud' : 'le post-it'} ${index + 1}`} onClick={() => { setTexts(texts.filter((_, at) => at !== index)); focusHeading(); }}><Trash2 size={15} aria-hidden="true"/></button>
    </li>)}</ul>
      : answer.grid ? <div className="ai-panel__grid" tabIndex={0} role="region" aria-label="Aperçu du tableau"><table>
        <thead><tr>{answer.grid[0].map((cell, index) => <th key={index} scope="col">{cell}</th>)}</tr></thead>
        <tbody>{answer.grid.slice(1).map((row, index) => <tr key={index}>{row.map((cell, at) => <td key={at}>{cell}</td>)}</tr>)}</tbody></table></div>
      : scene && <Drawing objects={scene} name={picked?.label ?? ''}/>}
    <div className="ai-panel__refine" role="group" aria-label="Affiner la demande">
      {!branch && <button type="button" className="ai-panel__quiet" disabled={placing} onClick={() => { reset(); focusHeading(); }}><Pencil size={14} aria-hidden="true"/>Modifier la demande</button>}
      <button type="button" className="ai-panel__quiet" disabled={Boolean(blocked) || placing} onClick={retry}><RefreshCw size={14} aria-hidden="true"/>Refaire</button>
    </div>
    {answer.cut && <p className="field-hint">La proposition dépassait la taille prévue : la fin manque.</p>}
    {(problem || blocked) && <p className="ai-panel__problem" role="alert">{problem || blocked}</p>}
    <div className="ai-panel__actions">
      <button type="button" className="button button-primary" disabled={Boolean(blocked) || placing || Boolean(editable) && !kept.length} onClick={() => void place()}>
        {placing ? 'Pose en cours…' : editable ? `Poser ${count(kept.length, one, many)}` : 'Poser sur le tableau'}</button>
      <button type="button" className="button button-secondary" disabled={placing} onClick={close}>Ne rien poser</button>
    </div>
  </div>;
}

/** L’aperçu montre exactement les objets qui se poseront ; leur texte se lit aussi en liste. */
function Drawing({ objects, name }: { objects: BoardObject[]; name: string }) {
  const [url, setUrl] = useState('');
  const [large, setLarge] = useState(false);
  useEffect(() => {
    const made = URL.createObjectURL(renderBoardSvg(objects));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [objects]);
  const shown = objects.filter(({ type, text }) => type !== 'connector' && text);
  return <>
    <div className={`ai-panel__drawing${large ? ' ai-panel__drawing--large' : ''}`} tabIndex={large ? 0 : undefined} role={large ? 'region' : undefined} aria-label={large ? 'Aperçu en taille réelle' : undefined}>
      {url && <img src={url} alt={`Aperçu : ${name}`}/>}</div>
    <button type="button" className="ai-panel__quiet" aria-pressed={large} onClick={() => setLarge(!large)}><ZoomIn size={14} aria-hidden="true"/>Taille réelle</button>
    <details className="ai-panel__group"><summary><ChevronDown size={15} aria-hidden="true"/><span>{count(shown.length, 'texte', 'textes')}</span></summary>
      <ul className="ai-panel__plain">{shown.map(({ id, text }) => <li key={id}>{text}</li>)}</ul></details>
  </>;
}
