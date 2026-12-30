'use strict';

/**
 * ExtMock — the one stand-in for the Tableau Extensions API that every extension's dev preview
 * uses (dev only: shared/boot.js loads it, then <slug>/dev/mock.js, only when the URL has ?mock).
 *
 * Each extension's dev/mock.js keeps only what is its own: the sample data sets, the summary
 * table they produce and the pills on the Marks card. It then calls
 *
 *   ExtMock.install({
 *     prefix: 'kc',                     // localStorage keys kcMockSettings / kcMockPayload and the
 *                                       // preview messages kc-open-dialog, kc-close-dialog,
 *                                       // kc-dialog-closed, kc-configure (dev/preview.html uses them)
 *     settingsKey: 'kpiCard',           // the extension's settings key (for ?cfg=, below)
 *     name: 'KPI (mock)',               // worksheet name
 *     table: function (opts) { … },     // → { columns, data } summary data, rows last-to-first like
 *                                       //   Tableau; opts = the reader's options (columnsToIncludeById)
 *     encodings: function () { … },     // → Marks card encodings, or spec: function () → whole spec
 *     parameters: [ … ],                // optional: getParametersAsync (sample ones are added, see sampleParameters)
 *     dataDelay: 60, initDelay: 30,     // optional: ms before summary data / the handshake answer
 *     dialogUrl: function (url) { … },  // optional: URL the preview opens for the Format dialog
 *     notifySelf: true,                 // optional: a save also tells the frame that saved
 *     settingsStorageKey: 'lcMockSettings:' + name,  // optional: other localStorage key for settings
 *     initialSettings: function () {},  // optional: settings before anything was saved
 *     worksheet: { … },                 // optional: extra / replacement worksheet methods
 *     extensions: { … },                // optional: extra tableau.extensions members
 *     tableau: { … }                    // optional: extra top-level tableau members (enums)
 *   });
 *
 * What every preview gets from here, the same way:
 *   - settings in localStorage, so the chart and the Format dialog (two frames) see each other's
 *     changes as they do in Tableau; ?cfg=<settings JSON> starts the page with those settings
 *     (handy to reproduce a workbook: paste its settings), saved like any change
 *   - summary data honouring maxRows, and a paged reader (1,000 rows a page)
 *   - select / hover / clear marks logged to the console
 *   - ?renameField=Sales:Net sales (several with ;), or window.mockRenameField('Sales', 'Net sales') while open:
 *     the field is renamed in the data source (new name everywhere, same id), then the data refreshes;
 *     &renamePill: only the Marks card shows the new name; &renameId: like //New name on the shelf (new id)
 *   - window.mockDataChanged() fires SummaryDataChanged (the preview's "Filter change" button)
 *   - ?failInit=N / ?hangInit=N: the first N handshakes fail / never answer (automatic reload)
 *   - ?viewing: tableau.extensions.environment.mode is 'viewing' instead of 'authoring'
 *   - localStorage <prefix>MockSaveDelay = ms: saves take that long (Tableau's round trip)
 */
