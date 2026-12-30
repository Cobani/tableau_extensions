'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing the extension in a
 * normal browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage, so the cards and the Format dialog (two
 *   frames) see each other's changes, like they do inside Tableau.
 * - Sample data: ?data=default | members | simple | nodate | difficult | many | renamed
 *     default    four measures with targets, 8 months, two cards with a link row
 *     members    one measure, a KPI dimension on Card, status and target names from fields
 *     simple     three measures and a date, nothing else (compared with the previous month)
 *     nodate     two measures with targets, no date (no trend line)
 *     difficult  nulls, zero target, negatives, huge numbers, long and odd names, future targets
 *     many       70 members (scrolling, note)
 *     renamed    pills renamed in Tableau ("//New name"): field and column names differ
 * - Rows are sent last-to-first, like Tableau does.
 */
(function () {
  const params = new URLSearchParams(location.search);
  const DS_KEY = 'scMockData';
  const MONTHS = ['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01'];

  // name, target name, target, the last 8 months
  const KPIS = [
    ['New Customers', 'expected', 4400, [4210, 4380, 3950, 4120, 3700, 4010, 3730, 3960]],
    ['Online Orders – Click & Collect / Delivery', 'Target', 21500, [19800, 20900, 20700, 21500, 21200, 22100, 21900, 23300]],
    ['Club Members', 'last campaign', 12400, [15900, 16800, 16700, 17400, 17200, 18100, 18000, 19300]],
    ['Orders Above 50 Items', 'Target', 9000, [720, 790, 780, 840, 820, 900, 890, 980]]
  ];
  const wide = MONTHS.map(function (d, i) { return [d].concat(KPIS.map(function (k) { return k[3][i]; }), KPIS.map(function (k) { return k[2]; })); });
  const wideFields = [['date', 'MONTH(Order Date)']].concat(
    KPIS.map(function (k) { return ['values', 'SUM(' + k[0] + ')']; }),
    KPIS.map(function (k, i) { return ['compare', 'SUM(' + ['Expected', 'Target', 'Last Campaign', 'Target Large Orders'][i] + ')']; }));

  const long = [];
  KPIS.forEach(function (k, n) {
    MONTHS.forEach(function (d, i) { long.push([k[0], d, ['On track', 'Normal', 'Critical', 'Critical'][n], k[1], k[3][i], k[2]]); });
  });

  const many = [];
  for (let i = 1; i <= 70; i++) MONTHS.slice(4).forEach(function (d, m) { many.push(['Store ' + i, d, 1000 + (i * 137 + m * 91) % 900, 1400]); });

  const nulls = [];
  MONTHS.concat(['2026-09-01']).forEach(function (d, i) {
    nulls.push(['No value at all', d, null, 10], ['Zero target', d, 5 + i, 0], ['Loss <b>&</b> profit', d, -120 + i * 10, -100], ['constructor', d, 1.234e12 + i * 1e10, 1.2e12],
      ['A very long card title that does not fit on two lines of a narrow card whatever you do', d, i === 8 ? null : 50, 50], ['One date only', d, i === 3 ? 7 : null, null]);
  });

  const DATASETS = {
    default: { fields: wideFields, rows: wide },
    members: {
      fields: [['card', 'KPI'], ['date', 'MONTH(Order Date)'], ['status', 'Status'], ['detail', 'Target Name'], ['values', 'SUM(Actual)'], ['compare', 'SUM(Target)']],
      rows: long
    },
    simple: {
      fields: [['date', 'MONTH(Order Date)'], ['values', 'SUM(Sales)'], ['values', 'SUM(Orders)'], ['values', 'AVG(Return Rate)']],
      rows: MONTHS.map(function (d, i) { return [d, 1105000 + i * 34000 + (i % 3) * 21000, 5200 + i * 60 - (i % 2) * 150, 0.052 - i * 0.002]; })
    },
    nodate: { fields: [['values', 'SUM(Sales)'], ['values', 'SUM(Profit)'], ['compare', 'SUM(Sales Plan)'], ['compare', 'SUM(Profit Plan)']], rows: [[1240000, 98000, 1200000, 140000]] },
    difficult: { fields: [['card', 'KPI'], ['date', 'MONTH(Order Date)'], ['values', 'SUM(Actual)'], ['compare', 'SUM(Target)']], rows: nulls },
    many: { fields: [['card', 'Store'], ['date', 'MONTH(Order Date)'], ['values', 'SUM(Actual)'], ['compare', 'SUM(Target)']], rows: many },
    renamed: { fields: wideFields, rows: wide, rename: true }
  };

  const dsName = params.get('data') || localStorage.getItem(DS_KEY) || 'default';
  const DS = DATASETS[dsName] || DATASETS.default;
  const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function cell (v) {
    if (v == null) return { value: '%null%', nativeValue: null, formattedValue: 'Null' };
    if (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v)) return { value: v + ' 00:00:00', nativeValue: new Date(v + 'T00:00:00Z'), formattedValue: NAMES[Number(v.slice(5, 7)) - 1] + ' ' + v.slice(0, 4) };
    return { value: v, nativeValue: v, formattedValue: typeof v === 'number' ? v.toLocaleString('en-US') : v };
  }

  function buildTable () {
    const columns = DS.fields.map(function (f, i) {
      const n = DS.rename ? 'Calculation_' + (4410 + i) : f[1];
      return { fieldName: n, fieldId: '[' + n + ']', dataType: f[0] === 'date' ? 'date' : /values|compare/.test(f[0]) ? 'float' : 'string', index: i };
    });
    // last-to-first, like Tableau
    return { columns: columns, data: DS.rows.slice().reverse().map(function (r) { return r.map(cell); }) };
  }

  function encodings () {
    return DS.fields.map(function (f) { return f[0] === 'detail' ? { type: 'detail', field: { name: f[1], id: '[' + f[1] + ']' } } : { id: f[0], field: { name: f[1], id: '[' + f[1] + ']' } }; });
  }

  // Shown until something is formatted: two cards with a link row, as an author would set them.
  function initialSettings () {
    if (dsName === 'default') {
      return { statusCards1: JSON.stringify({ cards: {
        'New Customers': { text: 'vs. expected = {Comparison}' },
        'Online Orders – Click & Collect / Delivery': { link: 'on' },
        'Club Members': { text: 'vs. last campaign = {Comparison}' },
        'Orders Above 50 Items': { link: 'on', text: 'vs. Target = {Comparison}' }
      } }) };
    }
    if (dsName === 'members') return { statusCards1: JSON.stringify({ compare: { text: 'vs. {Target Name} = {Comparison}' } }) };
    return {};
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'sc',
    settingsKey: 'statusCards1',
    name: 'Mock sheet',
    table: buildTable,
    encodings: encodings,
    initialSettings: initialSettings
  });
})();
