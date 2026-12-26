import { setTimeout as wait } from 'node:timers/promises';

export async function awaitDrainedRevision({ endAt, budgetMs, now, readRevision, pause = wait }) {
  const deadline = endAt + budgetMs;
  for (;;) {
    let receivedAt = now();
    if (receivedAt > deadline) return { revision: null, elapsedMs: receivedAt - endAt };

    const revision = await readRevision();
    receivedAt = now();
    if (receivedAt > deadline) return { revision: null, elapsedMs: receivedAt - endAt };
    if (revision !== null || receivedAt === deadline) return { revision, elapsedMs: receivedAt - endAt };
    await pause(Math.min(150, deadline - receivedAt));
  }
}
