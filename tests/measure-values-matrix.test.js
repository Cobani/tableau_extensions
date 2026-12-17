'use strict';
// Measure Values Matrix (measure-values-matrix/config.js): number formats read from Tableau's text,
// the measure-group outline, roll-up rules and group aggregates.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');

const Mv = h.configApi(h.sandbox(h.configScripts('measure-values-matrix')));

test('guessFormat copies Tableau\'s format: currency, percent, decimals, unit, separators', function () {
  const money = Mv.guessFormat(['$1,234', '$56', '-$7,890']);
  assert.equal(money.unit, '$');
  assert.equal(money.unitPosition, 'prefix');
  assert.equal(money.decimals, 0);
  assert.equal(money.thousands, true);
  assert.equal(Mv.formatNumber(-98016.4, money), '−$98,016');

  const pct = Mv.guessFormat(['12.5%', '3.0%', '%null%']);
  assert.equal(pct.scale, 'percent');
  assert.equal(pct.decimals, 1);
  assert.equal(Mv.formatNumber(-0.0277, pct), '−2.8%');

  const sar = Mv.guessFormat(['1,234.50 SAR', '12.00 SAR']);
  assert.equal(sar.unit, 'SAR');
  assert.equal(sar.unitPosition, 'suffix');
  assert.equal(sar.unitSpace, true);
  assert.equal(sar.decimals, 2);

  assert.equal(Mv.guessFormat(['1978', '2104']).thousands, false, 'big numbers written without a separator');
  assert.equal(Mv.guessFormat(['12', '45']).thousands, true, 'no big number seen: the usual separator');
  assert.equal(Mv.guessFormat(['4.3K', '12.1K']).scale, 'dynamic');
  assert.equal(Mv.guessFormat(['(1,200)', '(300)']).negStyle, 'paren');
  assert.equal(Mv.guessFormat([]), null);
  assert.equal(Mv.guessFormat(['%null%', null]), null);
});

test('defaultRoll follows the aggregation; calculations get no total until a rule is picked', function () {
  assert.deepEqual(JSON.parse(JSON.stringify(Mv.defaultRoll('SUM'))), { roll: 'sum', warn: false });
  assert.equal(Mv.defaultRoll('COUNTD').warn, true);
  assert.equal(Mv.defaultRoll('AVG').roll, 'avg');
  assert.equal(Mv.defaultRoll('AGG').roll, 'none');
  assert.equal(Mv.defaultRoll('AGG').warn, true);
  assert.equal(Mv.defaultRoll('MAX').roll, 'max');
  assert.equal(Mv.defaultRoll('').roll, 'sum');
  assert.equal(Mv.aggOf('SUM(Sales)'), 'SUM');
  assert.equal(Mv.aggOf('Sales'), '');
});

test('rollValue: one row is Tableau\'s value; more rows use the rule', function () {
  const one = { n: 1, s: 5, one: 0.123 };
  assert.equal(Mv.rollValue({ roll: 'sum' }, one), 0.123);
  const st = { n: 3, s: 30, mn: 2, mx: 20, one: 8, wv: 60, ws: 4 };
  assert.equal(Mv.rollValue({ roll: 'sum' }, st), 30);
  assert.equal(Mv.rollValue({ roll: 'avg' }, st), 10);
  assert.equal(Mv.rollValue({ roll: 'min' }, st), 2);
  assert.equal(Mv.rollValue({ roll: 'max' }, st), 20);
  assert.equal(Mv.rollValue({ roll: 'count' }, st), 3);
  assert.equal(Mv.rollValue({ roll: 'wavg' }, st), 15);
  assert.equal(Mv.rollValue({ roll: 'none' }, st), null);
  const all = { p: { n: 3, s: -10 }, s: { n: 3, s: 400 } };
  assert.equal(Mv.rollValue({ roll: 'ratio', num: 'p', den: 's' }, st, all), -0.025);
  assert.equal(Mv.rollValue({ roll: 'ratio', num: 'p', den: 'x' }, st, all), null);
  assert.equal(Mv.rollValue({ roll: 'sum' }, { n: 0 }), null);
});

test('aggregate: group aggregates over the measure values of a cell', function () {
  assert.equal(Mv.aggregate('sum', [1, 2, 3]), 6);
  assert.equal(Mv.aggregate('avg', [1, 2, 3]), 2);
  assert.equal(Mv.aggregate('min', [4, 2, 3]), 2);
  assert.equal(Mv.aggregate('max', [4, 2, 3]), 4);
  assert.equal(Mv.aggregate('count', [4, 2, 3]), 3);
  assert.equal(Mv.aggregate('median', [3, 1, 2, 10]), 2.5);
  assert.equal(Mv.aggregate('median', [3, 1, 2]), 2);
  assert.equal(Mv.aggregate('sum', []), null);
});

