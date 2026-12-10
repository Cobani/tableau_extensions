'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing the extension in a
 * normal browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage, so the chart and the Format dialog (two
 *   frames) see each other's changes, like they do inside Tableau.
 * - Sample data: ?data=figma | breakdown | breakdownMany | breakdownLod | negative | raw | zero
 *   (breakdownLod: Start / End repeat on every row, like a FIXED / EXCLUDE balance)
 * - Start/End read with columnsToIncludeById come back as one row of totals
 *   (?keepLod: every row, i.e. Tableau keeps the Breakdown).
 * - ?rename: the first change and the first Breakdown pill are "renamed"
 *   (double-click → //New name): the Marks card reports new names and the
 *   data columns other names, as Tableau does for inline calculations.
 */
(function () {
  var params = new URLSearchParams(location.search);
  var DS_KEY = 'wfMockData';

  function m (name) { return { name: name, id: '[' + name + ']' }; }

  // Opening → closing stock flow, made-up data (millions of units)
  var FIGMA = {
    start: ['SUM(Opening Stock)', 1284.5],
    steps: [
      ['SUM(Supplier Deliveries)', 262.1], ['SUM(Customer Returns)', 36.3], ['SUM(Store Transfers In)', 74.3], ["SUM(Imports)", 21.6],
      ['SUM(Order Cancellations)', 18.3], ['SUM(Online Sales)', -201.4], ['SUM(Store Sales)', -48.7],
      ['SUM(Damaged Goods)', -72.9], ['SUM(Store Transfers Out)', -31.2], ['SUM(Samples)', -18.6], ["SUM(Exports)", -13.3]
    ],
    end: ['SUM(Closing Stock)', 1311.0]
  };

  var DATASETS = {
    figma: { def: FIGMA },
    raw: { def: FIGMA, scale: 1e6 },
    breakdown: {
      def: {
        start: FIGMA.start,
        steps: FIGMA.steps.slice(0, 2).concat(FIGMA.steps.slice(5, 8)),
        end: ['SUM(Closing Stock)', 1284.5 + 262.1 + 36.3 - 201.4 - 48.7 - 72.9]
      },
      // [dimension names, combinations, weights]
      breakdown: [['Product Line', 'Segment'],
        [['Apparel', 'Retail'], ['Apparel', 'Wholesale'], ['Footwear', 'Retail'], ['Home', 'Retail'], ['Toys', 'Retail'], ['Toys', 'Wholesale']],
        [0.4, 0.15, 0.15, 0.1, 0.12, 0.08]]
    },
    // 14 members: the chart shows the top 10 and sums the rest into "Others"
    breakdownMany: {
      def: null, // set below: same bars as breakdown
      breakdown: [['Store'],
        [['Store A'], ['Store B'], ['Store C'], ['Store D'], ['Store E'], ['Store F'], ['Store G'], ['Store H'], ['Store I'], ['Store J'], ['Store K'], ['Store L'], ['Store M'], ['Store N']],
        [0.22, 0.16, 0.12, 0.1, 0.08, 0.07, 0.06, 0.05, 0.04, 0.03, 0.025, 0.02, 0.015, 0.01]]
    },
    breakdownLod: null, // set below: breakdown with balances repeated per row
    zero: {
      def: {
        start: ['SUM(Opening Stock)', 100],
        steps: [['SUM(Supplier Deliveries)', 20], ['SUM(Found Stock)', 0], ['SUM(Fees)', 0], ['SUM(Shipments Out)', -15]],
        end: ['SUM(Closing Stock)', 105]
      }
    },
    negative: {
      def: {
        start: ['SUM(Net Stock Change)', 40],
        steps: [['SUM(Inflow)', 25], ['SUM(Outflow)', -95], ['SUM(Adjustments)', 12], ['SUM(Fees)', -8]],
        end: ['SUM(Net Stock Change End)', -26]
      }
    }
  };

  DATASETS.breakdownMany.def = DATASETS.breakdown.def;
  DATASETS.breakdownLod = { def: DATASETS.breakdown.def, breakdown: DATASETS.breakdown.breakdown, repeatBalances: true };

  var dsName = params.get('data') || localStorage.getItem(DS_KEY) || 'figma';
  var DS = DATASETS[dsName] || DATASETS.figma;
  var RENAME = /[?&]rename\b/.test(location.search);

  // Renamed pills: name on the Marks card → [new pill name, column name in the data]
  function renamedStep (name, i) { return RENAME && i === 0 ? 'Inflows (renamed)' : name; }
  function renamedDim (name, i) { return RENAME && i === 0 ? 'Type of product' : name; }

  function cell (v, fmt) {
    return { value: v, nativeValue: v, formattedValue: fmt != null ? fmt : (typeof v === 'number' ? v.toLocaleString('en-US') : String(v)) };
  }

  function buildTable () {
    var d = DS.def;
    var k = DS.scale || 1;
    var measures = [d.start].concat(d.steps, [d.end]);
    var columns = [];
    var bd = DS.breakdown;
    if (bd) {
      bd[0].forEach(function (d, i) {
        var n = renamedDim(d, i) !== d ? 'Calculation_8812' : d;
        columns.push({ fieldName: n, fieldId: '[' + n + ']', dataType: 'string', index: columns.length });
      });
    }
    measures.forEach(function (ms, j) {
      var n = j === 1 && RENAME ? 'Calculation_4410' : ms[0];
      columns.push({ fieldName: n, fieldId: '[' + n + ']', dataType: 'float', index: columns.length });
    });
    var data = [];
    if (bd) {
      bd[1].forEach(function (member, mi) {
        var row = member.map(function (x) { return cell(x); });
        measures.forEach(function (ms, j) {
          // vary the split a little per measure so segments differ
          var w = bd[2][mi] * (1 + 0.25 * Math.sin(j * 1.7 + mi));
          var tot = bd[2].reduce(function (s, x, q) { return s + x * (1 + 0.25 * Math.sin(j * 1.7 + q)); }, 0);
          var whole = DS.repeatBalances && (j === 0 || j === measures.length - 1);
          row.push(cell(whole ? ms[1] * k : ms[1] * k * w / tot));
        });
        data.push(row);
      });
    } else {
      var row = [];
      measures.forEach(function (ms) { row.push(cell(ms[1] * k)); });
      data.push(row);
    }
    return { columns: columns, data: data };
  }

  function encodings () {
    var d = DS.def;
    var enc = [{ id: 'start', field: m(d.start[0]) }];
    d.steps.forEach(function (s, i) { enc.push({ id: 'steps', field: m(renamedStep(s[0], i)) }); });
    enc.push({ id: 'end', field: m(d.end[0]) });
    if (DS.breakdown) DS.breakdown[0].forEach(function (d, i) { enc.push({ id: 'breakdown', field: m(renamedDim(d, i)) }); });
    return enc;
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'wf',
    settingsKey: 'waterfall1',
    name: 'Mock sheet',
    table: function (opts) {
      var t = buildTable();
      var ids = opts && opts.columnsToIncludeById;
      if (ids && ids.length) {
        // Only some columns: like Tableau, aggregate them without the dimensions
        // (one row of totals). ?keepLod simulates Tableau keeping every row.
        var cols = t.columns.filter(function (c) { return ids.indexOf(c.fieldId) >= 0; });
        var d = DS.def;
        var all = [d.start].concat(d.steps, [d.end]);
        var rowsOut = /[?&]keepLod\b/.test(location.search)
          ? t.data.map(function (r) { return cols.map(function (c) { return r[c.index]; }); })
          : [cols.map(function (c) {
            var ms = all.find(function (x) { return '[' + x[0] + ']' === c.fieldId; });
            return cell(ms ? ms[1] * (DS.scale || 1) : NaN);
          })];
        t = { columns: cols.map(function (c, i) { return Object.assign({}, c, { index: i }); }), data: rowsOut };
      }
      return t;
    },
    encodings: encodings
  });
})();
