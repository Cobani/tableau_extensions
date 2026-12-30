'use strict';
// Status Cards: day, month and year to date, targets, pace and forecast (status-cards/periods.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');

const win = h.sandbox(['shared/core.js', 'status-cards/icons.js', 'status-cards/config.js', 'status-cards/model.js', 'status-cards/periods.js']);
const M = win.ScModel;
const P = win.ScPeriods;
const near = function (a, b, what) { assert.ok(a != null && Math.abs(a - b) < 0.01, (what || '') + ' ' + a + ' is not ' + b); };
const cell = function (v) { return v == null ? { value: '%null%', nativeValue: null, formattedValue: 'Null' } : { value: v, nativeValue: v, formattedValue: String(v) }; };
const iso = function (n) { return new Date(n * 864e5).toISOString().slice(0, 10); };
const LATER = P.num(2030, 0, 1);
/** rows: [date, value, target] in date order. */
const card = function (rows) {
  return M.build(rows.map(function (r) { return r.map(cell); }).reverse(), { card: null, values: [{ index: 1, name: 'v' }], numbers: [1, 2], texts: [], dates: [{ index: 0, fieldName: 'Day' }], combine: 'sum' })[0];
};
const days = function (from, to, f) { const out = []; for (let d = from; d <= to; d++) out.push([iso(d)].concat(f(d))); return out; };
const sec = function (d, id) { return d.sections.find(function (s) { return s.id === id; }); };
const o = function (x) { return Object.assign({ compare: 2, kind: 'flow', target: 'month', today: LATER }, x); };

test('a month target on daily rows: day, month and year to date, pace and forecast', function () {
  // 1 Jan – 20 Dec 2026: 100 a day, 288.7 a day in December; 12,000 a month
  const dec = P.num(2026, 11, 1);
  const d = P.detail(card(days(P.num(2026, 0, 1), P.num(2026, 11, 20), function (n) { return [n >= dec ? 288.7 : 100, 12000]; })), o());
  assert.equal(d.grain, 'day');
  near(sec(d, 'day').target, 387.10);
  const m = sec(d, 'month');
  near(m.actual, 5774);
  near(m.target, 7741.94);
  near(m.achievement, 0.7458);
  near(m.rate, 288.7);
  near(m.forecast, 8949.7);
  near(m.full, 12000);
  near(m.forecastAchievement, 0.7458);
  const y = sec(d, 'year');
  near(y.actual, 334 * 100 + 5774);
  near(y.target, 11 * 12000 + 7741.94);
  near(y.full, 144000);
  near(y.forecast, y.actual / 354 * 365);
  assert.equal(y.partial, false);
  const c = d.chart;
  near(c.actual[c.actual.length - 1][1], y.actual);
  near(c.target[c.target.length - 1][1], 144000);
  near(c.forecast[1][1], y.forecast);
});

test('a target for each date adds up; later dates that are filled in make the full month', function () {
  const rows = days(P.num(2026, 3, 1), P.num(2026, 3, 30), function (n) { return [n <= P.num(2026, 3, 10) ? 5 : null, 10]; });
  const m = sec(P.detail(card(rows), o({ target: 'date' })), 'month');
  near(m.actual, 50);
  near(m.target, 100);
  near(m.full, 300);
  near(m.forecast, 150);
  const short = sec(P.detail(card(rows.slice(0, 10)), o({ target: 'date' })), 'month');
  near(short.full, 300, 'not filled in yet: on at the average');
});

test('a year target is spread over the days of the year', function () {
  const y = sec(P.detail(card(days(P.num(2026, 0, 1), P.num(2026, 0, 31), function () { return [1, 3650]; })), o({ target: 'year' })), 'year');
  near(y.target, 310);
  near(y.full, 3650);
});

test('months without a target yet get the average month: 12 × the target, exactly', function () {
  const rows = [1, 2, 3, 4, 5, 6, 7, 8].map(function (m) { return ['2026-0' + m + '-01', 100, 21500]; });
  const d = P.detail(card(rows), o({ target: 'date' }));
  near(sec(d, 'year').full, 258000);
  near(sec(d, 'year').target, 172000);
  near(d.chart.target[d.chart.target.length - 1][1], 258000);
});

