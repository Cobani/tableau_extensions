'use strict';
// shared/fields.js: settings follow a field or parameter that is renamed in Tableau.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');

const plain = function (o) { return JSON.parse(JSON.stringify(o)); };
const id = function (s) { return '[federated.a1].[' + s + ']'; };

/** One extension's config in a page. opts: saved (settings), names (fieldNames1), mode. */
function page (slug, opts) {
  const o = opts || {};
  const win = h.sandbox(h.configScripts(slug));
  win.tableau.extensions.environment = { mode: o.mode || 'authoring' };
  win.tableau.extensions.worksheetContent = { worksheet: { name: 'Sheet 1' } };
  if (o.local) { win.localStorage.getItem = function (k) { return o.local[k] || null; }; win.localStorage.setItem = function (k, v) { o.local[k] = v; }; }
  const api = h.configApi(win);
  if (o.saved) win.__store[api.STORAGE_KEY] = JSON.stringify(o.saved);
  if (o.names) win.__store.fieldNames1 = JSON.stringify(o.names);
  const p = { win: win, api: api, cfg: api.read(), writes: 0 };
  p.see = function (fields, table) {
    return win.ExtFields.follow({ cfg: function () { return p.cfg; }, write: function (c) { p.writes++; return api.write(c); }, fields: fields, table: table || { columns: [], data: [] } });
  };
  return p;
}
const F = function (tail, name) { return { id: id(tail), name: name }; };

test('a renamed field keeps its settings: same page, saved once, then a new page', function () {
  const p = page('bar-chart', { saved: { series: { 'SUM(Sales)': { color: '#111111' } }, chart: { panelDims: ['Region'] }, title: { text: '{Sales} by {region} · {Sales.avg|K}' } } });
  p.see({ values: [F('sum:Sales:qk', 'SUM(Sales)')], category: [F('none:Region:nk', 'Region')] });
  assert.equal(p.writes, 0, 'nothing is written while nothing moved');
  assert.ok(p.see({ values: [F('sum:Sales:qk', 'SUM(Net sales)')], category: [F('none:Region:nk', 'Area')] }));
  assert.deepEqual(Object.keys(p.cfg.series), ['SUM(Net sales)']);
  assert.deepEqual(plain(p.cfg.chart.panelDims), ['Area']);
  assert.equal(p.cfg.title.text, '{Net sales} by {Area} · {Net sales.avg|K}');
  assert.equal(p.writes, 1);
  p.cfg = p.api.read(); // SettingsChanged after the save
  assert.deepEqual(Object.keys(p.cfg.series), ['SUM(Net sales)']);
  assert.equal(p.see({ values: [F('sum:Sales:qk', 'SUM(Net sales)')], category: [F('none:Region:nk', 'Area')] }), false);
  assert.equal(p.writes, 1);
});

test('renamed while the dashboard was closed: the names saved in the workbook are used, viewers save nothing', function () {
  const p = page('data-table', {
    mode: 'viewing',
    saved: { columns: { Sales: { label: 'S', second: { field: 'Code' }, formula: '[sales] / [Loans]' } }, order: ['Sales', 'Code'], sort: { field: 'Sales' } },
    names: { f: { [id('usr:Calculation_7:qk')]: ['AGG(Sales)', 'AGG(Sales)'], [id('none:Code:nk')]: ['Code', 'Code'] }, p: {} }
  });
  p.see({ columns: [F('usr:Calculation_7:qk', 'AGG(Turnover)'), F('none:Code:nk', 'Short code')] });
  assert.deepEqual(Object.keys(p.cfg.columns), ['Turnover']);
  assert.equal(p.cfg.columns.Turnover.second.field, 'Short code');
  assert.equal(p.cfg.columns.Turnover.formula, '[Turnover] / [Loans]');
  assert.deepEqual(plain(p.cfg.order), ['Turnover', 'Short code']);
  assert.equal(p.cfg.sort.field, 'Turnover');
  assert.equal(p.writes, 0);
});

test('two fields that swap names swap settings', function () {
  const p = page('waterfall', { saved: { steps: { 'SUM(A)': { color: '#AA0000' }, 'SUM(B)': { color: '#BB0000' } } } });
  p.see({ steps: [F('sum:x:qk', 'SUM(A)'), F('sum:y:qk', 'SUM(B)')] });
  p.see({ steps: [F('sum:x:qk', 'SUM(B)'), F('sum:y:qk', 'SUM(A)')] });
  assert.equal(p.cfg.steps['SUM(B)'].color, '#AA0000');
  assert.equal(p.cfg.steps['SUM(A)'].color, '#BB0000');
});

