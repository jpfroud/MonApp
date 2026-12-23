export const pictogramPrefix: string;
export const drawingOffset: number;
export function latin(bytes: Uint8Array): string;
export function bytesOf(text: string): Uint8Array;
export function chunk(type: string, data: Uint8Array): Uint8Array;
export function pictogramPalette(color: string): string;
export function pictogramColor(url?: string | null): string | undefined;
export function recolorPictogram(url: string, color: string): string;
export function namesItsIcon(url: string): boolean;
