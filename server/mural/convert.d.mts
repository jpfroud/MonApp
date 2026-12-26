import type { BoardObject } from '../../src/model';

export type MuralReportEntry = { level: 'lost' | 'simplified'; type: string; label: string; reason: string; x?: number; y?: number; objectId?: string };
export type MuralReport = { counts: { imported: number; simplified: number; lost: number }; entries: MuralReportEntry[]; general: string[] };
export type MuralScene = { objects: BoardObject[]; textFormats: { objectId: string; format: unknown }[]; background?: 'white'; stickyTags?: { label: string; color?: string }[] };
export type ConvertedMural = { name: string; scene: MuralScene; missingImages: string[]; importable: boolean; report: MuralReport };
export const muralConversionLimits: Readonly<{ widgets: number; objects: number; text: number; entries: number }>;
export function convertMural(source: unknown, options?: { images?: ReadonlyMap<string, { url: string; cropped?: boolean }> }): ConvertedMural;
export function muralReportText(result: Pick<ConvertedMural, 'name' | 'report'>): string;
