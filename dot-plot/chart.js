'use strict';

/**
 * Dot Plot — Tableau Viz Extension.
 *
 * Marks card tiles (declared in extension.json):
 *   category  Rows: 0–2 discrete dimensions, one row per member
 *   values    Values: 1–8 measures; one dot per measure (e.g. Before, During, After)
 *   series    Dots: 1 discrete dimension (optional); one dot per member of it, for the first measure
 *   weight    Weight: 1 measure (optional), how much each row counts in the headline
 *
 * One row per category: its dots on a shared axis, joined by a line. Above the rows, the change of
 * each dot against the baseline dot over all rows; below, the axis and the legend.
 * The arithmetic is in model.js (DpModel).
 */
(function () {
  // Shared helpers (shared/core.js); tested in tests/core.test.js.
  var esc = ExtCore.esc, toNumber = ExtCore.toNumber, isMN = ExtCore.isMN, isNumericCol = ExtCore.isNumericCol,
    cleanName = ExtCore.cleanName, findColumn = ExtCore.findColumn;

  var el = {};
  var worksheet = null;
  var cfg = null;
  var model = null; // see extract()
  var drawn = [];   // marks as drawn: { mark, x, y, w, h }
  var renderToken = 0;
  var selected = null; // key of the category selected in Tableau
  var SVGNS = 'http://www.w3.org/2000/svg';
  var MAX_MARKS = 500; // drawn at most, when Top N is 0 (a note says so)
  var MAX_SERIES = 12; // dots per row
  var LABEL_GAP = 10; // between the row labels and the plot, px

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  function init () {
    ['card', 'icon', 'title', 'explanation', 'headline', 'plot', 'svg', 'axis', 'legend', 'note', 'hint', 'tooltip', 'menu'].forEach(function (id) {
      el[id] = document.getElementById(id);
    });

    el.svg.addEventListener('pointerdown', onResizeStart);
    el.svg.addEventListener('mousemove', onHover);
    el.svg.addEventListener('mouseleave', onLeave);
    el.svg.addEventListener('click', onMarkClick);
    document.addEventListener('click', function (e) {
      const path = e.composedPath ? e.composedPath() : [];
      if (selected && path.indexOf(el.svg) < 0 && path.indexOf(el.menu) < 0) clearPick();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && selected) clearPick(); });
    el.svg.addEventListener('dblclick', function (e) {
      var edge = edgeAt(e);
      if (edge) fitEdge(edge);
      else if (markFromEvent(e)) openDialog({ tab: 'dots' });
    });
    document.addEventListener('mousedown', function (e) {
      if (!el.menu.contains(e.target)) hideMenu();
    });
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
    ExtCore.formatMenu({ open: function () { openDialog(null); }, enabled: function () { return initDone && !!cfg && cfg.rows.rightClickMenu !== false; }, before: function () { hideTooltip(); } });

    if (window.ExtTiming) ExtTiming.mark('initializeAsync start', boot.attempt ? 'reload #' + boot.attempt : '');
    return tableau.extensions.initializeAsync({ configure: function () { return openDialog(null); } }).then(function () {
      initDone = true;
      clearTimeout(watchdog);
      clearTimeout(hintTimer);
      boot.ok();
      if (window.ExtTiming) ExtTiming.mark('initializeAsync done (Tableau handshake)');
      worksheet = tableau.extensions.worksheetContent.worksheet;
      cfg = Dp.read();

      worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, refresh);
      // The ! panel's Reload: re-read the data in place (a frame reload loses Tableau's handshake).
      if (boot.onReload) boot.onReload(refresh);
      tableau.extensions.settings.addEventListener(
        tableau.TableauEventType.SettingsChanged,
        function () {
          cfg = Dp.read();
          if (limitChanged() || (model && model.combine !== cfg.rows.combine)) refresh();
          else paint();
        }
      );

      ExtParams.init({
        worksheet: worksheet,
        host: el.card,
        settings: function () { return cfg && cfg.paramControls; },
        onLayout: function () { paint(); },
        iconHtml: Dp.iconHtml
      });
      if (window.ResizeObserver) {
        new ResizeObserver(function () { schedule(); }).observe(document.body);
      } else {
        window.addEventListener('resize', schedule);
      }
      return refresh();
    }).catch(function (err) {
      if (initDone) {
        console.error('Dot Plot failed to start:', err);
        showEmpty('Could not initialize the extension. Click the ! mark in the corner for details.');
        return;
      }
      initDone = true;
      clearTimeout(watchdog);
      clearTimeout(hintTimer);
      console.error('Dot Plot failed to initialize:', err);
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
  function schedule () {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; paint(); });
  }

  /**
   * Opens the Format dialog. `focus` ({ tab }) preselects a tab. The dialog gets what it needs to
   * know about the data as payload, because it can't read the worksheet itself.
   */
  function openDialog (focus) {
    hideMenu();
    var url = window.location.href.split(/[?#]/)[0].replace(/[^/]*$/, '') + 'configure.html' +
      (/[?&]mock\b/.test(location.search) ? '?mock' : '');
    var payload = JSON.stringify({
      focus: focus || null,
      hasCategory: !!(model && model.cats.length),
      hasWeight: !!(model && model.hasWeight),
      split: !!(model && model.split), // dots are members of a dimension, not measures
      series: model ? shownSeries(true).map(function (s) { return { key: s.key, color: s.color }; }) : [],
      baseline: model ? baselineKey(shownSeries()) : ''
    });
    var options = { width: 600, height: 760 };
    // Modal keeps the Format window in front of Tableau until Done; the chart behind it still updates live.
    if (tableau.DialogStyle && tableau.DialogStyle.Modal) options.dialogStyle = tableau.DialogStyle.Modal;
    return ExtText.ready(worksheet).then(function () { return tableau.extensions.ui.displayDialogAsync(url, ExtText.addInfo(payload), options); }).catch(function (err) {
      var closed = tableau.ErrorCodes && err && err.errorCode === tableau.ErrorCodes.DialogClosedByUser;
      if (!closed) console.warn('Dot Plot dialog:', err && err.message);
    });
  }

  // ---------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------
  async function refresh () {
    var token = ++renderToken;
    var T = window.ExtTiming || { mark: function () {}, done: function () {}, line: function () {} };
    var t0 = performance.now();
    var first = token === 1;
    var ms = function () { return Math.round(performance.now() - t0); };
    if (first) T.mark('data requested');
    try {
      // Ask Tableau for the encodings and the data at the same time (one round trip instead of two).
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
        model = null;
        if (first) { T.mark('no fields on the Marks card'); T.done('Dot Plot load timings'); }
        showEmpty('Drag a dimension onto <b>Rows</b> and the measures to compare onto <b>Values</b><br>(one dot per measure, e.g. Before, During, After).<br>Or drop one measure on <b>Values</b> and a dimension on <b>Dots</b>.');
        return;
      }

      var table = results[1];
      if (table && table.error) throw table.error;

      ExtFields.follow({ cfg: function () { return cfg; }, write: Dp.write, fields: fields, table: table }); // settings of renamed fields
      model = extract(table, fields);
      var tp = performance.now();
      paint();
      if (first) {
        T.mark('live result drawn', 'draw ' + Math.round(performance.now() - tp) + ' ms');
        T.done('Dot Plot load timings');
      } else {
        T.line('refresh #' + token + ': fields ' + tFields + ' ms, data ' + tData + ' ms (' +
          (table.data ? table.data.length : 0) + ' rows), draw ' + Math.round(performance.now() - tp) + ' ms');
      }
    } catch (err) {
      console.error('Dot Plot render failed:', err);
      if (first) { T.mark('render failed', err && err.message); T.done('Dot Plot load timings'); }
      if (token === renderToken) showEmpty('Could not read the worksheet data. Click the ! mark in the corner for details.');
    }
  }

  async function getEncodedFields () {
    var spec = await worksheet.getVisualSpecificationAsync();
    var marks = spec.marksSpecifications[spec.activeMarksSpecificationIndex];
    var fields = { category: [], values: [], series: [], weight: [] };
    marks.encodings.forEach(function (enc) {
      if (!enc.field) return;
      (fields[enc.id] = fields[enc.id] || []).push(enc.field);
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

  /**
   * Fields that couldn't be matched by id or name get the columns nobody else
   * took, in order: dimensions prefer text/date columns, measures numeric ones.
   * This happens when a pill is renamed (double-click, "//New name"): Tableau
   * then reports the field and its data column under different names.
   */
  function matchLeftovers (table, reqs, taken, pivoted) {
    var free = function () {
      return table.columns.filter(function (c) { return taken.indexOf(c) < 0 && !isMN(c); });
    };
    var take = function (r, c) { if (c) { r.col = c; taken.push(c); r.guessed = true; } };
    // 1. dimensions → text / date columns
    reqs.forEach(function (r) {
      if (!r.col && r.dim) take(r, free().find(function (x) { return !isNumericCol(x); }));
    });
    // 2. measures → numeric columns (not when they come as Measure Names / Values)
    if (!pivoted) {
      reqs.forEach(function (r) {
        if (!r.col && !r.dim) take(r, free().find(isNumericCol));
      });
    }
    // 3. anything left (numeric dimensions, columns without a data type) → in order
    reqs.forEach(function (r) {
      if (!r.col && (r.dim || !pivoted)) take(r, free()[0]);
    });
    var guessed = reqs.filter(function (r) { return r.guessed; });
    if (guessed.length) {
      console.info('Dot Plot: matched renamed fields by position:', guessed.map(function (r) {
        return (r.field && r.field.name) + ' → ' + r.col.fieldName;
      }));
    }
  }

  /** Summary data → the model of model.js plus the names of the fields. */
  function extract (table, fields) {
    var taken = [];
    var reqs = [];
    var ask = function (role, max, dim) {
      fields[role].slice(0, max).forEach(function (f) { reqs.push({ field: f, role: role, dim: dim, col: null }); });
    };
    ask('category', 2, true);
    ask('series', 1, true);
    ask('values', 8, false);
    ask('weight', 1, false);
    reqs.forEach(function (r) {
      r.col = findColumn(table, r.field, taken);
      if (r.col) taken.push(r.col);
    });
    // The same measure on Values and on Weight comes as one column.
    reqs.forEach(function (r) { if (!r.col && !r.dim) r.col = findColumn(table, r.field, []); });
    matchLeftovers(table, reqs, taken, false);

    var of = function (role) { return reqs.filter(function (r) { return r.role === role && r.col; }); };
    var cats = of('category');
    var split = of('series')[0] || null;
    var weight = of('weight')[0] || null;
    var used = {};
    var values = of('values').map(function (r) {
      var name = cleanName(r.field.name);
      used[name] = (used[name] || 0) + 1;
      return { index: r.col.index, name: used[name] > 1 ? name + ' (' + used[name] + ')' : name }; // SUM(x) and AVG(x)
    });
    var m = DpModel.build(table.data || [], {
      cats: cats.map(function (r) { return { index: r.col.index, fieldName: r.col.fieldName }; }),
      values: values,
      series: split ? { index: split.col.index } : null,
      weight: weight ? { index: weight.col.index } : null,
      combine: cfg.rows.combine
    });
    m.cats = cats.map(function (r) { return { name: cleanName(r.field.name), fieldName: r.col.fieldName }; });
    m.split = !!split;
    m.hasWeight = !!weight;
    m.combine = cfg.rows.combine;
    m.measure = values.length ? values[0].name : '';
    m.defaultTitle = split || values.length === 1 ? m.measure : (worksheet && worksheet.name) || 'Dot Plot';
    return m;
  }

  // ---------------------------------------------------------------------------
  // Dots, rows and scale
  // ---------------------------------------------------------------------------
  /** The dots in drawing order with their name and colour; hidden ones only when `all`. */
  function shownSeries (all) {
    return DpModel.orderSeries(model.series, cfg.seriesOrder).map(function (s, i) {
      var own = own_(cfg.series, s.key);
      var pal = cfg.dots.palette.length ? cfg.dots.palette : Dp.PALETTE;
      return { key: s.key, name: own.name || s.key, color: own.color || pal[i % pal.length], hide: !!own.hide };
    }).filter(function (s) { return all || !s.hide; });
  }

  /** Own entry of a map keyed by data ('constructor' is a valid member name). */
  function own_ (map, key) { return map && Object.prototype.hasOwnProperty.call(map, key) && map[key] ? map[key] : {}; }

  function baselineKey (series) {
    var b = series.find(function (s) { return s.key === cfg.headline.baseline; }) || series[0];
    return b ? b.key : '';
  }

  /** Everything the drawing needs: { series, base, marks, note }. */
  function buildMarks () {
    var rw = cfg.rows;
    var series = shownSeries();
    var notes = [];
    if (series.length > MAX_SERIES) {
      notes.push('Showing the first ' + MAX_SERIES + ' of ' + series.length + ' dots per row.');
      series = series.slice(0, MAX_SERIES);
    }
    var base = baselineKey(series);
    var has = function (k) { return series.some(function (s) { return s.key === k; }); };
    var other = series.find(function (s) { return s.key !== base; });
    var sortKey = has(rw.sortSeries) ? rw.sortSeries : rw.sort === 'change' ? (other ? other.key : base) : (series[0] ? series[0].key : '');
    var all = model.list.filter(function (r) { return series.some(function (s) { return r.pts[s.key]; }); });
    var list = DpModel.sortRows(all, { by: rw.sort, key: sortKey, base: base, dir: rw.sortDir });
    var total = list.length;
    var limit = Number(rw.topN) > 0 ? Math.floor(Number(rw.topN)) : MAX_MARKS;
    if (total > limit) {
      list = list.slice(0, limit);
      notes.push('Showing the first ' + limit + ' of ' + total + ' rows' + (Number(rw.topN) > 0 ? '.' : '. Set Top N in Format → Rows.'));
    }
    var marks = list.map(function (r) {
      var pts = [];
      series.forEach(function (s, k) { if (r.pts[s.key]) pts.push({ s: s, k: k, v: r.pts[s.key].v, p: r.pts[s.key] }); });
      return { r: r, key: r.key, label: r.label, sel: r.sel, row: r.row, pts: pts };
    });
    return { series: series, base: base, all: all, marks: marks, notes: notes };
  }

  function fmtVal (v, p) {
    if (v == null) return '—';
    return Dp.formatNumber(v, cfg.format, { fv: p ? p.fv : null });
  }

  /** A change, always with its sign: +18.3% or +2.4. */
  function fmtChange (ch, kind) {
    var v = kind === 'diff' ? ch.diff : ch.pct;
    if (v == null) return '—';
    var f = Object.assign({}, cfg.format, { plusSign: true, decimals: cfg.headline.decimals });
    if (kind !== 'diff') { f.scale = 'percent'; f.pctFromRatio = true; f.unit = ''; }
    return Dp.formatNumber(v, f, { signed: true });
  }

  function changeColor (ch) {
    var h = cfg.headline;
    var v = h.kind === 'diff' ? ch.diff : ch.pct;
    if (!v) return h.neutralColor;
    return (v > 0) !== !!h.lowerIsBetter ? h.goodColor : h.badColor;
  }

  // ---------------------------------------------------------------------------
  // Paint
  // ---------------------------------------------------------------------------
  function paint () {
    ExtParams.sync(); // parameter controls first: they take room from the plot
    if (!cfg || !model) return;
    if (!model.list.length) { showEmpty('No data to show.'); return; }
    var built = buildMarks();
    if (!built.series.length && model.series.length) { showEmpty('Every dot is hidden. Show at least one in Format → Dots.'); return; }
    if (!built.marks.length) { showEmpty('The measures on <b>Values</b> have no values here.'); return; }
    el.card.classList.remove('is-empty');
    hideTooltip();
    paintCard();
    paintHeader();
    paintHeadline(built);
    paintLegend(built.series);
    // A zone too low for everything keeps the chart: first the legend goes, then the headline.
    var axisH = cfg.axis.show ? Math.ceil(cfg.axis.label.size * 1.25) + 8 : 0;
    el.axis.style.height = axisH + 'px';
    el.axis.style.display = axisH ? '' : 'none';
    if (el.plot.clientHeight < 50) el.legend.style.display = 'none';
    if (el.plot.clientHeight < 50) el.headline.style.display = 'none';
    drawChart(built, axisH);
    el.note.textContent = built.notes.join(' ');
    el.note.style.display = built.notes.length ? '' : 'none';
    syncPictureButton();
  }

  /** "During vs before  +18.3%": one number per dot other than the baseline. */
  function paintHeadline (built) {
    var h = cfg.headline;
    var base = built.series.find(function (s) { return s.key === built.base; });
    var html = '';
    if (h.show && base) {
      built.series.forEach(function (s) {
        var own = own_(h.items, s.key);
        if (s.key === base.key || own.hide) return;
        // A text typed for another baseline would be wrong now: back to the automatic one.
        var typed = own.label && (!own.base || own.base === base.key) ? own.label : '';
        var ch = DpModel.change(built.all, s.key, base.key, h.method);
        var tip = 'Compares the ' + ch.n + (ch.n === ch.of ? '' : ' of ' + ch.of) + ' rows that have both ' + s.name + ' and ' + base.name;
        html += '<div class="hl" title="' + esc(tip) + '"><div class="hl-label">' + esc(typed || Dp.versus(s.name, base.name)) +
          '</div><div class="hl-value" style="color:' + esc(changeColor(ch)) + '">' + esc(fmtChange(ch, h.kind)) + '</div></div>';
      });
    }
    el.headline.innerHTML = html;
    el.headline.style.display = html ? '' : 'none';
    el.headline.style.columnGap = h.gap + 'px';
    Array.prototype.forEach.call(el.headline.children, function (n) {
      applyFont(n.firstChild, h.label);
      applyFont(n.lastChild, Object.assign({}, h.value, { color: '' }));
    });
  }

  function paintLegend (series) {
    var lg = cfg.legend;
    el.legend.innerHTML = lg.show ? series.map(function (s) {
      return '<span class="lg"><i style="background:' + esc(s.color) + ';width:' + cfg.dots.size + 'px;height:' + cfg.dots.size + 'px"></i>' + esc(s.name) + '</span>';
    }).join('') : '';
    el.legend.style.display = lg.show ? '' : 'none';
    el.legend.style.justifyContent = lg.align === 'right' ? 'flex-end' : lg.align === 'center' ? 'center' : 'flex-start';
    applyFont(el.legend, lg.text);
    el.legend.classList.toggle('is-top', lg.place === 'top');
    var before = lg.place === 'top' ? el.plot : el.axis.nextSibling;
    if (before !== el.legend && el.legend.nextSibling !== before) el.card.insertBefore(el.legend, before);
  }

  // Save as picture (Format → Card → Export). The title, headline and legend are HTML around the SVG, so PNG only.
  var picBtn = null;
  function syncPictureButton () {
    var on = !!(cfg.export && cfg.export.picture) && window.ExtSnapshot;
    if (!on) {
      if (picBtn) { picBtn.destroy(); picBtn = null; }
      return;
    }
    if (!picBtn) {
      picBtn = ExtSnapshot.button({
        host: el.card, element: el.card,
        title: function () { return (el.title && el.title.textContent) || (worksheet && worksheet.name) || 'Dot Plot'; },
        onError: function (err) { console.error(err); }
      });
      if (picBtn && picBtn.el) picBtn.el.setAttribute('data-snapshot', 'skip');
    }
    picBtn.refresh();
  }

  function applyFont (node, f) {
    node.style.fontFamily = Dp.fontStack(f.font);
    node.style.fontSize = f.size + 'px';
    node.style.fontWeight = String(f.weight);
    node.style.fontStyle = f.italic ? 'italic' : 'normal';
    if (f.color) node.style.color = f.color;
  }

  function paintCard () {
    var c = cfg.card;
    el.card.style.padding = c.padding + 'px';
    el.card.style.backgroundColor = c.bgOpacity > 0 ? Dp.rgba(c.bgColor, c.bgOpacity / 100) : 'transparent';
    el.card.style.borderRadius = ExtCore.cardRadius(c);
    el.card.style.borderRightColor = c.divider ? c.dividerColor : 'transparent';
    el.card.style.borderRightWidth = c.divider ? '1px' : '0';
    el.plot.style.marginTop = c.gap + 'px';
  }

  function paintHeader () {
    var ic = cfg.icon;
    var showIcon = ic.show && (ic.source === 'builtin' || ic.dataUrl);
    el.card.classList.toggle('no-icon', !showIcon);
    el.icon.style.display = showIcon ? '' : 'none';
    el.icon.innerHTML = '';

    if (showIcon) {
      if (ic.source === 'builtin') {
        var r = Dp.iconHtml(ic.builtinId, ic.color, iconTarget());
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

    applyFont(el.title, cfg.title);
    el.title.textContent = ExtText.fill(cfg.title.text) || (model && model.defaultTitle) || 'Dot Plot';

    var ex = cfg.explanation;
    applyFont(el.explanation, ex);
    el.explanation.textContent = ExtText.fill(ex.text);
    el.explanation.style.display = ex.show && ex.text ? '' : 'none';
    el.icon.parentNode.classList.toggle('side', ex.place !== 'below');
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
    var hasExplanation = el.explanation.style.display !== 'none' && cfg.explanation.place === 'below';
    head.classList.toggle('icon-span', hasExplanation && iconBoxH > titleH * 1.5);
  }

  // ---------------------------------------------------------------------------
  // Chart
  // ---------------------------------------------------------------------------
  var measureCtx = null;
  function textWidth (text, size, weight, family) {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = (weight || 400) + ' ' + size + 'px ' + Dp.fontStack(family);
    return measureCtx.measureText(String(text)).width;
  }


  function ellipsize (text, width, size, weight, family) {
    if (textWidth(text, size, weight, family) <= width) return text;
    var t = String(text).replace(/…$/, '');
    while (t.length > 1 && textWidth(t + '…', size, weight, family) > width) t = t.slice(0, -1);
    return t + '…';
  }


  function node (tag, attrs, text) {
    var n = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (attrs[k] != null && attrs[k] !== '') n.setAttribute(k, attrs[k]);
    });
    if (text != null) n.textContent = text;
    return n;
  }

  // ---------------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------------
  /** Text that never overflows: shortened with an ellipsis, the full text in a <title>. */
  function fitText (attrs, text, width, f) {
    var shown = ellipsize(text, width, f.size, f.weight, f.font);
    var t = node('text', attrs, shown);
    if (shown !== text) t.appendChild(node('title', {}, text));
    return t;
  }

  function clear (svg) { while (svg.firstChild) svg.removeChild(svg.firstChild); }

  function setSize (svg, w, h) {
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.style.width = w + 'px';
    svg.style.height = h + 'px';
  }

  /** Axis labels: the values' format, with just enough decimals for the step. */
  function tickText (sc) {
    var top = Math.max(Math.abs(sc.lo), Math.abs(sc.hi));
    var pct = cfg.format.scale === 'percent' || cfg.format.scale === 'percentDynamic';
    var mul = pct && cfg.format.pctFromRatio ? 100 : 1;
    var scale = cfg.format.scale === 'workbook' || cfg.format.scale === 'percentDynamic' ? 'dynamic' : cfg.format.scale;
    var suffix = pct && cfg.format.scale === 'percent' ? '' : Dp.pickScale(top * mul, scale);
    var div = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[suffix] || 1;
    var f = Object.assign({}, cfg.format, { decimals: DpModel.stepDecimals(sc.step * mul / div) });
    var zero = Object.assign({}, f, { decimals: 0 }); // "0", not "0.0M"
    return function (v) { return v === 0 ? Dp.formatNumber(0, zero, { forceScale: '' }) : Dp.formatNumber(v, f, { forceScale: suffix }); };
  }

  function drawChart (built, axisH) {
    clear(el.svg);
    clear(el.axis);
    drawn = [];
    var marks = built.marks;
    var lb = cfg.labels;
    var ax = cfg.axis;
    var H = Math.max(1, el.plot.clientHeight);
    layout = null;
    var minH = Math.max(8, Number(cfg.rows.minHeight) || 22);
    var rowH = cfg.rows.fit ? Math.max(minH, H / marks.length) : Math.max(8, Number(cfg.rows.height) || 31);
    var total = Math.max(1, Math.round(rowH * marks.length));
    setSize(el.svg, 1, total); // first the height, so that a scroll bar is counted in the width
    var W = Math.max(1, el.plot.clientWidth);
    if (W < 40 || H < 16) return;

    var dotR = Math.max(1, Number(cfg.dots.size) || 11) / 2;
    var ring = Math.max(0, Number(cfg.dots.ring) || 0);
    var outer = cfg.dots.values === 'outer';
    var outW = 0;
    if (outer) {
      marks.forEach(function (m) {
        m.pts.forEach(function (p) { outW = Math.max(outW, textWidth(fmtVal(p.v, p.p), lb.value.size, lb.value.weight, lb.value.font)); });
      });
      outW = Math.ceil(outW) + 5;
    }
    var labelW = 0;
    if (lb.show && model.cats.length) {
      var widest = 0;
      marks.forEach(function (m) { widest = Math.max(widest, textWidth(m.label, lb.category.size, lb.category.weight, lb.category.font)); });
      var share = W * Math.max(5, Math.min(70, Number(lb.width) || 32)) / 100;
      labelW = Math.ceil(lb.fit ? Math.min(widest + 1, share) : share) + LABEL_GAP;
      if (W - labelW - 2 * outW < 60) labelW = 0; // narrow zone: the names are in the tooltip
    }

    var vals = [];
    marks.forEach(function (m) { m.pts.forEach(function (p) { vals.push(p.v); }); });
    var rough = W - labelW - 2 * outW - 14;
    var opts = { range: ax.range, min: ax.min, max: ax.max };
    var sc, text, tickW, x0, x1;
    var fits = function (steps) {
      opts.steps = steps;
      sc = DpModel.scale(vals, opts);
      text = tickText(sc);
      tickW = ax.show ? sc.ticks.map(function (t) { return textWidth(text(t), ax.label.size, ax.label.weight, ax.label.font); }) : [0];
      var side = dotR + ring + outW;
      x0 = labelW + (labelW ? outW + (outW ? dotR : 0) : Math.max(side, tickW[0] / 2 || 0));
      x1 = W - Math.max(side, (tickW[tickW.length - 1] || 0) / 2) - 1;
      var gapPx = (x1 - x0) * sc.step / (sc.hi - sc.lo);
      return Math.max.apply(null, tickW.concat(0)) + 8 <= gapPx || sc.ticks.length < 2;
    };
    var steps = Number(ax.ticks) > 0 ? Number(ax.ticks) : Math.max(2, Math.min(8, Math.round(rough / 70)));
    while (!fits(steps) && steps > 1) steps--; // labels never touch each other
    if (x1 - x0 < 20) return;
    var sx = function (v) { return x0 + (v - sc.lo) / (sc.hi - sc.lo) * (x1 - x0); };

    if (ax.grid) {
      sc.ticks.forEach(function (t) {
        el.svg.appendChild(node('line', { 'class': 'grid', x1: sx(t), x2: sx(t), y1: 0, y2: total, stroke: ax.gridColor, 'stroke-width': 1, 'shape-rendering': 'crispEdges' }));
      });
    }
    if (axisH) {
      setSize(el.axis, W, axisH);
      sc.ticks.forEach(function (t) {
        var n = node('text', { x: sx(t), y: 6 + ax.label.size, 'text-anchor': 'middle' }, text(t));
        applyTextStyle(n, ax.label);
        el.axis.appendChild(n);
      });
    }

    var inside = function (v) { return v >= sc.lo - 1e-9 && v <= sc.hi + 1e-9; };
    var clamp = function (v) { return Math.max(sc.lo, Math.min(sc.hi, v)); };
    var hidden = 0;
    marks.forEach(function (m, i) {
      var y = i * rowH;
      var cy = y + rowH / 2;
      var g = node('g', { 'class': 'mark', 'data-i': i });
      g.appendChild(hitRect(0, y, W, rowH));
      if (labelW) {
        var right = lb.align !== 'left';
        var t = fitText({ x: right ? labelW - LABEL_GAP : 0, y: cy, 'text-anchor': right ? 'end' : 'start', 'dominant-baseline': 'central' }, m.label, labelW - LABEL_GAP, lb.category);
        applyTextStyle(t, lb.category);
        g.appendChild(t);
      }
      var byValue = m.pts.slice().sort(function (p, q) { return p.v - q.v || p.k - q.k; });
      var lo = byValue[0];
      var hi = byValue[byValue.length - 1];
      if (cfg.connector.show && hi.v > lo.v && hi.v >= sc.lo && lo.v <= sc.hi) {
        g.appendChild(node('line', { 'class': 'link', x1: sx(clamp(lo.v)), x2: sx(clamp(hi.v)), y1: cy, y2: cy, stroke: cfg.connector.color, 'stroke-width': cfg.connector.width }));
      }
      (cfg.dots.front === 'order' ? m.pts : byValue).forEach(function (p) {
        if (!inside(p.v)) { hidden++; return; }
        // The ring is a circle of its own behind the dot, so the dot keeps its full size.
        if (ring) g.appendChild(node('circle', { 'class': 'ring', cx: sx(p.v), cy: cy, r: dotR + ring, fill: cfg.dots.ringColor, 'data-row': p.p.row }));
        g.appendChild(node('circle', { 'class': 'dot', cx: sx(p.v), cy: cy, r: dotR, fill: p.s.color, 'data-row': p.p.row }));
      });
      if (outer) {
        [[lo, -1], [hi, 1]].forEach(function (o) {
          if ((o[1] < 0 && lo.v === hi.v) || !inside(o[0].v)) return;
          var n = node('text', { x: sx(o[0].v) + o[1] * (dotR + ring + 3), y: cy, 'text-anchor': o[1] < 0 ? 'end' : 'start', 'dominant-baseline': 'central' }, fmtVal(o[0].v, o[0].p));
          applyTextStyle(n, lb.value);
          g.appendChild(n);
        });
      }
      selectBox(g, m, 0, y, W, rowH);
      el.svg.appendChild(g);
      drawn.push({ mark: m });
    });
    if (hidden) built.notes.push(hidden + (hidden === 1 ? ' dot is' : ' dots are') + ' outside the axis range.');
    setSize(el.svg, W, total);
    layout = { W: W, rowH: rowH, n: marks.length, labelW: labelW, maxLabel: W - 2 * outW - 60 };
  }

  function hitRect (x, y, w, h) {
    return node('rect', { 'class': 'hit', x: x, y: y, width: Math.max(0, w), height: Math.max(0, h), rx: 4, fill: 'transparent' });
  }

  function selectBox (g, m, x, y, w, h) {
    if (selected !== m.key) return;
    g.appendChild(node('rect', { x: x + 0.75, y: y + 0.75, width: Math.max(0, w - 1.5), height: Math.max(0, h - 1.5), rx: 4,
      fill: 'none', stroke: '#17202B', 'stroke-width': 1.5, 'stroke-dasharray': '4,3' }));
  }

  function applyTextStyle (t, f) {
    t.setAttribute('font-family', Dp.fontStack(f.font));
    t.setAttribute('font-size', f.size);
    t.setAttribute('font-weight', f.weight);
    t.setAttribute('font-style', f.italic ? 'italic' : 'normal');
    t.setAttribute('fill', f.color);
  }

  // ---------------------------------------------------------------------------
  // Interaction
  // ---------------------------------------------------------------------------
  function markFromEvent (e) {
    var g = e.target && e.target.closest ? e.target.closest('.mark') : null;
    if (!g) return null;
    var d = drawn[Number(g.getAttribute('data-i'))];
    return d ? d.mark : null;
  }

  // ---------------------------------------------------------------------------
  // Resizing with the mouse
  // ---------------------------------------------------------------------------
  var EDGE = 4; // px on each side of an edge that grab it
  var layout = null; // what was drawn: { W, rowH, n, labelW, maxLabel }
  var resizing = false;

  /** What the mouse can resize where it is: { col: true }, { row: index } (the line under it), or null. */
  function edgeAt (e) {
    if (!cfg || !cfg.interaction.resize || !layout) return null;
    var r = el.svg.getBoundingClientRect();
    var x = e.clientX - r.left;
    var y = e.clientY - r.top;
    if (layout.labelW && Math.abs(x - layout.labelW) <= EDGE) return { col: true };
    var i = Math.round(y / layout.rowH);
    // A dot is for its tooltip and for selecting, also when it touches the line.
    if (i < 1 || i > layout.n || Math.abs(y - i * layout.rowH) > 3 || (e.target.getAttribute && e.target.getAttribute('data-row'))) return null;
    return { row: i - 1 };
  }

  /** The cursor and a dashed line show what a drag would move. */
  function showEdge (g) {
    el.plot.classList.toggle('at-col', !!g && !!g.col);
    el.plot.classList.toggle('at-row', !!g && g.row != null);
    var old = el.svg.querySelector('.guide');
    if (old) old.remove();
    if (!g || !layout) return;
    var y = g.col ? 0 : Math.min(layout.n * layout.rowH - 0.5, (g.row + 1) * layout.rowH);
    el.svg.appendChild(node('line', g.col
      ? { 'class': 'guide', x1: layout.labelW, x2: layout.labelW, y1: 0, y2: layout.n * layout.rowH }
      : { 'class': 'guide', x1: 0, x2: layout.W, y1: y, y2: y }));
  }

  /**
   * Drag the edge of the label column, or the line under a row (all rows get that height). An author's
   * sizes go into the workbook; a viewer's last for the session. Esc cancels.
   */
  function onResizeStart (e) {
    var g = e.button === 0 && !resizing ? edgeAt(e) : null;
    if (!g) return;
    var x0 = e.clientX;
    var y0 = e.clientY;
    var from = layout;
    var before = JSON.stringify({ rows: cfg.rows, labels: cfg.labels });
    // The rows above the first visible one stay above it, so the dragged line follows the mouse when scrolled too.
    var top = el.plot.scrollTop / from.rowH;
    var id = e.pointerId;
    var mode = g.col ? 'is-resizing' : 'is-resizing-row';
    var move = function (ev) {
      if (ev.pointerId !== id) return;
      var d = g.col ? ev.clientX - x0 : ev.clientY - y0;
      if (!resizing) {
        if (Math.abs(d) < 3) return;
        resizing = true;
        hideTooltip();
        if (useTableauTip()) endTableauTip();
        try { el.svg.setPointerCapture(id); } catch (err) { /* the drag then ends at the zone's edge */ }
        document.body.classList.add(mode);
      }
      if (g.col) {
        var w = Math.min(from.labelW + d, from.maxLabel) - LABEL_GAP;
        cfg.labels.fit = false;
        cfg.labels.width = Math.round(Math.max(5, Math.min(70, w / from.W * 100)) * 10) / 10;
      } else {
        cfg.rows.fit = false;
        cfg.rows.height = Math.round(Math.max(8, Math.min(200, from.rowH + d / Math.max(1, g.row + 1 - top))) * 10) / 10;
      }
      paint();
      if (!g.col) el.plot.scrollTop = top * cfg.rows.height;
      showEdge(g);
    };
    var stop = function (cancel) {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', off);
      document.removeEventListener('keydown', esc1, true);
      if (!resizing) return;
      resizing = false;
      document.body.classList.remove(mode);
      showEdge(null);
      // The click that ends the drag must not select or clear a row.
      var kill = function (ev) { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', kill, true);
      setTimeout(function () { window.removeEventListener('click', kill, true); }, 0);
      if (cancel) { Object.assign(cfg, JSON.parse(before)); paint(); } else keepSizes();
    };
    var up = function (ev) { if (ev.pointerId === id) stop(false); };
    var off = function (ev) { if (ev.pointerId === id) stop(true); };
    var esc1 = function (ev) { if (ev.key === 'Escape') { ev.stopPropagation(); stop(true); } };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', off);
    document.addEventListener('keydown', esc1, true);
  }

  /** Double-click on an edge: the names in full, or rows that share the zone's height. */
  function fitEdge (g) {
    if (g.col) { cfg.labels.fit = true; cfg.labels.width = 70; } else cfg.rows.fit = true;
    showEdge(null);
    paint();
    keepSizes();
  }

  function keepSizes () {
    var env = tableau.extensions.environment;
    if (!env || env.mode !== 'authoring') return; // a viewer cannot save the workbook's settings
    Dp.write(cfg).catch(function (err) { console.warn('Dot Plot: the size was not saved:', err && err.message); });
  }

  /** Click a row: select it in Tableau (dashboard actions fire). Click again to clear. */
  function onMarkClick (e) {
    if (!cfg || !model || !cfg.interaction || !cfg.interaction.selectInTableau) return;
    if (e.detail > 1 || el.menu.style.display === 'block') return; // second click of a double-click
    var m = markFromEvent(e);
    if (!m) { clearPick(); return; }
    if (!model.cats.length || !m.sel.length) return; // nothing on Rows: nothing to select
    if (selected === m.key) { clearPick(); return; }
    selected = m.key;
    ExtCore.select(worksheet, m.sel, 'Dot Plot');
    paint();
  }

  function clearPick () {
    if (!selected) return;
    selected = null;
    ExtCore.clearSelection(worksheet);
    paint();
  }

  // Tableau's own tooltip (Format → Rows): the summary-data row of the dot under the mouse, or the
  // row's first one, as sent by Tableau (0-based).
  var hoverRow = -2;      // last row sent to Tableau (-2 = nothing sent yet)
  var tableauTipBroken = false; // this Tableau has no hoverTupleAsync: use our own tooltip

  function useTableauTip () {
    return !!(cfg && cfg.interaction && cfg.interaction.tableauTooltip) && !tableauTipBroken;
  }

  function sendHoverRow (row, e) {
    if (row === hoverRow) return;
    hoverRow = row;
    if (!ExtCore.hoverTooltip(worksheet, row, { x: e ? e.clientX : 0, y: e ? e.clientY : 0 })) {
      tableauTipBroken = true;
      hoverRow = -2;
    }
  }

  function endTableauTip () {
    if (hoverRow !== -2 && hoverRow !== null) ExtCore.hoverTooltip(worksheet, null);
    hoverRow = -2;
  }

  function onLeave () {
    if (resizing) return;
    showEdge(null);
    hideTooltip();
    if (useTableauTip()) endTableauTip();
  }

  function tooltipHtml (m) {
    var built = { base: baselineKey(shownSeries()) };
    var b = m.r.pts[built.base];
    var rows = m.pts.map(function (p) {
      var ch = m.pts.length > 1 && b ? '<span class="ch"></span>' : ''; // the baseline keeps the column aligned
      if (b && p.s.key !== built.base) {
        var c = { pct: DpModel.pctChange(p.v, b.v), diff: p.v - b.v };
        ch = '<span class="ch" style="color:' + esc(changeColor(c)) + '">' + esc(fmtChange(c, cfg.headline.kind)) + '</span>';
      }
      return '<div class="tt-row"><span class="sw" style="background:' + esc(p.s.color) + '"></span><span class="nm">' + esc(p.s.name) +
        '</span><span class="vl">' + esc(fmtVal(p.v, p.p)) + '</span>' + ch + '</div>';
    }).join('');
    return '<div class="tt-title">' + esc(m.label || model.defaultTitle) + '</div>' + rows;
  }

  function onHover (e) {
    if (!cfg || resizing || el.menu.style.display === 'block') return;
    var edge = edgeAt(e);
    showEdge(edge);
    if (edge) { hideTooltip(); if (useTableauTip()) endTableauTip(); return; }
    var m = markFromEvent(e);
    if (useTableauTip()) {
      hideTooltip();
      var dot = m && e.target.getAttribute('data-row');
      sendHoverRow(m ? (dot != null ? Number(dot) : m.row) : null, e);
      if (useTableauTip()) return; // else: this Tableau cannot do it, fall through to our tooltip
    }
    if (!cfg.rows.tooltip) return;
    if (!m) { hideTooltip(); return; }
    var tt = el.tooltip;
    tt.innerHTML = tooltipHtml(m);
    tt.style.fontFamily = Dp.fontStack(cfg.numbers.font);
    tt.style.display = 'block';
    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    var size = ExtCore.fitTooltip(tt);
    var tw = size.w;
    var th = size.h;
    var left = Math.min(Math.max(4, e.clientX + 12), vw - tw - 4);
    var top = e.clientY - th - 12;
    if (top < 4) top = Math.min(e.clientY + 16, vh - th - 4);
    tt.style.left = left + 'px';
    tt.style.top = Math.max(4, top) + 'px';
  }

  function hideTooltip () {
    if (el.tooltip) el.tooltip.style.display = 'none';
  }

  function hideMenu () {
    if (el.menu) el.menu.style.display = 'none';
  }

  function showEmpty (html) {
    el.card.classList.add('is-empty');
    hideTooltip();
    el.hint.innerHTML = html;
  }

  window.DotPlot = { init: init };
})();
