/**
 * Fabrique une seule fois les mots de passe et le certificat de la base, et ne donne à chacun que les siens. L’image de PostgreSQL n’a pas openssl : celle de Canevif le fait.
 *   node server/postgres/first-keys.mjs           pour compose.yaml : des fichiers, dans des volumes ;
 *   node server/postgres/first-keys.mjs cluster   pour le Job canevif-cles : des Secrets. Sur OpenShift, le certificat vient du cluster.
 * Aucune valeur ne va au journal ni en argument.
 */
import { createPrivateKey, randomBytes, webcrypto, X509Certificate } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { makePair } from '../https.mjs';

const day = 86_400_000;
const password = () => randomBytes(32).toString('hex');
const algorithm = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };

/** Une autorité qui ne signe que ce certificat, valable dix ans, et dont la clé n’est écrite nulle part. */
export async function databaseCertificate(host, now = Date.now()) {
  await import('reflect-metadata');
  const x509 = await import('@peculiar/x509');
  x509.cryptoProvider.set(webcrypto);
  const serial = () => { const bytes = randomBytes(16); bytes[0] = (bytes[0] & 0x7f) | 0x40; return bytes.toString('hex'); };
  const [authority, server] = await Promise.all([0, 1].map(() => webcrypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])));
  const life = { notBefore: new Date(now - day), notAfter: new Date(now + 3650 * day), signingAlgorithm: algorithm };
  const ca = await x509.X509CertificateGenerator.createSelfSigned({
    ...life, serialNumber: serial(), name: 'CN=Canevif local', keys: authority,
    extensions: [new x509.BasicConstraintsExtension(true, 0, true), new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign, true), await x509.SubjectKeyIdentifierExtension.create(authority.publicKey)],
  });
  const certificate = await x509.X509CertificateGenerator.create({
    ...life, serialNumber: serial(), subject: 'CN=PostgreSQL de Canevif', issuer: ca.subject, publicKey: server.publicKey, signingKey: authority.privateKey,
    extensions: [new x509.BasicConstraintsExtension(false, undefined, true), new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true),
      new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth]), new x509.SubjectAlternativeNameExtension([{ type: 'dns', value: host }]),
      await x509.AuthorityKeyIdentifierExtension.create(authority.publicKey), await x509.SubjectKeyIdentifierExtension.create(server.publicKey)],
  });
  const key = createPrivateKey({ key: Buffer.from(await webcrypto.subtle.exportKey('pkcs8', server.privateKey)), format: 'der', type: 'pkcs8' });
  return { ca: `${ca.toString('pem')}\n`, cert: `${certificate.toString('pem')}\n`, key: key.export({ type: 'pkcs8', format: 'pem' }) };
}

/** PostgreSQL vient de CentOS 10, qui demande un processeur x86-64-v3 : Intel depuis 2013 environ, AMD depuis 2015. Rend ce qui manque. */
export const missingFromProcessor = cpuinfo => {
  const flags = new Set(cpuinfo.match(/^flags\s*:(.*)$/mu)?.[1].trim().split(/\s+/u));
  return ['avx2', 'bmi1', 'bmi2', 'f16c', 'fma', 'abm', 'movbe'].filter(flag => !flags.has(flag));
};

