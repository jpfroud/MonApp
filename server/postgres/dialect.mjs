/**
 * Traduit vers PostgreSQL le SQL que le serveur écrit pour SQLite (ADR-0007, tranche 2). Rien en service ne l’emploie encore.
 * Une construction inconnue lève une erreur : mieux vaut une requête refusée qu’une requête qui rend autre chose.
 * parameterKinds dit, pour chaque position ou nom, si la valeur est int, real, text, blob ou null.
 *
 * Chaque expression porte un genre, parce que SQLite convertit là où PostgreSQL refuse :
 * bool (comparaison, entier pour SQLite), num, text, json (valeur sortie d’un JSON), rawjson (texte d’un JSON), blob, any (inconnu).
 * Une valeur json reste écrite en JSON, 12 ou "12", pour ne pas perdre son type ; elle ne devient texte ou nombre qu’au moment de servir.
 */
const reserved = new Set(`all analyse analyze and any array as asc asymmetric both case cast check collate column constraint create current_date current_role
  current_time current_timestamp current_user default deferrable desc distinct do else end except false fetch for foreign from grant group having in initially
  intersect into lateral leading limit localtime localtimestamp not null offset on only or order placing primary references returning select session_user some
  symmetric table then to trailing true union unique user using variadic when where window with`.split(/\s+/u));
const words = new Set(`select from where group having order limit offset union except intersect on using join inner left cross natural full right as set values
  returning when then else end and or not between in is like glob match escape collate asc desc nulls window filter over do conflict indexed materialized
  distinct all exists case cast with recursive default check unique primary references constraint foreign begin`.split(/\s+/u));
const joinWords = ['join', 'inner', 'left', 'cross'];

const quote = text => `'${text.replaceAll("'", "''")}'`;
const name = text => /^[a-z_][a-z0-9_]*$/u.test(text) && !reserved.has(text) ? text : `"${text.replaceAll('"', '""')}"`;

/** PostgreSQL coupe un nom à 63 octets sans rien dire : deux noms longs deviendraient le même. */
function short(text) {
  if (text.length <= 60) return text;
  let hash = 0;
  for (const letter of text) hash = (Math.imul(hash, 31) + letter.codePointAt(0)) >>> 0;
  return `${text.slice(0, 50)}_${hash.toString(36)}`;
}

const numeric = kind => kind === 'num' || kind === 'bool';

export class UntranslatableSql extends Error {}

const tokenKinds = ['space', 'blob', 'string', 'quoted', 'number', 'param', 'word', 'op'];
export function tokenize(sql) {
  const pattern = /(\s+|--[^\n]*|\/\*[\s\S]*?\*\/)|([xX]'[0-9a-fA-F]*')|('(?:[^']|'')*')|("(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\])|(0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|(\?\d*|[:@$][A-Za-z_]\w*)|([A-Za-z_\u0080-\uffff][\w\u0080-\uffff$]*)|(->>|->|\|\||<=|>=|<>|!=|==|<<|>>|[-+*/%<>=~&|(),.;])/yu;
  const tokens = [];
  while (pattern.lastIndex < sql.length) {
    const start = pattern.lastIndex;
    const match = pattern.exec(sql);
    if (!match) throw new UntranslatableSql(`Caractère inattendu : ${sql.slice(start, start + 30)}`);
    // Le rang du groupe trouvé donne le genre.
    let rank = 1;
    while (match[rank] === undefined) rank++;
    const kind = tokenKinds[rank - 1];
    const text = match[0];
    if (kind === 'space') continue;
    if (kind === 'quoted') tokens.push({ kind: 'name', text: text.slice(1, -1).replaceAll('""', '"'), start, end: pattern.lastIndex });
    else if (kind === 'string') tokens.push({ kind, text: text.slice(1, -1).replaceAll("''", "'"), start, end: pattern.lastIndex });
    else tokens.push({ kind, text, low: kind === 'word' ? text.toLowerCase() : text, start, end: pattern.lastIndex });
  }
  return tokens;
}

/** Numérote les paramètres comme SQLite : « ? » prend le rang suivant, un nom garde le sien. */
export function numberParameters(tokens) {
  const names = [];
  let count = 0;
  for (const token of tokens) {
    if (token.kind !== 'param') continue;
    if (token.text === '?') token.key = ++count;
    else if (token.text[0] === '?') { token.key = Number(token.text.slice(1)); count = Math.max(count, token.key); }
    else { token.key = token.text.slice(1); if (!names.includes(token.key)) names[count++] = token.key; }
  }
  return { names, count };
}

/** Ce que la traduction doit savoir des tables ; se remplit en traduisant les CREATE TABLE. */
export class Schema {
  constructor(previous) {
    this.tables = new Map(previous?.tables);
    if (!previous) this.add('sqlite_sequence', [{ name: 'name', kind: 'text' }, { name: 'seq', kind: 'num' }]);
  }
  add(table, columns, fts = false) { this.tables.set(table.toLowerCase(), Object.assign(columns, { fts })); }
  remove(table) { this.tables.delete(table.toLowerCase()); }
  column(table, column) { return this.tables.get(table?.toLowerCase())?.find(item => item.name.toLowerCase() === column.toLowerCase()); }
}

const columnTypes = { integer: ['bigint', 'num'], int: ['bigint', 'num'], real: ['double precision', 'num'], text: ['text', 'text'], blob: ['bytea', 'blob'], any: ['text', 'any'] };

/** Fonctions rendues telles quelles, avec le genre du résultat ; « cv_ » désigne celles de compatibility.sql. */
const functions = {
  count: ['count', 'num'], sum: ['sum', 'num'], avg: ['avg', 'num'], length: ['length', 'num'], octet_length: ['octet_length', 'num'], abs: ['abs', 'num'],
  lower: ['lower', 'text'], upper: ['upper', 'text'], replace: ['replace', 'text'], substr: ['cv_substr', 'text'], instr: ['strpos', 'num'],
  char: ['cv_char', 'text'], hex: ['cv_hex', 'text'], randomblob: ['cv_randomblob', 'blob'], round: ['cv_round', 'num'],
  row_number: ['row_number', 'num'], rank: ['rank', 'num'], dense_rank: ['dense_rank', 'num'],
  json_extract: ['cv_json_extract', 'json'], json_type: ['cv_json_type', 'text'], json_valid: ['cv_json_valid', 'bool'], json: ['cv_json', 'rawjson'],
  printf: ['cv_printf', 'text'], json_array_length: ['cv_json_array_length', 'num'], json_remove: ['cv_json_remove', 'rawjson'], json_patch: ['cv_json_patch', 'rawjson'],
  jsonb_extract: ['cv_json_extract', 'json'], jsonb_remove: ['cv_json_remove', 'rawjson'], jsonb_patch: ['cv_json_patch', 'rawjson'], jsonb: ['cv_json', 'rawjson'],
};
const tableFunctions = { json_each: 'cv_json_each', jsonb_each: 'cv_json_each' };
const eachColumns = [['key', 'json'], ['value', 'json'], ['type', 'text'], ['atom', 'json']].map(([label, kind]) => ({ name: label, kind }));
const textArguments = new Set(['printf', 'lower', 'upper', 'replace', 'substr', 'instr', 'length', 'octet_length', 'trim', 'json_extract', 'json_type', 'json_valid', 'json',
  'json_array_length', 'json_remove', 'json_patch', 'jsonb_extract', 'jsonb_remove', 'jsonb_patch', 'jsonb']);
const numberArguments = new Set(['sum', 'avg', 'abs', 'round', 'char', 'randomblob']);

/**
 * Sorties sûres, avant de lire un JSON : chacune ne vaut que lorsque la condition du déclencheur, telle que SQLite la lit, est forcément fausse.
 * — outils d’atelier : une condition exige une restriction active sur ce tableau ;
 * — zones de grille : elle exige une zone ou un parent, que le texte nommerait (en clair, ou par un échappement), et l’absence de permis.
 */
const restrictedTools = 'NOT EXISTS (SELECT 1 FROM board_workshop_tools AS t WHERE t.board_id = NEW.board_id AND t.active = 1)';
const mentionsArea = row => `${row}.payload ~ 'gridArea|frameParentId|\\\\u'`;
/** Un total pour tout le service se tient sous le verrou des rangs (cv_tally), pris avant sa ligne. */
const tallied = new Set(['board_object_preimages_added', 'board_object_preimages_removed']);
const idle = {
  board_workshop_tools_guard: restrictedTools,
  board_workshop_shape_tools_guard: restrictedTools,
  board_grid_area_require_update_permit: `(NOT (${mentionsArea('OLD')} OR ${mentionsArea('NEW')})) OR EXISTS (SELECT 1 FROM board_grid_area_permits AS p WHERE p.board_id = OLD.board_id AND p.object_id = OLD.id)`,
};
/**
 * Les étapes d’un déclencheur, où le JSON de NEW et d’OLD n’est analysé qu’une fois, juste avant la première étape qui le lit.
 * Une condition qui vérifie elle-même le JSON le trouve NULL s’il est invalide ; ailleurs, un JSON invalide reste une erreur.
 * Les comparaisons courantes deviennent celles de jsonb : PostgreSQL prépare chaque expression à chaque transaction, et une petite coûte moins.
 * Deux nombres y sont égaux par leur valeur, comme dans SQLite ; un null y reste une absence, d’où nullif.
 */
