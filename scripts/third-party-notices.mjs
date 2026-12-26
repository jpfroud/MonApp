/**
 * Écrit THIRD-PARTY-NOTICES.txt : ce que Canevif livre et qui garde sa propre licence, avec les textes à joindre.
 *   pnpm list --prod --depth Infinity --json | node scripts/third-party-notices.mjs
 * La construction de l’image le refait avec ses dépendances exactes. Un paquet sans texte de licence arrête tout.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const rule = '='.repeat(100);
const packages = new Map();
const text = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n').trim();
const named = /^(licen[cs]e|notice|copying)/iu;
// Le texte de ce paquet n’est pas dans son archive : il est joint au dépôt.
const kept = { '@bufbuild/protobuf': 'bufbuild-protobuf-1.10.1.txt' };
const site = ['public', 'dist'].find(folder => existsSync(join(folder, 'licenses')));
const notices = join(site, 'licenses');

function texts(name, path) {
  const files = ['.', 'cmaps', 'iccs', 'standard_fonts', 'wasm'].filter(folder => existsSync(join(path, folder)))
    .flatMap(folder => readdirSync(join(path, folder), { withFileTypes: true }).filter(entry => entry.isFile() && named.test(entry.name)).map(entry => join(path, folder, entry.name)));
  if (files.length) return files.map(text);
  if (kept[name]) return [text(join(notices, kept[name]))];
  const readme = readdirSync(path).find(file => /^readme/iu.test(file));
  const found = readme && /^#+\s*licen[cs]e\s*\n([\s\S]+)/imu.exec(text(join(path, readme)))?.[1].trim();
  if (!found || !/copyright/iu.test(found)) throw new Error(`Texte de licence introuvable : ${name}`);
  return [found];
}

(function inventory(dependencies = {}) {
  for (const [name, { version, path, dependencies: inner }] of Object.entries(dependencies)) {
    const key = `${name}@${version}`;
    if (!packages.has(key)) packages.set(key, { license: JSON.parse(readFileSync(join(path, 'package.json'), 'utf8')).license, texts: texts(name, path) });
    inventory(inner);
  }
})(JSON.parse(readFileSync(0, 'utf8'))[0].dependencies);

/** Un même texte ne s’écrit qu’une fois, sous le nom de tous les paquets qui le portent. */
const shared = new Map();
for (const [key, entry] of [...packages].sort(([left], [right]) => left < right ? -1 : 1)) {
  for (const body of entry.texts) shared.set(body, [...shared.get(body) ?? [], `${key} (${entry.license})`]);
}

const section = (title, body) => `${rule}\n${title}\n${rule}\n\n${body}`;
const assets = ['licenses', 'third-party'].flatMap(folder => readdirSync(join(site, folder)).sort().filter(name => !Object.values(kept).includes(name)).map(name => join(folder, name)));
const parts = [
  `CANEVIF — COMPOSANTS TIERS / THIRD-PARTY NOTICES

Canevif est placé dans le domaine public par The Unlicense (fichier LICENSE). Les composants ci-dessous gardent leur
propre licence, que The Unlicense ne remplace pas.
Canevif is dedicated to the public domain under The Unlicense (LICENSE file). The components below keep their own
license, which The Unlicense does not replace.

Images de base et services, avec leurs propres mentions / Base images and services, which carry their own notices:
- Node.js, dans l’image de Canevif / inside the Canevif image: /opt/canevif/licenses/NODE-LICENSE
  https://github.com/nodejs/node/blob/main/LICENSE
- Paquets Debian de l’image distroless / Debian packages of the distroless image: /usr/share/doc/*/copyright
  https://github.com/GoogleContainerTools/distroless (Apache-2.0)
- PostgreSQL 16, image séparée / separate image: quay.io/sclorg/postgresql-16-c10s
  PostgreSQL License, CentOS Stream packages
- LiveKit Server, image facultative du relais d’appels / optional call relay image: Apache-2.0
  https://github.com/livekit/livekit/blob/master/LICENSE

Présents dans le dépôt, absents de l’application livrée / In the repository, not in the shipped application:
- Spec Kit (.specify, skills speckit-*), MIT, Copyright GitHub, Inc.: .specify/LICENSE
- GStack (.claude/hooks/check-gstack.cjs), MIT, Copyright (c) 2026 Garry Tan: .claude/hooks/LICENSE
- OpenShift API (tests/kubernetes/route-openshift.yaml), Apache-2.0: https://github.com/openshift/api

Icônes, émojis et polices recopiés / Copied icons, emoji and fonts: ${assets.join(', ')}.`,
  ...assets.map(name => section(name, text(join(site, name)))),
  ...[...shared].map(([body, owners]) => section(owners.join('\n'), body)),
];
writeFileSync('THIRD-PARTY-NOTICES.txt', parts.join('\n\n') + '\n');
console.log(`${packages.size} paquets et ${assets.length} mentions jointes.`);