(function () {
  /**
   * Parameters every preview can show as controls (Format → Parameters): a list, a list with
   * aliases, a range, a yes / no and one that accepts any value. Added to the extension's own
   * unless those can be changed themselves. ?rejectChange refuses every change, like Tableau can.
   */
  function sampleParameters (reject, after) {
    const list = function (vals) { return { type: 'list', allowableValues: vals.map(function (v) { return { value: v[0], formattedValue: v[1] == null ? String(v[0]) : v[1] }; }) }; };
    const make = function (name, dataType, value, formatted, allowable) {
      const handlers = [];
      const p = {
        id: name, name: name, dataType: dataType, allowableValues: allowable,
        currentValue: { value: value, formattedValue: formatted == null ? String(value) : formatted },
        addEventListener: function (type, h) { handlers.push(h); return function () {}; },
        changeValueAsync: function (v) {
          return new Promise(function (resolve, bad) {
            setTimeout(function () {
              const hit = (allowable.allowableValues || []).find(function (x) { return x.formattedValue === String(v) || String(x.value) === String(v); });
              if (reject || (allowable.type === 'list' && !hit)) { bad(new Error('mock: bad value ' + JSON.stringify(v))); return; }
              p.currentValue = hit || { value: dataType === 'int' ? Number(v) : v, formattedValue: String(v) };
              handlers.forEach(function (h) { h({ parameterName: name, getParameterAsync: function () { return Promise.resolve(p); } }); });
              resolve(p.currentValue);
              after();
            }, 60);
          });
        }
      };
      return p;
    };
    return [
      make('Group by', 'string', 'Region', null, list([['Region'], ['Category'], ['Store size']])),
      make('Period', 'string', 'm', 'Monthly', list([['d', 'Daily'], ['m', 'Monthly'], ['q', 'Quarterly'], ['y', 'Yearly']])),
      make('Top N', 'int', 5, null, { type: 'range', minValue: { value: 1 }, maxValue: { value: 20 }, stepSize: 1 }),
      make('Show target', 'bool', true, 'Yes', list([[true, 'Yes'], [false, 'No']])),
      make('Any region', 'string', 'All', null, { type: 'all' })
    ];
  }

  function install (o) {
    const P = o.prefix;
    const params = new URLSearchParams(location.search);
    const SET_KEY = o.settingsStorageKey || P + 'MockSettings';
    const PAYLOAD_KEY = P + 'MockPayload';
    const isDialog = /configure\.html$/.test(location.pathname);
    const notifySelf = o.notifySelf !== false;

    // ---- settings ------------------------------------------------------------
    function readSettings () {
      try {
        const s = localStorage.getItem(SET_KEY);
        if (s) return JSON.parse(s);
      } catch (e) { /* fall through */ }
      return o.initialSettings ? o.initialSettings() : {};
    }
    let pending = readSettings();
    if (params.has('cfg') && o.settingsKey && !isDialog) {
      try {
        const given = JSON.parse(params.get('cfg'));
        pending[o.settingsKey] = typeof given === 'string' ? given : JSON.stringify(given);
        localStorage.setItem(SET_KEY, JSON.stringify(pending));
      } catch (e) { console.warn('mock: ?cfg= is not valid JSON, ignored'); }
    }
    const settingsHandlers = [];
    const dataHandlers = [];
    window.addEventListener('storage', function (e) {
      if (e.key !== SET_KEY) return;
      pending = readSettings();
      settingsHandlers.forEach(function (h) { h({}); });
    });

    // ---- preview page messages ----------------------------------------------
    let configureFn = null;
    let dialogDone = null;
    window.addEventListener('message', function (e) {
      if (!e.data) return;
      if (e.data.type === P + '-dialog-closed' && dialogDone) { const d = dialogDone; dialogDone = null; d(''); }
      if (e.data.type === P + '-configure' && configureFn && !isDialog) configureFn();
    });

    // ---- worksheet -------------------------------------------------------------
    const renamed = {};
    (params.get('renameField') || '').split(';').forEach(function (x) { const i = x.indexOf(':'); if (i > 0) renamed[x.slice(0, i)] = x.slice(i + 1); });
    window.mockRenameField = function (from, to) { renamed[from] = to; window.mockDataChanged(); };
    function newName (name) {
      const m = /^([A-Z]+)\((.*)\)$/.exec(name);
      const base = m ? m[2] : name;
      if (!Object.prototype.hasOwnProperty.call(renamed, base)) return name;
      return m ? m[1] + '(' + renamed[base] + ')' : renamed[base];
    }
    const newId = function (id, name) { return params.has('renameId') && newName(name) !== name ? id + '2' : id; };
    function table (opts) {
      const t = o.table(opts || {});
      if (!Object.keys(renamed).length || params.has('renamePill')) return t;
      const mn = t.columns.find(function (c) { return c.fieldName === 'Measure Names'; });
      return Object.assign({}, t, {
        columns: t.columns.map(function (c) { return Object.assign({}, c, { fieldName: newName(c.fieldName), fieldId: newId(c.fieldId, c.fieldName) }); }),
        data: !mn ? t.data : t.data.map(function (r) {
          const c = r[mn.index];
          const n = newName(String(c.formattedValue));
          if (n === c.formattedValue) return r;
          const row = r.slice();
          row[mn.index] = Object.assign({}, c, { value: c.value === c.formattedValue ? n : c.value, formattedValue: n });
          return row;
        })
      });
    }
    function spec () {
      const s = o.spec ? o.spec() : { activeMarksSpecificationIndex: 0, marksSpecifications: [{ encodings: o.encodings ? o.encodings() : [] }] };
      if (!Object.keys(renamed).length) return s;
      return Object.assign({}, s, { marksSpecifications: s.marksSpecifications.map(function (m) {
        return Object.assign({}, m, { encodings: m.encodings.map(function (e) {
          return e.field ? Object.assign({}, e, { field: Object.assign({}, e.field, { name: newName(e.field.name), id: newId(e.field.id || e.field.fieldId, e.field.name) }) }) : e;
        }) });
      }) });
    }
    function later (ms, v) { return new Promise(function (r) { setTimeout(function () { r(typeof v === 'function' ? v() : v); }, ms || 0); }); }

    const worksheet = {
      name: o.name || 'Sheet (mock)',
      selectMarksByValueAsync: function (sel) { console.log('mock selectMarksByValueAsync', JSON.stringify(sel)); return Promise.resolve(); },
      clearSelectedMarksAsync: function () { console.log('mock clearSelectedMarksAsync'); return Promise.resolve(); },
      hoverTupleAsync: function (id, ctx) { console.log('mock hoverTupleAsync', id, JSON.stringify(ctx || null)); return Promise.resolve(); },
      // One call; honours maxRows like Tableau.
      getSummaryDataAsync: function (opts) {
        return later(o.dataDelay, function () {
          const t = table(opts);
          const max = opts && opts.maxRows > 0 ? opts.maxRows : 0;
          return max && t.data.length > max ? Object.assign({}, t, { data: t.data.slice(0, max) }) : t;
        });
      },
      // Paged reader: 1,000 rows a page so paging is exercised.
      getSummaryDataReaderAsync: function (pageRowCount, opts) {
        const t = table(opts);
        const size = pageRowCount > 0 ? pageRowCount : 1000;
        const pages = Math.max(1, Math.ceil(t.data.length / size));
        let released = false;
        const page = function (p) {
          if (released) return Promise.reject(new Error('mock: reader already released'));
          return Promise.resolve(Object.assign({}, t, { data: t.data.slice(p * size, (p + 1) * size), totalRowCount: t.data.length, isSummaryData: true }));
        };
        return Promise.resolve({
          pageCount: pages,
          totalRowCount: t.data.length,
          getPageAsync: page,
          getAllPagesAsync: function () { return Promise.resolve(Object.assign({ totalRowCount: t.data.length, isSummaryData: true }, t)); },
          releaseAsync: function () { released = true; return Promise.resolve(); }
        });
      },
      getVisualSpecificationAsync: function () {
        return Promise.resolve(spec());
      },
      addEventListener: function (type, h) {
        if (type === 'summary-data-changed') dataHandlers.push(h);
        return function () {};
      }
    };
    const samples = sampleParameters(params.has('rejectChange'), function () { window.mockDataChanged(); });
    worksheet.getParametersAsync = function () {
      const own = typeof o.parameters === 'function' ? o.parameters() : (o.parameters || []).slice();
      return Promise.resolve(own.some(function (p) { return p.changeValueAsync; }) ? own : own.concat(samples));
    };
    Object.assign(worksheet, o.worksheet || {});
    window.mockDataChanged = function () { dataHandlers.forEach(function (h) { h({}); }); };

    // ---- tableau -------------------------------------------------------------
    const tableau = {
      TableauEventType: { SummaryDataChanged: 'summary-data-changed', SettingsChanged: 'settings-changed', ParameterChanged: 'parameter-changed', FilterChanged: 'filter-changed' },
      DialogStyle: { Modal: 'modal', Modeless: 'modeless', Window: 'window' },
      ErrorCodes: { DialogClosedByUser: 'dialog-closed-by-user' },
      SelectionUpdateType: { Replace: 'select-replace' },
      extensions: {
        environment: { mode: params.has('viewing') ? 'viewing' : 'authoring', context: 'desktop', apiVersion: '1.17.0' },
        initializeAsync: function (opts) {
          configureFn = opts && opts.configure;
          tableau.extensions._configure = configureFn;
          window['__' + P + 'Configure'] = configureFn;
          return later(o.initDelay);
        },
        initializeDialogAsync: function () { return Promise.resolve(localStorage.getItem(PAYLOAD_KEY) || ''); },
        worksheetContent: { worksheet: worksheet },
        settings: {
          get: function (k) { return pending[k]; },
          set: function (k, v) { pending[k] = v; },
          getAll: function () { return pending; },
          saveAsync: function () {
            const snap = JSON.stringify(pending);
            const ms = Number(localStorage.getItem(P + 'MockSaveDelay')) || 0;
            const save = function () {
              localStorage.setItem(SET_KEY, snap);
              // storage events don't fire in the frame that wrote, so tell it too
              if (notifySelf) settingsHandlers.forEach(function (h) { h({}); });
              return pending;
            };
            return ms ? later(ms, save) : Promise.resolve(save());
          },
          addEventListener: function (type, h) {
            if (!type || type === 'settings-changed') settingsHandlers.push(h);
            return function () {};
          }
        },
        ui: {
          displayDialogAsync: function (url, payload) {
            localStorage.setItem(PAYLOAD_KEY, payload || '');
            const to = o.dialogUrl ? o.dialogUrl(url) : url;
            if (window.parent !== window) window.parent.postMessage({ type: P + '-open-dialog', url: to }, '*');
            else window.open(to, P + '-dialog', 'width=620,height=780');
            return new Promise(function (r) { dialogDone = r; });
          },
          closeDialog: function () {
            if (window.parent !== window) window.parent.postMessage({ type: P + '-close-dialog' }, '*');
            else window.close();
          }
        }
      }
    };
    Object.assign(tableau.extensions, o.extensions || {});
    Object.keys(o.tableau || {}).forEach(function (k) {
      tableau[k] = (tableau[k] && typeof tableau[k] === 'object') ? Object.assign({}, tableau[k], o.tableau[k]) : o.tableau[k];
    });
    window.tableau = tableau;

    // ?failInit=N makes the first N handshakes fail, &hangInit=N makes the first N never answer
    // (timeout), to test the automatic reload (shared/boot.js counts tries in the URL hash).
    const fail = Number(params.get('failInit')) || 0;
    const hang = Number(params.get('hangInit')) || 0;
    if (fail || hang) {
      const tries = +((/(?:ext|kpi)Retry=(\d+)/.exec(location.hash) || [])[1] || 0);
      const real = tableau.extensions.initializeAsync;
      tableau.extensions.initializeAsync = function (opts) {
        if (tries < hang) return new Promise(function () {});
        if (tries < fail) return Promise.reject(new Error('mock: handshake rejected (failInit)'));
        return real.call(tableau.extensions, opts);
      };
    }
    return { worksheet: worksheet, settings: function () { return pending; }, isDialog: isDialog, params: params };
  }

  window.ExtMock = { install: install };
})();
