import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { commentCardSpot, layoutCommentPins, pointPinSpot } from '../../src/board-panels/comment-pin-layout.ts';
import { commentAnchor, commentDate, commentPlace, commentPoint, commentThreads, memberColor, neighbourThread, sameCommentPlace, threadMessages } from '../../src/board-panels/comment-threads.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const comment = (id, fields = {}) => ({ id, parentId: null, objectId: null, deletedAt: null, text: id, ...fields });
const shape = threads => threads.map(({ root, replies }) => [root.id, ...replies.map(reply => reply.id)]);

test('threads gather their replies and drop what was deleted, except the comment a link names', () => {
  const comments = [comment('a'), comment('b'), comment('a1', { parentId: 'a' }), comment('b1', { parentId: 'b' }), comment('a2', { parentId: 'a1' }),
    comment('gone', { deletedAt: '2026-01-01' }), comment('a3', { parentId: 'a', deletedAt: '2026-01-01' }),
    comment('emptied', { deletedAt: '2026-01-01' }), comment('answer', { parentId: 'emptied' })];
  assert.deepEqual(shape(commentThreads(comments)), [['a', 'a1', 'a2'], ['b', 'b1'], ['emptied', 'answer']]);
  assert.deepEqual(shape(commentThreads(comments, 'gone')), [['a', 'a1', 'a2'], ['b', 'b1'], ['gone'], ['emptied', 'answer']]);
  assert.deepEqual(shape(commentThreads(comments, 'a3')), [['a', 'a1', 'a2', 'a3'], ['b', 'b1'], ['emptied', 'answer']]);
  const [, , emptied] = commentThreads(comments);
  assert.deepEqual(threadMessages(emptied).map(({ id }) => id), ['answer'], 'a pin names the first person whose text remains');
  assert.deepEqual(commentThreads([]), []);
});

test('previous and next go round the displayed list from any thread', () => {
  const threads = commentThreads(['a', 'b', 'c'].map(id => comment(id)));
  const visit = (from, step) => neighbourThread(threads, from, step)?.root.id;
  assert.deepEqual(['a', 'b', 'c'].map(id => visit(id, 1)), ['b', 'c', 'a']);
  assert.deepEqual(['a', 'b', 'c'].map(id => visit(id, -1)), ['c', 'a', 'b']);
  assert.deepEqual([visit(undefined, 1), visit(undefined, -1), visit('closed', 1)], ['a', 'c', 'a']);
  assert.equal(neighbourThread([], 'a', 1), undefined);
});

test('a place is an object or a whole point kept inside the canvas', () => {
  assert.deepEqual(commentPlace(comment('a', { objectId: 'note' })), { objectId: 'note' });
  assert.deepEqual(commentPlace(comment('a', { position: { x: 0, y: 0 } })), { position: { x: 0, y: 0 } });
  assert.equal(commentPlace(comment('a')), undefined);
  assert.deepEqual(commentPoint({ x: -12.4, y: 8.6 }), { x: -12, y: 9 });
  const area = { x: -100, y: -50, w: 200, h: 100 };
  assert.deepEqual(commentPoint({ x: 400, y: -400 }, area), { x: 100, y: -50 });
  assert.deepEqual(commentPoint({ x: 12.2, y: 13.7 }, area), { x: 12, y: 14 });
  assert.equal(sameCommentPlace({ objectId: 'note' }, { objectId: 'note' }), true);
  assert.equal(sameCommentPlace({ position: { x: 1, y: 2 } }, { position: { x: 1, y: 2 } }), true);
  for (const [a, b] of [[{ objectId: 'note' }, { objectId: 'autre' }], [{ position: { x: 1, y: 2 } }, { position: { x: 1, y: 3 } }],
    [{ objectId: 'note' }, { position: { x: 1, y: 2 } }], [undefined, { objectId: 'note' }], [{ position: { x: 1, y: 2 } }, undefined]]) {
    assert.equal(sameCommentPlace(a, b), false);
  }
  assert.equal(sameCommentPlace(undefined, undefined), true);
});

