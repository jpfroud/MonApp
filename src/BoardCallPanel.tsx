import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { canRouteCallAudio, callAudioPicker, createCallAudioOutput, type CallAudioOutput } from './boardCallAudioOutput';
import { createBoardCallMedia, type BoardCallMedia, type BoardCallMediaState, type CallDevice, type CallInput, type CallRoster } from './boardCallMedia';
import type { BoardCallAction, BoardCallEvent, BoardCallStatus } from './model';
import './board-call.css';
import { locale, t } from './i18n/text.ts';

const leaseDuration = 15_000;
const joinDuration = 10_000;
const emptyMedia: BoardCallMediaState = {
  microphone: false, camera: false, display: 'off', localMedia: null, peers: [],
  devices: { microphone: [], camera: [], output: [] }, selected: { microphone: '', camera: '' }, outputInventoryKnown: false,
};
type Capture = CallInput | 'display' | 'output';

interface Props {
  status: BoardCallStatus;
  canStart: boolean;
  connected: boolean;
  privateRoundActive: boolean;
  observe: (receive: (message: BoardCallEvent) => void) => () => void;
  send: (action: BoardCallAction) => boolean;
  cancelJoin: () => void;
  close: () => void;
}

function DeviceSelect({ label, devices, selected, disabled, onSelect }: {
  label: string; devices: CallDevice[]; selected: string; disabled: boolean; onSelect: (id: string) => void;
}) {
  return <label>
    <span>{label}</span>
    <select value={selected} disabled={!selected && !devices.length} aria-disabled={disabled || undefined}
      onChange={event => { if (!disabled) onSelect(event.target.value); }}>
      <option value="">{t('Périphérique du système')}</option>
      {selected && !devices.some(device => device.id === selected) && <option value={selected}>{t('Périphérique sélectionné')}</option>}
      {devices.map(device => <option key={device.id} value={device.id}>{device.label}</option>)}
    </select>
  </label>;
}

type ObserveCameraTile = (peerId: string, tile: HTMLDivElement) => () => void;

function CallTile({ name, stream, local, hasVideo, hasAudio, screen, label, output, cameraPeerId, observeCameraTile }: {
  name: string; stream: MediaStream | null; local?: boolean; hasVideo: boolean;
  hasAudio?: boolean; screen?: boolean; label?: string; output?: CallAudioOutput;
  cameraPeerId?: string; observeCameraTile?: ObserveCameraTile;
}) {
  const cameraTile = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [needsPlayback, setNeedsPlayback] = useState(false);
  useEffect(() => {
    if (cameraPeerId && cameraTile.current) return observeCameraTile?.(cameraPeerId, cameraTile.current);
  }, [cameraPeerId, observeCameraTile]);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    player.srcObject = stream;
    return () => { player.srcObject = null; };
  }, [stream]);
  useEffect(() => {
    const player = audio.current;
    if (player) return output?.add(player, () => setNeedsPlayback(true));
  }, [output]);
  useEffect(() => {
    const player = audio.current;
    setNeedsPlayback(false);
    if (!player || !stream || !hasAudio) return;
    let active = true;
    player.srcObject = stream;
    void (async () => {
      if ((!output || await output.prepare(player)) && active) await player.play();
    })().catch(() => { if (active) setNeedsPlayback(true); });
    return () => { active = false; player.srcObject = null; };
  }, [hasAudio, output, stream]);

  return <figure className="board-call-tile" data-screen={screen || undefined}>
    <div ref={cameraTile} className="board-call-media">
      <video ref={video} autoPlay playsInline muted hidden={!hasVideo} aria-label={local ? screen ? t('Écran de Vous') : t('Vidéo de Vous') : screen ? t('Écran de {name}', { name }) : t('Vidéo de {name}', { name })}/>
      {!hasVideo && <span aria-hidden="true">{Array.from(name.trim())[0]?.toLocaleUpperCase(locale) ?? '•'}</span>}
    </div>
    {!local && <audio ref={audio} />}
    <figcaption><strong title={name}>{name}</strong>{label && <span>{label}</span>}</figcaption>
    {needsPlayback && <button type="button" className="button button-secondary" onClick={() => {
      const player = audio.current;
      if (!player) return;
      void (async () => {
        if (output && !await output.prepare(player)) return;
        await player.play();
        if (audio.current === player) setNeedsPlayback(false);
      })().catch(() => {});
    }}>{t('Activer le son de {name}', { name })}</button>}
  </figure>;
}

