import { canEdit } from './store.mjs';
import { returnDelay } from './live-workshops.mjs';
import { identifier, invalid, RequestError } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const focusRequestInterval = 5_000;
const listedFollowers = 50;
const holdPingInterval = 5_000;
const holdSilence = 20_000;
const holdIdle = 10 * 60_000;
const cursorPolicyGrace = 30_000;
const byName = (first, second) => first.name.localeCompare(second.name, 'fr') || first.id.localeCompare(second.id);

/** Suivre `target` ferait-il tourner en rond ? `followedBy` rend les personnes que quelqu’un suit, membres ou visiteurs. */
export function startsCycle(source, target, followedBy) {
  const visited = new Set();
  const queue = [target];
  while (queue.length) {
    const id = queue.pop();
    if (id === source) return true;
    if (visited.has(id)) continue;
    visited.add(id);
    queue.push(...followedBy(id));
  }
  return false;
}

export const createFollowRoom = () => ({
  /** Onglet qui retient la vue du groupe : { client, pingedAt }. */
  hold: null, announcedHold: null,
  /** La même vue retenue, le temps que l’onglet qui la tenait revienne : { userId, tab, until }. Personne d’autre ne la prend. */
  returning: null,
  hideCursors: false, cursorsHidden: false, animatorSeenAt: 0,
  /** Réactions réservées aux personnes qui animent, et ce que les pages en savent. */
  muteReactions: false, reactionsMuted: false,
  /** Personnes dont la liste d’abonnés a changé depuis le dernier envoi. */
  changed: new Set(),
});

/**
 * Rassembler, retenir la vue du groupe et masquer les curseurs reviennent aux personnes qui animent.
 * `facilitates(client)` relit ce droit en base pour chaque commande. Entre deux commandes, `client.animator` en garde
 * la dernière réponse : l’envoi groupé la consulte plusieurs fois par seconde.
 */
