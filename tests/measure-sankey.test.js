'use strict';
// Measure Sankey (measure-sankey/model.js): which level a measure stands on and how the flows are worked out.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');

const win = h.sandbox(h.configScripts('measure-sankey').concat(['measure-sankey/model.js']));
const Ms = h.configApi(win);
const M = win.MsModel;

const list = function (o) { return Object.keys(o).map(function (k) { return { key: k, label: k, value: o[k] }; }); };
const cfgOf = function (o) { return Ms.readFrom(o || {}); };
const flows = function (g) {
  const out = {};
  g.edges.forEach(function (e) { out[e.a.key + '>' + e.b.key] = Math.round(e.value * 100) / 100; });
  return out;
};
const plain = function (x) { return JSON.parse(JSON.stringify(x)); };

test('nothing chosen: first measure on level 1, the rest on level 2', function () {
  const g = M.build(list({ Revenue: 100, Costs: 60, Profit: 40 }), cfgOf());
  assert.equal(g.auto, true);
  assert.deepEqual(plain(g.cols.map(function (c) { return c.map(function (n) { return n.key; }); })), [['Revenue'], ['Costs', 'Profit']]);
  assert.deepEqual(flows(g), { 'Revenue>Costs': 60, 'Revenue>Profit': 40 });
});

test('chosen levels are used, empty levels are closed up, a new measure waits for a level', function () {
  const g = M.build(list({ A: 10, B: 10, New: 5, Hidden: 3 }), cfgOf({ measures: { A: { level: 2 }, B: { level: 7 }, Hidden: { level: 0 } } }));
  assert.deepEqual(plain(g.levels), [2, 7]);
  assert.deepEqual(flows(g), { 'A>B': 10 });
  assert.deepEqual(plain(g.unplaced), ['New']);
  assert.equal(g.byId.Hidden, undefined);
});

test('comes from: only the chosen measures feed it, also across a level', function () {
  const cfg = cfgOf({ measures: {
    Rev: { level: 1 }, COGS: { level: 2 }, Gross: { level: 2 },
    Staff: { level: 3, source: 'pick', from: ['Gross'] }, Tax: { level: 3, source: 'pick', from: ['Rev'] }, Extra: { level: 3, source: 'none' }
  } });
  const g = M.build(list({ Rev: 100, COGS: 30, Gross: 60, Staff: 50, Tax: 10, Extra: 5 }), cfg);
  assert.deepEqual(flows(g), { 'Rev>COGS': 30, 'Rev>Gross': 60, 'Gross>Staff': 50, 'Rev>Tax': 10 });
});

test('automatic, by size: every source feeds every measure in proportion', function () {
  const cfg = cfgOf({ measures: { A: { level: 1 }, B: { level: 1 }, X: { level: 2 }, Y: { level: 2 } } });
  assert.deepEqual(flows(M.build(list({ A: 75, B: 25, X: 60, Y: 40 }), cfg)), { 'A>X': 45, 'A>Y': 30, 'B>X': 15, 'B>Y': 10 });
});

test('automatic, top to bottom: filled in list order, fewest links', function () {
  const cfg = cfgOf({ flow: { auto: 'fill' }, order: ['B', 'A', 'X', 'Y'], measures: { A: { level: 1 }, B: { level: 1 }, X: { level: 2 }, Y: { level: 2 } } });
  assert.deepEqual(flows(M.build(list({ A: 75, B: 25, X: 60, Y: 40 }), cfg)), { 'B>X': 25, 'A>X': 35, 'A>Y': 40 });
});

test('automatic links off: only chosen sources are linked', function () {
  const cfg = cfgOf({ flow: { auto: 'none' }, measures: { A: { level: 1 }, X: { level: 2 }, Y: { level: 2, source: 'pick', from: ['A'] } } });
  assert.deepEqual(flows(M.build(list({ A: 10, X: 5, Y: 5 }), cfg)), { 'A>Y': 5 });
});

