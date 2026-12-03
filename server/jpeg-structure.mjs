const maxMarkers = 128;
const maxScans = 64;

function word(bytes, index) {
  return bytes[index] * 256 + bytes[index + 1];
}

export function isJfifSegment(bytes) {
  const signature = [0x4a, 0x46, 0x49, 0x46, 0];
  return bytes.length === 14 && signature.every((value, index) => bytes[index] === value)
    && bytes[5] === 1 && bytes[6] <= 2 && bytes[7] <= 2
    && word(bytes, 8) > 0 && word(bytes, 10) > 0 && bytes[12] === 0 && bytes[13] === 0;
}

function readFrame(bytes, start, end, progressive, invalidJpeg, validateDimensions) {
  if (end - start < 6 || bytes[start] !== 8) throw invalidJpeg();
  const height = word(bytes, start + 1);
  const width = word(bytes, start + 3);
  validateDimensions(width, height);
  const count = bytes[start + 5];
  if ((count !== 1 && count !== 3) || end - start !== 6 + 3 * count) throw invalidJpeg();
  const components = new Map();
  let blocks = 0;
  for (let offset = start + 6; offset < end; offset += 3) {
    const id = bytes[offset];
    const horizontal = bytes[offset + 1] >> 4;
    const vertical = bytes[offset + 1] & 15;
    const quantizer = bytes[offset + 2];
    if (components.has(id) || horizontal < 1 || horizontal > 4 || vertical < 1 || vertical > 4 || quantizer > 3) throw invalidJpeg();
    blocks += horizontal * vertical;
    components.set(id, { quantizer, coefficients: new Int8Array(64).fill(-1) });
  }
  if (count > 1 && blocks > 10) throw invalidJpeg();
  return { width, height, progressive, components };
}

function readQuantizers(bytes, start, end, tables, invalidJpeg) {
  if (start === end || (end - start) % 65) throw invalidJpeg();
  for (let offset = start; offset < end; offset += 65) {
    const id = bytes[offset];
    const values = bytes.subarray(offset + 1, offset + 65);
    if (id > 3 || values.includes(0)) throw invalidJpeg();
    const previous = tables.get(id);
    if (!previous || !values.every((value, index) => value === previous[index])) tables.set(id, values);
  }
}

function readHuffmanTables(bytes, start, end, tables, invalidJpeg) {
  if (start === end) throw invalidJpeg();
  let offset = start;
  while (offset < end) {
    if (end - offset < 17) throw invalidJpeg();
    const id = bytes[offset++];
    if (id > 0x13 || (id & 15) > 3) throw invalidJpeg();
    let space = 1;
    let symbols = 0;
    for (let index = 0; index < 16; index++) {
      const count = bytes[offset++];
      space = 2 * space - count;
      if (space <= 0) throw invalidJpeg();
      symbols += count;
    }
    if (!symbols || symbols > 256 || end - offset < symbols) throw invalidJpeg();
    for (const value of bytes.subarray(offset, offset + symbols)) {
      if (id < 0x10 ? value > 11 : (value & 15) > 10) throw invalidJpeg();
    }
    tables.add(id);
    offset += symbols;
  }
}

function validateScan(bytes, start, end, frame, quantizers, huffman, invalidJpeg, requireStableProgressiveQuantizers) {
  const count = bytes[start];
  if (!count || count > frame.components.size || end - start !== 4 + 2 * count) throw invalidJpeg();
  const first = bytes[end - 3];
  const last = bytes[end - 2];
  const high = bytes[end - 1] >> 4;
  const low = bytes[end - 1] & 15;
  if (frame.progressive) {
    if (last < first || last > 63 || (first === 0 ? last !== 0 : count !== 1) || low > 13 || high > 13 || (high && high !== low + 1)) {
      throw invalidJpeg();
    }
  } else if (first !== 0 || last !== 63 || high || low) throw invalidJpeg();

  const seen = new Set();
  for (let offset = start + 1; offset < end - 3; offset += 2) {
    const id = bytes[offset];
    const dc = bytes[offset + 1] >> 4;
    const ac = bytes[offset + 1] & 15;
    const component = frame.components.get(id);
    const quantizerTable = quantizers.get(component?.quantizer);
    const needsDc = first === 0 && high === 0;
    const needsAc = !frame.progressive || first > 0;
    if (!component || seen.has(id) || dc > 3 || ac > 3 || !quantizerTable
      || (needsDc && !huffman.has(dc)) || (needsAc && !huffman.has(0x10 | ac))) throw invalidJpeg();
    if (frame.progressive && requireStableProgressiveQuantizers) {
      // T.81 B.2.2 keeps the active table unchanged across this component's progressive scans.
      component.quantizerTable ??= quantizerTable;
      if (component.quantizerTable !== quantizerTable) throw invalidJpeg();
    }
    seen.add(id);
    const values = component.coefficients;
    if (first > 0 && values[0] < 0) throw invalidJpeg();
    for (let index = first; index <= last; index++) {
      if (values[index] !== (high || -1)) throw invalidJpeg();
      values[index] = low;
    }
  }
}

