import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { defaultBrushPresets } from './brush-settings';
import type Canvas from './Canvas';
import type { BoardBackground } from './board-background';
import type { TagColors } from './board-tags';
import type { DiagramFrameProjection, DiagramMoveDirection } from './diagram-frame';
import type { BoardObject, CameraCommand, Presence } from './model';
import './diagram-frame-viewer.css';
import { t } from './i18n/text.ts';

const noPeers: Presence[] = [];
const ignore = () => {};
const pageSize = 48;
const moveActions = [['left', t('Vers la gauche')], ['right', t('Vers la droite')], ['up', t('Vers le haut')], ['down', t('Vers le bas')]] as const;

export interface DiagramMoveControls {
  allows: (object: BoardObject) => boolean;
  send: (object: BoardObject, direction: DiagramMoveDirection, complete: (message?: string) => void) => string | undefined;
}

function itemLabel(object: BoardObject, describe: (object: BoardObject) => string) {
  if (object.type === 'table' || object.type === 'document' || object.type === 'chart' || object.type === 'code') return describe(object);
  return object.text?.trim().slice(0, 160) || describe(object);
}

export default function DiagramFrameViewer({ BoardCanvas, projection, background, tagColors, describe, moves, exit }: {
  BoardCanvas: typeof Canvas;
  projection: DiagramFrameProjection;
  background?: BoardBackground;
  tagColors?: TagColors;
  describe: (object: BoardObject) => string;
  moves?: DiagramMoveControls;
  exit: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const outlineHeading = useRef<HTMLHeadingElement>(null);
  const selectedOutlineRow = useRef<HTMLButtonElement>(null);
  const moveGroup = useRef<HTMLDivElement | null>(null);
  const restoreMoveFocus = useRef(false);
  const bindMoveGroup = useCallback((element: HTMLDivElement | null) => {
    if (!element && moveGroup.current?.contains(document.activeElement)) restoreMoveFocus.current = true;
    moveGroup.current = element;
  }, []);
  const [selectedId, setSelectedId] = useState(projection.frame.id);
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [camera, setCamera] = useState<CameraCommand>();
  const [moveStatus, setMoveStatus] = useState<{ objectId: string; sending: boolean; message: string }>();
  const moveInFlight = useRef(false);
  const { frame, objects } = projection;
  const selected = objects.find(object => object.id === selectedId);
  const canMoveSelection = Boolean(selected && moves?.allows(selected));
  const pageCount = Math.max(1, Math.ceil(objects.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);

  useLayoutEffect(() => title.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => {
    if (canMoveSelection || !restoreMoveFocus.current) return;
    restoreMoveFocus.current = false;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    (selectedOutlineRow.current ?? outlineHeading.current)?.focus({ preventScroll: true });
  }, [canMoveSelection]);
  useLayoutEffect(() => {
    if (!selected) setSelectedId(frame.id);
    if (page !== currentPage) setPage(currentPage);
  }, [selected, frame.id, page, currentPage]);

  function move(direction: DiagramMoveDirection) {
    if (!selected || !moves?.allows(selected) || moveInFlight.current) return;
    const objectId = selected.id;
    moveInFlight.current = true;
    setMoveStatus({ objectId, sending: true, message: t('Déplacement en attente de confirmation.') });
    const complete = (message?: string) => {
      moveInFlight.current = false;
      setMoveStatus({ objectId, sending: false, message: message ?? t('Déplacement enregistré.') });
    };
    const refusal = moves.send(selected, direction, complete);
    if (refusal) complete(refusal);
  }

  function command(action: 'fit' | 'in' | 'out') {
    setCamera(current => ({ action, token: (current?.token ?? 0) + 1 }));
  }

  return <div className="board-app diagram-frame-viewer" id="board-app">
    <header className="diagram-frame-viewer__header">
      <div>
        <h1 ref={title} tabIndex={-1}>{itemLabel(frame, describe)}</h1>
        <span>{moves ? t('Diagramme') : t('Diagramme en lecture seule')}</span>
      </div>
      <button type="button" className="button button-secondary" onClick={exit}>{t('Revenir au tableau')}</button>
    </header>
    <main className="work-area diagram-frame-viewer__workspace" aria-label={t('Consultation du diagramme')}>
      <div className="canvas-area">
        <BoardCanvas objects={objects} selectedIds={selected ? [selected.id] : []} tool="select" peers={noPeers} canEdit={false}
          brushPresets={defaultBrushPresets} background={background} tagColors={tagColors} cameraCommand={camera}
          onSelection={ids => setSelectedId(ids[0] ?? frame.id)} onZoomChange={value => setZoom(Math.round(value * 100))}
          onToolChange={ignore} onOperation={ignore} onPresence={ignore}/>
        <div className="diagram-frame-viewer__zoom" role="group" aria-label={t('Zoom du diagramme')}>
          <button type="button" className="button button-secondary" onClick={() => command('out')} aria-label={t('Réduire le diagramme')}>−</button>
          <button type="button" className="button button-secondary" onClick={() => command('fit')} aria-label={t('Ajuster le diagramme à l’écran')}>{zoom}%</button>
          <button type="button" className="button button-secondary" onClick={() => command('in')} aria-label={t('Agrandir le diagramme')}>+</button>
        </div>
      </div>
      <aside className="diagram-frame-viewer__sidebar" aria-label={t('Détails du diagramme')}>
        <section aria-labelledby="diagram-frame-properties">
          <h2 id="diagram-frame-properties">{t('Propriétés du diagramme')}</h2>
          {selected && <div className="diagram-frame-viewer__selection">
            <strong>{itemLabel(selected, describe)}</strong>
            <span>{describe(selected)}</span>
          </div>}
          {canMoveSelection && <div ref={bindMoveGroup} className="diagram-frame-viewer__move" role="group" aria-label={t('Déplacer la forme')}>
            {moveActions.map(([direction, label]) => <button key={direction} className="button button-secondary" type="button"
              aria-disabled={Boolean(moveStatus?.sending)} onClick={() => move(direction)}>{label}</button>)}
          </div>}
          {moves && <div className="diagram-frame-viewer__move-status" role="status">
            {moveStatus && (moveStatus.sending || moveStatus.objectId === selected?.id) && moveStatus.message}
          </div>}
        </section>
        <section aria-labelledby="diagram-frame-outline">
          <h2 id="diagram-frame-outline" ref={outlineHeading} tabIndex={-1}>{t('Plan du diagramme')}</h2>
          <ul className="diagram-frame-viewer__outline">
            {objects.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(object =>
              <li key={object.id}><button type="button" className="button button-secondary" aria-pressed={object.id === selected?.id}
                ref={object.id === selected?.id ? selectedOutlineRow : undefined} onClick={() => {
                  setSelectedId(object.id);
                  setCamera(current => ({ action: 'center', bounds: object, token: (current?.token ?? 0) + 1 }));
                }}>{itemLabel(object, describe)}</button></li>,
            )}
          </ul>
          {pageCount > 1 && <div className="diagram-frame-viewer__pagination" aria-label={t('Pages du plan')}>
            <button type="button" className="button button-secondary" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>{t('Précédente')}</button>
            <span>{currentPage + 1} / {pageCount}</span>
            <button type="button" className="button button-secondary" disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>{t('Suivante')}</button>
          </div>}
        </section>
      </aside>
    </main>
  </div>;
}
