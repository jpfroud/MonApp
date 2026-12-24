import { t } from './i18n/text.ts';
export interface CallPeer {
  peerId: string;
  name: string;
}

export interface CallTurnCredentials {
  urls: string[];
  username: string;
  credential: string;
}

export interface CallRoster {
  type: 'call-roster' | 'call-group-roster';
  callId: string;
  selfPeerId: string;
  hostPeerId: string;
  peers: CallPeer[];
  screenPeerId: string | null;
  screenSharingAvailable?: boolean;
  screenReserved?: boolean;
  leaseStamp: number;
  turn?: CallTurnCredentials;
}

interface CallDescription {
  type: 'offer' | 'answer';
  sdp: string;
}

interface CallCandidate {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  usernameFragment: string | null;
}

type CallSignalPayload = { description: CallDescription; candidate?: never } | { candidate: CallCandidate; description?: never };
export type CallSignal = { type: 'call-signal'; callId: string; from: string } & CallSignalPayload;
export type OutgoingCallSignal = { type: 'call-signal'; callId: string; to: string } & CallSignalPayload;
export type GroupScreenRequest = { callId: string; requestId: string; active: boolean };

export type CallInput = 'microphone' | 'camera';
export type CallDevice = { id: string; label: string };

export interface BoardCallMediaState {
  microphone: boolean;
  camera: boolean;
  display: 'off' | 'pending' | 'sharing';
  groupDisplayReady?: boolean;
  groupDisplayCanStart?: boolean;
  localMedia: MediaStream | null;
  devices: Record<CallInput | 'output', CallDevice[]>;
  selected: Record<CallInput, string>;
  outputInventoryKnown: boolean;
  peers: (CallPeer & {
    stream: MediaStream | null;
    status: RTCPeerConnectionState;
    hasAudio: boolean;
    hasVideo: boolean;
    hasScreen?: boolean;
  })[];
}

interface CallMediaOptions {
  onSignal: (signal: OutgoingCallSignal) => void;
  onChange: (state: BoardCallMediaState) => void;
  onError: (message: string) => void;
  onDisplayEnded?: () => void;
}

export interface BoardCallMedia {
  applyRoster: (roster: CallRoster) => void;
  applyTurn: (turn: CallTurnCredentials) => void;
  acceptSignal: (signal: CallSignal) => void;
  acceptGroupScreenState?: (state: GroupScreenRequest) => boolean;
  setMicrophone: (enabled: boolean) => Promise<boolean>;
  setCamera: (enabled: boolean) => Promise<boolean>;
  setRemoteCameraVisible?: (peerId: string, visible: boolean) => void;
  selectDevice: (source: CallInput, id: string) => Promise<boolean>;
  refreshDevices: () => Promise<void>;
  chooseDisplay: () => Promise<boolean>;
  stopDisplay: () => void;
  dispose: () => void;
}

type Source = CallInput | 'display';
type TrackKind = 'audio' | 'video';
type PeerLink = {
  peer: CallPeer;
  connection: RTCPeerConnection;
  offerer: boolean;
  closed: boolean;
  failed: boolean;
  queue: Promise<void>;
  pending: number;
  audio?: RTCRtpSender;
  video?: RTCRtpSender;
  stream: MediaStream;
  remoteDescription: boolean;
  sentDescription: boolean;
  remoteIce: CallCandidate[];
  localIce: CallCandidate[];
};

const iceLimit = 48;
const pendingLimit = 96;
const displayGrantTimeout = 10_000;
const inputSources = ['microphone', 'camera'] as const;
const deviceKinds = { microphone: 'audioinput', camera: 'videoinput', output: 'audiooutput' } as const;
const deviceNames = { microphone: t('Microphone'), camera: t('Caméra'), output: t('Sortie audio') };

