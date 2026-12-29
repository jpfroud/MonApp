import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { votableKind, votableKinds, votesPerPersonLimit, votingNameLimit, votingSelectionLimit, type VotableKind } from '../../server/voting-objects.mjs';
import type { BoardObject } from '../model';
import { objectKindLabels } from '../object-kinds';
import type { VotingStart } from './voting-api';
import { fewVotersWarning } from './voting-text';
import './facilitation.css';
import './voting.css';
import { t } from '../i18n/text.ts';
import { DiscardQuestion } from '../ui';
import { useUnsavedWriting, WindowWriting, WritingWindow } from '../unsaved-writing';

/** Objets visés par la sélection : une zone désigne son contenu, ou elle-même si elle est vide. */
export function votableSelection(objects: readonly BoardObject[], selectedIds: readonly string[]) {
  const chosen = new Set(selectedIds);
  const parents = new Map(objects.map(object => [object.id, object.frameParentId ?? null]));
  const filled = new Set<string>();
  const inside = objects.filter(object => {
    if (object.type === 'frame' || votableKind(object) === null) return false;
    if (chosen.has(object.id)) return true;
    const visited = new Set<string>();
    for (let parent = parents.get(object.id); parent && !visited.has(parent); parent = parents.get(parent)) {
      visited.add(parent);
      if (chosen.has(parent)) { filled.add(parent); return true; }
    }
    return false;
  });
  return [...inside, ...objects.filter(object => object.type === 'frame' && chosen.has(object.id) && !filled.has(object.id))].map(object => object.id);
}

/** Réglage gardé pendant que l’animation trace sur le tableau la partie soumise au vote. */
export type VotingDraft = { id: string; name: string; votes: number; closers: 'owner' | 'editors'; kinds: ReadonlySet<VotableKind>;
  area?: readonly string[] };

/** Fenêtre du réglage, au centre du tableau assombri. */
export function VotingSetupWindow({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [writing] = useState(() => new WindowWriting());
  const [asking, setAsking] = useState(false);
  const [raised, setRaised] = useState(0);
  const leave = () => { if (writing.holds()) setAsking(true); else close(); };
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    element.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="facilitation-window voting-window" aria-label={title} onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); leave(); }} onKeyDown={event => event.stopPropagation()}
    onClose={event => {
      if (event.target !== event.currentTarget || !event.currentTarget.isConnected || event.currentTarget.open) return;
      // Le navigateur ferme parfois la fenêtre sans rien demander à la page.
      event.currentTarget.showModal();
      setRaised(count => count + 1);
      leave();
    }}>
    <header><h2>{title}</h2><button type="button" className="facilitation-icon" aria-label={t('Fermer')} onClick={leave}><X size={18} aria-hidden="true"/></button></header>
    <WritingWindow value={writing}>{children}</WritingWindow>
    {asking && <DiscardQuestion key={raised} keep={() => setAsking(false)} discard={() => { writing.drop(); setAsking(false); close(); }}/>}
  </dialog>;
}

