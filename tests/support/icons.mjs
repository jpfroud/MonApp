import { pictogramPalette, pictogramPrefix } from '../../server/icons/color.mjs';
import { iconPaths } from '../../server/icons/library.mjs';
import { encodeIcon } from '../../server/icons/png.mjs';
import { pictogramIdsByMask } from '../../server/pictogram-masks.mjs';

const firstMasks = new Map(Array.from(pictogramIdsByMask, ([mask, id]) => [id, mask]));
/** Les 81 premières icônes, que des tableaux contiennent déjà. */
export const firstIds = [...firstMasks.keys()];
export const firstIcon = (id, color) => pictogramPrefix + pictogramPalette(color) + firstMasks.get(id);
/** Une icône de la bibliothèque, telle que le panneau la pose. */
export const libraryIcon = (id, color) => encodeIcon(id, iconPaths.get(id), color);
