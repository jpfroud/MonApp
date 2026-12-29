import { useUnsavedWriting } from '../unsaved-writing';
import { Fragment, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import type { BoardObject, SyncedCopyContent } from '../model';
import { normalizeObjectLink } from '../../server/object-link.mjs';
import { Dialog } from '../ui';
import { canevifCardTitle, canevifLink, linkCardFormat, secretLink, linkCardText, linkCardTitleLimit, readLinkCard } from './link-card.ts';
import { OpenLinkContext, rememberSite, type LinkWarning } from './open-link';
import { mayImitateSite, siteOf, splitWebAddresses } from './web-address.ts';
import { ObjectDestinationLink } from '../ObjectDestination';
import './object-links.css';
import { t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

/** Boutons « Ouvrir » des objets qui portent un lien. Le canevas les place, au coin bas droit de chacun. */
export function ObjectLinkButtons({ objects, selectedIds, hidden }: {
  objects: readonly BoardObject[]; selectedIds: readonly string[]; hidden: (object: BoardObject) => boolean;
}) {
  const selected = selectedIds.length === 1 ? selectedIds[0] : undefined;
  return objects.map(object => {
    const href = normalizeObjectLink(object.linkUrl);
    return href && !hidden(object) ? <ObjectDestinationLink key={object.id} url={href} objectId={object.id} selected={object.id === selected}/> : null;
  });
}

/** Avertissement avant de quitter le tableau. Le site affiché vient du lien, jamais du texte de l’objet. */
export function LinkWarningDialog({ warning: { href, site, canevif }, userId, restoreFocus, close }: {
  warning: LinkWarning; userId?: string; restoreFocus?: HTMLElement | null; close: () => void;
}) {
  const open = useRef<HTMLAnchorElement>(null);
  return <Dialog title={canevif ? t('Ouvrir ce lien Canevif ?') : t('Ouvrir ce site ?')} icon="link" onClose={close} initialFocus={open} restoreFocus={restoreFocus}>
    <p>{canevif ? t('Ce lien mène à une invitation ou à une autre page de Canevif. Ouvrir une invitation l’utilise.')
      : t('Ce lien quitte Canevif et s’ouvre dans une nouvelle fenêtre.')}</p>
    <p className="link-warning__site">{site}</p>
    {mayImitateSite(href) && <p className="field-hint">{t('Ce nom contient des lettres particulières, qui peuvent imiter celui d’un autre site.')}</p>}
    {!canevif && href.startsWith('http:') && <p className="field-hint">{t('La connexion à ce site n’est pas chiffrée.')}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" onClick={close}>{t('Annuler')}</button>
      <a ref={open} className="button button-primary" href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
        onClick={() => {
          if (!canevif && userId) rememberSite(userId, href);
          // Le navigateur suit d’abord le lien : le retirer pendant le clic l’en empêcherait.
          window.setTimeout(close);
        }}>{rich('Ouvrir<span> {site} dans une nouvelle fenêtre</span>', { span: text => <span className="sr-only">{text}</span>, site })}</a>
    </div>
  </Dialog>;
}

export function LinkCardTitle({ title, save, close }: { title: string; save: (title: string) => Promise<boolean>; close: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const next = text.replace(/\s+/gu, ' ').trim();
    if (next === title) { close(); return; }
    setBusy(true);
    setError('');
    if (await save(next)) close();
    else {
      setBusy(false);
      setError(t('Le titre n’a pas été enregistré. Vérifiez que le tableau est synchronisé, puis réessayez.'));
    }
  }

  useUnsavedWriting(busy || text === title ? '' : text, { brief: true });
  return <Dialog title={t('Titre de la carte')} icon="edit" initialFocus={field} onClose={close}>
    <form onSubmit={event => void submit(event)}>
      <label>{t('Titre')}<input ref={field} value={text} maxLength={linkCardTitleLimit} disabled={busy} onChange={event => setText(event.currentTarget.value)}/></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="submit" className="button button-primary" disabled={busy}>{t('Enregistrer le titre')}</button></div>
    </form>
  </Dialog>;
}

/** Texte lu, dont les adresses se cliquent. `draw` rend un passage avec sa mise en forme : une adresse reste entière, même si un style la coupe. */
export function LinkedText({ text, draw = (from, to) => text.slice(from, to) }: { text: string; draw?: (from: number, to: number) => ReactNode }) {
  const open = useContext(OpenLinkContext);
  let at = 0;
  return splitWebAddresses(text).map(({ text: part, href }, index) => {
    const from = at;
    at += part.length;
    if (!href) return <Fragment key={index}>{draw(from, at)}</Fragment>;
    const secret = secretLink(href);
    // L’adresse entière est sous les yeux : seuls avertissent un lien Canevif, qu’ouvrir peut consommer, et un nom qui peut en imiter un autre.
    const imitates = mayImitateSite(href);
    const follow = (secret || imitates) && open && { onClick: (event: MouseEvent<HTMLElement>) => open(href, event),
      onAuxClick: (event: MouseEvent<HTMLElement>) => { if (event.button === 1) open(href, event); } };
    return <a key={index} href={href} title={siteOf(href)} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" {...follow}>
      {secret ? canevifCardTitle : imitates && !open ? href : draw(from, at)}</a>;
  });
}

/** Liens d’un texte en cours d’écriture, sous son champ. */
export function TextLinks({ text }: { text: string }) {
  const links = [...new Set(splitWebAddresses(text).flatMap(({ href }) => href ?? []))];
  return links.length ? <ul className="text-links" aria-label={t('Liens de la consigne')}>
    {links.map(href => <li key={href}><LinkedText text={href}/></li>)}
  </ul> : null;
}

/**
 * Nom des tableaux Canevif cités par des cartes, tel que le serveur le donne à cette personne. Il n’est que dessiné :
 * les objets gardent « Tableau Canevif », que lisent aussi l’enregistrement, les exports et la recherche.
 */
export function useCanevifCards(objects: readonly BoardObject[], copies: ReadonlyMap<string, SyncedCopyContent>, active: boolean,
  readNames: (signal: AbortSignal) => Promise<ReadonlyMap<string, string>>) {
  const [names, setNames] = useState<ReadonlyMap<string, string>>();
  const cards = useMemo(() => active ? objects.flatMap(object => {
    const card = readLinkCard(object);
    const link = card && !copies.has(object.id) ? canevifLink(card.href, window.location.origin) : undefined;
    // Un titre écrit à la main reste.
    return card && link?.kind === 'board' && object.text === linkCardText(card.href, window.location.origin)
      ? [{ object, href: card.href, boardId: link.boardId }] : [];
  }) : [], [active, copies, objects]);
  const cited = [...new Set(cards.map(({ boardId }) => boardId))].sort().join(' ');
  useEffect(() => {
    setNames(undefined);
    if (!cited) return;
    const controller = new AbortController();
    const read = () => void readNames(controller.signal).then(found => { if (!controller.signal.aborted) setNames(found); }, () => {});
    // Un accès retiré entre-temps retire aussi le nom.
    const returned = () => { if (document.visibilityState === 'visible') read(); };
    read();
    document.addEventListener('visibilitychange', returned);
    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', returned);
    };
  }, [cited, readNames]);
  return useMemo(() => {
    const named = cards.flatMap(({ object, href, boardId }) => {
      const name = names?.get(boardId)?.replace(/\s+/gu, ' ').trim();
      return name ? [{ object, text: linkCardText(href, window.location.origin, name) }] : [];
    });
    if (!named.length) return copies;
    const shown = new Map(copies);
    for (const { object, text } of named) shown.set(object.id, { ...object, type: 'rect', text, textFormat: linkCardFormat(text) });
    return shown;
  }, [cards, copies, names]);
}
