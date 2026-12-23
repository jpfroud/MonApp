/**
 * Enregistre un texte saisi pendant que le plan changeait ailleurs : une étape ajoutée ou déplacée ne le concerne pas, l’écriture
 * repart donc du plan actuel. Le serveur vérifie encore que l’étape existe et que personne d’autre n’a écrit ce texte.
 */
export async function onCurrentPlan<Result>(version: string, readVersion: () => Promise<string>, write: (version: string) => Promise<Result>) {
  try { return await write(version); }
  catch (error) {
    const details = (error as { details?: { code?: unknown } } | undefined)?.details;
    if (details?.code !== 'presentation_outline_changed') throw error;
    return write(await readVersion());
  }
}
