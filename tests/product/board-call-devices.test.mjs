import assert from 'node:assert/strict';
import test from 'node:test';
import { createCallAudioOutput } from '../../src/boardCallAudioOutput.ts';
import { createBoardCallMedia } from '../../src/boardCallMedia.ts';

const roster = {
  type: 'call-roster', callId: 'call', selfPeerId: 'a', hostPeerId: 'a', screenPeerId: null, leaseStamp: 0,
  peers: [{ peerId: 'a', name: 'Vous' }, { peerId: 'b', name: 'B' }, { peerId: 'c', name: 'C' }],
};
const input = (kind, deviceId) => ({ kind, deviceId, label: deviceId });
const drain = () => new Promise(resolve => setImmediate(resolve));

function installGlobal(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
}

class MediaTrack {
  readyState = 'live';
  enabled = true;
  constructor(kind, id) { this.kind = kind; this.id = id; }
  stop() { this.readyState = 'ended'; }
  async applyConstraints() {}
}

class Stream {
  constructor(tracks = []) { this.tracks = [...tracks]; }
  getTracks() { return this.tracks; }
}

class Sender {
  track = null;
  async replaceTrack(track) {
    await this.beforeReplace?.(track);
    this.track = track;
  }
}

function microphone(capture) {
  return capture.audio.deviceId?.exact;
}

function fixture(t) {
  const connections = [];
  const captures = [];
  const errors = [];
  const states = [];
  const available = [input('audioinput', 'mic-1'), input('audioinput', 'mic-2'),
    input('videoinput', 'cam-1'), input('videoinput', 'cam-2')];
  const hardware = {
    enumerateDevices: async () => [...available],
    async getUserMedia(constraints) {
      captures.push(constraints);
      if (hardware.capture) return hardware.capture(constraints);
      const options = constraints.audio || constraints.video;
      return new Stream([new MediaTrack(constraints.audio ? 'audio' : 'video', options.deviceId?.exact ?? 'system')]);
    },
    getDisplayMedia: async () => new Stream([new MediaTrack('video', 'screen')]),
  };
  class Connection {
    connectionState = 'connected';
    senders = { audio: new Sender(), video: new Sender() };
    constructor() { connections.push(this); }
    addTransceiver(kind) { return { sender: this.senders[kind] }; }
    async createOffer() { return { sdp: 'v=0\r\nm=audio 9\r\nm=video 9\r\n', type: 'offer' }; }
    async setLocalDescription(description) { this.localDescription = description; }
    close() { this.connectionState = 'closed'; }
  }
  installGlobal(t, 'isSecureContext', true);
  installGlobal(t, 'MediaStream', Stream);
  installGlobal(t, 'RTCPeerConnection', Connection);
  installGlobal(t, 'navigator', { mediaDevices: hardware });
  const controller = createBoardCallMedia({ onSignal() {}, onChange: state => states.push(state), onError: error => errors.push(error) });
  t.after(() => controller.dispose());
  controller.applyRoster(roster);
  return { controller, captures, errors, available, hardware, connections, states, state: () => states.at(-1) };
}

test('a muted choice preserves silence and an exact selection through temporarily hidden identifiers', async t => {
  const { controller, available, captures, state } = fixture(t);
  await controller.refreshDevices();
  assert.equal(await controller.selectDevice('microphone', 'mic-2'), true);
  assert.equal(await controller.selectDevice('camera', 'cam-1'), true);
  assert.equal(await controller.selectDevice('microphone', 'largely-unknown-device'), false);
  assert.deepEqual(captures, []);
  assert.equal(state().microphone, false);

  available.splice(0, 2, input('audioinput', ''));
  await controller.refreshDevices();
  assert.equal(state().selected.microphone, 'mic-2');
  assert.equal(await controller.setMicrophone(true), true);
  assert.equal(microphone(captures[0]), 'mic-2');
  assert.equal(await controller.setMicrophone(false), true);
  assert.equal(state().selected.microphone, 'mic-2');
  assert.equal(state().microphone, false);
});

