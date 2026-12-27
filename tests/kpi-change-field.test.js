'use strict';
// % Change tab → Change value: a Tooltip-tile field shown in place of the calculated change
// (kpi-card and kpi-card-multi keep the same function in their config.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');

function api (slug, saved) { return h.configApi(h.sandbox(h.configScripts(slug), saved)); }

['kpi-card', 'kpi-card-multi'].forEach(function (slug) {
  const K = api(slug);
  const c = function (over) { return Object.assign({}, K.DEFAULTS.change, over); };
  const show = function (over, v, fv) { return K.fieldChange(c(over), v, fv); };

  test(slug + ': the calculated change stays the default, also for old workbooks', function () {
    const old = slug === 'kpi-card' ? '{"change":{"type":"pp"}}' : '{"shared":{"change":{"type":"pp"}},"cards":{}}';
    const s = api(slug, old).read();
    const change = (s.shared || s).change;
    assert.equal(change.field, '');
    assert.equal(change.type, 'pp');
  });

  test(slug + ': a field reads like a change: sign, arrow and colors', function () {
    const up = show({}, 0.0523);
    assert.deepEqual([up.text, up.dir, up.arrow, up.color], ['+5.23%', 'up', true, K.DEFAULTS.change.positiveColor]);
    const down = show({}, -0.0523);
    assert.deepEqual([down.text, down.dir, down.color], ['-5.23%', 'down', K.DEFAULTS.change.negativeColor]);
    assert.equal(show({ higherIsBetter: false }, -0.0523).color, K.DEFAULTS.change.positiveColor);
    const flat = show({}, -0.00001);
    assert.deepEqual([flat.text, flat.dir, flat.color], ['0.00%', 'flat', K.DEFAULTS.change.neutralColor]);
  });

  test(slug + ': number formats', function () {
    assert.equal(show({ fieldFromRatio: false }, 5.23).text, '+5.23%');
    assert.equal(show({ fieldScale: 'pp' }, 0.0523).text, '+5.23 pp');
    assert.equal(show({ fieldScale: 'M', decimals: 1 }, -2500000).text, '-2.5M');
    assert.equal(show({ fieldScale: 'workbook' }, -0.05, '▼ 5%').text, '▼ 5%');
    assert.equal(show({ fieldScale: 'workbook' }, -0.05, '▼ 5%').dir, 'down');
  });

  test(slug + ': plain value has no arrow, plus sign or up/down color', function () {
    const p = show({ fieldStyle: 'plain', decimals: 0 }, 0.95);
    assert.deepEqual([p.text, p.arrow, p.color], ['95%', false, K.DEFAULTS.change.neutralColor]);
    assert.equal(show({ fieldStyle: 'plain', decimals: 0 }, -0.95).text, '-95%');
  });

  test(slug + ': no value on that date gives no change', function () {
    assert.equal(show({}, NaN), null);
    assert.equal(show({}, null), null);
  });
});

test('the number stays in the middle until Position is changed, also for old workbooks', function () {
  assert.equal(api('kpi-card', '{"number":{"size":40}}').read().number.position, 'middle');
  assert.equal(api('kpi-card-multi', '{"shared":{"number":{"size":40}},"cards":{}}').read().shared.number.position, 'middle');
});

test('kpi-card-multi: position and spaces are shared, so the numbers of a row stay lined up', function () {
  const K = api('kpi-card-multi');
  ['number.position', 'number.spaceAbove', 'number.spaceBelow'].forEach(function (p) { assert.equal(K.isPerCard(p), false, p); });
});

test('kpi-card-multi: every card keeps its own change field', function () {
  const K = api('kpi-card-multi');
  const store = K.normalizeStore(null);
  const a = K.cardConfig(store, 'Sales');
  a.change.field = 'Sales vs Plan';
  K.splitInto(store, 'Sales', a);
  const b = K.cardConfig(store, 'Orders');
  assert.equal(b.change.field, '');
  b.change.field = 'Orders vs Plan';
  b.change.fieldScale = 'pp';
  K.splitInto(store, 'Orders', b);
  assert.equal(K.cardConfig(store, 'Sales').change.field, 'Sales vs Plan');
  assert.equal(K.cardConfig(store, 'Sales').change.fieldScale, 'percent');
  assert.equal(K.cardConfig(store, 'Orders').change.field, 'Orders vs Plan');
  assert.equal(K.cardConfig(store, 'Returns').change.field, '');
});

test('text for a measure without a value: "-" by default, also for old workbooks, and per card in kpi-card-multi', function () {
  assert.equal(api('kpi-card', '{"number":{"size":40}}').read().number.nullText, '-');
  const K = api('kpi-card-multi', '{"shared":{"number":{"size":40}},"cards":{"Sales":{"number":{"nullText":"N/A"}}}}');
  const store = K.read();
  assert.equal(K.cardConfig(store, 'Sales').number.nullText, 'N/A');
  assert.equal(K.cardConfig(store, 'Orders').number.nullText, '-');
});
