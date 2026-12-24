/**
 * Traduit vers PostgreSQL le SQL que le serveur écrit pour SQLite (ADR-0007, tranche 2). Rien en service ne l’emploie encore.
 * Une construction inconnue lève une erreur : mieux vaut une requête refusée qu’une requête qui rend autre chose.
 * parameterKinds dit, pour chaque position ou nom, si la valeur est int, real, text, blob ou null.
 *
 * Chaque expression porte un genre, parce que SQLite convertit là où PostgreSQL refuse :
 * bool (comparaison, entier pour SQLite), num, text, json (valeur sortie d’un JSON, rendue en texte), blob, any (inconnu).
 */
const reserved = new Set(`all analyse analyze and any array as asc asymmetric both case cast check collate column constraint create current_date current_role
  current_time current_timestamp current_user default deferrable desc distinct do else end except false fetch for foreign from grant group having in initially
  intersect into lateral leading limit localtime localtimestamp not null offset on only or order placing primary references returning select session_user some
  symmetric table then to trailing true union unique user using variadic when where window with`.split(/\s+/u));
const words = new Set(`select from where group having order limit offset union except intersect on using join inner left cross natural full right as set values
  returning when then else end and or not between in is like glob match escape collate asc desc nulls window filter over do conflict indexed materialized
  distinct all exists case cast with recursive default check unique primary references constraint foreign begin`.split(/\s+/u));
const jsonColumns = new Set(['key', 'value', 'atom']);
const joinWords = ['join', 'inner', 'left', 'cross'];

const quote = text => `'${text.replaceAll("'", "''")}'`;
const name = text => /^[a-z_][a-z0-9_]*$/u.test(text) && !reserved.has(text) ? text : `"${text.replaceAll('"', '""')}"`;

const numeric = kind => kind === 'num' || kind === 'bool';

export class UntranslatableSql extends Error {}

function tokenize(sql) {
  const pattern = /(?<space>\s+|--[^\n]*|\/\*[\s\S]*?\*\/)|(?<blob>[xX]'[0-9a-fA-F]*')|(?<string>'(?:[^']|'')*')|(?<quoted>"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\])|(?<number>0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|(?<param>\?\d*|[:@$][A-Za-z_]\w*)|(?<word>[A-Za-z_\u0080-\uffff][\w\u0080-\uffff$]*)|(?<op>->>|->|\|\||<=|>=|<>|!=|==|<<|>>|[-+*/%<>=~&|(),.;])/yu;
  const tokens = [];
  while (pattern.lastIndex < sql.length) {
    const start = pattern.lastIndex;
    const match = pattern.exec(sql);
    if (!match) throw new UntranslatableSql(`Caractère inattendu : ${sql.slice(start, start + 30)}`);
    const [kind, text] = Object.entries(match.groups).find(([, value]) => value !== undefined);
    if (kind === 'space') continue;
    if (kind === 'quoted') tokens.push({ kind: 'name', text: text.slice(1, -1).replaceAll('""', '"'), start, end: pattern.lastIndex });
    else if (kind === 'string') tokens.push({ kind, text: text.slice(1, -1).replaceAll("''", "'"), start, end: pattern.lastIndex });
    else tokens.push({ kind, text, low: kind === 'word' ? text.toLowerCase() : text, start, end: pattern.lastIndex });
  }
  return tokens;
}

/** Ce que la traduction doit savoir des tables ; se remplit en traduisant les CREATE TABLE. */
export class Schema {
  tables = new Map();
  columns = new Map();

  add(table, columns) {
    this.tables.set(table.toLowerCase(), columns);
    for (const column of columns) {
      const key = column.name.toLowerCase();
      const known = this.columns.get(key);
      if (!known) this.columns.set(key, { ...column });
      else {
        if (known.kind !== column.kind) known.kind = 'any';
        known.notNull &&= column.notNull;
        if (known.nocase !== column.nocase) known.nocase = undefined;
      }
    }
  }

  column(table, column) {
    const exact = this.tables.get(table?.toLowerCase())?.find(item => item.name.toLowerCase() === column.toLowerCase());
    return exact ?? this.columns.get(column.toLowerCase());
  }
}

const columnTypes = { integer: ['bigint', 'num'], int: ['bigint', 'num'], real: ['double precision', 'num'], text: ['text', 'text'], blob: ['bytea', 'blob'], any: ['text', 'any'] };

