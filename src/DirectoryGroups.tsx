import { useEffect, useRef, useState } from 'react';
import SettingsBlock from './admin/shared';
import './directory-groups.css';
import { locale, plural, t } from './i18n/text.ts';
import { rich } from './i18n/rich';

interface Props {
  organizationId: string;
  accountId: string;
}

interface DirectoryGroup {
  id: string;
  displayName: string;
  memberCount: number;
  lastModified: string;
}

type CatalogPage = { groups: DirectoryGroup[]; nextCursor?: string };
type Catalog = { status: 'loading' | 'error' | 'cursor-changed' } | ({ status: 'loaded' } & CatalogPage);

const updatedDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
const countFormat = new Intl.NumberFormat(locale);

function readCatalog(value: unknown): CatalogPage {
  if (!value || typeof value !== 'object' || !('groups' in value) || !Array.isArray(value.groups)) {
    throw new Error(t('Catalogue indisponible'));
  }
  const nextCursor = 'nextCursor' in value ? value.nextCursor : undefined;
  if (nextCursor !== undefined && (typeof nextCursor !== 'string' || !nextCursor)) throw new Error(t('Pagination indisponible'));
  const groups = value.groups.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new Error(t('Groupe indisponible'));
    const { id, displayName, memberCount, lastModified } = entry as Partial<DirectoryGroup>;
    if (typeof id !== 'string' || typeof displayName !== 'string' ||
      typeof memberCount !== 'number' || !Number.isSafeInteger(memberCount) || memberCount < 0 ||
      typeof lastModified !== 'string' || !Number.isFinite(Date.parse(lastModified))) {
      throw new Error(t('Groupe indisponible'));
    }
    return { id, displayName, memberCount, lastModified };
  });
  return { groups, nextCursor };
}

function DirectoryGroupList({ organizationId, accountId }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState<{ cursor: string | null; attempt: number }>({ cursor: null, attempt: 0 });
  const [catalog, setCatalog] = useState<Catalog>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    const suffix = query.cursor ? `?cursor=${encodeURIComponent(query.cursor)}` : '';
    const path = `/api/organizations/${encodeURIComponent(organizationId)}/directory-groups${suffix}`;
    void fetch(path, {
      mode: 'same-origin',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'X-Canevif-Account': accountId },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
    }).then(async response => {
      if (controller.signal.aborted) return;
      if (response.status === 409 && query.cursor) { setCatalog({ status: 'cursor-changed' }); return; }
      if (!response.ok) throw new Error(t('Catalogue indisponible'));
      const page = readCatalog(await response.json());
      if (!controller.signal.aborted) setCatalog({ status: 'loaded', ...page });
    }).catch(() => {
      if (!controller.signal.aborted) setCatalog({ status: 'error' });
    });
    return () => controller.abort();
  }, [accountId, organizationId, query]);

  function load(cursor: string | null) {
    title.current?.focus();
    setCatalog({ status: 'loading' });
    setQuery(previous => ({ cursor, attempt: previous.attempt + 1 }));
  }

  return <SettingsBlock title={t('Groupes d’annuaire')} className="directory-groups" titleRef={title}>
    {catalog.status === 'loading' && <p className="directory-groups-message" role="status">{t('Chargement des groupes…')}</p>}
    {(catalog.status === 'error' || catalog.status === 'cursor-changed') && <div className="directory-groups-feedback">
      <p className="directory-groups-message" role="alert">{catalog.status === 'error' ? t('Le catalogue des groupes est indisponible.') : t('Le catalogue des groupes a changé.')}</p>
      <button type="button" className="text-button" onClick={() => load(catalog.status === 'error' ? query.cursor : null)}>{t('Réessayer')}</button>
    </div>}
    {catalog.status === 'loaded' && (catalog.groups.length === 0
      ? <p className="directory-groups-message" role="status">{t('Aucun groupe d’annuaire.')}</p>
      : <ul className="directory-groups-list" role="list" aria-label={t('Groupes d’annuaire')} tabIndex={0}>
        {catalog.groups.map(group => <li key={group.id}>
          <strong>{group.displayName}</strong>
          <div className="directory-groups-meta">
            <span>{plural(group.memberCount, '{count} membre', '{count} membres', { count: countFormat.format(group.memberCount) })}</span>
            <span>{rich('Mis à jour le {date}', { date: <time dateTime={group.lastModified}>{updatedDate.format(new Date(group.lastModified))}</time> })}</span>
          </div>
        </li>)}
      </ul>)}
    {catalog.status === 'loaded' && <div className="directory-groups-feedback">
      <button type="button" className="text-button" onClick={() => load(null)}>{query.cursor ? t('Revenir au début') : t('Actualiser le catalogue')}</button>
      {catalog.nextCursor && <button type="button" className="text-button" onClick={() => load(catalog.nextCursor ?? null)}>{t('Groupes suivants')}</button>}
    </div>}
  </SettingsBlock>;
}

export default function DirectoryGroups(props: Props) {
  return <DirectoryGroupList {...props} key={JSON.stringify([props.accountId, props.organizationId])}/>;
}
