import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';

const messages = new Map([
  [200, 'success'],
  [400, 'La demande d’appel est invalide.'],
  [401, 'L’accès à l’appel est refusé.'],
  [403, 'L’accès à l’appel est refusé.'],
  [429, 'Réessayez dans un instant.'],
  [503, 'Le relais d’appel est indisponible.'],
]);

function relayStatus(destination, signal) {
  return new Promise((resolve, reject) => {
    const get = destination.protocol === 'https:' ? httpsGet : httpGet;
    const request = get(destination, { signal, agent: false, maxHeaderSize: 8192 }, incoming => {
      incoming.on('error', reject);
      const { statusCode } = incoming;
      if (statusCode !== 200) {
        // A missing room is a denial. The pinned SDK uses a bare 404 to retry a legacy route.
        resolve(statusCode === 404 ? 403 : messages.has(statusCode) ? statusCode : 503);
        incoming.destroy();
        return;
      }
      let body = '';
      incoming.setEncoding('utf8');
      incoming.on('data', chunk => {
        body += chunk;
        if (body.length > 7) {
          resolve(503);
          incoming.destroy();
        }
      });
      incoming.on('end', () => resolve(body === messages.get(200) ? 200 : 503));
    });
    request.on('error', reject);
  });
}

/** The caller associates admissionSignal and fence with the exact current admission before forwarding. */
export async function respondToBoardCallValidation({ response, permit, fence, admissionSignal, timeoutMs = 1500 }) {
  if (response.destroyed || response.socket?.destroyed || response.writableEnded) return;
  const disconnected = new AbortController();
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = AbortSignal.any(admissionSignal ? [disconnected.signal, admissionSignal, deadline] : [disconnected.signal, deadline]);
  const disconnect = () => disconnected.abort();
  response.once('close', disconnect);
  let release;
  const aborted = new Promise(resolve => {
    release = () => resolve(503);
    if (signal.aborted) release();
    else signal.addEventListener('abort', release, { once: true });
  });
  const current = () => {
    try { return !admissionSignal?.aborted && fence() === true; } catch { return false; }
  };

  try {
    let status = 403;
    if (permit?.kind === 'validate' && current() && !signal.aborted) {
      const pending = permit.forward(async (destination, stillAuthorized) => {
        if (signal.aborted || !current()) return 403;
        const upstream = await relayStatus(destination, signal);
        return !signal.aborted && await stillAuthorized() ? upstream : 403;
      });
      status = await Promise.race([pending, aborted]).catch(() => 503) ?? 403;
    }
    if (response.destroyed || response.socket?.destroyed || response.writableEnded) return;
    // Keep the final registry check in the same execution turn as the first response byte.
    status = !current() ? 403 : deadline.aborted ? 503 : status;
    response.writeHead(status, {
      'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
    });
    response.end(messages.get(status));
  } finally {
    signal.removeEventListener('abort', release);
    response.off('close', disconnect);
    disconnect();
  }
}
