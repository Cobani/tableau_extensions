'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing the extension in a
 * normal browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage, so the chart and the Format dialog (two
 *   frames) see each other's changes, like they do inside Tableau.
 * - Sample data: ?data=default | dimension | odd | two | big | renamed
 *     default    one measure per stage (Visits → Product views → Add to basket → Checkout → Orders)
 *     dimension  Stage dimension (6 members) + Value measure
 *     odd        a stage bigger than the one before, a zero and a missing value
 *     two        two stages
 *     big        Stage dimension with 1,200 members (row limit note, 12 stages drawn)
 *     renamed    like default, with the first and second pill renamed (Marks card name differs from the data column)
 * - Rows are sent last-to-first, like Tableau does.
 */
(function () {
  var params = new URLSearchParams(location.search);
  var DS_KEY = 'fnMockData';

  function m (name) { return { name: name, id: '[' + name + ']' }; }

  // Made-up web shop funnel
  var STAGES = [
    ['SUM(Visits)', 48200], ['SUM(Product views)', 31400], ['SUM(Add to basket)', 9650], ['SUM(Checkout)', 4120], ['SUM(Orders)', 2380]
  ];

  var BIG = [];
  for (var i = 0; i < 1200; i++) BIG.push(['Step ' + (i + 1), Math.round(90000 / (1 + i * 0.35))]);

  var DATASETS = {
    'default': { measures: STAGES },
    renamed: { measures: STAGES, rename: true },
    two: { measures: STAGES.slice(0, 2) },
    odd: { measures: [['SUM(Visits)', 20000], ['SUM(Sign-ups)', 3200], ['SUM(Trial starts)', 4100], ['SUM(Paid plans)', 0], ['SUM(Renewals)', null]] },
    dimension: { dim: 'Funnel step', value: 'SUM(Customers)', members: [['Visited site', 48200], ['Viewed a product', 31400], ['Added to basket', 9650], ['Started checkout', 4120], ['Paid', 2380], ['Reordered', 610]] },
    big: { dim: 'Funnel step', value: 'SUM(Customers)', members: BIG }
  };

  var dsName = params.get('data') || localStorage.getItem(DS_KEY) || 'default';
  var DS = DATASETS[dsName] || DATASETS['default'];

  // Renamed pills: name on the Marks card → column name in the data
  function pillName (name, i) { return (DS.rename || /[?&]rename\b/.test(location.search)) && i === 0 ? 'Visits (renamed)' : name; }
  function colName (name, i) { return (DS.rename || /[?&]rename\b/.test(location.search)) && i === 0 ? 'Calculation_4410' : name; }

  function cell (v, fmt) {
    return { value: v, nativeValue: v, formattedValue: fmt != null ? fmt : (typeof v === 'number' ? v.toLocaleString('en-US') : v == null ? 'Null' : String(v)) };
  }

  function buildTable () {
    var columns = [];
    var data = [];
    if (DS.dim) {
      columns.push({ fieldName: DS.dim, fieldId: '[' + DS.dim + ']', dataType: 'string', index: 0 });
      columns.push({ fieldName: DS.value, fieldId: '[' + DS.value + ']', dataType: 'float', index: 1 });
      // Tableau sends the rows last-to-first
      DS.members.slice().reverse().forEach(function (mm) { data.push([cell(mm[0]), cell(mm[1])]); });
    } else {
      DS.measures.forEach(function (ms, j) {
        var n = colName(ms[0], j);
        columns.push({ fieldName: n, fieldId: '[' + n + ']', dataType: 'float', index: j });
      });
      data.push(DS.measures.map(function (ms) { return cell(ms[1]); }));
    }
    return { columns: columns, data: data };
  }

  function encodings () {
    if (DS.dim) return [{ id: 'stage', field: m(DS.dim) }, { id: 'value', field: m(DS.value) }];
    return DS.measures.map(function (ms, j) { return { id: 'steps', field: m(pillName(ms[0], j)) }; });
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'fn',
    settingsKey: 'funnel1',
    name: 'Mock sheet',
    table: buildTable,
    encodings: encodings
  });
})();
