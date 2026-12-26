// Compare package.json et pnpm-lock.yaml avant et après une mise à jour, sans croire le titre ni le texte de la PR.
// Rend les raisons de refuser la fusion automatique : une liste vide veut dire « uniquement des correctifs x.y.Z, aucun paquet réservé ».
import { isDeepStrictEqual } from 'node:util';

/** Restent à une personne, avec tout ce dont ils dépendent : tout ce que le serveur exécute, les appels, et les outils qui jugent ou construisent. Un essai vérifie que rien n’est oublié de `server/`. */
export const reserved = {
  jose: 'authentification', 'openid-client': 'authentification', '@peculiar/x509': 'chiffrement', 'reflect-metadata': 'chiffrement', pg: 'base de données',
  ws: 'liaisons en direct', fflate: 'archives ouvertes par le serveur',
  // Notre serveur filtre les paramètres que ce client envoie : 2.26.3 en ajoute un, et la reconnexion à un appel serait refusée.
  'livekit-client': 'appels',
  // Un outil d’essai ou de construction piégé rendrait verte la CI qui le juge.
  '@playwright/test': 'essais', '@axe-core/playwright': 'essais', typescript: 'essais', vite: 'construction', '@vitejs/plugin-react': 'construction',
};
const exact = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;
const nameOf = key => key.slice(0, key.indexOf('@', 1)), versionOf = key => key.slice(key.indexOf('@', 1) + 1).split('(')[0];
/** Le verrou d’avant, où chaque paquet mis à jour prend sa nouvelle version, et rien d’autre : il doit être exactement celui d’après. */
function moved(lock, raised) {
  const text = value => value.replace(/((?:@[\w.-]+\/)?[\w.-]+)@(\d[\w.+-]*)(?=[()]|$)/gu, (found, name, version) => (raised.get(name)?.from === version ? `${name}@${raised.get(name).to}` : found));
  const link = (name, value) => {
    const [version] = value.split('('), change = raised.get(name);
    return change?.from === version ? change.to + text(value.slice(version.length)) : text(value);
  };
  const map = (object, change) => Object.fromEntries(Object.entries(object).map(([key, value]) => change(key, value)));
  const links = object => map(object, (name, value) => [name, link(name, value)]);
  const inside = entry => map(entry, (key, value) => [key, ['dependencies', 'optionalDependencies'].includes(key) ? links(value) : value]);
  return {
    importers: map(lock.importers, (path, kinds) => [path, map(kinds, (kind, list) => [kind, map(list, (name, { specifier, version, ...rest }) => [name, { ...rest, specifier: link(name, specifier), version: link(name, version) }])])]),
    snapshots: map(lock.snapshots, (key, entry) => [text(key), inside(entry)]),
    packages: map(lock.packages, (key, entry) => [text(key), entry]),
  };
}
function closure(lock, roots) {
  const found = new Set(), queue = Object.keys(lock.snapshots).filter(key => roots.includes(nameOf(key)));
  while (queue.length) {
    const key = queue.pop();
    if (found.has(key)) continue;
    found.add(key);
    const { dependencies = {}, optionalDependencies = {} } = lock.snapshots[key] ?? {};
    for (const [name, version] of Object.entries({ ...dependencies, ...optionalDependencies })) queue.push(Object.hasOwn(lock.snapshots, `${name}@${version}`) ? `${name}@${version}` : version);
  }
  return new Set([...found].map(nameOf));
}

