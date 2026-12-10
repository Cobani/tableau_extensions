'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing the extension in a
 * normal browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage, so the chart and the Format dialog (two
 *   frames) see each other's changes, like they do inside Tableau.
 * - Sample data: ?data=lineage | small | gaps | big | one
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

  var MOCK_PARAMS = [['Environment', 'Production']].map(function (p) {
    var o = { name: p[0], id: p[0], currentValue: { value: p[1], formattedValue: p[1] }, _h: [] };
    o.addEventListener = function (t, h) { o._h.push(h); };
    return o;
  });

  // ---- the design's lineage (table → data source → workbook → view) ---------
  var DS = {
    'Daily View Data (local copy)': ['Embedded · Extract', 'Store Metrics (Self-Service) - Template', [['All Stores - Daily Cost View', 'dashboard'], ['All Stores - Daily View', 'dashboard']]],
    'Monthly View Data': ['Embedded · Extract', 'Store Metrics (Self-Service) - Template', [['All Stores - Monthly Cost View', 'dashboard'], ['All Stores - Monthly View', 'dashboard']]],
    'daily Sales': ['Embedded · Extract', 'Coupon Campaign', [['Coupon Campaign', 'dashboard']]],
    'Sales Monthly Data': ['Embedded · Extract', 'Store Sales Monthly View', [['Store Sales Monthly View', 'dashboard']]],
    'Store Sales': ['Embedded · Extract', 'Store Sales', [['Store Sales Overview', 'dashboard']]],
    'all User': ['Extract · Simulator', 'Pricing Simulator', [['Simulator', 'dashboard'], ['Sheet 2', 'sheet']]],
    'all User (V2)': ['Extract · Simulator V2', 'Pricing Simulator V2', [['Simulator V2', 'dashboard'], ['Sheet 2 (V2)', 'sheet']]],
    'all User (V3)': ['Extract · Simulator V3', 'Pricing Simulator V3', [['Simulator V3', 'dashboard'], ['Sheet 2 (V3)', 'sheet']]],
    'Coupon Download': ['Embedded · Live', 'Coupon Campaign', [['Data Download', 'dashboard'], ['coupons (4)', 'sheet']]],
    'Stock Daily': ['Published · Extract', 'Inventory Stock', [['Stock Book', 'dashboard'], ['Prices', 'sheet']]],
    'Customer Overview': ['Published · Extract', 'Customer Overview', [['Overview', 'dashboard'], ['Segments', 'dashboard'], ['Detail', 'sheet']]],
    'Loyalty Spend': ['Published · Live', 'Loyalty Performance', [['Spend by Category', 'dashboard'], ['Spend Trend', 'sheet']]]
  };
  var OWNERS = { 'Coupon Campaign': 'Marketing BI', 'Inventory Stock': 'Supply Chain', 'Customer Overview': 'CRM Analytics', 'Loyalty Performance': 'Loyalty BI' };

  function dsRows (table, schema, list) {
    var rows = [];
    list.forEach(function (ds) {
      var d = DS[ds];
      d[2].forEach(function (v) {
        rows.push({ Table: table, Schema: schema, 'Data Source': ds, 'DS Type': d[0], Workbook: d[1], View: v[0], 'View Type': v[1] === 'sheet' ? 'sheet' : null, Owner: OWNERS[d[1]] || 'Sales BI' });
      });
    });
    return rows;
  }

  var DATASETS = {
    lineage: function () {
      var rows = [];
      var main = ['Daily View Data (local copy)', 'Monthly View Data', 'daily Sales', 'Sales Monthly Data', 'Store Sales', 'all User'];
      rows = rows.concat(dsRows('store_monthly_sales_metrics', 'enriched', main));
      rows = rows.concat(dsRows('store_daily_sales_metrics', 'enriched', main));
      rows = rows.concat(dsRows('customer_demographics', 'enriched', ['Daily View Data (local copy)', 'Monthly View Data', 'daily Sales', 'Store Sales', 'all User']));
      rows = rows.concat(dsRows('customer', 'enriched', ['Sales Monthly Data', 'Store Sales', 'all User']));
      rows = rows.concat(dsRows('tbl_coupon_customer', 'public', ['all User (V2)', 'Coupon Download']));
      rows = rows.concat(dsRows('monthly_sales_min_basket', 'public', ['all User (V3)', 'Coupon Download']));
      var extra = ['stock_levels_daily', 'price_list', 'fx_rates', 'loyalty_transactions', 'loyalty_accounts', 'category_codes', 'customer_segments', 'crm_contacts',
        'warehouse_positions', 'bank_transfers', 'utility_bills', 'wire_transfers', 'online_payments', 'customer_profiles', 'branch_dim', 'calendar_dim',
        'product_dim', 'gl_balances', 'discount_accruals', 'order_book', 'ledger_entries'];
      var others = ['Stock Daily', 'Customer Overview', 'Loyalty Spend'];
      extra.forEach(function (t, i) {
        var n = 1 + Math.floor(rnd() * 2);
        var list = [others[i % 3]];
        if (n > 1) list.push(pick(others.concat(['Store Sales'])));
        list = list.filter(function (x, k) { return list.indexOf(x) === k; });
        rows = rows.concat(dsRows(t, pick(['enriched', 'public', 'staging']), list));
      });
      return { tiles: { levels: ['Table', 'Data Source', 'Workbook', 'View'], details: ['Schema', 'DS Type', 'View Type'], tooltip: ['Owner'] }, rows: rows };
    },
    small: function () {
      var rows = [];
      var src = ['erp', 'pos', 'crm', 'logistics'];
      var pipes = { erp: ['dwh.accounts', 'dwh.transactions'], pos: ['dwh.card_txn'], crm: ['dwh.customers'], logistics: ['dwh.positions'] };
      var reps = { 'dwh.accounts': ['Sales Dashboard', 'Balance Sheet'], 'dwh.transactions': ['Sales Dashboard', 'Order Flow'], 'dwh.card_txn': ['POS KPI'], 'dwh.customers': ['Customer Overview', 'Sales Dashboard'], 'dwh.positions': ['Stock Book'] };
      src.forEach(function (s) { pipes[s].forEach(function (p) { reps[p].forEach(function (r) { rows.push({ System: s, Model: p, Report: r }); }); }); });
      return { tiles: { levels: ['System', 'Model', 'Report'] }, rows: rows };
    },
    gaps: function () {
      var d = DATASETS.lineage();
      d.rows = d.rows.slice(0, 40);
      d.rows.push({ Table: 'orphan_table_no_usage', Schema: 'staging', 'Data Source': null, 'DS Type': null, Workbook: null, View: null });
      d.rows.push({ Table: 'raw_events', Schema: 'staging', 'Data Source': 'Events (published)', 'DS Type': 'Published · Live', Workbook: null, View: null });
      d.rows.push({ Table: null, Schema: null, 'Data Source': 'Custom SQL – returns', 'DS Type': 'Embedded · Live', Workbook: 'Returns Review', View: 'Returns' });
      return d;
    },
    big: function () {
      var rows = [];
      var n = Number(params.get('n')) || 120;
      for (var t = 0; t < n; t++) {
        var k = 1 + Math.floor(rnd() * 3);
        for (var j = 0; j < k; j++) {
          var ds = 'Data source ' + Math.floor(rnd() * n / 2);
          var wb = 'Workbook ' + Math.floor(rnd() * n / 3);
          var views = 1 + Math.floor(rnd() * 3);
          for (var v = 0; v < views; v++) rows.push({ Table: 'table_' + t, Schema: t % 3 ? 'enriched' : 'public', 'Data Source': ds, Workbook: wb, View: wb + ' – view ' + (v + 1) });
        }
      }
      return { tiles: { levels: ['Table', 'Data Source', 'Workbook', 'View'], details: ['Schema'] }, rows: rows };
    },
    one: function () {
      return { tiles: { levels: ['Table'], details: ['Schema'] }, rows: DATASETS.lineage().rows };
    }
  };

  var DSET = (DATASETS[params.get('data')] || DATASETS.lineage)();

  function cell (v) {
    if (v == null) return { value: null, nativeValue: null, formattedValue: '%null%' };
    return { value: v, nativeValue: v, formattedValue: String(v) };
  }

  var ORDER = ['levels', 'details', 'tooltip'];
  function allFields () {
    var out = [];
    ORDER.forEach(function (t) { (DSET.tiles[t] || []).forEach(function (n) { out.push({ tile: t, name: n }); }); });
    return out;
  }

  function buildTable () {
    var cols = allFields().map(function (f, i) {
      var name = RENAME && i === 0 ? 'Calculation_8812' : f.name;
      return { fieldName: name, fieldId: '[' + name + ']', dataType: 'string', index: i, src: f.name };
    });
    // like Tableau: one row per distinct combination
    var seen = {};
    var data = [];
    DSET.rows.forEach(function (r) {
      var k = cols.map(function (c) { return r[c.src]; }).join('\u0001');
      if (seen[k]) return;
      seen[k] = 1;
      data.push(cols.map(function (c) { return cell(r[c.src]); }));
    });
    return { columns: cols.map(function (c) { return { fieldName: c.fieldName, fieldId: c.fieldId, dataType: c.dataType, index: c.index }; }), data: data };
  }

  function encodings () {
    return allFields().map(function (f, i) {
      var name = RENAME && i === 0 ? 'Source table (renamed)' : f.name;
      var builtIn = f.tile === 'tooltip' ? 'tooltip' : null;
      return { id: builtIn || f.tile, type: builtIn || 'custom', field: { name: name, id: '[' + name + ']', role: 'dimension' } };
    });
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'dl',
    settingsKey: 'dataLineage1',
    name: 'Mock sheet',
    table: buildTable,
    encodings: encodings,
    parameters: MOCK_PARAMS
  });
})();
