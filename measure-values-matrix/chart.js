'use strict';

/**
 * Measure Values Matrix — Tableau Viz Extension.
 *
 * Marks card tiles (declared in measure-values-matrix.trex):
 *   rows      Rows: dimensions down the side, outer first. Measure Names here lists the measures down the side.
 *   columns   Columns: dimensions across the top, outer first. Measure Names here puts the measures across.
 *   values    Measure Values: the Measure Values pill, or measures one by one.
 *
 * Tableau sends one summary-data row per dimension combination and measure (Measure Names /
 * Measure Values); the extension pivots them itself, so it can group measures (groups of groups),
 * add totals and expand / collapse members and groups. Because only the values at the worksheet's
 * level of detail arrive, totals and collapsed members are recomputed with each measure's roll-up
 * rule (Format → Measures): sums add up, ratios are recalculated from their parts.
 *
 * Header (icon, title, explanation) and card options are the same as in the other
 * extensions; everything else is set in the Format dialog (configure.html).
 */
(function () {
  // Shared helpers (shared/core.js); tested in tests/core.test.js.
  var esc = ExtCore.esc, toNumber = ExtCore.toNumber, isMN = ExtCore.isMN, isNumericCol = ExtCore.isNumericCol,
    cleanName = ExtCore.cleanName, findColumn = ExtCore.findColumn;

  var el = {};
  var worksheet = null;
  var cfg = null;
  var raw = null; // extracted data, see extract()
  var model = null; // what the last paint drew, see buildModel()
  var renderToken = 0;

  /** In-memory state (not saved: what a viewer expands or collapses lasts while the dashboard is open). */
  var state = {
    open: { rows: {}, cols: {} }, // node key → expanded (true) / collapsed (false); unset = the start setting
    sig: '', // Marks card fields of the last read: a change resets `open`
    ttRow: null, // summary-data row index Tableau's own tooltip is showing for
    ttOff: false // this Tableau has no hoverTupleAsync: use our own tooltip
  };

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  function init () {
    ['card', 'icon', 'title', 'explanation', 'tools', 'exportBtn', 'body', 'toolbar', 'plot', 'scroll', 'hint', 'tooltip', 'menu', 'toast'].forEach(function (id) {
      el[id] = document.getElementById(id);
    });

    el.scroll.addEventListener('mousemove', onHover);
    el.scroll.addEventListener('mouseleave', function () { hideTooltip(); setHover(null); });
    el.scroll.addEventListener('click', onClick);
    el.scroll.addEventListener('dblclick', onDblClick);
    el.scroll.addEventListener('scroll', function () { hideTooltip(); });
    el.toolbar.addEventListener('click', onToolbar);
    el.exportBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var r = el.exportBtn.getBoundingClientRect();
      showMenu(exportItems(), r.right, r.bottom + 4, true);
    });
    document.addEventListener('mousedown', function (e) {
      if (!el.menu.contains(e.target) && e.target !== el.exportBtn) hideMenu();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { hideMenu(); hideTooltip(); } });
    window.addEventListener('blur', hideMenu);

    // Handshake recovery: the frame is reloaded (fresh handshake, up to 3 times in all) when
    // Tableau rejects the handshake, or when it hasn't answered within the timeout. Tableau
    // answers every extension through one queue for the whole dashboard, so each reload waits
    // a little longer; if the answer arrives before the reload fires, the reload is cancelled.
    // After the last reload it keeps waiting and offers a manual reload.
    var boot = window.ExtBoot || { attempt: 0, retry: function () { return false; }, ok: function () {} };
    var initDone = false;
    var hintTimer = setTimeout(function () {
      if (!initDone) showEmpty('Loading…');
    }, 2500);
    var initTimeout = INIT_TIMEOUT + INIT_TIMEOUT_STEP * boot.attempt;
    var watchdog = setTimeout(function () {
      if (initDone) return;
      if (!boot.retry('no handshake after ' + initTimeout / 1000 + ' s')) showRetry('Tableau has not answered yet.');
    }, initTimeout);

    // Right-click: only "Format Extension…" (the standard for every extension; shared/core.js).
    ExtCore.formatMenu({ open: function () { openDialog(null); }, enabled: function () { return initDone && !!cfg && cfg.interaction.rightClickMenu !== false; }, before: function () { hideTooltip(); } });

    if (window.ExtTiming) ExtTiming.mark('initializeAsync start', boot.attempt ? 'reload #' + boot.attempt : '');
    return tableau.extensions.initializeAsync({ configure: function () { return openDialog(null); } }).then(function () {
      initDone = true;
      clearTimeout(watchdog);
      clearTimeout(hintTimer);
      boot.ok();
      if (window.ExtTiming) ExtTiming.mark('initializeAsync done (Tableau handshake)');
      worksheet = tableau.extensions.worksheetContent.worksheet;
      cfg = Mv.read();

      worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, function () { refresh(); });
      // The ! panel's Reload: re-read the data in place (a frame reload loses Tableau's handshake).
      if (boot.onReload) boot.onReload(function () { refresh(); });
      tableau.extensions.settings.addEventListener(
        tableau.TableauEventType.SettingsChanged,
        function () { cfg = Mv.read(); if (limitChanged()) refresh(); else paint(); }
      );

      ExtParams.init({
        worksheet: worksheet,
        host: el.card,
        settings: function () { return cfg && cfg.paramControls; },
        onLayout: function () { paint(); },
        iconHtml: Mv.iconHtml
      });
      if (window.ResizeObserver) {
        new ResizeObserver(function () { schedule(); }).observe(document.body);
      } else {
        window.addEventListener('resize', schedule);
      }
      return refresh();
    }).catch(function (err) {
      if (initDone) {
        console.error('Measure Values Matrix failed to start:', err);
        showEmpty('Could not initialize the extension. Click the ! mark in the corner for details.');
        return;
      }
      initDone = true;
      clearTimeout(watchdog);
      clearTimeout(hintTimer);
      console.error('Measure Values Matrix failed to initialize:', err);
      if (!boot.retry('handshake failed')) showRetry();
    });
  }

  // Handshake timeout: 4 s on the first load, +2 s per reload (4, 6, 8, 10 s → about 28 s
  // before giving up). A late answer still draws the chart, even after giving up.
  var INIT_TIMEOUT = 4000;
  var INIT_TIMEOUT_STEP = 2000;

  /** A click reloads the extension. */
  function showRetry (why) {
    // In Tableau Desktop a reload can't reconnect (ExtBoot.canReload), so there the message says what to do instead.
    var boot = window.ExtBoot;
    var reload = !boot || boot.canReload();
    showEmpty(boot ? boot.retryHint(why, 'Click to reload.') : (why || 'Could not connect to Tableau.') + '<br><u>Click to reload.</u>');
    el.hint.style.cursor = reload ? 'pointer' : '';
    el.hint.onclick = reload ? function () { if (boot) boot.reload(); else location.reload(); } : null;
  }

  var queued = false;
  var lastW = -1;
  var lastH = -1;
  function schedule () {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () {
      queued = false;
      var w = document.body.clientWidth; var h = document.body.clientHeight;
      if (w === lastW && h === lastH) return;
      lastW = w; lastH = h;
      paint();
    });
  }

  /**
   * Opens the Format dialog. `focus` ({ tab, item }) preselects a tab and an
   * item. The dialog gets the fields and members as payload, because it
   * can't read the worksheet itself.
   */
  function openDialog (focus) {
    hideMenu();
    hideTooltip();
    var url = window.location.href.split(/[?#]/)[0].replace(/[^/]*$/, '') + 'configure.html' +
      (/[?&]mock\b/.test(location.search) ? '?mock' : '');
    var payload = JSON.stringify(dialogInfo(focus));
    var options = { width: 620, height: 780 };
    // On top (Modal) keeps the Format window in front of Tableau until Done; Floating (Modeless) lets you click the workbook but can fall behind it.
    var DS = tableau.DialogStyle || {};
    var style = cfg && cfg.interaction.dialog === 'floating' ? DS.Modeless : DS.Modal;
    if (style) options.dialogStyle = style;
    return ExtText.ready(worksheet).then(function () { return tableau.extensions.ui.displayDialogAsync(url, ExtText.addInfo(payload), options); }).catch(function (err) {
      var closed = tableau.ErrorCodes && err && err.errorCode === tableau.ErrorCodes.DialogClosedByUser;
      if (!closed) console.warn('Measure Values Matrix dialog:', err && err.message);
    });
  }



  /** What the dialog needs to know: the measures (names, aggregation, detected format) and the levels. */
  function dialogInfo (focus) {
    var info = { focus: focus || null, measures: [], rows: [], cols: [], hasMN: false, long: false };
    if (!raw) return info;
    info.measures = raw.measures.map(function (m) {
      var mc = M[m.key];
      var def = Mv.defaultRoll(m.agg);
      var tf = Mv.guessFormat(m.samples); // Tableau's own format: the dialog reads units ($, %) from it
      return { key: m.key, label: m.label, agg: m.agg, roll: def.roll, warn: def.warn, sample: Mv.formatNumber(1234.5, tf || (mc && mc.fmt) || cfg.format) };
    });
    var lv = model ? model.levels : { rows: raw.axes.rows, cols: raw.axes.cols };
    info.rows = lv.rows.map(levelName);
    info.cols = lv.cols.map(levelName);
    info.hasMN = raw.hasMN;
    info.long = raw.long;
    return info;
  }

  function fieldsSig (fields) {
    var out = {};
    Object.keys(fields).sort().forEach(function (k) {
      out[k] = fields[k].map(function (f) { return (f.id || '') + '|' + (f.name || ''); });
    });
    return JSON.stringify(out);
  }

  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------
  // Custom tiles (measure-values-matrix.trex: Rows, Columns, Measure Values).
  var TILES = ['rows', 'columns', 'values'];
  var MEAS = '__measures__'; // the Measure Names level on an axis

  async function refresh () {
    var token = ++renderToken;
    var T = window.ExtTiming || { mark: function () {}, done: function () {}, line: function () {} };
    var t0 = performance.now();
    var first = token === 1;
    var ms = function () { return Math.round(performance.now() - t0); };
    if (first) T.mark('data requested');
    try {
      var tFields = 0;
      var tData = 0;
      var fieldsP = getEncodedFields().then(function (r) { tFields = ms(); if (first) T.mark('fields received (Marks card)'); return r; });
      var dataP = readSummaryData().then(function (r) {
        tData = ms();
        if (first) T.mark('data received', (r && r.data ? r.data.length : 0) + ' rows');
        return r;
      }).catch(function (err) { tData = ms(); return { error: err }; });

      var results = await Promise.all([fieldsP, dataP]);
      if (token !== renderToken) return;
      var fields = results[0];

      if (!fields.values.length) {
        raw = null;
        if (first) { T.mark('tiles missing'); T.done('Measure Values Matrix load timings'); }
        showEmpty('Drag <b>Measure Values</b> (or one or more measures) onto <b>Measure Values</b>.<br>' +
          'Then put <b>Measure Names</b> and any dimensions on <b>Rows</b> or <b>Columns</b>, outermost first.<br><br>' +
          'Measure groups, totals and expand / collapse are set in Format Extension → Measure groups.');
        return;
      }

      var table = results[1];
      if (table && table.error) throw table.error;

      var sig = fieldsSig(fields);
      if (sig !== state.sig) { state.sig = sig; state.open = { rows: {}, cols: {} }; }
      ExtFields.follow({ cfg: function () { return cfg; }, write: Mv.write, fields: fields, table: table }); // settings of renamed fields
      raw = extract(table, fields);
      var tp = performance.now();
      paint();
      if (first) {
        T.mark('live result drawn', 'draw ' + Math.round(performance.now() - tp) + ' ms');
        T.done('Measure Values Matrix load timings');
      } else {
        T.line('refresh #' + token + ': fields ' + tFields + ' ms, data ' + tData + ' ms (' +
          (table.data ? table.data.length : 0) + ' rows), draw ' + Math.round(performance.now() - tp) + ' ms');
      }
    } catch (err) {
      console.error('Measure Values Matrix render failed:', err);
      if (first) { T.mark('render failed', err && err.message); T.done('Measure Values Matrix load timings'); }
      if (token === renderToken) showEmpty('Could not read the worksheet data. Click the ! mark in the corner for details.');
    }
  }

  async function getEncodedFields () {
    var spec = await worksheet.getVisualSpecificationAsync();
    var marks = spec.marksSpecifications[spec.activeMarksSpecificationIndex];
    var fields = {};
    TILES.forEach(function (t) { fields[t] = []; });
    marks.encodings.forEach(function (e) {
      if (!e.field) return;
      var type = String(e.type || '').toLowerCase();
      var id = type && type !== 'custom' ? type : e.id;
      if (fields[id]) fields[id].push(e.field);
    });
    return fields;
  }

  /**
   * The worksheet's summary data, up to the row limit in the settings (Format → Card → Maximum
   * rows; 0 = all). With Measure Names in the view Tableau sends one row per measure, so the
   * limit counts those rows. When rows were left out, a small note says so in the corner.
   */
  var lastLimit = null;
  async function readSummaryData (extra) {
    var limit = ExtCore.rowLimit(cfg.data.maxRows);
    var table = await ExtCore.readSummary(worksheet, { limit: limit, columnsToIncludeById: extra && extra.columnsToIncludeById });
    ExtText.init({ worksheet: worksheet, onChange: function () { paint(); } });
    if (!extra) ExtText.setTable(table); // fields for {Field} in the title / explanation
    if (!extra) { lastLimit = limit; ExtCore.rowNotice(table); }
    return table;
  }

  /** True when the row limit in the settings no longer matches the data that was read. */
  function limitChanged () {
    return lastLimit != null && ExtCore.rowLimit(cfg.data.maxRows) !== lastLimit;
  }

  function cellText (cell) {
    if (!cell) return 'Null';
    var f = cell.formattedValue;
    if (f == null || f === '%null%') f = cell.value;
    return f == null || f === '%null%' ? 'Null' : String(f);
  }

  function isMNField (f) { return /^measure names$/i.test(String(f && f.name || '').trim()); }
  function isMVField (f) { return /^measure values$/i.test(String(f && f.name || '').trim()); }

  /**
   * Summary data → the matrix's raw material:
   *   dims      [{ name, fieldName, axis: 'rows' | 'cols', members: [text], raws: [raw value] }]
   *   axes      { rows: [dim index | MEAS], cols: [...] } as on the Marks card
   *   measures  [{ key, label, agg, samples }] in Measure Values order
   *   recs      one per combination of dimension members: { c: [member index per dim], m: {key: value}, ix: {key: row} }
   * Measure Names / Measure Values rows (one per measure) are merged back by their dimension members.
   * ix = 0-based row of table.data (for Tableau's own tooltip).
   */
  function extract (table, fields) {
    var cols = table.columns || [];
    var cMN = cols.find(function (c) { return /^measure names$/i.test(String(c.fieldName || '')); }) || null;
    var cMV = cols.find(function (c) { return /^measure values$/i.test(String(c.fieldName || '')); }) || null;
    var long = !!(cMN && cMV);
    var taken = [];

    // Dimensions, in Marks card order (Rows first, then Columns).
    var dimReqs = [];
    var axes = { rows: [], cols: [] };
    [['rows', fields.rows], ['cols', fields.columns]].forEach(function (a) {
      a[1].forEach(function (f) {
        if (isMNField(f)) { if (axes.rows.indexOf(MEAS) < 0 && axes.cols.indexOf(MEAS) < 0) axes[a[0]].push(MEAS); return; }
        var r = { field: f, axis: a[0], col: null };
        dimReqs.push(r);
        axes[a[0]].push(dimReqs.length - 1);
      });
    });
    dimReqs.forEach(function (r) { r.col = findColumn(table, r.field, taken); if (r.col) taken.push(r.col); });
    var free = function (pred) { return cols.filter(function (c) { return taken.indexOf(c) < 0 && !isMN(c) && (!pred || pred(c)); }); };
    var guessed = [];
    dimReqs.forEach(function (r) {
      if (r.col) return;
      var c = free(function (x) { return !isNumericCol(x); })[0] || free()[0];
      if (c) { r.col = c; taken.push(c); guessed.push(r.field.name + ' → ' + c.fieldName); }
    });

    // Measures.
    var valuePills = fields.values.filter(function (f) { return !isMVField(f); });
    var measures = [];
    var byKey = {};
    var addMeasure = function (label, agg, col) {
      var key = cleanName(label);
      if (byKey[key]) return byKey[key];
      var m = { key: key, label: key, agg: agg || aggOf(label), col: col || null, samples: [] };
      byKey[key] = m;
      measures.push(m);
      return m;
    };
    if (!long) {
      valuePills.forEach(function (f) {
        var c = findColumn(table, f, taken);
        if (!c) { c = free(isNumericCol)[0]; if (c) guessed.push('measure ' + f.name + ' → ' + c.fieldName); }
        if (c) { taken.push(c); addMeasure(f.name, aggOf(f.name) || aggOf(c.fieldName), c); }
      });
    }
    if (guessed.length && !extract.logged) {
      extract.logged = true;
      console.info('Measure Values Matrix: matched renamed fields by position:', guessed);
    }
    var pillAgg = {};
    valuePills.forEach(function (f) { pillAgg[cleanName(f.name)] = aggOf(f.name); });

    var dims = dimReqs.map(function (r) {
      return { name: cleanName(r.field.name), fieldName: r.col ? r.col.fieldName : '', axis: r.axis, col: r.col, members: [], raws: [], index: {} };
    });
    var recs = [];
    var recIndex = {};
    var data = table.data || [];
    // Summary data arrives last-to-first: read it backwards so members keep the order of the view.
    for (var i = data.length - 1; i >= 0; i--) {
      var row = data[i];
      var codes = dims.map(function (d) {
        var cell = d.col ? row[d.col.index] : null;
        var t = cellText(cell);
        var k = d.index[t];
        if (k === undefined) { k = d.index[t] = d.members.length; d.members.push(t); d.raws.push(cell ? cell.value : null); }
        return k;
      });
      var rk = codes.join(',');
      var rec = recIndex[rk];
      if (!rec) { rec = recIndex[rk] = { c: codes, m: {}, ix: {} }; recs.push(rec); }
      if (long) {
        var mnText = cellText(row[cMN.index]);
        var m = byKey[cleanName(mnText)] || addMeasure(mnText, pillAgg[cleanName(mnText)] || aggOf(mnText));
        var v = toNumber(row[cMV.index]);
        if (!isFinite(v)) continue;
        rec.m[m.key] = v; rec.ix[m.key] = i;
        if (m.samples.length < 40) m.samples.push(row[cMV.index].formattedValue);
      } else {
        measures.forEach(function (ms) {
          var vv = toNumber(row[ms.col.index]);
          if (!isFinite(vv)) return;
          rec.m[ms.key] = vv; rec.ix[ms.key] = i;
          if (ms.samples.length < 40) ms.samples.push(row[ms.col.index].formattedValue);
        });
      }
    }
    // Measure Values order: as the pills on the tile when their names match, the rest as in the data.
    if (long && valuePills.length) {
      var order = valuePills.map(function (f) { return cleanName(f.name); });
      measures = Mv.sortBy(measures, function (a, b) {
        var ia = order.indexOf(a.key); var ib = order.indexOf(b.key);
        return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib);
      });
    }
    return { dims: dims, axes: axes, measures: measures, recs: recs, long: long, hasMN: axes.rows.indexOf(MEAS) >= 0 || axes.cols.indexOf(MEAS) >= 0 };
  }

  function aggOf (name) { return Mv.aggOf(name); }


  // ---------------------------------------------------------------------------
  // Model: two axis trees (dimension members, measure groups, measures, totals)
  // ---------------------------------------------------------------------------
  var M = {}; // measure key → { label, roll, num, den, w, fmt, mixed, virtual, leaves, agg }
  var twoDNow = false; // row and column groups both in use (see buildModel)
  var statCache = {};
  var MAX_LEAVES = 4000; // per axis: beyond this the matrix would be unreadable (and slow)

  /** The levels of each axis: dimension indexes and MEAS, outer first. */
  function axisLevels (twoD) {
    var rows = raw.axes.rows.slice();
    var cols = raw.axes.cols.slice();
    var add = function (t) { if (cfg.layout.measuresPos === 'outer') t.unshift(MEAS); else t.push(MEAS); };
    if (!raw.hasMN && raw.measures.length && !twoD) add(cfg.layout.measuresOn === 'rows' ? rows : cols);
    var out = cfg.layout.transpose ? { rows: cols, cols: rows } : { rows: rows, cols: cols };
    // Row and column groups: measures on both axes (Measure Names keeps its place on its own tile).
    if (twoD && raw.measures.length) {
      if (out.rows.indexOf(MEAS) < 0) add(out.rows);
      if (out.cols.indexOf(MEAS) < 0) add(out.cols);
    }
    return out;
  }

  /** Per-measure settings for this paint: roll-up rule, number format, label. */
  function prepareMeasures () {
    M = {};
    raw.measures.forEach(function (m) {
      var s = Mv.measureCfg(cfg, m.key);
      var def = Mv.defaultRoll(m.agg);
      var roll = s.roll || def.roll;
      var fmt = s.format === 'custom' && s.fmt ? s.fmt : s.format === 'numbers' ? cfg.format : (Mv.guessFormat(m.samples) || cfg.format);
      M[m.key] = { key: m.key, label: s.label || m.label, roll: roll, num: s.num, den: s.den, w: s.w, fmt: fmt, warn: !s.roll && def.warn, agg: m.agg, noTotal: !!s.noTotal };
    });
  }

  /**
   * A filter has one entry per dimension: null (all), a member index, or a list of member
   * indexes (a member group). conds() turns it into tests; hit() checks one record.
   */
  function conds (f) {
    var c = [];
    f.forEach(function (v, i) { if (v != null) c.push([i, Array.isArray(v) ? new Set(v) : v]); });
    return c;
  }
  function hit (r, c) {
    for (var k = 0; k < c.length; k++) {
      var want = c[k][1]; var x = r.c[c[k][0]];
      if (want instanceof Set ? !want.has(x) : x !== want) return false;
    }
    return true;
  }

  /** Statistics of every measure over the records that match filter f (see conds). */
  function stats (f) {
    var key = JSON.stringify(f);
    var st = statCache[key];
    if (st) return st;
    st = {};
    raw.measures.forEach(function (m) { st[m.key] = { n: 0, s: 0, mn: Infinity, mx: -Infinity, one: null, ix: null, wv: 0, ws: 0 }; });
    var cs = conds(f);
    raw.recs.forEach(function (r) {
      if (!hit(r, cs)) return;
      raw.measures.forEach(function (m) {
        var v = r.m[m.key];
        if (v === undefined) return;
        var s = st[m.key];
        s.n++; s.s += v;
        if (v < s.mn) s.mn = v;
        if (v > s.mx) s.mx = v;
        s.one = v; s.ix = r.ix[m.key];
        var mc = M[m.key];
        if (mc.roll === 'wavg' && mc.w) {
          var w = r.m[mc.w];
          if (w !== undefined) { s.wv += v * w; s.ws += w; }
        }
      });
    });
    statCache[key] = st;
    return st;
  }

  /** One cell: the value of measure mk over filter f, with how it was found. */
  function valueAt (mk, f) {
    var st = stats(f);
    var mc = M[mk];
    if (!mc) return { v: null, n: 0 };
    if (mc.virtual) {
      var vs = [];
      mc.leaves.forEach(function (k) { var x = Mv.rollValue(M[k], st[k], st); if (x != null && isFinite(x)) vs.push(x); });
      return { v: Mv.aggregate(mc.agg, vs), n: vs.length, parts: vs.length };
    }
    var s = st[mk];
    return { v: Mv.rollValue(mc, s, st), n: s ? s.n : 0, ix: s && s.n === 1 ? s.ix : null };
  }

  /** A group's aggregate as a measure of its own (key 'G:<id>'), formatted like its measures when they agree. */
  function groupMeasure (g) { return aggMeasure('G:' + g.id, g.show.slice(4), g.leaves, g.name); }

  /** An aggregate (sum, average …) of several measures, cell by cell, registered as a measure of its own. */
  function aggMeasure (key, a, leaves, name) {
    if (M[key]) return key;
    var fmts = leaves.map(function (k) { return JSON.stringify(M[k].fmt); });
    var same = fmts.every(function (x) { return x === fmts[0]; });
    var aggName = (Mv.GROUP_AGGS.find(function (o) { return o[0] === a; }) || [a, a])[1];
    M[key] = {
      key: key, virtual: true, agg: a, leaves: leaves, aggName: aggName,
      label: aggName + ' of ' + (name || leaves.map(function (k) { return M[k].label; }).join(', ')),
      fmt: a === 'count' ? Mv.fmtCopy({ scale: 'none', decimals: 0 }) : same ? M[leaves[0]].fmt : null,
      mixed: !same && a !== 'count',
      roll: aggName + ' of ' + leaves.length + ' measures (' + leaves.map(function (k) { return M[k].label; }).join(', ') + ')'
    };
    return key;
  }

  /**
   * Row and column groups: what a row (or column) header stands for — a set of measures, plus what
   * its group shows when a cell holds several of them (see cellMeasure).
   */
  function measureSet (g, leaves) {
    var a = /^agg:/.test(g.show) ? g.show.slice(4) : '';
    return { ms: leaves, agg: a, pick: !a && g.show !== 'none' ? g.show : '', none: g.show === 'none', name: g.name };
  }

  /**
   * The measure a cell shows: with row and column groups, the measure that is in both its row's and
   * its column's set. Several: the group's choice (an aggregate, or one measure), else their sum.
   * Returns a measure key, or null (nothing in common).
   */
  function cellMeasure (a, b) {
    if (!a && !b) return null;
    if (!twoDNow) return typeof a === 'string' ? a : b; // one set of groups: the measure axis decides
    var A = typeof a === 'string' ? { ms: [a] } : a;
    var B = typeof b === 'string' ? { ms: [b] } : b;
    var I = !A ? B.ms : !B ? A.ms : A.ms.filter(function (k) { return B.ms.indexOf(k) >= 0; });
    if (!I.length) return null;
    if (I.length === 1) return I[0];
    var side = [A, B].filter(Boolean);
    for (var i = 0; i < side.length; i++) if (side[i].pick && I.indexOf(side[i].pick) >= 0) return side[i].pick;
    for (var j = 0; j < side.length; j++) if (side[j].agg) return aggMeasure('X:' + side[j].agg + ':' + I.join('\u0001'), side[j].agg, I, side[j].name);
    if (side.some(function (x) { return x.none; })) return null;
    return aggMeasure('X:sum:' + I.join('\u0001'), 'sum', I, '');
  }

  /** What a group shows when collapsed: a measure key, a group aggregate key, or null (nothing). */
  function groupHeadline (g) {
    if (g.show === 'none') return null;
    if (/^agg:/.test(g.show)) return groupMeasure(g);
    return g.leaves.indexOf(g.show) >= 0 ? g.show : g.leaves[0];
  }

  function rollLabel (mk) {
    var mc = M[mk];
    if (!mc) return '';
    if (mc.virtual) return mc.roll;
    var r = Mv.ROLLUPS.find(function (o) { return o[0] === mc.roll; });
    if (mc.roll === 'ratio') return (M[mc.num] ? M[mc.num].label : '?') + ' ÷ ' + (M[mc.den] ? M[mc.den].label : '?');
    if (mc.roll === 'wavg') return 'Average weighted by ' + (M[mc.w] ? M[mc.w].label : '?');
    return r ? r[1].replace('…', '') : mc.roll;
  }

  function levelName (lv) { return lv === MEAS ? 'Measure Names' : raw.dims[lv].name; }

  function isOpen (axis, n, allOpen) {
    if (allOpen) return true;
    var v = state.open[axis][n.key];
    if (v !== undefined) return v;
    return n.startOpen;
  }

  /** Members of dimension di under filter f, in the chosen order. */
  function members (axis, di, f) {
    var seen = {};
    var cs = conds(f);
    raw.recs.forEach(function (r) { if (hit(r, cs)) seen[r.c[di]] = true; });
    var list = [];
    raw.dims[di].members.forEach(function (t, i) { if (seen[i]) list.push(i); });
    var order = axis === 'rows' ? cfg.sort.rows : cfg.sort.cols;
    var names = raw.dims[di].members;
    if (order === 'asc' || order === 'desc') {
      var cmp = Mv.comparer(order === 'asc' ? 'nameAsc' : 'nameDesc', null, function (i) { return names[i]; });
      list = Mv.sortBy(list, cmp);
    } else if (order === 'valDesc' || order === 'valAsc') {
      var mk = cfg.sort.rowsBy && M[cfg.sort.rowsBy] ? cfg.sort.rowsBy : (raw.measures[0] && raw.measures[0].key);
      var val = function (i) { var g = f.slice(); g[di] = i; var x = valueAt(mk, g).v; return x == null ? -Infinity : x; };
      var vals = {};
      list.forEach(function (i) { vals[i] = val(i); });
      list = Mv.sortBy(list, function (a, b) { return order === 'valDesc' ? vals[b] - vals[a] : vals[a] - vals[b]; });
    }
    return list;
  }

  /**
   * One axis as a tree. A node: { kind: dim | total | group | measure | none, label, key, depth, f,
   * measure, inTot: '' | 't' (subtotal) | 'g' (grand total) | 's' (Σ group total), expandable,
   * children (expanded), cchildren (collapsed), startOpen }.
   * A collapsed dimension member keeps the measure levels under it (so its totals still break down
   * by measure); a collapsed group shows what it is set to show.
   */
  function buildAxis (axis, levels, tree, allOpen, twoD) {
    var T = cfg.totals;
    var grandOn = axis === 'rows' ? T.grandRows : T.grandCols;
    var grandFirst = axis === 'rows' ? T.grandRowPos === 'top' : T.grandColPos === 'left';
    var nd = raw.dims.length;
    var count = 0;

    function build (li, f, key, depth, skip, measure, dimAnc, inTot) {
      if (li >= levels.length || count > MAX_LEAVES) return [];
      var L = levels[li];
      if (L === MEAS) return buildMeas(tree, li, f, key, depth, skip, dimAnc, inTot);
      if (skip) return build(li + 1, f, key, depth, skip, measure, dimAnc, inTot);
      var dimBelow = levels.slice(li + 1).some(function (x) { return x !== MEAS; });
      var dimName = raw.dims[L].name;
      var lvlStart = cfg.expand.levels[axis + ':' + dimName] || cfg.expand.start;
      var member = function (code, d) {
        count++;
        var g = f.slice(); g[L] = code;
        var k = key + '/' + L + '=' + code;
        var n = { kind: 'dim', level: L, label: raw.dims[L].members[code], key: k, depth: d, f: g, measure: measure, inTot: inTot, expandable: dimBelow, startOpen: lvlStart !== 'collapsed' };
        n.children = build(li + 1, g, k, d + 1, false, measure, true, inTot);
        n.cchildren = dimBelow ? build(li + 1, g, k + '~c', d + 1, true, measure, true, inTot) : n.children;
        return n;
      };
      var nodes = members(axis, L, f).map(function (code) { return member(code, depth); });
      addTotal(nodes, li, L, f, key, depth, measure, dimAnc, inTot);
      return nodes;
    }

    /** A subtotal (or, with no dimension above, the grand total) of the members in `nodes`. */
    function addTotal (nodes, li, L, f, key, depth, measure, dimAnc, inTot) {
      var want = dimAnc ? T.subtotals : grandOn;
      // Stepped rows show a member's subtotal on its own row, so there a single child gets one too.
      var single = axis === 'rows' && dimAnc && cfg.layout.rowHeaders === 'stepped' && T.onParent;
      if (!want || !(nodes.length > 1 || (single && nodes.length === 1))) return;
      var tk = key + '/' + L + '=*';
      var tt = dimAnc ? 't' : 'g';
      var t = { kind: 'total', grand: !dimAnc, level: L, label: dimAnc ? T.subLabel : T.grandLabel, key: tk, depth: depth, f: f, measure: measure, inTot: inTot === 'g' ? 'g' : tt, expandable: false };
      t.children = t.cchildren = build(li + 1, f, tk, depth + 1, true, measure, dimAnc, t.inTot);
      var first = dimAnc ? T.subPos === 'before' : grandFirst;
      if (first) nodes.unshift(t); else nodes.push(t);
    }

    function buildMeas (list, li, f, key, depth, skip, dimAnc, inTot) {
      var out = [];
      list.forEach(function (it) {
        if (it.kind === 'group' && twoD) {
          // Row and column groups: a group stands for its measures. The lowest groups are the
          // rows / columns; a group of groups expands to them and collapses to all its measures.
          var k2 = key + '/G:' + it.id;
          var set = measureSet(it, it.leaves);
          var parent = it.children.some(function (x) { return x.kind === 'group'; });
          count++;
          var n2 = { kind: 'group', gid: it.id, label: it.name, key: k2, depth: depth, f: f, measure: set, inTot: inTot, expandable: parent, startOpen: it.start !== 'collapsed', group: it };
          var below2 = build(li + 1, f, k2 + '~c', depth + 1, skip, set, dimAnc, inTot);
          n2.children = parent ? buildMeas(it.children, li, f, k2, depth + 1, skip, dimAnc, inTot) : below2;
          n2.cchildren = below2;
          if (!parent && !skip && levels.slice(li + 1).length) {
            n2.expandable = true;
            n2.children = build(li + 1, f, k2, depth + 1, false, set, dimAnc, inTot);
          }
          out.push(n2);
          return;
        }
        if (it.kind === 'group') {
          var k = key + '/G:' + it.id;
          var head = groupHeadline(it);
          var n = { kind: 'group', gid: it.id, label: it.name, key: k, depth: depth, f: f, measure: head, headline: head, inTot: inTot, expandable: true, startOpen: it.start !== 'collapsed', group: it };
          n.children = buildMeas(it.children, li, f, k, depth + 1, skip, dimAnc, inTot);
          if (it.total !== 'off' && /^agg:/.test(it.show)) {
            var gk = k + '/S';
            var gm = groupMeasure(it);
            var gt = { kind: 'measure', gtotal: true, label: it.label || ('Σ ' + M[gm].aggName), key: gk, depth: depth + 1, f: f, measure: gm, inTot: inTot || 's', expandable: false };
            gt.children = gt.cchildren = build(li + 1, f, gk, depth + 2, skip, gm, dimAnc, gt.inTot);
            if (it.total === 'first') n.children.unshift(gt); else n.children.push(gt);
          }
          n.cchildren = head ? build(li + 1, f, k + '~c', depth + 1, skip, head, dimAnc, inTot) : [];
          out.push(n);
          return;
        }
        var mk = it.key;
        var kk = key + '/M:' + mk;
        var below = !skip && levels.slice(li + 1).length > 0;
        var mn = { kind: 'measure', label: M[mk].label, key: kk, depth: depth, f: f, measure: mk, inTot: inTot, expandable: below, startOpen: true };
        count++;
        mn.children = build(li + 1, f, kk, depth + 1, skip, mk, dimAnc, inTot);
        mn.cchildren = below ? build(li + 1, f, kk + '~c', depth + 1, true, mk, dimAnc, inTot) : mn.children;
        out.push(mn);
      });
      if (twoD && list === tree && grandOn && !dimAnc && inTot !== 'g' && out.length > 1) addMeasTotal(out, li, f, key, depth, skip);
      return out;
    }

    /**
     * Row and column groups: the grand total row (column) adds up every measure on this axis, except
     * those set to "Leave out of totals" (Measures tab). Its cells: the measures it shares with the column.
     */
    function addMeasTotal (out, li, f, key, depth, skip) {
      var ms = [];
      (function walk (l) { l.forEach(function (x) { if (x.kind === 'measure') { if (M[x.key] && !M[x.key].noTotal) ms.push(x.key); } else walk(x.children); }); })(tree);
      if (!ms.length) return;
      var tk = key + '/M:*';
      var set = { ms: ms, agg: 'sum', pick: '', none: false, name: T.grandLabel };
      var t = { kind: 'total', grand: true, level: -1, label: T.grandLabel, key: tk, depth: depth, f: f, measure: set, inTot: 'g', expandable: false };
      t.children = t.cchildren = build(li + 1, f, tk, depth + 1, true, set, false, 'g');
      if (grandFirst) out.unshift(t); else out.push(t);
    }

    var empty = []; for (var i = 0; i < nd; i++) empty.push(null);
    var roots = build(0, empty, axis, 0, false, null, false, '');
    return { roots: roots, capped: count > MAX_LEAVES };
  }

  function visKids (axis, n, allOpen) {
    if (!n.expandable || !cfg.expand[axis]) return n.children;
    return isOpen(axis, n, allOpen) ? n.children : n.cchildren;
  }

  /** Visible leaves, spans and depths of one axis tree. */
  function layoutAxis (axis, roots, allOpen, keep) {
    var leaves = []; var byKey = {}; var all = [];
    function walk (n, parent) {
      n.parent = parent; byKey[n.key] = n; all.push(n);
      var kids = visKids(axis, n, allOpen);
      if (keep) kids = kids.filter(keep);
      n.vis = kids;
      if (!kids.length) { n.span = 1; n.first = n; leaves.push(n); return; }
      kids.forEach(function (c) { walk(c, n); });
      n.span = kids.reduce(function (a, c) { return a + c.span; }, 0);
      n.first = kids[0].first;
    }
    var list = keep ? roots.filter(keep) : roots;
    if (!list.length) {
      var nd = raw.dims.length; var f = []; for (var i = 0; i < nd; i++) f.push(null);
      list = [{ kind: 'none', label: '', key: axis + '/none', depth: 0, f: f, measure: null, children: [], cchildren: [], expandable: false, inTot: '' }];
    }
    list.forEach(function (r) { walk(r, null); });
    var depth = Math.max.apply(null, leaves.map(function (l) { return l.depth; })) + 1;
    return { roots: list, leaves: leaves, byKey: byKey, all: all, depth: depth };
  }

  function mergeF (a, b) { return a.map(function (v, i) { return v != null ? v : b[i]; }); }

  function cellOf (r, c) {
    var mk = cellMeasure(r.measure, c.measure);
    var tot = r.inTot === 'g' || c.inTot === 'g' ? 'g' : r.inTot === 't' || c.inTot === 't' ? 't' : r.inTot === 's' || c.inTot === 's' ? 's' : '';
    if (!mk) return { mk: null, v: null, tot: tot, none: true };
    var x = valueAt(mk, mergeF(r.f, c.f));
    return { mk: mk, v: x.v, n: x.n, ix: x.ix, tot: tot };
  }

  /** Everything one paint (or one export) draws. allOpen: every member expanded (export). */
  function buildModel (allOpen) {
    statCache = {};
    prepareMeasures();
    var keys = raw.measures.map(function (m) { return m.key; });
    var norm = Mv.normalizeTree(cfg.groups.tree, keys);
    var tree = Mv.measureTree(norm.items, keys, cfg.groups.hideEmpty);
    // Column groups (Format → Column groups): once one group exists, row groups go down the side
    // and column groups across; each cell shows the measure that is in both (cellMeasure).
    var shown = [];
    (function walk (l) { l.forEach(function (x) { if (x.kind === 'measure') shown.push(x.key); else walk(x.children); }); })(tree);
    var cnorm = Mv.normalizeTree(cfg.colGroups.tree, keys);
    var twoD = cnorm.items.some(function (x) { return x.t === 'g'; });
    twoDNow = twoD;
    var ctree = twoD ? Mv.measureTree(cnorm.items, shown, true) : tree;
    var lv = axisLevels(twoD);
    var Rt = buildAxis('rows', lv.rows, tree, allOpen, twoD);
    var Ct = buildAxis('cols', lv.cols, ctree, allOpen, twoD);
    var R = layoutAxis('rows', Rt.roots, allOpen);
    var C = layoutAxis('cols', Ct.roots, allOpen);
    var cells = R.leaves.map(function (r) { return C.leaves.map(function (c) { return cellOf(r, c); }); });

    // Hide empty rows / columns: drop leaves whose cells are all empty, then lay the axis out again.
    var L = cfg.layout;
    if (L.hideEmptyRows || L.hideEmptyCols) {
      var emptyR = new Set(); var emptyC = new Set();
      if (L.hideEmptyRows) R.leaves.forEach(function (r, i) { if (cells[i].every(function (x) { return x.v == null; })) emptyR.add(r); });
      if (L.hideEmptyCols) C.leaves.forEach(function (c, j) { if (cells.every(function (row) { return row[j].v == null; })) emptyC.add(c); });
      var keeper = function (set) {
        var memo = new Map();
        var ok = function (n) {
          if (memo.has(n)) return memo.get(n);
          var kids = n.vis || [];
          var res = kids.length ? kids.some(ok) : !set.has(n);
          memo.set(n, res);
          return res;
        };
        return ok;
      };
      if (emptyR.size && emptyR.size < R.leaves.length) R = layoutAxis('rows', R.roots, allOpen, keeper(emptyR));
      if (emptyC.size && emptyC.size < C.leaves.length) C = layoutAxis('cols', C.roots, allOpen, keeper(emptyC));
      cells = R.leaves.map(function (r) { return C.leaves.map(function (c) { return cellOf(r, c); }); });
    }

    // Colour scales (heat / bars): per measure, per top group or the whole table.
    var groupOf = {};
    tree.forEach(function (t) { if (t.kind === 'group') t.leaves.forEach(function (k) { groupOf[k] = t.id; }); });
    var scaleKey = function (mk) {
      if (cfg.colors.scope === 'table') return 'all';
      if (cfg.colors.scope === 'group') return groupOf[mk] || mk;
      return mk;
    };
    var range = {};
    if (cfg.colors.mode !== 'none') {
      cells.forEach(function (row) {
        row.forEach(function (c) {
          if (c.v == null || !isFinite(c.v) || (c.tot && !cfg.colors.includeTotals)) return;
          var k = scaleKey(c.mk);
          var r = range[k] || (range[k] = [Infinity, -Infinity]);
          if (c.v < r[0]) r[0] = c.v;
          if (c.v > r[1]) r[1] = c.v;
        });
      });
    }
    return { R: R, C: C, cells: cells, levels: lv, tree: tree, twoD: twoD, missing: norm.missing, range: range, scaleKey: scaleKey, capped: Rt.capped || Ct.capped, allOpen: !!allOpen };
  }

  /** Stepped rows: one table row per visible node; a parent shows its merged subtotal. */
  function steppedRows (m) {
    var out = [];
    var index = new Map(m.R.leaves.map(function (l, i) { return [l, i]; }));
    var onParent = cfg.totals.onParent;
    (function emit (list) {
      list.forEach(function (n) {
        if (n._merged) return;
        var valNode = n.vis.length ? null : n;
        if (n.vis.length && onParent) {
          var t = n.vis.find(function (c) { return c.kind === 'total' && !c.vis.length; });
          if (t) { t._merged = true; valNode = t; }
        }
        out.push({ n: n, ri: valNode ? index.get(valNode) : null });
        if (n.vis.length) emit(n.vis);
      });
    })(m.R.roots);
    m.R.leaves.forEach(function (l) { delete l._merged; });
    return out;
  }


  // ---------------------------------------------------------------------------
  // Paint
  // ---------------------------------------------------------------------------
  function paint () {
    ExtParams.sync(); // parameter controls first: they take room from the plot
    if (!cfg || !raw) return;
    var m;
    try {
      m = buildModel(false);
    } catch (e) {
      console.error('Measure Values Matrix: could not build the matrix', e);
      showEmpty('Could not draw the matrix. Click the ! mark in the corner for details.');
      return;
    }
    model = m;
    if (!raw.measures.length) {
      showEmpty('No measure values arrived. Check that <b>Measure Values</b> (or a measure) is on the <b>Measure Values</b> tile.');
      return;
    }
    if (!raw.recs.length) {
      showEmpty('No data to show with the current filters.');
      return;
    }
    el.card.classList.remove('is-empty');
    hideTooltip();
    paintCard();
    paintHeader();
    paintTools();
    drawMatrix(m);
    paintToolbar(m);
  }

  function textCss (s) {
    return 'font-family:' + Mv.fontStack(s.font) + ';font-size:' + s.size + 'px;font-weight:' + s.weight +
      ';font-style:' + (s.italic ? 'italic' : 'normal') + ';color:' + s.color +
      (s.upper != null ? ';text-transform:' + (s.upper ? 'uppercase' : 'none') : '') +
      ';letter-spacing:' + ((s.letterSpacing || 0) / 100) + 'em';
  }

  /** Opaque fill for frozen headers (so scrolled cells don't show through). */
  function solidBg () {
    var H = cfg.headers; var c = cfg.card;
    var bg = c.bgColor || '#FFFFFF';
    if (c.plotBgOpacity > 0) bg = Mv.mix(bg, c.plotBg, Math.min(1, c.plotBgOpacity / 100));
    if (H.bgOpacity > 0) bg = Mv.mix(bg, H.bg, Math.min(1, H.bgOpacity / 100));
    return bg;
  }

  function css () {
    var L = cfg.layout; var H = cfg.headers; var C = cfg.cells; var I = cfg.interaction; var E = cfg.expand;
    var g = C.style === 'grid' ? 0 : C.gap / 2;
    var hb = H.bgOpacity > 0 ? Mv.rgba(H.bg, H.bgOpacity / 100) : 'transparent';
    var s = [];
    s.push('.mv{font-family:' + Mv.fontStack(cfg.numbers.font) + '}');
    s.push('.mv th,.mv td{padding:' + g + 'px}');
    s.push('.mv th{background:' + hb + '}');
    var tile = 'border-radius:' + C.radius + 'px;padding:' + C.padY + 'px ' + C.padX + 'px;text-align:' + C.align + ';' + textCss(C.main) +
      ';background:' + C.bg + ';border:1px solid ' + (C.border ? C.borderColor : 'transparent') + ';min-width:' + L.minColPx + 'px';
    if (L.rowHeight === 'fixed') tile += ';height:' + L.rowPx + 'px;display:flex;align-items:center;justify-content:' + ({ left: 'flex-start', center: 'center', right: 'flex-end' }[C.align] || 'center');
    if (L.colWidth === 'fixed') tile += ';width:' + L.colPx + 'px;min-width:0;overflow:hidden;text-overflow:ellipsis';
    s.push('.mv .v{' + tile + '}');
    s.push('.mv .v.t{background:' + C.totalBg + (C.totalBold ? ';font-weight:800' : '') + '}');
    s.push('.mv .v.g{background:' + C.grandBg + (C.totalBold ? ';font-weight:800' : '') + '}');
    s.push('.mv .v.s{background:' + C.groupBg + '}');
    if (C.negRed) s.push('.mv .v.neg{color:' + C.negColor + '}');
    s.push('.mv .v.dark{color:#FFFFFF}');
    s.push('.mv .v.e{background:' + (C.emptyStyle === 'tile' ? C.emptyBg : 'transparent') + ';border:1px ' + (C.emptyStyle === 'tile' ? 'dashed #D2D2CC' : 'solid transparent') + ';color:#8C96A3;font-weight:400;font-size:' + Math.max(9, C.main.size - 3) + 'px}');
    s.push('.mv .v.x{background:transparent;border-color:transparent}');
    if (C.style === 'grid') {
      s.push('.mv .v{border-radius:0;border:0;border-bottom:1px solid ' + C.gridLine + ';background:transparent}');
      s.push('.mv .v.t,.mv .v.g{background:' + Mv.rgba(C.totalBg, 0.55) + '}');
      s.push('.mv .v.e{border:0;border-bottom:1px solid ' + C.gridLine + '}');
      s.push('.mv tbody th{border-bottom:1px solid ' + C.gridLine + '}');
    }
    if (L.banding) s.push('.mv tbody tr:nth-child(even) th,.mv tbody tr:nth-child(even) td{background:' + L.bandColor + '}');
    s.push('.mv th.ch{' + textCss(H.col) + ';text-align:' + H.colAlign + ';vertical-align:bottom;white-space:' + (H.wrap ? 'normal' : 'nowrap') + '}');
    s.push('.mv th.ch.o{' + textCss(H.colOuter) + (H.outerLine ? ';border-bottom:2px solid ' + H.outerLineColor : '') + '}');
    s.push('.mv th.ch.gr{' + textCss(H.group) + (H.groupLine ? ';border-bottom:2px solid ' + H.groupLineColor : '') + '}');
    s.push('.mv th.rh{' + textCss(H.row) + ';text-align:left}');
    s.push('.mv th.rh.o{' + textCss(H.rowOuter) + '}');
    s.push('.mv th.rh.gr{' + textCss(H.group) + '}');
    if (H.groupWrap) {
      // Group names may take several lines; the table only narrows them when it has to (fill width, small zone).
      s.push('.mv th.gr{white-space:normal}.mv th.gr .lab{align-items:flex-start}.mv th.gr .tx{white-space:normal;overflow:visible;overflow-wrap:break-word}.mv th.gr .tg{margin-top:1px}');
    }
    // Fill the width: column headers may break anywhere (long names without spaces too), so the matrix fits the worksheet.
    if (L.colWidth === 'fit') s.push('.mv th.ch,.mv th.gr .tx{white-space:normal;overflow-wrap:anywhere;word-break:break-word}');
    if (L.rowHeight === 'fill') s.push('.mv.fillh tbody .v{display:flex;align-items:center;justify-content:' + ({ left: 'flex-start', center: 'center', right: 'flex-end' }[C.align] || 'center') + '}');
    s.push('.mv th.tot .lb{font-weight:800}');
    s.push('.mv th.k{' + textCss(H.cornerStyle) + ';text-align:left;vertical-align:bottom}');
    s.push('.mv .tg{color:' + E.iconColor + '}');
    if (L.freeze) {
      var sb = solidBg();
      s.push('.mv thead th,.mv tbody th{position:sticky;z-index:2}.mv thead th.k{z-index:4}');
      s.push('.mv.scrolls thead th,.mv.scrolls tbody th{background:' + sb + '}');
    }
    if (I.hover) s.push('.mv td.hot .v{box-shadow:inset 0 0 0 2px ' + I.hoverColor + '}');
    return s.join('\n');
  }

  var ICON = {
    chevron: function (open) { return '<svg width="10" height="10" viewBox="0 0 10 10" style="transform:rotate(' + (open ? 90 : 0) + 'deg)"><path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'; },
    plus: function (open) { return '<svg width="11" height="11" viewBox="0 0 11 11"><rect x=".5" y=".5" width="10" height="10" rx="2" fill="none" stroke="currentColor"/><path d="M3 5.5h5' + (open ? '' : 'M5.5 3v5') + '" stroke="currentColor" stroke-width="1.3"/></svg>'; },
    triangle: function (open) { return '<svg width="10" height="10" viewBox="0 0 10 10" style="transform:rotate(' + (open ? 90 : 0) + 'deg)"><path d="M3 1.5 8 5 3 8.5z" fill="currentColor"/></svg>'; }
  };

  function headerLabel (axis, n, allOpen) {
    var can = n.expandable && cfg.expand[axis] && !allOpen;
    var open = can && isOpen(axis, n, false);
    var icon = (ICON[cfg.expand.icon] || ICON.chevron)(open);
    var tg = can ? '<span class="tg" data-tog="' + axis + '" data-key="' + esc(n.key) + '" title="' + (open ? 'Collapse' : 'Expand') + '">' + icon + '</span>' : '';
    var txt = '<span class="lb">' + esc(n.label) + '</span>';
    if (n.kind === 'group' && can && !open && cfg.expand.showUnder && n.headline) {
      var hm = M[n.headline];
      txt += '<span class="hl">' + esc(hm.virtual ? hm.aggName + ' of measures' : hm.label) + '</span>';
    }
    return '<span class="lab">' + tg + '<span class="tx">' + txt + '</span></span>';
  }

  function fmtValue (mk, v, opts) {
    var mc = M[mk];
    if (v == null || !isFinite(v)) return '';
    if (mc && mc.mixed) {
      var f = Mv.fmtCopy({ scale: opts && opts.full ? 'none' : 'none', decimals: Math.abs(v) >= 100 ? 0 : 2 });
      return Mv.formatNumber(v, f);
    }
    return Mv.formatNumber(v, (mc && mc.fmt) || cfg.format, opts);
  }

  function cellHtml (m, ri, ci) {
    var c = ri == null ? null : m.cells[ri][ci];
    if (!c || c.none) return '<td><div class="v x"></div></td>';
    var C = cfg.cells;
    var attrs = ' data-r="' + ri + '" data-c="' + ci + '"';
    if (c.v == null) {
      if (C.emptyStyle === 'blank') return '<td' + attrs + '><div class="v x"></div></td>';
      return '<td' + attrs + '><div class="v e' + (c.tot ? ' ' + c.tot : '') + '">' + esc(C.emptyText) + '</div></td>';
    }
    var cls = 'v' + (c.tot ? ' ' + c.tot : '') + (c.v < 0 ? ' neg' : '');
    var st = '';
    var K = cfg.colors;
    var rg = m.range[m.scaleKey(c.mk)];
    if (K.mode !== 'none' && rg && (!c.tot || K.includeTotals) && rg[1] > rg[0]) {
      var t = (c.v - rg[0]) / (rg[1] - rg[0]);
      if (K.mode === 'heat') {
        var bg = Mv.mix(K.low, K.high, t);
        st = ' style="background:' + bg + ';border-color:transparent' + (K.autoText && Mv.luminance(bg) < 0.36 ? ';color:#FFFFFF' : '') + '"';
      } else {
        var lo = Math.min(0, rg[0]);
        var w = Math.round(Math.max(0, Math.min(1, (c.v - lo) / (rg[1] - lo))) * 100);
        st = ' style="background-image:linear-gradient(90deg,' + Mv.rgba(K.barColor, K.barOpacity / 100) + ' ' + w + '%,transparent ' + w + '%)"';
      }
    }
    return '<td' + attrs + '><div class="' + cls + '"' + st + '>' + esc(fmtValue(c.mk, c.v)) + '</div></td>';
  }

  function cornerText () {
    var H = cfg.headers;
    if (H.corner === 'none') return '';
    if (H.corner === 'custom') return H.cornerText;
    return model.levels.rows.map(levelName).join(' › ');
  }

  /** Column header rows: node, colspan, rowspan, per depth. */
  function colHeaderRows (m) {
    var hdr = []; for (var d = 0; d < m.C.depth; d++) hdr.push([]);
    (function walk (list) {
      list.forEach(function (n) {
        var leaf = !n.vis.length;
        hdr[n.depth].push({ n: n, cs: n.span, rs: leaf ? m.C.depth - n.depth : 1 });
        if (!leaf) walk(n.vis);
      });
    })(m.C.roots);
    return hdr;
  }

  function hClass (n, axis) {
    var leaf = !n.vis.length;
    return (axis === 'cols' ? 'ch' : 'rh') + (n.kind === 'group' ? ' gr' : !leaf && n.kind !== 'none' ? ' o' : '') + (n.kind === 'total' || n.gtotal ? ' tot' : '');
  }

  function drawMatrix (m) {
    var stepped = cfg.layout.rowHeaders === 'stepped';
    var rowCols = stepped ? 1 : m.R.depth;
    var p = [];
    p.push('<style>' + css() + '</style>');
    p.push('<table class="mv" id="grid"' + (cfg.layout.colWidth === 'fit' ? ' style="width:100%"' : '') + '><thead>');
    colHeaderRows(m).forEach(function (cells, d) {
      p.push('<tr>');
      if (d === 0) p.push('<th class="k" rowspan="' + m.C.depth + '" colspan="' + rowCols + '">' + esc(cornerText()) + '</th>');
      cells.forEach(function (x) {
        p.push('<th class="' + hClass(x.n, 'cols') + '" colspan="' + x.cs + '" rowspan="' + x.rs + '" data-h="cols" data-key="' + esc(x.n.key) + '">' + headerLabel('cols', x.n, m.allOpen) + '</th>');
      });
      p.push('</tr>');
    });
    p.push('</thead><tbody>');
    var ncol = m.C.leaves.length;
    if (stepped) {
      var ind = cfg.layout.indent;
      steppedRows(m).forEach(function (x) {
        var n = x.n;
        p.push('<tr><th class="' + hClass(n, 'rows') + '" data-h="rows" data-key="' + esc(n.key) + '" style="padding-left:' + (n.depth * ind + (cfg.cells.style === 'grid' ? 4 : cfg.cells.gap / 2)) + 'px">' + headerLabel('rows', n, m.allOpen) + '</th>');
        for (var ci = 0; ci < ncol; ci++) p.push(cellHtml(m, x.ri, ci));
        p.push('</tr>');
      });
    } else {
      m.R.leaves.forEach(function (leaf, ri) {
        p.push('<tr>');
        var chain = []; for (var a = leaf.parent; a; a = a.parent) chain.unshift(a);
        chain.forEach(function (a) {
          if (a.first === leaf) p.push('<th class="' + hClass(a, 'rows') + '" rowspan="' + a.span + '" style="vertical-align:top" data-h="rows" data-key="' + esc(a.key) + '">' + headerLabel('rows', a, m.allOpen) + '</th>');
        });
        p.push('<th class="' + hClass(leaf, 'rows') + '" colspan="' + (m.R.depth - leaf.depth) + '" data-h="rows" data-key="' + esc(leaf.key) + '">' + headerLabel('rows', leaf, m.allOpen) + '</th>');
        for (var ci = 0; ci < ncol; ci++) p.push(cellHtml(m, ri, ci));
        p.push('</tr>');
      });
    }
    p.push('</tbody></table>');
    var sc = el.scroll;
    var keep = [sc.scrollLeft, sc.scrollTop];
    sc.innerHTML = p.join('');
    el.table = sc.querySelector('table');
    el.hot = null;
    sc.scrollLeft = keep[0]; sc.scrollTop = keep[1];
    fillHeight();
    stick();
  }

  /**
   * Row height "Fill the height": when the matrix is shorter than the worksheet, every body row
   * grows by the same amount so the matrix reaches the bottom (tiles grow with their row).
   * A matrix taller than the worksheet scrolls as before.
   */
  function fillHeight () {
    var t = el.table;
    if (!t || cfg.layout.rowHeight !== 'fill' || !t.tBodies[0]) return;
    t.classList.add('fillh');
    // Only rows with values grow; rows that just name a group (stepped rows) keep their height.
    var all = Array.prototype.slice.call(t.tBodies[0].rows);
    var rows = all.filter(function (r) { return r.querySelector('td .v:not(.x)'); });
    if (!rows.length) rows = all;
    if (!rows.length) return;
    var spare = el.scroll.clientHeight - t.offsetHeight;
    if (spare < -1) { shrinkRows(t, rows, spare); return; }
    if (spare <= 1) return;
    var add = spare / rows.length;
    var hs = rows.map(function (r) { return r.getBoundingClientRect().height; });
    rows.forEach(function (r, i) { r.style.height = (hs[i] + add) + 'px'; });
    var pad = cfg.cells.style === 'grid' ? 0 : cfg.cells.gap;
    var tds = [];
    rows.forEach(function (r) { Array.prototype.push.apply(tds, r.querySelectorAll('td')); });
    var th = tds.map(function (td) { return td.clientHeight; });
    tds.forEach(function (td, i) { var v = td.firstChild; if (v) v.style.height = Math.max(0, th[i] - pad) + 'px'; });
    // Sub-pixel rounding can leave the table a few pixels too tall, which would show a scroll bar.
    var over = Math.ceil(t.getBoundingClientRect().height) - el.scroll.clientHeight;
    if (over > 0) shrinkRows(t, rows, -over);
  }

  /** Fill the height when the matrix is too tall: tiles lose their top / bottom padding and get shorter, down to one
   *  line of text. If that is still not enough, the matrix scrolls. */
  function shrinkRows (t, rows, spare) {
    var pad = cfg.cells.style === 'grid' ? 0 : cfg.cells.gap;
    var vs = [];
    rows.forEach(function (r) { Array.prototype.forEach.call(r.querySelectorAll('td .v'), function (v) { vs.push(v); }); });
    if (!vs.length) return;
    var lineH = Math.ceil(parseFloat(getComputedStyle(vs[0]).fontSize) * 1.25) || 14;
    var hs = rows.map(function (r) { return r.getBoundingClientRect().height; });
    var cut = Math.ceil(-spare / rows.length);
    rows.forEach(function (r, i) {
      var h = Math.max(lineH + pad, hs[i] - cut);
      Array.prototype.forEach.call(r.querySelectorAll('td .v'), function (v) {
        v.style.paddingTop = '0'; v.style.paddingBottom = '0'; v.style.minHeight = '0';
        v.style.height = Math.max(lineH, h - pad) + 'px';
      });
      // Row header text may wrap onto several lines; let it decide the row height only if it needs more.
    });
  }

  /** Frozen headers: each header row sticks at its own offset, each row-header column at its own left. */
  function stick () {
    var t = el.table;
    if (!t) return;
    var sc = el.scroll;
    t.classList.toggle('scrolls', !!cfg.layout.freeze && (sc.scrollHeight > sc.clientHeight + 1 || sc.scrollWidth > sc.clientWidth + 1));
    if (!cfg.layout.freeze) return;
    Array.prototype.forEach.call(t.querySelectorAll('thead tr'), function (tr) {
      Array.prototype.forEach.call(tr.children, function (th) { th.style.top = tr.offsetTop + 'px'; });
    });
    var k = t.querySelector('thead th.k');
    if (k) k.style.left = '0px';
    Array.prototype.forEach.call(t.querySelectorAll('tbody th'), function (th) { th.style.left = th.offsetLeft + 'px'; });
  }

  // ---------------------------------------------------------------------------
  // Expand / collapse
  // ---------------------------------------------------------------------------
  function toggle (axis, key) {
    var L = axis === 'rows' ? model.R : model.C;
    var n = L.byKey[key];
    if (!n || !n.expandable) return;
    state.open[axis][key] = !isOpen(axis, n, false);
    paint();
  }

  /** dir +1: open every closed member at the shallowest closed level; −1: close the deepest open level. */
  function levelStep (axis, dir) {
    if (!model) return;
    var L = axis === 'rows' ? model.R : model.C;
    var list = L.all.filter(function (n) { return n.expandable; });
    if (dir > 0) {
      var closed = list.filter(function (n) { return !isOpen(axis, n, false); });
      if (!closed.length) return;
      var d = Math.min.apply(null, closed.map(function (n) { return n.depth; }));
      closed.filter(function (n) { return n.depth === d; }).forEach(function (n) { state.open[axis][n.key] = true; });
    } else {
      var opened = list.filter(function (n) { return isOpen(axis, n, false) && n.vis !== n.cchildren && n.children !== n.cchildren; });
      if (!opened.length) return;
      var dd = Math.max.apply(null, opened.map(function (n) { return n.depth; }));
      opened.filter(function (n) { return n.depth === dd; }).forEach(function (n) { state.open[axis][n.key] = false; });
    }
    paint();
  }

  function setAll (axis, open) {
    if (!model) return;
    var L = axis === 'rows' ? model.R : model.C;
    var mark = function (list) { list.forEach(function (n) { if (n.expandable) state.open[axis][n.key] = open; mark(n.children); if (n.cchildren !== n.children) mark(n.cchildren); }); };
    mark(L.roots);
    paint();
  }

  function canExpand (axis) {
    return !!model && cfg.expand[axis] && (axis === 'rows' ? model.R : model.C).all.some(function (n) { return n.expandable; });
  }

  function paintToolbar (m) {
    var mode = cfg.expand.toolbar;
    var axes = ['rows', 'cols'].filter(canExpand);
    if (mode === 'never' || !axes.length) { el.toolbar.style.display = 'none'; el.toolbar.innerHTML = ''; return; }
    el.toolbar.style.display = '';
    el.card.classList.toggle('bar-hover', mode === 'hover');
    el.toolbar.innerHTML = axes.map(function (a) {
      return '<span class="grp"><span class="nm">' + (a === 'rows' ? 'Rows' : 'Columns') + '</span>' +
        '<button type="button" data-lvl="' + a + '" data-d="1" title="Expand one level">＋</button>' +
        '<button type="button" data-lvl="' + a + '" data-d="-1" title="Collapse one level">−</button>' +
        '<button type="button" data-all="' + a + '" data-v="1">Expand all</button>' +
        '<button type="button" data-all="' + a + '" data-v="0">Collapse all</button></span>';
    }).join('');
  }


  // ---------------------------------------------------------------------------
  // Hover, tooltip, clicks
  // ---------------------------------------------------------------------------
  function cellFromEvent (e) {
    var td = e.target.closest ? e.target.closest('td[data-r]') : null;
    if (!td || !model) return null;
    var ri = Number(td.getAttribute('data-r')); var ci = Number(td.getAttribute('data-c'));
    var c = model.cells[ri] && model.cells[ri][ci];
    return c ? { c: c, r: model.R.leaves[ri], col: model.C.leaves[ci], td: td } : null;
  }

  function headFromEvent (e) {
    var th = e.target.closest ? e.target.closest('th[data-h]') : null;
    if (!th || !model) return null;
    var axis = th.getAttribute('data-h');
    var n = (axis === 'rows' ? model.R : model.C).byKey[th.getAttribute('data-key')];
    return n ? { axis: axis, n: n, th: th } : null;
  }

  function setHover (td) {
    if (el.hot === td) return;
    if (el.hot) el.hot.classList.remove('hot');
    el.hot = td;
    if (td) td.classList.add('hot');
  }

  function onHover (e) {
    if (!cfg || el.menu.style.display === 'block') return;
    var d = cellFromEvent(e);
    if (!d) { hideTooltip(); setHover(null); return; }
    setHover(d.td);
    if (cfg.interaction.tableauTooltip && !state.ttOff) {
      el.tooltip.style.display = 'none';
      var ix = d.c.ix;
      if (ix == null) { tableauTipOff(); return; }
      if (ix !== state.ttRow) {
        if (ExtCore.hoverTooltip(worksheet, ix, { x: e.clientX, y: e.clientY })) { state.ttRow = ix; return; }
        state.ttOff = true; // this Tableau has no such call: our own tooltip for the rest of the session
      } else return;
    }
    if (!cfg.tooltip.show) return;
    showTooltip(d, e.clientX, e.clientY);
  }

  function tableauTipOff () {
    if (state.ttRow != null) {
      state.ttRow = null;
      ExtCore.hoverTooltip(worksheet, null);
    }
  }

  function ttRow (name, val) {
    return '<div class="tt-row"><span class="nm">' + esc(name) + '</span><span class="vl">' + esc(val) + '</span></div>';
  }

  /** The members a header path stands for: [[field, member]]. */
  function pathOf (leaf) {
    var out = [];
    var chain = []; for (var a = leaf; a; a = a.parent) chain.unshift(a);
    chain.forEach(function (n) {
      if (n.kind === 'dim') out.push([raw.dims[n.level].name, n.label]);
      // A grand total over row/column groups has no field (level -1): show it under "Total".
      else if (n.kind === 'total') out.push([raw.dims[n.level] ? raw.dims[n.level].name : 'Total', n.label]);
      else if (n.kind === 'group') out.push(['Group', n.label]);
    });
    return out;
  }

  function showTooltip (d, x, y) {
    var tt = el.tooltip;
    var c = d.c;
    var h = [];
    var mc = M[c.mk];
    if (cfg.tooltip.path) {
      var rows = pathOf(d.r).concat(pathOf(d.col));
      if (rows.length) h.push('<div class="tt-rows" style="margin:0 0 6px;border:0;padding:0">' + rows.map(function (r) { return ttRow(r[0], r[1]); }).join('') + '</div>');
    }
    h.push('<div class="tt-series">' + esc(mc ? mc.label : '') + '</div>');
    h.push('<div class="tt-value">' + (c.v == null ? 'No data' : esc(fmtValue(c.mk, c.v, { full: cfg.tooltip.fullNumbers }))) + '</div>');
    var collapsed = [d.r, d.col].some(function (n) { return n.kind === 'group'; });
    if (collapsed) h.push('<div class="tt-note">Shown while the group is collapsed</div>');
    if (mc && mc.mixed) h.push('<div class="tt-note">The group\'s measures have different units</div>');
    if (c.v == null && mc && !mc.virtual && mc.roll === 'none' && c.n > 1) h.push('<div class="tt-note">No total: pick a roll-up for this measure in Format → Measures</div>');
    if (cfg.tooltip.roll && mc && (mc.virtual || c.n > 1)) h.push('<div class="tt-note">' + esc(mc.virtual ? mc.roll : 'Total of ' + c.n + ' values: ' + rollLabel(c.mk)) + '</div>');
    tt.innerHTML = h.join('');
    tt.style.fontFamily = Mv.fontStack(cfg.numbers.font);
    tt.style.display = 'block';
    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    var size = ExtCore.fitTooltip(tt);
    var tw = size.w;
    var th = size.h;
    var left = Math.min(Math.max(4, x + 14), vw - tw - 4);
    var top = y - th - 12;
    if (top < 4) top = Math.min(y + 18, vh - th - 4);
    tt.style.left = left + 'px';
    tt.style.top = Math.max(4, top) + 'px';
  }

  function hideTooltip () {
    if (el.tooltip) el.tooltip.style.display = 'none';
    tableauTipOff();
  }

  function onClick (e) {
    if (!model) return;
    var tg = e.target.closest ? e.target.closest('[data-tog]') : null;
    if (tg) { toggle(tg.getAttribute('data-tog'), tg.getAttribute('data-key')); return; }
    var hd = headFromEvent(e);
    if (hd) {
      if (cfg.expand.click === 'header' && hd.n.expandable && cfg.expand[hd.axis]) { toggle(hd.axis, hd.n.key); return; }
      if (cfg.interaction.selectInTableau && hd.n.kind === 'dim') selectInTableau(hd.n.f);
      return;
    }
    var d = cellFromEvent(e);
    if (d && cfg.interaction.selectInTableau && d.c.v != null) selectInTableau(mergeF(d.r.f, d.col.f));
  }

  function onDblClick (e) {
    if (!cfg || cfg.interaction.dblclick !== 'format') return;
    if (e.target.closest && e.target.closest('[data-tog]')) return;
    if (cellFromEvent(e)) { openDialog({ tab: 'cells' }); return; }
    var hd = headFromEvent(e);
    if (hd) openDialog({ tab: hd.n.kind === 'group' || hd.n.kind === 'measure' ? 'groups' : 'headers' });
  }

  /** Selects the members a cell or header stands for, by the raw values of the summary data. */
  function selectInTableau (f) {
    var sel = [];
    f.forEach(function (code, i) {
      var d = raw.dims[i];
      if (code == null || !d.fieldName) return;
      var codes = Array.isArray(code) ? code : [code]; // a member group selects all its members
      sel.push({ fieldName: d.fieldName, value: codes.map(function (c) { return d.raws[c]; }) });
    });
    if (sel.length) ExtCore.select(worksheet, sel, 'Measure Values Matrix');
  }

  function onToolbar (e) {
    var b = e.target.closest ? e.target.closest('button') : null;
    if (!b) return;
    if (b.hasAttribute('data-lvl')) levelStep(b.getAttribute('data-lvl'), Number(b.getAttribute('data-d')));
    if (b.hasAttribute('data-all')) setAll(b.getAttribute('data-all'), b.getAttribute('data-v') === '1');
  }

  function defaultTitle () {
    var top = model && model.tree ? model.tree.filter(function (t) { return t.kind === 'group'; }).map(function (t) { return t.name; }) : [];
    if (top.length) return top.join(' · ');
    if (raw && raw.measures.length === 1) return M[raw.measures[0].key] ? M[raw.measures[0].key].label : raw.measures[0].label;
    return 'Measure values';
  }


  function applyFont (node, f) {
    node.style.fontFamily = Mv.fontStack(f.font);
    node.style.fontSize = f.size + 'px';
    node.style.fontWeight = String(f.weight);
    node.style.fontStyle = f.italic ? 'italic' : 'normal';
    if (f.color) node.style.color = f.color;
  }

  function paintCard () {
    var c = cfg.card;
    el.card.style.padding = c.padding + 'px';
    el.card.style.backgroundColor = c.bgOpacity > 0 ? Mv.rgba(c.bgColor, c.bgOpacity / 100) : 'transparent';
    el.card.style.borderRadius = ExtCore.cardRadius(c);
    el.body.style.marginTop = c.gap + 'px';
    el.plot.style.backgroundColor = c.plotBgOpacity > 0 ? Mv.rgba(c.plotBg, c.plotBgOpacity / 100) : 'transparent';
  }

  function paintHeader () {
    var ic = cfg.icon;
    var showIcon = ic.show && (ic.source === 'builtin' || ic.dataUrl);
    el.card.classList.toggle('no-icon', !showIcon);
    el.icon.style.display = showIcon ? '' : 'none';
    el.icon.innerHTML = '';

    if (showIcon) {
      if (ic.source === 'builtin') {
        var r = Mv.iconHtml(ic.builtinId, ic.color, iconTarget());
        el.icon.innerHTML = r.html;
        setIconBox(r.w, r.h);
      } else {
        var img = new Image();
        img.alt = '';
        img.onload = function () { sizeImageIcon(img); };
        img.src = ic.dataUrl;
        el.icon.appendChild(img);
        if (img.complete) sizeImageIcon(img);
      }
    }

    var t = cfg.title;
    applyFont(el.title, t);
    el.title.textContent = ExtText.fill(t.text) || defaultTitle();
    el.title.style.textAlign = t.align || 'left';
    el.title.style.display = t.show === false ? 'none' : '';

    var ex = cfg.explanation;
    var hasText = ex.show && !!ex.text;
    applyFont(el.explanation, ex);
    el.explanation.style.textAlign = t.align || 'left';
    el.explanation.textContent = hasText ? ExtText.fill(ex.text) : ' ';
    el.explanation.style.display = hasText || ex.reserveSpace ? '' : 'none';

    var headVisible = showIcon || t.show !== false || hasText || ex.reserveSpace;
    el.card.classList.toggle('no-head', !headVisible);
    if (!headVisible) el.body.style.marginTop = '0px';
    updateIconSpan();
  }

  function sizeImageIcon (img) {
    var t = iconTarget();
    var w = img.naturalWidth || t;
    var h = img.naturalHeight || t;
    var W, H;
    if (w >= h) { W = t; H = Math.max(1, Math.round(t * h / w)); } else { H = t; W = Math.max(1, Math.round(t * w / h)); }
    img.style.width = W + 'px';
    img.style.height = H + 'px';
    setIconBox(W, H);
  }

  function iconTarget () {
    var n = Number(cfg.icon.size);
    return isFinite(n) && n > 0 ? Math.max(8, Math.min(128, n)) : 24;
  }

  var iconBoxH = 0;
  function setIconBox (w, h) {
    el.icon.style.width = w + 'px';
    el.icon.style.height = h + 'px';
    iconBoxH = h;
    updateIconSpan();
  }

  function updateIconSpan () {
    var head = el.icon.parentNode;
    var titleH = el.title.offsetHeight || 19;
    var hasExplanation = el.explanation.style.display !== 'none';
    head.classList.toggle('icon-span', hasExplanation && iconBoxH > titleH * 1.5);
  }

  function paintTools () {
    var mode = cfg.export.button;
    el.tools.style.display = mode === 'never' ? 'none' : '';
    el.card.classList.toggle('tools-hover', mode === 'hover');
    el.card.classList.toggle('tools-always', mode === 'always');
  }

  // ---------------------------------------------------------------------------
  // Table

  // ---------------------------------------------------------------------------
  // Right-click menu, export menu, toast

  // ---------------------------------------------------------------------------
  // Right-click menu, export menu
  // ---------------------------------------------------------------------------
  function exportItems () {
    return [
      { head: 'Export' },
      ['Excel — matrix as shown (.xlsx)', function () { exportXlsx('visual'); }],
      ['Excel — data (.xlsx)', function () { exportXlsx('data'); }],
      ['CSV — matrix as shown (.csv)', function () { exportCsv('grid'); }],
      ['CSV — data (.csv)', function () { exportCsv('data'); }],
      null,
      ['Copy matrix (paste into Excel)', copyTable]
    ].concat(pictureItems());
  }

  // ---------------------------------------------------------------------------
  // Export: what is shown (CSV / XLSX), the data behind it, copy to clipboard
  // ---------------------------------------------------------------------------

  /** The model to export: as on screen, or with everything expanded (Format → Export → Rows). */
  function exportModel () {
    return cfg.export.rows === 'all' ? buildModel(true) : model;
  }

  /**
   * The matrix as a sheet: cells [[{ t, v, mk, kind: k|ch|rh|v, n, tot }]], merges [[r0,c0,r1,c1]],
   * header rows / columns. Used by the CSV, Excel and copy exports.
   */
  function sheetGrid (m) {
    var stepped = cfg.layout.rowHeaders === 'stepped';
    var rc = stepped ? 1 : m.R.depth;
    var hr = m.C.depth;
    var cells = []; var merges = [];
    var put = function (r, c, o) { (cells[r] = cells[r] || [])[c] = o; };
    put(0, 0, { t: cornerText(), kind: 'k' });
    if (rc > 1 || hr > 1) merges.push([0, 0, hr - 1, rc - 1]);
    var colStart = new Map();
    m.C.leaves.forEach(function (l, i) { colStart.set(l, i); });
    colHeaderRows(m).forEach(function (row, d) {
      row.forEach(function (x) {
        var c0 = rc + colStart.get(x.n.first);
        put(d, c0, { t: x.n.label, kind: 'ch', n: x.n });
        if (x.cs > 1 || x.rs > 1) merges.push([d, c0, d + x.rs - 1, c0 + x.cs - 1]);
      });
    });
    var r = hr;
    var vals = function (ri) {
      m.C.leaves.forEach(function (c, ci) {
        var cell = ri == null ? null : m.cells[ri][ci];
        put(r, rc + ci, cell && !cell.none ? { t: cell.v == null ? '' : fmtValue(cell.mk, cell.v), v: cell.v, mk: cell.mk, kind: 'v', tot: cell.tot } : { t: '', kind: 'v' });
      });
    };
    if (stepped) {
      steppedRows(m).forEach(function (x) {
        put(r, 0, { t: new Array(x.n.depth + 1).join('    ') + x.n.label, kind: 'rh', n: x.n });
        vals(x.ri);
        r++;
      });
    } else {
      m.R.leaves.forEach(function (leaf, ri) {
        var chain = []; for (var a = leaf.parent; a; a = a.parent) chain.unshift(a);
        chain.forEach(function (a) {
          if (a.first !== leaf) return;
          put(r, a.depth, { t: a.label, kind: 'rh', n: a });
          if (a.span > 1) merges.push([r, a.depth, r + a.span - 1, a.depth]);
        });
        put(r, leaf.depth, { t: leaf.label, kind: 'rh', n: leaf });
        if (rc - leaf.depth > 1) merges.push([r, leaf.depth, r, rc - 1]);
        vals(ri);
        r++;
      });
    }
    return { cells: cells, merges: merges, hr: hr, rc: rc, nRows: r, nCols: rc + m.C.leaves.length };
  }

  function gridRows (m) {
    var g = sheetGrid(m);
    var out = [];
    for (var r = 0; r < g.nRows; r++) {
      var line = [];
      for (var c = 0; c < g.nCols; c++) { var x = g.cells[r] && g.cells[r][c]; line.push(x ? x.t : ''); }
      out.push(line);
    }
    return out;
  }

  function baseName () {
    var n = cfg.export.fileName || (ExtText.fill(cfg.title.text) || defaultTitle());
    n = String(n).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Measure values';
    var dt = new Date();
    return n + ' ' + dt.getFullYear() + '-' + ('0' + (dt.getMonth() + 1)).slice(-2) + '-' + ('0' + dt.getDate()).slice(-2);
  }

  function saved (ok, name) {
    if (ok) toast('Downloaded ' + name + '. If nothing appeared (Tableau Desktop can block downloads), use “Copy matrix” and paste into Excel.');
    else toast('Download isn’t available here. Use “Copy matrix” and paste into Excel.', true);
  }

  function pt (px) { return Math.round(Number(px) * 0.75 * 10) / 10; }

  function fontSpec (s, colorOver) {
    return { name: String(s.font || cfg.numbers.font || 'Lato'), size: pt(s.size), bold: Number(s.weight) >= 600, italic: !!s.italic, color: colorOver || s.color };
  }

  /** The matrix as sheet cells, the way it is drawn (fills, number formats, merged headers). */
  function visualSheet (m) {
    var g = sheetGrid(m);
    var H = cfg.headers; var C = cfg.cells;
    var cells = []; var merges = []; var heights = [];
    var top = 0;
    var put = function (r, c, v) { (cells[r] = cells[r] || [])[c] = v; };
    if (cfg.export.includeTitle) {
      if (cfg.title.show !== false) {
        put(0, 0, { v: ExtText.fill(cfg.title.text) || defaultTitle(), s: { font: fontSpec(cfg.title) } });
        if (g.nCols > 1) merges.push([0, 0, 0, g.nCols - 1]);
        heights[0] = Math.max(20, cfg.title.size * 1.6);
        top = 1;
      }
      if (cfg.explanation.show && cfg.explanation.text) {
        put(top, 0, { v: ExtText.fill(cfg.explanation.text), s: { font: fontSpec(cfg.explanation) } });
        if (g.nCols > 1) merges.push([top, 0, top, g.nCols - 1]);
        top++;
      }
      if (top) top++;
    }
    var fill = function (tot) { return tot === 'g' ? C.grandBg : tot === 't' ? C.totalBg : tot === 's' ? C.groupBg : C.style === 'tiles' ? C.bg : null; };
    for (var r = 0; r < g.nRows; r++) {
      for (var c = 0; c < g.nCols; c++) {
        var x = g.cells[r] && g.cells[r][c];
        if (!x) continue;
        var o;
        if (x.kind === 'v') {
          if (x.v == null) { o = x.t ? { v: x.t } : null; } else {
            var mc = M[x.mk];
            var f = mc && !mc.mixed && mc.fmt ? mc.fmt : null;
            o = { v: f ? Mv.excelValue(x.v, f) : x.v, s: { font: fontSpec(C.main, x.v < 0 && C.negRed ? C.negColor : null), fill: fill(x.tot), align: { h: C.align, v: 'middle' }, numFmt: f ? Mv.excelNumFmt(f, x.v) : 'General' } };
            if (x.tot && C.totalBold) o.s.font.bold = true;
          }
        } else if (x.kind === 'ch') {
          var st = x.n.kind === 'group' ? H.group : x.n.vis && x.n.vis.length ? H.colOuter : H.col;
          o = { v: st.upper ? String(x.t).toUpperCase() : x.t, s: { font: fontSpec(st), align: { h: H.colAlign, v: 'bottom', wrap: true } } };
        } else if (x.kind === 'rh') {
          var rs = x.n.kind === 'group' ? H.group : x.n.vis && x.n.vis.length ? H.rowOuter : H.row;
          o = { v: x.t, s: { font: fontSpec(rs), align: { h: 'left', v: 'top' } } };
          if (x.n.kind === 'total') o.s.font.bold = true;
        } else {
          o = { v: x.t, s: { font: fontSpec(H.cornerStyle), align: { h: 'left', v: 'bottom' } } };
        }
        if (o) put(top + r, c, o);
      }
    }
    g.merges.forEach(function (mm) { merges.push([mm[0] + top, mm[1], mm[2] + top, mm[3]]); });
    var widths = [];
    for (var k = 0; k < g.nCols; k++) widths[k] = k < g.rc ? (g.rc === 1 ? 200 : 120) : 96;
    return { name: 'Matrix', cells: cells, merges: merges, colWidths: widths, rowHeights: heights, freeze: { rows: top + g.hr, cols: g.rc }, gridLines: false };
  }

  /** One row per dimension combination and measure: the numbers behind the matrix. */
  function dataTable () {
    var head = raw.dims.map(function (d) { return d.name; }).concat(['Measure', 'Value']);
    var rows = [];
    raw.recs.forEach(function (r) {
      raw.measures.forEach(function (m) {
        var v = r.m[m.key];
        if (v === undefined) return;
        rows.push(r.c.map(function (code, i) { return raw.dims[i].members[code]; }).concat([M[m.key] ? M[m.key].label : m.label, v]));
      });
    });
    return { head: head, rows: rows, nText: raw.dims.length + 1 };
  }

  function exportXlsx (kind) {
    if (!model) return;
    var name = baseName() + '.xlsx';
    try {
      var sheet;
      if (kind === 'data') {
        var d = dataTable();
        var hs = { font: { name: 'Calibri', size: 11, bold: true, color: '#FFFFFF' }, fill: '#27357E', align: { v: 'middle', wrap: true } };
        var cells = [d.head.map(function (x) { return { v: x, s: hs }; })];
        d.rows.forEach(function (rec) {
          cells.push(rec.map(function (v, i) { return v == null ? null : i < d.nText ? { v: v } : { v: v, s: { numFmt: 'General' } }; }));
        });
        var widths = d.head.map(function (h) { return Math.min(300, Math.max(72, String(h).length * 8 + 18)); });
        sheet = { name: 'Data', cells: cells, colWidths: widths, freeze: { rows: 1, cols: 0 }, autoFilter: 'A1:' + MvExport.colName(d.head.length - 1) + (d.rows.length + 1) };
      } else {
        sheet = visualSheet(exportModel());
      }
      saved(MvExport.download(MvExport.xlsx([sheet]), name), name);
    } catch (e) {
      console.error('Measure Values Matrix: Excel export failed', e);
      toast('Excel export failed: ' + (e && e.message), true);
    }
  }

  function exportCsv (kind) {
    if (!model) return;
    var name = baseName() + '.csv';
    try {
      var rows;
      if (kind === 'data') { var d = dataTable(); rows = [d.head].concat(d.rows); } else rows = gridRows(exportModel());
      saved(MvExport.download(MvExport.csv(rows), name, 'text/csv;charset=utf-8'), name);
    } catch (e) {
      console.error('Measure Values Matrix: CSV export failed', e);
      toast('CSV export failed: ' + (e && e.message), true);
    }
  }

  /** Copies the matrix as an HTML table (keeps fills in Excel) plus tab-separated text. */
  function copyTable () {
    if (!model) return;
    var m = exportModel();
    var g = sheetGrid(m);
    var C = cfg.cells;
    var covered = {};
    g.merges.forEach(function (mm) { for (var r = mm[0]; r <= mm[2]; r++) for (var c = mm[1]; c <= mm[3]; c++) if (r !== mm[0] || c !== mm[1]) covered[r + ',' + c] = true; });
    var spanOf = {};
    g.merges.forEach(function (mm) { spanOf[mm[0] + ',' + mm[1]] = ' rowspan="' + (mm[2] - mm[0] + 1) + '" colspan="' + (mm[3] - mm[1] + 1) + '"'; });
    var html = ['<table style="border-collapse:collapse">'];
    for (var r = 0; r < g.nRows; r++) {
      html.push('<tr>');
      for (var c = 0; c < g.nCols; c++) {
        if (covered[r + ',' + c]) continue;
        var x = g.cells[r] && g.cells[r][c];
        var st = 'font-family:Calibri;font-size:11pt;padding:3px 6px;';
        if (!x || x.kind !== 'v') st += 'font-weight:bold;';
        else { st += 'text-align:right;'; if (x.tot) st += 'background:' + (x.tot === 'g' ? C.grandBg : x.tot === 't' ? C.totalBg : C.groupBg) + ';'; }
        html.push('<td' + (spanOf[r + ',' + c] || '') + ' style="' + st + '">' + esc(x ? x.t : '') + '</td>');
      }
      html.push('</tr>');
    }
    html.push('</table>');
    var text = gridRows(m).map(function (l) { return l.join('\t'); }).join('\n');
    copyRich(html.join(''), text, 'Matrix copied. Paste it into Excel, Sheets or an email.');
  }


  /** "Save as picture" entries (PNG only: the grid is HTML). full: the whole scrollable grid, not just what is visible. */
  function pictureItems () {
    if (!cfg.export.picture || !window.ExtSnapshot) return [];
    var out = [null];
    ExtSnapshot.menuItems({ element: el.card, title: function () { return cfg.export.fileName || ExtText.fill(cfg.title.text) || defaultTitle(); }, full: true }).forEach(function (it) {
      out.push([it.label, function () {
        var p;
        try { p = it.run(); } catch (e) { p = Promise.reject(e); }
        if (p && p.catch) p.catch(function (err) { console.error(err); toast('Couldn’t save the picture. ' + (err && err.message ? err.message : ''), true); });
      }]);
    });
    return out;
  }

  function showMenu (items, x, y, alignRight) {
    var m = el.menu;
    m.innerHTML = '';
    var prevSep = true;
    items.forEach(function (it, i) {
      if (!it) {
        var nextReal = items.slice(i + 1).some(Boolean);
        if (!prevSep && nextReal) m.appendChild(document.createElement('hr'));
        prevSep = true; return;
      }
      prevSep = false;
      if (it.head) { var hd = document.createElement('div'); hd.className = 'menu-head'; hd.textContent = it.head; m.appendChild(hd); return; }
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = it[0];
      btn.addEventListener('click', function () { hideMenu(); it[1](); });
      m.appendChild(btn);
    });
    m.style.display = 'block';
    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    var left = alignRight ? x - m.offsetWidth : x;
    m.style.left = Math.max(2, Math.min(left, vw - m.offsetWidth - 4)) + 'px';
    m.style.top = Math.max(2, Math.min(y, vh - m.offsetHeight - 4)) + 'px';
  }

  function hideMenu () {
    if (el.menu) el.menu.style.display = 'none';
  }

  var toastTimer = null;
  function toast (text, error) {
    el.toast.textContent = text;
    el.toast.classList.toggle('is-error', !!error);
    el.toast.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.style.display = 'none'; }, error ? 7000 : 4500);
  }

  // ---------------------------------------------------------------------------

  function copyRich (html, text, msg) {
    var done = false;
    var handler = function (e) {
      try {
        e.clipboardData.setData('text/html', html);
        e.clipboardData.setData('text/plain', text);
        e.preventDefault();
        done = true;
      } catch (x) { /* fall back below */ }
    };
    document.addEventListener('copy', handler);
    try { document.execCommand('copy'); } catch (x) { /* ignore */ }
    document.removeEventListener('copy', handler);
    if (done) { toast(msg); return; }
    if (navigator.clipboard && window.ClipboardItem) {
      navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })])
        .then(function () { toast(msg); }, function () { toast('Couldn’t copy here. Use an export instead.', true); });
    } else {
      toast('Couldn’t copy here. Use an export instead.', true);
    }
  }

  // ---------------------------------------------------------------------------
  function showEmpty (html) {
    el.card.classList.add('is-empty');
    hideTooltip();
    el.hint.innerHTML = html;
  }

  window.MeasureValuesMatrix = {
    init: init,
    _state: state,
    _model: function () { return model; },
    _raw: function () { return raw; },
    _export: { csv: function () { return gridRows(exportModel()); }, sheet: function () { return visualSheet(exportModel()); }, data: function () { return dataTable(); } }
  };
})();
