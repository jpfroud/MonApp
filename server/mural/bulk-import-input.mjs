import { boardBackgroundInput } from '../board-appearance.mjs';
import { normalizeImportedObjects } from '../board-batch-import-plan.mjs';
import { nativeRichTextImportScene } from '../board-native-rich-text.mjs';
import { boardTagsInput } from '../board-tags.mjs';
import { identifier, invalid, nameText, requireRecord } from '../validation.mjs';
import { phrase } from '../phrase.mjs';

export const muralPlanBodyLimit = 2 * 1024 * 1024;
/** Au-delà de 8 Mio, un tableau ne s’ouvre plus. */
export const muralBoardBodyLimit = 7 * 1024 * 1024;
const muralLimit = 2000;
const sceneKeys = new Set(['objects', 'textFormats', 'background', 'stickyTags']);

function only(value, keys) {
  const record = requireRecord(value);
  if (Object.keys(record).some(key => !keys.includes(key))) throw invalid('Demande d’import invalide.');
  return record;
}

function muralInput(value) {
  const { id, updatedOn } = value;
  if (typeof id !== 'string' || !id || id.length > 300) throw invalid('Identifiant de tableau Mural invalide.');
  if (updatedOn !== undefined && !Number.isFinite(updatedOn) && !(typeof updatedOn === 'string' && updatedOn.length <= 100)) throw invalid('Date de tableau Mural invalide.');
  return { id, updatedOn };
}

export function muralPlanInput(input) {
  const { murals } = only(input, ['murals']);
  if (!Array.isArray(murals) || murals.length > muralLimit) throw invalid(phrase('Un essai porte sur {max} tableaux au plus.', { max: muralLimit }));
  return murals.map(value => {
    const mural = only(value, ['id', 'updatedOn', 'emails']);
    const { emails } = mural;
    if (!Array.isArray(emails) || emails.length > 10 || emails.some(email => typeof email !== 'string' || email.length > 254)) {
      throw invalid('Adresses de propriétaire invalides.');
    }
    return { ...muralInput(mural), emails: emails.map(email => email.trim().toLowerCase()) };
  });
}

export function muralBoardInput(input) {
  const { passId, mural, ownerId, spaceId, spaceAccess, name, scene: rawScene } = only(input, ['passId', 'mural', 'ownerId', 'spaceId', 'spaceAccess', 'name', 'scene']);
  if (spaceAccess !== null && !/^[\da-f]{32}$/u.test(spaceAccess)) throw invalid('Accès du salon invalides.');
  const scene = nativeRichTextImportScene({ format: 'canevif-board', version: 2, name, scene: rawScene });
  if (Object.keys(scene).some(key => !sceneKeys.has(key))) throw invalid('Le contenu du tableau est invalide.');
  return {
    passId: passIdentifier(passId), mural: muralInput(only(mural, ['id', 'updatedOn'])), ownerId: identifier(ownerId),
    spaceId: spaceId === null ? null : identifier(spaceId), spaceAccess, name: nameText(name, 'Le nom du tableau', 120),
    objects: normalizeImportedObjects(scene.objects), textFormats: scene.textFormats,
    background: scene.background === undefined ? undefined : boardBackgroundInput(scene.background),
    stickyTags: scene.stickyTags === undefined ? [] : boardTagsInput(scene.stickyTags),
  };
}

export function passIdentifier(value) {
  if (typeof value !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u.test(value)) throw invalid('Passage d’import invalide.');
  return value;
}
