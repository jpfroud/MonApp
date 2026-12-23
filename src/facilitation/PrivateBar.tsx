import { useEffect, useRef, useState } from 'react';
import { ListChecks, Plus, Trash2, VenetianMask } from 'lucide-react';
import type { Point } from '../model';
import FacilitationWindow from './FacilitationWindow';
import { privateNoteLimits, type PrivateNote } from './private-mode-api';
import { nextPrivateNote } from './PrivateNotes';
import { isWritable, privateKind, privateWords } from './private-object';
import PrivateIntro from './PrivateIntro';
import PrivateNotice from './PrivateNotice';
import type { PrivateMode } from './use-private-mode';
import './private-mode.css';

const count = (total: number, noun = 'objet') => `${total} ${noun}${total > 1 ? 's' : ''}`;

/** Réglages avant de commencer, puis état de la manche en cours. */
export function PrivateSetup({ mode, active, canStart, blocked, started }: {
  mode: PrivateMode; active: boolean; canStart: boolean; blocked?: string; started: () => void;
}) {
  const [authors, setAuthors] = useState(false);
  const [othersClose, setOthersClose] = useState(false);
  const [ownReveal, setOwnReveal] = useState(false);
  const { round, permissions, busy, error } = mode;
  if (active) return round ? <div className="facilitation-form">
    <p className="field-hint">Le mode privé est en cours. {round.anonymous ? 'Les auteurs ne seront pas affichés.' : 'Les auteurs seront affichés à la fin.'} Terminez-le depuis la barre en haut du tableau.</p>
    {permissions?.canConfigure && <label className="facilitation-switch"><span>Chacun peut révéler ses objets avant la fin</span>
      <input type="checkbox" role="switch" checked={round.allowSelfReveal} disabled={busy} onChange={event => void mode.perform({ action: 'settings', allowSelfReveal: event.target.checked })}/></label>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div> : <p className="field-hint" role="status">Connexion au mode privé…</p>;
  if (blocked || !canStart) return <p className="field-hint">{blocked ?? 'Reconnectez-vous au tableau pour lancer le mode privé.'}</p>;
  return <form className="facilitation-form" aria-busy={busy} onSubmit={event => {
    event.preventDefault();
    void mode.perform({ action: 'start', anonymous: !authors, allowOthersToClose: othersClose, allowSelfReveal: ownReveal }).then(done => { if (done) started(); });
  }}>
    <p className="field-hint">Chacun pose post-it, textes, formes, traits, images et tableaux sur le tableau sans voir ceux des autres. Tout apparaît ensemble à la fin.</p>
    <p className="field-hint">Restent visibles de tous : les étiquettes, les commentaires, le titre du tableau, les consignes de présentation et les jalons.</p>
    <label className="facilitation-switch"><span>Afficher les auteurs à la fin</span>
      <input type="checkbox" role="switch" data-initial-focus checked={authors} onChange={event => setAuthors(event.target.checked)}/></label>
    <label className="facilitation-switch"><span>Les autres éditeurs peuvent terminer</span>
      <input type="checkbox" role="switch" checked={othersClose} onChange={event => setOthersClose(event.target.checked)}/></label>
    <label className="facilitation-switch"><span>Chacun peut révéler ses objets avant la fin</span>
      <input type="checkbox" role="switch" checked={ownReveal} onChange={event => setOwnReveal(event.target.checked)}/></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Lancement…' : 'Lancer le mode privé'}</button>
  </form>;
}

function PrivateListItem({ note, index, mode, removed }: { note: PrivateNote; index: number; mode: PrivateMode; removed: () => void }) {
  const before = useRef<PrivateNote>(undefined);
  const { endTyping } = mode;
  // Une saisie s’annule d’un bloc, même si la fenêtre se ferme avant de quitter le champ.
  const finish = () => { if (before.current) endTyping(note.id, before.current); before.current = undefined; };
  const finishing = useRef(finish);
  finishing.current = finish;
  useEffect(() => () => finishing.current(), []);
  const kind = note.object ? privateKind(note).replace(/ privée?$/u, '') : 'post-it';
  const named = `${kind === 'image' ? 'l’image' : kind === 'forme' ? 'la forme' : `le ${kind}`} ${index + 1}`;
  return <li style={{ borderColor: note.object ? note.object.stroke ?? note.object.color ?? '#33404b' : note.color }}>
    {!isWritable(note) ? <p>{`${kind.charAt(0).toUpperCase()}${kind.slice(1)}${privateWords(note) && ` : ${privateWords(note)}`}`}</p> : <textarea rows={2} aria-label={note.object ? `Texte de ${named}`.replace('de le', 'du') : `Texte du post-it ${index + 1}`} placeholder="Écrire ici" maxLength={privateNoteLimits.text} value={note.text}
      onFocus={() => { before.current = note; }} onBlur={finish} onChange={event => mode.change(note.id, { text: event.target.value }, true)}/>}
    <button type="button" className="facilitation-icon" aria-label={`Supprimer ${named}`} onClick={() => { mode.remove(note.id); removed(); }}><Trash2 size={16} aria-hidden="true"/></button>
  </li>;
}

/** Les mêmes notes sans viser le tableau : au clavier, au lecteur d’écran ou sur un petit écran. */
function PrivateList({ mode, getCenter }: { mode: PrivateMode; getCenter: () => Point }) {
  const { notes } = mode;
  const addButton = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={addButton} type="button" className="button button-secondary" data-initial-focus onClick={() => mode.add([nextPrivateNote(notes, getCenter())])}><Plus size={16} aria-hidden="true"/>Ajouter un post-it</button>
    {notes.length ? <ul className="private-list" aria-label="Mes objets privés">{notes.map((note, index) => <PrivateListItem key={note.id} note={note} index={index} mode={mode} removed={() => addButton.current?.focus()}/>)}</ul> : <p className="field-hint">Vous n’avez encore rien posé en privé.</p>}
    {mode.error && <p className="form-error" role="alert">{mode.error}</p>}
    <p className="field-hint">{notes.length} sur {privateNoteLimits.perPerson}. Vos textes s’enregistrent seuls.</p>
  </>;
}

/** Ce qui n’est pas parti pendant la manche. Ce texte n’existe plus qu’ici : une copie refusée le montre, au lieu de se taire. */
function UnsavedBar({ mode, active }: { mode: PrivateMode; active: boolean }) {
  const { texts, removals, drawings } = mode.unsaved;
  const text = texts.join('\n\n');
  const [attempt, setAttempt] = useState<{ text: string; copied: boolean }>();
  const field = useRef<HTMLTextAreaElement>(null);
  const answer = attempt?.text === text ? attempt : undefined;
  useEffect(() => { if (answer?.copied === false) field.current?.select(); }, [answer]);
  async function copy() {
    let copied = true;
    try { await navigator.clipboard.writeText(text); } catch { copied = false; }
    setAttempt({ text, copied });
  }

  const writing = active && mode.permissions?.canSubmit;
  return <section className="voting-bar private-bar" data-wide aria-label={writing ? 'Texte à reprendre' : 'Mode privé terminé'}>
    <VenetianMask size={20} aria-hidden="true"/>
    <p role="alert"><strong>{writing ? 'À vérifier avant de continuer' : active ? 'Vous ne pouvez plus écrire' : 'Le mode privé est terminé'}</strong>
      {texts.length > 0 && <span>Texte non confirmé : {count(texts.length)}. Regardez le tableau avant de le reposer.</span>}
      {removals > 0 && <span>Retrait non confirmé : {count(removals)}. Supprimez-le s’il est sur le tableau.</span>}
      {drawings > 0 && <span>Dessin non confirmé : {count(drawings)}. Regardez le tableau avant de le refaire.</span>}</p>
    <div>{texts.length > 0 && <button type="button" className="voting-bar__quiet" onClick={() => void copy()}>Copier le texte</button>}
      <button type="button" className="voting-bar__main" onClick={mode.dismissUnsaved}>Fermer</button></div>
    {answer?.copied && <p className="voting-bar__hint" role="status">Texte copié.</p>}
    {answer?.copied === false && <>
      <p className="voting-bar__hint" role="alert">Le navigateur a refusé la copie. Le texte est sélectionné : copiez-le depuis ce champ.</p>
      <textarea ref={field} readOnly rows={3} aria-label="Texte à copier" value={text}/>
    </>}
  </section>;
}

/** Barre noire du mode privé, visible de tous jusqu’à la révélation. */
export default function PrivateBar({ mode, active, getCenter }: { mode: PrivateMode; active: boolean; getCenter: () => Point }) {
  const [list, setList] = useState<HTMLElement | null>(null);
  const [confirming, setConfirming] = useState<{ anchor: HTMLElement; action: 'close' | 'reveal-own' }>();
  const { round, permissions, notes, outlines, busy, error, unsaved } = mode;
  const [introduced, setIntroduced] = useState<string>();
  useEffect(() => { setList(null); setConfirming(undefined); }, [round?.id]);

  // Un texte non confirmé passe avant le reste, même pendant la manche suivante : quitter la page le perdrait.
  if (unsaved.texts.length || unsaved.removals || unsaved.drawings) return <UnsavedBar mode={mode} active={active}/>;
  if (!active) return null;

  const others = outlines.length ? `${count(outlines.length)} des autres` : 'rien des autres pour l’instant';
  if (!round || !permissions?.canSubmit) return <PrivateNotice detail={round && outlines.length ? `${count(outlines.length)} à découvrir à la fin` : 'Tout apparaîtra à la fin'}/>;
  const canReveal = permissions.canRevealOwn && notes.length > 0 && round.allowSelfReveal;
  const close = (restore = true) => { if (restore) confirming?.anchor.focus(); setConfirming(undefined); };
  return <section className="voting-bar private-bar" data-wide={permissions.canClose || canReveal || undefined} data-joined aria-label="Mode privé en cours">
    <VenetianMask size={20} aria-hidden="true"/>
    <p><strong>Mode privé</strong><span>{`${count(notes.length)} à vous · ${others}`}</span></p>
    <div>
      <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label="Mes objets en liste" title="Mes objets en liste" aria-haspopup="dialog" onClick={event => setList(event.currentTarget)}><ListChecks size={18} aria-hidden="true"/></button>
      {canReveal && <button type="button" className="voting-bar__quiet" aria-haspopup="dialog" onClick={event => setConfirming({ anchor: event.currentTarget, action: 'reveal-own' })}>Révéler les miens</button>}
      {permissions.canClose && <button type="button" className="voting-bar__main" aria-haspopup="dialog" onClick={event => setConfirming({ anchor: event.currentTarget, action: 'close' })}>Tout révéler</button>}
    </div>
    {error && !confirming && !list ? <p className="voting-bar__hint" role="alert">{error}</p>
      : mode.offline ? <p className="voting-bar__hint" role="status">Connexion interrompue. Gardez cette page ouverte : vos derniers changements partiront dès son retour.</p>
      : <p className="voting-bar__hint">Posez vos post-it, textes, formes, traits, images et tableaux. Personne d’autre ne les voit avant la fin. Ce qui était déjà là reste commun.
        {!round.anonymous && ' Les auteurs seront affichés.'}</p>}
    {!permissions.canConfigure && !notes.length && !mode.editingId && introduced !== round.id && <PrivateIntro key={round.id} anonymous={round.anonymous} done={() => setIntroduced(round.id)}/>}
    {confirming && <FacilitationWindow anchor={confirming.anchor} title={confirming.action === 'close' ? 'Tout révéler ?' : 'Révéler vos objets ?'} align="center" close={close}>
      <p className="field-hint">{confirming.action === 'close' ? `${count(notes.length + outlines.length)} : tout le monde pourra les voir et le mode privé s’arrêtera.` : `${count(notes.length)} : tout le monde pourra les voir. Le mode privé continue.`}
        {' '}{round.anonymous ? 'Les auteurs ne seront pas affichés.' : 'Le nom de chaque auteur sera affiché.'}</p>
      {confirming.action === 'reveal-own' && round.anonymous && <p className="field-hint">Vos objets apparaîtront ensemble : on pourra deviner qu’ils viennent de la même personne.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="facilitation-actions">
        <button type="button" className="button button-secondary" data-initial-focus onClick={() => close()}>Annuler</button>
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void mode.perform({ action: confirming.action }).then(done => { if (done) close(false); })}>{busy ? 'Envoi…' : 'Révéler'}</button>
      </div>
    </FacilitationWindow>}
    {list && <FacilitationWindow anchor={list} title="Mes objets privés" align="center" close={restore => { setList(null); if (restore) list.focus(); }}><PrivateList mode={mode} getCenter={getCenter}/></FacilitationWindow>}
  </section>;
}
