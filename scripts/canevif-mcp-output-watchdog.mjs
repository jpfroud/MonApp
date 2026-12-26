import { parentPort } from 'node:worker_threads';

const pending = new Map();
const outputDeadlineMs = 2_000;

parentPort.on('message', ({ sequence, writing }) => {
  if (writing) {
    pending.set(sequence, setTimeout(() => {
      // This subprocess owns the pipe. Windows can block its main thread in a native write.
      process.kill(process.pid, 'SIGKILL');
    }, outputDeadlineMs));
  } else {
    clearTimeout(pending.get(sequence));
    pending.delete(sequence);
  }
});
