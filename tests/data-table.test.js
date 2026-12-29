'use strict';
// Data Table: rows, sub-levels, totals, filters, sorting and exact selection (data-table/model.js), and
// the short number format and column settings (data-table/config.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');

const win = h.sandbox(['shared/core.js', 'shared/formula.js', 'data-table/icons.js', 'data-table/config.js', 'data-table/model.js']);
const Dt = win.Dt;
const M = win.DtModel;
const plain = function (v) { return JSON.parse(JSON.stringify(v)); };
const textOf = function (col, v) { return v == null ? 'Null' : String(v); };

/** fields: 'name:tile' for a dimension, 'SUM(name):tile' for a measure; rows in worksheet order. */
function make (fields, rows) {
  const fs = fields.map(function (s) {
    const p = s.split(':');
    const agg = Dt.aggOf(p[0]);
    const key = p[0].replace(/^[A-Z]+\((.*)\)$/, '$1');
    return { key: key, name: key, role: agg ? 'measure' : 'dim', agg: agg, tile: p[1] || 'columns', date: false, samples: [], members: {} };
  });
  return {
    fields: fs,
    recs: rows.map(function (r, ix) {
      return { ix: ix, r: r.slice(), t: r.map(function (v) { return v == null ? 'Null' : String(v); }), n: r.map(function (v) { return typeof v === 'number' ? v : null; }) };
    })
  };
}
const cfgOf = function (over) { return win.ExtCore.merge(Dt.DEFAULTS, over || {}); };
const state = function (over) { return Object.assign({ sorts: [], filters: {}, open: {} }, over); };
const names = function (m) { return plain(m.rows.map(function (r) { return '>'.repeat(r.depth) + r.recs[0].t[r.hier ? r.levelField : m.cols[0].f]; })); };
const val = function (raw, m, row, key) { return M.value(raw, m.info, m.info.at[key], row.recs); };

const DATA = make(['Promo', 'Type', 'SUM(Before)', 'SUM(During)', 'AGG(Uplift)', 'Region:levels', 'Store:levels'], [
  ['A', 'x', 100, 110, 0.10, 'North', 's1'], ['A', 'x', 100, 130, 0.30, 'North', 's2'], ['A', 'x', 50, 60, 0.20, 'South', 's3'],
  ['B', 'y', 10, 20, 1.00, 'North', 's1'], ['C', 'x', 500, 400, -0.20, null, null]
]);

test('one row per combination of column dimensions; the first text column opens into the Sub-levels tile', function () {
  const m = M.build(DATA, cfgOf(), state(), textOf);
  assert.deepEqual(names(m), ['A', 'B', 'C']);
  assert.deepEqual(plain(m.cols.map(function (c) { return c.key; })), ['Promo', 'Type', 'Before', 'During', 'Uplift']);
  assert.equal(m.rows[0].next.Promo, true);
  assert.equal(m.rows[2].next.Promo, undefined, 'only nulls below: nothing to open');
  assert.equal(val(DATA, m, m.rows[0], 'Before'), 250);
  assert.equal(val(DATA, m, m.total, 'During'), 720);
});

test('expanding shows the next level under the row, level by level, and totals do not count it twice', function () {
  const a = M.build(DATA, cfgOf(), state(), textOf).rows[0].key;
  let m = M.build(DATA, cfgOf(), state({ open: { [a]: 'Promo' } }), textOf);
  assert.deepEqual(names(m), ['A', '>North', '>South', 'B', 'C']);
  assert.equal(val(DATA, m, m.rows[1], 'Before'), 200);
  m = M.build(DATA, cfgOf(), state({ open: { [a]: 'Promo', [m.rows[1].key]: 'Promo' } }), textOf);
  assert.deepEqual(names(m), ['A', '>North', '>>s1', '>>s2', '>South', 'B', 'C']);
  assert.equal(val(DATA, m, m.total, 'Before'), 760);
  assert.deepEqual(names(M.build(DATA, cfgOf({ expand: { start: 'expanded' } }), state(), textOf)), ['A', '>North', '>South', 'B', '>North', 'C']);
});

