/**
 * Les connexions d’entreprise commencées : commencée sur un pod, une connexion finit sur l’autre, une seule fois.
 *
 * Une simple connexion, que n’importe qui commence, n’occupe rien ici : son contenu part, chiffré et signé par la clé de l’installation, dans le
 * témoin du navigateur. Elle n’entre dans la base qu’au retour du fournisseur, pour ne servir qu’une fois. Les autres étapes, qui demandent un compte
 * ouvert ou une identité prouvée, y restent cinq minutes (postgres/shared.mjs).
 *
 * Leur contenu — vérificateur PKCE, état, nonce, identité reçue — est chiffré par une clé tirée du témoin que seul le navigateur garde dans son cookie.
 * La base n’a que l’empreinte de ce témoin : ni elle ni sa sauvegarde ne permettent de lire ou de finir une connexion.
 */
import { signedBy } from './process-keys.mjs';
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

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

const startMark = 's1.';
/** L’empreinte des octets scellés : le même contenu écrit autrement en base64 reste le même témoin. */
const digest = handle => createHash('sha256').update(handle.startsWith(startMark) ? Buffer.from(handle.slice(startMark.length), 'base64url') : handle).digest('hex');
const startLabel = Buffer.from('canevif:oidc-start:v1');
const empty = Buffer.alloc(0);

function sealStart(key, content) {
  const nonce = randomBytes(nonceBytes);
  const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(startLabel);
  const body = Buffer.concat([cipher.update(JSON.stringify(content), 'utf8'), cipher.final()]);
  return startMark + Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64url');
}
function openStart(startKey, handle) {
  const sealed = Buffer.from(handle.slice(startMark.length), 'base64url');
  let content;
  signedBy(startKey, key => {
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, nonceBytes), { authTagLength: tagBytes }).setAAD(startLabel);
      decipher.setAuthTag(sealed.subarray(nonceBytes, nonceBytes + tagBytes));
      content = JSON.parse(Buffer.concat([decipher.update(sealed.subarray(nonceBytes + tagBytes)), decipher.final()]).toString('utf8'));
      return true;
    } catch { return false; }
  });
  return content;
}

const newTurn = () => randomBytes(16).toString('hex');

/** `most` : étapes gardées dans la base à la fois, tous pods confondus ; `startKey` : clé des connexions gardées par le navigateur. */
export function createOidcFlows(state, { now, most, startKey }) {
  const started = handle => handle.startsWith(startMark);
  return {
    /** Rend le témoin à poser, ou undefined si trop d’étapes attendent déjà. `sessionHash` : la session dont la fin emporte celle-ci. */
    async begin(entry, expiresAt) {
      if (entry.mode === 'login') return sealStart(startKey, { entry, expiresAt });
      const handle = randomBytes(32).toString('base64url');
      const kept = await state.putFlow({ key: digest(handle), turn: newTurn(), sessionHash: entry.session?.hash ?? null, sealed: seal(handle, entry), expiresAt }, now(), most);
      return kept ? handle : undefined;
    },
    /** { entry, turn, claimed, attempts, expiresAt } ; undefined si elle n’existe plus. `turn` vide : encore chez le navigateur seul. */
    async read(handle) {
      const row = await state.readFlow(digest(handle), now());
      if (!row && started(handle)) {
        const content = openStart(startKey, handle);
        return content?.expiresAt > now() ? { ...content, turn: undefined, claimed: false, attempts: 0 } : undefined;
      }
      if (!row) return undefined;
      const { sealed, ...flow } = row;
      try { return { ...flow, entry: unseal(handle, sealed) }; } catch { return undefined; } // Abîmée ou remplacée : elle ne sert à rien.
    },
    /** Vrai pour une seule demande par étape, quel que soit le pod. */
    async claim(handle, flow) {
      if (flow.turn !== undefined) return state.claimFlow(digest(handle), flow.turn, now());
      const turn = newTurn();
      if (!await state.claimStart({ key: digest(handle), turn, expiresAt: flow.expiresAt })) return false;
      flow.turn = turn;
      return true;
    },
    async current(handle, { turn }) { return (await state.readFlow(digest(handle), now()))?.turn === turn; },
    /** Passe à l’étape suivante. Faux si elle a été annulée, remplacée, ou si elle a expiré entre-temps. */
    advance: (handle, { turn }, entry, attempts = 0) => state.replaceFlow(digest(handle), turn, { turn: newTurn(), attempts, sealed: seal(handle, entry) }, now()),
    /** Retire cette étape ; vrai pour celui qui l’a retirée. */
    finish: (handle, { turn }) => started(handle) // Sa ligne reste, vide : le témoin, lui, existe toujours et ne doit plus servir.
      ? state.replaceFlow(digest(handle), turn, { turn: newTurn(), attempts: 0, sealed: empty }, now()) : state.removeFlow(digest(handle), turn),
    async forget(handle) {
      if (!started(handle)) return state.removeFlow(digest(handle));
      const expiresAt = openStart(startKey, handle)?.expiresAt;
      if (expiresAt > now()) await state.spendStart({ key: digest(handle), turn: newTurn(), expiresAt });
    },
    endSessions: hashes => state.endFlows(hashes),
    sweep: () => state.sweepFlows(now()),
  };
}
