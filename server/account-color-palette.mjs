import { invalid, RequestError } from './validation.mjs';

export function accountColorPaletteInput(input) {
  const { colors, revision } = input ?? {};
  if (!input || Object.keys(input).length !== 2 || !Object.hasOwn(input, 'colors') || !Object.hasOwn(input, 'revision')
    || !Array.isArray(colors) || colors.length > 24 || !colors.every(color => typeof color === 'string' && color.length === 7 && /^#[0-9a-f]{6}$/u.test(color))
    || new Set(colors).size !== colors.length || !Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) {
    throw invalid('Palette personnelle invalide.');
  }
  return { colors, revision };
}

export function createAccountColorPalette(db, transaction, requireCurrentSession) {
  function requirePalette(userId, sessionHash) {
    requireCurrentSession(userId, sessionHash, Date.now());
    if (!db.prepare("SELECT 1 FROM main.sqlite_schema WHERE name = 'account_color_palettes' AND type = 'table'").get()) {
      throw new RequestError(404, 'not_found', 'Ressource introuvable.');
    }
  }

  function conflict() {
    throw new RequestError(409, 'color_palette_revision_conflict', 'La palette a changé. Actualisez-la avant de réessayer.');
  }

  return {
    read(userId, sessionHash) {
      return transaction(() => {
        requirePalette(userId, sessionHash);
        const row = db.prepare('SELECT colors, revision FROM account_color_palettes WHERE user_id = ?').get(userId);
        return row ? { colors: JSON.parse(row.colors), revision: row.revision } : { colors: [], revision: 0 };
      }, 'DEFERRED');
    },
    replace(userId, sessionHash, input) {
      const { colors, revision } = accountColorPaletteInput(input);
      return transaction(() => {
        requirePalette(userId, sessionHash);
        const serialized = JSON.stringify(colors);
        const changes = revision === 0
          ? db.prepare('INSERT INTO account_color_palettes (user_id, revision, colors) VALUES (?, 1, ?) ON CONFLICT (user_id) DO NOTHING')
            .run(userId, serialized).changes
          : db.prepare('UPDATE account_color_palettes SET colors = ?, revision = revision + 1 WHERE user_id = ? AND revision = ?')
            .run(serialized, userId, revision).changes;
        if (changes !== 1) conflict();
        return { colors, revision: revision + 1 };
      });
    },
  };
}