export async function inVolumes(root, { cpuinfo = readFileSync('/proc/cpuinfo', 'utf8'), now = Date.now() } = {}) {
  // Avant que la nouvelle base ouvre les données. Compose a déjà arrêté l’ancienne version : la relancer suffit. Sur un cluster, ce pod peut être sur une autre machine : là, c’est PostgreSQL qui le dit.
  const missing = missingFromProcessor(cpuinfo);
  if (missing.length) throw new Error(`Le processeur, ou la machine virtuelle, ne convient pas à cette version de PostgreSQL : il manque ${missing.join(', ')}. Les données n’ont pas changé : reprendre la version précédente de Canevif.`);
  const at = (...names) => join(root, ...names);
  chmodSync(at('sauvegardes'), 0o2770); // Le compte de PostgreSQL y écrit par son groupe ; le volume naît réservé à root.
  // Un retour à l’ancienne version, ou un passage interrompu, laisse ici des volumes à ne plus servir.
  if (['.retour', '.copie-en-cours'].some(mark => existsSync(at('service', mark)))) throw new Error('Ces volumes viennent d’un passage défait ou interrompu : les effacer soi-même, puis lancer scripts/passage-ancien-nom.sh docker passer.');
  const whole = path => existsSync(path) && statSync(path).size > 0;
  // Une installation coupée au milieu a laissé des fichiers en lecture seule, et ce root n’a aucun privilège : remplacer, jamais rouvrir.
  const put = (path, content) => { const draft = `${path}.neuf`; rmSync(draft, { force: true }); writeFileSync(draft, content, { mode: 0o600 }); chmodSync(draft, 0o440); renameSync(draft, path); };
  const together = 'Les trois volumes de clés vont ensemble : docs/operations/postgresql.md, « Refaire les mots de passe et le certificat ». Les données n’ont pas changé.';
  if (whole(at('service', 'ca.crt'))) {
    for (const [name, path] of [['postgres-cles', at('base', 'accounts', 'owner-password')], ['schema-cles', at('schema', 'owner-password')]]) {
      if (!whole(path)) throw new Error(`Le volume ${name} est vide ou nouveau, alors que Canevif a encore ses clés. ${together}`);
    }
    // Fabriqué un jour où l’horloge avançait, ou il y a dix ans : personne n’accepterait ce certificat. Les mots de passe restent.
    const kept = new X509Certificate(readFileSync(at('base', 'tls', 'tls.crt')));
    const ends = [kept.validFromDate, kept.validToDate];
    if (ends[0] <= now && now < ends[1]) return;
    const { ca, cert, key } = await databaseCertificate('postgres', now);
    put(at('base', 'tls', 'tls.key'), key);
    put(at('schema', 'ca.crt'), ca);
    put(at('service', 'ca.crt'), ca);
    put(at('base', 'tls', 'tls.crt'), cert); // En dernier : coupé avant, l’ancien, toujours refusé, fait tout recommencer.
    console.log(`Le certificat de la base valait du ${ends.map(end => end.toISOString().slice(0, 10)).join(' au ')} : il est refait. Si PostgreSQL tournait déjà, le redémarrer, puis Canevif.`); // hors traduction : journal, lu par l’exploitation
    return;
  }
  // La base a déjà ses clés, pas Canevif : ses petits volumes portent encore l’ancien nom. En fabriquer d’autres le couperait de sa base.
  if (existsSync(at('schema', 'ca.crt'))) throw new Error(`Une installation à l’ancien nom est là : lancer scripts/passage-ancien-nom.sh docker passer. Sinon, le volume canevif-cles a été effacé. ${together}`);
  const [owner, service, { ca, cert, key }] = [password(), password(), await databaseCertificate('postgres', now)];
  for (const name of ['tls', 'accounts']) { mkdirSync(at('base', name), { recursive: true }); chmodSync(at('base', name), 0o750); }
  put(at('base', 'tls', 'tls.key'), key);
  put(at('base', 'tls', 'tls.crt'), cert);
  put(at('base', 'accounts', 'owner-password'), owner);
  put(at('base', 'accounts', 'service-password'), service);
  put(at('service', 'service-password'), service);
  put(at('schema', 'owner-password'), owner);
  // Ces deux-là en dernier : leur présence dit que tout est en place.
  put(at('schema', 'ca.crt'), ca);
  put(at('service', 'ca.crt'), ca);
}

/** Chaque Secret se crée d’un seul geste, ou reste celui qui existait : le compte du Job peut en créer un, jamais en lire un. */
export async function inCluster(env, { account = '/var/run/secrets/kubernetes.io/serviceaccount', api = 'https://kubernetes.default.svc', say = console.log, patience = 2000 } = {}) {
  const space = env.CANEVIF_PROJET;
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/u.test(space ?? '')) throw new Error('CANEVIF_PROJET doit nommer l’espace de ce Job.');
  const authority = readFileSync(join(account, 'ca.crt'));
  const send = body => new Promise((resolve, reject) => {
    const asked = request(`${api}/api/v1/namespaces/${space}/secrets`, { method: 'POST', ca: authority, timeout: 20_000,
      headers: { Authorization: `Bearer ${readFileSync(join(account, 'token'), 'utf8').trim()}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
    answer => { answer.resume(); answer.once('end', () => resolve(answer.statusCode)); answer.once('error', reject); });
    asked.once('timeout', () => asked.destroy(new Error('sans réponse')));
    asked.once('error', reject);
    asked.end(body);
  });
  const put = async (name, type, values) => {
    const body = JSON.stringify({ apiVersion: 'v1', kind: 'Secret', type, metadata: { name, labels: { 'app.kubernetes.io/name': 'canevif-cles' } },
      data: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Buffer.from(value).toString('base64')])) });
    for (let turn = 1; ; turn++) {
      const status = await send(body).catch(error => error.code ?? 'sans réponse');
      if (status === 201) return say(`Secret ${name} créé.`); // hors traduction : journal du Job, lu par l’exploitation
      if (status === 409) return say(`Secret ${name} déjà là : gardé.`); // hors traduction : journal du Job, lu par l’exploitation
      // Le réseau d’un pod neuf met parfois quelques secondes à s’ouvrir.
      if (turn === 6 || (typeof status === 'number' && status < 500 && status !== 429)) throw new Error(`Secret ${name} refusé par le cluster : ${status}.`);
      await pause(patience * turn);
    }
  };
  await put('canevif-base', 'Opaque', { 'owner-password': password(), 'service-password': password(), 'backup-password': password() });
  if (env.CANEVIF_CERTIFICAT !== 'cluster') {
    const { ca, cert, key } = await databaseCertificate(`canevif-postgres.${space}.svc`);
    await put('canevif-postgres-tls', 'kubernetes.io/tls', { 'tls.crt': cert, 'tls.key': key, 'ca.crt': ca });
  }
  if (env.CANEVIF_HTTPS_NOM) { // Docker Desktop à plusieurs pods : ils servent tous le même certificat, que le navigateur ne connaît pas.
    const { cert, key } = await makePair(env.CANEVIF_HTTPS_NOM, Date.now());
    await put('canevif-https', 'kubernetes.io/tls', { 'tls.crt': cert, 'tls.key': key });
  }
  await put('canevif-cles', 'Opaque', { current: password() }); // Clés communes à plusieurs pods : docs/operations/plusieurs-pods.md.
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await (process.argv[2] === 'cluster' ? inCluster(process.env) : inVolumes('/cles')); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
