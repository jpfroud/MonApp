/**
 * Pendant une mise à jour, une page ouverte sous la version d’avant demande encore ses propres fichiers. Leur nom porte leur empreinte : ils ne
 * se confondent jamais avec ceux de cette version. Une copie du dossier `dist` d’avant, propre à ce pod, suffit donc (kubernetes/components/version-precedente).
 * Seuls ses fichiers `/assets/` se servent : ni son HTML, ni son service worker, qui rendraient l’ancienne application à une page neuve.
 */
import { statSync } from 'node:fs';
import { isAbsolute, resolve, sep } from 'node:path';

export function previousStaticRoot(folder) {
  if (!folder) return null;
  const root = isAbsolute(folder) ? resolve(folder) : null;
  // Un dossier annoncé et absent laisserait croire que les anciennes pages sont servies.
  if (!root || !statSync(resolve(root, 'assets'), { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('CANEVIF_PREVIOUS_STATIC must be the absolute path of the dist folder of the previous version.');
  }
  return root;
}

export function previousAsset(root, pathname) {
  const path = resolve(root, `.${pathname}`);
  return path.startsWith(`${resolve(root, 'assets')}${sep}`) ? path : null;
}
