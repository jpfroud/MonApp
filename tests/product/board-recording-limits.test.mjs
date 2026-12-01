import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardRecordingMaxBytes, boardRecordingMaxDurationMs, recordBoardScreen } from '../../src/board-recording.ts';

class FakeTrack extends EventTarget {
  readyState = 'live';
  async applyConstraints() {}
  stop() { this.readyState = 'ended'; }
}

class FakeStream {
  constructor(tracks) { this.tracks = tracks; }
  getTracks() { return this.tracks; }
  getVideoTracks() { return this.tracks; }
}

function recordingEnvironment(t, trailingBytes = 0) {
  const track = new FakeTrack();
  let recorder;
  class FakeRecorder extends EventTarget {
    state = 'inactive';
    mimeType = 'video/webm';
    static isTypeSupported(type) { return type === 'video/webm'; }
    constructor() { super(); recorder = this; }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        if (trailingBytes) this.data(trailingBytes);
        this.dispatchEvent(new Event('stop'));
      });
    }
    data(bytes) {
      const event = new Event('dataavailable');
      Object.defineProperty(event, 'data', { value: new Blob([new Uint8Array(bytes)], { type: this.mimeType }) });
      this.dispatchEvent(event);
    }
  }
  const window = {
    isSecureContext: true, MediaStream: FakeStream, MediaRecorder: FakeRecorder,
    navigator: { mediaDevices: { async getDisplayMedia(options) {
      assert.deepEqual(options, { video: true, audio: false });
      return new FakeStream([track]);
    } } },
    setTimeout, clearTimeout,
  };
  for (const [key, value] of Object.entries({ window, MediaStream: FakeStream, MediaRecorder: FakeRecorder })) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => prior ? Object.defineProperty(globalThis, key, prior) : Reflect.deleteProperty(globalThis, key));
  }
  const limits = [];
  const signal = new AbortController().signal;
  return {
    track, limits, data: bytes => recorder.data(bytes),
    begin: () => recordBoardScreen({ microphone: false, signal, onRecording() {}, onLimit: reason => limits.push(reason) }),
  };
}

test('a recording stops before its byte cap and keeps a bounded trailing chunk', async t => {
  const trailing = 128 * 1024;
  const capture = recordingEnvironment(t, trailing);
  const session = await capture.begin();
  const first = boardRecordingMaxBytes - 1024 * 1024;
  capture.data(first);
  assert.equal(capture.track.readyState, 'ended');
  assert.equal(session.stop(), session.finished);
  const { blob, mimeType } = await session.finished;
  assert.deepEqual(capture.limits, ['size']);
  assert.equal(blob.size, first + trailing);
  assert.equal(mimeType, 'video/webm');
  assert.equal(blob.type, mimeType);
});

test('a recording discards an oversize tail rather than releasing a truncated video', async t => {
  const capture = recordingEnvironment(t, 2 * 1024 * 1024);
  const session = await capture.begin();
  capture.data(boardRecordingMaxBytes - 1024 * 1024);
  await assert.rejects(session.finished, /dépasse 8 Mio/u);
  assert.deepEqual(capture.limits, ['size']);
  assert.equal(capture.track.readyState, 'ended');
});

test('a delayed callback beyond the duration cap releases tracks without yielding a file', async t => {
  const capture = recordingEnvironment(t);
  const start = Date.now();
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const session = await capture.begin();
  now = start + boardRecordingMaxDurationMs + 1;
  capture.data(128);
  await assert.rejects(session.finished, /dépasse trois minutes/u);
  assert.deepEqual(capture.limits, ['duration']);
  assert.equal(capture.track.readyState, 'ended');
});
