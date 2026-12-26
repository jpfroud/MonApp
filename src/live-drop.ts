/**
 * Le navigateur annonce la perte du réseau bien avant que la liaison en direct ne tombe d’elle-même : sans cela, la page se dit « En direct »
 * pendant une minute ou plus. Ses écouteurs apprennent la fermeture tout de suite ; la vraie, plus tard, ne leur apprend rien de neuf.
 */
export function dropLive(socket: WebSocket) {
  if (socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) return;
  socket.close();
  socket.dispatchEvent(new CloseEvent('close', { code: 1006 }));
}