test('data that starts later in the year: pace and target count from there, and it says so', function () {
  const y = sec(P.detail(card(days(P.num(2026, 8, 1), P.num(2026, 8, 30), function () { return [10, 300]; })), o()), 'year');
  assert.equal(y.partial, true);
  near(y.rate, 10);
  near(y.target, 300);
  near(y.forecast, 300 + 92 * 10);
});

test('monthly dates: no day section; a running month counts up to today', function () {
  const rows = [['2026-01-01', 310, 620], ['2026-02-01', 280, 560], ['2026-03-01', 100, 310]];
  const full = P.detail(card(rows), o({ target: 'date' }));
  assert.equal(full.grain, 'month');
  assert.deepEqual(JSON.parse(JSON.stringify(full.sections.map(function (s) { return s.id; }))), ['month', 'year']);
  assert.equal(sec(full, 'month').forecast, null);
  near(sec(full, 'month').prev, 280);
  const running = P.detail(card(rows), o({ target: 'date', today: P.num(2026, 2, 10) }));
  near(sec(running, 'month').target, 100);
  near(sec(running, 'month').forecast, 310);
  assert.equal(sec(running, 'month').prev, null); // 10 days against a whole February would mislead
});

test('without a target: the same days of last month and last year', function () {
  const d = P.detail(card(days(P.num(2025, 0, 1), P.num(2026, 2, 31), function (n) { return [n < P.num(2026, 0, 1) ? 1 : 2, null]; })), o({ compare: null }));
  const m = sec(d, 'month');
  assert.equal(m.target, null);
  near(m.prev, 56); // 31 March against the 28 days of February
  near(sec(d, 'year').prev, 90);
  near(sec(d, 'year').prevChange, 1);
});

test('a leap day compares with 28 February, not 1 March', function () {
  const y = sec(P.detail(card(days(P.num(2027, 0, 1), P.num(2028, 1, 29), function () { return [1, null]; })), o({ compare: null })), 'year');
  assert.equal(P.text(y.prevTo, true), '28 Feb 2027');
});

test('a balance is never added up: latest value, its target, changes since', function () {
  const d = P.detail(card(days(P.num(2025, 11, 1), P.num(2026, 1, 10), function (n) { return [n, 30000]; })), o({ kind: 'level' }));
  assert.equal(d.sections.length, 1);
  assert.equal(d.sections[0].actual, P.num(2026, 1, 10));
  assert.equal(d.sections[0].target, 30000);
  assert.equal(d.chart.cumulative, false);
  assert.ok(d.chart.target.length >= 2 && d.chart.target.every(function (p) { return p[1] === 30000; }));
  assert.equal(d.changes.map(function (c) { return c.id + c.diff; }).join(), 'previous1,month10,year41');
});

test('big number to date: against the whole target or the part so far', function () {
  const c = card(days(P.num(2026, 3, 1), P.num(2026, 3, 15), function () { return [10, 600]; }));
  assert.equal(P.toDate(c, o({ id: 'month', full: true })).ref, 600);
  near(P.toDate(c, o({ id: 'month', full: false })).ref, 300);
  assert.equal(P.toDate(c, o({ id: 'month' })).v, 150);
});

test('date parts: YEAR + MONTH make months; a month without a year has no periods', function () {
  const build = function (dates, rows) { return M.build(rows.map(function (r) { return r.map(cell); }).reverse(), { card: null, values: [{ index: dates.length, name: 'v' }], numbers: [dates.length], texts: [], dates: dates.map(function (n, i) { return { index: i, fieldName: n }; }), combine: 'sum' })[0]; };
  const d = P.detail(build(['MONTH(Day)', 'YEAR(Day)'], [['January', 2026, 5], ['February', 2026, 6]]), o({ compare: null }));
  assert.equal(d.grain, 'month');
  assert.equal(sec(d, 'year').actual, 11);
  assert.equal(P.detail(build(['MONTH(Day)'], [['January', 5]]), o({ compare: null })), null);
  assert.equal(P.detail(build([], [[5]]), o({ compare: null })), null);
});

test('date texts', function () {
  assert.equal(P.text(P.num(2026, 11, 20)), '20 December 2026');
  assert.equal(P.span(P.num(2026, 10, 1), P.num(2026, 10, 20)), '1–20 Nov 2026');
  assert.equal(P.span(P.num(2025, 0, 1), P.num(2025, 11, 20)), '1 Jan – 20 Dec 2025');
});
