import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { link, mkdir, stat, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { copyDatabase, openDatabase, requireSqliteFile } from '../server/database.mjs';

const run = promisify(execFile);
const moveWithoutOverwrite = `
  $ErrorActionPreference = 'Stop'
  try {
    [System.IO.File]::Move($env:MONAPP_BACKUP_STAGED_PATH, $env:MONAPP_BACKUP_FINAL_PATH)
  } catch {
    $cause = $_.Exception
    while ($cause.InnerException) { $cause = $cause.InnerException }
    if (($cause.HResult -band 65535) -in @(80, 183)) { exit 17 }
    throw
  }
`;

export async function publishBackup(temporary, destination) {
  try {
    await link(temporary, destination);
  } catch (error) {
    const windows = process.env.SystemRoot;
    if (process.platform !== 'win32' || error.code !== 'ENOTSUP' || !windows) throw error;
    // Both paths share the same volume. The Windows move publishes the verified file without replacing an existing destination.
    const shell = join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    try {
      await run(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', moveWithoutOverwrite], {
        env: { ...process.env, MONAPP_BACKUP_STAGED_PATH: temporary, MONAPP_BACKUP_FINAL_PATH: destination },
        timeout: 5000, maxBuffer: 16 * 1024, windowsHide: true,
      });
    } catch (moveError) {
      if (moveError.code !== 17) throw moveError;
      throw Object.assign(new Error('La destination de sauvegarde existe déjà.'), { code: 'EEXIST', path: destination });
    }
  }
}

export async function backupMonApp(source, output) {
  const input = resolve(requireSqliteFile(source, 'scripts/backup.mjs'));
  const destination = resolve(output);
  if (!(await stat(input)).isFile()) throw new Error('La base MonApp doit être un fichier.');
  await mkdir(dirname(destination), { recursive: true });
  const temporary = resolve(dirname(destination), `.monapp-backup-${randomUUID()}.sqlite`);
  const database = openDatabase(input, { readOnly: true });
  try {
    await copyDatabase(database, temporary);
    const restored = openDatabase(temporary);
    try {
      const mode = restored.prepare('PRAGMA journal_mode = DELETE').get();
      if (mode.journal_mode !== 'delete') throw new Error('La sauvegarde SQLite doit tenir dans un seul fichier.');
      const integrity = restored.prepare('PRAGMA quick_check').all();
      if (integrity.length !== 1 || integrity[0].quick_check !== 'ok') throw new Error('L’archive SQLite ne passe pas le contrôle d’intégrité.');
    } finally {
      restored.close();
    }
    await publishBackup(temporary, destination);
    return destination;
  } finally {
    database.close();
    for (const path of [temporary, `${temporary}-wal`, `${temporary}-shm`, `${temporary}-journal`]) {
      await unlink(path).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { db: { type: 'string' }, out: { type: 'string' } } });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const saved = await backupMonApp(values.db ?? process.env.MONAPP_DB ?? '.local/monapp.sqlite', values.out ?? `.local/backups/monapp-${stamp}.sqlite`);
  console.log(`Sauvegarde vérifiée ${saved}`);
}
