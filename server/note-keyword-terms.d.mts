export function noteKeywordTerms(text: string): Iterable<string>;
export function sharedNoteKeywords(notes: readonly { text?: string }[]): [string, number[]][];
