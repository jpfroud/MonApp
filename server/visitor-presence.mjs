import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { startsCycle } from './follow-control.mjs';
import { liveReactionInput, liveReactionLimits, paceReaction } from './live-reactions.mjs';
import { followedView, viewTimes } from './followed-view.mjs';
import { createSenderClock } from './cursor-paths.mjs';
import { paceVisitorTyping, typingInput } from './typing-previews.mjs';
import { coordinate, invalid } from './validation.mjs';
import { cleanVisitorName, visitorAnimals, visitorName, withoutAddress } from './visitor-identity.mjs';

const flushInterval = 100;
/** Un nouveau nom part à tout le tableau : au plus un toutes les deux secondes, le dernier choisi l’emporte. */
const renameInterval = 2_000;
const cursorSilence = 30_000;
const guestPrefix = 'visiteur-';
/** Les membres voient les 120 visiteurs qu’admet un lien. La liste d’un visiteur tient dans la mémoire d’envoi de sa liaison. */
export const visitorPresenceLimits = { guests: 120, cursors: 60, followers: 20, reactions: 60, rosterBytes: 12 * 1024 };
const messageTypes = new Set(['visitor-identity', 'visitor-cursor', 'visitor-view', 'visitor-follow', 'visitor-release', 'visitor-reaction', 'visitor-typing-watch', 'visitor-typing', 'visitor-motion-watch', 'visitor-motion', 'visitor-paths-watch']);
/** Un aperçu de frappe tient dans la mémoire d’envoi d’un visiteur ; au-delà, il attend le texte enregistré. */
const typingBytes = 12 * 1024;
const motionBytes = 12 * 1024;

export const isVisitorPresence = message => messageTypes.has(message?.type);

const rounded = value => Math.round(value * 10) / 10;
/** Ce que la salle des membres dit d’elle et ce dont elle est prévenue ; sans elle, les visiteurs sont seuls. */
const none = { view: () => undefined, following: () => [], followersOf: () => [], holding: () => undefined, cursorsHidden: () => false, reactionsMuted: () => false,
  presentation: () => undefined, refresh() {}, changed() {}, pointed() {}, moved() {}, followed() {}, left() {}, reacted() {}, moving() {}, stilled() {}, typing() {}, typed() {} };

/**
 * Présence des visiteurs : la seule passerelle entre leur salle et celle des membres.
 *
 * Elle ne laisse passer qu’un nom affiché, un dessin ou une couleur, une place et une vue, puis ce que la séance montre à tous :
 * minuteur, pointeur laser, réactions en direct et étape présentée. Les identifiants qu’elle donne ne valent que pour ce tableau
 * et ce démarrage du serveur : ni compte, ni session, ni adresse ne s’en déduisent.
 * Rien n’est enregistré. `suspended` : une manche privée cache les curseurs ; `paused` : elle ou un vote arrête le suivi.
 */
