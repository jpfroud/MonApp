import { ConnectionState, ParticipantEvent, Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrackPublication } from 'livekit-client';
import { createCallCameraDelivery } from './callCameraDelivery';
import type { BoardCallMedia, BoardCallMediaState, CallInput, CallRoster, GroupScreenRequest } from './boardCallMedia';
import { t } from './i18n/text.ts';

type Options = {
  onChange: (state: BoardCallMediaState) => void;
  onError: (message: string) => void;
  onDisconnect: () => void;
  onDisplayRequest: (request: GroupScreenRequest) => boolean;
};

type DisplayAttempt = {
  callId: string;
  selfPeerId: string;
  requestId: string;
  phase: 'selecting' | 'waiting' | 'publishing' | 'sharing';
  granted: boolean;
  cameraStopped: boolean;
  track?: MediaStreamTrack;
  onEnded?: () => void;
  deadline?: number;
  timer?: number;
};

const displayConfirmationMs = 10_000;
const displayTimeoutMessage = t('Le partage d’écran a expiré. Réessayez.');
const displayBusyMessage = t('Un autre participant utilise déjà le partage d’écran.');

const inputSettings = {
  microphone: { source: Track.Source.Microphone, refused: t('Autorisation refusée pour le microphone.'), failed: t('Impossible d’activer le microphone.') },
  camera: { source: Track.Source.Camera, refused: t('Autorisation refusée pour la caméra.'), failed: t('Impossible d’activer la caméra.') },
} as const;

function mediaStream(current: MediaStream | undefined, tracks: MediaStreamTrack[]) {
  if (!tracks.length) return undefined;
  const previous = current?.getTracks() ?? [];
  return previous.length === tracks.length && tracks.every(track => previous.includes(track)) ? current : new MediaStream(tracks);
}

function remoteTrack(publication?: RemoteTrackPublication) {
  const track = publication?.track?.mediaStreamTrack;
  return publication?.isSubscribed && !publication.isMuted && track?.readyState === 'live' ? track : undefined;
}

