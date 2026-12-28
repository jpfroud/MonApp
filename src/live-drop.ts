/**
 * Le navigateur annonce la perte du réseau bien avant que la liaison en direct ne tombe d’elle-même : sans cela, la page se dit « En direct »
 * pendant une minute ou plus. Ses écouteurs apprennent la fermeture tout de suite ; la vraie, plus tard, ne leur apprend rien de neuf.
 */
/** Fermeture voulue par cette page parce que la liaison est morte, pas parce que la personne s’en va : sa place l’attend. Voir server/live-workshops.mjs. */
export const lostConnection = 4006;

export function dropLive(socket: WebSocket) {
  if (socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) return;
  socket.close(lostConnection);
  socket.dispatchEvent(new CloseEvent('close', { code: 1006 }));
}
