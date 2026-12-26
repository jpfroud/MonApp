import { Archive, ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import type { ArchivedBoard } from './ArchiveLibrary';
import type { BoardBackground } from './board-background';
import { readTagColors, type BoardTag } from './board-tags';
import { defaultBrushPresets } from './brush-settings';
import type BoardCanvas from './Canvas';
import type { ApiRequest, BoardObject, BoardSummary, CameraCommand, Presence } from './model';
import { Dialog } from './ui';
import './archived-board.css';
import { locale, t } from './i18n/text.ts';
import { rich } from './i18n/rich';

export type ArchivedScene = ArchivedBoard & { background: BoardBackground; boardTags: BoardTag[]; objects: BoardObject[];
  textFormats: { objectId: string; format: BoardLabelTextFormat }[] };
const idle = () => {};
const selection: string[] = [];
const peers: Presence[] = [];
const longDate = new Intl.DateTimeFormat(locale, { dateStyle: 'long' });

/** Tableau archivé, tel que son propriétaire l’a laissé : il se regarde, ne se modifie pas, et se restaure d’ici. */
export default function ArchivedBoardView({ Canvas, archive, accountId, request, close, restored }: {
  Canvas: typeof BoardCanvas; archive: ArchivedScene; accountId: string; request: ApiRequest; close: () => void;
  /** `outcome` : ce que la confirmation n’avait pas annoncé. */ restored: (outcome?: string) => void;
}) {
  const [camera, setCamera] = useState<CameraCommand>({ action: 'fit', token: 0 });
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lifetime = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const formats = useMemo(() => new Map(archive.textFormats.map(({ objectId, format }) => [objectId, format])), [archive]);
  const tagColors = useMemo(() => readTagColors(archive.boardTags), [archive]);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const { space } = archive;

  async function restore() {
    const signal = lifetime.current?.signal;
    if (busy || !signal) return;
    setBusy(true);
    setError('');
    try {
      const { board } = await request<{ board: BoardSummary }>(`/boards/${encodeURIComponent(archive.id)}/restore`, 'POST',
        space ? { returnToSpaceId: space.id } : {}, signal, { 'X-Canevif-Account': accountId });
      if (!signal.aborted) restored(space && board.spaceId !== space.id
        ? t('Le salon «\u00a0{name}\u00a0» n’a pas pu reprendre ce tableau. Il est revenu hors de tout salon, pour vous seul.', { name: space.name }) : undefined);
    } catch (failure) {
      if (!signal.aborted) { setError(failure instanceof Error ? failure.message : t('La restauration est indisponible.')); setBusy(false); }
    }
  }

  return <div className="archived-board">
    <header>
      <button type="button" className="icon-button" aria-label={t('Mes tableaux')} title={t('Mes tableaux')} onClick={close}><ArrowLeft size={20} aria-hidden="true"/></button>
      <h1>{archive.name}</h1>
      <button type="button" className="button button-secondary" onClick={() => setCamera(({ token }) => ({ action: 'fit', token: token + 1 }))}>{t('Tout voir')}</button>
    </header>
    <div className="archived-board-banner" role="status"><Archive size={18} aria-hidden="true"/>
      <p>{rich('<strong>Archivé</strong> <rest>le {date}. Lecture seule.</rest>', { strong: text => <strong>{text}</strong>, rest: text => <span>{text}</span>, date: longDate.format(new Date(archive.archivedAt)) })}</p>
      <button ref={trigger} type="button" className="button button-primary" onClick={() => setAsking(true)}>{t('Restaurer')}</button></div>
    <main aria-label={t('Contenu du tableau archivé')}>
      <Canvas objects={archive.objects} background={archive.background} tagColors={tagColors} richTextFormats={formats} selectedIds={selection} peers={peers} canEdit={false}
        tool="hand" brushPresets={defaultBrushPresets} cameraCommand={camera} showCursors={false} onSelection={idle} onToolChange={idle} onOperation={idle} onPresence={idle}/>
    </main>
    {asking && <Dialog title={t('Restaurer le tableau')} icon="boards" initialFocus={cancel} restoreFocus={trigger.current} dismissible={!busy} onClose={() => setAsking(false)}>
      <p className="dialog-subtitle">{space ? t('Il revient dans le salon «\u00a0{name}\u00a0». Les membres du salon y auront accès. Les autres personnes invitées ne reviennent pas.', { name: space.name })
        : t('Il revient comme tableau privé, hors de tout salon. Vous pourrez ensuite choisir avec qui le partager.')}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={busy} onClick={() => setAsking(false)}>{t('Annuler')}</button>
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void restore()}>{busy ? t('Restauration…') : space ? t('Restaurer dans le salon') : t('Restaurer en privé')}</button></div>
    </Dialog>}
  </div>;
}
