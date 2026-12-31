import { readFileSync } from 'node:fs';

// Partagé par le bouton « Publier une version » et la surveillance quotidienne : même outil, mêmes accords.
// La seule faille haute acceptée, tant que Debian ne la corrige pas et jusqu’à cette date comprise.
export const accepted = { id: 'CVE-2026-146838', name: 'libc6', version: '2.41-12+deb13u6', until: '2027-01-21' };
const same = { id: accepted.id, name: accepted.name, version: accepted.version };
// Paquet, version, numéros des failles de 2026.
const listed = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')).flatMap(([composant, version, ids]) => ids.map(id => ({ id: `CVE-2026-${id}`, composant, version })));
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
  flaws: listed('accord-base.json'),
};
/** EXC-08 : une seule faille de plus, `vim`, même image et mêmes versions. Écrite à part : EXC-07 reste à ses 17. */
export const accordVim = { ...accordBase, exception: 'EXC-08', critical: [], flaws: [{ id: 'CVE-2026-155333', composant: 'vim', version: '9.1.083-26.el10' }] };
/** EXC-09 : une autre faille de `vim`, elle seule, aux mêmes conditions. */
export const accordVi = { ...accordVim, exception: 'EXC-09', flaws: [{ id: 'CVE-2026-160591', composant: 'vim', version: '9.1.083-26.el10' }] };
/** EXC-10 : une faille de `sqlite`, elle seule, aux mêmes conditions. La même bibliothèque dans Node, image de Canevif, a son accord à part, EXC-11, qu’aucun outil n’a à connaître. La faille est dans accord-fts.json. */
export const accordFts = { ...accordVim, exception: 'EXC-10', flaws: listed('accord-fts.json') };
export const accordsBase = [accordBase, accordVim, accordVi, accordFts];
export const trivy = 'aquasec/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36'; // 0.77.0
