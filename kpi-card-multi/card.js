'use strict';

/**
 * KPI Card Multi — Tableau Viz Extension.
 *
 * Several KPI cards in ONE extension zone: one card per measure on the
 * Measures tile, all sharing the Date tile and the sheet's filters.
 * Tableau Server checks and starts every extension zone separately (one queue
 * for the whole dashboard), so a row of 6 cards as one zone costs one
 * permission check, one handshake and one data request instead of six of each.
 *
 * Marks card tiles (declared in kpiCardMulti.trex):
 *   value   Measures (1–12) — one card each, in the order on the tile
 *   date    One or more date fields at any level, shared by all cards
 *
 * Each card works like the single KPI Card: latest value (or MTD), % / pp
 * change, trend line with tooltip. Formatting is shared by the row, except
 * the per-card settings listed in config.js (PER_CARD).
 */
(function () {
  // Shared helpers (shared/core.js); tested in tests/core.test.js.
  var esc = ExtCore.esc, toNumber = ExtCore.toNumber, isMN = ExtCore.isMN, isNumericCol = ExtCore.isNumericCol,
    cleanName = ExtCore.cleanName;

  // Per-measure settings are saved under this name, so it must never change: it strips only the
  // aggregations older versions stripped (cleanName, used for labels, knows more).
  function keyName (name) {
    return String(name || '').replace(/^(SUM|AVG|MIN|MAX|CNT|CNTD|COUNT|COUNTD|MEDIAN|AGG|ATTR)\((.*)\)$/i, '$2');
  }

  var worksheet = null;
  var store = null;     // { shared, cards } from config.js
  var cards = [];       // [{ key, label, field, root, inst }] in Measures-tile order
  var lastTable = null;
  var lastFields = null;
  var renderToken = 0;
  var gradientSeq = 0;
  var ui = {};          // row, hint, tooltip, template
  var snapBtn = null;   // ExtSnapshot.button for the whole row of cards (export.picture)
  var tipFallback = false; // this Tableau has no hoverTupleAsync: own tooltip for the rest of the session
  var tipOwner = null;  // card element whose summary-data row Tableau's tooltip is showing
  var tipRow = null;    // that row's index in the summary data as sent

  var ARROWS = {
    up: '<svg viewBox="0 0 10 10"><path d="M2 8L8 2M3.2 2H8V6.8" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    down: '<svg viewBox="0 0 10 10"><path d="M2 2L8 8M8 3.2V8H3.2" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    flat: '<svg viewBox="0 0 10 10"><path d="M1.5 5H8.5M5.8 2.3L8.5 5L5.8 7.7" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  var WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  function init () {
    ui.row = document.getElementById('row');
    ui.hint = document.getElementById('hint');
    ui.tooltip = document.getElementById('tooltip');
    ui.template = document.getElementById('card-template');
    // Text is measured before Lato has arrived the first time: line the rows up again once it has.
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', arrange);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') clearPicked(); });

    // Handshake recovery: the frame is reloaded (fresh handshake, up to 3 times in all) when
    // Tableau rejects the handshake, or when it hasn't answered within the timeout. Tableau
    // answers every extension through one queue for the whole dashboard, so each reload waits
    // a little longer; if the answer arrives before the reload fires, the reload is cancelled.
    // After the last reload it keeps waiting and offers a manual reload.
    var boot = window.KpiBoot || { attempt: 0, retry: function () { return false; }, ok: function () {} };
    var initDone = false;
    var hintTimer = setTimeout(function () {
      if (!initDone) showHint('Loading…');
    }, 2500);
    var initTimeout = INIT_TIMEOUT + INIT_TIMEOUT_STEP * boot.attempt;
    var watchdog = setTimeout(function () {
      if (initDone) return;
      if (!boot.retry('no handshake after ' + initTimeout / 1000 + ' s')) showRetry('Tableau has not answered yet.');
    }, initTimeout);

    // Right-click: only "Format Extension…" (the standard for every extension; shared/core.js).
    ExtCore.formatMenu({ open: function () { configure(); }, enabled: function () { return initDone; }, before: function () { hideTooltip(); } });

    if (window.ExtTiming) ExtTiming.mark('initializeAsync start', boot.attempt ? 'reload #' + boot.attempt : '');
    return tableau.extensions.initializeAsync({ configure: configure }).then(function () {
      initDone = true;
      clearTimeout(watchdog);
      clearTimeout(hintTimer);
      boot.ok();
      if (window.ExtTiming) ExtTiming.mark('initializeAsync done (Tableau handshake)');
      worksheet = tableau.extensions.worksheetContent.worksheet;
      store = KpiCardMultiConfig.read();

      worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, requestRefresh);
      // The ! panel's Reload: re-read the data in place (a frame reload loses Tableau's handshake).
      if (boot.onReload) boot.onReload(requestRefresh);
      tableau.extensions.settings.addEventListener(
        tableau.TableauEventType.SettingsChanged,
        function () { store = KpiCardMultiConfig.read(); if (limitChanged()) refresh(); else renderAll(); }
      );

      ExtParams.init({
        worksheet: worksheet,
        host: document.body,
        settings: function () { return store && store.shared && store.shared.paramControls; },
        onLayout: function () { arrange(); },
        iconHtml: KpiCardMultiConfig.iconHtml
      });
      if (window.ResizeObserver) {
        new ResizeObserver(function () { arrange(); if (deferred && isShown()) scheduleRefresh(); }).observe(document.body);
      } else {
        window.addEventListener('resize', arrange);
      }

      return scheduleRefresh();
    }).catch(function (err) {
      if (initDone) {
        console.error('KPI Card Multi failed to start:', err);
        showHint('Could not initialize the extension. Click the ! mark in the corner for details.');
        return;
      }
      initDone = true;
      clearTimeout(watchdog);
      clearTimeout(hintTimer);
      console.error('KPI Card Multi failed to initialize:', err);
      if (!boot.retry('handshake failed')) showRetry();
    });
  }

  // Handshake timeout: 4 s on the first load, +2 s per reload (4, 6, 8, 10 s → about 28 s
  // before giving up). A late answer still draws the chart, even after giving up.
  var INIT_TIMEOUT = 4000;
  var INIT_TIMEOUT_STEP = 2000;

  /** Message for the whole zone (no cards drawn). */
  function showHint (html) {
    hideTooltip();
    ui.row.hidden = true;
    ui.hint.hidden = false;
    ui.hint.innerHTML = html;
    ui.hint.style.cursor = '';
    ui.hint.onclick = null;
  }

  /** A click reloads the extension. */
  function showRetry (why) {
    // In Tableau Desktop a reload can't reconnect (ExtBoot.canReload), so there the message says what to do instead.
    var boot = window.KpiBoot;
    var reload = !boot || boot.canReload();
    showHint(boot ? boot.retryHint(why, 'Click to reload.') : (why || 'Could not connect to Tableau.') + '<br><u>Click to reload.</u>');
    ui.hint.style.cursor = reload ? 'pointer' : '';
    ui.hint.onclick = reload ? function () { if (boot) boot.reload(); else location.reload(); } : null;
  }

  function hideTooltip () {
    if (ui.tooltip) ui.tooltip.style.display = 'none';
  }

  // Click selects in Tableau (optional, shared by all cards): the date is selected, never a measure.
  // One selection exists in Tableau, so `picked` (the selected date's label) is shared and every card shows it.
  var picked = null;

  function repaintPicked () { cards.forEach(function (c) { c.inst.paintPicked(); }); }

  function clearPicked () {
    if (picked === null) return;
    picked = null;
    ExtCore.clearSelection(worksheet);
    repaintPicked();
  }

  /** Opens the Format dialog ("Format Extension" on the Marks card) with the current card list. */
  function configure () {
    var url = window.location.href.split(/[?#]/)[0].replace(/[^/]*$/, '') + 'configure.html';
    var options = { width: 540, height: 760 };
    if (tableau.DialogStyle && tableau.DialogStyle.Modal) {
      options.dialogStyle = tableau.DialogStyle.Modal; // stays in front of Tableau until Done; the cards behind it still update live
    }
    var payload = JSON.stringify({
      cards: cards.map(function (c) { return { key: c.key, label: c.label }; }),
      measures: cards.filter(function (c) { return !c.calc; }).map(function (c) { return c.label; }), // Calculated KPIs tab
      details: detailKeys(lastFields ? lastFields.details : []) // the dialog can't read the Marks card itself
    });
    return ExtText.ready(worksheet).then(function () { return tableau.extensions.ui.displayDialogAsync(url, ExtText.addInfo(payload), options); }).catch(function (err) {
      var closed = tableau.ErrorCodes && err && err.errorCode === tableau.ErrorCodes.DialogClosedByUser;
      if (!closed) console.error('KPI Card Multi dialog error:', err);
    });
  }

  // ---------------------------------------------------------------------------
  // Refresh scheduling. Tableau runs extension requests one at a time, shared
  // with the rest of the dashboard, so each card keeps at most one data request
  // going, waits for a burst of filter changes to settle, and doesn't ask for
  // data while its zone is hidden (it catches up when shown again).
  // ---------------------------------------------------------------------------
  var REFRESH_DELAY = 150; // ms to wait for a burst of changes to settle
  var CALL_RETRIES = 2;     // extra tries for a call Tableau rejected (never for a slow one)
  var inFlight = false;
  var rerun = false;
  var deferred = false;
  var refreshTimer = 0;

  function isShown () {
    return document.body.clientWidth > 0 && document.body.clientHeight > 0;
  }

  /** SummaryDataChanged: wait briefly, so several changes in a row fetch once. */
  function requestRefresh () {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(scheduleRefresh, REFRESH_DELAY);
  }

  function scheduleRefresh () {
    if (!isShown()) { deferred = true; return Promise.resolve(); }
    deferred = false;
    if (inFlight) { rerun = true; return Promise.resolve(); }
    inFlight = true;
    return refresh().then(done, done);
    function done () {
      inFlight = false;
      if (rerun) { rerun = false; scheduleRefresh(); }
    }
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
      // One data call for every card; the Marks card only when this browser hasn't
      // seen these columns before (cached per column set).
      var tFields = 0;
      var tData = 0;
      var table = await withRetry(readSummaryData, 'getSummaryDataAsync').then(function (r) {
        tData = ms();
        if (first) T.mark('data received', (r && r.data ? r.data.length : 0) + ' rows');
        return r;
      }).catch(function (err) { tData = ms(); return { error: err }; });
      if (token !== renderToken) return;

      var sig = table.error ? '' : columnsSignature(table);
      // The cache is used only for the first draw of a page load: reordering pills on the
      // Measures tile keeps the same columns, so every later refresh (and a check shortly
      // after the first draw) asks the Marks card for the current card order.
      var fields = sig && first ? cachedFields(sig) : null;
      if (fields && (!fieldsComplete(fields, table) || !ExtFields.agrees(fields))) fields = null;
      var cached = !!fields;
      if (fields) {
        T.mark('fields from cache (Marks card not asked)');
        setTimeout(function () { verifyFields(sig); }, VERIFY_DELAY);
      } else {
        fields = await withRetry(getEncodedFields, 'getVisualSpecificationAsync');
        tFields = ms();
        if (first) T.mark('fields received (Marks card)');
        if (token !== renderToken) return;
        if (sig && fields.value.length && fieldsComplete(fields, table)) storeFields(sig, fields);
      }

      if (!fields.value.length) {
        lastTable = null;
        lastFields = null;
        syncCards([]);
        if (first) { T.mark('no fields on the Marks card'); T.done('KPI Card Multi load timings'); }
        showHint('Drag one or more measures onto the <b>Measures</b> tile (one card each) and a date onto <b>Date</b>.');
        return;
      }
      if (table && table.error) throw table.error;

      if (!cached) ExtFields.follow({ cfg: function () { return store; }, write: KpiCardMultiConfig.write, fields: fields, table: table }); // settings of renamed fields
      lastTable = table;
      lastFields = fields;
      var tp = performance.now();
      renderAll();
      if (first) {
        T.mark('live result drawn', cards.length + ' cards, draw ' + Math.round(performance.now() - tp) + ' ms');
        T.done('KPI Card Multi load timings');
      } else {
        T.line('refresh #' + token + ': fields ' + tFields + ' ms, data ' + tData + ' ms (' +
          (table.data ? table.data.length : 0) + ' rows), draw ' + Math.round(performance.now() - tp) + ' ms');
      }
    } catch (err) {
      console.error('KPI Card Multi render failed:', err);
      if (first) { T.mark('render failed', err && err.message); T.done('KPI Card Multi load timings'); }
      if (token === renderToken) showHint('Could not read the worksheet data. Click the ! mark in the corner for details.');
    }
  }

  // After a draw from cached fields, ask the Marks card once (later, so it doesn't hold up
  // other extensions on the dashboard) and redraw if the measures were reordered.
  var VERIFY_DELAY = 4000;

  /** Fields worth caching: a date pill was reported, or there's no column left over for one. */
  function fieldsComplete (fields, table) {
    var n = ((table && table.columns) || []).filter(function (c) { return !isMN(c); }).length;
    return (fields.date || []).length > 0 || n <= (fields.value || []).length + (fields.details || []).length + (fields.extra || []).length;
  }

  async function verifyFields (sig) {
    try {
      var fields = await withRetry(getEncodedFields, 'getVisualSpecificationAsync');
      if (!lastFields || !lastTable || columnsSignature(lastTable) !== sig) return; // a newer refresh already ran
      var names = function (f) { return f.value.concat(f.date, f.details || [], f.extra || []).map(function (x) { return x.id + '|' + x.name; }).join('\u0001'); };
      if (fields.value.length && fieldsComplete(fields, lastTable)) storeFields(sig, fields);
      var moved = fields.value.length > 0 && ExtFields.follow({ cfg: function () { return store; }, write: KpiCardMultiConfig.write, fields: fields, table: lastTable }); // settings of renamed fields
      if ((moved || names(fields) !== names(lastFields))) {
        lastFields = fields;
        renderAll();
      }
    } catch (e) { /* keep the cached order */ }
  }

  // ---------------------------------------------------------------------------
  // Cards
  // ---------------------------------------------------------------------------

  /** Card key: the measure's name without its aggregation, so SUM → AVG keeps the card's settings. */
  function cardKeys (valueFields) {
    var seen = {};
    return valueFields.map(function (f) {
      var base = keyName(f.name) || f.name || 'Measure';
      seen[base] = (seen[base] || 0) + 1;
      return { key: seen[base] > 1 ? base + ' #' + seen[base] : base, label: cleanName(f.name), field: f };
    });
  }

  // ---------------------------------------------------------------------------
  // Calculated KPIs (Format → Calculated KPIs, shared/formula.js): extra cards after the
  // measure cards, each a formula of the Measures tile and Tooltip tile measures.
  // ---------------------------------------------------------------------------

  /** One card per calculated KPI with a formula. Key "calc: <name>" keeps the card's own settings. */
  function calcKeys (measureCards) {
    var taken = {};
    measureCards.forEach(function (m) { taken[m.key] = true; });
    return ((store.shared.calc && store.shared.calc.items) || []).filter(function (it) {
      return it && String(it.formula || '').trim();
    }).map(function (it, n) {
      var name = String(it.name || '').trim();
      var key = 'calc: ' + (name || 'Calculated KPI ' + (n + 1));
      while (taken[key]) key += ' #';
      taken[key] = true;
      return { key: key, label: name || String(it.formula).trim(), field: null, calc: it };
    });
  }

  /**
   * A calculated KPI's data, in the shape extract() returns: one point per date of the measure
   * cards, value = the formula of that date's fields; `parts` keeps the fields so month to date
   * and last month add them up first (rollPoints in makeCard). Problems go to dateIssue, which the
   * card shows instead of a number.
   */
  function calcData (item, measureCards, measureData, det) {
    var f = ExtFormula.compile(item.formula);
    var names = measureCards.map(function (m) { return m.label; }).concat(det.list.map(function (d) { return d.label; }));
    var label = String(item.name || '').trim() || String(item.formula).trim();
    var issue = f.error || ExtFormula.missing(f, names);
    var empty = { label: label, points: [], hasDate: false, dateIssue: '' };
    if (issue) { empty.dateIssue = esc('Calculated KPI: ' + issue + '. Fix it in Format → Calculated KPIs.'); return empty; }
    var byLabel = new Map();
    measureData.forEach(function (d, mi) {
      var k = ExtFormula.norm(measureCards[mi].label);
      d.points.forEach(function (p) {
        var hit = byLabel.get(p.label);
        if (!hit) { hit = { p: p, parts: {} }; byLabel.set(p.label, hit); }
        hit.parts[k] = (hit.parts[k] || 0) + p.v;
      });
    });
    var pts = [];
    byLabel.forEach(function (hit, lab) {
      var row = det.byLabel.get(lab);
      det.list.forEach(function (d, i) {
        var k = ExtFormula.norm(d.label);
        if (k in hit.parts) return; // a Measures-tile field of the same name wins
        hit.parts[k] = row && isFinite(row.v[i]) ? row.v[i] : null;
      });
      var v = f.run(function (n) { var x = hit.parts[ExtFormula.norm(n)]; return x == null ? null : x; }, { days: 1 });
      if (v === null) return;
      pts.push(Object.assign({}, hit.p, { v: v, fv: null, parts: hit.parts }));
    });
    pts.sort(compareKeys);
    var first = measureData[0] || {};
    if (!pts.length) {
      empty.noValue = true;
      empty.nullReason = 'Calculated KPI: no date has a value for ' + f.refs.map(function (r) { return '[' + r + ']'; }).join(', ') + '.';
      return empty;
    }
    var calendar = !!first.calendar && pts.every(function (p) { return p.day; });
    return {
      label: label,
      points: pts,
      hasDate: !!first.hasDate,
      dateFields: first.dateFields,
      dateIssue: pts.length < 2 ? (first.dateIssue || '') : '',
      calendar: calendar,
      grain: calendar ? first.grain : 0,
      formula: f
    };
  }

  /** Makes the card DOM match the measures (reusing cards by key, in tile order). */
  function syncCards (list) {
    var byKey = {};
    cards.forEach(function (c) { byKey[c.key] = c; });
    var next = list.map(function (d) {
      var c = byKey[d.key];
      if (c) { delete byKey[d.key]; c.field = d.field; c.label = d.label; c.calc = d.calc || null; return c; }
      var root = ui.template.content.firstElementChild.cloneNode(true);
      return { key: d.key, label: d.label, field: d.field, calc: d.calc || null, root: root, inst: makeCard(root, ui.tooltip) };
    });
    Object.keys(byKey).forEach(function (k) { byKey[k].root.remove(); });
    next.forEach(function (c) { ui.row.appendChild(c.root); }); // appendChild moves existing nodes into order
    cards = next;
  }

  /** Draws every card from the last data and the current settings. */
  function renderAll () {
    ExtParams.sync();
    if (!store || !lastTable || !lastFields) return;
    var measureCards = cardKeys(lastFields.value);
    syncCards(measureCards.concat(calcKeys(measureCards)));
    ui.hint.hidden = true;
    ui.row.hidden = false;
    arrange(); // sizes first, so each card draws its chart at its final size
    var res = resolveColumns(lastTable, lastFields);
    var det = detailData(lastTable, res, lastFields.details || []); // Details tile → every card's tooltip
    var measureData = [];
    cards.forEach(function (c, i) {
      var data;
      if (c.calc) {
        data = calcData(c.calc, measureCards, measureData, det);
      } else {
        data = extract(lastTable, { value: [c.field], date: lastFields.date },
          { value: [res.value[i]], date: res.date, mn: res.mn, mv: res.mv, mnLabels: [res.mnLabels[i]] });
        measureData.push(data);
      }
      data.details = det;
      data.res = res;
      data.table = lastTable;
      c.inst.update(KpiCardMultiConfig.cardConfig(store, c.key), data);
    });
    arrange(); // now that every card has its text: line the rows up
    syncSnapshot();
  }

  /**
   * "Save as picture" (shared setting export.picture): one button for the whole row of cards, PNG only
   * (the cards are HTML, not one SVG). Created once, destroyed when the setting is switched off.
   */
  function syncSnapshot () {
    var on = !!(store && store.shared.export && store.shared.export.picture) && !!window.ExtSnapshot;
    if (on && !snapBtn) {
      try {
        snapBtn = ExtSnapshot.button({
          host: ui.row,
          element: ui.row,
          title: function () { return (worksheet && worksheet.name) || 'KPI Card Multi'; }
        });
      } catch (e) { console.error('Save as picture is not available', e); }
    } else if (!on && snapBtn) {
      snapBtn.destroy();
      snapBtn = null;
    }
    if (snapBtn) snapBtn.refresh();
  }

  /**
   * Row layout: as many cards per row as fit at the minimum width, widths by
   * each card's weight, rows share the height. The divider (when on) is on each card's right; the row's last card only if card.dividerLast.
   */
  function arrange () {
    if (!store || !cards.length || ui.row.hidden) return;
    var L = store.shared.layout;
    var gap = Math.max(0, Number(L.gap) || 0);
    var minW = Math.max(60, Number(L.minWidth) || 200);
    var W = ui.row.clientWidth;
    var H = ui.row.clientHeight;
    var n = cards.length;
    var perRow = Math.max(1, Math.min(n, Math.floor((W + gap) / (minW + gap))));
    var rows = Math.ceil(n / perRow);
    var rowH = Math.max(0, Math.floor((H - gap * (rows - 1)) / rows));
    ui.row.style.gap = gap + 'px';

    for (var r = 0; r < rows; r++) {
      var inRow = cards.slice(r * perRow, (r + 1) * perRow);
      var weights = inRow.map(function (c) {
        var w = Number(KpiCardMultiConfig.cardConfig(store, c.key).card.weight);
        return isFinite(w) && w > 0 ? w : 1;
      });
      var sum = weights.reduce(function (s, w) { return s + w; }, 0);
      var free = W - gap * (inRow.length - 1);
      var used = 0;
      inRow.forEach(function (c, i) {
        var last = i === inRow.length - 1;
        var w = last ? free - used : Math.floor(free * weights[i] / sum);
        used += w;
        c.root.style.width = Math.max(0, w) + 'px';
        c.root.style.height = rowH + 'px';
        c.inst.setRowEnd(last);
      });
    }
    for (var q = 0; q < rows; q++) fitRow(cards.slice(q * perRow, (q + 1) * perRow).map(function (c) { return c.inst; }));
  }

  /**
   * Fits the text of one row of cards to the zone's height. Zone too low: give up empty space first, then
   * size, in this order: the blank explanation line, the padding above and below (down to 4 px),
   * and last the text itself (only with "Shrink to fit" on). Text that fits is left as it is.
   * The cards of a row share one title height and one text size, so their numbers line up even when
   * some titles wrap onto a second line and others don't.
   */
  function fitRow (row) {
    row = row.filter(function (c) { return c.ready(); });
    if (!row.length) return;
    var cfg = store.shared; // padding and "Shrink to fit" are shared by all cards
    var pad = Number(cfg.card.padding) || 0;
    var H = row[0].height();
    // A card without a trend line (no value, one date) keeps its space when a neighbour draws one.
    var chart = row.some(function (c) { return c.hasChart(); });
    row.forEach(function (c) { c.keepChartSpace(chart); c.resetSizes(); });
    /** Makes every title block as tall as the tallest one → height of the tallest text in the row. */
    var need = function () {
      var head = 0;
      var rest = 0;
      var foot = 0;
      row.forEach(function (c) { c.setHead(0); c.setFoot(0); });
      row.forEach(function (c) { head = Math.max(head, c.headHeight()); rest = Math.max(rest, c.restHeight()); foot = Math.max(foot, c.footHeight()); });
      row.forEach(function (c) { c.setHead(head); c.setFoot(foot); }); // one text on two lines doesn't push its number up
      return head + rest + foot;
    };
    var h = need();
    var tight = H > 0 && h > H - 2 * pad;
    if (tight) {
      row.forEach(function (c) { c.showBlankLine(false); });
      h = need();
      var p = Math.min(pad, Math.max(4, Math.floor((H - h) / 2)));
      row.forEach(function (c) { c.setPadding(p); });
      // A few rounds, because a smaller title can also wrap onto fewer lines.
      for (var i = 0, f = 1; cfg.number.shrinkToFit && i < 5 && h > H - 2 * p && f > 0.35; i++) {
        f = Math.max(0.35, f * Math.min(0.97, (H - 2 * p) / h));
        row.forEach(function (c) { c.scaleText(f); });
        h = need();
      }
    }
    row.forEach(function (c) { c.finishLayout(tight); });
  }

  async function getEncodedFields () {
    var spec = await worksheet.getVisualSpecificationAsync();
    var marks = spec.marksSpecifications[spec.activeMarksSpecificationIndex];
    var fields = { value: [], date: [], details: [], extra: [] };
    marks.encodings.forEach(function (enc) {
      if (!enc.field) return;
      // Tableau's own Tooltip tile: its measures are listed in the tooltip (fields.details).
      // Anything else on a built-in tile (Detail, dimensions on Tooltip) only adds rows: those
      // columns are kept out of the date/measure matching (fields.extra).
      var type = String(enc.type || '').toLowerCase();
      var id = type && type !== 'custom' ? type : enc.id;
      if (id === 'tooltip' && isMeasureField(enc.field)) id = 'details';
      else if (id !== 'value' && id !== 'date') id = 'extra';
      fields[id].push(enc.field);
    });
    return fields;
  }

  function isMeasureField (f) {
    var role = String(f.role || '').toLowerCase();
    if (role === 'measure') return true;
    if (role === 'dimension') return false;
    return /^(SUM|AVG|MIN|MAX|CNT|CNTD|COUNT|COUNTD|MEDIAN|AGG|STDEV|STDEVP|VAR|VARP|PCT\d+)\(/i.test(String(f.name || ''));
  }

  // One call (get-summary-data) instead of three for the reader (create, page, release).
  // A KPI sheet has one row per date, far below any paging limit.
  /**
   * The worksheet's summary data, up to the row limit in the settings (Format → Card → Maximum
   * rows; 0 = all). When rows were left out, a small note says so in the corner.
   */
  var lastLimit = null;
  async function readSummaryData (extra) {
    var limit = ExtCore.rowLimit(store.shared.data.maxRows);
    var table = await ExtCore.readSummary(worksheet, { limit: limit, columnsToIncludeById: extra && extra.columnsToIncludeById });
    ExtText.init({ worksheet: worksheet, onChange: function () { renderAll(); } });
    if (!extra) ExtText.setTable(table); // fields for {Field} in the title / explanation
    if (!extra) { lastLimit = limit; ExtCore.rowNotice(table); }
    return table;
  }

  /** True when the row limit in the settings no longer matches the data that was read. */
  function limitChanged () {
    return lastLimit != null && ExtCore.rowLimit(store.shared.data.maxRows) !== lastLimit;
  }

  // Marks card fields per column set: in memory, and in this browser's localStorage so the
  // next page load skips that call too. Same columns => same fields on the same tiles.
  var FIELDS_KEY = 'kpi-card-multi:fields:v4';
  var fieldsMem = null;

  function fieldsStore () {
    if (fieldsMem) return fieldsMem;
    fieldsMem = {};
    try { fieldsMem = JSON.parse(window.localStorage.getItem(FIELDS_KEY) || '{}') || {}; } catch (e) { /* ignore */ }
    return fieldsMem;
  }

  function cachedFields (sig) {
    var f = fieldsStore()[sig];
    if (f && f.value && f.date) { f.details = f.details || []; f.extra = f.extra || []; }
    return f && f.value && f.date ? f : null;
  }

  function storeFields (sig, fields) {
    var all = fieldsStore();
    var slim = function (list) { return (list || []).map(function (f) { return { id: f.id || f.fieldId, name: f.name || f.fieldName }; }); };
    all[sig] = { value: slim(fields.value), date: slim(fields.date), details: slim(fields.details), extra: slim(fields.extra), t: Date.now() };
    var keys = Object.keys(all);
    if (keys.length > 60) { // keep the newest 60 column sets
      keys.sort(function (a, b) { return (all[a].t || 0) - (all[b].t || 0); });
      keys.slice(0, keys.length - 60).forEach(function (k) { delete all[k]; });
    }
    try { window.localStorage.setItem(FIELDS_KEY, JSON.stringify(all)); } catch (e) { /* ignore */ }
  }

  function columnsSignature (table) {
    return (table && table.columns ? table.columns : []).map(function (c) { return (c.fieldId || '') + '\u0002' + c.fieldName; }).join('\u0001'); // the name too: a renamed field is read again
  }

  /** A call Tableau rejects (busy server) is tried again a couple of times, after a short random pause. */
  async function withRetry (fn, what) {
    for (var i = 0; ; i++) {
      try {
        return await fn();
      } catch (err) {
        if (i >= CALL_RETRIES) throw err;
        console.warn('KPI Card Multi: ' + what + ' failed, retrying', err);
        await new Promise(function (r) { setTimeout(r, 400 * (i + 1) * (i + 1) + Math.random() * 400); });
      }
    }
  }

  /**
   * How fine a date column is, so combined fields sort coarse → fine
   * (YEAR before QUARTER before MONTH ...) whatever order they were dropped in.
   */
  function granularity (fieldName) {
    var m = /^(\w+)\(/.exec(String(fieldName || ''));
    var p = m ? m[1].toUpperCase() : '';
    var rank = {
      YEAR: 1, YR: 1, TYEAR: 1,
      QUARTER: 2, QR: 2, TQUARTER: 2,
      MONTH: 3, MN: 3, MY: 3, TMONTH: 3,
      WEEK: 4, WK: 4, TWEEK: 4,
      DAY: 5, DY: 5, MDY: 5, TDAY: 5,
      WEEKDAY: 6,
      HOUR: 7, MINUTE: 8, SECOND: 9
    };
    return rank[p] || (m ? 5 : 5); // exact dates count as day level
  }

  /**
   * Turns one date cell into something sortable. Handles real dates (exact or
   * truncated), numeric date parts (YEAR 2026, MONTH 5, WEEK 18, QUARTER 2)
   * and named parts ("May", "Q2", "Monday", "May 2026").
   */
  function ordinal (cell) {
    if (!cell) return NaN;
    var v = cell.nativeValue != null ? cell.nativeValue : cell.value;
    if (v instanceof Date) return v.getTime();
    if (typeof v === 'number') return v;
    var strs = [v, cell.formattedValue];
    for (var i = 0; i < strs.length; i++) {
      var s = strs[i];
      if (s == null || s === '%null%') continue;
      s = String(s).trim();
      var iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
      if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3], +(iso[4] || 0), +(iso[5] || 0), +(iso[6] || 0)).getTime();
      if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
      var q = /^(?:q|quarter\s*)(\d)$/i.exec(s);
      if (q) return Number(q[1]);
      var w = /^(?:w|week\s*)(\d{1,2})$/i.exec(s);
      if (w) return Number(w[1]);
      var low = s.toLowerCase();
      if (/^[a-z]+$/.test(low)) {
        var mi = MONTHS.indexOf(low.slice(0, 3));
        if (mi >= 0 && !/^(mon|tue|wed|thu|fri|sat|sun)/.test(low)) return mi + 1;
        var wi = WEEKDAYS.indexOf(low.slice(0, 3));
        if (wi >= 0) return wi + 1;
      }
      var parsed = Date.parse(s);
      if (!isNaN(parsed)) return parsed;
    }
    return NaN;
  }

  /**
   * A real calendar date for a cell, or null for date parts (YEAR 2026,
   * "May", "Q2"). Returned as { y, m (0-11), d, t: UTC ms at midnight }.
   */
  function toDay (cell) {
    if (!cell) return null;
    var v = cell.nativeValue != null ? cell.nativeValue : cell.value;
    var y, m, d;
    if (v instanceof Date) {
      if (isNaN(v.getTime())) return null;
      // Tableau sends dates as UTC midnight; anything else is a local time.
      var utc = v.getUTCHours() === 0 && v.getUTCMinutes() === 0 && v.getUTCSeconds() === 0;
      y = utc ? v.getUTCFullYear() : v.getFullYear();
      m = utc ? v.getUTCMonth() : v.getMonth();
      d = utc ? v.getUTCDate() : v.getDate();
    } else {
      var iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(v == null ? '' : v).trim());
      if (!iso) return null;
      y = +iso[1]; m = +iso[2] - 1; d = +iso[3];
    }
    return { y: y, m: m, d: d, t: Date.UTC(y, m, d) };
  }

  function compareKeys (a, b) {
    for (var i = 0; i < a.key.length; i++) {
      var x = a.key[i];
      var y = b.key[i];
      var xn = isNaN(x);
      var yn = isNaN(y);
      if (xn && yn) continue;
      if (xn) return 1;
      if (yn) return -1;
      if (x !== y) return x - y;
    }
    return a.i - b.i; // Tableau's own order as the tie-breaker
  }

  // ---------------------------------------------------------------------------
  // Pill → summary-data column matching
  // ---------------------------------------------------------------------------
  // The Marks card (pills) and the sheet data (columns) don't always describe a field the
  // same way: a published data source gives them different data-source ids
  // ([sqlproxy.x].[sum:Sales:qk] vs [federated.y].[sum:Sales:qk]), a renamed field shows its
  // new caption on one side and the original name on the other, and a date pill can come back
  // without its field at all. So pills are matched in rounds — exact id, id without the data
  // source, exact name, name without aggregation, underlying field name — each round over all
  // pills before the next, and whatever is still unmatched is filled by role from the free
  // columns: date-like columns for the Date tile, numbers for measures.
  var DATE_PART_RE = /^(YEAR|YR|TYEAR|QUARTER|QR|TQUARTER|MONTH|MN|MY|TMONTH|WEEK|WK|TWEEK|DAY|DY|MDY|TDAY|WEEKDAY|HOUR|MINUTE|SECOND|ISO[A-Z]*|DATETRUNC|DATEPART)\(/i;
  function looksLikeDateCol (c) {
    return /^date(-?time)?$/i.test(String(c.dataType || '')) || DATE_PART_RE.test(String(c.fieldName || ''));
  }
  function looksAggregated (c) { return /^(SUM|AVG|MIN|MAX|CNT|CNTD|COUNT|COUNTD|MEDIAN|AGG|ATTR|STDEV|STDEVP|VAR|VARP|PCT\d+)\(/i.test(String(c.fieldName || '')); }
  function normName (s) { return String(s || '').replace(/^[A-Z_]+\((.*)\)$/i, '$1').trim().toLowerCase(); }
  function pillId (f) { return f ? String(f.id || f.fieldId || '') : ''; }
  function pillName (f) { return f ? String(f.name || f.fieldName || f.caption || '') : ''; }
  /** "[federated.x].[sum:Sales:qk]" → "sum:sales:qk" */
  function idTail (id) {
    var s = String(id || '').trim();
    var m = /\[((?:[^\]]|\]\])*)\]\s*$/.exec(s);
    return (m ? m[1] : s).trim().toLowerCase();
  }
  /** "[federated.x].[sum:Sales:qk]" → "sales"; "[Calculation_12]" → "calculation_12" */
  function idBase (id) {
    var parts = idTail(id).split(':');
    return (parts.length >= 3 ? parts.slice(1, -1).join(':') : parts.join(':')).trim();
  }

  /**
   * Finds the column of every pill at once. Returns { value: [column|null per value pill],
   * date: [columns, coarse order not applied], mn, mv }.
   *  - the same measure twice on the tile comes as one column (both read it);
   *  - Measure Names / Measure Values in the data: measures stay null (read from MV rows).
   */
  function resolveColumns (table, fields) {
    var cols = table.columns || [];
    var cMN = cols.find(function (c) { return /^measure names$/i.test(String(c.fieldName || '')); }) || null;
    var cMV = cols.find(function (c) { return /^measure values$/i.test(String(c.fieldName || '')); }) || null;
    var pivoted = !!(cMN && cMV);
    var taken = [];
    var free = function () { return cols.filter(function (c) { return taken.indexOf(c) < 0 && !isMN(c); }); };
    var pills = [];
    (fields.date || []).forEach(function (f, i) { pills.push({ tile: 'date', i: i, f: f, col: null }); });
    (fields.value || []).forEach(function (f, i) { pills.push({ tile: 'value', i: i, f: f, col: null }); });
    (fields.details || []).forEach(function (f, i) { pills.push({ tile: 'details', i: i, f: f, col: null }); });
    (fields.extra || []).forEach(function (f, i) { pills.push({ tile: 'extra', i: i, f: f, col: null }); });

    var rounds = [
      function (f, c) { var id = pillId(f); return !!id && !!c.fieldId && c.fieldId === id; },
      function (f, c) { var t = idTail(pillId(f)); return !!t && t === idTail(c.fieldId); },
      function (f, c) { var n = pillName(f); return !!n && c.fieldName === n; },
      function (f, c) { var n = normName(pillName(f)); return !!n && normName(c.fieldName) === n; },
      function (f, c) {
        var pb = idBase(pillId(f));
        var cb = idBase(c.fieldId);
        var pn = normName(pillName(f));
        var cn = normName(c.fieldName);
        return (!!pb && (pb === cn || pb === cb)) || (!!cb && cb === pn);
      }
    ];
    rounds.forEach(function (test) {
      pills.forEach(function (p) {
        if (p.col || (!pillId(p.f) && !pillName(p.f))) return;
        var hits = free().filter(function (c) { return test(p.f, c); });
        var fits = p.tile === 'date' || p.tile === 'extra'
          ? function (c) { return looksLikeDateCol(c) || !(isNumericCol(c) || looksAggregated(c)); }
          : function (c) { return !looksLikeDateCol(c); };
        var x = hits.find(fits) || hits[0];
        if (x) { p.col = x; taken.push(x); }
      });
    });

    var values = pills.filter(function (p) { return p.tile === 'value'; });
    var dets = pills.filter(function (p) { return p.tile === 'details'; });
    var measures = values.concat(dets);
    // Same field twice (on a tile, or on Measure and Details): one column, read by both.
    measures.forEach(function (p) {
      if (p.col) return;
      var twin = measures.find(function (o) {
        return o !== p && o.col && ((pillId(o.f) && pillId(o.f) === pillId(p.f)) || (pillName(o.f) && pillName(o.f) === pillName(p.f)));
      });
      if (twin) p.col = twin.col;
    });

    var guessed = [];
    var take = function (p, x) { if (x) { p.col = x; taken.push(x); guessed.push(p.tile + ' "' + pillName(p.f) + '" → ' + x.fieldName); } };
    // Unmatched date pills: a date-like column first, then any non-measure-looking one.
    pills.forEach(function (p) {
      if (p.tile !== 'date' || p.col) return;
      take(p, free().find(looksLikeDateCol) || free().find(function (c) { return !isNumericCol(c) && !looksAggregated(c); }));
    });
    // Unmatched measures: a number that isn't a date part, then anything that isn't date-like.
    if (!pivoted) {
      measures.forEach(function (p) {
        if (p.col) return;
        take(p, free().find(function (c) { return isNumericCol(c) && !looksLikeDateCol(c); }) ||
          free().find(function (c) { return !looksLikeDateCol(c); }));
      });
    }
    var dates = pills.filter(function (p) { return p.tile === 'date' && p.col; }).map(function (p) { return p.col; });
    // Built-in tile fields were matched above, so date-like columns left over (a date pill the
    // Marks card didn't report) are dates, and so is anything that doesn't look like a measure.
    free().forEach(function (c) {
      if (looksLikeDateCol(c) || !(isNumericCol(c) || looksAggregated(c))) { taken.push(c); dates.push(c); guessed.push('extra date → ' + c.fieldName); }
    });
    if (guessed.length && !resolveColumns.logged) {
      resolveColumns.logged = true;
      console.info('KPI Card Multi: matched fields by role:', guessed, '\npills:', JSON.stringify({ value: (fields.value || []).map(function (f) { return [pillId(f), pillName(f)]; }), date: (fields.date || []).map(function (f) { return [pillId(f), pillName(f)]; }) }),
        '\ncolumns:', JSON.stringify(cols.map(function (c) { return [c.fieldId, c.fieldName, c.dataType]; })));
    }
    // Measure Names rows per measure: by name, else (renamed pill) by position on the tile.
    var mnLabels = [];
    var detLabels = [];
    if (pivoted) {
      var seen = [];
      (table.data || []).forEach(function (r) {
        var c = r[cMN.index];
        var n = c && (c.formattedValue != null ? c.formattedValue : c.value);
        if (n != null && seen.indexOf(String(n)) < 0) seen.push(String(n));
      });
      seen.reverse(); // summary data arrives last-to-first
      var used = [];
      mnLabels = values.map(function (p) {
        var want = normName(pillName(p.f));
        var hit = seen.find(function (n) { return normName(n) === want; });
        if (hit) used.push(hit);
        return hit || null;
      });
      var rest = seen.filter(function (n) { return used.indexOf(n) < 0; });
      mnLabels = mnLabels.map(function (n) { return n || rest.shift() || null; });
      detLabels = dets.map(function (p) {
        var want = normName(pillName(p.f));
        return seen.find(function (n) { return normName(n) === want; }) || null;
      });
    }
    return {
      value: values.map(function (p) { return p.col; }), date: dates, mn: cMN, mv: cMV, mnLabels: mnLabels,
      details: dets.map(function (p) { return p.col; }), detLabels: detLabels
    };
  }

  /** Summary data → ordered series of { label, v, fv }. */
  function extract (table, fields, res) {
    var rows = table.data || [];
    res = res || resolveColumns(table, fields);
    var cValue = res.value[0] || null;
    var cDates = res.date.slice();
    // Measure Names / Measure Values: this card reads Measure Values on its own rows.
    var cMV = null;
    if (!cValue && res.mn && res.mv) {
      var f0 = fields.value[0];
      var want = [normName(f0.name), normName(cleanName(f0.name))];
      if (res.mnLabels && res.mnLabels[0]) want.push(normName(res.mnLabels[0]));
      var mine = rows.filter(function (r) {
        var c = r[res.mn.index];
        var n = normName(c && (c.formattedValue != null ? c.formattedValue : c.value));
        return want.indexOf(n) >= 0;
      });
      if (mine.length) { rows = mine; cMV = res.mv; }
    }
    // Coarse → fine, so YEAR + MONTH sorts by year first.
    cDates = cDates
      .map(function (c, k) { return { c: c, k: k, g: granularity(c.fieldName) }; })
      .sort(function (a, b) { return a.g - b.g || a.k - b.k; })
      .map(function (o) { return o.c; });

    var label = cleanName(cValue && !cMV ? cValue.fieldName : (cMV && res.mnLabels && res.mnLabels[0]) || fields.value[0].name);

    // The finest date column that holds real dates drives the calendar logic
    // (Points shown window, same day last month, month to date).
    var cDay = null;
    for (var ci = cDates.length - 1; ci >= 0 && !cDay; ci--) {
      for (var ri = 0; ri < rows.length; ri++) {
        var cellD = rows[ri][cDates[ci].index];
        var raw = cellD && (cellD.nativeValue != null ? cellD.nativeValue : cellD.value);
        if (raw == null || raw === '%null%' || raw === '') continue;
        if (toDay(cellD)) cDay = cDates[ci];
        break;
      }
    }

    if (!cValue && cMV) cValue = cMV;
    if (!cValue) {
      console.warn('KPI Card Multi: no column for', fields.value[0], 'in', table.columns.map(function (c) { return c.fieldName + ' [' + c.fieldId + ']'; }));
      return { label: label, points: [], hasDate: cDates.length > 0, noValue: !rows.length || !!(res.mn && res.mv), dateIssue: 'Couldn’t find the measure in the sheet data.' };
    }

    // Many rows share the same date (extra detail on the sheet), so each
    // distinct date is parsed once.
    var memo = cDates.map(function () { return new Map(); });
    var dayMemo = new Map();
    var parsed = function (k, cell) {
      var raw = cell ? (cell.nativeValue != null ? cell.nativeValue : cell.value) : null;
      if (raw instanceof Date) raw = 'd' + raw.getTime();
      else if (typeof raw === 'number') raw = 'n' + raw;
      var id = String(raw) + '\u0001' + (cell ? cell.formattedValue : '');
      var hit = memo[k].get(id);
      if (!hit) { hit = { o: ordinal(cell), f: cell ? cell.formattedValue : undefined, id: id }; memo[k].set(id, hit); }
      return hit;
    };
    var dayOf = function (cell) {
      var raw = cell ? (cell.nativeValue != null ? cell.nativeValue : cell.value) : null;
      if (raw instanceof Date) return toDay(cell);
      var id = String(raw);
      if (!dayMemo.has(id)) dayMemo.set(id, toDay(cell));
      return dayMemo.get(id);
    };

    // Rows with the same dates are added up straight away (same result as
    // merging them after the sort), so only one point per date gets sorted.
    var byDate = new Map();
    var pts = [];
    // Position of each row in the summary data as Tableau sent it (Tableau's own tooltip needs it).
    var origin = rows === table.data ? null : new Map(table.data.map(function (r, j) { return [r, j]; }));
    rows.forEach(function (r, i) {
      var cell = r[cValue.index];
      var v = toNumber(cell);
      if (!isFinite(v)) return;
      var key = new Array(cDates.length);
      var lab = new Array(cDates.length);
      var ids = new Array(cDates.length);
      var raws = new Array(cDates.length);
      for (var k = 0; k < cDates.length; k++) {
        var pc = parsed(k, r[cDates[k].index]);
        raws[k] = r[cDates[k].index] ? r[cDates[k].index].value : null; // raw cell value, for selecting in Tableau
        key[k] = pc.o;
        lab[k] = pc.f;
        ids[k] = pc.id;
      }
      var gid = cDates.length && ids.indexOf(null) < 0 ? ids.join('') : null;
      if (gid !== null) {
        var prev = byDate.get(gid);
        if (prev) { prev.v += v; prev.fv = null; return; }
      }
      var pt = {
        i: i,
        ri: origin ? origin.get(r) : i, // summary-data row index as sent (first row when several share a date)
        v: v,
        fv: cell.formattedValue,
        key: key,
        day: cDay ? dayOf(r[cDay.index]) : null,
        label: lab.join(' · '),
        raws: raws
      };
      if (gid !== null) byDate.set(gid, pt);
      pts.push(pt);
    });

    if (cDates.length) {
      pts.sort(compareKeys);
      // Merge rows that share the same date (only happens with extra detail).
      var merged = [];
      pts.forEach(function (p) {
        var prev = merged[merged.length - 1];
        if (prev && prev.label === p.label) {
          prev.v += p.v;
          prev.fv = null;
        } else {
          merged.push(p);
        }
      });
      pts = merged;
    } else if (pts.length > 1) {
      // No date: collapse to one total.
      var total = pts.reduce(function (s, p) { return s + p.v; }, 0);
      pts = [{ i: 0, ri: pts[0].ri, v: total, fv: null, key: [], label: '' }];
    }

    var issue = '';
    if (fields.date.length && !cDates.length) {
      issue = 'Couldn’t find the date field in the sheet data. Try removing and re-adding it.';
    } else if (!cDates.length) {
      issue = 'Drag a date field onto the Date tile to show the trend and the change.';
    } else if (pts.length < 2) {
      issue = 'Only one date in the data, so there’s no trend or change to show yet.';
    }

    var calendar = !!cDay && pts.length > 0 && pts.every(function (p) { return p.day; });
    return {
      label: label,
      points: pts,
      hasDate: cDates.length > 0,
      dateFields: cDates.map(function (c) { return c.fieldName; }), // fieldNames as in the summary data
      dateIssue: issue,
      noValue: !pts.length, // the measure is there, but NULL on every row (or no rows are left after filtering)
      calendar: calendar, // every point has a real date
      grain: calendar ? granularity(cDay.fieldName) : 0
    };
  }

  /** Details tile: [{ key, label }] in tile order. Key = name without aggregation (SUM → AVG keeps its settings). */
  function detailKeys (detailFields) {
    var seen = {};
    return (detailFields || []).map(function (f) {
      var name = pillName(f);
      var base = keyName(name) || name || 'Measure';
      seen[base] = (seen[base] || 0) + 1;
      return { key: seen[base] > 1 ? base + ' #' + seen[base] : base, label: cleanName(name) || base };
    });
  }

  /**
   * Values of the Details measures per date: { list: [{ key, label }], byLabel: Map(point label →
   * { v: [number], fv: [string|null] }) }. Rows sharing a date are added up, like the main measure;
   * the point label is built the same way as in extract() so the two line up.
   */
  function detailData (table, res, detailFields) {
    var list = detailKeys(detailFields);
    var byLabel = new Map();
    if (!list.length) return { list: list, byLabel: byLabel };
    var cDates = (res.date || [])
      .map(function (c, k) { return { c: c, k: k, g: granularity(c.fieldName) }; })
      .sort(function (a, b) { return a.g - b.g || a.k - b.k; })
      .map(function (o) { return o.c; });
    var cols = res.details || [];
    var pivot = !!(res.mn && res.mv);
    var wants = list.map(function (d, i) {
      var w = [normName(pillName(detailFields[i])), normName(d.label)];
      if (res.detLabels && res.detLabels[i]) w.push(normName(res.detLabels[i]));
      return w;
    });
    (table.data || []).forEach(function (r) {
      var lab = cDates.map(function (c) { var cell = r[c.index]; return cell ? cell.formattedValue : undefined; }).join(' · ');
      var acc = byLabel.get(lab);
      if (!acc) {
        acc = { v: list.map(function () { return NaN; }), fv: list.map(function () { return null; }), n: list.map(function () { return 0; }) };
        byLabel.set(lab, acc);
      }
      var mnName = null;
      list.forEach(function (d, i) {
        var cell = null;
        if (cols[i]) {
          cell = r[cols[i].index];
        } else if (pivot) {
          if (mnName === null) {
            var m = r[res.mn.index];
            mnName = normName(m && (m.formattedValue != null ? m.formattedValue : m.value));
          }
          if (wants[i].indexOf(mnName) >= 0) cell = r[res.mv.index];
        }
        var v = toNumber(cell);
        if (!isFinite(v)) return;
        acc.v[i] = acc.n[i] ? acc.v[i] + v : v;
        acc.fv[i] = acc.n[i] ? null : cell.formattedValue;
        acc.n[i]++;
      });
    });
    return { list: list, byLabel: byLabel };
  }

  // ---------------------------------------------------------------------------
  // One card (same drawing code as the single KPI Card, with its own state)
  // ---------------------------------------------------------------------------
  function makeCard (root, tooltip) {
    var el = { tooltip: tooltip, card: root };
    root.querySelectorAll('[data-el]').forEach(function (n) {
      el[n.getAttribute('data-el').replace(/-(\w)/g, function (_, c) { return c.toUpperCase(); })] = n;
    });
    var cfg = null;
    var lastData = null; // { label, points: [{ label, v, fv }], hasDate, dateIssue }
    var shown = [];      // points currently drawn: [{ x, y, idx }]
    var rowEnd = false;

    el.card.addEventListener('mousemove', onCardHover);
    el.card.addEventListener('mouseleave', function () { hideTooltip(); clearTableauTip(); });
    el.card.addEventListener('click', onCardClick);
    // ---------------------------------------------------------------------------
    // Change logic (shared by the card and the tooltip)
    // ---------------------------------------------------------------------------

    /** Latest vs previous → { dir, color, text } or null when not computable. */
    function change (cur, prev) {
      var c = cfg.change;
      if (!isFinite(cur) || !isFinite(prev)) return null;
      var diff = cur - prev;
      var amount, suffix;
      if (c.type === 'pp') {
        amount = c.ppFromRatio ? diff * 100 : diff;
        suffix = ' pp';
      } else {
        if (prev === 0) return null;
        amount = diff / Math.abs(prev) * 100;
        suffix = '%';
      }
      var isZero = Number(Math.abs(amount).toFixed(Math.max(0, c.decimals))) === 0;
      var dir = isZero ? 'flat' : amount > 0 ? 'up' : 'down';
      var good = c.higherIsBetter ? dir === 'up' : dir === 'down';
      return {
        dir: dir,
        diff: diff,
        amount: amount,
        color: dir === 'flat' ? c.neutralColor : good ? c.positiveColor : c.negativeColor,
        text: (dir === 'up' ? '+' : dir === 'down' ? '-' : '') + KpiCardMultiConfig.fixed(Math.abs(amount), c.decimals) + suffix
      };
    }

    /** The Tooltip-tile measure shown in place of the change: { label, i }, i < 0 when it's no longer on the tile; null = calculated. */
    function changeField () {
      var key = cfg.change.field;
      if (!key) return null;
      var list = (lastData.details && lastData.details.list) || [];
      var i = list.findIndex(function (d) { return d.key === key; });
      return { label: i < 0 ? key : list[i].label, i: i };
    }

    /** That field's value at point `p`, ready to show. Never falls back to the calculated change: that would pass for the field. */
    function fieldChangeAt (f, p) {
      if (f.i < 0) return { dir: 'flat', color: cfg.change.neutralColor, text: '—', arrow: false };
      var row = lastData.details.byLabel.get(p.label);
      return row ? KpiCardMultiConfig.fieldChange(cfg.change, row.v[f.i], row.fv[f.i]) : null;
    }

    /** Rolls days up into one value: `how` = sum | avg (defaults to the % Change setting). */
    function aggregate (vals, how) {
      var sum = vals.reduce(function (s, v) { return s + v; }, 0);
      return (how || cfg.change.mtdAgg) === 'avg' ? sum / vals.length : sum;
    }

    /**
     * Rolls date points up into one value. A calculated KPI (Format → Big number → Calculated KPI)
     * adds each field up over the points first and applies the formula once (SUM(a) ÷ SUM(b)), so
     * a month's ratio is never the average of daily ratios. Plain measures: aggregate().
     */
    function rollPoints (list, how) {
      if (lastData && lastData.formula) return ExtFormula.rollup(lastData.formula, list, how || cfg.change.mtdAgg, { days: list.length });
      return aggregate(list.map(function (q) { return q.v; }), how);
    }

    function sameMonth (a, b) { return a && b && a.y === b.y && a.m === b.m; }

    /** Month-to-date value at point `idx`: day 1 of its month through that date. */
    function mtdValue (idx, how) {
      var all = lastData.points;
      var p = all[idx];
      if (!p.day) return p.v;
      var vals = [];
      for (var j = idx; j >= 0 && sameMonth(all[j].day, p.day); j--) vals.push(all[j]);
      return rollPoints(vals, how);
    }

    /** The same day one month earlier, clamped to that month's last day (31 Mar → 28/29 Feb). */
    function sameDayLastMonth (day) {
      var y = day.m === 0 ? day.y - 1 : day.y;
      var m = day.m === 0 ? 11 : day.m - 1;
      var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      var d = Math.min(day.d, last);
      return { y: y, m: m, d: d, t: Date.UTC(y, m, d) };
    }

    function isMtd () { return cfg.change.period === 'mtd' && lastData && lastData.calendar; }

    /** Big number set to month to date (Big number tab), and the data has real dates. */
    function isNumberMtd () { return cfg.number.period === 'mtd' && lastData && lastData.calendar; }

    /**
     * What point `idx` is compared with, per the % Change settings:
     *   compareTo  previous   the date point before it
     *              prevMonth  the same day last month
     *   period     day        single-day values
     *              mtd        month-to-date values (needs real dates)
     * → { cur, base, baseLabel } or null when there's nothing to compare with.
     */
    function comparison (idx) {
      var c = cfg.change;
      var all = lastData.points;
      var p = all[idx];
      if (!p) return null;
      var mtd = c.period === 'mtd';
      if ((mtd || c.compareTo === 'prevMonth') && !p.day) return null;
      var cur = mtd ? mtdValue(idx) : p.v;

      if (c.compareTo === 'prevMonth') {
        var tgt = sameDayLastMonth(p.day);
        if (mtd) {
          var vals = [];
          var lastLabel = '';
          for (var j = idx - 1; j >= 0; j--) {
            var q = all[j];
            if (!q.day || q.day.t < Date.UTC(tgt.y, tgt.m, 1)) break;
            if (sameMonth(q.day, tgt) && q.day.d <= tgt.d) {
              vals.push(q);
              if (!lastLabel) lastLabel = q.label;
            }
          }
          if (!vals.length) return null;
          return { cur: cur, base: rollPoints(vals), baseLabel: lastLabel + ' MTD' };
        }
        for (var k = idx - 1; k >= 0; k--) {
          if (!all[k].day || all[k].day.t < tgt.t) break;
          if (all[k].day.t === tgt.t) return { cur: cur, base: all[k].v, baseLabel: all[k].label };
        }
        return null;
      }

      if (idx < 1) return null;
      var prev = all[idx - 1];
      return {
        cur: cur,
        base: mtd ? mtdValue(idx - 1) : prev.v,
        baseLabel: (prev.label || 'previous') + (mtd ? ' MTD' : '')
      };
    }

    /** Words for the change text: "than <this>". */
    function comparisonWord () {
      var c = cfg.change;
      var mtd = isMtd();
      if (c.compareTo === 'prevMonth') return mtd ? 'last month MTD' : 'same day last month';
      var word = (cfg.bottom.periodWord || '').trim() || 'period';
      return 'previous ' + word + (mtd ? ' MTD' : '');
    }

    var currentScale = '';

    /** Formats a value the way the big number is formatted (without unit). */
    function isPercentFormat () {
      return cfg.number.scale === 'percent' || cfg.number.scale === 'percentDynamic';
    }

    /** The number as shown in percent formats: ×100 when the metric is a 0–1 ratio. */
    function percentValue (v) {
      return cfg.number.pctFromRatio ? v * 100 : v;
    }

    /**
     * Formats a value like the big number (without unit).
     * `isDiff` marks a difference between two values: in percent formats that
     * is a percentage-point change, so it gets " pp" instead of "%".
     */
    function formatValue (v, fv, decimals, forceScale, isDiff) {
      var n = cfg.number;
      var d = decimals == null ? n.decimals : decimals;
      if (isPercentFormat()) {
        var body = KpiCardMultiConfig.formatScaled(percentValue(v), n.scale === 'percentDynamic' ? 'dynamic' : 'none', d,
          n.scale === 'percentDynamic' ? forceScale : '');
        return body + (isDiff ? ' pp' : '%');
      }
      if (n.scale === 'workbook' && fv) return fv;
      var scale = n.scale === 'workbook' ? 'dynamic' : n.scale;
      return KpiCardMultiConfig.formatScaled(v, scale, decimals == null ? n.decimals : decimals, forceScale);
    }

    /** Full number for the tooltip: no K/M/B, thousands separators, the big number's decimals. */
    function formatFull (v, isDiff) {
      var n = cfg.number;
      var text = isPercentFormat()
        ? KpiCardMultiConfig.fixed(percentValue(v), n.decimals) + (isDiff ? ' pp' : '%')
        : KpiCardMultiConfig.fixed(v, n.decimals);
      return text.replace(/^-(?=[0.,]+(?:[^\d.,]|$))/, ''); // no "-0.00"
    }

    function withUnit (text) {
      var u = cfg.number.unit;
      if (!u) return text;
      return cfg.number.unitPosition === 'prefix' ? u + ' ' + text : text + ' ' + u;
    }

    // ---------------------------------------------------------------------------
    // Paint
    // ---------------------------------------------------------------------------
    function paint () {
      if (!cfg) return;
      paintCard(); // background applies in every state, including the empty/hint state
      if (!lastData) return;
      var pts = lastData.points;
      if (!pts.length && !lastData.noValue) {
        showEmpty(lastData.dateIssue || 'No data for the measure.');
        return;
      }

      var lastIdx = pts.length - 1;
      var latest = pts[lastIdx];
      var cmp = comparison(lastIdx);

      el.card.classList.remove('is-empty');
      hideTooltip();
      paintHeader();
      if (pts.length) {
        paintNumber(latest, lastIdx);
        paintChange(cmp);
        paintBottom(cmp);
      } else {
        paintNoValue();
      }
      paintPicked();
    }

    function applyFont (node, f) {
      node.style.fontFamily = KpiCardMultiConfig.fontStack(f.font);
      node.style.fontSize = f.size + 'px';
      node.style.fontWeight = String(f.weight);
      node.style.fontStyle = f.italic ? 'italic' : 'normal';
      if (f.color) node.style.color = f.color;
    }

    function paintCard () {
      var c = cfg.card;
      el.card.style.padding = c.padding + 'px';
      el.card.style.backgroundColor = c.bgOpacity > 0 ? KpiCardMultiConfig.rgba(c.bgColor, c.bgOpacity / 100) : 'transparent';
      el.card.style.borderRadius = ExtCore.cardRadius(c);
      var divider = c.divider && (c.dividerLast !== false || !rowEnd); // right of each card; the row's last card only if dividerLast
      el.card.style.borderRightColor = divider ? c.dividerColor : 'transparent';
      el.card.style.borderRightWidth = divider ? '1px' : '0';
    }

    function paintHeader () {
      var ic = cfg.icon;
      var showIcon = ic.show && (ic.source === 'builtin' || ic.dataUrl);
      el.card.classList.toggle('no-icon', !showIcon);
      el.icon.style.display = showIcon ? '' : 'none';
      el.icon.innerHTML = '';

      if (showIcon) {
        if (ic.source === 'builtin') {
          var r = KpiCardMultiConfig.iconHtml(ic.builtinId, ic.color, iconTarget());
          el.icon.innerHTML = r.html;
          setIconBox(r.w, r.h);
        } else {
          var img = new Image();
          img.alt = '';
          img.onload = function () { sizeImageIcon(img); arrange(); };
          img.src = ic.dataUrl;
          el.icon.appendChild(img);
          if (img.complete) sizeImageIcon(img);
        }
      }

      var t = cfg.title;
      applyFont(el.title, t);
      el.title.textContent = ExtText.fill(t.text) || lastData.label;
      el.title.style.textAlign = t.align || 'left';
      el.title.style.display = t.show === false ? 'none' : '';

      // An empty or hidden explanation still takes up its line (when "Keep
      // space" is on), so the big numbers of cards side by side line up.
      var ex = cfg.explanation;
      var hasText = ex.show && !!String(ex.text || '').trim();
      applyFont(el.explanation, ex);
      el.explanation.style.textAlign = t.align || 'left';
      el.explanation.textContent = hasText ? ExtText.fill(ex.text) : '\u00A0';
      el.explanation.style.display = hasText || ex.reserveSpace ? '' : 'none';
      updateIconSpan();
    }

    /** Icons are 24px on their longer side: 24 wide if landscape, 24 tall if portrait. */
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

    /** Icon size from Format → Icon: px on the longer side (default 24, as in Figma). */
    function iconTarget () {
      var n = Number(cfg.icon.size);
      return isFinite(n) && n > 0 ? Math.max(8, Math.min(128, n)) : 24;
    }

    function setIconBox (w, h) {
      el.icon.style.width = w + 'px';
      el.icon.style.height = h + 'px';
      iconBoxH = h;
      updateIconSpan();
    }

    var iconBoxH = 0;

    /**
     * Figma layout (24px icon): icon centred on the title, explanation below it.
     * Once the icon is clearly taller than the title line it spans title and
     * explanation instead, so the explanation isn't pushed down.
     */
    function updateIconSpan () {
      var head = el.icon.parentNode;
      var titleH = el.title.offsetHeight || 19;
      var hasExplanation = el.explanation.style.display !== 'none';
      head.classList.toggle('icon-span', hasExplanation && iconBoxH > titleH * 1.5);
    }

    /** Value the big number shows: the latest date, or month to date (Big number tab only). */
    function bigValue (idx) {
      var p = lastData.points[idx];
      if (isNumberMtd()) return { v: mtdValue(idx, cfg.number.mtdAgg), fv: null };
      return { v: p.v, fv: p.fv };
    }

    function paintNumber (latest, idx) {
      var n = cfg.number;
      var big = bigValue(idx);
      applyFont(el.number, n);
      el.number.style.display = n.show === false ? 'none' : '';
      currentScale = isPercentFormat()
        ? (n.scale === 'percentDynamic' ? KpiCardMultiConfig.pickScale(percentValue(big.v), 'dynamic') : '')
        : KpiCardMultiConfig.pickScale(big.v, n.scale === 'workbook' ? 'dynamic' : n.scale);
      el.value.textContent = formatValue(big.v, big.fv);
      el.value.style.fontSize = n.size + 'px';

      var unitEl = n.unitPosition === 'prefix' ? el.unitPre : el.unitPost;
      var otherEl = n.unitPosition === 'prefix' ? el.unitPost : el.unitPre;
      otherEl.textContent = '';
      unitEl.textContent = n.unit || '';
      [el.unitPre, el.unitPost].forEach(function (u) { u.style.fontSize = n.unitSize + 'px'; });
    }

    /** The measure is on its tile but has no value at all (NULL): the text from Format → Big number → When empty, show. */
    function paintNoValue () {
      var n = cfg.number;
      var text = String(n.nullText == null ? '' : n.nullText).trim();
      applyFont(el.number, n);
      el.number.style.display = n.show === false ? 'none' : '';
      el.value.textContent = text || '\u00A0'; // blank still keeps the line, so cards side by side stay lined up
      el.value.style.fontSize = n.size + 'px';
      var unit = text !== '' && isFinite(Number(text)) ? n.unit || '' : '';
      el.unitPre.textContent = n.unitPosition === 'prefix' ? unit : '';
      el.unitPost.textContent = n.unitPosition === 'prefix' ? '' : unit;
      [el.unitPre, el.unitPost].forEach(function (u) { u.style.fontSize = n.unitSize + 'px'; });
      el.change.hidden = true;
      paintBottom(null);
      if (cfg.bottom.mode === 'text') el.bottomText.textContent = '\u00A0'; // keeps its line: numbers side by side stay lined up
      el.metricRow.title = lastData.nullReason || 'No value (NULL) for ' + lastData.label;
      el.bottom.title = '';
    }

    function hasChart () { return cfg.bottom.mode === 'chart' && windowed().length >= 2; }

    /** The change next to the big number, also when it's hidden (the custom text can show it). */
    function latestChange (cmp) {
      if (!lastData.points.length) return null;
      var f = changeField();
      return f ? fieldChangeAt(f, lastData.points[lastData.points.length - 1]) : cmp ? change(cmp.cur, cmp.base) : null;
    }

    /**
     * Fields for the custom text: only the rows of the card's latest date, so {Sales} is the value the
     * card is about and not the total of every date on the sheet. No Date tile: every row.
     */
    function latestModel () {
      var res = lastData.res;
      var table = lastData.table;
      var cols = res.date.map(function (c, k) { return { c: c, k: k, g: granularity(c.fieldName) }; })
        .sort(function (a, b) { return a.g - b.g || a.k - b.k; }).map(function (x) { return x.c; });
      if (!cols.length) return ExtText.buildModel(table);
      var labelOf = function (r) { return cols.map(function (c) { var cell = r[c.index]; return cell ? cell.formattedValue : undefined; }).join(' · '); };
      var pts = lastData.points;
      var label = pts.length ? pts[pts.length - 1].label : null;
      if (label === null) { // no value on any date: the latest date on the sheet
        var top = null;
        (table.data || []).forEach(function (r, i) {
          var x = { i: i, key: cols.map(function (c) { return ordinal(r[c.index]); }), r: r };
          if (x.key.every(isFinite) && (!top || compareKeys(x, top) > 0)) top = x;
        });
        if (top) label = labelOf(top.r);
      }
      res.models = res.models || {}; // the cards of a row share them
      if (!res.models[label]) {
        res.models[label] = ExtText.buildModel({ columns: table.columns, data: (table.data || []).filter(function (r) { return labelOf(r) === label; }) });
      }
      return res.models[label];
    }

    /** Custom text (Format → Bottom): fields, parameters and the card's own values, in colored parts. */
    function paintCustomText (cmp) {
      var st = cfg.bottom.customStyle;
      var pts = lastData.points;
      var ch = latestChange(cmp);
      applyFont(el.bottomText, { font: st.font, size: st.size, weight: st.weight, italic: st.italic, color: cfg.number.color });
      el.bottomText.style.textAlign = st.align || 'left';
      ExtParts.render(el.bottomText, cfg.bottom.parts, {
        model: latestModel(),
        base: cfg.number.color,
        tokens: {
          'big number': { t: [el.unitPre.textContent, el.value.textContent, el.unitPost.textContent].filter(Boolean).join(' '), n: pts.length ? bigValue(pts.length - 1).v : NaN },
          '% change': { t: ch ? ch.text : '—', n: ch && ch.amount != null ? ch.amount : NaN },
          'latest date': { t: pts.length ? pts[pts.length - 1].label : '', n: NaN },
          'card title': { t: el.title.textContent, n: NaN }
        }
      });
    }

    function paintChange (cmp) {
      var c = cfg.change;
      var f = changeField();
      var ch = c.show ? latestChange(cmp) : null;
      el.change.title = f ? f.label + (f.i < 0 ? ' is not on the Tooltip tile' : '') : cmp ? 'vs ' + cmp.baseLabel : '';
      if (!ch) { el.change.hidden = true; return; }
      applyFont(el.change, { font: c.font, size: c.size, weight: c.weight, italic: false, color: ch.color });
      el.changeArrow.innerHTML = ch.arrow === false ? '' : ARROWS[ch.dir];
      el.changeText.textContent = ch.text;
      el.change.hidden = false;
    }

    function paintBottom (cmp) {
      var b = cfg.bottom;
      var mode = b.mode;
      el.bottom.className = 'bottom is-' + mode;
      el.bottomText.style.textAlign = '';
      el.bottom.title = '';
      el.metricRow.title = '';
      shown = [];

      if (mode === 'chart') {
        var pts = windowed();
        if (pts.length < 2) {
          // Only one date (or a 1-point window): no trend to draw, so the chart
          // area collapses and the big number shows on its own. The reason
          // stays available as a hover hint on the number row.
          el.chart.innerHTML = '';
          el.bottomText.textContent = '';
          el.bottom.className = 'bottom is-none';
          el.metricRow.title = lastData.dateIssue || 'Not enough dates to draw a trend.';
        } else {
          drawChart();
        }
      } else if (mode === 'custom') {
        paintCustomText(cmp);
      } else if (mode === 'text') {
        var n = cfg.number;
        var ex = cfg.explanation;
        applyFont(el.bottomText, { font: ex.font, size: ex.size, weight: 400, italic: false, color: n.color });
        if (!cmp) {
          el.bottomText.textContent = '';
          el.bottom.title = lastData.dateIssue || 'Nothing to compare with.';
        } else {
          var diff = cmp.cur - cmp.base;
          var abs = formatValue(Math.abs(diff), null, b.textDecimals, currentScale, true);
          // "Same as previous" only when the two values are exactly equal.
          var zero = diff === 0;
          // A real but small change can round to "0.0M" in the big number's
          // scale; let it pick its own K/M/B scale instead (e.g. "40.0K").
          if (!zero && /^[0.,]+[KMB]?( pp)?$/.test(abs)) {
            abs = isPercentFormat()
              ? formatValue(Math.abs(diff), null, b.textDecimals, null, true)
              : KpiCardMultiConfig.formatScaled(Math.abs(diff), 'dynamic', b.textDecimals);
          }
          var word = comparisonWord();
          el.bottomText.textContent = zero
            ? 'Same as ' + word
            : (b.showSign ? (diff < 0 ? '-' : '+') : '') + abs + (diff < 0 ? ' less' : ' more') + ' than ' + word;
          if (b.textPill) {
            var c = cfg.change; // the pill says better / worse: the colors of the % change
            var tone = zero ? c.neutralColor : (diff > 0) === !!c.higherIsBetter ? c.positiveColor : c.negativeColor;
            var pill = ExtParts.pill(el.bottomText.textContent, tone, { base: n.color, dot: b.textPillDot });
            pill.style.fontWeight = '700';
            pill.title = el.bottomText.textContent; // the full text when the card is too narrow for it
            el.bottomText.textContent = '';
            el.bottomText.appendChild(pill);
          }
        }
      }
    }

    /**
     * Points inside the "Points shown" window, with their index in the full
     * series. With real dates the window is calendar-based at the Date level:
     * 30 on a day-level date = the latest date and the 29 days before it, so
     * gaps in the data never pull in older dates. Date parts (YEAR + MONTH as
     * numbers, "May", ...) fall back to the last N points. 0 = all.
     */
    function windowed () {
      var all = lastData.points;
      var n = Math.floor(Number(cfg.bottom.points));
      var start = 0;
      if (n > 0 && all.length) {
        if (lastData.calendar) {
          var cutoff = windowStart(all[all.length - 1].day, n, lastData.grain);
          start = all.length - 1;
          while (start > 0 && all[start - 1].day.t >= cutoff) start--;
        } else {
          start = Math.max(0, all.length - n);
        }
      }
      return all.slice(start).map(function (p, k) { return { p: p, idx: start + k }; });
    }

    /** First date (UTC ms) inside an N-unit window ending at `day`. */
    function windowStart (day, n, grain) {
      var k = n - 1;
      switch (grain) {
        case 1: return Date.UTC(day.y - k, 0, 1);              // years
        case 2: return Date.UTC(day.y, day.m - 3 * k - (day.m % 3), 1); // quarters
        case 3: return Date.UTC(day.y, day.m - k, 1);          // months
        case 4: return Date.UTC(day.y, day.m, day.d - 7 * k);  // weeks
        default: return Date.UTC(day.y, day.m, day.d - k);     // days (and finer)
      }
    }

    /** Area + line, no axes, gridlines or labels. Points are evenly spaced. */
    function drawChart () {
      var b = cfg.bottom;
      var pts = windowed();
      var w = Math.max(1, el.bottom.clientWidth);
      var h = Math.max(1, el.bottom.clientHeight);
      var sw = Math.max(0.5, Number(b.lineWidth) || 1);
      var pad = Math.max(sw, 3.5); // room for the hover dot

      var vmin = Infinity;
      var vmax = -Infinity;
      pts.forEach(function (o) { if (o.p.v < vmin) vmin = o.p.v; if (o.p.v > vmax) vmax = o.p.v; });
      var span = vmax - vmin;
      var last = pts.length - 1;

      var x = function (k) { return last === 0 ? w / 2 : k / last * w; };
      var y = function (v) { return span === 0 ? h / 2 : pad + (1 - (v - vmin) / span) * (h - 2 * pad); };

      shown = pts.map(function (o, k) { return { x: x(k), y: y(o.p.v), idx: o.idx }; });
      var xy = shown.map(function (s) { return [s.x, s.y]; });
      var line = b.lineStyle === 'smooth' ? smoothPath(xy) : straightPath(xy);
      var area = line + 'L' + x(last).toFixed(2) + ' ' + h + 'L0 ' + h + 'Z';

      var id = 'kpi-multi-grad-' + (++gradientSeq);
      var color = b.chartColor;
      var topAlpha = Math.max(0, Math.min(100, Number(b.fillOpacity))) / 100;

      el.chart.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      el.chart.innerHTML =
        '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="' + color + '" stop-opacity="' + topAlpha + '"/>' +
        '<stop offset="1" stop-color="' + color + '" stop-opacity="0"/>' +
        '</linearGradient></defs>' +
        '<path d="' + area + '" fill="url(#' + id + ')" stroke="none"/>' +
        '<path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="' + sw +
        '" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>' +
        '<circle class="hover-dot" r="3.5" cx="-10" cy="-10" fill="' + color + '" stroke="#fff" stroke-width="1.5" style="display:none"/>';
    }

    function straightPath (pts) {
      return pts.map(function (p, i) {
        return (i ? 'L' : 'M') + p[0].toFixed(2) + ' ' + p[1].toFixed(2);
      }).join('');
    }

    /**
     * Monotone cubic interpolation (Fritsch–Carlson): smooth, passes through
     * every point, never overshoots the real highs and lows.
     */
    function smoothPath (pts) {
      var n = pts.length;
      if (n < 3) return straightPath(pts);
      var dx = [];
      var slope = [];
      var i;
      for (i = 0; i < n - 1; i++) {
        dx[i] = pts[i + 1][0] - pts[i][0];
        slope[i] = dx[i] === 0 ? 0 : (pts[i + 1][1] - pts[i][1]) / dx[i];
      }
      var m = [slope[0]];
      for (i = 1; i < n - 1; i++) m[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
      m[n - 1] = slope[n - 2];
      for (i = 0; i < n - 1; i++) {
        if (slope[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
        var a = m[i] / slope[i];
        var c = m[i + 1] / slope[i];
        var s = a * a + c * c;
        if (s > 9) { var t = 3 / Math.sqrt(s); m[i] = t * a * slope[i]; m[i + 1] = t * c * slope[i]; }
      }
      var d = 'M' + pts[0][0].toFixed(2) + ' ' + pts[0][1].toFixed(2);
      for (i = 0; i < n - 1; i++) {
        var h3 = dx[i] / 3;
        d += 'C' + (pts[i][0] + h3).toFixed(2) + ' ' + (pts[i][1] + m[i] * h3).toFixed(2) + ' ' +
          (pts[i + 1][0] - h3).toFixed(2) + ' ' + (pts[i + 1][1] - m[i + 1] * h3).toFixed(2) + ' ' +
          pts[i + 1][0].toFixed(2) + ' ' + pts[i + 1][1].toFixed(2);
      }
      return d;
    }

    // ---------------------------------------------------------------------------
    // Tooltip
    // ---------------------------------------------------------------------------
    function onHover (e) {
      if (!cfg || !cfg.bottom.showTooltip || cfg.bottom.mode !== 'chart' || shown.length < 2) return;
      var box = el.bottom.getBoundingClientRect();
      var mx = e.clientX - box.left;

      // Nearest point by x.
      var best = shown[0];
      shown.forEach(function (s) { if (Math.abs(s.x - mx) < Math.abs(best.x - mx)) best = s; });

      var dot = el.chart.querySelector('.hover-dot');
      if (dot) {
        dot.setAttribute('cx', best.x);
        dot.setAttribute('cy', best.y);
        dot.style.display = '';
      }

      var all = lastData.points;
      var p = all[best.idx];
      var cmp = comparison(best.idx);
      var f = changeField();
      var ch = f ? fieldChangeAt(f, p) : cmp ? change(cmp.cur, cmp.base) : null;

      // Full numbers (no K/M/B) in the tooltip.
      var html = '';
      if (p.label) html += '<div class="tt-date">' + esc(p.label) + '</div>';
      html += '<div class="tt-value">' + esc(withUnit(formatFull(p.v))) + '</div>';
      if (isNumberMtd() || (!f && isMtd())) {
        var how = isNumberMtd() ? cfg.number.mtdAgg : cfg.change.mtdAgg;
        html += '<div class="tt-mtd">MTD ' + esc(withUnit(formatFull(mtdValue(best.idx, how)))) + '</div>';
      }
      if (f) {
        if (ch) {
          html += '<div class="tt-change" style="color:' + ch.color + '">' +
            (ch.arrow ? '<span class="tt-arrow">' + ARROWS[ch.dir] + '</span>' : '') + esc(ch.text) +
            ' <span class="tt-abs">' + esc(f.label) + '</span></div>';
        }
      } else if (ch) {
        var absDiff = withUnit(formatFull(Math.abs(ch.diff), true));
        html += '<div class="tt-change" style="color:' + ch.color + '">' +
          '<span class="tt-arrow">' + ARROWS[ch.dir] + '</span>' + esc(ch.text) +
          ' <span class="tt-abs">(' + (ch.diff < 0 ? '-' : ch.diff > 0 ? '+' : '') + esc(absDiff) + ')</span></div>' +
          '<div class="tt-note">vs ' + esc(cmp.baseLabel) + ' (' + esc(withUnit(formatFull(cmp.base))) + ')</div>';
      } else {
        html += '<div class="tt-note">' + (best.idx === 0 ? 'First date in the data' : 'No value to compare with') + '</div>';
      }

      html += detailsBlock(p);

      var tt = el.tooltip;
      tt.innerHTML = html;
      tt.style.fontFamily = KpiCardMultiConfig.fontStack(cfg.explanation.font);
      tt.style.display = 'block';

      // Place above the point, flip below if needed, keep inside the frame.
      var px = box.left + best.x;
      var py = box.top + best.y;
      var size = ExtCore.fitTooltip(tt);
      var tw = size.w;
      var th = size.h;
      var vw = document.documentElement.clientWidth;
      var vh = document.documentElement.clientHeight;
      var left = Math.min(Math.max(4, px - tw / 2), vw - tw - 4);
      var top = py - th - 10;
      if (top < 4) top = Math.min(py + 12, vh - th - 4);
      tt.style.left = left + 'px';
      tt.style.top = Math.max(4, top) + 'px';
    }

    /** Details block for a point (the Details tile measures at that date). */
    function detailsBlock (p) {
      var det = lastData && lastData.details;
      if (!det || !det.list.length || !p) return '';
      return KpiCardMultiConfig.detailsHtml(cfg.details, det.list, det.byLabel.get(p.label));
    }

    /**
     * Hover anywhere on the card: the trend line keeps its own tooltip; elsewhere (or when the
     * trend tooltip is off) the latest date's Details measures are shown next to the pointer.
     */
    function onCardHover (e) {
      if (!cfg || !lastData || !lastData.points.length || el.card.classList.contains('is-empty')) return;
      if (tableauTipOn()) {
        // Tableau's tooltip: the hovered trend-line point's date, elsewhere the latest date.
        var hp = lastData.points[clickedIndex(e)];
        var ri = hp && hp.ri != null ? hp.ri : null;
        if (ri == null) { clearTableauTip(); return; }
        if (tipOwner !== el.card || tipRow !== ri) {
          if (!ExtCore.hoverTooltip(worksheet, ri, { x: e.clientX, y: e.clientY })) { tipFallback = true; clearTableauTip(); return onCardHover(e); }
          tipOwner = el.card;
          tipRow = ri;
        }
        hideTooltip();
        return;
      }
      var chartTip = cfg.bottom.showTooltip && cfg.bottom.mode === 'chart' && shown.length >= 2;
      if (chartTip && el.bottom.contains(e.target)) { onHover(e); return; }
      var all = lastData.points;
      var p = all[all.length - 1];
      var body = cfg.details.onCard ? detailsBlock(p) : '';
      if (!body) { hideTooltip(); return; }
      var dot = el.chart.querySelector('.hover-dot');
      if (dot) dot.style.display = 'none';

      var tt = el.tooltip;
      tt.innerHTML = (p.label ? '<div class="tt-date">' + esc(p.label) + '</div>' : '') + body;
      tt.style.fontFamily = KpiCardMultiConfig.fontStack(cfg.explanation.font);
      tt.style.display = 'block';
      var size = ExtCore.fitTooltip(tt);
      var tw = size.w;
      var th = size.h;
      var vw = document.documentElement.clientWidth;
      var vh = document.documentElement.clientHeight;
      var left = e.clientX + 14;
      if (left + tw > vw - 4) left = e.clientX - tw - 14;
      var top = e.clientY + 14;
      if (top + th > vh - 4) top = e.clientY - th - 14;
      tt.style.left = Math.max(4, Math.min(left, vw - tw - 4)) + 'px';
      tt.style.top = Math.max(4, Math.min(top, vh - th - 4)) + 'px';
    }

    function tableauTipOn () {
      return !!(cfg && cfg.interaction && cfg.interaction.tableauTooltip) && !tipFallback;
    }

    /** Hides Tableau's tooltip if this card is the one showing it. */
    function clearTableauTip () {
      if (tipOwner !== el.card) return;
      tipOwner = null;
      tipRow = null;
      ExtCore.hoverTooltip(worksheet, null);
    }

    function hideTooltip () {
      if (el.tooltip) el.tooltip.style.display = 'none';
      var dot = el.chart.querySelector('.hover-dot');
      if (dot) dot.style.display = 'none';
    }

    // ---------------------------------------------------------------------------
    // Click selects in Tableau (optional): the date of a trend-line point, or the latest date
    // ---------------------------------------------------------------------------
    function selectionOn () {
      return !!(cfg && cfg.interaction && cfg.interaction.selectInTableau);
    }

    /** Index of the point a click means: the nearest trend-line point on the line, else the latest. */
    function clickedIndex (e) {
      var last = lastData.points.length - 1;
      if (cfg.bottom.mode === 'chart' && shown.length >= 2 && el.bottom.contains(e.target)) {
        var mx = e.clientX - el.bottom.getBoundingClientRect().left;
        var best = shown[0];
        shown.forEach(function (s) { if (Math.abs(s.x - mx) < Math.abs(best.x - mx)) best = s; });
        return best.idx;
      }
      return last;
    }

    function onCardClick (e) {
      if (!selectionOn() || e.detail > 1 || !lastData || !lastData.points.length) return;
      if (el.card.classList.contains('is-empty')) return;
      var names = lastData.dateFields || [];
      var p = lastData.points[clickedIndex(e)];
      if (!names.length || !p || !p.raws) return; // no Date tile: nothing to select
      if (picked === p.label) { clearPicked(); return; }
      var sel = names.map(function (n, k) { return { fieldName: n, value: [p.raws[k]] }; });
      if (ExtCore.select(worksheet, sel, 'KPI Card Multi')) { picked = p.label; repaintPicked(); }
    }

    /** Pointer cursor and a thin outline while a date is selected. */
    function paintPicked () {
      var on = selectionOn();
      el.card.style.cursor = on ? 'pointer' : '';
      el.card.style.setProperty('--picked-color', (cfg && cfg.bottom.chartColor) || '#ED8095');
      el.card.classList.toggle('is-picked', on && picked !== null);
    }

    // ---------------------------------------------------------------------------
    // Layout — runs on paint and on resize
    // ---------------------------------------------------------------------------
    var layoutQueued = false;

    /** Number right under the title (Format → Big number → Position) instead of in the middle of the free space. */
    function atTop () { return cfg.number.position === 'top' || customSpace(); }

    /** Position = custom: the spaces above and below the number are set by hand (px, may be negative). */
    function customSpace () { return cfg.number.position === 'custom'; }

    var spaceScale = 1; // the spaces shrink with the text on a low zone

    function spaceAbove () { return customSpace() ? (Number(cfg.number.spaceAbove) || 0) * spaceScale : atTop() ? 4 : 0; }

    function spaceBelow () { return customSpace() && cfg.bottom.mode !== 'none' ? (Number(cfg.number.spaceBelow) || 0) * spaceScale : 0; }

    function applySpaces () {
      var m = el.metricRow.parentNode;
      m.style.marginTop = spaceAbove() + 'px';
      m.style.marginBottom = spaceBelow() + 'px';
    }

    function hasExplanation () { return cfg.explanation.show && !!String(cfg.explanation.text || '').trim(); }

    /** Everything back to the settings (the zone may have grown again), then shrunk to the card's width. */
    function resetSizes () {
      var n = cfg.number;
      var c = cfg.change;
      var ex = cfg.explanation;
      var pad = Number(cfg.card.padding) || 0;
      el.card.style.paddingTop = el.card.style.paddingBottom = pad + 'px';
      el.card.classList.toggle('num-top', atTop());
      el.card.classList.toggle('bottom-follows', customSpace() || (atTop() && hasBottomText()));
      spaceScale = 1;
      applySpaces();
      el.icon.parentNode.style.minHeight = '';
      el.icon.style.zoom = '';
      el.title.style.fontSize = cfg.title.size + 'px';
      el.explanation.style.fontSize = ex.size + 'px';
      el.bottomText.style.fontSize = (cfg.bottom.mode === 'custom' ? cfg.bottom.customStyle.size : ex.size) + 'px';
      el.number.style.fontSize = n.size + 'px';
      el.value.style.fontSize = n.size + 'px';
      el.unitPre.style.fontSize = el.unitPost.style.fontSize = n.unitSize + 'px';
      el.change.style.fontSize = c.size + 'px';
      // "Keep space when empty" would push the number away from the title again, so not with Position = top.
      showBlankLine(!atTop());

      // Shrink the number row if it would overflow the card width.
      if (n.shrinkToFit) {
        var avail = el.metricRow.clientWidth;
        var numW = cfg.number.show === false ? 0 : el.number.scrollWidth;
        var need = numW + (el.change.hidden ? 0 : 10 + el.change.scrollWidth);
        if (avail > 0 && need > avail) {
          var k = Math.max(0.35, avail / need * 0.98);
          el.value.style.fontSize = (n.size * k) + 'px';
          el.unitPre.style.fontSize = el.unitPost.style.fontSize = (n.unitSize * k) + 'px';
          el.change.style.fontSize = Math.max(9, c.size * k) + 'px';
        }
      }
      var nodes = [el.title, el.explanation, el.bottomText, el.number, el.value, el.unitPre, el.unitPost, el.change];
      fitNodes = nodes.map(function (x) { return { x: x, size: parseFloat(x.style.fontSize) }; });
    }

    var fitNodes = [];

    /** The explanation line: always there with a text, blank only when kept free and `on`. */
    function showBlankLine (on) {
      el.explanation.style.display = hasExplanation() || (on && cfg.explanation.reserveSpace) ? '' : 'none';
      updateIconSpan();
    }

    function scaleText (f) {
      fitNodes.forEach(function (o) { o.x.style.fontSize = (o.size * f) + 'px'; });
      el.icon.style.zoom = f === 1 ? '' : String(f);
      spaceScale = f;
      applySpaces();
      updateIconSpan();
    }

    /** The bottom shows a text (change text or custom text), not a trend line. */
    function hasBottomText () { return cfg.bottom.mode === 'text' || cfg.bottom.mode === 'custom'; }

    /** Height of the text below the title block (without the bottom text, see footHeight). */
    function restHeight () {
      return el.metricRow.offsetHeight + spaceAbove() + (hasBottomText() ? spaceBelow() : 0);
    }

    /** Second half of the layout, once the row's height is settled (fitRow): the trend line. */
    function finishLayout (tight) {
      // Chart height as a share of the card (Figma: 108 of 245 px), but never
      // so tall that it runs into the number row on small zones.
      if (cfg.bottom.mode === 'chart') {
        var cs = getComputedStyle(el.card);
        var inner = el.card.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        var used = el.card.querySelector('.head').offsetHeight + el.metricRow.offsetHeight + (customSpace() ? spaceAbove() + spaceBelow() : 6);
        var want = Math.round(el.card.clientHeight * cfg.bottom.heightPct / 100);
        el.bottom.style.height = (tight ? 0 : Math.max(0, Math.min(want, inner - used))) + 'px';
      } else {
        el.bottom.style.height = '';
      }

      // Redraw the chart at its new pixel size (once per frame).
      if (cfg.bottom.mode === 'chart' && lastData && lastData.points.length >= 2 && !layoutQueued) {
        layoutQueued = true;
        requestAnimationFrame(function () {
          layoutQueued = false;
          if (windowed().length >= 2) drawChart();
        });
      }
    }

    function showEmpty (html) {
      el.card.classList.add('is-empty');
      hideTooltip();
      el.hint.innerHTML = html;
    }

    return {
      update: function (c, data) { cfg = c; lastData = data; if (!tableauTipOn()) clearTableauTip(); paint(); },
      ready: function () { return !!cfg && !el.card.classList.contains('is-empty'); },
      height: function () { return el.card.clientHeight; },
      headHeight: function () { return el.icon.parentNode.offsetHeight; },
      setHead: function (px) { el.icon.parentNode.style.minHeight = px ? px + 'px' : ''; },
      footHeight: function () { return hasBottomText() ? el.bottomText.offsetHeight : 0; },
      setFoot: function (px) { el.bottomText.style.minHeight = px ? px + 'px' : ''; },
      setPadding: function (px) { el.card.style.paddingTop = el.card.style.paddingBottom = px + 'px'; },
      hasChart: hasChart,
      keepChartSpace: function (on) { if (cfg.bottom.mode === 'chart' && !hasChart()) el.bottom.className = 'bottom ' + (on ? 'is-chart' : 'is-none'); },
      resetSizes: resetSizes,
      showBlankLine: showBlankLine,
      scaleText: scaleText,
      restHeight: restHeight,
      finishLayout: finishLayout,
      paintPicked: function () { paintPicked(); },
      setRowEnd: function (v) {
        if (rowEnd === v) return;
        rowEnd = v;
        if (cfg) paintCard();
      }
    };
  }

  window.KpiCardMulti = { init: init, _ordinal: ordinal, _toDay: toDay };
})();
