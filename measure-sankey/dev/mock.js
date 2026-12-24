'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing the extension in a
 * normal browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage, so the chart and the Format dialog (two
 *   frames) see each other's changes, like they do inside Tableau. With nothing
 *   saved yet, most data sets start with sample levels (initialSettings).
 * - Sample data (made up): ?data=default | start | budget | transfers | longnames | auto | pills | negative | big | nonames
 * - Like Tableau, Measure Names / Measure Values arrive as one row per measure, last row first.
 */
(function () {
  var params = new URLSearchParams(location.search);

  var INCOME = [['Online sales', 5200000], ['Store sales', 3400000], ['Wholesale sales', 1400000], ['Total revenue', 10000000],
    ['Cost of goods', 5600000], ['Gross profit', 4400000], ['Staff', 1650000], ['Rent', 720000], ['Marketing', 480000], ['Net profit', 1550000]];
  var pick = function (level) { return { level: level, source: 'pick', from: Array.prototype.slice.call(arguments, 1) }; };
  var INCOME_LEVELS = {
    'Online sales': { level: 1 }, 'Store sales': { level: 1 }, 'Wholesale sales': { level: 1 }, 'Total revenue': { level: 2 },
    'Gross profit': { level: 3 }, 'Cost of goods': { level: 3 },
    'Net profit': pick(4, 'Gross profit'), Staff: pick(4, 'Gross profit'), Rent: pick(4, 'Gross profit'), Marketing: pick(4, 'Gross profit')
  };
  var TRANSFERS = [['Aster', 212e6], ['Brio', 131e6], ['Cora', 84.6e6], ['Dune', 52.3e6], ['Others', 97e6], ['Current account', 274e6], ['Savings', 188e6], ['Other customers', 161e6],
    ['Still there', 806e6], ['Back to current account', 197e6], ['Moved away', 121e6], ['Spent', 75.9e6]];
  // the look of presets/Sources-and-uses.json
  var SOURCES_LOOK = {
    title: { show: false }, explanation: { show: false }, headers: { show: false }, levels: [{}, { color: '#28313F' }], nodes: { gap: 7, width: 13 },
    numbers: { significant: true }, links: { color: 'outer', opacity: 35 }, legend: { show: true, position: 'top', size: 14 },
    labels: { side: 'outside', lines: 'one', percentDecimals: '0', maxWidth: 240, size: 14, weight: 400, color: '#263244', levels: { 2: { side: 'above', value: 'no', weight: 700 }, 3: { lines: 'two', percent: 'yes' } } }
  };
  var BUDGET = [['Salary', 5200], ['Bonus', 900], ['Rent received', 1400], ['Dividends', 350], ['Side work', 650], ['Housing', 3100], ['Food', 1500], ['Travel', 900], ['Fun', 1300]];
  var INCOME_CFG = {
    title: { text: 'Where the money goes' },
    names: { 1: 'Channels', 2: 'Revenue', 3: 'Margin', 4: 'Result' },
    order: ['Online sales', 'Store sales', 'Wholesale sales', 'Total revenue', 'Gross profit', 'Cost of goods', 'Net profit', 'Staff', 'Rent', 'Marketing'],
    measures: INCOME_LEVELS
  };

  function big () {
    var m = []; var cfg = {};
    for (var i = 0; i < 40; i++) { var n = 'Measure ' + (i + 1); m.push([n, 20000 + (i * 7919) % 90000]); cfg[n] = { level: 1 + i % 6 }; }
    return { measures: m, cfg: { measures: cfg } };
  }

  var DATASETS = {
    default: { measures: INCOME, cfg: INCOME_CFG },
    start: { measures: INCOME },
    budget: {
      measures: BUDGET,
      cfg: {
        title: { text: 'Household budget' }, names: { 1: 'Income', 3: 'Spending' }, middle: [{ id: 'middle:1', name: 'Total', value: 'larger' }],
        measures: BUDGET.reduce(function (o, m, i) { o[m[0]] = { level: i < 5 ? 1 : 3 }; return o; }, { 'middle:1': { level: 2, label: 'Total income' } })
      }
    },
    transfers: {
      measures: TRANSFERS,
      cfg: Object.assign({
        middle: [{ id: 'middle:1', name: 'Total', value: 'larger' }],
        groups: [{ id: 'g1', name: 'New — from outside', color: '#2B9D7E' }, { id: 'g2', name: 'Own accounts', color: '#E0AE3E' }, { id: 'g3', name: 'From other customers', color: '#5665BB' }],
        measures: TRANSFERS.reduce(function (o, m, i) {
          o[m[0]] = i < 8 ? { level: 1, group: i < 5 ? 'g1' : i < 7 ? 'g2' : 'g3' } : { level: 3, ownColor: true, color: ['#2B9D7E', '#E0AE3E', '#C9504A', '#8F94A3'][i - 8] };
          return o;
        }, { 'middle:1': { level: 2, label: 'Campaign balances' } })
      }, SOURCES_LOOK)
    },
    longnames: {
      measures: [['Money transferred in from accounts at other institutions', 212e6], ['Existing customers moving their current account balance', 174e6], ['Referrals', 61e6], ['Interdepartmental_reallocation_of_savings', 58e6], ['Gift cards and vouchers', 40e6],
        ['Still in the promotional savings product after three months', 390e6], ['Moved back to the current account', 98e6], ['Paid out', 57e6]],
      cfg: Object.assign({
        middle: [{ id: 'middle:1', name: 'Total', value: 'larger' }],
        measures: {
          'middle:1': { level: 2, label: 'Balances collected during the whole campaign' }, 'Money transferred in from accounts at other institutions': { level: 1 }, 'Existing customers moving their current account balance': { level: 1 },
          Referrals: { level: 1 }, Interdepartmental_reallocation_of_savings: { level: 1 }, 'Gift cards and vouchers': { level: 1 },
          'Still in the promotional savings product after three months': { level: 3 }, 'Moved back to the current account': { level: 3 }, 'Paid out': { level: 3 }
        }
      }, SOURCES_LOOK)
    },
    auto: {
      measures: [['Card', 48000], ['Wallet', 27000], ['Bank transfer', 25000], ['Northland', 52000], ['Southland', 30000], ['Midland', 18000], ['Delivered', 83000], ['Returned', 9000]],
      cfg: {
        title: { text: 'Payments by region' }, names: { 1: 'Paid with', 2: 'Region', 3: 'Outcome' },
        measures: { Card: { level: 1 }, Wallet: { level: 1 }, 'Bank transfer': { level: 1 }, Northland: { level: 2 }, Southland: { level: 2 }, Midland: { level: 2 }, Delivered: { level: 3 }, Returned: { level: 3 } }
      }
    },
    pills: { measures: [['SUM(Visits)', 9000], ['SUM(Orders)', 2400], ['SUM(No order)', 6600], ['SUM(Paid)', 2100], ['SUM(Cancelled)', 300]], wide: true,
      cfg: { measures: { 'SUM(Visits)': { level: 1 }, 'SUM(Orders)': { level: 2 }, 'SUM(No order)': { level: 2 }, 'SUM(Paid)': pick(3, 'SUM(Orders)'), 'SUM(Cancelled)': pick(3, 'SUM(Orders)') } } },
    negative: { measures: INCOME.map(function (m) { return [m[0], ['Cost of goods', 'Staff', 'Rent', 'Marketing'].indexOf(m[0]) >= 0 ? -m[1] : m[1]]; }).concat([['Refunds', 0], ['Tips', 40000]]),
      cfg: { data: { negatives: 'size' }, names: INCOME_CFG.names, order: INCOME_CFG.order, measures: Object.assign({ Refunds: { level: 1 } }, INCOME_LEVELS) } },
    big: big(),
    nonames: { measures: INCOME, noNames: true }
  };
  // the Format dialog's address has no ?data: it uses the chart's last one
  if (params.get('data')) localStorage.setItem('msMockData', params.get('data'));
  var DNAME = params.get('data') || localStorage.getItem('msMockData') || 'default';
  var DS = DATASETS[DNAME] || DATASETS.default;

  function cell (v) { return v == null ? { value: null, nativeValue: null, formattedValue: '%null%' } : { value: v, nativeValue: v, formattedValue: typeof v === 'number' ? v.toLocaleString('en-US') : v }; }

  function buildTable () {
    if (DS.wide) {
      return {
        columns: DS.measures.map(function (m, i) { return { fieldName: m[0], fieldId: '[' + m[0] + ']', dataType: 'float', index: i }; }),
        data: [DS.measures.map(function (m) { return cell(m[1]); })]
      };
    }
    var cols = [{ fieldName: 'Measure Values', fieldId: '[Multiple Values]', dataType: 'float', index: 0 }];
    if (!DS.noNames) cols.push({ fieldName: 'Measure Names', fieldId: '[:Measure Names]', dataType: 'string', index: 1 });
    return { columns: cols, data: DS.measures.map(function (m) { return DS.noNames ? [cell(m[1])] : [cell(m[1]), cell(m[0])]; }).reverse() };
  }

  function encodings () {
    if (DS.wide) return DS.measures.map(function (m) { return { id: 'values', type: 'custom', field: { name: m[0], id: '[' + m[0] + ']', role: 'measure' } }; });
    var out = [{ id: 'values', type: 'custom', field: { name: 'Measure Values', id: '[Multiple Values]', role: 'measure' } }];
    if (!DS.noNames) out.push({ id: 'names', type: 'custom', field: { name: 'Measure Names', id: '[:Measure Names]', role: 'dimension' } });
    return out;
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'ms',
    settingsKey: 'measureSankey1',
    name: 'Mock sheet',
    settingsStorageKey: 'msMockSettings:' + DNAME,
    table: buildTable,
    encodings: encodings,
    parameters: [],
    initialSettings: function () { return DS.cfg ? { measureSankey1: JSON.stringify(DS.cfg) } : {}; }
  });
})();