test('any text column can have its own hierarchy, also from a field on Columns; a row opens by one column at a time', function () {
  const cfg = cfgOf({ columns: { Promo: { levels: ['Region'] }, Type: { levels: ['Store'] } } });
  let m = M.build(DATA, cfg, state(), textOf);
  assert.deepEqual(plain(m.rows[0].next), { Promo: true, Type: true });
  m = M.build(DATA, cfg, state({ open: { [m.rows[0].key]: 'Type' } }), textOf);
  assert.deepEqual(names(m).slice(0, 4), ['A', '>s1', '>s2', '>s3']);
  assert.deepEqual(plain(m.rows[1].next), {});
  m = M.build(DATA, cfgOf({ columns: { Type: { levels: ['Promo'] } } }), state(), textOf);
  assert.deepEqual(plain(m.cols.map(function (c) { return c.key; })), ['Type', 'Before', 'During', 'Uplift']);
  assert.deepEqual(names(m), ['x', 'y']);
});

test('total rules: a calculation stays empty until a rule is picked; formula, weighted average, ratio', function () {
  const at = function (over) { const m = M.build(DATA, cfgOf({ columns: { Uplift: over } }), state(), textOf); return [val(DATA, m, m.rows[0], 'Uplift'), val(DATA, m, m.rows[1], 'Uplift')]; };
  assert.deepEqual(at({}), [null, 1], 'one mark: Tableau\'s own value');
  assert.ok(Math.abs(at({ roll: 'formula', formula: '[During] / [Before] - 1' })[0] - 0.2) < 1e-9);
  assert.ok(Math.abs(at({ roll: 'wavg', w: 'Before' })[0] - 0.2) < 1e-9);
  assert.equal(at({ roll: 'ratio', num: 'During', den: 'Before' })[0], 1.2);
  assert.equal(at({ roll: 'formula', formula: '[During] / ' })[0], null);
  const same = make(['P', 'AGG(Rate)', 'S:levels'], [['A', 0.05, 'a'], ['A', 0.05, 'b']]);
  const m = M.build(same, cfgOf(), state(), textOf);
  assert.equal(val(same, m, m.rows[0], 'Rate'), 0.05, 'the same number everywhere needs no rule');
});

test('sorting: numbers, text, several columns, nulls last, sub-levels inside their parent', function () {
  const by = function (sorts, open) { return names(M.build(DATA, cfgOf(), state({ sorts: sorts, open: open || {} }), textOf)); };
  assert.deepEqual(by([{ key: 'Before', dir: 'desc' }]), ['C', 'A', 'B']);
  assert.deepEqual(by([{ key: 'Uplift', dir: 'asc' }]), ['C', 'B', 'A'], 'A has no value: last');
  assert.deepEqual(by([{ key: 'Uplift', dir: 'desc' }]), ['B', 'C', 'A']);
  assert.deepEqual(by([{ key: 'Type', dir: 'desc' }, { key: 'Before', dir: 'desc' }]), ['B', 'C', 'A']);
  const a = M.build(DATA, cfgOf(), state(), textOf).rows[0].key;
  assert.deepEqual(by([{ key: 'Before', dir: 'asc' }], { [a]: 'Promo' }), ['B', 'A', '>South', '>North', 'C']);
});

