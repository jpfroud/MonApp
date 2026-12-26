import { request } from 'node:http';

const controlSocket = '/run/canevif-call-control/relay.sock';
const limit = 256;
const states = new Set(['starting', 'running', 'stopping', 'stopped', 'failed']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export const isRelayIdentity = value => typeof value === 'string' && uuid.test(value);

async function readReply(response, signal) {
  if (response.statusCode !== 200 || response.headers['content-type']?.split(';', 1)[0] !== 'application/json'
    || response.headers['content-encoding'] !== undefined || Number(response.headers['content-length']) > limit) {
    response.destroy();
    return null;
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response) {
    length += chunk.length;
    if (length > limit) {
      response.destroy();
      return null;
    }
    chunks.push(chunk);
  }
  if (signal.aborted || !response.complete) return null;
  const reply = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, length)));
  return reply !== null && typeof reply === 'object' && !Array.isArray(reply) ? reply : null;
}

export function createBoardCallSupervisorClient(socketPath = controlSocket) {
  async function send(path, input, budgetMs) {
    if (!Number.isSafeInteger(budgetMs) || budgetMs < 1 || budgetMs > 5_000) return null;
    const body = input ? JSON.stringify(input) : undefined;
    const signal = AbortSignal.timeout(budgetMs);
    try {
      return await new Promise((resolve, reject) => {
        const outgoing = request({ socketPath, path, method: body ? 'POST' : 'GET', signal,
          agent: false, maxHeaderSize: 4096, ...(body && { headers: {
            'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body),
          } }),
        }, response => resolve(readReply(response, signal)));
        outgoing.on('error', reject);
        outgoing.end(body);
      });
    } catch { return null; }
  }

  return {
    async instance() {
      const reply = await send('/instance', undefined, 750);
      return reply && Object.keys(reply).length === 2 && isRelayIdentity(reply.id) && states.has(reply.state)
        ? Object.freeze({ id: reply.id, state: reply.state }) : null;
    },
    async lease(id, holderId) {
      if (!isRelayIdentity(id) || !isRelayIdentity(holderId)) return false;
      const reply = await send('/instance/lease', { id, holderId }, 500);
      return reply && Object.keys(reply).length === 3 && reply.id === id && reply.holderId === holderId && reply.state === 'running'
        ? true : false;
    },
    async stop(id, deadline) {
      if (!isRelayIdentity(id) || !Number.isFinite(deadline)) return false;
      const budgetMs = Math.floor(Math.min(5_000, deadline - performance.now()));
      const reply = await send('/instance/stop', { id, budgetMs }, budgetMs);
      return performance.now() < deadline && reply && Object.keys(reply).length === 2 && reply.id === id && reply.state === 'stopped'
        ? true : false;
    },
  };
}
