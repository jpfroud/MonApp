import { createPrivateKey, randomBytes, webcrypto, X509Certificate } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:https';
import { isIP } from 'node:net';
import { dirname } from 'node:path';
import { besideDatabase } from './database.mjs';

const day = 86_400_000;
const lifetimeDays = 397; // Au-delà, certains navigateurs refusent un certificat.
const renewalDays = 30;
const checkEvery = day / 4;

const wrong = message => new Error(`CANEVIF_HTTPS : ${message}`);

/** `null` quand Canevif ne sert pas le HTTPS lui-même, ce qui est le cas par défaut. */
export function httpsConfig(env, dbPath) {
  if (env.CANEVIF_HTTPS === undefined || env.CANEVIF_HTTPS === '' || env.CANEVIF_HTTPS === '0') return null;
  if (env.CANEVIF_HTTPS !== '1') throw wrong('la valeur doit être 0 ou 1.');
  if (!env.CANEVIF_PUBLIC_ORIGIN) throw wrong('CANEVIF_PUBLIC_ORIGIN doit donner l’adresse https:// de Canevif.');
  if (env.CANEVIF_SECURE_COOKIES !== '1') throw wrong('CANEVIF_SECURE_COOKIES=1 est nécessaire.');
  const { CANEVIF_HTTPS_CERT_FILE: certFile, CANEVIF_HTTPS_KEY_FILE: keyFile } = env;
  if (Boolean(certFile) !== Boolean(keyFile)) throw wrong('CANEVIF_HTTPS_CERT_FILE et CANEVIF_HTTPS_KEY_FILE vont ensemble.');
  if (!URL.canParse(env.CANEVIF_PUBLIC_ORIGIN)) throw wrong('CANEVIF_PUBLIC_ORIGIN n’est pas une adresse. Exemple : https://tableau.exemple.fr.');
  const name = new URL(env.CANEVIF_PUBLIC_ORIGIN).hostname.replace(/^\[|\]$/gu, '');
  return certFile ? { name, certFile, keyFile } : { name, ownFile: besideDatabase(dbPath, 'https.pem') };
}

/** Un certificat et sa clé, s’ils vont ensemble. */
function pair(cert, key) {
  const certificate = new X509Certificate(cert);
  if (!certificate.checkPrivateKey(createPrivateKey(key))) throw new Error('key mismatch');
  return { cert, key, certificate };
}

const names = (certificate, name) => (isIP(name) ? certificate.checkIP(name) : certificate.checkHost(name)) !== undefined;

export async function makePair(name, now) {
  // Chargés ici : sans ce réglage, Canevif n’en a pas besoin.
  await import('reflect-metadata');
  const x509 = await import('@peculiar/x509');
  x509.cryptoProvider.set(webcrypto);
  const algorithm = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
  const keys = await webcrypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
  const serial = randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40; // Positif et sans zéro en tête.
  const certificate = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: serial.toString('hex'), name: 'CN=Canevif', keys, signingAlgorithm: algorithm,
    // Un jour d’avance : l’horloge d’un autre PC peut retarder.
    notBefore: new Date(now - day), notAfter: new Date(now + (lifetimeDays - 1) * day),
    extensions: [
      new x509.BasicConstraintsExtension(false, undefined, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true),
      new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth]),
      new x509.SubjectAlternativeNameExtension([{ type: isIP(name) ? 'ip' : 'dns', value: name }]),
      await x509.SubjectKeyIdentifierExtension.create(keys.publicKey),
    ],
  });
  const key = createPrivateKey({ key: Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey)), format: 'der', type: 'pkcs8' });
  return pair(`${certificate.toString('pem')}\n`, key.export({ type: 'pkcs8', format: 'pem' }));
}

/** Clé et certificat dans un seul fichier : une coupure ne peut pas laisser l’une sans l’autre. */
async function keepPair(path, { cert, key }) {
  const draft = `${path}.${randomBytes(8).toString('hex')}`;
  await mkdir(dirname(path), { recursive: true });
  const file = await open(draft, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    await file.chmod(0o600);
    await file.writeFile(key + cert);
    await file.sync();
    await file.close();
    await rename(draft, path);
  } catch (error) {
    await file.close().catch(() => {});
    await rm(draft, { force: true });
    throw error;
  }
}

