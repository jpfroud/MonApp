// Les versions comme GitHub les donne, servies d’ici : la vraie, telle que son ZIP, et une fausse version suivante, pour -MettreAJour.
// Un seul fichier de la vraie change : mise-a-jour.ps1, dont l’adresse des fichiers est celle de ce poste ; et installer.ps1, à part.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { commandIn, fakePublication, towards } from '../../../tests/windows/fausse-publication.mjs';
import { docker } from './banc.mjs';

export async function publishHere({ files, folder, version, work }) {
  const publication = await fakePublication(), home = join(work, 'dossier personnel');
  const next = version.replace(/\d+$/u, patch => Number(patch) + 1);
  publication.clear();
  mkdirSync(home);
  const served = join(work, 'servie');
  cpSync(folder, served, { recursive: true });
  const updater = join(served, 'mise-a-jour.ps1');
  writeFileSync(updater, publication.script(readFileSync(updater, 'utf8')));
  // Sa somme suit : installer.ps1 compare chaque fichier à SHA256SUMS avant de lancer quoi que ce soit.
  const listed = join(served, 'SHA256SUMS');
  writeFileSync(listed, readFileSync(listed, 'utf8').replace(/^[0-9a-f]{64}(?= {2}mise-a-jour\.ps1$)/mu, () => createHash('sha256').update(readFileSync(updater)).digest('hex')));
  publication.publish(version, '2026-01-01T10:00:00Z', served);
  publication.latest = version;
  publication.files[`v${version}/installer.ps1`] = towards(readFileSync(join(files, 'installer.ps1'), 'utf8'), publication.base, home);
  const command = commandIn(readFileSync(join(files, 'GUIDE.md'), 'utf8'));
  if (!command) throw new Error('Le guide n’a pas de commande à coller.');
  const sums = `v${version}/SHA256SUMS.txt`, right = publication.files[sums];
  return {
    /** PAR=mettre-a-jour : la version plus ancienne se met à jour par son propre -MettreAJour, à partir de la 1.0.0. Elle décompresse à côté d’elle. */
    own(older, script) {
      const own = join(older, 'mise-a-jour.ps1');
      writeFileSync(own, publication.script(readFileSync(own, 'utf8')));
      return { args: [join(older, script), '-MettreAJour'], placed: join(older, '..', `canevif-${version}`), refusal: 'sa somme diffère' };
    },
    next, home, close: publication.close,
    /** Où la commande décompresse. */
    placed: join(home, 'Canevif', `canevif-${version}`),
    command: command.replace('https://github.com', publication.base),
    /** Une somme publiée qui n’est pas celle du ZIP. */
    spoil(wrong) { publication.files[sums] = wrong ? right.replace(/^./u, digit => (digit === '0' ? '1' : '0')) : right; },
    /** La même version sous un autre numéro, image comprise, publiée après elle. */
    publishNext() {
      const after = join(work, 'suivante'), commit = '1'.repeat(40), image = join(work, 'image-suivante');
      cpSync(served, after, { recursive: true });
      mkdirSync(image);
      writeFileSync(join(image, 'Dockerfile'), `FROM canevif:${version}\nLABEL org.opencontainers.image.revision=${commit}\n`);
      docker('build', '-q', '-t', `canevif:${next}`, image);
      docker('save', '-o', join(after, 'canevif-linux-amd64.tar'), `canevif:${next}`);
      const digest = createHash('sha256').update(readFileSync(join(after, 'canevif-linux-amd64.tar'))).digest('hex');
      writeFileSync(join(after, 'SHA256SUMS'), readFileSync(join(after, 'SHA256SUMS'), 'utf8').replace(/^[0-9a-f]{64}(?= {2}canevif-linux-amd64\.tar$)/mu, digest));
      for (const name of ['canevif.ps1', 'canevif-kubernetes.ps1']) writeFileSync(join(after, name), readFileSync(join(after, name), 'utf8').replace(/\$commit = '[0-9a-f]{40}'/u, `$commit = '${commit}'`).replaceAll(version, next));
      publication.publish(next, '2026-01-02T10:00:00Z', after);
    },
  };
}
