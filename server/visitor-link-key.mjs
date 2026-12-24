import { createHmac, randomBytes } from 'node:crypto';
import { linkSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { besideDatabase } from './database.mjs';

const keyBytes = 32;

/**
 * L’adresse d’un lien visiteur se recalcule pour la personne qui possède le tableau, sans être gardée dans la base.
 * La clé vit à côté de la base, dans un fichier que les sauvegardes n’emportent pas : une copie de la base ne donne aucun lien.
 * Sans clé lisible, les liens restent valables ; leur adresse ne peut simplement plus être redonnée.
 */
export function createVisitorLinkKey(dbPath) {
  const path = besideDatabase(dbPath, 'visitor-link-key');
  let key = dbPath === ':memory:' ? randomBytes(keyBytes) : null;

  function read() {
    if (key) return key;
    try {
      const saved = readFileSync(path);
      if (saved.length === keyBytes) key = saved;
    } catch { /* Absente ou illisible : l’appelant s’en passe. */ }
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
  const derive = (secret, linkId) => createHmac('sha256', secret).update(`monapp:visitor-link:v1\0${linkId}`).digest('base64url');

  return {
    issue(linkId) {
      const secret = create();
      return secret ? derive(secret, linkId) : randomBytes(keyBytes).toString('base64url');
    },
    /** À comparer à l’empreinte gardée avant de la rendre : le lien peut dater d’une autre clé. */
    recall(linkId) {
      const secret = read();
      return secret ? derive(secret, linkId) : null;
    },
  };
}
