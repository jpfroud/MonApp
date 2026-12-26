import { useEffect, useRef, useState } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest } from '../model';
import type { GrantedRole } from './access';
import { t } from '../i18n/text.ts';

export type Audience = 'restricted' | 'members' | 'accounts';
export interface GeneralAccess {
  /** `active` est faux quand ce serveur ou la place du tableau ne permet plus ce niveau : personne n’entre. */
  general: { audience: Exclude<Audience, 'restricted'>; role: GrantedRole; active: boolean } | null;
  accountsAvailable: boolean;
  /** Présent pour un tableau d’un espace de travail. */
  organizationName?: string;
}

/** Réglage « Accès général » du tableau, relu à chaque ouverture de la fenêtre. `supported` : le serveur le connaît. */
export function useGeneralAccess({ boardId, accountId, request, supported }: { boardId: string; accountId: string; request: ApiRequest; supported: boolean }) {
  const path = `/boards/${encodeURIComponent(boardId)}/general-access`;
  const [state, setState] = useState<GeneralAccess>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);
  const lifetime = useRef<AbortController | null>(null);
  const writing = useRef(false);

  useEffect(() => {
    if (!supported) return;
    const controller = new AbortController();
    lifetime.current = controller;
    writing.current = false;
    setState(undefined);
    setFailed(false);
    setBusy(false);
    void request<GeneralAccess>(path, 'GET', undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]), { 'X-Canevif-Account': accountId })
      .then(next => { if (!controller.signal.aborted) setState(next); }, () => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [accountId, attempt, path, request, supported]);

  async function choose(audience: Audience, role: GrantedRole) {
    const controller = lifetime.current;
    if (!controller || writing.current) return;
    writing.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const next = await request<GeneralAccess>(path, 'PUT', audience === 'restricted' ? { audience } : { audience, role },
        AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]), { 'X-Canevif-Account': accountId });
      if (controller.signal.aborted) return;
      setState(next);
      setNotice(next.general ? t('Accès général modifié.') : t('L’entrée par le lien est fermée. Les personnes déjà entrées restent dans la liste : retirez celles qui ne doivent plus avoir accès.'));
    } catch (failure) {
      if (controller.signal.aborted) return;
      // La réponse a pu se perdre après l’enregistrement : l’état affiché se relit, il ne se devine pas.
      setError(errorText(failure));
      setAttempt(value => value + 1);
    } finally {
      if (lifetime.current === controller) { writing.current = false; setBusy(false); }
    }
  }

  /** Relit sans rien effacer : un autre onglet a pu changer le réglage depuis l’ouverture. Rend ce qui vient d’être lu, rien si la lecture a échoué. */
  async function refresh(): Promise<GeneralAccess | undefined> {
    const controller = lifetime.current;
    if (!controller || writing.current) return;
    return request<GeneralAccess>(path, 'GET', undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]), { 'X-Canevif-Account': accountId })
      .then(next => { if (!controller.signal.aborted && !writing.current) { setState(next); setFailed(false); } return next; },
        () => { if (!controller.signal.aborted && !writing.current) { setState(undefined); setFailed(true); } return undefined; });
  }

  return { supported, state, refresh, failed, busy, error, notice, choose, reload: () => { setError(''); setAttempt(value => value + 1); },
    /** Le retrait d’une personne vient de refermer l’entrée. */
    closed: () => { setNotice(''); setState(current => current && { ...current, general: null }); } };
}
export type GeneralAccessState = ReturnType<typeof useGeneralAccess>;

/** Ce que fait vraiment l’adresse du tableau, pour la personne qui la copie. */
export function linkEffect({ supported, state, failed }: GeneralAccessState) {
  if (supported && !state) return failed ? t('Impossible de vérifier qui peut entrer avec ce lien.') : t('Vérification de l’accès par ce lien…');
  if (!state?.general?.active) return t('Le lien est réservé aux personnes qui ont déjà accès.');
  return state.general.audience === 'accounts' ? t('Toute personne qui a ce lien peut entrer : il suffit de créer un compte.')
    : t('Tous les membres de {organizationName} qui ont ce lien peuvent entrer, même hors du salon.', { organizationName: state.organizationName ?? '' });
}
