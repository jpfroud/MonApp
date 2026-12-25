// Les versions comme GitHub les donne, servies d’ici : la vraie, telle que son ZIP, et une fausse version suivante, pour -MettreAJour.
// Un seul fichier de la vraie change : mise-a-jour.ps1, dont l’adresse des fichiers est celle de ce poste.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { commandIn, fakePublication, towards } from '../../../tests/windows/fausse-publication.mjs';
import { docker } from './banc.mjs';

const next = '1111111';
export async function publishHere({ files, folder, older, version, work }) {
  const publication = await fakePublication(), home = join(work, 'dossier personnel');
  publication.clear([older, version, next]);
  mkdirSync(home);
  const served = join(work, 'servie');
  cpSync(folder, served, { recursive: true });
  const updater = join(served, 'mise-a-jour.ps1');
  writeFileSync(updater, publication.script(readFileSync(updater, 'utf8')));
  publication.publish(version, '2026-01-01T10:00:00Z', served);
  const command = commandIn(readFileSync(join(files, 'GUIDE-ESSAI-BASCULE.md'), 'utf8'));
  if (!command) throw new Error('Le guide n’a pas de commande à coller.');
  const sums = `recette-canevif-${version}/SHA256-TELECHARGEMENTS.txt`, right = publication.files[sums];
  return {
    next, home, close: publication.close,
    /** Où la commande décompresse. */
    placed: join(home, 'Canevif', `canevif-${version}`),
    command: towards(command, publication, version, home),
    /** Une somme publiée qui n’est pas celle du ZIP. */
    spoil(wrong) { publication.files[sums] = wrong ? right.replace(/^./u, digit => (digit === '0' ? '1' : '0')) : right; },
    /** La même version sous un autre numéro, image comprise, publiée après elle. */
    publishNext() {
      const after = join(work, 'suivante'), commit = next.padEnd(40, '0'), image = join(work, 'image-suivante');
      cpSync(served, after, { recursive: true });
      mkdirSync(image);
      writeFileSync(join(image, 'Dockerfile'), `FROM canevif:recette-${version}\nLABEL org.opencontainers.image.revision=${commit}\n`);
      docker('build', '-q', '-t', `canevif:recette-${next}`, image);
      docker('save', '-o', join(after, 'canevif-linux-amd64.tar'), `canevif:recette-${next}`);
      const digest = createHash('sha256').update(readFileSync(join(after, 'canevif-linux-amd64.tar'))).digest('hex');
      writeFileSync(join(after, 'SHA256SUMS'), readFileSync(join(after, 'SHA256SUMS'), 'utf8').replace(/^[0-9a-f]{64}(?= {2}canevif-linux-amd64\.tar$)/mu, digest));
      for (const name of ['canevif.ps1', 'canevif-kubernetes.ps1']) writeFileSync(join(after, name), readFileSync(join(after, name), 'utf8').replace(/\$commit = '[0-9a-f]{40}'/u, `$commit = '${commit}'`).replaceAll(`'${version}'`, `'${next}'`).replaceAll(`recette-${version}`, `recette-${next}`));
      publication.publish(next, '2026-01-02T10:00:00Z', after);
    },
  };
}
