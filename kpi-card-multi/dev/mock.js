'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing KPI Card Multi in a
 * normal browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage, so the cards and the Format dialog (two
 *   frames) see each other's changes, like they do inside Tableau.
 * - ?n=6     number of measures on the Measures tile (1–12)
 * - ?days=60 days of daily data
 * - ?empty=1  the second measure is NULL on every date
 * - Summary data is sent last-to-first, as Tableau does.
 * - "Reverse pill order" in the preview reorders the Measures tile (same data columns).
 */
(function () {
  var params = new URLSearchParams(location.search);

  var seed = 11;
  function rnd () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

  var MEASURES = [
    ['SUM(Total Stock Value)', 3.03e9, 0.004],
    ['AVG(Avg Order Value)', 5484, 0.01],
    ['AVG(Avg Basket Size)', 20262, 0.01],
    ['AVG(Avg Spend per Shopper)', 6369, 0.01],
    ['SUM(Net Stock Change)', -1.18e7, 0.6],
    ['AVG(Total Shipping Cost)', 0.0237, 0.02],
    ['AVG(Packaging Cost)', 0.0325, 0.03],
    ['SUM(Gross Margin)', 85410, 0.2],
    ['SUM(Discounts Given)', 177400, 0.3],
    ['SUM(Total Shoppers)', 467789, 0.002],
    ['SUM(Total Orders)', 551612, 0.002],
    ['SUM(New Orders)', 1093, 0.4]
  ];

  var n = Math.max(1, Math.min(12, Number(params.get('n')) || 6));
  var days = Math.max(2, Number(params.get('days')) || 60);
  var meas = MEASURES.slice(0, n);
  // Tooltip tile measures: ?details=N (default 2, max 5; the last two are ratios to show in place of the % change). Net Revenue swings around zero for +/− colors.
  var DETAILS = [['SUM(Net Revenue)', 0, 4e6], ['AVG(Cost of Goods)', 0.031, 0.002], ['SUM(Active Shoppers)', 312000, 900],
    ['AGG(Stock vs Plan)', 0.034, 0.05], ['AGG(Order Value vs Last Year)', -0.021, 0.04]];
  var nd = Math.max(0, Math.min(5, params.has('details') ? Number(params.get('details')) : 2));
  var dets = DETAILS.slice(0, nd);

  function pad (x) { return (x < 10 ? '0' : '') + x; }
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function buildTable () {
    var end = Date.UTC(2026, 10, 1);
    var cols = [{ fieldName: 'DAY(Snapshot Date)', fieldId: '[snap].[dy]', index: 0, dataType: 'date' }];
    meas.forEach(function (m, i) { cols.push({ fieldName: m[0], fieldId: '[m' + i + ']', index: i + 1, dataType: 'float' }); });
    dets.forEach(function (m, i) { cols.push({ fieldName: m[0], fieldId: '[d' + i + ']', index: meas.length + 1 + i, dataType: 'float' }); });
    var level = meas.map(function (m) { return m[1]; });
    var rows = [];
    for (var d = days - 1; d >= 0; d--) {
      var t = new Date(end - d * 864e5);
      var iso = t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
      var row = [{ value: iso, nativeValue: iso, formattedValue: MONTHS[t.getUTCMonth()] + ' ' + t.getUTCDate() + ', ' + t.getUTCFullYear() }];
      meas.forEach(function (m, i) {
        level[i] = level[i] * (1 + (rnd() - 0.5) * m[2] * 0.3);
        if (i === 1 && params.get('empty') === '1') { row.push({ value: null, nativeValue: null, formattedValue: 'Null' }); return; }
        row.push({ value: level[i], nativeValue: level[i], formattedValue: String(Math.round(level[i] * 100) / 100) });
      });
      dets.forEach(function (m) {
        var v = m[1] + (rnd() - 0.5) * 2 * m[2];
        row.push({ value: v, nativeValue: v, formattedValue: String(Math.round(v * 10000) / 10000) });
      });
      rows.push(row);
    }
    rows.reverse(); // Tableau sends summary data last-to-first
    return { name: 'Summary', columns: cols, data: rows, totalRowCount: rows.length, isSummaryData: true };
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'kcm',
    settingsKey: 'kpiCardMulti1',
    name: 'KPI Row (mock)',
    table: function () { return buildTable(); },
    encodings: function () {
      var enc = meas.map(function (m, i) { return { id: 'value', field: { id: '[m' + i + ']', name: m[0] } }; });
      if (localStorage.getItem('kcmMockReverse') === '1') enc.reverse(); // pills reordered on the tile, same columns
      enc.push({ id: 'date', field: { id: '[snap].[dy]', name: 'DAY(Snapshot Date)' } });
      // Tableau's own Tooltip tile: built-in encodings come with a type.
      dets.forEach(function (m, i) { enc.push({ id: 'tooltip', type: 'tooltip', field: { id: '[d' + i + ']', name: m[0], role: 'measure' } }); });
      return enc;
    },
    dataDelay: 60, // ms, like a round trip to Tableau
    initDelay: 30,
    notifySelf: false, // the frame that saved already has the settings
    dialogUrl: function (url) { return url + '?mock'; }
  });
})();
