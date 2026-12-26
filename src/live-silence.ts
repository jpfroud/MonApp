import { dropLive } from './live-drop';

/** Un serveur figé garde ses liaisons ouvertes sans rien dire ; le navigateur, seul, attendrait des minutes. */
export const openingLimit = 15_000;
/** Autant que la plus longue attente d’un poste devant un verrou (deskPatience, server/postgres/connection.mjs). */
export const answerLimit = 20_000;

/**
 * Coupe une liaison qui ne s’ouvre pas, ou qui se tait alors qu’une modification attend sa réponse : la page se reconnecte et renvoie, avec le même
 * identifiant. Rien n’attend : le silence est normal, et ne coupe rien. Un premier contenu, long à recevoir, ne se compte pas.
 */
export function watchSilence(connection: WebSocket, awaiting: () => boolean) {
  let since = performance.now();
  let waited = true;
  const heard = () => { since = performance.now(); };
  const timer = window.setInterval(() => {
    const opening = connection.readyState === WebSocket.CONNECTING;
    const waits = opening || awaiting();
    // Un envoi encore en route avance : seul compte le silence qui le suit.
    if (!waits || !waited || connection.bufferedAmount) heard();
    waited = waits;
    if (performance.now() - since > (opening ? openingLimit : answerLimit)) dropLive(connection);
  }, 1000);
  connection.addEventListener('open', heard);
  connection.addEventListener('message', heard);
  connection.addEventListener('close', () => window.clearInterval(timer), { once: true });
}
