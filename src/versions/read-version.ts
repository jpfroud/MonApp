import { normalizeNativeRichTextFormats, normalizeNativeTableTextFormats, normalizeNativeTextBackgrounds } from '../../server/board-native-rich-text.mjs';
import type { BoardCellTextFormat, BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import type { TableFieldArchive } from '../../server/table-field-data.mjs';
import type { BoardBackground } from '../board-background';
import type { ApiRequest, BoardObject, BoardVersion } from '../model';
import type { TimelineMilestone } from '../timeline-milestone';

export type VersionContent = {
  version: BoardVersion;
  objects: BoardObject[];
  presentation?: { frameIds: string[]; background: BoardBackground };
  timelineMilestones?: TimelineMilestone[];
  tableFields?: TableFieldArchive;
  textFormats?: { objectId: string; format: BoardLabelTextFormat }[];
  shapeLabels?: true;
  tableTextFormats?: { objectId: string; format: BoardCellTextFormat }[];
  textBackgrounds?: { objectId: string; color: string }[];
  /** Fond du tableau à cette date, si ce n’était pas le fond d’origine ; absent d’une version d’avant la 1.0.5. */
  background?: BoardBackground;
};

/** Ce que cette page sait lire d’une version : sans ces en-têtes, le service la rend sans ses mises en forme. */
export const versionFormatHeaders = {
  'X-Canevif-Version-Text-Formats': '1', 'X-Canevif-Version-Shape-Labels': '1',
  'X-Canevif-Version-Table-Text-Formats': '1', 'X-Canevif-Version-Table-Text-Links': '1',
  'X-Canevif-Text-Highlights': '1', 'X-Canevif-Version-Text-Backgrounds': '1',
};

export function withCheckedFormats<Content extends Omit<VersionContent, 'version'>>(content: Content): Content {
  return { ...content,
    ...(content.textFormats !== undefined && {
      textFormats: normalizeNativeRichTextFormats(content.textFormats, content.objects, { shapeLabels: content.shapeLabels === true }),
    }),
    ...(content.tableTextFormats !== undefined && {
      tableTextFormats: normalizeNativeTableTextFormats(content.tableTextFormats, content.objects, content.tableFields),
    }),
    ...(content.textBackgrounds !== undefined && { textBackgrounds: normalizeNativeTextBackgrounds(content.textBackgrounds, content.objects) }),
  };
}

/** Contenu d’une version, avec ses mises en forme vérifiées. */
export async function readVersion(request: ApiRequest, { boardId, accountId, versionId }: { boardId: string; accountId: string; versionId: string },
  signal: AbortSignal): Promise<VersionContent> {
  return withCheckedFormats(await request<VersionContent>(`/boards/${encodeURIComponent(boardId)}/versions/${encodeURIComponent(versionId)}`,
    'GET', undefined, signal, { 'X-Canevif-Account': accountId, ...versionFormatHeaders }));
}
