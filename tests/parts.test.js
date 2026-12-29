'use strict';
// shared/parts.js: text made of parts with their own constant or dynamic color (custom text of the KPI cards).
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../shared/text.js');
const P = require('../shared/parts.js');

function table (plan, status, color) {
  const col = function (fieldName, dataType, index) { return { fieldName: fieldName, dataType: dataType, index: index }; };
  const cell = function (v) { return { value: v, nativeValue: v, formattedValue: String(v) }; };
  return {
    columns: [col('Region', 'string', 0), col('AGG(vs Plan)', 'float', 1), col('AGG(Status)', 'string', 2), col('AGG(Color)', 'string', 3)],
    data: [[cell('North'), cell(plan), cell(status), cell(color)]]
  };
}
const ctx = function (plan, status, color) {
  return { model: T.buildModel(table(plan, status || 'On track', color || '#112233')), tokens: { 'big number': { t: '2.2B SAR', n: 2.2e9 } } };
};
const part = function (text, color, more) { return Object.assign({ text: text, color: color || {} }, more || {}); };
const colors = function (list, c) { return P.segments(list, c).map(function (s) { return s.color; }); };

test('parts are filled with fields, parameters and card values, and keep their own spaces', function () {
  T.setParams([{ name: 'Year', value: '2026' }]);
  const s = P.segments([part('{Big number} in <Year> '), part('({vs Plan|%|1|+}, {Status})', {}, { bold: true, newLine: true })], ctx(0.052));
  assert.deepEqual(s.map(function (x) { return x.text; }), ['2.2B SAR in 2026 ', '(+5.2%, On track)']);
  assert.deepEqual([s[0].bold, s[1].bold, s[1].newLine], [false, true, true]);
});

test('constant color, and + / − by the value in the part', function () {
  assert.deepEqual(colors([part('a', { color: '#ABCDEF' })], ctx(1)), ['#ABCDEF']);
  const c = { mode: 'posneg', pos: '#00AA00', neg: '#AA0000', zero: '#888888' };
  assert.deepEqual(colors([part('{vs Plan|%}', c)], ctx(0.1)), ['#00AA00']);
  assert.deepEqual(colors([part('{vs Plan|%}', c)], ctx(-0.1)), ['#AA0000']);
  assert.deepEqual(colors([part('{vs Plan|%}', c)], ctx(0)), ['#888888']);
  assert.deepEqual(colors([part('no value here', c)], ctx(1)), ['#888888']);
  assert.deepEqual(colors([part('vs plan', Object.assign({ source: '{vs Plan}' }, c))], ctx(-0.1)), ['#AA0000'], 'a plain word can follow another field');
});

test('rules: the first match wins; numbers, texts, parameters and card values', function () {
  const rules = function (source, list) { return { mode: 'conditional', source: source, other: '#000000', rules: list }; };
  const list = [{ op: 'gte', v: '0.05', color: '#00AA00' }, { op: 'between', v: '0.05', v2: '0', color: '#FFAA00' }];
  assert.deepEqual(colors([part('x', rules('{vs Plan}', list))], ctx(0.06)), ['#00AA00']);
  assert.deepEqual(colors([part('x', rules('{vs Plan}', list))], ctx(0.02)), ['#FFAA00']);
  assert.deepEqual(colors([part('x', rules('{vs Plan}', list))], ctx(-1)), ['#000000']);
  assert.deepEqual(colors([part('x', rules('{Status}', [{ op: 'eq', v: 'on track', color: '#00AA00' }]))], ctx(0)), ['#00AA00']);
  assert.deepEqual(colors([part('x', rules('{Status}', [{ op: 'gt', v: '1', color: '#00AA00' }]))], ctx(0)), ['#000000']);
  assert.deepEqual(colors([part('x', rules('{Big number}', [{ op: 'gt', v: '2,000,000,000', color: '#00AA00' }]))], ctx(0)), ['#00AA00']);
  T.setParams([{ name: 'Target', value: '1,500' }]);
  assert.deepEqual(colors([part('x', rules('<Target>', [{ op: 'eq', v: '1500', color: '#00AA00' }]))], ctx(0)), ['#00AA00']);
});

test('a color code from a field; anything else falls back', function () {
  const c = { mode: 'field', source: '{Color}', other: '#000000' };
  assert.deepEqual(colors([part('x', c)], ctx(0)), ['#112233']);
  assert.deepEqual(colors([part('x', c)], ctx(0, 'a', 'not a color')), ['#000000']);
  assert.deepEqual(colors([part('x', Object.assign({}, c, { source: '{Gone}' }))], ctx(0)), ['#000000']);
});

test('saved parts are completed, broken ones are dropped', function () {
  assert.deepEqual(P.normalize(null), []);
  const n = P.normalize([null, { text: 'a', color: { mode: 'conditional', rules: [{ v: '3' }] } }]);
  assert.equal(n.length, 1);
  assert.equal(n[0].color.rules[0].op, 'gt');
  assert.equal(n[0].bold, false);
});

test('a calculation that returns a text is shown as its value in every text', function () {
  assert.equal(T.fillWith('{Status}', { model: T.buildModel(table(1, 'Behind')) }), 'Behind');
});

test('pills are off for saved parts, and keep the color of the part', function () {
  const s = P.segments([part('a'), part('{vs Plan|%}', { mode: 'posneg', neg: '#AA0000' }, { pill: true })], ctx(-0.1));
  assert.deepEqual(s.map(function (x) { return [x.pill, x.pillDot, x.color]; }), [[false, true, '#263244'], [true, true, '#AA0000']]);
});
