import { sealedName } from './former-name.mjs';
import { createHmac, randomBytes } from 'node:crypto';
import { linkSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { besideDatabase } from './database.mjs';
import { createProcessKeys } from './process-keys.mjs';

const keyBytes = 32;

/**
 * L’adresse d’un lien visiteur se recalcule pour la personne qui possède le tableau, sans être gardée dans la base.
 * La clé vient des clés communes (`secret`, process-keys.mjs) ou, pour un pod seul, d’un fichier à côté de la base que les sauvegardes
 * n’emportent pas : une copie de la base ne donne aucun lien.
 * Sans clé lisible, les liens restent valables ; leur adresse ne peut simplement plus être redonnée.
 */
export function createVisitorLinkKey(dbPath, secret) {
  const shared = secret?.shared ? createProcessKeys(secret)('visitor-links') : null;
  let path = null;
  try { path = besideDatabase(dbPath, 'visitor-link-key'); } catch (error) { if (!shared) throw error; /* Des clés communes se passent de dossier. */ }
  let key = dbPath === ':memory:' ? randomBytes(keyBytes) : null;

  let warned = false;
  function warn(why) {
    if (warned) return;
    warned = true;
    console.error(`La clé des liens visiteurs (${path}) ne peut pas servir : ${why}. Leurs adresses ne se réaffichent plus. Elle doit appartenir au compte 1000 et contenir 32 octets : docs/operations/postgresql.md.`); // hors traduction : journal, lu par l’exploitation
  }
  function read() {
    if (key || !path) return key;
    try {
      const saved = readFileSync(path);
      if (saved.length === keyBytes) key = saved;
      else warn('taille inattendue');
    } catch (error) { if (error.code !== 'ENOENT') warn(error.code); /* Absente ou illisible : l’appelant s’en passe. */ }
    return key;
  }
  function create() {
    if (read()) return key;
    const draft = `${path}.${randomBytes(8).toString('hex')}`;
    // Un fichier complet, puis un nom qui ne s’écrase pas : deux processus au même instant gardent la même clé.
    try {
      writeFileSync(draft, randomBytes(keyBytes), { flag: 'wx', mode: 0o600, flush: true });
      linkSync(draft, path);
    } catch { /* L’autre processus a gagné, ou le dossier refuse l’écriture. */ }
    finally { rmSync(draft, { force: true }); }
    return read();
  }
  const derive = (secret, linkId) => createHmac('sha256', secret).update(`${sealedName}:visitor-link:v1\0${linkId}`).digest('base64url');

  return {
    issue(linkId) {
      const signing = shared ?? create();
      return signing ? derive(signing, linkId) : randomBytes(keyBytes).toString('base64url');
    },
    /** L’adresse que `matches` reconnaît à l’empreinte gardée : le lien peut dater d’une autre clé. */
    recall(linkId, matches = () => true) {
      const known = [...shared ? [shared, ...shared.accepted] : [], secret?.formerLinkKey, read()].filter(Boolean);
      return known.map(item => derive(item, linkId)).find(matches) ?? null;
    },
  };
}
