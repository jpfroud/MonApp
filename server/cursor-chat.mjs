import { randomUUID } from 'node:crypto';
import { coordinate, invalid } from './validation.mjs';

export const cursorChatLifetime = 8000;
export const cursorChatStreamLimit = 120;
export const cursorChatTextLimit = 160;
const messageLimit = 1024;
const inputRate = 12;
const inputBurst = 6;
const refillTime = inputBurst * 1000 / inputRate;
const trackedAccountLimit = cursorChatStreamLimit * 2;
const controls = /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u;

export function cursorChatInput(input, byteLength) {
  const { text } = input;
  if (byteLength > messageLimit || typeof text !== 'string' || text.length > cursorChatTextLimit || !text.isWellFormed() || controls.test(text)) {
    throw invalid('Message de curseur invalide.');
  }
  return text.trim() ? { text, x: coordinate(input.x), y: coordinate(input.y) } : null;
}

function inputCredit(budget, time) {
  const credits = Math.min(inputBurst, budget.credits + Math.max(0, time - budget.updatedAt) * inputRate / 1000);
  if (credits < 1) return false;
  budget.credits = credits - 1;
  budget.updatedAt = time;
  return true;
}

export function createCursorChat() {
  const accounts = new Map();
  const sockets = new WeakMap();
  const removed = new Set();
  let active = 0;

  function remove(account) {
    if (!account.stream) return;
    if (account.stream.published) removed.add(account.stream.id);
    account.stream = null;
    active--;
  }

  function expire(time, mayPublish = () => true) {
    for (const [id, account] of accounts) {
      if (account.stream && (account.stream.expiresAt <= time || !mayPublish(account.stream.client))) remove(account);
      if (!account.stream && time - account.updatedAt >= refillTime) accounts.delete(id);
    }
  }

  function move(client, x, y) {
    const stream = accounts.get(client.session.user.id)?.stream;
    if (stream?.client !== client || (stream.x === x && stream.y === y)) return;
    stream.x = x;
    stream.y = y;
    stream.dirty = true;
  }

  return {
    get idle() { return accounts.size === 0 && removed.size === 0; },
    update(client, { text, x, y }, time) {
      const { id: userId } = client.session.user;
      let account = accounts.get(userId);
      if (account?.stream && account.stream.expiresAt <= time) remove(account);
      if (account?.stream && account.stream.client !== client) return 'busy';
      if (!account?.stream && active >= cursorChatStreamLimit) {
        expire(time);
        if (active >= cursorChatStreamLimit) return;
        account = accounts.get(userId);
      }
      let socket = sockets.get(client);
      if (!socket) sockets.set(client, socket = { credits: inputBurst, updatedAt: time });
      if (!inputCredit(socket, time)) return;
      if (!account) {
        if (accounts.size >= trackedAccountLimit) expire(time);
        if (accounts.size >= trackedAccountLimit) return;
        accounts.set(userId, account = { credits: inputBurst, updatedAt: time, stream: null });
      }
      if (!inputCredit(account, time)) return;
      if (account.stream) {
        const stream = account.stream;
        if (stream.text !== text) {
          stream.text = text;
          stream.expiresAt = time + cursorChatLifetime;
          stream.dirty = true;
        }
        move(client, x, y);
        return;
      }
      account.stream = { id: randomUUID(), client, text, x, y, expiresAt: time + cursorChatLifetime, dirty: true, published: false };
      active++;
    },
    move,
    clear(client) {
      const account = accounts.get(client.session.user.id);
      if (account?.stream?.client === client) remove(account);
    },
    clearAll() {
      for (const account of accounts.values()) remove(account);
    },
    flush(time, mayPublish) {
      expire(time, mayPublish);
      const updates = [];
      for (const { stream } of accounts.values()) {
        if (!stream?.dirty) continue;
        const { id, client, text, x, y, expiresAt } = stream;
        const { id: userId, name } = client.session.user;
        updates.push({ id, userId, name, color: client.presence.color, text, x, y, ttlMs: Math.ceil(expiresAt - time) });
        stream.dirty = false;
        stream.published = true;
      }
      if (!updates.length && !removed.size) return null;
      const frame = { type: 'cursor-chat', updates, removed: Array.from(removed) };
      removed.clear();
      return frame;
    },
  };
}
