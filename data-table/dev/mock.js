'use strict';

/**
 * Sample data for the Data Table's browser preview (dev/preview.html); the Tableau stand-in itself is
 * shared/dev/mock-tableau.js. All names are made up.
 *
 *   ?data=scorecard  promotions with status, period, measures and two sub-levels, formatted
 *         plain      the same fields with the default settings
 *         regions    region › city › store, SUM / AVG / AGG measures, a value on the Tooltip tile
 *         big        3,000 rows (row limit note, rows drawn while scrolling)
 *         empty      nothing on the Columns tile
 *   ?rename          the first pill is renamed: its name differs from the data column's
 */
(function () {
  const params = new URLSearchParams(location.search);
  const dsName = params.get('data') || localStorage.getItem('dtMockData') || 'scorecard';
  const RENAME = params.has('rename');

  let seed = 7;
  function rnd () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = function (text) {
    const d = text.split('-').map(Number);
    return { value: text + ' 00:00:00', nativeValue: new Date(d[0], d[1] - 1, d[2]), formattedValue: d[2] + ' ' + MON[d[1] - 1] + ' ' + d[0] };
  };
  const text = function (v) { return v == null ? { value: null, nativeValue: null, formattedValue: 'Null' } : { value: v, nativeValue: v, formattedValue: String(v) }; };
  const num = function (v) { return v == null ? { value: null, nativeValue: null, formattedValue: 'Null' } : { value: v, nativeValue: v, formattedValue: v.toLocaleString('en-US', { maximumFractionDigits: 2 }) }; };
  const pct = function (d) { return function (v) { return v == null ? num(null) : { value: v, nativeValue: v, formattedValue: (v * 100).toFixed(d) + '%' }; }; };

  // name, code, channel, status, start, end, discount, usual discount, before, during, after, new customers, activation, cost
  const PROMOS = [
    ['Spring Welcome Offer', 'SPRING26', 'Online', 'Over', '2026-02-15', '2026-02-28', 0.0475, 0.0325, 820e6, 918e6, 874e6, 2821, 0.41, 1.67e6],
    ['Garden Month Saver', 'GARDEN26', 'Stores', 'Over', '2026-02-18', '2026-03-20', 0.05, 0.0375, 540e6, 670e6, 633e6, 4506, 0.52, 2.84e6],
    ['Summer Basket Boost', 'SUMMER26', 'Online', 'Over', '2026-06-01', '2026-08-31', 0.0525, 0.0325, 910e6, 1.21e9, 1.08e9, 9746, 0.47, 16.0e6],
    ['Back-to-School Bundle', 'BTS26', 'Stores', 'Cancelled', '2026-08-20', '2026-09-10', 0.045, 0.0375, 590e6, 620e6, 602e6, 393, 0.22, 1.68e6],
    ['Harvest Weekend', 'HARVEST26', 'Partners', 'Over', '2026-09-15', '2026-10-15', 0.0575, 0.045, 1.32e9, 1.57e9, 1.52e9, 1715, 0.58, 7.67e6],
    ['First Order Bonus', 'FIRST26', 'Online', 'Active', '2026-10-01', '2027-01-31', 0.05, 0.0325, 980e6, 1.19e9, null, 8133, 0.44, 12.5e6],
    ['Bring a Friend', 'FRIEND26', 'Stores', 'Active', '2026-11-01', '2026-12-31', 0.0475, 0.0375, 610e6, 665e6, null, 5286, 0.36, 3.98e6],
    ['Winter Flash Sale', 'FLASH26', 'Partners', 'Cancelled', '2026-11-10', '2026-11-14', 0.06, 0.045, 1.38e9, 1.42e9, 1.39e9, 96, 0.19, 1.17e6],
    ['Year-End Clearance', 'YEAREND26', 'Partners', 'Active', '2026-12-01', '2027-01-15', 0.06, 0.045, 1.41e9, 1.57e9, null, 1866, 0.49, 4.12e6]
  ];
  const STORES = [['Northland', 'Harbor St'], ['Northland', 'Mill Lane'], ['Southvale', 'Bridge Rd'], ['Southvale', 'Old Market'], ['Westmere', 'Station Sq']];
  const SHARE = [0.31, 0.22, 0.19, 0.16, 0.12];

  function promoSet () {
    const rows = [];
    PROMOS.forEach(function (p) {
      let left = [p[8], p[9], p[10], p[11], p[13]];
      STORES.forEach(function (s, i) {
        const last = i === STORES.length - 1;
        const part = [p[8], p[9], p[10], p[11], p[13]].map(function (v, k) {
          if (v == null) return null;
          const x = last ? left[k] : Math.round(v * SHARE[i] * (k === 1 ? 0.97 + rnd() * 0.06 : 1));
          left[k] -= x;
          return x;
        });
        rows.push([text(p[0]), text(p[2]), text(p[3]), day(p[4]), pct(2)(p[6]), num(part[0]), num(part[1]), num(part[2]), pct(1)(part[1] / part[0] - 1),
          num(part[3]), pct(0)(p[12]), num(part[4]), text(s[0]), text(s[1]), text(p[1]), day(p[5]), pct(2)(p[7])]);
      });
    });
    const F = function (name, tile, type, measure) { return { name: name, tile: tile, type: type, measure: !!measure }; };
    return {
      fields: [F('Promotion', 'columns', 'string'), F('Channel', 'columns', 'string'), F('Status', 'columns', 'string'), F('Start Date', 'columns', 'date'),
        F('AVG(Discount)', 'columns', 'float', true), F('SUM(Before)', 'columns', 'float', true), F('SUM(During)', 'columns', 'float', true), F('SUM(After)', 'columns', 'float', true),
        F('AGG(Uplift)', 'columns', 'float', true), F('SUM(New customers)', 'columns', 'int', true), F('AVG(Activation)', 'columns', 'float', true), F('SUM(Cost)', 'columns', 'float', true),
        F('Region', 'levels', 'string'), F('Store', 'levels', 'string'), F('Code', 'extra', 'string'), F('End Date', 'extra', 'date'), F('AVG(Usual discount)', 'extra', 'float', true)],
      rows: rows
    };
  }

  function regionSet () {
    const rows = [];
    ['Northland', 'Southvale', 'Westmere'].forEach(function (r, a) {
      ['Alder', 'Birch', 'Cedar'].forEach(function (c, b) {
        ['Harbor St', 'Mill Lane', 'Bridge Rd', 'Old Market'].forEach(function (s, k) {
          if ((a + b + k) % 5 === 4) return;
          ['2025', '2026'].forEach(function (y) {
            const sales = Math.round(20000 + rnd() * 480000);
            const orders = Math.round(sales / (40 + rnd() * 30));
            const profit = Math.round(sales * (rnd() * 0.4 - 0.12));
            rows.push([text(r), text(y), num(sales), num(orders), num(profit), pct(1)(profit / sales), num(sales / orders), text(c + ' City'), text(s), num(Math.round(rnd() * 90))]);
          });
        });
      });
    });
    const F = function (name, tile, type, measure) { return { name: name, tile: tile, type: type, measure: !!measure }; };
    return {
      fields: [F('Region', 'columns', 'string'), F('Year', 'columns', 'string'), F('SUM(Sales)', 'columns', 'float', true), F('SUM(Orders)', 'columns', 'int', true),
        F('SUM(Profit)', 'columns', 'float', true), F('AGG(Margin)', 'columns', 'float', true), F('AVG(Basket)', 'columns', 'float', true), F('City', 'levels', 'string'),
        F('Store', 'levels', 'string'), F('SUM(Returns)', 'tooltip', 'int', true)],
      rows: rows
    };
  }

  function bigSet () {
    const rows = [];
    for (let i = 1; i <= 3000; i++) rows.push([text('Item ' + i), text(['Tools', 'Toys', 'Books', 'Garden'][i % 4]), num(Math.round(rnd() * 90000)), num(Math.round(rnd() * 400))]);
    return {
      fields: [{ name: 'Item', tile: 'columns', type: 'string' }, { name: 'Category', tile: 'columns', type: 'string' },
        { name: 'SUM(Sales)', tile: 'columns', type: 'float', measure: true }, { name: 'SUM(Quantity)', tile: 'columns', type: 'int', measure: true }],
      rows: rows
    };
  }

  const SETS = { scorecard: promoSet, plain: promoSet, regions: regionSet, big: bigSet, empty: function () { return { fields: [], rows: [] }; } };
  const DS = (SETS[dsName] || promoSet)();

  // The look of the "scorecard" data set: what a dashboard builder would set in the Format dialog.
  const ACCENT = '#EB5A3C';
  const SCORECARD = {
    title: { text: 'Promotion Scorecard', size: 21, weight: 400, color: '#1D2433' },
    explanation: { text: 'click a row to focus every panel on one promotion', size: 15, color: '#6B7489' },
    icon: { size: 19, color: ACCENT },
    rows: { height: 33, text: { size: 14, color: '#1D2433' }, firstWeight: 800, second: { color: '#6B7489' }, emptyColor: '#6B7489' },
    headers: { height: 34, style: { size: 14, color: '#6B7489' }, iconColor: ACCENT },
    totals: { weight: 800, color: '#1D2433' },
    interaction: { hoverColor: ACCENT, selectColor: ACCENT },
    columns: {
      Promotion: { second: { field: 'Code' } },
      Channel: { display: 'marker' },
      Status: { display: 'pill' },
      'Start Date': { label: 'Period', dateFormat: 'd MMM', second: { field: 'End Date', before: ' – ', same: true }, symbol: { field: 'Status', values: 'Cancelled' } },
      'End Date': { dateFormat: 'd MMM' },
      Discount: { label: 'Discount (usual)', total: false, second: { field: 'Usual discount', before: '(', after: ')' } },
      After: { emptyText: 'running' },
      Uplift: { display: 'bar', roll: 'formula', formula: '[During] / [Before] - 1', format: 'custom', fmt: { scale: 'percent', decimals: 1, plusSign: true } },
      Activation: { roll: 'wavg', w: 'New customers' }
    }
  };

  function columnName (f, i) { return RENAME && i === 0 ? 'Calculation_8812' : f.name; }

  ExtMock.install({
    prefix: 'dt',
    settingsKey: 'dataTable1',
    settingsStorageKey: 'dtMockSettings:' + dsName,
    name: 'Mock sheet',
    initialSettings: function () { return dsName === 'scorecard' ? { dataTable1: JSON.stringify(SCORECARD) } : {}; },
    table: function () {
      return {
        columns: DS.fields.map(function (f, i) { return { fieldName: columnName(f, i), fieldId: '[' + columnName(f, i) + ']', dataType: f.type, index: i }; }),
        data: DS.rows.slice().reverse() // like Tableau, last row first
      };
    },
    encodings: function () {
      return DS.fields.map(function (f, i) {
        const name = RENAME && i === 0 ? 'Renamed pill' : f.name;
        return { id: f.tile, type: f.tile === 'tooltip' ? 'tooltip' : 'custom', field: { name: name, id: '[' + name + ']', role: f.measure ? 'measure' : 'dimension' } };
      });
    }
  });
})();
