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
