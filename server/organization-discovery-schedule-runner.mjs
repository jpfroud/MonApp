export function runOrganizationDiscoverySchedule({ claim, scan, finish, fail }, { pollMilliseconds = 2_000, onClassification } = {}) {
  let active;
  let stopping;

  async function execute(signal) {
    let job;
    try {
      job = claim();
      if (!job) return;
      const analysis = await scan(job, signal);
      signal.throwIfAborted();
      const classification = finish(job, analysis);
      if (classification) onClassification(classification);
    } catch (error) {
      if (signal.aborted) return;
      if (!job || ![404, 429, 503].includes(error?.status)) {
        console.error('Canevif discovery schedule:', error?.code ?? error?.name ?? 'unknown');
      }
      if (!job) return;
      try { fail(job); }
      catch (retryError) { console.error('Canevif discovery retry:', retryError.code ?? retryError.name); }
    }
  }

  function tick() {
    if (active || stopping) return;
    const controller = new AbortController();
    const work = execute(controller.signal).finally(() => { active = undefined; });
    active = { controller, work };
  }

  const timer = setInterval(tick, pollMilliseconds).unref();

  return {
    close() {
      if (!stopping) {
        clearInterval(timer);
        active?.controller.abort();
        stopping = active?.work ?? Promise.resolve();
      }
      return stopping;
    },
  };
}
