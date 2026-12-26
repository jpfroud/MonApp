/** Ce qu’une étape de schéma peut faire pendant qu’un Canevif sert, et ce qui s’achève après elle, sans retenir personne. */

/** Les instructions du texte, sans commentaires. Fonctions et chaînes restent entières : un point-virgule n’y coupe rien. */
export function statementsIn(sql) {
  const found = [''];
  for (const [text] of sql.matchAll(/--[^\n]*|(\$\w*\$)[^]*?\1|'(?:[^']|'')*'|;|[^-$';]+|[-$]/gu)) {
    if (text === ';') found.push('');
    else if (!text.startsWith('--')) found[found.length - 1] += text;
  }
  return found.map(text => text.trim()).filter(Boolean);
}
const created = statements => new Set(statements.flatMap(text => /^CREATE\s+TABLE\s+(\w+)/iu.exec(text)?.[1] ?? []));
/** Une contrainte ajoutée à une table existante porte le numéro de son étape : une version plus ancienne reconnaît ainsi qu’elle ne la regarde pas. */
export const lateConstraint = /^cv_\d{4}_\w+$/u;
const constraint = /^ALTER\s+TABLE\s+(\w+)\s+ADD\s+CONSTRAINT\s+(cv_\d{4}_\w+)\s+([^]*?)\s+NOT\s+VALID$/iu;
const index = /^CREATE\s+INDEX\s+(\w+)\s+ON\s+(\w+)\s+([^]*)$/iu;
const column = /^ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+(\w+)\s+([^]*)$/iu;

/** Vrai aussi pour les formes que `beyondAdding` refuse : une étape posée à l’arrêt les emploie peut-être. */
export const addsColumns = sql => statementsIn(sql).some(text => /^ALTER\s+TABLE\b/iu.test(text)
  && (/\bADD\s+COLUMN\b/iu.test(text) || /\bADD\s+(?!CONSTRAINT\b|CHECK\b|FOREIGN\b|UNIQUE\b|PRIMARY\b|EXCLUDE\b)/iu.test(text)));
export const columnsAdded = sql => statementsIn(sql).flatMap(text => { const [, table, name, rest] = column.exec(text) ?? []; return table ? [{ table, name, obligatory: /\bNOT\s+NULL\b/iu.test(rest) }] : []; });
/** Contraintes à valider et index à construire une fois l’étape posée : les deux parcourent toute la table. */
export function toComplete(sql) {
  const statements = statementsIn(sql);
  const fresh = created(statements);
  return {
    constraints: statements.flatMap(text => { const [, table, name, rule] = constraint.exec(text) ?? []; return table ? [{ table, name, text: rule }] : []; }),
    indexes: statements.flatMap(text => { const [, name, table, rest] = index.exec(text) ?? []; return table && !fresh.has(table) ? [{ table, name, text: rest, sql: `CREATE INDEX CONCURRENTLY ${name} ON ${table} ${rest}` }] : []; }),
  };
}
/** Le texte de l’étape sans les index des tables existantes : ils se construisent hors transaction. */
export function withoutIndexes(sql) {
  if (!toComplete(sql).indexes.length) return sql;
  const statements = statementsIn(sql);
  const fresh = created(statements);
  return statements.filter(text => { const [, , table] = index.exec(text) ?? []; return !table || fresh.has(table); }).map(text => `${text};\n`).join('');
}
/** Ce qu’une suite d’étapes laisse : colonnes ajoutées, contraintes et index tardifs, moins ce qu’une étape suivante a retiré. */
export function leftBy(scripts) {
  let left = { columns: [], constraints: [], indexes: [] };
  const without = keep => { left = Object.fromEntries(Object.entries(left).map(([kind, items]) => [kind, items.filter(item => keep(item, kind))])); };
  for (const sql of scripts) {
    const { constraints, indexes } = toComplete(sql);
    const columns = columnsAdded(sql);
    for (const text of statementsIn(sql)) {
      const [, table] = /^ALTER\s+TABLE\s+(\w+)/iu.exec(text) ?? [];
      const [, gone] = /\bDROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?(\w+)/iu.exec(text) ?? [];
      // PostgreSQL retire avec la colonne les règles et les index qui la nomment.
      if (table && gone) without(item => item.table !== table || !(item.name === gone || new RegExp(`\\b${gone}\\b`, 'iu').test(item.text ?? '')));
      const [, dropped] = /\bDROP\s+(?:CONSTRAINT|INDEX)\s+(?:IF\s+EXISTS\s+)?(\w+)/iu.exec(text) ?? [];
      if (dropped) without((item, kind) => kind === 'columns' || item.name !== dropped);
    }
    left = { columns: [...left.columns, ...columns], constraints: [...left.constraints, ...constraints], indexes: [...left.indexes, ...indexes] };
  }
  return left;
}
/**
 * La version précédente n’écrit pas les colonnes nouvelles : leur valeur par défaut doit satisfaire leurs règles, sinon ses écritures seraient
 * refusées. Rend de quoi l’éprouver sur une table temporaire, avant l’étape.
 */
