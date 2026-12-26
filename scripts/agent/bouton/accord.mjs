// Partagé par le bouton « Publier une version » et la surveillance quotidienne : même outil, mêmes accords.
// La seule faille haute acceptée, tant que Debian ne la corrige pas et jusqu’à cette date comprise.
export const accepted = { id: 'CVE-2026-146838', name: 'libc6', version: '2.41-12+deb13u6', until: '2027-01-21' };
const same = { id: accepted.id, name: accepted.name, version: accepted.version };
/** Les accords écrits du propriétaire, docs/security/controls.md : chacun a ses images et sa date. */
export const accords = [
  { ...accepted, exception: 'EXC-02', covers: label => /^recette-canevif-[0-9a-f]{7}$/u.test(label) },
  { ...same, exception: 'EXC-06', until: '2027-03-24', covers: label => /^v?1\.0\.\d+$/u.test(label) },
];
/**
 * EXC-07 : 17 failles du système de l’image PostgreSQL, et elles seules. À part des autres, pour ne jamais couvrir l’image de Canevif. La liste est recopiée :
 * étudier une faille de plus (failles-etudiees.json) ne l’accepte pas.
 */
export const accordBase = {
  exception: 'EXC-07', until: '2027-03-24', covers: label => /^1\.0\.\d+$/u.test(label),
  image: 'quay.io/sclorg/postgresql-16-c10s@sha256:def1cb88216122bcce23b276c45b826260cdd750c2670bf56555b0296f270d96',
  critical: ['CVE-2026-144304'],
  flaws: [
    ['cryptsetup', '2.8.8-1.el10', ['154195', '154197']],
    ['dbus', '1.14.10-6.el10', ['143951']],
    ['expat', '2.7.3-4.el10', ['76641']],
    ['krb5', '1.22.3-1.el10', ['137717', '144713', '144715']],
    ['libcap', '2.69-7.el10', ['4878']],
    ['pcre2', '10.44-1.4.el10', ['103111', '86145', '89161']],
    ['python-pip', '23.3.2-11.el10', ['136440', '144304']],
    ['sqlite', '3.46.1-7.el10', ['154739', '154740']],
    ['vim', '9.1.083-26.el10', ['154491']],
    ['zstd', '1.5.5-9.el10', ['124851']],
  ].flatMap(([composant, version, ids]) => ids.map(id => ({ id: `CVE-2026-${id}`, composant, version }))),
};
export const trivy = 'aquasec/trivy@sha256:790fd66d1697395d8693d1acaa1ea702406a20f109b6fc7bac8db623eca6c06c'; // 0.76.1