/** Réglage d’un vote : nom, voix par personne, objets et personnes qui peuvent terminer. */
export default function VotingSetup({ objects, selectedIds, busy, error, blocked, start, draft, trace }: {
  /** Réglage repris après le tracé, et commande qui le lance. */
  draft?: VotingDraft; trace: (draft: VotingDraft) => void;
  objects: readonly BoardObject[]; selectedIds: readonly string[]; busy: boolean; error: string; blocked?: string; /** Faux : le vote n’est pas parti. */ start: (round: VotingStart) => Promise<boolean>;
}) {
  const [name, setName] = useState(draft?.name ?? '');
  const [votes, setVotes] = useState(draft?.votes ?? 1);
  const writing = useUnsavedWriting(name);
  const [closers, setClosers] = useState<'owner' | 'editors'>(draft?.closers ?? 'owner');
  const [kinds, setKinds] = useState<ReadonlySet<VotableKind>>(() => draft?.kinds ?? new Set(votableKinds.filter(kind => kind !== 'frame')));
  const [selection] = useState(() => votableSelection(objects, selectedIds));
  const area = draft?.area && votableSelection(objects, draft.area);
  const [scope, setScope] = useState<'board' | 'selection' | 'area'>(draft ? draft.area ? 'area' : 'board' : selection.length > 1 && selection.length <= votingSelectionLimit ? 'selection' : 'board');
  /** La souris et le doigt tracent aussitôt ; au clavier, une flèche ne fait que choisir, puis « Tracer » commence. */
  const pointed = useRef(false);
  const [id] = useState(() => draft?.id ?? crypto.randomUUID());
  /** Une sélection garde tout ce qu’elle désigne, zones comprises, sauf les types décochés. */
  const [left, setLeft] = useState<ReadonlySet<VotableKind>>(new Set());
  const aim = (next: typeof scope) => { setScope(next); setLeft(new Set()); };
  const aimed = scope === 'selection' ? selection : scope === 'area' ? area ?? [] : null;
  const inScope = aimed && new Set(aimed);
  const wants = (kind: VotableKind) => aimed ? !left.has(kind) : kinds.has(kind);
  const counts = new Map<VotableKind, number>();
  const wanted: string[] = [];
  for (const object of objects) {
    if (inScope && !inScope.has(object.id)) continue;
    const kind = votableKind(object);
    if (!kind) continue;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    if (inScope && wants(kind)) wanted.push(object.id);
  }
  const present = votableKinds.filter(kind => counts.has(kind));
  /** Le tracé garde le réglage : rien n’est perdu en fermant la fenêtre. */
  const hand = (kept: VotingDraft) => { writing.done(); trace(kept); };
  const listed = aimed && wanted;
  const tooMany = Boolean(listed && listed.length > votingSelectionLimit);
  const targets = listed ? listed.length : present.reduce((total, kind) => total + (kinds.has(kind) ? counts.get(kind)! : 0), 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !targets || tooMany) return;
    writing.done();
    void start({ action: 'start', id, name: name.trim() || t('Vote'), votes, closers, kinds: listed ? [] : votableKinds.filter(kind => kinds.has(kind)),
      objectIds: listed }).then(started => { if (!started) writing.again(); });
  }

  if (blocked) return <p className="field-hint" role="status">{blocked}</p>;
  const noKind = !present.some(wants);
  const choose = (kind: VotableKind, on: boolean) => (aimed ? setLeft : setKinds)(current => {
    const next = new Set(current);
    if (on === !aimed) next.add(kind); else next.delete(kind);
    return next;
  });
  const chooseAll = (on: boolean) => { if (aimed) setLeft(new Set(on ? [] : present)); else setKinds(new Set(on ? present : [])); };
  const kindBoxes = present.length > 0 && (!aimed || present.length > 1) && <div className="facilitation-kinds">{present.map(kind => <label key={kind}>
    <input type="checkbox" checked={wants(kind)} onChange={event => choose(kind, event.target.checked)}/>{objectKindLabels[kind]}<span>{counts.get(kind)}</span></label>)}
    <button type="button" className="text-button" onClick={() => chooseAll(noKind)}>{noKind ? t('Tout cocher') : t('Tout décocher')}</button></div>;
  return <form className="facilitation-form voting-setup" onSubmit={submit} aria-busy={busy}>
    <div className="voting-setup__columns"><div>
    <label className="facilitation-field"><span>{t('Nom du vote')}</span>
      <input type="text" value={name} maxLength={votingNameLimit} placeholder={t('Que choisir en premier ?')} data-initial-focus onChange={event => setName(event.target.value)}/></label>
    <div className="voting-stepper" role="group" aria-label={t('Votes par personne')}><span>{t('Votes par personne')}</span>
      <button type="button" className="facilitation-icon" aria-label={t('Un vote de moins')} disabled={votes <= 1} onClick={() => setVotes(votes - 1)}><Minus size={16} aria-hidden="true"/></button>
      <output aria-live="polite">{votes}</output>
      <button type="button" className="facilitation-icon" aria-label={t('Un vote de plus')} disabled={votes >= votesPerPersonLimit} onClick={() => setVotes(votes + 1)}><Plus size={16} aria-hidden="true"/></button></div>
    <fieldset className="facilitation-choices">
      <legend>{t('Qui peut terminer le vote')}</legend>
      <label><input type="radio" name="voting-closers" checked={closers === 'owner'} onChange={() => setClosers('owner')}/>{t('Les personnes qui animent')}</label>
      <label><input type="radio" name="voting-closers" checked={closers === 'editors'} onChange={() => setClosers('editors')}/>{t('Toute personne qui modifie le tableau')}</label>
    </fieldset></div>
    <fieldset className="facilitation-choices" onKeyDown={() => { pointed.current = false; }}>
      <legend>{t('Où voter')}</legend>
      <label><input type="radio" name="voting-scope" checked={scope === 'board'} onChange={() => aim('board')}/>{t('Tout le tableau')}</label>
      {scope === 'board' && kindBoxes}
      <label data-disabled={!selection.length || selection.length > votingSelectionLimit || undefined}>
        <input type="radio" name="voting-scope" checked={scope === 'selection'} disabled={!selection.length || selection.length > votingSelectionLimit} onChange={() => aim('selection')}/>
        {selection.length ? t('La sélection ({count})', { count: selection.length }) : t('La sélection')}</label>
      {scope === 'selection' && kindBoxes}
      <div className="voting-area"><label onPointerDown={() => { pointed.current = true; }}><input type="radio" name="voting-scope" checked={scope === 'area'}
        onChange={() => { if (area || !pointed.current) aim('area'); else hand({ id, name, votes, closers, kinds }); }}/>{area ? t('Une partie du tableau ({count})', { count: area.length }) : t('Une partie du tableau')}</label>
        {(area || scope === 'area') && <button type="button" className="text-button" onClick={() => hand({ id, name, votes, closers, kinds, area: draft?.area })}>{area ? t('Tracer de nouveau') : t('Tracer')}</button>}</div>
      {scope === 'area' && kindBoxes}
      {(tooMany || selection.length > votingSelectionLimit) && <p className="field-hint">{t('Un vote accepte {votingSelectionLimit} objets choisis au plus.', { votingSelectionLimit })}</p>}
    </fieldset></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <footer><p className="field-hint">{targets ? t('Le vote est anonyme : seuls les totaux sont montrés. {fewVotersWarning}', { fewVotersWarning }) : scope === 'area' ? area ? t('Cette partie ne contient aucun objet votable.') : t('Tracez d’abord la partie du tableau.') : t('Aucun objet du tableau ne correspond.')}</p>
    <button type="submit" className="button button-primary" disabled={busy || !targets || tooMany}>{busy ? t('Lancement…') : t('Lancer le vote')}</button></footer>
  </form>;
}
