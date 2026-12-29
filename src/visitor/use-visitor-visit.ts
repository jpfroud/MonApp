import { forgetLastViews, readLastView, visitorViews } from '../last-view';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CameraCommand } from '../model';
import { useVisitorLive, type VisitorLiveConnection } from '../use-visitor-live';
import { passphraseRequiredCode, visitorRequest as request, VisitorRequestError, type UnchangedVisitorSnapshot, type VisitorSnapshot,
  type VisitorSnapshotRead } from '../visitor-board-api';
import { applyVisitorProjection, type VisitorProjectionDelta } from '../visitor-projection';
import { withoutKept } from '../i18n/reload-link.ts';
import { t } from '../i18n/text.ts';

type CanvasModule = typeof import('../Canvas');
const visitorLinkIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const accessStatuses = [401, 403, 404, 410];
/** Départ voulu : les autres onglets de la même visite se ferment comme celui-ci, sans proposer d’y revenir. */
const departures = 'canevif-visit-left';
function announceDeparture(linkId: string | undefined, leaving: boolean) {
  if (!linkId || !globalThis.BroadcastChannel) return;
  const channel = new BroadcastChannel(departures);
  channel.postMessage({ linkId, leaving });
  channel.close();
}

function pinVisit(current: { current: string | undefined }, linkId: string) {
  if (current.current === linkId) return;
  current.current = linkId;
  // La visite est ouverte : le lien gardé pour un retour ne la remplacera plus par la page d’entrée.
  window.history.replaceState({ ...withoutKept(), canevifVisitorLink: linkId }, '');
}

/** Capacités négociées : seule une lecture faite par la liaison en cours peut en retirer une. */
const capabilities = ({ contribution }: VisitorSnapshot) => (['edits', 'noteComments'] as const).filter(name => contribution?.[name]);

/** Pourquoi la visite s’est fermée. `refused` : le serveur ne la reconnaît plus, sans dire pourquoi. */
/** `forgotten` : le lien gardé pour un retour ne doit plus servir. */
export type VisitClosure = 'left' | 'expired' | 'refused' | 'invalid' | 'forgotten';

