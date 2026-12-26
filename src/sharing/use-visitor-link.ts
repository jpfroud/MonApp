import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { errorText } from '../error-text';
import type { ApiRequest } from '../model';
import { allowedEnd, endOf, endRequest, type LinkEnd } from './LinkEnd';
import { locale, t } from '../i18n/text.ts';

export type VisitorAccess = 'none' | 'read' | 'contribute';
export type VisitorLinkCapacity = 50 | 120;
export interface VisitorLink {
  id: string;
  createdAt: string;
  expiresAt: string;
  protected?: true;
  role?: 'read' | 'contribute';
  noteComments?: true;
  maxSessions?: VisitorLinkCapacity;
}
export interface VisitorLinkSettings { end: LinkEnd; capacity: VisitorLinkCapacity; noteComments: boolean; protect: boolean }
type Replacement = { access: VisitorAccess; from: 'access' | 'settings' };

const defaultSettings: VisitorLinkSettings = { end: { choice: '720', day: '' }, capacity: 50, noteComments: false, protect: false };
/** Ce que permet un serveur qui n’annonce pas de maximum. */
const standardMaximum = 168;
export const linkDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
const longestTimer = 2 ** 31 - 1;
const visible = /[\p{L}\p{N}\p{P}\p{S}]/u;
const controls = /[\p{Cc}\p{Bidi_Control}]/u;
const segments = new Intl.Segmenter(locale, { granularity: 'grapheme' });

/** L’adresse à diffuser. Elle nomme le tableau, pour qu’une personne qui y a déjà accès entre avec son compte plutôt qu’en visiteur. */
function visitorAddress(token: string, boardId: string) {
  const destination = new URL('/visiteur', window.location.origin);
  destination.hash = new URLSearchParams({ visiteur: token, tableau: boardId }).toString();
  return destination.href;
}

function refusalOf(error: unknown) {
  if (typeof error !== 'object' || error === null) return {};
  const details = 'details' in error ? error.details : undefined;
  return { status: 'status' in error ? Number(error.status) : undefined, code: typeof details === 'object' && details !== null && 'code' in details ? details.code : undefined };
}

export function linkAccess(link: VisitorLink | null | undefined): VisitorAccess {
  return link ? link.role === 'contribute' ? 'contribute' : 'read' : 'none';
}

function settingsOf(link: VisitorLink): VisitorLinkSettings {
  return { end: endOf(link), capacity: link.maxSessions ?? 50, noteComments: link.noteComments === true, protect: link.protected === true };
}

/** Même règle que le serveur, vérifiée avant de retirer un lien en service. */
export function acceptsPassphrase(value: string) {
  return !controls.test(value) && new TextEncoder().encode(value).length <= 256
    && [...segments.segment(value)].filter(({ segment }) => visible.test(segment)).length >= 12;
}

