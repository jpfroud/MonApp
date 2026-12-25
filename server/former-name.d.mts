export type FormerContent = 'table' | 'chart' | 'document';

export function writtenPrefix(name: FormerContent): string;
export function prefixOf(name: FormerContent, text: unknown): string | undefined;
