'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing KPI Card in a normal
 * browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage, so the card and the Format dialog (two frames)
 *   see each other's changes, like they do inside Tableau.
 * - ?data=NAME  data set (see DATASETS below; default "default")
 * - ?rows=N     override the number of daily rows (e.g. 12000 uses the paged reader)
 * - Daily data over about 26 months, so month-to-date, previous month, year-to-date
 *   and the trend line all have data.
 * - Summary data is sent last-to-first, as Tableau does.
 * - ?failInit=N / ?hangInit=N: first N start-up handshakes fail / never answer.
 */
(function () {
  const params = new URLSearchParams(location.search);

  const DATASETS = {
    default: 'One measure and a date',
    negative: 'Values crossing zero',
    flat: 'Flat (all values equal)',
    zeros: 'All zeros',
    nulls: 'Gaps (missing values)',
    nodate: 'No Date tile',
    novalue: 'The measure is NULL, no Date tile',
    tooltip: 'Measures on the Tooltip tile',
    changefield: 'Change fields on the Tooltip tile',
    customtext: 'Texts and a color code on the Detail tile',
    renamed: 'Pill name differs from column name',
    big: '2,500 daily rows (row limit note)'
  };
  const dataName = DATASETS[params.get('data')] ? params.get('data') : 'default';

  let seed = 7;
  function rnd () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  function pad (x) { return (x < 10 ? '0' : '') + x; }
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAY = 864e5;
  const END = Date.UTC(2026, 10, 9);
  const START = Date.UTC(2024, 8, 1); // about 26 months

  const TIP = [['SUM(Orders)', 1800, 150], ['AVG(Basket Size)', 42.5, 4], ['SUM(Returns)', 0, 60],
    ['AGG(Sales vs Plan)', 0.034, 0.05], ['AGG(Sales vs Last Year)', -0.021, 0.04]]; // 0–1 ratios to show in place of the % change

  function spec () {
    const s = {
      measure: { name: 'SUM(Net Sales)', pill: 'SUM(Net Sales)', id: '[m0]' },
      hasDate: true,
      tips: 0,
      days: Math.round((END - START) / DAY) + 1
    };
    if (dataName === 'tooltip') s.tips = 3;
    if (dataName === 'changefield' || dataName === 'customtext') s.tips = 5;
    s.texts = dataName === 'customtext'; // two calculations that return a text
    if (dataName === 'novalue') s.hasDate = false;
    if (dataName === 'nodate') s.hasDate = false;
    if (dataName === 'renamed') s.pill = 'SUM(Revenue)';
    if (dataName === 'big') s.days = 2500;
    if (params.get('rows') && Number(params.get('rows')) > 0) s.days = Math.floor(Number(params.get('rows')));
    return s;
  }

  function value (kind, i, base) {
    const trend = 1 + i * 0.0006;
    const wave = 1 + 0.08 * Math.sin(i / 9);
    const noise = 1 + (rnd() - 0.5) * 0.1;
    if (kind === 'negative') return Math.round((Math.sin(i / 11) * 40000 + (rnd() - 0.5) * 20000) * 100) / 100;
    if (kind === 'flat') return 25000;
    if (kind === 'zeros') return 0;
    return Math.round(base * trend * wave * noise * 100) / 100;
  }

  function buildTable () {
    const s = spec();
    const cols = [];
    let ci = 0;
    if (s.hasDate) cols.push({ fieldName: 'DAY(Order Date)', fieldId: '[snap].[dy]', index: ci++, dataType: 'date' });
    cols.push({ fieldName: s.measure.name, fieldId: s.measure.id, index: ci++, dataType: 'float' });
    for (let t = 0; t < s.tips; t++) cols.push({ fieldName: TIP[t][0], fieldId: '[d' + t + ']', index: ci++, dataType: 'float' });

    if (s.texts) ['AGG(Status)', 'AGG(Status Color)'].forEach(function (n, k) { cols.push({ fieldName: n, fieldId: '[t' + k + ']', index: ci++, dataType: 'string' }); });

    const rows = [];
    if (s.hasDate) {
      const last = dataName === 'big' || params.get('rows') ? END : END;
      for (let i = 0; i < s.days; i++) {
        const t = new Date(last - (s.days - 1 - i) * DAY);
        const iso = t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
        rows.push(makeRow(s, i, { value: iso, nativeValue: iso, formattedValue: MONTHS[t.getUTCMonth()] + ' ' + t.getUTCDate() + ', ' + t.getUTCFullYear() }));
      }
    } else {
      rows.push(makeRow(s, 0, null));
    }
    rows.reverse(); // Tableau sends summary data last-to-first
    return { name: 'Summary', columns: cols, data: rows, totalRowCount: rows.length, isSummaryData: true };
  }

  function cell (v, digits) {
    if (v == null) return { value: null, nativeValue: null, formattedValue: 'Null' };
    return { value: v, nativeValue: v, formattedValue: String(Math.round(v * digits) / digits) };
  }

  function makeRow (s, i, dateCell) {
    const row = [];
    if (dateCell) row.push(dateCell);
    let v = value(dataName, i, 31000);
    if (dataName === 'nulls' && (i % 7 === 3 || (i > 600 && i < 615) || i > s.days - 4)) v = null;
    if (dataName === 'novalue') v = null;
    row.push(cell(v, 100));
    for (let t = 0; t < s.tips; t++) {
      const m = TIP[t];
      row.push(cell(Math.round((m[1] + (rnd() - 0.5) * 2 * m[2]) * (t < 3 ? 100 : 1e4)) / (t < 3 ? 100 : 1e4), t < 3 ? 100 : 1e4));
    }
    if (s.texts) {
      const good = row[row.length - 2].value >= 0; // Sales vs Plan
      [good ? 'On track' : 'Behind', good ? '#2E9E6A' : '#E35263'].forEach(function (t) { row.push({ value: t, nativeValue: t, formattedValue: t }); });
    }
    return row;
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'kc',
    settingsKey: 'kpiCard',
    name: 'KPI (mock)',
    table: function () { return buildTable(); },
    encodings: function () {
      const s = spec();
      const enc = [{ id: 'value', field: { id: s.measure.id, name: s.pill } }];
      if (s.hasDate) enc.push({ id: 'date', field: { id: '[snap].[dy]', name: 'DAY(Order Date)' } });
      // Tableau's own Tooltip tile: built-in encodings come with a type.
      for (let t = 0; t < s.tips; t++) enc.push({ id: 'tooltip', type: 'tooltip', field: { id: '[d' + t + ']', name: TIP[t][0], role: 'measure' } });
      if (s.texts) ['AGG(Status)', 'AGG(Status Color)'].forEach(function (n, k) { enc.push({ id: 'detail', type: 'detail', field: { id: '[t' + k + ']', name: n, role: 'measure' } }); });
      return enc;
    },
    dataDelay: 60, // ms, like a round trip to Tableau
    initDelay: 30,
    notifySelf: false, // the frame that saved already has the settings
    dialogUrl: function (url) { return url + '?mock'; }
  });
})();
