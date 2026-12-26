export function relayConfigForPod(text) {
  const allowed = ['port', 'bind_addresses', 'keys', 'rtc', 'room', 'turn', 'api', 'logging'];
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  try {
    const config = JSON.parse(text);
    if (record(config) && config.port === 7880 && Array.isArray(config.bind_addresses)
      && config.bind_addresses.length === 1 && config.bind_addresses[0] === '127.0.0.1'
      && Object.keys(config).every(key => allowed.includes(key))
      && ['keys', 'rtc', 'room', 'turn', 'api', 'logging'].every(key => !Object.hasOwn(config, key) || record(config[key]))
      && (config.room?.auto_create === undefined || config.room.auto_create === false)) {
      config.room = { ...config.room, auto_create: false };
      return JSON.stringify(config) + '\n';
    }
  } catch { /* The unvalidated bytes never reach the relay. */ }
  return '{"bind_addresses": [\n';
}

export async function initializeCallSocket(prepareRelayConfig, { relayRecovery = false } = {}) {
  const { chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, readdirSync,
    renameSync, statfsSync, writeFileSync, rmSync } = await import('node:fs');
  const { randomUUID } = await import('node:crypto');
  const uid = process.geteuid();
  const gid = process.getegid();
  function initializeEndpoint(parent, name, requireMemory = false) {
    const component = requireMemory ? 'de projection des identifiants' : 'de contrôle';
    const volume = lstatSync(parent);
    if (!uid || !gid || !volume.isDirectory() || volume.gid !== gid || (volume.mode & 0o030) !== 0o030
      || requireMemory && statfsSync(parent).type !== 0x01021994) {
      throw new Error(`Montage du répertoire ${component} refusé.`);
    }
    const endpoint = parent + '/' + name;
    try { mkdirSync(endpoint, { mode: 0o750 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const directory = lstatSync(endpoint);
    if (!directory.isDirectory() || directory.uid !== uid || directory.gid !== gid || readdirSync(endpoint).length) {
      throw new Error(`Répertoire ${component} existant refusé.`);
    }
    chmodSync(endpoint, 0o750);
  }
  initializeEndpoint('/socket-volume', 'endpoint');
  if (relayRecovery) initializeEndpoint('/relay-credentials-volume', 'credentials', true);

  let text;
  try {
    const fd = openSync('/relay-config-source/livekit.yaml', constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const file = fstatSync(fd);
      if (file.isFile() && file.size <= 64 * 1024) {
        const bytes = Buffer.alloc(file.size);
        if (readSync(fd, bytes, 0, bytes.length, 0) === file.size) {
          text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        }
      }
    } finally { closeSync(fd); }
  } catch { /* Optional, missing or unreadable configuration leaves LiveKit stopped. */ }
  const configPath = '/relay-config-ready/livekit.yaml';
  const staging = configPath + '.' + randomUUID();
  try {
    writeFileSync(staging, prepareRelayConfig(text), { mode: 0o440, flag: 'wx' });
    chmodSync(staging, 0o440);
    renameSync(staging, configPath);
  } finally { rmSync(staging, { force: true }); }
}

export async function waitForCallRelay({ relayRecovery = false } = {}) {
  const { writeSync } = await import('node:fs');
  const { setTimeout: delay } = await import('node:timers/promises');
  const budgetMs = 3_000;
  const startedAt = performance.now();
  const deadline = AbortSignal.timeout(budgetMs);
  async function ready() {
    try {
      const { randomUUID } = await import('node:crypto');
      const { open, readlink, constants } = await import('node:fs/promises');
      const { resolve } = await import('node:path');
      const { pathToFileURL } = await import('node:url');
      const { createBoardCallSupervisorClient } = await import(pathToFileURL(resolve('server/board-call-supervisor-client.mjs')));
      const { createBoardCallRelayControl } = await import(pathToFileURL(resolve('server/board-call-relay-control.mjs')));
      const credentialsPath = '/run/secrets/canevif-call-group';
      async function secretFile(directory, name) {
        const handle = await open(directory + '/' + name, constants.O_RDONLY | constants.O_NONBLOCK);
        try {
          const stat = await handle.stat();
          if (!stat.isFile() || stat.size > 130) throw new Error();
          const bytes = Buffer.alloc(stat.size);
          if ((await handle.read(bytes, 0, bytes.length, 0)).bytesRead !== stat.size) throw new Error();
          return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r?\n$/u, '');
        } finally { await handle.close(); }
      }
      async function readPair(directory) {
        const issuer = await secretFile(directory, 'api-key');
        const secret = await secretFile(directory, 'api-secret');
        return /^[A-Za-z0-9_-]{1,128}$/u.test(issuer) && /^[A-Za-z0-9_-]{32,128}$/u.test(secret) ? { issuer, secret } : null;
      }
      async function projectedPair() {
        try {
          const snapshot = await readlink(credentialsPath + '/..data');
          if (/^\.\.[0-9][A-Za-z0-9_.-]{1,120}$/u.test(snapshot)) return await readPair(credentialsPath + '/' + snapshot);
        } catch { /* Publication may be pending or replace this snapshot during the read. */ }
        return null;
      }
      const staticPair = relayRecovery ? null : await readPair(credentialsPath);
      if (!relayRecovery && !staticPair) return false;
      const supervisor = createBoardCallSupervisorClient();
      while (!deadline.aborted) {
        const instance = await supervisor.instance();
        if (deadline.aborted) return false;
        if (instance?.state === 'running') {
          const pair = relayRecovery ? await projectedPair() : staticPair;
          if (pair && !deadline.aborted) {
            const relayInstance = Object.freeze({ id: instance.id });
            const control = createBoardCallRelayControl({
              relayInstance, relayOrigin: 'http://media:7880', ...pair, instanceSignal: deadline,
            });
            if (await control.inspectRoom({ relayInstanceId: instance.id, roomName: randomUUID() }) === 'absent'
              && !deadline.aborted) {
              if (!relayRecovery) return true;
              const confirmed = await supervisor.instance();
              if (!deadline.aborted && confirmed?.state === 'running' && confirmed.id === instance.id) return true;
            }
          }
        }
        await delay(50, undefined, { signal: deadline });
      }
    } catch { /* Canevif makes its own admission decision during startup. */ }
    return false;
  }
  const expired = new Promise(resolve => deadline.addEventListener('abort', () => resolve(false), { once: true }));
  const available = await Promise.race([ready(), expired]);
  const timely = available && performance.now() - startedAt < budgetMs;
  writeSync(1, timely ? 'Relais média joignable.\n' : 'Relais média indisponible au démarrage.\n');
  process.exit(0);
}
