// The bridge can recognize this one future additive schema. Installation is a separate operation.
export const accountColorPaletteSchema = `
  CREATE TABLE IF NOT EXISTS account_color_palettes (
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    colors TEXT NOT NULL CHECK (json_valid(colors) AND json_type(colors) = 'array' AND json_array_length(colors) <= 24)
  ) STRICT, WITHOUT ROWID;
`;
