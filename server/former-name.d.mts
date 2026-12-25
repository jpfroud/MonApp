type Written = 'table' | 'chart' | 'document';
export const sealedName: 'canevif';
export function writtenPrefix(name: Written): string;
export function prefixOf(name: Written, text: unknown): string | undefined;
export const formerStorage: { key: RegExp; drafts: string; draftScope: RegExp; tableViews: string; typing: string; caches: RegExp };
export const formerClipboard: { selection: string; tags: string; prefix: string; link: string };
