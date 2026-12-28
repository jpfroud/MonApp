/**
 * Santé des liaisons en direct : ce qu’un compte peut faire lire au serveur, et ce qu’il doit prouver pour garder une liaison ouverte.
 * Même règle que les réponses ordinaires (response-progress.mjs) : une liaison lente mais régulière garde son temps, une liaison arrêtée le perd.
 */
import { randomBytes } from 'node:crypto';

const mebibyte = 1024 * 1024;
export const liveBytes = Object.freeze({ burst: 32 * mebibyte, perSecond: 4 * mebibyte, readerWeight: 8, light: 128 * 1024,
  /** Contenus en attente pour toutes les liaisons d’un compte. */
  waiting: 128 * mebibyte });
const debtSeconds = 20;
/** Seules les écritures portent de gros messages : images, collages, textes mis en forme. */
export const heavyMessage = type => typeof type === 'string' && type.startsWith('op');

/**
 * Octets reçus par compte, toutes liaisons comprises : se reconnecter ne rend rien. Compté avant toute lecture du message.
 * `spend` rend le temps, en ms, avant que le budget redevienne positif ; zéro s’il en reste.
 */
export function createByteBudget({ burst = liveBytes.burst, perSecond = liveBytes.perSecond, now = () => performance.now() } = {}) {
  const accounts = new Map();
  let sweptAt = now();
  return {
    size: () => accounts.size,
    spend(accountId, bytes) {
      const time = now();
      if (time - sweptAt > 60_000) {
        sweptAt = time;
        for (const [id, { left, at }] of accounts) if (left + (time - at) / 1000 * perSecond >= burst) accounts.delete(id);
      }
      const account = accounts.get(accountId) ?? { left: burst, at: time };
      account.left = Math.min(burst, account.left + (time - account.at) / 1000 * perSecond) - bytes;
      account.at = time;
      accounts.set(accountId, account);
      // Une dette bornée : l’abus passé, le compte retrouve vite un usage ordinaire.
      account.left = Math.max(account.left, -debtSeconds * perSecond);
      return account.left >= 0 ? 0 : Math.ceil(-account.left / perSecond * 1000);
    },
  };
}

/** Octets que le système a pris : un tableau entier part en un seul envoi, et `bufferedAmount` ne bougerait qu’à sa fin. */
function gone(socket) {
  const handle = socket?._handle;
  const bytes = handle?.bytesWritten - handle?.writeQueueSize;
  return Number.isFinite(bytes) ? bytes : (socket?.bytesWritten ?? 0) - (socket?.writableLength ?? 0);
}

/**
 * Contrôle de présence d’une liaison. Chaque battement porte un contenu tiré au sort : le rendre prouve que l’autre bout a lu ce qui précède.
 * Pendant un long envoi, des octets qui avancent d’au moins `floor` par seconde valent la même preuve.
 */
export function watchPresence(websocket, { floor = 8 * 1024, now = Date.now } = {}) {
  let expected, sent = gone(websocket._socket), beatAt = now(), aliveAt = now();
  const alive = () => { aliveAt = now(); };
  /** Des octets partis depuis la dernière mesure, assez vite. */
  function measure() {
    const time = now(), bytes = gone(websocket._socket);
    if (bytes - sent >= floor * Math.max(1, (time - beatAt) / 1000)) alive();
    sent = bytes;
    beatAt = time;
  }
  websocket.on('pong', data => { if (expected && data.equals(expected)) { expected = undefined; alive(); } });
  return {
    /** Un message reçu ne prouve rien tant que des octets attendent d’être lus. */
    heard() { if (!websocket.bufferedAmount) alive(); },
    silentFor: () => now() - aliveAt,
    aliveAt: () => aliveAt,
    measure,
    beat() {
      measure();
      // Tant qu’un battement attend sa réponse, le même repart : une liaison lente peut répondre au premier.
      expected ??= randomBytes(8);
      websocket.ping(expected);
    },
  };
}
