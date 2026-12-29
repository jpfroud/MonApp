import { oversizedPicture } from './picture-size.mjs';
import { decodeBoardChart } from './board-chart.mjs';
import { decodeBoardDocument } from './board-document.mjs';
import { boardTagsChange } from './board-tag-rules.mjs';
import { normalizeObjectLink } from './object-link.mjs';
import { stickyTagKey, stickyTagLabel, stickyTagLength, stickyTagLimit } from './sticky-tags.mjs';
import { normalizeStickySketch } from './sticky-sketch.mjs';
import { frameAppearanceProperties, omitDefaultFrameAppearance } from './frame-appearance.mjs';
import { bendLimit, figureShapes, handRouteTurnLimit, lineLookFields, lineTips, omitEmptyLooks } from './drawing-looks.mjs';
import { mindMapBranchStyleFields } from './mind-map-branch-style.mjs';
import { normalizeTableRowLayout, validateLegacyRowColumns } from './table-row-layout.mjs';
import { normalizeTableFieldLayout, normalizeTableFieldState, validateTableFieldCells } from './table-field-data.mjs';
import { normalizeTableRichCellFormats } from './board-rich-table-cells.mjs';
import { isTableContentField } from './table-content-patch.mjs';
import { isLargeTableText, lacksLargeSpaces, ordinaryTable, tableCellLimit, tableTextLimit, validateTableEditText } from './table-text.mjs';
import { isChosenTextSize } from './text-size.mjs';
import { isShapeRotationTarget, isValidTurn } from './shape-rotation.mjs';
import { isTextBackgroundColor } from './text-background.mjs';
import { proportionalImageSize } from './image-sizing.mjs';
import { gridAreaLimit } from './grid-area-layout.mjs';
import { named, phrase, Phrase, say, spokenError } from './phrase.mjs';

export class RequestError extends Error {
  constructor(status, code, message) {
    super(say(message));
    this.status = status;
    this.code = code;
    /** Ce que la page reçoit : une phrase à trous garde son modèle, pour se traduire. */
    this.spoken = message instanceof Phrase ? message : this.message;
  }
}

export function invalid(message = 'Données invalides.') {
  return new RequestError(400, 'invalid_request', message);
}

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function requireRecord(value) {
  if (!isRecord(value)) throw invalid();
  return value;
}

export function requiredText(value, label, maxLength) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
    throw invalid(phrase('{label} doit contenir entre 1 et {max} caractères.', { label: named(label), max: maxLength }));
  }
  // Écrit comme PostgreSQL le gardera : un envoi répété se reconnaît.
  return value.trim().replaceAll('\0', '\ufffd');
}

// Contrôles et inversions du sens de lecture. Les marques U+200E, U+200F et U+061C, utiles en arabe et en hébreu, restent admises.
const misleadingCharacters = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;

/** Nom d’une personne, d’un espace, d’un salon, d’un tableau : ce qu’on lit est ce qui est écrit. */
export function nameText(value, label, maxLength) {
  const name = requiredText(value, label, maxLength);
  if (misleadingCharacters.test(value.trim())) throw invalid(phrase('{label} contient des caractères invisibles qui peuvent tromper. Retapez-le.', { label: named(label) }));
  return name;
}

export const personName = value => nameText(value, 'Le nom', 100);

export function emailAddress(value) {
  const email = requiredText(value, 'L’adresse e-mail', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) throw invalid('Adresse e-mail invalide.');
  return email;
}

const identifierPattern = /^[a-z0-9][a-z0-9_.:-]{0,127}$/i;

function isIdentifier(value) {
  return typeof value === 'string' && identifierPattern.test(value);
}

export function identifier(value) {
  if (!isIdentifier(value)) {
    throw invalid('Identifiant invalide.');
  }
  return value;
}

export function coordinate(value, limit = 1e8) {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > limit) {
    throw invalid('Coordonnée ou dimension invalide.');
  }
  return value;
}

/** Place demandée dans une grille : juste après un post-it, ou en tête avec `null`. Le rang sert si ce post-it n’y est plus. */
function gridPlaceInput(input, object) {
  const { after, index } = requireRecord(input);
  if (object.type !== 'sticky' || !object.frameParentId || Object.keys(input).length !== 2
    || !Number.isSafeInteger(index) || index < 0 || index >= gridAreaLimit) throw invalid('Place dans la grille invalide.');
  return { after: after === null ? null : identifier(after), index };
}

/** Une zone qui revient en grille annonce l’ordre de ses post-it ; le rangement ne garde que ceux qu’elle tient vraiment. */
function gridOrderInput(input, object) {
  if (object.type !== 'frame' || object.frameParentId || object.groupId || !Array.isArray(input) || input.length > gridAreaLimit
    || new Set(input).size !== input.length) throw invalid('Ordre de la zone en grille invalide.');
  return { ...object, gridArea: { version: 1, noteIds: input.map(identifier) } };
}

