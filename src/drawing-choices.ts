import { drawingLookFields } from '../server/drawing-looks.mjs';

/** Champs qu’une version précédente ne connaît pas ; le `snapshot` les annonce ensemble par `drawingChoices`. */
export const drawingChoiceFields = ['turned', ...drawingLookFields.filter(field => field !== 'handRoute')] as const;
