import { t } from './i18n/text.ts';

/** Message à montrer pour une demande qui a échoué. Sans réponse du serveur, le navigateur n’a qu’un message technique, dans sa langue. */
export function errorText(error: unknown, fallback = t('Une erreur est survenue.')) {
  if (error instanceof TypeError || error instanceof Error && error.name === 'TimeoutError') return unreachable();
  return error instanceof Error ? error.message : fallback;
}

export const unreachable = () => t('Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.');

/** Demande au serveur : sans réponse, l’erreur garde sa nature mais porte ce message, que les volets affichent tel quel. */
export async function reach(path: string, init: RequestInit) {
  try { return await fetch(path, init); } catch (error) {
    if (error instanceof TypeError) throw new TypeError(unreachable(), { cause: error });
    if (error instanceof DOMException && error.name === 'TimeoutError') throw new DOMException(unreachable(), 'TimeoutError');
    throw error;
  }
}