/** Fonctions rendues telles quelles, avec le genre du résultat ; « cv_ » désigne celles de compatibility.sql. */
const functions = {
  count: ['count', 'num'], sum: ['sum', 'num'], avg: ['avg', 'num'], length: ['length', 'num'], octet_length: ['octet_length', 'num'], abs: ['abs', 'num'],
  lower: ['lower', 'text'], upper: ['upper', 'text'], replace: ['replace', 'text'], substr: ['cv_substr', 'text'], instr: ['strpos', 'num'],
  char: ['cv_char', 'text'], hex: ['cv_hex', 'text'], randomblob: ['cv_randomblob', 'blob'], round: ['cv_round', 'num'], unixepoch: ['cv_unixepoch', 'num'],
  row_number: ['row_number', 'num'], rank: ['rank', 'num'], dense_rank: ['dense_rank', 'num'],
  json_extract: ['cv_json_extract', 'json'], json_type: ['cv_json_type', 'text'], json_valid: ['cv_json_valid', 'bool'], json: ['cv_json', 'rawjson'],
  json_array_length: ['cv_json_array_length', 'num'], json_remove: ['cv_json_remove', 'rawjson'], json_patch: ['cv_json_patch', 'rawjson'],
  jsonb_extract: ['cv_json_extract', 'json'], jsonb_patch: ['cv_json_patch', 'rawjson'], jsonb: ['cv_json', 'rawjson'],
};
const tableFunctions = { json_each: 'cv_json_each', jsonb_each: 'cv_json_each', pragma_table_info: 'cv_table_info', pragma_foreign_key_list: 'cv_foreign_key_list' };
const textArguments = new Set(['lower', 'upper', 'replace', 'substr', 'instr', 'length', 'octet_length', 'trim', 'json_extract', 'json_type', 'json_valid', 'json',
  'json_array_length', 'json_remove', 'json_patch', 'jsonb_extract', 'jsonb_patch', 'jsonb']);
const numberArguments = new Set(['sum', 'avg', 'abs', 'round', 'char', 'randomblob']);