export function operationInput(input, allowStickyBatch = false) {
  if (Object.hasOwn(requireRecord(input), 'expectedConnectionStyle')) {
    if (!allowStickyBatch) throw invalid('Utilisez la commande groupée de style de connexion.');
    return connectionStyleOperationInput(input);
  }
  if (Object.hasOwn(input, 'expectedMindMapLink')) throw invalid('Utilisez la commande de liaison de carte mentale.');
  if (Object.hasOwn(requireRecord(input), 'expectedStickyStyle')) throw invalid('Utilisez la commande groupée de style de post-it.');
  const { id: operationId, kind, object, objectId, patch, expectedText, expectedImageAlt, expectedTags, expectedCardDates,
    expectedCardDetails, expectedCreatedRevision, expectedFrameLayout, expectedPrototypeTargetId, expectedPrototypeBranch, expectedPrototypeRevision,
    expectedTableFields, prototypeBranchVersion, gridPlace, gridOrder } = requireRecord(input);
  if (Object.hasOwn(input, 'gridPlace') && kind !== 'create') throw invalid('La place dans la grille accompagne la création d’un post-it.');
  if (Object.hasOwn(input, 'gridOrder') && kind !== 'create') throw invalid('L’ordre des post-it accompagne la création d’une zone.');
  if (Object.hasOwn(input, 'expectedDiagramMove')) throw invalid('Utilisez la commande de déplacement du diagramme.');
  if (Object.hasOwn(input, 'expectedDocumentRevision')) throw invalid('Utilisez la commande de fusion du document.');
  if (Object.hasOwn(input, 'expectedTextBackground')) throw invalid('Utilisez la commande de fond du texte.');
  if (Object.hasOwn(input, 'expectedImageSizing')) throw invalid('Utilisez la commande de taille groupée des images.');
  const id = identifier(operationId);
  const comparesText = Object.hasOwn(input, 'expectedText');
  const comparesImageAlt = Object.hasOwn(input, 'expectedImageAlt');
  const comparesTags = Object.hasOwn(input, 'expectedTags');
  const comparesCardDates = Object.hasOwn(input, 'expectedCardDates');
  const comparesCardDetails = Object.hasOwn(input, 'expectedCardDetails');
  const comparesCreation = Object.hasOwn(input, 'expectedCreatedRevision');
  const comparesFrameLayout = Object.hasOwn(input, 'expectedFrameLayout');
  const comparesPrototype = Object.hasOwn(input, 'expectedPrototypeTargetId');
  const comparesPrototypeBranch = Object.hasOwn(input, 'expectedPrototypeBranch');
  const comparesPrototypeRevision = Object.hasOwn(input, 'expectedPrototypeRevision');
  const declaresPrototypeBranchVersion = Object.hasOwn(input, 'prototypeBranchVersion');
  const comparesTableFields = Object.hasOwn(input, 'expectedTableFields');
  if (comparesText && kind !== 'update') throw invalid('Le texte attendu doit accompagner une modification de texte.');
  if (comparesImageAlt && kind !== 'update') throw invalid('La description attendue doit accompagner une modification du texte alternatif.');
  if (comparesTags && kind !== 'update') throw invalid('Les étiquettes attendues doivent accompagner une modification d’étiquettes.');
  if (comparesCardDates && kind !== 'update') throw invalid('Les dates attendues doivent accompagner une modification de dates.');
  if (comparesCardDetails && kind !== 'update') throw invalid('Les champs attendus doivent accompagner une modification de carte.');
  if (comparesFrameLayout && kind !== 'update') throw invalid('La position attendue doit accompagner une modification de zone.');
  if ((comparesPrototype || comparesPrototypeBranch) && kind !== 'update') {
    throw invalid('La navigation attendue doit accompagner une modification de prototype.');
  }
  if (comparesPrototypeRevision !== comparesPrototypeBranch
    || (comparesPrototypeRevision && (!Number.isSafeInteger(expectedPrototypeRevision) || expectedPrototypeRevision < 0))) {
    throw invalid('La révision observée doit accompagner la modification d’une condition de prototype.');
  }
  if (declaresPrototypeBranchVersion && (prototypeBranchVersion !== 2 || (kind !== 'create' && !comparesPrototypeBranch))) {
    throw invalid('La version de condition doit accompagner une écriture de navigation.');
  }
  if (comparesTableFields && kind !== 'update') throw invalid('Indiquez les champs de grille actuels lors de leur modification.');
  if (comparesCreation && (kind !== 'delete' || !Number.isSafeInteger(expectedCreatedRevision) || expectedCreatedRevision < 0)) {
    throw invalid('La révision de création attendue doit accompagner une suppression.');
  }
  switch (kind) {
    case 'create': {
      const validated = boardObjectInput(object);
      if (declaresPrototypeBranchVersion && validated.prototypeBranch?.andCheckboxId === undefined) {
        throw invalid('La version de condition à la création exige une navigation composée.');
      }
      return { id, kind, object: gridOrder === undefined ? validated : gridOrderInput(gridOrder, validated),
        ...(declaresPrototypeBranchVersion ? { prototypeBranchVersion } : {}),
        ...(gridPlace !== undefined && { gridPlace: gridPlaceInput(gridPlace, validated) }) };
    }
    case 'update': {
      if (isRecord(patch) && Object.hasOwn(patch, 'cardMirrorOf')) {
        throw new RequestError(409, 'card_mirror_immutable', 'La carte d’origine d’un miroir ne peut pas être changée.');
      }
      const currentTags = comparesTags ? tagsInput(expectedTags, { comparison: true }) : undefined;
      const updatesTableFields = isRecord(patch) && Object.hasOwn(patch, 'tableFields');
      if (updatesTableFields !== comparesTableFields) throw invalid('Indiquez les champs actuels et les nouveaux champs de la grille.');
      let tableFieldGuard;
      let fields;
      if (updatesTableFields) {
        const updatesRows = Object.hasOwn(patch, 'tableRowLayout');
        if (!comparesText || !Object.hasOwn(patch, 'text') || !Object.keys(patch).every(isTableContentField)) {
          throw invalid('Accompagnez les champs de grille de ses cellules actuelles et de ses nouvelles cellules.');
        }
        const { tableFields, tableRowLayout, ...textPatch } = patch;
        fields = validateObjectFields(textPatch, currentTags);
        try {
          tableFieldGuard = normalizeTableFieldState(expectedTableFields);
          fields.tableFields = normalizeTableFieldLayout(tableFields);
          validateTableFieldCells(fields.text, fields.tableFields);
          if (tableFieldGuard.rowLayout && !updatesRows) throw spokenError('Indiquez les identifiants des lignes parmi les champs de la grille.');
          if (updatesRows) {
            if (tableRowLayout !== null && !fields.tableFields) throw spokenError('Un profil de colonnes est nécessaire aux dépendances de lignes.');
            fields.tableRowLayout = tableRowLayout === null ? null : normalizeTableRowLayout(tableRowLayout, fields.text);
            validateLegacyRowColumns(fields.tableRowLayout, tableFieldGuard, fields.tableFields, expectedText, fields.text);
          }
        } catch (cause) { throw invalid(cause.spoken ?? cause.message); }
      } else {
        const allowFillReset = allowStickyBatch && isRecord(expectedFrameLayout) && Object.hasOwn(expectedFrameLayout, 'stickyFill');
        const allowTypographyReset = allowStickyBatch && isRecord(expectedFrameLayout) && Object.hasOwn(expectedFrameLayout, 'stickyTypography');
        const allowMindMapStyleReset = allowStickyBatch && isRecord(expectedFrameLayout) && Object.hasOwn(expectedFrameLayout, 'mindMapStyle');
        fields = validateObjectFields(patch, currentTags, { allowFontSizeReset: true, allowSketchReset: true, allowFillReset, allowTypographyReset, allowMindMapStyleReset, allowLineEndReset: true });
      }
      if (Object.hasOwn(fields, 'mindMapParentId')) throw invalid('Le parent d’un nœud de carte mentale ne peut pas être modifié.');
      if (Object.hasOwn(fields, 'mindMapBranchLabel')) throw invalid('Utilisez la commande de liaison de carte mentale.');
      if (Object.hasOwn(fields, 'cardDependency')) throw invalid('Une dépendance est définie à la création du connecteur.');
      if (Object.hasOwn(fields, 'attachmentId')) throw invalid('La référence vidéo est définie à la création de l’objet.');
      if (Object.hasOwn(fields, 'prototypeControl')) throw invalid('Le contrôle du prototype est défini à la création de l’objet.');
      if (comparesText && !Object.hasOwn(fields, 'text')) throw invalid('Le texte attendu doit accompagner une modification de texte.');
      if (comparesImageAlt !== Object.hasOwn(fields, 'imageAlt')) throw invalid('Indiquez le texte alternatif actuel et sa nouvelle valeur.');
      if (comparesTags !== Object.hasOwn(fields, 'tags')) throw invalid('Indiquez les étiquettes actuelles et la nouvelle liste pour les modifier.');
      if (comparesCardDates && !hasCardDates(fields)) throw invalid('Les dates attendues doivent accompagner une modification de dates.');
      if (comparesCardDetails !== hasCardDetails(fields)) throw invalid('Indiquez les valeurs actuelles des champs de carte modifiés.');
      const assignsFrame = Object.hasOwn(fields, 'frameParentId');
      if (comparesPrototype !== Object.hasOwn(fields, 'prototypeTargetId')) throw invalid('Indiquez l’écran actuel et le nouvel écran pour modifier cette interaction.');
      if (comparesPrototypeBranch !== Object.hasOwn(fields, 'prototypeBranch') || (comparesPrototypeBranch && !comparesPrototype)) {
        throw invalid('Indiquez le lien et la condition actuels ainsi que leurs nouvelles valeurs.');
      }
      if (fields.prototypeBranch != null && fields.prototypeTargetId != null) {
        throw invalid('Une interaction utilise un lien direct ou une condition.');
      }
      if (assignsFrame && !comparesFrameLayout) throw invalid('Indiquez la zone et la position actuelles avant de modifier le rattachement.');
      const frameLayout = comparesFrameLayout ? frameLayoutComparison(expectedFrameLayout, allowStickyBatch) : undefined;
      if (frameLayout?.textResize && Object.keys(fields).length === 1 && fields.fontSize !== undefined) {
        // A manual size replacing the implicit size, or its guarded inverse.
        const { fontSize } = frameLayout.textResize;
        if ((fontSize === null) === (fields.fontSize === null) || (fields.fontSize !== null && !isChosenTextSize(fields.fontSize))) {
          throw invalid('Réglage de la taille implicite du texte invalide.');
        }
      } else if (frameLayout?.textResize) {
        const { w, h, fontSize } = frameLayout.textResize;
        const scalesFont = fields.fontSize !== undefined;
        if (!['x', 'y', 'w', 'h'].every(key => Object.hasOwn(fields, key))
          || Object.keys(fields).length !== (scalesFont ? 5 : 4)
          || !w || !h || !fields.w || !fields.h || fields.w === w || (!scalesFont && fields.h !== h)) {
          throw invalid('Redimensionnement du texte invalide.');
        }
        if (scalesFont) {
          // A reset is the inverse of scaling a paragraph whose implicit size was 23.
          const scale = fields.w / w;
          const matches = (before, after) => Math.abs(after / before - scale) <= 1e-8 * scale;
          if (!Number.isFinite(scale) || !matches(h, fields.h) || !matches(fontSize ?? 23, fields.fontSize ?? 23)) {
            throw invalid('La taille de police doit suivre les proportions du texte.');
          }
        }
      }
      if (frameLayout?.stickyFill && (Object.keys(fields).length !== 1 || !Object.hasOwn(fields, 'fill'))) {
        throw invalid('Indiquez le fond observé avant de modifier uniquement la couleur de fond.');
      }
      if (frameLayout?.stickyTypography && (Object.keys(fields).length !== 1 || !Object.hasOwn(fields, frameLayout.stickyTypography.field))) {
        throw invalid('Modifiez uniquement le style de texte observé sur chaque post-it.');
      }
      if (frameLayout?.stickyTextSize && (Object.keys(fields).length !== 1 || !Object.hasOwn(fields, 'fontSize'))) {
        throw invalid('Indiquez la taille observée avant de modifier uniquement la taille du texte.');
      }
      if (frameLayout?.stickyTags && (!comparesTags || Object.keys(fields).length !== 1 || !Object.hasOwn(fields, 'tags'))) {
        throw invalid('Indiquez les étiquettes observées avant de modifier uniquement les étiquettes.');
      }
      if (frameLayout?.mindMapStyle && (Object.keys(fields).length !== 1 || !Object.hasOwn(fields, frameLayout.mindMapStyle.field)
        || !validMindMapStyleSize(frameLayout.mindMapStyle.field, fields[frameLayout.mindMapStyle.field]))) {
        throw invalid('Modifiez uniquement le style observé sur chaque nœud.');
      }
      const turns = Object.hasOwn(fields, 'turned');
      if (turns && (frameLayout?.shapeRotation || !Object.hasOwn(fields, 'rotation') || fields.rotationActive === true
        || fields.turned !== (fields.rotation !== 0) || Math.abs(fields.rotation) > 180)) throw invalid('Rotation invalide.');
      if (!turns && Boolean(frameLayout?.shapeRotation) !== Object.hasOwn(fields, 'rotationActive')
        || frameLayout?.shapeRotation && (Object.keys(fields).length !== 2 || !Object.hasOwn(fields, 'rotation')
          || fields.rotationActive && (fields.rotation === 0 || Math.abs(fields.rotation) > 180))) throw invalid('Rotation attendue de la forme invalide.');
      if (Boolean(frameLayout?.stickySketch) !== Object.hasOwn(fields, 'stickySketch')
        || frameLayout?.stickySketch && Object.keys(fields).length !== 1) {
        throw invalid('Indiquez le croquis observé avant de modifier uniquement ses traits.');
      }
      if (frameLayout?.drop) {
        const parents = [frameLayout.parentId, fields.frameParentId].filter(value => value != null);
        if (Object.keys(fields).length !== 3 || !['x', 'y', 'frameParentId'].every(key => Object.hasOwn(fields, key))
          || frameLayout.parentId === fields.frameParentId || frameLayout.drop.frames.length !== parents.length
          || !parents.every(id => frameLayout.drop.frames.some(frame => frame.id === id))) {
          throw invalid('Indiquez les zones de départ et de destination pour ce dépôt.');
        }
      }
      if (frameLayout?.stickyAppearance && (!Object.keys(fields).length || Object.keys(fields).some(key => !stickyAppearanceFields.has(key))
        || Object.hasOwn(fields, 'w') !== Object.hasOwn(fields, 'h'))) {
        throw invalid('Modification d’apparence du post-it invalide.');
      }
      if (frameLayout?.frameAppearance) {
        const keys = Object.keys(fields);
        const expected = frameLayout.frameAppearance.style;
        if (keys.length !== Object.keys(expected).length || keys.some(key => !Object.hasOwn(expected, key))) {
          throw invalid('Indiquez les valeurs actuelles des réglages de la zone à modifier.');
        }
      }
      if (Boolean(frameLayout?.mindMapBranchStyle) !== Object.hasOwn(fields, 'mindMapBranchStyle')
        || frameLayout?.mindMapBranchStyle && Object.keys(fields).length !== 1) {
        throw invalid('Indiquez le style observé avant de modifier uniquement la liaison de carte mentale.');
      }
      if (frameLayout && !frameLayout.stickyResize && !frameLayout.stickyAppearance && !frameLayout.stickySketch && !frameLayout.stickyFill && !frameLayout.stickyTextSize
        && !frameLayout.stickyTypography && !frameLayout.stickyTags && !frameLayout.mindMapStyle && !frameLayout.mindMapBranchStyle && !frameLayout.frameAppearance && !frameLayout.shapeRotation && !frameLayout.textResize
        && !assignsFrame && !Object.hasOwn(fields, 'x') && !Object.hasOwn(fields, 'y')) {
        throw invalid('La position attendue doit accompagner un déplacement ou un rattachement.');
      }
      return { id, kind, objectId: identifier(objectId), patch: fields,
        ...(comparesText ? { expectedText: expectedText === null ? null : objectText(expectedText) } : {}),
        ...(comparesImageAlt ? { expectedImageAlt: imageAlt(expectedImageAlt) } : {}),
        ...(currentTags ? { expectedTags: currentTags } : {}),
        ...(Object.hasOwn(input, 'boardTags') && { boardTags: boardTagsChangeInput(input.boardTags, fields) }),
        ...(comparesCardDates ? { expectedCardDates: cardDateComparison(expectedCardDates) } : {}),
        ...(comparesCardDetails ? { expectedCardDetails: cardDetailComparison(fields, expectedCardDetails) } : {}),
        ...(frameLayout && { expectedFrameLayout: frameLayout }),
        ...(comparesPrototype ? { expectedPrototypeTargetId: expectedPrototypeTargetId === null ? null : identifier(expectedPrototypeTargetId) } : {}),
        ...(comparesPrototypeBranch ? { expectedPrototypeBranch: prototypeBranchInput(expectedPrototypeBranch), expectedPrototypeRevision } : {}),
        ...(declaresPrototypeBranchVersion ? { prototypeBranchVersion } : {}),
        ...(tableFieldGuard ? { expectedTableFields: tableFieldGuard } : {}),
        ...(Object.hasOwn(input, 'cellFormats') && { cellFormats: cellFormatsInput(input.cellFormats, fields) }),
      };
    }
    case 'delete':
      return { id, kind, objectId: identifier(objectId), ...(comparesCreation ? { expectedCreatedRevision } : {}) };
    default:
      throw invalid('Type d’opération inconnu.');
  }
}

