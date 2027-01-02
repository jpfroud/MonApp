import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTimeline, calendarDate, firstWeekday, formatTimelineDate, localToday, parseCalendarDay, resizeTimelineRange, shiftTimelineRange, timelineCardRange, timelineWindow, weekOffset } from '../../src/timeline.ts';

const day = value => {
  const result = parseCalendarDay(value);
  assert.notEqual(result, null, value);
  return result;
};
const range = (start, end = start) => ({ startDay: day(start), endDay: day(end) });

test('calendar days accept four-digit Gregorian dates without normalizing invalid dates', () => {
  for (const date of ['0001-01-01', '0004-02-29', '0099-12-31', '0100-01-01', '2000-02-29', '2024-02-29', '9999-12-31']) {
    assert.equal(calendarDate(day(date)), date);
  }
  assert.equal(day('1970-01-01'), 0);
  assert.equal(day('1969-12-31'), -1);
  assert.equal(day('0100-01-01') - day('0099-12-31'), 1);
  for (const date of [null, undefined, '', '0000-12-31', '10000-01-01', '0099-2-03', '0100-02-29', '1900-02-29',
    '2026-02-29', '2026-04-31', '2026-11-00', '2026-00-12', '2026-13-01', '2026-01-01\n', '2026-01-01T12:00:00Z']) {
    assert.equal(parseCalendarDay(date), null);
  }
  assert.equal(calendarDate(day('0001-01-01') - 1), null);
  assert.equal(calendarDate(day('9999-12-31') + 1), null);
  assert.equal(formatTimelineDate(day('2024-02-29')), '29 février 2024');
  assert.equal(formatTimelineDate(Infinity), '');
});

test('date movement uses integral UTC days through leap dates and daylight saving transitions', () => {
  const leap = range('2024-02-28', '2024-03-01');
  assert.deepEqual(shiftTimelineRange(leap, 1), range('2024-02-29', '2024-03-02'));
  assert.deepEqual(shiftTimelineRange(leap, -1), range('2024-02-27', '2024-02-29'));
  assert.deepEqual(shiftTimelineRange(range('2026-03-27', '2026-03-30'), 1), range('2026-03-28', '2026-03-31'));
  assert.deepEqual(shiftTimelineRange(range('2026-10-24', '2026-10-26'), 1), range('2026-10-25', '2026-10-27'));
  assert.equal(day('2026-03-30') - day('2026-03-28'), 2);
  assert.equal(day('2026-10-26') - day('2026-10-24'), 2);
  assert.equal(shiftTimelineRange(range('9999-12-30', '9999-12-31'), 1), null);
  assert.equal(shiftTimelineRange(range('0001-01-01'), -1), null);
  assert.equal(shiftTimelineRange(range('2026-11-07', '2026-11-03'), 1), null);
  assert.equal(shiftTimelineRange(leap, 1.25), null);
});

test('windows begin on Monday, the first of the month, or the first of a calendar quarter', () => {
  assert.deepEqual(timelineWindow(day('2026-11-01'), 'week'), range('2026-10-26', '2026-11-01'));
  assert.deepEqual(timelineWindow(day('1970-01-01'), 'week'), range('1969-12-29', '1970-01-04'));
  assert.deepEqual(timelineWindow(day('2026-11-01'), 'week', 1), range('2026-11-02', '2026-11-08'));
  assert.deepEqual(timelineWindow(day('2024-03-31'), 'month', -1), range('2024-02-01', '2024-02-29'));
  assert.deepEqual(timelineWindow(day('2026-12-31'), 'month', 1), range('2027-01-01', '2027-01-31'));
  assert.deepEqual(timelineWindow(day('2026-11-30'), 'quarter'), range('2026-10-01', '2026-12-31'));
  assert.deepEqual(timelineWindow(day('2026-11-30'), 'quarter', 1), range('2027-01-01', '2027-03-31'));
  assert.deepEqual(timelineWindow(day('0001-01-01'), 'week'), range('0001-01-01', '0001-01-07'));
  assert.deepEqual(timelineWindow(day('9999-12-31'), 'week'), range('9999-12-27', '9999-12-31'));
  for (const scale of ['week', 'month', 'quarter']) {
    assert.equal(timelineWindow(day('0001-01-01'), scale, -1), null);
    assert.equal(timelineWindow(day('9999-12-31'), scale, 1), null);
    assert.equal(timelineWindow(day('2026-11-30'), scale, Number.MAX_SAFE_INTEGER), null);
    assert.equal(timelineWindow(NaN, scale), null);
  }
});

