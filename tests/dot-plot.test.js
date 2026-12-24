'use strict';
// Dot Plot: rows and dots from the summary data, headline changes, sorting and the axis (dot-plot/model.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');

const win = h.sandbox(['shared/core.js', 'dot-plot/icons.js', 'dot-plot/config.js', 'dot-plot/model.js']);
const M = win.DpModel;
const plain = function (v) { return JSON.parse(JSON.stringify(v)); };
const cell = function (v) { return v == null ? { value: '%null%', nativeValue: null, formattedValue: 'Null' } : { value: v, nativeValue: v, formattedValue: String(v) }; };
/** Rows in worksheet order; sent last-to-first like Tableau. */
const sent = function (rows) { return rows.map(function (r) { return r.map(cell); }).reverse(); };
const near = function (a, b) { assert.ok(Math.abs(a - b) < 1e-9, a + ' is not ' + b); };

const COLS = { cats: [{ index: 0, fieldName: 'Promo' }], values: [{ index: 1, name: 'Before' }, { index: 2, name: 'During' }, { index: 3, name: 'After' }], series: null, weight: null, combine: 'sum' };
const ROWS = [['A', 10, 20, 15], ['B', 100, 110, null], ['C', 50, 40, 60]];

test('one dot per measure, rows in worksheet order, nulls give no dot', function () {
  const m = M.build(sent(ROWS), COLS);
  assert.deepEqual(plain(m.series.map(function (s) { return s.key; })), ['Before', 'During', 'After']);
  assert.deepEqual(plain(m.list.map(function (r) { return r.label; })), ['A', 'B', 'C']);
  assert.equal(M.value(m.list[1], 'After'), null);
  assert.equal(M.value(m.list[0], 'During'), 20);
  assert.equal(m.list[0].row, 2); // position in the data as sent: Tableau's tooltip and selection need it
});

test('one dot per member of the Dots dimension gives the same chart', function () {
  const long = [];
  ROWS.forEach(function (r) { ['Before', 'During', 'After'].forEach(function (p, i) { if (r[i + 1] != null) long.push([r[0], p, r[i + 1]]); }); });
  const m = M.build(sent(long), { cats: COLS.cats, values: [{ index: 2, name: 'x' }], series: { index: 1 }, weight: null, combine: 'sum' });
  assert.deepEqual(plain(m.series.map(function (s) { return s.key; })), ['Before', 'During', 'After']);
  assert.equal(M.value(m.list[2], 'After'), 60);
  near(M.change(m.list, 'During', 'Before', 'total').pct, 170 / 160 - 1);
});

test('several worksheet rows for one dot are added up or averaged', function () {
  const rows = [['A', 10, 20, 30], ['A', 30, 40, 50]];
  assert.equal(M.value(M.build(sent(rows), COLS).list[0], 'Before'), 40);
  assert.equal(M.value(M.build(sent(rows), Object.assign({}, COLS, { combine: 'average' })).list[0], 'Before'), 20);
});

test('headline: only rows with both dots; together or as the average of the rows', function () {
  const list = M.build(sent(ROWS), COLS).list;
  const after = M.change(list, 'After', 'Before', 'total'); // B has no After: 75 against 60
  near(after.pct, 0.25);
  near(after.diff, 7.5);
  assert.equal(after.n, 2);
  assert.equal(after.of, 3);
  near(M.change(list, 'During', 'Before', 'mean').pct, (1 + 0.1 - 0.2) / 3);
  assert.equal(M.change(list, 'Nope', 'Before', 'total').pct, null);
});

test('headline: the Weight tile lets large rows count more; zero and missing weights count nothing', function () {
  const cols = Object.assign({}, COLS, { weight: { index: 4 } });
  const list = M.build(sent([['A', 10, 20, 1, 1], ['B', 10, 10, 1, 9], ['C', 10, 90, 1, null]]), cols).list;
  near(M.change(list, 'During', 'Before', 'total').pct, 0.1);
  near(M.change(list, 'During', 'Before', 'mean').pct, 0.1);
});

test('a change from zero has no percentage; from a negative number it keeps its direction', function () {
  assert.equal(M.pctChange(5, 0), null);
  assert.equal(M.pctChange(-5, -10), 0.5);
});

test('sorting: by value, change and name; rows without the value come last either way', function () {
  const list = M.build(sent(ROWS), COLS).list;
  const names = function (o) { return M.sortRows(list, o).map(function (r) { return r.label; }).join(''); };
  assert.equal(names({ by: 'none' }), 'ABC');
  assert.equal(names({ by: 'value', key: 'Before', dir: 'desc' }), 'BCA');
  assert.equal(names({ by: 'value', key: 'After', dir: 'desc' }), 'CAB');
  assert.equal(names({ by: 'value', key: 'After', dir: 'asc' }), 'ACB');
  assert.equal(names({ by: 'change', key: 'During', base: 'Before', dir: 'desc' }), 'ABC');
  assert.equal(names({ by: 'name', dir: 'desc' }), 'CBA');
});

test('dot order: the chosen order first, new dots after it', function () {
  const o = M.orderSeries([{ key: 'a' }, { key: 'b' }, { key: 'c' }], ['c', 'gone', 'a']);
  assert.equal(o.map(function (s) { return s.key; }).join(''), 'cab');
});

test('axis: round limits around the dots, from zero, or fixed', function () {
  assert.deepEqual(plain(M.scale([9.5, 25.7], { range: 'auto', steps: 5 }).ticks), [5, 10, 15, 20, 25, 30]);
  assert.equal(M.scale([9.5, 25.7], { range: 'zero', steps: 5 }).lo, 0);
  const f = M.scale([9.5, 25.7], { range: 'fixed', min: 8, max: 27, steps: 4 });
  assert.equal(f.lo, 8);
  assert.equal(f.hi, 27);
  assert.deepEqual(plain(f.ticks), [10, 15, 20, 25]);
  assert.deepEqual(plain(M.scale([-0.12, 0.31], { range: 'auto', steps: 5 }).ticks), [-0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4]);
  [[], [0], [7, 7], [1e12, 1e12 + 1], [-3]].forEach(function (v) {
    const s = M.scale(v, { range: 'auto', steps: 5 });
    assert.ok(s.hi > s.lo && s.ticks.length >= 2 && s.ticks.length < 25, JSON.stringify(v) + ' → ' + JSON.stringify(s));
  });
});

test('axis labels get just enough decimals', function () {
  assert.equal(M.stepDecimals(5), 0);
  assert.equal(M.stepDecimals(2.5), 1);
  assert.equal(M.stepDecimals(0.05), 2);
});

test('headline texts: "During vs before", codes keep their capitals', function () {
  assert.equal(win.Dp.versus('During', 'Before'), 'During vs before');
  assert.equal(win.Dp.versus('Q2', 'Q1'), 'Q2 vs Q1');
  assert.equal(win.Dp.versus('Now', 'Last Year'), 'Now vs Last Year');
});