/** Lien « toute autre personne » : un seul par tableau. Droit, durée et phrase se changent sans changer d’adresse. */
export function useVisitorLink({ boardId, accountId, request, enabled, canContribute, showSettings }: {
  boardId: string; accountId: string; request: ApiRequest; enabled: boolean; canContribute: boolean;
  /** Montre les réglages avant d’y placer le curseur. */
  showSettings: () => void;
}) {
  const path = `/boards/${encodeURIComponent(boardId)}/visitor-link`;
  const [link, setLink] = useState<VisitorLink | null>();
  const [address, setAddress] = useState('');
  const [settings, setSettings] = useState(defaultSettings);
  const [commentsAvailable, setCommentsAvailable] = useState(false);
  const [largeWorkshopAvailable, setLargeWorkshopAvailable] = useState(false);
  const [maxHours, setMaxHours] = useState(standardMaximum);
  const [replacement, setReplacement] = useState<Replacement | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const passphrase = useRef<HTMLInputElement>(null);
  const lifecycle = useRef<AbortController | null>(null);
  const running = useRef(false);
  const expiryChecked = useRef<string | null>(null);
  const access = linkAccess(link);

  const clearPassphrase = () => { if (passphrase.current) passphrase.current.value = ''; };

  useEffect(() => {
    if (!enabled) { setLink(undefined); setAddress(''); setLoading(false); return; }
    const current = new AbortController();
    const field = passphrase;
    lifecycle.current = current;
    running.current = false;
    setLoading(true);
    setBusy(false);
    setFailure('');
    setReplacement(null);
    setAddress('');
    setCommentsAvailable(false);
    setLargeWorkshopAvailable(false);
    void request<{ link: VisitorLink | null; token?: string; noteCommentsAvailable?: true; largeWorkshopAvailable?: true; maxHours?: number }>(path, 'GET', undefined,
      AbortSignal.any([current.signal, AbortSignal.timeout(8000)]),
      { 'X-Canevif-Account': accountId, 'X-Canevif-Visitor-Note-Comments': '1', 'X-Canevif-Visitor-Link-Capacity': '1' })
      .then(result => {
        if (current.signal.aborted) return;
        setLink(result.link);
        // Un lien retiré laisse ses réglages : le suivant ne perd pas la phrase secrète sans qu’on l’ait décoché.
        const maximum = result.maxHours ?? standardMaximum;
        setSettings(current => {
          const next = result.link ? settingsOf(result.link) : current;
          return { ...next, end: allowedEnd(next.end, maximum) };
        });
        // Le serveur recalcule l’adresse à chaque ouverture ; elle manque si le lien date d’avant, ou si la clé a changé.
        setAddress(result.link && result.token ? visitorAddress(result.token, boardId) : '');
        setCommentsAvailable(result.noteCommentsAvailable === true);
        setLargeWorkshopAvailable(result.largeWorkshopAvailable === true);
        setMaxHours(maximum);
      }).catch(error => { if (!current.signal.aborted) setFailure(errorText(error, t('Le lien visiteur est momentanément indisponible.'))); })
      .finally(() => { if (!current.signal.aborted) setLoading(false); });
    return () => {
      current.abort();
      lifecycle.current = null;
      if (field.current) field.current.value = '';
    };
  }, [accountId, boardId, enabled, path, refresh, request]);

  useEffect(() => {
    if (!link || expiryChecked.current === link.id) return;
    const remaining = Date.parse(link.expiresAt) - Date.now();
    // Au-delà, un minuteur part aussitôt : la fenêtre ne restera pas ouverte si longtemps.
    if (remaining > longestTimer) return;
    const timer = window.setTimeout(() => {
      expiryChecked.current = link.id;
      setAddress('');
      setRefresh(value => value + 1);
    }, Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [link]);

  async function apply(next: VisitorAccess) {
    const current = lifecycle.current;
    if (!current || running.current || loading || link === undefined) return;
    const contribute = next === 'contribute' && canContribute;
    const secret = next !== 'none' && settings.protect ? passphrase.current?.value ?? '' : null;
    setNotice('');
    if (secret !== null && !acceptsPassphrase(secret)) {
      setFailure(link ? t('La phrase secrète doit compter au moins 12 caractères visibles.') : t('Saisissez d’abord la phrase secrète dans les réglages avancés : au moins 12 caractères visibles.'));
      if (!passphrase.current?.checkVisibility()) flushSync(showSettings);
      passphrase.current?.focus();
      return;
    }
    const end = next === 'none' ? null : endRequest(settings.end, maxHours);
    if (next !== 'none' && !end) {
      setFailure(t('Choisissez une date de fin valable dans les réglages avancés.'));
      showSettings();
      return;
    }
    clearPassphrase();
    running.current = true;
    setBusy(true);
    setFailure('');
    setReplacement(null);
    const comments = contribute && commentsAvailable && settings.noteComments;
    const capacity = largeWorkshopAvailable ? settings.capacity : 50;
    const headers = { 'X-Canevif-Account': accountId };
    // La fermeture de la fenêtre n’annule pas un changement déjà demandé : son adresse serait perdue.
    const send = <T,>(target: string, method: string, body?: unknown) => request<T>(target, method, body, AbortSignal.timeout(8000), headers);
    const report = (change: () => void) => { if (!current.signal.aborted) change(); };
    let closed = '';
    try {
      if (link) {
        await send(`${path}/${encodeURIComponent(link.id)}`, 'DELETE');
        closed = t('L’ancien lien est retiré ; le nouveau n’a pas pu être créé. ');
        report(() => { setLink(null); setAddress(''); });
      }
      if (next === 'none') {
        report(() => { setNotice(t('Lien retiré.')); setRefresh(value => value + 1); });
        return;
      }
      const result = await send<{ link: VisitorLink; token: string }>(path, 'POST', { ...end,
        ...(canContribute && { role: contribute ? 'contribute' : 'read' }), ...(capacity === 120 && { maxSessions: capacity }),
        ...(comments && { noteComments: true }), ...(secret !== null && { passphrase: secret }) });
      const granted = linkAccess(result.link);
      if (granted !== (contribute ? 'contribute' : 'read') || (result.link.noteComments === true) !== comments || (result.link.maxSessions ?? 50) !== capacity) {
        report(() => { setLink(result.link); setFailure(t('Le lien obtenu ne correspond pas aux réglages choisis. Repassez sur « Aucun accès », puis recommencez.')); });
        return;
      }
      report(() => { setLink(result.link); setAddress(visitorAddress(result.token, boardId)); setNotice(t('Lien visiteur créé.')); });
    } catch (error) {
      report(() => {
        setFailure(closed + errorText(error, t('Le lien visiteur est momentanément indisponible.')));
        setAddress('');
        const refused = typeof error === 'object' && error !== null && 'status' in error && error.status === 400;
        if (!refused) setLink(undefined);
      });
    } finally {
      report(() => { running.current = false; setBusy(false); });
    }
  }

  /** Droit, durée ou phrase d’un lien en service : son adresse ne change pas. Rend vrai si le changement est enregistré. */
  async function adjust(change: { end: LinkEnd } | { passphrase: string } | { role: 'read' | 'contribute' }) {
    const current = lifecycle.current;
    if (!current || running.current || loading || !link) return false;
    setNotice('');
    if ('passphrase' in change && !acceptsPassphrase(change.passphrase)) {
      setFailure(t('La phrase secrète doit compter au moins 12 caractères visibles.'));
      return false;
    }
    const comments = 'role' in change && change.role === 'contribute' && commentsAvailable && settings.noteComments;
    const body = 'end' in change ? endRequest(change.end, maxHours) : { ...change, ...(comments && { noteComments: true }) };
    if (!body) {
      setFailure(t('Choisissez une date de fin valable.'));
      return false;
    }
    running.current = true;
    setBusy(true);
    setFailure('');
    setReplacement(null);
    let saved = false;
    try {
      const result = await request<{ link: VisitorLink }>(`${path}/${encodeURIComponent(link.id)}`, 'PATCH', body, AbortSignal.timeout(8000), { 'X-Canevif-Account': accountId });
      if (current.signal.aborted) return true;
      expiryChecked.current = null;
      setLink(result.link);
      setSettings(value => ({ ...value, protect: result.link.protected === true }));
      setNotice('role' in change ? t('Droit enregistré. Le lien reste le même.') : 'passphrase' in change ? t('Phrase secrète enregistrée. Les visiteurs présents doivent la saisir.') : t('Durée enregistrée : jusqu’au {value}. Le lien reste le même.', { value: linkDate.format(new Date(result.link.expiresAt)) }));
      saved = true;
    } catch (error) {
      if (current.signal.aborted) return false;
      const { status, code } = refusalOf(error);
      // Un lien dont l’adresse n’est plus connue ne change pas de droit : il se remplace, après confirmation.
      if ('role' in change && code === 'visitor_link_replacement_required') {
        setReplacement({ access: change.role, from: 'access' });
        return false;
      }
      setFailure(errorText(error, t('Le lien visiteur est momentanément indisponible.')));
      // Sans réponse sûre, le droit a peut-être changé : montrer l’ancien laisserait croire à un lien réduit, ou l’inverse.
      if (code === 'visitor_link_changed' || 'role' in change && (status === undefined || status >= 500)) {
        setLink(undefined);
        setAddress('');
      }
    } finally {
      if (!current.signal.aborted) { running.current = false; setBusy(false); }
    }
    return saved;
  }

  return {
    adjust,
    link, access, settings, replacement, loading, busy, failure, notice, passphrase, commentsAvailable, largeWorkshopAvailable, maxHours,
    /** Adresse à diffuser ; vide si elle n’est plus connue ici ou si la contribution vient d’être fermée. */
    address: access === 'contribute' && !canContribute ? '' : address,
    changeSettings(patch: Partial<VisitorLinkSettings>) {
      if (patch.protect === false) clearPassphrase();
      setSettings(current => ({ ...current, ...patch }));
    },
    /** Le choix s’applique aussitôt. Un lien en service garde son adresse et ses visiteurs, sauf « Aucun accès », qui le retire. */
    choose(next: VisitorAccess) {
      setNotice('');
      if (next === access) setReplacement(null);
      else if (next === 'none' || access === 'none') void apply(next);
      else void adjust({ role: next });
    },
    renew: () => { setNotice(''); setReplacement({ access, from: 'settings' }); },
    confirm: () => { if (replacement) void apply(replacement.access); },
    /** Remplace le lien par un autre, de même droit et de mêmes réglages. */
    recreate: () => { setNotice(''); void apply(access); },
    cancel: () => setReplacement(null),
    reload: () => { setNotice(''); setRefresh(value => value + 1); },
  };
}

export type VisitorLinkState = ReturnType<typeof useVisitorLink>;