test('a live replacement stays disabled until all current senders accept it', async t => {
  const { controller, connections, state } = fixture(t);
  await controller.refreshDevices();
  await controller.setMicrophone(true);
  await drain();
  const previous = state().localMedia.getTracks()[0];
  const senders = connections.map(link => link.senders.audio);
  const held = Promise.withResolvers();
  senders[1].beforeReplace = track => track?.id === 'mic-2' ? held.promise : undefined;
  const change = controller.selectDevice('microphone', 'mic-2');
  await drain();
  const candidate = senders[0].track;
  assert.equal(candidate.id, 'mic-2');
  assert.equal(candidate.enabled, false);
  assert.equal(senders[1].track, previous);
  assert.equal(previous.readyState, 'live');
  assert.equal(state().selected.microphone, '');
  held.resolve();
  assert.equal(await change, true);
  assert.equal(senders[1].track, candidate);
  assert.equal(candidate.enabled, true);
  assert.equal(previous.readyState, 'ended');
  assert.equal(state().selected.microphone, 'mic-2');
});

test('permission denial and a sender refusal preserve the former selection and track', async t => {
  const { controller, connections, errors, hardware, state } = fixture(t);
  await controller.refreshDevices();
  await controller.selectDevice('microphone', 'mic-1');
  await controller.setMicrophone(true);
  await drain();
  const previous = state().localMedia.getTracks()[0];
  const senders = connections.map(link => link.senders.audio);

  hardware.capture = async () => { throw new DOMException('refus', 'NotAllowedError'); };
  assert.equal(await controller.selectDevice('microphone', 'mic-2'), false);
  assert.match(errors.at(-1), /Autorisation refusée/);
  assert.deepEqual(senders.map(sender => sender.track), [previous, previous]);

  const candidate = new MediaTrack('audio', 'mic-2');
  hardware.capture = async () => new Stream([candidate]);
  senders[1].beforeReplace = async track => {
    if (track === candidate) throw new DOMException('requires renegotiation', 'InvalidModificationError');
  };
  assert.equal(await controller.selectDevice('microphone', 'mic-2'), false);
  assert.deepEqual(senders.map(sender => sender.track), [previous, previous]);
  assert.equal(previous.readyState, 'live');
  assert.equal(candidate.readyState, 'ended');
  assert.equal(state().selected.microphone, 'mic-1');
  assert.match(errors.at(-1), /Impossible de changer/);
});

test('muting invalidates an in-progress sender switch and does not restore capture', async t => {
  const { controller, connections, state } = fixture(t);
  await controller.refreshDevices();
  await controller.setMicrophone(true);
  await drain();
  const senders = connections.map(link => link.senders.audio);
  const previous = senders[0].track;
  const held = Promise.withResolvers();
  senders[1].beforeReplace = track => track?.id === 'mic-2' ? held.promise : undefined;
  const change = controller.selectDevice('microphone', 'mic-2');
  await drain();
  const candidate = senders[0].track;
  assert.equal(candidate.enabled, false);
  await controller.setMicrophone(false);
  assert.equal(candidate.readyState, 'ended');
  assert.equal(previous.readyState, 'ended');
  held.resolve();
  assert.equal(await change, false);
  await drain();
  assert.deepEqual(senders.map(sender => sender.track), [null, null]);
  assert.equal(state().microphone, false);
  assert.equal(state().selected.microphone, '');
});

test('revocation releases a late hardware stream and publishes no state after disposal', async t => {
  const { controller, connections, hardware, states } = fixture(t);
  await controller.refreshDevices();
  await controller.setMicrophone(true);
  await drain();
  const previous = states.at(-1).localMedia.getTracks()[0];
  const late = new MediaTrack('audio', 'mic-2');
  const extra = new MediaTrack('video', 'extra');
  const held = Promise.withResolvers();
  hardware.capture = () => held.promise;
  const change = controller.selectDevice('microphone', 'mic-2');
  controller.dispose();
  const published = states.length;
  assert.equal(previous.readyState, 'ended');
  assert.equal(connections.every(link => link.connectionState === 'closed'), true);
  held.resolve(new Stream([late, extra]));
  assert.equal(await change, false);
  assert.equal(late.readyState, 'ended');
  assert.equal(extra.readyState, 'ended');
  assert.equal(states.length, published);
});

