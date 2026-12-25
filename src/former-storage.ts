import { formerStorage } from '../server/former-name.mjs';

/**
 * Ce que l’ancienne version a laissé dans ce navigateur (lot 80), repris à chaque ouverture : un ancien onglet peut encore y écrire. À retirer à
 * la treizième. À importer avant tout module qui lit un stockage.
 */
const renamed = (key: string) => key.replace(formerStorage.key, 'canevif');
const formerKeys = (storage: Storage) => Object.keys(storage).filter(key => formerStorage.key.test(key));
const carriedMark = 'canevif:former-preferences';

try {
  // Une étape de connexion en cours ne sert qu’une fois : elle change de place.
  for (const key of formerKeys(sessionStorage)) {
    const value = sessionStorage.getItem(key)!;
    sessionStorage.removeItem(key);
    if (sessionStorage.getItem(renamed(key)) === null) sessionStorage.setItem(renamed(key), value);
  }
} catch { /* Sans stockage, rien n’est à reprendre. */ }
try {
  // Les préférences se copient une seule fois : un choix effacé depuis ne revient pas, et un retour à l’ancienne version les retrouve.
  const keys = formerKeys(localStorage);
  if (keys.length && localStorage.getItem(carriedMark) === null) {
    localStorage.setItem(carriedMark, '1');
    for (const key of keys) {
      try { if (localStorage.getItem(renamed(key)) === null) localStorage.setItem(renamed(key), localStorage.getItem(key)!); }
      catch { /* Plus de place : cette préférence reprend sa valeur de départ. */ }
    }
  }
} catch { /* Sans stockage, rien n’est à reprendre. */ }
// sw.js ne lit pas les anciens noms.
if (globalThis.isSecureContext && globalThis.caches) void caches.keys()
  .then(names => Promise.all(names.filter(name => formerStorage.caches.test(name)).map(name => caches.delete(name)))).catch(() => {});
