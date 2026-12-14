import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readFile, readdir, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

// Flat Vite output only. HTML, source maps, public files and PDF.js data stay local.
const assetName = /^[A-Za-z0-9_][A-Za-z0-9._-]*-[A-Za-z0-9_-]{8}\.(?:js|mjs|css|ttf)$/;

async function privateDirectory(path) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const info = await lstat(path);
  if (!info.isDirectory() || (process.platform !== 'win32' && (info.mode & 0o077))) {
    throw new Error('Rolling assets require a private directory');
  }
}

async function publish(source, directory, name) {
  const content = await readFile(join(source, name));
  const target = join(directory, name);
  const temporary = join(directory, `.${randomUUID()}.tmp`);
  const file = await open(temporary, 'wx', 0o600);
  try {
    try {
      await file.writeFile(content);
      await file.sync();
    } finally { await file.close(); }
    // A hard link publishes a complete file and cannot replace another writer's entry.
    try {
      await link(temporary, target);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!(await lstat(target)).isFile() || !content.equals(await readFile(target))) {
        throw new Error(`Rolling asset collision: ${name}`);
      }
    }
  } finally {
    await unlink(temporary);
  }
}

export async function publishRollingAssets(staticDir, dbPath) {
  if (!dbPath || dbPath === ':memory:') throw new Error('Rolling assets require a database file');
  const source = resolve(staticDir, 'assets');
  if (!(await lstat(source)).isDirectory()) throw new Error('Missing Vite assets directory');
  const parent = dirname(resolve(dbPath));
  const root = join(parent, `.${basename(dbPath)}.rolling`);
  const directory = join(root, 'assets');
  await privateDirectory(root);
  await privateDirectory(directory);
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (!assetName.test(entry.name)) continue;
    if (!entry.isFile()) throw new Error('Expected a regular Vite asset');
    await publish(source, directory, entry.name);
  }
  if (process.platform !== 'win32') {
    for (const path of [directory, root, parent]) {
      const handle = await open(path, 'r');
      try { await handle.sync(); } finally { await handle.close(); }
    }
  }

  // Resolve on demand so the old process also sees files from the next release.
  return async pathname => {
    if (!pathname.startsWith('/assets/')) return null;
    const name = pathname.slice('/assets/'.length);
    if (!assetName.test(name)) return null;
    const target = join(directory, name);
    try {
      if (!(await lstat(root)).isDirectory() || !(await lstat(directory)).isDirectory()) return null;
      return (await lstat(target)).isFile() ? target : null;
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
      throw error;
    }
  };
}
