'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing the extension in a
 * normal browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage, so the chart and the Format dialog (two
 *   frames) see each other's changes, like they do inside Tableau.
 * - Sample data: ?data=sales | monthly | compare | grouped | stacked |
 *   progress | negative | nested | raw | measures | top | ages | dated
 * - ?rename: the first Axis pill is "renamed" (//New name), so the Marks card
 *   reports a different name than the data column, as Tableau does.
 */
(function () {
  var params = new URLSearchParams(location.search);
  var DS_KEY = 'bcMockData';

  // deterministic pseudo-random numbers
  var seed = 7;
  function rnd () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

  var SUBCATS = ['Phones', 'Chairs', 'Storage', 'Tables', 'Binders', 'Machines', 'Accessories', 'Copiers', 'Bookcases', 'Appliances', 'Furnishings', 'Paper'];
  var REGIONS = ['Central', 'East', 'South', 'West'];
  var SEGMENTS = ['Consumer', 'Corporate', 'Home Office'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function cross (a, b) { var o = []; a.forEach(function (x) { b.forEach(function (y) { o.push([x, y]); }); }); return o; }

  // Parameters (for <Parameter> in titles and measure names). window.mockSetParam('Selected Measure', 'Revenue') changes one.
  var MOCK_PARAMS = [['Selected Measure', 'Revenue'], ['Region Param', 'West'], ['Report Month', 'October 2026']].map(function (p) {
    var o = { name: p[0], id: p[0], currentValue: { value: p[1], formattedValue: p[1] }, _h: [] };
    o.addEventListener = function (t, h) { o._h.push(h); };
    return o;
  });
  window.mockSetParam = function (name, value) {
    MOCK_PARAMS.forEach(function (p) { if (p.name === name) { p.currentValue = { value: value, formattedValue: value }; p._h.forEach(function (h) { h({}); }); } });
  };

  var DATASETS = {
    // Sales by Sub-Category, Breakdown Region > Segment, Line, Target, Tooltip
    // The same fields on two tiles: Sales on Measure and Line, Region on Dimension and Tooltip
    same: function () {
      var rows = [];
      SUBCATS.slice(0, 8).forEach(function (sc, i) {
        REGIONS.forEach(function (rg) { rows.push({ 'Sub-Category': sc, Region: rg, 'SUM(Sales)': (90000 - i * 7000) * (0.6 + rnd() * 0.8) }); });
      });
      return { tiles: { category: ['Sub-Category', 'Region'], values: ['SUM(Sales)'], line: ['SUM(Sales)'], target: ['SUM(Sales)'], tooltip: ['Region', 'SUM(Sales)'] }, rows: rows };
    },
    sales: function () {
      var rows = [];
      SUBCATS.forEach(function (sc, i) {
        var base = 330000 - i * 21000 + rnd() * 30000;
        cross(REGIONS, SEGMENTS).forEach(function (rs) {
          var w = (0.6 + rnd()) / 12;
          rows.push({ 'Region Manager': { Central: 'Kelly Williams', East: 'Chuck Magee', South: 'Cassandra Brandow', West: 'Anna Andreadi' }[rs[0]], 'ATTR(Ship Mode)': i % 3 ? 'Standard Class' : 'First Class', 'Sub-Category': sc, Region: rs[0], Segment: rs[1], 'SUM(Sales)': base * w, 'SUM(Profit)': base * w * (0.05 + rnd() * 0.22), 'SUM(Target)': base * w * (0.9 + rnd() * 0.25), 'SUM(Quantity)': Math.round(base * w / 90) });
        });
      });
      return { tiles: { category: ['Sub-Category', 'Region', 'Segment'], values: ['SUM(Sales)'], line: ['SUM(Profit)'], target: ['SUM(Target)'], tooltip: ['Region Manager', 'SUM(Quantity)', 'ATTR(Ship Mode)'] }, rows: rows };
    },
    monthly: function () {
      var vals = [42.8, 45.0, 41.9, 38.8, 37.6, 46.5, 46.0, 41.4, 35.2, 31.4, 37.7, 49.5];
      return { tiles: { category: ['MONTH(Flight Date)'], values: ['AVG(Arrival Delay)'], line: ['AVG(Departure Delay)'] },
        rows: MONTHS.map(function (m, i) { return { 'MONTH(Flight Date)': m, 'AVG(Arrival Delay)': vals[i], 'AVG(Departure Delay)': vals[i] * (0.7 + rnd() * 0.3) }; }) };
    },
    // A dimension on Tableau's Detail tile that paints the background (Format → Background → Field: Season)
    seasons: function () {
      var vals = [31, 33, 38, 42, 44, 58, 66, 63, 47, 41, 39, 52];
      return { tiles: { category: ['MONTH(Order Date)'], values: ['SUM(Orders)'], detail: ['Season'] },
        preset: { background: { field: 'Season' }, title: { text: 'Orders by month' } },
        rows: MONTHS.map(function (m, i) { return { 'MONTH(Order Date)': m, Season: i < 5 ? 'Low season' : i < 8 ? 'Summer sale' : i < 11 ? 'Low season' : 'Holidays', 'SUM(Orders)': vals[i] * 1000 }; }) };
    },
    // Zeros between small values: a 0's label stands on the axis like the others; &neg: zeros among negatives only
    zeros: function () {
      var vals = [27, 3, 0, 0, 0, 1, 3, 0, 6, 3, 0, 1];
      var sign = params.has('neg') ? -1 : 1;
      return { tiles: { category: ['Store'], values: ['SUM(Returns)'] }, rows: vals.map(function (v, i) { return { Store: 'Store ' + (i + 1), 'SUM(Returns)': v * sign }; }) };
    },
    // 90 days across a year change: the crowded date axis (Format → Dimension Axis → Date labels)
    daily: function () {
      var rows = [];
      for (var i = 0; i < 90; i++) {
        rows.push({ 'Order Date': new Date(Date.UTC(2025, 10, 10 + i)).toISOString().slice(0, 10), 'SUM(Sales)': Math.round(300 + 120 * Math.sin(i / 9) + rnd() * 90) });
      }
      return { tiles: { category: ['Order Date'], values: ['SUM(Sales)'] }, preset: { labels: { show: false } }, rows: rows };
    },
    // A year of weeks with promotions that overlap: Promotion, Start Date and End Date on Detail (Format → Active periods)
    promotions: function () {
      var PROMOS = [['Spring refresh', '2025-02-10', '2025-02-24'], ['Free delivery', '2025-02-14', '2025-03-16'], ['Early summer', '2025-06-02', '2025-09-05'],
        ['Back to school', '2025-08-25', '2025-09-19'], ['Members week', '2025-09-22', '2025-10-24'], ['Early summer', '2025-10-06', '2025-12-31'],
        ['Free delivery', '2025-11-10', '2025-12-24'], ['Year-end sale', '2025-12-15', null]];
      var rows = [];
      for (var w = 0; w < 52; w++) {
        var d = new Date(Date.UTC(2025, 0, 6 + w * 7));
        var iso = d.toISOString().slice(0, 10);
        var end = new Date(d.getTime() + 6 * 86400000).toISOString().slice(0, 10);
        var act = PROMOS.filter(function (p) { return p[1] <= end && (!p[2] || p[2] >= iso); });
        var list = act.length ? act : [[null, null, null]];
        ['Home', 'Garden', 'Kitchen', 'Office'].forEach(function (c, i) {
          var v = (260 - i * 45) * (1 + act.length * 0.7) * (0.85 + rnd() * 0.3);
          list.forEach(function (p) { rows.push({ 'Order Date': iso, Department: c, Promotion: p[0], 'Start Date': p[1], 'End Date': p[2], 'SUM(Sales)': v / list.length }); });
        });
      }
      return { tiles: { category: ['Order Date', 'Department'], values: ['SUM(Sales)'], detail: ['Promotion', 'Start Date', 'End Date'] },
        preset: { chart: { layout: 'stacked', seriesBy: 'dims', seriesDims: ['Department'] }, labels: { show: false }, title: { text: 'Weekly sales and promotions' },
          periods: { field: 'Promotion', start: 'Start Date', end: 'End Date' } },
        rows: rows };
    },
    // A real date column (dataType 'date') on the Dimension tile, two regions: date axis, events, small multiples
    dated: function () {
      var rows = [];
      for (var m = 0; m < 12; m++) {
        ['East', 'West'].forEach(function (r, j) {
          rows.push({ 'Order Date': '2024-' + (m < 9 ? '0' : '') + (m + 1) + '-01', Region: r, 'SUM(Sales)': Math.round(40000 + rnd() * 30000 + m * 1500 + j * 5000) });
        });
      }
      return { tiles: { category: ['Order Date', 'Region'], values: ['SUM(Sales)'] }, rows: rows };
    },
    compare: function () {
      var prods = ['Nail polish', 'Eyebrow pencil', 'Rouge', 'Lipstick', 'Eyeshadows', 'Eyeliner', 'Foundation', 'Lip gloss', 'Mascara', 'Shampoo', 'Hair conditioner', 'Body lotion', 'Shower gel', 'Soap', 'Deodorant', 'Hand cream'];
      return { tiles: { category: ['Product'], values: ['SUM(Males)', 'SUM(Females)'] },
        rows: prods.map(function (p) { return { Product: p, 'SUM(Males)': Math.round(rnd() * rnd() * 14000), 'SUM(Females)': Math.round(4000 + rnd() * 9000) }; }) };
    },
    grouped: function () {
      var rows = ['2020', '2021', '2022', '2023', '2024'].map(function (y) {
        return { 'YEAR(Date)': y, 'SUM(Data 1)': Math.round(40 + rnd() * 50), 'SUM(Data 2)': Math.round(43 + rnd() * 50), 'SUM(Data 3)': Math.round(46 + rnd() * 50) };
      });
      return { tiles: { category: ['YEAR(Date)'], values: ['SUM(Data 1)', 'SUM(Data 2)', 'SUM(Data 3)'] }, rows: rows };
    },
    stacked: function () {
      var mix = { Ferry: [80, 9, 11], Bus: [75, 12, 13], Car: [50, 35, 15], Train: [40, 50, 10], Carpool: [28, 66, 6], Bike: [20, 60, 20], Motorcycle: [13, 73, 14], Taxi: [10, 25, 65] };
      var rows = Object.keys(mix).map(function (k) {
        return { Transport: k, 'SUM(Customers)': mix[k][0], 'SUM(Employees)': mix[k][1], 'SUM(Tourists)': mix[k][2] };
      });
      return { tiles: { category: ['Transport'], values: ['SUM(Customers)', 'SUM(Employees)', 'SUM(Tourists)'] }, rows: rows };
    },
    progress: function () {
      var v = [0.8, 0.7, 0.6, 0.5, 0.4];
      return { tiles: { category: ['Title'], values: ['AVG(Completion)'], target: ['AVG(Goal)'] },
        rows: v.map(function (x, i) { return { Title: 'Title 0' + (i + 1), 'AVG(Completion)': x, 'AVG(Goal)': Math.min(1, x + 0.1) }; }) };
    },
    negative: function () {
      return { tiles: { category: ['Sub-Category'], values: ['SUM(Profit)'] },
        rows: SUBCATS.map(function (s, i) { return { 'Sub-Category': s, 'SUM(Profit)': Math.round((rnd() - 0.32) * 60000 - i * 900) }; }) };
    },
    // Stress test: 40 × 8 × 5 = 1,600 rows, two measures, a line, a target and Tooltip fields
    big: function () {
      var rows = [];
      var NP = Number(params.get('n')) || 40; // ?n=400 → 16,000 rows
      for (var i = 0; i < NP; i++) {
        for (var j = 0; j < 8; j++) {
          for (var k = 0; k < 5; k++) {
            var v = (NP - i) * 1000 + rnd() * 9000;
            rows.push({ Product: 'Product ' + (i + 1), Store: 'Store ' + (j + 1), Channel: ['Online', 'In store', 'Phone', 'Kiosk', 'Marketplace'][k],
              'SUM(Sales)': v, 'SUM(Profit)': v * (0.1 + rnd() * 0.2), 'SUM(Margin)': v * 0.05, 'SUM(Target)': v * 1.05, Manager: 'M' + j, 'SUM(Quantity)': Math.round(v / 50) });
          }
        }
      }
      return { tiles: { category: ['Product', 'Store', 'Channel'], values: ['SUM(Sales)', 'SUM(Profit)'], line: ['SUM(Margin)'], target: ['SUM(Target)'], tooltip: ['Manager', 'SUM(Quantity)'] }, rows: rows };
    },
    // One measure; Dimension tile: Age group › Gender (two values, for left-right)
    ages: function () {
      var rows = [];
      ['0-9', '10-19', '20-29', '30-39', '40-49', '50-59', '60-69', '70+'].forEach(function (g, i) {
        var base = 5200 - Math.abs(i - 3) * 900;
        rows.push({ 'Age group': g, Gender: 'Male', 'SUM(Population)': base * (0.9 + rnd() * 0.2) });
        rows.push({ 'Age group': g, Gender: 'Female', 'SUM(Population)': base * (0.92 + rnd() * 0.2) });
      });
      return { tiles: { category: ['Age group', 'Gender'], values: ['SUM(Population)'] }, rows: rows };
    },
    nested: function () {
      var rows = [];
      [['Furniture', ['Bookcases', 'Chairs', 'Furnishings', 'Tables']], ['Office Supplies', ['Appliances', 'Binders', 'Paper', 'Storage']], ['Technology', ['Accessories', 'Copiers', 'Machines', 'Phones']]].forEach(function (g) {
        g[1].forEach(function (s) {
          var sales = Math.round(60000 + rnd() * 190000);
          rows.push({ Category: g[0], 'Sub-Category': s, 'SUM(Sales)': sales, 'SUM(Profit)': Math.round(sales * (0.04 + rnd() * 0.25)) });
        });
      });
      return { tiles: { category: ['Category', 'Sub-Category'], values: ['SUM(Sales)', 'SUM(Profit)'] }, rows: rows };
    },
    raw: function () {
      var names = ['Paseo', 'VTT', 'Amarilla', 'Velo', 'Montana', 'Carretera'];
      var vals = [4.8e6, 3.0e6, 2.8e6, 2.3e6, 2.1e6, 1.8e6];
      return { tiles: { category: ['Product'], values: ['SUM(Gross Sales)'] }, rows: names.map(function (n, i) { return { Product: n, 'SUM(Gross Sales)': vals[i] + rnd() * 1e5 }; }) };
    },
    measures: function () {
      return { tiles: { values: ['SUM(Store Orders)', 'SUM(Online Orders)', 'SUM(Phone Orders)', 'SUM(Kiosk Orders)', 'SUM(Marketplace Orders)'] },
        rows: [{ 'SUM(Store Orders)': 262.1e6, 'SUM(Online Orders)': 36.3e6, 'SUM(Phone Orders)': 74.3e6, 'SUM(Kiosk Orders)': 72.9e6, 'SUM(Marketplace Orders)': 31.2e6 }] };
    },
    top: function () {
      var c = ['Hong Kong', 'Luxembourg', 'Singapore', 'San Marino', 'Djibouti', 'Malta', 'Ireland', 'Vietnam', 'Slovakia', 'Seychelles', 'Belgium', 'Hungary', 'Slovenia', 'UA Emirates', 'Netherlands', 'Maldives', 'Bahrain', 'Cyprus', 'Lithuania', 'Aruba', 'Czechia', 'Estonia', 'Lesotho', 'Belarus', 'Barbados'];
      return { tiles: { category: ['Country'], values: ['AVG(Trade % of GDP)'] }, rows: c.map(function (x, i) { return { Country: x, 'AVG(Trade % of GDP)': 376.3 - i * 9 - rnd() * 8 }; }) };
    }
  };

  // sales with two measures on Values (small multiples per measure)
  DATASETS.sales2 = function () { var d = DATASETS.sales(); d.tiles.values = ['SUM(Sales)', 'SUM(Profit)']; d.tiles.line = []; return d; };

  var dsName = params.get('data') || localStorage.getItem(DS_KEY) || 'sales';
  var DS = (DATASETS[dsName] || DATASETS.sales)();
  var RENAME = /[?&]rename\b/.test(location.search);

  function cell (v) {
    if (v === null) return { value: '%null%', nativeValue: null, formattedValue: 'Null' };
    return { value: v, nativeValue: v, formattedValue: typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(v) };
  }

  var ORDER = ['category', 'values', 'line', 'target', 'tooltip', 'detail'];
  var DIMS = { category: 1, detail: 1 };
  // Tooltip tile: plain names are dimensions, AGG(name) measures
  function isDim (f) { return DIMS[f.tile] || (f.tile === 'tooltip' && !/^[A-Z]+\(/.test(f.name)); }

  function allFields () {
    var out = [];
    ORDER.forEach(function (t) { (DS.tiles[t] || []).forEach(function (n) { out.push({ tile: t, name: n }); }); });
    return out;
  }

  function buildTable () {
    // like Tableau: a field on two tiles is one column
    var seenF = {};
    var cols = allFields().filter(function (f) { if (seenF[f.name]) return false; seenF[f.name] = 1; return true; }).map(function (f, i) {
      var name = RENAME && f.tile === 'category' && i === 0 ? 'Calculation_8812' : f.name;
      return { fieldName: name, fieldId: '[' + name + ']', dataType: /^(Order|Start|End) Date$/.test(f.name) ? 'date' : isDim(f) || /^ATTR\(/.test(f.name) ? 'string' : 'float', index: i, src: f.name };
    });
    var data = DS.rows.map(function (r) { return cols.map(function (c) { return cell(r[c.src]); }); });
    return { columns: cols.map(function (c) { return { fieldName: c.fieldName, fieldId: c.fieldId, dataType: c.dataType, index: c.index }; }), data: data };
  }

  // Tooltip measures sit on Tableau's own Tooltip tile, which comes with a type.
  function encodings () {
    return allFields().map(function (f, i) {
      var name = RENAME && f.tile === 'category' && i === 0 ? 'Product line (renamed)' : f.name;
      var builtIn = f.tile === 'tooltip' || f.tile === 'detail' ? f.tile : null;
      return { id: builtIn || f.tile, type: builtIn || 'custom', field: { name: name, id: '[' + name + ']', role: isDim(f) ? 'dimension' : 'measure' } };
    });
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'bc',
    settingsKey: 'barChart1',
    name: 'Mock sheet',
    table: buildTable,
    encodings: encodings,
    initialSettings: function () { return DS.preset ? { barChart1: JSON.stringify(DS.preset) } : {}; },
    parameters: MOCK_PARAMS
  });
})();