const field = kinds => `cv_json_(${kinds})\\((NEW|OLD)\\.(\\w+), '(\\$(?:\\.[A-Za-z_]\\w*)+)'\\)`;
const anyField = new RegExp(field('extract|type|text|comparable|member'), 'gu');
const twoFields = new RegExp(`${field('extract|member')} IS DISTINCT FROM ${field('extract|member')}`, 'gu');
const oneWord = new RegExp(`${field('extract')} (=|<>|IS DISTINCT FROM|IS NOT DISTINCT FROM) '("\\w+")'`, 'gu');
const oneFlag = new RegExp(`${field('comparable')} = 1(?![\\d.])`, 'gu');
const oneKind = new RegExp(`${field('type')} (=|IS NOT DISTINCT FROM) '(object|array|text)'`, 'gu');
const oneText = new RegExp(`= ${field('text')}`, 'gu');
const otherKind = /cv_json_type\((\w+)\.payload, '\$\.(\w+)'\) = 'object'/gu;
const present = new RegExp(`${field('type')} (IS NOT NULL|IS NULL)`, 'gu');
function cachedJson(steps) {
  const all = steps.join('\n');
  const variables = new Set();
  const lines = steps.flatMap(step => {
    const first = [];
    const read = (row, column, path) => {
      const variable = `cv_${row.toLowerCase()}_${column}`;
      if (!variables.has(variable)) {
        variables.add(variable);
        first.push(`${variable} := cv_parsed${all.includes(`cv_json_valid(${row}.${column})`) ? '_if_valid' : ''}(${row}.${column});`);
      }
      return `${variable} #> '{${path.slice(2).replaceAll('.', ',')}}'`;
    };
    const value = (...place) => `nullif(${read(...place)}, 'null')`;
    const text = step.replaceAll(/cv_json_quote\('(\w+)'::text\)/gu, `'"$1"'`)
      .replaceAll(twoFields, (whole, kind, row, column, path, other, row2, column2, path2) => {
        if (kind !== other) return whole;
        if (kind === 'member') return `(${read(row, column, path)}) IS DISTINCT FROM (${read(row2, column2, path2)})`;
        // jsonb distingue true de 1, que SQLite confond : une différence se confirme sur le texte, en un seul appel.
        return `((${value(row, column, path)}) IS DISTINCT FROM (${value(row2, column2, path2)}) AND cv_json_differs(${row}.${column}, '${path}', ${row2}.${column2}, '${path2}'))`;
      })
      .replaceAll(oneWord, (whole, kind, row, column, path, sign, word) => `${value(row, column, path)} ${sign} '${word}'`)
      .replaceAll(oneFlag, (whole, kind, row, column, path) => `${value(row, column, path)} IN ('1', 'true')`)
      .replaceAll(oneKind, (whole, kind, row, column, path, sign, wanted) => `jsonb_typeof(${read(row, column, path)}) ${sign} '${wanted === 'text' ? 'string' : wanted}'`)
      .replaceAll(oneText, (whole, kind, row, column, path) => `= (${read(row, column, path).replace('#>', '#>>')})`)
      .replaceAll(present, (whole, kind, row, column, path, test) => `(${read(row, column, path)}) ${test}`)
      .replaceAll(otherKind, (whole, row, key) => ['NEW', 'OLD'].includes(row) ? whole : `jsonb_typeof(cv_parsed(${row}.payload) -> '${key}') = 'object'`)
      .replaceAll(anyField, (whole, kind, row, column, path) => {
        const found = read(row, column, path);
        if (kind === 'type') return `cv_json_kind(${found})`;
        const raw = `cv_json_${kind === 'member' ? 'member' : 'raw'}(${found}, ${row}.${column}, '${path}')`;
        return { text: `cv_text(${raw})`, comparable: `cv_json_order(${raw})` }[kind] ?? raw;
      });
    return [...first, text];
  });
  return { declared: variables.size ? `DECLARE ${[...variables].map(variable => `${variable} jsonb;`).join(' ')}\n` : '', lines };
}

class Translator {
  constructor(sql, { schema = new Schema(), parameterKinds = () => 'any', temporary } = {}) {
    this.source = sql;
    this.tokens = tokenize(sql);
    numberParameters(this.tokens);
    this.at = 0;
    this.schema = schema;
    this.parameterKinds = parameterKinds;
    this.temporary = temporary;
    this.parameters = [];
    this.links = [];
    this.scope = new Map(); // Tables visibles, de la plus lointaine à la plus proche.
    this.common_ = new Map(); // Tables nommées par WITH.
  }

  // Lecture des mots.
  peek(offset = 0) { return this.tokens[this.at + offset]; }
  is(...expected) { return expected.every((text, offset) => this.peek(offset)?.kind !== 'string' && this.peek(offset)?.low === text); }
  isAny(list) { return list.some(text => this.is(text)); }
  take(...expected) { if (!this.is(...expected)) return false; this.at += expected.length; return true; }
  need(...expected) { if (!this.take(...expected)) this.fail(`« ${expected.join(' ')} » attendu`); }
  fail(reason) {
    const start = this.peek()?.start ?? this.source.length;
    throw new UntranslatableSql(`${reason}, à « ${this.source.slice(start, start + 60)} »`);
  }
  identifier() {
    const token = this.tokens[this.at++];
    if (token?.kind !== 'name' && token?.kind !== 'word' && token?.kind !== 'string') { this.at--; this.fail('nom attendu'); }
    return token.text;
  }
  /** Rend visible une table, avec ses colonnes et leurs genres. */
  see(alias, columns = [], extra = {}) {
    const key = alias.toLowerCase();
    this.scope.delete(key);
    const entry = { alias, columns, fts: columns.fts, ...extra };
    this.scope.set(key, entry);
    return entry;
  }
  known(table) { return this.common_.get(table.toLowerCase()) ?? this.schema.tables.get(table.toLowerCase()); }
  list(read) { const items = [read()]; while (this.take(',')) items.push(read()); return items; }
  parenthesized(read) { this.need('('); const value = read(); this.need(')'); return value; }
  names() { return this.parenthesized(() => this.list(() => this.identifier())); }

  // Conversions entre genres.
  truth(expression) {
    const { sql, kind } = expression;
    if (kind === 'bool') return sql;
    if (kind === 'json' || kind === 'text' || kind === 'rawjson') return `cv_truth(${this.as(expression, 'text')})`;
    return sql === '1' ? 'true' : sql === '0' ? 'false' : `(${sql}) <> 0`;
  }
  value(expression) { return expression.kind === 'bool' ? { ...expression, sql: `(${expression.sql})::integer::bigint`, kind: 'num' } : expression; }
  as(expression, kind) {
    const { sql, kind: from, text = `cv_text(${sql})` } = this.value(expression);
    if (sql === 'NULL' || kind === from || kind === undefined || from === 'any') return sql;
    if (expression.bound && ['text', 'rawjson', 'json'].includes(kind)) return `((${sql})::text || '.0')`;
    if (from === 'json') return kind === 'num' ? `cv_number(${text})` : kind === 'fts' ? `cv_fts_tokens(${text})` : kind === 'blob' ? this.fail('valeur JSON dans un BLOB') : text;
    if (kind === 'json') {
      if (from === 'blob') this.fail('BLOB mêlé à une valeur JSON');
      return from === 'num' ? `(${sql})::text` : from === 'text' ? `cv_json_quote(${this.typed(expression)})` : sql;
    }
    if (kind === 'num') return from === 'text' || from === 'rawjson' ? `cv_number(${sql})` : sql;
    if (kind === 'fts') return `cv_fts_tokens(${sql})`;
    if (kind === 'blob') return from === 'rawjson' ? `convert_to(${sql}, 'UTF8')` : sql;
    if (kind === 'text' || kind === 'rawjson') return from === 'num' ? `(${sql})::text` : from === 'blob' ? `convert_from(${sql}, 'UTF8')` : sql;
    return sql;
  }
  /** Pour écrire dans une colonne STRICT : un texte n’y devient pas NULL, une fraction n’y est pas arrondie. */
  assigned(expression, column) {
    const { sql, kind } = expression;
    const cast = sql === 'NULL' && { num: column?.integer ? 'bigint' : 'double precision', text: 'text', blob: 'bytea' }[column?.kind];
    if (cast) return `NULL::${cast}`; // Sous SELECT DISTINCT, PostgreSQL prendrait un NULL nu pour du texte.
    if (sql !== 'NULL' && column?.kind === 'num' && ['text', 'json', 'rawjson'].includes(kind)) return `${column.integer ? 'cv_strict_integer' : 'cv_strict_number'}(${this.as(expression, 'text')}, ${quote(column.name)})`;
    if (column?.integer && expression.real) return `cv_strict_integer((${sql})::text, ${quote(column.name)})`;
    if (column?.kind === 'text' && numeric(kind) && !expression.parameter) return this.as(expression, 'text');
    return this.as(expression, column?.kind);
  }
  /** Pour comparer : SQLite place tout texte après tout nombre, et ne confond jamais "12" et 12 dans un JSON. */
  comparable(expression, kind) {
    if (kind !== 'num' || !['json', 'text', 'rawjson'].includes(expression.kind)) return this.as(expression, kind);
    return expression.number ?? (expression.kind === 'json' ? `cv_json_order(${expression.sql})` : `cv_comparable(${expression.sql})`);
  }
  /** Une colonne de texte garde son genre face à un nombre ; sinon c’est le nombre qui commande. */
  compared(expressions, equality) {
    const kind = this.common(expressions);
    // Un texte qui n’est pas une colonne reste un texte : '12' n’égale pas le nombre 12 sorti d’un JSON.
    if (equality && kind === 'text' && expressions.some(item => item.kind === 'json') && !expressions.some(item => item.kind === 'rawjson' || item.kind === 'text' && item.column)) return 'json';
    const texts = expressions.filter(item => item.kind === 'text');
    return kind === 'num' && texts.some(item => item.column) && !expressions.some(item => numeric(item.kind) && item.column) ? 'text' : kind;
  }
  /** Le genre où SQLite comparerait ces valeurs. */
  common(expressions) {
    const kinds = new Set(expressions.filter(({ sql }) => sql !== 'NULL').map(({ kind }) => kind === 'bool' ? 'num' : kind));
    if (kinds.size === 1) return [...kinds][0];
    if (kinds.has('blob')) return 'blob';
    if (kinds.has('num')) return 'num';
    if (!kinds.size) return 'any';
    return 'text';
  }
  /** COALESCE, CASE et leurs semblables gardent le type de chaque branche : un mélange reste écrit en JSON. */
  merged(expressions) {
    const kinds = new Set(expressions.filter(({ sql }) => sql !== 'NULL').map(({ kind }) => kind === 'bool' ? 'num' : kind));
    const kind = kinds.has('json') || kinds.has('num') && (kinds.has('text') || kinds.has('rawjson')) ? 'json' : this.common(expressions);
    return { kind, items: expressions.map(item => this.as(item, kind)) };
  }