test('workbooks saved before this existed: names from this browser, and the original name in the id', function () {
  const local = {};
  const calc = 'usr:Calculation_9:qk';
  const saved = { stages: { 'AGG(Old calc)': { label: 'x' }, 'SUM(visits)': { label: 'y' } } };
  page('funnel', { saved: saved, local: local }).see({ steps: [F(calc, 'AGG(Old calc)')] });
  const p = page('funnel', { saved: saved, local: local });
  p.see({ steps: [F(calc, 'AGG(New calc)'), F('sum:visits:qk', 'SUM(Site visits)')] });
  assert.deepEqual(Object.keys(p.cfg.stages).sort(), ['AGG(New calc)', 'SUM(Site visits)']);
});

test('a guess never overwrites settings or touches a name that is in use', function () {
  const p = page('funnel', { saved: { stages: { 'SUM(visits)': { label: 'old' }, 'SUM(Site visits)': { label: 'own' } } } });
  p.see({ steps: [F('sum:visits:qk', 'SUM(Site visits)')] });
  assert.equal(p.cfg.stages['SUM(Site visits)'].label, 'own');
  const q = page('funnel', { saved: { stages: { 'SUM(visits)': { label: 'v' } } } });
  q.see({ steps: [F('sum:visits:qk', 'SUM(Site visits)'), F('sum:visits2:qk', 'SUM(visits)')] });
  assert.equal(q.cfg.stages['SUM(visits)'].label, 'v');
});

test('another data source id, same field: still followed', function () {
  const p = page('kpi-card', { saved: { details: { items: [{ key: 'Cost', name: 'C' }] }, change: { field: 'Cost' }, calc: { formula: '[Sales] / [SUM(Cost)]' } }, names: { f: { '[sqlproxy.z].[sum:Calculation_1:qk]': ['SUM(Cost)', 'SUM(Cost)'] } } });
  p.see({ details: [F('sum:Calculation_1:qk', 'SUM(Total cost)')] });
  assert.equal(p.cfg.details.items[0].key, 'Total cost');
  assert.equal(p.cfg.change.field, 'Total cost');
  assert.equal(p.cfg.calc.formula, '[Sales] / [SUM(Total cost)]');
});

test('swapping a measure for another is not a rename; the same values under a new id is', function () {
  const table = function (name, tail, vals) { return { columns: [{ fieldName: name, fieldId: id(tail), dataType: 'float', index: 0 }], data: vals.map(function (v) { return [{ value: v }]; }) }; };
  const start = function () { const p = page('measure-sankey', { saved: { measures: { 'SUM(Sales)': { level: 2, from: [] } }, order: ['SUM(Sales)'] } }); p.see({ values: [F('sum:Sales:qk', 'SUM(Sales)')] }, table('SUM(Sales)', 'sum:Sales:qk', [1, 2])); return p; };
  const other = start();
  other.see({ values: [F('sum:Profit:qk', 'SUM(Profit)')] }, table('SUM(Profit)', 'sum:Profit:qk', [3, 4]));
  assert.deepEqual(Object.keys(other.cfg.measures), ['SUM(Sales)']);
  const pill = start();
  pill.see({ values: [F('usr:Calculation_5:qk', 'New name')] }, table('New name', 'usr:Calculation_5:qk', [1, 2]));
  assert.deepEqual(Object.keys(pill.cfg.measures), ['New name']);
  assert.deepEqual(plain(pill.cfg.order), ['New name']);
});

test('a pill that reports no id is known by its column, else by its values', function () {
  const p = page('kpi-card', { saved: { title: { text: '{Sales}' } } });
  const see = function (name, fid) { p.see({ value: [{ name: name }] }, { columns: [{ fieldName: name, fieldId: fid, dataType: 'float', index: 0 }], data: [[{ value: 7 }]] }); };
  see('SUM(Sales)', id('sum:Sales:qk')); see('SUM(Net)', id('sum:Sales:qk'));
  assert.equal(p.cfg.title.text, '{Net}');
  see('SUM(Net)'); see('SUM(Income)');
  assert.equal(p.cfg.title.text, '{Income}');
});

