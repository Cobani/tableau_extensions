'use strict';
// bar-chart: "Date (oldest/newest first)" sorts also work when the axis field is a
// date part (WEEK / MONTH / QUARTER / WEEKDAY …), which reaches the extension as
// text like "Week 49" with no real date behind it.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');

const Bc = h.sandbox(h.configScripts('bar-chart')).Bc;

function order (labels, dir, dates) {
  const list = labels.map(function (l, i) { return { label: l, date: dates ? dates[i] : null }; });
  const cmp = Bc.dateComparer(list, dir, function (n) { return n.date; }, function (n) { return n.label; });
  return Bc.sortBy(list, cmp).map(function (n) { return n.label; });
}

test('bar-chart: date-part labels get chronological keys', function () {
  assert.equal(Bc.datePartKey('Week 9'), 9);
  assert.ok(Bc.datePartKey('Week 49') > Bc.datePartKey('Week 9'));
  assert.ok(Bc.datePartKey('Week 1, 2026') > Bc.datePartKey('Week 52, 2025'));
  assert.ok(Bc.datePartKey('2026 Week 1') > Bc.datePartKey('2025 Week 52'));
  assert.ok(Bc.datePartKey('Monday') > Bc.datePartKey('Sunday'));
  assert.ok(Bc.datePartKey('March') > Bc.datePartKey('February'));
  assert.ok(Bc.datePartKey('Q3') > Bc.datePartKey('Q1'));
  assert.equal(Bc.datePartKey('2026'), 2026);
  assert.equal(Bc.datePartKey('West'), null);
  assert.equal(Bc.datePartKey('Null'), null);
});

test('bar-chart: Date sort orders "Week N" bars (oldest / newest first)', function () {
  const weeks = ['Week 49', 'Week 48', 'Week 9', 'Week 40', 'Week 37'];
  assert.deepEqual(order(weeks, 1), ['Week 9', 'Week 37', 'Week 40', 'Week 48', 'Week 49']);
  assert.deepEqual(order(weeks, -1), ['Week 49', 'Week 48', 'Week 40', 'Week 37', 'Week 9']);
});

test('bar-chart: Date sort uses real dates when every bar has one, unknown labels go last', function () {
  assert.deepEqual(order(['b', 'a', 'c'], 1, [3, 1, 2]), ['a', 'c', 'b']);
  assert.deepEqual(order(['Week 3', 'Other', 'Week 1'], 1), ['Week 1', 'Week 3', 'Other']);
});

test('bar-chart: Size sorts order by absolute value (sign ignored)', function () {
  const vals = [-90, 80, 100];
  const val = function (x) { return x; };
  const name = function (x) { return String(x); };
  assert.deepEqual(Bc.sortBy(vals, Bc.comparer('asc', val, name)), [80, -90, 100]);
  assert.deepEqual(Bc.sortBy(vals, Bc.comparer('desc', val, name)), [100, -90, 80]);
  const opts = Bc.VALUE_SORTS.map(function (o) { return o[0]; });
  assert.ok(opts.indexOf('asc') >= 0 && opts.indexOf('desc') >= 0);
});

test('bar-chart: stack order of the series', function () {
  const S = [{ key: 'r', name: 'Returning' }, { key: 'n', name: 'New' }, { key: 'o', name: 'Others', memberOthers: true }, { key: 'x', name: 'Bots' }];
  const tot = { r: 40, n: 2, o: 50, x: 10 };
  const total = function (s) { return tot[s.key]; };
  const keys = function (list) { return list.map(function (s) { return s.key; }).join(''); };
  assert.equal(keys(Bc.orderSeries(S, 'data', [], total)), 'rnox');
  assert.equal(keys(Bc.orderSeries(S, 'reverse', [], total)), 'xonr');
  assert.equal(keys(Bc.orderSeries(S, 'valDesc', [], total)), 'rxno');
  assert.equal(keys(Bc.orderSeries(S, 'valAsc', [], total)), 'nxro');
  assert.equal(keys(Bc.orderSeries(S, 'nameAsc', [], total)), 'xnro');
  assert.equal(keys(Bc.orderSeries(S, 'custom', ['n', 'x'], total)), 'nxro');
  assert.equal(Bc.DEFAULTS.chart.stackOrder, 'data');
  assert.equal(JSON.stringify(Bc.DEFAULTS.chart.stackKeys), '[]');
});

test('bar-chart: every Chart Type section the builder makes is placed on the tab', function () {
  const src = h.read('bar-chart/configure.js');
  const body = function (name) {
    const i = src.indexOf('function ' + name + ' (');
    assert.ok(i >= 0, name + ' not found');
    const j = src.indexOf('\n  function ', i + 10);
    return src.slice(i, j < 0 ? undefined : j);
  };
  // sections built by buildTypeTab and the helpers it calls (e.g. stackOrderRows)
  const made = [];
  [body('buildTypeTab'), body('stackOrderRows')].forEach(function (b) {
    b.replace(/group\(p, '([^']+)'\)/g, function (_, t) { made.push(t); });
  });
  const placed = [];
  body('tabChartType').replace(/T\('([^']+)'\)/g, function (_, t) { placed.push(t); });
  const elsewhere = ['Axis (categories)', 'Animation']; // on other tabs: Grouping, Breakdown & Drill / Card (rebuilt there)
  made.filter(function (t) { return elsewhere.indexOf(t) < 0; }).forEach(function (t) {
    assert.ok(placed.some(function (x) { return t.indexOf(x) === 0; }), 'section "' + t + '" is built but never placed on the Chart Type tab');
  });
});