test('a camera chosen during sharing starts only on request, and removal stops it', async t => {
  const { controller, available, captures, state } = fixture(t);
  await controller.refreshDevices();
  await controller.selectDevice('camera', 'cam-1');
  await controller.setCamera(true);
  const previous = state().localMedia.getTracks()[0];
  assert.equal(await controller.chooseDisplay(), true);
  controller.applyRoster({ ...roster, screenPeerId: 'a' });
  assert.equal(state().display, 'sharing');
  assert.equal(state().camera, false);
  assert.equal(previous.readyState, 'ended');
  assert.equal(await controller.selectDevice('camera', 'cam-2'), true);
  assert.equal(captures.length, 1);
  controller.stopDisplay();
  assert.equal(state().camera, false);
  assert.equal(await controller.setCamera(true), true);
  assert.equal(captures[1].video.deviceId.exact, 'cam-2');
  const current = state().localMedia.getTracks()[0];
  available.pop();
  await controller.refreshDevices();
  assert.equal(state().camera, false);
  assert.equal(state().selected.camera, '');
  assert.equal(current.readyState, 'ended');
});

test('a rejected output keeps the confirmed sink, including for later tiles', async () => {
  class Player {
    sinkId = '';
    async setSinkId(id) {
      if (id === this.refused) throw new DOMException('refus', 'NotAllowedError');
      this.sinkId = id;
    }
    pause() {}
  }
  const output = createCallAudioOutput();
  const first = new Player();
  const second = new Player();
  second.refused = 'prohibited';
  const detach = output.add(first);
  output.add(second);
  assert.equal(await output.select('headphones'), true);
  assert.equal(await output.select('prohibited'), false);
  assert.equal(first.sinkId, 'headphones');
  assert.equal(second.sinkId, 'headphones');
  detach();

  const joined = new Player();
  output.add(joined);
  assert.equal(await output.prepare(first), false);
  assert.equal(await output.prepare(joined), true);
  assert.equal(joined.sinkId, 'headphones');
  output.reset();
  const nextCall = new Player();
  output.add(nextCall);
  assert.equal(await output.prepare(nextCall), true);
  assert.equal(nextCall.sinkId, '');
});

test('failed output restoration pauses only its player and exposes a safe retry until the call closes', async () => {
  class Player {
    sinkId = '';
    pauses = 0;
    async setSinkId(id) {
      await this.beforeRoute?.(id);
      this.sinkId = id;
    }
    pause() { this.pauses++; }
  }
  const output = createCallAudioOutput();
  const first = new Player();
  const second = new Player();
  const blocked = [];
  output.add(first, () => blocked.push(first));
  output.add(second, () => blocked.push(second));
  assert.equal(await output.select('headphones'), true);

  first.beforeRoute = id => {
    if (id === 'headphones') throw new DOMException('sortie retirée', 'NotFoundError');
  };
  second.beforeRoute = id => {
    if (id === 'prohibited') throw new DOMException('refus', 'NotAllowedError');
  };
  assert.equal(await output.select('prohibited'), false);
  assert.deepEqual(blocked, [first]);
  assert.equal(first.pauses, 1);
  assert.equal(second.pauses, 0);
  await assert.rejects(output.prepare(first), { name: 'NotFoundError' });

  assert.equal(await output.select(''), true);
  assert.equal(await output.prepare(first), true);
  assert.equal(first.sinkId, '');
  assert.equal(second.sinkId, '');

  const enteredRollback = Promise.withResolvers();
  const releaseRollback = Promise.withResolvers();
  first.beforeRoute = id => {
    if (id === '') {
      enteredRollback.resolve();
      return releaseRollback.promise;
    }
  };
  const pending = output.select('prohibited');
  await enteredRollback.promise;
  output.reset();
  releaseRollback.reject(new DOMException('appel fermé', 'AbortError'));
  assert.equal(await pending, false);
  assert.deepEqual(blocked, [first]);
  assert.equal(first.pauses, 1);
});
