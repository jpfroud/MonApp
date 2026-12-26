import type { IconCrop } from './color.mjs';
export function encodeIcon(id: string, path: string, color: string): string;
export function iconDrawing(id: string, pixels: Uint8Array): string;
export function croppedIconDrawing(id: string, corner: { left: number; top: number }, pixels: Uint8Array): string;
export function encodeCroppedIcon(id: string, path: string, color: string, crop: IconCrop): string;
export function croppedIconPixels(drawing: string, crop: { id: string; left: number; top: number }): Uint8Array | undefined;