test('a pin keeps its last anchor while its object leaves or comes back', () => {
  const note = { id: 'note', type: 'sticky', x: 40, y: 60, w: 180, h: 180 };
  const [board, emptied] = [new Map([['note', note]]), new Map()];
  const [onNote, left] = [{ objectId: 'note' }, { position: { x: 208, y: 108 } }];
  const attached = commentAnchor(onNote, board);
  assert.deepEqual(attached, { object: note });
  assert.equal(commentAnchor(onNote, emptied, attached), attached, 'the object leaves before its threads');
  for (const objects of [board, emptied]) assert.equal(commentAnchor(left, objects, attached), attached, 'the threads stay where it carried them');
  const elsewhere = { position: { x: 208, y: 109 } };
  assert.equal(commentAnchor(elsewhere, board, attached), elsewhere);
  assert.equal(commentAnchor(left, emptied), left);
  assert.equal(commentAnchor(onNote, emptied, left), left, 'the threads come back before the object');
  assert.deepEqual(commentAnchor(onNote, board, left), attached);
  assert.equal(commentAnchor(onNote, emptied), undefined);
});

test('a date shows the time today, then the day, then the year', () => {
  const now = new Date(2026, 11, 22, 18, 0);
  assert.equal(commentDate(new Date(2026, 11, 22, 9, 5).toISOString(), now), '09:05');
  assert.equal(commentDate(new Date(2026, 11, 21, 23, 59).toISOString(), now), '21 déc.');
  assert.match(commentDate(new Date(2025, 11, 22, 9, 5).toISOString(), now), /^22 déc\. 2025$/u);
  assert.equal(commentDate('', now), '');
});

const view = { width: 1000, height: 700, size: 36, spacing: 24, obstacles: [] };
const point = (id, x, y) => ({ id, box: { x, y, width: 0, height: 0 } });
const on = (id, box) => ({ id, box });
const apart = (a, b, distance) => Math.abs(a.x - b.x) >= distance || Math.abs(a.y - b.y) >= distance;

test('a pin puts its tip on a free point, and bites the right edge of its object below the corner', () => {
  const box = { x: 200, y: 100, width: 160, height: 120 };
  const spots = layoutCommentPins([point('free', 500, 400), on('first', box), on('second', box), point('line', 700, 300), point('left', 500, 400)], view);
  assert.deepEqual(spots.get('free'), { x: 500, y: 364 });
  assert.deepEqual(spots.get('free'), pointPinSpot({ x: 500, y: 400 }, 36));
  assert.deepEqual(spots.get('first'), { x: 348, y: 112 });
  assert.deepEqual(spots.get('second'), { x: 348, y: 152 }, 'a second thread stands under the first');
  assert.deepEqual(spots.get('left'), { x: 500, y: 404 }, 'and so it does on a free point');
  assert.deepEqual(spots.get('line'), { x: 700, y: 264 }, 'a line only has its middle');
  const tiny = layoutCommentPins([on('tiny', { x: 200, y: 100, width: 6, height: 6 })], view).get('tiny');
  assert.deepEqual(tiny, { x: 204, y: 102 }, 'a tiny object stays visible beside its pin');
});