async function readOwn(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    if (process.platform !== 'win32' && (await file.stat()).mode & 0o077) return null; // D’autres comptes ont pu lire la clé.
    const kept = await file.readFile('utf8');
    const [key] = kept.match(/-----BEGIN PRIVATE KEY-----[^-]+-----END PRIVATE KEY-----\n?/u) ?? [];
    const [cert] = kept.match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----\n?/u) ?? [];
    return pair(cert, key);
  } catch { return null; } finally { await file.close(); }
}

async function ownPair({ name, ownFile }, now) {
  const kept = await readOwn(ownFile).catch(error => {
    if (['ENOENT', 'EACCES'].includes(error.code)) return null; // Absent, ou écrit par un autre compte : il se refait.
    throw wrong(`le certificat gardé à côté de la base est illisible (${error.code}).`);
  });
  if (kept && names(kept.certificate, name) && kept.certificate.validFromDate <= now && kept.certificate.validToDate - now > renewalDays * day) return kept;
  const made = await makePair(name, now);
  await keepPair(ownFile, made);
  console.log(`Canevif HTTPS : nouveau certificat pour ${name}, empreinte SHA-256 ${made.certificate.fingerprint256}`);
  return made;
}

async function givenPair({ name, certFile, keyFile }, now) {
  let given;
  try { given = pair(await readFile(certFile, 'utf8'), await readFile(keyFile, 'utf8')); }
  // Le message d’origine peut citer le contenu du fichier : seul son code est repris.
  catch (error) { throw wrong(`le certificat fourni ne peut pas servir (${error.code ?? 'il ne va pas avec sa clé'}).`); }
  if (!names(given.certificate, name)) throw wrong(`le certificat fourni n’est pas fait pour ${name}.`);
  const [from, to] = [given.certificate.validFromDate, given.certificate.validToDate];
  if (now < from || now >= to) throw wrong(`le certificat fourni ${now < from ? 'ne vaut pas encore' : 'est expiré'} : il va du ${from.toISOString().slice(0, 10)} au ${to.toISOString().slice(0, 10)}.`);
  return given;
}

const versionOf = async paths => (await Promise.all(paths.map(async path => { const { mtimeMs, ino, size } = await stat(path); return `${mtimeMs}/${ino}/${size}`; }))).join();

/**
 * Prépare le HTTPS avant l’ouverture du port. Le certificat est relu ou renouvelé en cours de route, sans couper personne :
 * celui fabriqué ici 30 jours avant sa fin, celui de l’administrateur dès que ses fichiers changent.
 */
export async function prepareHttps(config, { now = Date.now, every = checkEvery } = {}) {
  const load = () => config.ownFile ? ownPair(config, now()) : givenPair(config, now());
  // Avant la lecture : un remplacement pendant celle-ci se voit au passage suivant.
  const version = () => config.ownFile ? null : versionOf([config.certFile, config.keyFile]).catch(() => null);
  function warnEnd() {
    const end = current.certificate.validToDate;
    if (!config.ownFile && end - now() < renewalDays * day) console.error(`Canevif HTTPS : le certificat fourni se termine le ${end.toISOString().slice(0, 10)}.`);
  }
  let seen = await version();
  let current = await load();
  warnEnd();
  const sockets = new Set();
  async function check(server) {
    const latest = await version();
    try {
      if (!config.ownFile && latest !== null && latest === seen) return;
      const next = await load();
      if (next.cert !== current.cert) {
        server.setSecureContext(options(next));
        current = next;
      }
      seen = latest; // Seulement après une lecture réussie : sinon, le passage suivant réessaie.
    } finally { warnEnd(); }
  }
  const options = ({ cert, key }) => ({ cert, key, minVersion: 'TLSv1.2' });
  return {
    check,
    /** À l’arrêt : Node ne compte pas les connexions dont l’ouverture TLS n’est pas finie. */
    closeAllConnections() { for (const socket of sockets) socket.destroy(); },
    createServer(handler) {
      // Une connexion qui n’achève pas son ouverture part au bout de dix secondes, au lieu de deux minutes.
      const server = createServer({ ...options(current), handshakeTimeout: 10_000, ALPNProtocols: ['http/1.1'] }, handler);
      server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
      const timer = setInterval(() => void check(server).catch(error => console.error(error.message.startsWith('CANEVIF_HTTPS') ? error.message : `Canevif HTTPS : ${error.code ?? error.name}`)), every).unref();
      server.once('close', () => clearInterval(timer));
      return server;
    },
  };
}