test('no measure ever gives or receives more than its value, whatever is chosen', function () {
  let seed = 5;
  const rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let run = 0; run < 200; run++) {
    const vals = {}; const measures = {}; const keys = [];
    for (let i = 0; i < 14; i++) {
      const k = 'm' + i;
      vals[k] = Math.round(rnd() * 1000) + 1;
      measures[k] = { level: 1 + Math.floor(rnd() * 4), source: ['auto', 'pick', 'none'][Math.floor(rnd() * 3)], from: keys.filter(function () { return rnd() < 0.4; }) };
      keys.push(k);
    }
    const g = M.build(list(vals), cfgOf({ measures: measures, flow: { auto: run % 2 ? 'fill' : 'share' } }));
    g.nodes.forEach(function (n) {
      assert.ok(n.out <= n.value * (1 + 1e-6), 'gives too much');
      assert.ok(n.in <= n.value * (1 + 1e-6), 'receives too much');
    });
    g.edges.forEach(function (e) { assert.ok(e.a.L < e.b.L && e.value > 0); });
  }
});

test('negative, zero and empty measures: left out and named, or drawn by size with the real value kept', function () {
  const vals = { Rev: 100, Cost: -60, Zero: 0, Empty: NaN };
  const lv = { Rev: { level: 1 }, Cost: { level: 2 }, Zero: { level: 2 }, Empty: { level: 2 } };
  assert.deepEqual(plain(M.build(list(vals), cfgOf({ measures: lv })).notDrawn), ['Cost', 'Zero', 'Empty']);
  const g = M.build(list(vals), cfgOf({ measures: lv, data: { negatives: 'size' } }));
  assert.equal(g.byId.Cost.value, 60);
  assert.equal(g.byId.Cost.real, -60);
  assert.deepEqual(plain(g.notDrawn), ['Zero', 'Empty']);
});

test('hover: everything before and after a measure, not its neighbours', function () {
  const cfg = cfgOf({ measures: { A: { level: 1 }, B: { level: 1 }, X: { level: 2, source: 'pick', from: ['A'] }, Y: { level: 2, source: 'pick', from: ['B'] }, Z: { level: 3, source: 'pick', from: ['X'] } } });
  const t = M.trace(M.build(list({ A: 5, B: 5, X: 5, Y: 5, Z: 5 }), cfg), 'X');
  assert.deepEqual(Object.keys(t.nodes).sort(), ['A', 'X', 'Z']);
  assert.equal(Object.keys(t.edges).length, 2);
});

test('possible sources: the measures on earlier levels only', function () {
  const cfg = cfgOf({ measures: { A: { level: 1 }, B: { level: 2 }, C: { level: 3 }, D: { level: 0 } } });
  assert.deepEqual(plain(M.possibleSources(cfg, ['A', 'B', 'C', 'D'], 'C')), ['A', 'B']);
  assert.deepEqual(plain(M.possibleSources(cfg, ['A', 'B', 'C', 'D'], 'A')), []);
});

test('broken saved levels, order and names never throw', function () {
  ['{"measures":[],"order":"x","names":7}', '{"measures":{"A":null,"B":"x"}}'].forEach(function (s) {
    assert.equal(M.build(list({ A: 1, B: 2 }), Ms.readFrom(JSON.parse(s))).nodes.length, 2);
  });
});

