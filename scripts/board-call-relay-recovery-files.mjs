import { randomBytes, randomUUID } from 'node:crypto';
import {
  chmodSync, closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdtempSync, openSync, readlinkSync, readdirSync,
  readSync, renameSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { relayConfigForPod } from '../kubernetes/components/appels/group-call-init.mjs';

const configLimit = 64 * 1024;
const credentialNames = ['api-key', 'api-secret'];

function existing(path) {
  try { return lstatSync(path); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function matches(expected, info) {
  return info && info.dev === expected.dev && info.ino === expected.ino
    && (info.mode & constants.S_IFMT) === (expected.mode & constants.S_IFMT);
}

function owns(entry, info) {
  return matches(entry.info, info) && (entry.target === undefined || readlinkSync(entry.path) === entry.target);
}

function privateProjection(info) {
  return info?.isDirectory() && (process.platform !== 'linux' || info.uid === process.geteuid()
    && info.gid === process.getegid() && (info.mode & 0o7777) === 0o750);
}

function readConfig(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size === 0 || info.size > configLimit) throw new Error('Invalid relay configuration.');
    const bytes = Buffer.alloc(info.size);
    if (readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length || fstatSync(fd).size !== bytes.length) {
      throw new Error('Invalid relay configuration.');
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return JSON.parse(relayConfigForPod(text));
  } finally { closeSync(fd); }
}

export function createRelayRecoveryFiles({ configPath, projectionPath, tempRoot }) {
  const projection = existing(projectionPath);
  if (!privateProjection(projection) || !existing(tempRoot)?.isDirectory()) {
    throw new Error('Invalid relay recovery directories.');
  }
  if (readdirSync(projectionPath).length !== 0) {
    throw Object.assign(new Error('Invalid relay recovery directories.'), { code: 'ERR_RELAY_PROJECTION_OCCUPIED' });
  }

  const canonical = join(projectionPath, '..data');
  const owned = new Set();
  let credentialLinks = [];
  let current;
  let closed = false;

  function remember(path, info, target) {
    const entry = { path, info, target };
    owned.add(entry);
    return entry;
  }

  function createDirectory(prefix, mode) {
    const path = mkdtempSync(prefix);
    const entry = remember(path, lstatSync(path));
    chmodSync(path, mode);
    return entry;
  }

  function createFile(path, contents, mode) {
    const fd = openSync(path, 'wx', mode);
    try {
      const entry = remember(path, fstatSync(fd));
      fchmodSync(fd, mode);
      writeFileSync(fd, contents);
      return entry;
    } finally { closeSync(fd); }
  }

  function createLink(path, target, type) {
    symlinkSync(target, path, type);
    return remember(path, lstatSync(path), target);
  }

  function discard(entries) {
    let clean = true;
    for (const entry of [...entries].reverse()) {
      try {
        const info = existing(entry.path);
        if (info) {
          if (!owns(entry, info)) throw new Error('Relay recovery entry changed.');
          if (info.isDirectory()) rmdirSync(entry.path);
          else unlinkSync(entry.path);
        }
        owned.delete(entry);
      } catch { clean = false; }
    }
    return clean;
  }

  function requireCurrentProjection() {
    const directory = existing(projectionPath);
    if (!matches(projection, directory) || !privateProjection(directory)) throw new Error('Relay recovery directory changed.');
    const info = existing(canonical);
    if (current ? !owns(current.link, info) : info !== null) {
      throw new Error('Relay recovery projection changed.');
    }
    for (const link of credentialLinks) {
      if (!owns(link, existing(link.path))) throw new Error('Relay recovery credential link changed.');
    }
  }

  // The caller must attest the prior child's exit before replacing its configuration.
  function prepare() {
    if (closed) throw new Error('Relay recovery files are closed.');
    const retained = new Set(owned);
    const previous = current;
    try {
      requireCurrentProjection();
      const config = readConfig(configPath);
      const issuer = randomUUID();
      const key = randomBytes(32).toString('hex');
      config.keys = { [issuer]: key };
      const privateDir = createDirectory(join(tempRoot, 'canevif-relay-'), 0o700);
      const configFile = createFile(join(privateDir.path, 'livekit.json'), JSON.stringify(config) + '\n', 0o600);
      const snapshot = createDirectory(join(projectionPath, `..${Date.now()}-`), 0o700);
      const credentials = [issuer, key].map((value, index) => createFile(join(snapshot.path, credentialNames[index]), value, 0o640));
      chmodSync(snapshot.path, 0o750);
      const links = previous ? credentialLinks
        : credentialNames.map(name => createLink(join(projectionPath, name), `..data/${name}`, 'file'));
      const snapshotName = basename(snapshot.path);
      const link = createLink(join(projectionPath, `${snapshotName}.link`), snapshotName, 'dir');
      requireCurrentProjection();
      renameSync(link.path, canonical);
      link.path = canonical;
      credentialLinks = links;
      current = { link, artifacts: [privateDir, configFile, snapshot, ...credentials] };
      if (previous) {
        owned.delete(previous.link);
        if (!discard(previous.artifacts)) {
          close();
          throw new Error('Previous relay files remain.');
        }
      }
      return configFile.path;
    } catch {
      if (current === previous && !discard([...owned].filter(entry => !retained.has(entry)))) closed = true;
      throw new Error('Relay recovery files could not be prepared.');
    }
  }

  function close() {
    closed = true;
    if (owned.size === 0) return;
    if (matches(projection, existing(projectionPath)) && discard(owned)) return;
    throw new Error('Relay recovery files could not be removed.');
  }

  return { prepare, close };
}
