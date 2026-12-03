export function isJfifSegment(bytes: Uint8Array): boolean;

export function inspectJpegStructure(bytes: Uint8Array, options: {
  maxBytes: number;
  invalidJpeg: () => Error;
  tooLarge?: () => Error;
  validateDimensions: (width: number, height: number) => void;
  validateMetadata: (marker: number, bytes: Uint8Array, first: boolean, beforeScan: boolean) => boolean;
  maxMetadataBytes?: number;
  requireStableProgressiveQuantizers?: boolean;
}): { width: number; height: number };