test('chart text keeps its size and weight: font names never close the style attribute', function () {
  const src = h.read('measure-sankey/chart.js');
  assert.equal(/font-family:' \+ Ms\.fontStack/.test(src), false);
  assert.match(src, /function fontAttr \(font\) \{ return Ms\.fontStack\(font\)\.replace\(\/"\/g, "'"\); \}/);
});

// ---- middle totals ----
const budget = function () {
  const m = {};
  ['I1', 'I2', 'I3', 'I4', 'I5'].forEach(function (k) { m[k] = { level: 1 }; });
  ['S1', 'S2', 'S3', 'S4'].forEach(function (k) { m[k] = { level: 2 }; });
  return cfgOf({ measures: m, names: { 1: 'Income', 2: 'Spending' } });
};
const BUDGET = { I1: 50, I2: 20, I3: 10, I4: 10, I5: 10, S1: 40, S2: 20, S3: 10, S4: 10 };

test('middle level: collects five incomes and distributes to four kinds of spending', function () {
  const cfg = budget();
  const id = M.insertMiddle(cfg, 1);
  const g = M.build(list(BUDGET), cfg);
  assert.equal(g.byId[id].value, 100);
  assert.equal(g.byId[id].in, 100);
  assert.equal(Math.round(g.byId[id].out), 80);
  assert.equal(g.edges.length, 9);
  assert.ok(g.edges.every(function (e) { return e.a.key === id || e.b.key === id; }));
  assert.deepEqual(plain(cfg.names), { 1: 'Income', 3: 'Spending' });
});

test('middle level: spending above income is still drawn in full; a side can be chosen', function () {
  const cfg = budget();
  const id = M.insertMiddle(cfg, 1);
  const more = Object.assign({}, BUDGET, { S1: 80 });
  assert.equal(M.build(list(more), cfg).byId[id].value, 120);
  cfg.middle[0].value = 'in';
  assert.equal(M.build(list(more), cfg).byId[id].value, 100);
});

test('middle groups: Total → Needs and Wants take their size from the spending behind them', function () {
  const cfg = budget();
  const total = M.insertMiddle(cfg, 1);
  const needs = M.insertMiddle(cfg, 2);
  const wants = M.newMiddle(cfg, 3);
  ['S1', 'S2'].forEach(function (k) { Object.assign(cfg.measures[k], { source: 'pick', from: [needs] }); });
  ['S3', 'S4'].forEach(function (k) { Object.assign(cfg.measures[k], { source: 'pick', from: [wants] }); });
  const g = M.build(list(BUDGET), cfg);
  assert.deepEqual([total, needs, wants].map(function (k) { return g.byId[k].value; }), [100, 60, 20]);
  assert.equal(flows(g)[total + '>' + needs], 60);
  assert.equal(flows(g)[total + '>' + wants], 20);
});

test('middle level: sources chosen across it move to the total; removing it closes the level again', function () {
  const cfg = budget();
  Object.assign(cfg.measures.S1, { source: 'pick', from: ['I1'] });
  const colors = plain(cfg.levels);
  const id = M.insertMiddle(cfg, 1);
  assert.deepEqual(plain(cfg.measures.S1), { level: 3, source: 'pick', from: [id] });
  M.removeMiddle(cfg, id);
  assert.deepEqual(plain(cfg.measures.S1), { level: 2, source: 'auto', from: [] });
  assert.deepEqual(plain(cfg.names), { 1: 'Income', 2: 'Spending' });
  assert.deepEqual(plain(cfg.levels), colors);
  assert.deepEqual(plain(cfg.middle), []);
});

test('middle level: nothing through it → left out and named; all 8 levels used → refused', function () {
  const cfg = budget();
  const id = M.insertMiddle(cfg, 1);
  cfg.measures[id].source = 'none';
  ['S1', 'S2', 'S3', 'S4'].forEach(function (k) { cfg.measures[k].source = 'none'; });
  const g = M.build(list(BUDGET), cfg);
  assert.deepEqual(plain(g.emptyMiddle), ['Total']);
  assert.equal(g.cols.length, 2);
  cfg.measures.S1.level = 8;
  assert.equal(M.insertMiddle(cfg, 1), null);
});

test('middle totals never give or receive more than their value either', function () {
  let seed = 9;
  const rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let run = 0; run < 200; run++) {
    const vals = {}; const measures = {}; const keys = []; const middle = [];
    for (let i = 0; i < 16; i++) {
      const mid = i % 4 === 3; const k = mid ? 'middle:' + i : 'm' + i;
      if (mid) middle.push({ id: k, name: k, value: ['larger', 'in', 'out'][run % 3] }); else vals[k] = Math.round(rnd() * 1000) + 1;
      measures[k] = { level: 1 + Math.floor(rnd() * 5), source: ['auto', 'pick', 'auto', 'none'][Math.floor(rnd() * 4)], from: keys.filter(function () { return rnd() < 0.4; }) };
      keys.push(k);
    }
    const g = M.build(list(vals), cfgOf({ measures: measures, middle: middle, flow: { auto: run % 2 ? 'fill' : 'share' } }));
    g.nodes.forEach(function (n) { assert.ok(n.value > 0 && n.out <= n.value * (1 + 1e-6) && n.in <= n.value * (1 + 1e-6)); });
  }
});

// ---- labels, colours, numbers ----
test('three digits: 1.17B, 96.4M, 298M, and fixed decimals stay the default', function () {
  const f = { scale: 'dynamic', decimals: 1, significant: true, unit: '' };
  assert.deepEqual([1171e6, 96.4e6, 298.2e6, 9.999e6, -70.1e6, 42].map(function (v) { return Ms.formatNumber(v, f); }), ['1.17B', '96.4M', '298M', '10.0M', '-70.1M', '42']);
  assert.equal(Ms.formatNumber(298.2e6, Ms.DEFAULTS.numbers), '298.2M');
});

test('labels: outside = first left, last right, middle above; a level can differ, and moves with its level', function () {
  const cfg = budget();
  cfg.labels.side = 'outside';
  cfg.labels.levels = { 2: { lines: 'two', percent: 'yes' } };
  M.insertMiddle(cfg, 1);
  const g = M.build(list(BUDGET), cfg);
  assert.deepEqual([0, 1, 2].map(function (L) { return M.labelOf(g, cfg, L).side; }), ['left', 'above', 'right']);
  assert.equal(M.labelOf(g, cfg, 2).percent, true);
  assert.equal(M.labelOf(g, cfg, 0).percent, false);
  assert.deepEqual([0, 1, 2].map(function (L) { return M.labelOf(g, cfgOf(), L).side; }), ['right', 'right', 'left']);
});

test('link colour "outer": the measure on either side of a total, also when the total is a measure itself', function () {
  const cfg = budget();
  const id = M.insertMiddle(cfg, 1);
  M.build(list(BUDGET), cfg).edges.forEach(function (e) { assert.notEqual(M.outerEnd({ cols: [[1, 2], [1], [1, 2]] }, e).key, id); });
  const c2 = cfgOf({ measures: { A: { level: 1 }, B: { level: 1 }, All: { level: 2 }, X: { level: 3 }, Y: { level: 3 } } });
  const g = M.build(list({ A: 5, B: 5, All: 10, X: 6, Y: 4 }), c2);
  g.edges.forEach(function (e) { assert.notEqual(M.outerEnd(g, e).key, 'All'); });
});

test('labels that clash move apart as little as possible, and give up when it would be too far', function () {
  assert.deepEqual(plain(M.spread([{ top: 0, h: 10 }, { top: 4, h: 10 }, { top: 40, h: 10 }], -20, 100, 10)), [-3, 7, 40]);
  assert.deepEqual(plain(M.spread([{ top: 0, h: 10 }, { top: 4, h: 10 }], 0, 100, 10)), [0, 10]);
  assert.equal(M.spread([{ top: 0, h: 10 }, { top: 0, h: 10 }, { top: 0, h: 10 }, { top: 0, h: 10 }], 0, 100, 10), null);
  assert.equal(M.spread([{ top: 0, h: 10 }, { top: 5, h: 10 }], 0, 15, 10), null);
});

test('long names go on to new lines; only what is left after the last line is cut', function () {
  const w = function (text, max, width) {
    return plain(M.wrap(text, max, function (t) { return t.length <= width; }, function (t) { return t.length <= width ? t : t.slice(0, width - 1).trim() + '…'; }));
  };
  assert.deepEqual(w('Revenue', 3, 12), { lines: ['Revenue'], full: true });
  assert.deepEqual(w('Back to current account', 3, 12), { lines: ['Back to', 'current', 'account'], full: true });
  assert.deepEqual(w('Back to current account', 2, 12), { lines: ['Back to', 'current acc…'], full: false });
  assert.deepEqual(w('Back to current account', 1, 12), { lines: ['Back to cur…'], full: false });
  assert.deepEqual(w('total_net_sales-EUR', 3, 10), { lines: ['total_net_', 'sales-EUR'], full: true });
  assert.deepEqual(w('Interdepartmental', 3, 10), { lines: ['Interdepar', 'tmental'], full: true });
  assert.deepEqual(w('Promotion balances', 3, 7), { lines: ['Promot…'], full: false }); // short words are never split
  assert.deepEqual(w('Interdepartmental', 3, 4), { lines: ['Int…'], full: false });
});
