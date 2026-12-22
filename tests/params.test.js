'use strict';
// Tableau parameters shown as controls inside the charts: shared/params.js (values, choices, what is
// sent to Tableau) and shared/params-dialog.js (the Parameters tab's list handling).
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');
const P = require('../shared/params.js');
global.ExtCore = require('../shared/core.js');
global.ExtParams = P;
const Tab = require('../shared/params-dialog.js');

const CONTROLS = ['parameter-switcher', 'calendar-filter']; // controls themselves, not charts
const charts = h.extensions().filter(function (s) { return CONTROLS.indexOf(s) < 0; });
const dv = function (v, f) { return { value: v, formattedValue: f == null ? String(v) : f }; };
const listParam = function (type, vals) { return { name: 'P', dataType: type, allowableValues: { type: 'list', allowableValues: vals }, currentValue: vals[0] }; };

charts.forEach(function (slug) {
  test(slug + ': has the parameter controls, off by default', function () {
    const cfg = h.configApi(h.sandbox(h.configScripts(slug))).DEFAULTS.paramControls;
    assert.deepEqual(JSON.parse(JSON.stringify(cfg)), P.DEFAULTS);
    assert.equal(cfg.items.length, 0, 'a workbook saved before this shows no controls');
    const main = h.exists(slug + '/chart.js') ? '/chart.js' : '/card.js';
    assert.match(h.read(slug + main), /ExtParams\.init\(\{/);
    assert.match(h.read(slug + main), /ExtParams\.sync\(\)/);
    ['index.html', 'configure.html'].forEach(function (page) {
      const html = h.read(slug + '/' + page);
      assert.ok(html.indexOf('../shared/params.js') > html.indexOf('../shared/text.js'), page + ': params.js after text.js');
    });
    assert.match(h.read(slug + '/configure.html'), /shared\/params-dialog\.js/);
    assert.match(h.read(slug + '/configure.js'), /\{ id: 'params', label: 'Parameters'/);
  });
});

test('saved items keep what was set and get new settings with their defaults', function () {
  const it = P.normalize({ name: 'Period', control: { style: 'pills' }, options: { labels: { m: 'Month' } } });
  assert.equal(it.control.style, 'pills');
  assert.equal(it.control.size, 'S');
  assert.equal(it.show, true);
  assert.deepEqual(it.options.labels, { m: 'Month' });
});

test('choices: list, range, long range, any value, and values given instead', function () {
  assert.deepEqual(P.buildChoices(listParam('string', [dv('m', 'Monthly')]), null).choices, [{ key: 'm', raw: 'm', formatted: 'Monthly' }]);
  const range = function (max) { return { dataType: 'int', allowableValues: { type: 'range', minValue: { value: 1 }, maxValue: { value: max }, stepSize: 1 } }; };
  assert.equal(P.buildChoices(range(5), null).choices.length, 5);
  assert.equal(P.buildChoices(range(9999), null).stepperOnly, true);
  const any = { dataType: 'float', allowableValues: { type: 'all' } };
  assert.equal(P.buildChoices(any, null).issue, 'open');
  assert.deepEqual(P.buildChoices(any, P.parseTyped('5.0 | Five\n\n7')).choices.map(function (c) { return [c.key, c.raw, c.formatted]; }), [['5', 5, 'Five'], ['7', 7, '7']]);
});

test('typed list: labels after |, blank lines and repeats left out', function () {
  assert.deepEqual(P.parseTyped('West | Western\nEast\nWest\n  ').map(function (c) { return c.raw + '=' + c.formatted; }), ['West=Western', 'East=East']);
});

test('field values come in worksheet order (rows arrive last-to-first), once each, without nulls', function () {
  const t = { data: [[dv('C')], [dv('A')], [{ value: null }], [dv('B')], [dv('A')]] };
  assert.deepEqual(P.columnValues(t, 0).map(function (c) { return c.raw; }), ['A', 'B', 'C']);
});

test('keys: 5 = 5.0, a Date = its ISO day', function () {
  assert.equal(P.keyOf({ dataType: 'float' }, '5.0'), P.keyOf({ dataType: 'float' }, 5));
  assert.equal(P.keyOf({ dataType: 'date' }, new Date(Date.UTC(2026, 11, 31))), P.keyOf({ dataType: 'date' }, '2026-12-31'));
});

test('Tableau is offered the alias of a list value, numbers as text, a formatted number is no alias', function () {
  const p = listParam('string', [dv('m', 'Monthly')]);
  assert.deepEqual(P.valueCandidates(p, { key: 'm', raw: 'm' }), ['Monthly', 'm']);
  assert.deepEqual(P.valueCandidates(listParam('int', [dv(1000, '1,000')]), { key: '1000', raw: 1000 }), ['1000']);
});

test('changeValue tries the next candidate and reports the first error', async function () {
  const p = listParam('string', [dv('m', 'Monthly')]);
  const sent = [];
  p.changeValueAsync = function (v) { sent.push(v); return v === 'm' ? Promise.resolve(dv('m')) : Promise.reject(new Error('first')); };
  await P.changeValue(p, { key: 'm', raw: 'm' });
  assert.deepEqual(sent, ['Monthly', 'm']);
  p.changeValueAsync = function (v) { return Promise.reject(new Error(v)); };
  await assert.rejects(P.changeValue(p, { key: 'm', raw: 'm' }), /Monthly/);
});

test('style: toggle needs two values, many values become a dropdown, a long range a stepper', function () {
  const c = P.normalize({}).control;
  assert.equal(P.effectiveStyle(Object.assign({}, c, { style: 'toggle' }), 3, false), 'segmented');
  assert.equal(P.effectiveStyle(Object.assign({}, c, { style: 'pills' }), 13, false), 'dropdown');
  assert.equal(P.effectiveStyle(Object.assign({}, c, { style: 'pills', autoDropdown: false }), 13, false), 'pills');
  assert.equal(P.effectiveStyle(c, 0, true), 'stepper');
});

test('Parameters tab: hiding keeps the formatting, moving skips hidden ones, one look for all keeps texts', function () {
  const o = { items: [] };
  ['A', 'B', 'C'].forEach(function (n) { Tab.toggle(o, n, true); });
  o.items[0].control.style = 'pills';
  o.items[2].label.text = 'Mine';
  Tab.toggle(o, 'B', false);
  assert.equal(o.items.length, 3);
  assert.equal(Tab.move(o, 'A', 1), true);
  assert.deepEqual(o.items.map(function (x) { return x.name; }), ['C', 'B', 'A']);
  assert.equal(Tab.move(o, 'C', -1), false);
  Tab.applyLook(o, o.items[2]);
  assert.equal(o.items[0].control.style, 'pills');
  assert.equal(o.items[0].label.text, 'Mine');
  assert.equal(o.items[1].show, false);
});
