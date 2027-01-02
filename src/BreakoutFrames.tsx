import { useEffect, useRef, useState } from 'react';
import { cutText } from '../server/voting-objects.mjs';
import type { BoardObject, Presence } from './model';
import './breakout-frames.css';
import { locale, plural, t } from './i18n/text.ts';
import { foldText } from '../server/fold-text.mjs';

type Group = { frameId: string; name: string };
type Assignment = { userId: string; frameId: string };

export interface BreakoutSession {
  id: string;
  rooms: Array<Group & { count: number }>;
  frameId: string | null;
  host: { id: string; name: string };
  lockNavigation?: true;
  canControl?: true;
  assignments?: Assignment[];
}

export type BreakoutAction =
  | { type: 'breakout-start'; rooms: Group[]; assignments: Assignment[]; lockNavigation?: true }
  | { type: 'breakout-join'; id: string; frameId: string }
  | { type: 'breakout-assign'; id: string; userId: string; frameId: string | null }
  | { type: 'breakout-leave' | 'breakout-stop'; id: string };

interface Props {
  session: BreakoutSession | null;
  canManage: boolean;
  /** Le propriétaire peut aussi fermer les groupes ouverts par une autre personne. */
  canStop: boolean;
  ready: boolean;
  blocked: string;
  error: string;
  frames: readonly BoardObject[];
  editors: ReadonlyArray<Pick<Presence, 'name' | 'userId'>>;
  copyFrames: (sourceId: string, count: number) => Promise<Group[]>;
  send: (action: BreakoutAction) => boolean;
  refocus: (frameId: string) => void;
}

const maximumRooms = 100;
const roomNameLimit = 80;

export default function BreakoutFrames(props: Props) {
  return <div className="breakout-frames">
    {props.error && <p role="alert" className="form-error">{props.error}</p>}
    {props.session
      ? <ActiveGroups key={props.session.id} {...props} session={props.session}/>
      : props.canManage ? <PrepareGroups {...props}/>
        : <p role="status" className="field-hint">{t('Aucun groupe d’atelier en cours.')}</p>}
  </div>;
}

