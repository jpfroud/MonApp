export const visitorGeometryFields: readonly string[];
export const visitorRemovalLimit: number;
export const visitorStickyAppearanceFields: ReadonlySet<string>;
export const visitorEditableFields: ReadonlyMap<string, ReadonlySet<string>>;
export const visitorCreationFields: ReadonlyMap<string, ReadonlySet<string>>;
export const visitorRemovableFields: ReadonlySet<string>;
export const visitorFormattedTypes: ReadonlySet<string>;
export function scalesStroke(object: { type: string; w: number; h: number; points?: { x: number; y: number }[] | null }, patch: Record<string, unknown>): boolean;