/** Mots mis en forme d’un tableau dont le contenu change : ceux que la page voyait, et ceux qui restent. */
function cellFormatsInput(input, fields) {
  const { expected, next } = requireRecord(input);
  if (Object.keys(input).length !== 2 || !fields.tableFields || !fields.tableRowLayout) throw invalid('Mise en forme des cellules invalide.');
  for (const format of [expected, next]) {
    if (format !== null && (!isRecord(format) || Object.keys(format).length !== 2 || format.version !== 1 || !Array.isArray(format.cells) || !format.cells.length
      || format.cells.some(cell => !isRecord(cell) || typeof cell.rowId !== 'string' || typeof cell.columnId !== 'string'))) throw invalid('Mise en forme des cellules invalide.');
  }
  try { return { expected, next: next && normalizeTableRichCellFormats(next.cells, fields.text, fields.tableFields, fields.tableRowLayout) }; }
  catch (cause) { throw invalid(cause.spoken ?? cause.message); }
}

// Isoler cette garde du décodeur générique utilisé par les lots et les brouillons hors connexion.
export function pictogramColorOperationInput(input) {
  const { id, kind, objectId, patch, expectedFrameLayout } = requireRecord(input);
  const { x, y, parentId, pictogramColor } = requireRecord(expectedFrameLayout);
  const { observedRevision, w, h, url } = requireRecord(pictogramColor);
  if (Object.keys(input).length !== 5 || kind !== 'update' || Object.keys(requireRecord(patch)).length !== 1
    || Object.keys(expectedFrameLayout).length !== 4 || Object.keys(pictogramColor).length !== 4
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0 || !Number.isFinite(w) || !Number.isFinite(h)
    || w <= 0 || h <= 0 || url === patch.url
    || ![url, patch.url].every(value => typeof value === 'string' && value.length <= 64_000 && value.startsWith('data:image/png;base64,'))) {
    throw invalid('Modification de couleur de pictogramme invalide.');
  }
  return { id: identifier(id), kind, objectId: identifier(objectId), patch: { url: imageUrl(patch.url) },
    expectedFrameLayout: { x: coordinate(x), y: coordinate(y), parentId: parentId === null ? null : identifier(parentId), pictogramColor: {
      observedRevision, w: dimension(w), h: dimension(h), url: imageUrl(url),
    } } };
}

export function textBackgroundOperationInput(input) {
  const { id, kind, objectId, patch, expectedTextBackground } = requireRecord(input);
  const { observedRevision, expectedColor, color } = requireRecord(expectedTextBackground);
  if (Object.keys(input).length !== 5 || kind !== 'update' || Object.keys(requireRecord(patch)).length
    || Object.keys(expectedTextBackground).length !== 3 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || expectedColor === color || ![expectedColor, color].every(value => value === null || isTextBackgroundColor(value))) {
    throw invalid('La commande de fond du texte est invalide.');
  }
  return { id: identifier(id), kind, objectId: identifier(objectId), patch: {}, expectedTextBackground: { observedRevision, expectedColor, color } };
}

export function diagramMoveOperationInput(input) {
  const { expectedDiagramMove, ...operation } = requireRecord(input);
  const patch = requireRecord(operation.patch);
  const expected = requireRecord(expectedDiagramMove);
  if (operation.kind !== 'update' || Object.keys(operation).length !== 4
    || Object.keys(patch).length !== 2 || !Object.hasOwn(patch, 'x') || !Object.hasOwn(patch, 'y')
    || Object.keys(expected).length !== 4 || !Number.isSafeInteger(expected.observedRevision) || expected.observedRevision < 0) {
    throw invalid('Déplacement de diagramme invalide.');
  }
  return {
    id: identifier(operation.id), kind: 'update', objectId: identifier(operation.objectId),
    patch: { x: coordinate(patch.x), y: coordinate(patch.y) },
    expectedDiagramMove: {
      frameId: identifier(expected.frameId), observedRevision: expected.observedRevision,
      x: coordinate(expected.x), y: coordinate(expected.y),
    },
  };
}

export function documentMergeOperationInput(input) {
  const { expectedDocumentRevision, ...operation } = requireRecord(input);
  const patch = requireRecord(operation.patch);
  if (operation.kind !== 'update' || Object.keys(operation).length !== 5 || typeof operation.expectedText !== 'string'
    || Object.keys(patch).length !== 1 || typeof patch.text !== 'string'
    || !Number.isSafeInteger(expectedDocumentRevision) || expectedDocumentRevision < 0) {
    throw invalid('Enregistrement de la fusion du document invalide.');
  }
  return { ...operationInput(operation), expectedDocumentRevision };
}

export function richTextOperationInput(input) {
  const keys = ['id', 'kind', 'objectId', 'observedRevision', 'expectedText', 'expectedTextFormat', 'patch', 'textFormat'];
  const operation = requireRecord(input);
  const patch = requireRecord(operation.patch);
  const { id, kind, objectId, observedRevision, expectedText, expectedTextFormat, textFormat } = operation;
  const changesText = Object.hasOwn(patch, 'text');
  if (Object.keys(operation).length !== keys.length || !keys.every(key => Object.hasOwn(operation, key))
    || kind !== 'update' || Object.keys(patch).length !== Number(changesText)
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
    throw invalid('Modification du texte enrichi invalide.');
  }
  return {
    id: identifier(id), kind, objectId: identifier(objectId), observedRevision,
    expectedText: expectedText === null ? null : boundedString(expectedText, 8192), expectedTextFormat,
    patch: changesText ? { text: boundedString(patch.text, 8192) } : {}, textFormat,
  };
}

export function richCellOperationInput(input) {
  const keys = ['id', 'objectId', 'observedRevision', 'expectedTableFields', 'rowId', 'columnId', 'expectedText', 'expectedTextFormat', 'text', 'textFormat'];
  const operation = requireRecord(input);
  const { id, objectId, observedRevision, expectedTableFields, rowId, columnId, expectedText, expectedTextFormat, text, textFormat } = operation;
  const stableId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
  if (Object.keys(operation).length !== keys.length || !keys.every(key => Object.hasOwn(operation, key))
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || typeof rowId !== 'string' || typeof columnId !== 'string' || !stableId.test(rowId) || !stableId.test(columnId)) {
    throw invalid('Modification du texte enrichi de la cellule invalide.');
  }
  let state;
  try { state = normalizeTableFieldState(expectedTableFields); }
  catch (error) { throw invalid(error.spoken ?? error.message); }
  if (!state.fields || !state.rowLayout) throw invalid('Confirmez les identifiants des lignes et des colonnes avant de modifier le format.');
  return { id: identifier(id), objectId: identifier(objectId), observedRevision, expectedTableFields: state, rowId, columnId,
    expectedText: boundedString(expectedText, tableCellLimit), expectedTextFormat, text: boundedString(text, tableCellLimit), textFormat };
}

