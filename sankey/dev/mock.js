'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing the extension in a
 * normal browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage, so the chart and the Format dialog (two
 *   frames) see each other's changes, like they do inside Tableau.
 * - Sample data: ?data=default | two | deep | big | nulls | renamed
 * - ?rename: the first Levels pill is "renamed", so the Marks card reports a
 *   different name than the data column, as Tableau does.
 */
(function () {
  var params = new URLSearchParams(location.search);
  var RENAME = params.has('rename');

  // deterministic pseudo-random numbers
  var seed = 11;
  function rnd () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  function pick (a) { return a[Math.floor(rnd() * a.length)]; }

  var MOCK_PARAMS = [['Year', '2026']].map(function (p) {
    var o = { name: p[0], id: p[0], currentValue: { value: p[1], formattedValue: p[1] }, _h: [] };
    o.addEventListener = function (t, h) { o._h.push(h); };
    return o;
  });

  // ---- made-up retail data sets ------------------------------------------------
  var CH = ['Online', 'Store', 'Marketplace', 'Wholesale'];
  var CAT = ['Electronics', 'Grocery', 'Apparel', 'Home', 'Beauty', 'Toys'];
  var REG = ['North', 'South', 'East', 'West', 'Central'];

  function rowsOf (names, lists, keep, fn) {
    var out = [];
    (function rec (i, acc) {
      if (i === lists.length) { if (keep() ) out.push(fn(acc)); return; }
      lists[i].forEach(function (v) { rec(i + 1, acc.concat([v])); });
    })(0, []);
    return out;
  }
  function make (names, lists, keep, valueFn) {
    return rowsOf(names, lists, keep, function (acc) {
      var o = {};
      names.forEach(function (n, i) { o[n] = acc[i]; });
      var v = valueFn(acc);
      o['SUM(Sales)'] = v;
      o['SUM(Profit)'] = v == null ? null : Math.round(v * (0.08 + rnd() * 0.2));
      return o;
    });
  }
  function amount () { return Math.round(800 + rnd() * rnd() * 90000); }

  var DATASETS = {
    default: function () {
      return { tiles: { levels: ['Channel', 'Category', 'Region'], value: 'SUM(Sales)', tooltip: ['SUM(Profit)'] },
        rows: make(['Channel', 'Category', 'Region'], [CH, CAT, REG], function () { return rnd() < 0.5; }, amount) };
    },
    two: function () {
      var pairs = [['Online', 'Electronics', 52000], ['Online', 'Apparel', 31000], ['Online', 'Home', 12500], ['Store', 'Grocery', 64000],
        ['Store', 'Apparel', 27000], ['Store', 'Home', 18000], ['Wholesale', 'Grocery', 23000], ['Wholesale', 'Toys', 9000]];
      return { tiles: { levels: ['Source', 'Target'], value: 'SUM(Sales)', tooltip: [] },
        rows: pairs.map(function (p) { return { Source: p[0], Target: p[1], 'SUM(Sales)': p[2] }; }) };
    },
    deep: function () {
      var seg = ['Consumer', 'Corporate', 'Small business'];
      var br = ['Aster', 'Brio', 'Cora', 'Dune'];
      var names = ['Segment', 'Channel', 'Category', 'Brand', 'Region'];
      return { tiles: { levels: names, value: 'SUM(Sales)', tooltip: ['SUM(Profit)'] },
        rows: make(names, [seg, CH, CAT.slice(0, 4), br, REG.slice(0, 3)], function () { return rnd() < 0.18; }, amount) };
    },
    big: function () {
      var names = ['Country', 'City', 'Category', 'Product'];
      var seen = {}; var rows = [];
      var countries = ['Northland', 'Southland', 'Eastland', 'Westland', 'Midland', 'Highland', 'Lakeland', 'Coastland'];
      var guard = 0;
      while (rows.length < 1500 && guard++ < 50000) {
        var c = countries[Math.floor(rnd() * rnd() * countries.length)];
        var city = c + ' city ' + (1 + Math.floor(rnd() * 6));
        var cat = 'Category ' + (1 + Math.floor(rnd() * 12));
        var p = 'Product ' + (1 + Math.floor(rnd() * 120));
        var k = [c, city, cat, p].join('|');
        if (seen[k]) continue;
        seen[k] = 1;
        var v = amount();
        rows.push({ Country: c, City: city, Category: cat, Product: p, 'SUM(Sales)': v, 'SUM(Profit)': Math.round(v * 0.15) });
      }
      return { tiles: { levels: names, value: 'SUM(Sales)', tooltip: ['SUM(Profit)'] }, rows: rows };
    },
    nulls: function () {
      var d = DATASETS.default();
      d.rows = d.rows.slice(0, 24);
      d.rows[1].Category = null;
      d.rows[2].Category = null;
      d.rows[3].Region = null;
      d.rows[5].Channel = null;
      d.rows[6]['SUM(Sales)'] = 0;
      d.rows[7]['SUM(Sales)'] = -4200;
      d.rows[8]['SUM(Sales)'] = null;
      return d;
    }
  };
  DATASETS.renamed = DATASETS.default;

  var DNAME = params.get('data') || 'default';
  if (DNAME === 'renamed') RENAME = true;
  var DSET = (DATASETS[DNAME] || DATASETS.default)();

  function cell (v, measure) {
    if (v == null) return { value: null, nativeValue: null, formattedValue: '%null%' };
    return { value: v, nativeValue: v, formattedValue: measure ? v.toLocaleString('en-US') : String(v) };
  }

  function allFields () {
    var out = [];
    DSET.tiles.levels.forEach(function (n) { out.push({ tile: 'levels', name: n, measure: false }); });
    out.push({ tile: 'value', name: DSET.tiles.value, measure: true });
    (DSET.tiles.tooltip || []).forEach(function (n) { out.push({ tile: 'tooltip', name: n, measure: true }); });
    return out;
  }

  function buildTable () {
    var cols = allFields().map(function (f, i) {
      var name = RENAME && i === 0 ? 'Calculation_8812' : f.name;
      return { fieldName: name, fieldId: '[' + name + ']', dataType: f.measure ? 'float' : 'string', index: i, src: f.name, measure: f.measure };
    });
    // like Tableau: one row per distinct combination, last row first
    var data = DSET.rows.map(function (r) { return cols.map(function (c) { return cell(r[c.src], c.measure); }); }).reverse();
    return { columns: cols.map(function (c) { return { fieldName: c.fieldName, fieldId: c.fieldId, dataType: c.dataType, index: c.index }; }), data: data };
  }

  function encodings () {
    return allFields().map(function (f, i) {
      var name = RENAME && i === 0 ? 'Source table (renamed)' : f.name;
      var builtIn = f.tile === 'tooltip' ? 'tooltip' : null;
      return { id: builtIn || f.tile, type: builtIn || 'custom', field: { name: name, id: '[' + name + ']', role: f.measure ? 'measure' : 'dimension' } };
    });
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'sk',
    settingsKey: 'sankey1',
    name: 'Mock sheet',
    table: buildTable,
    encodings: encodings,
    parameters: MOCK_PARAMS
  });
})();
