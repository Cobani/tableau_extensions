'use strict';

/**
 * Data Table — shared configuration.
 *
 * Loaded by both the chart (index.html) and the Format dialog (configure.html)
 * so the two agree on the settings shape, the defaults, number formatting,
 * per-column settings and the built-in icon set (the same set as KPI Card).
 *
 * Everything is stored as one JSON string under a single settings key, which
 * Tableau persists inside the workbook.
 */
(function () {
  // Shared helpers (shared/core.js); tested in tests/core.test.js.
  var clone = ExtCore.clone, normalizeHex = ExtCore.normalizeHex, rgb = ExtCore.rgb, rgba = ExtCore.rgba,
    mix = ExtCore.mix, tint = ExtCore.tint, fontStack = ExtCore.fontStack, merge = ExtCore.merge,
    pickScale = ExtCore.pickScale, fixed = ExtCore.fixed, formatScaled = ExtCore.formatScaled,
    SCALES = ExtCore.SCALES;

  var STORAGE_KEY = 'dataTable1';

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
    scale: 'dynamic', // short (three digits: 820M, 1.21B, 16.0M; full below 10,000) | none | K | M | B | dynamic | workbook | percent | percentDynamic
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

  /** How sub-level rows' parents and the total row recompute a measure (Columns tab). */
  var ROLLUPS = [
    ['sum', 'Sum'],
    ['avg', 'Average (simple)'],
    ['wavg', 'Weighted average…'],
    ['ratio', 'Ratio of two measures…'],
    ['formula', 'Formula…'],
    ['min', 'Min'],
    ['max', 'Max'],
    ['count', 'Count of values'],
    ['none', 'Blank']
  ];

  /** Ways a cell can show its value. */
  var DISPLAYS = [['text', 'Text'], ['marker', 'Text with a colored marker'], ['pill', 'Pill (status)'], ['bar', 'Number with a bar']];

  /** Colours given to the members of a marker / pill column, in order of appearance, until picked by hand. */
  var PALETTE = ['#EB5A3C', '#2F6DB5', '#C8901E', '#2E9C7E', '#7A5BB5', '#4FA3C7', '#B5487A', '#8A9A3B', '#6E7687', '#B0713A'];

  /** Pills: words that get a green, red, amber or grey tone without picking a colour. */
  var TONES = [
    ['#2E9C7E', /^(active|live|running|open|on ?track|done|completed?|approved|success(ful)?|paid|good|yes|healthy|passed|achieved)$/i],
    ['#C24A42', /^(cancell?ed|failed|rejected|overdue|late|blocked|critical|error|bad|no|declined|off ?track|missed|terminated)$/i],
    ['#C8901E', /^(pending|at ?risk|warning|on ?hold|paused|in ?review|waiting|partial(ly)?|delayed)$/i],
    ['#868EA3', /^(over|ended|closed|inactive|finished|expired|draft|planned|scheduled|archived|not started|n\/?a|null)$/i]
  ];

  /**
   * Settings of one column: columns[<field name>], saved only once something is changed.
   * Fields used as the text beside another column, as its symbol condition or as a sub-level use
   * the format settings here too.
   */
  var COLUMN = {
    label: '', // empty → the name from Tableau
    show: 'auto', // auto (hidden when another column uses it) | yes | no
    align: 'auto', // auto (text left, numbers right) | left | center | right
    width: 0, // px; 0 = by content
    wrap: true, // with a set width: text (and the header) that doesn't fit goes on to more lines; off = ends in "…"
    display: 'text', // text | marker | pill | bar, see DISPLAYS
    weight: 0, // 0 = automatic (first column bold, others as on the Rows tab)
    color: '', // empty → text colour of the Rows tab
    italic: false,
    emptyText: '', // shown for null, e.g. "running"
    second: { // a second field in the same cell: "Name CODE", "4.75% (3.25%)", "15 Feb – 28 Feb"
      field: '',
      before: '',
      after: '',
      same: false, // written like the value itself instead of small and grey
      below: false // on its own line
    },
    symbol: { // a symbol after the value when another field has one of these values
      field: '',
      values: '', // comma separated
      text: '✕',
      color: ''
    },
    marker: 'square', // square | dot
    colors: {}, // member → colour (marker, pill)
    bar: {
      color: '#2E9C7E',
      negColor: '#C24A42',
      width: 38, // px of the longest bar
      height: 9,
      max: 0 // value of the longest bar; 0 = the largest one shown
    },
    levels: null, // sub-levels, outermost first: [field name]; null = automatic (see model.js)
    roll: '', // empty → from the field's aggregation, see defaultRoll()
    w: '', // weighted average: weight measure
    num: '', // ratio: numerator
    den: '', // ratio: denominator
    formula: '', // formula of the added-up measures, e.g. [During] / [Before] - 1
    total: true, // shown in the total row
    format: 'auto', // auto (%, currency and units like Tableau, the rest as on the Numbers tab) | numbers | custom
    fmt: null,
    dateFormat: 'auto', // see DATE_FORMATS
    sortable: true,
    filterable: true
  };

  var DEFAULTS = {
    // ---- Tableau parameters shown as controls in the chart (shared/params.js: DEFAULTS, ITEM) ----
    paramControls: { place: 'header', align: 'right', vAlign: 'top', gap: 10, items: [] },
    // ---- Header + card (Icon and Title & text = KPI Card; Card = Waterfall) --
    icon: {
      show: true,
      source: 'builtin', // builtin | upload | shape
      builtinId: 'fg-bar-chart-solid',
      size: 24,
      color: '#EB644C',
      dataUrl: '',
      name: ''
    },
    title: {
      show: true,
      text: '', // empty → the name of the first column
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
      place: 'right', // right (beside the title) | below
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
      gap: 8, // space between the header and the table
      plotBg: '#FFFFFF',
      plotBgOpacity: 0
    },

    // ---- Numbers ---------------------------------------------------------------
    numbers: {
      font: 'Lato' // font of the filter list and the tooltip
    },
    format: fmtCopy({ scale: 'short', decimals: 1 }),

    // ---- Columns (per field name, see COLUMN) -------------------------------------
    columns: {},
    order: [], // field names in column order; empty = as on the Marks card

    // ---- Rows --------------------------------------------------------------------
    rows: {
      height: 20, // px
      padX: 8, // px left and right of every cell
      text: { font: 'Lato', size: 12, weight: 400, color: '#494F58', italic: false },
      firstWeight: 700, // weight of the first column
      second: { font: 'Lato', size: 13, weight: 400, color: '#68707D', italic: false },
      emptyColor: '#68707D',
      emptyItalic: true,
      line: true,
      lineColor: '#ECEEF1',
      lineWidth: 1,
      banding: false,
      bandColor: '#F7F8FA',
      freezeHeader: true,
      freezeFirst: false // the first column stays in view while scrolling sideways
    },

    // ---- Headers -------------------------------------------------------------------
    headers: {
      show: true,
      style: textStyle({ size: 12, weight: 700, color: '#68707D' }),
      height: 25,
      bg: '#FFFFFF',
      bgOpacity: 0,
      line: true,
      lineColor: '#E2E4E8',
      icons: 'hover', // sort and filter icons: hover | always
      iconColor: '#EB644C' // … of a sorted or filtered column
    },

    // ---- Expand and collapse ----------------------------------------------------------
    expand: {
      start: 'collapsed', // collapsed | expanded (the first level)
      icon: 'chevron', // chevron | plus
      indent: 18, // px per level
      repeat: false, // sub-level rows repeat the other text columns of their row
      weight: 400,
      color: '#55606E',
      bg: '#8A93A6',
      bgOpacity: 5
    },

    // ---- Total row ----------------------------------------------------------------------
    totals: {
      place: 'bottom', // bottom | top | none
      label: 'Total',
      weight: 700,
      color: '#17202B',
      bg: '#FFFFFF',
      bgOpacity: 0,
      line: false,
      lineColor: '#C9CEDA'
    },

    // ---- Sort when the table opens; viewers re-sort by clicking a header -------------------
    sort: {
      field: '', // empty → as in the data
      dir: 'desc' // asc | desc
    },

    // ---- Tooltip + interaction ---------------------------------------------------
    tooltip: {
      show: 'auto', // auto (only with fields on the Tooltip tile) | on | off
      fullNumbers: true // no K / M / B in the tooltip
    },
    interaction: {
      rightClickMenu: true,
      sort: true, // click a header to sort
      filter: true, // filter list in every header
      resize: true, // drag a column's edge to change its width, the line under a row to change the row height
      hover: true, // tint the row under the mouse
      hoverColor: '#EB644C',
      hoverOpacity: 9,
      selectColor: '#EB644C',
      selectOpacity: 17,
      dblclick: 'format', // format | none
      dialog: 'onTop', // onTop (modal: stays in front of Tableau) | floating (modeless: can go behind Tableau)
      selectInTableau: true, // click a row selects its marks in Tableau: dashboard actions run
      tableauTooltip: false // show the tooltip designed in Tableau instead of this extension's own
    },

    // ---- Export ---------------------------------------------------------------------
    export: {
      button: 'hover', // hover | always | never
      fileName: '', // empty → the title
      includeTitle: true, // Excel (as shown): title and explanation on top
      picture: true // Save as picture (PNG) entry in the export menu
    }
  };

  /** The settings of one column, merged over COLUMN. */
  function columnCfg (cfg, key) {
    var s = cfg && cfg.columns && Object.prototype.hasOwnProperty.call(cfg.columns, key) ? cfg.columns[key] : null;
    var o = merge(COLUMN, s);
    if (!Array.isArray(o.levels)) o.levels = null;
    o.fmt = s && s.fmt ? merge(FORMAT, s.fmt) : null;
    return o;
  }

  /** Colour of a member in a marker or pill column: picked, else by its word (pills), else by position. */
  function memberColor (c, member, index) {
    var own = normalizeHex(c.colors && c.colors[member]);
    if (own) return own;
    if (c.display === 'pill') {
      for (var i = 0; i < TONES.length; i++) if (TONES[i][1].test(String(member).trim())) return TONES[i][0];
    }
    return PALETTE[Math.max(0, index) % PALETTE.length];
  }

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
    keys: ['columns'],
    values: ['order', 'sort.field', 'columns.*.second.field', 'columns.*.symbol.field', 'columns.*.levels', 'columns.*.w',
      'columns.*.num', 'columns.*.den'],
    formulas: ['columns.*.formula']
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
   * The 'short' scale: three digits and a suffix (820M, 1.21B, 16.0M, 34.6K). Below 10,000 the
   * number is written out, with `decimals` only when it is not whole.
   */
  function shortParts (a, decimals) {
    if (a < 9999.5) return { scale: 'none', decimals: a === Math.round(a) ? 0 : decimals };
    var names = ['K', 'M', 'B', 'T'];
    var i = 0;
    while (i < 3 && a / SCALES[names[i]] >= 999.5) i++; // 999,600 → 1.00M, never 1000K
    var x = a / SCALES[names[i]];
    return { scale: names[i], decimals: x >= 99.95 ? 0 : x >= 9.995 ? 1 : 2 };
  }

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
    if (scale === 'short') {
      var sh = shortParts(a, dec);
      scale = sh.scale;
      dec = sh.decimals;
    }
    if (opts.full && scale === 'none' && a !== Math.round(a)) dec = Math.max(dec, 2);
    else if (opts.full && f.scale === 'short' && a === Math.round(a)) dec = 0;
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
  // Aggregation and Tableau's own number format
  // -------------------------------------------------------------------------
  /** 'SUM(Sales)' → 'SUM' ('' when there is none). */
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

  /**
   * A number format (see FORMAT) that writes numbers the way Tableau's formatted values
   * look: "$1,234", "12.5%", "1,234.50 SAR", "4.3K". Null when there is nothing to read.
   */
  function guessFormat (samples) {
    var list = (samples || []).map(function (s) { return String(s == null ? '' : s).trim(); })
      .filter(function (s) { return s && s !== '%null%' && /\d/.test(s); });
    if (!list.length) return null;
    var f = fmtCopy({ scale: 'none', decimals: 0, thousands: true, unit: '', unitSpace: false });
    var pct = 0; var plus = 0; var kmb = 0; var dec = 0; var paren = 0; var pre = {}; var suf = {}; var bigComma = 0; var bigPlain = 0;
    list.forEach(function (s) {
      if (/^\(.*\)$/.test(s)) paren++;
      if (/^\+/.test(s)) { plus++; s = s.slice(1); }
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
    if (plus) f.plusSign = true;
    if (paren * 2 >= list.length) f.negStyle = 'paren';
    return f;
  }

  /** The number format of a measure column (columnCfg) given Tableau's formatted values. */
  function formatFor (cfg, c, samples) {
    if (c.format === 'custom' && c.fmt) return c.fmt;
    if (c.format === 'auto') {
      var f = guessFormat(samples);
      if (f && (f.scale !== 'none' || f.unit)) return f;
    }
    return cfg.format;
  }

  // -------------------------------------------------------------------------
  // Dates
  // -------------------------------------------------------------------------
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  /** Date from a Tableau cell value (Date, ISO text, "2024", "Jan 2024", "Q1 2024", "January"…). */
  function parseDate (v) {
    if (v instanceof Date) return isNaN(v) ? null : v;
    if (v == null) return null;
    if (typeof v === 'number') {
      if (v >= 1000 && v <= 9999) return new Date(v, 0, 1);
      return null;
    }
    var s = String(v).trim();
    var m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return new Date(+m[1], +m[2] - 1, +m[3]);
    if ((m = /^(\d{4})$/.exec(s))) return new Date(+m[1], 0, 1);
    if ((m = /^Q([1-4])\s*[-/ ]?\s*(\d{4})$/i.exec(s))) return new Date(+m[2], (+m[1] - 1) * 3, 1);
    if ((m = /^(\d{4})\s*[-/ ]?\s*Q([1-4])$/i.exec(s))) return new Date(+m[1], (+m[2] - 1) * 3, 1);
    if ((m = /^Q([1-4])$/i.exec(s))) return new Date(2000, (+m[1] - 1) * 3, 1);
    var mi = monthIndex(s.split(/[\s,-]+/)[0]);
    if (mi >= 0) {
      var y = /(\d{4})/.exec(s);
      var yy = /\b(\d{2})$/.exec(s);
      return new Date(y ? +y[1] : yy ? 2000 + +yy[1] : 2000, mi, 1);
    }
    if ((m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(s))) {
      // Ambiguous d/m vs m/d: Tableau's US format is m/d.
      var a = +m[1]; var b = +m[2];
      return a > 12 ? new Date(+m[3], b - 1, a) : new Date(+m[3], a - 1, b);
    }
    var t = Date.parse(s);
    return isNaN(t) ? null : new Date(t);
  }

  function monthIndex (s) {
    var k = String(s || '').slice(0, 3).toLowerCase();
    for (var i = 0; i < 12; i++) if (MONTHS[i].toLowerCase() === k) return i;
    return -1;
  }

  function pad2 (n) { return (n < 10 ? '0' : '') + n; }

  function formatDate (d, pattern) {
    if (!(d instanceof Date) || isNaN(d)) return '';
    return pattern.replace(/yyyy|yy|MMMM|MMM|MM|dd|d|Qq|q/g, function (t) {
      switch (t) {
        case 'yyyy': return String(d.getFullYear());
        case 'yy': return pad2(d.getFullYear() % 100);
        case 'MMMM': return MONTHS_LONG[d.getMonth()];
        case 'MMM': return MONTHS[d.getMonth()];
        case 'MM': return pad2(d.getMonth() + 1);
        case 'dd': return pad2(d.getDate());
        case 'd': return String(d.getDate());
        case 'Qq': return 'Q' + (Math.floor(d.getMonth() / 3) + 1);
        case 'q': return String(Math.floor(d.getMonth() / 3) + 1);
      }
      return t;
    });
  }

  var DATE_FORMATS = [['auto', 'As Tableau writes it'], ['MMM yyyy', 'Jan 2026'], ['MMM yy', 'Jan 26'], ['MMM', 'Jan'],
    ['MMMM', 'January'], ['yyyy', '2026'], ['Qq yyyy', 'Q1 2026'], ['d MMM', '5 Jan'], ['d MMM yyyy', '5 Jan 2026'], ['dd MMM', '05 Jan'], ['dd MMM yyyy', '05 Jan 2026'],
    ['dd/MM/yyyy', '05/01/2026'], ['MM/dd/yyyy', '01/05/2026'], ['yyyy-MM-dd', '2026-01-05']];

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
    var dec = f.decimals;
    if (scale === 'short') { var sh = shortParts(Math.abs(value || 0), dec); scale = sh.scale; dec = sh.decimals; }
    var d = Math.max(0, Math.min(10, Number(dec) || 0));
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
    'fonts.family': ['title.font', 'explanation.font', 'numbers.font', 'rows.text.font', 'rows.second.font', 'headers.style.font'],
    'fonts.titleSize': ['title.size'],
    'fonts.titleWeight': ['title.weight'],
    'fonts.textSize': ['explanation.size'],
    'colors.title': ['title.color'],
    'colors.muted': ['explanation.color', 'rows.second.color', 'rows.emptyColor', 'headers.style.color'],
    // Rows are softer than the Default theme's text colour: the second entry turns that one back into the
    // table's own grey, so the Default theme changes nothing and every other theme still colours the rows.
    'colors.text': ['totals.color', 'rows.text.color', { path: 'rows.text.color', map: { '#17202B': '#494F58' } }],
    'colors.axisText': ['expand.color'],
    'colors.grid': ['rows.lineColor'],
    'colors.divider': ['headers.lineColor'],
    'colors.accent': ['icon.color', 'interaction.hoverColor', 'interaction.selectColor', 'headers.iconColor'],
    'colors.background': ['card.bgColor', 'card.plotBg', 'headers.bg', 'totals.bg'],
    'colors.backgroundOpacity': ['card.bgOpacity', 'card.plotBgOpacity', 'headers.bgOpacity'],
    'card.padding': ['card.padding'],
    'numbers.negative': ['format.negStyle']
  };

  window.Dt = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULTS: DEFAULTS,
    THEME_MAP: THEME_MAP,
    FORMAT: FORMAT,
    COLUMN: COLUMN,
    ROLLUPS: ROLLUPS,
    DISPLAYS: DISPLAYS,
    PALETTE: PALETTE,
    DATE_FORMATS: DATE_FORMATS,
    columnCfg: columnCfg,
    memberColor: memberColor,
    aggOf: aggOf,
    defaultRoll: defaultRoll,
    guessFormat: guessFormat,
    formatFor: formatFor,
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
    parseDate: parseDate,
    formatDate: formatDate,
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
    dashArray: dashArray
  };
})();
