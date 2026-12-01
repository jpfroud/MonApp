import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createBoardCallMedia, type BoardCallMedia, type BoardCallMediaState, type CallRoster } from './boardCallMedia';
import type { BoardCallAction, BoardCallEvent, BoardCallStatus } from './model';
import './board-call.css';

const leaseDuration = 15_000;
const joinDuration = 10_000;
const emptyMedia: BoardCallMediaState = {
  microphone: false, camera: false, display: 'off', localMedia: null, peers: [],
};

interface Props {
  status: BoardCallStatus;
  canStart: boolean;
  connected: boolean;
  observe: (receive: (message: BoardCallEvent) => void) => () => void;
  send: (action: BoardCallAction) => boolean;
  cancelJoin: () => void;
  close: () => void;
}

function CallTile({ name, stream, local, hasVideo, hasAudio, screen, label }: {
  name: string; stream: MediaStream | null; local?: boolean; hasVideo: boolean;
  hasAudio?: boolean; screen?: boolean; label?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [needsPlayback, setNeedsPlayback] = useState(false);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    player.srcObject = stream;
    return () => { player.srcObject = null; };
  }, [stream]);
  useEffect(() => {
    const player = audio.current;
    setNeedsPlayback(false);
    if (!player || !stream || !hasAudio) return;
    let active = true;
    player.srcObject = stream;
    void player.play().catch(() => { if (active) setNeedsPlayback(true); });
    return () => { active = false; player.srcObject = null; };
  }, [hasAudio, stream]);

  return <figure className="board-call-tile" data-screen={screen || undefined}>
    <div className="board-call-media">
      <video ref={video} autoPlay playsInline muted hidden={!hasVideo} aria-label={screen ? `Écran de ${name}` : `Vidéo de ${name}`}/>
      {!hasVideo && <span aria-hidden="true">{Array.from(name.trim())[0]?.toLocaleUpperCase('fr') ?? '•'}</span>}
    </div>
    {!local && <audio ref={audio} />}
    <figcaption><strong title={name}>{name}</strong>{label && <span>{label}</span>}</figcaption>
    {needsPlayback && <button type="button" className="button button-secondary" onClick={() => {
      void audio.current?.play().then(() => setNeedsPlayback(false)).catch(() => {});
    }}>Activer le son de {name}</button>}
  </figure>;
}

