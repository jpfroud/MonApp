/**
 * Clés communes : elles signent un aperçu, un repère de page ou un auteur, et recalculent l’adresse d’un lien visiteur. `label` sépare les usages.
 * Le fil principal et ses postes (board-desks.mjs) partagent le même secret : ce que l’un signe, un autre le relit.
 *
 * Un seul pod tire son secret au démarrage et ne l’enregistre nulle part. Plusieurs pods le lisent dans CANEVIF_KEYS, le dossier d’un Secret monté :
 * — `current` signe. 64 caractères hexadécimaux : openssl rand -hex 32 ;
 * — `accepted`, facultatif, relit ce qu’a signé l’autre clé pendant une rotation (docs/operations/postgresql.md) ;
 * — `visitor-link-key`, facultatif, reprend la clé qu’un pod seul gardait à côté de sa base.
 */
import { sealedName } from './former-name.mjs';
import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';

const refused = message => Object.assign(new Error(`CANEVIF_KEYS : ${message}`), { code: 'shared_keys_invalid' });

export const newProcessSecret = () => ({ current: randomBytes(32), accepted: [] });

function read(folder, name) {
  let text;
  try { text = readFileSync(join(folder, name), 'utf8'); } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw refused(`la clé « ${name} » est illisible (${error.code}).`);
  }
  text = text.replace(/\r?\n$/u, '');
  // Jamais la valeur dans le message. Une clé réelle porte au moins huit chiffres différents et ne se répète pas : un gabarit rempli de zéros n’en est pas une.
  if (!/^[0-9a-f]{64}$/iu.test(text) || new Set(text.toLowerCase()).size < 8 || /^(.+)\1+$/iu.test(text)) throw refused(`la clé « ${name} » doit tenir en 64 caractères hexadécimaux tirés au sort : openssl rand -hex 32.`);
  return Buffer.from(text, 'hex');
}

/** `required` : plusieurs pods servent, et chacun doit relire ce que signe un autre. */
export function processSecret(env = process.env, { required = false } = {}) {
  const given = env.CANEVIF_KEYS;
  if (given === undefined) {
    if (required) throw refused('plusieurs pods partagent des clés, à monter depuis un Secret. Voir docs/operations/postgresql.md.');
    return newProcessSecret();
  }
  if (!isAbsolute(given)) throw refused('chemin absolu d’un dossier attendu.');
  let folder;
  // Kubernetes remplace un Secret d’un seul coup, par un lien : toutes les clés se lisent dans la même version.
  try { folder = dirname(realpathSync(join(given, 'current'))); } catch { throw refused('la clé « current » manque. Voir docs/operations/postgresql.md.'); }
  const current = read(folder, 'current');
  if (!current) throw refused('la clé « current » manque. Voir docs/operations/postgresql.md.');
  const accepted = read(folder, 'accepted');
  if (accepted?.equals(current)) throw refused('« accepted » répète « current » : la retirer, ou y mettre l’autre clé de la rotation.');
  let formerLinkKey;
  try { formerLinkKey = readFileSync(join(folder, 'visitor-link-key')); } catch (error) { if (error.code !== 'ENOENT') throw refused(`la clé « visitor-link-key » est illisible (${error.code}).`); }
  if (formerLinkKey && formerLinkKey.length !== 32) throw refused('« visitor-link-key » reprend tel quel l’ancien fichier de 32 octets.');
  return { current, accepted: accepted ? [accepted] : [], shared: true, ...(formerLinkKey && { formerLinkKey }) };
}

/** La clé d’un usage. `.accepted` : celles qui relisent encore, sans jamais signer. */
export function createProcessKeys({ current, accepted = [] } = newProcessSecret()) {
  const derive = (secret, label) => createHmac('sha256', secret).update(`${sealedName}:process-key:v1\0${label}`).digest();
  return label => Object.assign(derive(current, label), { accepted: accepted.map(secret => derive(secret, label)) });
}

/** Vrai si `matches` reconnaît la signature sous la clé en service, ou sous l’autre clé d’une rotation. */
export const signedBy = (key, matches) => [key, ...key.accepted ?? []].some(matches);