function frameLayoutComparison(input, allowStickyBatch) {
  const guard = requireRecord(input);
  const resizing = Object.hasOwn(guard, 'stickyResize');
  const dropping = Object.hasOwn(guard, 'drop');
  const styling = Object.hasOwn(guard, 'stickyAppearance');
  const drawing = Object.hasOwn(guard, 'stickySketch');
  const filling = Object.hasOwn(guard, 'stickyFill');
  const sizingText = Object.hasOwn(guard, 'stickyTextSize');
  const stylingText = Object.hasOwn(guard, 'stickyTypography');
  const tagging = Object.hasOwn(guard, 'stickyTags');
  const stylingMindMap = Object.hasOwn(guard, 'mindMapStyle');
  const stylingMindMapBranch = Object.hasOwn(guard, 'mindMapBranchStyle');
  const stylingFrame = Object.hasOwn(guard, 'frameAppearance');
  const rotating = Object.hasOwn(guard, 'shapeRotation');
  const resizingText = Object.hasOwn(guard, 'textResize');
  const modeCount = Number(resizing) + Number(dropping) + Number(styling) + Number(drawing)
    + Number(filling) + Number(sizingText) + Number(stylingText) + Number(tagging) + Number(stylingMindMap) + Number(stylingMindMapBranch) + Number(stylingFrame) + Number(rotating) + Number(resizingText);
  if (((resizing || filling || sizingText || stylingText || tagging || stylingMindMap) && !allowStickyBatch) || modeCount > 1
    || (allowStickyBatch && (dropping || drawing || stylingFrame || stylingMindMapBranch || rotating || resizingText))
    || Object.keys(guard).length !== 3 + modeCount
    || !['x', 'y', 'parentId'].every(key => Object.hasOwn(guard, key))) {
    throw invalid('Position de zone attendue invalide.');
  }
  const layout = { x: coordinate(guard.x), y: coordinate(guard.y), parentId: guard.parentId === null ? null : identifier(guard.parentId) };
  if (stylingMindMapBranch) {
    const witness = requireRecord(guard.mindMapBranchStyle);
    const { observedRevision, mindMapParentId, style } = witness;
    if (Object.keys(witness).length !== 3 || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
      throw invalid('Style observé de la liaison de carte mentale invalide.');
    }
    return { ...layout, mindMapBranchStyle: { observedRevision, mindMapParentId: identifier(mindMapParentId), style: mindMapBranchStyleInput(style) } };
  }
  if (stylingMindMap) {
    const witness = requireRecord(guard.mindMapStyle);
    const { observedRevision, w, h, field, value, mindMapParentId, groupId, legacyColor } = witness;
    if (!mindMapStyleFields.has(field) || !Number.isSafeInteger(observedRevision) || observedRevision < 0
      || !validMindMapStyleSize(field, value)
      || Object.keys(witness).length !== (field === 'stroke' ? 8 : 7)
      || Object.hasOwn(witness, 'legacyColor') !== (field === 'stroke')
      || !Object.hasOwn(witness, 'value')) throw invalid('Style observé du nœud invalide.');
    return { ...layout, mindMapStyle: { observedRevision, w: dimension(w), h: dimension(h),
      mindMapParentId: mindMapParentId === null ? null : identifier(mindMapParentId), groupId: groupId === null ? null : identifier(groupId),
      field, value: value === null ? null : validateObjectFields({ [field]: value })[field],
      ...(field === 'stroke' && { legacyColor: legacyColor === null ? null : color(legacyColor) }),
    } };
  }
  if (resizingText) {
    const { observedRevision, w, h, fontSize, rotation, active } = requireRecord(guard.textResize);
    if (Object.keys(guard.textResize).length !== 6 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
      || typeof active !== 'boolean') throw invalid('Dimensions observées du texte invalides.');
    return { ...layout, textResize: { observedRevision, w: dimension(w), h: dimension(h),
      fontSize: fontSize === null ? null : dimension(fontSize), rotation: coordinate(rotation), active } };
  }
  if (rotating) {
    const { observedRevision, w, h, type, shape, rotation, active } = requireRecord(guard.shapeRotation);
    if (Object.keys(guard.shapeRotation).length !== 7 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
      || typeof active !== 'boolean' || !['rect', 'ellipse', 'sticky', 'text'].includes(type)) throw invalid('La rotation observée est invalide.');
    return { ...layout, shapeRotation: { observedRevision, w: dimension(w), h: dimension(h), type,
      shape: shape === null ? null : styleOption(shape, shapes), rotation: coordinate(rotation), active } };
  }
  if (dropping) return { ...layout, drop: frameDropComparison(guard.drop) };
  if (drawing) {
    const sketch = requireRecord(guard.stickySketch);
    const { observedRevision, strokes } = sketch;
    if (Object.keys(sketch).length !== 2 || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
      throw invalid('La révision observée du croquis est invalide.');
    }
    return { ...layout, stickySketch: { observedRevision, strokes: strokes === null ? null : stickySketch(strokes) } };
  }
  if (filling) {
    const { observedRevision, fill, color: fallback } = requireRecord(guard.stickyFill);
    if (Object.keys(guard.stickyFill).length !== 3 || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
      throw invalid('La révision observée du fond du post-it est invalide.');
    }
    return { ...layout, stickyFill: { observedRevision, fill: fill === null ? null : color(fill),
      color: fallback === null ? null : color(fallback) } };
  }
  if (stylingText) {
    const { observedRevision, field, value } = requireRecord(guard.stickyTypography);
    if (Object.keys(guard.stickyTypography).length !== 3 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
      || !stickyTypographyFields.has(field)) throw invalid('Le style de texte observé est invalide.');
    return { ...layout, stickyTypography: { observedRevision, field, value: value === null ? null : fieldValidators.get(field)(value) } };
  }
  if (sizingText) {
    const { observedRevision, fontSize } = requireRecord(guard.stickyTextSize);
    if (Object.keys(guard.stickyTextSize).length !== 2 || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
      throw invalid('La révision observée de la taille du texte est invalide.');
    }
    return { ...layout, stickyTextSize: { observedRevision, fontSize: fontSize === null ? null : dimension(fontSize) } };
  }
  if (tagging) {
    const { observedRevision } = requireRecord(guard.stickyTags);
    if (Object.keys(guard.stickyTags).length !== 1 || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
      throw invalid('La révision observée des étiquettes est invalide.');
    }
    return { ...layout, stickyTags: { observedRevision } };
  }
  if (stylingFrame) {
    const appearance = requireRecord(guard.frameAppearance);
    const { observedRevision, style } = appearance;
    const keys = Object.keys(requireRecord(style));
    if (Object.keys(appearance).length !== 2 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
      || !keys.length || keys.some(key => !frameAppearanceProperties.includes(key))) {
      throw invalid('Apparence observée de la zone invalide.');
    }
    return { ...layout, frameAppearance: { observedRevision, style: validateObjectFields(style) } };
  }
  if (styling) {
    const appearance = requireRecord(guard.stickyAppearance);
    const { w, h, shape, strokeWidth, observedRevision } = appearance;
    if (Object.keys(appearance).length !== 5 || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
      throw invalid('Apparence observée du post-it invalide.');
    }
    return { ...layout, stickyAppearance: { w: dimension(w), h: dimension(h), shape: styleOption(shape, shapes),
      strokeWidth: styleNumber(strokeWidth, 32), observedRevision } };
  }
  if (!resizing) return layout;
  const stickyResize = requireRecord(guard.stickyResize);
  const { w, h, observedRevision } = stickyResize;
  if (Object.keys(stickyResize).length !== 3 || !['w', 'h', 'observedRevision'].every(key => Object.hasOwn(stickyResize, key))
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
    throw invalid('Dimensions ou révision observée du post-it invalides.');
  }
  return { ...layout, stickyResize: { w: dimension(w), h: dimension(h), observedRevision } };
}

function frameDropComparison(input) {
  const guard = requireRecord(input);
  const { observedRevision, w, h, rotation, frames } = guard;
  if (Object.keys(guard).length !== 5 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || !Array.isArray(frames) || frames.length < 1 || frames.length > 2) throw invalid('Dépôt observé invalide.');
  return { observedRevision, w: dimension(w), h: dimension(h), rotation: coordinate(rotation),
    frames: frames.map(frameDropWitness) };
}

function frameDropWitness(raw) {
  const { id, x, y, w, h, parentId, locked } = requireRecord(raw);
  if (Object.keys(raw).length !== 7 || typeof locked !== 'boolean') throw invalid('Zone de dépôt invalide.');
  return { id: identifier(id), x: coordinate(x), y: coordinate(y), w: dimension(w), h: dimension(h),
    parentId: parentId === null ? null : identifier(parentId), locked };
}

export const frameDropBatchType = 'op-batch-frame-drop';

export function frameDropBatchInput(input, id) {
  const { observedRevision, frames: rawFrames, operations: rawOperations } = requireRecord(input);
  if (Object.keys(input).length !== 6 || input.type !== frameDropBatchType || input.id !== id
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || !Array.isArray(rawOperations) || rawOperations.length < 2 || rawOperations.length > 200
    || !Array.isArray(rawFrames) || rawFrames.length > rawOperations.length * 2) {
    throw invalid('Dépôt groupé invalide.');
  }
  identifier(input.draftScope);
  const frames = new Map();
  for (const raw of rawFrames) {
    const frame = frameDropWitness(raw);
    if (frames.has(frame.id)) throw invalid('Une zone de dépôt ne peut apparaître qu’une fois.');
    frames.set(frame.id, frame);
  }

  const operationIds = new Set();
  const objects = new Set();
  const usedFrames = new Set();
  const operations = rawOperations.map(raw => {
    const { id: operationId, objectId, patch, expected } = requireRecord(raw);
    const { x, y, frameParentId } = requireRecord(patch);
    const { x: beforeX, y: beforeY, parentId, w, h, rotation, groupId } = requireRecord(expected);
    if (Object.keys(raw).length !== 4 || Object.keys(patch).length !== 3 || Object.keys(expected).length !== 7) {
      throw invalid('Indiquez les positions et les parents pour chaque objet du dépôt.');
    }
    const beforeParent = parentId === null ? null : identifier(parentId);
    const nextParent = frameParentId === null ? null : identifier(frameParentId);
    const witness = [...new Set([beforeParent, nextParent])].filter(parent => parent !== null).map(parent => {
      const frame = frames.get(parent);
      if (!frame) throw invalid('Une zone de départ ou de destination est absente du dépôt.');
      usedFrames.add(parent);
      return frame;
    });
    if (operationIds.has(operationId) || objects.has(objectId)) throw invalid('Le dépôt groupé exige des opérations et des objets distincts.');
    operationIds.add(operationId);
    objects.add(objectId);
    return {
      kind: 'update', id: identifier(operationId), objectId: identifier(objectId),
      patch: { x: coordinate(x), y: coordinate(y), ...(beforeParent !== nextParent && { frameParentId: nextParent }) },
      expectedFrameLayout: {
        x: coordinate(beforeX), y: coordinate(beforeY), parentId: beforeParent,
        drop: { observedRevision, w: dimension(w), h: dimension(h), rotation: coordinate(rotation),
          groupId: groupId === null ? null : identifier(groupId), frames: witness },
      },
    };
  });
  if (operations[0].id !== id || usedFrames.size !== frames.size) throw invalid('L’identité ou les zones du dépôt sont invalides.');
  return { observedRevision, frames: [...frames.values()], operations };
}

