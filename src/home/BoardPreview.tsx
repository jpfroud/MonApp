import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoardSummary } from '../model';
import { readBoardPreview, type PreviewState } from './board-previews';
import { useRevalidation } from './workspace-api';

/** Couverture choisie, sinon image du contenu lue quand la tuile approche de l’écran. */
export default function BoardPreview({ board, accountId, coverUrl }: { board: BoardSummary; accountId: string; coverUrl?: string }) {
  const frame = useRef<HTMLSpanElement>(null);
  const [failedCover, setFailedCover] = useState<string>();
  const [state, setState] = useState<PreviewState>();
  const [attempt, setAttempt] = useState(0);
  const failed = state?.failed === true;
  useRevalidation(useCallback(() => { if (failed) setAttempt(value => value + 1); }, [failed]));
  const showCover = Boolean(coverUrl) && failedCover !== coverUrl;
  const { id, updatedAt } = board;

  useEffect(() => {
    const element = frame.current;
    if (showCover || !element) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void readBoardPreview(accountId, { id, updatedAt }, controller.signal).then(next => {
        if (!controller.signal.aborted) setState(next);
      });
    }, { rootMargin: '160px' });
    observer.observe(element);
    return () => { observer.disconnect(); controller.abort(); };
  }, [accountId, attempt, id, showCover, updatedAt]);

  const image = showCover ? coverUrl : state?.url;
  return <span ref={frame} className="board-thumbnail" aria-hidden="true" data-background={board.background}
    data-preview={showCover ? 'cover' : state?.url ? 'content' : state ? 'empty' : 'waiting'}>
    {image && <img key={image} src={image} alt="" width={480} height={300} loading="lazy" decoding="async" draggable={false}
      onError={() => { if (showCover) setFailedCover(coverUrl); else setState({}); }}/>}
  </span>;
}