test('sorting by a field that is not a column: hidden measure or dimension, extra field, sub-level', function () {
  const D = make(['P', 'SUM(V)', 'SUM(Rank)', 'Code', 'AGG(Rate)', 'Prio:extra', 'Sub:levels'], [
    ['A', 1, 20, 'm', 0.5, 3, 'k'], ['A', 1, 20, 'c', 0.1, 9, 'z'], ['B', 1, 10, 'd', 0.3, 5, 'a'], ['C', 1, 30, 'b', 0.2, null, null]]);
  const hide = { Rank: { show: 'no' }, Code: { show: 'no' }, Rate: { show: 'no' } };
  const by = function (key, dir) { return names(M.build(D, cfgOf({ columns: hide }), state({ sorts: [{ key: key, dir: dir }] }), textOf)).join(''); };
  assert.equal(by('Rank', 'asc'), 'BCA', 'measures by their total: A is 40');
  assert.equal(by('Rank', 'desc'), 'ACB');
  assert.equal(by('Code', 'asc'), 'CAB', 'A holds c and m: c counts');
  assert.equal(by('Code', 'desc'), 'ABC', 'descending: m counts');
  assert.equal(by('Rate', 'asc'), 'ACB', 'a calculation without a total rule still sorts');
  assert.equal(by('Prio', 'asc'), 'ABC', 'no value: last');
  assert.equal(by('Prio', 'desc'), 'ABC');
  assert.equal(by('Sub', 'asc'), 'BAC');
  assert.equal(by('Gone', 'asc'), 'ABC');
});

test('header filters: text, sub-level and number filters; totals follow; lists respect the other filters', function () {
  const go = function (filters) { return M.build(DATA, cfgOf(), state({ filters: filters }), textOf); };
  assert.deepEqual(names(go({ Type: { in: ['x'] } })), ['A', 'C']);
  let m = go({ Region: { in: ['South'] } });
  assert.deepEqual(names(m), ['A']);
  assert.equal(val(DATA, m, m.total, 'Before'), 50);
  assert.deepEqual(names(go({ Before: { in: null, min: 100, max: 300 } })), ['A']);
  assert.deepEqual(names(go({ Before: { in: ['10'], min: null, max: null } })), ['B']);
  assert.deepEqual(names(go({ Type: { in: [] } })), []);
  const list = function (key, filters) { return plain(M.choices(DATA, cfgOf(), state({ filters: filters }), key, textOf).map(function (o) { return o.t; })); };
  assert.deepEqual(list('Promo', { Type: { in: ['x'] } }), ['A', 'C']);
  assert.deepEqual(list('Type', { Type: { in: ['x'] } }), ['x', 'y'], 'its own filter does not shorten its list');
  assert.deepEqual(list('Before', {}), ['10', '250', '500']);
  assert.deepEqual(list('Region', {}), ['North', 'South', 'Null']);
});

test('a second value hides its field as a column, a symbol condition does not; Always and order win', function () {
  const cols = function (over) { return plain(M.columns(DATA, cfgOf(over)).cols.map(function (c) { return c.key; })); };
  assert.deepEqual(cols({ columns: { Promo: { second: { field: 'Type' } } } }), ['Promo', 'Before', 'During', 'Uplift']);
  assert.deepEqual(cols({ columns: { Promo: { second: { field: 'Type' } }, Type: { show: 'yes' } } }), ['Promo', 'Type', 'Before', 'During', 'Uplift']);
  assert.deepEqual(cols({ columns: { Promo: { symbol: { field: 'Type', values: 'x' } } } }), ['Promo', 'Type', 'Before', 'During', 'Uplift']);
  assert.deepEqual(cols({ order: ['During', 'gone', 'Promo'], columns: { Uplift: { show: 'no' } } }), ['During', 'Promo', 'Type', 'Before']);
});