test('week, month and quarter columns cover their complete window with French labels', () => {
  const window = timelineWindow(day('2026-11-04'), 'month');
  const { columns } = buildTimeline([], window, 'month');
  assert.deepEqual(columns.map(({ startDay, endDay }) => [calendarDate(startDay), calendarDate(endDay)]), [
    ['2026-11-01', '2026-11-01'], ['2026-11-02', '2026-11-08'], ['2026-11-09', '2026-11-15'],
    ['2026-11-16', '2026-11-22'], ['2026-11-23', '2026-11-29'], ['2026-11-30', '2026-11-30'],
  ]);
  assert.match(columns[0].label, /nov\./u);
  assert.equal(columns[1].leftPercent, 1 / 30 * 100);
  assert.equal(columns[1].widthPercent, 7 / 30 * 100);
  assert.ok(Math.abs(columns.reduce((total, column) => total + column.widthPercent, 0) - 100) < 1e-8);

  const week = buildTimeline([], timelineWindow(day('2026-11-04'), 'week'), 'week').columns;
  assert.equal(week.length, 7);
  assert.match(week[0].label, /^lun\./u);
  assert.match(week[6].label, /^dim\./u);
  const quarter = buildTimeline([], timelineWindow(day('2024-02-15'), 'quarter'), 'quarter').columns;
  assert.deepEqual(quarter.map(column => column.label), ['janvier', 'février', 'mars']);
  assert.deepEqual(quarter.map(column => column.endDay - column.startDay + 1), [31, 29, 31]);
  assert.throws(() => buildTimeline([], range('2026-01-01', '2026-12-31'), 'week'), RangeError);
  assert.throws(() => buildTimeline([], { startDay: NaN, endDay: 1 }, 'week'), RangeError);
});

test('one date makes a one-day card and reversed or malformed dates remain unscheduled', () => {
  const oneDay = range('2026-11-06');
  assert.deepEqual(timelineCardRange({ cardDueDate: '2026-11-06' }), oneDay);
  assert.deepEqual(timelineCardRange({ cardStartDate: '2026-11-06', cardDueDate: null }), oneDay);
  assert.deepEqual(timelineCardRange({ cardStartDate: '2026-11-06', cardDueDate: '2026-11-06' }), oneDay);
  assert.equal(timelineCardRange({}), null);
  assert.equal(timelineCardRange({ cardStartDate: '2026-11-06', cardDueDate: '2026-11-05' }), null);
  assert.equal(timelineCardRange({ cardStartDate: 'incorrect', cardDueDate: '2026-11-05' }), null);
});

test('timeline bars clip on inclusive boundaries and report their original card dates and extent', () => {
  const card = (id, cardStartDate, cardDueDate) => ({ id, type: 'card', cardStartDate, cardDueDate });
  const items = [
    card('early', '2026-09-21', '2026-09-29'), card('late', '2027-01-01'),
    card('right', '2026-11-08', '2026-11-12'), card('start-only', '2026-11-05'), card('due-only', null, '2026-11-05'),
    card('full', '2026-10-01', '2026-12-31'), card('left', '2026-10-30', '2026-11-02'),
    card('no-date'), card('reversed', '2026-11-10', '2026-11-02'), { ...card('sticky', '2026-11-05'), type: 'sticky' },
  ];
  const window = timelineWindow(day('2026-11-04'), 'week');
  const timeline = buildTimeline(items, window, 'week');
  assert.deepEqual(timeline.rows.map(row => row.card.id), ['full', 'left', 'start-only', 'due-only', 'right']);
  assert.deepEqual(timeline.unscheduled.map(item => item.id), ['no-date', 'reversed']);
  assert.equal(timeline.outsideCount, 2);
  assert.deepEqual(timeline.extent, range('2026-09-21', '2027-01-01'));
  assert.deepEqual(timeline.rows.map(({ clippedStart, clippedEnd, leftPercent, widthPercent }) => [clippedStart, clippedEnd, leftPercent, widthPercent]), [
    [true, true, 0, 100], [true, false, 0, 1 / 7 * 100], [false, false, 3 / 7 * 100, 1 / 7 * 100],
    [false, false, 3 / 7 * 100, 1 / 7 * 100], [false, true, 6 / 7 * 100, 1 / 7 * 100],
  ]);
  assert.deepEqual({ startDay: timeline.rows[1].startDay, endDay: timeline.rows[1].endDay }, range('2026-10-30', '2026-11-02'));
  assert.equal(buildTimeline([card('no-date')], window, 'week').extent, null);
});

test('resizing one calendar edge crosses leap day but rejects inverted or unrepresentable ranges', () => {
  const leap = range('2032-02-28', '2032-03-02');
  assert.deepEqual(resizeTimelineRange(leap, 'start', 1), range('2032-02-29', '2032-03-02'));
  assert.deepEqual(resizeTimelineRange(leap, 'end', -2), range('2032-02-28', '2032-02-29'));
  assert.equal(resizeTimelineRange(leap, 'end', -4), null);
  assert.equal(resizeTimelineRange(leap, 'start', 1.5), null);
  assert.equal(resizeTimelineRange(range('0001-01-01'), 'start', -1), null);
  assert.equal(resizeTimelineRange(range('9999-12-31'), 'end', 1), null);
});

test('a week starts on the day of each country', () => {
  for (const [region, first] of [['fr-FR', 1], ['en-GB', 1], ['en-US', 7], ['ja-JP', 7], ['pt-BR', 7], ['ar-EG', 6], ['not a region', 1]]) assert.equal(firstWeekday(region), first, region);
  const sunday = parseCalendarDay('2027-01-03');
  assert.deepEqual([1, 7, 6].map(first => weekOffset(sunday, first)), [6, 0, 1]);
  assert.deepEqual([1, 7, 6].map(first => weekOffset(-3, first)), [0, 1, 2], 'before 1970 too');
});

test('today is the day of the device, whatever the universal time says', () => {
  const now = new Date(2027, 0, 2, 23, 59), before = new Date(2027, 0, 2, 0, 1);
  for (const moment of [now, before]) assert.equal(calendarDate(localToday(moment)), '2027-01-02');
});
