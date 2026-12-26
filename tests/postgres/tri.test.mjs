import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// Un index dont l'ordre suit la bibliothèque de tri du système devient faux, sans bruit, quand l'image de PostgreSQL change. La base est en « C », qui ne change pas ;
// comptes.sh accepte donc d'office les règles d'une nouvelle image. Un index d'un autre classement obligerait à le refaire d'abord.
const stable = /^"?(?:C|POSIX|ucs_basic)"?$/u;
const collations = text => [...text.matchAll(/COLLATE\s+(?:pg_catalog\.)?("[^"]+"|\w+)/giu)].map(([, name]) => name).filter(name => !stable.test(name));
/** Ce qui se range sur le disque d'après un classement changeant, nommé là ou caché dans une fonction, même appelée par une autre. */
export function varying(sources) {
  const all = sources.join('\n');
  const bodies = new Map([...all.matchAll(/CREATE (?:OR REPLACE )?FUNCTION\s+(?:public\.)?(\w+)[\s\S]*?\$(\w*)\$([\s\S]*?)\$\2\$/giu)].map(([, name, , body]) => [name, body]));
  const names = new Set([...bodies].filter(([, body]) => collations(body).length).map(([name]) => name));
  const calls = text => [...names].some(name => new RegExp(`\\b${name}\\s*\\(`, 'u').test(text));
  for (let size = -1; size !== names.size;) { size = names.size; for (const [name, body] of bodies) if (calls(body)) names.add(name); }
  const kept = all.replace(/\$(\w*)\$[\s\S]*?\$\1\$/gu, '').match(/(?:CREATE (?:UNIQUE )?INDEX|CREATE TABLE|ALTER TABLE|CREATE DOMAIN|CREATE COLLATION)[^;]*;/giu) ?? [];
  return { names: [...names], faults: kept.filter(statement => collations(statement).length || calls(statement)) };
}

test('aucun index, clé ou contrôle ne dépend d’un classement qui change avec l’image de PostgreSQL', () => {
  const folder = new URL('../../server/postgres/', import.meta.url), steps = new URL('schema/', folder);
  const read = (at, names) => names.filter(name => name.endsWith('.sql')).map(name => readFileSync(new URL(name, at), 'utf8'));
  const sources = [...read(steps, readdirSync(steps)), ...read(folder, readdirSync(folder))];
  assert.ok(sources.length > 5);
  const { names, faults } = varying(sources);
  assert.ok(names.includes('cv_fts_tokens') && names.includes('cv_fts_match'), 'la recherche emploie bien un classement changeant');
  assert.deepEqual(faults, []);
});

test('le contrôle voit un classement nommé, ou caché derrière deux fonctions', () => {
  const hidden = `CREATE FUNCTION cv_cle(v text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT lower(v COLLATE "und-x-icu") $$;
    CREATE FUNCTION cv_autre(v text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT cv_cle(v) $f$;`;
  for (const statement of ['CREATE INDEX a ON t ((cv_autre(n)));', 'ALTER TABLE t ADD CHECK (cv_cle(n) <> n);', 'CREATE TABLE t (n text COLLATE "fr-x-icu" PRIMARY KEY);']) assert.equal(varying([hidden, statement]).faults.length, 1, statement);
  assert.equal(varying([hidden, 'CREATE INDEX a ON t (n COLLATE "C");']).faults.length, 0);
});
