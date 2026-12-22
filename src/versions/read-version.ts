import { normalizeNativeRichTextFormats, normalizeNativeTableTextFormats } from '../../server/board-native-rich-text.mjs';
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
};

/** Contenu d’une version, avec ses mises en forme vérifiées. */
export async function readVersion(request: ApiRequest, { boardId, accountId, versionId }: { boardId: string; accountId: string; versionId: string },
  signal: AbortSignal): Promise<VersionContent> {
  const content = await request<VersionContent>(`/boards/${encodeURIComponent(boardId)}/versions/${encodeURIComponent(versionId)}`, 'GET', undefined, signal, {
    'X-MonApp-Account': accountId, 'X-MonApp-Version-Text-Formats': '1', 'X-MonApp-Version-Shape-Labels': '1',
    'X-MonApp-Version-Table-Text-Formats': '1', 'X-MonApp-Version-Table-Text-Links': '1',
  });
  return { ...content,
    ...(content.textFormats !== undefined && {
      textFormats: normalizeNativeRichTextFormats(content.textFormats, content.objects, { shapeLabels: content.shapeLabels === true }),
    }),
    ...(content.tableTextFormats !== undefined && {
      tableTextFormats: normalizeNativeTableTextFormats(content.tableTextFormats, content.objects, content.tableFields),
    }),
  };
}