export function trialOfDefaults(sql) {
  const tables = new Map();
  const of = table => tables.get(table) ?? tables.set(table, { columns: [], rules: [] }).get(table);
  for (const text of statementsIn(sql)) {
    const [, widened, name, rest] = column.exec(text) ?? [];
    if (widened) of(widened).columns.push(`${name} ${rest}`);
    const [, ruled, , rule] = constraint.exec(text) ?? [];
    if (ruled && /^CHECK\b/iu.test(rule)) of(ruled).rules.push(rule);
  }
  return [...tables].filter(([, { rules }]) => rules.length).map(([table, { columns, rules }]) =>
    `CREATE TEMP TABLE cv_essai_${table} (${[...columns, ...rules].join(', ')}) ON COMMIT DROP; INSERT INTO pg_temp.cv_essai_${table} DEFAULT VALUES; DROP TABLE pg_temp.cv_essai_${table}`);
}

/** Une constante ne réécrit pas la table et ne dépend d’aucune ligne. */
const constant = String.raw`(?:NULL|true|false|-?\d+(?:\.\d+)?|'')(?:::\w+)?`;
const plain = new RegExp(String.raw`^(?:bigint|integer|text|boolean|bytea|jsonb|double precision|timestamptz)(?: COLLATE "?\w+"?)?(?: DEFAULT ${constant}| NOT NULL DEFAULT ${constant}| DEFAULT ${constant} NOT NULL)?$`, 'iu');
/** Des colonnes seules : une expression pourrait échouer sur une valeur que la version précédente écrit. */
const simple = /^\((?:\(?"?\w+"?\)?(?: ASC| DESC)?(?: NULLS FIRST| NULLS LAST)?(?:, (?=[("\w])|(?=\)$)))+\)$/iu;
/**
 * Une règle remplacée par une plus large sur une table d’une vingtaine de lignes : tout ce que la version précédente écrit y passe encore, et elle ne lit
 * la place que d’elle-même. Même nom, pour qu’elle la compte encore (shape.mjs). Admise mot pour mot, elle seule.
 */
const widerSeats = 'ALTER TABLE cv_pods DROP CONSTRAINT cv_pods_seat_check, ADD CONSTRAINT cv_pods_seat_check CHECK (seat BETWEEN 1 AND 64)';
/**
 * Les instructions d’une étape qui font plus qu’ajouter à côté de ce que la version précédente emploie ; aucune pour une étape additive.
 * `functions` et `columns` : noms des étapes d’avant. Un nom de colonne déjà pris ailleurs rendrait une jointure ambiguë.
 */
export function beyondAdding(sql, { functions = new Set(), columns = new Set() } = {}) {
  const statements = statementsIn(sql).map(text => text.replace(/(\$\w*\$)[^]*?\1/gu, '').replace(/'(?:[^']|'')*'/gu, "''"));
  const fresh = created(statements);
  const added = new Map();
  return statements.filter(text => {
    if (text === widerSeats) return false;
    if (/\bON\s+CONFLICT\b/iu.test(text)) return true;
    const [, constrained, , rule] = constraint.exec(text) ?? [];
    if (constrained && !fresh.has(constrained)) {
      // La règle ne porte que sur les colonnes ajoutées, et une suppression ne doit pas être retenue.
      const key = /^FOREIGN KEY \((\w+)\) REFERENCES \w+ \(\w+\) ON DELETE (?:CASCADE|SET NULL)$/iu.exec(rule)?.[1];
      if (key) return !/^\w+$/u.test(added.get(`${constrained}.${key}`) ?? ''); // Facultative et sans défaut : vide pour la version précédente.
      const words = /^CHECK \(([^]*)\)$/iu.exec(rule)?.[1].replace(/''/gu, '').match(/[a-z_]\w*/giu)?.filter(word => !/^(?:and|or|not|is|null|in|between|length|true|false)$/iu.test(word));
      return !words?.length || words.some(word => !added.has(`${constrained}.${word}`));
    }
    if ([...text.matchAll(/\bREFERENCES\s+"?(\w+)/giu)].some(([, target]) => !fresh.has(target))) return true;
    const called = /^CREATE FUNCTION (\w+)\(/iu.exec(text)?.[1];
    if (called) return functions.has(called);
    if (/^CREATE (?:TABLE \w+ \(|SEQUENCE \w+)/iu.test(text)) return false;
    const [, widened, name, rest] = column.exec(text) ?? [];
    if (widened) { added.set(`${widened}.${name}`, rest); return columns.has(name.toLowerCase()) || !plain.test(rest); }
    // Un index ordinaire ne refuse aucune écriture ; un index d’unicité pourrait refuser celles de la version précédente.
    const [, , indexed, parts] = index.exec(text) ?? [];
    if (indexed) return !fresh.has(indexed) && !simple.test(parts);
    const on = /^CREATE UNIQUE INDEX \w+ ON (\w+)/iu.exec(text) ?? /^CREATE TRIGGER \w+ [^]*? ON (\w+)/iu.exec(text) ?? /^ALTER TABLE (\w+) (?:ADD FOREIGN KEY|SET UNLOGGED$)/iu.exec(text) ?? /^INSERT INTO (\w+)/iu.exec(text);
    return !on || !(fresh.has(on[1]) || on[1] === 'cv_meta' && /^INSERT/iu.test(text));
  });
}
