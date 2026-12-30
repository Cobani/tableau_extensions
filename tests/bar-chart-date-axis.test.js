'use strict';
// bar-chart/date-axis.js: date labels that stay readable with many bars.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');
const A = h.sandbox(['bar-chart/date-axis.js']).BcDateAxis;

/** n bars from a first day; step 'd' (days) or 'm' (months). Text is 6 px per letter. */
function axis (style, first, n, step, by, width, more) {
  const f = first.split('-').map(Number);
  const at = function (i) { return step === 'm' ? new Date(f[0], f[1] - 1 + i * by, 1).getTime() : new Date(f[0], f[1] - 1, f[2] + i * by).getTime(); };
  const ranges = []; const x = [];
  for (let i = 0; i < n; i++) { ranges.push({ a: at(i), b: at(i + 1) }); x.push(i * width / n); }
  return A.plan(Object.assign({ style: style, ranges: ranges, x: x, slot: width / n, total: width, size: 11, width: function (t) { return t.length * 6; }, values: ranges.map(function (r, i) { return i === 20 ? 9 : 1; }) }, more));
}
/** The label rows, from the axis outwards. */
function rows (p) {
  const by = {};
  p.marks.forEach(function (m) { if (m.t === 'text') (by[m.o] = by[m.o] || []).push(m); });
  return Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).map(function (o) { return by[o].sort(function (a, b) { return a.x - b.x; }).map(function (m) { return m.text; }).join(' '); });
}
function noOverlap (p, total) {
  const by = {};
  p.marks.forEach(function (m) { if (m.t === 'text') (by[m.o] = by[m.o] || []).push(m); });
  Object.keys(by).forEach(function (o) {
    const b = by[o].map(function (m) { const w = m.text.length * 6; const x = m.anchor === 'middle' ? m.x - w / 2 : m.anchor === 'end' ? m.x - w : m.x; return [x, x + w, m.text]; }).sort(function (p, q) { return p[0] - q[0]; });
    b.forEach(function (r, i) {
      assert.ok(r[0] >= -0.01 && r[1] <= total + 0.01, r[2] + ' leaves the axis');
      if (i) assert.ok(r[0] >= b[i - 1][1], b[i - 1][2] + ' touches ' + r[2]);
    });
  });
}

test('months is the default; an own date format, tilted names or pills keep a name under every bar', function () {
  const read = function (axisC) { return h.configApi(h.sandbox(h.configScripts('bar-chart'), JSON.stringify({ axisC: axisC }))).read().axisC; };
  assert.equal(A.styleOf(read({})), 'months');
  assert.equal(A.styleOf(read({ dateStyle: 'days' })), 'days');
  assert.equal(A.styleOf(read({ dateFormat: 'MMM yy' })), 'every');
  assert.equal(A.styleOf(read({ orientation: 'angled' })), 'every');
  assert.equal(A.styleOf(read({ placement: 'pill' })), 'every');
});

test('A, weekly bars: months at their first bar, the year below', function () {
  const p = axis('months', '2025-11-03', 56, 'd', 7, 680);
  assert.deepEqual(rows(p), ['Nov Dec Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov', '2025 2026']);
  noOverlap(p, 680);
});

test('A: the step follows the room, days → months → quarters → years', function () {
  assert.deepEqual(rows(axis('months', '2026-03-28', 7, 'd', 1, 400)), ['28 29 30 31 1 2 3', 'Mar 2026 Apr 2026']);
  assert.deepEqual(rows(axis('months', '2026-01-01', 90, 'd', 1, 400)), ['Jan Feb Mar', '2026']);
  assert.deepEqual(rows(axis('months', '2026-01-01', 12, 'm', 1, 800)), ['January February March April May June July August September October November December', '2026']);
  assert.deepEqual(rows(axis('months', '2026-01-01', 12, 'm', 1, 400)), ['Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec', '2026']);
  assert.deepEqual(rows(axis('months', '2025-01-01', 24, 'm', 1, 300)), ['Q1 Q2 Q3 Q4 Q1 Q2 Q3 Q4', '2025 2026']);
  assert.deepEqual(rows(axis('months', '2020-01-01', 60, 'm', 1, 200)), ['2020 2021 2022 2023 2024']);
});

test('B: a block per month and a bracket per year', function () {
  const p = axis('blocks', '2025-11-03', 56, 'd', 7, 680);
  assert.equal(p.marks.filter(function (m) { return m.t === 'block'; }).length, 13);
  assert.equal(p.marks.filter(function (m) { return m.t === 'line'; }).length, 2);
  assert.equal(rows(p)[1], '2025 2026');
  noOverlap(p, 680);
});

test('C: the day on top, the month only when it changes, the year only when it changes', function () {
  const p = axis('days', '2025-11-03', 12, 'd', 7, 600);
  assert.deepEqual(rows(p), ['3 10 17 24 1 8 15 22 29 5 12 19', 'Nov ’25 Dec Jan ’26']);
  noOverlap(p, 600);
  noOverlap(axis('days', '2025-11-03', 56, 'd', 7, 680), 680);
});

test('D: first, last and highest; the highest moves to its own row where it would touch them', function () {
  assert.deepEqual(rows(axis('ends', '2025-11-03', 56, 'd', 7, 680)), ['3 Nov 2025 Highest: 23 Mar 2026 23 Nov 2026']);
  assert.deepEqual(rows(axis('ends', '2025-11-03', 56, 'd', 7, 180)), ['3 Nov 2025 23 Nov 2026', 'Highest: 23 Mar 2026']);
});

test('nothing overlaps or leaves the axis at any width', function () {
  ['months', 'blocks', 'days', 'ends'].forEach(function (s) {
    [60, 130, 250, 400, 900].forEach(function (w) {
      [['2025-12-30', 45, 'd', 1], ['2025-10-27', 60, 'd', 7], ['2024-05-01', 30, 'm', 1], ['2019-04-01', 14, 'm', 3], ['1990-01-01', 35, 'm', 12]].forEach(function (c) {
        noOverlap(axis(s, c[0], c[1], c[2], c[3], w), w);
      });
    });
  });
});

test('newest first works; bars that are not in date order, or have no date, keep their names', function () {
  const r = [3, 2, 1].map(function (m) { return { a: new Date(2026, m, 1).getTime(), b: new Date(2026, m + 1, 1).getTime() }; });
  const o = { style: 'months', x: [0, 100, 200], slot: 100, total: 300, size: 11, width: function (t) { return t.length * 6; }, values: [1, 1, 1] };
  assert.deepEqual(rows(A.plan(Object.assign({ ranges: r }, o))), ['April March February', '2026']);
  assert.equal(A.plan(Object.assign({ ranges: [r[1], r[0], r[2]] }, o)), null);
  assert.equal(A.plan(Object.assign({ ranges: [r[0], null, r[2]] }, o)), null);
});

test('months without a year, or under year groups, get no year row', function () {
  const o = { x: [0, 30], slot: 30, total: 60, size: 11, width: function (t) { return t.length * 6; }, style: 'months' };
  const r = [0, 1].map(function (m) { return { a: new Date(2000, m, 1).getTime(), b: new Date(2000, m + 1, 1).getTime(), yearless: true }; });
  assert.deepEqual(rows(A.plan(Object.assign({ ranges: r }, o))), ['Jan Feb']);
  assert.deepEqual(rows(axis('months', '2026-01-01', 12, 'm', 1, 400, { noParent: true })), ['Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec']);
});
