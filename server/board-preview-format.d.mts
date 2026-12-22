import type { BoardObject } from '../src/model';

/** Objet allégé d’une miniature ; `lines` compte les lignes d’un texte trop petit pour être lu. */
export type PreviewObject = BoardObject & { lines?: number };
/** `tagColors` : étiquettes colorées portées par les post-it envoyés. */
export interface PackedPreview { styles: unknown[]; objects: unknown[][]; tagColors?: unknown }
export function packPreview(objects: readonly PreviewObject[]): PackedPreview;
export function unpackPreview(preview: PackedPreview): PreviewObject[];
