/** Sonde de la page témoin : s’exécute dans le navigateur, avant l’application. */
export function observeSession() {
  const NativeSocket = window.WebSocket;
  const empty = () => ({ frames: [], longTasks: [], operationToDraw: [], motionToDraw: [], motions: [], pointer: [] });
  let seen = empty(), paused = true, last, revision;
  const authors = new Map();
  // Une image dessinée après la réception : le message arrive, la page prépare l’image suivante, puis le navigateur la montre.
  const drawn = record => requestAnimationFrame(() => setTimeout(() => { if (!paused) record(Date.now()); }));
  window.WebSocket = class extends NativeSocket {
    constructor(...options) {
      super(...options);
      if (!String(options[0]).includes('/live')) return;
      this.addEventListener('message', ({ data }) => {
        if (typeof data !== 'string') return;
        const type = data.slice(0, 60);
        if (type.includes('"snapshot"')) { revision = Number(/"revision":(\d+)/u.exec(data)?.[1]) || revision; return; }
        if (type.includes('"type":"op"') || type.includes('"type":"ops"')) {
          const message = JSON.parse(data);
          const commits = message.type === 'ops' ? message.operations : [message];
          revision = commits.at(-1).revision;
          const sent = commits.flatMap(({ op }) => /^s\d+-\d+-(\d+)$/u.exec(op.id)?.[1] ?? []).map(Number);
          if (sent.length) drawn(at => { for (const time of sent) seen.operationToDraw.push(at - time); });
        } else if (type.includes('"object-motions"')) {
          const message = JSON.parse(data);
          for (const { id, key } of message.started) authors.set(id, key % 1000);
          const moves = [...message.started.map(({ id, values }) => [id, values]), ...message.moved].map(([id, [slot]]) => [authors.get(id), slot]);
          drawn(at => { for (const move of moves) seen.motions.push([...move, at]); });
        }
      });
    }
  };
  function frame(time) {
    if (!paused && last !== undefined) seen.frames.push(time - last);
    last = paused ? undefined : time;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  new PerformanceObserver(list => { if (!paused) for (const { duration } of list.getEntries()) seen.longTasks.push(duration); }).observe({ entryTypes: ['longtask'] });
  new PerformanceObserver(list => { if (!paused) for (const { duration, name } of list.getEntries()) if (name.startsWith('pointer')) seen.pointer.push(duration); }).observe({ type: 'event', durationThreshold: 16 });
  window.sessionProbe = {
    take() { paused = true; const taken = seen; seen = empty(); return taken; },
    resume() { last = undefined; paused = false; },
    revision: () => revision,
  };
}
