import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { followEndedNotice, heldLeaveDelay } from '../board-panels/follow-state';
import { useFollowedView, type ShowFollowedView } from '../board-panels/use-followed-view';
import { createCursorLayer } from '../live-playback/cursors';
import { viewInterval } from '../live-playback/followed-view';
import type { BoardObject, BoardView, FollowedOverlay, Point } from '../model';
import { writesInField } from '../typing/typed-keys';
import type { VisitorLiveConnection, VisitorPresenceChannel } from '../use-visitor-live';
import { createMotionSender } from '../motions/motion-sender';
import { createMotionOverlay } from '../motions/object-motions';
import type { MotionControl } from '../motions/use-object-motions';
import { createTypingOverlay, createTypingSender, type TypingControl } from '../typing/typing-previews';
import type { VisitorIdentity } from './identity';
import type { VisitorPerson, VisitorPresenceMessage } from './presence-messages';

type Followed = Pick<VisitorPerson, 'id' | 'name' | 'animal'>;
/** `ownColor` : la couleur sous laquelle les autres voient cette personne. */
type Room = { people: readonly VisitorPerson[]; ownColor?: string; total: number; followers: readonly VisitorPerson[]; followerCount: number };
const alone: Room = { people: [], total: 1, followers: [], followerCount: 0 };

/** Au plus un envoi par intervalle ; le dernier état d’un geste part toujours. */
function createPace(interval: number) {
  let timer = 0;
  let sentAt = -Infinity;
  function send(channel: VisitorPresenceChannel, message: object, immediate = false, every = interval) {
    window.clearTimeout(timer);
    const wait = channel.busy() ? interval : every - (performance.now() - sentAt);
    if (!immediate && wait > 0) {
      timer = window.setTimeout(send, Math.ceil(wait), channel, message);
      return;
    }
    sentAt = performance.now();
    channel.send(message);
  }
  return { send, cancel: () => window.clearTimeout(timer) };
}

/** Un message plus long fermerait la liaison d’un visiteur. */
const messageBytes = 1000;
const encoder = new TextEncoder();
/** Un serveur d’avant ne dit pas quel état du tableau remplace un geste fini : il reste montré le temps d’une relecture. */
const sceneDelay = 1000;

