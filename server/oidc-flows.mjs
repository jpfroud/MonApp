/**
 * Les connexions d’entreprise commencées, gardées cinq minutes dans la base (postgres/shared.mjs) : commencée sur un pod, une connexion finit sur
 * l’autre, une seule fois.
 *
 * Leur contenu — vérificateur PKCE, état, nonce, identité reçue — est chiffré par une clé tirée du témoin que seul le navigateur garde dans son cookie.
 * La base n’a que l’empreinte de ce témoin : ni elle ni sa sauvegarde ne permettent de lire ou de finir une connexion.
 */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

const digest = handle => createHash('sha256').update(handle).digest('hex');
const sealing = handle => Buffer.from(hkdfSync('sha256', handle, '', 'canevif:oidc-flow:v1', 32));
const nonceBytes = 12;
const tagBytes = 16;

function seal(handle, entry) {
  const nonce = randomBytes(nonceBytes);
  const cipher = createCipheriv('aes-256-gcm', sealing(handle), nonce);
  const body = Buffer.concat([cipher.update(JSON.stringify(entry), 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}
function unseal(handle, sealed) {
  const decipher = createDecipheriv('aes-256-gcm', sealing(handle), sealed.subarray(0, nonceBytes), { authTagLength: tagBytes });
  decipher.setAuthTag(sealed.subarray(nonceBytes, nonceBytes + tagBytes));
  return JSON.parse(Buffer.concat([decipher.update(sealed.subarray(nonceBytes + tagBytes)), decipher.final()]).toString('utf8'));
}

const newTurn = () => randomBytes(16).toString('hex');

/** `most` : connexions en attente à la fois, tous pods confondus. */
export function createOidcFlows(state, { now, most }) {
  return {
    /** Faux si trop de connexions attendent déjà. `sessionHash` : la session dont la fin emporte celle-ci. */
    begin(handle, entry, expiresAt) {
      return state.putFlow({ key: digest(handle), turn: newTurn(), sessionHash: entry.session?.hash ?? null, sealed: seal(handle, entry), expiresAt }, now(), most);
    },
    /** { entry, turn, claimed, attempts, expiresAt } ; undefined si elle n’existe plus. */
    async read(handle) {
      const row = await state.readFlow(digest(handle), now());
      if (!row) return undefined;
      const { sealed, ...flow } = row;
      try { return { ...flow, entry: unseal(handle, sealed) }; } catch { return undefined; } // Abîmée ou remplacée : elle ne sert à rien.
    },
    /** Vrai pour une seule demande par étape, quel que soit le pod. */
    claim: (handle, { turn }) => state.claimFlow(digest(handle), turn, now()),
    async current(handle, { turn }) { return (await state.readFlow(digest(handle), now()))?.turn === turn; },
    /** Passe à l’étape suivante. Faux si elle a été annulée, remplacée, ou si elle a expiré entre-temps. */
    advance: (handle, { turn }, entry, attempts = 0) => state.replaceFlow(digest(handle), turn, { turn: newTurn(), attempts, sealed: seal(handle, entry) }, now()),
    /** Retire cette étape ; vrai pour celui qui l’a retirée. */
    finish: (handle, { turn }) => state.removeFlow(digest(handle), turn),
    forget: handle => state.removeFlow(digest(handle)),
    endSessions: hashes => state.endFlows(hashes),
    sweep: () => state.sweepFlows(now()),
  };
}
