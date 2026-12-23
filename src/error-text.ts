/** Message à montrer pour une demande qui a échoué. Sans réponse du serveur, le navigateur n’a qu’un message technique, dans sa langue. */
export function errorText(error: unknown, fallback = 'Une erreur est survenue.') {
  if (error instanceof TypeError || error instanceof Error && error.name === 'TimeoutError') return 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';
  return error instanceof Error ? error.message : fallback;
}
