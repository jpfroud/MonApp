function duration(start, end) {
  return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start
    ? Math.round((end - start) * 10) / 10 : null;
}

export function browserStartupPhases(browser, controller) {
  const { navigation, resources, socket } = browser;
  return {
    browser: {
      documentToHeaders: duration(0, navigation?.responseStart),
      documentBody: duration(navigation?.responseStart, navigation?.responseEnd),
      documentEndToDomContentLoaded: duration(navigation?.responseEnd, navigation?.domContentLoaded),
      entryScriptFetch: duration(resources.entry?.startTime, resources.entry?.responseEnd),
      canvasChunkFetch: duration(resources.canvas?.startTime, resources.canvas?.responseEnd),
      boardMetadataFetch: duration(resources.metadata?.startTime, resources.metadata?.responseEnd),
      navigationToSocket: duration(0, socket.createdAt),
      socketHandshake: duration(socket.createdAt, socket.openedAt),
      socketOpenToSnapshot: duration(socket.openedAt, socket.snapshotReceivedAt),
      snapshotObserverDecode: duration(socket.snapshotReceivedAt, socket.snapshotDecodedAt),
      snapshotDecodeToFirstCanvas: duration(socket.snapshotDecodedAt, browser.firstCanvasAfterSnapshot),
    },
    controller: {
      gotoToDomContentLoaded: duration(controller.started, controller.domContentLoaded),
      domContentLoadedToCanvasVisible: duration(controller.domContentLoaded, controller.canvasVisible),
      canvasVisibleToSocketReady: duration(controller.canvasVisible, controller.ready),
      socketReadyToPositionReady: duration(controller.ready, controller.positionReady),
    },
    socketAttemptsBeforeSnapshot: socket.attempts,
  };
}