export function boardObjectInput(input) {
  const { id, type, ...fields } = requireRecord(input);
  if (!objectTypes.has(type)) throw invalid('Type d’objet inconnu.');
  if (type !== 'card' && hasCardFields(fields)) throw invalid('Ces propriétés sont réservées aux cartes.');
  if (type !== 'sticky' && Object.hasOwn(fields, 'tags')) throw invalid('Les étiquettes sont réservées aux post-it.');
  if (type !== 'sticky' && Object.hasOwn(fields, 'stickySketch')) throw invalid('Les croquis sont réservés aux post-it.');
  if (type !== 'image' && Object.hasOwn(fields, 'imageAlt')) throw invalid('Le texte alternatif est réservé aux images.');
  if (type !== 'video' && Object.hasOwn(fields, 'attachmentId')) throw invalid('Cette référence est réservée aux objets vidéo.');
  if (type === 'video' && Object.hasOwn(fields, 'url')) throw invalid('Une vidéo utilise une pièce jointe du tableau.');
  validateLineStyleTarget(type, fields);
  if (Object.hasOwn(fields, 'mindMapParentId') && (type !== 'rect' || fields.mindMapParentId === id)) {
    throw invalid('Nœud de carte mentale invalide.');
  }
  if (fields.frameParentId !== null && fields.frameParentId === id) throw invalid('Un objet ne peut pas être sa propre zone parente.');
  const validated = validateObjectFields(fields);
  // Importé ou créé sans ses espaces, un grand tableau les reçoit ici.
  if (type === 'table' && lacksLargeSpaces(validated.text)) validated.text = validated.text.padEnd(ordinaryTable.text + 1);
  validateLargeText(type, validated.text);
  if (Object.hasOwn(validated, 'mindMapBranchStyle') && (type !== 'rect' || validated.mindMapParentId === undefined)) {
    throw invalid('Le style de liaison doit viser un nœud de carte mentale.');
  }
  if (validated.mindMapParentId === null || validated.mindMapBranchStyle === null) delete validated.mindMapBranchStyle;
  if (Object.hasOwn(validated, 'mindMapBranchLabel') && (type !== 'rect' || validated.mindMapParentId === undefined)) {
    throw invalid('L’étiquette de liaison doit viser un nœud de carte mentale.');
  }
  // Une page plus ancienne garde le « null » d’un libellé retiré et le renvoie en rétablissant l’objet.
  if (validated.mindMapParentId === null || validated.mindMapBranchLabel === null) delete validated.mindMapBranchLabel;
  if (validated.labelPosition === null) delete validated.labelPosition;
  validatePrototypeControl({ type, ...validated });
  validatePrototypeBranchMode({ type, ...validated });
  if (validated.prototypeBranch === null) delete validated.prototypeBranch;
  if (Object.hasOwn(validated, 'cardDependency')) validateCardDependencyShape({ type, ...validated });
  if (Object.hasOwn(validated, 'cardMirrorOf')) validateCardMirrorShape({ id, type, ...validated });
  if (type === 'card') validateCardDateRange(validated);
  if (type === 'document') validateDocumentText(validated.text);
  if (type === 'chart') validateChartText(validated.text);
  const object = {
    ...validated,
    id: identifier(id),
    type,
    x: coordinate(fields.x),
    y: coordinate(fields.y),
    w: dimension(fields.w),
    h: dimension(fields.h),
  };
  if (object.rotationActive && (!isShapeRotationTarget(object) || !object.rotation || Math.abs(object.rotation) > 180)) {
    throw invalid('La rotation active est réservée aux rectangles et ellipses autonomes.');
  }
  if (object.rotationActive === false) delete object.rotationActive;
  if (object.turned && !isValidTurn(object)) throw invalid('Cet objet ne peut pas être tourné ainsi.');
  if (object.turned === false) delete object.turned;
  omitEmptyLooks(object);
  omitDefaultFrameAppearance(object);
  return object;
}

export function normalizePrototypeLabel(text) {
  return typeof text === 'string'
    ? text.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/gu, ' ').trim()
    : '';
}

export function prototypeCheckboxLabel(object) {
  if (object.prototypeControl !== 'checkbox' || object.type !== 'rect' || object.prototypeTargetId != null
    || object.prototypeBranch != null || object.mindMapParentId != null
    || (object.shape !== undefined && object.shape !== 'rectangle' && object.shape !== 'rounded-rectangle')) {
    return null;
  }
  const label = normalizePrototypeLabel(object.text);
  return label && Array.from(label).length <= 120 ? label : null;
}

export function validatePrototypeControl(object) {
  if (Object.hasOwn(object, 'prototypeControl') && prototypeCheckboxLabel(object) === null) {
    throw invalid('Une case interactive doit être un rectangle avec un libellé de 1 à 120 caractères et sans écran cible.');
  }
}

const prototypeHotspotTypes = new Set(['sticky', 'rect', 'ellipse', 'text', 'image', 'card', 'table', 'code', 'document', 'chart']);
const prototypeBranchKeys = ['checkboxId', 'checkedTargetId', 'uncheckedTargetId'];

export function canBePrototypeHotspot(object) {
  return prototypeHotspotTypes.has(object.type);
}

export function isPrototypeBranch(value) {
  if (!isRecord(value)) return false;
  const compound = Object.hasOwn(value, 'andCheckboxId');
  return Object.keys(value).length === prototypeBranchKeys.length + Number(compound)
    && prototypeBranchKeys.every(key => Object.hasOwn(value, key) && isIdentifier(value[key]))
    && value.checkedTargetId !== value.uncheckedTargetId
    && (!compound || (isIdentifier(value.andCheckboxId) && value.andCheckboxId !== value.checkboxId));
}

export function prototypeBranchInput(value) {
  if (value === null) return null;
  if (!isPrototypeBranch(value)) throw invalid('Une condition exige une ou deux cases distinctes et deux écrans différents.');
  const { checkboxId, checkedTargetId, uncheckedTargetId, andCheckboxId } = value;
  return { checkboxId, checkedTargetId, uncheckedTargetId, ...(Object.hasOwn(value, 'andCheckboxId') ? { andCheckboxId } : {}) };
}

export function validatePrototypeBranchMode(object) {
  if (object.prototypeBranch == null) return;
  if (!canBePrototypeHotspot(object) || object.prototypeControl !== undefined || object.prototypeTargetId != null) {
    throw invalid('Cette condition exige une interaction sans case ni lien direct.');
  }
  prototypeBranchInput(object.prototypeBranch);
}

export function validateDocumentText(text) {
  if (!decodeBoardDocument(text)) throw invalid('Le contenu du document est invalide.');
}

export function validateChartText(text) {
  if (!decodeBoardChart(text)) throw invalid('Les données du graphique sont invalides.');
}

export function validateCardDependencyShape(object) {
  if (object.cardDependency !== true || object.type !== 'connector' || object.fromId === object.toId
    || typeof object.fromId !== 'string' || typeof object.toId !== 'string') {
    throw invalid('Une dépendance doit relier deux cartes distinctes par un connecteur.');
  }
}

export function hasCardMirrorContent(fields) {
  return Object.hasOwn(fields, 'text') || hasCardFields(fields);
}

export function validateCardMirrorShape(object) {
  if (object.type !== 'card' || identifier(object.cardMirrorOf) === object.id) {
    throw invalid('Un miroir doit désigner une autre carte du tableau.');
  }
  if (hasCardMirrorContent(object)) throw invalid('Modifiez le contenu sur la carte d’origine.');
}

export function hasCardFields(fields) {
  return Object.hasOwn(fields, 'cardStatus') || Object.hasOwn(fields, 'cardPriority')
    || hasCardDates(fields) || hasCardDetails(fields) || Object.hasOwn(fields, 'cardAssigneeId');
}

export function hasCardDates(fields) {
  return Object.hasOwn(fields, 'cardStartDate') || Object.hasOwn(fields, 'cardDueDate');
}

function hasCardDetails(fields) {
  return Object.hasOwn(fields, 'cardDescription') || Object.hasOwn(fields, 'cardEstimate');
}

export function validateCardDateRange({ cardStartDate, cardDueDate }) {
  if (cardStartDate && cardDueDate && cardStartDate > cardDueDate) throw invalid('Le début de la carte doit précéder ou égaler son échéance.');
}

export function validateLineStyleTarget(type, fields) {
  if ((fields.fromId === null || fields.toId === null) && !lineTypes.has(type)) throw invalid('Seule une ligne peut détacher ses extrémités.');
  const hasLineGeometry = Object.hasOwn(fields, 'lineRoute') || Object.hasOwn(fields, 'lineStartArrow')
    || Object.hasOwn(fields, 'lineEndArrow') || Object.hasOwn(fields, 'lineAnchors') || Object.hasOwn(fields, 'labelPosition') || lineLookFields.some(field => Object.hasOwn(fields, field));
  const hasPattern = Object.hasOwn(fields, 'linePattern');
  const hasFrameTitle = Object.hasOwn(fields, 'frameTitleHidden');
  if ((hasLineGeometry || hasPattern && type !== 'frame') && !lineTypes.has(type)) {
    throw invalid('Ces propriétés sont réservées aux lignes, flèches et connecteurs.');
  }
  if (Object.hasOwn(fields, 'figure') && type !== 'rect' && type !== 'ellipse') throw invalid('Cette silhouette est réservée aux formes.');
  if (hasFrameTitle && type !== 'frame') throw invalid('La visibilité du titre est réservée aux zones.');
  return hasLineGeometry || hasPattern || hasFrameTitle;
}

export function stripCardAssignee(input) {
  if (!isRecord(input) || !Object.hasOwn(input, 'cardAssigneeId')) return input;
  const { cardAssigneeId, ...portable } = input;
  return portable;
}

export function attachmentId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)) {
    throw invalid('Identifiant de fichier invalide.');
  }
  return value.toLowerCase();
}

export function detachVideoAttachment(input) {
  if (!isRecord(input) || input.type !== 'video' || input.attachmentId == null) return input;
  return { ...input, attachmentId: null };
}

const geometryFields = new Set(['x', 'y', 'w', 'h']);
const stickyAppearanceFields = new Set(['w', 'h', 'shape', 'strokeWidth']);
const turningFields = new Set(['rotation', 'rotationActive', 'turned']);
const arrangementFields = new Set([...geometryFields, 'layer', 'groupId']);
const shapeFormattingFields = new Set(['fill', 'stroke', 'strokeWidth']);
const formattingFields = new Set(['textColor', 'fontWeight', 'fontStyle', 'textAlign', 'fontSize', 'opacity', ...shapeFormattingFields]);
const connectionStyleFields = new Set(['fontSize', 'fontWeight', 'fontStyle', 'textColor', 'opacity', 'stroke', 'strokeWidth',
  'lineRoute', 'linePattern', 'lineStartArrow', 'lineEndArrow', 'startTip', 'endTip', 'dashGap']);
