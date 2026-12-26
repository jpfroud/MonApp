import type { MermaidSequence } from './mermaid-sequence';
import type { BoardObject, Point } from './model';
import { t } from './i18n/text.ts';

const margin = 128;
const laneGap = 264;
const headerWidth = 180;
const headerFont = 18;
const noteWidth = 240;
const noteFont = 17;

function textHeight(text: string, width: number, fontSize: number) {
  // Allow a full em per glyph so that wide characters and manual line breaks fit.
  const charsPerLine = Math.max(1, Math.floor((width - 32) / fontSize));
  const lines = text.split('\n').reduce((total, line) =>
    total + Math.max(1, Math.ceil(Array.from(line).length / charsPerLine)), 0);
  return Math.max(68, Math.ceil(lines * fontSize * 1.35) + 34);
}

function line(id: string, type: 'line' | 'connector', start: Point, end: Point): BoardObject {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return { id, type, x, y, w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y),
    points: [start, end].map(point => ({ x: point.x - x, y: point.y - y })),
    lineRoute: 'straight', stroke: '#52697a', strokeWidth: 2 };
}

export function mermaidSequenceObjects(diagram: MermaidSequence, id: () => string = () => crypto.randomUUID()): BoardObject[] {
  if (!diagram.participants.length) return [];

  const height = Math.max(...diagram.participants.map(participant =>
    textHeight(participant.label, participant.type === 'actor' ? headerWidth - 36 : headerWidth, headerFont)));
  const lanes = new Map(diagram.participants.map((participant, index) => [
    participant.id,
    { x: margin + headerWidth / 2 + index * laneGap, groupId: id(), participant },
  ]));
  const headerBottom = margin + height;
  let cursor = headerBottom + 44;
  const eventObjects: BoardObject[] = [];
  let messageNumber = 0;

  function lane(participant: string) {
    const result = lanes.get(participant);
    if (!result) throw new Error(t('La séquence référence un participant absent.'));
    return result;
  }

  function anchor(x: number, y: number, groupId: string, loop: boolean) {
    const h = loop ? 64 : 6;
    const object: BoardObject = { id: id(), type: 'rect', x: x - 3, y: y - h / 2, w: 6, h,
      opacity: 0, groupId, layer: -2 };
    eventObjects.push(object);
    return object.id;
  }

  for (const event of diagram.events) {
    if (event.kind === 'note') {
      const centers = event.participants.map(participant => lane(participant).x);
      const left = Math.min(...centers);
      const right = Math.max(...centers);
      const w = Math.max(noteWidth, right - left + headerWidth);
      let x = (left + right - w) / 2;
      if (event.position === 'left') x = left - w - 18;
      if (event.position === 'right') x = right + 18;
      const h = textHeight(event.label, w, noteFont);
      eventObjects.push({ id: id(), type: 'rect', shape: 'rounded-rectangle', x, y: cursor, w, h,
        text: event.label, fill: '#fff4cd', stroke: '#936e31', strokeWidth: 2, textColor: '#493b25', fontSize: noteFont });
      cursor += h + 30;
      continue;
    }

    const from = lane(event.from);
    const to = lane(event.to);
    const y = cursor + 30;
    const loop = from === to;
    const fromId = anchor(from.x, y, from.groupId, loop);
    const toId = loop ? fromId : anchor(to.x, y, to.groupId, false);
    const message = line(id(), 'connector', { x: from.x, y: loop ? y - 9.6 : y }, { x: to.x, y: loop ? y + 9.6 : y });
    const label = diagram.autonumber ? `${++messageNumber}. ${event.label}`.trimEnd() : event.label;
    eventObjects.push({ ...message, fromId, toId, lineAnchors: 'center', linePattern: event.style,
      lineEndArrow: event.arrow ? 'arrow' : 'none', stroke: '#3b5970', strokeWidth: 2.5,
      fontSize: 17, textColor: '#274058', layer: -1, ...(label && { text: label }) });
    cursor += loop ? 106 : 74;
  }

  const participants = [...lanes.values()].flatMap(({ x, groupId, participant }) => {
    const actor = participant.type === 'actor';
    const rail = line(id(), 'line', { x, y: headerBottom }, { x, y: cursor + 12 });
    const header: BoardObject = { id: groupId, groupId, type: actor ? 'ellipse' : 'rect',
      shape: actor ? 'ellipse' : 'rounded-rectangle', x: x - headerWidth / 2, y: margin, w: headerWidth, h: height,
      text: participant.label, textAlign: 'center', fontWeight: 'bold', fontSize: headerFont, strokeWidth: 2,
      fill: actor ? '#e6eefa' : '#e3f3ef', stroke: actor ? '#526d99' : '#427769', textColor: '#233b49' };
    const lifeline: BoardObject = { ...rail, groupId, linePattern: 'dashed', stroke: '#718393', layer: -3 };
    return [lifeline, header];
  });
  return [...participants, ...eventObjects];
}
