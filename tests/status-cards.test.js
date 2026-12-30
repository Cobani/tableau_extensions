'use strict';
// Status Cards: cards from the summary data, value against target, the status pill, arrangement (status-cards/model.js, config.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');
const theme = require('../shared/theme.js');

const win = h.sandbox(['shared/core.js', 'status-cards/icons.js', 'status-cards/config.js', 'status-cards/model.js']);
const M = win.ScModel;
const Sc = win.Sc;
const plain = function (v) { return JSON.parse(JSON.stringify(v)); };
const cell = function (v) { return v == null ? { value: '%null%', nativeValue: null, formattedValue: 'Null' } : { value: v, nativeValue: v, formattedValue: String(v) }; };
/** Rows in worksheet order; sent last-to-first like Tableau. */
const sent = function (rows) { return rows.map(function (r) { return r.map(cell); }).reverse(); };
const near = function (a, b) { assert.ok(Math.abs(a - b) < 1e-9, a + ' is not ' + b); };

// date, sales, orders, target, status
const WIDE = [['2026-01-01', 10, 1, 20, 'Bad'], ['2026-02-01', 30, 2, 25, 'Good'], ['2026-03-01', null, 3, 40, 'Later']];
const COLS = { card: null, values: [{ index: 1, name: 'Sales' }, { index: 2, name: 'Orders' }], numbers: [1, 2, 3], texts: [4], dates: [{ index: 0, fieldName: 'Day' }], combine: 'sum' };
const LATEST = { mode: 'latest', compare: 3, status: 4 };

test('one card per measure; the latest date is the last one with a value, so future targets are ignored', function () {
  const cards = M.build(sent(WIDE), COLS);
  assert.deepEqual(plain(cards.map(function (c) { return [c.key, c.nth]; })), [['Sales', 0], ['Orders', 1]]);
  const f = M.figures(cards[0], LATEST);
  assert.equal(f.v, 30);
  assert.equal(f.ref, 25);
  near(f.pct, 0.2);
  assert.equal(f.statusText, 'Good');
  assert.equal(f.date, '2026-02-01');
  assert.equal(f.ri, 1); // position in the data as sent: Tableau's tooltip needs it
  assert.deepEqual(plain(f.trend.map(function (p) { return p.v; })), [10, 30]);
  assert.equal(M.figures(cards[1], LATEST).v, 3);
});

test('one card per member, in worksheet order, dates sorted whatever order they arrive in', function () {
  const rows = [['B', '2026-02-01', 5], ['B', '2026-01-01', 9], ['A', '2026-01-01', 1]];
  const cards = M.build(sent(rows), { card: { index: 0, fieldName: 'KPI' }, values: [{ index: 2, name: 'x' }], numbers: [2], texts: [], dates: [{ index: 1, fieldName: 'Day' }], combine: 'sum' });
  assert.deepEqual(plain(cards.map(function (c) { return c.key; })), ['B', 'A']);
  assert.equal(M.figures(cards[0], { mode: 'latest' }).v, 5);
  assert.deepEqual(plain(cards[0].sel), [{ fieldName: 'KPI', value: ['B'] }]);
});

test('days that are shown as the same text ("Dec 2026") stay different days', function () {
  const rows = [['2026-12-01', 5], ['2026-12-02', 7]].map(function (r) { return [{ value: r[0], nativeValue: r[0], formattedValue: 'Dec 2026' }, cell(r[1])]; }).reverse();
  const c = M.build(rows, { card: null, values: [{ index: 1, name: 'v' }], numbers: [1], texts: [], dates: [{ index: 0, fieldName: 'Day' }], combine: 'sum' })[0];
  assert.equal(c.points.length, 2);
  assert.equal(M.figures(c, { mode: 'latest' }).v, 7);
});

test('no comparison: the previous date, with its name; nothing without one', function () {
  const cards = M.build(sent(WIDE), COLS);
  const f = M.figures(cards[1], { mode: 'latest', compare: null, previous: true });
  assert.equal(f.ref, 2);
  assert.equal(f.prevLabel, '2026-02-01');
  assert.equal(M.figures(cards[1], { mode: 'latest', compare: null }).ref, null);
});

test('total and average compare the same dates', function () {
  const sales = M.build(sent(WIDE), COLS)[0];
  const s = M.figures(sales, { mode: 'sum', compare: 3 });
  assert.equal(s.v, 40);
  assert.equal(s.ref, 45); // the target of the month without a value is left out
  assert.equal(M.figures(sales, { mode: 'average', compare: 3 }).v, 20);
});