/** Qui est là, qui suit qui, et ce que cette page montre de soi : son nom, son curseur et sa vue. */
export function useVisitorPresence({ connection, identity, silent, suspended, saving, object, revision, showView, say }: {
  connection: VisitorLiveConnection | null;
  identity: VisitorIdentity;
  /** Pendant son vote, une personne ne montre ni son curseur ni sa vue. */
  silent: boolean;
  /** Un vote ou une manche privée arrête le suivi. */
  suspended: boolean;
  /** Un geste de cette page attend encore son enregistrement. */
  saving: () => boolean;
  /** Un objet tel que cette page le montre, modifications en route comprises. */
  object: (id: string) => BoardObject | undefined;
  /** État du tableau que cette page montre. */
  revision: number;
  showView: ShowFollowedView;
  say: (text: string) => void;
}) {
  const channel = connection?.presence ?? connection?.animators;
  /** Un lien en lecture voit et suit les animateurs, si le tableau le permet. Cette page n’envoie alors ni nom, ni curseur, ni vue. */
  const mute = !connection?.presence;
  const observe = connection?.observe;
  /** Vrai dès la première liaison : une coupure vide la liste des personnes sans fermer leur volet. */
  const [available, setAvailable] = useState(false);
  if (channel && !mute && !available) setAvailable(true);
  /** La liaison où cette page s’est présentée : le serveur refuse tout message avant. */
  const live = useRef<VisitorPresenceChannel>(undefined);
  const silentLink = useRef(false);
  const [cursorPace] = useState(() => createPace(42));
  const [viewPace] = useState(() => createPace(125));
  const [cursorLayer] = useState(createCursorLayer);
  const followedOverlay = useRef<FollowedOverlay>({});
  const moves = useRef(false);
  /** Ce serveur transmet qu’un objet lâché garde sa place : un plus ancien fermerait la liaison. */
  const keeps = useRef(false);
  /** Ce serveur accepte l’heure des gestes : un plus ancien fermerait la liaison. */
  const timed = useRef(false);
  const followed = useRef(false);
  const latestSaving = useRef(saving);
  latestSaving.current = saving;
  const paintedRevision = useRef(revision);
  // Après le canevas, qui prend les nouveaux objets dans le même temps : plus tôt, une image sortirait sans l’aperçu ni son texte.
  useEffect(() => { paintedRevision.current = revision; });
  /** L’état qui remplace ce que le dernier message efface. */
  const replacement = useRef<number>(undefined);
  const latestObject = useRef(object);
  latestObject.current = object;
  /** Ce que cette page ne montre pas d’elle : son curseur et sa frappe, puis sa vue. */
  const quiet = useRef({ cursor: false, view: false });
  // Dès ce rendu : le canevas annonce sa vue avant les effets de cette page.
  quiet.current.view = silent;
  const [typing] = useState(() => {
    const received = createTypingOverlay(() => {
      const wanted = replacement.current;
      return () => wanted === undefined || paintedRevision.current >= wanted;
    });
    const sender = createTypingSender({
      connection: () => {
        const channel = live.current;
        return channel && { waiting: channel.busy() ? Infinity : 0, post: message => {
          const { format: _, ...plain } = message;
          // Un long texte se verra à l’enregistrement : un ancien aperçu ne reste pas à sa place. Sa mise en forme cède la place d’abord.
          const fitting = [message, plain].find(typed => encoder.encode(JSON.stringify({ type: 'visitor-typing', ...typed })).length <= messageBytes);
          channel.send({ type: 'visitor-typing', ...(fitting ?? { epoch: message.epoch }) });
        } };
      },
      hidden: () => quiet.current.cursor,
      awaits: () => latestSaving.current(),
      resumes: true,
    });
    const control: TypingControl = { overlay: received.overlay, write: sender.write, finish: sender.finish };
    return { ...received, control, applyPolicy: sender.applyPolicy, setPrivate: sender.setPrivate, refresh: sender.refresh, close: sender.close };
  });
  useEffect(() => () => { typing.close(); typing.clear(); }, [typing]);
  const [motions] = useState(() => {
    const sender = createMotionSender({
      ready: () => moves.current && Boolean(live.current),
      busy: () => false,
      send: ({ at, kept, dropped, ...message }) => {
        const motion = { type: 'visitor-motion' as const, ...message, ...(keeps.current && { ...(kept && { kept }), ...(dropped && { dropped }) }), ...(timed.current && at !== undefined && { at }) };
        // Le serveur ferme la liaison d’un message plus long : un grand choix bouge à l’enregistrement.
        if (JSON.stringify(motion).length <= messageBytes) live.current?.send(motion);
      },
      awaits: () => latestSaving.current(),
      current: id => latestObject.current(id),
    });
    const received = createMotionOverlay(sender.isOwn, undefined, () => {
      const [wanted, until] = [replacement.current, performance.now() + sceneDelay];
      return () => wanted === undefined ? performance.now() >= until : paintedRevision.current >= wanted;
    });
    const control: MotionControl = { overlay: received.overlay, follow: sender.follow, finish: sender.finish };
    return { ...received, control, restart: sender.restart, close: sender.close };
  });
  useEffect(() => () => { motions.close(); motions.clear(); }, [motions]);
  const [room, setRoom] = useState(alone);
  const [following, setFollowing] = useState<Followed | null>(null);
  const [offer, setOffer] = useState<Followed | null>(null);
  // Une proposition ne survit pas à une activité qui arrête le suivi.
  if (offer && suspended) setOffer(null);
  const [heldBy, setHeldBy] = useState<string | null>(null);
  const [cursorHidden, setCursorHidden] = useState(false);
  const followingRef = useRef<Followed | null>(null);
  const held = Boolean(following && heldBy === following.id);
  const heldRef = useRef(held);
  const view = useRef<BoardView>(undefined);
  const sendsSize = useRef(false);
  const navigatedAt = useRef(-Infinity);
  const followedView = useFollowedView(Boolean(following), showView);
  useEffect(() => { heldRef.current = held; }, [held]);

  const settle = useCallback((person: Followed | null) => {
    followingRef.current = person;
    followedView.current = null;
    setFollowing(person);
    setHeldBy(null);
    setOffer(null);
  }, [followedView]);
  const follow = useCallback((person: Followed | null) => {
    if (followingRef.current?.id === person?.id || person && !live.current) return;
    settle(person);
    live.current?.send({ type: 'visitor-follow', id: person?.id ?? null });
  }, [settle]);

  const resend = useRef<() => void>(undefined);
  const receive = useRef<(message: VisitorPresenceMessage) => void>(undefined);
  useEffect(() => {
    receive.current = message => {
      const followed = followingRef.current;
      switch (message.type) {
        case 'visitor-followers': return setRoom(current => ({ ...current, followers: message.people, followerCount: message.count }));
        case 'visitor-follow-hold': return setHeldBy(message.active ? message.id : null);
        case 'visitor-follow-view':
          if (followed?.id !== message.id) return;
          followedView.current = message.view;
          if (followedOverlay.current.show?.(message.view, message.at)) return;
          return showView(message.view, () => followedView.current === message.view);
        case 'visitor-follow-ended':
          if (followed?.id !== message.id) return;
          // La demande repart : une reprise du suivi, partie pendant que ce message arrivait, ne reste pas en cours côté serveur.
          follow(null);
          return say(followEndedNotice(followed, message.reason));
        case 'visitor-focus-request': {
          const { id, name, mode } = message;
          if (followed?.id === id) return;
          // Qui écrit, lit un dialogue ou vient de bouger garde sa vue : l’invitation attend sa réponse.
          const busy = writesInField(document.activeElement)
            || document.querySelector('dialog[open], .board-app.is-presenting') || performance.now() - navigatedAt.current < 800;
          return mode === 'ask' || busy ? setOffer({ id, name }) : follow({ id, name });
        }
      }
    };
  }, [follow, followedView, say, settle, showView]);

  useEffect(() => {
    if (!channel || !observe) return;
    let self = '';
    let people: VisitorPerson[] = [];
    const arrange = () => cursorLayer.setPeople(people.filter(({ id }) => id !== self).map(({ id, name, color, animal }) => ({ userId: id, name, color, animal })));
    const stop = observe(message => {
      if (message.type === 'visitor-self') {
        self = message.id;
        if (message.typing) channel.send({ type: 'visitor-typing-watch', ...(message.typingWrites && { writes: true }) });
        timed.current = Boolean(message.paths);
        if (message.paths) channel.send({ type: 'visitor-paths-watch' });
        moves.current = Boolean(message.motions);
        keeps.current = (message.motions ?? 0) > 1;
        if (message.motions) channel.send({ type: 'visitor-motion-watch' });
        motions.restart();
        sendsSize.current = message.viewSize === true;
        if (sendsSize.current && view.current) resend.current?.();
        setRoom(current => ({ ...current, ownColor: message.color }));
      } else if (message.type === 'visitor-people') {
        people = message.people;
        arrange();
        setRoom(current => ({ ...current, people: people.filter(({ id }) => id !== self), total: message.total }));
        setOffer(current => current && people.some(({ id }) => id === current.id) ? current : null);
      } else if (message.type === 'visitor-cursors') {
        cursorLayer.setPlaces(message.cursors, message.at);
      } else if (message.type === 'visitor-cursor-paths') {
        cursorLayer.move(message.moves, message.at);
      } else if (message.type === 'visitor-typing' || message.type === 'visitor-typing-batch') {
        const previews = message.type === 'visitor-typing' ? [message] : message.previews;
        typing.receive({ updates: previews.map(({ type, person, ...preview }) => ({ ...preview, userId: person ?? '' })), removed: [] });
      } else if (message.type === 'visitor-typing-end') {
        replacement.current = message.revision;
        typing.receive({ updates: [], removed: message.ids });
      } else if (message.type === 'visitor-typing-rule') {
        typing.setPrivate(message.private);
        typing.applyPolicy(message.epoch);
        if (message.private) { typing.clear(); motions.clear(); }
      } else if (message.type === 'visitor-motions') {
        replacement.current = message.revision;
        motions.receive(message);
      }
      else receive.current?.(message);
    });
    return () => {
      stop();
      typing.applyPolicy(null);
      typing.clear();
      motions.clear();
      moves.current = keeps.current = timed.current = false;
      live.current = undefined;
      // Le serveur ne le redit qu’à la liaison suivante, pas après un changement de nom.
      sendsSize.current = false;
      cursorPace.cancel();
      viewPace.cancel();
      cursorLayer.clear();
      settle(null);
      setRoom(alone);
    };
  }, [channel, cursorLayer, cursorPace, motions, observe, settle, typing, viewPace]);

  followed.current = room.followerCount > 0;
  const stamp = useCallback((at = performance.now()) => timed.current ? { at: Math.round(at) } : {}, []);
  const shareView = useCallback((next: BoardView, immediate = false) => {
    view.current = next;
    const { width, height, ...place } = next;
    if (live.current && !silentLink.current && !quiet.current.view) {
      viewPace.send(live.current, { type: 'visitor-view', ...place, ...(sendsSize.current && width && height && { width, height }), ...stamp() }, immediate, viewInterval(followed.current));
    }
  }, [stamp, viewPace]);
  useEffect(() => { resend.current = () => { if (view.current) shareView(view.current, true); }; }, [shareView]);
  const sharePointer = useCallback((point: Point | null) => {
    if (!live.current || silentLink.current || point && quiet.current.cursor) return;
    cursorPace.send(live.current, point ? { type: 'visitor-cursor', x: point.x, y: point.y, ...stamp() } : { type: 'visitor-cursor' }, !point);
  }, [cursorPace, stamp]);

  // Se présenter vient avant tout autre message, et se refait à chaque liaison et à chaque changement de nom.
  useEffect(() => {
    if (!channel) return;
    silentLink.current = mute;
    live.current = channel;
    if (mute) return;
    channel.send({ type: 'visitor-identity', name: identity.name, animal: identity.animal });
    if (view.current) shareView(view.current, true);
  }, [channel, identity, mute, shareView]);
  // Une seule fois par liaison : changer de nom ne redemande rien.
  useEffect(() => { if (mute) channel?.send({ type: 'visitor-animators-watch' }); }, [channel, mute]);

  // Une vue qui attend son tour ne doit pas partir pendant le vote.
  useLayoutEffect(() => {
    quiet.current.cursor = silent || cursorHidden;
    if (silent) viewPace.cancel();
    if (quiet.current.cursor) sharePointer(null);
    typing.refresh();
    if (!silent && view.current) shareView(view.current);
  }, [silent, cursorHidden, sharePointer, shareView, typing, viewPace]);

  /** Un geste de navigation rend sa vue à la personne, sauf si quelqu’un guide le groupe. */
  const navigate = useCallback(() => {
    if (heldRef.current) return;
    navigatedAt.current = performance.now();
    follow(null);
  }, [follow]);

  const askedToLeave = useRef(-Infinity);
  /** Quitte une vue retenue à la seconde demande rapprochée ; rend faux à la première, qui prévient. */
  const leaveHeld = useCallback(() => {
    const now = performance.now();
    if (now - askedToLeave.current > heldLeaveDelay) { askedToLeave.current = now; return false; }
    askedToLeave.current = -Infinity;
    navigatedAt.current = now;
    follow(null);
    return true;
  }, [follow]);

  /** La liste dit le nom, la couleur et l’animal du moment. */
  const present = (person: Followed | null): VisitorPerson | undefined => room.people.find(({ id }) => id === person?.id);
  return { available, watching: mute && room.people.length > 0, connected: Boolean(channel), ...room, overlay: cursorLayer.overlay, followedOverlay: followedOverlay.current, typing: typing.control, motions: motions.control, following: following && { ...following, ...present(following), held },
    offer: present(offer), dismissOffer: () => setOffer(null), follow, navigate, leaveHeld, shareView, sharePointer,
    release: () => live.current?.send({ type: 'visitor-release' }), cursorHidden, toggleCursor: () => setCursorHidden(hidden => !hidden) };
}
export type VisitorPresence = ReturnType<typeof useVisitorPresence>;
