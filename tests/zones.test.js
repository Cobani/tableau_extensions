'use strict';
// shared/zones.js: background painted by a field (line-chart, bar-chart).
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');
const Z = h.sandbox(['shared/core.js', 'shared/zones.js']).ExtZones;
const plain = function (x) { return JSON.parse(JSON.stringify(x)); };

test('neighbours with the same value share a zone; nulls paint nothing and split it', function () {
  assert.deepEqual(plain(Z.runs(['A', 'A', 'B', null, 'B', 'A'])), [
    { value: 'A', i0: 0, i1: 1 }, { value: 'B', i0: 2, i1: 2 }, { value: 'B', i0: 4, i1: 4 }, { value: 'A', i0: 5, i1: 5 }]);
  assert.deepEqual(plain(Z.runs([])), []);
});

test('a point with several values takes the most frequent, a tie the first', function () {
  const top = function (list) { return Z.top(list.reduce(Z.count, new Map())); };
  assert.equal(top(['B', 'A', 'A']), 'A');
  assert.equal(top(['B', 'A']), 'B');
  assert.equal(top([null, 'A', null, null]), 'A');
  assert.equal(top([null]), null);
});

test('Null, %null% and empty cells have no value', function () {
  assert.equal(Z.textOf({ value: '%null%', formattedValue: 'Null' }), null);
  assert.equal(Z.textOf({ value: null, formattedValue: 'Null' }), null);
  assert.equal(Z.textOf({ value: '', formattedValue: '' }), null);
  assert.equal(Z.textOf(null), null);
  assert.equal(Z.textOf({ value: 0, formattedValue: '0' }), '0');
});

test('colours: own, automatic by position, none', function () {
  const bg = { colors: { A: '#112233', C: 'none' } };
  const list = ['A', 'B', 'C', 'constructor'];
  assert.equal(Z.colorOf(bg, 'A', list), '#112233');
  assert.equal(Z.colorOf(bg, 'B', list), Z.COLORS[1]);
  assert.equal(Z.colorOf(bg, 'C', list), null);
  assert.equal(Z.colorOf(bg, 'constructor', list), Z.COLORS[3]);
});

test('fields to pick: dimensions and text, not number measures', function () {
  assert.equal(Z.isZoneField({ name: 'Phase', role: 'dimension' }, false), true);
  assert.equal(Z.isZoneField({ name: 'Flag', role: 'dimension' }, true), true);
  assert.equal(Z.isZoneField({ name: 'ATTR(Phase)', role: 'measure' }, false), true);
  assert.equal(Z.isZoneField({ name: 'SUM(Sales)', role: 'measure' }, true), false);
  assert.equal(Z.isZoneField({ name: 'SUM(Sales)' }, true), false);
});

test('off by default in both charts, and a field that left the sheet paints nothing', function () {
  ['line-chart', 'bar-chart'].forEach(function (slug) {
    const bg = h.configApi(h.sandbox(h.configScripts(slug), JSON.stringify({ title: { text: 'Old workbook' } }))).read().background;
    assert.equal(bg.field, '', slug);
    assert.equal(Z.find([{ key: '' }, { key: 'Phase' }], bg), null, slug);
  });
  assert.equal(Z.find([{ key: 'Phase' }], { field: 'Season' }), null);
});

test('draw: whole-pixel zones that touch, names under the plot, none where the zone is too narrow', function () {
  const mk = function () { return { kids: [], appendChild: function (n) { this.kids.push(n); } }; };
  const back = mk(); const front = mk();
  Z.draw({
    bg: { opacity: 10, labels: { show: true, position: 'below', size: 11, weight: 500, color: '#000000' } },
    zones: [{ value: 'Before', color: '#112233', a: 10.4, b: 100.6 }, { value: 'After', color: '#445566', a: 100.6, b: 112 }, { value: 'Off', color: null, a: 112, b: 200 }],
    vert: true, lo: 8, hi: 208, below: 230, back: back, front: front, family: 'Lato',
    node: function (tag, attrs, text) { return Object.assign({ tag: tag, text: text }, attrs); },
    ellipsize: function (t, w) { return t.length * 6 <= w ? t : t.slice(0, Math.max(0, Math.floor(w / 6) - 1)) + '…'; }
  });
  assert.equal(back.kids.length, 2);
  assert.equal(back.kids[0].x + back.kids[0].width, back.kids[1].x);
  assert.equal(back.kids[0]['fill-opacity'], 0.1);
  assert.deepEqual(front.kids.map(function (k) { return [k.text, k.y]; }), [['Before', 241]]);
});