test('a pill that comes with only its id takes the name of its column', function () {
  const p = page('kpi-card', { saved: { title: { text: '{Sales}' } } });
  const see = function (name) { p.see({ value: [{ id: '[m0]' }] }, { columns: [{ fieldName: name, fieldId: '[m0]', dataType: 'float', index: 0 }], data: [[{ value: 7 }]] }); };
  see('SUM(Sales)'); see('SUM(Net)');
  assert.equal(p.cfg.title.text, '{Net}');
});

test('measures behind Measure Names are followed by the id in the cell', function () {
  const table = function (label) {
    return { columns: [{ fieldName: 'Measure Names', index: 0 }, { fieldName: 'Measure Values', index: 1 }], data: [[{ value: id('sum:Sales:qk'), formattedValue: label }, { value: 5 }]] };
  };
  const p = page('measure-values-matrix', { saved: { measures: { Sales: { label: 'S' }, Ratio: { num: 'Sales', den: 'x' } }, groups: { tree: [{ t: 'g', id: 'g1', name: 'Sales', show: 'Sales' }, { t: 'm', key: 'Sales', depth: 1 }] }, expand: { levels: { 'rows:Region': 'collapsed' } } } });
  p.see({ rows: [F('none:Region:nk', 'Region')], values: [{ id: '[x].[Multiple Values]', name: 'Measure Values' }] }, table('Sales'));
  p.see({ rows: [F('none:Region:nk', 'Area')], values: [{ id: '[x].[Multiple Values]', name: 'Measure Values' }] }, table('Net sales'));
  assert.deepEqual(Object.keys(p.cfg.measures).sort(), ['Net sales', 'Ratio']);
  assert.equal(p.cfg.measures.Ratio.num, 'Net sales');
  assert.equal(p.cfg.groups.tree[0].show, 'Net sales');
  assert.equal(p.cfg.groups.tree[0].name, 'Sales', 'a group name the author typed is not a field');
  assert.equal(p.cfg.groups.tree[1].key, 'Net sales');
  assert.deepEqual(plain(p.cfg.expand.levels), { 'rows:Area': 'collapsed' });
});

test('keys built from names: Color members, repeated fields, prefixes', function () {
  const p = page('line-chart', { saved: { series: { 'SUM(Sales) · North': { color: '#111111' }, 'SUM(Sales)+': {} , 'SUM(Sales tax)': {} }, seriesFormats: [{ keys: ['SUM(Sales)'] }] } });
  p.see({ measures: [F('sum:Sales:qk', 'SUM(Sales)')] });
  p.see({ measures: [F('sum:Sales:qk', 'SUM(Net)')] });
  assert.deepEqual(Object.keys(p.cfg.series), ['SUM(Net) · North', 'SUM(Net)+', 'SUM(Sales tax)']);
  assert.deepEqual(plain(p.cfg.seriesFormats[0].keys), ['SUM(Net)']);
  const s = page('status-cards', { saved: { cards: { Sales: { compare: 'm:Plan', text: '{Value} of {Plan}' } }, cardOrder: ['Sales'] } });
  const now = function (a, b, c) { s.see({ values: [F('sum:s:qk', a)], compare: [F('sum:p:qk', b)], date: [F('none:v:qk', c)] }); };
  now('SUM(Sales)', 'SUM(Plan)', 'Value');
  now('SUM(Income)', 'SUM(Budget)', 'Worth');
  assert.equal(s.cfg.cards.Income.compare, 'm:Budget');
  assert.equal(s.cfg.cards.Income.text, '{Value} of {Budget}', '{Value} is the card’s own word');
  assert.deepEqual(plain(s.cfg.cardOrder), ['Income']);
});

test('kpi-card-multi: every card’s settings, the shared ones and calculated KPIs', function () {
  const p = page('kpi-card-multi', { saved: { shared: { calc: { items: [{ name: 'Avg', formula: '[Amount]/[Loans]' }] }, paramControls: { items: [{ name: 'P', field: 'Amount' }] } }, cards: { Amount: { title: { text: '{Amount}' } }, 'Amount #2': {}, 'calc: Avg': {} } } });
  p.see({ value: [F('sum:a:qk', 'SUM(Amount)')] });
  p.see({ value: [F('sum:a:qk', 'SUM(Volume)')] });
  assert.deepEqual(Object.keys(p.cfg.cards), ['Volume', 'Volume #2', 'calc: Avg']);
  assert.equal(p.cfg.cards.Volume.title.text, '{Volume}');
  assert.equal(p.cfg.shared.calc.items[0].formula, '[Volume]/[Loans]');
  assert.equal(p.cfg.shared.paramControls.items[0].field, 'Volume');
});