export default function BoardCallPanel({ status, canStart, connected, privateRoundActive, observe, send, cancelJoin, close }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const controller = useRef<BoardCallMedia | null>(null);
  const current = useRef<CallRoster | null>(null);
  const groupAttempt = useRef<symbol | null>(null);
  const endedAt = useRef(-Infinity);
  const cameraTiles = useRef(new Map<Element, string>());
  const cameraObserver = useRef<IntersectionObserver | null>(null);
  const lease = useRef({ timer: 0, deadline: 0, origin: null as number | null });
  const [audioOutput] = useState(createCallAudioOutput);
  const [selectedOutput, setSelectedOutput] = useState<CallDevice | null>(null);
  const confirmedOutputs = useRef(new Set<string>());
  const pendingCapture = useRef<Capture | null>(null);
  const captureRequest = useRef(0);
  const [roster, setRoster] = useState<CallRoster | null>(null);
  const [media, setMedia] = useState(emptyMedia);
  const [joining, setJoining] = useState(false);
  const [groupReady, setGroupReady] = useState(false);
  const [capture, setCapture] = useState<Capture | null>(null);
  const [error, setError] = useState('');
  const [ended, setEnded] = useState('');
  const supported = window.isSecureContext && typeof RTCPeerConnection === 'function' && typeof MediaStream === 'function';
  const groupCall = roster?.type === 'call-group-roster';
  const mediaReady = !groupCall || groupReady;
  const inCall = roster !== null && mediaReady;
  const groupMedia = groupCall && mediaReady ? controller.current : null;

  const observeCameraTile = useCallback<ObserveCameraTile>((peerId, tile) => {
    cameraTiles.current.set(tile, peerId);
    cameraObserver.current?.observe(tile);
    return () => {
      cameraTiles.current.delete(tile);
      cameraObserver.current?.unobserve(tile);
    };
  }, []);

  useEffect(() => {
    if (!groupMedia?.setRemoteCameraVisible || typeof IntersectionObserver !== 'function') return;
    // The implicit viewport root also clips the video through the scrollable call panel.
    const observer = new IntersectionObserver(entries => {
      if (controller.current !== groupMedia || cameraObserver.current !== observer) return;
      for (const entry of entries) {
        const peerId = cameraTiles.current.get(entry.target);
        if (peerId) groupMedia.setRemoteCameraVisible?.(peerId, entry.isIntersecting);
      }
    });
    cameraObserver.current = observer;
    for (const tile of cameraTiles.current.keys()) observer.observe(tile);
    return () => {
      cameraObserver.current = null;
      observer.disconnect();
    };
  }, [groupMedia]);

  const stopCapture = useCallback((kind?: Capture) => {
    if (kind && kind !== pendingCapture.current) return;
    captureRequest.current++;
    pendingCapture.current = null;
    setCapture(null);
  }, []);

  const dispose = useCallback(() => {
    window.clearTimeout(lease.current.timer);
    lease.current.deadline = 0;
    lease.current.origin = null;
    current.current = null;
    groupAttempt.current = null;
    const mediaController = controller.current;
    controller.current = null;
    mediaController?.dispose();
    captureRequest.current++;
    pendingCapture.current = null;
    audioOutput.reset();
    confirmedOutputs.current.clear();
  }, [audioOutput]);

  const reset = useCallback((message = '') => {
    dispose();
    setRoster(null);
    setMedia(emptyMedia);
    setJoining(false);
    setGroupReady(false);
    setCapture(null);
    setSelectedOutput(null);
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
    reset(t('L’appel a été interrompu. Vous pouvez le rejoindre à nouveau.'));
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
      case 'call-roster':
      case 'call-group-roster': {
        if (current.current?.callId !== message.callId
          || (message.type === 'call-group-roster' && current.current.selfPeerId !== message.selfPeerId)) {
          dispose();
          setCapture(null);
          setSelectedOutput(null);
          setMedia(emptyMedia);
          setGroupReady(false);
          setError('');
          setEnded('');
          if (message.type === 'call-roster') controller.current = createBoardCallMedia({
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
        if (message.type === 'call-roster') setJoining(false);
        renewLease(message.leaseStamp);
        break;
      }
      case 'call-group-media': {
        const active = current.current;
        if (active?.type !== 'call-group-roster' || active.callId !== message.callId || groupAttempt.current) break;
        const address = new URL('/signal', window.location.href);
        address.protocol = 'wss:';
        const attempt = Symbol();
        groupAttempt.current = attempt;
        const stillCurrent = () => groupAttempt.current === attempt && current.current?.type === 'call-group-roster'
          && current.current.callId === active.callId && current.current.selfPeerId === active.selfPeerId;
        const fail = () => {
          if (!stillCurrent()) return;
          send({ type: 'call-leave', callId: active.callId });
          reset(t('La connexion à l’appel a été interrompue.'));
        };
        void (async () => {
          if (window.location.protocol !== 'https:' || message.url !== address.href || message.expiresAt <= Date.now()) return fail();
          const { createBoardGroupCallMedia } = await import('./boardGroupCallMedia');
          if (!stillCurrent()) return;
          if (message.expiresAt <= Date.now()) return fail();
          const mediaController = createBoardGroupCallMedia({ onChange: setMedia, onError: setError, onDisconnect: fail,
            onDisplayRequest: request => stillCurrent() && send({ type: 'call-group-screen', ...request }) });
          controller.current = mediaController;
          mediaController.applyRoster(current.current!);
          const opened = await mediaController.connect(message.url, message.token);
          if (!stillCurrent()) return;
          if (!opened) return fail();
          setGroupReady(true);
          setJoining(false);
        })().catch(fail);
        break;
      }
      case 'call-group-screen-state': controller.current?.acceptGroupScreenState?.(message); break;
      case 'call-signal': controller.current?.acceptSignal(message); break;
      case 'call-lease':
        if (message.turn) controller.current?.applyTurn(message.turn);
        renewLease(message.leaseStamp);
        break;
      case 'call-ended':
        // Déjà quitté : le message affiché dit pourquoi.
        if (!current.current) break;
        endedAt.current = performance.now();
        reset(t('L’appel est terminé.'));
        break;
      case 'call-error': {
        const active = current.current;
        if (message.code.startsWith('call_screen_')) {
          if (active?.type === 'call-group-roster') {
            if (message.requestId && !controller.current?.acceptGroupScreenState?.({
              callId: active.callId, requestId: message.requestId, active: false,
            })) break;
          } else {
            controller.current?.stopDisplay();
            stopCapture('display');
          }
        }
        setJoining(false);
        if (message.code !== 'call_signal_peer_unavailable') setError(message.message);
        break;
      }
    }
  }), [dispose, observe, renewLease, reset, send, stopCapture]);

  useLayoutEffect(() => {
    if (connected && (status.available || status.pending)) return;
    // Quand le tableau change de serveur, la fin de l’appel arrive souvent juste avant la coupure : personne n’a raccroché.
    const cut = !connected && (current.current !== null || performance.now() - endedAt.current < 2000);
    if (cut) reset(t('L’appel a été coupé par une reconnexion au tableau. Vous pouvez le reprendre.'));
    else if (current.current) reset(t('L’appel est terminé.'));
    else setJoining(false);
  }, [connected, reset, status.available, status.pending]);

  useEffect(() => {
    if (!joining) return;
    const timer = window.setTimeout(() => {
      const active = current.current;
      if (active?.type === 'call-roster') return;
      if (active) send({ type: 'call-leave', callId: active.callId });
      else cancelJoin();
      reset(t('La connexion à l’appel a expiré. Réessayez.'));
    }, joinDuration);
    return () => window.clearTimeout(timer);
  }, [cancelJoin, joining, reset, send]);

  useEffect(() => {
    document.addEventListener('visibilitychange', checkLease);
    window.addEventListener('focus', checkLease);
    return () => {
      document.removeEventListener('visibilitychange', checkLease);
      window.removeEventListener('focus', checkLease);
    };
  }, [checkLease]);

  useEffect(() => {
    const hardware = navigator.mediaDevices;
    if (!inCall || !hardware) return;
    function refresh() { void controller.current?.refreshDevices(); }
    refresh();
    hardware.addEventListener('devicechange', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      hardware.removeEventListener('devicechange', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [inCall]);

  const runCapture = useCallback((kind: Capture, perform: (active: BoardCallMedia, isCurrent: () => boolean) => Promise<void>) => {
    const active = controller.current;
    if (!active || pendingCapture.current) return;
    const request = ++captureRequest.current;
    const isCurrent = () => controller.current === active && captureRequest.current === request;
    pendingCapture.current = kind;
    setError('');
    setCapture(kind);
    void perform(active, isCurrent).catch(() => {
      if (isCurrent()) setError(t('Impossible de modifier les périphériques de l’appel.'));
    }).finally(() => {
      if (isCurrent()) stopCapture(kind);
    });
  }, [stopCapture]);

  const applyOutput = useCallback((pick: () => Promise<CallDevice | null>) => {
    runCapture('output', async (active, isCurrent) => {
      try {
        const next = await pick();
        if (!isCurrent()) return;
        const changed = await audioOutput.select(next?.id ?? '');
        if (!isCurrent()) return;
        if (!changed) throw new DOMException('Output switch failed', 'NotAllowedError'); // hors traduction : erreur interne, jamais affichée
        setSelectedOutput(next);
        void active.refreshDevices();
      } catch {
        if (isCurrent()) setError(t('Cette sortie audio est indisponible ou son accès a été refusé.'));
      }
    });
  }, [audioOutput, runCapture]);

  useEffect(() => {
    if (!selectedOutput || !media.outputInventoryKnown) return;
    if (media.devices.output.some(device => device.id === selectedOutput.id)) {
      confirmedOutputs.current.add(selectedOutput.id);
    } else if (!capture && confirmedOutputs.current.delete(selectedOutput.id)) {
      applyOutput(async () => null);
    }
  }, [applyOutput, capture, media.devices.output, media.outputInventoryKnown, selectedOutput]);

  function join() {
    if (!connected || !supported || !status.available || joining) return;
    setError('');
    setEnded('');
    if (send({ type: status.active ? 'call-join' : 'call-start' })) setJoining(true);
    else setError(t('Le tableau est en cours de reconnexion.'));
  }

  function setSource(source: CallInput) {
    const active = controller.current;
    if (!active) return;
    const set = source === 'microphone' ? active.setMicrophone : active.setCamera;
    if (media[source]) {
      stopCapture(source);
      setError('');
      void set(false);
    } else {
      runCapture(source, async () => { await set(true); });
    }
  }

  function selectInput(source: CallInput, id: string) {
    runCapture(source, async active => { await active.selectDevice(source, id); });
  }

  function shareScreen() {
    const active = controller.current;
    const call = current.current;
    if (!active || !call || (call.type === 'call-roster' && pendingCapture.current)) return;
    setError('');
    if (call.type === 'call-group-roster') {
      if (media.display !== 'off') {
        stopCapture('display');
        active.stopDisplay();
      } else if (call.screenSharingAvailable && media.groupDisplayCanStart) {
        runCapture('display', async () => { await active.chooseDisplay(); });
      }
      return;
    }
    if (media.display !== 'off') {
      active.stopDisplay();
      send({ type: 'call-screen', callId: call.callId, active: false });
      return;
    }
    runCapture('display', async (_controller, isCurrent) => {
      const selected = await active.chooseDisplay();
      if (!isCurrent()) return;
      if (selected && !send({ type: 'call-screen', callId: call.callId, active: true })) active.stopDisplay();
    });
  }

  const outputRouting = canRouteCallAudio();
  const pickAudio = outputRouting ? callAudioPicker() : undefined;
  const screenBusy = Boolean(roster?.screenPeerId && roster.screenPeerId !== roster.selfPeerId);
  const showShareControl = !groupCall || !!(mediaReady && media.groupDisplayReady && roster.screenSharingAvailable);
  const shareControlDisabled = groupCall ? media.display === 'off'
    && (Boolean(capture) || !media.groupDisplayCanStart || !navigator.mediaDevices?.getDisplayMedia)
    : Boolean(capture) || screenBusy || !navigator.mediaDevices?.getDisplayMedia;
  const host = roster?.selfPeerId === roster?.hostPeerId;
  return <section className="board-call-panel" aria-labelledby="board-call-title">
    <header>
      <h2 id="board-call-title" ref={title} tabIndex={-1}>{t('Appel du tableau')}</h2>
      <button type="button" className="icon-button" aria-label={roster ? t('Quitter et fermer l’appel') : t('Fermer l’appel')} onClick={close}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </header>
    {error && <p className="board-call-notice" role="alert">{error}</p>}
    {ended && <p className="board-call-notice" role="status">{ended}</p>}
    {!roster ? <div className="board-call-lobby">
      {!supported ? <p>{t('L’appel nécessite un navigateur compatible et une connexion sécurisée.')}</p>
        : status.pending ? <p role="status">{t('Préparation de l’appel…')}</p>
          : !status.available ? <p role="status">{privateRoundActive
            ? t('L’appel est indisponible pendant un atelier privé.')
            : t('L’appel est temporairement indisponible.')}</p>
          : !status.active && !canStart ? <p>{t('Un propriétaire ou un éditeur peut ouvrir un appel.')}</p>
            : <><p>{t('Le micro et la caméra restent coupés jusqu’à leur activation.')}</p>
              <button type="button" className="button button-primary" disabled={!connected || joining} onClick={join}>
                {joining ? t('Connexion à l’appel…') : status.active ? t('Rejoindre l’appel') : t('Ouvrir un appel')}
              </button></>}
    </div> : <>
      {!mediaReady && <p className="board-call-notice" role="status">{t('Connexion à l’appel…')}</p>}
      {groupCall && media.display === 'pending' && <p className="board-call-notice" role="status">{t('Préparation du partage d’écran…')}</p>}
      <div className="board-call-tiles">
        <CallTile name={t('Vous')} stream={media.localMedia} local hasVideo={media.camera || media.display === 'sharing'}
          screen={media.display === 'sharing'} label={media.display === 'sharing' ? t('Écran partagé') : host ? t('Hôte') : undefined}/>
        {media.peers.map(peer => {
          const screen = groupCall ? peer.hasScreen : roster.screenPeerId === peer.peerId;
          return <CallTile key={peer.peerId} name={peer.name} stream={peer.stream} hasAudio={peer.hasAudio} hasVideo={peer.hasVideo} output={audioOutput}
            cameraPeerId={groupMedia ? peer.peerId : undefined} observeCameraTile={groupMedia ? observeCameraTile : undefined}
            screen={screen} label={screen ? t('Écran partagé') : peer.status === 'connected' ? peer.peerId === roster.hostPeerId ? t('Hôte') : undefined :
              peer.status === 'failed' || peer.status === 'disconnected' ? t('Connexion interrompue') : t('Connexion en cours')}/>;
        })}
      </div>
      <div className="board-call-controls">
        <button type="button" className="button button-secondary" aria-pressed={media.microphone} disabled={!mediaReady || !media.microphone && (Boolean(capture) || !navigator.mediaDevices?.getUserMedia)} onClick={() => setSource('microphone')}>{t('Micro')}</button>
        <button type="button" className="button button-secondary" aria-pressed={media.camera} disabled={!mediaReady || !media.camera && (Boolean(capture) || media.display !== 'off' || !navigator.mediaDevices?.getUserMedia)} onClick={() => setSource('camera')}>{t('Caméra')}</button>
        {showShareControl && <button type="button" className="button button-secondary"
          aria-pressed={groupCall && media.display === 'pending' ? undefined : media.display === 'sharing'} disabled={shareControlDisabled} onClick={shareScreen}>
          {media.display === 'off' ? t('Partager l’écran') : groupCall && media.display === 'pending' ? t('Annuler le partage') : t('Arrêter le partage')}
        </button>}
        <button type="button" className="button board-call-leave" onClick={() => {
          send({ type: 'call-leave', callId: roster.callId });
          reset();
          title.current?.focus();
        }}>{t('Quitter l’appel')}</button>
      </div>
      {mediaReady && typeof navigator.mediaDevices?.enumerateDevices === 'function' && <details className="board-call-devices" onToggle={event => {
        if (event.currentTarget.open) void controller.current?.refreshDevices();
      }}>
        <summary>{t('Périphériques')}</summary>
        <div>
          <DeviceSelect label={t('Microphone')} devices={media.devices.microphone} selected={media.selected.microphone}
            disabled={Boolean(capture)} onSelect={id => selectInput('microphone', id)}/>
          <DeviceSelect label={t('Caméra')} devices={media.devices.camera} selected={media.selected.camera}
            disabled={Boolean(capture) || media.display === 'pending'} onSelect={id => selectInput('camera', id)}/>
          {outputRouting && (selectedOutput || media.devices.output.length > 0) && <DeviceSelect
            label={t('Sortie audio')} devices={media.devices.output} selected={selectedOutput?.id ?? ''}
            disabled={Boolean(capture)} onSelect={id => {
              const next = media.devices.output.find(device => device.id === id);
              if (!id || next) applyOutput(async () => next ?? null);
            }}/>}
          {pickAudio && <button type="button" className="button button-secondary" disabled={Boolean(capture)} onClick={() => {
            applyOutput(async () => {
              const picked = await pickAudio();
              return picked.deviceId && picked.deviceId !== 'default'
                ? { id: picked.deviceId, label: picked.label || t('Sortie audio sélectionnée') } : null;
            });
          }}>{t('Choisir une autre sortie audio')}</button>}
        </div>
      </details>}
    </>}
  </section>;
}
