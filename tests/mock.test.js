'use strict';
// shared/dev/mock-tableau.js: the one Tableau stand-in behind every dev preview (and the smoke test).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'shared', 'dev', 'mock-tableau.js'), 'utf8');

/** A page at `url` with a working localStorage; returns its window after the mock file ran. */
function page (url, storage) {
  const store = storage || {};
  const listeners = {};
  const u = new URL(url);
  const win = {
    console: { log: function () {}, warn: function () {} },
    setTimeout: setTimeout,
    URLSearchParams: URLSearchParams,
    Promise: Promise,
    JSON: JSON,
    Math: Math,
    Object: Object,
    Number: Number,
    location: { search: u.search, pathname: u.pathname, hash: u.hash },
    localStorage: {
      getItem: function (k) { return k in store ? store[k] : null; },
      setItem: function (k, v) { store[k] = String(v); },
      removeItem: function (k) { delete store[k]; }
    },
    addEventListener: function (t, h) { (listeners[t] = listeners[t] || []).push(h); },
    postMessage: function () {},
    __store: store,
    __fire: function (t, e) { (listeners[t] || []).forEach(function (h) { h(e); }); }
  };
  win.window = win;
  win.parent = win;
  vm.createContext(win);
  vm.runInContext(SRC, win);
  return win;
}

function rows (n) {
  const data = [];
  for (let i = 0; i < n; i++) data.push([{ value: i, formattedValue: String(i) }]);
  return { columns: [{ fieldName: 'SUM(Sales)', index: 0 }], data: data };
}

test('summary data honours maxRows; the reader pages 1,000 rows at a time', async function () {
  const w = page('http://x/a/index.html?mock');
  w.ExtMock.install({ prefix: 'zz', table: function () { return rows(2500); }, encodings: function () { return [{ id: 'value' }]; } });
  const ws = w.tableau.extensions.worksheetContent.worksheet;
  assert.equal((await ws.getSummaryDataAsync({ maxRows: 10 })).data.length, 10);
  assert.equal((await ws.getSummaryDataAsync({})).data.length, 2500);
  const r = await ws.getSummaryDataReaderAsync();
  assert.equal(r.pageCount, 3);
  assert.equal((await r.getPageAsync(2)).data.length, 500);
  await r.releaseAsync();
  await assert.rejects(r.getPageAsync(0));
  const spec = await ws.getVisualSpecificationAsync();
  assert.equal(spec.marksSpecifications[0].encodings[0].id, 'value');
});

test('settings are saved under <prefix>MockSettings and the saving frame is told unless notifySelf is false', async function () {
  const w = page('http://x/a/index.html?mock');
  w.ExtMock.install({ prefix: 'zz', table: function () { return rows(1); } });
  const s = w.tableau.extensions.settings;
  let told = 0;
  s.addEventListener('settings-changed', function () { told++; });
  s.set('k', '{"a":1}');
  await s.saveAsync();
  assert.equal(JSON.parse(w.__store.zzMockSettings).k, '{"a":1}');
  assert.equal(told, 1);

  const v = page('http://x/a/index.html?mock');
  v.ExtMock.install({ prefix: 'zz', table: function () { return rows(1); }, notifySelf: false });
  let quiet = 0;
  v.tableau.extensions.settings.addEventListener('settings-changed', function () { quiet++; });
  await v.tableau.extensions.settings.saveAsync();
  assert.equal(quiet, 0);
});

test('?cfg= starts the chart with those settings; the dialog ignores it', function () {
  const store = {};
  const w = page('http://x/a/index.html?mock&cfg=' + encodeURIComponent('{"title":{"text":"Hi"}}'), store);
  w.ExtMock.install({ prefix: 'zz', settingsKey: 'chart1', table: function () { return rows(1); } });
  assert.deepEqual(JSON.parse(w.tableau.extensions.settings.get('chart1')), { title: { text: 'Hi' } });
  assert.ok(store.zzMockSettings, 'saved like any change');
  const d = page('http://x/a/configure.html?mock&cfg=' + encodeURIComponent('{"x":1}'), {});
  d.ExtMock.install({ prefix: 'zz', settingsKey: 'chart1', table: function () { return rows(1); } });
  assert.equal(d.tableau.extensions.settings.get('chart1'), undefined);
});

test('initial settings, other storage key, viewing mode and extra members', function () {
  const w = page('http://x/a/index.html?mock&viewing');
  w.ExtMock.install({
    prefix: 'zz',
    table: function () { return rows(1); },
    settingsStorageKey: 'zzMockSettings:big',
    initialSettings: function () { return { chart1: '{"seed":true}' }; },
    parameters: [{ name: 'P' }],
    worksheet: { getFiltersAsync: function () { return Promise.resolve(['f']); } },
    tableau: { FilterUpdateType: { All: 'all' }, TableauEventType: { DialogMessageReceived: 'dialog-message-received' } }
  });
  const t = w.tableau;
  assert.equal(t.extensions.settings.get('chart1'), '{"seed":true}');
  assert.equal(t.extensions.environment.mode, 'viewing');
  assert.equal(t.FilterUpdateType.All, 'all');
  assert.equal(t.TableauEventType.SummaryDataChanged, 'summary-data-changed', 'extra enum members keep the shared ones');
  assert.equal(t.TableauEventType.DialogMessageReceived, 'dialog-message-received');
  assert.equal(typeof t.extensions.worksheetContent.worksheet.getFiltersAsync, 'function');
  return t.extensions.worksheetContent.worksheet.getParametersAsync().then(function (p) { assert.equal(p[0].name, 'P'); });
});

test('the preview page can open the Format dialog and fire a data change; ?failInit fails the handshake', async function () {
  const w = page('http://x/a/index.html?mock');
  w.ExtMock.install({ prefix: 'zz', table: function () { return rows(1); } });
  let opened = 0;
  let changed = 0;
  await w.tableau.extensions.initializeAsync({ configure: function () { opened++; } });
  w.__fire('message', { data: { type: 'zz-configure' } });
  assert.equal(opened, 1);
  assert.equal(typeof w.__zzConfigure, 'function');
  w.tableau.extensions.worksheetContent.worksheet.addEventListener('summary-data-changed', function () { changed++; });
  w.mockDataChanged();
  assert.equal(changed, 1);

  const f = page('http://x/a/index.html?mock&failInit=1');
  f.ExtMock.install({ prefix: 'zz', table: function () { return rows(1); } });
  await assert.rejects(f.tableau.extensions.initializeAsync({}), /failInit/);
});