const stickyStyleFields = new Set(['fill', 'stroke', 'strokeWidth', 'opacity', 'fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'textColor']);
export const atomicUpdateMessageLimit = 128 * 1024;
export const atomicLifecycleMessageLimit = 512 * 1024;

function isFormattingPatch(patch) {
  const fields = Object.keys(patch);
  return fields.length > 0 && fields.every(field => formattingFields.has(field));
}

export function isFormattingUpdate(operation) {
  return operation.kind === 'update' && (operation.expectedConnectionStyle !== undefined || isFormattingPatch(operation.patch));
}

function connectionStyleOperationInput(input) {
  const { id, kind, objectId, patch: rawPatch, expectedConnectionStyle: rawGuard } = requireRecord(input);
  if (kind !== 'update' || Object.keys(input).length !== 5) throw invalid('Action groupée de style de connexion invalide.');
  const patch = requireRecord(rawPatch);
  const guard = requireRecord(rawGuard);
  const { observedRevision, type, fields: rawFields, legacyColor } = guard;
  const fields = requireRecord(rawFields);
  const keys = Object.keys(patch);
  const comparesStroke = Object.hasOwn(patch, 'stroke');
  if (!Number.isSafeInteger(observedRevision) || observedRevision < 0 || !lineTypes.has(type)
    || !keys.length || keys.some(key => !connectionStyleFields.has(key) || !Object.hasOwn(fields, key))
    || Object.keys(fields).length !== keys.length || Object.keys(guard).length !== (comparesStroke ? 4 : 3)
    || Object.hasOwn(guard, 'legacyColor') !== comparesStroke) throw invalid('Style observé de la connexion invalide.');
  const validate = values => Object.fromEntries(keys.map(key => [key, values[key] === null ? null : validateObjectFields({ [key]: values[key] })[key]]));
  return { id: identifier(id), kind, objectId: identifier(objectId), patch: validate(patch),
    expectedConnectionStyle: { observedRevision, type, fields: validate(fields), ...(comparesStroke && { legacyColor: legacyColor === null ? null : color(legacyColor) }) } };
}

export function connectionStyleBatch(operations) {
  const first = operations.find(operation => operation.expectedConnectionStyle)?.expectedConnectionStyle;
  if (!first) return false;
  if (!operations.length || operations.length > 200 || new Set(operations.map(operation => operation.objectId)).size !== operations.length
    || new Set(operations.map(operation => operation.id)).size !== operations.length
    || operations.some(operation => operation.kind !== 'update' || operation.expectedConnectionStyle?.observedRevision !== first.observedRevision)) {
    throw invalid('Une mise en forme groupée exige des connexions distinctes et une révision observée commune.');
  }
  return { observedRevision: first.observedRevision };
}

export function stickyStyleBatch(operations) {
  const first = operations.find(operation => operation.expectedStickyStyle)?.expectedStickyStyle;
  if (!first) return false;
  if (operations.length > 200 || new Set(operations.map(operation => operation.objectId)).size !== operations.length
    || new Set(operations.map(operation => operation.id)).size !== operations.length
    || operations.some(operation => operation.kind !== 'update' || operation.expectedStickyStyle?.observedRevision !== first.observedRevision)) {
    throw invalid('Une mise en forme groupée exige des post-it distincts et une révision observée commune.');
  }
  return { observedRevision: first.observedRevision };
}

export function stickyStyleBatchInput(input) {
  if (!Array.isArray(input) || !input.length || input.length > 200) throw invalid('Sélectionnez de 1 à 200 post-it.');
  const operations = input.map(item => {
    const { id, kind, objectId, patch: rawPatch, expectedStickyStyle: rawGuard } = requireRecord(item);
    const patch = requireRecord(rawPatch), guard = requireRecord(rawGuard);
    const { observedRevision, fields: rawFields, legacyColor } = guard;
    const fields = requireRecord(rawFields);
    const keys = Object.keys(patch);
    const comparesFill = Object.hasOwn(patch, 'fill');
    if (kind !== 'update' || Object.keys(item).length !== 5 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
      || !keys.length || keys.some(key => !stickyStyleFields.has(key) || !Object.hasOwn(fields, key)) || Object.keys(fields).length !== keys.length
      || Object.keys(guard).length !== (comparesFill ? 3 : 2) || Object.hasOwn(guard, 'legacyColor') !== comparesFill) {
      throw invalid('Style observé du post-it invalide.');
    }
    const validate = values => Object.fromEntries(keys.map(key => [key, values[key] === null ? null : validateObjectFields({ [key]: values[key] })[key]]));
    return { id: identifier(id), kind, objectId: identifier(objectId), patch: validate(patch), expectedStickyStyle: {
      observedRevision, fields: validate(fields), ...(comparesFill && { legacyColor: legacyColor === null ? null : color(legacyColor) }),
    } };
  });
  if (!stickyStyleBatch(operations)) throw invalid('Indiquez les témoins de style des post-it.');
  return operations;
}

export function validateGroupedFormattingTarget(object, patch) {
  if (!isFormattingPatch(patch) || object.type === 'rect' || object.type === 'ellipse') return;
  if (object.type !== 'text' || Object.keys(patch).some(field => shapeFormattingFields.has(field))) {
    throw invalid('La mise en forme groupée exige des textes ou des formes compatibles.');
  }
}

export function stickyResizeBatchRevision(operations) {
  const resize = operations.find(operation => operation.expectedFrameLayout?.stickyResize !== undefined)?.expectedFrameLayout.stickyResize;
  if (resize === undefined) return undefined;
  const observedRevision = resize?.observedRevision;
  if (operations.length < 2 || operations.length > 200 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || new Set(operations.map(operation => operation.objectId)).size !== operations.length
    || operations.some(operation => {
      if (operation.kind !== 'update' || operation.expectedFrameLayout?.stickyResize?.observedRevision !== observedRevision) return true;
      const fields = Object.keys(operation.patch);
      return !fields.length || fields.some(field => !geometryFields.has(field));
    })) {
    throw invalid('Redimensionnez ensemble au moins deux post-it distincts depuis la même révision.');
  }
  return observedRevision;
}

const stickyTypographyFields = new Set(['fontWeight', 'fontStyle', 'textAlign']);
const mindMapStyleFields = new Set(['fill', 'stroke', 'fontSize', 'fontWeight', 'fontStyle', 'textColor', 'textAlign']);

function validMindMapStyleSize(field, value) {
  return field !== 'fontSize' || value === null || isChosenTextSize(value);
}

export function mindMapStyleBatch(operations) {
  const first = operations.find(operation => operation.expectedFrameLayout?.mindMapStyle)?.expectedFrameLayout.mindMapStyle;
  if (!first) return undefined;
  const { field, observedRevision } = first;
  if (operations.length < 2 || operations.length > 200
    || new Set(operations.map(operation => operation.id)).size !== operations.length
    || new Set(operations.map(operation => operation.objectId)).size !== operations.length
    || operations.some(operation => operation.kind !== 'update' || Object.keys(operation).length !== 5
      || operation.expectedFrameLayout?.mindMapStyle?.field !== field
      || operation.expectedFrameLayout.mindMapStyle.observedRevision !== observedRevision
      || Object.keys(operation.patch).length !== 1 || !Object.hasOwn(operation.patch, field))) {
    throw invalid('Appliquez le même réglage à au moins deux nœuds distincts depuis la même révision.');
  }
  return { field, observedRevision };
}

function stickyAppearanceAction(patch) {
  const keys = Object.keys(patch);
  if (keys.length === 1 && Object.hasOwn(patch, 'strokeWidth')) return 'border';
  if (Object.hasOwn(patch, 'shape') && (keys.length === 1 || keys.length === 3 && 'w' in patch && 'h' in patch)) return 'shape';
  if (keys.length === 2 && 'w' in patch && 'h' in patch) return 'size';
}

export function stickyFormattingBatch(operations) {
  const appearance = operations.find(({ expectedFrameLayout: expected }) => expected?.stickyAppearance)?.expectedFrameLayout.stickyAppearance;
  if (appearance) {
    const { observedRevision } = appearance;
    const action = stickyAppearanceAction(operations[0].patch);
    if (!action || operations.length < 2 || operations.length > 200
      || new Set(operations.map(operation => operation.objectId)).size !== operations.length
      || operations.some(operation => operation.kind !== 'update' || operation.expectedFrameLayout?.stickyAppearance?.observedRevision !== observedRevision
        || Object.keys(operation).length !== 5 || stickyAppearanceAction(operation.patch) !== action)) {
      throw invalid('Modifiez la même famille de réglages sur des post-it distincts depuis la même révision.');
    }
    return { guard: 'stickyAppearance', observedRevision };
  }
  const layout = operations.find(({ expectedFrameLayout: expected }) =>
    expected?.stickyFill || expected?.stickyTextSize || expected?.stickyTypography || expected?.stickyTags)?.expectedFrameLayout;
  if (!layout) return undefined;
  const guard = layout.stickyTags ? 'stickyTags' : layout.stickyFill ? 'stickyFill' : layout.stickyTextSize ? 'stickyTextSize' : 'stickyTypography';
  const field = guard === 'stickyTags' ? 'tags' : guard === 'stickyFill' ? 'fill' : guard === 'stickyTextSize' ? 'fontSize' : layout.stickyTypography.field;
  const { observedRevision } = layout[guard];
  if (operations.length < 2 || operations.length > 200 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || new Set(operations.map(operation => operation.objectId)).size !== operations.length
    || operations.some(operation => operation.kind !== 'update' || operation.expectedFrameLayout?.[guard]?.observedRevision !== observedRevision
      || guard === 'stickyTypography' && operation.expectedFrameLayout.stickyTypography.field !== field
      || guard === 'stickyTags' && (operation.expectedTags === undefined || Object.keys(operation).length !== (operation.boardTags ? 7 : 6)
        || operation.boardTags && operation !== operations[0])
      || Object.keys(operation.patch).length !== 1 || !Object.hasOwn(operation.patch, field))) {
    if (guard === 'stickyTags') throw invalid('Modifiez les étiquettes de post-it distincts depuis la même révision.');
    if (guard === 'stickyTypography') throw invalid('Appliquez le même réglage de texte à au moins deux post-it depuis la même révision.');
    throw invalid(guard === 'stickyFill' ? 'Appliquez le fond à au moins deux post-it distincts depuis la même révision.'
      : 'Appliquez la taille de texte à au moins deux post-it distincts depuis la même révision.');
  }
  return { guard, observedRevision };
}

export function atomicUpdateOperations(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 200) {
    throw invalid('Une action groupée accepte de 1 à 200 objets.');
  }
  const operations = input.map(item => {
    if (requireRecord(item).kind !== 'update') throw invalid('Seules les modifications d’objets sont autorisées dans une action groupée.');
    const operation = operationInput(item, true);
    if (operation.expectedImageAlt !== undefined) throw invalid('Une modification de texte alternatif porte sur une seule image à la fois.');
    if (operation.expectedTags !== undefined && !operation.expectedFrameLayout?.stickyTags) throw invalid('Une modification d’étiquettes porte sur un seul post-it à la fois.');
    if (operation.expectedCardDates !== undefined) throw invalid('Une modification de dates porte sur une seule carte à la fois.');
    if (operation.expectedCardDetails !== undefined) throw invalid('Une modification de description ou d’estimation porte sur une seule carte à la fois.');
    return operation;
  });
  if (connectionStyleBatch(operations)) return operations;
  if (mindMapStyleBatch(operations)) {
    if (input.some(item => Object.keys(item).length !== 5)) throw invalid('Action groupée de carte mentale invalide.');
    return operations;
  }
  stickyResizeBatchRevision(operations);
  const stickyFormat = stickyFormattingBatch(operations);
  const comparesText = operations[0].expectedText !== undefined;
  const formatting = isFormattingPatch(operations[0].patch);
  const guardedFrameMove = operations.some(operation => operation.expectedFrameLayout !== undefined);
  const ids = new Set();
  const objects = new Set();
  for (const operation of operations) {
    const keys = Object.keys(operation.patch);
    if (guardedFrameMove && objects.has(operation.objectId)) throw invalid('Un déplacement de zone exige des objets distincts.');
    if (stickyFormat?.guard === 'stickyTags' || stickyFormat?.guard === 'stickyAppearance') {
      objects.add(operation.objectId);
    } else if (comparesText) {
      const textOnly = keys.length === 1 && keys[0] === 'text';
      const typedCells = operation.expectedTableFields && keys.length === (keys.includes('tableRowLayout') ? 3 : 2)
        && keys.includes('text') && keys.includes('tableFields');
      if (operation.expectedText === undefined || (!textOnly && !typedCells) || objects.has(operation.objectId)) {
        throw invalid('Un remplacement groupé requiert un texte attendu et une modification par objet distinct.');
      }
      objects.add(operation.objectId);
    } else if (formatting) {
      if (guardedFrameMove && !stickyFormat || !isFormattingPatch(operation.patch) || objects.has(operation.objectId)) {
        throw invalid('Une mise en forme groupée exige des styles seuls et des objets distincts.');
      }
      objects.add(operation.objectId);
    } else if (operation.expectedText !== undefined || !keys.length || keys.some(key => !arrangementFields.has(key)
      && !(turningFields.has(key) && keys.includes('turned'))
      && !((key === 'points' || key === 'fontSize' || key === 'handRoute' && keys.includes('points')) && ['x', 'y', 'w', 'h'].every(field => keys.includes(field)))
      && !(key === 'frameParentId' && operation.expectedFrameLayout))) {
      throw invalid('Propriété de disposition invalide.');
    }
    if (ids.has(operation.id)) throw invalid('Identifiant d’opération en double dans l’action.');
    ids.add(operation.id);
    if (guardedFrameMove) objects.add(operation.objectId);
  }
  return operations;
}

export function imageSizeBatchInput(input) {
  if (!Array.isArray(input) || !input.length || input.length > 32) throw invalid('Sélectionnez de 2 à 32 images.');
  let guard;
  const operations = atomicUpdateOperations(input.map(item => {
    const { expectedImageSizing, ...operation } = requireRecord(item);
    if (expectedImageSizing !== undefined) {
      if (guard) throw invalid('L’aperçu des dimensions est fourni une seule fois.');
      guard = requireRecord(expectedImageSizing);
    }
    if (Object.keys(operation).length !== 4 || Object.keys(requireRecord(operation.patch)).length !== 2
      || !Object.hasOwn(operation.patch, 'w') || !Object.hasOwn(operation.patch, 'h')) {
      throw invalid('Le lot doit modifier uniquement les dimensions des images.');
    }
    return operation;
  }));
  const { observedRevision, images } = requireRecord(guard);
  if (Object.keys(guard).length !== 2 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || !Array.isArray(images) || images.length < 2 || images.length > 32) throw invalid('L’aperçu des dimensions est invalide.');
  const witnesses = new Map();
  for (const value of images) {
    const { id, x, y, w, h, nextW, nextH } = requireRecord(value);
    if (Object.keys(value).length !== 7 || witnesses.has(id) || !proportionalImageSize(w, h, nextW, nextH)) {
      throw invalid('Conservez les proportions et indiquez des images distinctes.');
    }
    witnesses.set(identifier(id), { id, x: coordinate(x), y: coordinate(y), w, h, nextW, nextH });
  }
  const changed = [...witnesses.values()].filter(image => image.w !== image.nextW || image.h !== image.nextH);
  const changes = new Map(operations.map(operation => [operation.objectId, operation.patch]));
  if (operations.length !== changed.length || changed.some(image => {
    const patch = changes.get(image.id);
    return patch?.w !== image.nextW || patch?.h !== image.nextH;
  })) throw invalid('Les dimensions à appliquer doivent correspondre à l’aperçu.');
  return { operations, observedRevision, images: [...witnesses.values()] };
}

export function atomicLifecycleOperations(input, kind, { requireDeleteGeneration = true } = {}) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 200) {
    throw invalid('Une action groupée accepte de 1 à 200 objets.');
  }
  if (kind !== 'create' && kind !== 'delete') throw invalid('Type d’action groupée invalide.');
  const ids = new Set();
  const objects = new Set();
  return Array.from(input, item => {
    if (requireRecord(item).kind !== kind) throw invalid('Une action groupée doit contenir uniquement des créations ou uniquement des suppressions.');
    const operation = operationInput(item);
    if (kind === 'delete' && requireDeleteGeneration && operation.expectedCreatedRevision === undefined) {
      throw invalid('Indiquez la révision de création de chaque objet à supprimer.');
    }
    const objectId = kind === 'create' ? operation.object.id : operation.objectId;
    if (ids.has(operation.id)) throw invalid('Identifiant d’opération en double dans l’action.');
    if (objects.has(objectId)) throw invalid('Une action groupée exige des objets distincts.');
    ids.add(operation.id);
    objects.add(objectId);
    return operation;
  });
}