test('pins stay in the view, outside the bars and apart, and none is lost when there is no room', () => {
  const bars = [{ x: 0, y: 0, width: 1000, height: 60 }, { x: 0, y: 640, width: 1000, height: 60 }, { x: 0, y: 200, width: 60, height: 300 }];
  const inBars = [point('top', 400, 50), point('bottom', 400, 690), point('side', 10, 350), point('corner', -500, -500), point('far', 5000, 5000)];
  const spots = layoutCommentPins(inBars, { ...view, obstacles: bars });
  assert.equal(spots.size, inBars.length);
  for (const [id, { x, y }] of spots) {
    assert.ok(x >= 8 && y >= 8 && x + 36 <= 992 && y + 36 <= 692, id);
    assert.ok(bars.every(bar => x >= bar.x + bar.width || x + 36 <= bar.x || y >= bar.y + bar.height || y + 36 <= bar.y), id);
  }
  assert.ok(Math.abs(spots.get('top').x - 400) <= 1 && spots.get('top').y < 80, 'the nearest free place is just under the bar');

  const pile = layoutCommentPins(Array.from({ length: 8 }, (_, index) => point(String(index), 500, 350)), view);
  const placed = [...pile.values()];
  assert.deepEqual(placed[0], { x: 500, y: 314 });
  for (const [index, spot] of placed.entries()) for (const other of placed.slice(index + 1)) assert.ok(apart(spot, other, 24), JSON.stringify([spot, other]));

  const crowded = layoutCommentPins(Array.from({ length: 200 }, (_, index) => point(String(index), 30, 30)), { ...view, width: 90, height: 90 });
  assert.equal(crowded.size, 200);
  for (const { x, y } of crowded.values()) assert.ok(x >= 8 && y >= 8 && x + 36 <= 82 && y + 36 <= 82);
  const narrow = layoutCommentPins([point('narrow', 5, 5)], { ...view, width: 20, height: 20 }).get('narrow');
  assert.deepEqual(narrow, { x: 8, y: 8 });
});

test('a card opens to the right of its pin, else to the left, below or above, and never leaves the free area', () => {
  const free = { x: 70, y: 70, width: 900, height: 600 };
  const card = { width: 324, height: 260 };
  assert.deepEqual(commentCardSpot({ x: 300, y: 200 }, 36, card, free), { x: 344, y: 192 });
  assert.deepEqual(commentCardSpot({ x: 800, y: 200 }, 36, card, free), { x: 468, y: 192 });
  assert.deepEqual(commentCardSpot({ x: 300, y: 640 }, 36, card, free), { x: 344, y: 402 }, 'the card slides up instead of leaving at the bottom');
  assert.deepEqual(commentCardSpot({ x: 300, y: 0 }, 36, card, free), { x: 344, y: 78 });
  assert.deepEqual(commentCardSpot({ x: 8, y: 640 }, 36, card, free), { x: 78, y: 402 }, 'a pin under the toolbar keeps its card on the right');
  // Trop étroit pour les deux côtés : dessous, sinon dessus.
  const narrow = { ...free, width: 400 };
  assert.deepEqual(commentCardSpot({ x: 250, y: 200 }, 36, card, narrow), { x: 106, y: 244 });
  assert.deepEqual(commentCardSpot({ x: 250, y: 500 }, 36, card, narrow), { x: 106, y: 232 });
  // Trop petit partout : elle recouvre la pastille plutôt que de sortir.
  assert.deepEqual(commentCardSpot({ x: 100, y: 100 }, 36, { width: 324, height: 900 }, { ...free, width: 200 }), { x: 78, y: 78 });
});

test('a pin wears the colour the board already gives its author', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  for (const name of ['Nour', 'Lou', 'Camille']) {
    const user = await account(app.url, name);
    const { data: { user: { id } } } = await request(app.url, '/api/auth/me', { cookie: user.cookie });
    const { data: { board } } = await request(app.url, '/api/boards', { cookie: user.cookie, method: 'POST', body: { name: 'Couleurs' } });
    const live = connectBoard(app.url, board.id, user.cookie);
    await live.open;
    const { peers } = await live.next(({ type, peers = [] }) => type === 'presence' && peers.some(({ userId }) => userId === id));
    assert.equal(memberColor(id), peers.find(({ userId }) => userId === id).color);
    await live.close();
  }
  assert.match(memberColor(randomUUID()), /^#[0-9a-f]{6}$/u);
  assert.match(memberColor('visiteur'), /^#[0-9a-f]{6}$/u, 'an unusual identifier still has a colour');
});