export default function BoardCallPanel({ status, canStart, connected, observe, send, cancelJoin, close }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const controller = useRef<BoardCallMedia | null>(null);
  const current = useRef<CallRoster | null>(null);
  const lease = useRef({ timer: 0, deadline: 0, origin: null as number | null });
  const [roster, setRoster] = useState<CallRoster | null>(null);
  const [media, setMedia] = useState(emptyMedia);
  const [joining, setJoining] = useState(false);
  const [capture, setCapture] = useState<'microphone' | 'camera' | 'display' | null>(null);
  const [error, setError] = useState('');
  const [ended, setEnded] = useState('');
  const supported = window.isSecureContext && typeof RTCPeerConnection === 'function' && typeof MediaStream === 'function';

  const dispose = useCallback(() => {
    window.clearTimeout(lease.current.timer);
    lease.current.deadline = 0;
    lease.current.origin = null;
    current.current = null;
    const mediaController = controller.current;
    controller.current = null;
    mediaController?.dispose();
  }, []);

  const reset = useCallback((message = '') => {
    dispose();
    setRoster(null);
    setMedia(emptyMedia);
    setJoining(false);
    setCapture(null);
    setError('');
    setEnded(message);
  }, [dispose]);

  const checkLease = useCallback(() => {
    const active = current.current;
    if (!active) return;
    const remaining = lease.current.deadline - performance.now();
    window.clearTimeout(lease.current.timer);
    if (remaining > 0) {
      lease.current.timer = window.setTimeout(checkLease, remaining);
      return;
    }
    send({ type: 'call-leave', callId: active.callId });
    reset('L’appel a été interrompu. Vous pouvez le rejoindre à nouveau.');
  }, [reset, send]);

  const renewLease = useCallback((stamp: number) => {
    if (!Number.isFinite(stamp) || stamp < 0) return;
    lease.current.origin ??= performance.now() - stamp;
    const deadline = lease.current.origin + stamp + leaseDuration;
    if (deadline <= lease.current.deadline) return;
    lease.current.deadline = deadline;
    checkLease();
  }, [checkLease]);

  useLayoutEffect(() => {
    title.current?.focus();
    return dispose;
  }, [dispose]);

  useLayoutEffect(() => observe(message => {
    switch (message.type) {
      case 'call-roster': {
        if (current.current?.callId !== message.callId) {
          dispose();
          setError('');
          setEnded('');
          controller.current = createBoardCallMedia({
            onSignal: send,
            onChange: setMedia,
            onError: setError,
            onDisplayEnded() {
              if (current.current) send({ type: 'call-screen', callId: current.current.callId, active: false });
            },
          });
        }
        current.current = message;
        controller.current?.applyRoster(message);
        setRoster(message);
        setJoining(false);
        renewLease(message.leaseStamp);
        break;
      }
      case 'call-signal': controller.current?.acceptSignal(message); break;
      case 'call-lease':
        if (message.turn) controller.current?.applyTurn(message.turn);
        renewLease(message.leaseStamp);
        break;
      case 'call-ended': reset('L’appel est terminé.'); break;
      case 'call-error':
        setJoining(false);
        if (message.code.startsWith('call_screen_') && controller.current) {
          controller.current.stopDisplay();
          setCapture(null);
        }
        if (message.code !== 'call_signal_peer_unavailable') setError(message.message);
        break;
    }
  }), [dispose, observe, renewLease, reset, send]);

  useLayoutEffect(() => {
    if (connected && status.available) return;
    if (current.current) reset('L’appel est terminé.');
    else setJoining(false);
  }, [connected, reset, status.available]);

  useEffect(() => {
    if (!joining) return;
    const timer = window.setTimeout(() => {
      if (current.current) return;
      cancelJoin();
      setJoining(false);
      setError('La connexion à l’appel a expiré. Réessayez.');
    }, joinDuration);
    return () => window.clearTimeout(timer);
  }, [cancelJoin, joining]);

  useEffect(() => {
    document.addEventListener('visibilitychange', checkLease);
    window.addEventListener('focus', checkLease);
    return () => {
      document.removeEventListener('visibilitychange', checkLease);
      window.removeEventListener('focus', checkLease);
    };
  }, [checkLease]);

  function join() {
    if (!connected || !supported || !status.available || joining) return;
    setError('');
    setEnded('');
    if (send({ type: status.active ? 'call-join' : 'call-start' })) setJoining(true);
    else setError('Le tableau est en cours de reconnexion.');
  }

  function setSource(source: 'microphone' | 'camera') {
    const active = controller.current;
    if (!active || capture) return;
    setError('');
    setCapture(source);
    const update = source === 'microphone' ? active.setMicrophone(!media.microphone) : active.setCamera(!media.camera);
    void update.finally(() => { if (controller.current === active) setCapture(null); });
  }

  function shareScreen() {
    const active = controller.current;
    const call = current.current;
    if (!active || !call || capture) return;
    setError('');
    if (media.display !== 'off') {
      active.stopDisplay();
      send({ type: 'call-screen', callId: call.callId, active: false });
      return;
    }
    const chosen = active.chooseDisplay();
    setCapture('display');
    void chosen.then(selected => {
      if (controller.current !== active) return;
      setCapture(null);
      if (selected && !send({ type: 'call-screen', callId: call.callId, active: true })) active.stopDisplay();
    });
  }

  const screenBusy = Boolean(roster?.screenPeerId && roster.screenPeerId !== roster.selfPeerId);
  const host = roster?.selfPeerId === roster?.hostPeerId;
  return <section className="board-call-panel" aria-labelledby="board-call-title">
    <header>
      <h2 id="board-call-title" ref={title} tabIndex={-1}>Appel du tableau</h2>
      <button type="button" className="icon-button" aria-label={roster ? 'Quitter et fermer l’appel' : 'Fermer l’appel'} onClick={close}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </header>
    {error && <p className="board-call-notice" role="alert">{error}</p>}
    {ended && <p className="board-call-notice" role="status">{ended}</p>}
    {!roster ? <div className="board-call-lobby">
      {!supported ? <p>L’appel nécessite un navigateur compatible et une connexion sécurisée.</p>
        : !status.available ? <p>L’appel est indisponible pendant un atelier privé.</p>
          : !status.active && !canStart ? <p>Un propriétaire ou un éditeur peut ouvrir un appel.</p>
            : <><p>Jusqu’à quatre membres du tableau peuvent se parler. Le micro et la caméra restent coupés jusqu’à leur activation.</p>
              <button type="button" className="button button-primary" disabled={!connected || joining} onClick={join}>
                {joining ? 'Connexion à l’appel…' : status.active ? 'Rejoindre l’appel' : 'Ouvrir un appel'}
              </button></>}
    </div> : <>
      <div className="board-call-tiles">
        <CallTile name="Vous" stream={media.localMedia} local hasVideo={media.camera || media.display === 'sharing'}
          screen={media.display === 'sharing'} label={media.display === 'sharing' ? 'Écran partagé' : host ? 'Hôte' : undefined}/>
        {media.peers.map(peer => <CallTile key={peer.peerId} name={peer.name} stream={peer.stream} hasAudio={peer.hasAudio} hasVideo={peer.hasVideo}
          screen={roster.screenPeerId === peer.peerId} label={roster.screenPeerId === peer.peerId ? 'Écran partagé' :
            peer.status === 'connected' ? peer.peerId === roster.hostPeerId ? 'Hôte' : undefined :
              peer.status === 'failed' || peer.status === 'disconnected' ? 'Connexion interrompue' : 'Connexion en cours'}/>)}
      </div>
      <div className="board-call-controls">
        <button type="button" className="button button-secondary" aria-pressed={media.microphone} disabled={Boolean(capture) || !navigator.mediaDevices?.getUserMedia} onClick={() => setSource('microphone')}>Micro</button>
        <button type="button" className="button button-secondary" aria-pressed={media.camera} disabled={Boolean(capture) || media.display !== 'off' || !navigator.mediaDevices?.getUserMedia} onClick={() => setSource('camera')}>Caméra</button>
        <button type="button" className="button button-secondary" aria-pressed={media.display === 'sharing'} disabled={Boolean(capture) || screenBusy || !navigator.mediaDevices?.getDisplayMedia} onClick={shareScreen}>
          {media.display === 'off' ? 'Partager l’écran' : 'Arrêter le partage'}
        </button>
        <button type="button" className="button board-call-leave" onClick={() => {
          send({ type: 'call-leave', callId: roster.callId });
          reset();
          title.current?.focus();
        }}>Quitter l’appel</button>
      </div>
    </>}
  </section>;
}
