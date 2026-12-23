/** Message à montrer pour une demande qui a échoué. */
export function errorText(error: unknown, fallback = 'Une erreur est survenue.') {
  return error instanceof Error ? error.message : fallback;
}
