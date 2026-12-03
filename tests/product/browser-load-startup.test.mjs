import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserStartupPhases } from '../../scripts/browser-load-startup.mjs';

test('startup reports duration groups in their original clocks and omits resource names', () => {
  const browser = {
    navigation: { responseStart: 10, responseEnd: 15, domContentLoaded: 50 },
    resources: {
      entry: { name: 'https://example.test/?secret=fixture', startTime: 16, responseEnd: 29 },
      session: { startTime: 32, responseEnd: 55 },
      canvas: { startTime: 56, responseEnd: 84 },
      metadata: { startTime: 57, responseEnd: 63 },
    },
    socket: { attempts: 2, createdAt: 109, openedAt: 114, snapshotReceivedAt: 140, snapshotDecodedAt: 142.1 },
    firstCanvasAfterSnapshot: 165,
  };
  const controller = { started: 12_000, domContentLoaded: 12_063, canvasVisible: 12_130, ready: 12_260, positionReady: 12_285 };
  assert.deepEqual(browserStartupPhases(browser, controller), {
    browser: {
      documentToHeaders: 10, documentBody: 5, documentEndToDomContentLoaded: 35,
      entryScriptFetch: 13, navigationToSessionFetch: 32, sessionFetch: 23,
      navigationToCanvasFetch: 56, canvasChunkFetch: 28,
      navigationToMetadataFetch: 57, boardMetadataFetch: 6,
      navigationToSocket: 109, socketHandshake: 5, socketOpenToSnapshot: 26,
      snapshotObserverDecode: 2.1, snapshotDecodeToFirstCanvas: 22.9,
    },
    controller: {
      gotoToDomContentLoaded: 63, domContentLoadedToCanvasVisible: 67,
      canvasVisibleToSocketReady: 130, socketReadyToPositionReady: 25,
    },
    socketAttemptsBeforeSnapshot: 2,
  });
});

test('missing marks or a reversed pair report null while valid zero-duration marks remain', () => {
  const browser = {
    navigation: null, resources: {},
    socket: { attempts: 1, createdAt: 10, openedAt: null, snapshotReceivedAt: 13, snapshotDecodedAt: 13 },
    firstCanvasAfterSnapshot: 12,
  };
  const controller = { started: 300, domContentLoaded: 310, canvasVisible: 320, ready: 330 };
  const result = browserStartupPhases(browser, controller);
  assert.equal(result.browser.documentToHeaders, null);
  assert.equal(result.browser.navigationToSessionFetch, null);
  assert.equal(result.browser.sessionFetch, null);
  assert.equal(result.browser.navigationToCanvasFetch, null);
  assert.equal(result.browser.canvasChunkFetch, null);
  assert.equal(result.browser.navigationToMetadataFetch, null);
  assert.equal(result.browser.socketHandshake, null);
  assert.equal(result.browser.socketOpenToSnapshot, null);
  assert.equal(result.browser.snapshotObserverDecode, 0);
  assert.equal(result.browser.snapshotDecodeToFirstCanvas, null);
  assert.equal(result.controller.socketReadyToPositionReady, null);
});