function nextScanMarker(bytes, start, restartInterval, invalidJpeg) {
  let foundData = false;
  let restart = 0;
  for (let offset = start; offset < bytes.length;) {
    if (bytes[offset++] !== 0xff) { foundData = true; continue; }
    const marker = offset - 1;
    while (bytes[offset] === 0xff) offset++;
    const value = bytes[offset++];
    if (value === 0 && offset === marker + 2) { foundData = true; continue; }
    if (value >= 0xd0 && value <= 0xd7) {
      if (!foundData || !restartInterval || value !== 0xd0 + restart % 8) throw invalidJpeg();
      restart++;
      foundData = false;
      continue;
    }
    if (value && foundData) return marker;
    throw invalidJpeg();
  }
  throw invalidJpeg();
}

export function inspectJpegStructure(bytes, {
  maxBytes, invalidJpeg, tooLarge = invalidJpeg, validateDimensions, validateMetadata, maxMetadataBytes = maxBytes,
  requireStableProgressiveQuantizers = false,
}) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 || word(bytes, 0) !== 0xffd8 || word(bytes, bytes.length - 2) !== 0xffd9) {
    throw invalidJpeg();
  }
  if (bytes.length > maxBytes) throw tooLarge();

  let offset = 2;
  let frame;
  let markers = 0;
  let scans = 0;
  let restartInterval = 0;
  let metadataBytes = 0;
  const quantizers = new Map();
  const huffman = new Set();
  // T.81 Annex B marker structure. Scan data is bounded and checked for framing, with no coefficient decoding.
  while (offset < bytes.length && ++markers <= maxMarkers) {
    const markerStart = offset;
    if (bytes[offset++] !== 0xff) throw invalidJpeg();
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9) {
      if (offset !== bytes.length || !frame || !scans || [...frame.components.values()].some(({ coefficients }) => coefficients[0] < 0)) {
        throw invalidJpeg();
      }
      return { width: frame.width, height: frame.height };
    }

    const size = word(bytes, offset);
    const start = offset + 2;
    const end = offset + size;
    if (!(size >= 2 && end <= bytes.length - 2)) throw invalidJpeg();
    offset = end;
    switch (marker) {
      case 0xc0:
      case 0xc2:
        if (frame) throw invalidJpeg();
        frame = readFrame(bytes, start, end, marker === 0xc2, invalidJpeg, validateDimensions);
        break;
      case 0xdb:
        readQuantizers(bytes, start, end, quantizers, invalidJpeg);
        break;
      case 0xc4:
        readHuffmanTables(bytes, start, end, huffman, invalidJpeg);
        break;
      case 0xdd:
        if (size !== 4) throw invalidJpeg();
        restartInterval = word(bytes, start);
        break;
      case 0xda:
        if (!frame || ++scans > maxScans) throw invalidJpeg();
        validateScan(bytes, start, end, frame, quantizers, huffman, invalidJpeg, requireStableProgressiveQuantizers);
        offset = nextScanMarker(bytes, end, restartInterval, invalidJpeg);
        break;
      default:
        if (marker !== 0xfe && !(marker >= 0xe0 && marker <= 0xef)) throw invalidJpeg();
        metadataBytes += end - markerStart;
        if (metadataBytes > maxMetadataBytes || !validateMetadata(marker, bytes.subarray(start, end), markerStart === 2, scans === 0)) {
          throw invalidJpeg();
        }
    }
  }
  throw invalidJpeg();
}
