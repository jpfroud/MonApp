import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import './directory-groups.css';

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

const updatedDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' });
const countFormat = new Intl.NumberFormat('fr-FR');

function readCatalog(value: unknown): CatalogPage {
  if (!value || typeof value !== 'object' || !('groups' in value) || !Array.isArray(value.groups)) {
    throw new Error('Catalogue indisponible');
  }
  const nextCursor = 'nextCursor' in value ? value.nextCursor : undefined;
  if (nextCursor !== undefined && (typeof nextCursor !== 'string' || !nextCursor)) throw new Error('Pagination indisponible');
  const groups = value.groups.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new Error('Groupe indisponible');
    const { id, displayName, memberCount, lastModified } = entry as Partial<DirectoryGroup>;
    if (typeof id !== 'string' || typeof displayName !== 'string' ||
      typeof memberCount !== 'number' || !Number.isSafeInteger(memberCount) || memberCount < 0 ||
      typeof lastModified !== 'string' || !Number.isFinite(Date.parse(lastModified))) {
      throw new Error('Groupe indisponible');
    }
    return { id, displayName, memberCount, lastModified };
  });
  return { groups, nextCursor };
}

function DirectoryGroupList({ organizationId, accountId, titleId, title }: Props & {
  titleId: string;
  title: RefObject<HTMLElement | null>;
}) {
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
      headers: { 'X-MonApp-Account': accountId },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
    }).then(async response => {
      if (controller.signal.aborted) return;
      if (response.status === 409 && query.cursor) { setCatalog({ status: 'cursor-changed' }); return; }
      if (!response.ok) throw new Error('Catalogue indisponible');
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

  return <section className="directory-groups workspace-details-content" aria-labelledby={titleId}>
    {catalog.status === 'loading' && <p className="directory-groups-message" role="status">Chargement des groupes…</p>}
    {(catalog.status === 'error' || catalog.status === 'cursor-changed') && <div className="directory-groups-feedback">
      <p className="directory-groups-message" role="alert">{catalog.status === 'error' ? 'Le catalogue des groupes est indisponible.' : 'Le catalogue des groupes a changé.'}</p>
      <button type="button" className="text-button" onClick={() => load(catalog.status === 'error' ? query.cursor : null)}>Réessayer</button>
    </div>}
    {catalog.status === 'loaded' && (catalog.groups.length === 0
      ? <p className="directory-groups-message" role="status">Aucun groupe d’annuaire.</p>
      : <ul className="directory-groups-list" role="list" aria-labelledby={titleId} tabIndex={0}>
        {catalog.groups.map(group => <li key={group.id}>
          <strong>{group.displayName}</strong>
          <div className="directory-groups-meta">
            <span>{countFormat.format(group.memberCount)} {group.memberCount < 2 ? 'membre' : 'membres'}</span>
            <span>Mis à jour le <time dateTime={group.lastModified}>{updatedDate.format(new Date(group.lastModified))}</time></span>
          </div>
        </li>)}
      </ul>)}
    {catalog.status === 'loaded' && <div className="directory-groups-feedback">
      <button type="button" className="text-button" onClick={() => load(null)}>{query.cursor ? 'Revenir au début' : 'Actualiser le catalogue'}</button>
      {catalog.nextCursor && <button type="button" className="text-button" onClick={() => load(catalog.nextCursor ?? null)}>Groupes suivants</button>}
    </div>}
  </section>;
}

function ScopedDirectoryGroups(props: Props) {
  const titleId = useId();
  const title = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  return <details className="workspace-details" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary id={titleId} ref={title}>Groupes d’annuaire</summary>
    {open && <DirectoryGroupList {...props} titleId={titleId} title={title}/>}
  </details>;
}

export default function DirectoryGroups(props: Props) {
  return <ScopedDirectoryGroups {...props} key={JSON.stringify([props.accountId, props.organizationId])}/>;
}
