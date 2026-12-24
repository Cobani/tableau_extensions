'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing the extension in a
 * normal browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage, so the chart and the Format dialog (two
 *   frames) see each other's changes, like they do inside Tableau.
 * - Sample data: ?data=default | members | two | difficult | big | renamed
 *     default    9 campaigns: measures Before, During, After (some have no After yet)
 *     members    one measure, a Period dimension on Dots, customers on Weight
 *     two        two measures, two dimensions on Rows
 *     difficult  negatives, zeros, nulls, equal values, one value only
 *     big        1,200 rows (row note, scrolling)
 *     renamed    pills renamed in Tableau ("//New name"): field and column names differ
 * - Rows are sent last-to-first, like Tableau does.
 */
(function () {
  const params = new URLSearchParams(location.search);
  const DS_KEY = 'dpMockData';

  // campaign, before, during, after, customers
  const CAMPAIGNS = [
    ['Spring Loyalty Weeks', 18.2, 20.1, 18.9, 5200], ['Monthly Club Offer', 16.4, 19.8, 18.1, 8100], ['Summer Basket Boost', 19.0, 22.6, 20.2, 9400],
    ['Back-to-School Deals', 16.7, 17.4, 16.8, 3900], ['Long Weekend Picnic Specials', 9.7, 9.9, 9.8, 1200], ['App Switch Bonus', 18.8, 25.7, null, 11800],
    ['Refer & Save', 16.9, 18.2, null, 4300], ['Winter Flash Sale', 9.5, 9.8, 9.6, 900], ['Year-End Booster', 9.7, 10.3, null, 1500]
  ];
  const MEASURES = ['AVG(Before)', 'AVG(During)', 'AVG(After)'];

  function big () {
    const rows = [];
    let seed = 7;
    const rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 1; i <= 1200; i++) {
      const b = 800 + rnd() * 2400;
      rows.push(['Store ' + String(i).padStart(4, '0'), Math.round(b), Math.round(b * (0.85 + rnd() * 0.5)), Math.round(b * (0.9 + rnd() * 0.3))]);
    }
    return rows;
  }

  const members = [];
  CAMPAIGNS.forEach(function (c) {
    ['Before', 'During', 'After'].forEach(function (p, k) { if (c[k + 1] != null) members.push([c[0], p, c[k + 1], c[4]]); });
  });

  // fields: [tile, pill name]; the columns come in the same order
  const three = [['category', 'Campaign']].concat(MEASURES.map(function (n) { return ['values', n]; }));
  const DATASETS = {
    default: { fields: three, rows: CAMPAIGNS.map(function (c) { return c.slice(0, 4); }) },
    members: { fields: [['category', 'Campaign'], ['series', 'Period'], ['values', 'AGG(Purchases per Customer)'], ['weight', 'SUM(Customers)']], rows: members },
    two: {
      fields: [['category', 'Region'], ['category', 'Store'], ['values', 'SUM(Last Year)'], ['values', 'SUM(This Year)']],
      rows: [['Northland', 'Harbor St', 1105000, 1240000], ['Northland', 'Maple Ave', 1010000, 980000], ['Southport', 'Old Town', 1250000, 1410000],
        ['Southport', 'Riverside', 700000, 610000], ['Southport', 'Hilltop', 790000, 875000]]
    },
    difficult: {
      fields: three,
      rows: [['Harbor St', -12, 4, 9], ['Maple Ave', 0, 6, 3], ['Old Town', 5, 5, 5], ['Riverside', null, 8, null], ['Hilltop', null, null, null],
        ['Station Sq', -3, -9, -4], ['constructor', 7, 2, 0], ['<b>Market</b> & Hall', 1, 2, 3]]
    },
    big: { fields: [['category', 'Store']].concat(three.slice(1)), rows: big() },
    renamed: { fields: three, rows: CAMPAIGNS.map(function (c) { return c.slice(0, 4); }), rename: true }
  };

  const dsName = params.get('data') || localStorage.getItem(DS_KEY) || 'default';
  const DS = DATASETS[dsName] || DATASETS.default;

  function cell (v) {
    if (v == null) return { value: '%null%', nativeValue: null, formattedValue: 'Null' };
    return { value: v, nativeValue: v, formattedValue: typeof v === 'number' ? v.toLocaleString('en-US') : String(v) };
  }

  function isDim (f) { return f[0] === 'category' || f[0] === 'series'; }

  function buildTable () {
    const columns = DS.fields.map(function (f, i) {
      const n = DS.rename ? 'Calculation_' + (4410 + i) : f[1];
      return { fieldName: n, fieldId: '[' + n + ']', dataType: isDim(f) ? 'string' : 'float', index: i };
    });
    // last-to-first, like Tableau
    return { columns: columns, data: DS.rows.slice().reverse().map(function (r) { return r.map(cell); }) };
  }

  function encodings () {
    return DS.fields.map(function (f) { return { id: f[0], field: { name: f[1], id: '[' + f[1] + ']' } }; });
  }

  // Shown until something is formatted: a title, and a headline text for the campaigns that have ended.
  function initialSettings () {
    if (dsName !== 'default' && dsName !== 'members') return {};
    return {
      dotPlot1: JSON.stringify({
        title: { text: 'Purchases per Customer' },
        explanation: { text: 'all stores, per month' },
        headline: { items: { After: { label: 'After vs before (finished)', base: 'Before' } } }
      })
    };
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'dp',
    settingsKey: 'dotPlot1',
    name: 'Mock sheet',
    table: buildTable,
    encodings: encodings,
    initialSettings: initialSettings
  });
})();