function PrepareGroups({ ready, frames, editors, blocked, error, send, copyFrames }: Props) {
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [assignments, setAssignments] = useState<ReadonlyMap<string, string>>(new Map());
  const [query, setQuery] = useState('');
  const [lockNavigation, setLockNavigation] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [copyCount, setCopyCount] = useState('3');
  const startedAt = useRef(Number.NEGATIVE_INFINITY);
  // Refusée, la demande peut repartir aussitôt.
  useEffect(() => { if (error) startedAt.current = Number.NEGATIVE_INFINITY; }, [error]);
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const rooms = frames.filter(frame => names.has(frame.id))
    .map(frame => ({ frameId: frame.id, name: names.get(frame.id) ?? '' }));
  const visibleFrames = frames.filter(frame => !query || foldText(frame.text ?? '').includes(foldText(query)));
  const canStart = ready && !copying && !blocked && rooms.length >= 2 && rooms.every(({ name }) => name.trim().length > 0);
  const availableCopies = maximumRooms - rooms.length;
  const copies = Number(copyCount);
  const canCopy = ready && !copying && frames.some(frame => frame.id === sourceId) && Number.isInteger(copies) && copies >= 2 && copies <= availableCopies;

  async function duplicateFrames() {
    if (!canCopy) return;
    setCopying(true);
    setCopyError('');
    setCopyMessage('');
    try {
      const created = await copyFrames(sourceId, copies);
      setNames(current => new Map([...current, ...created.map(({ frameId, name }) => [frameId, name] as const)]));
      setCopyMessage(t('{count} zones créées et sélectionnées.', { count: created.length }));
    } catch (error) {
      setCopyError(error instanceof Error ? error.message : t('Les zones n’ont pas pu être créées.'));
    } finally { setCopying(false); }
  }

  return <form className="stack-form" noValidate onSubmit={event => {
    event.preventDefault();
    // Une seconde demande serait refusée, et son refus resterait affiché sur des groupes bien ouverts.
    if (!canStart || performance.now() - startedAt.current < 3_000) return;
    const validFrames = new Set(rooms.map(({ frameId }) => frameId));
    const sent = send({ type: 'breakout-start', rooms: rooms.map(room => ({ ...room, name: room.name.trim() })), ...(lockNavigation && { lockNavigation: true }),
      assignments: editors.flatMap(({ userId }) => {
        const frameId = assignments.get(userId);
        return frameId && validFrames.has(frameId) ? [{ userId, frameId }] : [];
      }) });
    if (sent) startedAt.current = performance.now();
  }}>
    <p className="dialog-subtitle">{t('Choisissez les zones dans lesquelles les éditeurs travailleront en groupe. Chacun peut changer de groupe pendant l’atelier.')}</p>
    {blocked && <p className="field-hint" role="status">{blocked}</p>}
    {!ready && <p className="field-hint" role="status">{t('La connexion au tableau est nécessaire.')}</p>}
    {frames.length < 2 && <p className="field-hint">{t('Sélectionnez deux zones visibles ou créez des copies d’une zone pour démarrer.')}</p>}
    {frames.length > 0 && <details className="breakout-copies">
      <summary>{t('Créer des copies d’une zone')}</summary>
      <div className="breakout-control">
        <label>{t('Zone à copier')}<select value={sourceId} disabled={copying} onChange={event => setSourceId(event.currentTarget.value)}>
          <option value="">{t('Choisir une zone')}</option>{frames.map(frame => <option key={frame.id} value={frame.id}>{frame.text?.trim() || t('Zone sans titre')}</option>)}
        </select></label>
        <label>{t('Nombre de copies')}<input type="number" min={2} max={Math.max(2, availableCopies)} step={1}
          value={copyCount} disabled={copying || availableCopies < 2} onChange={event => setCopyCount(event.currentTarget.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            void duplicateFrames();
          }}/></label>
        <button type="button" className="button button-secondary" disabled={!canCopy} onClick={() => void duplicateFrames()}>
          {copying ? t('Création des copies…') : t('Créer les copies')}
        </button>
      </div>
      <p className="field-hint">{t('Un lot peut créer jusqu’à 200 objets, zones incluses.')}</p>
      {copyError && <p className="form-error" role="alert">{copyError}</p>}
      {copyMessage && <p className="field-hint" role="status">{copyMessage}</p>}
    </details>}
    {frames.length >= 2 && <>
      {frames.length > 8 && <label>{t('Filtrer les zones')}<input type="search" value={query} onChange={event => setQuery(event.currentTarget.value)}/></label>}
      <fieldset className="breakout-fieldset">
        <legend>{t('Zones des groupes')}</legend>
        <div className="breakout-list">
          {visibleFrames.map(frame => {
            const label = frame.text?.trim() || t('Zone sans titre');
            const selected = names.has(frame.id);
            return <div key={frame.id} className="breakout-frame-option">
              <label className="breakout-frame-check"><input type="checkbox" checked={selected}
                disabled={copying || !selected && rooms.length >= maximumRooms} onChange={event => {
                  const next = new Map(names);
                  if (event.currentTarget.checked) next.set(frame.id, cutText(label.replace(/\s+/gu, ' '), roomNameLimit));
                  else next.delete(frame.id);
                  setNames(next);
                }}/><span>{label}</span></label>
              {selected && <input type="text" aria-label={t('Nom du groupe pour « {label} »', { label })} value={names.get(frame.id) ?? ''}
                maxLength={roomNameLimit} required onChange={event => setNames(new Map(names).set(frame.id, event.currentTarget.value))}/>}
            </div>;
          })}
          {visibleFrames.length === 0 && <p className="field-hint">{t('Aucune zone correspondante.')}</p>}
        </div>
      </fieldset>
    </>}
    {rooms.length > 0 && editors.length > 0 && <fieldset className="breakout-fieldset">
      <legend>{t('Affectation facultative')}</legend>
      <div className="breakout-list breakout-assignments">
        {editors.map(editor => <label key={editor.userId}>{editor.name}<select
          aria-label={t('Groupe de {name}', { name: editor.name })} value={rooms.some(room => room.frameId === assignments.get(editor.userId)) ? assignments.get(editor.userId) : ''}
          onChange={event => setAssignments(new Map(assignments).set(editor.userId, event.currentTarget.value))}>
          <option value="">{t('Choisit son groupe')}</option>{rooms.map((room, index) => <option key={room.frameId} value={room.frameId}>{room.name || t('Groupe {number}', { number: index + 1 })}</option>)}
        </select></label>)}
      </div>
    </fieldset>}
    {frames.length >= 2 && <>
      <label className="breakout-frame-check"><input type="checkbox" checked={lockNavigation} aria-describedby="breakout-navigation-help"
        onChange={event => setLockNavigation(event.currentTarget.checked)}/>{t('Limiter la navigation à la zone du groupe')}</label>
      <p className="field-hint" id="breakout-navigation-help">{t('Les participants peuvent quitter leur groupe pour naviguer sur tout le tableau. Le partage du tableau régit les droits d’accès.')}</p>
    </>}
    <div className="dialog-actions"><button className="button button-primary" disabled={!canStart}>{t('Démarrer les groupes')}</button></div>
  </form>;
}

