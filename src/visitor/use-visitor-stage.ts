import { useCallback, useEffect, useRef, useState } from 'react';
import { followTimer, type WorkshopLiveDeadline } from '../facilitation/LiveTimer';
import { createLaserReveal } from '../live-playback/laser';
import { clearLaserTrails, updateLaserTrails, type LaserOverlay } from '../laser-trail';
import { useReactionSender } from '../live-reactions';
import type { BoardReaction, LiveReactionKind } from '../model';
import type { VisitorLiveConnection } from '../use-visitor-live';
import type { VisitorPresentation } from './presence-messages';
import { nextPresentation } from '../workshopReturn';
import { t } from '../i18n/text.ts';

const reactionLifetime = 3200;
type ShownReaction = BoardReaction & { expiresAt: number };

/** Ce que l’animation montre à toute la salle : minuteur, étape présentée, laser et réactions. `ended` : la présentation suivie s’arrête. */
export function useVisitorStage({ connection, ended }: { connection: VisitorLiveConnection | null; ended: () => void }) {
  const [timer, setTimer] = useState<WorkshopLiveDeadline | null>(null);
  const [presentation, setPresentation] = useState<VisitorPresentation | null>(null);
  /** Présentation rejointe, et invitation écartée. Elles survivent à une coupure : la même présentation reprend où elle en est. */
  const [joined, setJoined] = useState<string>();
  const [dismissed, setDismissed] = useState<string>();
  const [reactions, setReactions] = useState<ShownReaction[]>([]);
  const [reactionError, setReactionError] = useState('');
  const [reactionsMuted, setReactionsMuted] = useState(false);
  const laser = useRef<LaserOverlay>({ trails: [] });
  const [reveal] = useState(createLaserReveal);
  const [bursts, setBursts] = useState(false);
  const followed = useRef<{ id?: string; ended: () => void }>({ ended });
  useEffect(() => { followed.current = { id: joined, ended }; }, [ended, joined]);
  /** Ce que dit le serveur, et ce que montre la page : une projection en pause reste couverte tant qu’il ne dit pas qu’elle est levée ou finie. */
  const announced = useRef<VisitorPresentation | null>(null);
  const displayed = useRef<VisitorPresentation | null>(null);
  const show = useCallback((next: VisitorPresentation | null) => { displayed.current = next; setPresentation(next); }, []);

  const observe = connection?.observe;
  useEffect(() => {
    if (!observe) return;
    const overlay = laser.current;
    const stop = observe(message => {
      switch (message.type) {
        // Une liaison neuve dit ensuite si les réactions sont coupées.
        case 'visitor-self': setReactionsMuted(false); return setBursts(message.reactionBursts === true);
        case 'visitor-reaction-policy': return setReactionsMuted(message.muted);
        case 'visitor-timer': return setTimer(shown => followTimer(shown, message.timer ?? undefined));
        case 'visitor-presentation': {
          announced.current = message.presentation;
          const { id } = followed.current;
          const next = nextPresentation(id, displayed.current, message.presentation, message.ended !== undefined && message.ended === id);
          show(next);
          if (!id || id === next?.id) return;
          setJoined(undefined);
          return followed.current.ended();
        }
        case 'visitor-reactions': {
          const now = performance.now();
          return setReactions(previous => [...previous.filter(({ expiresAt }) => expiresAt > now),
            ...message.reactions.map(({ person, ...reaction }) => ({ ...reaction, userId: person ?? '', expiresAt: now + reactionLifetime }))].slice(-1600));
        }
        case 'visitor-laser':
          overlay.trails = updateLaserTrails(overlay.trails, reveal(message.trails.map(({ person, ...trail }) => ({ ...trail, userId: person ?? '' })), overlay.trails), performance.now());
          return overlay.repaint?.();
        case 'visitor-laser-clear':
          overlay.trails = clearLaserTrails(overlay.trails, message.ids);
          return overlay.repaint?.();
      }
    });
    return () => {
      stop();
      // Le compte à rebours continue pendant une coupure ; le reste ne se devine pas.
      announced.current = null;
      show(displayed.current?.veiled && displayed.current.id === followed.current.id ? displayed.current : null);
      setReactions([]);
      overlay.trails = [];
      overlay.repaint?.();
    };
  }, [observe, show]);

  useEffect(() => {
    if (!reactions.length) return;
    const expiry = window.setTimeout(() => {
      const now = performance.now();
      setReactions(previous => previous.filter(({ expiresAt }) => expiresAt > now));
    }, Math.max(1, Math.ceil(reactions[0].expiresAt - performance.now())));
    return () => window.clearTimeout(expiry);
  }, [reactions]);

  const channel = connection?.presence;
  const sender = useReactionSender(message => channel?.send({ type: 'visitor-reaction', ...message }), bursts);
  const react = useCallback((kind: LiveReactionKind) => {
    if (!channel) return false;
    const sent = sender.press(kind);
    setReactionError(sent ? '' : t('Patientez avant de réagir de nouveau.'));
    return sent;
  }, [channel, sender]);

  const shown = presentation && joined === presentation.id ? presentation : null;
  return { timer, laser: laser.current, reactions, react, reactionError, reactionsMuted, shown,
    /** Présentation en cours que cette personne ne suit pas. */
    offered: presentation && !shown ? { ...presentation, dismissed: dismissed === presentation.id } : null,
    join: () => setJoined(presentation?.id), leave: () => { setJoined(undefined); setDismissed(presentation?.id); if (presentation?.interrupted || presentation?.held) show(announced.current); }, dismiss: () => setDismissed(presentation?.id) };
}
