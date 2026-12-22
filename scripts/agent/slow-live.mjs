// Réseau lent, du serveur vers la page : chaque message du direct part MONAPP_SLOW_LIVE millisecondes plus tard, dans l’ordre.
// Pour les essais seulement : browser-suite.sh le charge dans ses processus Node quand SLOW est donné. L’application n’en sait rien.
import { WebSocket } from 'ws';

const delay = Number(process.env.MONAPP_SLOW_LIVE ?? 0);
if (!Number.isFinite(delay) || delay < 0 || delay > 10_000) throw new Error('MONAPP_SLOW_LIVE attend un nombre de millisecondes, de 0 à 10000.');
if (delay) {
  const { send, close } = WebSocket.prototype;
  // Des minuteurs de même durée se déclenchent dans l’ordre de leur création : aucun message n’en double un autre.
  WebSocket.prototype.send = function (...message) {
    if (this._isServer) setTimeout(() => { if (this.readyState === WebSocket.OPEN) send.apply(this, message); }, delay);
    else send.apply(this, message);
  };
  // Une fermeture suit les messages déjà partis ; `terminate` reste une coupure immédiate.
  WebSocket.prototype.close = function (...reason) {
    if (this._isServer && this.readyState === WebSocket.OPEN) setTimeout(() => close.apply(this, reason), delay);
    else close.apply(this, reason);
  };
}
