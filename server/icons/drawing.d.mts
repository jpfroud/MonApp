export const iconSize: number;
export const rowBytes: number;
export function iconRows(path: string): Uint8Array;
export function cropRows(rows: Uint8Array, crop: { left: number; top: number; width: number; height: number }): Uint8Array;
