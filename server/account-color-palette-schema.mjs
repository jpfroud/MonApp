import { openScratchDatabase } from './database.mjs';

// The bridge can recognize this one future additive schema. Installation is a separate operation.
export const accountColorPaletteSchema = `
  CREATE TABLE IF NOT EXISTS account_color_palettes (
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    colors TEXT NOT NULL CHECK (json_valid(colors) AND json_type(colors) = 'array' AND json_array_length(colors) <= 24)
  ) STRICT, WITHOUT ROWID;
`;

export function installAccountColorPaletteTable(db) {
  const reference = openScratchDatabase();
  try {
    reference.exec(accountColorPaletteSchema);
    const definition = "SELECT sql FROM main.sqlite_schema WHERE name = 'account_color_palettes' AND type = 'table'";
    db.exec(accountColorPaletteSchema);
    if (db.prepare(definition).get()?.sql !== reference.prepare(definition).get().sql) {
      throw new Error('Unsupported account color palette schema');
    }
  } finally { reference.close(); }
}
