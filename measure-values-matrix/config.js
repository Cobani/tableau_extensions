'use strict';

/**
 * Measure Values Matrix — shared configuration.
 *
 * Loaded by both the matrix (index.html) and the Format dialog (configure.html)
 * so the two agree on the settings shape, the defaults, number formatting,
 * colours, the measure-group outline and the built-in icon set (the same set as
 * KPI Card 3 and Waterfall).
 *
 * Everything is stored as one JSON string under a single settings key, which
 * Tableau persists inside the workbook. Measure groups and per-measure settings
 * are kept by measure name, so they survive a refresh and work in presets.
 */
(function () {
  // Shared helpers (shared/core.js); tested in tests/core.test.js.
  var clone = ExtCore.clone, normalizeHex = ExtCore.normalizeHex, rgb = ExtCore.rgb, rgba = ExtCore.rgba,
    mix = ExtCore.mix, tint = ExtCore.tint, fontStack = ExtCore.fontStack, merge = ExtCore.merge,
    pickScale = ExtCore.pickScale, fixed = ExtCore.fixed, formatScaled = ExtCore.formatScaled,
    SCALES = ExtCore.SCALES;

  var STORAGE_KEY = 'measureValuesMatrix1';

  /** Font families offered in the dialog. "Lato" ships with the extension. */
  var FONTS = [
    'Lato',
    'IBM Plex Sans',
    'Tableau Book',
    'Tableau Medium',
    'Tableau Semibold',
    'Tableau Bold',
    'Benton Sans',
    'Arial',
    'Helvetica Neue',
    'Segoe UI',
    'Roboto',
    'Open Sans',
    'Georgia',
    'Times New Roman',
    'Courier New'
  ];

  /**
   * Number format: KPI Card's "Big number" options plus Waterfall's signs.
   * Used globally (Numbers tab) and, when the scope is "each", by every part
   * of the chart that writes numbers.
   */
  var FORMAT = {
    scale: 'dynamic', // none | K | M | B | dynamic | workbook | percent | percentDynamic
    decimals: 1,
    pctFromRatio: true, // percent formats: value is a 0–1 ratio (0.4523 → 45.23%)
    thousands: true, // 1,284,500 vs 1284500
    unit: '',
    unitPosition: 'suffix', // suffix | prefix
    unitSpace: true, // "12.5 M SAR" vs "12.5MSAR"
    plusSign: false, // "+262.1" on positive values
    negStyle: 'minus' // minus (−201.4) | hyphen (-201.4) | paren ((201.4))
  };

  function fmtCopy (over) {
    var f = JSON.parse(JSON.stringify(FORMAT));
    Object.keys(over || {}).forEach(function (k) { f[k] = over[k]; });
    return f;
  }


  /** Text style block (headers). */
  function textStyle (over) {
    var s = { font: 'Lato', size: 12, weight: 700, color: '#27357E', italic: false, upper: false, letterSpacing: 0 };
    Object.keys(over || {}).forEach(function (k) { s[k] = over[k]; });
    return s;
  }

  var SORTS = [['data', 'As in the data'], ['asc', 'Label A → Z'], ['desc', 'Label Z → A'], ['valDesc', 'Value, largest first'], ['valAsc', 'Value, smallest first']];

  /** How totals, collapsed members and group aggregates recompute a measure (Measures tab). */
  var ROLLUPS = [
    ['sum', 'Sum'],
    ['avg', 'Average (simple)'],
    ['wavg', 'Weighted average…'],
    ['ratio', 'Ratio of two measures…'],
    ['min', 'Min'],
    ['max', 'Max'],
    ['count', 'Count of values'],
    ['none', 'No roll-up (blank)']
  ];

  /** What a group can show when collapsed (besides one of its measures). */
  var GROUP_AGGS = [['sum', 'Sum'], ['avg', 'Average'], ['min', 'Min'], ['max', 'Max'], ['median', 'Median'], ['count', 'Count']];

  /**
   * One group in groups.tree (a flat outline: `depth` makes the hierarchy).
   *   show   'agg:sum' | 'agg:avg' | … | '<measure name>' | 'none' — what the group shows when collapsed
   *   total  off | first | last — the aggregate as an extra column / row while the group is expanded
   *   start  expanded | collapsed — how it starts
   *   label  text of the Σ total header (empty = "Σ Sum" …)
   */
  var GROUP = { t: 'g', id: '', name: 'New group', depth: 0, show: 'agg:sum', total: 'off', start: 'expanded', label: '' };

  /** Per measure settings (measures[<measure name>]). */
  var MEASURE = {
    label: '', // empty → the name from Tableau
    roll: '', // empty → from the field's aggregation (SUM → sum, AVG → avg …), see defaultRoll()
    num: '', // ratio: numerator measure
    den: '', // ratio: denominator measure
    w: '', // weighted average: weight measure
    format: 'numbers', // numbers (Numbers tab) | auto (like Tableau's format) | custom (fmt below)
    fmt: null,
    noTotal: false // row and column groups: leave this measure out of the grand total row / column
  };

  var DEFAULTS = {
    // ---- Tableau parameters shown as controls in the chart (shared/params.js: DEFAULTS, ITEM) ----
    paramControls: { place: 'header', align: 'right', vAlign: 'top', gap: 10, items: [] },
    // ---- Header + card (Icon and Title & text = KPI Card; Card = Waterfall) --
    icon: {
      show: true,
      source: 'builtin', // builtin | upload | shape
      builtinId: 'fg-table',
      size: 24,
      color: '#EB644C',
      dataUrl: '',
      name: ''
    },
    title: {
      show: true,
      text: '', // empty → the top-level measure groups, or "Measure values"
      align: 'left', // left | center | right
      font: 'Lato',
      size: 16,
      weight: 500,
      color: '#68707D',
      italic: false
    },
    explanation: {
      show: true,
      reserveSpace: false,
      text: '',
      font: 'Lato',
      size: 12,
      weight: 400,
      color: '#68707D',
      italic: true
    },
    // ---- Data ---------------------------------------------------------------
    data: {
      maxRows: 1000 // rows read from the worksheet; 0 = no limit (Format → Card → Maximum rows)
    },
    card: {
      padding: 15,
      bgColor: '#FFFFFF',
      bgOpacity: 0,
      radius: 25, // px, rounded corners of the background (only when it is visible)
      gap: 10, // space between the header and the matrix
      plotBg: '#FFFFFF',
      plotBgOpacity: 0
    },

    // ---- Numbers ---------------------------------------------------------------
    numbers: {
      font: 'Lato' // font of all matrix text
    },
    format: fmtCopy({ scale: 'none', decimals: 0 }), // measures set to "Numbers tab" (Measures tab)

    // ---- Layout ----------------------------------------------------------------
    layout: {
      measuresOn: 'columns', // when Measure Names is not on Rows or Columns: columns | rows
      measuresPos: 'inner', // … and inside (inner) or outside (outer) the dimensions there
      transpose: false, // swap rows and columns without moving pills
      rowHeaders: 'stepped', // stepped (one indented column) | tabular (one column per level)
      indent: 18, // px per level (stepped)
      colWidth: 'auto', // auto (by content) | fit (fill the width) | fixed
      colPx: 100,
      minColPx: 64,
      rowHeight: 'auto', // auto (by content) | fill (rows share the height of the worksheet) | fixed
      rowPx: 34,
      freeze: true, // headers stay in view while scrolling
      banding: false,
      bandColor: '#F7F8FA',
      hideEmptyRows: false,
      hideEmptyCols: false
    },

    // ---- Measure groups (a flat outline, see GROUP) ------------------------------
    groups: {
      tree: [], // [GROUP | { t: 'm', key: '<measure name>', depth, show }]; measures not in it go to the top level
      hideEmpty: true // groups whose measures are all hidden are left out
    },

    // ---- Column groups: a second outline of the same measures, across the top. Empty (no group) =
    // the row groups above go wherever Measure Names is, as before. With a group, row groups go
    // down the side, column groups across, and a cell shows the measure that is in both.
    colGroups: {
      tree: [] // like groups.tree; visibility comes from groups.tree
    },

    // ---- Measures (per measure name, see MEASURE) -------------------------------
    measures: {},


    // ---- Expand and collapse -----------------------------------------------------
    expand: {
      rows: true, // members on rows can be expanded and collapsed
      cols: true,
      click: 'arrow', // arrow | header: what toggles
      start: 'expanded', // dimension members start expanded | collapsed
      levels: {}, // 'rows:<field>' / 'cols:<field>' → expanded | collapsed (overrides start)
      icon: 'chevron', // chevron | plus | triangle
      iconColor: '#7D5FD9',
      showUnder: true, // a collapsed group writes what it shows under its name
      toolbar: 'hover' // hover | always | never: ± level / Expand all buttons above the matrix
    },

    // ---- Totals --------------------------------------------------------------------
    totals: {
      subtotals: true, // one per outer dimension member
      subPos: 'after', // after | before
      subLabel: 'Total',
      onParent: true, // stepped rows: the subtotal sits on the parent's own row
      grandRows: true, // a total row (rows axis)
      grandRowPos: 'bottom', // bottom | top
      grandCols: true, // a total column (columns axis)
      grandColPos: 'right', // right | left
      grandLabel: 'Grand total'
    },

    // ---- Cells -------------------------------------------------------------------
    cells: {
      style: 'tiles', // tiles (Matrix) | grid
      radius: 6,
      padX: 10,
      padY: 7,
      gap: 6, // space around tiles
      align: 'center', // left | center | right
      bg: '#F3F1FC',
      border: true,
      borderColor: '#E4E0F5',
      gridLine: '#EEF0F2', // grid style: line under each row
      main: { font: 'Lato', size: 14, weight: 700, color: '#17202B', italic: false },
      totalBg: '#E8E3F8',
      grandBg: '#DCD4F5',
      groupBg: '#FBEAE6', // Σ group totals
      totalBold: true,
      negRed: true,
      negColor: '#B4431E',
      emptyStyle: 'tile', // tile (dashed) | blank | text
      emptyText: '–',
      emptyBg: '#F4F4F2'
    },

    // ---- Colors ----------------------------------------------------------------------
    colors: {
      mode: 'none', // none | heat | bars
      scope: 'measure', // measure (each its own scale: units differ) | group | table
      low: '#F3F1FC',
      high: '#7D5FD9',
      includeTotals: false,
      autoText: true, // white text on dark cells
      barColor: '#7D5FD9',
      barOpacity: 35
    },

    // ---- Headers -------------------------------------------------------------------
    headers: {
      col: textStyle({ size: 11, weight: 400, color: '#68707D', upper: true, letterSpacing: 4 }),
      colOuter: textStyle({ size: 12, weight: 700, color: '#17202B' }),
      row: textStyle({ size: 13, weight: 400, color: '#55606E' }),
      rowOuter: textStyle({ size: 13, weight: 700, color: '#17202B' }),
      group: textStyle({ size: 12, weight: 700, color: '#7D5FD9' }),
      groupLine: true, // line under a group header (columns)
      groupLineColor: '#CFC4F2',
      outerLine: true, // line under an outer column header
      outerLineColor: '#E4E0F5',
      colAlign: 'center', // left | center | right
      wrap: false, // long column headers wrap
      groupWrap: true, // group names go onto several lines when their column (or row header) is narrower
      corner: 'fields', // fields (row field names) | custom | none
      cornerText: '',
      cornerStyle: textStyle({ size: 11, weight: 400, color: '#8C96A3', italic: true }),
      bg: '#FFFFFF',
      bgOpacity: 0
    },

    // ---- Sort --------------------------------------------------------------------------
    sort: {
      rows: 'data', // see SORTS; values sort by the measure below
      rowsBy: '', // measure name (empty → the first measure)
      cols: 'data' // data | asc | desc
    },

    // ---- Tooltip + interaction ---------------------------------------------------
    tooltip: {
      show: true,
      path: true, // the row and column members
      roll: false, // how a total was worked out ("Profit ÷ Sales")
      fullNumbers: true // no K / M / B in the tooltip
    },
    interaction: {
      rightClickMenu: true,
      hover: true, // outline the cell under the mouse
      hoverColor: '#EB644C',
      dblclick: 'format', // format | none
      dialog: 'onTop', // onTop (modal: stays in front of Tableau) | floating (modeless: can go behind Tableau)
      selectInTableau: true, // click a cell selects its row and column members
      tableauTooltip: false // show the tooltip designed in Tableau instead of this extension's own
    },

    // ---- Export ---------------------------------------------------------------------
    export: {
      button: 'hover', // hover | always | never
      fileName: '', // empty → the title
      includeTitle: true, // Excel (as shown): title and explanation on top
      picture: true, // Save as picture (PNG) entry in the export menu
      rows: 'shown' // shown (as collapsed on screen) | all (everything expanded)
    }
  };

  // -------------------------------------------------------------------------
  // Built-in icons: only the Figma "Icons for Extension" set (icons.js).
  // -------------------------------------------------------------------------
  var ICONS = (window.KPI3_FIGMA_ICONS || []).map(function (ic) {
    var o = {}; for (var k in ic) o[k] = ic[k]; o.figma = true; return o;
  });

  var ICON_GROUPS = ['Chart icons', 'Others'];

  function findIcon (id) {
    var fallback = ICONS[0];
    for (var i = 0; i < ICONS.length; i++) {
      if (ICONS[i].id === id) return ICONS[i];
      if (ICONS[i].id === DEFAULTS.icon.builtinId) fallback = ICONS[i];
    }
    return fallback;
  }

  function iconSize (icon, target) {
    var t = Number(target) > 0 ? Number(target) : 24;
    var w = icon.w || 24;
    var h = icon.h || 24;
    return w >= h
      ? { w: t, h: Math.max(1, Math.round(t * h / w)) }
      : { w: Math.max(1, Math.round(t * w / h)), h: t };
  }

  function iconHtml (id, color, target) {
    var icon = findIcon(id);
    var size = iconSize(icon, target);
    var html;
    if (icon.src) {
      if (icon.tint) {
        var m = 'url(' + icon.src + ') center / contain no-repeat';
        html = '<span class="kpi3-icon-mask" style="display:block;width:' + size.w + 'px;height:' + size.h +
          'px;background-color:' + color + ';-webkit-mask:' + m + ';mask:' + m + '"></span>';
      } else {
        html = '<img src="' + icon.src + '" alt="" width="' + size.w + '" height="' + size.h +
          '" style="display:block;width:' + size.w + 'px;height:' + size.h + 'px">';
      }
    } else {
      var paint = icon.mode === 'stroke'
        ? 'fill="none" stroke="' + color + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"'
        : 'fill="' + color + '"';
      html = '<svg xmlns="http://www.w3.org/2000/svg" width="' + size.w + '" height="' + size.h + '" viewBox="0 0 24 24" style="display:block">' +
        '<path ' + paint + ' d="' + icon.d + '"/></svg>';
    }
    return { html: html, w: size.w, h: size.h, icon: icon };
  }

  function iconSvg (id, color) { return iconHtml(id, color).html; }

  // -------------------------------------------------------------------------
  // Settings I/O
  // -------------------------------------------------------------------------

  /** Where settings hold field names, so they follow a renamed field (see shared/fields.js). */
  var FIELD_NAMES = {
    keys: ['measures', 'expand.levels'],
    values: ['measures.*.num', 'measures.*.den', 'measures.*.w', 'groups.tree.*.key', 'groups.tree.*.show',
      'colGroups.tree.*.key', 'colGroups.tree.*.show', 'sort.rowsBy']
  };

  function read () {
    try {
      var raw = tableau.extensions.settings.get(STORAGE_KEY);
      return ExtFields.loaded(merge(DEFAULTS, raw ? JSON.parse(raw) : null), FIELD_NAMES);
    } catch (e) {
      return clone(DEFAULTS);
    }
  }

  function write (cfg) {
    tableau.extensions.settings.set(STORAGE_KEY, JSON.stringify(cfg));
    ExtFields.stamp(); // the field names these settings use
    return tableau.extensions.settings.saveAsync();
  }


  // -------------------------------------------------------------------------
  // Number formatting
  // -------------------------------------------------------------------------

  /**
   * Formats a number with a format object (see FORMAT).
   *   opts.signed      write "+" on positive values (when the format asks for it)
   *   opts.fv          Tableau's formatted value (Workbook format)
   *   opts.forceScale  reuse a K/M/B suffix (axis ticks share one)
   *   opts.noUnit      leave the unit off
   *   opts.abs         drop the sign (diverging axis)
   *   opts.full        no K/M/B (tooltips)
   */
  function formatNumber (v, f, opts) {
    opts = opts || {};
    f = f || FORMAT;
    if (v == null || !isFinite(v)) return '—';
    if (opts.abs) v = Math.abs(v);
    var body;
    var neg = v < 0;
    var a = Math.abs(v);
    var scale = f.scale;
    if (opts.full) {
      if (scale === 'workbook' && opts.fv) return String(opts.fv);
      if (scale === 'percentDynamic') scale = 'percent';
      else if (scale !== 'percent') scale = 'none';
    }
    var dec = f.decimals;
    if (opts.full && scale === 'none' && a !== Math.round(a)) dec = Math.max(dec, 2);
    if (scale === 'percent' || scale === 'percentDynamic') {
      var p = f.pctFromRatio ? a * 100 : a;
      body = formatScaled(p, scale === 'percentDynamic' ? 'dynamic' : 'none', dec,
        scale === 'percentDynamic' ? opts.forceScale : '', f.thousands) + '%';
    } else if (scale === 'workbook' && opts.fv) {
      body = String(opts.fv).replace(/^[-−(]\s*/, '').replace(/\)$/, '');
    } else {
      var sc = scale === 'workbook' ? 'dynamic' : scale;
      body = formatScaled(a, sc, dec, opts.forceScale, f.thousands);
    }
    if (!/[1-9]/.test(body)) neg = false;
    if (!opts.noUnit && f.unit) {
      var sp = f.unitSpace === false ? '' : ' ';
      body = f.unitPosition === 'prefix' ? f.unit + sp + body : body + sp + f.unit;
    }
    if (neg) {
      if (f.negStyle === 'paren') return '(' + body + ')';
      return (f.negStyle === 'hyphen' ? '-' : '−') + body;
    }
    if (opts.signed && f.plusSign && /[1-9]/.test(body)) return '+' + body;
    return body;
  }

  // -------------------------------------------------------------------------
  // Measures: roll-up rule from the aggregation, number format from Tableau's text
  // -------------------------------------------------------------------------

  /** "SUM(Sales)" → "SUM"; "Sales" → "". */
  function aggOf (name) {
    var m = /^([A-Z]+)\s*\(/i.exec(String(name || '').trim());
    return m ? m[1].toUpperCase() : '';
  }

  /**
   * The roll-up a measure gets when none is set: from its aggregation in Tableau.
   * AGG(…) (a ratio or other calculation) can't be added up safely: its totals stay blank and
   * `warn` is set (the Measures tab asks for a rule). AVG gets a simple average, also with `warn`.
   */
  function defaultRoll (agg) {
    switch (agg) {
      case 'SUM': case 'CNT': case 'COUNT': case 'CNTD': case 'COUNTD': return { roll: 'sum', warn: agg === 'CNTD' || agg === 'COUNTD' };
      case 'AVG': case 'MEDIAN': return { roll: 'avg', warn: true }; // an average of averages: a weight makes it exact
      case 'MIN': return { roll: 'min', warn: false };
      case 'MAX': return { roll: 'max', warn: false };
      case 'AGG': return { roll: 'none', warn: true }; // a calculation (often a ratio): no total until a rule is picked, never a wrong one
      case 'ATTR': return { roll: 'none', warn: false };
      default: return { roll: 'sum', warn: false };
    }
  }

  /** The measure's settings merged over MEASURE. */
  function measureCfg (cfg, key) {
    var o = clone(MEASURE);
    var s = cfg && cfg.measures && cfg.measures[key];
    if (s && typeof s === 'object') Object.keys(o).forEach(function (k) { if (s[k] !== undefined && s[k] !== null) o[k] = s[k]; });
    if (s && s.fmt) o.fmt = merge(FORMAT, s.fmt);
    return o;
  }

  /**
   * A number format (see FORMAT) that writes numbers the way Tableau's formatted values
   * look: "$1,234", "12.5%", "1,234.50 SAR", "4.3K". Null when there is nothing to read.
   */
  function guessFormat (samples) {
    var list = (samples || []).map(function (s) { return String(s == null ? '' : s).trim(); })
      .filter(function (s) { return s && s !== '%null%' && /\d/.test(s); });
    if (!list.length) return null;
    var f = fmtCopy({ scale: 'none', decimals: 0, thousands: true, unit: '', unitSpace: false });
    var pct = 0; var kmb = 0; var dec = 0; var paren = 0; var pre = {}; var suf = {}; var bigComma = 0; var bigPlain = 0;
    list.forEach(function (s) {
      if (/^\(.*\)$/.test(s)) paren++;
      var core = s.replace(/^[(−-]\s*|\)$/g, '');
      var m = /^([^\d.,−-]*?)\s*(-?[\d.,]+)\s*([^\d]*)$/.exec(core);
      if (!m) return;
      var num = m[2]; var after = m[3].trim(); var before = m[1].trim();
      if (/,\d{3}/.test(num)) bigComma++; else if (/\d{4}/.test(num.split('.')[0])) bigPlain++;
      var d = /\.(\d+)$/.exec(num);
      if (d) dec = Math.max(dec, d[1].length);
      if (/^%/.test(after)) { pct++; after = after.slice(1).trim(); }
      if (/^[KMB]\b/.test(after) || /^[KMB]$/.test(after)) { kmb++; after = after.replace(/^[KMB]\s*/, ''); }
      if (before) pre[before] = (pre[before] || 0) + 1;
      if (after) suf[after] = (suf[after] || 0) + 1;
      if (/[^\s\d.,−-]\s+\d/.test(core) || /\d\s+[^\s\d]/.test(core)) f.unitSpace = true;
    });
    var top = function (o) { var k = Object.keys(o).sort(function (a, b) { return o[b] - o[a]; })[0]; return k && o[k] * 2 >= list.length ? k : ''; };
    f.thousands = !(bigPlain && !bigComma); // 1234 written without a separator → none; no big numbers seen → the usual 1,234
    f.decimals = Math.min(6, dec);
    if (pct * 2 >= list.length) { f.scale = 'percent'; f.pctFromRatio = true; }
    else if (kmb * 2 >= list.length) f.scale = 'dynamic';
    var p = top(pre); var s2 = top(suf);
    if (p) { f.unit = p; f.unitPosition = 'prefix'; } else if (s2) { f.unit = s2; f.unitPosition = 'suffix'; }
    if (paren * 2 >= list.length) f.negStyle = 'paren';
    return f;
  }

  // -------------------------------------------------------------------------
  // Measure groups: groups.tree is a flat outline (pre-order, `depth` = level)
  // -------------------------------------------------------------------------

  /**
   * Makes a saved outline safe to use with the measures that are in the data now:
   *  - measures of the data that are not in it are added at the top level, in data order;
   *  - measures that are not in the data are kept (their place is remembered) but marked missing;
   *  - each measure once; depths are repaired so every item sits under a group.
   * Returns a new array of copies; `missing` lists the measure names not in the data.
   */
  function normalizeTree (saved, keys) {
    var out = [];
    var seen = {};
    var have = {};
    (keys || []).forEach(function (k) { have[k] = true; });
    (Array.isArray(saved) ? saved : []).forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      if (it.t === 'g') {
        var g = merge(GROUP, it);
        g.t = 'g';
        if (!g.id) g.id = 'g' + Math.random().toString(36).slice(2, 8);
        out.push(g);
      } else if (it.t === 'm' && it.key != null && !seen[it.key]) {
        seen[it.key] = true;
        out.push({ t: 'm', key: String(it.key), depth: Number(it.depth) || 0, show: it.show !== false });
      }
    });
    (keys || []).forEach(function (k) {
      if (!seen[k]) { seen[k] = true; out.push({ t: 'm', key: k, depth: 0, show: true }); }
    });
    // Depths: the first item is at 0; an item is at most one deeper than a group above it,
    // never deeper than a measure above it.
    for (var i = 0; i < out.length; i++) {
      var d = Math.max(0, Math.round(Number(out[i].depth) || 0));
      var max = i === 0 ? 0 : out[i - 1].depth + (out[i - 1].t === 'g' ? 1 : 0);
      out[i].depth = Math.min(d, max);
    }
    var missing = out.filter(function (x) { return x.t === 'm' && !have[x.key]; }).map(function (x) { return x.key; });
    return { items: out, missing: missing };
  }

  /**
   * The outline as a tree for drawing, with only the measures in the data that are shown:
   *   [{ kind: 'group', id, name, show, total, start, label, leaves: [keys], children }, { kind: 'measure', key }]
   * Groups with nothing shown are dropped when hideEmpty is on (and always when they hold no measure).
   */
  function measureTree (items, keys, hideEmpty) {
    var have = {};
    (keys || []).forEach(function (k) { have[k] = true; });
    var i = 0;
    function parse (depth) {
      var list = [];
      while (i < items.length && items[i].depth >= depth) {
        var it = items[i];
        if (it.depth > depth) { i++; continue; }
        i++;
        if (it.t === 'g') {
          var ch = parse(depth + 1);
          var leaves = [];
          (function walk (l) { l.forEach(function (x) { if (x.kind === 'measure') leaves.push(x.key); else walk(x.children); }); })(ch);
          if (!ch.length && hideEmpty !== false) continue;
          if (!leaves.length) continue;
          list.push({ kind: 'group', id: it.id, name: it.name, show: it.show, total: it.total, start: it.start, label: it.label, leaves: leaves, children: ch });
        } else if (it.t === 'm' && have[it.key] && it.show !== false) {
          list.push({ kind: 'measure', key: it.key });
        }
      }
      return list;
    }
    return parse(0);
  }

  // -------------------------------------------------------------------------
  // Dragging in an outline (Format → Measure groups)
  // -------------------------------------------------------------------------

  /** Ticked measures dragged together: several plain items, all put at one level. */
  function isFlatBlock (block) {
    return block.length > 1 && block.every(function (x) { return x.t === 'm'; });
  }

  /**
   * The levels the dragged block's first item can take when it goes in at index `at` of `rest`
   * (the outline without the block): at most one below a group above it, and never higher than
   * the item below it — so a drop never takes over items that belong to another group.
   */
  function depthRange (rest, at, block) {
    var prev = rest[at - 1];
    var next = rest[at];
    var max = prev ? prev.depth + (prev.t === 'g' ? 1 : 0) : 0;
    var min = next ? next.depth : 0;
    if (min > max) min = max;
    return { min: min, max: max };
  }

  /** `rest` with the block put in at index `at`, its first item at `depth` (inner levels kept). */
  function outlineInsert (rest, at, block, depth) {
    var flat = isFlatBlock(block);
    var base = block[0].depth;
    var moved = block.map(function (x) {
      var y = clone(x);
      y.depth = flat ? depth : x.depth - base + depth;
      return y;
    });
    var out = rest.slice();
    out.splice.apply(out, [Math.max(0, Math.min(at, out.length)), 0].concat(moved));
    return out;
  }

  /** Aggregate of a list of numbers (group aggregates). */
  function aggregate (a, vs) {
    if (!vs.length) return null;
    if (a === 'sum') return vs.reduce(function (x, y) { return x + y; }, 0);
    if (a === 'avg') return vs.reduce(function (x, y) { return x + y; }, 0) / vs.length;
    if (a === 'min') return Math.min.apply(null, vs);
    if (a === 'max') return Math.max.apply(null, vs);
    if (a === 'count') return vs.length;
    var s = vs.slice().sort(function (x, y) { return x - y; });
    var h = s.length >> 1;
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  }

  /**
   * One measure's value over a set of data rows (`st` = statistics of those rows, see the chart's
   * stats()). One row: Tableau's own value. More: the roll-up rule.
   */
  function rollValue (m, st, all) {
    if (!st || !st.n) return null;
    if (st.n === 1) return st.one;
    switch (m.roll) {
      case 'sum': return st.s;
      case 'avg': return st.s / st.n;
      case 'min': return st.mn;
      case 'max': return st.mx;
      case 'count': return st.n;
      case 'wavg': return st.ws ? st.wv / st.ws : null;
      case 'ratio': {
        var a = all && all[m.num]; var b = all && all[m.den];
        if (!a || !b || !a.n || !b.n || !b.s) return null;
        return a.s / b.s;
      }
      default: return null;
    }
  }


  // -------------------------------------------------------------------------
  // Sorting
  // -------------------------------------------------------------------------
  function comparer (order, val, name) {
    var byName = function (a, b) { return String(name(a)).localeCompare(String(name(b)), undefined, { numeric: true, sensitivity: 'base' }); };
    switch (order) {
      case 'valDesc': return function (a, b) { return val(b) - val(a); };
      case 'valAsc': return function (a, b) { return val(a) - val(b); };
      case 'desc': return function (a, b) { return Math.abs(val(b)) - Math.abs(val(a)); };
      case 'asc': return function (a, b) { return Math.abs(val(a)) - Math.abs(val(b)); };
      case 'name': case 'nameAsc': return byName;
      case 'nameDesc': return function (a, b) { return byName(b, a); };
      default: return null;
    }
  }

  function sortBy (list, cmp) {
    if (!cmp) return list.slice();
    return list.map(function (x, i) { return { x: x, i: i }; })
      .sort(function (a, b) { return cmp(a.x, b.x) || a.i - b.i; })
      .map(function (o) { return o.x; });
  }

  // -------------------------------------------------------------------------
  // Colours
  // -------------------------------------------------------------------------

  /** −100 … 100: towards black … towards white. */
  function blend (hex, amount) {
    var a = Math.max(-100, Math.min(100, Number(amount) || 0)) / 100;
    return a < 0 ? mix(hex, '#000000', -a) : mix(hex, '#FFFFFF', a);
  }

  function luminance (hex) {
    var c = rgb(hex).map(function (x) {
      x /= 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function contrastText (hex) { return luminance(hex) > 0.36 ? '#17202B' : '#FFFFFF'; }

  function dashArray (style, width) {
    var w = Math.max(0.5, Number(width) || 1);
    if (style === 'dashed') return (3 * w) + ',' + (3 * w);
    if (style === 'dotted') return w + ',' + (2 * w);
    return '';
  }

  // -------------------------------------------------------------------------
  // Excel number formats (export): the same look as formatNumber, as an
  // Excel format code. `value` picks the K / M / B suffix for dynamic scales.
  // -------------------------------------------------------------------------
  function excelQuote (s) { return '"' + String(s).replace(/"/g, '') + '"'; }

  function excelNumFmt (f, value) {
    f = f || FORMAT;
    var scale = f.scale;
    var d = Math.max(0, Math.min(10, Number(f.decimals) || 0));
    var body = (f.thousands !== false ? '#,##0' : '0') + (d ? '.' + new Array(d + 1).join('0') : '');
    var suffix = '';
    if (scale === 'percent' || scale === 'percentDynamic') {
      body += '%';
    } else {
      var sc = scale === 'dynamic' || scale === 'workbook' ? pickScale(value || 0, 'dynamic') : (SCALES[scale] ? scale : '');
      var commas = { K: ',', M: ',,', B: ',,,', T: ',,,,' }[sc] || '';
      body += commas;
      if (sc) suffix = excelQuote(sc);
    }
    var pos = body + suffix;
    if (f.unit) {
      var sp = f.unitSpace === false ? '' : ' ';
      pos = f.unitPosition === 'prefix' ? excelQuote(f.unit + sp) + pos : pos + excelQuote(sp + f.unit);
    }
    var neg = f.negStyle === 'paren' ? '(' + pos + ')' : '-' + pos;
    var p = f.plusSign ? '+' + pos : pos;
    return p + ';' + neg + ';' + pos;
  }

  /** The value Excel stores for a number shown with format f (percent of a 0–100 value → ratio). */
  function excelValue (v, f) {
    if ((f.scale === 'percent' || f.scale === 'percentDynamic') && !f.pctFromRatio) return v / 100;
    return v;
  }

  var THEME_MAP = {
    'fonts.family': ['title.font', 'explanation.font', 'numbers.font', 'cells.main.font', 'headers.col.font', 'headers.colOuter.font', 'headers.row.font', 'headers.rowOuter.font', 'headers.group.font', 'headers.cornerStyle.font'],
    'fonts.titleSize': ['title.size'],
    'fonts.titleWeight': ['title.weight'],
    'fonts.textSize': ['explanation.size'],
    'colors.title': ['title.color'],
    'colors.muted': ['explanation.color', 'headers.col.color'],
    'colors.text': ['cells.main.color', 'headers.colOuter.color', 'headers.rowOuter.color'],
    'colors.axisText': ['headers.row.color'],
    'colors.negative': ['cells.negColor'],
    'colors.accent': ['icon.color', 'interaction.hoverColor'],
    'colors.background': ['card.bgColor', 'card.plotBg', 'headers.bg'],
    'colors.backgroundOpacity': ['card.bgOpacity', 'card.plotBgOpacity', 'headers.bgOpacity'],
    'card.padding': ['card.padding'],
    'numbers.negative': ['format.negStyle']
  };

  window.Mv = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULTS: DEFAULTS,
    THEME_MAP: THEME_MAP,
    FORMAT: FORMAT,
    GROUP: GROUP,
    MEASURE: MEASURE,
    SORTS: SORTS,
    ROLLUPS: ROLLUPS,
    GROUP_AGGS: GROUP_AGGS,
    textStyle: textStyle,
    FONTS: FONTS,
    ICONS: ICONS,
    ICON_GROUPS: ICON_GROUPS,
    findIcon: findIcon,
    iconHtml: iconHtml,
    iconSvg: iconSvg,
    clone: clone,
    merge: merge,
    read: read,
    write: write,
    fmtCopy: fmtCopy,
    excelNumFmt: excelNumFmt,
    excelValue: excelValue,
    pickScale: pickScale,
    fixed: fixed,
    formatScaled: formatScaled,
    formatNumber: formatNumber,
    comparer: comparer,
    sortBy: sortBy,
    fontStack: fontStack,
    normalizeHex: normalizeHex,
    rgba: rgba,
    mix: mix,
    tint: tint,
    blend: blend,
    luminance: luminance,
    contrastText: contrastText,
    dashArray: dashArray,
    aggOf: aggOf,
    defaultRoll: defaultRoll,
    measureCfg: measureCfg,
    guessFormat: guessFormat,
    normalizeTree: normalizeTree,
    measureTree: measureTree,
    aggregate: aggregate,
    isFlatBlock: isFlatBlock,
    depthRange: depthRange,
    outlineInsert: outlineInsert,
    rollValue: rollValue
  };
})();