test('normalizeTree: adds new measures, keeps missing ones, repairs depths', function () {
  const saved = [
    { t: 'g', id: 'fin', name: 'Financials', depth: 0, show: 'agg:sum' },
    { t: 'm', key: 'Sales', depth: 1 },
    { t: 'm', key: 'Sales', depth: 1 }, // twice: kept once
    { t: 'm', key: 'Old', depth: 4 }, // too deep: repaired
    { t: 'x' }, null
  ];
  const n = JSON.parse(JSON.stringify(Mv.normalizeTree(saved, ['Sales', 'Profit']))); // plain objects (the sandbox has its own Array)
  assert.deepEqual(n.items.map(function (x) { return [x.t, x.key || x.name, x.depth]; }),
    [['g', 'Financials', 0], ['m', 'Sales', 1], ['m', 'Old', 1], ['m', 'Profit', 0]]);
  assert.deepEqual(n.missing, ['Old']);
  assert.equal(n.items[0].total, 'off', 'group defaults filled in');
  const empty = JSON.parse(JSON.stringify(Mv.normalizeTree(undefined, ['A', 'B'])));
  assert.deepEqual(empty.items.map(function (x) { return x.key; }), ['A', 'B']);
});

test('measureTree: nested groups, hidden and missing measures, empty groups', function () {
  const items = Mv.normalizeTree([
    { t: 'g', id: 'a', name: 'A', depth: 0 },
    { t: 'g', id: 'b', name: 'B', depth: 1 },
    { t: 'm', key: 'x', depth: 2 },
    { t: 'm', key: 'y', depth: 2, show: false },
    { t: 'm', key: 'gone', depth: 1 },
    { t: 'g', id: 'c', name: 'C', depth: 0 },
    { t: 'm', key: 'z', depth: 1, show: false }
  ], ['x', 'y', 'z', 'w']).items;
  const tree = JSON.parse(JSON.stringify(Mv.measureTree(items, ['x', 'y', 'z', 'w'], true)));
  assert.equal(tree.length, 2, 'group C (all hidden) dropped; w at the top level');
  assert.equal(tree[0].name, 'A');
  assert.deepEqual(tree[0].leaves, ['x']);
  assert.equal(tree[0].children[0].name, 'B');
  assert.deepEqual(tree[1], { kind: 'measure', key: 'w' });
});

test('measureCfg: per measure settings over the defaults, custom format merged', function () {
  const cfg = { measures: { Sales: { label: 'Revenue', roll: 'avg', format: 'custom', fmt: { decimals: 2 } } } };
  const s = Mv.measureCfg(cfg, 'Sales');
  assert.equal(s.label, 'Revenue');
  assert.equal(s.roll, 'avg');
  assert.equal(s.fmt.decimals, 2);
  assert.equal(s.fmt.scale, Mv.FORMAT.scale);
  assert.equal(Mv.measureCfg(cfg, 'Other').roll, '');
  assert.equal(Mv.measureCfg(cfg, 'Other').format, 'numbers', 'measures use the Numbers tab format unless set otherwise');
});

test('depthRange / outlineInsert: where a dragged item can go and at which level', function () {
  const P = function (x) { return JSON.parse(JSON.stringify(x)); };
  const g = function (id, d) { return { t: 'g', id: id, name: id, depth: d }; };
  const m = function (k, d) { return { t: 'm', key: k, depth: d }; };
  // A ( a1 a2 ) B ( b1 ) c
  const rest = [g('A', 0), m('a1', 1), m('a2', 1), g('B', 0), m('b1', 1), m('c', 0)];
  const x = [m('x', 0)];
  assert.deepEqual(P(Mv.depthRange(rest, 0, x)), { min: 0, max: 0 }, 'at the very top: top level');
  assert.deepEqual(P(Mv.depthRange(rest, 1, x)), { min: 1, max: 1 }, 'right under a group header, before its first item: inside it');
  assert.deepEqual(P(Mv.depthRange(rest, 3, x)), { min: 0, max: 1 }, 'after the last item of A: in A or out of it');
  assert.deepEqual(P(Mv.depthRange(rest, 6, x)), { min: 0, max: 0 }, 'at the end, after a top-level measure');
  // A group with a child, dragged right under A's header: its child keeps one level below it.
  const blk = [g('G', 0), m('g1', 1)];
  assert.deepEqual(P(Mv.depthRange(rest, 1, blk)), { min: 1, max: 1 });
  const out = P(Mv.outlineInsert(rest, 1, blk, 1));
  assert.deepEqual(out.map(function (y) { return (y.key || y.id) + ':' + y.depth; }), ['A:0', 'G:1', 'g1:2', 'a1:1', 'a2:1', 'B:0', 'b1:1', 'c:0']);
  // Ticked measures from different levels land side by side at one level.
  const flat = [m('p', 2), m('q', 0)];
  assert.equal(Mv.isFlatBlock(flat), true);
  assert.equal(Mv.isFlatBlock([m('p', 2)]), false);
  const out2 = P(Mv.outlineInsert(rest, 5, flat, 1));
  assert.deepEqual(out2.slice(5, 7).map(function (y) { return y.key + ':' + y.depth; }), ['p:1', 'q:1']);
  assert.equal(rest.length, 6, 'the original outline is not changed');
});

test('measure-values-matrix: the tooltip path does not assume a field behind a grand total (level -1)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'measure-values-matrix', 'chart.js'), 'utf8');
  const body = src.slice(src.indexOf('function pathOf'), src.indexOf('function showTooltip'));
  assert.match(body, /kind === 'total'\) out\.push\(\[raw\.dims\[n\.level\] \? /, 'the total lookup is guarded');
});
