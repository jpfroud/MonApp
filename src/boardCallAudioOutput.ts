import { t } from './i18n/text.ts';
type AudioSinkElement = HTMLAudioElement & {
  sinkId?: string;
  setSinkId?: (id: string) => Promise<void>;
};

export function canRouteCallAudio() {
  return typeof HTMLMediaElement !== 'undefined'
    && typeof (HTMLMediaElement.prototype as AudioSinkElement).setSinkId === 'function';
}

export function callAudioPicker() {
  const devices = navigator.mediaDevices as (MediaDevices & {
    selectAudioOutput?: () => Promise<MediaDeviceInfo>;
  }) | undefined;
  return devices?.selectAudioOutput?.bind(devices);
}

export function createCallAudioOutput() {
  const players = new Map<HTMLAudioElement, (() => void) | undefined>();
  const queues = new WeakMap<HTMLAudioElement, Promise<void>>();
  let selected = '';
  let generation = 0;
  let pending: Promise<boolean> | null = null;

  function apply(player: AudioSinkElement, id: string, version: number) {
    const previous = queues.get(player) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(async () => {
      if (version !== generation || (player.sinkId ?? '') === id) return;
      if (!player.setSinkId) throw new DOMException('Output routing is unavailable', 'NotSupportedError'); // hors traduction : erreur interne, jamais affichée
      await player.setSinkId(id);
    });
    queues.set(player, next);
    return next;
  }

  async function switchOutputs(id: string, version: number) {
    // Validate the permission even if the user is alone in the call.
    const targets = players.size ? [...players.keys()] : [document.createElement('audio')];
    const results = await Promise.allSettled(targets.map(player => apply(player, id, version)));
    if (version !== generation) return false;
    if (results.every(result => result.status === 'fulfilled')) {
      selected = id;
      return true;
    }

    await Promise.all(targets.map(async (player, index) => {
      if (results[index].status === 'rejected') return;
      try { await apply(player, selected, version); }
      catch {
        if (version !== generation || !players.has(player)) return;
        player.pause();
        players.get(player)?.();
      }
    }));
    return false;
  }

  return {
    add(player: HTMLAudioElement, onPlaybackBlocked?: () => void) {
      players.set(player, onPlaybackBlocked);
      return () => { players.delete(player); };
    },
    async prepare(player: HTMLAudioElement) {
      const version = generation;
      if (pending) await pending;
      if (version !== generation || !players.has(player)) return false;
      await apply(player, selected, version);
      return version === generation && players.has(player);
    },
    select(id: string) {
      if (pending) return Promise.resolve(false);
      if (id === selected) return Promise.resolve(true);
      const request = switchOutputs(id, generation);
      pending = request;
      const finish = () => { if (pending === request) pending = null; };
      void request.then(finish, finish);
      return request;
    },
    reset() {
      generation++;
      players.clear();
      pending = null;
      selected = '';
    },
  };
}

export type CallAudioOutput = ReturnType<typeof createCallAudioOutput>;
