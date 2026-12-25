import { once } from 'node:events';
import { Socket } from 'node:net';
import { Worker } from 'node:worker_threads';
import { boardReaderConfig, BoardToolError, createBoardReader, mcpCallLimit } from './canevif-mcp-reader.mjs';
import { stopOnFormerSettings } from '../server/former-name.mjs';
import { isRecord } from '../server/validation.mjs';

const protocolVersion = '2025-11-25';
const frameLimit = 16 * 1024;
const requestIdLimit = 128;

async function* frames(input) {
  const buffer = Buffer.allocUnsafe(frameLimit);
  let length = 0;
  for await (const chunk of input) {
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(10, start);
      const end = newline < 0 ? chunk.length : newline;
      if (length + end - start > frameLimit) throw new Error('Trame MCP trop longue.');
      chunk.copy(buffer, length, start, end);
      length += end - start;
      if (newline < 0) break;
      yield buffer.subarray(0, length);
      length = 0;
      start = end + 1;
    }
  }
  if (length) throw new Error('Trame MCP incomplète.');
}

const toolError = text => ({ content: [{ type: 'text', text }], isError: true });
const has = (record, key) => Object.hasOwn(record, key);
const validClient = info => isRecord(info) && typeof info.name === 'string' && typeof info.version === 'string';

function outputStream() {
  // Own the pipe so a blocked write can be cancelled by closing it.
  try { return new Socket({ fd: 1, readable: false, writable: true }); }
  catch { return process.stdout; }
}

async function run(input, config) {
  const watchdog = new Worker(new URL('./canevif-mcp-output-watchdog.mjs', import.meta.url), { env: {} });
  await once(watchdog, 'online');
  watchdog.unref();
  const output = outputStream();
  const reader = createBoardReader(config);
  const knownTools = new Set(reader.tools.map(tool => tool.name));
  const pending = new Map();
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const outputClosed = new AbortController();
  let phase = 'new';
  let writing = 0;
  let writeSequence = 0;

  function closeOutput() {
    if (outputClosed.signal.aborted) return;
    outputClosed.abort();
    output.destroy();
    input.destroy();
  }
  output.on('error', closeOutput);
  watchdog.on('error', () => { process.exitCode = 1; closeOutput(); });
  input.once('end', () => { if (writing) closeOutput(); });

  async function send(message) {
    const { signal } = outputClosed;
    if (signal.aborted) return;
    await new Promise(resolve => {
      const sequence = ++writeSequence;
      writing++;
      const finish = () => resolve();
      signal.addEventListener('abort', finish, { once: true });
      watchdog.postMessage({ sequence, writing: true });
      output.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n', error => {
        writing--;
        watchdog.postMessage({ sequence, writing: false });
        signal.removeEventListener('abort', finish);
        if (error) closeOutput();
        finish();
      });
    });
  }

  function error(id, code, message) {
    return send({ ...(id !== undefined && { id }), error: { code, message } });
  }

  function validId(id) {
    return Number.isSafeInteger(id) || typeof id === 'string' && id.length <= requestIdLimit && !id.includes(config.token);
  }

  function requestTool(id, name, args) {
    const controller = new AbortController();
    const operation = { controller };
    pending.set(id, operation);
    operation.done = (async () => {
      let result;
      try {
        const data = await reader.read(name, args, controller.signal);
        result = { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] };
      } catch (failure) {
        result = toolError(failure instanceof BoardToolError ? failure.message : 'La lecture Canevif a échoué ou a expiré.');
      }
      if (!controller.signal.aborted) await send({ id, result });
    })().finally(() => pending.delete(id));
  }

  function notify(message) {
    if (message.params !== undefined && !isRecord(message.params)) return;
    if (message.method === 'notifications/initialized' && phase === 'starting') phase = 'ready';
    if (message.method === 'notifications/cancelled' && isRecord(message.params)) {
      pending.get(message.params.requestId)?.controller.abort();
    }
  }

  async function accept(message) {
    const id = isRecord(message) && validId(message.id) ? message.id : undefined;
    if (!isRecord(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string'
      || has(message, 'result') || has(message, 'error') || (has(message, 'id') && id === undefined)) {
      await error(id, -32600, 'Message MCP invalide.');
      return;
    }
    const { method, params } = message;
    if (id === undefined) { notify(message); return; }
    if (pending.has(id)) { await error(id, -32600, 'Identifiant de requête déjà en cours.'); return; }
    if (params !== undefined && !isRecord(params)) { await error(id, -32602, 'Paramètres MCP invalides.'); return; }

    if (method === 'ping') { await send({ id, result: {} }); return; }
    if (method === 'initialize') {
      if (phase !== 'new' || typeof params?.protocolVersion !== 'string' || !isRecord(params.capabilities)
        || !validClient(params.clientInfo)) {
        await error(id, -32602, 'Initialisation MCP invalide.');
        return;
      }
      phase = 'starting';
      await send({ id, result: { protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'canevif-board-reader', version: '1.0.0' } } });
      return;
    }
    if (phase !== 'ready') { await error(id, -32002, 'Initialisez la connexion MCP.'); return; }
    if (method === 'tools/list') {
      if (params?.cursor !== undefined) { await error(id, -32602, 'Curseur des outils invalide.'); return; }
      await send({ id, result: { tools: reader.tools } });
      return;
    }
    if (method !== 'tools/call') { await error(id, -32601, 'Méthode MCP inconnue.'); return; }

    const { name, arguments: args = {} } = params ?? {};
    if (!knownTools.has(name) || !isRecord(args)) {
      await error(id, -32602, 'Outil ou paramètres MCP invalides.');
      return;
    }
    if (pending.size >= mcpCallLimit) {
      await send({ id, result: toolError('Limite d’appels simultanés atteinte. Réessayez plus tard.') });
      return;
    }
    requestTool(id, name, args);
  }

  try {
    for await (const line of frames(input)) {
      let message;
      try { message = JSON.parse(utf8.decode(line)); }
      catch { await error(undefined, -32700, 'Trame JSON MCP invalide.'); continue; }
      await accept(message);
    }
  } finally {
    for (const { controller } of pending.values()) controller.abort();
    reader.close();
    closeOutput();
    await Promise.allSettled([...pending.values()].map(({ done }) => done));
    if (!writing) await watchdog.terminate();
  }
}

stopOnFormerSettings();
try {
  await run(process.stdin, boardReaderConfig(process.env));
} catch {
  process.stderr.write('Passerelle MCP Canevif arrêtée. Vérifiez la configuration ou le flux stdio.\n');
  process.exitCode = 1;
}
