/** GIF uni, une couleur par image, sans compression : `frames` sont des couleurs [r, v, b], `comment` un texte à retirer. */
export function plainGif(width, height, frames, { delay = 10, comment = '' } = {}) {
  const word = value => [value & 255, value >> 8];
  const blocks = bytes => {
    const parts = [];
    for (let index = 0; index < bytes.length; index += 255) parts.push(Buffer.from([Math.min(255, bytes.length - index)]), Buffer.from(bytes.slice(index, index + 255)));
    return Buffer.concat([...parts, Buffer.from([0])]);
  };
  const colors = Buffer.alloc(3 * 128);
  frames.forEach((color, index) => Buffer.from(color).copy(colors, index * 3));
  const picture = index => {
    // Codes de huit bits : effacer la table avant qu’elle ne passe à neuf.
    const codes = [];
    for (let pixel = 0; pixel < width * height; pixel += 1) {
      if (pixel % 120 === 0) codes.push(0x80);
      codes.push(index);
    }
    codes.push(0x81);
    return Buffer.concat([Buffer.from([0x21, 0xf9, 4, 4, ...word(delay), 0, 0, 0x2c, 0, 0, 0, 0, ...word(width), ...word(height), 0, 7]), blocks(codes)]);
  };
  return Buffer.concat([Buffer.from('GIF89a'), Buffer.from([...word(width), ...word(height), 0xf6, 0, 0]), colors,
    Buffer.from([0x21, 0xff, 11]), Buffer.from('NETSCAPE2.0'), Buffer.from([3, 1, 0, 0, 0]),
    ...(comment ? [Buffer.from([0x21, 0xfe]), blocks([...Buffer.from(comment)])] : []), ...frames.map((_, index) => picture(index)), Buffer.from([0x3b])]);
}
