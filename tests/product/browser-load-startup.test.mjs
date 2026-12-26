import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserStartupPhases } from '../../scripts/browser-load-startup.mjs';

test('startup reports duration groups in their original clocks and omits resource names', () => {
  const browser = {
    timeOrigin: 13_000,
    navigation: { responseStart: 10, responseEnd: 15, domContentLoaded: 50 },
    resources: {
      entry: { name: 'https://example.test/?secret=fixture', startTime: 16, responseEnd: 29 },
      session: { startTime: 32, responseEnd: 55 },
      canvas: { startTime: 56, responseEnd: 84 },
      metadata: { startTime: 57, responseEnd: 63 },
    },
    socket: { attempts: 2, createdAt: 109, openedAt: 114, snapshotReceivedAt: 140, snapshotDecodedAt: 142.1 },
    canvasVisibleAt: 103,
    editablePositionAt: 171,
    firstCanvasAfterSnapshot: 165,
  };
  const controller = {
    timeOrigin: 1_000,
    contextStarted: 11_850, contextCreated: 11_910, contextConfigured: 11_970, pageCreated: 11_999,
    started: 12_000, domContentLoaded: 12_063, canvasVisible: 12_130, ready: 12_260, positionReady: 12_285,
  };
  const clock = { before: { offsetMs: 20 }, uncertaintyMs: 3 };
  assert.deepEqual(browserStartupPhases(browser, controller, clock), {
    browser: {
      documentToHeaders: 10, documentBody: 5, documentEndToDomContentLoaded: 35,
      entryScriptFetch: 13, navigationToSessionFetch: 32, sessionFetch: 23,
      navigationToCanvasFetch: 56, canvasChunkFetch: 28,
      navigationToMetadataFetch: 57, boardMetadataFetch: 6,
      navigationToSocket: 109, socketHandshake: 5, socketOpenToSnapshot: 26,
      navigationToSnapshot: 140, snapshotObserverDecode: 2.1, snapshotDecodeToFirstCanvas: 22.9,
      navigationToCanvasVisible: 103, navigationToFirstCanvasAfterSnapshot: 165, navigationToEditablePosition: 171,
    },
    controller: {
      contextCreation: 60, contextConfiguration: 60, pageCreation: 29,
      gotoToDomContentLoaded: 63, domContentLoadedToCanvasVisible: 67,
      canvasVisibleToSocketReady: 130, socketReadyToPositionReady: 25,
    },
    correlation: {
      canvasVisibleToControllerWait: -20, canvasVisibleToControllerObservation: 47,
      snapshotDecodedToControllerWait: 7.9, snapshotDecodedToControllerObservation: 137.9,
      editablePositionToControllerWait: 109, editablePositionToControllerObservation: 134,
      uncertaintyMs: 3,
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
  assert.equal(result.browser.navigationToEditablePosition, null);
  assert.equal(result.correlation.canvasVisibleToControllerObservation, null);
  assert.equal(result.correlation.uncertaintyMs, null);
  assert.equal(result.controller.socketReadyToPositionReady, null);
});