test('several rows for one date are added up or averaged; no date at all is one point', function () {
  const rows = [['x', 10], ['y', 30]];
  const cols = { card: null, values: [{ index: 1, name: 'v' }], numbers: [1], texts: [], dates: [], combine: 'sum' };
  assert.equal(M.figures(M.build(sent(rows), cols)[0], { mode: 'latest' }).v, 40);
  assert.equal(M.figures(M.build(sent(rows), Object.assign({}, cols, { combine: 'average' }))[0], { mode: 'latest' }).v, 20);
});

test('unknown numbers stay unknown: no value, target 0, no rows', function () {
  const cols = Object.assign({}, COLS, { values: [{ index: 1, name: 'v' }] });
  const none = M.figures(M.build(sent([['2026-01-01', null, 1, 5, 'x']]), cols)[0], LATEST);
  assert.equal(none.v, null);
  assert.equal(none.pct, null);
  const zero = M.figures(M.build(sent([['2026-01-01', 7, 1, 0, 'x']]), cols)[0], LATEST);
  assert.equal(zero.pct, null);
  assert.equal(zero.diff, 7);
  assert.equal(M.figures(M.build([], cols)[0], LATEST).v, null);
});

test('status from a field: by name, by another word, or any other text without a color', function () {
  const L = Sc.DEFAULTS.status.levels;
  assert.equal(M.status(L, { text: 'critical' }).text, 'Critical');
  assert.equal(M.status(L, { text: 'On Track' }).text, 'Normal');
  assert.deepEqual(plain(M.status(L, { text: 'Paused' })), { text: 'Paused', color: null });
  assert.equal(M.status(L, { text: '' }), null);
});

test('status from the change: the first limit it reaches; lower is better turns it round', function () {
  const L = Sc.DEFAULTS.status.levels;
  const s = function (pct, low) { const r = M.status(L, { pct: pct, lowerIsBetter: low }); return r && r.text; };
  assert.equal(s(0.06), 'Normal');
  assert.equal(s(-0.13), 'Normal');
  assert.equal(s(-0.15), 'Normal');
  assert.equal(s(-0.2), 'Warning');
  assert.equal(s(-0.92), 'Critical');
  assert.equal(s(0.5, true), 'Critical');
  assert.equal(s(null), null);
});

test('date parts sort in calendar order', function () {
  const o = function (v) { return M.ordinal(cell(v)); };
  assert.ok(o('January') < o('February') && o('Q1') < o('Q3') && o('Week 9') < o('Week 10') && o('Monday') < o('Sunday'));
  assert.equal(o('March'), 3);
  assert.equal(o('Mon'), 1);
});

test('arrangement: as many as fit, rows of about the same length', function () {
  assert.equal(M.columns(4, 672, 240, 18), 2);
  assert.equal(M.columns(4, 1100, 240, 18), 4);
  assert.equal(M.columns(4, 800, 240, 18), 2); // 3 fit, but 2 + 2 reads better than 3 + 1
  assert.equal(M.columns(5, 1100, 240, 18), 3);
  assert.equal(M.columns(1, 50, 240, 18), 1);
});

test('a card uses the shared settings until it has its own; odd names are safe', function () {
  const cfg = Sc.merge(Sc.DEFAULTS, { cards: { A: { link: 'on', better: 'low', text: '', format: { scale: 'percent' } } } });
  const a = Sc.forCard(cfg, 'A');
  assert.equal(a.link, true);
  assert.equal(a.lowerIsBetter, true);
  assert.equal(a.text, Sc.DEFAULTS.compare.text);
  assert.equal(a.format.scale, 'percent');
  assert.equal(Sc.forCard(cfg, 'constructor').name, 'constructor');
  assert.equal(Sc.forCard(cfg, 'B').link, false);
});

test('numbers: automatic decimals never hide a small rate, no "−0"', function () {
  const f = Sc.DEFAULTS.format;
  assert.equal(Sc.formatNumber(23760, f), '23,760');
  assert.equal(Sc.formatNumber(0.038, f), '0.04');
  assert.equal(Sc.formatNumber(-4.25, f), '−4.3');
  assert.equal(Sc.formatNumber(-0.001, Object.assign({}, f, { scale: 'none' })), '0');
  assert.equal(Sc.formatNumber(null, f), '—');
});

test('a dark theme turns the text light, and back', function () {
  const midnight = JSON.parse(h.read('shared/themes/Midnight.json'));
  const dark = Sc.legible(theme.apply(plain(Sc.DEFAULTS), midnight, plain(Sc.THEME_MAP)));
  assert.equal(Sc.isDark(dark.tile.bgColor), true);
  ['title', 'value', 'compare', 'link'].forEach(function (k) { assert.equal(Sc.isDark(dark[k].color), false, k); });
  dark.tile.bgColor = '#FFFFFF';
  assert.equal(Sc.legible(dark).title.color, Sc.DEFAULTS.title.color);
});