export function signature(value) {
  if (Array.isArray(value)) return `[${value.map(signature).join(',')}]`;
  if (!isRecord(value)) return JSON.stringify(value);
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${signature(value[key])}`).join(',')}}`;
}

/**
 * Ce qui fait un objet. Un champ vidé (`null`, liste vide) et un champ absent disent la même chose, sauf `mindMapParentId` : `null` y désigne
 * une racine. Déverrouillé (`locked: false`) vaut jamais verrouillé. Le rang ne compte pas : le retour d’un autre objet le renumérote, sans que personne ait changé celui-ci.
 */
const contentOf = object => Object.fromEntries(Object.entries(object)
  .filter(([key, value]) => key === 'mindMapParentId' || key !== 'layer' && value !== null && !(key === 'locked' && value === false) && !(Array.isArray(value) && !value.length)));
/** Pour comparer deux états d’un même objet. */
export const objectSignature = object => signature(contentOf(object));
/** États qu’une empreinte enregistrée a pu prendre pour ce contenu : elle compte aussi le rang et les champs vidés. */
export const recordedStates = ({ layer, ...object }) => [object, contentOf(object)].flatMap(state => layer === undefined ? [state] : [{ ...state, layer }, state]);

const objectTypes = new Set([
  'sticky', 'rect', 'ellipse', 'text', 'pen', 'line', 'arrow', 'frame', 'image', 'connector', 'card', 'table', 'code', 'document', 'chart', 'video',
]);
const shapes = new Set(['rectangle', 'rounded-rectangle', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star',
  'parallelogram', 'trapezoid', 'pentagon', 'chevron', 'octagon', 'block-arrow',
  'bpmn-start', 'bpmn-intermediate', 'bpmn-end', 'bpmn-timer', 'bpmn-task', 'bpmn-user-task', 'bpmn-exclusive', 'bpmn-parallel']);
export const isShapeKind = value => shapes.has(value);
const lineTypes = new Set(['line', 'arrow', 'connector']);
const lineRoutes = new Set(['straight', 'elbow', 'curve']);
const lineAnchors = new Set(['center', 'outline']);
const linePatterns = new Set(['solid', 'dashed', 'dotted']);
const lineArrows = new Set(['none', 'arrow']);
const knownTips = new Set(lineTips);
const fontWeights = new Set(['normal', 'bold']);
const fontStyles = new Set(['normal', 'italic']);
const textAlignments = new Set(['left', 'center', 'right']);

function dimension(value) {
  const result = coordinate(value, 1e6);
  if (result < 0) throw invalid('Dimension négative.');
  return result;
}

function boundedString(value, maxLength) {
  if (typeof value !== 'string' || value.length > maxLength) throw invalid('Texte ou style invalide.');
  return value;
}

/** Seul un tableau bien formé dépasse la longueur d’un texte. */
function objectText(value) {
  if (!isLargeTableText(value)) return boundedString(value, ordinaryTable.text);
  try { validateTableEditText(boundedString(value, tableTextLimit)); } catch (cause) { throw invalid(cause.spoken ?? cause.message); }
  return value;
}

/** Le texte d’un grand tableau n’appartient qu’à un tableau. */
export function validateLargeText(type, text) {
  if (type !== 'table' && isLargeTableText(text)) throw invalid('Texte ou style invalide.');
}

function imageAlt(value) {
  if (value === null) return null;
  const invalidAlt = () => invalid('Saisissez un texte alternatif d’une seule ligne et de 240 caractères maximum.');
  if (typeof value !== 'string' || !value.isWellFormed() || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)) throw invalidAlt();
  const text = value.normalize('NFC');
  if (text.length > 240 || (text !== '' && /^[\s\p{Default_Ignorable_Code_Point}]+$/u.test(text))) throw invalidAlt();
  return text;
}

function points(value) {
  if (!Array.isArray(value) || value.length > 8192) throw invalid('Tracé invalide.');
  return value.map((point) => {
    const { x, y } = requireRecord(point);
    return { x: coordinate(x), y: coordinate(y) };
  });
}

function color(value) {
  const input = boundedString(value, 64);
  // Un nom, un code ou une fonction de couleur : « url() » ferait chercher une adresse à qui ouvre le tableau.
  if (!/^(?:[\w#,.%+\s-]+|\s*(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([\w.%+,/\s-]+\)\s*)$/iu.test(input)) throw invalid('Couleur invalide.');
  return input;
}

function styleNumber(value, maximum) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > maximum) {
    throw invalid('Valeur de style hors limites.');
  }
  return value;
}

function styleOption(value, choices) {
  if (!choices.has(value)) throw invalid('Style d’objet inconnu.');
  return value;
}

const cardStatuses = new Set(['todo', 'doing', 'done']);
const cardPriorities = new Set(['low', 'normal', 'high']);

function taskOption(value, choices, message) {
  if (!choices.has(value)) throw invalid(message);
  return value;
}

export function calendarDateInput(value, error = phrase('Date civile invalide.')) {
  if (typeof value === 'string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return value;
  }
  throw invalid(error);
}

const cardStartDate = value => value === null ? null : calendarDateInput(value, 'Date de début de carte invalide.');
const cardDueDate = value => value === null ? null : calendarDateInput(value, 'Date d’échéance de carte invalide.');

function cardDateComparison(value) {
  const dates = requireRecord(value);
  if (Object.keys(dates).length !== 2 || !Object.hasOwn(dates, 'cardStartDate') || !Object.hasOwn(dates, 'cardDueDate')) {
    throw invalid('Indiquez le début et l’échéance actuels de la carte.');
  }
  const comparison = { cardStartDate: cardStartDate(dates.cardStartDate), cardDueDate: cardDueDate(dates.cardDueDate) };
  validateCardDateRange(comparison);
  return comparison;
}

const cardDescriptionLimit = 4096;
const cardEstimateLimit = 10_000;
const unsafeDescriptionControls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e]/u;

