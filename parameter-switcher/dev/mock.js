'use strict';

/**
 * Stand-in for the Tableau Extensions API, for previewing Parameter Switcher in a normal
 * browser (dev/preview.html). Loaded only when the page URL has ?mock.
 *
 * - Settings live in localStorage (one set per data set), so the control and the Format dialog
 *   (two frames) see each other's changes, like they do inside Tableau.
 * - ?data=NAME  data set (see DATASETS below; default "default"). Each one starts with its own
 *   parameter and style already chosen, until you save something in the Format dialog.
 * - ?data=aliased: an integer list parameter with aliases ("Display as"); like Tableau in the
 *   Tableau, its changeValueAsync accepts only the alias ("Upside") and refuses the raw value
 *   ("2") with Tableau's "bad value: value-string" error.
 * - ?rejectChange  parameter.changeValueAsync rejects, to see the control revert with a message.
 * - changeValueAsync updates the parameter's current value and fires ParameterChanged;
 *   mockSetParameter(name, value) does the same from "elsewhere" (a button in the preview).
 * - Summary data is sent last-to-first, as Tableau does. Only the "options" and "many" sets have a
 *   field on the Options tile; the others have no fields at all (empty summary data).
 * - ?failInit=N / ?hangInit=N: first N start-up handshakes fail / never answer.
 */
