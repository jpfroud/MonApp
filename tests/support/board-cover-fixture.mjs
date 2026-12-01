export function jpegSegment(marker, payload) {
  const size = payload.length + 2;
  return Buffer.from([0xff, marker, size >> 8, size & 255, ...payload]);
}

// Each 8 × 8 grayscale block has zero DC difference and an AC end-of-block.
export function boardCoverJpeg(quantizer = 1) {
  const codes = [1, ...Array(15).fill(0), 0];
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    jpegSegment(0xdb, [0, ...Array(64).fill(quantizer)]),
    jpegSegment(0xc0, [8, 1, 14, 1, 224, 1, 1, 0x11, 0]),
    jpegSegment(0xc4, [0, ...codes, 0x10, ...codes]),
    jpegSegment(0xda, [1, 1, 0, 0, 63, 0]),
    Buffer.alloc(Math.ceil(480 / 8) * Math.ceil(270 / 8) * 2 / 8),
    Buffer.from([0xff, 0xd9]),
  ]);
}