function cardDescription(value) {
  if (value === null) return null;
  const errorMessage = phrase('La description accepte jusqu’à {max} caractères de texte.', { max: cardDescriptionLimit });
  if (typeof value !== 'string' || !value.isWellFormed() || unsafeDescriptionControls.test(value)) throw invalid(errorMessage);
  const text = value.replace(/\r\n?/gu, '\n').trim();
  if (text.length > cardDescriptionLimit) throw invalid(errorMessage);
  return text || null;
}

function cardEstimate(value) {
  if (value === null) return null;
  if (!Number.isSafeInteger(value) || value < 0 || value > cardEstimateLimit) {
    throw invalid(phrase('L’estimation doit être un entier de 0 à {max}.', { max: cardEstimateLimit }));
  }
  return value === 0 ? 0 : value;
}

function cardDetailComparison(fields, value) {
  const input = requireRecord(value);
  const keys = ['cardDescription', 'cardEstimate'].filter(key => Object.hasOwn(fields, key));
  if (Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) {
    throw invalid('Indiquez exactement les valeurs actuelles des champs de carte modifiés.');
  }
  return Object.fromEntries(keys.map(key => [key, fieldValidators.get(key)(input[key])]));
}

function cardAssignee(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) {
    throw invalid('Identifiant de membre invalide.');
  }
  return value.toLowerCase();
}

function imageUrl(value) {
  const input = boundedString(value, 750_000);
  if (!input) return input;
  if (/^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=]+$/i.test(input)) {
    if (oversizedPicture(input)) throw invalid('Cette image est trop grande. Réduisez-la avant de l’ajouter.');
    return input;
  }
  throw invalid('Importez un fichier image depuis votre appareil.');
}

function tagsInput(value, { comparison = false, existing = [] } = {}) {
  if (!Array.isArray(value) || value.length > stickyTagLimit) throw invalid(phrase('Un post-it accepte au maximum {max} étiquettes.', { max: stickyTagLimit }));
  const tags = new Map();
  for (const input of value) {
    const label = stickyTagLabel(input, comparison || existing.includes(input));
    if (label === null) throw invalid(phrase('Une étiquette doit contenir une lettre ou un chiffre et tenir sur une ligne de {max} caractères au maximum.', { max: stickyTagLength }));
    const key = stickyTagKey(label);
    if (!tags.has(key)) tags.set(key, label);
  }
  return [...tags.values()];
}

function boardTagsChangeInput(value, fields) {
  const change = boardTagsChange(value);
  if (!change || Object.keys(fields).length !== 1 || !Object.hasOwn(fields, 'tags')) throw invalid('Modification des étiquettes du tableau invalide.');
  return change;
}

function objectLink(value) {
  if (value === null) return null;
  const href = normalizeObjectLink(value);
  if (!href) throw invalid('Ce lien doit être une adresse HTTP ou HTTPS complète, sans identifiants.');
  return href;
}

function stickySketch(input) {
  try { return normalizeStickySketch(input); }
  catch (error) { throw invalid(error.spoken ?? error.message); }
}

function mindMapBranchStyleInput(input) {
  if (input === null) return null;
  const style = requireRecord(input);
  if (Object.keys(style).length !== mindMapBranchStyleFields.length || !mindMapBranchStyleFields.every(key => Object.hasOwn(style, key))) {
    throw invalid('Style de liaison de carte mentale invalide.');
  }
  return { stroke: color(style.stroke), strokeWidth: styleNumber(style.strokeWidth, 32),
    linePattern: styleOption(style.linePattern, linePatterns), lineStartArrow: styleOption(style.lineStartArrow, lineArrows),
    lineEndArrow: styleOption(style.lineEndArrow, lineArrows) };
}

/** Fraction de la longueur du trait, depuis son départ. Sans elle, le libellé reste au milieu. */
function labelPosition(value) {
  return value === null ? null : styleNumber(value, 1);
}

function bend(value) {
  if (value === null) return null;
  const { x, y, ...unknown } = requireRecord(value);
  if (Object.keys(unknown).length) throw invalid('Courbure de liaison invalide.');
  return { x: coordinate(x, bendLimit), y: coordinate(y, bendLimit) };
}

/** Tracé façonné : deux places d’attache, puis les segments intermédiaires avec la direction du premier. */
function handRoute(value) {
  if (value === null) return null;
  const { from, to, axis, turns, quarters, ...unknown } = requireRecord(value);
  const shaped = turns !== undefined;
  if (Object.keys(unknown).length || shaped !== (axis !== undefined) || !shaped && (quarters !== undefined || from === undefined && to === undefined)
    || quarters !== undefined && (!Array.isArray(quarters) || quarters.length !== 2 || !quarters.every(turn => [0, 1, 2, 3].includes(turn)))
    || shaped && (axis !== 'x' && axis !== 'y' || !Array.isArray(turns) || turns.length > handRouteTurnLimit
      || turns.some(turn => !Array.isArray(turn) || turn.length !== 2))) throw invalid('Tracé de liaison invalide.');
  return { ...(from !== undefined && { from: styleNumber(from, 1) }), ...(to !== undefined && { to: styleNumber(to, 1) }),
    ...(shaped && { axis, turns: turns.map(([share, offset]) => [styleNumber(share, 1), coordinate(offset, 1e6)]), ...(quarters && { quarters: [...quarters] }) }) };
}

export function mindMapBranchLabelInput(input) {
  if (input === null) return null;
  const { text, labelPosition: position, ...unknown } = requireRecord(input);
  if (Object.keys(unknown).length) throw invalid('Étiquette de liaison invalide.');
  const value = requiredText(text, 'L’étiquette de liaison', 512);
  return { text: value, ...(position !== undefined && { labelPosition: styleNumber(position, 1) }) };
}

const fieldValidators = new Map([
  ['x', coordinate], ['y', coordinate], ['w', dimension], ['h', dimension],
  ['text', objectText],
  ['tags', tagsInput],
  ['stickySketch', stickySketch],
  ['color', color], ['fill', color], ['stroke', color], ['textColor', color],
  ['shape', (value) => styleOption(value, shapes)],
  ['strokeWidth', (value) => styleNumber(value, 32)], ['opacity', (value) => styleNumber(value, 1)],
  ['lineRoute', (value) => styleOption(value, lineRoutes)],
  ['lineAnchors', (value) => styleOption(value, lineAnchors)],
  ['linePattern', (value) => styleOption(value, linePatterns)],
  ['labelPosition', labelPosition],
  ['startTip', (value) => value === null ? null : styleOption(value, knownTips)],
  ['endTip', (value) => value === null ? null : styleOption(value, knownTips)],
  ['dashGap', (value) => value === null ? null : styleOption(value, new Set(['wide']))],
  ['bend', bend], ['handRoute', handRoute],
  ['figure', (value) => value === null ? null : styleOption(value, new Set(Object.keys(figureShapes)))],
  ['lineStartArrow', (value) => styleOption(value, lineArrows)],
  ['lineEndArrow', (value) => styleOption(value, lineArrows)],
  ['fontWeight', (value) => styleOption(value, fontWeights)],
  ['fontStyle', (value) => styleOption(value, fontStyles)],
  ['textAlign', (value) => styleOption(value, textAlignments)],
  ['fontSize', (value) => dimension(value)], ['rotation', coordinate], ['layer', coordinate],
  ['rotationActive', (value) => {
    if (typeof value !== 'boolean') throw invalid('État de rotation invalide.');
    return value;
  }],
  ['turned', (value) => {
    if (typeof value !== 'boolean') throw invalid('État de rotation invalide.');
    return value;
  }],
  ['groupId', (value) => value === null ? null : identifier(value)],
  ['locked', (value) => {
    if (typeof value !== 'boolean') throw invalid('Verrou d’objet invalide.');
    return value;
  }],
  ['points', points], ['url', imageUrl], ['imageAlt', imageAlt], ['fromId', identifier], ['toId', identifier],
  ['attachmentId', (value) => value === null ? null : attachmentId(value)],
  ['cardDependency', (value) => {
    if (value !== true) throw invalid('Type de dépendance invalide.');
    return value;
  }],
  ['cardMirrorOf', identifier],
  ['linkUrl', objectLink],
  ['mindMapParentId', (value) => value === null ? null : identifier(value)],
  ['mindMapBranchStyle', mindMapBranchStyleInput],
  ['mindMapBranchLabel', mindMapBranchLabelInput],
  ['frameParentId', (value) => value === null ? null : identifier(value)],
  ['frameTitleHidden', (value) => {
    if (typeof value !== 'boolean') throw invalid('Visibilité du titre invalide.');
    return value;
  }],
  ['prototypeTargetId', (value) => value === null ? null : identifier(value)],
  ['prototypeBranch', prototypeBranchInput],
  ['prototypeControl', (value) => {
    if (value !== 'checkbox') throw invalid('Contrôle de prototype inconnu.');
    return value;
  }],
  ['cardStatus', (value) => taskOption(value, cardStatuses, 'Statut de carte inconnu.')],
  ['cardPriority', (value) => taskOption(value, cardPriorities, 'Priorité de carte inconnue.')],
  ['cardStartDate', cardStartDate],
  ['cardDueDate', cardDueDate],
  ['cardDescription', cardDescription],
  ['cardEstimate', cardEstimate],
  ['cardAssigneeId', cardAssignee],
]);

export function validateObjectFields(input, currentTags, { allowFontSizeReset = false, allowSketchReset = false, allowFillReset = false, allowTypographyReset = false, allowMindMapStyleReset = false, allowLineEndReset = false } = {}) {
  const fields = {};
  for (const [key, value] of Object.entries(requireRecord(input))) {
    const validate = fieldValidators.get(key);
    if (!validate) throw invalid('Propriété d’objet invalide.');
    if (value === null && (allowFontSizeReset && key === 'fontSize' || allowSketchReset && key === 'stickySketch'
      || allowFillReset && key === 'fill' || allowTypographyReset && stickyTypographyFields.has(key)
      || allowMindMapStyleReset && mindMapStyleFields.has(key) || allowLineEndReset && (key === 'fromId' || key === 'toId'))) fields[key] = null;
    else fields[key] = key === 'tags' && currentTags ? tagsInput(value, { existing: currentTags }) : validate(value);
  }
  return fields;
}