const captureFailures = {
  microphone: {
    refused: t('Autorisation refusée ou annulée pour le microphone.'),
    missing: t('Aucun appareil disponible pour le microphone.'),
    failed: t('Impossible d’activer le microphone.'),
    unsent: t('Impossible de transmettre le microphone.'),
    gone: t('Le périphérique choisi pour le microphone est indisponible.'),
    unchanged: t('Impossible de changer le périphérique pour le microphone.'),
    unsupported: t('Le navigateur ne permet pas d’activer le microphone ici.'),
  },
  camera: {
    refused: t('Autorisation refusée ou annulée pour la caméra.'),
    missing: t('Aucun appareil disponible pour la caméra.'),
    failed: t('Impossible d’activer la caméra.'),
    unsent: t('Impossible de transmettre la caméra.'),
    gone: t('Le périphérique choisi pour la caméra est indisponible.'),
    unchanged: t('Impossible de changer le périphérique pour la caméra.'),
    unsupported: t('Le navigateur ne permet pas d’activer la caméra ici.'),
  },
  display: {
    refused: t('Autorisation refusée ou annulée pour le partage d’écran.'),
    missing: t('Aucun appareil disponible pour le partage d’écran.'),
    failed: t('Impossible d’activer le partage d’écran.'),
    unsent: t('Impossible de transmettre le partage d’écran.'),
  },
};

function captureError(source: Source, error: unknown) {
  const { refused, missing, failed } = captureFailures[source];
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return refused;
    if (error.name === 'NotFoundError') return missing;
  }
  return failed;
}

function matchesMediaSlots(sdp: string) {
  const lines = sdp.match(/^m=\S+/gmu);
  return lines?.length === 2 && lines.includes('m=audio') && lines.includes('m=video');
}

function mediaSupported() {
  return globalThis.isSecureContext && typeof RTCPeerConnection === 'function' && typeof MediaStream === 'function';
}

