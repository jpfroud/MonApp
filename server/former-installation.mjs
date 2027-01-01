/** Ne pas servir à côté d’une installation à l’ancien nom : les deux écriraient dans la même base, ou celle-ci servirait une copie périmée. À retirer quand plus aucune installation ne le porte. */
import { lookup } from 'node:dns/promises';
import { formerServices } from './former-name.mjs';

/** Seulement dans un cluster, qui donne CANEVIF_PROJET. Par le nom, pas par une connexion : la règle réseau de l’ancienne base la couperait. */
export async function refuseFormerInstallation(project = process.env.CANEVIF_PROJET, resolve = lookup) {
  if (!project) return;
  for (const name of formerServices) {
    const known = await resolve(`${name}.${project}.svc`).then(() => true, async error => {
      if (error.code === 'ENOTFOUND') return false;
      // Le nom absent est aussi demandé hors du cluster, dont le DNS peut être muet. Un nom que tout cluster connaît dit si le sien répond : l’absence est alors sûre.
      if (error.code === 'EAI_AGAIN' && await resolve('kubernetes.default.svc').then(() => true, () => false)) return false;
      throw error;
    });
    if (known) throw new Error(`An installation with the former name (Service ${name}) is still in this project: run scripts/passage-ancien-nom.sh, which takes over its data.`);
  }
}
