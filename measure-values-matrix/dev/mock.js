'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing the extension in a
 * normal browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage, so the matrix and the Format dialog (two
 *   frames) see each other's changes, like they do inside Tableau. With nothing
 *   saved yet, the preview starts with sample measure groups and member groups
 *   (Region in pairs, Order Quarter in half-years) (initialSettings).
 * - Sample data (made up): ?data=across | down | yearover | pills | single | big
 *     across    Category › Sub-Category on Rows, Measure Names on Columns (Measure Values, 7 measures)
 *     down      Measure Names on Rows, Order Year › Order Quarter on Columns
 *     yearover  Region › Segment on Rows, Order Year › Measure Names on Columns
 *     pills     three measures dropped one by one (no Measure Names), Region on Rows
 *     single    one measure, Category on Rows, Order Year on Columns
 *     big       four row levels × years, quarters and measures (row limit note)
 * - Like Tableau, Measure Names / Measure Values arrive as one row per measure, last row first.
 */
(function () {
  var params = new URLSearchParams(location.search);
  var DS_KEY = 'mvMockData';

  // deterministic pseudo-random numbers
  var seed = 7;
  function rnd () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

  var CATS = [
    ['Furniture', ['Bookcases', 'Chairs', 'Furnishings', 'Tables']],
    ['Office Supplies', ['Art', 'Binders', 'Labels', 'Paper', 'Storage']],
    ['Technology', ['Accessories', 'Machines', 'Phones']]
  ];
  var REGIONS = ['Northland', 'Southgate', 'Eastport', 'Westvale'];
  var SEGMENTS = ['Consumer', 'Corporate', 'Home Office'];
  var YEARS = ['2025', '2026'];
  var QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'];

  // The finest rows: base sums the measures are made from.
  var BASE = [];
  CATS.forEach(function (c, ci) {
    c[1].forEach(function (sub, si) {
      var price = [210, 140, 45, 330, 9, 22, 6, 12, 60, 70, 420, 260][(ci * 4 + si) % 12];
      var margin = [-0.04, 0.08, 0.15, -0.09, 0.24, 0.16, 0.42, 0.44, 0.1, 0.25, 0.18, 0.13][(ci * 4 + si) % 12];
      REGIONS.forEach(function (r, ri) {
        SEGMENTS.forEach(function (s, gi) {
          YEARS.forEach(function (y, yi) {
            QUARTERS.forEach(function (q, qi) {
              var lines = Math.round(4 + rnd() * 14 * (1 + yi * 0.2) * (qi === 3 ? 1.4 : 1) * (gi === 0 ? 1.6 : 1));
              var qty = Math.round(lines * (2 + rnd() * 3));
              var sales = qty * price * (0.75 + rnd() * 0.5);
              var disc = lines * (0.08 + rnd() * 0.12 + (margin < 0 ? 0.08 : 0));
              BASE.push({
                Category: c[0], 'Sub-Category': sub, Region: r, Segment: s, 'Order Year': y, 'Order Quarter': q,
                sales: sales, qty: qty, lines: lines, profit: sales * (margin + (rnd() - 0.5) * 0.1), disc: disc, ship: lines * (3.2 + rnd() * 1.4 + ri * 0.1)
              });
            });
          });
        });
      });
    });
  });

  function money (v) { return (v < 0 ? '-$' : '$') + Math.round(Math.abs(v)).toLocaleString('en-US'); }
  function num (v) { return Math.round(v).toLocaleString('en-US'); }
  function pct (v) { return (v * 100).toFixed(1) + '%'; }

  /** Measure Values pills: name on the tile, value and Tableau text from the base sums. */
  var MEASURES = {
    sales: ['SUM(Sales)', function (b) { return b.sales; }, money],
    qty: ['SUM(Quantity)', function (b) { return b.qty; }, num],
    lines: ['CNT(Order lines)', function (b) { return b.lines; }, num],
    profit: ['SUM(Profit)', function (b) { return b.profit; }, money],
    ratio: ['AGG(Profit ratio)', function (b) { return b.sales ? b.profit / b.sales : null; }, pct],
    disc: ['AVG(Discount)', function (b) { return b.lines ? b.disc / b.lines : null; }, pct],
    ship: ['AVG(Days to ship)', function (b) { return b.lines ? b.ship / b.lines : null; }, function (v) { return v.toFixed(1); }]
  };
  var ALL = ['sales', 'qty', 'lines', 'profit', 'ratio', 'disc', 'ship'];

  /** Sums the base rows by the given dimensions. */
  function rollup (dims) {
    var by = {}; var out = [];
    BASE.forEach(function (b) {
      var k = dims.map(function (d) { return b[d]; }).join('|');
      var o = by[k];
      if (!o) { o = by[k] = { dims: dims.map(function (d) { return b[d]; }), sales: 0, qty: 0, lines: 0, profit: 0, disc: 0, ship: 0 }; out.push(o); }
      ['sales', 'qty', 'lines', 'profit', 'disc', 'ship'].forEach(function (x) { o[x] += b[x]; });
    });
    return out;
  }

  var DATASETS = {
    across: { rows: ['Category', 'Sub-Category'], cols: ['MN'], measures: ALL, long: true },
    down: { rows: ['MN'], cols: ['Order Year', 'Order Quarter'], measures: ALL, long: true },
    yearover: { rows: ['Region', 'Segment'], cols: ['Order Year', 'MN'], measures: ALL, long: true },
    pills: { rows: ['Region'], cols: [], measures: ['sales', 'profit', 'ratio'], long: false },
    single: { rows: ['Category'], cols: ['Order Year'], measures: ['sales'], long: false },
    big: { rows: ['Region', 'Segment', 'Category', 'Sub-Category'], cols: ['Order Year', 'Order Quarter', 'MN'], measures: ALL, long: true }
  };

  var dsName = params.get('data') || localStorage.getItem(DS_KEY) || 'across';
  var DS = DATASETS[dsName] || DATASETS.across;
  var DIMS = DS.rows.concat(DS.cols).filter(function (d) { return d !== 'MN'; });

  function cell (v, text) {
    if (v == null) return { value: null, nativeValue: null, formattedValue: '%null%' };
    return { value: v, nativeValue: v, formattedValue: text != null ? text : String(v) };
  }

  function buildTable () {
    var groups = rollup(DIMS);
    var cols = DIMS.map(function (d, i) { return { fieldName: d, fieldId: '[' + d + ']', dataType: 'string', index: i }; });
    var rows = [];
    if (DS.long) {
      cols.push({ fieldName: 'Measure Names', fieldId: '[:Measure Names]', dataType: 'string', index: cols.length });
      cols.push({ fieldName: 'Measure Values', fieldId: '[Multiple Values]', dataType: 'float', index: cols.length });
      groups.forEach(function (g) {
        DS.measures.forEach(function (k) {
          var M = MEASURES[k]; var v = M[1](g);
          if (v == null) return;
          rows.push(g.dims.map(function (x) { return cell(x); }).concat([cell(M[0]), cell(v, M[2](v))]));
        });
      });
    } else {
      DS.measures.forEach(function (k) { cols.push({ fieldName: MEASURES[k][0], fieldId: '[' + MEASURES[k][0] + ']', dataType: 'float', index: cols.length }); });
      groups.forEach(function (g) {
        rows.push(g.dims.map(function (x) { return cell(x); }).concat(DS.measures.map(function (k) { var v = MEASURES[k][1](g); return cell(v, v == null ? null : MEASURES[k][2](v)); })));
      });
    }
    // Like Tableau, hand the rows over last-to-first.
    return { columns: cols, data: rows.reverse() };
  }

  function encodings () {
    var out = [];
    var pill = function (tile, d) {
      if (d === 'MN') out.push({ id: tile, type: 'custom', field: { name: 'Measure Names', id: '[:Measure Names]', role: 'dimension' } });
      else out.push({ id: tile, type: 'custom', field: { name: d, id: '[' + d + ']', role: 'dimension' } });
    };
    DS.rows.forEach(function (d) { pill('rows', d); });
    DS.cols.forEach(function (d) { pill('columns', d); });
    if (DS.long) out.push({ id: 'values', type: 'custom', field: { name: 'Measure Values', id: '[Multiple Values]', role: 'measure' } });
    else DS.measures.forEach(function (k) { out.push({ id: 'values', type: 'custom', field: { name: MEASURES[k][0], id: '[' + MEASURES[k][0] + ']', role: 'measure' } }); });
    return out;
  }

  /** Sample measure groups, so the preview shows groups before anything is saved. */
  function initialSettings () {
    if (!DS.long) return {};
    return {
      measureValuesMatrix1: JSON.stringify({
        groups: {
          tree: [
            { t: 'g', id: 'fin', name: 'Financials', depth: 0, show: 'Sales', total: 'off', start: 'expanded', label: '' },
            { t: 'g', id: 'rev', name: 'Revenue', depth: 1, show: 'Sales', total: 'off', start: 'expanded', label: '' },
            { t: 'm', key: 'Sales', depth: 2, show: true },
            { t: 'm', key: 'Quantity', depth: 2, show: true },
            { t: 'm', key: 'Order lines', depth: 2, show: true },
            { t: 'g', id: 'prof', name: 'Profitability', depth: 1, show: 'Profit', total: 'off', start: 'expanded', label: '' },
            { t: 'm', key: 'Profit', depth: 2, show: true },
            { t: 'm', key: 'Profit ratio', depth: 2, show: true },
            { t: 'm', key: 'Discount', depth: 2, show: true },
            { t: 'g', id: 'ops', name: 'Operations', depth: 0, show: 'Days to ship', total: 'off', start: 'expanded', label: '' },
            { t: 'm', key: 'Days to ship', depth: 1, show: true }
          ]
        },
        measures: { 'Profit ratio': { roll: 'ratio', num: 'Profit', den: 'Sales' }, Discount: { roll: 'wavg', w: 'Order lines' }, 'Days to ship': { roll: 'wavg', w: 'Order lines' } },
        // Member groups (Format → Row groups / Column groups): regions in pairs, quarters in half-years.
        memberGroups: {
          Region: [
            { t: 'g', id: 'ne', name: 'North & East', depth: 0, start: 'expanded' },
            { t: 'm', key: 'Northland', depth: 1 }, { t: 'm', key: 'Eastport', depth: 1 },
            { t: 'g', id: 'sw', name: 'South & West', depth: 0, start: 'expanded' },
            { t: 'm', key: 'Southgate', depth: 1 }, { t: 'm', key: 'Westvale', depth: 1 }
          ],
          'Order Quarter': [
            { t: 'g', id: 'h1', name: 'H1', depth: 0, start: 'collapsed' },
            { t: 'm', key: 'Q1', depth: 1 }, { t: 'm', key: 'Q2', depth: 1 },
            { t: 'g', id: 'h2', name: 'H2', depth: 0, start: 'collapsed' },
            { t: 'm', key: 'Q3', depth: 1 }, { t: 'm', key: 'Q4', depth: 1 }
          ]
        }
      })
    };
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'mv',
    settingsKey: 'measureValuesMatrix1',
    name: 'Mock sheet',
    table: buildTable,
    encodings: encodings,
    initialSettings: initialSettings
  });
})();