export function createBoardCallMedia(options: CallMediaOptions): BoardCallMedia {
  const links = new Map<string, PeerLink>();
  const tracks: Partial<Record<Source, MediaStreamTrack>> = {};
  const replacing: Partial<Record<CallInput, MediaStreamTrack>> = {};
  const requests = { microphone: 0, camera: 0, display: 0 };
  const pendingDevices = new Set<Source>();
  const selected: Record<CallInput, string> = { microphone: '', camera: '' };
  let devices: BoardCallMediaState['devices'] = { microphone: [], camera: [], output: [] };
  let outputInventoryKnown = false;
  let deviceListRequest = 0;
  let roster: CallRoster | undefined;
  let turn: CallTurnCredentials | undefined;
  let display: BoardCallMediaState['display'] = 'off';
  let displayTimer: ReturnType<typeof setTimeout> | undefined;
  let localMedia: MediaStream | null = null;
  let disposed = false;
  let unsupportedReported = false;

  function publish() {
    if (disposed) return;
    const video = display === 'sharing' ? tracks.display : tracks.camera;
    const activeTracks = [tracks.microphone, video].filter(track => track !== undefined);
    const currentTracks = localMedia?.getTracks() ?? [];
    if (activeTracks.length !== currentTracks.length || activeTracks.some(track => !currentTracks.includes(track))) {
      localMedia = activeTracks.length ? new MediaStream(activeTracks) : null;
    }
    options.onChange({
      microphone: Boolean(tracks.microphone), camera: Boolean(tracks.camera), display, localMedia,
      devices, selected: { ...selected }, outputInventoryKnown,
      peers: [...links.values()].map(link => {
        const remoteTracks = link.stream.getTracks();
        const live = (kind: TrackKind) => remoteTracks.some(track => track.kind === kind && track.readyState === 'live' && !track.muted);
        return {
          ...link.peer, stream: !link.closed && remoteTracks.length ? link.stream : null,
          status: link.failed ? 'failed' : link.connection.connectionState,
          hasAudio: !link.closed && live('audio'), hasVideo: !link.closed && live('video'),
        };
      }),
    });
  }

  function closeLink(link: PeerLink) {
    if (link.closed) return;
    link.closed = true;
    link.connection.ontrack = null;
    link.connection.onicecandidate = null;
    link.connection.onconnectionstatechange = null;
    link.remoteIce.length = 0;
    link.localIce.length = 0;
    for (const track of link.stream.getTracks()) {
      track.onmute = track.onunmute = track.onended = null;
      track.stop();
      link.stream.removeTrack(track);
    }
    link.connection.close();
  }

  function failLink(link: PeerLink) {
    if (link.closed || disposed) return;
    link.failed = true;
    closeLink(link);
    publish();
    options.onError(t('La connexion média avec {name} a échoué.', { name: link.peer.name }));
  }

  function schedule(link: PeerLink, task: () => Promise<void>) {
    if (link.closed || disposed) return Promise.resolve();
    if (link.pending >= pendingLimit) {
      failLink(link);
      return Promise.resolve();
    }
    link.pending++;
    link.queue = link.queue.then(async () => {
      try {
        if (!link.closed && !disposed) await task();
      } catch { failLink(link); }
      finally { link.pending--; }
    });
    return link.queue;
  }

  function send(link: PeerLink, payload: CallSignalPayload) {
    if (!roster || link.closed || disposed) return;
    options.onSignal({ type: 'call-signal', callId: roster.callId, to: link.peer.peerId, ...payload });
  }

  function sendDescription(link: PeerLink, type: CallDescription['type']) {
    const sdp = link.connection.localDescription?.sdp;
    if (!sdp || !matchesMediaSlots(sdp)) throw new Error('Invalid local description'); // hors traduction : erreur interne, jamais affichée
    send(link, { description: { type, sdp } });
    link.sentDescription = true;
    for (const candidate of link.localIce.splice(0)) send(link, { candidate });
  }

  function invalidateCapture(source: Source) {
    requests[source]++;
    pendingDevices.delete(source);
    if (source !== 'display') {
      replacing[source]?.stop();
      delete replacing[source];
    }
  }

  function releaseSource(source: Source) {
    invalidateCapture(source);
    const track = tracks[source];
    delete tracks[source];
    if (track) {
      track.onended = null;
      track.stop();
    }
    if (source === 'display') {
      clearTimeout(displayTimer);
      displayTimer = undefined;
      display = 'off';
    }
    return track;
  }

  function endSource(source: Source, notify = false) {
    const track = releaseSource(source);
    if (disposed) return;
    if (track) refreshSenders(source === 'microphone' ? 'audio' : 'video');
    publish();
    if (notify && source === 'display') options.onDisplayEnded?.();
  }

  function outputSource(kind: TrackKind): Source {
    return kind === 'audio' ? 'microphone' : display === 'sharing' ? 'display' : 'camera';
  }

  async function applyTrack(link: PeerLink, kind: TrackKind) {
    const sender = link[kind];
    const source = outputSource(kind);
    const track = tracks[source] ?? null;
    if (!sender || sender.track === track) return;
    try { await sender.replaceTrack(track); }
    catch (error) {
      if (link.closed || disposed || source !== outputSource(kind) || track !== (tracks[source] ?? null)) return;
      if (!track) throw error;
      endSource(source, true);
      options.onError(captureFailures[source].unsent);
    }
  }

  function refreshSenders(kind: TrackKind) {
    for (const link of links.values()) schedule(link, () => applyTrack(link, kind));
  }

  async function refreshDevices() {
    const hardware = navigator.mediaDevices;
    if (!roster || disposed || typeof hardware?.enumerateDevices !== 'function') return;
    const request = ++deviceListRequest;
    let available: MediaDeviceInfo[];
    try { available = await hardware.enumerateDevices(); }
    catch { return; }
    if (disposed || request !== deviceListRequest) return;

    function listed(source: keyof typeof deviceKinds) {
      const byId = new Map<string, CallDevice>();
      for (const device of available) {
        if (device.kind !== deviceKinds[source] || !device.deviceId || device.deviceId === 'default' || byId.has(device.deviceId)) continue;
        const label = device.label.trim() || `${deviceNames[source]} ${byId.size + 1}`;
        byId.set(device.deviceId, { id: device.deviceId, label });
      }
      return [...byId.values()];
    }

    devices = { microphone: listed('microphone'), camera: listed('camera'), output: listed('output') };
    outputInventoryKnown = !available.some(device => device.kind === 'audiooutput' && !device.deviceId);
    for (const source of inputSources) {
      const hidden = available.some(device => device.kind === deviceKinds[source] && !device.deviceId);
      if (selected[source] && !hidden && !devices[source].some(device => device.id === selected[source])) {
        selected[source] = '';
        endSource(source);
        options.onError(captureFailures[source].gone);
      }
    }
    publish();
  }

  function applyTurn(next: CallTurnCredentials) {
    if (disposed || next.username === turn?.username) return;
    turn = next;
    for (const link of links.values()) {
      if (link.closed) continue;
      try { link.connection.setConfiguration({ ...link.connection.getConfiguration(), iceServers: [next] }); }
      catch { options.onError(t('Le relais média est indisponible.')); }
    }
  }

  function createLink(peer: CallPeer, offerer: boolean) {
    const connection = new RTCPeerConnection({ iceServers: turn ? [turn] : [], bundlePolicy: 'max-bundle' });
    const link: PeerLink = {
      peer, connection, offerer, closed: false, failed: false, queue: Promise.resolve(), pending: 0,
      stream: new MediaStream(), remoteDescription: false, sentDescription: false, remoteIce: [], localIce: [],
    };
    links.set(peer.peerId, link);
    connection.ontrack = ({ track }) => {
      if (link.closed) return;
      link.stream.addTrack(track);
      track.onmute = track.onunmute = track.onended = publish;
      publish();
    };
    connection.onicecandidate = ({ candidate }) => {
      if (link.closed || !candidate?.candidate || (candidate.sdpMid === null && candidate.sdpMLineIndex === null)) return;
      const canonical: CallCandidate = {
        candidate: candidate.candidate, sdpMid: candidate.sdpMid, sdpMLineIndex: candidate.sdpMLineIndex,
        usernameFragment: candidate.usernameFragment ?? null,
      };
      if (link.sentDescription) {
        try { send(link, { candidate: canonical }); }
        catch { failLink(link); }
      }
      else if (link.localIce.length < iceLimit) link.localIce.push(canonical);
      else failLink(link);
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'failed') failLink(link);
      else publish();
    };
    if (offerer) schedule(link, async () => {
      // A single initial offerer owns both slots; source changes only replace tracks within those slots.
      link.audio = connection.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      link.video = connection.addTransceiver('video', { direction: 'sendrecv' }).sender;
      await Promise.all([applyTrack(link, 'audio'), applyTrack(link, 'video')]);
      if (link.closed) return;
      await connection.setLocalDescription(await connection.createOffer());
      sendDescription(link, 'offer');
    });
  }

  function applyRoster(update: CallRoster) {
    if (disposed || (roster && (roster.callId !== update.callId || roster.selfPeerId !== update.selfPeerId))) return;
    const previouslySharing = roster?.screenPeerId === update.selfPeerId;
    roster = update;
    if (update.turn) applyTurn(update.turn);
    const next = new Map(update.peers.filter(peer => peer.peerId !== update.selfPeerId).map(peer => [peer.peerId, peer]));
    for (const [id, link] of links) {
      if (!next.has(id)) {
        closeLink(link);
        links.delete(id);
      }
    }
    if (!mediaSupported()) {
      if (!unsupportedReported) options.onError(t('Les appels requièrent un navigateur compatible et une connexion sécurisée.'));
      unsupportedReported = true;
      return;
    }
    for (const peer of next.values()) {
      const link = links.get(peer.peerId);
      if (link) link.peer = peer;
      else {
        try { createLink(peer, update.selfPeerId < peer.peerId); }
        catch { options.onError(t('La connexion média avec {name} est indisponible.', { name: peer.name })); }
      }
    }
    if (update.screenPeerId === update.selfPeerId && display === 'pending' && tracks.display) {
      clearTimeout(displayTimer);
      displayTimer = undefined;
      display = 'sharing';
      releaseSource('camera');
      refreshSenders('video');
    } else if ((display === 'sharing' && update.screenPeerId !== update.selfPeerId)
      || (display === 'pending' && update.screenPeerId && update.screenPeerId !== update.selfPeerId)) {
      endSource('display');
    } else if (display === 'off' && update.screenPeerId === update.selfPeerId && !previouslySharing) {
      options.onDisplayEnded?.();
    }
    publish();
  }

  function acceptSignal(signal: CallSignal) {
    if (signal.callId !== roster?.callId) return;
    const link = links.get(signal.from);
    if (!link) return;
    schedule(link, async () => {
      const connection = link.connection;
      if (signal.candidate) {
        if (link.remoteDescription) await connection.addIceCandidate(signal.candidate);
        else if (link.remoteIce.length < iceLimit) link.remoteIce.push(signal.candidate);
        else failLink(link);
        return;
      }
      const description = signal.description;
      if (link.remoteDescription || description.type !== (link.offerer ? 'answer' : 'offer')) return;
      if (!matchesMediaSlots(description.sdp)) return failLink(link);
      await connection.setRemoteDescription(description);
      if (link.closed) return;
      link.remoteDescription = true;
      for (const candidate of link.remoteIce.splice(0)) {
        if (link.closed) return;
        await connection.addIceCandidate(candidate);
      }
      if (link.offerer || link.closed) return;
      for (const transceiver of connection.getTransceivers()) {
        const kind = transceiver.receiver.track.kind as TrackKind;
        transceiver.direction = 'sendrecv';
        link[kind] = transceiver.sender;
      }
      await Promise.all([applyTrack(link, 'audio'), applyTrack(link, 'video')]);
      if (link.closed) return;
      await connection.setLocalDescription(await connection.createAnswer());
      sendDescription(link, 'answer');
    });
  }

  function takeTrack(source: Source, stream: MediaStream, kind: TrackKind, request: number) {
    const track = stream.getTracks().find(item => item.kind === kind && item.readyState === 'live');
    if (!track || disposed || requests[source] !== request) {
      for (const item of stream.getTracks()) item.stop();
      return;
    }
    for (const item of stream.getTracks()) if (item !== track) item.stop();
    return track;
  }

  function installTrack(source: Source, track: MediaStreamTrack) {
    const previous = tracks[source];
    tracks[source] = track;
    track.onended = () => {
      if (tracks[source] !== track) return;
      endSource(source, true);
      if (source !== 'display') void refreshDevices();
    };
    if (previous && previous !== track) {
      previous.onended = null;
      previous.stop();
    }
  }

  function inputConstraints(source: CallInput, id: string): MediaStreamConstraints {
    const device = id ? { deviceId: { exact: id } } : {};
    return source === 'microphone'
      ? { audio: { ...device, echoCancellation: true, noiseSuppression: true } }
      : { video: { ...device, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } } };
  }

  async function switchSenders(source: CallInput, kind: TrackKind, track: MediaStreamTrack, id: string, isCurrent: () => boolean) {
    let decide!: () => void;
    const decision = new Promise<void>(resolve => { decide = resolve; });
    const jobs = [...links.values()].map(link => {
      let report!: (accepted: boolean) => void;
      const prepared = new Promise<boolean>(resolve => { report = resolve; });
      const done = schedule(link, async () => {
        const sender = link[kind];
        if (!sender || !isCurrent()) return report(true);
        let accepted = false;
        try {
          await sender.replaceTrack(track);
          accepted = true;
        } catch { /* The other senders must roll back if this one kept the old track. */ }
        report(accepted || link.closed);
        if (!accepted) return;

        // Keep this sender's queue behind the decision so ordinary updates cannot
        // restore the previous track before every live sender has accepted.
        await decision;
        if (!link.closed && !disposed && tracks[source] !== track) {
          await sender.replaceTrack(tracks[outputSource(kind)] ?? null);
        }
      });
      void done.then(() => report(true));
      return { prepared, done };
    });

    let committed = false;
    try {
      const results = await Promise.all(jobs.map(job => job.prepared));
      if (isCurrent() && track.readyState === 'live' && results.every(Boolean)) {
        selected[source] = id;
        delete replacing[source];
        track.enabled = true;
        installTrack(source, track);
        committed = true;
        publish();
      } else {
        track.stop();
        if (isCurrent()) options.onError(captureFailures[source].unchanged);
      }
    } finally { decide(); }
    await Promise.all(jobs.map(job => job.done));
    if (committed && !disposed && tracks[source] === track) refreshSenders(kind);
    return committed;
  }

  async function captureDevice(source: CallInput, id: string, previous?: MediaStreamTrack) {
    if (pendingDevices.has(source) || (source === 'camera' && display !== 'off')) return false;
    if (!mediaSupported() || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      options.onError(captureFailures[source].unsupported);
      return false;
    }
    const request = ++requests[source];
    pendingDevices.add(source);
    const kind = source === 'microphone' ? 'audio' : 'video';
    const isCurrent = () => !disposed && requests[source] === request && tracks[source] === previous
      && (source !== 'camera' || display === 'off');
    let candidate: MediaStreamTrack | undefined;
    try {
      const stream = await navigator.mediaDevices.getUserMedia(inputConstraints(source, id));
      candidate = takeTrack(source, stream, kind, request);
      if (!candidate || !isCurrent()) {
        candidate?.stop();
        return false;
      }
      if (previous) {
        candidate.enabled = false;
        replacing[source] = candidate;
        if (!await switchSenders(source, kind, candidate, id, isCurrent)) return false;
      } else {
        installTrack(source, candidate);
        refreshSenders(kind);
        publish();
      }
      void refreshDevices();
      return true;
    } catch (error) {
      if (tracks[source] !== candidate) candidate?.stop();
      if (isCurrent()) options.onError(captureError(source, error));
      return false;
    } finally {
      if (replacing[source] === candidate) delete replacing[source];
      if (requests[source] === request) pendingDevices.delete(source);
    }
  }

  async function setDevice(source: CallInput, enabled: boolean) {
    if (disposed || !roster) return false;
    if (!enabled) {
      endSource(source);
      return true;
    }
    if (tracks[source]) return true;
    return captureDevice(source, selected[source]);
  }

  async function selectDevice(source: CallInput, id: string) {
    if (disposed || !roster || pendingDevices.has(source) || (source === 'camera' && display === 'pending')) return false;
    if (id === selected[source]) return true;
    if (id && !devices[source].some(device => device.id === id)) return false;
    const previous = tracks[source];
    if (previous) return captureDevice(source, id, previous);
    selected[source] = id;
    publish();
    return true;
  }

  async function chooseDisplay() {
    if (disposed || !roster || display !== 'off' || roster.screenPeerId !== null) return false;
    if (!mediaSupported() || typeof navigator.mediaDevices?.getDisplayMedia !== 'function') {
      options.onError(t('Le partage d’écran est indisponible dans ce navigateur.'));
      return false;
    }
    const request = ++requests.display;
    invalidateCapture('camera');
    display = 'pending';
    publish();
    try {
      // The browser picker must begin within the caller's user activation.
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = takeTrack('display', stream, 'video', request);
      if (!track) {
        if (!disposed && requests.display === request) endSource('display');
        return false;
      }
      installTrack('display', track);
      await track.applyConstraints({ width: { max: 1280 }, height: { max: 720 }, frameRate: { max: 15 } }).catch(() => {});
      if (disposed || requests.display !== request) return false;
      displayTimer = setTimeout(() => {
        if (display !== 'pending' || requests.display !== request) return;
        endSource('display', true);
        options.onError(t('Le tableau n’a pas confirmé le partage d’écran.'));
      }, displayGrantTimeout);
      return true;
    } catch (error) {
      if (!disposed && requests.display === request) {
        endSource('display');
        options.onError(captureError('display', error));
      }
      return false;
    }
  }

  return {
    applyRoster, applyTurn, acceptSignal, chooseDisplay, refreshDevices, selectDevice,
    setMicrophone: enabled => setDevice('microphone', enabled),
    setCamera: enabled => setDevice('camera', enabled),
    stopDisplay: () => endSource('display'),
    dispose() {
      if (disposed) return;
      disposed = true;
      releaseSource('display');
      releaseSource('camera');
      releaseSource('microphone');
      selected.microphone = selected.camera = '';
      devices = { microphone: [], camera: [], output: [] };
      localMedia = null;
      for (const link of links.values()) closeLink(link);
      links.clear();
      roster = undefined;
    },
  };
}
