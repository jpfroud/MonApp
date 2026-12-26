import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

// Un nom supprimé mais encore lu dans un minuteur arrête tout le serveur, longtemps après l’action qui l’arme :
// aucun parcours court ne le voit. Les types ne couvrent pas `server/`, seuls les noms y sont donc contrôlés.
async function unknownNames(include) {
  const folder = await mkdtemp(path.join(tmpdir(), 'canevif-names-'));
  try {
    const project = path.join(folder, 'tsconfig.json');
    await writeFile(project, JSON.stringify({
      compilerOptions: {
        allowJs: true, checkJs: true, noEmit: true, strict: false, skipLibCheck: true,
        target: 'esnext', module: 'nodenext', moduleResolution: 'nodenext', lib: ['esnext', 'dom', 'dom.iterable'], types: [],
      },
      include: [include],
    }));
    const output = await new Promise((resolve, reject) => {
      execFile(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', project, '--pretty', 'false'], { cwd: root, maxBuffer: 1 << 26 }, (error, stdout) => {
        if (error && typeof error.code !== 'number') reject(error); else resolve(stdout);
      });
    });
    // Sans les types de Node, ses propres noms et modules portent un autre code (TS2591) : la preuve que l’analyse a bien lu le code.
    assert.match(output, /error TS2591/, output.slice(0, 500));
    return output.split('\n').filter((line) => {
      const name = /error TS(?:2304|2552|18004):[^']*'([^']+)'/.exec(line)?.[1];
      return name && !Object.hasOwn(globalThis, name);
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

test('no server module reads a name that does not exist', { timeout: 60_000 }, async () => {
  assert.deepEqual(await unknownNames(path.join(root, 'server/**/*.mjs')), []);
});
