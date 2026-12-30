'use strict';
// bar-chart/periods.js: thin bars under the chart for when a value (a promotion…) was active.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');
const P = h.sandbox(['shared/core.js', 'bar-chart/periods.js']).BcPeriods;
const plain = function (x) { return JSON.parse(JSON.stringify(x)); };
const day = function (s) { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]).getTime(); };
const bars = function (list) { return P.closeRanges(list.map(function (s) { return P.barRange([{ text: s, date: day(s), isDate: true }]); })); };
const run = function (periods, ranges, o) {
  return P.cover(P.collect(periods.map(function (p) { return { name: p[0], start: p[1] && day(p[1]), end: p[2] && day(p[2]), bar: p[3] || 0 }; })), ranges, Object.assign({ dates: true, snap: 'bars' }, o));
};
const spans = function (list) { return plain(list.map(function (p) { return [p.name, p.spans]; })); };

test('off by default, also for old workbooks', function () {
  const cfg = h.configApi(h.sandbox(h.configScripts('bar-chart'), JSON.stringify({ title: { text: 'Old workbook' } }))).read();
  assert.equal(cfg.periods.field, '');
});

test('rows of the same period count once; the same name with other dates is another period', function () {
  const list = P.collect([{ name: 'A', start: day('2026-01-01'), end: day('2026-01-09'), bar: 0 }, { name: 'A', start: day('2026-01-01'), end: day('2026-01-09'), bar: 1 },
    { name: 'A', start: day('2026-03-01'), end: null, bar: 2 }, { name: null, start: null, end: null, bar: 3 }]);
  assert.equal(list.length, 2);
  assert.deepEqual(Array.from(list[0].bars), [0, 1]);
});

test('daily bars: both the start and the end date are included', function () {
  const r = bars(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
  assert.deepEqual(spans(run([['A', '2026-01-02', '2026-01-03'], ['One day', '2026-01-04', '2026-01-04']], r)), [['A', [[1, 3]]], ['One day', [[3, 4]]]]);
});

test('weekly and monthly bars: a bar stands for its whole week or month, the last one too', function () {
  const w = bars(['2026-01-05', '2026-01-12', '2026-01-19']);
  assert.deepEqual(spans(run([['A', '2026-01-10', '2026-01-13'], ['Last', '2026-01-25', '2026-01-25'], ['After', '2026-01-26', '2026-02-01']], w)), [['A', [[0, 2]]], ['Last', [[2, 3]]]]);
  const m = bars(['2026-01-01', '2026-02-01', '2026-03-01']);
  assert.deepEqual(spans(run([['A', '2026-03-31', '2026-04-20']], m)), [['A', [[2, 3]]]]);
});

test('exact: starts and stops inside a bar', function () {
  const r = bars(['2026-01-05', '2026-01-12']);
  const s = run([['A', '2026-01-12', '2026-01-18']], r, { snap: 'exact' })[0].spans;
  assert.deepEqual(plain(s), [[1, 2]]);
  const s2 = run([['A', '2026-01-05', '2026-01-11'], ['B', '2026-01-13', '2026-01-14']], r, { snap: 'exact' })[1].spans[0];
  assert.ok(Math.abs(s2[0] - (1 + 1 / 7)) < 0.01 && Math.abs(s2[1] - (1 + 3 / 7)) < 0.01);
});

test('no end = still active, no start = from the first bar, neither or the wrong way round = nothing', function () {
  const r = bars(['2026-01-01', '2026-01-02', '2026-01-03']);
  assert.deepEqual(spans(run([['Open', '2026-01-02', null], ['Until', null, '2026-01-01'], ['None', null, null], ['Wrong', '2026-01-03', '2026-01-01']], r)), [['Open', [[1, 3]]], ['Until', [[0, 1]]]]);
});

test('bars not in date order split a period into pieces', function () {
  const r = bars(['2026-01-03', '2026-01-01', '2026-01-02']);
  assert.deepEqual(spans(run([['A', '2026-01-02', '2026-01-03']], r)), [['A', [[0, 1], [2, 3]]]]);
});

test('date parts on the axis: year › month, quarters, and months without a year', function () {
  const lv = function (list) { return P.barRange(list.map(function (t) { return { text: t, date: null, isDate: false }; })); };
  assert.deepEqual(plain(lv(['2026', 'March'])), { a: day('2026-03-01'), b: day('2026-04-01') });
  assert.deepEqual(plain(lv(['2026', 'Q2'])), { a: day('2026-04-01'), b: day('2026-07-01') });
  assert.deepEqual(plain(lv(['March 2026', 'East'])), { a: day('2026-03-01'), b: day('2026-04-01') });
  assert.equal(lv(['2026', 'Week 12']), null);
  assert.equal(lv(['Marketing']), null);
  assert.equal(lv(['7']), null);
  const months = ['January', 'June', 'December'].map(function (m) { return lv([m]); });
  assert.deepEqual(spans(run([['New year', '2025-12-20', '2026-01-10'], ['June', '2026-06-01', '2026-06-30']], months)), [['New year', [[0, 1], [2, 3]]], ['June', [[1, 2]]]]);
});

test('without dates a period spans the bars it has rows in', function () {
  const items = [{ name: 'A', start: null, end: null, bar: 0 }, { name: 'A', start: null, end: null, bar: 1 }, { name: 'B', start: null, end: null, bar: 2 }];
  assert.deepEqual(spans(P.cover(P.collect(items), [null, null, null], { dates: false })), [['A', [[0, 2]]], ['B', [[2, 3]]]]);
  assert.deepEqual(spans(P.cover(P.collect(items), [null, null, null], { dates: true })), [['A', [[0, 2]]], ['B', [[2, 3]]]]);
});

test('overlapping periods get their own row, touching ones share it, and extra rows are counted', function () {
  const list = P.pack([{ name: 'A', spans: [[0, 2]] }, { name: 'B', spans: [[1, 4]] }, { name: 'C', spans: [[2, 3]] }, { name: 'D', spans: [[1, 2]] }]);
  assert.deepEqual(plain(list.map(function (p) { return [p.name, p.row]; })), [['A', 0], ['B', 1], ['D', 2], ['C', 0]]);
  const cfg = { height: 6, gap: 4, maxRows: 2, labels: { show: false } };
  const lay = P.layout(list, cfg, true, 300);
  assert.equal(lay.rows, 2);
  assert.equal(lay.more, 1);
  assert.equal(P.layout(list, cfg, true, 40).rows, 1, 'a small zone keeps room for the chart');
  assert.equal(P.layout([], cfg, true, 300).rows, 0);
});

test('colours: automatic, own, not shown', function () {
  assert.equal(P.colorOf({ colors: {} }, 'B', ['A', 'B']), P.COLORS[1]);
  assert.equal(P.colorOf({ colors: { B: '#112233' } }, 'B', ['A', 'B']), '#112233');
  assert.equal(P.colorOf({ colors: { B: 'none' } }, 'B', ['A', 'B']), null);
});
