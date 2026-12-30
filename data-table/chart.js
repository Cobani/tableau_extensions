'use strict';

/**
 * Data Table — Tableau Viz Extension.
 *
 * Marks card tiles (declared in extension.json):
 *   columns  Columns: dimensions and measures, one table column each, in this order.
 *   levels   Sub-levels: dimensions a column can open into (Format → Columns → Hierarchy).
 *   extra    Extra fields: used by columns (second text, symbol condition, weights, formulas).
 *   tooltip  Tableau's own Tooltip tile: listed in the hover tooltip.
 *
 * model.js turns the summary data into rows (sub-levels, totals, filters, sorting); this file reads
 * Tableau, draws, and handles the mouse. Header (icon, title, explanation) and card options are the
 * same as in the other extensions; everything else is set in the Format dialog (configure.html).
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

  /** In-memory state (not saved). */
  var state = {
    sorts: [], // [{ key, dir }] clicked in the headers
    filters: {}, // field key → { in, min, max } picked in the header lists
    open: {}, // row key → column key it is opened by, '' = closed by the viewer
    sel: [], // keys of the selected rows
    widths: null, // column key → px while dragging, and for the session where the workbook can't be saved (viewers)
    rowH: 0, // row height while dragging, and for the session like widths; 0 = the setting
    plain: false, // drawing for a picture: nothing frozen
    drawn: 0, // rows in the page so far (more are added while scrolling)
    ttRow: null, // summary-data row index Tableau's own tooltip is showing for
    ttOff: false // this Tableau has no hoverTupleAsync: use our own tooltip
  };

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  function init () {
    ['card', 'icon', 'title', 'explanation', 'tools', 'exportBtn', 'body', 'plot', 'scroll', 'hint', 'tooltip', 'menu', 'toast', 'filter', 'clearBtn'].forEach(function (id) {
      el[id] = document.getElementById(id);
    });

    el.scroll.addEventListener('mousemove', onHover);
    el.scroll.addEventListener('mouseleave', function () { hideTooltip(); });
    el.scroll.addEventListener('click', onClick);
    el.scroll.addEventListener('dblclick', onDblClick);
    el.scroll.addEventListener('pointerdown', onResizeStart);
    el.scroll.addEventListener('mousemove', showEdge);
    // Scroll events don't bubble: caught on the way down. The frozen parts follow sideways.
    el.scroll.addEventListener('scroll', function (e) { if (e.target === el.sb) { hideTooltip(); followScroll(); drawMore(); } }, true);
    el.clearBtn.addEventListener('click', function (e) { e.stopPropagation(); clearFilters(); });
    el.exportBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var r = el.exportBtn.getBoundingClientRect();
      showMenu(exportItems(), r.right, r.bottom + 4, true);
    });
    document.addEventListener('mousedown', function (e) {
      if (!el.menu.contains(e.target) && e.target !== el.exportBtn) hideMenu();
      if (!el.filter.contains(e.target) && !(e.target.closest && e.target.closest('.flt'))) closeFilter();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { hideMenu(); hideTooltip(); closeFilter(); } });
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
    ExtCore.formatMenu({ open: function () { openDialog(null); }, enabled: function () { return initDone && !!cfg && cfg.interaction.rightClickMenu !== false; }, before: function () { hideTooltip(); closeFilter(); } });

    if (window.ExtTiming) ExtTiming.mark('initializeAsync start', boot.attempt ? 'reload #' + boot.attempt : '');
    return tableau.extensions.initializeAsync({ configure: function () { return openDialog(null); } }).then(function () {
      initDone = true;
      clearTimeout(watchdog);
      clearTimeout(hintTimer);
      boot.ok();
      if (window.ExtTiming) ExtTiming.mark('initializeAsync done (Tableau handshake)');
      worksheet = tableau.extensions.worksheetContent.worksheet;
      cfg = Dt.read();

      worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, function () { refresh(); });
      // The ! panel's Reload: re-read the data in place (a frame reload loses Tableau's handshake).
      if (boot.onReload) boot.onReload(function () { refresh(); });
      tableau.extensions.settings.addEventListener(
        tableau.TableauEventType.SettingsChanged,
        function () { cfg = Dt.read(); if (limitChanged()) refresh(); else paint(); }
      );

      ExtParams.init({
        worksheet: worksheet,
        host: el.card,
        settings: function () { return cfg && cfg.paramControls; },
        onLayout: function () { paint(); },
        iconHtml: Dt.iconHtml
      });
      if (window.ResizeObserver) {
        new ResizeObserver(function () { schedule(); }).observe(document.body);
      } else {
        window.addEventListener('resize', schedule);
      }
      return refresh();
    }).catch(function (err) {
      if (initDone) {
        console.error('Data Table failed to start:', err);
        showEmpty('Could not initialize the extension. Click the ! mark in the corner for details.');
        return;
      }
      initDone = true;
      clearTimeout(watchdog);
      clearTimeout(hintTimer);
      console.error('Data Table failed to initialize:', err);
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
    closeFilter();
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
      if (!closed) console.warn('Data Table dialog:', err && err.message);
    });
  }


  /** What the dialog needs to know: every field and what it holds. */
  function dialogInfo (focus) {
    var info = { focus: focus || null, fields: [] };
    if (!raw) return info;
    info.fields = raw.fields.map(function (f) {
      var d = Dt.defaultRoll(f.agg);
      return {
        key: f.key, name: f.name, role: f.role, tile: f.tile, agg: f.agg, date: f.date, roll: d.roll, warn: d.warn,
        samples: f.samples.slice(0, 12), members: f.role === 'dim' ? Object.keys(f.members).slice(0, 200) : []
      };
    });
    return info;
  }

  // ---------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------
  // Custom tiles (extension.json) and Tableau's own Tooltip tile.
  var TILES = ['columns', 'levels', 'extra', 'tooltip'];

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

      var mv = fields.columns.concat(fields.extra).some(function (f) { return /^measure (names|values)$/i.test(String(f.name || '').trim()); });
      if (!fields.columns.length || mv) {
        raw = null;
        if (first) { T.mark('tiles missing'); T.done('Data Table load timings'); }
        showEmpty(mv
          ? 'Measure Names and Measure Values can’t be table columns.<br>Drop the measures themselves on <b>Columns</b>, one pill each (select several in the Data pane and drag them together).'
          : 'Drag dimensions and measures onto <b>Columns</b>, in the order the table should show them.<br>' +
            'Optional: dimensions on <b>Sub-levels</b> make rows expand (e.g. Region, then Store); <b>Extra fields</b> can be used inside other columns.');
        return;
      }

      var table = results[1];
      if (table && table.error) throw table.error;

      ExtFields.follow({ cfg: function () { return cfg; }, write: Dt.write, fields: fields, table: table }); // settings of renamed fields
      raw = extract(table, fields);
      var tp = performance.now();
      paint();
      if (first) {
        T.mark('live result drawn', 'draw ' + Math.round(performance.now() - tp) + ' ms');
        T.done('Data Table load timings');
      } else {
        T.line('refresh #' + token + ': fields ' + tFields + ' ms, data ' + tData + ' ms (' +
          (table.data ? table.data.length : 0) + ' rows), draw ' + Math.round(performance.now() - tp) + ' ms');
      }
    } catch (err) {
      console.error('Data Table render failed:', err);
      if (first) { T.mark('render failed', err && err.message); T.done('Data Table load timings'); }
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
   * rows; 0 = all). When rows were left out, a small note says so in the corner.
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

  function isDateCol (c) { return /date/i.test(String(c.dataType || '')); }

  // ---------------------------------------------------------------------------
  // Extract: summary data → fields and records (see model.js)
  // ---------------------------------------------------------------------------
  function cellText (cell) {
    if (!cell) return 'Null';
    var f = cell.formattedValue;
    if (f == null || f === '%null%') f = cell.value;
    return f == null || f === '%null%' ? 'Null' : String(f);
  }

  /** The raw value to compare and select by; Tableau writes nulls as null or '%null%'. */
  function rawValue (cell) {
    var v = cell ? cell.value : null;
    return v == null || v === '%null%' ? null : v;
  }

  /** ms of a date cell. The ISO text comes first: it has no time zone, a Date object can shift the day. */
  function dateMs (cell) {
    if (!cell) return null;
    var d = /^\d{4}-\d{2}-\d{2}/.test(String(cell.value)) ? Dt.parseDate(cell.value) : Dt.parseDate(cell.nativeValue != null ? cell.nativeValue : cell.value);
    return d ? d.getTime() : null;
  }

  var IS_AGG = /^(SUM|AVG|MIN|MAX|CNT|CNTD|COUNT|COUNTD|MEDIAN|AGG|ATTR|STDEVP?|VARP?|PERCENTILE)\(/i;

  function extract (table, fields) {
    var reqs = [];
    TILES.forEach(function (t) { fields[t].forEach(function (f) { reqs.push({ tile: t, field: f }); }); });
    var taken = [];
    reqs.forEach(function (r) {
      r.measure = r.field.role ? /measure/i.test(r.field.role) : IS_AGG.test(String(r.field.name || ''));
      r.col = findColumn(table, r.field, taken);
      if (r.col) { taken.push(r.col); return; }
      // The same field on two tiles comes as one data column.
      var twin = reqs.find(function (x) { return x !== r && x.col && x.field.name === r.field.name; });
      if (twin) r.col = twin.col;
    });
    // Renamed pills: what is left over goes by position, dimensions and measures apart.
    var guessed = [];
    reqs.forEach(function (r) {
      if (r.col) return;
      var free = table.columns.filter(function (c) { return taken.indexOf(c) < 0 && !isMN(c); });
      r.col = free.find(function (c) { return isNumericCol(c) === r.measure; }) || free[0] || null;
      if (r.col) { taken.push(r.col); guessed.push(r.field.name + ' → ' + r.col.fieldName); }
    });
    if (guessed.length && !extract.logged) {
      extract.logged = true;
      console.info('Data Table: matched renamed fields by position:', guessed);
    }

    var keys = {};
    var out = [];
    reqs.forEach(function (r) {
      if (!r.col) return;
      var name = cleanName(r.field.name, { alias: true });
      var key = keys[name] ? String(r.field.name) : name; // SUM(Sales) and AVG(Sales): the second keeps its full name
      if (keys[key]) return; // the same pill twice
      keys[key] = true;
      out.push({
        key: key, name: key, tile: r.tile, col: r.col, fieldName: r.col.fieldName,
        role: isNumericCol(r.col) && r.measure ? 'measure' : 'dim',
        agg: r.measure ? (Dt.aggOf(r.field.name) || Dt.aggOf(r.col.fieldName)) : '',
        date: isDateCol(r.col), noSelect: !!r.measure, members: {}, samples: []
      });
    });

    var recs = [];
    var data = table.data || [];
    // Summary data arrives last-to-first: read it backwards so rows keep the order of the worksheet.
    for (var i = data.length - 1; i >= 0; i--) {
      var rec = { t: [], r: [], n: [], ix: i };
      out.forEach(function (f, k) {
        var cell = data[i][f.col.index];
        var text = cellText(cell);
        var num = f.date ? dateMs(cell) : f.role === 'measure' || isNumericCol(f.col) ? toNumber(cell) : null;
        rec.t[k] = text;
        rec.r[k] = rawValue(cell);
        rec.n[k] = num != null && isFinite(num) ? num : null;
        if (f.role === 'dim') { if (f.members[text] === undefined) f.members[text] = Object.keys(f.members).length; }
        if (f.samples.length < 40 && cell && cell.formattedValue != null) f.samples.push(cell.formattedValue);
      });
      recs.push(rec);
    }
    return { fields: out, recs: recs, truncated: !!table.truncated };
  }

  // ---------------------------------------------------------------------------
  // What a cell says
  // ---------------------------------------------------------------------------
  var fmts = {}; // field key → number format, for the current settings and data

  function formatOf (f) {
    var x = raw.fields[f];
    return fmts[x.key] || (fmts[x.key] = Dt.formatFor(cfg, Dt.columnCfg(cfg, x.key), x.samples));
  }

  function numText (f, v, full) { return v == null ? '' : Dt.formatNumber(v, formatOf(f), { signed: true, full: full }); }

  /** A dimension's text, with the column's date format. */
  function dimText (f, rec) {
    if (!rec || DtModel.isNull(rec, f)) return '';
    var df = Dt.columnCfg(cfg, raw.fields[f].key).dateFormat;
    return df !== 'auto' && raw.fields[f].date && rec.n[f] != null ? Dt.formatDate(new Date(rec.n[f]), df) : rec.t[f];
  }

  /** What a filter list calls a measure value: the same text as the cell. */
  function filterText (col, v) { return v == null ? 'Null' : numText(col.f, v); }

  /** Any field over a set of records, as text ('' = nothing, or several members). */
  function fieldText (info, f, recs, full) {
    if (raw.fields[f].role === 'measure') return numText(f, DtModel.value(raw, info, f, recs), full);
    return dimText(f, DtModel.member(recs, f));
  }

  function symbolOf (info, col, row) {
    if (col.symbol < 0 || row.total) return '';
    var list = String(col.c.symbol.values || '').split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
    if (!list.length) return '';
    var rec = DtModel.member(row.recs, col.symbol);
    var t = raw.fields[col.symbol].role === 'measure' ? fieldText(info, col.symbol, row.recs) : rec ? rec.t[col.symbol] : '';
    return list.indexOf(String(t).toLowerCase()) >= 0 ? col.c.symbol.text : '';
  }

  /** One cell: { v, text, empty, second, symbol, member (coloured text), sub (a sub-level's name) }. Kept on the row. */
  function cellOf (m, row, col) {
    row.cells = row.cells || {};
    if (row.cells[col.key]) return row.cells[col.key];
    var x = { v: null, text: '', empty: false, second: '', symbol: '', member: null, sub: false };
    var first = m.cols[0] === col;
    if (col.field.role === 'measure') {
      if (!row.total || col.c.total) x.v = DtModel.value(raw, m.info, col.f, row.recs);
      if (x.v != null) x.text = numText(col.f, x.v);
      else if (!row.total) {
        x.empty = true;
        // Several marks, values there, but no rule to add them up: say so instead of looking empty.
        x.noRule = row.recs.length > 1 && !col.c.roll && DtModel.rollOf(col.field, col.c) === 'none' && row.recs.some(function (r) { return r.n[col.f] != null; });
        x.text = x.noRule ? '?' : col.c.emptyText;
      }
      if (x.v != null && col.second >= 0) x.second = fieldText(m.info, col.second, row.recs);
    } else if (row.total) {
      if (first) x.text = cfg.totals.label;
    } else if (row.hier === col.key) {
      x.sub = true;
      x.text = dimText(row.levelField, row.recs[0]) || 'Null';
    } else if (!row.hier || cfg.expand.repeat) {
      x.text = dimText(col.f, row.recs[0]);
      if (!x.text) { x.text = col.c.emptyText || 'Null'; x.empty = true; } else x.member = row.recs[0].t[col.f];
      if (col.second >= 0) x.second = fieldText(m.info, col.second, row.recs);
    }
    if (x.text && !x.sub) x.symbol = symbolOf(m.info, col, row);
    row.cells[col.key] = x;
    return x;
  }

  function labelOf (col) { return col.c.label || col.field.name; }

  function alignOf (col) { return col.c.align !== 'auto' ? col.c.align : col.field.role === 'measure' ? 'right' : 'left'; }

  // ---------------------------------------------------------------------------
  // Paint
  // ---------------------------------------------------------------------------
  var sortSig = null;

  /** Header sorts start from the settings, again whenever those change. */
  function syncSort () {
    var sig = JSON.stringify(cfg.sort);
    if (sig === sortSig) return;
    sortSig = sig;
    state.sorts = cfg.sort.field ? [{ key: cfg.sort.field, dir: cfg.sort.dir }] : [];
  }

  function paint () {
    ExtParams.sync(); // parameter controls first: they take room from the plot
    if (!cfg || !raw) return;
    var m;
    try {
      syncSort();
      fmts = {};
      // Filters of fields that left the worksheet, or of columns that can't be filtered any more, are dropped.
      Object.keys(state.filters).forEach(function (k) {
        if (!cfg.interaction.filter || !raw.fields.some(function (f) { return f.key === k; })) delete state.filters[k];
      });
      m = DtModel.build(raw, cfg, state, filterText);
      m.bars = {};
      m.cols.forEach(function (col) {
        if (col.c.display !== 'bar' || col.field.role !== 'measure') return;
        var max = Number(col.c.bar.max) || 0;
        if (!max) m.rows.forEach(function (r) { var v = cellOf(m, r, col).v; if (v != null) max = Math.max(max, Math.abs(v)); });
        m.bars[col.key] = max;
      });
    } catch (e) {
      console.error('Data Table: could not build the table', e);
      showEmpty('Could not draw the table. Click the ! mark in the corner for details.');
      return;
    }
    model = m;
    if (!m.cols.length) { showEmpty('Every column is hidden. Show one in <b>Format Extension → Columns</b>.'); return; }
    if (!raw.recs.length) { showEmpty('No data to show.'); return; }
    el.card.classList.remove('is-empty');
    hideTooltip();
    paintCard();
    paintHeader();
    paintTools();
    drawTable(m);
  }

  function textCss (s) {
    return 'font-family:' + Dt.fontStack(s.font) + ';font-size:' + s.size + 'px;font-weight:' + s.weight +
      ';font-style:' + (s.italic ? 'italic' : 'normal') + ';color:' + s.color +
      (s.upper != null ? ';text-transform:' + (s.upper ? 'uppercase' : 'none') : '') +
      (s.letterSpacing ? ';letter-spacing:' + (s.letterSpacing / 100) + 'em' : '');
  }

  /** Opaque fill for a frozen first column, which rows do pass under: Card colour, area fill, then `over`. */
  function solidBg (over, opacity) {
    var c = cfg.card;
    var bg = c.bgColor || '#FFFFFF';
    if (c.plotBgOpacity > 0) bg = Dt.mix(bg, c.plotBg, Math.min(1, c.plotBgOpacity / 100));
    if (over && opacity > 0) bg = Dt.mix(bg, over, Math.min(1, opacity / 100));
    return bg;
  }

  function css (m) {
    var R = cfg.rows; var H = cfg.headers; var E = cfg.expand; var T = cfg.totals; var I = cfg.interaction;
    var fill = function (c, o) { return o > 0 ? Dt.rgba(c, o / 100) : 'transparent'; };
    var s = [];
    var rh = rowHeight();
    s.push('.dt td{height:' + rh + 'px;padding:0 ' + R.padX + 'px;' + textCss(R.text) + '}');
    s.push('.dt th{height:' + H.height + 'px;padding:0 ' + R.padX + 'px;background:' + fill(H.bg, H.bgOpacity) + ';' + textCss(H.style) +
      ';border-bottom:' + (H.line ? '1px solid ' + H.lineColor : '0') + '}');
    if (R.line) s.push('.dt tr.r td{border-bottom:' + R.lineWidth + 'px solid ' + R.lineColor + '}');
    if (R.banding) s.push('.dt tr.r.odd{--row:' + R.bandColor + '}');
    s.push('.dt tr.r.sub{--row:' + fill(E.bg, E.bgOpacity) + '}.dt tr.r.sub td{color:' + E.color + '}.dt tr.r.sub td .tx{font-weight:' + E.weight + '}');
    if (I.hover) s.push('.dt tr.r:hover{--tint:' + Dt.rgba(I.hoverColor, I.hoverOpacity / 100) + '}');
    s.push('.dt tr.r.sel{--tint:' + Dt.rgba(I.selectColor, I.selectOpacity / 100) + '}');
    s.push('.dt tr.tot{--row:' + fill(T.bg, T.bgOpacity) + '}.dt tr.tot td{color:' + T.color + '}.dt tr.tot td .tx{font-weight:' + T.weight + '}');
    if (T.line) s.push('.dt tr.tot td{border-' + (T.place === 'top' ? 'bottom' : 'top') + ':1px solid ' + T.lineColor + '}');
    s.push('.dt .s2{' + textCss(R.second) + '}');
    // Pills get slimmer in low rows, so they neither touch nor make the row higher than it is set.
    s.push('.dt .pill{padding-top:0;padding-bottom:0;line-height:' + Math.max(R.text.size + 1, Math.min(Math.ceil(R.text.size * 1.25) + 6, rh - 4)) + 'px}');
    s.push('.dt td .tw{height:' + Math.min(18, rh - 2) + 'px}');
    s.push('.dt .em{color:' + R.emptyColor + ';font-style:' + (R.emptyItalic ? 'italic' : 'normal') + '}');
    s.push('.dt .ic.on{color:' + H.iconColor + '}');
    s.push('.dt th .ov{background:' + (cfg.card.bgOpacity > 0 || cfg.card.plotBgOpacity > 0 || H.bgOpacity > 0 ? solidBg(H.bg, H.bgOpacity) : 'transparent') + '}');
    m.cols.forEach(function (col, i) {
      var c = col.c; var a = alignOf(col); var q = '.dt .k' + i;
      s.push(q + '{text-align:' + a + '}' + q + ' .in,' + q + ' .hd{justify-content:' + (a === 'right' ? 'flex-end' : a === 'center' ? 'center' : 'flex-start') + '}');
      s.push('.dt tr.r:not(.sub) td.k' + i + ' .tx{font-weight:' + (c.weight || (i === 0 ? R.firstWeight : c.display === 'pill' ? 700 : R.text.weight)) +
        (c.color ? ';color:' + c.color : '') + (c.italic ? ';font-style:italic' : '') + '}');
    });
    if (R.freezeFirst) {
      s.push('.dt td.k0,.dt th.k0{position:sticky;left:0;z-index:1}.dt thead th.k0{z-index:4}');
      s.push('.dt.hs td.k0{background-color:' + solidBg() + '}.dt.hs th.k0{background:' + solidBg(H.bg, H.bgOpacity) + '}');
    }
    return s.join('\n');
  }

  // ---------------------------------------------------------------------------
  // Column widths: from the settings, or dragged with the mouse
  // ---------------------------------------------------------------------------
  var MIN_WIDTH = 24;

  /** A column's width in px; 0 = by its content. */
  function widthOf (col) {
    var w = state.widths && state.widths[col.key] != null ? state.widths[col.key] : Number(col.c.width) || 0;
    return w > 0 ? Math.max(MIN_WIDTH, Math.round(w)) : 0;
  }

  /** With every column at a set width, an empty last column takes what is left, so rows still run to the edge. */
  function needsFiller (m) { return m.cols.every(function (c) { return widthOf(c) > 0; }); }

  /**
   * Text that doesn't fit a set width goes on to more lines, in cells and headers. Numbers are never
   * broken in the middle: they end in "…". With wrapping off (Columns tab) texts end in "…" too.
   */
  function widthCss (m) {
    var R = cfg.rows;
    // Air above and below wrapped lines, only as much as a one-line row has to spare.
    var air = function (h, size) { return Math.max(0, Math.min(3, Math.floor((h - 1 - Math.ceil(size * 1.25)) / 2))); };
    return m.cols.map(function (col, i) {
      var w = widthOf(col);
      if (!w) return '';
      var q = '.dt .k' + i;
      var cut = 'overflow:hidden;text-overflow:ellipsis';
      var out = q + '{width:' + w + 'px;min-width:' + w + 'px;max-width:' + w + 'px}.dt td.k' + i + '{overflow:hidden}';
      if (!col.c.wrap) return out + q + ' .tx,' + q + ' .lb,' + q + ' .s2{' + cut + '}' + q + ' .s2{min-width:0;flex-shrink:1000}';
      out += q + ' .hd{padding:' + air(cfg.headers.height, cfg.headers.style.size) + 'px 0}' + q + ' .lb{white-space:normal;overflow-wrap:anywhere}' +
        q + ' .bd{display:block;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere;padding:' + (col.c.display === 'pill' ? 1 : air(rowHeight(), R.text.size)) + 'px 0}' +
        q + ' .bd .s2{margin-left:0}' + q + ' .pill{max-width:100%;vertical-align:middle}';
      return out + (col.field.role === 'measure'
        ? q + ' .tx,' + q + ' .s2{display:inline-block;max-width:100%;vertical-align:bottom;white-space:nowrap;' + cut + '}'
        : q + ' .tx,' + q + ' .s2{white-space:inherit}');
    }).join('');
  }

  /** The widths as they are on screen now, from any row that has every column. */
  function measureWidths () {
    var out = {};
    var tr = el.table.querySelector('thead tr') || el.table.querySelector('tbody tr:not(.none)');
    if (tr) model.cols.forEach(function (c, i) { out[c.key] = Math.round(tr.cells[i].getBoundingClientRect().width); });
    return out;
  }

  function putSizes () {
    el.scroll.querySelector('style.m').textContent = css(model);
    el.scroll.querySelector('style.w').textContent = widthCss(model);
    syncFrozen();
  }

  /** Height of the rows: from the settings, or dragged. */
  function rowHeight () { return state.rowH || cfg.rows.height; }

  var EDGE = 4; // px on each side of a column's edge that grab it
  var MIN_ROW = 14;

  /**
   * What the mouse can resize where it is: { col: index } on a column's edge (the grip in a header, or
   * anywhere down the rows and the total), { row: tr } on the line under a row; null = nothing.
   */
  function edgeAt (e) {
    if (!cfg || !cfg.interaction.resize || !model || !e.target.closest) return null;
    var grip = e.target.closest('.rz');
    if (grip) return { col: Number(grip.closest('th').getAttribute('data-c')), grip: true };
    var td = e.target.closest('td');
    if (!td || td.hasAttribute('colspan') || e.target.closest('button') || e.pointerType === 'touch') return null;
    var r = td.getBoundingClientRect();
    if (e.clientX >= r.right - EDGE && td.cellIndex < model.cols.length) return { col: td.cellIndex };
    if (e.clientX < r.left + EDGE && td.cellIndex > 0) return { col: td.cellIndex - 1 };
    var tr = td.parentNode;
    if (!tr.classList.contains('r')) return null;
    if (e.clientY >= r.bottom - 3) return { row: tr };
    if (e.clientY < r.top + 1 && tr.previousElementSibling && tr.previousElementSibling.classList.contains('r')) return { row: tr.previousElementSibling };
    return null;
  }

  function showEdge (e) {
    var g = resizing || fx ? null : edgeAt(e);
    el.scroll.classList.toggle('at-col', !!g && g.col != null);
    el.scroll.classList.toggle('at-row', !!g && !!g.row);
  }

  var resizing = false;

  /**
   * Drag a column's edge, or the line under a row (all rows get that height). When a column moves, every
   * column is first fixed at the width it has, so only the dragged one changes. An author's sizes go into
   * the workbook; a viewer's last for the session. Esc cancels.
   */
  function onResizeStart (e) {
    var g = e.button === 0 ? edgeAt(e) : null;
    if (!g) return;
    if (g.grip) e.preventDefault();
    var isCol = g.col != null;
    var key = isCol ? model.cols[g.col].key : '';
    var x0 = e.clientX; var y0 = e.clientY;
    var before = { widths: state.widths, rowH: state.rowH };
    var start = 0;
    var high = isCol ? 0 : Math.round(g.row.getBoundingClientRect().height); // more than the setting when its text is on several lines
    var set = rowHeight();
    var mode = isCol ? 'is-resizing' : 'is-resizing-row';
    var move = function (ev) {
      var d = isCol ? ev.clientX - x0 : ev.clientY - y0;
      if (!resizing) {
        if (Math.abs(d) < 3) return;
        resizing = true;
        closeFilter();
        hideTooltip();
        document.body.classList.add(mode);
        if (isCol) {
          state.widths = measureWidths();
          start = state.widths[key];
          paint();
        }
      }
      if (isCol) state.widths[key] = Math.max(MIN_WIDTH, start + d);
      else state.rowH = Math.max(MIN_ROW, Math.min(160, (d > 0 ? high : set) + d));
      putSizes();
    };
    var stop = function (cancel) {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', off);
      document.removeEventListener('keydown', esc1);
      if (!resizing) return;
      resizing = false;
      document.body.classList.remove(mode);
      // The click that ends the drag must not sort, select or clear a row.
      var kill = function (ev) { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', kill, true);
      setTimeout(function () { window.removeEventListener('click', kill, true); }, 0);
      if (cancel) { state.widths = before.widths; state.rowH = before.rowH; paint(); } else keepSizes();
    };
    var up = function () { stop(false); };
    var off = function () { stop(true); };
    var esc1 = function (ev) { if (ev.key === 'Escape') stop(true); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', off);
    document.addEventListener('keydown', esc1);
  }

  /** Double-click on the edge: as wide as the header and the drawn rows need. */
  function fitColumn (col) {
    state.widths = measureWidths();
    state.widths[col.key] = 0;
    paint();
    el.table.style.width = 'auto';
    state.widths[col.key] = Math.ceil(el.table.querySelector('.k' + model.cols.findIndex(function (c) { return c.key === col.key; })).getBoundingClientRect().width) + 1;
    paint();
    keepSizes();
  }

  function keepSizes () {
    var env = tableau.extensions.environment;
    if (!env || env.mode !== 'authoring') { syncFrozen(); return; }
    var w = state.widths || {};
    Object.keys(w).forEach(function (k) {
      if (!cfg.columns[k] || typeof cfg.columns[k] !== 'object') cfg.columns[k] = {};
      cfg.columns[k].width = w[k];
    });
    if (state.rowH) cfg.rows.height = state.rowH;
    state.widths = null;
    state.rowH = 0;
    paint();
    Promise.resolve().then(function () { return Dt.write(cfg); }).catch(function (err) {
      console.warn('Data Table: the sizes could not be saved', err && err.message);
    });
  }

  var ICON = {
    sort: function (dir) {
      return '<svg width="9" height="11" viewBox="0 0 9 11" aria-hidden="true"><path d="M4.5 0 8 4H1z" fill="currentColor" opacity="' + (dir === 'desc' ? 0.28 : 1) +
        '"/><path d="M4.5 11 1 7h7z" fill="currentColor" opacity="' + (dir === 'asc' ? 0.28 : 1) + '"/></svg>';
    },
    filter: '<svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true"><path d="M.6 1h9.8L6.8 5.4v3.4L4.2 10V5.4z" fill="currentColor"/></svg>',
    chevron: function (open) { return '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" style="transform:rotate(' + (open ? 90 : 0) + 'deg)"><path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'; },
    plus: function (open) { return '<svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true"><rect x=".5" y=".5" width="10" height="10" rx="2" fill="none" stroke="currentColor"/><path d="M3 5.5h5' + (open ? '' : 'M5.5 3v5') + '" stroke="currentColor" fill="none"/></svg>'; }
  };

  function twisty (open) { return ICON[cfg.expand.icon === 'plus' ? 'plus' : 'chevron'](open); }

  /** A column is filtered by itself or by one of its sub-levels. */
  function isFiltered (col) {
    return [col.key].concat(col.levels.map(function (f) { return raw.fields[f].key; })).some(function (k) { return DtModel.isActive(state.filters[k]); });
  }

  function headHtml (m) {
    var I = cfg.interaction;
    return '<tr>' + m.cols.map(function (col, i) {
      var name = labelOf(col);
      var sortable = I.sort && col.c.sortable;
      var filterable = I.filter && col.c.filterable;
      var so = state.sorts.find(function (s) { return s.key === col.key; });
      var fon = isFiltered(col);
      var always = cfg.headers.icons === 'always';
      var b = function (cls, on, html, tip) {
        return '<button type="button" class="ic ' + cls + (on ? ' on' : '') + '" title="' + esc(tip) + '" aria-label="' + esc(tip + ': ' + name) + '">' + html + '</button>';
      };
      var sb = sortable ? b('srt', !!so, ICON.sort(so && so.dir), 'Sort') : '';
      var fb = filterable ? b('flt', fon, ICON.filter, fon ? 'Filtered' : 'Filter') : '';
      // Icons in use take room next to the label; the others float over the edge on hover, so nothing moves.
      var inl = (so || always ? sb : '') + (fon || always ? fb : '');
      var over = (so || always ? '' : sb) + (fon || always ? '' : fb);
      var tall = m.cols.length && col.levels.length && m.roots.some(function (r) { return r.next[col.key]; })
        ? '<button type="button" class="tw tall" title="Expand or collapse every row" aria-label="Expand or collapse every row">' + twisty(m.roots.some(function (r) { return r.open === col.key; })) + '</button>' : '';
      var right = alignOf(col) === 'right';
      var lb = '<span class="lb' + (sortable ? ' can' : '') + '" title="' + esc(name) + '">' + esc(name) + '</span>';
      return '<th class="k' + i + '" data-c="' + i + '" scope="col"' + (so ? ' aria-sort="' + (so.dir === 'asc' ? 'ascending' : 'descending') + '"' : '') + '><div class="hd">' + tall +
        '<span class="lw">' + (right ? (over ? '<span class="ov ol">' + over + '</span>' : '') + inl + lb : lb + inl + (over ? '<span class="ov or">' + over + '</span>' : '')) +
        '</span></div>' + (I.resize ? '<span class="rz" title="Drag to change the width, double-click to fit"></span>' : '') + '</th>';
    }).join('') + (needsFiller(m) ? '<th class="fill"></th>' : '') + '</tr>';
  }

  function cellHtml (m, row, col, i) {
    var x = cellOf(m, row, col);
    var c = col.c;
    var h = '';
    if (row.total) {
      if (i === 0 && col.levels.length) h += '<i class="tw"></i>'; // in line with the names above
    } else if (col.levels.length) {
      if (row.hier === col.key) h += '<i class="sp" style="width:' + (cfg.expand.indent * row.depth) + 'px"></i>';
      h += row.next[col.key]
        ? '<button type="button" class="tw" aria-expanded="' + (row.open === col.key) + '" aria-label="' + (row.open === col.key ? 'Collapse' : 'Expand') + '">' + twisty(row.open === col.key) + '</button>'
        : row.hier && row.hier !== col.key ? '' : '<i class="tw"></i>';
    }
    var text = esc(x.text);
    if (x.empty) text = '<span class="em"' + (x.noRule ? ' title="This row holds several marks and ' + esc(labelOf(col)) + ' is a calculation. Pick how it adds up in Format Extension → Columns → Totals."' : '') + '>' + text + '</span>';
    var lead = h; // indent, arrow, marker and bar stay in front of every line
    h = '';
    var idx = x.member != null && col.field.members ? col.field.members[x.member] : 0;
    if (x.text && x.member != null && c.display === 'pill') {
      var pc = Dt.memberColor(c, x.member, idx);
      h += '<span class="pill" style="background:' + Dt.rgba(pc, 0.14) + ';color:' + (c.color || Dt.mix(pc, cfg.rows.text.color, 0.4)) + '"><i style="background:' + pc + '"></i><span class="tx" style="color:inherit">' + text + '</span></span>';
    } else {
      if (x.text && x.member != null && c.display === 'marker') lead += '<i class="mk' + (c.marker === 'dot' ? ' dot' : '') + '" style="background:' + Dt.memberColor(c, x.member, idx) + '"></i>';
      if (c.display === 'bar' && x.v != null && !row.total && m.bars[col.key] > 0) {
        var w = Math.round(Math.min(1, Math.abs(x.v) / m.bars[col.key]) * c.bar.width);
        lead += '<i class="bar" style="width:' + (x.v ? Math.max(2, w) : 0) + 'px;height:' + c.bar.height + 'px;background:' + (x.v < 0 ? c.bar.negColor : c.bar.color) + '"></i>';
      }
      h += '<span class="tx">' + text + '</span>';
    }
    var two = !!x.second && c.second.below && !c.second.same; // the second value on its own line
    var sec = x.second ? '<span class="' + (c.second.same ? 'tx s1' : 's2' + (two ? ' bl' : '')) + '">' + esc(c.second.before + x.second + c.second.after) + '</span>' : '';
    var sym = x.symbol ? '<span class="sy"' + (c.symbol.color ? ' style="color:' + c.symbol.color + '"' : '') + '>' + esc(x.symbol) + '</span>' : '';
    // .bd is the flowing text of the cell: value, second value, symbol. The two spaces only show once it wraps.
    h = two ? '<span class="st"><span class="bd">' + h + sym + '</span>' + sec + '</span>' : '<span class="bd">' + h + (sec && !c.second.same ? '  ' : '') + sec + sym + '</span>';
    return '<td class="k' + i + '"><div class="in">' + lead + h + '</div></td>';
  }

  function rowHtml (m, row, n) {
    var cls = row.total ? 'tot' : 'r' + (row.hier ? ' sub' : '') + (n % 2 ? ' odd' : '') + (state.sel.indexOf(row.key) >= 0 ? ' sel' : '');
    return '<tr class="' + cls + '"' + (row.total ? '' : ' data-i="' + n + '"') + '>' + m.cols.map(function (c, i) { return cellHtml(m, row, c, i); }).join('') + (needsFiller(m) ? '<td class="fill"></td>' : '') + '</tr>';
  }

  // Rows are drawn in portions: a table of thousands of rows opens as fast as a short one.
  var CHUNK = 200;

  function drawTable (m) {
    var keep = el.sb ? { top: el.sb.scrollTop, left: el.sb.scrollLeft } : { top: 0, left: 0 };
    var n = Math.min(m.rows.length, Math.max(CHUNK, state.drawn));
    var T = cfg.totals;
    var cls = '<table class="dt' + (cfg.interaction.selectInTableau ? ' can-sel' : '') + '">';
    var head = cfg.headers.show ? headHtml(m) : '';
    var tot = m.rows.length && T.place !== 'none' ? rowHtml(m, m.total, 0) : '';
    var body = '';
    for (var i = 0; i < n; i++) body += rowHtml(m, m.rows[i], i);
    if (!m.rows.length) body = '<tr class="none"><td colspan="' + (m.cols.length + 1) + '">No rows match the filters. <button type="button" class="link">Clear filters</button></td></tr>';
    var h = '<style class="m">' + css(m) + '</style><style class="w">' + widthCss(m) + '</style>';
    if (cfg.rows.freezeHeader && !state.plain && (head || tot)) {
      // Header and total are tables of their own above and below the scrolling rows, so rows never pass
      // under them and they can be fully transparent. The rows' table keeps a hidden copy of both (.ghost),
      // moved out of sight: it makes the columns wide enough for them, and syncFrozen copies the widths.
      if (head || T.place === 'top') h += '<div class="sh">' + cls + '<thead>' + head + '</thead><tbody>' + (T.place === 'top' ? tot : '') + '</tbody></table></div>';
      h += '<div class="sb">' + cls + '<thead class="ghost" aria-hidden="true">' + head + tot + '</thead><tbody>' + body + '</tbody></table></div>';
      if (T.place === 'bottom' && tot) h += '<div class="sf">' + cls + '<tbody>' + tot + '</tbody></table></div>';
    } else {
      h += '<div class="sb">' + cls + (head ? '<thead>' + head + '</thead>' : '') + '<tbody>' + (T.place === 'top' ? tot : '') + body + (T.place === 'bottom' ? tot : '') + '</tbody></table></div>';
    }
    el.scroll.innerHTML = h;
    el.sb = el.scroll.querySelector('.sb');
    el.table = el.sb.querySelector('table');
    state.drawn = n;
    syncFrozen();
    el.sb.scrollTop = keep.top;
    el.sb.scrollLeft = keep.left;
    followScroll();
    watchWidths();
  }

  function frozenParts () { return Array.prototype.slice.call(el.scroll.querySelectorAll('.sh,.sf')); }

  /** Gives the frozen header and total the column widths of the rows' table. */
  function syncFrozen () {
    if (!el.table) return;
    var ghost = el.table.querySelector('thead.ghost');
    if (ghost) {
      el.table.style.marginTop = -ghost.getBoundingClientRect().height + 'px';
      var cols = '<colgroup>' + Array.prototype.map.call(ghost.rows[0].cells, function (c) { return '<col style="width:' + c.getBoundingClientRect().width + 'px">'; }).join('') + '</colgroup>';
      var width = el.table.getBoundingClientRect().width + 'px';
      var bar = el.sb.offsetWidth - el.sb.clientWidth + 'px'; // room of the vertical scroll bar
      frozenParts().forEach(function (box) {
        var t = box.firstChild;
        var old = t.querySelector('colgroup');
        if (old) old.remove();
        t.insertAdjacentHTML('afterbegin', cols);
        t.style.width = width;
        box.style.marginRight = bar;
      });
    }
    var hs = el.sb.scrollWidth > el.sb.clientWidth + 1;
    Array.prototype.forEach.call(el.scroll.querySelectorAll('.dt'), function (t) { t.classList.toggle('hs', hs); });
  }

  function followScroll () {
    frozenParts().forEach(function (box) { box.scrollLeft = el.sb.scrollLeft; });
  }

  /** Widths can still change after drawing (a font arrives, more rows are added): the frozen parts follow. */
  function watchWidths () {
    if (!window.ResizeObserver) return;
    if (el.ro) el.ro.disconnect();
    var ghost = el.table.querySelector('thead.ghost');
    if (!ghost) return;
    el.ro = new ResizeObserver(function () { requestAnimationFrame(function () { syncFrozen(); followScroll(); }); });
    Array.prototype.forEach.call(ghost.rows[0].cells, function (c) { el.ro.observe(c); });
  }

  /** Adds the next portion when the end of the drawn rows comes near; all = every row (pictures). */
  function drawMore (all) {
    if (!model || !el.table || state.drawn >= model.rows.length) return;
    var sc = el.sb;
    if (!all && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 600) return;
    var to = all ? model.rows.length : Math.min(model.rows.length, state.drawn + CHUNK);
    var h = '';
    for (var i = state.drawn; i < to; i++) h += rowHtml(model, model.rows[i], i);
    var tot = cfg.totals.place === 'bottom' ? el.table.querySelector('tbody tr.tot') : null;
    if (tot) tot.insertAdjacentHTML('beforebegin', h); else el.table.tBodies[0].insertAdjacentHTML('beforeend', h);
    state.drawn = to;
  }

  // ---------------------------------------------------------------------------
  // Sorting and expanding
  // ---------------------------------------------------------------------------
  /** Header click: numbers largest first, text A → Z, then the other way, then back to the start order. Shift adds a column. */
  function clickSort (col, add) {
    var dirs = col.field.role === 'measure' ? ['desc', 'asc'] : ['asc', 'desc'];
    var now = state.sorts.find(function (s) { return s.key === col.key; });
    var next = !now ? dirs[0] : dirs[dirs.indexOf(now.dir) + 1];
    setSort(col.key, next || null, add);
  }

  function setSort (key, dir, add) {
    var rest = add ? state.sorts.filter(function (s) { return s.key !== key; }) : [];
    if (dir) rest.push({ key: key, dir: dir });
    state.sorts = rest;
    if (!rest.length) { sortSig = null; syncSort(); }
    if (el.sb) el.sb.scrollTop = 0;
    paint();
  }

  function toggleRow (row, col) {
    state.open[row.key] = row.open === col.key ? '' : col.key;
    paint();
  }

  function toggleAll (col) {
    var open = model.roots.some(function (r) { return r.open === col.key; });
    model.roots.forEach(function (r) { if (r.next[col.key]) state.open[r.key] = open ? '' : col.key; });
    paint();
  }

  // ---------------------------------------------------------------------------
  // Filter list of a header
  // ---------------------------------------------------------------------------
  var LIST_MAX = 500;
  var fx = null; // the open list: { col, key (the column or one of its sub-levels), find }

  function mk (tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    if (tag === 'button') n.type = 'button';
    return n;
  }

  function closeFilter () {
    if (!fx) return;
    fx = null;
    el.filter.style.display = 'none';
  }

  function openFilter (col, th) {
    if (fx && fx.col.key === col.key) { closeFilter(); return; }
    hideMenu();
    hideTooltip();
    fx = { col: col, key: col.key, find: '', box: th.getBoundingClientRect(), right: alignOf(col) === 'right' };
    fillFilter();
    var inp = el.filter.querySelector('input[type="search"]');
    if (inp) inp.focus();
  }

  function setFilter (key, change) {
    var f = state.filters[key] || { in: null, min: null, max: null };
    Object.keys(change).forEach(function (k) { f[k] = change[k]; });
    if (DtModel.isActive(f)) state.filters[key] = f; else delete state.filters[key];
    state.drawn = 0;
    if (el.sb) el.sb.scrollTop = 0;
    paint();
  }

  function clearFilters () {
    state.filters = {};
    closeFilter();
    paint();
  }

  /** '1.2M' → 1200000, '12%' or '12' in a percent column → 0.12, blank → null, not a number → undefined. */
  function typedNumber (text, f) {
    var m = /^([-+−]?)\s*([\d,]*\.?\d+)\s*([KMBT]?)\s*(%?)$/i.exec(String(text).trim());
    if (!String(text).trim()) return null;
    if (!m) return undefined;
    var v = Number(m[2].replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[m[3].toUpperCase()] || 1);
    if (m[1] === '-' || m[1] === '−') v = -v;
    var nf = formatOf(f);
    return (nf.scale === 'percent' || nf.scale === 'percentDynamic') && nf.pctFromRatio ? v / 100 : v;
  }

  function fillFilter () {
    var col = fx.col; var box = el.filter;
    var f = model.info.at[fx.key];
    var measure = raw.fields[f].role === 'measure';
    box.innerHTML = '';
    var head = mk('div', 'fh');
    head.appendChild(mk('b', '', labelOf(col)));
    var x = mk('button', 'fx', '✕');
    x.title = 'Close';
    x.addEventListener('click', closeFilter);
    head.appendChild(x);
    box.appendChild(head);

    if (cfg.interaction.sort && col.c.sortable) {
      var so = state.sorts.find(function (s) { return s.key === col.key; });
      var date = col.field.date;
      var sr = mk('div', 'fs');
      (measure ? [['desc', 'Largest first'], ['asc', 'Smallest first']] : date ? [['asc', 'Oldest first'], ['desc', 'Newest first']] : [['asc', 'A → Z'], ['desc', 'Z → A']]).forEach(function (o) {
        var on = !!so && so.dir === o[0];
        var b = mk('button', on ? 'on' : '', o[1]);
        b.addEventListener('click', function () { setSort(col.key, on ? null : o[0]); fillFilter(); });
        sr.appendChild(b);
      });
      box.appendChild(sr);
    }

    if (col.levels.length) {
      var lv = mk('div', 'fl');
      [col.f].concat(col.levels).forEach(function (i) {
        var k = raw.fields[i].key;
        var b = mk('button', (k === fx.key ? 'on' : '') + (DtModel.isActive(state.filters[k]) ? ' has' : ''), i === col.f ? labelOf(col) : model.info.settings[k].label || raw.fields[i].name);
        b.addEventListener('click', function () { fx.key = k; fx.find = ''; fillFilter(); });
        lv.appendChild(b);
      });
      box.appendChild(lv);
    }

    if (measure) {
      var rg = mk('div', 'fr');
      [['min', 'From'], ['max', 'To']].forEach(function (o) {
        var cur = (state.filters[fx.key] || {})[o[0]];
        var inp = mk('input');
        inp.type = 'text';
        inp.placeholder = o[1];
        inp.setAttribute('aria-label', o[1]);
        inp.value = cur == null ? '' : numText(f, cur).replace('−', '-');
        inp.addEventListener('input', function () {
          var v = typedNumber(inp.value, f);
          inp.classList.toggle('bad', v === undefined);
          if (v === undefined) return;
          var ch = {}; ch[o[0]] = v;
          setFilter(fx.key, ch);
          fillList();
        });
        rg.appendChild(inp);
      });
      box.appendChild(rg);
    }

    var find = mk('input', 'ff');
    find.type = 'search';
    find.placeholder = 'Search';
    find.value = fx.find;
    find.addEventListener('input', function () { fx.find = find.value; fillList(); });
    box.appendChild(find);
    box.appendChild(mk('div', 'fi'));

    var ft = mk('div', 'fb');
    var cl = mk('button', '', 'Clear');
    cl.addEventListener('click', function () { delete state.filters[fx.key]; paint(); fillFilter(); });
    var ok = mk('button', 'go', 'Done');
    ok.addEventListener('click', closeFilter);
    ft.appendChild(cl);
    ft.appendChild(ok);
    box.appendChild(ft);

    fillList();
    box.style.fontFamily = Dt.fontStack(cfg.numbers.font);
    box.style.display = 'flex';
    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    box.style.maxHeight = Math.max(120, vh - 8) + 'px';
    var left = fx.right ? fx.box.right - box.offsetWidth : fx.box.left;
    box.style.left = Math.max(4, Math.min(left, vw - box.offsetWidth - 4)) + 'px';
    box.style.top = Math.max(4, Math.min(fx.box.bottom + 2, vh - box.offsetHeight - 4)) + 'px';
  }

  /** The tick list. No filter = everything ticked; ticking everything again removes the filter. */
  function fillList () {
    var host = el.filter.querySelector('.fi');
    var key = fx.key;
    var f = model.info.at[key];
    var all = DtModel.choices(raw, cfg, state, key, filterText);
    var flt = state.filters[key];
    var on = flt && Array.isArray(flt.in) ? new Set(flt.in) : new Set(all.map(function (o) { return o.t; }));
    var q = fx.find.trim().toLowerCase();
    var show = all.filter(function (o) { return !q || o.t.toLowerCase().indexOf(q) >= 0; });
    var put = function () {
      setFilter(key, { in: all.every(function (o) { return on.has(o.t); }) ? null : Array.from(on) });
      fillList();
    };
    var top = host.scrollTop;
    host.innerHTML = '';
    var line = function (text, checked, mixed, change, only) {
      var l = mk('label', 'fo');
      var c = mk('input');
      c.type = 'checkbox';
      c.checked = checked;
      c.indeterminate = mixed;
      c.addEventListener('change', change);
      l.appendChild(c);
      l.appendChild(mk('span', '', text));
      if (only) {
        var b = mk('button', '', 'only');
        b.addEventListener('click', function (e) { e.preventDefault(); on = new Set([only]); put(); });
        l.appendChild(b);
      }
      host.appendChild(l);
      return l;
    };
    if (!show.length) { host.appendChild(mk('div', 'fn', 'Nothing found')); return; }
    var picked = show.filter(function (o) { return on.has(o.t); }).length;
    line(q ? '(All found)' : '(All)', picked === show.length, picked > 0 && picked < show.length, function () {
      var add = picked < show.length;
      show.forEach(function (o) { if (add) on.add(o.t); else on.delete(o.t); });
      put();
    });
    show.slice(0, LIST_MAX).forEach(function (o) {
      line(textInList(f, o.t), on.has(o.t), false, function () { if (on.has(o.t)) on.delete(o.t); else on.add(o.t); put(); }, o.t);
    });
    if (show.length > LIST_MAX) host.appendChild(mk('div', 'fn', (show.length - LIST_MAX) + ' more: type to search'));
    host.scrollTop = top;
  }

  /** Dates are listed the way the column writes them. */
  function textInList (f, t) {
    if (raw.fields[f].role === 'measure' || !raw.fields[f].date) return t;
    var rec = raw.recs.find(function (r) { return r.t[f] === t; });
    return (rec && dimText(f, rec)) || t;
  }

  // ---------------------------------------------------------------------------
  // Hover and tooltip (the row tint itself is CSS)
  // ---------------------------------------------------------------------------
  function rowFromEvent (e) {
    var tr = e.target.closest ? e.target.closest('tr.r') : null;
    return tr && model ? model.rows[Number(tr.getAttribute('data-i'))] || null : null;
  }

  function colFromEvent (e) {
    var td = e.target.closest ? e.target.closest('td,th') : null;
    return td && model && !td.hasAttribute('colspan') ? model.cols[td.cellIndex] || null : null;
  }

  function onHover (e) {
    if (!cfg || fx || resizing || el.menu.style.display === 'block') return;
    var row = rowFromEvent(e);
    if (!row) { hideTooltip(); return; }
    if (cfg.interaction.tableauTooltip && !state.ttOff) {
      el.tooltip.style.display = 'none';
      // Tableau has a tooltip per mark: a row made of several marks has none.
      var ix = row.recs.length === 1 ? row.recs[0].ix : null;
      if (ix == null) { tableauTipOff(); return; }
      if (ix === state.ttRow) return;
      if (ExtCore.hoverTooltip(worksheet, ix, { x: e.clientX, y: e.clientY })) { state.ttRow = ix; return; }
      state.ttOff = true; // this Tableau has no such call: our own tooltip for the rest of the session
    }
    var tips = raw.fields.some(function (f) { return f.tile === 'tooltip'; });
    if (cfg.tooltip.show === 'off' || (cfg.tooltip.show === 'auto' && !tips)) return;
    showTooltip(row, e.clientX, e.clientY);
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

  function showTooltip (row, x, y) {
    var tt = el.tooltip;
    var full = cfg.tooltip.fullNumbers;
    var h = [];
    var first = model.cols[0];
    var names = [];
    for (var r = row; r; r = r.parent) names.unshift(r.hier ? dimText(r.levelField, r.recs[0]) || 'Null' : cellOf(model, r, first).text);
    if (names.length > 1) h.push('<div class="tt-path">' + esc(names.slice(0, -1).join(' › ')) + '</div>');
    h.push('<div class="tt-value">' + esc(names[names.length - 1]) + '</div>');
    var rows = [];
    if (cfg.tooltip.show === 'on') {
      model.cols.slice(1).forEach(function (c) {
        var t = fieldText(model.info, c.f, row.recs, full);
        if (t) rows.push(ttRow(labelOf(c), t));
      });
    }
    raw.fields.forEach(function (f, i) {
      if (f.tile !== 'tooltip') return;
      var t = fieldText(model.info, i, row.recs, full);
      if (t) rows.push(ttRow(model.info.settings[f.key].label || f.name, t));
    });
    if (rows.length) h.push('<div class="tt-rows">' + rows.join('') + '</div>');
    tt.innerHTML = h.join('');
    tt.style.fontFamily = Dt.fontStack(cfg.numbers.font);
    tt.style.display = 'block';
    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    var size = ExtCore.fitTooltip(tt);
    var left = Math.min(Math.max(4, x + 14), vw - size.w - 4);
    var top = y - size.h - 12;
    if (top < 4) top = Math.min(y + 18, vh - size.h - 4);
    tt.style.left = left + 'px';
    tt.style.top = Math.max(4, top) + 'px';
  }

  function hideTooltip () {
    if (el.tooltip) el.tooltip.style.display = 'none';
    tableauTipOff();
  }

  // ---------------------------------------------------------------------------
  // Clicks
  // ---------------------------------------------------------------------------
  function onClick (e) {
    if (!model) return;
    var t = e.target;
    if (!t.closest) return;
    var col = colFromEvent(e);
    if (t.closest('.link')) { clearFilters(); return; }
    var edge = edgeAt(e);
    if (edge && edge.col != null) return; // a click on a column's edge is a drag that didn't move
    if (t.closest('th')) {
      if (!col) return;
      if (t.closest('.tall')) toggleAll(col);
      else if (t.closest('.flt')) openFilter(col, t.closest('th'));
      else if (cfg.interaction.sort && col.c.sortable) { closeFilter(); clickSort(col, e.shiftKey); }
      return;
    }
    var row = rowFromEvent(e);
    if (row && col && t.closest('button.tw')) { toggleRow(row, col); return; }
    if (!cfg.interaction.selectInTableau) return;
    if (row) selectRow(row, e.ctrlKey || e.metaKey); else clearRows();
  }

  function onDblClick (e) {
    var edge = edgeAt(e);
    if (edge) { if (edge.col != null) fitColumn(model.cols[edge.col]); return; }
    if (!cfg || cfg.interaction.dblclick !== 'format' || !e.target.closest || e.target.closest('button')) return;
    if (e.target.closest('th') && cfg.interaction.sort) return; // two quick sort clicks
    var col = colFromEvent(e);
    if (col) openDialog({ tab: 'columns', item: col.key });
  }

  /**
   * Click selects the row's marks in Tableau, so dashboard filter / highlight / go-to actions run;
   * clicking the selected row again, or an empty part of the table, clears it. Ctrl / Cmd adds rows.
   */
  function selectRow (row, add) {
    var next = DtModel.clickSelection(state.sel, row.key, add);
    var rows = model.rows.filter(function (r) { return next.indexOf(r.key) >= 0; });
    if (!rows.length) { clearRows(); return; } // before state.sel changes: clearRows does nothing when it is empty
    state.sel = next;
    var filtered = Object.keys(state.filters).map(function (k) { return model.info.at[k]; }).filter(function (f) { return f != null && raw.fields[f].role === 'dim'; });
    var s = DtModel.selection(raw, rows, filtered);
    ExtCore.select(worksheet, s.criteria.map(function (c) { return { fieldName: raw.fields[c.f].fieldName, value: c.values }; }), 'Data Table');
    markSelected();
  }

  function clearRows () {
    if (!state.sel.length) return;
    state.sel = [];
    ExtCore.clearSelection(worksheet);
    markSelected();
  }

  function markSelected () {
    Array.prototype.forEach.call(el.scroll.querySelectorAll('tr.r'), function (tr) {
      tr.classList.toggle('sel', state.sel.indexOf(model.rows[Number(tr.getAttribute('data-i'))].key) >= 0);
    });
  }

  function defaultTitle () { return model && model.cols.length ? labelOf(model.cols[0]) : 'Table'; }

  function applyFont (node, f) {
    node.style.fontFamily = Dt.fontStack(f.font);
    node.style.fontSize = f.size + 'px';
    node.style.fontWeight = String(f.weight);
    node.style.fontStyle = f.italic ? 'italic' : 'normal';
    if (f.color) node.style.color = f.color;
  }

  function paintCard () {
    var c = cfg.card;
    el.card.style.padding = c.padding + 'px';
    if (raw.truncated) el.card.style.paddingBottom = Math.max(30, c.padding) + 'px'; // room for the "first N rows" note under the total row
    el.card.style.backgroundColor = c.bgOpacity > 0 ? Dt.rgba(c.bgColor, c.bgOpacity / 100) : 'transparent';
    el.card.style.borderRadius = ExtCore.cardRadius(c);
    el.body.style.marginTop = c.gap + 'px';
    el.plot.style.backgroundColor = c.plotBgOpacity > 0 ? Dt.rgba(c.plotBg, c.plotBgOpacity / 100) : 'transparent';
  }

  function paintHeader () {
    var ic = cfg.icon;
    var showIcon = ic.show && (ic.source === 'builtin' || ic.dataUrl);
    el.card.classList.toggle('no-icon', !showIcon);
    el.icon.style.display = showIcon ? '' : 'none';
    el.icon.innerHTML = '';

    if (showIcon) {
      if (ic.source === 'builtin') {
        var r = Dt.iconHtml(ic.builtinId, ic.color, iconTarget());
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
    el.icon.parentNode.classList.toggle('ex-right', ex.place !== 'below' && hasText);
    el.explanation.textContent = hasText ? ExtText.fill(ex.text) : '\u00a0';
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
    head.classList.toggle('icon-span', hasExplanation && !head.classList.contains('ex-right') && iconBoxH > titleH * 1.5);
  }

  function paintTools () {
    var mode = cfg.export.button;
    el.exportBtn.style.display = mode === 'never' ? 'none' : '';
    el.card.classList.toggle('tools-hover', mode === 'hover');
    el.card.classList.toggle('tools-always', mode === 'always');
    var n = Object.keys(state.filters).length;
    el.tools.classList.toggle('has-filters', n > 0);
    el.clearBtn.style.display = n ? '' : 'none';
    el.clearBtn.textContent = n === 1 ? 'Clear filter' : 'Clear ' + n + ' filters';
  }

  // ---------------------------------------------------------------------------
  // Export menu, toast
  // ---------------------------------------------------------------------------
  function exportItems () {
    return [
      { head: 'Export' },
      ['Excel — table as shown (.xlsx)', function () { exportXlsx('visual'); }],
      ['Excel — data (.xlsx)', function () { exportXlsx('data'); }],
      ['CSV — table as shown (.csv)', function () { exportCsv('table'); }],
      ['CSV — data (.csv)', function () { exportCsv('data'); }],
      null,
      ['Copy table (paste into Excel)', copyTable]
    ].concat(pictureItems());
  }

  /** "Save as picture" entries (PNG only: the table is HTML). full: the whole scrollable table, not just what is visible. */
  function pictureItems () {
    if (!cfg.export.picture || !window.ExtSnapshot) return [];
    var out = [null];
    ExtSnapshot.menuItems({ element: el.card, title: function () { return cfg.export.fileName || ExtText.fill(cfg.title.text) || defaultTitle(); }, full: true }).forEach(function (it) {
      out.push([it.label, function () {
        var p;
        // The whole table for the picture: every row, nothing frozen, the card as large as it needs.
        state.plain = true;
        state.drawn = model.rows.length;
        el.card.classList.add('snap');
        paint();
        try { p = Promise.resolve(it.run()); } catch (e) { p = Promise.reject(e); }
        var back = function () { state.plain = false; el.card.classList.remove('snap'); paint(); };
        p.then(back, back);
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
  // Export: what is shown (CSV / XLSX), the data behind it, copy to clipboard
  // ---------------------------------------------------------------------------
  function baseName () {
    var n = cfg.export.fileName || (ExtText.fill(cfg.title.text) || defaultTitle());
    n = String(n).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Table';
    var d = new Date();
    return n + ' ' + d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  function saved (ok, name) {
    if (ok) toast('Downloaded ' + name + '. If nothing appeared (Tableau Desktop can block downloads), use “Copy table” and paste into Excel.');
    else toast('Download isn’t available here. Use “Copy table” and paste into Excel.', true);
  }

  function pt (px) { return Math.round(Number(px) * 0.75 * 10) / 10; }

  function fontSpec (s, colorOver) {
    return { name: String(s.font || cfg.numbers.font || 'Lato'), size: pt(s.size), bold: Number(s.weight) >= 600, italic: !!s.italic, color: colorOver || s.color };
  }

  /** The columns of an export: a second text gets a column of its own, so Excel can sort and add up both. */
  function exportCols () {
    var out = [];
    model.cols.forEach(function (c) {
      out.push({ col: c, f: c.f, name: labelOf(c) });
      if (c.second >= 0) out.push({ col: c, f: c.second, second: true, name: model.info.settings[raw.fields[c.second].key].label || raw.fields[c.second].name });
    });
    return out;
  }

  /** Rows in the order drawn, open sub-levels included, with the total row where it is shown. */
  function exportRows () {
    var list = model.rows.slice();
    if (list.length && cfg.totals.place === 'top') list.unshift(model.total);
    if (list.length && cfg.totals.place === 'bottom') list.push(model.total);
    return list;
  }

  /** One exported cell: { v (number) or text }. */
  function exportCell (row, x) {
    var c = cellOf(model, row, x.col);
    var measure = raw.fields[x.f].role === 'measure';
    if (!x.second) {
      if (c.v != null) return { v: c.v, f: x.f, text: c.text };
      return { text: (x.col.key === row.hier ? new Array(row.depth + 1).join('\u00a0\u00a0\u00a0') : '') + c.text };
    }
    if (!c.second) return { text: '' };
    var v = measure ? DtModel.value(raw, model.info, x.f, row.recs) : null;
    return v != null ? { v: v, f: x.f, text: c.second } : { text: c.second };
  }

  function gridRows () {
    var xs = exportCols();
    return [xs.map(function (x) { return x.name; })].concat(exportRows().map(function (r) { return xs.map(function (x) { return exportCell(r, x).text; }); }));
  }

  /** The table as sheet cells: real numbers with the same number formats, bold totals. */
  function visualSheet () {
    var xs = exportCols();
    var cells = []; var merges = []; var heights = [];
    var top = 0;
    if (cfg.export.includeTitle) {
      [cfg.title.show !== false ? [ExtText.fill(cfg.title.text) || defaultTitle(), cfg.title] : null,
        cfg.explanation.show && cfg.explanation.text ? [ExtText.fill(cfg.explanation.text), cfg.explanation] : null].forEach(function (t) {
        if (!t) return;
        cells[top] = [{ v: t[0], s: { font: fontSpec(t[1]) } }];
        if (xs.length > 1) merges.push([top, 0, top, xs.length - 1]);
        top++;
      });
      if (top) top++;
    }
    var H = cfg.headers; var R = cfg.rows;
    var line = R.line ? { style: 'thin', color: R.lineColor } : null;
    var al = function (x) { return { h: alignOf(x.col), v: 'middle' }; };
    cells[top] = xs.map(function (x) { return { v: x.name, s: { font: fontSpec(H.style), fill: H.bgOpacity > 0 ? H.bg : null, align: al(x), border: line } }; });
    var widths = xs.map(function (x) { return x.name.length; });
    exportRows().forEach(function (row, k) {
      cells[top + 1 + k] = xs.map(function (x, i) {
        var c = exportCell(row, x);
        widths[i] = Math.max(widths[i], c.text.length);
        var base = x.second ? R.second : R.text;
        var font = fontSpec(base, row.total ? cfg.totals.color : row.hier && !x.second ? cfg.expand.color : null);
        font.bold = row.total ? cfg.totals.weight >= 600 : !row.hier && i === 0 ? R.firstWeight >= 600 : font.bold;
        var st = { font: font, align: al(x), border: line };
        if (c.v == null) return { v: c.text, s: st };
        var nf = formatOf(c.f);
        st.numFmt = Dt.excelNumFmt(nf, c.v);
        return { v: Dt.excelValue(c.v, nf), s: st };
      });
      heights[top + 1 + k] = Math.max(16, R.height * 0.6);
    });
    return { name: 'Table', cells: cells, merges: merges, colWidths: widths.map(function (w) { return Math.min(360, Math.max(56, w * 7 + 18)); }), rowHeights: heights, freeze: { rows: top + 1, cols: 0 }, gridLines: false };
  }

  /** The data behind the table: one line per record, every field, header filters applied. */
  function dataTable () {
    var fs = raw.fields;
    return {
      head: fs.map(function (f) { return f.name; }),
      rows: model.total.recs.map(function (r) { return fs.map(function (f, i) { return f.role === 'measure' ? r.n[i] : DtModel.isNull(r, i) ? null : r.t[i]; }); })
    };
  }

  function exportXlsx (kind) {
    if (!model) return;
    var name = baseName() + '.xlsx';
    try {
      var sheet;
      if (kind === 'data') {
        var d = dataTable();
        var hs = { font: { name: 'Calibri', size: 11, bold: true, color: '#FFFFFF' }, fill: '#27357E', align: { v: 'middle', wrap: true } };
        var cells = [d.head.map(function (x) { return { v: x, s: hs }; })].concat(d.rows.map(function (r) { return r.map(function (v) { return v == null ? null : { v: v }; }); }));
        sheet = {
          name: 'Data', cells: cells, freeze: { rows: 1, cols: 0 },
          colWidths: d.head.map(function (h) { return Math.min(300, Math.max(72, String(h).length * 8 + 18)); }),
          autoFilter: 'A1:' + DtExport.colName(d.head.length - 1) + (d.rows.length + 1)
        };
      } else {
        sheet = visualSheet();
      }
      saved(DtExport.download(DtExport.xlsx([sheet]), name), name);
    } catch (e) {
      console.error('Data Table: Excel export failed', e);
      toast('Excel export failed: ' + (e && e.message), true);
    }
  }

  function exportCsv (kind) {
    if (!model) return;
    var name = baseName() + '.csv';
    try {
      var rows;
      if (kind === 'data') { var d = dataTable(); rows = [d.head].concat(d.rows); } else rows = gridRows();
      saved(DtExport.download(DtExport.csv(rows), name, 'text/csv;charset=utf-8'), name);
    } catch (e) {
      console.error('Data Table: CSV export failed', e);
      toast('CSV export failed: ' + (e && e.message), true);
    }
  }

  /** Copies the table as HTML (Excel keeps bold and alignment) plus tab-separated text. */
  function copyTable () {
    if (!model) return;
    var xs = exportCols();
    var rows = gridRows();
    var last = rows.length - 1;
    var html = '<table style="border-collapse:collapse">' + rows.map(function (l, r) {
      var bold = r === 0 || (cfg.totals.place === 'bottom' && r === last) || (cfg.totals.place === 'top' && r === 1);
      return '<tr>' + l.map(function (t, i) {
        return '<td style="font-family:Calibri;font-size:11pt;padding:3px 6px;text-align:' + alignOf(xs[i].col) + (bold ? ';font-weight:bold' : '') + '">' + esc(t) + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</table>';
    copyRich(html, rows.map(function (l) { return l.join('\t'); }).join('\n'), 'Table copied. Paste it into Excel, Sheets or an email.');
  }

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
    closeFilter();
    el.hint.innerHTML = html;
  }

  window.DataTable = {
    init: init,
    _state: state,
    _model: function () { return model; },
    _export: { visualSheet: function () { return visualSheet(); }, dataTable: function () { return dataTable(); }, grid: function () { return gridRows(); } }
  };
})();