export function refusals(before, after) {
  const reasons = [], refuse = reason => { if (!reasons.includes(reason)) reasons.push(reason); };
  const kinds = ['dependencies', 'devDependencies'];
  const rest = manifest => Object.fromEntries(Object.entries(manifest).filter(([key]) => !kinds.includes(key)));
  if (!isDeepStrictEqual(rest(before.manifest), rest(after.manifest))) refuse('package.json change ailleurs que dans les versions');
  const raise = (name, from, to) => {
    const [old, next] = [exact.exec(from), exact.exec(to)];
    if (!old || !next) return refuse(`${name} : version inhabituelle`);
    if (old[1] !== next[1]) return refuse(`${name} : version majeure`);
    if (old[2] !== next[2]) return refuse(`${name} : version mineure`);
    if (old[1] === '0' && old[2] === '0') return refuse(`${name} : 0.0.x, tout peut changer`);
    if (Number(next[3]) <= Number(old[3])) refuse(`${name} : la version n’avance pas`);
  };
  for (const kind of kinds) {
    const [old, next] = [before.manifest[kind] ?? {}, after.manifest[kind] ?? {}];
    if (!isDeepStrictEqual(Object.keys(old).sort(), Object.keys(next).sort())) refuse('un paquet est ajouté ou retiré de package.json');
    for (const [name, version] of Object.entries(next)) {
      if (old[name] !== undefined && old[name] !== version) raise(name, old[name], version);
      const locked = after.lock.importers?.['.']?.[kind]?.[name];
      if (locked?.specifier !== version || String(locked?.version).split('(')[0] !== version) refuse(`${name} : le verrou ne suit pas package.json`);
    }
  }
  const [old, next] = [before.lock, after.lock];
  const sections = ['importers', 'packages', 'snapshots'];
  if (!sections.every(section => old[section] && next[section])) return [...reasons, 'verrou incomplet'];
  if (!isDeepStrictEqual(Object.keys(old.importers), ['.']) || !isDeepStrictEqual(Object.keys(next.importers), ['.'])) refuse('le verrou décrit un autre projet');
  const settings = lock => Object.fromEntries(Object.entries(lock).filter(([key]) => !sections.includes(key)));
  if (!isDeepStrictEqual(settings(old), settings(next))) refuse('les réglages du verrou changent');

  // Chaque paquet du verrou, dépendances des dépendances comprises.
  const versions = lock => Object.keys(lock.packages).reduce((all, key) => all.set(nameOf(key), [...all.get(nameOf(key)) ?? [], versionOf(key)]), new Map());
  const [was, is] = [versions(old), versions(next)], changed = new Set(), raised = new Map();
  for (const name of new Set([...was.keys(), ...is.keys()])) {
    const gone = (was.get(name) ?? []).filter(version => !is.get(name)?.includes(version)), come = (is.get(name) ?? []).filter(version => !was.get(name)?.includes(version));
    if (!gone.length && !come.length) continue;
    changed.add(name);
    if (!was.has(name)) refuse(`${name} : paquet nouveau`);
    else if (!is.has(name)) refuse(`${name} : paquet retiré`);
    else if (gone.length !== 1 || come.length !== 1) refuse(`${name} : plusieurs versions changent`);
    else { raise(name, gone[0], come[0]); raised.set(name, { from: gone[0], to: come[0] }); }
  }
  if (!changed.size) refuse('aucun paquet ne change');
  for (const [key, entry] of Object.entries(next.packages)) {
    if (!isDeepStrictEqual(Object.keys(entry.resolution ?? {}), ['integrity']) || !/^sha512-[A-Za-z0-9+/]{86}==$/u.test(entry.resolution.integrity)) refuse(`${nameOf(key)} : origine inhabituelle`);
    if (old.packages[key] && !isDeepStrictEqual(old.packages[key], entry)) refuse(`${nameOf(key)} : même version, autre contenu`);
  }
  const plain = ({ importers, snapshots, packages }) => ({ importers, snapshots, packages: Object.fromEntries(Object.entries(packages).map(([key, { resolution, ...entry }]) => [key, entry])) });
  if (!isDeepStrictEqual(plain(moved(old, raised)), plain(next))) refuse('les liens entre paquets changent');
  const locked = key => new Set([...Object.keys(key.snapshots)].map(item => item.split('(')[0]));
  if (!isDeepStrictEqual([...locked(next)].sort(), Object.keys(next.packages).sort())) refuse('le verrou se contredit');

  const roots = Object.keys(reserved);
  // Un paquet réservé renommé ou retiré viderait cette protection sans bruit.
  for (const root of roots) if (!is.has(root)) refuse(`${root} : paquet réservé introuvable`);
  const kept = new Set([...closure(old, roots), ...closure(next, roots)]);
  for (const name of changed) if (kept.has(name)) refuse(`${name} : réservé à une personne`);
  return reasons;
}
/** Tous les paquets dont la version change, dépendances des dépendances comprises : [nom, nouvelle version]. */
export const arrivals = (before, after) => Object.keys(after.lock.packages).filter(key => !before.lock.packages[key]).map(key => [nameOf(key), versionOf(key)]);
/** « nom ancienne → nouvelle », pour le message du commit. */
export const changes = (before, after) => ['dependencies', 'devDependencies'].flatMap(kind => Object.entries(after.manifest[kind] ?? {})
  .filter(([name, version]) => before.manifest[kind]?.[name] !== version).map(([name, version]) => `${name} ${before.manifest[kind]?.[name]} → ${version}`));
