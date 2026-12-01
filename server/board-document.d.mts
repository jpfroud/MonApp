export type BoardDocumentBlock =
  | { id: string; kind: 'paragraph' | 'heading' | 'bullet'; text: string }
  | { id: string; kind: 'checklist'; text: string; checked: boolean };

export type BoardDocumentBlockKind = BoardDocumentBlock['kind'];

export interface BoardDocument {
  title: string;
  blocks: BoardDocumentBlock[];
}

export const boardDocumentLimits: Readonly<{ title: 160; block: 2000; blocks: 64; encoded: 8192 }>;
export function blankBoardDocument(): BoardDocument;
export function encodeBoardDocument(document: BoardDocument): string;
export function decodeBoardDocument(value: unknown): BoardDocument | null;
export function boardDocumentText(document: BoardDocument): string;
export function boardDocumentMarkdown(document: BoardDocument): string;
