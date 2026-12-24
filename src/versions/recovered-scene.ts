import { nativeGridAreasFromObjects } from '../../server/board-native-grid-areas.mjs';
import { rotatedShapeBounds } from '../../server/shape-rotation.mjs';
import { detachVideoAttachment } from '../../server/validation.mjs';
import { detachExternalLinks, type ClipboardScene } from '../clipboard.ts';
import { frameContentSelection } from '../frame-layout.ts';
import { isGridArea } from '../grid-area.ts';
import type { VersionContent } from './read-version.ts';
import { t } from '../i18n/text.ts';

export const recoveryLimit = 200;

export type RecoveredScene = {
  scene: ClipboardScene;
  w: number;
  h: number;
  /** Ce que la copie ne reprend pas, en phrases prêtes à afficher. */
  losses: string[];
};

/** Objets choisis dans une version, avec le contenu des zones, prêts à être posés comme une copie indépendante. */
export function recoveredScene(content: VersionContent, ids: readonly string[]): RecoveredScene {
  const objects = frameContentSelection(content.objects, ids);
  if (!objects.length) throw new Error(t('Sélectionnez au moins un objet de la version.'));
  if (objects.length > recoveryLimit) {
    throw new Error(t('Récupérez au plus {recoveryLimit} objets à la fois : la sélection en compte {count}, contenu des zones compris.', { recoveryLimit, count: objects.length }));
  }
  const byId = new Map(content.objects.map(object => [object.id, object]));
  const included = new Set(objects.map(({ id }) => id));
  const kept = ({ objectId }: { objectId: string }) => included.has(objectId);
  // Le fichier d’une vidéo a pu être retiré du tableau depuis cette version.
  const detached = detachExternalLinks(objects, id => byId.get(id)).map(detachVideoAttachment);
  const gridAreas = detached.some(isGridArea) ? nativeGridAreasFromObjects(detached) : [];
  const areas = detached.map(object => rotatedShapeBounds(object));
  const span = (axis: 'x' | 'y', size: 'w' | 'h') =>
    Math.max(...areas.map(area => area[axis] + area[size])) - Math.min(...areas.map(area => area[axis]));
  return {
    scene: { objects: detached, textFormats: (content.textFormats ?? []).filter(kept), ...(gridAreas.length && { gridAreas }) },
    w: span('x', 'w'), h: span('y', 'h'),
    losses: [
      ...(content.tableFields?.some(kept) || content.tableTextFormats?.some(kept)
        ? [t('Les tableaux reviennent avec leur texte, sans types de colonnes ni mise en forme des cellules.')] : []),
      ...(objects.some(object => object.type === 'card') ? [t('Les cartes reviennent sans leur responsable.')] : []),
      ...(objects.some(object => object.type === 'video' && object.attachmentId) ? [t('Les fichiers et les vidéos reviennent sans leur contenu.')] : []),
    ],
  };
}
