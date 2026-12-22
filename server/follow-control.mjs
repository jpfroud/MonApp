import { canEdit } from './store.mjs';
import { identifier, invalid, RequestError } from './validation.mjs';

export const focusRequestInterval = 5_000;
const listedFollowers = 50;

// Rassembler, retenir la vue du groupe, masquer les curseurs.
export const canAnimate = role => role === 'owner';

function requireAnimator({ role }) {
  if (!canAnimate(role)) throw new RequestError(403, 'forbidden', 'Cette commande est réservée à la personne qui anime.');
}

export const createFollowRoom = () => ({
  hold: null, announcedHold: null, cursorsHidden: false, hideCursors: false, changed: new Set(),
});

export function createFollowControl({ send, refreshCursorChat }) {
  const role = (room, userId) => room.clientsByUser.get(userId)?.values().next().value?.role;

  function announceHold(room, userId, active) {
    const message = JSON.stringify({ type: 'follow-hold', userId, active });
    for (const follower of room.followers.get(userId) ?? []) if (follower.followControls) send(follower, message);
  }

  function holdPossible(room, userId) {
    return !room.privateRoundActive && !room.sharedPresentation && !room.breakoutSession
      && canAnimate(role(room, userId)) && room.followers.get(userId)?.size > 0;
  }

  // Un départ ou une manche privée libère aussitôt, sans attendre le prochain envoi groupé.
  function activeHold(room) {
    const { hold } = room.follow;
    return hold && holdPossible(room, hold.userId) ? hold : null;
  }

  function requireFreeGroup(room, userId) {
    const hold = activeHold(room);
    if (hold && hold.userId !== userId) {
      throw new RequestError(409, 'follow_held', 'Une autre personne guide déjà la vue du groupe.');
    }
  }

  function hasAnimator(room) {
    for (const client of room.clients) if (canAnimate(client.role)) return true;
    return false;
  }

  function applyCursorPolicy(room) {
    const { follow } = room;
    follow.cursorsHidden = follow.hideCursors;
    room.presenceDirty = true;
    const message = JSON.stringify({ type: 'cursor-policy', animatorsOnly: follow.cursorsHidden });
    for (const client of room.clients) {
      if (client.followControls) send(client, message);
      if (canEdit(client.role) && !canAnimate(client.role)) refreshCursorChat(client);
    }
  }

  function sendFollowers(room, userId) {
    const people = new Map();
    for (const { session: { user }, presence } of room.followers.get(userId) ?? []) {
      people.set(user.id, { id: user.id, name: user.name, color: presence.color });
    }
    const message = JSON.stringify({ type: 'followers', count: people.size,
      people: [...people.values()].slice(0, listedFollowers), hold: room.follow.hold?.userId === userId });
    for (const tab of room.clientsByUser.get(userId) ?? []) if (tab.followControls) send(tab, message);
  }

  return {
    cursorHidden: client => client.room.follow.cursorsHidden && !canAnimate(client.role),

    attach(client) {
      const { room, session: { user } } = client;
      const { follow } = room;
      if (room.followers.has(user.id)) follow.changed.add(user.id);
      if (!client.followControls) return;
      if (follow.cursorsHidden) send(client, JSON.stringify({ type: 'cursor-policy', animatorsOnly: true }));
      const hold = activeHold(room);
      if (hold && hold.userId !== user.id) send(client, JSON.stringify({ type: 'focus-request', ...hold, mode: 'gather' }));
    },

    followersChanged(client, userId) {
      const { follow } = client.room;
      follow.changed.add(userId);
      if (client.following === userId && client.followControls && follow.announcedHold === userId) {
        send(client, JSON.stringify({ type: 'follow-hold', userId, active: true }));
      }
    },

    requestFocus(client, { userId: target, mode: requested }, time) {
      const { room, session: { user } } = client;
      const mode = requested ?? (canAnimate(client.role) ? 'gather' : 'ask');
      if (mode !== 'ask' && mode !== 'gather') throw invalid('Demande de suivi inconnue.');
      if (mode === 'gather') requireAnimator(client);
      if (room.privateRoundActive) throw new RequestError(409, 'focus_paused', 'Le suivi de vue reprend à la fin du mode privé.');
      requireFreeGroup(room, user.id);
      const userId = target === undefined ? undefined : identifier(target);
      if (userId === user.id || userId !== undefined && !room.clientsByUser.has(userId)) {
        throw new RequestError(404, 'participant_not_found', 'Ce participant n’est pas disponible sur le tableau.');
      }
      const previous = room.focusRequests.get(user.id);
      if (previous !== undefined && time - previous < focusRequestInterval) {
        throw new RequestError(429, 'focus_rate_limited', 'Attendez avant d’envoyer une autre invitation à suivre votre vue.');
      }
      room.focusRequests.set(user.id, time);
      const message = { type: 'focus-request', userId: user.id, name: user.name };
      const legacy = JSON.stringify(message);
      const current = JSON.stringify({ ...message, mode });
      for (const tab of userId === undefined ? room.clients : room.clientsByUser.get(userId)) {
        if (tab.session.user.id !== user.id) send(tab, tab.followControls ? current : legacy, true);
      }
    },

    setHold(client, active) {
      requireAnimator(client);
      if (typeof active !== 'boolean') throw invalid('Commande de suivi invalide.');
      const { room, session: { user } } = client;
      const { follow } = room;
      requireFreeGroup(room, user.id);
      if (active && !holdPossible(room, user.id)) {
        throw new RequestError(409, 'follow_hold_unavailable', 'Personne ne vous suit, ou une autre activité guide déjà le groupe.');
      }
      follow.hold = active ? { userId: user.id, name: user.name } : null;
      follow.changed.add(user.id);
    },

    setCursorPolicy(client, animatorsOnly) {
      requireAnimator(client);
      if (typeof animatorsOnly !== 'boolean') throw invalid('Réglage des curseurs invalide.');
      client.room.follow.hideCursors = animatorsOnly;
    },

    // Les changements partent au rythme de la présence : basculer vite ne multiplie pas les messages.
    flush(room) {
      const { follow } = room;
      if (follow.hold && !activeHold(room)) {
        follow.changed.add(follow.hold.userId);
        follow.hold = null;
      }
      const hold = follow.hold?.userId ?? null;
      if (hold !== follow.announcedHold) {
        if (follow.announcedHold) announceHold(room, follow.announcedHold, false);
        if (hold) announceHold(room, hold, true);
        follow.announcedHold = hold;
      }
      if (follow.hideCursors && !hasAnimator(room)) follow.hideCursors = false;
      if (follow.hideCursors !== follow.cursorsHidden) applyCursorPolicy(room);
      for (const userId of follow.changed) sendFollowers(room, userId);
      follow.changed.clear();
    },
  };
}