export function createBoardGroupCallMedia(options: Options): BoardCallMedia & { connect(url: string, token: string): Promise<boolean> } {
  const room = new Room({ reconnectPolicy: {
    nextRetryDelayInMs: ({ retryCount, elapsedMs }) => retryCount < 2 && elapsedMs < 5_000 ? retryCount * 500 : null,
  } });
  const tracks: Partial<Record<CallInput, MediaStreamTrack>> = {};
  const pendingTracks: Partial<Record<CallInput, MediaStreamTrack>> = {};
  const requests = { microphone: 0, camera: 0 };
  const selected = { microphone: '', camera: '' };
  const remoteStreams = new Map<string, MediaStream>();
  const cameraDelivery = createCallCameraDelivery();
  let roster: CallRoster | undefined;
  let localStream: MediaStream | undefined;
  let devices: BoardCallMediaState['devices'] = { microphone: [], camera: [], output: [] };
  let outputInventoryKnown = false;
  let deviceRequest = 0;
  let started = false;
  let connectedOnce = false;
  let signalReady = false;
  let disposed = false;
  let display: DisplayAttempt | undefined;

  function displayReady() {
    return !disposed && signalReady && room.state === ConnectionState.Connected && roster?.type === 'call-group-roster'
      && roster.screenSharingAvailable === true && room.localParticipant.identity === roster.selfPeerId;
  }

  function screenPermission() {
    const permission = room.localParticipant.permissions;
    return permission?.canPublish === true && permission.canPublishSources.includes(Track.sourceToProto(Track.Source.ScreenShare));
  }

  function canStartDisplay() {
    return displayReady() && !display && !roster?.screenReserved && !roster?.screenPeerId && !screenPermission();
  }

  function selectedScreen(participant?: RemoteParticipant) {
    if (!participant || roster?.screenSharingAvailable !== true || participant.identity !== roster.screenPeerId) return undefined;
    for (const publication of participant.videoTrackPublications.values()) {
      if (publication.source === Track.Source.ScreenShare) return publication;
    }
  }

  function publish() {
    if (disposed) return;
    const screen = display?.phase === 'sharing' ? display.track : undefined;
    const localTracks = Object.values(tracks);
    if (screen) localTracks.push(screen);
    localStream = mediaStream(localStream, localTracks);
    const status = room.state === ConnectionState.Connected ? 'connected' : 'connecting';
    const peers: BoardCallMediaState['peers'] = [];
    const visible = new Set<string>();
    for (const peer of roster?.peers ?? []) {
      if (peer.peerId === roster?.selfPeerId) continue;
      const participant = room.remoteParticipants.get(peer.peerId);
      const audio = remoteTrack(participant?.getTrackPublication(Track.Source.Microphone));
      const shared = remoteTrack(selectedScreen(participant));
      const video = shared ?? remoteTrack(participant?.getTrackPublication(Track.Source.Camera));
      const stream = mediaStream(remoteStreams.get(peer.peerId), [audio, video].filter(track => track !== undefined));
      if (stream) {
        visible.add(peer.peerId);
        remoteStreams.set(peer.peerId, stream);
      }
      peers.push({ ...peer, stream: stream ?? null, status: participant ? status : 'connecting', hasAudio: !!audio,
        hasVideo: !!video, hasScreen: !!shared });
    }
    for (const peerId of remoteStreams.keys()) if (!visible.has(peerId)) remoteStreams.delete(peerId);
    options.onChange({ microphone: !!tracks.microphone, camera: !!tracks.camera, display: screen ? 'sharing' : display ? 'pending' : 'off',
      groupDisplayReady: displayReady(), groupDisplayCanStart: canStartDisplay(),
      localMedia: localStream ?? null, devices, selected: { ...selected }, outputInventoryKnown, peers });
  }

  function updateSubscriptions() {
    if (disposed || room.state !== ConnectionState.Connected) return;
    const allowed = new Set(roster?.peers.map(peer => peer.peerId));
    for (const [identity, participant] of room.remoteParticipants) {
      const screen = selectedScreen(participant);
      for (const publication of participant.trackPublications.values()) {
        const source = publication.source;
        const subscribe = allowed.has(identity) && (source === Track.Source.Microphone || source === Track.Source.Camera || publication === screen);
        if (publication.isDesired !== subscribe) publication.setSubscribed(subscribe);
        if (subscribe) cameraDelivery.apply(identity, publication);
      }
    }
  }

  function updateRoom() {
    updateSubscriptions();
    publish();
  }

  async function refreshDevices() {
    if (disposed || !navigator.mediaDevices?.enumerateDevices) return;
    const request = ++deviceRequest;
    try {
      const inventory = await navigator.mediaDevices.enumerateDevices();
      if (disposed || deviceRequest !== request) return;
      devices = { microphone: [], camera: [], output: [] };
      for (const { kind, deviceId, label } of inventory) {
        if (!deviceId || deviceId === 'default') continue;
        const source = kind === 'audioinput' ? 'microphone' : kind === 'videoinput' ? 'camera' : 'output';
        devices[source].push({ id: deviceId, label: label || t('Périphérique {number}', { number: devices[source].length + 1 }) });
      }
      outputInventoryKnown = inventory.some(device => device.kind === 'audiooutput' && !!device.deviceId);
      publish();
    } catch { /* The system default remains available without an inventory. */ }
  }

  function unpublish(track: MediaStreamTrack) {
    track.stop();
    return room.localParticipant.unpublishTrack(track, false).catch(() => undefined);
  }

  async function setSource(source: CallInput, enabled: boolean) {
    if (disposed) return false;
    const request = ++requests[source];
    if (!enabled) {
      const track = tracks[source] ?? pendingTracks[source];
      delete tracks[source];
      delete pendingTracks[source];
      if (track) void unpublish(track);
      publish();
      return true;
    }
    if (room.state !== ConnectionState.Connected || source === 'camera' && display || !navigator.mediaDevices?.getUserMedia) return false;
    if (tracks[source]) return true;
    const settings = inputSettings[source];
    const device = selected[source] ? { deviceId: { exact: selected[source] } } : true;
    const current = () => !disposed && requests[source] === request && room.state === ConnectionState.Connected;
    let candidate: MediaStreamTrack | undefined;
    try {
      // Start acquisition while still in the microphone or camera button's user gesture.
      const stream = await navigator.mediaDevices.getUserMedia(source === 'microphone'
        ? { audio: device, video: false } : { audio: false, video: device });
      candidate = (source === 'microphone' ? stream.getAudioTracks() : stream.getVideoTracks())[0];
      for (const track of stream.getTracks()) if (track !== candidate) track.stop();
      if (!current() || !candidate) {
        candidate?.stop();
        return false;
      }
      pendingTracks[source] = candidate;
      await room.localParticipant.publishTrack(candidate, { source: settings.source });
      if (!current() || candidate.readyState !== 'live') {
        void unpublish(candidate);
        return false;
      }
      tracks[source] = candidate;
      const installed = candidate;
      installed.addEventListener('ended', () => {
        if (tracks[source] === installed) void setSource(source, false);
      }, { once: true });
      publish();
      void refreshDevices();
      return true;
    } catch (error) {
      if (candidate) void unpublish(candidate);
      if (current()) options.onError(error instanceof DOMException && error.name === 'NotAllowedError'
        ? settings.refused : settings.failed);
      return false;
    } finally {
      if (pendingTracks[source] === candidate) delete pendingTracks[source];
    }
  }

  function sendDisplay(attempt: DisplayAttempt, active: boolean) {
    return options.onDisplayRequest({ callId: attempt.callId, requestId: attempt.requestId, active });
  }

  function finishDisplay(attempt: DisplayAttempt, notify: boolean, message?: string) {
    if (display !== attempt) return;
    display = undefined;
    window.clearTimeout(attempt.timer);
    const { track, onEnded, phase } = attempt;
    if (track) {
      if (onEnded) track.removeEventListener('ended', onEnded);
      if (phase === 'publishing' || phase === 'sharing') void unpublish(track);
      else track.stop();
    }
    if (notify && phase !== 'selecting') sendDisplay(attempt, false);
    publish();
    if (message) options.onError(message);
  }

  function currentDisplay(attempt: DisplayAttempt) {
    return display === attempt && displayReady() && roster?.callId === attempt.callId && roster.selfPeerId === attempt.selfPeerId
      && (!roster.screenPeerId || roster.screenPeerId === attempt.selfPeerId);
  }

  function maybePublishDisplay() {
    const attempt = display;
    if (!attempt || attempt.phase !== 'waiting' || !screenPermission()) return;
    const track = attempt.track;
    const expired = () => performance.now() >= (attempt.deadline ?? 0);
    const eligible = () => currentDisplay(attempt) && track?.readyState === 'live' && screenPermission()
      && !expired();
    if (!track || !eligible()) return finishDisplay(attempt, true, expired() ? displayTimeoutMessage : undefined);
    if (!attempt.cameraStopped) {
      attempt.cameraStopped = true;
      void setSource('camera', false);
    }
    if (!attempt.granted) return;
    attempt.phase = 'publishing';
    if (!eligible()) return finishDisplay(attempt, true, expired() ? displayTimeoutMessage : undefined);
    void (async () => {
      try {
        await room.localParticipant.publishTrack(track, { source: Track.Source.ScreenShare });
        if (!eligible()) {
          if (display === attempt) finishDisplay(attempt, true, expired() ? displayTimeoutMessage : undefined);
          else void unpublish(track);
          return;
        }
        window.clearTimeout(attempt.timer);
        attempt.phase = 'sharing';
        publish();
      } catch {
        finishDisplay(attempt, true, t('Impossible de publier le partage d’écran.'));
      }
    })();
  }

  function updatePermissions() {
    const attempt = display;
    if (attempt && (attempt.phase === 'publishing' || attempt.phase === 'sharing') && !screenPermission()) {
      finishDisplay(attempt, true);
    } else {
      maybePublishDisplay();
      publish();
    }
  }

  async function chooseDisplay() {
    const call = roster;
    if (!call || !canStartDisplay() || !navigator.mediaDevices?.getDisplayMedia) return false;
    const attempt: DisplayAttempt = { callId: call.callId, selfPeerId: call.selfPeerId, requestId: crypto.randomUUID(),
      phase: 'selecting', granted: false, cameraStopped: false };
    display = attempt;
    publish();
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = stream.getVideoTracks()[0];
      for (const other of stream.getTracks()) if (other !== track) other.stop();
      if (!currentDisplay(attempt) || roster?.screenReserved || track?.readyState !== 'live') {
        track?.stop();
        finishDisplay(attempt, false, roster?.screenReserved ? displayBusyMessage : undefined);
        return false;
      }
      attempt.track = track;
      attempt.onEnded = () => finishDisplay(attempt, true);
      track.addEventListener('ended', attempt.onEnded, { once: true });
      attempt.phase = 'waiting';
      attempt.deadline = performance.now() + displayConfirmationMs;
      attempt.timer = window.setTimeout(() => finishDisplay(attempt, true, displayTimeoutMessage), displayConfirmationMs);
      if (sendDisplay(attempt, true)) return true;
      finishDisplay(attempt, false, t('Le tableau est en cours de reconnexion.'));
    } catch (error) {
      finishDisplay(attempt, false, error instanceof DOMException && error.name === 'NotAllowedError'
        ? t('Autorisation refusée ou annulée pour le partage d’écran.') : t('Impossible d’ouvrir le partage d’écran.'));
    }
    return false;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (display) finishDisplay(display, false);
    for (const track of [...Object.values(tracks), ...Object.values(pendingTracks)]) track.stop();
    room.localParticipant.off(ParticipantEvent.ParticipantPermissionsChanged, updatePermissions);
    room.removeAllListeners();
    void room.dispose().catch(() => {});
    remoteStreams.clear();
    localStream = undefined;
    roster = undefined;
  }

  function disconnect() {
    if (disposed || !connectedOnce) return;
    dispose();
    options.onDisconnect();
  }

  function loseSignal() {
    signalReady = false;
    if (display) disconnect();
    else updateRoom();
  }

  room.localParticipant.on(ParticipantEvent.ParticipantPermissionsChanged, updatePermissions);
  room.on(RoomEvent.ConnectionStateChanged, () => {
    if (display && room.state !== ConnectionState.Connected) loseSignal();
    else updateRoom();
  }).on(RoomEvent.SignalReconnecting, loseSignal)
    .on(RoomEvent.Reconnected, () => { signalReady = true; updateRoom(); })
    .on(RoomEvent.ParticipantConnected, updateRoom).on(RoomEvent.ParticipantDisconnected, publish)
    .on(RoomEvent.TrackPublished, updateRoom).on(RoomEvent.TrackUnpublished, updateRoom)
    .on(RoomEvent.TrackSubscribed, (_track, publication, participant) => {
      if (!disposed && room.state === ConnectionState.Connected && roster?.type === 'call-group-roster'
        && roster.peers.some(peer => peer.peerId === participant.identity)) {
        cameraDelivery.apply(participant.identity, publication);
      }
      publish();
    }).on(RoomEvent.TrackUnsubscribed, publish)
    .on(RoomEvent.TrackMuted, publish).on(RoomEvent.TrackUnmuted, publish)
    .on(RoomEvent.Disconnected, disconnect);

  return {
    async connect(url, token) {
      if (disposed || started || !roster) return false;
      started = true;
      try {
        await room.connect(url, token, { autoSubscribe: false, maxRetries: 0, websocketTimeout: 4_000, peerConnectionTimeout: 6_000 });
        if (disposed) return false;
        connectedOnce = room.state === ConnectionState.Connected;
        signalReady = connectedOnce;
        updateRoom();
        return connectedOnce;
      } catch {
        if (!disposed) options.onError(t('Impossible de se connecter à l’appel de groupe.'));
        return false;
      }
    },
    applyRoster(next) {
      if (disposed || (roster && roster.callId !== next.callId)) return;
      const revoked = roster?.screenPeerId === next.selfPeerId && next.screenPeerId !== next.selfPeerId;
      roster = next;
      cameraDelivery.retain(new Set(next.peers.map(peer => peer.peerId)));
      if (display && (revoked || !currentDisplay(display))) {
        const heldByOther = next.screenPeerId && next.screenPeerId !== next.selfPeerId;
        finishDisplay(display, true, heldByOther ? displayBusyMessage : undefined);
      }
      updateRoom();
    },
    applyTurn() {},
    acceptSignal() {},
    acceptGroupScreenState(message) {
      const attempt = display;
      if (!attempt || attempt.callId !== message.callId || attempt.requestId !== message.requestId || attempt.phase === 'selecting') return false;
      if (!message.active) finishDisplay(attempt, false);
      else {
        attempt.granted = true;
        maybePublishDisplay();
      }
      return true;
    },
    refreshDevices,
    setMicrophone: enabled => setSource('microphone', enabled),
    setCamera: enabled => setSource('camera', enabled),
    setRemoteCameraVisible(peerId, visible) {
      if (disposed || roster?.type !== 'call-group-roster' || roster.selfPeerId === peerId
        || !roster.peers.some(peer => peer.peerId === peerId) || !cameraDelivery.set(peerId, visible)) return;
      if (room.state === ConnectionState.Connected) {
        const camera = room.remoteParticipants.get(peerId)?.getTrackPublication(Track.Source.Camera);
        if (camera) cameraDelivery.apply(peerId, camera);
      }
    },
    async selectDevice(source, id) {
      if (disposed || (id && !devices[source].some(device => device.id === id))) return false;
      if (tracks[source] || pendingTracks[source]) {
        options.onError(t('Coupez ce périphérique avant d’en sélectionner un autre.'));
        return false;
      }
      selected[source] = id;
      publish();
      return true;
    },
    chooseDisplay,
    stopDisplay() { if (display) finishDisplay(display, true); },
    dispose,
  };
}