class Translator {
  constructor(sql, { schema = new Schema(), parameterKinds = () => 'any' } = {}) {
    this.source = sql;
    this.tokens = tokenize(sql);
    this.at = 0;
    this.schema = schema;
    this.parameterKinds = parameterKinds;
    this.parameters = [];
    this.positions = 0;
    this.aliases = new Map();
    this.outputs = new Map();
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
  list(read) { const items = [read()]; while (this.take(',')) items.push(read()); return items; }
  parenthesized(read) { this.need('('); const value = read(); this.need(')'); return value; }
  names() { return this.parenthesized(() => this.list(() => this.identifier())); }

  // Conversions entre genres.
  truth({ sql, kind }) {
    if (kind === 'bool') return sql;
    if (kind === 'json' || kind === 'text' || kind === 'rawjson') return `cv_truth(${sql})`;
    return sql === '1' ? 'true' : sql === '0' ? 'false' : `(${sql}) <> 0`;
  }
  value(expression) { return expression.kind === 'bool' ? { ...expression, sql: `(${expression.sql})::integer::bigint`, kind: 'num' } : expression; }
  as(expression, kind) {
    const { sql, kind: from } = this.value(expression);
    if (sql === 'NULL' || kind === from || kind === 'any' || kind === undefined || kind === 'blob') return sql;
    if (kind === 'num') return ['json', 'text'].includes(from) ? `cv_number(${sql})` : sql;
    if (kind === 'text' || kind === 'json') return from === 'num' ? `(${sql})::text` : sql;
    return sql;
  }
  /** Pour comparer : SQLite place tout texte après tout nombre, et ne confond jamais "12" et 12 dans un JSON. */
  comparable(expression, kind) {
    if (kind !== 'num' || !['json', 'text', 'rawjson'].includes(expression.kind)) return this.as(expression, kind);
    return expression.number ?? `cv_comparable(${expression.sql})`;
  }
  /** Une colonne de texte garde son genre face à un nombre ; sinon c’est le nombre qui commande. */
  compared(expressions) {
    const kind = this.common(expressions);
    const texts = expressions.filter(item => item.kind === 'text');
    return kind === 'num' && texts.some(item => item.column) && !expressions.some(item => numeric(item.kind) && item.column) ? 'text' : kind;
  }
  /** Le genre où SQLite comparerait ces valeurs. */
  common(expressions) {
    const kinds = new Set(expressions.filter(({ sql }) => sql !== 'NULL').map(({ kind }) => kind === 'bool' ? 'num' : kind === 'rawjson' ? 'text' : kind));
    if (kinds.size === 1) return [...kinds][0];
    if (kinds.has('num') && (kinds.has('json') || kinds.has('text'))) return 'num';
    if (kinds.has('any') || !kinds.size) return kinds.has('num') ? 'num' : 'any';
    return 'text';
  }
  /** COALESCE, CASE et leurs semblables gardent un texte dès qu’une branche en est un. */
  merged(expressions) {
    const kind = this.common(expressions);
    const target = kind === 'num' && expressions.some(item => item.kind === 'json' || item.kind === 'text') ? 'json' : kind;
    return { kind: target, items: expressions.map(item => this.as(item, target)) };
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
    while (this.take('and')) left = { sql: `(${this.truth(left)} AND ${this.truth(this.not())})`, kind: 'bool' };
    return left;
  }
  not() {
    if (this.is('not') && !this.is('not', 'exists')) { this.at++; return { sql: `(NOT ${this.truth(this.not())})`, kind: 'bool' }; }
    return this.comparison();
  }
  pair(left, operator, right) {
    const nocase = left.nocase || right.nocase;
    const kind = this.compared([left, right]);
    if (['<', '<=', '>', '>='].includes(operator) && left.kind === 'json' && right.kind === 'json') this.fail('ordre entre deux valeurs JSON : préciser avec CAST');
    let sides = left.row ? [left.sql, right.sql] : [this.comparable(left, kind), this.comparable(right, kind)];
    if (nocase) sides = sides.map(side => `lower(${side})`);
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
      if (this.is('match')) this.fail('recherche plein texte : à écrire à part');
      return left;
    }
  }
  membership(left, not) {
    if (!this.take('(')) return { sql: `(${this.value(left).sql} ${not}IN (SELECT * FROM ${name(this.table())}))`, kind: 'bool' };
    if (this.isAny(['select', 'with', 'values'])) {
      const query = this.query(left.row ? undefined : [left.kind === 'bool' ? 'num' : left.kind]);
      this.need(')');
      return { sql: `(${left.nocase ? `lower(${left.sql})` : this.value(left).sql} ${not}IN (${query}))`, kind: 'bool' };
    }
    if (this.take(')')) return { sql: not ? 'true' : 'false', kind: 'bool' };
    const items = this.list(() => this.expression());
    this.need(')');
    const kind = this.compared([left, ...items]);
    const lower = left.nocase ? side => `lower(${side})` : side => side;
    return { sql: `(${left.row ? left.sql : lower(this.comparable(left, kind))} ${not}IN (${items.map(item => item.row ? item.sql : lower(this.comparable(item, kind))).join(', ')}))`, kind: 'bool' };
  }
  arithmetic(next, operators) {
    let left = next();
    while (this.peek()?.kind === 'op' && operators.includes(this.peek().text)) {
      const operator = this.tokens[this.at++].text;
      const right = next();
      left = operator === '||' ? { sql: `(${this.as(left, 'text')} || ${this.as(right, 'text')})`, kind: 'text' }
        : { sql: `(${this.as(left, 'num')} ${operator} ${this.as(right, 'num')})`, kind: 'num' };
    }
    return left;
  }
  additive() { return this.arithmetic(() => this.arithmetic(() => this.arithmetic(() => this.unary(), ['->', '->>', '||']), ['*', '/', '%']), ['+', '-', '&', '|', '<<', '>>']); }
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
    const key = token.text === '?' ? ++this.positions : /^\?\d/u.test(token.text) ? Number(token.text.slice(1)) : token.text.slice(1);
    const kind = this.parameterKinds(key);
    if (kind === 'null') return { sql: 'NULL', kind: 'any' }; // PostgreSQL ne devine pas le type d’un paramètre nul.
    let index = this.parameters.indexOf(key);
    if (index < 0) index = this.parameters.push(key) - 1;
    const cast = { int: '::bigint', real: '::double precision', text: '::text', blob: '::bytea' }[kind] ?? '';
    return { sql: `$${index + 1}${cast}`, kind: { int: 'num', real: 'num' }[kind] ?? kind };
  }
  primary() {
    const token = this.peek();
    if (!token) this.fail('expression attendue');
    this.at++;
    if (token.kind === 'string') return { sql: quote(token.text), kind: 'text' };
    if (token.kind === 'number') return { sql: /^0x/iu.test(token.text) ? String(Number(token.text)) : /[.eE]/u.test(token.text) ? `${token.text}::double precision` : token.text, kind: 'num' };
    if (token.kind === 'blob') return { sql: `'\\x${token.text.slice(2, -1)}'::bytea`, kind: 'blob' };
    if (token.kind === 'param') return this.parameter(token);
    if (token.text === '(') {
      if (this.isAny(['select', 'with', 'values'])) { const query = this.query(); this.need(')'); return { sql: `(${query})`, kind: this.queryKinds?.[0] ?? 'any' }; }
      const items = this.list(() => this.expression());
      this.need(')');
      if (items.length > 1) return { sql: `(${items.map(item => this.value(item).sql).join(', ')})`, kind: 'any', row: true };
      return { ...items[0], sql: `(${items[0].sql})` };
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
    const table = parts.length > 1 ? parts.at(-2) : undefined;
    if (last.toLowerCase() === 'rowid') this.fail('rowid : pas d’équivalent');
    const known = this.schema.column(this.aliases.get(table?.toLowerCase()) ?? table, last);
    const kind = this.outputs.get(last.toLowerCase()) ?? (jsonColumns.has(last.toLowerCase()) ? 'json' : known?.kind) ?? 'any';
    const prefix = /^(?:new|old)$/iu.test(table ?? '') ? table.toUpperCase() : table && name(table);
    return { sql: prefix ? `${prefix}.${name(last)}` : name(last), kind, nocase: known?.nocase, notNull: known?.notNull, column: true };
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
    if (type === 'text') return { sql: expression.kind === 'blob' ? `convert_from(${expression.sql}, 'UTF8')` : `(${this.value(expression).sql})::text`, kind: 'text' };
    if (type === 'integer') return { sql: `cv_integer(${this.value(expression).sql})`, kind: 'num' };
    if (type === 'real') return { sql: `cv_real(${this.value(expression).sql})`, kind: 'num' };
    if (type === 'blob') return { sql: `convert_to(${this.as(expression, 'text')}, 'UTF8')`, kind: 'blob' };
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
      if (items.length === 1) return { sql: `${called}(${distinct}${this.value(items[0]).sql})`, kind: kind === 'bool' ? 'num' : kind };
      const values = items.map(item => this.as(item, kind)); // SQLite rend NULL dès qu’un argument l’est.
      return { sql: `(CASE WHEN ${values.map(item => `${item} IS NULL`).join(' OR ')} THEN NULL ELSE ${called === 'max' ? 'GREATEST' : 'LEAST'}(${values.join(', ')}) END)`, kind };
    }
    if (called === 'trim') return { sql: `btrim(${items.map(item => this.as(item, 'text')).join(', ')})`, kind: 'text' };
    if (called === 'typeof') return { sql: items[0].sql === 'NULL' ? "'null'" : `cv_typeof(${this.typed(items[0])})`, kind: 'text' };
    if (called === 'group_concat') return { sql: `string_agg(${distinct}${this.as(items[0], 'text')}, ${items[1]?.sql ?? "','"}${sorted})`, kind: 'text' };
    if (['json_group_array', 'jsonb_group_array'].includes(called)) return { sql: `cv_json_group_array(${distinct}${this.element(items[0])}${sorted})`, kind: 'rawjson' };
    if (['json_array', 'jsonb_array'].includes(called)) return { sql: `cv_json_array(${items.length ? items.map(item => this.element(item)).join(', ') : 'VARIADIC ARRAY[]::text[]'})`, kind: 'rawjson' };
    if (['json_object', 'jsonb_object'].includes(called)) return { sql: `cv_json_object(${items.map((item, index) => index % 2 ? this.element(item) : this.as(item, 'text')).join(', ')})`, kind: 'rawjson' };
    const [target, kind] = functions[called] ?? this.fail(`fonction ${called} inconnue`);
    const wanted = numberArguments.has(called) ? 'num' : textArguments.has(called) ? 'text' : undefined;
    const values = items.map((item, index) => this.as(item, index && called === 'substr' ? 'num' : wanted));
    if (called === 'length' && items[0].kind === 'blob') return { sql: `octet_length(${values[0]})`, kind };
    if (called === 'json_extract' && items.length > 2) return { sql: `cv_json_extract_all(${values.join(', ')})`, kind: 'rawjson' };
    return { sql: `${target}(${distinct}${values.join(', ')}${sorted})`, kind, ...(kind === 'json' && { number: `cv_json_comparable(${values.join(', ')})` }) };
  }
  /** Une valeur devenue élément JSON, écrite en JSON. */
  element(item) {
    const { sql, kind } = this.value(item);
    if (sql === 'NULL') return "'null'";
    if (kind === 'rawjson') return `COALESCE(${sql}, 'null')`;
    if (kind === 'json') this.fail('valeur JSON recopiée : préciser avec json() ou CAST');
    return `cv_json_quote(${this.typed(item)})`;
  }
  /** Une constante de texte n’a pas de type pour PostgreSQL tant qu’on ne le dit pas. */
  typed(item) { const { sql, kind } = this.value(item); return kind === 'text' && sql.startsWith("'") ? `${sql}::text` : sql; }
  window() {
    return this.parenthesized(() => {
      const partition = this.take('partition', 'by') ? `PARTITION BY ${this.list(() => this.value(this.expression()).sql).join(', ')} ` : '';
      const order = this.take('order', 'by') ? `ORDER BY ${this.orderTerms()}` : '';
      if (!this.is(')')) this.fail('cadre de fenêtre non traduit');
      return `${partition}${order}`;
    }).replace(/^|$/gu, (_, offset) => offset ? ')' : '(');
  }
  orderTerms() {
    return this.list(() => {
      const expression = this.value(this.expression());
      const descending = this.take('desc');
      if (!descending) this.take('asc');
      const nulls = this.take('nulls', 'first') ? 'FIRST' : this.take('nulls', 'last') ? 'LAST' : descending ? 'LAST' : 'FIRST';
      const suffix = `${descending ? ' DESC' : ''}${expression.notNull ? '' : ` NULLS ${nulls}`}`;
      if (/^\d+$/u.test(expression.sql)) return `${expression.sql}${descending ? ' DESC' : ''}`;
      if (expression.nocase) return `lower(${expression.sql})${suffix}`;
      // SQLite range les nombres avant les textes : une valeur JSON se trie donc deux fois.
      if (expression.kind === 'json') return `(${expression.sql} IS NOT NULL)${descending ? ' DESC' : ''}, cv_number(${expression.sql})${descending ? ' DESC NULLS FIRST' : ' NULLS LAST'}, ${expression.sql}${descending ? ' DESC' : ''}`;
      return `${expression.sql}${suffix}`;
    }).join(', ');
  }

  // Requêtes.
  query(targets) {
    let prefix = '';
    if (this.take('with')) prefix = this.commonTables();
    let sql = this.core(targets);
    const kinds = this.queryKinds;
    for (;;) {
      const operator = ['union', 'except', 'intersect'].find(item => this.take(item));
      if (!operator) break;
      sql += ` ${operator.toUpperCase()}${this.take('all') ? ' ALL' : ''} ${this.core(targets ?? kinds)}`;
    }
    if (this.take('order', 'by')) sql += ` ORDER BY ${this.orderTerms()}`;
    if (this.take('limit')) {
      const limit = this.expression();
      sql += /^\(-1\)$/u.test(limit.sql) ? '' : ` LIMIT ${limit.kind === 'num' ? limit.sql : `cv_limit(${limit.sql})`}`;
      if (this.take('offset')) sql += ` OFFSET ${this.expression().sql}`;
      else if (this.is(',')) this.fail('LIMIT a, b');
    }
    this.queryKinds = kinds;
    return prefix + sql;
  }
  commonTables() {
    const recursive = this.take('recursive') ? 'RECURSIVE ' : '';
    return `WITH ${recursive}${this.list(() => {
      const table = this.identifier();
      const columns = this.is('(') ? this.names() : undefined;
      this.need('as');
      const materialized = this.take('materialized') ? 'MATERIALIZED ' : this.take('not', 'materialized') ? 'NOT MATERIALIZED ' : '';
      const body = this.parenthesized(() => {
        if (columns) columns.forEach(column => this.outputs.delete(column.toLowerCase()));
        return this.query();
      });
      columns?.forEach((column, index) => this.output(column, this.queryKinds?.[index]));
      return `${name(table)}${columns ? ` (${columns.map(name).join(', ')})` : ''} AS ${materialized}(${body})`;
    }).join(', ')} `;
  }
  output(column, kind) { if (kind && kind !== 'any') this.outputs.set(column.toLowerCase(), kind === 'bool' ? 'num' : kind); }
  core(targets) {
    if (this.take('values')) {
      return `VALUES ${this.list(() => {
        const items = this.parenthesized(() => this.list(() => this.expression()));
        this.queryKinds = items.map(({ kind }) => kind);
        return `(${items.map((item, index) => this.as(item, targets?.[index])).join(', ')})`;
      }).join(', ')}`;
    }
    this.need('select');
    const distinct = this.take('distinct') ? 'DISTINCT ' : (this.take('all'), '');
    // Les alias de tables viennent après les colonnes : lire FROM d’abord donne le bon genre à chaque colonne.
    this.scanAliases();
    const kinds = [];
    const pending = [];
    const columns = this.list(() => {
      if (this.take('*')) { kinds.star = true; return '*'; }
      if (this.peek(1)?.text === '.' && this.peek(2)?.text === '*') { const table = this.identifier(); this.at += 2; kinds.star = true; return `${name(table)}.*`; }
      const expression = this.expression();
      const alias = this.take('as') || (this.peek() && ['word', 'name'].includes(this.peek().kind) && !words.has(this.peek().low)) ? this.identifier() : undefined;
      const target = kinds.star ? undefined : targets?.[kinds.length];
      const sql = this.as(expression, target);
      kinds.push(target && target !== 'any' ? target : expression.kind === 'bool' ? 'num' : expression.kind);
      if (alias) pending.push([alias, kinds.at(-1)]);
      return alias ? `${sql} AS ${name(alias)}` : sql;
    });
    let sql = `SELECT ${distinct}${columns.join(', ')}`;
    if (this.take('from')) sql += ` FROM ${this.from()}`;
    if (this.take('where')) sql += ` WHERE ${this.condition()}`;
    if (this.take('group', 'by')) sql += ` GROUP BY ${this.list(() => this.value(this.expression()).sql).join(', ')}`;
    if (this.take('having')) sql += ` HAVING ${this.condition()}`;
    if (this.take('window')) sql += ` WINDOW ${this.list(() => { const window = this.identifier(); this.need('as'); return `${name(window)} AS ${this.window()}`; }).join(', ')}`;
    for (const [alias, kind] of pending) this.output(alias, kind);
    this.queryKinds = kinds.star ? undefined : kinds;
    return sql;
  }
  scanAliases() {
    let depth = 0;
    for (let index = this.at; index < this.tokens.length; index++) {
      const token = this.tokens[index];
      if (token.text === '(' && token.kind === 'op') depth++;
      if (token.text === ')' && token.kind === 'op' && --depth < 0) break;
      if (depth || !['from', 'join', ','].includes(token.low)) continue;
      const after = this.tokens.slice(index + 1, index + 6);
      if (after[0]?.low === 'main' && after[1]?.text === '.') after.splice(0, 2);
      const table = after[0]?.text.toLowerCase();
      if (!this.schema.tables.has(table)) continue;
      const alias = after[1]?.low === 'as' ? after[2] : after[1];
      this.aliases.set(alias && ['word', 'name'].includes(alias.kind) && !words.has(alias.low) ? alias.text.toLowerCase() : table, table);
    }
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
      const joined = this.source_();
      const condition = this.take('on') ? ` ON ${this.condition()}` : this.take('using') ? ` USING (${this.names().map(name).join(', ')})` : '';
      sql += condition ? ` ${left ? 'LEFT' : 'INNER'} JOIN ${joined}${condition}` : left ? ` LEFT JOIN ${joined} ON true` : ` CROSS JOIN ${joined}`;
    }
  }
  source_() {
    if (this.take('(')) {
      const nested = this.isAny(['select', 'with', 'values']) ? this.query() : this.from();
      this.need(')');
      const alias = this.alias();
      return `(${nested})${alias ? ` AS ${name(alias)}` : ''}`;
    }
    const table = this.table();
    if (this.is('(')) {
      const called = tableFunctions[table.toLowerCase()] ?? this.fail('fonction de table inconnue');
      const items = this.parenthesized(() => this.list(() => this.as(this.expression(), 'text')));
      return `LATERAL ${called}(${items.join(', ')}) AS ${name(this.alias() ?? table)}`;
    }
    const alias = this.alias();
    if (this.take('indexed', 'by')) this.identifier();
    else if (this.take('not', 'indexed')) { /* PostgreSQL choisit seul. */ }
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
    let prefix = '';
    if (this.is('with')) {
      const start = this.at;
      this.at++;
      prefix = this.commonTables();
      if (this.isAny(['select', 'values'])) { this.at = start; this.outputs.clear(); this.parameters = []; this.positions = 0; return this.query(); }
    }
    if (this.take('insert') || this.is('replace')) return prefix + this.insert();
    if (this.take('update')) return prefix + this.update();
    if (this.take('delete')) return prefix + this.remove();
    if (this.isAny(['select', 'values'])) return this.query();
    if (this.is('create')) return this.create();
    if (this.take('drop')) {
      const type = this.identifier().toLowerCase();
      const exists = this.take('if', 'exists') ? 'IF EXISTS ' : '';
      const target = name(this.table());
      if (type === 'trigger') return `SELECT cv_drop_trigger(${quote(target.replace(/^"|"$/gu, ''))}, ${exists ? 'true' : 'false'})`;
      return `DROP ${type.toUpperCase()} ${exists}${target}`;
    }
    return this.fail('instruction non traduite');
  }
  insert() {
    const replace = this.take('replace') || this.take('or', 'replace');
    if (replace) this.fail('REPLACE : écrire ON CONFLICT');
    const ignore = this.take('or', 'ignore');
    if (this.is('or')) this.fail('variante d’INSERT non traduite');
    this.need('into');
    const table = this.table();
    const alias = this.take('as') ? this.identifier() : undefined;
    this.aliases.set((alias ?? table).toLowerCase(), table.toLowerCase());
    this.aliases.set('excluded', table.toLowerCase());
    const columns = this.is('(') ? this.names() : this.schema.tables.get(table.toLowerCase())?.map(column => column.name);
    const targets = columns?.map(column => this.schema.column(table, column)?.kind ?? 'any');
    let sql = `INSERT INTO ${name(table)}${alias ? ` AS ${name(alias)}` : ''}${columns ? ` (${columns.map(name).join(', ')})` : ''} `;
    sql += this.take('default', 'values') ? 'DEFAULT VALUES' : this.query(targets);
    this.outputs.clear(); // Les alias du SELECT ne se voient pas dans ON CONFLICT ni RETURNING.
    if (ignore) sql += ' ON CONFLICT DO NOTHING';
    while (this.take('on', 'conflict')) {
      const target = this.is('(') ? ` (${this.parenthesized(() => this.list(() => { const item = this.expression(); return item.nocase ? `lower(${item.sql})` : item.sql; })).join(', ')})` : '';
      const where = this.take('where') ? ` WHERE ${this.condition()}` : '';
      this.need('do');
      if (this.take('nothing')) { sql += ` ON CONFLICT${target}${where} DO NOTHING`; continue; }
      if (!target) this.fail('ON CONFLICT DO UPDATE sans colonne');
      this.need('update', 'set');
      sql += ` ON CONFLICT${target}${where} DO UPDATE SET ${this.assignments(table, alias ?? table)}`;
      if (this.take('where')) sql += ` WHERE ${this.conflictScope(alias ?? table, () => this.condition())}`;
    }
    return sql + this.returning();
  }
  /** Dans DO UPDATE, PostgreSQL juge ambigu un nom sans table : il désigne la ligne en place. */
  conflictScope(table, read) {
    const start = this.at;
    const plain = this.column;
    this.column = first => { const column = plain.call(this, first); return column.sql.includes('.') ? column : { ...column, sql: `${name(table)}.${column.sql}` }; };
    try { return read(); } finally { delete this.column; if (start > this.at) this.fail('lecture'); }
  }
  assignments(table, conflictAlias) {
    return this.list(() => {
      if (this.is('(')) {
        const columns = this.names();
        this.need('=');
        const kinds = columns.map(column => this.schema.column(table, column)?.kind ?? 'any');
        const value = this.is('(', 'select') ? `(${this.parenthesized(() => this.query(kinds))})` : this.expression().sql;
        return `(${columns.map(name).join(', ')}) = ${value}`;
      }
      const column = this.identifier();
      this.need('=');
      const read = () => this.as(this.expression(), this.schema.column(table, column)?.kind);
      return `${name(column)} = ${conflictAlias ? this.conflictScope(conflictAlias, read) : read()}`;
    }).join(', ');
  }
  update() {
    if (this.is('or')) this.fail('variante d’UPDATE non traduite');
    const table = this.table();
    const alias = this.alias();
    this.aliases.set((alias ?? table).toLowerCase(), table.toLowerCase());
    if (this.take('indexed', 'by')) this.identifier();
    this.need('set');
    this.scanAliases();
    let sql = `UPDATE ${name(table)}${alias ? ` AS ${name(alias)}` : ''} SET ${this.assignments(table)}`;
    if (this.take('from')) sql += ` FROM ${this.from()}`;
    if (this.take('where')) sql += ` WHERE ${this.condition()}`;
    return sql + this.returning();
  }
  remove() {
    this.need('from');
    const table = this.table();
    const alias = this.alias();
    this.aliases.set((alias ?? table).toLowerCase(), table.toLowerCase());
    if (this.take('indexed', 'by')) this.identifier();
    return `DELETE FROM ${name(table)}${alias ? ` AS ${name(alias)}` : ''}${this.take('where') ? ` WHERE ${this.condition()}` : ''}${this.returning()}`;
  }
  returning() {
    if (!this.take('returning')) return '';
    return ` RETURNING ${this.list(() => {
      if (this.take('*')) return '*';
      const { sql } = this.value(this.expression());
      return this.take('as') ? `${sql} AS ${name(this.identifier())}` : sql;
    }).join(', ')}`;
  }

  // Schéma.
  create() {
    this.need('create');
    if (this.is('virtual')) this.fail('table virtuelle : à écrire à part');
    if (this.isAny(['temp', 'temporary'])) this.fail('objet temporaire');
    const unique = this.take('unique') ? 'UNIQUE ' : '';
    const type = this.identifier().toLowerCase();
    const exists = this.take('if', 'not', 'exists');
    const target = this.table();
    if (type === 'table') return this.createTable(target, exists);
    if (type === 'index') {
      this.need('on');
      const table = this.identifier();
      this.aliases.set(table.toLowerCase(), table.toLowerCase());
      const columns = this.parenthesized(() => this.list(() => {
        const item = this.expression();
        const descending = this.take('desc') ? ' DESC' : (this.take('asc'), '');
        return `(${item.nocase ? `lower(${item.sql})` : this.value(item).sql})${descending}`;
      }));
      return `CREATE ${unique}INDEX ${exists ? 'IF NOT EXISTS ' : ''}${name(target)} ON ${name(table)} (${columns.join(', ')})${this.take('where') ? ` WHERE ${this.condition()}` : ''}`;
    }
    if (type === 'view') { this.need('as'); return `CREATE ${exists ? 'OR REPLACE ' : ''}VIEW ${name(target)} AS ${this.query()}`; }
    if (type === 'trigger') return this.createTrigger(target);
    return this.fail('objet inconnu');
  }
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
        if (column && !['primary', 'unique', 'check', 'foreign', 'constraint'].includes(column.low)) columns.push({ name: column.text, kind: columnTypes[type?.low]?.[1] ?? 'any' });
      }
      if (token.text === ')' && token.kind === 'op' && --depth === 0) break;
    }
    const outer = this.schema;
    this.schema = new Schema();
    this.schema.add(table, columns);
    this.at = start;
    this.need('(');
    const parts = this.list(() => this.isAny(['primary', 'unique', 'check', 'foreign', 'constraint']) ? this.tableConstraint() : this.columnDefinition(columns));
    this.need(')');
    while (this.peek() && !this.is(';')) if (!this.take('strict') && !this.take('without', 'rowid') && !this.take(',')) this.fail('option de table inconnue');
    this.schema = outer;
    this.schema.add(table, columns);
    return `CREATE TABLE ${exists ? 'IF NOT EXISTS ' : ''}${name(table)} (${parts.join(', ')})`;
  }
  columnDefinition(columns) {
    const column = columns.find(item => item.name === this.peek().text);
    const label = this.identifier();
    const type = this.identifier().toLowerCase();
    let sql = `${name(label)} ${(columnTypes[type] ?? this.fail('type inconnu'))[0]}`;
    for (;;) {
      if (this.take('constraint')) { sql += ` CONSTRAINT ${name(this.identifier())}`; continue; }
      if (this.take('not', 'null')) { column.notNull = true; sql += ' NOT NULL'; continue; }
      if (this.take('primary', 'key')) {
        column.notNull = true;
        this.take('autoincrement');
        sql += `${type === 'integer' ? ' GENERATED BY DEFAULT AS IDENTITY' : ''} PRIMARY KEY`;
        this.take('autoincrement');
        continue;
      }
      if (this.take('unique')) { sql += ' UNIQUE'; continue; }
      if (this.take('collate')) { if (this.identifier().toLowerCase() !== 'nocase') this.fail('classement inconnu'); column.nocase = true; continue; }
      if (this.take('default')) { sql += ` DEFAULT ${this.value(this.is('(') ? this.primary() : this.unary()).sql}`; continue; }
      if (this.take('check')) { sql += ` CHECK (${this.parenthesized(() => this.condition())})`; continue; }
      if (this.is('references')) { sql += this.references(); continue; }
      if (column.nocase && / (?:PRIMARY KEY|UNIQUE)/u.test(sql)) this.fail('unicité sans casse : à écrire en index');
      return sql;
    }
  }
  tableConstraint() {
    const label = this.take('constraint') ? `CONSTRAINT ${name(this.identifier())} ` : '';
    if (this.take('primary', 'key')) return `${label}PRIMARY KEY (${this.names().map(name).join(', ')})`;
    if (this.take('unique')) return `${label}UNIQUE (${this.names().map(name).join(', ')})`;
    if (this.take('check')) return `${label}CHECK (${this.parenthesized(() => this.condition())})`;
    this.need('foreign', 'key');
    return `${label}FOREIGN KEY (${this.names().map(name).join(', ')})${this.references()}`;
  }
  references() {
    this.need('references');
    let sql = ` REFERENCES ${name(this.identifier())}${this.is('(') ? ` (${this.names().map(name).join(', ')})` : ''}`;
    while (this.take('on')) {
      const event = this.identifier().toUpperCase();
      const action = this.take('set') ? `SET ${this.identifier().toUpperCase()}` : this.take('no', 'action') ? 'NO ACTION' : this.identifier().toUpperCase();
      sql += ` ON ${event} ${action}`;
    }
    if (this.take('deferrable')) sql += ` DEFERRABLE${this.take('initially', 'deferred') ? ' INITIALLY DEFERRED' : ''}`;
    return sql;
  }
  createTrigger(trigger) {
    const moment = this.take('before') ? 'BEFORE' : this.take('after') ? 'AFTER' : this.fail('BEFORE ou AFTER attendu');
    const event = this.identifier().toUpperCase();
    const columns = event === 'UPDATE' && this.take('of') ? ` OF ${this.list(() => name(this.identifier())).join(', ')}` : '';
    this.need('on');
    const table = this.identifier();
    this.take('for', 'each', 'row');
    for (const row of ['new', 'old']) this.aliases.set(row, table.toLowerCase());
    const when = this.take('when') ? this.condition() : undefined;
    this.need('begin');
    const body = [];
    while (!this.take('end')) {
      this.outputs.clear();
      if (this.take('select', 'raise', '(', 'ignore', ')', ';')) { if (moment !== 'BEFORE') this.fail('RAISE(IGNORE) après coup'); body.push('RETURN NULL;'); continue; }
      const reads = this.isAny(['select', 'values']);
      const sql = this.statement();
      body.push(reads ? `PERFORM * FROM (${sql}) AS checked;` : `${sql};`);
      this.need(';');
    }
    const routine = name(`${trigger}_fn`);
    const steps = body.join('\n  ');
    return `CREATE OR REPLACE FUNCTION ${routine}() RETURNS trigger LANGUAGE plpgsql AS $canevif$\n#variable_conflict use_column\nBEGIN\n  ${when ? `IF ${when} THEN\n  ${steps}\n  END IF;` : steps}\n`
      + `  RETURN ${event === 'DELETE' ? 'OLD' : 'NEW'};\nEND $canevif$;\nCREATE TRIGGER ${name(trigger)} ${moment} ${event}${columns} ON ${name(table)} FOR EACH ROW EXECUTE FUNCTION ${routine}()`;
  }

  script() {
    const statements = [];
    while (this.peek()) {
      if (this.take(';')) continue;
      this.outputs.clear();
      statements.push(this.statement());
      if (this.peek()) this.need(';');
    }
    return statements;
  }
}

/** Une ou plusieurs instructions ; parameters donne, dans l’ordre de $1, $2…, la position ou le nom attendu. */
export function translate(sql, options) {
  const translator = new Translator(sql, options);
  return { statements: translator.script(), parameters: translator.parameters };
}
