/**
 * Le fil appelant dort pendant que le fil annexe (worker.mjs) parle à PostgreSQL : le stockage reste synchrone jusqu’à l’étape C du lot 44.
 * Un fil annexe par fil appelant ; il tient toutes ses connexions.
 */
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';
import { lostLink, translated } from './refusals.mjs';

/** Au-delà des délais de PostgreSQL lui-même (worker.mjs), la réponse ne viendra plus. */
const patience = 45_000;
let line;
function open() {
  const { port1: port, port2 } = new MessageChannel();
  const flag = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { port: port2, flag }, transferList: [port2], execArgv: [], env: {} });
  const opened = { port, flag, worker, sent: 0 };
  // Une erreur du fil annexe n’est pas rattrapée : avec lui partent toutes les connexions, et le processus doit repartir de zéro.
  worker.on('exit', () => { if (line === opened) line = undefined; });
  worker.unref();
  port.unref();
  return opened;
}

export function call(operation, input, statement) {
  line ??= open();
  const current = line;
  const rank = ++current.sent;
  current.port.postMessage({ rank, operation, input });
  const limit = performance.now() + patience;
  for (;;) {
    // Une réponse abandonnée peut arriver en retard : seul son rang la distingue de celle-ci.
    let reply;
    while ((reply = receiveMessageOnPort(current.port)?.message)) {
      if (reply.rank !== rank) continue;
      if (reply.error) throw Object.assign(translated(reply.error, statement), { rank: reply.error.rank });
      return reply.value;
    }
    const seen = Atomics.load(current.flag, 0);
    if (seen < 0) throw lostLink('fil annexe arrêté');
    if (seen >= rank) continue;
    const left = limit - performance.now();
    if (left <= 0) {
      if (input?.id) current.port.postMessage({ operation: 'cut', input: { id: input.id } });
      throw lostLink('aucune réponse dans le délai');
    }
    Atomics.wait(current.flag, 0, seen, left);
  }
}

/** Part sans attendre de réponse : la fin d’une transaction qui n’a rien écrit. */
export function tell(operation, input) { line?.port.postMessage({ operation, input }); }