  // Expressions, de la moins à la plus liante.
  expression() { return this.or(); }
  condition() { return this.truth(this.expression()); }
  or() {
    let left = this.and();
    while (this.take('or')) left = { sql: `(${this.truth(left)} OR ${this.truth(this.and())})`, kind: 'bool' };
    return left;
  }
  and() {
    let left = this.not();
    while (this.take('and')) {
      const [before, after] = [this.truth(left), this.truth(this.not())];
      left = { sql: `(${before} AND ${after})`, kind: 'bool', terms: [...left.terms ?? [before], after] };
    }
    return left;
  }
  not() {
    if (this.is('not') && !this.is('not', 'exists')) { this.at++; return { sql: `(NOT ${this.truth(this.not())})`, kind: 'bool' }; }
    return this.comparison();
  }
  pair(left, operator, right) {
    const equality = !['<', '<=', '>', '>='].includes(operator);
    if (left.items && right.items) {
      if (left.items.length !== right.items.length) this.fail('lignes de longueurs différentes');
      const kinds = left.items.map((item, index) => this.compared([item, right.items[index]], equality));
      const side = row => `(${row.items.map((item, index) => this.comparable(item, kinds[index])).join(', ')})`;
      return { sql: `(${side(left)} ${operator} ${side(right)})`, kind: 'bool' };
    }
    const nocase = left.nocase || right.nocase;
    const kind = this.compared([left, right], equality);
    if (!equality && kind === 'json') this.fail('ordre entre deux valeurs JSON : préciser avec CAST');
    let sides = left.items || right.items ? [left.sql, right.sql] : [this.comparable(left, kind), this.comparable(right, kind)];
    if (nocase) sides = sides.map(side => `lower(${side})`);
    // Les index rangent le texte d’une valeur JSON. La même égalité, écrite ainsi en plus, leur permet de chercher ; la première garde "12" distinct de 12.
    const [read, asked] = left.parameter ? [right, left] : [left, right];
    if (operator === '=' && !nocase && kind === 'json' && read.kind === 'json' && asked.parameter && asked.kind === 'text') {
      return { sql: `((${sides[0]} = ${sides[1]}) AND (${this.as(read, 'text')} = ${asked.sql}))`, kind: 'bool' };
    }
    return { sql: `(${sides[0]} ${operator} ${sides[1]})`, kind: 'bool' };
  }
  comparison() {
    let left = this.additive();
    for (;;) {
      const operator = this.peek()?.kind === 'op' && { '=': '=', '==': '=', '<>': '<>', '!=': '<>', '<': '<', '<=': '<=', '>': '>', '>=': '>=' }[this.peek().text];
      if (operator) { this.at++; left = this.pair(left, operator, this.additive()); continue; }
      if (this.take('is')) {
        const negative = this.take('not');
        if (this.take('distinct', 'from')) { left = this.pair(left, negative ? 'IS NOT DISTINCT FROM' : 'IS DISTINCT FROM', this.additive()); continue; }
        if (this.take('null')) { left = { sql: `(${left.sql} IS ${negative ? 'NOT ' : ''}NULL)`, kind: 'bool' }; continue; }
        left = this.pair(left, negative ? 'IS DISTINCT FROM' : 'IS NOT DISTINCT FROM', this.additive());
        continue;
      }
      if (this.take('isnull')) { left = { sql: `(${left.sql} IS NULL)`, kind: 'bool' }; continue; }
      if (this.take('notnull')) { left = { sql: `(${left.sql} IS NOT NULL)`, kind: 'bool' }; continue; }
      const negative = this.is('not') && ['between', 'in', 'like', 'glob', 'null'].includes(this.peek(1)?.low);
      if (negative) this.at++;
      const not = negative ? 'NOT ' : '';
      if (negative && this.take('null')) { left = { sql: `(${left.sql} IS NOT NULL)`, kind: 'bool' }; continue; }
      if (this.take('between')) {
        const low = this.additive();
        this.need('and');
        const high = this.additive();
        const kind = this.compared([left, low, high]);
        left = { sql: `(${this.comparable(left, kind)} ${not}BETWEEN ${this.comparable(low, kind)} AND ${this.comparable(high, kind)})`, kind: 'bool' };
        continue;
      }
      if (this.take('in')) { left = this.membership(left, not); continue; }
      if (this.take('like')) {
        const pattern = this.additive();
        const escape = this.take('escape') ? ` ESCAPE ${this.additive().sql}` : " ESCAPE ''";
        left = { sql: `(${this.as(left, 'text')} ${not}ILIKE ${this.as(pattern, 'text')}${escape})`, kind: 'bool' };
        continue;
      }
      if (this.take('glob')) { left = { sql: `(${not}cv_glob(${this.as(this.additive(), 'text')}, ${this.as(left, 'text')}))`, kind: 'bool' }; continue; }
      if (this.take('match')) {
        if (left.kind !== 'fts') this.fail('MATCH hors d’une table plein texte');
        left = { sql: `cv_fts_match(${left.sql}, ${this.as(this.additive(), 'text')})`, kind: 'bool' };
        continue;
      }
      return left;
    }
  }
  membership(left, not) {
    if (!this.take('(')) {
      const table = this.table();
      const [column] = this.known(table) ?? this.fail('table inconnue');
      const side = this.value(left);
      return { sql: `(${side.sql} ${not}IN (SELECT ${this.comparable({ sql: name(column.name), kind: column.kind }, side.kind)} FROM ${name(table)}))`, kind: 'bool' };
    }
    if (this.isAny(['select', 'with', 'values'])) {
      const query = this.query((left.items ?? [left]).map(item => item.kind === 'bool' ? 'num' : item.kind));
      this.need(')');
      return { sql: `(${left.nocase ? `lower(${left.sql})` : this.value(left).sql} ${not}IN (${query}))`, kind: 'bool' };
    }
    if (this.take(')')) return { sql: not ? 'true' : 'false', kind: 'bool' };
    const items = this.list(() => this.expression());
    this.need(')');
    if (left.items) return { sql: `(${not}(${items.map(item => this.pair(left, '=', item).sql).join(' OR ')}))`, kind: 'bool' };
    const kind = this.compared([left, ...items], true);
    const lower = left.nocase ? side => `lower(${side})` : side => side;
    return { sql: `(${lower(this.comparable(left, kind))} ${not}IN (${items.map(item => lower(this.comparable(item, kind))).join(', ')}))`, kind: 'bool' };
  }
  arithmetic(next, operators) {
    const operand = item => ['text', 'json', 'rawjson'].includes(item.kind) ? `cv_operand(${this.as(item, 'text')})` : this.as(item, 'num');
    let left = next();
    while (this.peek()?.kind === 'op' && operators.includes(this.peek().text)) {
      const operator = this.tokens[this.at++].text;
      const right = next();
      if (operator === '/' && (left.summed || right.summed)) this.fail('division d’une somme : préciser avec CAST');
      if (operator === '->' || operator === '->>') { left = this.member(left, operator, right); continue; }
      if (operator === '/') for (const side of [left, right]) if (side.bound) Object.assign(side, { sql: `${side.sql}::double precision`, real: true, bound: false });
      left = operator === '||' ? { sql: `(${this.as(left, 'text')} || ${this.as(right, 'text')})`, kind: 'text' }
        : { sql: `(${operand(left)} ${operator} ${operand(right)})`, kind: 'num', real: left.real || right.real };
    }
    return left;
  }
  /** « -> » rend le JSON tel quel, null compris ; « ->> » rend la valeur, comme json_extract. */
  member(left, operator, right) {
    if (!/^'\$/u.test(right.sql)) this.fail('chemin JSON attendu après « -> »');
    const place = `${this.as(left, 'text')}, ${right.sql}`;
    return operator === '->' ? { sql: `cv_json_member(${place})`, kind: 'rawjson' } : this.extracted(place);
  }
  extracted(place) { return { sql: `cv_json_extract(${place})`, kind: 'json', text: `cv_json_text(${place})`, number: `cv_json_comparable(${place})` }; }
  additive() { return this.arithmetic(() => this.arithmetic(() => this.arithmetic(() => this.arithmetic(() => this.unary(), ['->', '->>', '||']), ['*', '/', '%']), ['+', '-']), ['&', '|', '<<', '>>']); }
  unary() {
    if (this.take('-')) return { sql: `(-${this.as(this.unary(), 'num')})`, kind: 'num' };
    if (this.take('+')) return this.unary();
    let expression = this.primary();
    while (this.take('collate')) {
      const collation = this.identifier().toLowerCase();
      if (collation === 'nocase') expression = { ...expression, nocase: true };
      else if (collation === 'binary') expression = { ...expression, nocase: false };
      else this.fail('classement inconnu');
    }
    return expression;
  }
  parameter(token) {
    const { key } = token;
    const kind = this.parameterKinds(key);
    if (kind === 'null') return { sql: 'NULL', kind: 'any' }; // PostgreSQL ne devine pas le type d’un paramètre nul.
    let index = this.parameters.indexOf(key);
    if (index < 0) index = this.parameters.push(key) - 1;
    // « number » : un entier que Node lie comme un réel. Il se compare en entier, mais s’écrit « 1.0 » et ne se divise pas en entier.
    const cast = { int: '::bigint', number: '::bigint', real: '::double precision', text: '::text', blob: '::bytea' }[kind] ?? '';
    return { sql: `$${index + 1}${cast}`, kind: { int: 'num', number: 'num', real: 'num' }[kind] ?? kind, real: kind === 'real', bound: kind === 'number', parameter: true };
  }
  primary() {
    const token = this.peek();
    if (!token) this.fail('expression attendue');
    this.at++;
    if (token.kind === 'string') return { sql: quote(token.text), kind: 'text' };
    if (token.kind === 'number') return { sql: /^0x/iu.test(token.text) ? String(Number(token.text)) : /[.eE]/u.test(token.text) ? `${token.text}::double precision` : token.text, kind: 'num', real: /^[^x]*[.eE]/u.test(token.text) };
    if (token.kind === 'blob') return { sql: `'\\x${token.text.slice(2, -1)}'::bytea`, kind: 'blob' };
    if (token.kind === 'param') return this.parameter(token);
    if (token.text === '(') {
      if (this.isAny(['select', 'with', 'values'])) { const query = this.query(); this.need(')'); const [first] = this.queryColumns; return { sql: `(${query})`, kind: first?.kind ?? 'any', nocase: first?.nocase }; }
      const items = this.list(() => this.expression());
      this.need(')');
      if (items.length > 1) return { sql: `(${items.map(item => this.value(item).sql).join(', ')})`, kind: 'any', items };
      return { ...items[0], sql: `(${items[0].sql})`, column: undefined };
    }
    if (token.kind === 'word') {
      if (token.low === 'null') return { sql: 'NULL', kind: 'any' };
      if (token.low === 'true' || token.low === 'false') return { sql: token.low, kind: 'bool' };
      if (token.low === 'not' && this.is('exists')) { const inner = this.primary(); return { sql: `(NOT ${inner.sql})`, kind: 'bool' }; }
      if (token.low === 'exists') return { sql: `EXISTS (${this.parenthesized(() => this.query())})`, kind: 'bool' };
      if (token.low === 'case') return this.caseOf();
      if (token.low === 'cast') return this.cast();
      if (this.is('(')) return this.call(token.low);
    }
    if (token.kind !== 'name' && (token.kind !== 'word' || words.has(token.low))) { this.at--; this.fail('expression inattendue'); }
    return this.column(token.text);
  }
  column(first) {
    const parts = [first];
    while (this.take('.')) parts.push(this.identifier());
    if (parts[0].toLowerCase() === 'main' && parts.length > 2) parts.shift();
    const last = parts.at(-1);
    const label = last.toLowerCase();
    const table = parts.length > 1 ? parts.at(-2) : undefined;
    const has = entry => entry.columns.find(item => item.name.toLowerCase() === label);
    let entry;
    if (table) {
      entry = this.scope.get(table.toLowerCase());
      while (entry?.outer && !has(entry)) entry = entry.outer;
    } else {
      const aliased = this.ordering && this.selected?.get(label);
      if (aliased) return aliased.kind === 'json' || aliased.nocase ? aliased : { ...aliased, sql: name(last), column: true };
      const whole = this.scope.get(label);
      if (whole?.fts) return { sql: `${name(whole.alias)}.body`, kind: 'fts' };
      entry = [...this.scope.values()].reverse().find(has);
      if (!entry && this.selected?.has(label)) return { ...this.selected.get(label), sql: name(last) };
    }
    const known = entry && has(entry);
    if (label === 'rowid' && !known) this.fail('rowid : pas d’équivalent');
    const prefix = /^(?:new|old)$/iu.test(table ?? '') ? table.toUpperCase() : table ? name(entry?.renamed ? entry.alias : table) : entry?.qualified && name(entry.alias);
    return { sql: prefix ? `${prefix}.${name(last)}` : name(last), kind: known?.kind ?? 'any', nocase: known?.nocase, notNull: known?.notNull && !entry.nullable, column: true };
  }
  caseOf() {
    const subject = this.is('when') ? undefined : this.expression();
    const tests = [];
    const results = [];
    while (this.take('when')) {
      const test = this.expression();
      tests.push(subject ? this.pair(subject, '=', test).sql : this.truth(test));
      this.need('then');
      results.push(this.expression());
    }
    const otherwise = this.take('else');
    if (otherwise) results.push(this.expression());
    this.need('end');
    const everyBool = results.every(item => item.kind === 'bool' || item.sql === 'NULL' || item.sql === '0' || item.sql === '1');
    if (everyBool && results.some(item => item.kind === 'bool')) {
      const items = results.map(item => item.sql === 'NULL' ? 'NULL' : this.truth(item));
      return { sql: `(CASE${tests.map((test, index) => ` WHEN ${test} THEN ${items[index]}`).join('')}${otherwise ? ` ELSE ${items.at(-1)}` : ''} END)`, kind: 'bool' };
    }
    const { kind, items } = this.merged(results);
    return { sql: `(CASE${tests.map((test, index) => ` WHEN ${test} THEN ${items[index]}`).join('')}${otherwise ? ` ELSE ${items.at(-1)}` : ''} END)`, kind };
  }
  cast() {
    this.need('(');
    const expression = this.expression();
    this.need('as');
    const type = this.identifier().toLowerCase();
    this.need(')');
    if (type === 'text' && expression.bound) return { sql: this.as(expression, 'text'), kind: 'text' };
    if (type === 'text') return { sql: expression.kind === 'blob' ? `convert_from(${expression.sql}, 'UTF8')` : `(${expression.kind === 'json' ? this.as(expression, 'text') : this.value(expression).sql})::text`, kind: 'text' };
    if (type === 'integer') return { sql: `cv_integer(${expression.kind === 'json' ? this.as(expression, 'text') : this.value(expression).sql})`, kind: 'num' };
    if (type === 'real') return { sql: `cv_real(${expression.kind === 'json' ? this.as(expression, 'text') : this.value(expression).sql})`, kind: 'num', real: true };
    if (type === 'blob') return { sql: expression.kind === 'blob' ? expression.sql : `convert_to(${this.as(expression, 'text')}, 'UTF8')`, kind: 'blob' };
    return this.fail('conversion inconnue');
  }
  call(called) {
    this.need('(');
    if (called === 'raise') {
      const action = this.identifier().toLowerCase();
      if (action !== 'abort') this.fail('seul RAISE(ABORT) est traduit');
      this.need(',');
      const message = this.expression();
      this.need(')');
      return { sql: `cv_raise(${message.sql})`, kind: 'num' };
    }
    const distinct = this.take('distinct') ? 'DISTINCT ' : '';
    const star = this.take('*');
    const items = star || this.is(')') || this.is('order') ? [] : this.list(() => this.expression());
    const order = this.take('order', 'by') ? this.orderTerms() : '';
    this.need(')');
    let result = this.applied(called, items, { distinct, star, order });
    if (this.take('filter')) result = { ...result, sql: `${result.sql} FILTER (WHERE ${this.parenthesized(() => { this.need('where'); return this.condition(); })})` };
    if (this.take('over')) result = { ...result, sql: `${result.sql} OVER ${this.is('(') ? this.window() : name(this.identifier())}` };
    if (called === 'sum') result.summed = true;
    if (['sum', 'avg'].includes(called)) result.sql = `(${result.sql})::${called === 'sum' ? 'numeric' : 'double precision'}`;
    return result;
  }
  applied(called, items, { distinct, star, order }) {
    const sorted = order && ` ORDER BY ${order}`;
    if (star) { if (called !== 'count') this.fail('étoile inattendue'); return { sql: 'count(*)', kind: 'num' }; }
    if (['coalesce', 'ifnull'].includes(called)) { const { kind, items: values } = this.merged(items); return { sql: `COALESCE(${values.join(', ')})`, kind }; }
    if (called === 'nullif') { const { kind, items: values } = this.merged(items); return { sql: `NULLIF(${values.join(', ')})`, kind }; }
    if (called === 'iif') { const { kind, items: values } = this.merged(items.slice(1)); return { sql: `(CASE WHEN ${this.truth(items[0])} THEN ${values[0]} ELSE ${values[1] ?? 'NULL'} END)`, kind }; }
    if (called === 'max' || called === 'min') {
      const kind = this.common(items);
      if (items.length === 1 && kind === 'json') return { sql: `cv_json_${called}(${items[0].sql})`, kind };
      if (items.length === 1) return { sql: `${called}(${distinct}${this.value(items[0]).sql})`, kind: kind === 'bool' ? 'num' : kind };
      if (kind === 'json') this.fail('ordre entre valeurs JSON : préciser avec CAST');
      const values = items.map(item => this.as(item, kind)); // SQLite rend NULL dès qu’un argument l’est.
      return { sql: `(CASE WHEN ${values.map(item => `${item} IS NULL`).join(' OR ')} THEN NULL ELSE ${called === 'max' ? 'GREATEST' : 'LEAST'}(${values.join(', ')}) END)`, kind };
    }
    if (called === 'trim') return { sql: `btrim(${items.map(item => this.as(item, 'text')).join(', ')})`, kind: 'text' };
    if (called === 'typeof' && items[0].kind === 'json') return { sql: `cv_json_typeof(${items[0].sql})`, kind: 'text' };
    if (called === 'typeof' && items[0].bound) return { sql: `(CASE WHEN ${items[0].sql} IS NULL THEN 'null' ELSE 'real' END)`, kind: 'text' };
    if (called === 'typeof') return { sql: items[0].sql === 'NULL' ? "'null'" : `cv_typeof(${this.typed(items[0])})`, kind: 'text' };
    if (called === 'group_concat') return { sql: `string_agg(${distinct}${this.as(items[0], 'text')}, ${items[1]?.sql ?? "','"}${sorted})`, kind: 'text' };
    if (['json_group_array', 'jsonb_group_array'].includes(called)) return { sql: `cv_json_group_array(${distinct}${this.element(items[0])}${sorted})`, kind: 'rawjson' };
    if (['json_array', 'jsonb_array'].includes(called)) return { sql: `cv_json_array(${items.length ? items.map(item => this.element(item)).join(', ') : 'VARIADIC ARRAY[]::text[]'})`, kind: 'rawjson' };
    if (['json_object', 'jsonb_object'].includes(called)) return { sql: !items.length ? "'{}'" : `cv_json_object(${items.map((item, index) => index % 2 ? this.element(item) : this.as(item, 'text')).join(', ')})`, kind: 'rawjson' };
    if (called === 'length' && items[0].kind === 'blob') return { sql: `octet_length(${items[0].sql})`, kind: 'num' };
    if (called === 'json_set' || called === 'jsonb_set') {
      let sql = this.as(items[0], 'text');
      for (let index = 1; index < items.length; index += 2) sql = `cv_json_set(${sql}, ${this.as(items[index], 'text')}, ${this.element(items[index + 1])})`;
      return { sql, kind: 'rawjson' };
    }
    if (called === 'jsonb_group_object') return { sql: `cv_json_group_object(${this.as(items[0], 'text')}, ${this.element(items[1])})`, kind: 'rawjson' };
    if (called === 'unixepoch') {
      const precise = items.length && items.at(-1).sql === "'subsec'";
      if (items.length - Number(precise) > 1) this.fail('modificateur de date inconnu');
      return { sql: items.length > Number(precise) ? `cv_unixepoch(${this.as(items[0], 'text')}, ${precise})` : `cv_now(${precise})`, kind: 'num', real: precise };
    }
    if (called === 'json_valid') items = items.slice(0, 1); // Le second argument ne choisit que la forme : binaire ou texte.
    const [target, kind] = functions[called] ?? this.fail(`fonction ${called} inconnue`);
    const wanted = numberArguments.has(called) ? 'num' : textArguments.has(called) ? 'text' : undefined;
    const values = items.map((item, index) => this.as(item, index && called === 'substr' ? 'num' : wanted));
    if (called === 'json_extract' && items.length > 2) return { sql: `cv_json_extract_all(${values.join(', ')})`, kind: 'rawjson' };
    if (kind === 'json') return this.extracted(values.join(', '));
    return { sql: `${target}(${distinct}${values.join(', ')}${sorted})`, kind };
  }
  /** Une valeur devenue élément JSON, écrite en JSON. */
  element(item) {
    const { sql, kind } = this.value(item);
    if (sql === 'NULL') return "'null'";
    if (kind === 'rawjson' || kind === 'json') return `COALESCE(${sql}, 'null')`;
    if (item.bound) return this.as(item, 'json');
    return `cv_json_quote(${this.typed(item)})`;
  }
  /** Une constante de texte n’a pas de type pour PostgreSQL tant qu’on ne le dit pas. */
  typed(item) { const { sql, kind } = this.value(item); return kind === 'text' && /^\(*'/u.test(sql) ? `${sql}::text` : sql; }
  window() {
    return this.parenthesized(() => {
      const partition = this.take('partition', 'by') ? `PARTITION BY ${this.list(() => this.value(this.expression()).sql).join(', ')} ` : '';
      const order = this.take('order', 'by') ? `ORDER BY ${this.orderTerms()}` : '';
      if (!this.is(')')) this.fail('cadre de fenêtre non traduit');
      return `${partition}${order}`;
    }).replace(/^|$/gu, (_, offset) => offset ? ')' : '(');
  }
  orderTerms() {
    const before = this.ordering;
    this.ordering = true;
    const terms = this.list(() => {
      const expression = this.value(this.expression());
      const descending = this.take('desc');
      if (!descending) this.take('asc');
      const nulls = this.take('nulls', 'first') ? 'FIRST' : this.take('nulls', 'last') ? 'LAST' : descending ? 'LAST' : 'FIRST';
      const suffix = `${descending ? ' DESC' : ''}${expression.notNull ? '' : ` NULLS ${nulls}`}`;
      if (/^\d+$/u.test(expression.sql)) return `${expression.sql}${descending ? ' DESC' : ''}`;
      if (expression.nocase) return `lower(${expression.sql})${suffix}`;
      // SQLite range les nombres avant les textes.
      if (expression.kind === 'json') return [`(${expression.sql} IS NOT NULL)`, `cv_json_order(${expression.sql})`, this.as(expression, 'text')].map(term => `${term}${descending ? ' DESC' : ''}`).join(', ');
      return `${expression.sql}${suffix}`;
    }).join(', ');
    this.ordering = before;
    return terms;
  }

  // Requêtes.
  query(targets) {
    const [scope, common, selected, ordering, sources] = [this.scope, this.common_, this.selected, this.ordering, this.sources];
    this.common_ = new Map(common);
    this.ordering = false;
    let prefix = '';
    if (this.take('with')) prefix = this.commonTables();
    let sql = this.core(targets, scope);
    const columns = this.queryColumns;
    for (;;) {
      const operator = ['union', 'except', 'intersect'].find(item => this.take(item));
      if (!operator) break;
      const all = this.take('all') ? ' ALL' : '';
      const next = this.core(targets ?? columns.map(({ kind }) => kind), scope);
      sql += ` ${operator.toUpperCase()}${all} ${next}`;
      this.selected = new Map(columns.map(item => [item.name.toLowerCase(), item]));
    }
    if (this.take('order', 'by')) sql += ` ORDER BY ${this.orderTerms()}`;
    if (this.take('limit')) {
      const limit = this.expression();
      sql += /^\(-1\)$/u.test(limit.sql) ? '' : ` LIMIT ${/^\d+$/u.test(limit.sql) ? limit.sql : `cv_limit(${this.as(limit, 'num')})`}`;
      if (this.take('offset')) sql += ` OFFSET ${this.as(this.expression(), 'num')}`;
      else if (this.is(',')) this.fail('LIMIT a, b');
    }
    [this.scope, this.common_, this.selected, this.ordering, this.sources] = [scope, common, selected, ordering, sources];
    this.queryColumns = columns;
    return prefix + sql;
  }
  commonTables() {
    const recursive = this.take('recursive') ? 'RECURSIVE ' : '';
    return `WITH ${recursive}${this.list(() => {
      const table = this.identifier();
      const columns = this.is('(') ? this.names() : undefined;
      this.need('as');
      const materialized = this.take('materialized') ? 'MATERIALIZED ' : this.take('not', 'materialized') ? 'NOT MATERIALIZED ' : '';
      const named = () => this.queryColumns.map((item, index) => ({ ...item, name: columns?.[index] ?? item.name }));
      const start = this.at;
      const [count, links] = [this.parameters.length, this.links.length];
      // Une table récursive se lit elle-même : ses genres viennent d’une première lecture de son point de départ.
      let body = this.parenthesized(() => {
        if (recursive) { this.common_.set(table.toLowerCase(), (columns ?? []).map(column => ({ name: column, kind: 'any' }))); }
        return this.query();
      });
      if (recursive) {
        this.common_.set(table.toLowerCase(), named());
        this.at = start;
        this.parameters.length = count;
        this.links.length = links;
        body = this.parenthesized(() => this.query());
      }
      this.common_.set(table.toLowerCase(), named());
      return `${name(table)}${columns ? ` (${columns.map(name).join(', ')})` : ''} AS ${materialized}(${body})`;
    }).join(', ')} `;
  }
  core(targets, outer) {
    this.scope = new Map(outer);
    this.selected = undefined;
    if (this.take('values')) {
      return `VALUES ${this.list(() => {
        const items = this.parenthesized(() => this.list(() => this.expression()));
        this.queryColumns = items.map(({ kind }, index) => ({ name: `column${index + 1}`, kind: kind === 'bool' ? 'num' : kind }));
        return `(${items.map((item, index) => this.target(item, targets?.[index])).join(', ')})`;
      }).join(', ')}`;
    }
    this.need('select');
    const distinct = this.take('distinct') ? 'DISTINCT ' : (this.take('all'), '');
    // FROM se lit d’abord : il donne leur genre aux colonnes demandées.
    const start = this.at;
    const place = this.findFrom();
    this.sources = [];
    let from = '';
    let after;
    if (place !== undefined) { this.at = place + 1; from = ` FROM ${this.from()}`; after = this.at; this.at = start; }
    const { sources } = this;
    const output = [];
    let star = false;
    const columns = this.list(() => {
      const every = entry => entry.columns.map(item => ({ ...item, notNull: item.notNull && !entry.nullable }));
      if (this.take('*')) {
        if (sources.some(entry => entry.merged)) this.fail('étoile après USING : nommer les colonnes');
        star = true; output.push(...sources.flatMap(every)); return sources.map(entry => this.everyColumn(entry)).join(', ');
      }
      if (this.peek(1)?.text === '.' && this.peek(2)?.text === '*') {
        const table = this.identifier();
        this.at += 2;
        star = true;
        const entry = this.scope.get(table.toLowerCase()) ?? this.fail('table inconnue');
        output.push(...every(entry));
        return this.everyColumn(entry, entry.renamed ? entry.alias : table);
      }
      const token = this.peek();
      const expression = this.expression();
      const alias = this.take('as') || (this.peek() && ['word', 'name'].includes(this.peek().kind) && !words.has(this.peek().low)) ? this.identifier() : undefined;
      const target = star ? undefined : targets?.[output.length];
      const sql = this.target(expression, target);
      const wanted = typeof target === 'object' ? target?.kind : target;
      const kind = wanted && wanted !== 'any' ? wanted : expression.kind === 'bool' ? 'num' : expression.kind;
      output.push({ ...expression, name: alias ?? (expression.column ? this.tokens[this.at - 1].text : token.text), kind, sql, column: undefined });
      return alias ? `${sql} AS ${name(alias)}` : sql;
    });
    if (after !== undefined) { if (this.at !== place) this.fail('FROM attendu'); this.at = after; }
    let sql = `SELECT ${distinct}${columns.join(', ')}${from}`;
    this.selected = new Map(output.map(item => [item.name.toLowerCase(), item]));
    if (this.take('where')) sql += ` WHERE ${this.condition()}`;
    if (this.take('group', 'by')) sql += ` GROUP BY ${this.list(() => this.value(this.expression()).sql).join(', ')}`;
    if (this.take('having')) sql += ` HAVING ${this.condition()}`;
    if (this.take('window')) sql += ` WINDOW ${this.list(() => { const window = this.identifier(); this.need('as'); return `${name(window)} AS ${this.window()}`; }).join(', ')}`;
    this.queryColumns = output;
    return sql;
  }
  /**
   * L’étoile, dite colonne par colonne : une version plus récente peut ajouter une colonne pendant que celle-ci sert, et la valeur de trop
   * prendrait la place de la suivante. `addsColumns` (frozen.mjs) en dépend.
   */
  everyColumn({ alias, columns }, as = alias) { return columns.length && !columns.fts ? columns.map(column => `${name(as)}.${name(column.name)}`).join(', ') : `${name(as)}.*`; }
  /** target est un genre, ou la colonne où la valeur s’écrit. */
  target(expression, target) { return target && typeof target === 'object' ? this.assigned(expression, target) : this.as(expression, target); }
  findFrom() {
    let depth = 0;
    for (let index = this.at; index < this.tokens.length; index++) {
      const token = this.tokens[index];
      if (token.kind === 'op') {
        if (token.text === '(') depth++;
        if (token.text === ')' && --depth < 0 || token.text === ';') return undefined;
      }
      if (depth || token.kind !== 'word') continue;
      if (token.low === 'from' && this.tokens[index - 1].low !== 'distinct') return index;
      if (['where', 'union', 'except', 'intersect', 'order', 'limit', 'group'].includes(token.low)) return undefined;
    }
    return undefined;
  }
  from() {
    let sql = this.source_();
    for (;;) {
      if (this.take(',')) { sql += ` CROSS JOIN ${this.source_()}`; continue; }
      if (!this.isAny(joinWords)) return sql;
      const left = this.take('left');
      if (left) this.take('outer');
      const cross = !left && this.take('cross');
      if (!left && !cross) this.take('inner');
      this.need('join');
      const joined = this.source_(left);
      if (this.is('using')) this.sources.at(-1).merged = true;
      const condition = this.take('on') ? ` ON ${this.condition()}` : this.take('using') ? ` USING (${this.names().map(name).join(', ')})` : '';
      sql += condition ? ` ${left ? 'LEFT' : 'INNER'} JOIN ${joined}${condition}` : left ? ` LEFT JOIN ${joined} ON true` : ` CROSS JOIN ${joined}`;
    }
  }
  source_(nullable = false) {
    const add = (alias, columns) => this.sources.push(this.see(alias, columns, { nullable }));
    if (this.take('(')) {
      if (!this.isAny(['select', 'with', 'values'])) { const nested = this.from(); this.need(')'); return `(${nested})`; }
      const nested = this.query();
      const columns = this.queryColumns;
      this.need(')');
      const alias = this.alias() ?? `derivee${this.at}`;
      add(alias, columns);
      // Des champs tirés d’une liste JSON se lisent une fois par élément ; recopiés dans la requête, ils se liraient à chaque emploi.
      const once = /^SELECT (?!DISTINCT).* FROM LATERAL cv_json_each\([^()]*\) AS \w+$/su.test(nested) ? ' OFFSET 0' : '';
      return `(${nested}${once}) AS ${name(alias)}`;
    }
    const table = this.table();
    if (this.is('(')) {
      const called = tableFunctions[table.toLowerCase()] ?? this.fail('fonction de table inconnue');
      const items = this.parenthesized(() => this.list(() => this.as(this.expression(), 'text')));
      const alias = this.alias() ?? table;
      add(alias, eachColumns);
      return `LATERAL ${called}(${items.join(', ')}) AS ${name(alias)}`;
    }
    const alias = this.alias();
    if (this.take('indexed', 'by')) this.identifier();
    else if (this.take('not', 'indexed')) { /* PostgreSQL choisit seul. */ }
    // Un alias repris d’une requête englobante : SQLite y cherche encore les colonnes que la table proche n’a pas.
    const outer = alias && this.scope.get(alias.toLowerCase());
    if (outer && !this.sources.includes(outer) && outer.columns !== this.known(table)) {
      const renamed = `${alias}_${this.at}`;
      this.sources.push(Object.assign(this.see(alias, this.known(table), { nullable }), { alias: renamed, renamed: true, outer }));
      return `${name(table)} AS ${name(renamed)}`;
    }
    add(alias ?? table, this.known(table));
    return `${name(table)}${alias ? ` AS ${name(alias)}` : ''}`;
  }
  table() { if (this.is('main', '.')) this.at += 2; return this.identifier(); }
  alias() {
    if (this.take('as')) return this.identifier();
    const token = this.peek();
    return token && (token.kind === 'name' || token.kind === 'word' && !words.has(token.low)) ? this.identifier() : undefined;
  }

  // Écritures.
  statement() {
    this.scope = new Map(this.rows);
    this.common_ = new Map();
    this.selected = undefined;
    let prefix = '';
    if (this.is('with')) {
      const start = this.at;
      this.at++;
      prefix = this.commonTables();
      if (this.isAny(['select', 'values'])) { this.at = start; this.common_ = new Map(); this.parameters = []; return this.query(); }
    }
    if (this.take('insert') || this.is('replace')) return prefix + this.insert();
    if (this.take('update')) return prefix + this.update();
    if (this.take('delete')) return prefix + this.remove();
    if (this.isAny(['select', 'values'])) return this.query();
    if (this.is('create')) return this.create();
    if (this.take('alter', 'table')) return this.alter();
    if (this.take('drop')) {
      const type = this.identifier().toLowerCase();
      const exists = this.take('if', 'exists');
      const target = this.table();
      if (type === 'trigger') return `SELECT cv_drop_trigger(${quote(short(target))}, ${exists})`;
      if (type === 'table') { this.schema.remove(target); return `SELECT cv_drop_table(${quote(target)}, ${exists})`; }
      return `DROP ${type.toUpperCase()} ${exists ? 'IF EXISTS ' : ''}${name(type === 'index' ? short(target) : target)}`;
    }
    return this.fail('instruction non traduite');
  }
  alter() {
    const table = this.table();
    const head = `ALTER TABLE ${name(table)}`;
    if (this.take('rename', 'to')) return `SELECT cv_rename_table(${quote(table)}, ${quote(this.identifier())})`;
    if (this.take('rename')) { this.take('column'); const column = this.identifier(); this.need('to'); return `${head} RENAME COLUMN ${name(column)} TO ${name(this.identifier())}`; }
    if (this.take('drop')) { this.take('column'); return `${head} DROP COLUMN ${name(this.identifier())} CASCADE`; }
    this.need('add');
    this.take('column');
    const known = this.schema.tables.get(table.toLowerCase()) ?? [];
    const column = this.columnOf(this.peek(), this.peek(1));
    this.see(table, [...known, column]);
    const sql = this.columnDefinition([column], table);
    this.schema.add(table, [...known, column]);
    return `${head} ADD COLUMN ${sql}`;
  }
  insert() {
    const replace = this.take('replace') || this.take('or', 'replace');
    const ignore = this.take('or', 'ignore');
    if (this.is('or')) this.fail('variante d’INSERT non traduite');
    this.need('into');
    const table = this.table();
    const known = this.schema.tables.get(table.toLowerCase());
    if (replace && !known?.fts) this.fail('REPLACE : écrire ON CONFLICT');
    const alias = this.take('as') ? this.identifier() : undefined;
    const columns = this.is('(') ? this.names() : known?.map(column => column.name);
    if (known?.fts && columns.length === 1 && columns[0] === table) {
      if (!this.take('values', '(') || this.identifier() !== 'delete-all' || !this.take(')')) this.fail('commande plein texte inconnue');
      return `DELETE FROM ${name(table)}`;
    }
    const targets = columns?.map(column => this.schema.column(table, column) ?? 'any');
    let sql = `INSERT INTO ${name(table)}${alias ? ` AS ${name(alias)}` : ''}${columns ? ` (${columns.map(name).join(', ')})` : ''} `;
    sql += this.take('default', 'values') ? 'DEFAULT VALUES' : this.query(targets);
    if (replace) sql += ` ON CONFLICT (rowid) DO UPDATE SET ${columns.map(column => `${name(column)} = excluded.${name(column)}`).join(', ')}`;
    if (ignore) sql += ' ON CONFLICT DO NOTHING';
    const row = this.see(alias ?? table, known);
    while (this.take('on', 'conflict')) {
      const target = this.is('(') ? ` (${this.parenthesized(() => this.list(() => { const item = this.expression(); return item.nocase ? `lower(${item.sql})` : item.sql; })).join(', ')})` : '';
      const where = this.take('where') ? ` WHERE ${this.condition()}` : '';
      this.need('do');
      if (this.take('nothing')) { sql += ` ON CONFLICT${target}${where} DO NOTHING`; continue; }
      if (!target) this.fail('ON CONFLICT DO UPDATE sans colonne');
      this.need('update', 'set');
      // Dans DO UPDATE, PostgreSQL juge ambigu un nom sans table : il désigne la ligne en place.
      this.scope.set('excluded', { alias: 'excluded', columns: known ?? [] });
      this.scope.delete(row.alias.toLowerCase());
      this.scope.set(row.alias.toLowerCase(), { ...row, qualified: true });
      sql += ` ON CONFLICT${target}${where} DO UPDATE SET ${this.assignments(table)}`;
      if (this.take('where')) sql += ` WHERE ${this.condition()}`;
      this.scope.delete('excluded');
      this.scope.set(row.alias.toLowerCase(), row);
    }
    return sql + this.returning();
  }
  assignments(table) {
    return this.list(() => {
      if (this.is('(')) {
        const columns = this.names();
        this.need('=');
        const targets = columns.map(column => this.schema.column(table, column) ?? 'any');
        if (this.is('(', 'select')) return `(${columns.map(name).join(', ')}) = (${this.parenthesized(() => this.query(targets))})`;
        const { items } = this.expression();
        if (items?.length !== columns.length) this.fail('valeurs attendues');
        return `(${columns.map(name).join(', ')}) = (${items.map((item, index) => this.target(item, targets[index])).join(', ')})`;
      }
      const column = this.identifier();
      this.need('=');
      return `${name(column)} = ${this.target(this.expression(), this.schema.column(table, column))}`;
    }).join(', ');
  }
  update() {
    if (this.is('or')) this.fail('variante d’UPDATE non traduite');
    const table = this.table();
    const alias = this.alias();
    if (this.take('indexed', 'by')) this.identifier();
    this.need('set');
    const start = this.at;
    const place = this.findFrom();
    let from = '';
    let after;
    this.sources = [];
    if (place !== undefined) { this.at = place + 1; from = ` FROM ${this.from()}`; after = this.at; this.at = start; }
    this.see(alias ?? table, this.schema.tables.get(table.toLowerCase()), { qualified: Boolean(from) });
    let sql = `UPDATE ${name(table)}${alias ? ` AS ${name(alias)}` : ''} SET ${this.assignments(table)}${from}`;
    if (after !== undefined) this.at = after;
    if (this.take('where')) sql += ` WHERE ${this.condition()}`;
    return sql + this.returning();
  }
  remove() {
    this.need('from');
    const table = this.table();
    const alias = this.alias();
    this.see(alias ?? table, this.schema.tables.get(table.toLowerCase()));
    if (this.take('indexed', 'by')) this.identifier();
    return `DELETE FROM ${name(table)}${alias ? ` AS ${name(alias)}` : ''}${this.take('where') ? ` WHERE ${this.condition()}` : ''}${this.returning()}`;
  }
  returning() {
    this.queryColumns = [];
    if (!this.take('returning')) return '';
    const output = [];
    const sql = ` RETURNING ${this.list(() => {
      if (this.take('*')) { const entry = [...this.scope.values()].at(-1); output.push(...entry.columns); return this.everyColumn(entry); }
      const { sql: text, kind } = this.value(this.expression());
      const alias = this.take('as') ? this.identifier() : undefined;
      output.push({ name: alias ?? '', kind });
      return alias ? `${text} AS ${name(alias)}` : text;
    }).join(', ')}`;
    this.queryColumns = output;
    return sql;
  }

  // Schéma.
  create() {
    this.need('create');
    if (this.take('virtual', 'table')) return this.fullText();
    const temporary = this.take('temp') || this.take('temporary');
    if (temporary && !(this.temporary && this.is('trigger'))) this.fail('objet temporaire');
    const unique = this.take('unique') ? 'UNIQUE ' : '';
    const type = this.identifier().toLowerCase();
    const exists = this.take('if', 'not', 'exists');
    const target = this.table();
    if (type === 'table') return this.createTable(target, exists);
    if (type === 'index') {
      this.need('on');
      const table = this.identifier();
      this.see(table, this.schema.tables.get(table.toLowerCase()));
      const columns = this.parenthesized(() => this.list(() => {
        const item = this.expression();
        const descending = this.take('desc') ? ' DESC' : (this.take('asc'), '');
        return `(${item.nocase ? `lower(${item.sql})` : item.kind === 'json' ? this.as(item, 'text') : this.value(item).sql})${descending}`;
      }));
      return `CREATE ${unique}INDEX ${exists ? 'IF NOT EXISTS ' : ''}${name(short(target))} ON ${name(table)} (${columns.join(', ')})${this.take('where') ? ` WHERE ${this.condition()}` : ''}`;
    }
    if (type === 'view') { this.need('as'); const body = this.query(); this.schema.add(target, this.queryColumns.map(({ name: label, kind, notNull }) => ({ name: label, kind, notNull }))); return `CREATE ${exists ? 'OR REPLACE ' : ''}VIEW ${name(target)} AS ${body}`; }
    if (type === 'trigger') return this.createTrigger(target, exists, temporary);
    return this.fail('objet inconnu');
  }
  /** Le texte s’enregistre déjà découpé en mots, comme fts5 ; la base ne rend jamais ce texte, seulement le rang de la ligne. */
  fullText() {
    const exists = this.take('if', 'not', 'exists') ? 'IF NOT EXISTS ' : '';
    const table = this.table();
    this.need('using', 'fts5', '(', 'body');
    const options = this.source.slice(this.peek().start);
    if (!/tokenize='unicode61 remove_diacritics 2'/u.test(options) || !/content=''/u.test(options)) this.fail('réglage plein texte inconnu');
    while (this.peek() && !this.is(';')) this.at++;
    this.schema.add(table, [{ name: 'rowid', kind: 'num', integer: true, notNull: true }, { name: 'body', kind: 'fts' }], true);
    return `CREATE TABLE ${exists}${name(table)} (rowid bigint PRIMARY KEY, body text)`;
  }
  columnOf(label, type) { return { name: label.text, kind: columnTypes[type?.low]?.[1] ?? 'any', integer: ['integer', 'int'].includes(type?.low) }; }
  createTable(table, exists) {
    if (this.is('as')) this.fail('CREATE TABLE AS');
    const columns = [];
    const start = this.at;
    // Premier passage pour connaître les colonnes, que les CHECK peuvent citer avant leur définition.
    let depth = 0;
    for (let index = this.at; index < this.tokens.length; index++) {
      const token = this.tokens[index];
      if (token.text === '(' && token.kind === 'op' && ++depth === 1 || token.text === ',' && depth === 1) {
        const [column, type] = [this.tokens[index + 1], this.tokens[index + 2]];
        if (column && !['primary', 'unique', 'check', 'foreign', 'constraint'].includes(column.low)) columns.push(this.columnOf(column, type));
      }
      if (token.text === ')' && token.kind === 'op' && --depth === 0) break;
    }
    this.see(table, columns);
    this.at = start;
    this.need('(');
    const parts = this.list(() => this.isAny(['primary', 'unique', 'check', 'foreign', 'constraint']) ? this.tableConstraint(table) : this.columnDefinition(columns, table)).filter(Boolean);
    this.need(')');
    while (this.peek() && !this.is(';')) if (!this.take('strict') && !this.take('without', 'rowid') && !this.take(',')) this.fail('option de table inconnue');
    this.schema.add(table, columns);
    const counted = columns.find(column => column.counted);
    return `CREATE TABLE ${exists ? 'IF NOT EXISTS ' : ''}${name(table)} (${parts.join(', ')})${counted ? `;
CREATE OR REPLACE TRIGGER cv_counted AFTER INSERT ON ${name(table)} FOR EACH ROW EXECUTE FUNCTION cv_counted(${quote(counted.name)})` : ''}`;
  }
  columnDefinition(columns, table) {
    const column = columns.find(item => item.name === this.peek().text);
    const label = this.identifier();
    const type = this.identifier().toLowerCase();
    let sql = `${name(label)} ${(columnTypes[type] ?? this.fail('type inconnu'))[0]}`;
    for (;;) {
      if (this.take('constraint')) { sql += ` CONSTRAINT ${name(this.identifier())}`; continue; }
      if (this.take('not', 'null')) { column.notNull = true; sql += ' NOT NULL'; continue; }
      if (this.take('primary', 'key')) {
        column.notNull = true;
        const counted = this.take('autoincrement');
        if (counted) column.counted = true;
        sql += `${type === 'integer' ? ` DEFAULT cv_next_id(${quote(table)}, ${quote(label)}, ${counted})` : ''} PRIMARY KEY`;
        continue;
      }
      if (this.take('unique')) { sql += ' UNIQUE'; continue; }
      if (this.take('collate')) { if (this.identifier().toLowerCase() !== 'nocase') this.fail('classement inconnu'); column.nocase = true; continue; }
      if (this.take('default')) { sql += ` DEFAULT ${this.value(this.is('(') ? this.primary() : this.unary()).sql}`; continue; }
      if (this.take('check')) { sql += ` CHECK (${this.parenthesized(() => this.condition())})`; continue; }
      if (this.is('references')) { this.references(table, [label]); continue; }
      if (column.nocase && / (?:PRIMARY KEY|UNIQUE)/u.test(sql)) this.fail('unicité sans casse : à écrire en index');
      return sql;
    }
  }
  tableConstraint(table) {
    const label = this.take('constraint') ? `CONSTRAINT ${name(this.identifier())} ` : '';
    if (this.take('primary', 'key')) return `${label}PRIMARY KEY (${this.names().map(name).join(', ')})`;
    if (this.take('unique')) return `${label}UNIQUE (${this.names().map(name).join(', ')})`;
    if (this.take('check')) return `${label}CHECK (${this.parenthesized(() => this.condition())})`;
    this.need('foreign', 'key');
    this.references(table, this.names(), label);
    return '';
  }
  /** SQLite accepte une référence à une table qui n’existe pas encore : la clé s’ajoute donc à part, quand les deux sont là. */
  references(table, columns, label = '') {
    this.need('references');
    const target = this.identifier();
    let sql = `ALTER TABLE ${name(table)} ADD ${label}FOREIGN KEY (${columns.map(name).join(', ')}) REFERENCES ${name(target)}${this.is('(') ? ` (${this.names().map(name).join(', ')})` : ''}`;
    while (this.take('on')) {
      const event = this.identifier().toUpperCase();
      const action = this.take('set') ? `SET ${this.identifier().toUpperCase()}` : this.take('no', 'action') ? 'NO ACTION' : this.identifier().toUpperCase();
      sql += ` ON ${event} ${action}`;
    }
    if (this.take('deferrable')) sql += ` DEFERRABLE${this.take('initially', 'deferred') ? ' INITIALLY DEFERRED' : ''}`;
    this.links.push({ table, target, sql });
  }
  createTrigger(trigger, exists, temporary) {
    const moment = this.take('before') ? 'BEFORE' : this.take('after') ? 'AFTER' : this.fail('BEFORE ou AFTER attendu');
    const event = this.identifier().toUpperCase();
    const columns = event === 'UPDATE' && this.take('of') ? ` OF ${this.list(() => name(this.identifier())).join(', ')}` : '';
    this.need('on');
    const table = this.table();
    this.take('for', 'each', 'row');
    const known = this.schema.tables.get(table.toLowerCase()) ?? this.fail('table inconnue');
    this.rows = new Map(['new', 'old'].map(row => [row, { alias: row, columns: known }]));
    this.scope = new Map(this.rows);
    const conditions = [...temporary ? [this.temporary(trigger)] : [], ];
    if (this.take('when')) { const when = this.expression(); conditions.push(...when.terms ?? [this.truth(when)]); }
    this.need('begin');
    const body = [];
    while (!this.take('end')) {
      if (this.take('select', 'raise', '(', 'ignore', ')', ';')) { if (moment !== 'BEFORE') this.fail('RAISE(IGNORE) après coup'); body.push('RETURN NULL;'); continue; }
      const reads = this.isAny(['select', 'values']);
      const sql = this.statement();
      body.push(reads ? `PERFORM * FROM (${sql}) AS controle;` : `${sql};`);
      this.need(';');
    }
    this.rows = undefined;
    const target = short(`${temporary ? 'temp_' : ''}${trigger}`);
    const routine = name(short(`${target}_fn`));
    // Un IF par condition : « NULL AND … » calcule la suite dans PostgreSQL, alors que SQLite s’arrête là.
    const { declared, lines } = cachedJson([...conditions.map(one => `IF ${one} THEN`), ...body]);
    const definition = [`CREATE FUNCTION ${routine}() RETURNS trigger LANGUAGE plpgsql AS $canevif$\n#variable_conflict use_column\n${declared}BEGIN\n  ${tallied.has(trigger) ? 'PERFORM cv_tally();\n  ' : ''}${idle[trigger] ? `IF ${idle[trigger]} THEN RETURN NEW; END IF;\n  ` : ''}${lines.join('\n  ')}${' END IF;'.repeat(conditions.length)}\n`
      + `  RETURN ${event === 'DELETE' ? 'OLD' : 'NEW'};\nEND $canevif$`,
    `CREATE TRIGGER ${name(target)} ${moment} ${event}${columns} ON ${name(table)} FOR EACH ROW EXECUTE FUNCTION ${routine}()`];
    if (!exists) return definition.join(';\n');
    return `DO $si_absent$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = ${quote(target)} AND NOT tgisinternal) THEN\n${definition.map(item => `EXECUTE $texte$${item}$texte$;`).join('\n')}\nEND IF; END $si_absent$`;
  }

  script() {
    const statements = [];
    while (this.peek()) {
      if (this.take(';')) continue;
      statements.push(this.statement());
      if (this.peek()) this.need(';');
    }
    return statements;
  }
}

/**
 * Une ou plusieurs instructions. parameters donne, dans l’ordre de $1, $2…, la position ou le nom attendu ; columns, le nom et le genre de chaque
 * colonne rendue par la dernière, « json » voulant dire écrite en JSON ; links, les clés étrangères à ajouter une fois les tables en place.
 */
export function translate(sql, options) {
  const translator = new Translator(sql, options);
  const statements = translator.script();
  return { statements, parameters: translator.parameters, links: translator.links, columns: (translator.queryColumns ?? []).map(({ name: label, kind }) => ({ name: label, kind })) };
}