test('narrative-card: conditions and properties in the template', function () {
  const p = page('narrative-card', { saved: { template: { text: '{if Net Sales.change > 0}up {Net Sales.change|+}{else}{Net Sales x}{end} {if has Net Sales}ok{end}' } } });
  p.see({ value: [F('sum:n:qk', 'SUM(Net Sales)')] });
  p.see({ value: [F('sum:n:qk', 'SUM(Income)')] });
  assert.equal(p.cfg.template.text, '{if Income.change > 0}up {Income.change|+}{else}{Net Sales x}{end} {if has Income}ok{end}');
});

test('renamed parameters: controls, <Parameter> texts, parameter-switcher, calendar-filter', function () {
  const names = { f: {}, p: { '[Parameters].[Parameter 1]': 'Period' } };
  const now = [{ id: '[Parameters].[Parameter 1]', name: 'Time span' }];
  const a = page('parameter-switcher', { saved: { parameter: { name: 'Period' }, title: { text: 'By <Period>' } }, names: names });
  a.win.ExtFields._state.host = { cfg: function () { return a.cfg; }, write: function () { a.writes++; } };
  assert.ok(a.win.ExtFields.setParams(now));
  assert.equal(a.cfg.parameter.name, 'Time span');
  assert.equal(a.cfg.title.text, 'By <Time span>');
  assert.equal(a.writes, 1);
  const b = page('bar-chart', { saved: { names: { x: { mode: 'param', param: 'Period' } }, paramControls: { items: [{ name: 'Period' }] } }, names: names });
  b.see({});
  b.win.ExtFields.setParams(now);
  assert.equal(b.cfg.names.x.param, 'Time span');
  assert.equal(b.cfg.paramControls.items[0].name, 'Time span');
});

test('the Format dialog gets the names and saves them with the settings', async function () {
  const p = page('dot-plot', { saved: { series: { Before: { color: '#111111' } }, headline: { baseline: 'Before' } }, names: { f: { [id('sum:b:qk')]: ['SUM(Before)', 'SUM(Before)'] } } });
  p.win.ExtFields.fromInfo({ f: { [id('sum:b:qk')]: ['SUM(Baseline)', 'SUM(Baseline)'] }, p: {} });
  const cfg = p.api.read();
  assert.equal(cfg.headline.baseline, 'Baseline');
  await p.api.write(cfg);
  assert.equal(JSON.parse(p.win.__store.fieldNames1).f[id('sum:b:qk')][0], 'SUM(Baseline)');
});

h.extensions().forEach(function (slug) {
  test(slug + ': follows renamed fields (config.js, chart, pages)', function () {
    const cfg = h.read(slug + '/config.js');
    assert.match(cfg, /ExtFields\.loaded\(.*FIELD_NAMES\)/);
    assert.match(cfg, /ExtFields\.stamp\(\)/);
    const js = ['chart.js', 'card.js'].find(function (f) { return h.exists(slug + '/' + f); });
    assert.match(h.read(slug + '/' + js), /ExtFields\.follow\(\{/);
    ['index.html', 'configure.html'].forEach(function (f) { assert.ok(h.read(slug + '/' + f).indexOf('../shared/fields.js') > 0, f); });
    // every place named in FIELD_NAMES exists in the settings
    const api = h.configApi(h.sandbox(h.configScripts(slug)));
    const spec = Function('return ' + /FIELD_NAMES = (\{[\s\S]*?\});\n\n/.exec(cfg)[1])();
    const root = slug === 'kpi-card-multi' ? { shared: api.DEFAULTS, cards: {} } : api.DEFAULTS;
    ['keys', 'values', 'formulas', 'params'].forEach(function (k) {
      (spec[k] || []).forEach(function (path) { assert.notEqual(h.getPath(root, path.split('.*')[0]), undefined, slug + ': ' + path); });
    });
  });
});
