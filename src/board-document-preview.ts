import { boardDocumentText, decodeBoardDocument } from '../server/board-document.mjs';
import { t } from './i18n/text.ts';

type Source = { text?: string };
type Box = { x: number; y: number; w: number; h: number };
type TextLine = { x: number; y: number; text: string; weight: number; size: number; color: string };

export const documentPreviewStyle = {
  paper: '#ffffff', border: '#beccdc', type: '#235b58', title: '#152437', body: '#425369', radius: 10,
};

function makePreview(object: Source) {
  const document = decodeBoardDocument(object.text);
  const rows = (document?.blocks ?? []).filter(block => block.text.trim()).slice(0, 10).map(block => {
    const content = block.text.trim().replace(/\s+/gu, ' ');
    const prefix = block.kind === 'bullet' ? '•  ' : block.kind === 'checklist' ? (block.checked ? '✓  ' : '□  ') : '';
    const excerpt = content.slice(0, 180).replace(/[\uD800-\uDBFF]$/u, '');
    return { text: `${prefix}${excerpt}${content.length > 180 ? '…' : ''}`, heading: block.kind === 'heading' };
  });
  return { title: document?.title.trim() || t('Document sans titre'), text: document ? boardDocumentText(document) : '', rows };
}

const previews = new WeakMap<Source, ReturnType<typeof makePreview>>();

export function boardDocumentPreview(object: Source) {
  const existing = previews.get(object);
  if (existing) return existing;
  const preview = makePreview(object);
  previews.set(object, preview);
  return preview;
}

export function layoutDocumentPreview(object: Source & Box) {
  const margin = Math.min(22, object.w / 8, object.h / 8);
  const x = object.x + margin;
  const clip = { x, y: object.y + margin, w: object.w - margin * 2, h: object.h - margin * 2 };
  const lines: TextLine[] = [];
  if (clip.w < 32 || clip.h < 14) return { clip, lines };
  const preview = boardDocumentPreview(object);
  const style = documentPreviewStyle;
  let y = clip.y + 11;
  const bottom = clip.y + clip.h;
  lines.push({ x, y, text: t('Document'), weight: 650, size: 11, color: style.type });
  y += 31;
  if (y > bottom) return { clip, lines };
  lines.push({ x, y, text: preview.title, weight: 700, size: 23, color: style.title });
  y += 27;
  for (const row of preview.rows) {
    if (y > bottom) break;
    lines.push({ x, y, text: row.text, weight: row.heading ? 700 : 500, size: row.heading ? 15 : 13,
      color: row.heading ? style.title : style.body });
    y += row.heading ? 23 : 19;
  }
  return { clip, lines };
}
