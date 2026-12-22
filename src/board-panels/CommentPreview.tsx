import type { HTMLAttributes, Ref } from 'react';
import type { CanvasCommentPin } from '../model';
import { Avatar } from '../ui';
import { commentDate } from './comment-threads';

/** Aperçu d’un fil au survol ou au clavier : ce que sa carte montre déjà, en bref. */
export default function CommentPreview({ ref, id, pin: { authorName, color, createdAt, preview, count }, ...handlers }: {
  ref: Ref<HTMLDivElement>;
  id: string;
  pin: CanvasCommentPin;
} & Pick<HTMLAttributes<HTMLDivElement>, 'onPointerEnter' | 'onPointerLeave' | 'onClick'>) {
  const replies = count - 1;
  return <div ref={ref} id={id} className="comment-preview" role="tooltip" {...handlers}>
    <Avatar name={authorName} color={color} small decorative/>
    <div className="comment-message__head"><strong>{authorName}</strong> {createdAt && <time dateTime={createdAt}>{commentDate(createdAt)}</time>}</div>
    <p>{preview}</p>
    <span className="comment-preview__replies">{replies > 0 ? `${replies} réponse${replies > 1 ? 's' : ''}` : 'Aucune réponse'}</span>
  </div>;
}
