import { carryHighlights, withRichTextHighlights, type BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import type { VisitorSnapshot } from '../visitor-board-api';
import type { VisitorScene } from './edits';

/** Formats de la visite avec le surlignage posé par les membres, reporté sur ce que l’invité vient d’écrire. */
export function highlightedFormats(snapshot: Pick<VisitorSnapshot, 'objects' | 'textFormats' | 'textHighlights'> | null | undefined, scene: VisitorScene) {
  if (!snapshot?.textHighlights?.length) return scene.formats;
  const formats = new Map(scene.formats);
  const saved = new Map(snapshot.textFormats?.map(({ objectId, format }) => [objectId, format]));
  const read = new Map(snapshot.objects.map(({ id, text }) => [id, text ?? null]));
  const texts = new Map(scene.objects.map(({ id, text }) => [id, text ?? null]));
  for (const { objectId, marks } of snapshot.textHighlights) {
    const text = texts.get(objectId);
    if (text === undefined) continue;
    let format: BoardLabelTextFormat | null;
    try {
      format = carryHighlights(withRichTextHighlights(saved.get(objectId) ?? null, marks, read.get(objectId) ?? null), scene.formats.get(objectId) ?? null, text);
    } catch { continue; }
    if (format) formats.set(objectId, format);
  }
  return formats;
}