test('selection: the fewest fields that match exactly the clicked rows', function () {
  const a = M.build(DATA, cfgOf(), state(), textOf).rows[0].key;
  const m = M.build(DATA, cfgOf(), state({ open: { [a]: 'Promo' } }), textOf);
  const sel = function (rows, raw) { const s = M.selection(raw || DATA, rows); return [s.exact, plain(s.criteria.map(function (c) { return [(raw || DATA).fields[c.f].key, c.values]; }))]; };
  assert.deepEqual(sel([m.rows[0]]), [true, [['Promo', ['A']]]]);
  assert.deepEqual(sel([m.rows[1]]), [true, [['Promo', ['A']], ['Region', ['North']]]]);
  assert.deepEqual(sel([m.rows[0], m.rows[3]]), [true, [['Promo', ['A', 'B']]]]);
  // Two rows whose fields cross: (a, 1) + (b, 2) would also pick (a, 2) and (b, 1).
  const X = make(['P', 'Q', 'SUM(V)'], [['a', 'one', 1], ['a', 'two', 2], ['b', 'one', 3], ['b', 'two', 4]]);
  const mx = M.build(X, cfgOf(), state(), textOf);
  assert.equal(sel([mx.rows[0], mx.rows[3]], X)[0], false);
  assert.deepEqual(sel([mx.rows[0]], X), [true, [['P', ['a']], ['Q', ['one']]]]);
  // A field that is a measure in Tableau can't be selected by.
  X.fields[1].noSelect = true;
  assert.deepEqual(sel([mx.rows[0], mx.rows[1]], X), [true, [['P', ['a']]]]);
});

test('short numbers: three digits, full below 10,000, never 1000K', function () {
  const f = Dt.DEFAULTS.format;
  const s = function (v) { return Dt.formatNumber(v, f); };
  assert.deepEqual([820e6, 1.21e9, 16e6, 1.67e6, 34562, 2821, 4.32, 0, -48700, 999600, 9999.7].map(s),
    ['820M', '1.21B', '16.0M', '1.67M', '34.6K', '2,821', '4.3', '0', '−48.7K', '1.00M', '10.0K']);
  assert.equal(Dt.formatNumber(1284500, f, { full: true }), '1,284,500');
  assert.equal(Dt.excelNumFmt(f, 1.21e9).split(';')[0], '#,##0.00,,,"B"');
});

test('column format: automatic keeps Tableau\'s percent, currency and + sign, plain numbers use the Numbers tab', function () {
  const cfg = cfgOf();
  const f = function (samples) { return Dt.formatFor(cfg, Dt.columnCfg(cfg, 'x'), samples); };
  assert.equal(Dt.formatNumber(0.0475, f(['4.75%', '5.00%'])), '4.75%');
  assert.equal(Dt.formatNumber(0.12, f(['+12.0%', '-3.0%']), { signed: true }), '+12.0%');
  assert.equal(Dt.formatNumber(12, f(['$1,200'])), '$12');
  assert.equal(f(['820,000,000']), cfg.format);
});

test('pill colors: known words get their tone, a picked color wins, others go by position', function () {
  const c = Dt.columnCfg(cfgOf({ columns: { S: { display: 'pill', colors: { Over: '#123456' } } } }), 'S');
  assert.equal(Dt.memberColor(c, 'Active', 5), '#2E9C7E');
  assert.equal(Dt.memberColor(c, 'Cancelled', 5), '#C24A42');
  assert.equal(Dt.memberColor(c, 'Over', 5), '#123456');
  assert.equal(Dt.memberColor(c, 'Something', 1), Dt.PALETTE[1]);
});

test('clicking: the selected row again clears it, Ctrl adds and removes, a plain click on one of several keeps that one', function () {
  const c = function (sel, key, add) { return plain(M.clickSelection(sel, key, add)); };
  assert.deepEqual(c([], 'a'), ['a']);
  assert.deepEqual(c(['a'], 'a'), []);
  assert.deepEqual(c(['a'], 'b'), ['b']);
  assert.deepEqual(c(['a'], 'b', true), ['a', 'b']);
  assert.deepEqual(c(['a', 'b'], 'a', true), ['b']);
  assert.deepEqual(c(['a', 'b'], 'a'), ['a']);
});

test('clearing runs before the selection list is emptied (else the row stays selected in Tableau)', function () {
  const src = /function selectRow[\s\S]*?\n  }\n/.exec(h.read('data-table/chart.js'))[0];
  assert.ok(src.indexOf('clearRows()') > 0 && src.indexOf('clearRows()') < src.indexOf('state.sel = next'));
});
