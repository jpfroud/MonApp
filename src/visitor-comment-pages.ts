import type { VisitorNoteComment, VisitorNoteCommentPage } from './visitor-board-api';
import { t } from './i18n/text.ts';

type CommentRead = { kind: 'refresh'; cursor: null } | { kind: 'older' | 'bridge'; cursor: string };

interface CommentBridge {
  comments: VisitorNoteComment[];
  ids: Set<string>;
  anchors: Map<string, number>;
  cursors: Set<string>;
  cursor: string;
}

export function visitorCommentPages() {
  let confirmed: VisitorNoteCommentPage | null = null;
  let bridge: CommentBridge | undefined;
  let pending: CommentRead | undefined;
  let refreshRequested = false;
  let olderRequested = false;

  function next(): CommentRead | undefined {
    // Keep ownership of the exact request until it succeeds, including across quota backoff.
    if (pending) return pending;
    if (bridge) return pending = { kind: 'bridge', cursor: bridge.cursor };
    if (refreshRequested) {
      refreshRequested = false;
      return pending = { kind: 'refresh', cursor: null };
    }
    if (olderRequested) {
      olderRequested = false;
      if (confirmed?.nextCursor) return pending = { kind: 'older', cursor: confirmed.nextCursor };
    }
  }

  function complete(read: CommentRead, page: VisitorNoteCommentPage) {
    if (pending !== read) throw new Error('Unexpected comment page'); // hors traduction : erreur interne, jamais affichée
    if (page.nextCursor !== null && (page.nextCursor === read.cursor || page.comments.length === 0 || bridge?.cursors.has(page.nextCursor))) {
      throw new Error('Comment cursor did not advance'); // hors traduction : erreur interne, jamais affichée
    }
    pending = undefined;

    if (read.kind === 'older' && confirmed) {
      const previous = new Set(confirmed.comments.map(comment => comment.id));
      confirmed = { ...page, comments: [...confirmed.comments, ...page.comments.filter(comment => !previous.has(comment.id))] };
      return confirmed;
    }
    if (!confirmed?.comments.length) {
      confirmed = page;
      return confirmed;
    }

    const assembled = bridge ?? { comments: [], ids: new Set<string>(),
      anchors: new Map(confirmed.comments.map((comment, index) => [comment.id, index])), cursors: new Set<string>(), cursor: '' };
    let overlaps = false;
    for (const comment of page.comments) {
      if (assembled.anchors.has(comment.id)) overlaps = true;
      if (!assembled.ids.has(comment.id)) {
        assembled.ids.add(comment.id);
        assembled.comments.push(comment);
      }
    }

    if (!overlaps && page.nextCursor !== null) {
      // The visible page stays contiguous until enough newer pages have arrived to join it.
      assembled.cursors.add(page.nextCursor);
      assembled.cursor = page.nextCursor;
      bridge = assembled;
      return undefined;
    }

    const last = assembled.comments.at(-1);
    const overlap = last && assembled.anchors.get(last.id);
    const tail = page.nextCursor !== null && overlap !== undefined ? confirmed.comments.slice(overlap + 1) : [];
    confirmed = { ...page, comments: [...assembled.comments, ...tail],
      nextCursor: tail.length ? confirmed.nextCursor : page.nextCursor };
    bridge = undefined;
    return confirmed;
  }

  return {
    refresh() { refreshRequested = true; },
    older() { if (pending?.kind !== 'older') olderRequested = true; },
    next,
    complete,
    contains(id: string) { return confirmed?.comments.some(comment => comment.id === id) ?? false; },
  };
}
