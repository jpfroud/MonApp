import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('../../', import.meta.url));

test('les documents joints au ZIP n’ont aucun lien cassé : ce qui n’y est pas s’ouvre sur GitHub', t => {
  const folder = mkdtempSync(join(tmpdir(), 'canevif-zip-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  // Les mêmes documents que scripts/agent/paquet.sh.
  const listed = /docs\/operations\/\{([^}]+)\}\.md/u.exec(readFileSync(join(repository, 'scripts/agent/paquet.sh'), 'utf8'))[1].split(',');
  mkdirSync(join(folder, 'docs/operations'), { recursive: true });
  for (const name of listed) cpSync(join(repository, `docs/operations/${name}.md`), join(folder, `docs/operations/${name}.md`));
  cpSync(join(repository, 'kubernetes'), join(folder, 'kubernetes'), { recursive: true });
  const site = 'https://github.com/jpfroud/canevif/blob/abc';
  execFileSync(process.execPath, [join(repository, 'scripts/agent/liens-paquet.mjs'), folder, site]);
  let kept = 0, away = 0;
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const file = join(entry.parentPath, entry.name);
    for (const [, target] of readFileSync(file, 'utf8').matchAll(/\]\(([^)\s#]+)(?:#[^)\s]*)?\)/gu)) {
      if (target.startsWith(site)) { away += 1; assert.ok(existsSync(join(repository, target.slice(site.length))), `${entry.name} : ${target}`); }
      else if (!/^[a-z]+:/u.test(target)) { kept += 1; assert.ok(existsSync(join(dirname(file), target)), `${relative(folder, file)} : ${target}`); }
    }
  }
  assert.ok(kept > 10 && away > 10, `${kept} ${away}`);
});