(function () {
  const params = new URLSearchParams(location.search);

  const DATASETS = {
    default: 'Metric (list of 4, tabs)',
    period: 'Period (list of 5, pills)',
    toggle: 'Show targets (2 values, toggle)',
    range: 'Top N (range 5-50 step 5, stepper)',
    options: 'Region (all values, 14 on the Options tile)',
    many: 'Region (40 on the Options tile)',
    aliased: 'Scenario (integer list with aliases)',
    none: 'No parameter chosen'
  };
  const dataName = DATASETS[params.get('data')] ? params.get('data') : 'default';
  const SET_KEY = 'psMockSettings:' + dataName;
  const REJECT = params.has('rejectChange');

  // ---- Parameters ----------------------------------------------------------
  function dv (value) { return { value: value, formattedValue: String(value) }; }
  function listDef (name, values, current, dataType) {
    return { name: name, dataType: dataType || 'string', current: current, type: 'list', values: values };
  }
  const NAMES14 = ['Northland', 'Harbor Bay', 'Eastfield', 'Westmoor', 'Southgate', 'Riverside', 'Lakeshore', 'Highland',
    'Valleyview', 'Stonebridge', 'Pinecrest', 'Maple Ridge', 'Cedar Point', 'Sunnydale'];
  const PRE = ['North', 'East', 'West', 'South', 'River', 'Lake', 'Hill', 'Oak', 'Pine', 'Stone'];
  const SUF = ['field', 'port', 'dale', 'brook'];
  const NAMES40 = [];
  PRE.forEach(function (a) { SUF.forEach(function (b) { NAMES40.push(a + b); }); });
  const REGIONS = dataName === 'many' ? NAMES40 : NAMES14;

  const DEFS = [
    listDef('Metric', ['Revenue', 'Orders', 'Units', 'Margin'], 'Revenue'),
    listDef('Period', ['Day', 'Week', 'Month', 'Quarter', 'Year'], 'Month'),
    listDef('Show targets', ['Yes', 'No'], 'Yes'),
    { name: 'Top N', dataType: 'int', current: 10, type: 'range', min: 5, max: 50, step: 5 },
    { name: 'Region', dataType: 'string', current: REGIONS[0], type: 'all' },
    { name: 'Scenario', dataType: 'int', current: 1, type: 'list', values: [1, 2, 3], aliases: { 1: 'Base', 2: 'Upside', 3: 'Downside' } }
  ];

  function makeParameter (d) {
    const handlers = [];
    const p = {
      name: d.name,
      id: '[Parameters].[' + d.name + ']',
      dataType: d.dataType,
      currentValue: d.aliases ? { value: d.current, formattedValue: d.aliases[d.current] } : dv(d.current),
      allowableValues: d.type === 'list'
        ? { type: 'list', allowableValues: d.values.map(function (v) { return d.aliases ? { value: v, formattedValue: d.aliases[v] } : dv(v); }) }
        : d.type === 'range'
          ? { type: 'range', minValue: dv(d.min), maxValue: dv(d.max), stepSize: d.step }
          : { type: 'all' },
      addEventListener: function (t, h) { if (t === 'parameter-changed') handlers.push(h); return function () {}; },
      _set: function (v) {
        p.currentValue = d.aliases ? { value: v, formattedValue: d.aliases[v] } : dv(v);
        handlers.slice().forEach(function (h) { h({ getParameterAsync: function () { return Promise.resolve(p); } }); });
      },
      changeValueAsync: function (v) {
        console.log('mock changeValueAsync', d.name, JSON.stringify(v));
        return new Promise(function (resolve, reject) {
          setTimeout(function () {
            if (REJECT) { reject(new Error('mock: Tableau rejected the value (?rejectChange)')); return; }
            if (d.aliases) {
              const k = Object.keys(d.aliases).find(function (x) { return d.aliases[x] === v; });
              if (k === undefined) {
                reject(new Error("mock: Error in parameters for command 'set-parameter-value' bad value: value-string (" + JSON.stringify(v) + ')'));
                return;
              }
              v = Number(k);
            }
            p._set(v);
            resolve(p.currentValue);
          }, 40);
        });
      }
    };
    return p;
  }
  const PARAMETERS = DEFS.map(makeParameter);
  window.mockParameters = PARAMETERS; // for tests and the preview
  window.mockSetParameter = function (name, value) {
    const p = PARAMETERS.find(function (x) { return x.name === name; });
    if (p) p._set(value);
  };

  /** What each data set starts with: the parameter and the style (until the Format dialog saves something). */
  const SEEDS = {
    default: { parameter: { name: 'Metric' }, control: { style: 'tabs' } },
    period: { parameter: { name: 'Period' }, control: { style: 'pills' } },
    toggle: { parameter: { name: 'Show targets' }, control: { style: 'toggle' } },
    range: { parameter: { name: 'Top N' }, control: { style: 'stepper' } },
    options: { parameter: { name: 'Region' }, control: { style: 'tabs' } },
    many: { parameter: { name: 'Region' }, control: { style: 'tabs' } },
    aliased: { parameter: { name: 'Scenario' }, control: { style: 'tabs' } },
    none: {}
  };

  // ---- Summary data: empty, or one Region dimension -----------------------------
  const hasOptions = dataName === 'options' || dataName === 'many';

  function buildTable () {
    if (!hasOptions) return { name: 'Summary', columns: [], data: [], totalRowCount: 0, isSummaryData: true };
    const rows = REGIONS.map(function (r) { return [{ value: r, nativeValue: r, formattedValue: r }]; });
    rows.reverse(); // Tableau sends summary data last-to-first
    return {
      name: 'Summary',
      columns: [{ fieldName: 'Region', fieldId: '[snap].[none:Region:nk]', index: 0, dataType: 'string' }],
      data: rows, totalRowCount: rows.length, isSummaryData: true
    };
  }

  // The Tableau stand-in itself (settings, dialog, summary data, events): shared/dev/mock-tableau.js.
  ExtMock.install({
    prefix: 'ps',
    settingsKey: 'parameterSwitcher1',
    name: 'Switcher (mock)',
    table: function () { return buildTable(); },
    encodings: function () {
      return hasOptions ? [{ id: 'options', field: { id: '[snap].[none:Region:nk]', name: 'Region' } }] : [];
    },
    parameters: function () { return PARAMETERS.slice(); },
    settingsStorageKey: SET_KEY, // each data set keeps its own settings
    // Nothing saved yet: this data set's starting point, stored as the workbook would.
    initialSettings: function () { return { parameterSwitcher1: JSON.stringify(SEEDS[dataName] || {}) }; },
    dataDelay: 40, // ms, like a round trip to Tableau
    initDelay: 30,
    notifySelf: false, // the frame that saved already has the settings
    dialogUrl: function (url) { return url + '?mock&data=' + dataName; }
  });
})();
