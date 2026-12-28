import { identifier, invalid } from './validation.mjs';

const watchIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const watchMessageLimit = 1024;
const coalesceIntervalMs = 100;

export function isVisitorCommentWatch(input) {
  return input?.type === 'visitor-comments-watch' || input?.type === 'visitor-comments-unwatch';
}

function watchInput(input, bytes) {
  const watching = input.type === 'visitor-comments-watch';
  if (bytes > watchMessageLimit || typeof input.watchId !== 'string' || !watchIdPattern.test(input.watchId)
    || Object.keys(input).length !== (watching ? 4 : 2)) throw invalid('Abonnement aux commentaires invalide.');
  if (!watching) return null;
  if (!Number.isSafeInteger(input.createdRevision)) throw invalid('Génération de post-it invalide.');
  return { objectId: identifier(input.objectId), createdRevision: input.createdRevision };
}

function topicKey({ boardId, linkId = null, objectId, createdRevision }) {
  return JSON.stringify([boardId, linkId, objectId, createdRevision]);
}

export function createVisitorCommentLive() {
  const subscriptions = new Map();
  const topics = new Map();
  const pending = new Set();
  let timer;
  let closed = false;

  function forget(peer) {
    const subscription = subscriptions.get(peer);
    if (!subscription) return;
    subscriptions.delete(peer);
    pending.delete(subscription);
    const followers = topics.get(subscription.key);
    followers.delete(subscription);
    if (!followers.size) topics.delete(subscription.key);
  }

  function authorize(resolveTopic, anchor) {
    try { return resolveTopic(anchor); }
    catch { return null; }
  }

  function flush() {
    timer = undefined;
    const waiting = [...pending];
    pending.clear();
    for (const subscription of waiting) {
      const { peer, key, watchId, anchor, resolveTopic, send } = subscription;
      if (subscriptions.get(peer) !== subscription) continue;
      const current = authorize(resolveTopic, anchor);
      if (!current || topicKey(current) !== key) forget(peer);
      else send('visitor-comments-changed', watchId);
    }
  }

  return {
    receive(peer, input, bytes, resolveTopic, send) {
      const anchor = watchInput(input, bytes);
      if (closed) return;
      const { watchId } = input;
      if (!anchor) {
        if (subscriptions.get(peer)?.watchId === watchId) forget(peer);
        return;
      }
      forget(peer);
      const topic = authorize(resolveTopic, anchor);
      if (!topic) {
        send('visitor-comments-unavailable', watchId);
        return;
      }
      const key = topicKey(topic);
      const subscription = { peer, key, watchId, anchor, resolveTopic, send };
      let followers = topics.get(key);
      if (!followers) topics.set(key, followers = new Set());
      followers.add(subscription);
      subscriptions.set(peer, subscription);
      send('visitor-comments-ready', watchId);
    },
    forget,
    publish(topic) {
      if (closed || !topic?.linkId) return;
      // Members see the published incarnation across successive links. Visitors see only their own link.
      for (const key of [topicKey(topic), topicKey({ ...topic, linkId: null })]) {
        for (const subscription of topics.get(key) ?? []) pending.add(subscription);
      }
      if (pending.size) timer ??= setTimeout(flush, coalesceIntervalMs).unref();
    },
    close() {
      closed = true;
      clearTimeout(timer);
      pending.clear();
      topics.clear();
      subscriptions.clear();
    },
  };
}
