'use strict';

/**
 * Measure Sankey — Tableau Viz Extension.
 *
 * Marks card tiles (declared in extension.json):
 *   values  Measures: up to 40 measures, or Measure Values.
 *   names   Measure Names: only with Measure Values, so Tableau sends one row per measure.
 *
 * Each measure is a node. Its level (column) and the measures it comes from are chosen in the
 * Format dialog; model.js turns that and the totals into nodes and links. Hover a node: everything
 * before and after it lights up. The chart began as a copy of ../sankey (dimensions as levels).
 */
(function () {
  // Shared helpers (shared/core.js); tested in tests/core.test.js.
  var esc = ExtCore.esc, isMN = ExtCore.isMN, cleanName = ExtCore.cleanName, findColumn = ExtCore.findColumn;

  var el = {};
  var worksheet = null;
  var cfg = null;
  var raw = null; // extracted data, see extract()
  var graph = null; // nodes, edges and layout of the last paint, see buildGraph()
  var renderToken = 0;
  var SVGNS = 'http://www.w3.org/2000/svg';
  var SEP = '\u0001';

  /** In-memory state (not saved). */
  var state = {
    sel: null, // the clicked item: { t: 'n' | 'e', id } (node id / link key)
    hover: null, // the hovered item, same shape
    query: '' // search text
  };

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  function init () {
    ['card', 'icon', 'title', 'explanation', 'tools', 'legend', 'legendrow', 'searchbox', 'search', 'plot',
      'svg', 'note', 'hint', 'tooltip', 'menu'].forEach(function (id) {
      el[id] = document.getElementById(id);
    });

    el.svg.addEventListener('mousemove', onHover);
    el.plot.addEventListener('mouseleave', function () { setHover(null); hideTooltip(); });
    el.plot.addEventListener('mouseleave', function () { hoverTableau(null); });
    el.plot.addEventListener('scroll', function () { hideTooltip(); hideMenu(); hoverTableau(null); });
    el.plot.addEventListener('click', onClick);
    el.plot.addEventListener('dblclick', onDblClick);
    document.addEventListener('mousedown', function (e) { if (!el.menu.contains(e.target)) hideMenu(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        hideMenu();
        if (document.activeElement === el.search && el.search.value) { el.search.value = ''; onSearch(); return; }
        if (state.sel) select(null);
      }
    });
    window.addEventListener('blur', hideMenu);

    var searchTimer = null;
    el.search.addEventListener('input', function () { clearTimeout(searchTimer); searchTimer = setTimeout(onSearch, 140); });
    el.search.addEventListener('keydown', function (e) { if (e.key === 'Enter') { clearTimeout(searchTimer); onSearch(true); } });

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
      cfg = Ms.read();

      worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, function () { loadParams(); refresh(); });
      // The ! panel's Reload: re-read the data in place (a frame reload loses Tableau's handshake).
      if (boot.onReload) boot.onReload(function () { loadParams(); refresh(); });
      loadParams();
      tableau.extensions.settings.addEventListener(tableau.TableauEventType.SettingsChanged, function () {
        // while the dialog's live preview drives the chart, saves (which lag behind it) are ignored
        if (liveActive) return;
        cfg = Ms.read();
        if (limitChanged()) refresh(); else paint();
      });
      window.addEventListener('storage', onLiveSettings);

      ExtParams.init({
        worksheet: worksheet,
        host: el.card,
        settings: function () { return cfg && cfg.paramControls; },
        onLayout: function () { paint(); },
        iconHtml: Ms.iconHtml
      });
      if (window.ResizeObserver) {
        new ResizeObserver(function () { schedule(); }).observe(document.body);
      } else {
        window.addEventListener('resize', schedule);
      }
      return refresh();
    }).catch(function (err) {
      if (initDone) {
        console.error('Measure Sankey failed to start:', err);
        showEmpty('Could not initialize the extension. Click the ! mark in the corner for details.');
        return;
      }
      initDone = true;
      clearTimeout(watchdog);
      clearTimeout(hintTimer);
      console.error('Measure Sankey failed to initialize:', err);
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
  var lastSize = '';
  function schedule () {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () {
      queued = false;
      var sz = el.card.clientWidth + 'x' + el.card.clientHeight;
      if (sz === lastSize && graph) return;
      paint();
    });
  }

  // ---------------------------------------------------------------------------
  // Parameters: for <Parameter> in the title / explanation
  // ---------------------------------------------------------------------------
  var params = {};
  var paramWatch = {};
  function loadParams () {
    try {
      if (!worksheet || !worksheet.getParametersAsync) return Promise.resolve();
      return worksheet.getParametersAsync().then(function (list) {
        var next = {};
        (list || []).forEach(function (p) {
          var cv = p.currentValue || {};
          next[String(p.name).toLowerCase()] = { name: p.name, value: cv.formattedValue != null ? String(cv.formattedValue) : String(cv.value) };
          var id = p.id || p.name;
          if (!paramWatch[id] && p.addEventListener && tableau.TableauEventType.ParameterChanged) {
            paramWatch[id] = true;
            p.addEventListener(tableau.TableauEventType.ParameterChanged, function () { loadParams().then(function () { if (raw) paintHeader(); }); });
          }
        });
        var changed = JSON.stringify(next) !== JSON.stringify(params);
        params = next;
        ExtFields.setParams(list); // settings of renamed parameters
        ExtText.setParams(Object.keys(next).map(function (k) { return next[k]; })); // shared with the title / explanation
        if (changed && raw && cfg) paintHeader();
      }).catch(function (e) { console.info('Measure Sankey: parameters not available', e && e.message); });
    } catch (e) { return Promise.resolve(); }
  }

  function paramValue (name) {
    var k = String(name || '').trim().replace(/^\[?parameters\]?\./i, '').replace(/^\[|\]$/g, '').toLowerCase();
    return params[k] ? params[k].value : null;
  }

  /** "<Year>" → the parameter's value; {total} {nodes} {links} {flow} → numbers of this chart. */
  /** The chart's own tokens and parameters, then fields ({Sales}, {Region.count}…: shared/text.js). */
  function fillText (text) { return ExtText.fill(ownTokens(text), { params: paramValue }); }

  function ownTokens (text) {
    var g = graph;
    return String(text || '')
      .replace(/<([^<>]+)>/g, function (all, nm) { var v = paramValue(nm); return v != null ? v : all; })
      .replace(/\{total\}/gi, function () { return g ? Ms.formatNumber(g.colTotal[0], cfg.numbers) : ''; })
      .replace(/\{links\}/gi, function () { return g ? g.edges.length.toLocaleString('en-US') : ''; })
      .replace(/\{nodes\}/gi, function () { return g ? g.nodes.length.toLocaleString('en-US') : ''; })
      .replace(/\{flow\}/gi, function () { return g ? g.levels.map(function (lv) { return Ms.levelName(cfg, lv); }).join(' → ') : ''; });
  }

  // ---------------------------------------------------------------------------
  // Live preview: the Format dialog also writes its settings to localStorage
  // (same origin), so the chart redraws at once instead of waiting for Tableau
  // to save them; the chart sends back what the dialog lists. Tableau's save
  // still follows.
  // ---------------------------------------------------------------------------
  var liveId = 'ms' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  var liveActive = false;
  var infoTimer = null;
  function onLiveSettings (e) {
    if (e.key !== 'measure-sankey:live:' + liveId || !e.newValue) return;
    try {
      var o = JSON.parse(e.newValue);
      liveActive = true;
      cfg = Ms.readFrom(o.cfg);
    } catch (err) { return; }
    if (limitChanged()) refresh(); else paint();
    clearTimeout(infoTimer);
    infoTimer = setTimeout(function () {
      try { if (raw) window.localStorage.setItem('measure-sankey:info:' + liveId, JSON.stringify(dialogInfo(null))); } catch (err) { /* ignore */ }
    }, 120);
  }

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
    var done = function () {
      if (!liveActive) return;
      liveActive = false;
      // the dialog may have closed before its last save: the chart has its latest settings, so it saves them
      try {
        if (tableau.extensions.settings.get(Ms.STORAGE_KEY) !== JSON.stringify(cfg)) Ms.write(cfg).catch(function () { /* viewer: can't save */ });
      } catch (e) { /* ignore */ }
      paint();
    };
    return ExtText.ready(worksheet).then(function () { return tableau.extensions.ui.displayDialogAsync(url, ExtText.addInfo(payload), options); }).then(done, function (err) {
      var closed = tableau.ErrorCodes && err && err.errorCode === tableau.ErrorCodes.DialogClosedByUser;
      if (!closed) console.warn('Measure Sankey dialog:', err && err.message);
      done();
    });
  }

  /** What the dialog needs to list: the measures and parameters. */
  function dialogInfo (focus) {
    var info = { focus: focus || null, liveId: liveId, measures: [], params: [], middle: {} };
    info.params = Object.keys(params).map(function (k) { return { name: params[k].name, value: params[k].value }; });
    if (!raw) return info;
    info.measures = raw.measures.map(function (m) {
      return { key: m.key, label: m.label, text: Ms.formatNumber(m.value, cfg.numbers) };
    });
    if (graph) graph.nodes.forEach(function (n) { if (n.middle) info.middle[n.key] = Ms.formatNumber(n.value, cfg.numbers); });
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
  // Data
  // ---------------------------------------------------------------------------
  var TILES = ['values', 'names'];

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

      var emptyMsg = null;
      if (!fields.values.length) {
        emptyMsg = 'Drop your measures onto <b>Measures</b>, one by one<br>(or <b>Measure Values</b> there and <b>Measure Names</b> on the tile below it).<br><br>' +
          'Then choose the level of each measure in Format Extension → Levels.';
      }
      if (emptyMsg) {
        raw = null;
        graph = null;
        if (first) { T.mark('tiles not filled'); T.done('Measure Sankey load timings'); }
        showEmpty(emptyMsg);
        return;
      }

      var table = results[1];
      if (table && table.error) throw table.error;
      if (fields.values.every(isMVField) && !(table.columns || []).some(function (c) { return /^measure names$/i.test(String(c.fieldName || '')); })) {
        raw = null;
        graph = null;
        if (first) { T.mark('no Measure Names'); T.done('Measure Sankey load timings'); }
        showEmpty('Also drop <b>Measure Names</b> onto the <b>Measure Names</b> tile, so the measures arrive one by one.');
        return;
      }

      var prevSig = raw && raw.sig;
      ExtFields.follow({ cfg: function () { return cfg; }, write: Ms.write, fields: fields, table: table }); // settings of renamed fields
      raw = extract(table, fields);
      raw.sig = fieldsSig(fields);
      if (prevSig && prevSig !== raw.sig) { state.sel = null; state.hover = null; }
      var tp = performance.now();
      paint();
      if (first) {
        T.mark('live result drawn', 'draw ' + Math.round(performance.now() - tp) + ' ms');
        T.done('Measure Sankey load timings');
      } else {
        T.line('refresh #' + token + ': fields ' + tFields + ' ms, data ' + tData + ' ms (' +
          (table.data ? table.data.length : 0) + ' rows), draw ' + Math.round(performance.now() - tp) + ' ms');
      }
    } catch (err) {
      console.error('Measure Sankey render failed:', err);
      if (first) { T.mark('render failed', err && err.message); T.done('Measure Sankey load timings'); }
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
      if (!fields[id]) return; // colour, size … are not used
      fields[id].push(e.field);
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

  function isMVField (f) { return /^measure values$/i.test(String(f && f.name || '').trim()); }

  function cellText (cell) {
    if (!cell) return null;
    var v = cell.value;
    if (v === null || v === undefined || v === '%null%') return null;
    var f = cell.formattedValue;
    if (f == null || f === '%null%') f = v;
    f = String(f);
    return f === '' ? null : f;
  }

  /**
   * Summary data → { measures: [{ key, label, value, rawName, ri }], long, mnField }
   * Two shapes: Measure Names / Measure Values (one row per measure) or one column per measure.
   * With other fields in the view there are more rows: a measure's rows are added up.
   * key: the measure's name as Tableau sends it (settings are saved under it). ri: its first row
   * in the summary data as sent (Tableau's own tooltip).
   */
  function extract (table, fields) {
    var cols = table.columns || [];
    var data = table.data || [];
    var byName = function (re) { return cols.find(function (c) { return re.test(String(c.fieldName || '')); }) || null; };
    var cMN = byName(/^measure names$/i);
    var cMV = byName(/^measure values$/i);
    var long = !!(cMN && cMV);
    var measures = [];
    var byKey = {};
    var measure = function (name, rawName) {
      var key = String(name).trim();
      if (!byKey['k' + key]) { byKey['k' + key] = { key: key, label: cleanName(key, { alias: true }), value: NaN, rawName: rawName, ri: null }; measures.push(byKey['k' + key]); }
      return byKey['k' + key];
    };
    var addTo = function (m, cell, ri) {
      var v = ExtCore.toNumber(cell);
      if (m.ri == null) m.ri = ri;
      if (isFinite(v)) m.value = isFinite(m.value) ? m.value + v : v;
    };
    // measures dropped one by one
    var taken = [];
    var wide = fields.values.filter(function (f) { return !isMVField(f); }).map(function (f) {
      var c = findColumn(table, f, taken);
      if (c) taken.push(c);
      return { f: f, col: c };
    });
    var guessed = [];
    wide.forEach(function (w) { // renamed pills: the free numeric columns, in order
      if (w.col) return;
      w.col = cols.find(function (c) { return taken.indexOf(c) < 0 && !isMN(c) && ExtCore.isNumericCol(c); }) || null;
      if (w.col) { taken.push(w.col); guessed.push(w.f.name + ' → ' + w.col.fieldName); }
    });
    if (guessed.length) console.info('Measure Sankey: matched renamed fields by position:', guessed);
    wide.forEach(function (w) { w.m = measure(w.f.name, null); });
    // Summary data arrives last-to-first: read it backwards so the measures keep the order of the view.
    var firstName = null;
    for (var i = data.length - 1; i >= 0; i--) {
      var row = data[i];
      var name = null;
      if (long) {
        name = cellText(row[cMN.index]);
        if (name != null) {
          if (firstName == null) firstName = name;
          addTo(measure(name, row[cMN.index].value), row[cMV.index], i);
        }
      }
      // with Measure Names in the view a single measure's value repeats on every measure's row: count it once
      if (!long || name === firstName) wide.forEach(function (w) { if (w.col) addTo(w.m, row[w.col.index], i); });
    }
    // SUM(Sales) and AVG(Sales) are both "Sales": keep the full names of such pairs
    var count = {};
    measures.forEach(function (m) { count[m.label] = (count[m.label] || 0) + 1; });
    measures.forEach(function (m) { if (count[m.label] > 1) m.label = m.key; });
    return { measures: measures, long: long, mnField: cMN ? cMN.fieldName : null };
  }

  // ---------------------------------------------------------------------------
  // Names
  // ---------------------------------------------------------------------------
  /** Name of column L (0-based among the columns shown). */
  function headerText (L) { return fillText(Ms.levelName(cfg, graph.levels[L])); }

  function authoring () {
    try { return tableau.extensions.environment.mode !== 'viewing'; } catch (e) { return false; }
  }

  /** The corner note: what is missing from the picture. What only the author can fix shows only while editing. */
  function noteText (g) {
    var list = function (a) { return a.length <= 3 ? a.join(', ') : a.slice(0, 3).join(', ') + ' +' + (a.length - 3); };
    var out = [];
    if (g.notDrawn.length) out.push('Not drawn (zero, negative or empty): ' + list(g.notDrawn));
    if (authoring()) {
      if (g.auto && raw.measures.length > 1) out.push('Starting layout. Choose the levels in Format Extension → Levels');
      if (g.emptyMiddle.length) out.push('Nothing flows through: ' + list(g.emptyMiddle));
      if (g.unplaced.length) out.push('No level yet: ' + list(g.unplaced) + ' (Format Extension → Levels)');
    }
    return out.join(' · ');
  }

  // "Save as picture": PNG of the whole card, including the part scrolled out of view (full: true).
  var pictureBtn = null;
  function paintPictureButton () {
    if (cfg.export && cfg.export.picture) {
      if (!pictureBtn) {
        pictureBtn = ExtSnapshot.button({
          host: el.card,
          element: el.card,
          full: true,
          title: function () { return (el.title && el.title.textContent) || (worksheet && worksheet.name) || 'Measure Sankey'; }
        });
      }
      pictureBtn.refresh();
    } else if (pictureBtn) {
      pictureBtn.destroy();
      pictureBtn = null;
    }
  }

  function applyFont (node, f) {
    node.style.fontFamily = Ms.fontStack(f.font);
    node.style.fontSize = f.size + 'px';
    node.style.fontWeight = String(f.weight);
    node.style.fontStyle = f.italic ? 'italic' : 'normal';
    if (f.color) node.style.color = f.color;
  }

  function cardBg () {
    var c = cfg.card;
    if (c.plotBgOpacity > 0) return Ms.rgba(c.plotBg, c.plotBgOpacity / 100);
    if (c.bgOpacity > 0) return Ms.rgba(c.bgColor, c.bgOpacity / 100);
    return '#FFFFFF';
  }

  function paintCard () {
    var c = cfg.card;
    el.card.style.padding = c.padding + 'px';
    el.card.style.backgroundColor = c.bgOpacity > 0 ? Ms.rgba(c.bgColor, c.bgOpacity / 100) : 'transparent';
    el.card.style.borderRadius = ExtCore.cardRadius(c);
    el.plot.style.marginTop = c.gap + 'px';
    el.plot.style.backgroundColor = c.plotBgOpacity > 0 ? Ms.rgba(c.plotBg, c.plotBgOpacity / 100) : 'transparent';
  }

  function paintHeader () {
    var ic = cfg.icon;
    var showIcon = ic.show && (ic.source === 'builtin' || ic.dataUrl);
    el.card.classList.toggle('no-icon', !showIcon);
    el.icon.style.display = showIcon ? '' : 'none';
    el.icon.innerHTML = '';
    var iconH = 0;
    if (showIcon) {
      var t = Math.max(8, Math.min(128, Number(ic.size) || 24));
      if (ic.source === 'builtin') {
        var r = Ms.iconHtml(ic.builtinId, ic.color, t);
        el.icon.innerHTML = r.html;
        iconH = r.h;
      } else {
        var iw = ic.w || 1; var ih = ic.h || 1;
        var W = iw >= ih ? t : Math.max(1, Math.round(t * iw / ih));
        var H = iw >= ih ? Math.max(1, Math.round(t * ih / iw)) : t;
        if (ic.mask) {
          var mk = 'url(' + ic.dataUrl + ') center / contain no-repeat';
          el.icon.innerHTML = '<span style="display:block;width:' + W + 'px;height:' + H + 'px;background-color:' + ic.color +
            ';-webkit-mask:' + mk + ';mask:' + mk + '"></span>';
        } else {
          el.icon.innerHTML = '<img alt="" src="' + ic.dataUrl + '" style="width:' + W + 'px;height:' + H + 'px">';
        }
        iconH = H;
      }
    }

    var ti = cfg.title;
    applyFont(el.title, ti);
    el.title.textContent = fillText(ti.text) || 'Flow';
    el.title.style.textAlign = ti.align || 'left';
    el.title.style.display = ti.show === false ? 'none' : '';

    var ex = cfg.explanation;
    var exText = fillText(ex.text);
    var hasText = ex.show && !!exText;
    applyFont(el.explanation, ex);
    el.explanation.style.textAlign = ti.align || 'left';
    el.explanation.textContent = hasText ? exText : ' ';
    el.explanation.style.display = hasText || ex.reserveSpace ? '' : 'none';

    var head = el.icon.parentNode;
    var headVisible = showIcon || ti.show !== false || hasText || ex.reserveSpace;
    head.style.display = headVisible ? '' : 'none';
    head.classList.toggle('icon-span', hasText && iconH > (el.title.offsetHeight || 19) * 1.5);
  }

  // ---------------------------------------------------------------------------
  // Legend + search
  // ---------------------------------------------------------------------------
  /**
   * Keeps the legend from eating the chart: a horizontal legend shows at most
   * two rows and a vertical one stays a single column; the rest scrolls.
   */
  function capLegend (lg, vertical) {
    var s = lg.style;
    s.maxHeight = ''; s.overflowY = ''; s.overflowX = '';
    if (!lg.children.length || lg.offsetParent === null) return;
    if (vertical) {
      s.maxHeight = '100%'; s.overflowY = 'auto'; s.overflowX = 'hidden';
      if (lg.scrollHeight > lg.clientHeight + 1) s.justifyContent = 'flex-start'; // centred content can't scroll to its top
      return;
    }
    var rects = Array.prototype.map.call(lg.children, function (c) { return c.getBoundingClientRect(); })
      .filter(function (r) { return r.height > 0; })
      .sort(function (a, b) { return a.top - b.top; });
    var rows = [];
    rects.forEach(function (r) {
      var last = rows[rows.length - 1];
      if (!last || r.top >= last.bottom - 1) rows.push({ top: r.top, bottom: r.bottom });
      else last.bottom = Math.max(last.bottom, r.bottom);
    });
    if (rows.length <= 2) return;
    var cs = getComputedStyle(lg);
    var h = rows[1].bottom - lg.getBoundingClientRect().top + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    s.maxHeight = Math.ceil(h + 1) + 'px';
    s.overflowY = 'auto'; s.overflowX = 'hidden';
  }

  function paintTools () {
    var lg = cfg.legend;
    var L = el.legend;
    L.innerHTML = '';
    L.style.fontFamily = Ms.fontStack(lg.font);
    L.style.fontSize = lg.size + 'px';
    L.style.color = lg.color;
    var items = [];
    if (lg.show) {
      items = cfg.groups.filter(function (g) { return g.name && graph.nodes.some(function (n) { return MsModel.groupOf(cfg, n.key) === g; }); })
        .map(function (g) { return { name: g.name, color: g.color }; });
      // without colour groups: the level colours
      if (!items.length && cfg.nodes.colorBy === 'level') items = graph.levels.map(function (lv, i) { return { name: headerText(i), color: Ms.levelCfg(cfg, lv - 1).color }; });
    }
    items.forEach(function (x) {
      var it = document.createElement('span');
      it.className = 'lg-item';
      var sw = document.createElement('span');
      sw.className = 'lg-sw';
      sw.style.background = x.color;
      var tx = document.createElement('span');
      tx.textContent = x.name;
      it.append(sw, tx);
      L.appendChild(it);
    });
    // where the legend goes
    var inHeader = lg.position === 'header';
    if (inHeader && L.parentNode !== el.tools) el.tools.insertBefore(L, el.searchbox);
    if (!inHeader && L.parentNode !== el.legendrow) el.legendrow.appendChild(L);
    el.legendrow.classList.toggle('is-on', !inHeader && L.children.length > 0);
    el.card.classList.toggle('legend-bottom', lg.position === 'bottom');
    capLegend(L, false);

    var S = cfg.search;
    el.searchbox.classList.toggle('is-on', !!S.show);
    el.search.placeholder = S.placeholder || '';
    el.search.style.width = Math.max(100, Number(S.width) || 180) + 'px';
    el.tools.classList.toggle('is-empty', !(inHeader && L.children.length) && !S.show);
  }


  // ---------------------------------------------------------------------------
  // Search text
  // ---------------------------------------------------------------------------
  function matchText (s, q) { return String(s).toLowerCase().indexOf(q) >= 0; }

  // ---------------------------------------------------------------------------
  // Paint
  // ---------------------------------------------------------------------------
  function sameItem (a, b) { return !!a && !!b && a.t === b.t && a.id === b.id; }
  function itemOf (it) { return it ? (it.t === 'n' ? graph.byId[it.id] : graph.edgeByKey[it.id]) : null; }

  function paint () {
    ExtParams.sync(); // parameter controls first: they take room from the plot
    if (!cfg) return;
    if (!raw) return;
    lastSize = el.card.clientWidth + 'x' + el.card.clientHeight;
    el.card.classList.remove('is-empty');
    el.hint.innerHTML = '';
    hideTooltip();
    hoverTableau(null);

    graph = MsModel.build(raw.measures, cfg);
    if (!graph.nodes.length) {
      showEmpty('No measure to draw.<br>' + esc(noteText(graph)));
      return;
    }
    if (state.sel && !itemOf(state.sel)) state.sel = null;
    if (state.hover && !itemOf(state.hover)) state.hover = null;

    paintCard();
    paintHeader();
    paintTools();
    layoutAndDraw();
    applyHighlight();
    paintPictureButton();
    el.note.textContent = noteText(graph);
  }

  // ---------------------------------------------------------------------------
  // Layout + drawing (one SVG: links, nodes, labels, headers)
  // ---------------------------------------------------------------------------
  var measureCtx = null;
  var measureCache = {};
  function textWidth (text, font, size) {
    var key = font + '|' + size;
    var cache = measureCache[key] || (measureCache[key] = {});
    if (cache[text] != null) return cache[text];
    var w;
    try {
      if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
      measureCtx.font = font;
      w = measureCtx.measureText(text).width;
    } catch (e) { w = NaN; }
    if (!(w >= 0)) w = text.length * size * 0.56;
    cache[text] = w;
    return w;
  }

  /** A font list for style="…": the double quotes around font names would end the attribute. */
  function fontAttr (font) { return Ms.fontStack(font).replace(/"/g, "'"); }

  function fitText (text, maxW, font, size) {
    if (textWidth(text, font, size) <= maxW) return text;
    var lo = 0; var hi = text.length;
    while (lo < hi) {
      var mid = Math.ceil((lo + hi) / 2);
      if (textWidth(text.slice(0, mid) + '…', font, size) <= maxW) lo = mid; else hi = mid - 1;
    }
    return lo > 0 ? text.slice(0, lo).replace(/\s+$/, '') + '…' : '';
  }

  /** Full-precision number for the tooltip. */
  function fullNumber (v) {
    var f = cfg.numbers;
    var t = ExtCore.fixed(v, Number.isInteger(v) ? 0 : 2);
    if (!f.unit) return t;
    return f.unitPosition === 'prefix' ? f.unit + ' ' + t : t + ' ' + f.unit;
  }

  function pct (v, total) { return total > 0 ? ExtCore.fixed(v / total * 100, v / total < 0.1 ? 1 : 0) + '%' : ''; }

  function nodeColors (g) {
    var N = cfg.nodes;
    var pal = (N.palette && N.palette.length ? N.palette : Ms.PALETTE);
    var next = 0;
    g.cols.forEach(function (col) { // left to right: "source" takes the colour of a node already coloured
      col.slice().sort(function (a, b) { return a.list - b.list; }).forEach(function (n) {
        var own = MsModel.measureCfg(cfg, n.key);
        var turn = N.colorBy === 'measure' || (N.colorBy === 'source' && !n.ins.length) ? pal[next++ % pal.length] : null;
        var grp = MsModel.groupOf(cfg, n.key);
        if (own.ownColor && own.color) n.color = own.color;
        else if (grp) n.color = grp.color;
        else if (N.colorBy === 'single') n.color = N.color;
        else if (turn) n.color = turn;
        else if (N.colorBy === 'source') n.color = n.ins.reduce(function (best, e) { return e.value > best.value ? e : best; }).a.color;
        else n.color = Ms.levelCfg(cfg, n.level - 1).color;
      });
    });
  }

  function layoutAndDraw () {
    var g = graph;
    var K = g.cols.length;
    var W = Math.max(60, el.plot.clientWidth);
    var Hall = Math.max(60, el.plot.clientHeight);
    var Hd = cfg.headers, N = cfg.nodes, Lb = cfg.labels, Nm = cfg.numbers;
    var hdrH = Hd.show ? Hd.size + 8 + (Hd.totals ? Hd.size : 0) : 0;
    var H = Math.max(40, Hall - hdrH - 4);
    var nodeW = Math.max(6, Math.min(40, Number(N.width) || 14));

    // margins: room for labels that stand outside the first / last column
    var maxLw = Math.max(40, Number(Lb.maxWidth) || 170);
    var padL = 2; var padR = 2;
    var labs = g.cols.map(function (c, L) { return MsModel.labelOf(g, cfg, L); });
    var cap = Math.min(maxLw, W * 0.35);
    if (Lb.show && labs[0].side === 'left') padL = Math.min(cap, labelsWidth(g, 0, labs[0])) + 8;
    if (Lb.show && labs[K - 1].side === 'right') padR = Math.min(cap, labelsWidth(g, K - 1, labs[K - 1])) + 8;
    var pitch = K > 1 ? Math.max(10, (W - padL - padR - nodeW) / (K - 1)) : 0;

    // vertical scale: one px-per-unit for every column, so heights compare across columns
    var ky = Infinity;
    var gaps = [];
    var room0 = { K: K, W: W, padL: padL, pitch: pitch, labs: labs, nodeW: nodeW, maxLw: maxLw };
    var above = g.cols.map(function (c, L) { return Lb.show && labs[L].side === 'above' ? aboveHeight(g, L, room0) + 4 : 0; }); // labels on top of the nodes need room there
    g.cols.forEach(function (col, L) {
      var n = col.length;
      var gap = n > 1 ? Math.min(Math.max(Number(N.gap) || 0, above[L]), 0.35 * H / (n - 1)) : 0;
      gaps[L] = gap;
      var room = H - gap * (n - 1) - above[L];
      var lo = 0; var hi = room / (g.colTotal[L] || 1);
      for (var it = 0; it < 28; it++) { // nodes never get thinner than 1 px: solve for the scale that still fits
        var mid = (lo + hi) / 2;
        var used = 0;
        col.forEach(function (nd) { used += Math.max(1, nd.value * mid); });
        if (used > room) hi = mid; else lo = mid;
      }
      ky = Math.min(ky, lo);
    });
    if (!isFinite(ky) || ky <= 0) ky = 0.0001;

    g.nodes.forEach(function (n, i) { n.i = i; });
    nodeColors(g);
    g.cols.forEach(function (col, L) {
      var total = 0;
      col.forEach(function (n) { n.h = Math.max(1, n.value * ky); total += n.h; });
      total += gaps[L] * (col.length - 1);
      var y = hdrH + Math.max(above[L], (H - total) / 2);
      col.forEach(function (n) { n.x = padL + L * pitch; n.y = y; y += n.h + gaps[L]; });
    });

    // link ports: stacked inside each node, ordered by where the other end is
    g.nodes.forEach(function (n) {
      n.outs.sort(function (p, q) { return (p.b.y + p.b.h / 2) - (q.b.y + q.b.h / 2) || p.b.L - q.b.L; });
      n.ins.sort(function (p, q) { return (p.a.y + p.a.h / 2) - (q.a.y + q.a.h / 2) || p.a.L - q.a.L; });
      var yo = n.y; var yi = n.y;
      n.outs.forEach(function (e) { e.t = e.value * ky; e.sy = yo; yo += e.t; });
      n.ins.forEach(function (e) { e.t = e.value * ky; e.ty = yi; yi += e.t; });
    });

    var bFont = fontAttr(Lb.font);

    // gradients (only while there are few links: each one is its own definition)
    var gradient = cfg.links.color === 'gradient' && g.edges.length <= 600;
    var defs = [];
    var linkFill = function (e, i) {
      var c = cfg.links.color;
      if (c === 'single') return cfg.links.singleColor;
      if (c === 'target') return e.b.color;
      if (c === 'outer') return MsModel.outerEnd(g, e).color;
      if (gradient) {
        var x0 = e.a.x + nodeW; var x1 = e.b.x;
        defs.push('<linearGradient id="g' + i + '" gradientUnits="userSpaceOnUse" x1="' + x0.toFixed(1) + '" x2="' + Math.max(x1, x0 + 1).toFixed(1) +
          '" y1="0" y2="0"><stop offset="0" stop-color="' + e.a.color + '"/><stop offset="1" stop-color="' + e.b.color + '"/></linearGradient>');
        return 'url(#g' + i + ')';
      }
      return e.a.color;
    };

    var f1 = function (v) { return v.toFixed(1); };
    var linkHtml = g.edges.map(function (e, i) {
      var x0 = e.a.x + nodeW; var x1 = e.b.x;
      var xm = (x0 + x1) / 2;
      var t = Math.max(e.t, 0.3);
      var d = 'M' + f1(x0) + ',' + f1(e.sy) + 'C' + f1(xm) + ',' + f1(e.sy) + ' ' + f1(xm) + ',' + f1(e.ty) + ' ' + f1(x1) + ',' + f1(e.ty) +
        'L' + f1(x1) + ',' + f1(e.ty + t) + 'C' + f1(xm) + ',' + f1(e.ty + t) + ' ' + f1(xm) + ',' + f1(e.sy + t) + ' ' + f1(x0) + ',' + f1(e.sy + t) + 'Z';
      return '<path class="lk" data-e="' + i + '" d="' + d + '" fill="' + linkFill(e, i) + '"/>';
    }).join('');

    var nodeHtml = g.nodes.map(function (n, i) {
      return '<rect class="nd" data-n="' + i + '" x="' + f1(n.x) + '" y="' + f1(n.y) + '" width="' + nodeW + '" height="' + f1(n.h) +
        '" rx="' + f1(Math.min(Number(N.radius) || 0, nodeW / 2, n.h / 2)) + '" fill="' + n.color + '"/>';
    }).join('');

    var labelHtml = Lb.show ? drawLabels(g, { K: K, W: W, H: H, hdrH: hdrH, padL: padL, pitch: pitch, labs: labs, nodeW: nodeW, maxLw: maxLw, bFont: bFont }) : '';

    // column headers (+ totals)
    var headHtml = '';
    if (Hd.show) {
      var hFont = fontAttr(Hd.font);
      var hf = Hd.weight + ' ' + Hd.size + 'px ' + hFont;
      g.cols.forEach(function (col, L) {
        var last = L === K - 1 && K > 1;
        var x = last ? padL + L * pitch + nodeW : padL + L * pitch;
        var txt = headerText(L);
        if (Hd.uppercase) txt = txt.toUpperCase();
        var maxW = Math.max(30, (K > 1 ? pitch : W) - 8);
        var shown = fitText(txt, maxW - (Hd.spacing || 0) * Hd.size * txt.length, hf, Hd.size);
        headHtml += '<text class="hd" x="' + f1(x) + '" y="' + (Hd.size + 1) + '" text-anchor="' + (last ? 'end' : 'start') + '" fill="' + Hd.color +
          '" style="font-family:' + hFont + ';font-size:' + Hd.size + 'px;font-weight:' + Hd.weight + ';letter-spacing:' + (Hd.spacing || 0) + 'em">' +
          (shown !== txt ? '<title>' + esc(txt) + '</title>' : '') + esc(shown) + '</text>';
        if (Hd.totals) {
          headHtml += '<text class="hd-total" x="' + f1(x) + '" y="' + (Hd.size * 2 + 3) + '" text-anchor="' + (last ? 'end' : 'start') + '" fill="' + Lb.valueColor +
            '" style="font-family:' + fontAttr(Nm.font) + ';font-size:' + Hd.size + 'px">' + esc(Ms.formatNumber(g.colTotal[L], Nm)) + '</text>';
        }
      });
    }

    var svg = el.svg;
    svg.setAttribute('width', W);
    svg.setAttribute('height', Hall);
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hall);
    svg.innerHTML = (defs.length ? '<defs>' + defs.join('') + '</defs>' : '') + '<g class="g-links">' + linkHtml + '</g><g class="g-nodes">' + nodeHtml +
      '</g><g class="g-labels">' + labelHtml + '</g><g class="g-heads">' + headHtml + '</g>';
    g.W = W; g.H = Hall;
    var all = function (sel) { return svg.querySelectorAll ? Array.prototype.slice.call(svg.querySelectorAll(sel)) : []; };
    g.linkEls = all('.lk');
    g.nodeEls = all('.nd');
    g.labelEls = {};
    all('.lb').forEach(function (t) { g.labelEls[t.getAttribute('data-l')] = t; });
  }

  function valueSize () { return Math.max(7, cfg.labels.size - 1); }

  /** "298M · 14%" as the level shows it ('' = name only). */
  function valueLine (g, n, lab) {
    var vs = [];
    if (lab.value) vs.push(Ms.formatNumber(n.real, cfg.numbers)); // the measure's own value, minus sign included
    if (lab.percent) {
      var d = cfg.labels.percentDecimals;
      var t = g.colTotal[n.L];
      vs.push(d === 'auto' ? pct(n.value, t) : ExtCore.fixed(t > 0 ? n.value / t * 100 : 0, Number(d)) + '%');
    }
    return vs.join(' · ');
  }

  function nameFontOf (lab) { return lab.weight + ' ' + cfg.labels.size + 'px ' + fontAttr(cfg.labels.font); }
  function valueFontOf () { return cfg.labels.valueWeight + ' ' + valueSize() + 'px ' + fontAttr(cfg.labels.font); }

  /** The width the labels of a column would like to have. */
  function labelsWidth (g, L, lab) {
    return g.cols[L].reduce(function (w, n) {
      var v = valueLine(g, n, lab);
      var a = textWidth(n.label, nameFontOf(lab), cfg.labels.size);
      var b = v ? textWidth(v, valueFontOf(), valueSize()) : 0;
      return Math.max(w, Math.ceil(v && lab.lines === 'one' ? a + 5 + b : Math.max(a, b)) + 2);
    }, 0);
  }

  /** Text on up to `max` lines no wider than w: { lines, full } (full: nothing was cut). */
  function wrapName (text, w, lab, max) {
    var font = nameFontOf(lab); var size = cfg.labels.size;
    return MsModel.wrap(text, max, function (t) { return textWidth(t, font, size) <= w; }, function (t) { return fitText(t, w, font, size); });
  }

  /**
   * One label as rows: { rows: [{ name, value }], h, cut } (value under the name, or behind its last line).
   * max: most lines for the name. inline: value behind the name; when it doesn't fit there, it goes on its
   * own line (max > 1), the name gives way (levels that ask for one line) or the value is left out.
   */
  function composeLabel (g, n, lab, avail, max, inline) {
    var size = cfg.labels.size;
    var vSize = valueSize();
    var v = valueLine(g, n, lab);
    var rows; var cut;
    var nameW = avail;
    if (v) v = fitText(v, avail, valueFontOf(), vSize);
    var vw = v ? textWidth(v, valueFontOf(), vSize) + 5 : 0;
    var fits = function (line) { return textWidth(line, nameFontOf(lab), size) + vw <= avail; };
    if (v && inline && max === 1 && lab.lines === 'one' && !fits(n.label) && avail - vw >= 30) nameW = avail - vw;
    var wrapped = wrapName(n.label, nameW, lab, max);
    cut = !wrapped.full;
    rows = wrapped.lines.map(function (t) { return { name: t }; });
    if (!rows.length) return null;
    if (v) {
      if (inline && fits(rows[rows.length - 1].name)) rows[rows.length - 1].value = v;
      else if (!inline || max > 1) rows.push({ value: v });
      else cut = true;
    }
    var names = wrapped.lines.length;
    return { rows: rows, cut: cut, h: Math.round(rows.length === 1 ? size * 1.3 : names * size * 1.2 + (rows.length - names) * vSize * 1.2) };
  }

  /** The room a column's labels have beside / above their nodes. */
  function labelRoom (L, m) {
    var side = m.labs[L].side;
    var avail;
    if (side === 'above') {
      // up to the nodes on both sides when nothing stands in between, else half way
      var away = (L === 0 || m.labs[L - 1].side === 'left') && (L === m.K - 1 || m.labs[L + 1].side === 'right');
      avail = m.K === 1 ? m.W - 4 : L > 0 && L < m.K - 1 && away ? 2 * (m.pitch - m.nodeW) - 10 : m.pitch - 10;
    }
    else if (side === 'right') avail = L < m.K - 1 ? m.pitch - m.nodeW - 10 : m.W - (m.padL + L * m.pitch + m.nodeW + 6) - 2;
    else avail = L > 0 ? m.pitch - m.nodeW - 10 : m.padL + L * m.pitch - 6 - 2;
    // two labels face each other across this gap
    if ((side === 'right' && L < m.K - 1 && m.labs[L + 1].side === 'left') || (side === 'left' && L > 0 && m.labs[L - 1].side === 'right')) avail = (m.pitch - m.nodeW - 14) / 2;
    return Math.min(avail, m.maxLw);
  }

  function nameLines () { return Math.max(1, Math.min(6, Math.round(Number(cfg.labels.nameLines)) || 1)); }

  /** Height of the tallest label above a node of this column. */
  function aboveHeight (g, L, m) {
    var lab = m.labs[L];
    var avail = labelRoom(L, m);
    return g.cols[L].reduce(function (h, n) {
      var c = avail < 26 ? null : composeLabel(g, n, lab, avail, nameLines(), lab.lines !== 'two');
      return Math.max(h, c ? c.h : 0);
    }, 0);
  }

  /**
   * Where each label of a column goes: { node id: { c: composed label, top } }.
   * Beside the nodes: first every label in full, clashing ones moved apart a little; names get fewer
   * lines until that works. In a column too crowded even for that: biggest nodes first, on one line each,
   * a label that would touch another is hidden. Names that were cut then wrap where there is room.
   */
  function placeLabels (g, L, m) {
    var lab = m.labs[L];
    var avail = labelRoom(L, m);
    var out = {};
    if (avail < 26) return out;
    var col = g.cols[L];
    var most = nameLines();
    var one = lab.lines === 'one';
    var lo = m.hdrH; var hi = m.hdrH + m.H;
    var at = function (n, h) { return Math.max(lo, Math.min(n.y + n.h / 2 - h / 2, hi - h)); };
    if (lab.side === 'above') {
      col.forEach(function (n) {
        var c = composeLabel(g, n, lab, avail, most, lab.lines !== 'two');
        if (c) out[n.id] = { c: c, top: n.y - c.h - 3 };
      });
      return out;
    }
    var ys = col.slice().sort(function (p, q) { return p.y - q.y; });
    for (var max = most; max >= 1; max--) {
      var cs = ys.map(function (n) { return composeLabel(g, n, lab, avail, max, one); });
      if (cs.some(function (c) { return !c; })) break;
      var tall = Math.max.apply(null, cs.map(function (c) { return c.h; }));
      var tops = MsModel.spread(ys.map(function (n, i) { return { top: at(n, cs[i].h), h: cs[i].h }; }), lo, hi + 3, Math.max(Math.round(cfg.labels.size * 1.3), tall / 2));
      if (!tops) continue;
      ys.forEach(function (n, i) { out[n.id] = { c: cs[i], top: tops[i] }; });
      break;
    }
    var free = function (n, c, top) {
      return col.every(function (o) {
        var p = out[o.id];
        return o === n || !p || top >= p.top + p.c.h + 1 || top + c.h <= p.top - 1;
      });
    };
    var bySize = col.slice().sort(function (p, q) { return q.value - p.value; });
    var tryAll = function (n, list) {
      list.some(function (x) {
        var c = composeLabel(g, n, lab, avail, x[0], x[1]);
        if (!c || !free(n, c, at(n, c.h))) return false;
        out[n.id] = { c: c, top: at(n, c.h) };
        return true;
      });
    };
    var placed = Object.keys(out).length > 0;
    if (!placed) bySize.forEach(function (n) { tryAll(n, one ? [[1, true]] : [[1, false], [1, true]]); });
    var wraps = [];
    for (var k = most; k > 1; k--) wraps.push([k, one]);
    bySize.forEach(function (n) { if (out[n.id] && out[n.id].c.cut) tryAll(n, wraps); });
    return out;
  }

  /** Labels beside or above the nodes (Format → Nodes & labels; per level: MsModel.labelOf). */
  function drawLabels (g, m) {
    var Lb = cfg.labels;
    var valSize = valueSize();
    var halo = Lb.halo ? ' stroke="' + Lb.haloColor + '" stroke-width="3" stroke-linejoin="round" paint-order="stroke"' : '';
    var valAttr = ' font-size="' + valSize + '" font-weight="' + Lb.valueWeight + '" fill="' + Lb.valueColor + '"';
    var html = '';
    g.cols.forEach(function (col, L) {
      var lab = m.labs[L];
      var side = lab.side;
      var spots = placeLabels(g, L, m);
      col.forEach(function (n) {
        var p = spots[n.id];
        if (!p) return;
        var w = p.c.rows.reduce(function (a, r) {
          return Math.max(a, (r.name ? textWidth(r.name, nameFontOf(lab), Lb.size) : 0) + (r.value ? textWidth(r.value, valueFontOf(), valSize) + 5 : 0));
        }, 0);
        var x = (side === 'right' ? n.x + m.nodeW + 6 : side === 'left' ? n.x - 6 : Math.max(w / 2, Math.min(m.W - w / 2, n.x + m.nodeW / 2))).toFixed(1);
        var y = p.top;
        var body = p.c.rows.map(function (r) {
          var t;
          if (r.name) {
            t = '<tspan x="' + x + '" y="' + (y + Lb.size * (p.c.rows.length === 1 ? 1 : 0.95)).toFixed(1) + '">' + esc(r.name) + '</tspan>' +
              (r.value ? '<tspan' + valAttr + ' dx="5">' + esc(r.value) + '</tspan>' : '');
            y += Lb.size * 1.2;
          } else {
            t = '<tspan x="' + x + '" y="' + (y + valSize * 0.95).toFixed(1) + '"' + valAttr + '>' + esc(r.value) + '</tspan>';
          }
          return t;
        }).join('');
        var vline = valueLine(g, n, lab);
        html += '<text class="lb" data-l="' + n.i + '" text-anchor="' + (side === 'right' ? 'start' : side === 'left' ? 'end' : 'middle') + '"' + halo + ' fill="' + Lb.color +
          '" style="font-family:' + m.bFont + ';font-size:' + Lb.size + 'px;font-weight:' + lab.weight + '">' +
          (p.c.cut ? '<title>' + esc(n.label + (vline ? ' · ' + vline : '')) + '</title>' : '') + body + '</text>';
      });
    });
    return html;
  }

  // ---------------------------------------------------------------------------
  // Highlight: hover / click an item, or search matches → lit nodes and links, the rest dims
  // ---------------------------------------------------------------------------
  /** For a node: everything before and after it. For a link: just the link and its two nodes. */
  function litFor (items) {
    var lit = { nodes: {}, edges: {} };
    items.forEach(function (it) {
      if (it.t === 'e') {
        var e = graph.edgeByKey[it.id];
        if (e) { lit.edges[e.key] = 1; lit.nodes[e.a.id] = 1; lit.nodes[e.b.id] = 1; }
        return;
      }
      var t = MsModel.trace(graph, it.id);
      Object.assign(lit.nodes, t.nodes);
      Object.assign(lit.edges, t.edges);
    });
    return lit;
  }

  function applyHighlight () {
    var g = graph;
    if (!g || !g.linkEls) return;
    var H = cfg.highlight;
    var q = String(state.query || '').trim().toLowerCase();
    var matches = {};
    var items = [];
    if (state.sel) items.push(state.sel);
    else if (H.hover && state.hover) items.push(state.hover);
    var searching = false;
    if (q) {
      var found = [];
      g.nodes.forEach(function (n) { if (matchText(n.label, q)) { matches[n.id] = 1; found.push({ t: 'n', id: n.id }); } });
      if (!items.length) { items = found; searching = true; }
    }
    var lit = items.length || searching ? litFor(items) : null;
    var baseOp = cfg.links.opacity / 100;
    var litOp = H.linkOpacity / 100;
    var dimOp = H.dimOpacity / 100;
    var strict = cfg.search.mode === 'filter' && searching;
    var nodeDim = strict ? 0.06 : Math.max(dimOp, 0.25);
    var linkDim = strict ? 0.02 : dimOp;
    g.edges.forEach(function (e, i) {
      var elx = g.linkEls[i];
      if (elx) elx.setAttribute('fill-opacity', String(lit ? (lit.edges[e.key] ? litOp : linkDim) : baseOp));
    });
    g.nodes.forEach(function (n, i) {
      var op = lit ? (lit.nodes[n.id] ? 1 : nodeDim) : 1;
      var ne = g.nodeEls[i];
      if (ne) {
        ne.setAttribute('opacity', String(op));
        if (matches[n.id]) { ne.setAttribute('stroke', H.matchColor); ne.setAttribute('stroke-width', '2'); }
        else { ne.removeAttribute('stroke'); ne.removeAttribute('stroke-width'); }
      }
      var le = g.labelEls && g.labelEls[i];
      if (le) le.setAttribute('opacity', String(op));
    });
  }

  function onSearch (jump) {
    var q = el.search.value;
    if (q === state.query && !jump) return;
    state.query = q;
    applyHighlight();
  }

  function setHover (it) {
    if (sameItem(it, state.hover)) return;
    state.hover = it;
    applyHighlight();
  }

  // ---------------------------------------------------------------------------
  // Hover, click, select
  // ---------------------------------------------------------------------------
  function itemFromEvent (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-n],[data-e]') : null;
    if (!t || !graph) return null;
    if (t.getAttribute('data-n') != null) { var n = graph.nodes[Number(t.getAttribute('data-n'))]; return n ? { t: 'n', id: n.id } : null; }
    var ed = graph.edges[Number(t.getAttribute('data-e'))];
    return ed ? { t: 'e', id: ed.key } : null;
  }

  function onHover (e) {
    var it = itemFromEvent(e);
    setHover(it);
    var obj = itemOf(it);
    if (obj && cfg.interaction.tableauTooltip && !tableauTooltipFailed) {
      hideTooltip();
      hoverTableau(obj, e.clientX, e.clientY);
      return;
    }
    hoverTableau(null);
    if (obj && cfg.tooltip.show) showTooltip(it, obj, e.clientX, e.clientY); else hideTooltip();
  }

  // Tableau's own tooltip: a measure's own row (a link uses its source's);
  // ri = the row's 0-based position in the summary data as sent.
  var tableauTooltipRow = null;
  var tableauTooltipFailed = false;
  function hoverTableau (obj, x, y) {
    var m = obj && (obj.m || (obj.a.middle ? obj.b.m : obj.a.m)); // a middle total has no row of its own
    var ri = m && m.ri != null ? m.ri : null;
    if (ri === tableauTooltipRow) return; // only when the hovered row changes
    if (ri == null && tableauTooltipRow == null) return;
    tableauTooltipRow = ri;
    if (!cfg || tableauTooltipFailed || (ri != null && !cfg.interaction.tableauTooltip)) return;
    if (ExtCore.hoverTooltip(worksheet, ri, { x: x, y: y }) === false) { tableauTooltipFailed = true; tableauTooltipRow = null; }
  }

  function onClick (e) {
    if (e.detail > 1) return;
    var it = itemFromEvent(e);
    hideMenu();
    select(it && !sameItem(it, state.sel) ? it : null);
  }

  function onDblClick (e) {
    var it = itemFromEvent(e);
    if (!it || it.t !== 'n' || cfg.interaction.dblclick !== 'format') return;
    openDialog({ tab: 'levels', item: graph.byId[it.id].key });
  }

  function select (it) {
    state.sel = it;
    applyHighlight();
    if (!cfg.interaction.selectInTableau || !raw.long) return; // one mark for all measures: nothing to select apart
    var obj = itemOf(it);
    var names = !obj ? [] : (it.t === 'n' ? [obj] : [obj.a, obj.b]).map(function (n) { return n.m.rawName; }).filter(function (v) { return v != null; });
    if (names.length) ExtCore.select(worksheet, [{ fieldName: raw.mnField, value: names }], 'Measure Sankey'); else clearTableauSelection();
  }

  function clearTableauSelection () {
    ExtCore.clearSelection(worksheet);
  }

  // ---------------------------------------------------------------------------
  // Tooltip
  // ---------------------------------------------------------------------------
  function showTooltip (it, obj, x, y) {
    var html;
    var rows = [];
    var worked = false; // the amount is a share worked out from the totals, not a measure
    var part = function (v, of) { return fullNumber(v) + ' (' + pct(v, of) + ')'; };
    if (it.t === 'n') {
      var n = obj;
      html = '<div class="tt-level"><span class="lg-sw" style="background:' + n.color + '"></span>' + esc(headerText(n.L)) + '</div>' +
        '<div class="tt-name">' + esc(n.label) + '</div>';
      rows.push(['Value', fullNumber(n.real)]);
      if (graph.cols[n.L].length > 1) rows.push(['Share of ' + headerText(n.L), pct(n.value, graph.colTotal[n.L])]);
      if (n.ins.length) rows.push(['Comes in', part(n.in, n.value)]);
      if (n.outs.length) rows.push(['Flows on', part(n.out, n.value)]);
      if (n.middle && n.ins.length && n.outs.length && Math.abs(n.in - n.out) > n.value * 1e-6) rows.push([n.in > n.out ? 'Left over' : 'Short by', fullNumber(Math.abs(n.in - n.out))]);
    } else {
      var e = obj;
      html = '<div class="tt-level"><span class="lg-sw" style="background:' + e.a.color + '"></span>' + esc(headerText(e.a.L)) + ' → ' + esc(headerText(e.b.L)) + '</div>' +
        '<div class="tt-name">' + esc(e.a.label) + ' → ' + esc(e.b.label) + '</div>';
      rows.push(['Flow', fullNumber(e.value)]);
      rows.push(['Share of ' + e.a.label, pct(e.value, e.a.value)]);
      rows.push(['Share of ' + e.b.label, pct(e.value, e.b.value)]);
      worked = e.b.ins.length > 1 && e.a.outs.length > 1;
    }
    html += '<div class="tt-rows">' + rows.map(function (r) {
      return '<div class="tt-row"><span class="nm">' + esc(r[0]) + '</span><span class="vl">' + esc(r[1]) + '</span></div>';
    }).join('') + '</div>';
    if (worked) html += '<div class="tt-hint">Estimated from the measure totals</div>';
    html += '<div class="tt-hint">click to ' + (sameItem(it, state.sel) ? 'clear' : 'keep the highlight') + '</div>';
    var t = el.tooltip;
    t.innerHTML = html;
    t.style.display = 'block';
    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    var size = ExtCore.fitTooltip(t);
    var w = size.w; var h = size.h;
    var left = x + 14; var top = y + 14;
    if (left + w > vw - 4) left = Math.max(4, x - w - 14);
    if (top + h > vh - 4) top = Math.max(4, y - h - 14);
    t.style.left = left + 'px';
    t.style.top = top + 'px';
  }

  function hideTooltip () { if (el.tooltip) el.tooltip.style.display = 'none'; }

  // ---------------------------------------------------------------------------
  // Right-click menu
  // ---------------------------------------------------------------------------

  function hideMenu () { if (el.menu) el.menu.style.display = 'none'; }

  // ---------------------------------------------------------------------------
  function showEmpty (html) {
    el.card.classList.add('is-empty');
    hideTooltip();
    el.hint.innerHTML = html;
  }

  window.MeasureSankey = { init: init, _state: state, _graph: function () { return graph; } };
})();
