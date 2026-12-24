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
import { plural, t, tc } from '../i18n/text.ts';

/** Réglages avant de commencer, puis état de la manche en cours. */
export function PrivateSetup({ mode, active, canStart, blocked, started }: {
  mode: PrivateMode; active: boolean; canStart: boolean; blocked?: string; started: () => void;
}) {
  const [authors, setAuthors] = useState(false);
  const [othersClose, setOthersClose] = useState(false);
  const [ownReveal, setOwnReveal] = useState(false);
  const { round, permissions, busy, error } = mode;
  if (active) return round ? <div className="facilitation-form">
    <p className="field-hint">{t('Le mode privé est en cours.')}{' '}{round.anonymous ? t('Les auteurs ne seront pas affichés.') : t('Les auteurs seront affichés à la fin.')}{' '}{t('Terminez-le depuis la barre en haut du tableau.')}</p>
    {permissions?.canConfigure && <label className="facilitation-switch"><span>{t('Chacun peut révéler ses objets avant la fin')}</span>
      <input type="checkbox" role="switch" checked={round.allowSelfReveal} disabled={busy} onChange={event => void mode.perform({ action: 'settings', allowSelfReveal: event.target.checked })}/></label>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div> : <p className="field-hint" role="status">{t('Connexion au mode privé…')}</p>;
  if (blocked || !canStart) return <p className="field-hint">{blocked ?? t('Reconnectez-vous au tableau pour lancer le mode privé.')}</p>;
  return <form className="facilitation-form" aria-busy={busy} onSubmit={event => {
    event.preventDefault();
    void mode.perform({ action: 'start', anonymous: !authors, allowOthersToClose: othersClose, allowSelfReveal: ownReveal }).then(done => { if (done) started(); });
  }}>
    <p className="field-hint">{t('Chacun pose post-it, textes, formes, traits, images et tableaux sur le tableau sans voir ceux des autres. Tout apparaît ensemble à la fin.')}</p>
    <p className="field-hint">{t('Restent visibles de tous : les étiquettes, les commentaires, le titre du tableau, les consignes de présentation et les jalons.')}</p>
    <label className="facilitation-switch"><span>{t('Afficher les auteurs à la fin')}</span>
      <input type="checkbox" role="switch" data-initial-focus checked={authors} onChange={event => setAuthors(event.target.checked)}/></label>
    <label className="facilitation-switch"><span>{t('Les autres éditeurs peuvent terminer')}</span>
      <input type="checkbox" role="switch" checked={othersClose} onChange={event => setOthersClose(event.target.checked)}/></label>
    <label className="facilitation-switch"><span>{t('Chacun peut révéler ses objets avant la fin')}</span>
      <input type="checkbox" role="switch" checked={ownReveal} onChange={event => setOwnReveal(event.target.checked)}/></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button type="submit" className="button button-primary" disabled={busy}>{busy ? t('Lancement…') : t('Lancer le mode privé')}</button>
  </form>;
}

function listed({ object }: PrivateNote, number: number) {
  switch (object?.type) {
    case undefined: return { kind: t('Post-it'), field: t('Texte du post-it {number}', { number }), remove: t('Supprimer le post-it {number}', { number }) };
    case 'text': return { kind: t('Texte'), field: t('Texte du texte {number}', { number }), remove: t('Supprimer le texte {number}', { number }) };
    case 'pen': return { kind: t('Dessin'), remove: t('Supprimer le dessin {number}', { number }) };
    case 'line': case 'arrow': return { kind: t('Trait'), remove: t('Supprimer le trait {number}', { number }) };
    case 'image': return { kind: t('Image'), remove: t('Supprimer l’image {number}', { number }) };
    case 'table': return { kind: tc('à cases', 'Tableau'), remove: t('Supprimer le tableau {number}', { number }) };
    default: return { kind: t('Forme'), field: t('Texte de la forme {number}', { number }), remove: t('Supprimer la forme {number}', { number }) };
  }
}

function PrivateListItem({ note, index, mode, removed }: { note: PrivateNote; index: number; mode: PrivateMode; removed: () => void }) {
  const before = useRef<PrivateNote>(undefined);
  const { endTyping } = mode;
  // Une saisie s’annule d’un bloc, même si la fenêtre se ferme avant de quitter le champ.
  const finish = () => { if (before.current) endTyping(note.id, before.current); before.current = undefined; };
  const finishing = useRef(finish);
  finishing.current = finish;
  useEffect(() => () => finishing.current(), []);
  const { kind, field, remove } = listed(note, index + 1);
  return <li style={{ borderColor: note.object ? note.object.stroke ?? note.object.color ?? '#33404b' : note.color }}>
    {!isWritable(note) ? <p>{privateWords(note) ? t('{kind} : {words}', { kind, words: privateWords(note) }) : kind}</p> : <textarea rows={2} aria-label={field} placeholder={t('Écrire ici')} maxLength={privateNoteLimits.text} value={note.text}
      onFocus={() => { before.current = note; }} onBlur={finish} onChange={event => mode.change(note.id, { text: event.target.value }, true)}/>}
    <button type="button" className="facilitation-icon" aria-label={remove} onClick={() => { mode.remove(note.id); removed(); }}><Trash2 size={16} aria-hidden="true"/></button>
  </li>;
}

/** Les mêmes notes sans viser le tableau : au clavier, au lecteur d’écran ou sur un petit écran. */
function PrivateList({ mode, getCenter }: { mode: PrivateMode; getCenter: () => Point }) {
  const { notes } = mode;
  const addButton = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={addButton} type="button" className="button button-secondary" data-initial-focus onClick={() => mode.add([nextPrivateNote(notes, getCenter())])}><Plus size={16} aria-hidden="true"/>{t('Ajouter un post-it')}</button>
    {notes.length ? <ul className="private-list" aria-label={t('Mes objets privés')}>{notes.map((note, index) => <PrivateListItem key={note.id} note={note} index={index} mode={mode} removed={() => addButton.current?.focus()}/>)}</ul> : <p className="field-hint">{t('Vous n’avez encore rien posé en privé.')}</p>}
    {mode.error && <p className="form-error" role="alert">{mode.error}</p>}
    <p className="field-hint">{t('{count} sur {perPerson}. Vos textes s’enregistrent seuls.', { count: notes.length, perPerson: privateNoteLimits.perPerson })}</p>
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
  return <section className="voting-bar private-bar" data-wide aria-label={writing ? t('Texte à reprendre') : t('Mode privé terminé')}>
    <VenetianMask size={20} aria-hidden="true"/>
    <p role="alert"><strong>{writing ? t('À vérifier avant de continuer') : active ? t('Vous ne pouvez plus écrire') : t('Le mode privé est terminé')}</strong>
      {texts.length > 0 && <span>{plural(texts.length, 'Texte non confirmé : {count} objet. Regardez le tableau avant de le reposer.', 'Texte non confirmé : {count} objets. Regardez le tableau avant de le reposer.', { count: texts.length })}</span>}
      {removals > 0 && <span>{plural(removals, 'Retrait non confirmé : {count} objet. Supprimez-le s’il est sur le tableau.', 'Retrait non confirmé : {count} objets. Supprimez-le s’il est sur le tableau.', { count: removals })}</span>}
      {drawings > 0 && <span>{plural(drawings, 'Dessin non confirmé : {count} objet. Regardez le tableau avant de le refaire.', 'Dessin non confirmé : {count} objets. Regardez le tableau avant de le refaire.', { count: drawings })}</span>}</p>
    <div>{texts.length > 0 && <button type="button" className="voting-bar__quiet" onClick={() => void copy()}>{t('Copier le texte')}</button>}
      <button type="button" className="voting-bar__main" onClick={mode.dismissUnsaved}>{t('Fermer')}</button></div>
    {answer?.copied && <p className="voting-bar__hint" role="status">{t('Texte copié.')}</p>}
    {answer?.copied === false && <>
      <p className="voting-bar__hint" role="alert">{t('Le navigateur a refusé la copie. Le texte est sélectionné : copiez-le depuis ce champ.')}</p>
      <textarea ref={field} readOnly rows={3} aria-label={t('Texte à copier')} value={text}/>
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

  const others = outlines.length ? plural(outlines.length, '{count} objet des autres', '{count} objets des autres', { count: outlines.length }) : t('rien des autres pour l’instant');
  if (!round || !permissions?.canSubmit) return <PrivateNotice detail={round && outlines.length ? plural(outlines.length, '{count} objet à découvrir à la fin', '{count} objets à découvrir à la fin', { count: outlines.length }) : t('Tout apparaîtra à la fin')}/>;
  const canReveal = permissions.canRevealOwn && notes.length > 0 && round.allowSelfReveal;
  const close = (restore = true) => { if (restore) confirming?.anchor.focus(); setConfirming(undefined); };
  return <section className="voting-bar private-bar" data-wide={permissions.canClose || canReveal || undefined} data-joined aria-label={t('Mode privé en cours')}>
    <VenetianMask size={20} aria-hidden="true"/>
    <p><strong>{t('Mode privé')}</strong><span>{`${plural(notes.length, '{count} objet à vous', '{count} objets à vous', { count: notes.length })} · ${others}`}</span></p>
    <div>
      <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label={t('Mes objets en liste')} title={t('Mes objets en liste')} aria-haspopup="dialog" onClick={event => setList(event.currentTarget)}><ListChecks size={18} aria-hidden="true"/></button>
      {canReveal && <button type="button" className="voting-bar__quiet" aria-haspopup="dialog" onClick={event => setConfirming({ anchor: event.currentTarget, action: 'reveal-own' })}>{t('Révéler les miens')}</button>}
      {permissions.canClose && <button type="button" className="voting-bar__main" aria-haspopup="dialog" onClick={event => setConfirming({ anchor: event.currentTarget, action: 'close' })}>{t('Tout révéler')}</button>}
    </div>
    {error && !confirming && !list ? <p className="voting-bar__hint" role="alert">{error}</p>
      : mode.offline ? <p className="voting-bar__hint" role="status">{t('Connexion interrompue. Gardez cette page ouverte : vos derniers changements partiront dès son retour.')}</p>
      : <p className="voting-bar__hint">{t('Posez vos post-it, textes, formes, traits, images et tableaux. Personne d’autre ne les voit avant la fin. Ce qui était déjà là reste commun.')}
        {!round.anonymous && ` ${t('Les auteurs seront affichés.')}`}</p>}
    {!permissions.canConfigure && !notes.length && !mode.editingId && introduced !== round.id && <PrivateIntro key={round.id} anonymous={round.anonymous} done={() => setIntroduced(round.id)}/>}
    {confirming && <FacilitationWindow anchor={confirming.anchor} title={confirming.action === 'close' ? t('Tout révéler ?') : t('Révéler vos objets ?')} align="center" close={close}>
      <p className="field-hint">{confirming.action === 'close' ? plural(notes.length + outlines.length, '{count} objet : tout le monde pourra les voir et le mode privé s’arrêtera.', '{count} objets : tout le monde pourra les voir et le mode privé s’arrêtera.', { count: notes.length + outlines.length }) : plural(notes.length, '{count} objet : tout le monde pourra les voir. Le mode privé continue.', '{count} objets : tout le monde pourra les voir. Le mode privé continue.', { count: notes.length })}
        {' '}{round.anonymous ? t('Les auteurs ne seront pas affichés.') : t('Le nom de chaque auteur sera affiché.')}</p>
      {confirming.action === 'reveal-own' && round.anonymous && <p className="field-hint">{t('Vos objets apparaîtront ensemble : on pourra deviner qu’ils viennent de la même personne.')}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="facilitation-actions">
        <button type="button" className="button button-secondary" data-initial-focus onClick={() => close()}>{t('Annuler')}</button>
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void mode.perform({ action: confirming.action }).then(done => { if (done) close(false); })}>{busy ? t('Envoi…') : t('Révéler')}</button>
      </div>
    </FacilitationWindow>}
    {list && <FacilitationWindow anchor={list} title={t('Mes objets privés')} align="center" close={restore => { setList(null); if (restore) list.focus(); }}><PrivateList mode={mode} getCenter={getCenter}/></FacilitationWindow>}
  </section>;
}
