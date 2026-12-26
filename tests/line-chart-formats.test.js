'use strict';
// line-chart: number formats for single series and groups of series (cfg.seriesFormats).
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');

const lc = function () { return h.configApi(h.sandbox(h.configScripts('line-chart'))); };

test('line-chart: without series formats every series uses the shared format (old workbooks)', function () {
  const api = lc();
  assert.equal(api.DEFAULTS.seriesFormats.length, 0);
  assert.equal(api.seriesFormat(api.DEFAULTS, 'SUM(Sales)', 'SUM(Sales)'), null);
  assert.equal(api.seriesFormat({}, 'SUM(Sales)', 'SUM(Sales)'), null);
});

test('line-chart: a series format reaches its group, a single series wins over its whole measure', function () {
  const api = lc();
  const cfg = { seriesFormats: [
    { keys: ['SUM(Sales)', 'SUM(Cost)'], format: { scale: 'K', decimals: 0 } },
    { keys: ['SUM(Sales) · Online'], format: { scale: 'percent', decimals: 2 } }
  ] };
  const text = function (key, mkey) { return api.formatNumber(1234, api.seriesFormat(cfg, key, mkey)); };
  assert.equal(text('SUM(Cost)', 'SUM(Cost)'), '1K');
  assert.equal(text('SUM(Sales) · Kiosk', 'SUM(Sales)'), '1K'); // a member that was never picked itself
  assert.equal(text('SUM(Sales) · Online', 'SUM(Sales)'), '123,400.00%');
  assert.equal(api.seriesFormat(cfg, 'AVG(Rate)', 'AVG(Rate)'), null);
  assert.equal(api.seriesFormat(cfg, 'SUM(Cost)').negStyle, 'minus'); // missing keys take the defaults
});
