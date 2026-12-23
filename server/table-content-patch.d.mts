export function isTableContentField(field: string): boolean;
export function tableObjectPatch<Patch extends object>(patch: Patch): Omit<Patch, 'tableFields' | 'tableRowLayout'>;
