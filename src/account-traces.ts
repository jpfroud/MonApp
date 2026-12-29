import { formerStorage } from '../server/former-name.mjs';

/**
 * Ce que ce navigateur retient de l’usage d’un compte : tableaux ouverts, vues, lectures, branches repliées, accueil. Une déconnexion l’efface, sous l’ancien nom aussi.
 * Les autres réglages d’outils (« canevif. ») restent, comme le travail pas encore envoyé : lui est chiffré, dans IndexedDB, et rendu à son auteur.
 */
export function forgetAccountTraces(accountId: string) {
  // « Déjà vu » ou « à montrer », rien d’autre : l’effacer rouvrirait le guide d’accueil à chaque connexion.
  forget(() => window.localStorage, accountId, `canevif:first-steps:${accountId}`);
  forget(() => window.sessionStorage, accountId);
  // Le nom de visiteur se propose d’après le compte : il part avec lui.
  try { window.sessionStorage.removeItem('canevif-visiteur'); } catch { /* Rien n’avait été gardé. */ }
}

function forget(storageOf: () => Storage, accountId: string, kept?: string) {
  try {
    const storage = storageOf();
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)!);
    for (const key of keys) if (key !== kept && isTrace(key.replace(formerStorage.key, 'canevif'), accountId)) storage.removeItem(key);
  } catch { /* Sans stockage, rien n’avait été gardé. */ }
}

const isTrace = (key: string, accountId: string) => key.startsWith('canevif:') && key.split(':').includes(accountId)
  || [`canevif-sites-ouverts:${accountId}`, `canevif.actions:${accountId}`, `canevif.emoji.v1:${accountId}`].includes(key)
  || key.startsWith(`canevif.sticky-size.v1:${JSON.stringify([accountId]).slice(0, -1)}`);
