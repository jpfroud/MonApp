import { createPrivateKey, randomBytes, webcrypto, X509Certificate } from 'node:crypto';
import { constants } from 'node:fs';
import { open, readFile, rename, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:https';
import { isIP } from 'node:net';
import { besideDatabase } from './database.mjs';

const day = 86_400_000;
const lifetimeDays = 397; // Au-delà, certains navigateurs refusent un certificat.
const renewalDays = 30;
const checkEvery = day / 4;

const wrong = message => new Error(`MONAPP_HTTPS : ${message}`);

/** `null` quand Canevif ne sert pas le HTTPS lui-même, ce qui est le cas par défaut. */
export function httpsConfig(env, dbPath) {
  if (env.MONAPP_HTTPS === undefined || env.MONAPP_HTTPS === '' || env.MONAPP_HTTPS === '0') return null;
  if (env.MONAPP_HTTPS !== '1') throw wrong('la valeur doit être 0 ou 1.');
  if (!env.MONAPP_PUBLIC_ORIGIN) throw wrong('MONAPP_PUBLIC_ORIGIN doit donner l’adresse https:// de Canevif.');
  if (env.MONAPP_SECURE_COOKIES !== '1') throw wrong('MONAPP_SECURE_COOKIES=1 est nécessaire.');
  if (env.MONAPP_ROLLING === '1') throw wrong('ce réglage ne va pas avec MONAPP_ROLLING. Le proxy termine alors le HTTPS.');
  const { MONAPP_HTTPS_CERT_FILE: certFile, MONAPP_HTTPS_KEY_FILE: keyFile } = env;
  if (Boolean(certFile) !== Boolean(keyFile)) throw wrong('MONAPP_HTTPS_CERT_FILE et MONAPP_HTTPS_KEY_FILE vont ensemble.');
  const name = new URL(env.MONAPP_PUBLIC_ORIGIN).hostname.replace(/^\[|\]$/gu, '');
  return certFile ? { name, certFile, keyFile } : { name, ownFile: besideDatabase(dbPath, 'https.pem') };
}

/** Un certificat et sa clé, s’ils vont ensemble. */
function pair(cert, key) {
  const certificate = new X509Certificate(cert);
  if (!certificate.checkPrivateKey(createPrivateKey(key))) throw new Error('key mismatch');
  return { cert, key, certificate };
}

const names = (certificate, name) => (isIP(name) ? certificate.checkIP(name) : certificate.checkHost(name)) !== undefined;

async function makePair(name, now) {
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
  const draft = `${path}.nouveau`;
  await rm(draft, { force: true });
  const file = await open(draft, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    await file.chmod(0o600);
    await file.writeFile(key + cert);
    await file.sync();
  } finally { await file.close(); }
  await rename(draft, path);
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
    if (error.code === 'ENOENT') return null;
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
  if (given.certificate.validToDate - now < renewalDays * day) console.error(`Canevif HTTPS : le certificat fourni se termine le ${given.certificate.validToDate.toISOString().slice(0, 10)}.`);
  return given;
}

const versionOf = async paths => (await Promise.all(paths.map(async path => { const { mtimeMs, ino, size } = await stat(path); return `${mtimeMs}/${ino}/${size}`; }))).join();

/**
 * Prépare le HTTPS avant l’ouverture du port. Le certificat est relu ou renouvelé en cours de route, sans couper personne :
 * celui fabriqué ici 30 jours avant sa fin, celui de l’administrateur dès que ses fichiers changent.
 */
export async function prepareHttps(config, { now = Date.now, every = checkEvery } = {}) {
  const load = () => config.ownFile ? ownPair(config, now()) : givenPair(config, now());
  let current = await load();
  let seen = config.ownFile ? null : await versionOf([config.certFile, config.keyFile]);
  let timer;
  async function check(server) {
    if (!config.ownFile) {
      const version = await versionOf([config.certFile, config.keyFile]);
      if (version === seen) return;
      seen = version;
    }
    const next = await load();
    if (next.cert === current.cert) return;
    server.setSecureContext(options(next));
    current = next;
  }
  const options = ({ cert, key }) => ({ cert, key, minVersion: 'TLSv1.2' });
  return {
    check,
    createServer(handler) {
      // Une connexion qui n’achève pas son ouverture part au bout de dix secondes, au lieu de deux minutes.
      const server = createServer({ ...options(current), handshakeTimeout: 10_000, ALPNProtocols: ['http/1.1'] }, handler);
      timer = setInterval(() => void check(server).catch(error => console.error(error.message.startsWith('MONAPP_HTTPS') ? error.message : `Canevif HTTPS : ${error.code ?? error.name}`)), every).unref();
      server.once('close', () => clearInterval(timer));
      return server;
    },
  };
}
