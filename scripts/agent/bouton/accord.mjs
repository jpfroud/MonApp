import { readFileSync } from 'node:fs';

// Partagé par le bouton « Publier une version » et la surveillance quotidienne : même outil, mêmes accords.
// La seule faille haute acceptée, tant que Debian ne la corrige pas et jusqu’à cette date comprise.
export const accepted = { id: 'CVE-2026-146838', name: 'libc6', version: '2.41-12+deb13u6', until: '2027-01-21' };
const same = { id: accepted.id, name: accepted.name, version: accepted.version };
const covered = JSON.parse(readFileSync(new URL('accord-base.json', import.meta.url), 'utf8'));
/** Les accords écrits du propriétaire, docs/security/controls.md : chacun a ses images et sa date. */
export const accords = [
  { ...accepted, exception: 'EXC-02', covers: label => /^recette-canevif-[0-9a-f]{7}$/u.test(label) },
  { ...same, exception: 'EXC-06', until: '2027-03-24', covers: label => /^v?1\.0\.\d+$/u.test(label) },
];
/**
 * EXC-07 : 17 failles du système de l’image PostgreSQL, et elles seules. À part des autres, pour ne jamais couvrir l’image de Canevif. La liste, accord-base.json, est recopiée :
 * étudier une faille de plus (failles-etudiees.json) ne l’accepte pas.
 */
export const accordBase = {
  exception: 'EXC-07', until: '2027-03-24', covers: label => /^1\.0\.\d+$/u.test(label),
  image: 'quay.io/sclorg/postgresql-16-c10s@sha256:def1cb88216122bcce23b276c45b826260cdd750c2670bf56555b0296f270d96',
  critical: ['CVE-2026-144304'],
  // Paquet, version, numéros des failles de 2026.
  flaws: covered.flatMap(([composant, version, ids]) => ids.map(id => ({ id: `CVE-2026-${id}`, composant, version }))),
};
export const trivy = 'aquasec/trivy@sha256:790fd66d1697395d8693d1acaa1ea702406a20f109b6fc7bac8db623eca6c06c'; // 0.76.1
