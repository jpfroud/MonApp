import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frenchCueSegments } from '../../server/attachment-transcription.mjs';
import { cueTime, transcriptVtt } from '../../src/attachment-transcript.ts';

test('French transcript timestamps are bounded by the audio and unsafe cue text stays literal in WebVTT', () => {
  const cues = frenchCueSegments({ transcription: [
    { offsets: { from: 790, to: 1700 }, text: ' Bonjour & <tableau>\r\n' },
    { offsets: { from: 61_860, to: 66_015 }, text: 'Suite --> repère' },
    { offsets: { from: 67_000, to: 70_100 }, text: 'Après la fin de la piste' },
  ] }, 64_002);
  assert.deepEqual(cues, [
    { startMs: 790, endMs: 1700, text: 'Bonjour & <tableau>' },
    { startMs: 61_860, endMs: 64_002, text: 'Suite --> repère' },
  ]);
  assert.equal(cueTime(cues[1].startMs), '01:01');
  assert.equal(transcriptVtt({ language: 'fr', cues }), 'WEBVTT\n\n00:00:00.790 --> 00:00:01.700\nBonjour &amp; &lt;tableau&gt;\n\n00:01:01.860 --> 00:01:04.002\nSuite --&gt; repère\n\n');
});

test('local transcription rejects incompatible timestamps and bounds the engine response', () => {
  assert.throws(() => frenchCueSegments({ transcription: [
    { offsets: { from: 10, to: 20 }, text: 'D’abord' },
    { offsets: { from: 9, to: 18 }, text: 'En arrière' },
  ] }, 20), { code: 'transcription_unavailable' });
  assert.throws(() => frenchCueSegments({ transcription: new Array(513).fill(null) }, 2000), { code: 'transcription_unavailable' });
  assert.throws(() => frenchCueSegments({ transcription: [{ offsets: { from: 0, to: 20 }, text: 'a'.repeat(50_001) }] }, 20),
    { code: 'transcription_unavailable' });
});