export function createFollowControl({ send, unfollow, votingOpen, refreshCursorChat, facilitates, guests,
  keep = () => {}, isKept = () => true }, { graceMs = returnDelay } = {}) {
  const userOf = client => client.session.user;

  function requireAnimator(client) {
    if (!facilitates(client)) throw new RequestError(403, 'forbidden', 'Cette commande est réservée aux personnes qui animent le tableau.');
  }
  /** Qui retient la vue, si les curseurs sont masqués et si les réactions sont coupées. Rien de plus. */
  function save(room) {
    const { follow: { hold, returning, hideCursors, muteReactions } } = room;
    const held = hold ? { userId: userOf(hold.client).id, tab: hold.client.tab } : returning && { userId: returning.userId, tab: returning.tab };
    keep(room, held || hideCursors || muteReactions ? { hostId: held?.userId ?? null, ...(held && { tab: held.tab }), held: Boolean(held), hideCursors, ...(muteReactions && { muteReactions }) } : null);
  }
  const busy = room => Boolean(room.privateRoundActive || room.sharedPresentation || room.breakoutSession);
  const guestsFollowing = (room, userId) => guests?.followersOf(room.boardId, userId) ?? [];
  const isFollowed = (room, userId) => room.followers.get(userId)?.size > 0 || guestsFollowing(room, userId).length > 0;

  function announceHold(room, userId, active) {
    const message = JSON.stringify({ type: 'follow-hold', userId, active });
    for (const follower of room.followers.get(userId) ?? []) if (follower.followControls) send(follower, message);
    guests?.hold(room.boardId, userId, active);
  }

  function canHold(client) {
    return !client.closed && client.animator && !client.following && !busy(client.room)
      && isFollowed(client.room, userOf(client).id);
  }

  // Un départ ou une autre activité de groupe libère aussitôt, sans attendre le prochain envoi groupé.
  function activeHold({ follow: { hold } }) {
    return hold && canHold(hold.client) ? hold : null;
  }

  function requireFreeGroup(room, userId) {
    const holder = activeHold(room)?.client.session.user.id ?? room.follow.returning?.userId;
    if (holder !== undefined && holder !== userId) {
      throw new RequestError(409, 'follow_held', 'Une autre personne guide déjà la vue du groupe.');
    }
  }

  // Un mode privé ou un vote laisse à chacun sa navigation jusqu’à sa fin.
  const pausedBy = ({ room, boardId }) => room.privateRoundActive ? phrase('Le suivi de vue reprend à la fin du mode privé.')
    : votingOpen(boardId) ? phrase('Le suivi de vue reprend à la fin du vote.') : null;

  function requireSharedView(client) {
    const pause = pausedBy(client);
    if (pause) throw new RequestError(409, 'focus_paused', pause);
  }

  function release(room, userId) {
    const { follow } = room;
    follow.changed.add(userId);
    if (!(follow.hold && userOf(follow.hold.client).id === userId) && follow.returning?.userId !== userId) return;
    follow.hold = follow.returning = null;
    save(room);
  }
  /** L’onglet revenu reprend la vue dès que quelqu’un le suit de nouveau. */
  function takeBack(room, time) {
    const { follow, follow: { returning } } = room;
    for (const client of room.clientsByUser.get(returning.userId) ?? []) {
      if (client.tab !== returning.tab || !canHold(client)) continue;
      follow.hold = { client, pingedAt: time };
      follow.returning = null;
      follow.changed.add(returning.userId);
      return;
    }
    if (time > returning.until || busy(room)) release(room, returning.userId);
  }

  // Suivre et être suivi à la fois ferait tourner les vues en rond.
  function stopFollowing({ room, session: { user } }) {
    for (const tab of room.clientsByUser.get(user.id) ?? []) {
      const userId = tab.following;
      if (!userId) continue;
      unfollow(tab);
      send(tab, JSON.stringify({ type: 'follow-ended', userId, ...(tab.followControls && { reason: 'replaced' }) }));
    }
  }

  // La dernière place n’est pas gardée : elle ne reparaît pas quand les curseurs reviennent.
  const forgetPlace = client => { client.presence = { ...client.presence, x: 0, y: 0, active: false }; };

  // À l’arrivée, puis quand les droits du tableau changent. Une vue retenue par qui n’anime plus se libère au prochain envoi groupé.
  /** `known` : le rôle, quand l’arrivée vient de le lire. */
  function refreshAnimator(client, known) {
    client.animator = known ?? facilitates(client);
    if (!client.room.follow.cursorsHidden || client.animator) return;
    forgetPlace(client);
    client.room.presenceDirty = true;
  }

  function applyCursorPolicy(room) {
    const { follow } = room;
    follow.cursorsHidden = follow.hideCursors;
    room.presenceDirty = true;
    const message = JSON.stringify({ type: 'cursor-policy', animatorsOnly: follow.cursorsHidden });
    for (const client of room.clients) {
      if (client.followControls) send(client, message);
      if (client.animator) continue;
      if (follow.cursorsHidden) forgetPlace(client);
      if (canEdit(client.role)) refreshCursorChat(client);
    }
  }

  function applyReactionPolicy(room) {
    const { follow } = room;
    follow.reactionsMuted = follow.muteReactions;
    const message = JSON.stringify({ type: 'reaction-policy', animatorsOnly: follow.reactionsMuted });
    for (const client of room.clients) if (client.followControls) send(client, message);
    guests?.muteReactions(room.boardId, follow.reactionsMuted);
  }

  function sendFollowers(room, userId) {
    guests?.followedByMember(room.boardId, userId);
    const people = new Map();
    for (const follower of room.followers.get(userId) ?? []) {
      const { id, name } = userOf(follower);
      people.set(id, { id, name, color: follower.presence.color });
    }
    for (const guest of guestsFollowing(room, userId)) people.set(guest.id, guest);
    const hold = activeHold(room);
    const message = JSON.stringify({ type: 'followers', count: people.size, people: [...people.values()].sort(byName).slice(0, listedFollowers),
      hold: Boolean(hold && userOf(hold.client).id === userId) });
    for (const tab of room.clientsByUser.get(userId) ?? []) if (tab.followControls) send(tab, message);
  }

  return {
    paused: client => pausedBy(client) !== null,

    /** Dès la commande, sans attendre l’envoi groupé qui l’annonce : un chemin peut partir avant lui. */
    cursorHidden: client => (client.room.follow.hideCursors || client.room.follow.cursorsHidden) && !client.animator,

    /** Personne qui guide le groupe, une fois l’annonce faite. */
    guide: room => activeHold(room) && room.follow.announcedHold || undefined,

    /** Onglet dont la vue est montrée, quand une personne en a plusieurs. */
    holdingTab(room, userId) {
      const hold = activeHold(room);
      return hold && userOf(hold.client).id === userId ? hold.client : undefined;
    },

    refreshAnimator,

    attach(client, animator) {
      refreshAnimator(client, animator);
      const { room } = client;
      const { id } = userOf(client);
      if (isFollowed(room, id)) room.follow.changed.add(id);
      if (!client.followControls) return;
      if (room.follow.cursorsHidden) send(client, JSON.stringify({ type: 'cursor-policy', animatorsOnly: true }));
      if (room.follow.reactionsMuted) send(client, JSON.stringify({ type: 'reaction-policy', animatorsOnly: true }));
      const hold = activeHold(room);
      if (!hold) return;
      if (userOf(hold.client).id === id) {
        // Revenu par un autre réseau avant que l’ancienne liaison ne tombe : le même onglet garde sa place sur la nouvelle.
        if (hold.client === client || client.tab === undefined || hold.client.tab !== client.tab || !client.animator) return;
        client.view ??= hold.client.view;
        room.follow.hold = { client, pingedAt: hold.pingedAt };
        return;
      }
      const guide = userOf(hold.client);
      send(client, JSON.stringify({ type: 'focus-request', userId: guide.id, name: guide.name, mode: 'gather' }));
    },

    /** L’onglet qui tenait la vue est tombé sans que la page l’ait voulu : sa place l’attend. */
    dropped(client, time) {
      const { room, tab } = client;
      const { follow } = room;
      if (follow.hold?.client !== client) return;
      follow.returning = { userId: userOf(client).id, tab, until: time + graceMs };
      follow.hold = null;
    },
    /** Reprend les réglages enregistrés. Les curseurs restent masqués avant même que la première personne entre. */
    resume(room, saved, time) {
      const { follow } = room;
      if (saved.hideCursors === true) Object.assign(follow, { hideCursors: true, cursorsHidden: true, animatorSeenAt: time });
      if (saved.muteReactions === true) {
        Object.assign(follow, { muteReactions: true, reactionsMuted: true, animatorSeenAt: time });
        // Un visiteur a pu se relier avant le premier membre.
        guests?.muteReactions(room.boardId, true);
      }
      if (saved.held && saved.hostName) follow.returning = { userId: saved.hostId, tab: saved.tab, until: time + graceMs };
      else if (!follow.hideCursors && !follow.muteReactions) keep(room, null);
    },
    /** Plus personne ne suit cette personne : quelqu’un qui revient aussitôt n’est pas retenu. */
    followingEnded: release,

    followersChanged(client, userId) {
      const { follow } = client.room;
      follow.changed.add(userId);
      if (client.following === userId && client.followControls && follow.announcedHold === userId) {
        send(client, JSON.stringify({ type: 'follow-hold', userId, active: true }));
      }
    },

    requestFocus(client, { userId: target, mode: requested }, time) {
      const { room } = client;
      const user = userOf(client);
      const mode = requested ?? (facilitates(client) ? 'gather' : 'ask');
      if (mode !== 'ask' && mode !== 'gather') throw invalid('Demande de suivi inconnue.');
      if (mode === 'gather') requireAnimator(client);
      requireSharedView(client);
      requireFreeGroup(room, user.id);
      const userId = target === undefined ? undefined : identifier(target);
      if (userId === user.id || userId !== undefined && !room.clientsByUser.has(userId) && !guests?.has(room.boardId, userId)) {
        throw new RequestError(404, 'participant_not_found', 'Ce participant n’est pas disponible sur le tableau.');
      }
      // Proposer puis rassembler sont deux demandes : l’une ne fait pas attendre l’autre.
      const previous = room.focusRequests.get(`${mode} ${user.id}`);
      if (previous !== undefined && time - previous < focusRequestInterval) {
        throw new RequestError(429, 'focus_rate_limited', 'Attendez avant d’envoyer une autre invitation à suivre votre vue.');
      }
      room.focusRequests.set(`${mode} ${user.id}`, time);
      stopFollowing(client);
      const message = { type: 'focus-request', userId: user.id, name: user.name };
      const legacy = JSON.stringify(message);
      const current = JSON.stringify({ ...message, mode });
      guests?.invite(room.boardId, user.id, mode, userId);
      for (const tab of [...userId === undefined ? room.clients : room.clientsByUser.get(userId) ?? []]) {
        // Une page plus ancienne suit d’office : elle ne reçoit que le rassemblement, réservé à l’animation.
        if (userOf(tab).id !== user.id && (tab.followControls || mode === 'gather')) send(tab, tab.followControls ? current : legacy, true);
      }
    },

    /** Une présentation commune libère la vue : tant que quelqu’un la retient, la lancer revient aux personnes qui animent. */
    requireFreeView(client) {
      if (!facilitates(client)) requireFreeGroup(client.room, userOf(client).id);
    },

    setHold(client, active, time) {
      requireAnimator(client);
      if (typeof active !== 'boolean') throw invalid('Commande de suivi invalide.');
      const { room, room: { follow } } = client;
      const { id } = userOf(client);
      if (!active) return release(room, id);
      requireSharedView(client);
      requireFreeGroup(room, id);
      stopFollowing(client);
      if (!canHold(client)) {
        throw new RequestError(409, 'follow_hold_unavailable', 'Personne ne vous suit, ou une autre activité guide déjà le groupe.');
      }
      follow.returning = null;
      follow.hold = { client, pingedAt: time };
      follow.changed.add(id);
      save(room);
    },

    setCursorPolicy(client, animatorsOnly, time) {
      requireAnimator(client);
      if (typeof animatorsOnly !== 'boolean') throw invalid('Réglage des curseurs invalide.');
      const { follow } = client.room;
      follow.hideCursors = animatorsOnly;
      follow.animatorSeenAt = time;
      save(client.room);
    },

    setReactionPolicy(client, animatorsOnly, time) {
      requireAnimator(client);
      if (typeof animatorsOnly !== 'boolean') throw invalid('Réglage des réactions invalide.');
      const { follow } = client.room;
      follow.muteReactions = animatorsOnly;
      follow.animatorSeenAt = time;
      save(client.room);
    },
    /** Vrai si cette personne ne peut pas réagir : l’animation l’a réservé. */
    reactionsClosed: client => client.room.follow.muteReactions && !client.animator,

    // Les changements partent au rythme de la présence : basculer vite ne multiplie pas les messages.
    flush(room, time) {
      const { follow } = room;
      if (follow.returning) takeBack(room, time);
      if (follow.hold) {
        const { hold: { client, pingedAt } } = follow;
        // Une connexion coupée sans bruit, ou une personne partie sans fermer sa page, ne retient pas le groupe.
        if (!activeHold(room) || time - client.lastSeen > holdSilence || time - client.lastMessageAt > holdIdle) {
          release(room, userOf(client).id);
        } else if (time - pingedAt >= holdPingInterval) {
          follow.hold.pingedAt = time;
          client.socket.ping();
        }
      }
      const guide = follow.hold ? userOf(follow.hold.client).id : follow.returning ? follow.announcedHold : null;
      const previous = follow.announcedHold;
      if (guide !== previous && isKept(room)) {
        follow.announcedHold = guide;
        if (previous) announceHold(room, previous, false);
        if (guide) announceHold(room, guide, true);
      }
      if (follow.hideCursors || follow.muteReactions) {
        for (const client of room.clients) {
          if (client.animator && client.followControls) { follow.animatorSeenAt = time; break; }
        }
        // Sans personne pour les rendre, les curseurs et les réactions reviennent ; une page rechargée garde le réglage, une page plus ancienne n’a pas la commande.
        if (time - follow.animatorSeenAt > cursorPolicyGrace) {
          follow.hideCursors = follow.muteReactions = false;
          save(room);
        }
      }
      // Masquer n’attend pas la base ; rendre les curseurs, si.
      if (follow.hideCursors !== follow.cursorsHidden && (follow.hideCursors || isKept(room))) applyCursorPolicy(room);
      if (follow.muteReactions !== follow.reactionsMuted && (follow.muteReactions || isKept(room))) applyReactionPolicy(room);
      if (!follow.changed.size) return;
      const changed = [...follow.changed];
      follow.changed.clear();
      for (const userId of changed) sendFollowers(room, userId);
    },
  };
}
