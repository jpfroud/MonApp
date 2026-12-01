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
  type: 'call-roster';
  callId: string;
  selfPeerId: string;
  hostPeerId: string;
  peers: CallPeer[];
  screenPeerId: string | null;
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

export interface BoardCallMediaState {
  microphone: boolean;
  camera: boolean;
  display: 'off' | 'pending' | 'sharing';
  localMedia: MediaStream | null;
  peers: (CallPeer & {
    stream: MediaStream | null;
    status: RTCPeerConnectionState;
    hasAudio: boolean;
    hasVideo: boolean;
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
  setMicrophone: (enabled: boolean) => Promise<boolean>;
  setCamera: (enabled: boolean) => Promise<boolean>;
  chooseDisplay: () => Promise<boolean>;
  stopDisplay: () => void;
  dispose: () => void;
}

type Source = 'microphone' | 'camera' | 'display';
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
const sourceName = { microphone: 'le microphone', camera: 'la caméra', display: 'le partage d’écran' };

function captureError(source: Source, error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return `Autorisation refusée ou annulée pour ${sourceName[source]}.`;
    if (error.name === 'NotFoundError') return `Aucun appareil disponible pour ${sourceName[source]}.`;
  }
  return `Impossible d’activer ${sourceName[source]}.`;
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
  const requests = { microphone: 0, camera: 0, display: 0 };
  const pendingDevices = new Set<Source>();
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
    options.onError(`La connexion média avec ${link.peer.name} a échoué.`);
  }

  function schedule(link: PeerLink, task: () => Promise<void>) {
    if (link.closed || disposed) return;
    if (link.pending >= pendingLimit) return failLink(link);
    link.pending++;
    link.queue = link.queue.then(async () => {
      try {
        if (!link.closed && !disposed) await task();
      } catch { failLink(link); }
      finally { link.pending--; }
    });
  }

  function send(link: PeerLink, payload: CallSignalPayload) {
    if (!roster || link.closed || disposed) return;
    options.onSignal({ type: 'call-signal', callId: roster.callId, to: link.peer.peerId, ...payload });
  }

  function sendDescription(link: PeerLink, type: CallDescription['type']) {
    const sdp = link.connection.localDescription?.sdp;
    if (!sdp || !matchesMediaSlots(sdp)) throw new Error('Invalid local description');
    send(link, { description: { type, sdp } });
    link.sentDescription = true;
    for (const candidate of link.localIce.splice(0)) send(link, { candidate });
  }

  function releaseSource(source: Source) {
    requests[source]++;
    pendingDevices.delete(source);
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
      options.onError(`Impossible de transmettre ${sourceName[source]}.`);
    }
  }

  function refreshSenders(kind: TrackKind) {
    for (const link of links.values()) schedule(link, () => applyTrack(link, kind));
  }

  function applyTurn(next: CallTurnCredentials) {
    if (disposed || next.username === turn?.username) return;
    turn = next;
    for (const link of links.values()) {
      if (link.closed) continue;
      try { link.connection.setConfiguration({ ...link.connection.getConfiguration(), iceServers: [next] }); }
      catch { options.onError('Le relais média est indisponible.'); }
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
      if (!unsupportedReported) options.onError('Les appels requièrent un navigateur compatible et une connexion sécurisée.');
      unsupportedReported = true;
      return;
    }
    for (const peer of next.values()) {
      const link = links.get(peer.peerId);
      if (link) link.peer = peer;
      else {
        try { createLink(peer, update.selfPeerId < peer.peerId); }
        catch { options.onError(`La connexion média avec ${peer.name} est indisponible.`); }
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

  function installTrack(source: Source, stream: MediaStream, kind: TrackKind, request: number) {
    const track = stream.getTracks().find(item => item.kind === kind && item.readyState === 'live');
    if (!track || disposed || requests[source] !== request) {
      for (const item of stream.getTracks()) item.stop();
      return false;
    }
    for (const item of stream.getTracks()) if (item !== track) item.stop();
    tracks[source] = track;
    track.onended = () => {
      if (tracks[source] === track) endSource(source, true);
    };
    return true;
  }

  async function setDevice(source: Exclude<Source, 'display'>, enabled: boolean) {
    if (disposed || !roster) return false;
    if (!enabled) {
      endSource(source);
      return true;
    }
    if (tracks[source]) return true;
    if (pendingDevices.has(source)) return false;
    if (source === 'camera' && display !== 'off') return false;
    if (!mediaSupported() || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      options.onError(`Le navigateur ne permet pas d’activer ${sourceName[source]} ici.`);
      return false;
    }
    const request = ++requests[source];
    pendingDevices.add(source);
    const kind = source === 'camera' ? 'video' : 'audio';
    const constraints = kind === 'audio' ? { audio: { echoCancellation: true, noiseSuppression: true } }
      : { video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } } };
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (!installTrack(source, stream, kind, request)) return false;
      refreshSenders(kind);
      publish();
      return true;
    } catch (error) {
      if (!disposed && requests[source] === request) options.onError(captureError(source, error));
      return false;
    } finally {
      if (requests[source] === request) pendingDevices.delete(source);
    }
  }

  async function chooseDisplay() {
    if (disposed || !roster || display !== 'off' || roster.screenPeerId !== null) return false;
    if (!mediaSupported() || typeof navigator.mediaDevices?.getDisplayMedia !== 'function') {
      options.onError('Le partage d’écran est indisponible dans ce navigateur.');
      return false;
    }
    const request = ++requests.display;
    display = 'pending';
    publish();
    try {
      // The browser picker must begin within the caller's user activation.
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      if (!installTrack('display', stream, 'video', request)) {
        if (!disposed && requests.display === request) endSource('display');
        return false;
      }
      await tracks.display?.applyConstraints({ width: { max: 1280 }, height: { max: 720 }, frameRate: { max: 15 } }).catch(() => {});
      if (disposed || requests.display !== request) return false;
      displayTimer = setTimeout(() => {
        if (display !== 'pending' || requests.display !== request) return;
        endSource('display', true);
        options.onError('Le tableau n’a pas confirmé le partage d’écran.');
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
    applyRoster, applyTurn, acceptSignal, chooseDisplay,
    setMicrophone: enabled => setDevice('microphone', enabled),
    setCamera: enabled => setDevice('camera', enabled),
    stopDisplay: () => endSource('display'),
    dispose() {
      if (disposed) return;
      disposed = true;
      releaseSource('display');
      releaseSource('camera');
      releaseSource('microphone');
      localMedia = null;
      for (const link of links.values()) closeLink(link);
      links.clear();
      roster = undefined;
    },
  };
}