function ActiveGroups({ session, canStop, ready, editors, send, refocus }: Props & { session: BreakoutSession }) {
  const [target, setTarget] = useState('');
  const [destination, setDestination] = useState('');
  const current = session.rooms.find(room => room.frameId === session.frameId);
  const canAssign = ready && editors.some(person => person.userId === target)
    && (destination === '' || session.rooms.some(room => room.frameId === destination));
  return <>
    <p className="dialog-subtitle" role="status">{current ? t('Vous êtes dans « {name} ».', { name: current.name }) : t('{name} a ouvert les groupes.', { name: session.host.name })}</p>
    {session.lockNavigation && <p className="field-hint">{t('La navigation reste dans la zone du groupe jusqu’au départ du participant.')}</p>}
    <ul className="breakout-list breakout-room-list" aria-label={t('Groupes ouverts')}>
      {session.rooms.map(room => <li key={room.frameId}>
        <div><strong>{room.name}</strong><span className="field-hint">{plural(room.count, '1 personne affectée', '{count} personnes affectées', { count: room.count })}</span></div>
        {room.frameId === session.frameId
          ? <button type="button" className="button button-secondary" onClick={() => refocus(room.frameId)}>{t('Revenir à la zone')}</button>
          : <button type="button" className="button button-secondary" aria-label={t('Rejoindre {name}', { name: room.name })} disabled={!ready}
            onClick={() => send({ type: 'breakout-join', id: session.id, frameId: room.frameId })}>{t('Rejoindre')}</button>}
      </li>)}
    </ul>
    {session.canControl && editors.length > 0 && <form className="stack-form breakout-control" onSubmit={event => {
      event.preventDefault();
      if (canAssign) send({ type: 'breakout-assign', id: session.id, userId: target, frameId: destination || null });
    }}>
      <label>{t('Éditeur connecté')}<select value={target} onChange={event => {
        const id = event.currentTarget.value;
        setTarget(id);
        setDestination(session.assignments?.find(item => item.userId === id)?.frameId ?? '');
      }}>
        <option value="">{t('Choisir une personne')}</option>{editors.map(person => <option value={person.userId} key={person.userId}>{person.name}</option>)}
      </select></label>
      <label>{t('Groupe')}<select value={destination} onChange={event => setDestination(event.currentTarget.value)}>
        <option value="">{t('Sans groupe')}</option>{session.rooms.map(room => <option value={room.frameId} key={room.frameId}>{room.name}</option>)}
      </select></label>
      <button className="button button-secondary" disabled={!canAssign}>{t('Appliquer')}</button>
    </form>}
    <div className="dialog-actions">
      {current && <button type="button" className="button button-secondary" disabled={!ready}
        onClick={() => send({ type: 'breakout-leave', id: session.id })}>{t('Quitter mon groupe')}</button>}
      {(session.canControl || canStop) && <button type="button" className="button button-primary" disabled={!ready}
        onClick={() => send({ type: 'breakout-stop', id: session.id })}>{t('Terminer les groupes')}</button>}
    </div>
  </>;
}
