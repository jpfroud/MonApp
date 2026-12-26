// Réseau lent, du serveur vers la page, pour les essais seulement : browser-suite.sh le charge dans ses processus Node, l’application n’en sait rien.
// CANEVIF_SLOW_LIVE : chaque message du direct part tant de millisecondes plus tard, dans l’ordre.
// CANEVIF_SLOW_HTTP : chaque réponse de /api aussi. Avec le même retard des deux côtés, un parcours n’apprend rien du serveur avant la page.
import { ServerResponse } from 'node:http';
import { WebSocket } from 'ws';

function delayOf(name) {
  const delay = Number(process.env[name] || 0);
  if (!Number.isFinite(delay) || delay < 0 || delay > 10_000) throw new Error(`${name} attend un nombre de millisecondes, de 0 à 10000.`);
  return delay;
}
const live = delayOf('CANEVIF_SLOW_LIVE');
const http = delayOf('CANEVIF_SLOW_HTTP');

if (live) {
  const { send, close } = WebSocket.prototype;
  // Des minuteurs de même durée se déclenchent dans l’ordre de leur création : aucun message n’en double un autre.
  WebSocket.prototype.send = function (...message) {
    if (this._isServer) setTimeout(() => { if (this.readyState === WebSocket.OPEN) send.apply(this, message); }, live);
    else send.apply(this, message);
  };
  // Une fermeture suit les messages déjà partis ; `terminate` reste une coupure immédiate.
  WebSocket.prototype.close = function (...reason) {
    if (this._isServer && this.readyState === WebSocket.OPEN) setTimeout(() => close.apply(this, reason), live);
    else close.apply(this, reason);
  };
}

if (http) {
  const { end } = ServerResponse.prototype;
  const waiting = new WeakSet();
  // La demande est traitée tout de suite ; seule sa réponse attend. Un flux déjà commencé n’est pas retardé.
  ServerResponse.prototype.end = function (...content) {
    if (waiting.has(this)) return this;
    if (!this.req?.url?.startsWith('/api/') || this.socket?.bytesWritten === undefined || this.writableLength > 0) return end.apply(this, content);
    waiting.add(this);
    setTimeout(() => end.apply(this, content), http);
    return this;
  };
}
