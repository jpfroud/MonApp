/** Ce que la connexion SQLite de Node fait d’une requête avant de l’envoyer et après sa réponse : découpe, paramètres, lignes. */
import { tokenize } from './dialect.mjs';
import { invalidState, sqliteError } from './refusals.mjs';

const transactionWords = new Set(['begin', 'commit', 'end', 'rollback', 'savepoint', 'release']);
/** Sépare les instructions, numérote les paramètres comme SQLite et dit de quoi il s’agit. */
function parse(sql) {
  let tokens;
  try { tokens = tokenize(sql); } catch { return [{ sql, type: 'read', tokens: [], names: [], count: 0, refused: true }]; }
  const statements = [];
  let start = 0;
  for (let index = 0; index <= tokens.length; index++) {
    const token = tokens[index];
    if (token && !(token.kind === 'op' && token.text === ';')) continue;
    const part = tokens.slice(start, index);
    const words = part.slice(0, 4).map(item => item.low);
    if (token && words[0] === 'create' && words.includes('trigger') && !(part.at(-1).low === 'end' && part.at(-2)?.text === ';')) continue;
    start = index + 1;
    if (part.length) statements.push(describe(sql.slice(part[0].start, part.at(-1).end), part, words));
  }
  return statements;
}
function describe(sql, tokens, words) {
  const [first] = words;
  let type = 'read';
  if (transactionWords.has(first)) type = 'transaction';
  else if (first === 'pragma') type = 'pragma';
  else if (first === 'explain' || tokens.some(item => item.kind !== 'string' && /^(?:sqlite_(?:temp_)?(?:schema|master)|pragma_(?!data_version)|library_search_fts_)/u.test(item.low ?? item.text))) type = 'schema';
  else if (['create', 'drop', 'alter', 'reindex', 'vacuum', 'analyze'].includes(first)) type = 'ddl';
  else if (['insert', 'update', 'delete', 'replace'].includes(first)) type = 'write';
  else if (first === 'with') {
    let depth = 0;
    if (tokens.some(item => { if (item.text === '(' && item.kind === 'op') depth++; if (item.text === ')' && item.kind === 'op') depth--; return !depth && ['insert', 'update', 'delete'].includes(item.low); })) type = 'write';
  }
  const names = [];
  let count = 0;
  for (const item of tokens) {
    if (item.kind !== 'param') continue;
    if (item.text === '?') item.key = ++count;
    else if (item.text[0] === '?') { item.key = Number(item.text.slice(1)); count = Math.max(count, item.key); }
    else { item.key = item.text.slice(1); if (!names.some(known => known?.key === item.key)) names[count++] = item; }
  }
  return { sql, type, tokens, words, names, count };
}
const parsed = new Map();
export function statementsOf(sql) {
  let known = parsed.get(sql);
  if (!known) { known = parse(sql); if (parsed.size > 5000) parsed.clear(); parsed.set(sql, known); }
  return known;
}

const kindOf = value => {
  if (value === null) return 'null';
  if (typeof value === 'string') return 'text';
  if (typeof value === 'bigint') return 'int';
  if (typeof value === 'number') return Number.isSafeInteger(value) ? 'number' : 'real';
  if (ArrayBuffer.isView(value)) return 'blob';
};
export function bound(statement, args) {
  const values = new Map();
  const list = [...args];
  if (list.length && list[0] !== null && typeof list[0] === 'object' && !ArrayBuffer.isView(list[0])) {
    const known = new Set(statement.names.filter(Boolean).map(item => item.key));
    for (const [key, value] of Object.entries(list.shift())) {
      const name = known.has(key) ? key : key.slice(1);
      if (!known.has(name)) throw invalidState(`Unknown named parameter '${key}'`);
      values.set(name, value);
    }
  }
  let position = 1;
  for (const value of list) {
    while (statement.names[position - 1]) position++;
    if (position > statement.count) throw sqliteError(25);
    values.set(position++, value);
  }
  const kinds = {};
  let at = 0;
  for (let index = 1; index <= statement.count; index++) {
    const key = statement.names[index - 1]?.key ?? index;
    const value = values.has(key) ? values.get(key) : null;
    at++;
    const kind = kindOf(value);
    if (!kind) throw Object.assign(new TypeError(`Provided value cannot be bound to SQLite parameter ${at}.`), { code: 'ERR_INVALID_ARG_TYPE' });
    kinds[key] = kind;
    values.set(key, value);
  }
  return { values, kinds };
}

export class StatementSync {
  #names; #execute; #arrays = false; #big = false; #checked;
  constructor(names, execute, sql, checked) { this.#names = names; this.#execute = execute; this.sourceSQL = sql; this.#checked = checked; }
  #rows(args) {
    const { objects, rows, columns } = this.#execute(args);
    if (objects) return this.#arrays ? objects.map(row => Object.values(row)) : objects;
    return rows.map(values => {
      let read = values.map((value, index) => columns?.[index]?.kind === 'json' ? decodeJson(value) : value);
      if (this.#big) read = read.map(value => Number.isSafeInteger(value) ? BigInt(value) : value);
      if (this.#arrays) return read;
      const row = Object.create(null);
      for (let index = 0; index < read.length; index++) row[this.#names[index]] = read[index];
      return row;
    });
  }
  get(...args) { return this.#rows(args)[0]; }
  all(...args) { return this.#rows(args); }
  iterate(...args) { return this.#rows(args).values(); }
  run(...args) {
    const result = this.#execute(args, true);
    return { lastInsertRowid: 0, get changes() { return result.changes; } };
  }
  columns() { return this.#checked.columns(); }
  setReturnArrays(value) { this.#arrays = value; }
  setAllowBareNamedParameters() {}
  setAllowUnknownNamedParameters() {}
  setReadBigInts(value) { this.#big = value; this.#checked.setReadBigInts(value); }
}
/** Une valeur sortie d’un JSON arrive écrite en JSON : 12 et "12" restent distincts, comme dans SQLite. */
export const decodeJson = value => typeof value !== 'string' ? value : value[0] === '"' ? JSON.parse(value) : /^[[{]/u.test(value) ? value : Number(value);
