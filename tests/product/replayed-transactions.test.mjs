import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * Une base distante peut rejouer un travail refusé en retard (server/postgres/round-trips.mjs). Ces essais se rejouent avec chaque fin de
 * transaction refusée une fois : rien de ce que le travail tient en mémoire ne doit compter deux fois.
 */
const here = name => fileURLToPath(new URL(name, import.meta.url));

for (const name of ['private-heavy-reveal', 'comment-object-threads', 'comment-writing', 'visitor-edits', 'scim-groups-directory', 'organization-discovery-schedule']) {
  test(`${name} : a transaction played twice changes nothing twice`, { timeout: 60_000 }, async () => {
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const child = spawn(process.execPath, ['--no-warnings', '--test', '--test-reporter=tap', here(`./${name}.test.mjs`)], {
      env: { ...env, CANEVIF_ROUND_TRIPS: 'replay', NODE_OPTIONS: `--import=${new URL('./database-calls.mjs', import.meta.url)}` },
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { output += data; });
    const [code] = await once(child, 'close');
    assert.equal(code, 0, output.split('\n').filter(line => /^ *not ok|error:/u.test(line)).join('\n'));
    assert.match(output, /^# pass [1-9]/mu);
  });
}
