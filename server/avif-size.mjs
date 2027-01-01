/**
 * Pixels qu’un décodeur réserve pour une image AVIF : la plus grande des tailles annoncées par ses boîtes et de celle que porte le flux AV1
 * lui-même, seule à ne pas pouvoir mentir. `Infinity` si un flux AV1 existe sans que sa taille se lise en un temps borné. Sans rien de
 * propre à Node : la page l’emploie aussi.
 */
const children = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'iprp', 'ipco']);
/** Un en-tête de séquence se lit bit par bit, jusqu’à deux mille. */
const sequenceCost = 40;
/** Une photo assemblée déborde un peu de ses tuiles ; au-delà, elle ment sur sa taille. */
const tileMargin = 1.5;
/** Boîtes, extraits et unités lus : de quoi parcourir toute image permise, pas de quoi occuper le serveur. */
const stepLimit = 400_000;

function* boxes(view, text, from, to) {
  for (let at = from; at + 8 <= to;) {
    let size = view.getUint32(at);
    let body = at + 8;
    if (size === 1 && at + 16 <= to) { size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12); body = at + 16; }
    const end = size === 0 ? to : at + size;
    if (end < body || end > to) return;
    yield { type: text.slice(at + 4, at + 8), body, end };
    at = end;
  }
}

/** Lecture bit par bit ; au-delà de la fin, `over` le dit. */
function bitReader(bytes, from, to) {
  let at = from * 8;
  const bits = count => {
    let value = 0;
    for (let index = 0; index < count; index += 1, at += 1) value = value * 2 + (at >> 3 < to ? bytes[at >> 3] >> 7 - (at & 7) & 1 : 0);
    return value;
  };
  return { bits, over: () => at > to * 8 };
}

/** Taille maximale écrite dans l’en-tête de séquence (AV1, 5.5), et ce qu’il faut pour lire celui des images. */
function readSequence(bytes, from, to) {
  const { bits, over } = bitReader(bytes, from, to);
  const sequence = { reduced: false, timed: 0, idBits: 0, screen: 2, wholeMoves: 2 };
  bits(4);
  if (bits(1)) { sequence.reduced = true; bits(5); }
  else {
    let model = 0;
    let delay = 0;
    if (bits(1)) {
      bits(32); bits(32);
      const regular = bits(1);
      if (regular) {
        let zeros = 0;
        while (zeros < 32 && !over() && !bits(1)) zeros += 1;
        if (zeros < 32) bits(zeros);
      }
      model = bits(1);
      if (model) {
        delay = bits(5) + 1;
        bits(32); bits(5);
        const shown = bits(5) + 1;
        if (!regular) sequence.timed = shown;
      }
    }
    const shown = bits(1);
    const points = bits(5) + 1;
    for (let point = 0; point < points; point += 1) {
      bits(12);
      if (bits(5) > 7) bits(1);
      if (model && bits(1)) { bits(delay); bits(delay); bits(1); }
      if (shown && bits(1)) bits(4);
    }
  }
  const [width, height] = [bits(4) + 1, bits(4) + 1];
  sequence.pixels = (bits(width) + 1) * (bits(height) + 1);
  if (!sequence.reduced) {
    if (bits(1)) { const difference = bits(4) + 2; sequence.idBits = difference + bits(3) + 1; }
    bits(3);
    bits(4);
    if (bits(1)) bits(2);
    if (!bits(1)) sequence.screen = bits(1);
    if (sequence.screen && !bits(1)) sequence.wholeMoves = bits(1);
  }
  if (over()) sequence.pixels = Infinity;
  return sequence;
}

/** Vrai si une image du flux écrit sa propre taille (AV1, 5.9.2) : un décodeur la suivrait, même au-delà de celle de la séquence. */
function resizes(bytes, from, to, sequence) {
  if (sequence.reduced) return false;
  const { bits } = bitReader(bytes, from, to);
  if (bits(1)) return false;
  const kind = bits(2);
  const shown = bits(1);
  if (shown) bits(sequence.timed);
  else bits(1);
  if (kind === 3) return true;
  if (kind !== 0 || !shown) bits(1);
  bits(1);
  const screen = sequence.screen === 2 ? bits(1) : sequence.screen;
  if (screen && sequence.wholeMoves === 2) bits(1);
  bits(sequence.idBits);
  return bits(1) === 1;
}