export function createVisitorPresence({ colorOf, timer: timerOf = () => null, theme: themeOf = () => undefined, revision: revisionOf = () => undefined, report = () => {}, now = Date.now, ...reads }) {
  // Une lecture de la base qui échoue cache les curseurs et arrête le suivi : la minuterie, elle, continue.
  // Dix passages par seconde : une panne ne s’écrit qu’une fois dans les journaux.
  const watched = (read, otherwise) => {
    let failing = false;
    return (...input) => {
      try {
        const value = read(...input);
        failing = false;
        return value;
      } catch (error) {
        if (!failing) report(error);
        failing = true;
        return otherwise;
      }
    };
  };
  const closed = read => watched(read, true);
  const readTheme = watched(themeOf);
  const readRevision = watched(revisionOf);
  /** Un aperçu s’efface une fois peint l’état qui le remplace : le visiteur le relit par un autre chemin, parfois plus lent. */
  const paintedFirst = boardId => { const revision = readRevision(boardId); return revision === undefined ? {} : { revision }; };
  const [suspended, paused] = [closed(reads.suspended), closed(reads.paused)];
  const key = randomBytes(32);
  const boards = new Map();
  let members = none;
  let timer;

  const digest = (kind, boardId, id) => createHmac('sha256', key).update(JSON.stringify([kind, boardId, id])).digest('hex').slice(0, 24);
  const memberId = (boardId, userId) => `membre-${digest('membre', boardId, userId)}`;
  const cursorsHidden = boardId => suspended(boardId) || members.cursorsHidden(boardId);
  const visible = ({ cursor }) => cursor.active && now() - cursor.changedAt < cursorSilence;

  function boardOf(boardId) {
    let board = boards.get(boardId);
    if (!board) {
      board = { guests: new Map(), clients: new Set(), people: new Map(), byUser: new Map(), followers: new Map(), views: new Set(), reactions: new Map(), roster: true, cursors: true, places: true, listed: new Set(), hidden: cursorsHidden(boardId), look: { theme: readTheme(boardId) } };
      boards.set(boardId, board);
      timer ??= setInterval(flush, flushInterval).unref();
      members.refresh(boardId);
    }
    return board;
  }

  /** Prévenir une personne peut couper sa liaison, et de proche en proche celle d’une autre : chacune se revérifie à son tour. */
  function endFollow(board, { presence }, id, reason) {
    if (presence?.following !== id) return;
    unfollow(board, { presence });
    presence.tell({ type: 'visitor-follow-ended', id, reason });
  }

  function unfollow(board, { presence }) {
    const { boardId, following: id } = presence;
    const followers = board.followers.get(id);
    followers?.delete(presence);
    if (!followers?.size) board.followers.delete(id);
    presence.following = null;
    followed(boardId, board, id);
  }

  /** La personne suivie voit la liste de celles qui la suivent. */
  function followed(boardId, board, id) {
    const person = board.people.get(id);
    if (person) members.followed(boardId, person.userId);
    for (const { presence } of board.guests.get(id)?.clients ?? []) presence.late.followers = true;
  }

  /** Personnes qui suivent celle-ci, membres et visiteurs, une fois chacune. */
  function followersOf(boardId, board, id) {
    const guests = new Set([...board.followers.get(id) ?? []].map(({ guest }) => guest));
    const users = board.guests.has(id) ? members.followersOf(boardId, id).flatMap(userId => board.people.get(board.byUser.get(userId)) ?? []) : [];
    return [...users.map(person), ...[...guests].map(stranger)];
  }

  function endFollowers(board, id, reason) {
    for (const { client } of [...board.followers.get(id) ?? []]) endFollow(board, client, id, reason);
  }

  /** Chacun retrouve sa vue : un visiteur libère les personnes qui le suivent, ou s’en va. */
  function release(boardId, id, reason) {
    endFollowers(boards.get(boardId), id, reason);
    members.left(boardId, id, reason);
  }

  function viewOf(boardId, board, id) {
    const guest = board.guests.get(id);
    return guest ? guest.view : members.view(boardId, board.people.get(id)?.userId);
  }

  /** Qui cette personne suit-elle ? Les membres et les visiteurs se suivent entre eux, sans jamais tourner en rond. */
  function followedBy(boardId, board, id) {
    const guest = board.guests.get(id);
    if (guest) return [...guest.clients].flatMap(({ presence }) => presence.following ?? []);
    const { userId } = board.people.get(id) ?? {};
    return userId === undefined ? [] : members.following(boardId, userId).map(followed => board.byUser.get(followed) ?? followed);
  }

  function identify(client, { name, animal }) {
    if (typeof name !== 'string' || typeof animal !== 'string' || !Object.hasOwn(visitorAnimals, animal)) throw invalid('Identité de visiteur invalide.');
    const { presence, presence: { boardId } } = client;
    const identity = { name: withoutAddress(cleanVisitorName(name)), animal };
    const board = boardOf(boardId);
    const id = guestPrefix + digest('visiteur', boardId, presence.sessionHash);
    let guest = board.guests.get(id);
    if (guest) {
      // Le nom se garde par onglet : en ouvrir un second, encore sans nom, ne rebaptise pas la personne.
      if (presence.guest || identity.name || !guest.identity.name) guest.next = identity;
    } else {
      guest = { id, identity, look: board.look, color: colorOf(id.slice(guestPrefix.length), new Set([...board.people.values(), ...board.guests.values()].map(({ color }) => color))), clients: new Set(), renamedAt: now(), cursor: { x: 0, y: 0, active: false, changedAt: 0 } };
      board.guests.set(id, guest);
      board.roster = true;
      members.changed(boardId);
    }
    if (presence.guest) return;
    presence.guest = guest;
    guest.clients.add(client);
    board.clients.add(client);
    // Un second onglet, ou une liaison revenue avant que l’ancienne soit oubliée, apprend aussi qui le suit déjà.
    presence.late = { roster: true, cursors: true, followers: true, timer: true, presentation: true, voting: true };
    presence.tell({ type: 'visitor-self', id, color: guest.color, reactionBursts: true, viewSize: true, typing: 1, typingWrites: 1, motions: 2, paths: 1 });
    if (members.reactionsMuted(boardId)) presence.tell({ type: 'visitor-reaction-policy', muted: true });
    // Une personne qui guide le groupe accueille aussi qui arrive.
    const guide = board.people.get(board.byUser.get(members.holding(boardId)));
    if (guide) invitation(presence, guide, 'gather');
  }

  const invitation = ({ tell }, { id, name }, mode) => tell({ type: 'visitor-focus-request', id, name: withoutAddress(name), mode });

  function move({ presence: { guest, boardId } }, input, active, at) {
    const board = boards.get(boardId);
    const place = active && { x: coordinate(input.x), y: coordinate(input.y) };
    const before = guest.cursor.active;
    // La place d’un curseur caché n’est pas gardée : elle ne reparaît pas quand les curseurs reviennent.
    // Une manche commencée depuis le dernier envoi groupé l’efface à l’envoi suivant, avant que quiconque la lise.
    guest.cursor = place && !(board.hidden && cursorsHidden(boardId)) ? { ...place, active, changedAt: now() } : { x: 0, y: 0, active: false, changedAt: now() };
    board.places = true;
    members.pointed(boardId, guest.id, guest.cursor, before, at);
  }

  function look({ presence: { guest, boardId } }, message, at) {
    const view = followedView(message);
    if (suspended(boardId)) return;
    guest.view = view;
    if (at !== undefined) viewTimes.set(view, at);
    const board = boards.get(boardId);
    board.views.add(guest.id);
    members.moved(boardId, guest.id, board.followers.has(guest.id));
  }

  function follow(client, id) {
    const { presence, presence: { boardId, guest } } = client;
    const board = boards.get(boardId);
    if (id !== null && typeof id !== 'string') throw invalid('Demande de suivi invalide.');
    if (presence.following === id) return;
    if (presence.following) unfollow(board, client);
    if (id === null) return;
    const refuse = reason => { presence.tell({ type: 'visitor-follow-ended', id, reason }); };
    if (paused(boardId)) return refuse('paused');
    if (id === guest.id || !board.guests.has(id) && !board.people.has(id)) return refuse('left');
    if (startsCycle(guest.id, id, person => followedBy(boardId, board, person))) return refuse('cycle');
    presence.following = id;
    if (!board.followers.has(id)) board.followers.set(id, new Set());
    board.followers.get(id).add(presence);
    presence.late.view = true;
    followed(boardId, board, id);
    if (id === board.byUser.get(members.holding(boardId))) presence.tell({ type: 'visitor-follow-hold', id, active: true });
  }

  /** Comme chez les membres, un lien en lecture voit les réactions sans en envoyer. Une réaction trop rapprochée se perd. */
  function react({ presence: { guest, boardId, writes } }, input) {
    const received = liveReactionInput(input);
    if (!writes()) return;
    const board = boards.get(boardId);
    const time = now();
    const pace = paceReaction(guest.reacted, received.kind, time);
    if (!pace || board.reactions.size >= liveReactionLimits.waiting) return;
    // La liaison n’apprend l’ouverture d’une manche privée qu’à son passage suivant.
    if (suspended(boardId) || members.reactionsMuted(boardId)) return;
    guest.reacted = pace;
    const reaction = { id: randomUUID(), name: visitorName(guest.identity, guest.look.theme), ...received };
    board.reactions.set(guest.id, { ...reaction, person: guest.id });
    members.reacted(boardId, { ...reaction, userId: guest.id });
  }

  /**
   * Un visiteur écrit : les membres et les autres visiteurs voient son texte, sous la règle du moment (`epoch`). Un aperçu refusé
   * s’ignore sans réponse, comme celui d’un membre. Fermer son champ passe toujours, quel que soit le débit.
   */
  function showTyping(client, { type: _, epoch, ...input }, byteLength) {
    const { presence, presence: { boardId, guest, typingRule, writer } } = client;
    if (!typingRule?.epoch || epoch !== typingRule.epoch || !presence.writes()) return;
    const update = typingInput(input, byteLength);
    if (!update) return;
    if (update.objectId === undefined) return members.typed(boardId, writer);
    // Le débit passe avant toute lecture de la base.
    const pace = paceVisitorTyping(guest.typed, performance.now());
    if (!pace) return;
    guest.typed = pace;
    if (cursorsHidden(boardId)) return;
    members.typing(boardId, writer, update);
  }

  /** Dit à chaque page qui écrit si sa frappe peut se montrer. Une règle retirée ne resservira pas, même reçue en retard. */
  function publishTypingRules(boardId, board) {
    const isPrivate = board.hidden && suspended(boardId);
    for (const { presence } of board.clients) {
      if (!presence.writer) continue;
      const allowed = !board.hidden && presence.writes();
      if (!presence.typingRule || Boolean(presence.typingRule.epoch) !== allowed || presence.typingRule.private !== isPrivate) {
        if (!allowed) members.typed(boardId, presence.writer);
        presence.typingRule = { epoch: allowed ? randomUUID() : null, private: isPrivate };
        presence.late.typing = true;
      }
      if (presence.late.typing) presence.late.typing = !presence.offer(JSON.stringify({ type: 'visitor-typing-rule', ...presence.typingRule }));
    }
  }

  /** Un visiteur, sous la forme d’une personne qui écrit : son nom du moment, sans rien de sa session. */
  const writerOf = (client, { guest, writes }) => ({ visitor: true, writes: () => Boolean(client.presence) && writes(), presence: { color: guest.color },
    session: { user: { id: guest.id, get name() { return visitorName(guest.identity, guest.look.theme); }, animal: guest.identity.animal } } });

  const person = ({ id, name, color }) => ({ id, name: withoutAddress(name), color });
  const stranger = ({ id, identity, look, color }) => ({ id, name: visitorName(identity, look.theme), color, animal: identity.animal });

  /** Les membres d’abord, puis les visiteurs dans l’ordre d’arrivée ; au-delà de la place prévue, seul leur nombre suit. */
  function rosterMessage(board) {
    const people = [];
    let bytes = 0;
    const everyone = [...[...board.people.values()].map(person), ...[...board.guests.values()].map(stranger)];
    for (const entry of everyone) {
      bytes += Buffer.byteLength(JSON.stringify(entry)) + 1;
      if (bytes > visitorPresenceLimits.rosterBytes) break;
      people.push(entry);
    }
    return { type: 'visitor-people', total: everyone.length, people };
  }

  function cursorsMessage(board) {
    const cursors = board.hidden ? [...board.people.values()].filter(({ active }) => active)
      : [...[...board.people.values()].filter(({ active }) => active), ...[...board.guests.values()].filter(visible).map(({ id, cursor }) => ({ id, ...cursor }))];
    return { type: 'visitor-cursors', at: Math.round(performance.now()), cursors: cursors.slice(0, visitorPresenceLimits.cursors).map(({ id, x, y }) => [id, rounded(x), rounded(y)]) };
  }

  /** La liste entière à qui l’attend. Une page qui suit les chemins n’en a besoin que si quelqu’un paraît, part ou se cache. */
  function publishCursors(board) {
    const { cursors: changed, places } = board;
    board.cursors = board.places = false;
    let message;
    let payload;
    for (const { presence } of board.clients) {
      if (!changed && !presence.late.cursors && (presence.paths || !places)) continue;
      message ??= cursorsMessage(board);
      if (presence.paths) board.listed = new Set(message.cursors.map(([id]) => id));
      presence.late.cursors = !presence.offer(payload ??= JSON.stringify(message));
    }
  }

  /** L’étape que suit un public : sa zone ou son objet, son rang, et le nom de qui présente. */
  function presentationMessage(boardId, board) {
    const shown = members.presentation(boardId);
    if (!shown?.id) return { type: 'visitor-presentation', presentation: null, ...shown };
    const { id, step, index, count, frameId, canvas, veiled, lifts, outlineTarget, host, plan } = shown;
    return { type: 'visitor-presentation', presentation: { id, step, index, count, frameId, lifts, ...(plan && { plan }), ...(canvas && { canvas }), ...(veiled && { veiled }),
      ...(outlineTarget && { target: outlineTarget.id }), host: { id: board.byUser.get(host.id) ?? null, name: withoutAddress(host.name) } } };
  }

  /** Un tracé ou une réaction ne dure qu’un instant : une liaison encombrée le manque, sans le recevoir plus tard. */
  function stream(board, message) {
    const payload = JSON.stringify(message);
    for (const { presence } of board.clients) presence.offer(payload);
  }

  function publishReactions(board) {
    if (!board.reactions.size) return;
    const reactions = [...board.reactions.values()].slice(-visitorPresenceLimits.reactions);
    board.reactions.clear();
    stream(board, { type: 'visitor-reactions', reactions });
  }

  /** `offer` rend faux tant que la liaison n’a pas tout envoyé : l’état le plus récent repart alors au passage suivant. */
  function publish(board, kind, message) {
    const changed = board[kind];
    board[kind] = false;
    let current;
    for (const { presence } of board.clients) {
      if (!changed && !presence.late[kind]) continue;
      current ??= message();
      // Le minuteur se lit dans la base : une lecture qui échoue se refait au passage suivant.
      presence.late[kind] = !current || !presence.offer(current);
    }
  }

  function publishFollowers(boardId, board) {
    for (const { presence: { guest, late, offer } } of board.clients) {
      if (!late.followers) continue;
      const people = followersOf(boardId, board, guest.id);
      late.followers = !offer(JSON.stringify({ type: 'visitor-followers', count: people.length, people: people.slice(0, visitorPresenceLimits.followers) }));
    }
  }

  function publishViews(boardId, board) {
    const moved = board.views;
    board.views = new Set();
    for (const [id, followers] of board.followers) {
      const view = moved.has(id) || [...followers].some(({ late }) => late.view) ? viewOf(boardId, board, id) : undefined;
      if (!view) continue;
      for (const { late, offer } of followers) if (moved.has(id) || late.view) late.view = !offer(JSON.stringify({ type: 'visitor-follow-view', id, view, ...(moved.has(id) && viewTimes.has(view) && { at: viewTimes.get(view) }) }));
    }
  }

  const timerMessage = watched(boardId => JSON.stringify({ type: 'visitor-timer', timer: timerOf(boardId) ?? null }));

  function flush() {
    const time = now();
    for (const [boardId, board] of boards) {
      for (const guest of board.guests.values()) {
        if (guest.next && time - guest.renamedAt >= renameInterval) {
          board.roster ||= visitorName(guest.identity) !== visitorName(guest.next) || guest.identity.animal !== guest.next.animal;
          Object.assign(guest, { identity: guest.next, next: undefined, renamedAt: time });
          members.changed(boardId);
          for (const { presence } of guest.clients) if (presence.following) followed(boardId, board, presence.following);
        }
        if (guest.cursor.active && time - guest.cursor.changedAt >= cursorSilence) {
          guest.cursor.active = false;
          board.cursors = true;
          members.changed(boardId);
        }
      }
      const hidden = cursorsHidden(boardId);
      if (hidden !== board.hidden) {
        board.hidden = hidden;
        board.cursors = true;
        if (hidden) for (const guest of board.guests.values()) guest.cursor = { x: 0, y: 0, active: false, changedAt: time };
        members.changed(boardId);
      }
      publishTypingRules(boardId, board);
      if (board.followers.size && paused(boardId)) for (const id of [...board.followers.keys()]) endFollowers(board, id, 'paused');
      publishViews(boardId, board);
      publishFollowers(boardId, board);
      publish(board, 'roster', () => JSON.stringify(rosterMessage(board)));
      publishCursors(board);
      publish(board, 'timer', () => timerMessage(boardId));
      publish(board, 'presentation', () => JSON.stringify(presentationMessage(boardId, board)));
      publish(board, 'voting', () => JSON.stringify({ type: 'visitor-voting', startedBy: board.byUser.get(board.votingBy) }));
      publishReactions(board);
    }
  }

  function forgetBoard(boardId) {
    boards.delete(boardId);
    if (boards.size) return;
    clearInterval(timer);
    timer = undefined;
  }

  return {
    /** Branche la salle des membres : ce qu’elle montre aux visiteurs, et ce qui la prévient d’un changement. */
    connect(room) { members = { ...none, ...room }; },

    // Côté visiteurs : une liaison admise peut se présenter ; avant cela, elle ne reçoit rien et personne ne la voit.
    attach(client, { boardId, sessionHash, writes, offer, tell }) {
      client.presence = { client, boardId, sessionHash, writes, offer, tell, following: null, late: {} };
    },
    receive(client, message, byteLength) {
      const { presence } = client;
      const { type } = message;
      const fields = Object.keys(message).length;
      if (!presence) throw invalid('Présence indisponible.');
      if (type === 'visitor-identity' && fields === 3) return identify(client, message);
      if (!presence.guest) throw invalid('Le visiteur ne s’est pas présenté.');
      const at = message.at === undefined ? undefined : (presence.stamp ??= createSenderClock())(message.at);
      /** Nombre de champs sans l’heure du geste, que seule une page récente donne. */
      const place = Object.hasOwn(message, 'at') ? fields - 1 : fields;
      if (type === 'visitor-typing-watch' && (fields === 1 || fields === 2 && message.writes === true)) {
        // Une page restée sur la version précédente ne connaît pas ces messages : elle ne les demande pas.
        presence.typing ??= new Map();
        if (message.writes) presence.writer ??= writerOf(client, presence);
        return;
      }
      if (type === 'visitor-typing' && fields <= 5) return showTyping(client, message, byteLength);
      if (type === 'visitor-motion-watch' && fields === 1) {
        presence.motions ??= new Map();
        presence.moves = () => Boolean(client.presence?.writes());
        return;
      }
      if (type === 'visitor-motion' && fields <= (at === undefined ? 6 : 7) + (message.kept === true ? 1 : 0)) {
        // Une lecture seule n’annonce rien. Une demande mal formée s’ignore, comme celle d’un membre.
        if (presence.moves?.()) members.moving(presence.boardId, presence.guest.id, presence, message, at);
        return;
      }
      if (type === 'visitor-paths-watch' && fields === 1) {
        presence.paths = true;
        presence.late.cursors = true;
        return;
      }
      if (type === 'visitor-cursor' && (place === 1 || place === 3)) return move(client, message, place === 3, at);
      if (type === 'visitor-view' && (place === 4 || place === 6 && message.width !== undefined && message.height !== undefined)) return look(client, message, at);
      if (type === 'visitor-follow' && fields === 2) return follow(client, message.id);
      if (type === 'visitor-release' && fields === 1) return release(presence.boardId, presence.guest.id, 'released');
      if (type === 'visitor-reaction' && (fields === 2 || fields === 3 && Object.hasOwn(message, 'count'))) return react(client, message);
      throw invalid('Message de présence invalide.');
    },
    detach(client) {
      const { presence } = client;
      client.presence = undefined;
      if (!presence?.guest) return;
      const { boardId, guest } = presence;
      const board = boards.get(boardId);
      members.stilled(boardId, guest.id, presence);
      if (presence.writer) members.typed(boardId, presence.writer);
      if (presence.following) unfollow(board, { presence });
      board.clients.delete(client);
      guest.clients.delete(client);
      // Son curseur venait peut-être de cet onglet : celui qui reste le montrera au prochain mouvement.
      guest.cursor = { x: 0, y: 0, active: false, changedAt: now() };
      board.cursors = true;
      if (guest.clients.size) return members.changed(boardId);
      board.guests.delete(guest.id);
      board.views.delete(guest.id);
      board.roster = true;
      release(boardId, guest.id, 'left');
      members.changed(boardId);
      if (!board.clients.size) forgetBoard(boardId);
    },

    /** Le thème des avatars vient de changer : les visiteurs sans nom en changent aussi. */
    themeChanged(boardId) {
      const board = boards.get(boardId);
      if (!board) return;
      board.look.theme = readTheme(boardId);
      board.roster = true;
      members.changed(boardId);
    },

    // Côté membres.
    /** Visiteurs présents, au format des participants d’un tableau. */
    guests(boardId) {
      const present = [...boards.get(boardId)?.guests.values() ?? []].slice(0, visitorPresenceLimits.guests);
      const hidden = present.length > 0 && cursorsHidden(boardId);
      return present.map(guest => {
        const { id, name, color, animal } = stranger(guest);
        const active = !hidden && visible(guest);
        return { userId: id, name, color, x: active ? guest.cursor.x : 0, y: active ? guest.cursor.y : 0, active, animal };
      });
    },
    /** Couleurs des visiteurs présents : un membre qui arrive en prend une autre. */
    colors: boardId => [...boards.get(boardId)?.guests.values() ?? []].map(({ color }) => color),
    /** Membres présents, curseurs déjà cachés quand la salle les cache. */
    members(boardId, present) {
      const board = boards.get(boardId);
      if (!board) return;
      const before = board.people;
      const people = new Map(present.map(({ userId, name, color, x, y, active }) => {
        const id = board.byUser.get(userId) ?? memberId(boardId, userId);
        return [id, { id, userId, name, color, x, y, active }];
      }));
      board.people = people;
      board.byUser = new Map([...people.values()].map(({ id, userId }) => [userId, id]));
      board.places = true;
      board.cursors ||= before.size !== people.size || [...people.values()].some(({ id, active }) => before.get(id)?.active !== active);
      board.roster ||= before.size !== people.size || [...people.values()].some(({ id, name, color }) => before.get(id)?.name !== name || before.get(id).color !== color);
      for (const id of before.keys()) if (!people.has(id)) endFollowers(board, id, 'left');
    },
    size: boardId => boards.get(boardId)?.clients.size ?? 0,
    /** Visiteurs dont le curseur se montre en ce moment. */
    pointing(boardId) {
      const board = boards.get(boardId);
      return new Set(board && !cursorsHidden(boardId) ? [...board.guests.values()].filter(visible).map(({ id }) => id) : []);
    },
    /** Chemins des curseurs depuis le dernier envoi, membres et visiteurs. */
    pointed(boardId, { at, moves }) {
      const board = boards.get(boardId);
      if (!board) return;
      const told = [];
      for (const [userId, ...path] of moves) {
        const id = board.guests.has(userId) ? userId : board.byUser.get(userId);
        if (!id) continue;
        const active = path.length > 0;
        const person = board.people.get(id);
        if (person) Object.assign(person, active ? { x: path.at(-3), y: path.at(-2), active } : { x: 0, y: 0, active });
        if (active ? board.listed.size >= visitorPresenceLimits.cursors && !board.listed.has(id) : !board.listed.has(id)) continue;
        board.listed[active ? 'add' : 'delete'](id);
        told.push([id, ...path]);
      }
      board.places = true;
      if (!told.length) return;
      const payload = JSON.stringify({ type: 'visitor-cursor-paths', at, moves: told });
      for (const { presence } of board.clients) if (presence.paths && !presence.late.cursors && !presence.offer(payload)) presence.late.cursors = true;
    },
    /** Rend vrai si un visiteur suit cette personne. */
    viewChanged(boardId, userId) {
      const board = boards.get(boardId);
      const id = board?.byUser.get(userId);
      if (!id || !board.followers.has(id)) return false;
      board.views.add(id);
      return true;
    },
    showViews(boardId) {
      const board = boards.get(boardId);
      if (board && !paused(boardId)) publishViews(boardId, board);
    },
    /** Visiteurs qui suivent cette personne. */
    followersOf(boardId, userId) {
      const board = boards.get(boardId);
      const id = board?.byUser.get(userId);
      return id ? followersOf(boardId, board, id) : [];
    },
    /** Sessions des visiteurs présents dont le lien permet de contribuer. */
    contributors: boardId => [...new Set([...boards.get(boardId)?.clients ?? []].filter(({ presence }) => presence.writes()).map(({ presence }) => presence.sessionHash))],
    /** Un membre suit ce visiteur, ou cesse de le suivre. */
    followedByMember(boardId, id) {
      const board = boards.get(boardId);
      if (board?.guests.has(id)) followed(boardId, board, id);
    },
    /** Cette personne libère sa vue, s’en va, ou une autre activité commence. */
    release(boardId, userId, reason) {
      const board = boards.get(boardId);
      const id = board?.byUser.get(userId);
      if (id) endFollowers(board, id, reason);
    },
    /** Tant que cette personne guide le groupe, qui la suit garde sa vue. */
    hold(boardId, userId, active) {
      const board = boards.get(boardId);
      const id = board?.byUser.get(userId);
      for (const { tell } of board?.followers.get(id) ?? []) tell({ type: 'visitor-follow-hold', id, active });
    },
    /** L’animation coupe ou rend les réactions des visiteurs comme celles des membres. */
    muteReactions(boardId, muted) { for (const { presence } of boards.get(boardId)?.clients ?? []) presence?.tell({ type: 'visitor-reaction-policy', muted }); },
    /** Invitation à suivre une personne membre, à tous les visiteurs ou à un seul. */
    invite(boardId, userId, mode, target) {
      const board = boards.get(boardId);
      const guide = board?.people.get(board.byUser.get(userId));
      if (!guide) return;
      for (const { presence } of target === undefined ? board.clients : board.guests.get(target)?.clients ?? []) invitation(presence, guide, mode);
    },
    /** Le minuteur change, ou l’étape présentée : chaque visiteur reçoit l’état du moment au passage suivant. */
    timerChanged(boardId) {
      const board = boards.get(boardId);
      if (board) board.timer = true;
    },
    /** Un vote commence, finit ou s’efface : chaque visiteur relit ce que son lien lui montre. La personne qui le lance est désignée comme dans sa liste. */
    votingChanged(boardId, startedBy) {
      const board = boards.get(boardId);
      if (board) Object.assign(board, { voting: true, votingBy: startedBy });
    },
    presentationChanged(boardId) {
      const board = boards.get(boardId);
      if (board) board.presentation = true;
    },
    /**
     * Gestes que la salle des membres vient d’autoriser. Chacun reçoit ce qui lui manque ; faux si l’un d’eux attend encore la suite.
     */
    motions(boardId, shown, kept = []) {
      const board = boards.get(boardId);
      let settled = true;
      if (!board) return settled;
      // Un visiteur au réseau lent apprend plus tard que l’objet lâché garde sa place.
      board.keptMotions ??= new Set();
      for (const id of kept) board.keptMotions.add(id);
      const streams = new Map((suspended(boardId) ? [] : shown).map(stream => [stream.id, stream]));
      for (const { presence: { motions, offer } } of board.clients) {
        if (!motions) continue;
        const ended = [...motions.keys()].filter(id => !streams.has(id));
        const started = [];
        const moved = [];
        const dropped = [];
        let bytes = 0;
        for (const [id, { key, ids, from, kind, values, at, dropped: released }] of streams) {
          if (motions.get(id) === values) continue;
          const timed = at !== undefined;
          const entry = motions.has(id) ? timed ? [id, values, at] : [id, values] : { id, key, ids, from, kind, values, ...(timed && { at }) };
          const weight = Buffer.byteLength(JSON.stringify(entry));
          // Un trop grand choix ne tiendrait dans aucun envoi : ce visiteur le voit bouger à l’enregistrement.
          if (weight > motionBytes) continue;
          if (bytes + weight > motionBytes) { settled = false; break; }
          bytes += weight;
          (motions.has(id) ? moved : started).push(entry);
          if (released) dropped.push(id);
        }
        if (!ended.length && !started.length && !moved.length) continue;
        const stays = ended.filter(id => board.keptMotions.has(id));
        if (!offer(JSON.stringify({ type: 'visitor-motions', started, moved, ended, ...(stays.length && { kept: stays }), ...(dropped.length && { dropped }), ...(ended.length && paintedFirst(boardId)) }))) { settled = false; continue; }
        for (const id of ended) motions.delete(id);
        for (const { id, values } of started) motions.set(id, values);
        for (const [id, values] of moved) motions.set(id, values);
      }
      for (const id of board.keptMotions) if (![...board.clients].some(({ presence }) => presence.motions?.has(id))) board.keptMotions.delete(id);
      return settled;
    },
    /**
     * Textes en cours de frappe que la salle des membres vient d’autoriser. Un visiteur qui contribue voit le même tableau qu’un membre.
     * Chacun reçoit ce qui lui manque, un aperçu par message ; faux si l’un d’eux attend encore la suite.
     */
    typed(boardId, shown) {
      const board = boards.get(boardId);
      let settled = true;
      if (!board) return settled;
      const streams = new Map();
      for (const stream of suspended(boardId) ? [] : shown) {
        const { id, userId, name, animal, color, objectId, cell, text, format } = stream;
        const plain = { type: 'visitor-typing', id, person: animal ? userId : board.byUser.get(userId) ?? null, name: withoutAddress(name), ...(animal && { animal }), color, objectId, ...(cell && { cell }), text };
        // Trop long avec sa mise en forme, un texte se montre sans elle.
        for (const typed of format === undefined ? [plain] : [{ ...plain, format }, plain]) {
          const message = JSON.stringify(typed), bytes = Buffer.byteLength(message) + 1;
          if (bytes > typingBytes) continue;
          streams.set(id, { stream, message, bytes });
          break;
        }
      }
      for (const { presence: { guest, typing, writer, offer } } of board.clients) {
        if (!typing) continue;
        const gone = [...typing.keys()].filter(id => !streams.has(id));
        if (gone.length) {
          if (!offer(JSON.stringify({ type: 'visitor-typing-end', ids: gone, ...paintedFirst(boardId) }))) { settled = false; continue; }
          for (const id of gone) typing.delete(id);
        }
        if (writer) {
          // Une page récente reçoit plusieurs aperçus par envoi : à soixante auteurs, un message chacun saturerait le service.
          const batch = [];
          let bytes = 0;
          for (const [id, entry] of streams) {
            if (typing.get(id) === entry.stream || entry.stream.userId === guest.id) continue;
            if (bytes + entry.bytes > typingBytes) { settled = false; break; }
            bytes += entry.bytes;
            batch.push([id, entry]);
          }
          if (!batch.length) continue;
          if (!offer(`{"type":"visitor-typing-batch","previews":[${batch.map(([, { message }]) => message).join()}]}`)) { settled = false; continue; }
          for (const [id, { stream }] of batch) typing.set(id, stream);
          continue;
        }
        for (const [id, { stream, message }] of streams) {
          // Personne ne reçoit sa propre frappe, pas même dans un autre onglet.
          if (typing.get(id) === stream || stream.userId === guest.id) continue;
          if (!offer(message)) { settled = false; break; }
          typing.set(id, stream);
        }
      }
      return settled;
    },
    /** Réactions des membres ; celles des visiteurs sont déjà dans leur propre envoi. */
    reacted(boardId, reactions) {
      const board = boards.get(boardId);
      for (const { id, userId, name, kind, count } of board ? reactions : []) {
        if (!userId.startsWith(guestPrefix)) board.reactions.set(userId, { id, person: board.byUser.get(userId) ?? null, name: withoutAddress(name), kind, ...(count && { count }) });
      }
    },
    laser(boardId, trails) {
      const board = boards.get(boardId);
      if (board) stream(board, { type: 'visitor-laser', trails: trails.map(({ id, userId, color, points, at }) => ({ id, person: board.byUser.get(userId) ?? null, color, points, ...(at !== undefined && { at }) })) });
    },
    laserCleared(boardId, ids) {
      const board = boards.get(boardId);
      if (board) stream(board, { type: 'visitor-laser-clear', ids });
    },
    has: (boardId, id) => Boolean(boards.get(boardId)?.guests.has(id)),
    view: (boardId, id) => boards.get(boardId)?.guests.get(id)?.view,
    /** Personnes que suit ce visiteur, avec l’identifiant qu’emploie la salle des membres. */
    following(boardId, id) {
      const board = boards.get(boardId);
      return board?.guests.has(id) ? followedBy(boardId, board, id).map(followed => board.people.get(followed)?.userId ?? followed) : [];
    },
    close() {
      clearInterval(timer);
      boards.clear();
    },
  };
}
