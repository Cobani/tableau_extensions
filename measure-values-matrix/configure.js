'use strict';

/**
 * Format dialog for the Measure Values Matrix extension ("Format Extension" on the
 * Marks card, or the matrix's right-click menu).
 *
 * Every change is saved straight away (debounced), so the matrix behind the
 * dialog updates live. Cancel restores what was stored on open.
 * The matrix passes its measures (names, aggregation, a formatted sample) and the
 * Rows / Columns levels as the dialog payload, because a dialog can't read the worksheet.
 *
 * New here: the Measure groups tab (an outline editor of groups of measures, groups of
 * groups) and Expand & collapse. Icon, Title & text, Numbers, Card and Presets are the
 * Bar Chart's (Icon and Title & text come from KPI Card; Card from Waterfall).
 */
(function () {
  var cfg = null;
  var original = null;
  var saveTimer = null;
  var hist = null; // undo / redo steps (shared/dialog.js)
  var activeTab = 'groups';
  var shapeIndex = null;
  var info = { measures: [], rows: [], cols: [], hasMN: false, long: false, focus: null, members: {}, memberMore: {} };



  // Controls shared by every Format dialog: shared/dialog.js.
  const kit = ExtDialog.kit({
    get: get,
    set: set,
    fonts: Mv.FONTS,
    textNullAsEmpty: true,
    selectFirstIfMissing: true
  });
  const h = ExtDialog.h, P = ExtDialog.P, group = ExtDialog.group, help = ExtDialog.help,
    escapeHtml = ExtDialog.escapeHtml, blobToIconDataUrl = ExtDialog.blobToIconDataUrl,
    setStatus = ExtDialog.setStatus, baseUrl = ExtDialog.baseUrl, copyText = ExtDialog.copyText,
    download = ExtDialog.download, getAt = ExtDialog.getAt, setAt = ExtDialog.setAt, delAt = ExtDialog.delAt;
  const row = kit.row, textRow = kit.textRow, numberRow = kit.numberRow, rangeRow = kit.rangeRow,
    checkboxRow = kit.checkboxRow, selectRow = kit.selectRow, segRow = kit.segRow, colorRow = kit.colorRow,
    unitRow = kit.unitRow, fontFamilyRow = kit.fontFamilyRow, fontRows = kit.fontRows;
  var TABS = [
    { id: 'icon', label: 'Icon', build: buildIconTab, keys: ['icon'] },
    { id: 'text', label: 'Title & text', build: buildTextTab, keys: ['title', 'explanation'] },
    { id: 'layout', label: 'Layout', build: buildLayoutTab, keys: ['layout'] },
    { id: 'groups', label: 'Measure groups', build: buildGroupsTab, keys: ['groups'] },
    { id: 'rowgroups', label: 'Row groups', build: buildRowGroupsTab, keys: [] }, // "Remove all groups" there; Reset tab would also clear the other axis
    { id: 'colgroups', label: 'Column groups', build: buildColGroupsTab, keys: [] },
    { id: 'measures', label: 'Measures', build: buildMeasuresTab, keys: ['measures'] },
    { id: 'expand', label: 'Expand & collapse', build: buildExpandTab, keys: ['expand'] },
    { id: 'cells', label: 'Cells', build: buildCellsTab, keys: ['cells'] },
    { id: 'colors', label: 'Colors', build: buildColorsTab, keys: ['colors'] },
    { id: 'headers', label: 'Headers', build: buildHeadersTab, keys: ['headers'] },
    { id: 'totals', label: 'Totals', build: buildTotalsTab, keys: ['totals'] },
    { id: 'sort', label: 'Sort', build: buildSortTab, keys: ['sort'] },
    { id: 'tooltip', label: 'Tooltip & actions', build: buildTooltipTab, keys: ['tooltip', 'interaction'] },
    { id: 'export', label: 'Export', build: buildExportTab, keys: ['export'] },
    { id: 'numbers', label: 'Numbers', build: buildNumbersTab, keys: ['numbers', 'format'] },
    { id: 'card', label: 'Card', build: buildCardTab, keys: ['card', 'data'] },
    { id: 'presets', label: 'Presets', build: buildPresetsTab, keys: [] }
  ];


  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  function init () {
    return tableau.extensions.initializeDialogAsync().then(function (payload) {
      ExtText.readPayload(payload); // fields and parameters for the title / explanation
      try {
        var p = JSON.parse(payload || '{}');
        Object.keys(info).forEach(function (k) { if (p[k] != null) info[k] = p[k]; });
      } catch (e) { /* opened without payload */ }

      cfg = Mv.read();
      original = Mv.clone(cfg);

      if (info.focus && info.focus.tab) activeTab = info.focus.tab;

      buildTabs();
      hist = ExtDialog.history({
        snapshot: function () { return JSON.stringify(cfg); },
        restore: function (json) { cfg = JSON.parse(json); changed(); buildTabs(); }
      });
      ExtDialog.footerTools({ history: hist, footer: document.querySelector('.footer') });
      ExtDialog.search({
        tabs: document.getElementById('tabs'),
        container: document.getElementById('panels'),
        getTabs: function () { return TABS; },
        openTab: function (id) { activeTab = id; buildTabs(); }
      });
      document.getElementById('cancel').addEventListener('click', function () {
        cfg = original;
        flush().then(close);
      });
      document.getElementById('done').addEventListener('click', function () { flush().then(close); });
      document.getElementById('reset-tab').addEventListener('click', resetTab);
    }).catch(function (err) {
      console.error('Measure Values Matrix dialog failed to initialize:', err);
    });
  }

  function buildTabs () {
    var nav = document.getElementById('tabs');
    var panels = document.getElementById('panels');
    var scroll = panels.scrollTop;
    nav.innerHTML = '';
    panels.innerHTML = '';

    TABS.forEach(function (tab) {
      var b = h('button', { className: 'tab', type: 'button', role: 'tab', textContent: tab.label });
      b.setAttribute('aria-selected', String(tab.id === activeTab));
      b.addEventListener('click', function () { activeTab = tab.id; panels.scrollTop = 0; buildTabs(); });
      nav.appendChild(b);

      var panel = h('section', { className: 'panel', role: 'tabpanel' });
      panel.hidden = tab.id !== activeTab;
      if (!panel.hidden) tab.build(panel);
      panels.appendChild(panel);
    });
    panels.scrollTop = scroll;
  }

  function rebuild () { buildTabs(); }

  function resetTab () {
    var tab = TABS.find(function (t) { return t.id === activeTab; });
    tab.keys.forEach(function (k) {
      var path = k.split('.');
      var def = path.reduce(function (o, x) { return o == null ? undefined : o[x]; }, Mv.DEFAULTS);
      var last = path.pop();
      var tgt = path.reduce(function (o, x) { return o[x]; }, cfg);
      tgt[last] = Mv.clone(def);
    });
    changed();
    buildTabs();
  }

  // ---------------------------------------------------------------------------
  // Number format editor (KPI Card "Big number" options + Waterfall signs)
  // ---------------------------------------------------------------------------
  function fmtRows (g, base, opts) {
    opts = opts || {};
    var fmtRow = selectRow('Number format', P(base, 'scale'), [
      ['dynamic', 'Dynamic (K / M / B)'], ['K', 'Thousands (K)'], ['M', 'Millions (M)'],
      ['B', 'Billions (B)'], ['none', 'Full number'],
      ['percent', 'Percentage (%)'], ['percentDynamic', 'Percentage, dynamic (K / M / B %)'],
      ['workbook', 'Workbook format']
    ]);
    fmtRow.querySelector('select').addEventListener('change', rebuild);
    g.appendChild(fmtRow);
    var scale = get(P(base, 'scale'));
    if (scale === 'percent' || scale === 'percentDynamic') {
      g.appendChild(checkboxRow('Value is a 0–1 ratio', P(base, 'pctFromRatio')));
      g.appendChild(help('On: 0.4523 → 45.23%. Off: 45.23 → 45.23%.'));
    }
    if (scale === 'workbook') g.appendChild(help('Uses Tableau’s format when a cell is a single value; totals fall back to Dynamic.'));
    g.appendChild(numberRow('Decimal places', P(base, 'decimals'), 0, 6, 1));
    g.appendChild(checkboxRow('Thousands separator', P(base, 'thousands')));
    g.appendChild(unitRow('Unit', P(base, 'unit'), 'e.g. SAR, M, %'));
    g.appendChild(selectRow('Unit position', P(base, 'unitPosition'), [['suffix', 'After number'], ['prefix', 'Before number']]));
    g.appendChild(checkboxRow('Space before / after unit', P(base, 'unitSpace')));
    if (!opts.noSign) g.appendChild(checkboxRow('“+” on positive values', P(base, 'plusSign')));
    g.appendChild(selectRow('Negative numbers', P(base, 'negStyle'), [['minus', '−201.4'], ['hyphen', '-201.4'], ['paren', '(201.4)']]));
    var sample = h('div', { className: 'sample' });
    var upd = function () {
      var f = get(base);
      sample.textContent = 'Preview: ' + Mv.formatNumber(1284500, f, { signed: true }) + '   ' + Mv.formatNumber(262.1, f, { signed: true }) +
        '   ' + Mv.formatNumber(-45200, f, { signed: true }) + '   ' + Mv.formatNumber(0.4523, f, { signed: true });
    };
    upd();
    g.addEventListener('input', upd);
    g.addEventListener('change', upd);
    g.appendChild(sample);
  }


  function labelOf (list, v) { var x = list.find(function (o) { return o[0] === v; }); return x ? x[1] : v; }

  function note (g, html) { var n = h('p', { className: 'note' }); n.innerHTML = html; g.appendChild(n); return n; }

  function tabLink (n, tab) {
    Array.prototype.forEach.call(n.querySelectorAll('a[data-tab]'), function (a) {
      a.addEventListener('click', function (e) { e.preventDefault(); activeTab = a.getAttribute('data-tab'); buildTabs(); });
    });
    return n;
  }

  /** Font rows plus capitals / letter spacing (header and total label styles). */
  function textStyleRows (g, base) {
    fontRows(g, base);
    g.appendChild(checkboxRow('Capitals', P(base, 'upper')));
    g.appendChild(numberRow('Letter spacing', P(base, 'letterSpacing'), 0, 40, 1));
  }


  // ---------------------------------------------------------------------------
  // Helpers for the measure lists (the chart sends them in the payload)
  // ---------------------------------------------------------------------------
  function measureKeys () { return info.measures.map(function (m) { return m.key; }); }
  function measureInfo (k) { return info.measures.find(function (m) { return m.key === k; }) || null; }
  function measureLabel (k) {
    var s = cfg.measures && cfg.measures[k];
    var m = measureInfo(k);
    return (s && s.label) || (m ? m.label : k);
  }
  function noData (g) {
    if (info.measures.length) return false;
    note(g, 'Open Format Extension from the worksheet (with measures on <b>Measure Values</b>) to see its measures here.');
    return true;
  }

  // ---------------------------------------------------------------------------
  // Layout tab
  // ---------------------------------------------------------------------------
  function buildLayoutTab (p) {
    var g0 = group(p, 'From the Marks card');
    var shelf = function (label, list) {
      var r = row(label);
      var box = h('div', { className: 'pills' });
      if (!list.length) box.appendChild(h('span', { className: 'help', textContent: 'Empty' }));
      list.forEach(function (n) { box.appendChild(h('span', { className: 'pillx' + (n === 'Measure Names' ? ' mn' : ''), textContent: n })); });
      r.appendChild(box);
      return r;
    };
    g0.appendChild(shelf('Rows', info.rows));
    g0.appendChild(shelf('Columns', info.cols));
    g0.appendChild(help('Move pills in Tableau to change this. Dimensions next to each other on one tile form a hierarchy (outer → inner) that can be expanded and collapsed.'));
    g0.appendChild(checkboxRow('Transpose', 'layout.transpose'));
    g0.appendChild(help('Swaps rows and columns without moving pills.'));
    if (!info.hasMN) {
      var gm = group(p, 'Measures (Measure Names is not on Rows or Columns)');
      gm.appendChild(segRow('Show measures on', 'layout.measuresOn', [['columns', 'Columns'], ['rows', 'Rows']]));
      gm.appendChild(segRow('Position', 'layout.measuresPos', [['inner', 'Inside the dimensions'], ['outer', 'Outside']]));
      gm.appendChild(help('Put Measure Names on Rows or Columns in Tableau to place them exactly.'));
    }
    var g1 = group(p, 'Row headers');
    g1.appendChild(segRow('Style', 'layout.rowHeaders', [['stepped', 'Stepped (indented)'], ['tabular', 'Tabular (a column per level)']], rebuild));
    if (cfg.layout.rowHeaders === 'stepped') g1.appendChild(numberRow('Indent per level (px)', 'layout.indent', 0, 60, 1));
    var g2 = group(p, 'Size');
    g2.appendChild(segRow('Column width', 'layout.colWidth', [['auto', 'By content'], ['fit', 'Fill the width'], ['fixed', 'Fixed']], rebuild));
    if (cfg.layout.colWidth === 'fixed') g2.appendChild(numberRow('Column width (px)', 'layout.colPx', 30, 400, 1));
    else g2.appendChild(numberRow('Narrowest column (px)', 'layout.minColPx', 20, 300, 1));
    g2.appendChild(segRow('Row height', 'layout.rowHeight', [['auto', 'By content'], ['fixed', 'Fixed']], rebuild));
    if (cfg.layout.rowHeight === 'fixed') g2.appendChild(numberRow('Row height (px)', 'layout.rowPx', 14, 120, 1));
    var g3 = group(p, 'Rows');
    g3.appendChild(checkboxRow('Freeze headers', 'layout.freeze'));
    g3.appendChild(help('Row and column headers stay in view while the matrix scrolls.'));
    g3.appendChild(checkboxRow('Banding', 'layout.banding', rebuild));
    if (cfg.layout.banding) g3.appendChild(colorRow('Band colour', 'layout.bandColor'));
    g3.appendChild(checkboxRow('Hide empty rows', 'layout.hideEmptyRows'));
    g3.appendChild(checkboxRow('Hide empty columns', 'layout.hideEmptyCols'));
  }

  // ---------------------------------------------------------------------------
  // Outlines: Measure groups, Row groups and Column groups tabs share one editor
  // ---------------------------------------------------------------------------
  var gUi = { sel: -1, checked: {} }; // Measure groups tab
  var mgUi = { rows: { dim: '', sel: -1, checked: {} }, cols: { dim: '', sel: -1, checked: {} } }; // Row / Column groups

  function treeItems () { return Mv.normalizeTree(cfg.groups.tree, measureKeys()); }
  function storeTree (items) { cfg.groups.tree = items; changed(); }
  function saveTree (items) { storeTree(Mv.normalizeTree(items, measureKeys()).items); rebuild(); }

  function subEnd (it, i) { var j = i + 1; while (j < it.length && it[j].depth > it[i].depth) j++; return j; }
  function prevSib (it, i) { var d = it[i].depth; for (var k = i - 1; k >= 0; k--) { if (it[k].depth === d) return k; if (it[k].depth < d) return -1; } return -1; }
  function parentOf (it, i) { var d = it[i].depth; for (var k = i - 1; k >= 0; k--) if (it[k].depth < d) return k; return -1; }
  function leavesOf (it, i) { var o = []; for (var j = i + 1; j < subEnd(it, i); j++) if (it[j].t === 'm') o.push(it[j].key); return o; }

  var OPS = {
    up: function (it, i) { var k = prevSib(it, i); if (k < 0) return i; var b = it.splice(i, subEnd(it, i) - i); it.splice.apply(it, [k, 0].concat(b)); return k; },
    down: function (it, i) { var e = subEnd(it, i); if (e >= it.length || it[e].depth !== it[i].depth) return i; var n = subEnd(it, e) - e; OPS.up(it, e); return i + n; },
    'in': function (it, i) { var k = prevSib(it, i); if (k < 0 || it[k].t !== 'g') return i; for (var j = i; j < subEnd(it, i); j++) it[j].depth++; return i; },
    out: function (it, i) {
      var p = parentOf(it, i); if (p < 0) return i;
      var b = it.splice(i, subEnd(it, i) - i);
      b.forEach(function (x) { x.depth--; });
      var at = subEnd(it, p);
      it.splice.apply(it, [at, 0].concat(b));
      return at;
    },
    del: function (it, i) { var e = subEnd(it, i); for (var j = i + 1; j < e; j++) it[j].depth--; it.splice(i, 1); return -1; }
  };

  function newGroup (depth, show) {
    var g = Mv.clone(Mv.GROUP);
    g.id = 'g' + Date.now().toString(36) + Math.floor(Math.random() * 1000);
    g.depth = depth || 0;
    if (show) g.show = show;
    return g;
  }

  /** What a group shows when collapsed; a measure that left the group falls back to its first one (as the matrix does). */
  function showText (g, leaves) {
    if (g.show === 'none') return 'Nothing';
    if (/^agg:/.test(g.show)) { var a = g.show.slice(4); return (labelOf(Mv.GROUP_AGGS, a)) + ' of measures'; }
    if (leaves && leaves.indexOf(g.show) < 0) return leaves.length ? measureLabel(leaves[0]) : 'Nothing';
    return measureLabel(g.show);
  }

  function mixedUnits (it, i) {
    var g = it[i];
    if (!/^agg:/.test(g.show) || g.show === 'agg:count') return false;
    var s = {};
    leavesOf(it, i).forEach(function (k) { var m = measureInfo(k); if (m) s[m.sample.replace(/[\d.,\s−-]/g, '') || '#'] = 1; });
    return Object.keys(s).length > 1;
  }

  /** "Revenue - Fees", "Revenue: Interest" → group Revenue (top-level items only). */
  function groupByPrefix (it, label) {
    var SEP = /\s*(?:-|–|:|\|)\s*/;
    var top = it.filter(function (x) { return x.t === 'm' && x.depth === 0; });
    var by = {};
    top.forEach(function (x) {
      var parts = String(label(x.key)).split(SEP);
      if (parts.length > 1 && parts[0]) (by[parts[0]] = by[parts[0]] || []).push(x);
    });
    var out = it.slice();
    Object.keys(by).forEach(function (pre) {
      var list = by[pre];
      if (list.length < 2) return;
      out = out.filter(function (x) { return list.indexOf(x) < 0; });
      var g = newGroup(0);
      g.name = pre;
      list.forEach(function (x) { x.depth = 1; });
      out.splice.apply(out, [out.length, 0, g].concat(list));
    });
    return out;
  }

  /** The dragged item with everything under it, or — dragging a ticked item while more are ticked — all ticked items. */
  function dragBlock (it, i, ui) {
    var x = it[i];
    if (x.t === 'm' && ui.checked[x.key] && Object.keys(ui.checked).length > 1) {
      return it.filter(function (y) { return y.t === 'm' && ui.checked[y.key]; });
    }
    return it.slice(i, subEnd(it, i));
  }

  /** After a drag, the click that ends it must not also select or toggle what is under the mouse. */
  function swallowClick () {
    var kill = function (e) { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', kill, true);
    setTimeout(function () { window.removeEventListener('click', kill, true); }, 0);
  }

  /**
   * Live sorting: the dragged rows follow the mouse and the other rows move out of the way as it
   * passes their middle (like a sortable list). Dragging right / left while moving puts the item
   * one level deeper (into the group above) / higher, within what the outline allows
   * (Mv.depthRange). The list scrolls when the mouse nears its top or bottom. Esc cancels.
   */
  function liveSort (ol, it, ui, save) {
    ol.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || !e.target.closest) return;
      if (e.target.closest('button, input, select, textarea, a')) return;
      var row = e.target.closest('.orow');
      if (!row || row.parentNode !== ol) return;
      var i = Number(row.getAttribute('data-i'));
      var sx = e.clientX; var sy = e.clientY;
      var d = null;
      if (e.target.closest('.grip')) e.preventDefault();
      var onMove = function (ev) {
        if (!d) {
          if (Math.abs(ev.clientX - sx) < 5 && Math.abs(ev.clientY - sy) < 5) return;
          d = startDrag(ol, it, i, ui, sx, sy);
        }
        ev.preventDefault();
        d.move(ev);
      };
      var stop = function (cancel) {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onCancel);
        document.removeEventListener('keydown', onKey);
        if (!d) return;
        var res = d.end(cancel);
        d = null;
        swallowClick();
        if (res) save(res); else rebuild();
      };
      var onUp = function () { stop(false); };
      var onCancel = function () { stop(true); };
      var onKey = function (ev) { if (ev.key === 'Escape') { ev.preventDefault(); stop(true); } };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
      document.addEventListener('keydown', onKey);
    });
  }

  function startDrag (ol, it, i, ui, sx, sy) {
    var block = dragBlock(it, i, ui);
    var rows = Array.prototype.slice.call(ol.querySelectorAll(':scope > .orow'));
    var rowOf = function (x) { return rows[it.indexOf(x)]; };
    var rest = it.filter(function (x) { return block.indexOf(x) < 0; });
    var restRows = rest.map(rowOf);
    var blockRows = block.map(rowOf);
    var grabbed = rows[i];
    var offInRow = sy - grabbed.getBoundingClientRect().top;
    var at = it.slice(0, it.indexOf(block[0])).filter(function (x) { return block.indexOf(x) < 0; }).length;
    var holder = h('div', { className: 'drag-holder' });
    ol.insertBefore(holder, blockRows[0]);
    blockRows.forEach(function (r) { holder.appendChild(r); });
    ol.classList.add('sorting');
    var grab = grabbed.getBoundingClientRect().top - holder.getBoundingClientRect().top + offInRow;
    var base = block[0].depth;
    var flat = Mv.isFlatBlock(block);
    var depth = base;
    var paintDepth = function (dp) {
      blockRows.forEach(function (r, k) { r.style.paddingLeft = (6 + (flat ? dp : block[k].depth - base + dp) * 20) + 'px'; });
    };
    if (flat) paintDepth(depth);
    var panels = document.getElementById('panels');
    var last = { clientX: sx, clientY: sy };
    var place = function () {
      var y = last.clientY - ol.getBoundingClientRect().top;
      var n = 0;
      restRows.forEach(function (r) { if (r.offsetTop + r.offsetHeight / 2 < y) n++; });
      if (n !== at) {
        at = n;
        if (at < restRows.length) ol.insertBefore(holder, restRows[at]); else ol.appendChild(holder);
      }
      var rg = Mv.depthRange(rest, at, block);
      var dp = Math.max(rg.min, Math.min(rg.max, base + Math.round((last.clientX - sx) / 20)));
      if (dp !== depth) { depth = dp; paintDepth(dp); }
      holder.style.transform = 'translateY(' + Math.round(y - grab - holder.offsetTop) + 'px)';
    };
    var timer = null;
    var tick = function () {
      if (panels) {
        var pr = panels.getBoundingClientRect();
        var dy = last.clientY < pr.top + 36 ? -12 : last.clientY > pr.bottom - 36 ? 12 : 0;
        if (dy) { var before = panels.scrollTop; panels.scrollTop += dy; if (panels.scrollTop !== before) place(); }
      }
      timer = requestAnimationFrame(tick);
    };
    timer = requestAnimationFrame(tick);
    return {
      move: function (e) { last = e; place(); },
      end: function (cancel) {
        cancelAnimationFrame(timer);
        ol.classList.remove('sorting');
        if (cancel) return null;
        var next = Mv.outlineInsert(rest, at, block, depth);
        if (block[0].t === 'g') ui.sel = next.findIndex(function (y) { return y.t === 'g' && y.id === block[0].id; });
        if (flat) ui.checked = {};
        return next;
      }
    };
  }

  /**
   * One outline editor. o: { items, missing, ui: { sel, checked }, label(key), sub(key) → text,
   * eye (items can be hidden), badges(group, i, items) → [nodes], save(items) (store + redraw),
   * store(items) (store only), card(parent, items, i, store), what ('measures' | 'members') }.
   */
  function outlineEditor (g, o) {
    var it = o.items;
    var ui = o.ui;
    if (ui.sel >= it.length || (ui.sel >= 0 && it[ui.sel].t !== 'g')) ui.sel = -1;
    if (ui.sel < 0) ui.sel = it.findIndex(function (x) { return x.t === 'g'; });
    var ol = h('div', { className: 'ol' });
    it.forEach(function (x, i) {
      var r = h('div', { className: 'orow' + (x.t === 'g' ? ' g' : '') + (i === ui.sel ? ' sel' : '') + (x.t === 'm' && !x.show ? ' hid' : '') });
      r.style.paddingLeft = (6 + x.depth * 20) + 'px';
      r.setAttribute('data-i', String(i));
      var nm = h('span', { className: 'nm' });
      if (x.t === 'g') {
        nm.innerHTML = '<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4.5v8h13v-7h-6.5l-1.5-1.5h-5z" fill="#fff1ee" stroke="#eb644c"/></svg>';
        nm.appendChild(h('span', { className: 'gname', textContent: x.name || 'Group' }));
        (o.badges ? o.badges(x, i, it) : []).forEach(function (b) { nm.appendChild(b); });
        nm.addEventListener('click', function () { ui.sel = i; rebuild(); });
      } else {
        var ck = h('input', { type: 'checkbox', title: 'Tick to drag together, or to group with “Group ticked”' });
        ck.checked = !!ui.checked[x.key];
        ck.addEventListener('change', function () { if (ck.checked) ui.checked[x.key] = true; else delete ui.checked[x.key]; });
        nm.appendChild(ck);
        if (o.eye) {
          var eye = h('button', { type: 'button', className: 'eye', title: x.show ? 'Hide' : 'Show', textContent: x.show ? '◉' : '◌' });
          eye.addEventListener('click', function () { x.show = !x.show; o.save(it); });
          nm.appendChild(eye);
        }
        nm.appendChild(h('span', { className: 'mn', textContent: o.label(x.key) }));
        var sub = o.sub ? o.sub(x.key) : '';
        if (sub) nm.appendChild(h('span', { className: 'src', textContent: sub }));
        if (o.missing.indexOf(x.key) >= 0) nm.appendChild(h('span', { className: 'badge', textContent: 'not in the data' }));
      }
      var ps = prevSib(it, i); var e = subEnd(it, i);
      var btn = function (op, title, on, txt) {
        var b = h('button', { type: 'button', className: 'mini', title: title, textContent: txt });
        b.disabled = !on;
        b.addEventListener('click', function () {
          var at = OPS[op](it, i);
          if (x.t === 'g') ui.sel = at;
          o.save(it);
        });
        return b;
      };
      var bs = h('span', { className: 'inline obtns' }, [
        btn('up', 'Move up', ps >= 0, '▲'),
        btn('down', 'Move down', e < it.length && it[e].depth === x.depth, '▼'),
        btn('out', 'Out of the group', x.depth > 0, '◀'),
        btn('in', 'Into the group above', ps >= 0 && it[ps].t === 'g', '▶')
      ]);
      if (x.t === 'g') bs.appendChild(btn('del', 'Delete the group (keeps what is in it)', true, '✕'));
      else if (o.missing.indexOf(x.key) >= 0) {
        var rm = h('button', { type: 'button', className: 'mini', title: 'Forget it', textContent: '✕' });
        rm.addEventListener('click', function () { it.splice(i, 1); o.save(it); });
        bs.appendChild(rm);
      } else bs.appendChild(h('span', { className: 'mini-gap' }));
      r.append(h('span', { className: 'grip', textContent: '⋮⋮', title: 'Drag to move' }), nm, bs);
      ol.appendChild(r);
    });
    liveSort(ol, it, ui, o.save);
    g.appendChild(ol);

    var tb = h('div', { className: 'inline preset-btns tb' });
    var bAdd = h('button', { type: 'button', className: 'btn btn--small', textContent: '+ Group' });
    bAdd.addEventListener('click', function () { it.push(newGroup(0)); ui.sel = it.length - 1; o.save(it); });
    var bSel = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Group ticked' });
    bSel.title = 'Puts the ticked ' + o.what + ' into a new group';
    bSel.addEventListener('click', function () {
      if (!Object.keys(ui.checked).length) { setStatus('Tick the ' + o.what + ' to group first.'); return; }
      var isPicked = function (x) { return x.t === 'm' && ui.checked[x.key]; };
      var first = it.findIndex(isPicked);
      if (first < 0) return;
      var d = it[first].depth;
      var picked = it.filter(isPicked);
      var before = it.slice(0, first).filter(function (x) { return !isPicked(x); }).length;
      var rest = it.filter(function (x) { return !isPicked(x); });
      picked.forEach(function (x) { x.depth = d + 1; });
      rest.splice.apply(rest, [before, 0, newGroup(d)].concat(picked));
      ui.checked = {};
      ui.sel = before;
      o.save(rest);
    });
    var bPre = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Group by name prefix' });
    bPre.title = 'Names like “Revenue - Fees” and “Revenue - Interest” go into a group “Revenue”.';
    bPre.addEventListener('click', function () { o.save(groupByPrefix(it, o.label)); });
    var bFlat = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Remove all groups' });
    bFlat.addEventListener('click', function () {
      if (!bFlat.dataset.sure) { bFlat.dataset.sure = '1'; bFlat.textContent = 'Sure?'; setTimeout(function () { delete bFlat.dataset.sure; bFlat.textContent = 'Remove all groups'; }, 2500); return; }
      o.save(it.filter(function (x) { return x.t === 'm'; }).map(function (x) { x.depth = 0; return x; }));
    });
    tb.append(bAdd, bSel, bPre, bFlat);
    g.appendChild(tb);
    if (ui.sel >= 0 && o.card) o.card(g, it, ui.sel, o.store);
  }

  var DRAG_HELP = 'Drag a row by its ⋮⋮ handle (or its name) to move it: the other rows make room as you go. Drag right to put it into the group above, left to take it out of its group. Tick several to drag them together; Esc cancels. ▲ ▼ ◀ ▶ move one step. Click a group to edit it.';

  // ---------------------------------------------------------------------------
  // Measure groups tab
  // ---------------------------------------------------------------------------
  function buildGroupsTab (p) {
    var g = group(p, 'Measure groups');
    noData(g);
    var norm = treeItems();
    g.appendChild(help('Groups of measures, and groups of groups, on whichever axis Measure Names is. ' + DRAG_HELP));
    outlineEditor(g, {
      items: norm.items,
      missing: norm.missing,
      ui: gUi,
      what: 'measures',
      eye: true,
      label: measureLabel,
      sub: function (k) { var mi = measureInfo(k); return mi && mi.agg ? mi.agg + '(…)' : ''; },
      badges: function (x, i, it) {
        var out = [h('span', { className: 'badge' + (/^agg:/.test(x.show) ? ' agg' : ''), textContent: showText(x, leavesOf(it, i)), title: 'Shown when collapsed' })];
        if (x.total !== 'off' && /^agg:/.test(x.show)) out.push(h('span', { className: 'badge agg', textContent: 'Σ', title: 'Total while expanded' }));
        if (mixedUnits(it, i)) out.push(h('span', { className: 'warn', textContent: '⚠', title: 'The measures in this group have different units' }));
        return out;
      },
      save: saveTree,
      store: storeTree,
      card: buildGroupCard
    });

    var g2 = group(p, 'All groups');
    g2.appendChild(checkboxRow('Hide empty groups', 'groups.hideEmpty'));
    g2.appendChild(help('Leaves out groups whose measures are all hidden.'));
    tabLink(note(p, 'Groups and measure settings are kept by measure name, so they stay when filters change and can be moved to another workbook with a preset (Everything). To group the members of a dimension, see <a href="#" data-tab="rowgroups">Row groups</a> and <a href="#" data-tab="colgroups">Column groups</a>.'));
  }

  function buildGroupCard (parent, it, i, store) {
    var g = it[i];
    var ms = leavesOf(it, i);
    var card = h('div', { className: 'subcard' });
    card.appendChild(h('h4', { textContent: 'Group: ' + (g.name || 'Group') }));
    var put = function (k, v, re) { g[k] = v; store(it); if (re) rebuild(); };

    var rName = row('Name');
    var name = h('input', { type: 'text', value: g.name });
    name.addEventListener('input', function () { put('name', name.value); });
    name.addEventListener('change', rebuild);
    rName.appendChild(name);
    card.appendChild(rName);

    var rShow = row('When collapsed');
    var sel = h('select');
    var og1 = h('optgroup'); og1.label = 'Aggregate the group’s measure values';
    Mv.GROUP_AGGS.forEach(function (o) { og1.appendChild(h('option', { value: 'agg:' + o[0], textContent: o[1] + ' of measures' })); });
    var og2 = h('optgroup'); og2.label = 'Show one measure';
    ms.forEach(function (k) { og2.appendChild(h('option', { value: k, textContent: measureLabel(k) })); });
    sel.append(og1, og2, h('option', { value: 'none', textContent: 'Nothing (header only)' }));
    sel.value = g.show;
    if (sel.selectedIndex < 0) sel.value = ms[0] || 'agg:sum';
    sel.addEventListener('change', function () { put('show', sel.value, true); });
    rShow.appendChild(sel);
    card.appendChild(rShow);
    card.appendChild(help('Aggregates are worked out cell by cell from the group’s visible measures (sub-groups included).'));
    if (mixedUnits(it, i)) {
      card.appendChild(h('div', { className: 'callout', textContent: '⚠ The measures in this group have different units (e.g. $ and %), so a ' + labelOf(Mv.GROUP_AGGS, g.show.slice(4)).toLowerCase() + ' mixes them. It is shown as a plain number.' }));
    }
    var agg = /^agg:/.test(g.show);
    var rTot = row('Σ total when expanded');
    var seg = h('div', { className: 'seg' });
    [['off', 'Off'], ['first', 'First'], ['last', 'Last']].forEach(function (o) {
      var b = h('button', { type: 'button', textContent: o[1] });
      b.setAttribute('aria-pressed', String(g.total === o[0]));
      b.disabled = !agg && o[0] !== 'off';
      b.addEventListener('click', function () { put('total', o[0], true); });
      seg.appendChild(b);
    });
    rTot.appendChild(seg);
    card.appendChild(rTot);
    card.appendChild(help(agg ? 'Adds the aggregate as a column (or row) next to the group’s measures.' : 'Pick an aggregate under “When collapsed” to use this.'));
    if (agg && g.total !== 'off') {
      var rLab = row('Σ label');
      var lab = h('input', { type: 'text', value: g.label, placeholder: 'Σ ' + labelOf(Mv.GROUP_AGGS, g.show.slice(4)) });
      lab.addEventListener('input', function () { put('label', lab.value); });
      rLab.appendChild(lab);
      card.appendChild(rLab);
    }
    card.appendChild(startRow(g, put));
    parent.appendChild(card);
  }

  function startRow (g, put) {
    var rStart = row('Starts');
    var seg2 = h('div', { className: 'seg' });
    [['expanded', 'Expanded'], ['collapsed', 'Collapsed']].forEach(function (o) {
      var b = h('button', { type: 'button', textContent: o[1] });
      b.setAttribute('aria-pressed', String(g.start === o[0]));
      b.addEventListener('click', function () { put('start', o[0], true); });
      seg2.appendChild(b);
    });
    rStart.appendChild(seg2);
    return rStart;
  }

  // ---------------------------------------------------------------------------
  // Row groups / Column groups tabs: members of a dimension in groups
  // ---------------------------------------------------------------------------
  function buildRowGroupsTab (p) { buildMemberGroupsTab(p, 'rows'); }
  function buildColGroupsTab (p) { buildMemberGroupsTab(p, 'cols'); }

  function buildMemberGroupsTab (p, axis) {
    var axisName = axis === 'rows' ? 'Rows' : 'Columns';
    var g = group(p, (axis === 'rows' ? 'Row' : 'Column') + ' groups');
    var names = (axis === 'rows' ? info.rows : info.cols).filter(function (n) { return n !== 'Measure Names'; });
    if (!names.length) {
      note(g, info.measures.length
        ? 'There is no dimension on <b>' + axisName + '</b>. Put one there in Tableau (or use Layout → Transpose) to group its members.'
        : 'Open Format Extension from the worksheet to see its dimensions and their members here.');
      return;
    }
    var ui = mgUi[axis];
    if (names.indexOf(ui.dim) < 0) { ui.dim = names[0]; ui.sel = -1; ui.checked = {}; }
    if (names.length > 1) {
      var r = row('Dimension');
      var seg = h('div', { className: 'seg' });
      names.forEach(function (n) {
        var b = h('button', { type: 'button', textContent: n + (hasMemberGroups(n) ? ' •' : '') });
        b.setAttribute('aria-pressed', String(n === ui.dim));
        b.addEventListener('click', function () { ui.dim = n; ui.sel = -1; ui.checked = {}; rebuild(); });
        seg.appendChild(b);
      });
      r.appendChild(seg);
      g.appendChild(r);
    }
    var dim = ui.dim;
    var mem = (info.members && info.members[dim]) || [];
    if (!mem.length) { note(g, 'Open Format Extension from the worksheet to see the members of <b>' + escapeHtml(dim) + '</b>.'); return; }
    g.appendChild(help('Groups of ' + dim + ' members, and groups of groups. In the matrix a group expands to its members and collapses to their total (worked out with each measure’s roll-up); members not in a group stay as they are. ' + DRAG_HELP));
    if (info.memberMore && info.memberMore[dim]) g.appendChild(h('div', { className: 'callout', textContent: 'Showing the first ' + mem.length + ' of ' + info.memberMore[dim] + ' members. The rest stay outside groups.' }));
    var norm = Mv.normalizeTree(cfg.memberGroups && cfg.memberGroups[dim], mem);
    var store = function (items) {
      if (!cfg.memberGroups) cfg.memberGroups = {};
      // Only groups need saving: with none, the members simply keep the order of the data.
      if (items.some(function (x) { return x.t === 'g'; })) cfg.memberGroups[dim] = items; else delete cfg.memberGroups[dim];
      changed();
    };
    outlineEditor(g, {
      items: norm.items,
      missing: norm.missing,
      ui: ui,
      what: 'members',
      eye: false,
      label: function (k) { return k; },
      badges: function (x, i, it) { var n = leavesOf(it, i).length; return [h('span', { className: 'badge', textContent: n + (n === 1 ? ' member' : ' members') })]; },
      save: function (items) { store(Mv.normalizeTree(items, mem).items); rebuild(); },
      store: store,
      card: function (parent, it, i, st) {
        var grp = it[i];
        var card = h('div', { className: 'subcard' });
        card.appendChild(h('h4', { textContent: 'Group: ' + (grp.name || 'Group') }));
        var put = function (k, v, re) { grp[k] = v; st(it); if (re) rebuild(); };
        var rName = row('Name');
        var name = h('input', { type: 'text', value: grp.name });
        name.addEventListener('input', function () { put('name', name.value); });
        name.addEventListener('change', rebuild);
        rName.appendChild(name);
        card.appendChild(rName);
        card.appendChild(startRow(grp, put));
        card.appendChild(help('Collapsed, the group shows the total of its members. Clicking its header in the matrix selects all of them in Tableau.'));
        parent.appendChild(card);
      }
    });
    tabLink(note(p, 'Groups are kept by member name in this workbook, per dimension (' + escapeHtml(dim) + '), so they follow the dimension if you move it between Rows and Columns. Members that disappear with a filter keep their place.'));
  }

  function hasMemberGroups (dim) {
    var t = cfg.memberGroups && cfg.memberGroups[dim];
    return Array.isArray(t) && t.some(function (x) { return x && x.t === 'g'; });
  }

  // ---------------------------------------------------------------------------
  // Measures tab: roll-up rule, name and number format per measure
  // ---------------------------------------------------------------------------
  var mUi = { sel: null };

  function buildMeasuresTab (p) {
    var g = group(p, 'Measures');
    if (noData(g)) return;
    if (info.focus && info.focus.item && !mUi.sel) mUi.sel = info.focus.item;
    if (!mUi.sel || !measureInfo(mUi.sel)) mUi.sel = info.measures[0].key;
    g.appendChild(help('Tableau sends the values at the worksheet’s level of detail, so totals, collapsed members and group aggregates are worked out here with each measure’s roll-up.'));
    var list = h('div', { className: 'memberlist' });
    info.measures.forEach(function (m) {
      var s = Mv.measureCfg(cfg, m.key);
      var roll = s.roll || m.roll;
      var r = h('div', { className: 'member' + (m.key === mUi.sel ? ' is-sel' : '') });
      r.style.cursor = 'pointer';
      r.appendChild(h('span', { className: 'mslot', textContent: m.sample ? m.sample.replace(/[\d.,\s−-]+/g, '#').replace(/#+/g, '#') : '#' }));
      r.appendChild(h('span', { className: 'mname' }, [h('span', { textContent: measureLabel(m.key) }), h('span', { className: 'src', textContent: '  ' + (m.agg ? m.agg + '(' + m.label + ')' : m.label) })]));
      var badge = h('span', { className: 'badge', textContent: labelOf(Mv.ROLLUPS, roll).replace('…', '') + (s.roll ? '' : ' (auto)') });
      var right = h('span', { className: 'inline' }, [badge]);
      if (!s.roll && m.warn) right.appendChild(h('span', { className: 'warn', textContent: '⚠', title: m.agg === 'AGG' ? 'A calculation: its totals stay empty until you pick how it adds up (often a ratio of two measures)' : /AVG|MEDIAN/.test(m.agg) ? 'An average of averages: pick Weighted average for an exact total' : 'Distinct counts can’t be added up exactly' }));
      r.appendChild(right);
      r.addEventListener('click', function () { mUi.sel = m.key; rebuild(); });
      list.appendChild(r);
    });
    g.appendChild(list);

    var k = mUi.sel;
    var mi = measureInfo(k);
    var base = ['measures', k];
    if (!cfg.measures[k]) cfg.measures[k] = {};
    var s = Mv.measureCfg(cfg, k);
    var card = h('div', { className: 'subcard' });
    card.appendChild(h('h4', { textContent: measureLabel(k) }));
    card.appendChild(textRow('Display name', base.concat('label'), mi.label));
    var others = info.measures.filter(function (x) { return x.key !== k; }).map(function (x) { return [x.key, measureLabel(x.key)]; });
    var rolls = [['', 'Automatic: ' + labelOf(Mv.ROLLUPS, mi.roll).replace('…', '') + (mi.agg ? ' (from ' + mi.agg + ')' : '')]].concat(Mv.ROLLUPS);
    card.appendChild(selectRow('Roll-up', base.concat('roll'), rolls, null, function () {
      var c = cfg.measures[k];
      if (c.roll === 'ratio' && !c.num) { c.num = (others[0] || [''])[0]; c.den = (others[1] || others[0] || [''])[0]; }
      if (c.roll === 'wavg' && !c.w) c.w = (others[0] || [''])[0];
      changed(); rebuild();
    }));
    card.appendChild(help('How totals, collapsed members and group aggregates are worked out. A cell that holds one value from Tableau always shows that value.'));
    var roll = s.roll || mi.roll;
    if (roll === 'ratio') {
      card.appendChild(selectRow('Numerator', base.concat('num'), others));
      card.appendChild(selectRow('Denominator', base.concat('den'), others));
      card.appendChild(help('Total = sum of the numerator ÷ sum of the denominator, e.g. Profit ratio = Σ Profit ÷ Σ Sales.'));
    }
    if (roll === 'wavg') {
      card.appendChild(selectRow('Weight', base.concat('w'), others));
      card.appendChild(help('Total = Σ (value × weight) ÷ Σ weight, e.g. average discount weighted by order lines.'));
    }
    card.appendChild(segRow('Number format', base.concat('format'), [['auto', 'Like Tableau'], ['numbers', 'Numbers tab'], ['custom', 'Custom']], function () {
      if (cfg.measures[k].format === 'custom' && !cfg.measures[k].fmt) cfg.measures[k].fmt = Mv.clone(cfg.format);
      changed(); rebuild();
    }));
    if (s.format === 'auto') card.appendChild(help('Copies the format Tableau uses for this measure' + (mi.sample ? ' (e.g. ' + mi.sample + ')' : '') + '.'));
    if (s.format === 'custom') fmtRows(card, base.concat('fmt'));
    p.appendChild(card);
  }

  // ---------------------------------------------------------------------------
  // Expand & collapse tab
  // ---------------------------------------------------------------------------
  function buildExpandTab (p) {
    var g1 = group(p, 'Allow');
    g1.appendChild(checkboxRow('Rows', 'expand.rows'));
    g1.appendChild(checkboxRow('Columns', 'expand.cols'));
    g1.appendChild(segRow('Click', 'expand.click', [['arrow', 'The arrow'], ['header', 'The whole header']]));
    g1.appendChild(help('Whole header: a click on a header expands or collapses it instead of selecting its member in Tableau.'));
    var g2 = group(p, 'Start state');
    g2.appendChild(segRow('Dimension members', 'expand.start', [['expanded', 'Expanded'], ['collapsed', 'Collapsed']], rebuild));
    var lv = [];
    ['rows', 'cols'].forEach(function (a) {
      var names = (a === 'rows' ? info.rows : info.cols).filter(function (n) { return n !== 'Measure Names'; });
      names.slice(0, -1).forEach(function (n, i) { lv.push({ a: a, n: n, i: i }); });
    });
    if (lv.length) {
      g2.appendChild(help('Per level (overrides the setting above):'));
      lv.forEach(function (x) {
        var key = x.a + ':' + x.n;
        var r = h('div', { className: 'lvl' });
        r.appendChild(h('span', {}, [h('span', { textContent: x.n }), h('span', { className: 'tile', textContent: '  ' + (x.a === 'rows' ? 'Rows' : 'Columns') + ' · level ' + (x.i + 1) })]));
        var seg = h('div', { className: 'seg' });
        var cur = cfg.expand.levels[key] || cfg.expand.start;
        [['expanded', 'Expanded'], ['collapsed', 'Collapsed']].forEach(function (o) {
          var b = h('button', { type: 'button', textContent: o[1] });
          b.setAttribute('aria-pressed', String(cur === o[0]));
          b.addEventListener('click', function () { cfg.expand.levels[key] = o[0]; changed(); rebuild(); });
          seg.appendChild(b);
        });
        r.appendChild(seg);
        g2.appendChild(r);
      });
    }
    g2.appendChild(help('Measure groups start as set on the Measure groups tab. What a viewer expands or collapses lasts while the dashboard is open.'));
    var g3 = group(p, 'Look');
    g3.appendChild(segRow('Icon', 'expand.icon', [['chevron', '› Chevron'], ['plus', '+ / −'], ['triangle', '▸ Triangle']]));
    g3.appendChild(colorRow('Icon colour', 'expand.iconColor'));
    g3.appendChild(checkboxRow('Collapsed groups say what they show', 'expand.showUnder'));
    g3.appendChild(help('E.g. “Sum of measures” or the measure’s name under the group name.'));
    var g4 = group(p, 'Toolbar');
    g4.appendChild(segRow('Buttons above the matrix', 'expand.toolbar', [['hover', 'On hover'], ['always', 'Always'], ['never', 'Never']]));
    g4.appendChild(help('＋ / − one level, Expand all and Collapse all, for rows and columns. The right-click menu has them too.'));
  }

  // ---------------------------------------------------------------------------
  // Cells, colours, headers, totals, sort, tooltip, export
  // ---------------------------------------------------------------------------
  function buildCellsTab (p) {
    var g1 = group(p, 'Cells');
    g1.appendChild(segRow('Style', 'cells.style', [['tiles', 'Tiles (Matrix)'], ['grid', 'Grid']], rebuild));
    if (cfg.cells.style === 'tiles') {
      g1.appendChild(colorRow('Fill', 'cells.bg'));
      g1.appendChild(checkboxRow('Border', 'cells.border', rebuild));
      if (cfg.cells.border) g1.appendChild(colorRow('Border colour', 'cells.borderColor'));
      g1.appendChild(numberRow('Rounded corners (px)', 'cells.radius', 0, 30, 1));
      g1.appendChild(numberRow('Gap between tiles (px)', 'cells.gap', 0, 30, 1));
    } else {
      g1.appendChild(colorRow('Line colour', 'cells.gridLine'));
    }
    g1.appendChild(numberRow('Padding across (px)', 'cells.padX', 0, 40, 1));
    g1.appendChild(numberRow('Padding down (px)', 'cells.padY', 0, 40, 1));
    g1.appendChild(segRow('Align', 'cells.align', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']]));
    var g2 = group(p, 'Values');
    fontRows(g2, 'cells.main');
    g2.appendChild(checkboxRow('Negative numbers in colour', 'cells.negRed', rebuild));
    if (cfg.cells.negRed) g2.appendChild(colorRow('Negative colour', 'cells.negColor'));
    var g3 = group(p, 'Totals');
    g3.appendChild(colorRow('Subtotal fill', 'cells.totalBg'));
    g3.appendChild(colorRow('Grand total fill', 'cells.grandBg'));
    g3.appendChild(colorRow('Group Σ total fill', 'cells.groupBg'));
    g3.appendChild(checkboxRow('Totals in bold', 'cells.totalBold'));
    var g4 = group(p, 'Empty cells');
    g4.appendChild(segRow('Show', 'cells.emptyStyle', [['tile', 'Dashed tile'], ['text', 'Text only'], ['blank', 'Nothing']], rebuild));
    if (cfg.cells.emptyStyle !== 'blank') g4.appendChild(textRow('Text', 'cells.emptyText', '–'));
    if (cfg.cells.emptyStyle === 'tile') g4.appendChild(colorRow('Fill', 'cells.emptyBg'));
  }

  function buildColorsTab (p) {
    var K = cfg.colors;
    var g1 = group(p, 'Colours');
    g1.appendChild(segRow('Mode', 'colors.mode', [['none', 'None'], ['heat', 'Heat map'], ['bars', 'Data bars']], rebuild));
    if (K.mode === 'none') { g1.appendChild(help('Cells use the fill on the Cells tab.')); return; }
    g1.appendChild(segRow('One scale per', 'colors.scope', [['measure', 'Measure'], ['group', 'Top group'], ['table', 'Whole matrix']]));
    g1.appendChild(help('Per measure (the default): Sales and Profit ratio each go from their own lowest to highest value, because their units differ.'));
    if (K.mode === 'heat') {
      g1.appendChild(colorRow('Lowest', 'colors.low'));
      g1.appendChild(colorRow('Highest', 'colors.high'));
      g1.appendChild(checkboxRow('White text on dark cells', 'colors.autoText'));
    } else {
      g1.appendChild(colorRow('Bar colour', 'colors.barColor'));
      g1.appendChild(rangeRow('Bar opacity', 'colors.barOpacity', 5, 100, 1, '%'));
    }
    g1.appendChild(checkboxRow('Include totals', 'colors.includeTotals'));
  }

  function buildHeadersTab (p) {
    var g1 = group(p, 'Column headers');
    g1.appendChild(segRow('Align', 'headers.colAlign', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']]));
    g1.appendChild(checkboxRow('Wrap long headers', 'headers.wrap'));
    textStyleRows(g1, 'headers.col');
    var g2 = group(p, 'Outer column headers');
    textStyleRows(g2, 'headers.colOuter');
    g2.appendChild(checkboxRow('Line under', 'headers.outerLine', rebuild));
    if (cfg.headers.outerLine) g2.appendChild(colorRow('Line colour', 'headers.outerLineColor'));
    var g3 = group(p, 'Row headers');
    textStyleRows(g3, 'headers.row');
    var g4 = group(p, 'Outer row headers');
    textStyleRows(g4, 'headers.rowOuter');
    var g5 = group(p, 'Group headers');
    textStyleRows(g5, 'headers.group');
    g5.appendChild(checkboxRow('Line under (columns)', 'headers.groupLine', rebuild));
    if (cfg.headers.groupLine) g5.appendChild(colorRow('Line colour', 'headers.groupLineColor'));
    var g6 = group(p, 'Top-left corner');
    g6.appendChild(segRow('Show', 'headers.corner', [['fields', 'Row field names'], ['custom', 'Custom text'], ['none', 'Nothing']], rebuild));
    if (cfg.headers.corner === 'custom') g6.appendChild(textRow('Text', 'headers.cornerText', ''));
    if (cfg.headers.corner !== 'none') fontRows(g6, 'headers.cornerStyle');
    var g7 = group(p, 'Background');
    g7.appendChild(colorRow('Color', 'headers.bg'));
    g7.appendChild(rangeRow('Opacity', 'headers.bgOpacity', 0, 100, 1, '%'));
  }

  function buildTotalsTab (p) {
    var g1 = group(p, 'Subtotals');
    g1.appendChild(checkboxRow('Show', 'totals.subtotals', rebuild));
    g1.appendChild(help('One per member of an outer dimension, e.g. each Category over its Sub-Categories. A collapsed member shows its subtotal.'));
    if (cfg.totals.subtotals) {
      g1.appendChild(segRow('Position', 'totals.subPos', [['after', 'After'], ['before', 'Before']]));
      g1.appendChild(textRow('Label', 'totals.subLabel', 'Total'));
      g1.appendChild(checkboxRow('On the parent’s row (stepped rows)', 'totals.onParent'));
    }
    var g2 = group(p, 'Grand totals');
    g2.appendChild(checkboxRow('Total row', 'totals.grandRows', rebuild));
    if (cfg.totals.grandRows) g2.appendChild(segRow('Position', 'totals.grandRowPos', [['bottom', 'Bottom'], ['top', 'Top']]));
    g2.appendChild(checkboxRow('Total column', 'totals.grandCols', rebuild));
    if (cfg.totals.grandCols) g2.appendChild(segRow('Position', 'totals.grandColPos', [['right', 'Right'], ['left', 'Left']]));
    g2.appendChild(textRow('Label', 'totals.grandLabel', 'Grand total'));
    tabLink(note(p, 'Totals use each measure’s roll-up (<a href="#" data-tab="measures">Measures tab</a>): Profit ratio in a total is Σ Profit ÷ Σ Sales, not a sum of ratios. Group Σ totals are set per group on the <a href="#" data-tab="groups">Measure groups tab</a>.'));
  }

  function buildSortTab (p) {
    var g1 = group(p, 'Rows');
    g1.appendChild(selectRow('Order', 'sort.rows', Mv.SORTS, null, rebuild));
    if (/^val/.test(cfg.sort.rows)) {
      var opts = [['', 'The first measure']].concat(info.measures.map(function (m) { return [m.key, measureLabel(m.key)]; }));
      g1.appendChild(selectRow('By measure', 'sort.rowsBy', opts));
    }
    g1.appendChild(help('Sorts the members within each level; totals keep their place.'));
    var g2 = group(p, 'Columns');
    g2.appendChild(selectRow('Order', 'sort.cols', Mv.SORTS.slice(0, 3)));
    g2.appendChild(help('Measures keep the order of the Measure groups tab.'));
  }

  function buildTooltipTab (p) {
    var g1 = group(p, 'Tooltip');
    g1.appendChild(checkboxRow('Show tooltip', 'tooltip.show'));
    g1.appendChild(checkboxRow('Row and column members', 'tooltip.path'));
    g1.appendChild(checkboxRow('How totals are worked out', 'tooltip.roll'));
    g1.appendChild(help('E.g. “Total of 12 values: Profit ÷ Sales”.'));
    g1.appendChild(checkboxRow('Full numbers', 'tooltip.fullNumbers'));
    g1.appendChild(help('No K / M / B in the tooltip.'));
    var g2 = group(p, 'Mouse');
    g2.appendChild(checkboxRow('Outline the cell under the mouse', 'interaction.hover', rebuild));
    if (cfg.interaction.hover) g2.appendChild(colorRow('Outline colour', 'interaction.hoverColor'));
    g2.appendChild(checkboxRow('Right-click menu', 'interaction.rightClickMenu'));
    g2.appendChild(selectRow('Double-click', 'interaction.dblclick', [['format', 'Opens its settings'], ['none', 'Nothing']]));
    g2.appendChild(segRow('Format window', 'interaction.dialog', [['onTop', 'Always on top'], ['floating', 'Floating']]));
    g2.appendChild(help('Always on top: the Format window stays in front of Tableau until Done or Cancel; the matrix behind it still updates live. Floating: you can click the workbook while it is open, but it can fall behind Tableau.'));
    g2.appendChild(checkboxRow('Use Tableau’s tooltip', 'interaction.tableauTooltip'));
    g2.appendChild(help('Shows the tooltip you design in Tableau for cells that hold one value from Tableau; totals keep this extension’s tooltip. Needs Tableau 2024.2 or newer.'));
    g2.appendChild(checkboxRow('Click selects in Tableau', 'interaction.selectInTableau'));
    g2.appendChild(help('A cell selects its row and column members; a header selects its member. Dashboard filter and highlight actions run.'));
  }

  function buildExportTab (p) {
    var g1 = group(p, 'Export button');
    g1.appendChild(segRow('Show', 'export.button', [['hover', 'On hover'], ['always', 'Always'], ['never', 'Never']]));
    g1.appendChild(help('The button at the top right, and the right-click menu, export to Excel or CSV and copy the matrix.'));
    g1.appendChild(checkboxRow('Save as picture', 'export.picture'));
    var g2 = group(p, 'Files');
    g2.appendChild(segRow('Rows and columns', 'export.rows', [['shown', 'As shown (collapsed stays collapsed)'], ['all', 'All expanded']]));
    g2.appendChild(textRow('File name', 'export.fileName', 'Empty = the title'));
    g2.appendChild(help('Today’s date is added, e.g. “Financials 2026-12-15.xlsx”.'));
    g2.appendChild(checkboxRow('Title and explanation on top (Excel)', 'export.includeTitle'));
    note(p, '“Matrix as shown” keeps the headers, groups, totals and number formats. “Data” lists one row per dimension combination and measure with Tableau’s values. Tableau Desktop can block downloads from extensions: then use <b>Copy matrix</b> and paste into Excel.');
  }


  // ---------------------------------------------------------------------------
  // Numbers tab
  // ---------------------------------------------------------------------------
  function buildNumbersTab (p) {
    var g1 = group(p, 'Number format');
    fmtRows(g1, 'format');
    g1.appendChild(help('Used by measures set to “Numbers tab” on the Measures tab. Measures set to “Like Tableau” copy Tableau’s format; group aggregates follow their measures.'));
    var g2 = group(p, 'Chart text');
    g2.appendChild(fontFamilyRow('Font', 'numbers.font'));
    g2.appendChild(help('Font of the matrix and the tooltip. Cell and header fonts are on their tabs.'));
  }

  function buildCardTab (p) {
    var g1 = group(p, 'Card');
    g1.appendChild(numberRow('Padding (px)', 'card.padding', 0, 60, 1));
    g1.appendChild(numberRow('Space above matrix', 'card.gap', 0, 60, 1));

    var g2 = group(p, 'Background');
    g2.appendChild(colorRow('Color', 'card.bgColor'));
    g2.appendChild(rangeRow('Opacity', 'card.bgOpacity', 0, 100, 1, '%'));
    g2.appendChild(help('0% is fully transparent. Set worksheet and container shading to None in Tableau to see through. When the matrix scrolls, frozen headers are filled with this colour so cells don\'t show through them: match it to the dashboard background.'));

    var g3 = group(p, 'Matrix area background');
    g3.appendChild(colorRow('Color', 'card.plotBg'));
    g3.appendChild(rangeRow('Opacity', 'card.plotBgOpacity', 0, 100, 1, '%'));
    g3.appendChild(help('Shades only the area with the matrix, e.g. a light panel behind the cells.'));
    var gData = group(p, 'Data');
    gData.appendChild(numberRow('Maximum rows', 'data.maxRows', 0, 1000000, 1));
    gData.appendChild(h('div', { className: 'help', textContent: 'How many rows are read from the worksheet (0 = all). When rows are left out, a note in the corner of the chart says so.' }));

  }

  // ---------------------------------------------------------------------------
  // Presets tab: export / import the chart's settings (file, clipboard, or
  // "My presets" kept in this browser)
  // ---------------------------------------------------------------------------
  var PRESET_TYPE = 'tableau-measure-values-matrix-preset';
  var PRESET_STORE = 'measurevaluesmatrix:presets:v1';

  /**
   * Version of the settings shape inside a preset. When a setting is renamed, moved or
   * changes meaning, raise this and add a step to PRESET_MIGRATIONS (key = the version the
   * step upgrades FROM), so older preset files keep working.
   */
  var PRESET_VERSION = 1;
  var PRESET_MIGRATIONS = {};

  function migratePreset (pr) {
    var v = Number(pr.version) || 1;
    if (v > PRESET_VERSION) throw new Error('This preset was made with a newer Measure Values Matrix. Update the extension, then import it again.');
    for (; v < PRESET_VERSION; v++) if (PRESET_MIGRATIONS[v]) pr = PRESET_MIGRATIONS[v](pr) || pr;
    pr.version = PRESET_VERSION;
    return pr;
  }

  /**
   * Settings tied to this worksheet (title text, explanation
   * and file name). "Look only" presets leave them out, and an
   * import keeps the chart's own unless asked otherwise.
   */
  var FIELD_PATHS = ['title.text', 'explanation.text', 'export.fileName',
    'groups.tree', // measure groups name this sheet's measures: Everything presets carry them
    'measures', // per measure settings, by measure name
    'memberGroups', // groups of a dimension's members, by dimension and member name
    'expand.levels', // per Rows / Columns field
    'sort.rowsBy' // a measure name
  ];

  var presetUi = { scope: 'look', name: '', keepFields: true, msg: null, pasted: '' };

  /** Only the settings that differ from the defaults (smaller files, future-proof). */
  function diffFromDefaults (cur, def) {
    if (Array.isArray(cur) || cur == null || typeof cur !== 'object') return JSON.stringify(cur) === JSON.stringify(def) ? undefined : Mv.clone(cur);
    if (def == null || typeof def !== 'object' || Array.isArray(def) || !Object.keys(def).length) {
      return Object.keys(cur).length ? Mv.clone(cur) : undefined;
    }
    var out = {};
    Object.keys(cur).forEach(function (k) {
      var d = diffFromDefaults(cur[k], def[k]);
      if (d !== undefined) out[k] = d;
    });
    return Object.keys(out).length ? out : undefined;
  }

  function makePreset (scope, name) {
    var s = Mv.clone(cfg);
    if (scope === 'look') FIELD_PATHS.forEach(function (p) { delAt(s, p); });
    return {
      type: PRESET_TYPE,
      version: PRESET_VERSION,
      name: name || 'Measure values matrix preset',
      scope: scope,
      exported: new Date().toISOString(),
      settings: diffFromDefaults(s, Mv.DEFAULTS) || {}
    };
  }

  /** Accepts a preset file, or the raw settings JSON of a workbook. */
  function parsePreset (text) {
    var o;
    try { o = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { throw new Error('This isn’t valid JSON. Paste the whole preset, from { to }.'); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('This isn’t a Measure Values Matrix preset.');
    if (o.type && o.type !== PRESET_TYPE) throw new Error('This preset is for another extension (' + o.type + ').');
    if (o.type === PRESET_TYPE) {
      if (!o.settings || typeof o.settings !== 'object') throw new Error('The preset has no settings.');
      return migratePreset(o);
    }
    if (o.measureValuesMatrix1) { try { o = typeof o.measureValuesMatrix1 === 'string' ? JSON.parse(o.measureValuesMatrix1) : o.measureValuesMatrix1; } catch (e) { /* fall through */ } }
    var known = Object.keys(o).filter(function (k) { return k in Mv.DEFAULTS; });
    if (!known.length) throw new Error('No Measure Values Matrix settings found in this file.');
    return { type: PRESET_TYPE, version: PRESET_VERSION, name: 'Imported settings', scope: 'all', settings: o };
  }

  function applyImported (pr, keepFields) {
    var next = Mv.merge(Mv.DEFAULTS, pr.settings);
    FIELD_PATHS.forEach(function (p) {
      var has = getAt(pr.settings, p) !== undefined;
      if (keepFields || pr.scope === 'look' || !has) setAt(next, p, Mv.clone(getAt(cfg, p)));
    });
    cfg = next;
    changed();
  }

  function loadStore () {
    try { var a = JSON.parse(localStorage.getItem(PRESET_STORE) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }

  function saveStore (list) {
    try { localStorage.setItem(PRESET_STORE, JSON.stringify(list)); return true; } catch (e) { return false; }
  }

  function fileName (name) {
    return (String(name || 'measure-values-matrix-preset').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'measure-values-matrix-preset') + '.json';
  }

  function presetMsg (g) {
    if (!presetUi.msg) return;
    g.appendChild(h('p', { className: 'preset-msg' + (presetUi.msg.error ? ' is-error' : ''), textContent: presetUi.msg.text }));
    presetUi.msg = null;
  }

  function say (text, error) { presetUi.msg = { text: text, error: !!error }; rebuild(); }

  function describe (pr) {
    var d = pr.exported ? new Date(pr.exported) : null;
    return (pr.scope === 'look' ? 'Look only' : 'Everything') + (d && !isNaN(d) ? ' · ' + d.toLocaleDateString() : '');
  }

  function buildPresetsTab (p) {
    presetMsg(p);
    // ---- Export
    var g1 = group(p, 'Export');
    g1.appendChild(help('Saves this matrix’s settings as a preset you can import into another Measure Values Matrix, in this or any workbook.'));
    var rName = row('Preset name');
    var name = h('input', { type: 'text', value: presetUi.name, placeholder: 'e.g. Retention blue' });
    name.addEventListener('input', function () { presetUi.name = name.value; });
    rName.appendChild(name);
    g1.appendChild(rName);
    var rScope = row('Include');
    var seg = h('div', { className: 'seg' });
    [['look', 'Look only'], ['all', 'Everything']].forEach(function (o) {
      var b = h('button', { type: 'button', textContent: o[1] });
      b.setAttribute('aria-pressed', String(presetUi.scope === o[0]));
      b.addEventListener('click', function () { presetUi.scope = o[0]; rebuild(); });
      seg.appendChild(b);
    });
    rScope.appendChild(seg);
    g1.appendChild(rScope);
    g1.appendChild(help(presetUi.scope === 'look'
      ? 'Layout, cells, colours, headers, totals, numbers, card… Leaves out what belongs to this sheet: title, explanation, file name, measure groups and per-measure settings.'
      : 'Every setting, including measure groups and per-measure settings (by measure name). Best for a sheet with the same measures.'));

    var ta = h('textarea', { className: 'preset-json', readOnly: true, spellcheck: false });
    var current = function () { return JSON.stringify(makePreset(presetUi.scope, presetUi.name.trim()), null, 2); };
    var btns = h('div', { className: 'inline preset-btns' });
    var bDl = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Download .json' });
    var bCp = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Copy' });
    var bSave = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Save to My presets' });
    var bShow = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Show JSON' });
    bDl.addEventListener('click', function () {
      var t = current();
      ta.value = t;
      say(download(t, fileName(presetUi.name)) ? 'Downloaded ' + fileName(presetUi.name) + '. If nothing appeared (Tableau Desktop can block downloads), use Copy and paste it into a text file.' : 'Download isn’t available here. Use Copy instead.', false);
    });
    bCp.addEventListener('click', function () {
      var t = current();
      ta.value = t; ta.hidden = false;
      copyText(t, ta).then(function (ok) { say(ok ? 'Copied. Paste it into a .json or text file, an email or chat.' : 'Couldn’t copy. Select the text below and copy it yourself.', !ok); });
    });
    bSave.addEventListener('click', function () {
      var nm = presetUi.name.trim() || 'Preset ' + (loadStore().length + 1);
      var list = loadStore().filter(function (x) { return x.name !== nm; });
      var pr = makePreset(presetUi.scope, nm);
      list.unshift(pr);
      say(saveStore(list) ? 'Saved “' + nm + '” to My presets.' : 'Couldn’t save in this browser. Download or copy the preset instead.', false);
    });
    bShow.addEventListener('click', function () { ta.value = current(); ta.hidden = !ta.hidden; });
    btns.append(bDl, bCp, bSave, bShow);
    g1.appendChild(btns);
    ta.hidden = true;
    g1.appendChild(ta);

    // ---- Import
    var g2 = group(p, 'Import');
    g2.appendChild(help('Applies a preset to this matrix. Cancel at the bottom undoes it.'));
    g2.appendChild((function () {
      var r = row('Keep this matrix’s');
      var input = h('input', { type: 'checkbox' });
      input.checked = presetUi.keepFields;
      input.addEventListener('change', function () { presetUi.keepFields = input.checked; });
      r.appendChild(h('div', { className: 'inline' }, [input, h('span', { className: 'help preset-inline-help', textContent: 'title, explanation and file name' })]));
      return r;
    })());
    var file = h('input', { type: 'file', accept: '.json,application/json,text/plain' });
    file.style.display = 'none';
    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var pr = parsePreset(rd.result);
          applyImported(pr, presetUi.keepFields);
          say('Applied “' + (pr.name || f.name) + '” (' + describe(pr) + ').', false);
        } catch (e) { say(e.message, true); }
      };
      rd.onerror = function () { say('Couldn’t read the file.', true); };
      rd.readAsText(f);
    });
    var paste = h('textarea', { className: 'preset-json', spellcheck: false, placeholder: 'Or paste a preset here' });
    paste.value = presetUi.pasted;
    paste.addEventListener('input', function () { presetUi.pasted = paste.value; });
    var ib = h('div', { className: 'inline preset-btns' });
    var bFile = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Choose file…' });
    bFile.addEventListener('click', function () { file.value = ''; file.click(); });
    var bPaste = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Apply pasted' });
    bPaste.addEventListener('click', function () {
      if (!paste.value.trim()) { say('Paste a preset into the box first.', true); return; }
      try {
        var pr = parsePreset(paste.value);
        applyImported(pr, presetUi.keepFields);
        presetUi.pasted = '';
        say('Applied “' + pr.name + '” (' + describe(pr) + ').', false);
      } catch (e) { say(e.message, true); }
    });
    ib.append(bFile, bPaste, file);
    g2.appendChild(ib);
    g2.appendChild(paste);

    // ---- My presets (this browser)
    var g3 = group(p, 'My presets');
    var list = loadStore();
    if (!list.length) {
      g3.appendChild(h('p', { className: 'note', textContent: 'None yet. “Save to My presets” keeps a preset on this computer for this extension, ready for any workbook. Download or copy a preset to share it or move it to another computer.' }));
    } else {
      g3.appendChild(help('Kept on this computer for this extension (any workbook). Clearing the browser data of Tableau removes them, so download the ones you want to keep.'));
      list.forEach(function (pr, i) {
        var r = h('div', { className: 'preset-item' });
        var t = h('div', { className: 'preset-name' }, [h('b', { textContent: pr.name }), h('span', { className: 'help', textContent: ' ' + describe(pr) })]);
        var apply = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Apply' });
        apply.addEventListener('click', function () { applyImported(pr, presetUi.keepFields); say('Applied “' + pr.name + '”.', false); });
        var dl = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Download' });
        dl.addEventListener('click', function () { download(JSON.stringify(pr, null, 2), fileName(pr.name)); });
        var del = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Delete', title: 'Delete this preset' });
        del.addEventListener('click', function () {
          if (del.dataset.sure) { var l = loadStore(); l.splice(i, 1); saveStore(l); say('Deleted “' + pr.name + '”.', false); return; }
          del.dataset.sure = '1'; del.textContent = 'Sure?';
          setTimeout(function () { delete del.dataset.sure; del.textContent = 'Delete'; }, 2500);
        });
        r.append(t, h('div', { className: 'inline' }, [apply, dl, del]));
        g3.appendChild(r);
      });
    }

    // ---- Brand theme (shared by all extensions)
    if (window.ExtTheme && ExtTheme.section) {
      p.appendChild(ExtTheme.section({
        h: h,
        name: 'Measure Values Matrix',
        themeMap: Mv.THEME_MAP,
        getSettings: function () { return cfg; },
        applySettings: function (next) { cfg = next; changed(); rebuild(); }
      }));
    }
  }
  function buildIconTab (p) {
    var ic = cfg.icon;

    var preview = h('div', { className: 'icon-preview' });
    var slot = h('div', { className: 'slot' });
    var name = h('div', { className: 'name' });
    preview.append(slot, name);
    var refreshPreview = function () {
      slot.innerHTML = '';
      slot.classList.remove('slot--dark');
      if (!ic.show) { name.textContent = 'Icon hidden'; return; }
      if (ic.source === 'builtin') {
        var r = Mv.iconHtml(ic.builtinId, ic.color);
        slot.innerHTML = r.html;
        slot.classList.toggle('slot--dark', !!r.icon.light);
        name.textContent = r.icon.label;
      } else if (ic.dataUrl) {
        var img = new Image();
        img.onload = function () {
          var w = img.naturalWidth || 24; var hh = img.naturalHeight || 24;
          if (w >= hh) { img.style.width = '24px'; img.style.height = 'auto'; } else { img.style.height = '24px'; img.style.width = 'auto'; }
        };
        img.src = ic.dataUrl;
        slot.appendChild(img);
        name.textContent = ic.name || (ic.source === 'shape' ? 'Tableau shape' : 'Uploaded image');
      } else {
        name.textContent = 'No image chosen yet';
      }
    };
    refreshPreview();

    var g = group(p, 'Icon');
    g.appendChild(preview);
    g.appendChild(checkboxRow('Show icon', 'icon.show', function () { refreshPreview(); }));
    g.appendChild(rangeRow('Size', 'icon.size', 12, 96, 1, ' px'));
    g.appendChild(h('div', { className: 'help', textContent: 'Length of the icon\u2019s longer side. Figma default is 24 px; icons stay sharpest up to about 48 px.' }));

    var sources = [['builtin', 'Built-in'], ['shape', 'Tableau shapes'], ['upload', 'Upload']];
    var sourceRow = row('Source');
    var seg = h('div', { className: 'seg' });
    sources.forEach(function (s) {
      var b = h('button', { type: 'button', textContent: s[1] });
      b.setAttribute('aria-pressed', String(ic.source === s[0]));
      b.addEventListener('click', function () {
        ic.source = s[0];
        if (s[0] === 'builtin') ic.show = true;
        changed();
        buildTabs();
      });
      seg.appendChild(b);
    });
    sourceRow.appendChild(seg);
    g.appendChild(sourceRow);

    var body = group(p, sources.find(function (s) { return s[0] === ic.source; })[1]);

    if (ic.source === 'builtin') {
      var gridWrap = h('div');
      var fillGrid = function () {
        gridWrap.innerHTML = '';
        Mv.ICON_GROUPS.forEach(function (groupName) {
          var icons = Mv.ICONS.filter(function (icon) { return icon.group === groupName; });
          if (!icons.length) return;
          gridWrap.appendChild(h('div', { className: 'grid-title', textContent: groupName + ' (' + icons.length + ')' }));
          var grid = h('div', { className: 'grid' });
          icons.forEach(function (icon) {
            var cell = h('button', { type: 'button', className: 'cell', title: icon.label });
            if (icon.light) cell.classList.add('cell--dark');
            cell.innerHTML = Mv.iconHtml(icon.id, ic.color).html;
            if (icon.id === ic.builtinId) cell.classList.add('is-active');
            cell.addEventListener('click', function () {
              ic.builtinId = icon.id;
              ic.show = true;
              Array.prototype.forEach.call(gridWrap.querySelectorAll('.cell'), function (c) { c.classList.remove('is-active'); });
              cell.classList.add('is-active');
              changed();
              refreshPreview();
            });
            grid.appendChild(cell);
          });
          gridWrap.appendChild(grid);
        });
      };
      body.appendChild(colorRow('Icon color', 'icon.color', function () { refreshPreview(); fillGrid(); }));
      body.appendChild(h('div', { className: 'help', textContent: 'Recolours the built-in icons.' }));
      fillGrid();
      body.appendChild(gridWrap);
    } else if (ic.source === 'shape') {
      buildShapePicker(body, refreshPreview);
    } else {
      buildUpload(body, refreshPreview);
    }
  }

  /** Lists Tableau shape palettes served by serve.py (/shapes/index.json). */
  function buildShapePicker (body, refreshPreview) {
    var note = h('p', { className: 'note', textContent: 'Loading shape palettes…' });
    body.appendChild(note);

    var loadIndex = shapeIndex ? Promise.resolve(shapeIndex)
      : fetch(baseUrl() + 'shapes/index.json', { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (j) { shapeIndex = j; return j; });

    loadIndex.then(function (index) {
      var palettes = (index.palettes || []).filter(function (pl) { return pl.files && pl.files.length; });
      if (!palettes.length) {
        note.innerHTML = 'No shape palettes found. serve.py looked in:<br><code>' +
          (index.searched || []).map(escapeHtml).join('</code><br><code>') +
          '</code><br>Set <code>KPI_SHAPES_DIRS</code> before starting it to add folders.';
        return;
      }
      note.textContent = 'Shapes are copied into the workbook when picked, so they keep working after publishing.';

      var selRow = row('Palette');
      var sel = h('select');
      palettes.forEach(function (pl, i) { sel.appendChild(h('option', { value: String(i), textContent: pl.name + ' (' + pl.files.length + ')' })); });
      var remembered = palettes.findIndex(function (pl) { return cfg.icon.name.indexOf(pl.name + ' / ') === 0; });
      sel.value = String(remembered >= 0 ? remembered : 0);
      selRow.appendChild(sel);
      body.appendChild(selRow);

      var grid = h('div', { className: 'grid' });
      body.appendChild(grid);

      var fill = function () {
        grid.innerHTML = '';
        var pl = palettes[Number(sel.value)];
        pl.files.forEach(function (f) {
          var label = pl.name + ' / ' + f.name;
          var cell = h('button', { type: 'button', className: 'cell', title: f.name });
          cell.appendChild(h('img', { src: baseUrl() + f.url, alt: '', loading: 'lazy' }));
          if (cfg.icon.source === 'shape' && cfg.icon.name === label) cell.classList.add('is-active');
          cell.addEventListener('click', function () {
            fetch(baseUrl() + f.url).then(function (r) { return r.blob(); })
              .then(blobToIconDataUrl)
              .then(function (url) {
                cfg.icon.source = 'shape';
                cfg.icon.dataUrl = url;
                cfg.icon.name = label;
                cfg.icon.show = true;
                Array.prototype.forEach.call(grid.children, function (c) { c.classList.remove('is-active'); });
                cell.classList.add('is-active');
                changed();
                refreshPreview();
              })
              .catch(function (e) { setStatus('Could not load that shape: ' + e.message); });
          });
          grid.appendChild(cell);
        });
      };
      sel.addEventListener('change', fill);
      fill();
    }).catch(function () {
      note.innerHTML = 'Tableau shapes are listed by the local helper server. Start the extension with ' +
        '<code>./serve.sh</code> (it runs <code>serve.py</code>), then reopen this dialog. ' +
        'You can still upload a shape file from the <b>Upload</b> tab.';
    });
  }

  function buildUpload (body, refreshPreview) {
    var drop = h('label', { className: 'drop' });
    var input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/svg+xml,image/webp,image/bmp,.ico' });
    drop.append(input,
      h('b', { textContent: 'Choose an image' }),
      h('span', { textContent: 'or drop it here — PNG, SVG, JPG, GIF. Tableau custom shapes work too.' }));
    body.appendChild(drop);
    body.appendChild(h('p', {
      className: 'note',
      textContent: 'Scaled to 24 px on its longer side. Raster images are stored at 96 px for sharp rendering on high-DPI screens.'
    }));

    var take = function (file) {
      if (!file) return;
      blobToIconDataUrl(file).then(function (url) {
        cfg.icon.source = 'upload';
        cfg.icon.dataUrl = url;
        cfg.icon.name = file.name;
        cfg.icon.show = true;
        changed();
        refreshPreview();
      }).catch(function (e) { setStatus('Could not read that image: ' + e.message); });
    };
    input.addEventListener('change', function () { take(input.files[0]); });
    ['dragenter', 'dragover'].forEach(function (t) {
      drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('is-over'); });
    });
    ['dragleave', 'drop'].forEach(function (t) {
      drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('is-over'); });
    });
    drop.addEventListener('drop', function (e) { take(e.dataTransfer.files[0]); });
  }

  function buildTextTab (p) {
    var g1 = group(p, 'Title');
    g1.appendChild(checkboxRow('Show title', 'title.show'));
    g1.appendChild(kit.tokenTextRow('Title', 'title.text', 'Empty = the top measure groups'));
    g1.appendChild(kit.tokenHelp());
    g1.appendChild(segRow('Alignment', 'title.align', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']]));
    g1.appendChild(h('div', { className: 'help', textContent: 'The explanation text follows the same alignment.' }));
    fontRows(g1, 'title');

    var g2 = group(p, 'Explanation text');
    g2.appendChild(checkboxRow('Show explanation', 'explanation.show'));
    g2.appendChild(checkboxRow('Keep space when empty', 'explanation.reserveSpace'));
    g2.appendChild(h('div', { className: 'help', textContent: 'Reserves the explanation line even when it is empty or hidden, so charts line up across a dashboard.' }));
    g2.appendChild(kit.tokenTextRow('Text', 'explanation.text', 'e.g. % Top-Up vs Local Transfer'));
    fontRows(g2, 'explanation', true);
  }

  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // State + persistence
  // ---------------------------------------------------------------------------
  function get (path) {
    return P(path).reduce(function (o, k) { return o == null ? undefined : o[k]; }, cfg);
  }

  function set (path, value) {
    var keys = P(path);
    var last = keys.pop();
    keys.reduce(function (o, k) {
      if (o[k] == null || typeof o[k] !== 'object') o[k] = {};
      return o[k];
    }, cfg)[last] = value;
    changed();
  }

  function changed () {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 180);
    if (hist) hist.record();
  }

  function flush () {
    clearTimeout(saveTimer);
    return persist();
  }

  function persist () {
    try {
      setStatus('Saving…');
      return Mv.write(cfg).then(function () { setStatus('Saved'); })
        .catch(function (err) { setStatus('Could not save: ' + (err && err.message)); console.error(err); });
    } catch (err) {
      console.error(err);
      return Promise.resolve();
    }
  }

  function close () {
    tableau.extensions.ui.closeDialog(' ');
  }

  window.MeasureValuesMatrixConfigure = { init: init };
})();