/** Le plus grand en-tête de séquence d’une suite d’unités AV1. */
function streamPixels(bytes, from, to, step, state) {
  let largest = 0;
  for (let at = from; at < to;) {
    step();
    const header = bytes[at];
    // Un décodeur tolérant lirait la suite : ce qui ne se suit pas pas à pas se refuse.
    if (header & 0x80) return Infinity;
    at += header & 4 ? 2 : 1;
    let size = to - at;
    if (header & 2) {
      size = 0;
      for (let index = 0; index < 8 && at < to; index += 1) {
        const byte = bytes[at++];
        size += (byte & 0x7f) * 2 ** (7 * index);
        if (!(byte & 0x80)) break;
      }
    }
    const end = at + size;
    if (end > to) return Infinity;
    const kind = header >> 3 & 15;
    if (kind === 1) {
      step(sequenceCost);
      state.sequence = readSequence(bytes, at, end);
      largest = Math.max(largest, state.sequence.pixels);
    } else if ([3, 6, 7].includes(kind) && state.sequence && resizes(bytes, at, end, state.sequence)) return Infinity;
    at = end;
  }
  return largest;
}

export function avifPixels(bytes, text) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let largest = 0;
  let steps = 0;
  const step = (cost = 1) => { steps += cost; if (steps > stepLimit) throw new RangeError('AVIF trop complexe.'); };
  const area = (width, height) => { largest = Math.max(largest, width * height); };
  const stream = (from, to, source = bytes, state = {}) => { const pixels = streamPixels(source, from, Math.min(to, source.length), step, state); area(pixels, 1); return pixels; };
  /** Une image codée dont le flux ne dit pas la taille ne s’affiche pas : mieux vaut la refuser que la croire. */
  const coded = pixels => { area(pixels || Infinity, 1); };
  function readAnnouncements() {
    // Les annonces se cherchent partout, même hors de leur boîte habituelle.
    const each = (name, room, read) => { for (let at = text.indexOf(name); at >= 0 && at + room <= bytes.length; at = text.indexOf(name, at + 4)) { step(); read(at); } };
    each('ispe', 16, at => area(view.getUint32(at + 8), view.getUint32(at + 12)));
    each('av01\0\0\0\0\0\0', 32, at => { if (view.getUint16(at + 10) === 1) area(view.getUint16(at + 28), view.getUint16(at + 30)); });
    // Au plus long, pour la seule version 1, dont les dates tiennent sur huit octets.
    each('tkhd', 88, at => {
      const size = at + (bytes[at + 4] === 1 ? 92 : 80);
      if (size + 8 <= bytes.length) area(view.getUint32(size) / 65_536, view.getUint32(size + 4) / 65_536);
    });
    // La configuration répète parfois l’en-tête de séquence.
    each('av1C', 8, at => { const end = at - 4 + (at >= 4 ? view.getUint32(at - 4) : 0); if (end > at + 8) stream(at + 8, end); });
  }

  function readItems(from, to) {
    const items = new Map();
    const seen = new Set();
    const parts = new Map();
    const grids = new Map();
    const pictures = new Map();
    let copied = 0;
    let inside = 0;
    let places = null;
    for (const box of boxes(view, text, from + 4, to)) {
      step();
      if (box.type === 'idat') inside = box.body;
      else if (box.type === 'iloc') places = box;
      else if (box.type === 'iref') {
        const wide = bytes[box.body] ? 4 : 2;
        const id = at => wide === 4 ? view.getUint32(at) : view.getUint16(at);
        for (const { type, body, end } of boxes(view, text, box.body + 4, box.end)) {
          step();
          if (type !== 'dimg' || body + wide + 2 > end) continue;
          if (parts.has(id(body))) throw new RangeError('AVIF with repeated tiles.');
          const listed = [];
          for (let at = body + wide + 2; at + wide <= end; at += wide) { step(); listed.push(id(at)); }
          parts.set(id(body), listed);
        }
      } else if (box.type === 'iinf') {
        for (const { type, body, end } of boxes(view, text, box.body + (bytes[box.body] ? 8 : 6), box.end)) {
          step();
          if (type !== 'infe' || body + 12 > end) continue;
          const wide = bytes[body] === 3;
          items.set(wide ? view.getUint32(body + 4) : view.getUint16(body + 4), text.slice(body + (wide ? 10 : 8), body + (wide ? 14 : 12)));
        }
      }
    }
    if (!places) return;
    let at = places.body;
    const version = bytes[at];
    const sizes = [bytes[at + 4] >> 4, bytes[at + 4] & 15, bytes[at + 5] >> 4, version ? bytes[at + 5] & 15 : 0];
    at += 6;
    const number = size => { let value = 0; for (let index = 0; index < size; index += 1) value = value * 256 + (bytes[at + index] ?? 0); at += size; return value; };
    const count = number(version === 2 ? 4 : 2);
    for (let item = 0; item < count && at < places.end; item += 1) {
      const id = number(version === 2 ? 4 : 2);
      if (seen.has(id)) throw new RangeError('AVIF with repeated items.');
      seen.add(id);
      const type = items.get(id);
      const method = version ? number(2) & 15 : 0;
      number(2);
      const base = number(sizes[2]);
      const extents = number(2);
      const pieces = [];
      let total = 0;
      for (let extent = 0; extent < extents; extent += 1) {
        step();
        number(sizes[3]);
        const start = number(sizes[0]) + base + (method === 1 ? inside : 0);
        const piece = bytes.subarray(start, start + (number(sizes[1]) || bytes.length));
        total += piece.length;
        if (total > bytes.length) throw new RangeError('AVIF with overlapping extents.');
        pieces.push(piece);
      }
      if (type !== 'av01' && type !== 'grid') continue;
      let data = pieces[0] ?? new Uint8Array(0);
      if (pieces.length > 1) {
        copied += total;
        if (copied > 2 * bytes.length) throw new RangeError('AVIF with overlapping extents.');
        data = new Uint8Array(total);
        let filled = 0;
        for (const piece of pieces) { data.set(piece, filled); filled += piece.length; }
      }
      if (method > 1) coded(0);
      else if (type === 'av01') {
        const pixels = stream(0, data.length, data);
        coded(pixels);
        pictures.set(id, pixels);
      } else {
        grids.set(id, (data[2] + 1) * (data[3] + 1));
        const size = new DataView(data.buffer, data.byteOffset, data.length);
        if (data[1] & 1) area(size.getUint32(4), size.getUint32(8));
        else area(size.getUint16(4), size.getUint16(6));
      }
    }
    const largestPicture = Math.max(0, ...pictures.values());
    for (const [id, tiles] of grids) {
      // Une photo peut porter aussi un aperçu, qui n’est pas une tuile. Sans la liste attendue, on compte au plus large.
      const listed = parts.get(id);
      area((listed?.length === tiles ? listed.reduce((sum, part) => sum + (pictures.get(part) ?? largestPicture), 0) : tiles * largestPicture) / tileMargin, 1);
    }
  }

  function readTrack(parts) {
    const { stsd, stsz, stsc, stco, co64 } = parts;
    if (!stsd || !text.slice(stsd.body, stsd.end).includes('av01')) return;
    const chunks = stco ?? co64;
    if (!stsz || !stsc || !chunks) return coded(0);
    const same = view.getUint32(stsz.body + 4);
    const samples = view.getUint32(stsz.body + 8);
    const [groups, total] = [view.getUint32(stsc.body + 4), view.getUint32(chunks.body + 4)];
    let sample = 0;
    let group = 0;
    let found = 0;
    const state = {};
    for (let chunk = 0; chunk < total && sample < samples; chunk += 1) {
      step();
      while (group + 1 < groups && stsc.body + 24 + group * 12 <= stsc.end && view.getUint32(stsc.body + 8 + (group + 1) * 12) <= chunk + 1) group += 1;
      const entry = chunks.body + 8 + chunk * (co64 ? 8 : 4);
      if (entry + (co64 ? 8 : 4) > chunks.end || stsc.body + 20 + group * 12 > stsc.end) break;
      let start = co64 ? view.getUint32(entry) * 2 ** 32 + view.getUint32(entry + 4) : view.getUint32(entry);
      const held = view.getUint32(stsc.body + 12 + group * 12);
      for (let index = 0; index < held && sample < samples && start < bytes.length; index += 1, sample += 1) {
        const place = stsz.body + 12 + sample * 4;
        step();
        if (!same && place + 4 > stsz.end) throw new RangeError('Truncated AVIF.');
        const size = same || view.getUint32(place);
        if (!size) continue;
        found = Math.max(found, stream(start, start + size, bytes, state));
        start += size;
      }
    }
    coded(found);
  }

  function walk(from, to) {
    const parts = {};
    for (const box of boxes(view, text, from, to)) {
      step();
      // La forme abrégée d’AVIF range ses tailles ailleurs ; aucun navigateur suivi ne l’écrit.
      if (box.type === 'mini') coded(0);
      else if (box.type === 'meta') readItems(box.body, box.end);
      else if (children.has(box.type)) walk(box.body, box.end);
      else parts[box.type] ??= box;
    }
    readTrack(parts);
  }
  try {
    readAnnouncements();
    walk(0, bytes.length);
  } catch (error) {
    if (error instanceof RangeError) return Infinity;
    throw error;
  }
  return largest;
}
