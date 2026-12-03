function duration(start, end) {
  return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start
    ? Math.round((end - start) * 10) / 10 : null;
}

export function browserStartupPhases(browser, controller, clock) {
  const { navigation, resources, socket } = browser;
  const offset = clock?.before.offsetMs;
  const observationDelay = (pageTime, controllerTime) => {
    if (![pageTime, controllerTime, browser.timeOrigin, controller.timeOrigin, offset].every(Number.isFinite)) return null;
    const pageEpoch = browser.timeOrigin + pageTime - offset;
    return Math.round((controller.timeOrigin + controllerTime - pageEpoch) * 10) / 10;
  };
  return {
    browser: {
      documentToHeaders: duration(0, navigation?.responseStart),
      documentBody: duration(navigation?.responseStart, navigation?.responseEnd),
      documentEndToDomContentLoaded: duration(navigation?.responseEnd, navigation?.domContentLoaded),
      entryScriptFetch: duration(resources.entry?.startTime, resources.entry?.responseEnd),
      navigationToSessionFetch: duration(0, resources.session?.startTime),
      sessionFetch: duration(resources.session?.startTime, resources.session?.responseEnd),
      navigationToCanvasFetch: duration(0, resources.canvas?.startTime),
      canvasChunkFetch: duration(resources.canvas?.startTime, resources.canvas?.responseEnd),
      navigationToMetadataFetch: duration(0, resources.metadata?.startTime),
      boardMetadataFetch: duration(resources.metadata?.startTime, resources.metadata?.responseEnd),
      navigationToSocket: duration(0, socket.createdAt),
      socketHandshake: duration(socket.createdAt, socket.openedAt),
      socketOpenToSnapshot: duration(socket.openedAt, socket.snapshotReceivedAt),
      navigationToSnapshot: duration(0, socket.snapshotReceivedAt),
      snapshotObserverDecode: duration(socket.snapshotReceivedAt, socket.snapshotDecodedAt),
      snapshotDecodeToFirstCanvas: duration(socket.snapshotDecodedAt, browser.firstCanvasAfterSnapshot),
      navigationToCanvasVisible: duration(0, browser.canvasVisibleAt),
      navigationToFirstCanvasAfterSnapshot: duration(0, browser.firstCanvasAfterSnapshot),
      navigationToEditablePosition: duration(0, browser.editablePositionAt),
    },
    controller: {
      contextCreation: duration(controller.contextStarted, controller.contextCreated),
      contextConfiguration: duration(controller.contextCreated, controller.contextConfigured),
      pageCreation: duration(controller.contextConfigured, controller.pageCreated),
      gotoToDomContentLoaded: duration(controller.started, controller.domContentLoaded),
      domContentLoadedToCanvasVisible: duration(controller.domContentLoaded, controller.canvasVisible),
      canvasVisibleToSocketReady: duration(controller.canvasVisible, controller.ready),
      socketReadyToPositionReady: duration(controller.ready, controller.positionReady),
    },
    correlation: {
      canvasVisibleToControllerWait: observationDelay(browser.canvasVisibleAt, controller.domContentLoaded),
      canvasVisibleToControllerObservation: observationDelay(browser.canvasVisibleAt, controller.canvasVisible),
      snapshotDecodedToControllerWait: observationDelay(socket.snapshotDecodedAt, controller.canvasVisible),
      snapshotDecodedToControllerObservation: observationDelay(socket.snapshotDecodedAt, controller.ready),
      editablePositionToControllerWait: observationDelay(browser.editablePositionAt, controller.ready),
      editablePositionToControllerObservation: observationDelay(browser.editablePositionAt, controller.positionReady),
      uncertaintyMs: clock?.uncertaintyMs ?? null,
    },
    socketAttemptsBeforeSnapshot: socket.attempts,
  };
}