/** Ouvre le lien, relit le tableau et ferme la visite. Ne connaît ni les outils ni les gestes. */
export function useVisitorVisit({ initialToken, invalidLink, forgottenLink = false }: { initialToken: string | null; invalidLink: boolean; forgottenLink?: boolean }) {
  const [token, setToken] = useState(initialToken);
  const [active, setActive] = useState(!initialToken && !invalidLink && !forgottenLink);
  const [snapshot, setSnapshot] = useState<VisitorSnapshot | null>(null);
  const currentSnapshot = useRef<VisitorSnapshot | null>(null);
  const [snapshotRead, setSnapshotRead] = useState<VisitorSnapshotRead>();
  const [appliedReads, setAppliedReads] = useState(0);
  const [canvasModule, setCanvasModule] = useState<CanvasModule>();
  const [state, setState] = useState<'checking' | 'ready' | 'closed' | 'retry'>(invalidLink || forgottenLink ? 'closed' : 'checking');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [needsPassphrase, setNeedsPassphrase] = useState(false);
  const [cameraCommand, setCameraCommand] = useState<CameraCommand>();
  const version = useRef<string | null>(null);
  const sessionEpoch = useRef(0);
  const savedLink: unknown = window.history.state?.canevifVisitorLink;
  const visit = useRef<string | undefined>(!initialToken && !invalidLink && typeof savedLink === 'string'
    && visitorLinkIdPattern.test(savedLink) ? savedLink : undefined);
  const submitting = useRef(false);
  const redemption = useRef<AbortController | null>(null);
  const readSequence = useRef(0);
  const readScope = useRef<string | undefined>(undefined);
  const refreshBoard = useRef<(full?: boolean) => number>(() => 0);
  const hurry = useRef<(revision: number) => void>(() => {});
  const refresh = useCallback((full?: boolean) => refreshBoard.current(full), []);
  const [closure, setClosure] = useState<VisitClosure>(forgottenLink ? 'forgotten' : 'invalid');
  /**
   * Lien de cette visite, gardé dans la mémoire de la page, jamais dans l’adresse : si l’accès se ferme, elle propose de
   * revenir, avec la nouvelle phrase s’il en faut une. Après un départ ou un rechargement, il faut rouvrir le lien reçu.
   */
  const entered = useRef<string | null>(null);
  /** La personne ferme elle-même sa visite : le serveur peut l’annoncer avant de lui répondre. */
  const leaving = useRef(false);
  useEffect(() => {
    if (!globalThis.BroadcastChannel) return;
    const channel = new BroadcastChannel(departures);
    let timer = 0;
    channel.onmessage = ({ data }) => {
      if (!visit.current || data?.linkId !== visit.current || submitting.current) return;
      leaving.current = data.leaving === true;
      window.clearTimeout(timer);
      // L’onglet qui partait s’est peut-être fermé avant la réponse : son départ ne vaut plus pour une fermeture bien plus tardive.
      if (leaving.current) timer = window.setTimeout(() => { if (!submitting.current) leaving.current = false; }, 10_000);
    };
    return () => { window.clearTimeout(timer); channel.close(); };
  }, []);
  /** Visite fermée par la personne : la liaison, qui se coupe parfois juste après la réponse, n’a plus rien à en dire. */
  const left = useRef(false);
  useLayoutEffect(() => { if (active) left.current = false; }, [active]);
  const [returning, setReturning] = useState<'open' | 'protected' | 'unknown' | null>(null);
  const comeBack = useCallback(async (link: string) => {
    const controller = new AbortController();
    redemption.current = controller;
    submitting.current = true;
    setBusy(true);
    let removed = false;
    let found: 'open' | 'protected' | 'unknown' = 'open';
    try {
      await request('/redeem', 'POST', { token: link }, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), undefined, undefined, undefined, true);
    } catch (error) {
      found = error instanceof VisitorRequestError && error.code === passphraseRequiredCode ? 'protected' : 'unknown';
      removed = found === 'unknown' && error instanceof VisitorRequestError && accessStatuses.includes(error.status);
    }
    if (redemption.current !== controller) return;
    redemption.current = null;
    submitting.current = false;
    setBusy(false);
    if (controller.signal.aborted) return;
    if (removed) {
      entered.current = null;
      setClosure('invalid');
      return;
    }
    setNeedsPassphrase(found === 'protected');
    setReturning(found);
    setToken(link);
  }, []);
  const close = useCallback((reason: VisitClosure) => {
    if (left.current) return;
    const end = currentSnapshot.current?.expiresAt;
    // Le serveur ferme aussi à l’échéance, souvent avant la page.
    const over = end !== undefined && Date.parse(end) <= Date.now() + 2_000;
    const why = leaving.current ? 'left' : reason === 'refused' && over ? 'expired' : reason;
    left.current = why === 'left';
    setClosure(why);
    forgetLastViews(visitorViews);
    sessionEpoch.current++;
    setActive(false);
    version.current = null;
    visit.current = undefined;
    currentSnapshot.current = null;
    setSnapshot(null);
    setSnapshotRead(undefined);
    setState('closed');
    setFailure('');
    const link = entered.current;
    leaving.current &&= submitting.current; // Un départ fait ailleurs ne vaut que pour cette visite.
    if (why === 'left') entered.current = null;
    else if (link) void comeBack(link);
  }, [comeBack]);
  const closeVisit = useCallback(() => close('refused'), [close]);
  const applyProjection = useCallback((delta: VisitorProjectionDelta, peer: VisitorLiveConnection) => {
    const base = currentSnapshot.current;
    if (!base || base.linkId !== peer.linkId) return false;
    const next = applyVisitorProjection(base, delta);
    if (!next) return false;
    currentSnapshot.current = next;
    version.current = next.version;
    setSnapshot(next);
    setAppliedReads(count => count + 1);
    setFailure('');
    return true;
  }, []);
  const contributionLink = snapshot?.contribution ? snapshot.linkId : undefined;
  // Un serveur antérieur ne propose pas le direct en lecture seule : la page y relit le tableau toutes les dix secondes.
  const liveLink = snapshot?.live ? snapshot.linkId : contributionLink;
  const { connection, readyEpoch, reads, watchComments } = useVisitorLive(liveLink, refresh, closeVisit, applyProjection);
  const confirmed = useCallback((revision: number) => {
    hurry.current(revision);
    if (reads.current) reads.current.expect(revision);
    else refresh();
  }, [reads, refresh]);
  /** Relecture attendue par la personne elle-même : elle ne patiente pas derrière celles des autres. */
  const refreshNow = useCallback((full?: boolean) => {
    hurry.current((currentSnapshot.current?.revision ?? 0) + 1);
    return refresh(full);
  }, [refresh]);
  const connectedScope = connection?.scope;
  const connectionEpoch = connection?.epoch;
  const followed = liveLink !== undefined;

  useLayoutEffect(() => { readScope.current = connectedScope; }, [connectedScope]);
  useEffect(() => {
    if (connectedScope && connectionEpoch && followed && reads.current?.shouldPoll() !== false && !reads.current?.current()) refresh(true);
  }, [connectedScope, connectionEpoch, followed, reads, refresh]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const epoch = sessionEpoch.current;
    let reading = false;
    let queued = false;
    let fullSnapshot = false;
    let retryAt = 0;
    // Les changements rapprochés des autres se lisent ensemble, à un rythme propre à chaque page : une salle entière partage
    // souvent une adresse. Le geste de cette page, lui, se lit aussitôt.
    let nextFullRead = 0;
    let awaited = -1;
    let spacing: number | undefined;
    let retryTimer: number | undefined;
    let advertised: ReturnType<typeof capabilities> = [];

    async function load() {
      if (controller.signal.aborted || document.hidden) return;
      if (reading) { queued = true; return; }
      if (retryAt > Date.now()) {
        retryTimer ??= window.setTimeout(() => {
          retryTimer = undefined;
          void load();
        }, Math.min(2147483647, retryAt - Date.now()));
        return;
      }
      const requestFullSnapshot = fullSnapshot || Boolean(reads.current?.current());
      const shown = currentSnapshot.current?.revision;
      const rest = requestFullSnapshot && shown !== undefined && shown >= awaited ? nextFullRead - Date.now() : 0;
      if (rest > 0) {
        spacing ??= window.setTimeout(() => {
          spacing = undefined;
          void load();
        }, rest);
        return;
      }
      reading = true;
      const projectionRead = reads.current?.begin(requestFullSnapshot);
      const read = { scope: projectionRead?.scope ?? readScope.current,
        connectionEpoch: projectionRead?.epoch ?? readyEpoch.current, sequence: ++readSequence.current };
      const superseded = () => projectionRead ? reads.current?.current() !== projectionRead
        : Boolean(reads.current?.current()) || reads.current?.shouldPoll() === false;
      fullSnapshot = false;
      try {
        const before = version.current;
        const query = before && !requestFullSnapshot ? `?version=${encodeURIComponent(before)}` : '';
        const data = await request<VisitorSnapshot | UnchangedVisitorSnapshot>(`/board${query}`, 'GET', undefined,
          AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), visit.current, undefined, projectionRead?.channel);
        if (controller.signal.aborted || epoch !== sessionEpoch.current || superseded()) return;
        if (visit.current && visit.current !== data.linkId) throw new VisitorRequestError(401);
        pinVisit(visit, data.linkId);
        if (!('unchanged' in data)) {
          const offered = capabilities(data);
          if (advertised.some(name => !offered.includes(name)) && data.contribution
            && (!readyEpoch.current || read.connectionEpoch !== readyEpoch.current)) {
            if (readyEpoch.current) { fullSnapshot = true; queued = true; }
            return;
          }
          advertised = offered;
          if (before === null) {
            const view = readLastView(visitorViews, data.linkId) ?? data.startView;
            setCameraCommand(view ? { action: 'start', view, token: 0 } : { action: 'fit', token: 0 });
          }
          const { projectionBasis, ...scene } = data;
          currentSnapshot.current = scene;
          setSnapshot(scene);
          setSnapshotRead(read);
          if (projectionRead) {
            nextFullRead = Date.now() + 700 + Math.random() * 600;
            reads.current?.installed(projectionRead, projectionBasis, scene.revision);
          }
        }
        version.current = data.version;
        setAppliedReads(count => count + 1);
        setState('ready');
        setFailure('');
      } catch (error) {
        if (controller.signal.aborted || epoch !== sessionEpoch.current || superseded()) return;
        if (projectionRead && error instanceof VisitorRequestError && error.code === 'visitor_projection_channel_unavailable') {
          reads.current?.installed(projectionRead, undefined, currentSnapshot.current?.revision ?? -1);
          fullSnapshot = true;
          queued = true;
          return;
        }
        if (error instanceof VisitorRequestError && accessStatuses.includes(error.status)) return closeVisit();
        // Un tableau déjà affiché le reste pendant la panne ; un lien retiré l’a fermé juste au-dessus.
        if (currentSnapshot.current) {
          fullSnapshot ||= requestFullSnapshot;
          if (error instanceof VisitorRequestError && error.status === 429) {
            retryAt = error.retryAt ?? Date.now() + 60000;
            queued ||= retryAt > Date.now();
          }
          setFailure(t('La synchronisation du tableau est en attente.'));
          return;
        }
        version.current = null;
        currentSnapshot.current = null;
        setSnapshot(null);
        setActive(false);
        setState('retry');
        setFailure(t('Le tableau est momentanément indisponible.'));
      } finally {
        reading = false;
        if (queued) {
          queued = false;
          if (fullSnapshot || reads.current?.shouldPoll() !== false) void load();
        }
      }
    }

    hurry.current = revision => {
      awaited = Math.max(awaited, revision);
      if (spacing === undefined) return;
      window.clearTimeout(spacing);
      spacing = undefined;
      void load();
    };
    refreshBoard.current = full => {
      const next = readSequence.current + 1;
      fullSnapshot ||= full === true;
      if (!full && reads.current?.shouldPoll() === false) return next;
      void load();
      return next;
    };
    void load();
    // Une relecture demandée pendant que l’onglet était caché part au retour, même si le direct fonctionne.
    function onVisible() { if (!document.hidden && (fullSnapshot || reads.current?.shouldPoll() !== false)) void load(); }
    const timer = window.setInterval(onVisible, 10000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      controller.abort();
      refreshBoard.current = () => 0;
      hurry.current = () => {};
      window.clearInterval(timer);
      window.clearTimeout(retryTimer);
      window.clearTimeout(spacing);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [active, closeVisit, readyEpoch, reads]);

  useEffect(() => {
    const cancel = () => redemption.current?.abort();
    window.addEventListener('pagehide', cancel);
    return () => {
      window.removeEventListener('pagehide', cancel);
      cancel();
      redemption.current = null;
      submitting.current = false;
    };
  }, []);

  const expiresAt = snapshot?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      // Le lien a pu être prolongé : seul le serveur le sait. Sans réponse, la visite se ferme à l’heure dite.
      try {
        const data = await request<VisitorSnapshot | UnchangedVisitorSnapshot>('/board', 'GET', undefined,
          AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]), visit.current);
        if (controller.signal.aborted) return;
        if ('expiresAt' in data && Date.parse(data.expiresAt) > Date.now()) return void refresh(true);
      } catch { if (controller.signal.aborted) return; }
      close('expired');
    }, Math.min(2147483647, Math.max(0, Date.parse(expiresAt) - Date.now())));
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [close, expiresAt, refresh]);

  const hasBoard = snapshot !== null;
  useEffect(() => {
    if (!hasBoard || canvasModule) return;
    let cancelled = false;
    void import('../Canvas').then(module => { if (!cancelled) setCanvasModule(module); })
      .catch(() => {
        if (cancelled) return;
        version.current = null;
        setActive(false);
        currentSnapshot.current = null;
        setSnapshot(null);
        setState('retry');
        setFailure(t('Le canevas n’a pas pu être chargé. Rechargez cette page pour réessayer.'));
      });
    return () => { cancelled = true; };
  }, [canvasModule, hasBoard]);

  async function redeem(passphrase?: string) {
    if (!token || submitting.current) return;
    const controller = new AbortController();
    redemption.current = controller;
    submitting.current = true;
    setBusy(true);
    setFailure('');
    try {
      const result = await request<{ linkId: string }>('/redeem', 'POST', passphrase === undefined ? { token } : { token, passphrase },
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
      if (controller.signal.aborted) return;
      pinVisit(visit, result.linkId);
      entered.current = token;
      sessionEpoch.current++;
      setToken(null);
      setReturning(null);
      setNeedsPassphrase(false);
      setState('checking');
      setActive(true);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof VisitorRequestError && error.code === passphraseRequiredCode) {
        setNeedsPassphrase(true);
        if (passphrase !== undefined) setFailure(t('La phrase secrète est incorrecte. Réessayez.'));
      } else if (error instanceof VisitorRequestError && accessStatuses.includes(error.status)) {
        setToken(null);
        setNeedsPassphrase(false);
        setClosure('invalid');
        setState('closed');
      } else if (error instanceof VisitorRequestError && error.status === 429) {
        setFailure(error.code === 'visitor_session_limit' ? t('Ce lien est complet. Réessayez lorsqu’une place se libère.')
          : t('Trop de tentatives. Réessayez dans un instant.'));
      } else setFailure(t('L’ouverture n’a pas abouti. Réessayez dans un instant.'));
    } finally {
      if (redemption.current === controller) {
        redemption.current = null;
        submitting.current = false;
        setBusy(false);
      }
    }
  }

  async function leave() {
    if (submitting.current) return;
    submitting.current = leaving.current = true;
    setBusy(true);
    const linkId = visit.current;
    announceDeparture(linkId, true);
    try {
      await request('/session', 'DELETE', undefined, AbortSignal.timeout(8000), visit.current);
      close('left');
    } catch (error) {
      if (error instanceof VisitorRequestError && error.status === 401) close('left');
      // Déjà fermée par l’annonce du serveur : la réponse perdue n’y change rien.
      else if (visit.current) { announceDeparture(linkId, false); setFailure(t('La session de visite n’a pas pu être fermée.')); }
    } finally {
      submitting.current = leaving.current = false;
      setBusy(false);
    }
  }

  /** Le lien montré ne doit plus servir : la page demande de le rouvrir. */
  const forget = useCallback(() => {
    redemption.current?.abort();
    entered.current = null;
    setReturning(null);
    setToken(null);
    setNeedsPassphrase(false);
    setFailure('');
    setClosure('forgotten');
    setState('closed');
  }, []);

  function retry() {
    setState('checking');
    setFailure('');
    setActive(true);
  }

  return { token, returning, state, closure, busy, failure, setFailure, needsPassphrase, snapshot, currentSnapshot, snapshotRead, reads: appliedReads, canvasModule,
    cameraCommand, setCameraCommand, contributionLink, liveLink, connection, readyEpoch, watchComments, refresh: refreshNow, confirmed, closeVisit, redeem, leave, retry, forget };
}
export type VisitorVisit = ReturnType<typeof useVisitorVisit>;
