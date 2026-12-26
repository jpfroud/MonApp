// Partagé par le bouton « Publier une préversion » et la surveillance quotidienne : même outil, même accord.
// EXC-02, docs/security/controls.md : la seule faille haute acceptée, tant que Debian ne la corrige pas et jusqu’à cette date comprise.
export const accepted = { id: 'CVE-2026-146838', name: 'libc6', version: '2.41-12+deb13u6', until: '2027-01-21' };
const same = { id: accepted.id, name: accepted.name, version: accepted.version };
/** Les accords écrits du propriétaire, docs/security/controls.md : chacun a ses images et sa date. */
export const accords = [
  { ...accepted, exception: 'EXC-02', covers: label => /^recette-canevif-[0-9a-f]{7}$/u.test(label) },
  { ...same, exception: 'EXC-06', until: '2027-03-24', covers: label => /^v?1\.0\.\d+$/u.test(label) },
];
export const trivy = 'aquasec/trivy@sha256:790fd66d1697395d8693d1acaa1ea702406a20f109b6fc7bac8db623eca6c06c'; // 0.76.1
