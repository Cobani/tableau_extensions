'use strict';

/**
 * Line Chart — shared configuration.
 *
 * Loaded by both the chart (index.html) and the Format dialog (configure.html)
 * so the two agree on the settings shape, the defaults, number formatting and
 * the built-in icon set (the same icon set as KPI Card 3 and Waterfall).
 *
 * Everything is stored as one JSON string under a single settings key, which
 * Tableau persists inside the workbook.
 */
(function () {
  // Shared helpers (shared/core.js); tested in tests/core.test.js.
  var clone = ExtCore.clone, normalizeHex = ExtCore.normalizeHex, rgb = ExtCore.rgb, rgba = ExtCore.rgba,
    tint = ExtCore.tint, fontStack = ExtCore.fontStack, merge = ExtCore.merge, pickScale = ExtCore.pickScale,
    fixed = ExtCore.fixed, formatScaled = ExtCore.formatScaled;

  var STORAGE_KEY = 'linechart1';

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

  /** Number format — the same options as KPI Card 3 and Waterfall. */
  var FORMAT = {
    scale: 'dynamic', // none | K | M | B | dynamic | workbook | percent | percentDynamic
    decimals: 1,
    pctFromRatio: true, // percent formats: value is a 0–1 ratio (0.4523 → 45.23%)
    unit: '',
    unitPosition: 'suffix', // suffix | prefix
    plusSign: false, // "+262.1" on positive values
    negStyle: 'minus' // minus (−201.4) | hyphen (-201.4) | paren ((201.4))
  };

  function fmtCopy () { return JSON.parse(JSON.stringify(FORMAT)); }

  /** Series colours. A series without its own colour takes the next palette colour. */
  var PALETTES = {
    main: { label: 'Main', colors: ['#4FC4D9', '#FFB914', '#B8428B', '#4FD9A9', '#E35263', '#EB644C', '#263244', '#1A89FF', '#68707D', '#9D7660'] },
    house: { label: 'House (navy, coral, teal)', colors: ['#2F4B7C', '#EB644C', '#0E7C66', '#F2A541', '#7A5195', '#4E9CB5', '#B4431E', '#8C9AAB', '#D45087', '#3A4656'] },
    tableau10: { label: 'Tableau 10', colors: ['#4E79A7', '#F28E2B', '#E15759', '#76B7B2', '#59A14F', '#EDC948', '#B07AA1', '#FF9DA7', '#9C755F', '#BAB0AC'] },
    colorblind: { label: 'Color blind', colors: ['#1170AA', '#FC7D0B', '#A3ACB9', '#57606C', '#5FA2CE', '#C85200', '#7B848F', '#A3CCE9', '#FFBC79', '#C8D0D9'] },
    blues: { label: 'Blues', colors: ['#1F3A60', '#2F5C8F', '#4A7FB5', '#76A3CF', '#A6C6E4', '#5D6B7D', '#0E3150', '#3C6E9C'] },
    warm: { label: 'Warm', colors: ['#EB644C', '#F2A541', '#B4431E', '#D45087', '#8A3B12', '#F5C26B', '#C9302C', '#7A5195'] },
    // From the Bar Chart's palette list
    tableau20: { label: 'Tableau 20', colors: ['#4E79A7', '#A0CBE8', '#F28E2B', '#FFBE7D', '#59A14F', '#8CD17D', '#B6992D', '#F1CE63', '#499894', '#86BCB6', '#E15759', '#FF9D9A', '#79706E', '#BAB0AC', '#D37295', '#FABFD2', '#B07AA1', '#D4A6C8', '#9D7660', '#D7B5A6'] },
    vivid: { label: 'Infographic vivid', colors: ['#F45B69', '#F7A541', '#6A5ACD', '#3BB2B8', '#9B59B6', '#2ECC71', '#E67E22', '#1ABC9C', '#E84393', '#0984E3'] },
    cool: { label: 'Cool gradient', colors: ['#8B5CF6', '#6E8BFF', '#4FB0FF', '#3EE6F5', '#3DF0C8', '#34D399', '#22C55E', '#84CC16'] },
    pastel: { label: 'Pastel', colors: ['#A0CBE8', '#FFBE7D', '#8CD17D', '#F1CE63', '#86BCB6', '#FF9D9A', '#D4A6C8', '#D7B5A6', '#BAB0AC', '#FABFD2'] },
    office: { label: 'Office', colors: ['#7CC4FA', '#3A8DDE', '#F0812F', '#FFD966', '#8BC34A', '#B39DDB', '#4DB6AC', '#E57373'] },
    duo: { label: 'Blue / pink', colors: ['#3A7FD5', '#FF85C0', '#7FB3F5', '#FFC2DF'] },
    dusk: { label: 'Dusk', colors: ['#E07B9B', '#D7C4BE', '#5F9BA8', '#9C89B8', '#F0A6CA', '#B8BEDD'] },
    grays: { label: 'Seattle grays', colors: ['#767F8B', '#B3B7B8', '#5C6068', '#D3D3D3', '#989CA3', '#4A4E55', '#C7C9CC'] }
  };

  /**
   * One series (a measure, or a measure × Color member). Stored per series
   * under cfg.series[key]; unstyled series use cfg.seriesDefaults.
   */
  var SERIES = {
    label: '', // empty → the field (or member) name
    type: 'line', // line | area | hidden
    color: '', // empty → palette colour
    axis: 'left', // left | right
    width: 2,
    style: 'solid', // solid | dashed | dotted
    curve: 'linear', // linear | smooth | step
    markers: 'none', // none | all | last | minmax
    markerSize: 3.5,
    labels: 'none', // none | last | all | minmax | firstlast
    labelSize: 10,
    labelWeight: 600,
    labelColorMode: 'series', // series | custom
    labelColor: '#17202B',
    dashLast: 0, // last N segments dashed (e.g. an incomplete month)
    // Tooltip: change vs the previous point (as KPI Card's % Change → Change / Colors)
    change: {
      show: true,
      type: 'percent', // percent | pp
      ppFromRatio: true, // pp: metric is a 0–1 ratio, multiply the difference by 100
      decimals: 2,
      higherIsBetter: true,
      showPrevious: true, // previous point's value next to the change
      positiveColor: '#2E9E6A',
      negativeColor: '#E35263',
      neutralColor: '#68707D'
    }
  };

  /**
   * One number format for some series (cfg.seriesFormats is a list of these): a group, or a single
   * series with its own format. Series in none of them use cfg.format.
   */
  var SERIES_FORMAT = {
    name: '', // empty → the names of its series
    keys: [], // series keys, or a measure's key = every Color member of that measure
    format: fmtCopy()
  };

  /** One reference line (cfg.refs is a list of these). */
  var REF = {
    show: true,
    kind: 'average', // constant | average | median | min | max | last
    series: '', // series key it is computed from (empty → every visible series on its axis)
    value: 0, // constant
    axis: 'left', // left | right
    label: '', // empty → automatic ("Average")
    showValue: true,
    labelPos: 'right', // right | left
    color: '#EB644C',
    width: 1,
    style: 'dashed',
    size: 10,
    weight: 600
  };

  /** One dated event marker (cfg.events.items is a list of these). */
  var EVENT = {
    date: '', // YYYY-MM-DD
    label: '',
    color: '' // empty → cfg.events.color
  };

  function axisFmtDefault () { var f = fmtCopy(); f.decimals = 0; return f; }

  function yAxis (position) {
    return {
      show: true,
      position: position,
      base: 'auto', // zero | auto (close to the data) | manual
      padding: 10, // auto: room below / above the data, % of the data range
      manualMin: 0,
      maxMode: 'auto', // auto | manual
      manualMax: 100,
      ticks: 5,
      title: '',
      font: 'Lato',
      size: 10,
      weight: 400,
      color: '#55606E',
      showLine: false,
      lineColor: '#C9CDD4',
      useGlobalFormat: false,
      fmt: axisFmtDefault()
    };
  }

  var DEFAULTS = {
    // ---- Tableau parameters shown as controls in the chart (shared/params.js: DEFAULTS, ITEM) ----
    paramControls: { place: 'header', align: 'right', vAlign: 'top', gap: 10, items: [] },
    icon: {
      show: true,
      source: 'builtin', // builtin | upload | shape
      builtinId: 'fg-line-chart',
      size: 24,
      color: '#EB644C',
      dataUrl: '',
      name: ''
    },
    title: {
      text: '', // empty → the measure names
      font: 'Lato',
      size: 16,
      weight: 500,
      color: '#68707D',
      italic: false
    },
    explanation: {
      show: true,
      text: '',
      font: 'Lato',
      size: 12,
      weight: 400,
      color: '#68707D',
      italic: true
    },
    export: {
      button: 'hover', // hover | always | never
      picture: true, // Save as picture (PNG / SVG) entries in the export menu
      fileName: '' // empty → the title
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
      divider: false,
      dividerColor: '#E2E4E8',
      gap: 10 // space between the header and the chart
    },

    // ---- Numbers ---------------------------------------------------------
    numbers: {
      font: 'Lato', // font of all chart text
      tooltipFull: true // tooltips show full numbers (Tableau's format when available)
    },
    format: fmtCopy(),
    seriesFormats: [], // list of SERIES_FORMAT

    // ---- Chart ------------------------------------------------------------
    chart: {
      palette: 'house',
      paletteEdits: {}, // palette name → edited colours (array, empty slots = unchanged)
      missing: 'gap', // gap | zero | connect
      xSpacing: 'even', // even | time (by real date distance)
      tooltip: true,
      tooltipSort: 'tile', // tile | valDesc | valAsc
      tooltipTotal: true, // total row when areas are stacked
      hoverDim: true, // fade other series when hovering a legend item
      rightClickMenu: true
    },
    interaction: {
      selectInTableau: false, // click a point to select it in Tableau (dashboard actions)
      tableauTooltip: false // hover shows Tableau's own tooltip (Worksheet → Tooltip) instead of this extension's box
    },
    areas: {
      mode: 'overlay', // overlay | stack | percent
      opacity: 22, // %
      gradient: true, // fade towards the baseline
      outline: true // draw the line on top of the area
    },
    seriesDefaults: JSON.parse(JSON.stringify(SERIES)),
    series: {}, // series key → SERIES overrides

    // Last seen measure names on the Marks card, so a renamed pill keeps its settings.
    layout: { measures: [] },

    // ---- Reference lines, band, forecast ------------------------------------
    refs: [], // list of REF
    band: {
      show: false,
      lower: '', // series key
      upper: '', // series key
      label: 'Range',
      color: '#2F4B7C',
      opacity: 14,
      hideLines: true, // don't draw the lower / upper series themselves
      edges: false // thin dashed edges along the band
    },
    forecast: {
      show: false,
      from: '', // label of the first forecast point on the horizontal axis
      dash: true, // lines dashed from there
      shade: true,
      shadeColor: '#F2F4F7',
      label: 'Forecast',
      labelColor: '#8C96A3'
    },
    // Dated event markers: a vertical line + short label at each date (empty list = nothing drawn).
    events: {
      show: true,
      items: [], // list of EVENT: { date: 'YYYY-MM-DD', label, color ('' = the shared colour below) }
      color: '#68707D',
      style: 'dashed', // solid | dashed | dotted
      labelSize: 11,
      labelPosition: 'top' // top | bottom
    },
    // Small multiples: one small chart per Color member or per measure ('none' = the single chart).
    panels: {
      by: 'none', // none | color | measure
      columns: 0, // 0 = automatic from the width (panels at least ~220 px wide)
      gap: 12, // px between panels
      sharedY: true, // one value scale for all panels (split by Color only; measure panels always have their own)
      titleSize: 12
    },

    // ---- Axes -------------------------------------------------------------
    axisY: yAxis('left'),
    axisY2: yAxis('right'),
    axisX: {
      show: true,
      title: '',
      font: 'Lato',
      size: 10,
      weight: 400,
      color: '#55606E',
      orientation: 'auto', // auto (skip labels to fit) | angled | vertical
      dateFormat: 'auto', // auto (as Tableau writes it) | a pattern from DATE_FORMATS
      showLine: true,
      lineColor: '#C9CDD4',
      lineWidth: 1,
      ticks: false
    },

    // ---- Background zones by a field (shared/zones.js; Format → Background) ----
    background: {
      field: '', // pill name of a field on Detail, Tooltip or the axis tile ('' = off)
      opacity: 10, // %
      edge: 'middle', // a zone starts: middle (between two points) | start (at its first point)
      colors: {}, // value → '#hex', or 'none' = not painted; others take the automatic colours
      tooltip: true, // the zone's value as a tooltip row
      labels: { show: true, position: 'below', size: 11, weight: 500, color: '#68707D' } // position: below | top | bottom
    },

    // ---- Lines ------------------------------------------------------------
    lines: {
      hGrid: { show: true, color: '#ECEEF1', width: 1, style: 'solid' },
      vGrid: { show: false, color: '#ECEEF1', width: 1, style: 'solid' },
      zero: { show: true, color: '#C9CDD4', width: 1, style: 'solid' },
      crosshair: { show: true, color: '#8C96A3', width: 1, style: 'dashed' }
    },

    // ---- Legend -----------------------------------------------------------
    legend: {
      show: true,
      position: 'top', // top | bottom | right
      align: 'left', // left | center | right (top / bottom)
      font: 'Lato',
      size: 11,
      weight: 400,
      color: '#55606E',
      interactive: true, // click to hide / show a series
      showLatest: false // latest value next to each name
    }
  };

  // -------------------------------------------------------------------------
  // Built-in icons: only the Figma "Icons for Extension" set (icons.js).
  // -------------------------------------------------------------------------
  var ICONS = (window.KPI3_FIGMA_ICONS || []).map(function (ic) {
    var o = {}; for (var k in ic) o[k] = ic[k]; o.figma = true; return o;
  });

  var ICON_GROUPS = ['Chart icons', 'Others'];

  /** Icon by id. Ids of removed icons fall back to the default icon. */
  function findIcon (id) {
    var fallback = ICONS[0];
    for (var i = 0; i < ICONS.length; i++) {
      if (ICONS[i].id === id) return ICONS[i];
      if (ICONS[i].id === DEFAULTS.icon.builtinId) fallback = ICONS[i];
    }
    return fallback;
  }

  /** Display size: `target` px (default 24) on the longer side, keeping proportions. */
  function iconSize (icon, target) {
    var t = Number(target) > 0 ? Number(target) : 24;
    var w = icon.w || 24;
    var h = icon.h || 24;
    return w >= h
      ? { w: t, h: Math.max(1, Math.round(t * h / w)) }
      : { w: Math.max(1, Math.round(t * w / h)), h: t };
  }

  /**
   * Markup for any built-in icon plus its display size.
   *   path icons      inline SVG painted with `color`
   *   Figma, tint     PNG used as a mask over `color` (follows Icon color)
   *   Figma, no tint  plain <img> in its own colours (logos, multi-colour)
   */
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

  /** Kept for existing callers: markup only. */
  function iconSvg (id, color) {
    return iconHtml(id, color).html;
  }

  // -------------------------------------------------------------------------
  // Settings I/O
  // -------------------------------------------------------------------------

  /** Where settings hold field names, so they follow a renamed field (see shared/fields.js). */
  var FIELD_NAMES = {
    keys: ['series'],
    values: ['seriesFormats.*.keys', 'refs.*.series', 'band.lower', 'band.upper', 'background.field', 'layout.measures']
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

  /** Settings of one series: stored overrides on top of the series defaults. */
  function seriesCfg (cfg, key) {
    return merge(cfg.seriesDefaults, cfg.series[key]);
  }

  /** One entry of cfg.seriesFormats, with defaults for keys added later. */
  function seriesFormatCfg (e) {
    return merge(SERIES_FORMAT, e);
  }

  /**
   * Which entry of cfg.seriesFormats a series uses: its own key first, then its measure's (so a
   * Color member that appears later gets the measure's format too). -1 = the shared format.
   */
  function seriesFormatIndex (cfg, key, mkey) {
    var list = cfg.seriesFormats || [];
    var find = function (k) {
      return list.findIndex(function (e) { return e && Array.isArray(e.keys) && e.keys.indexOf(k) >= 0; });
    };
    var i = find(key);
    return i < 0 && mkey != null && mkey !== key ? find(mkey) : i;
  }

  /** The series' own or group number format, or null when it uses the shared one. */
  function seriesFormat (cfg, key, mkey) {
    var i = seriesFormatIndex(cfg, key, mkey);
    return i < 0 ? null : seriesFormatCfg(cfg.seriesFormats[i]).format;
  }

  /** One reference line, with defaults for keys added later. */
  function refCfg (r) {
    return merge(REF, r);
  }

  /** Default colour of the i-th series in a palette. */
  function paletteColor (name, i, edits) {
    var cols = paletteColors(name, edits);
    return cols[((i % cols.length) + cols.length) % cols.length];
  }

  /** Palette colours with the user's edits applied (edits: name → [colour | null]). */
  function paletteColors (name, edits) {
    var base = (PALETTES[name] || PALETTES.house).colors.slice();
    var e = edits && edits[name];
    if (Array.isArray(e)) e.forEach(function (c, i) { if (i < base.length && normalizeHex(c)) base[i] = normalizeHex(c); });
    return base;
  }

  // -------------------------------------------------------------------------
  // Formatting helpers
  // -------------------------------------------------------------------------

  /**
   * Formats a number with a format object (see FORMAT).
   *   opts.signed      write "+" on positive values (changes)
   *   opts.fv          Tableau's formatted value (Workbook format)
   *   opts.forceScale  reuse a K/M/B suffix (axis ticks share one)
   *   opts.noUnit      leave the unit off
   *   opts.zeroSign    -1 / 1: sign of a signed value that is exactly 0 (the
   *                    bar's direction). Values that round to 0 keep their own sign.
   */
  function formatNumber (v, f, opts) {
    opts = opts || {};
    f = f || FORMAT;
    if (!isFinite(v)) return '—';
    var body;
    var neg = v < 0;
    var a = Math.abs(v);
    if (f.scale === 'percent' || f.scale === 'percentDynamic') {
      var p = f.pctFromRatio ? a * 100 : a;
      body = formatScaled(p, f.scale === 'percentDynamic' ? 'dynamic' : 'none', f.decimals,
        f.scale === 'percentDynamic' ? opts.forceScale : '') + '%';
    } else if (f.scale === 'workbook' && opts.fv) {
      body = String(opts.fv).replace(/^[-−(]\s*/, '').replace(/\)$/, '');
    } else {
      var sc = f.scale === 'workbook' ? 'dynamic' : f.scale;
      body = formatScaled(a, sc, f.decimals, opts.forceScale);
    }
    // A value that rounds to zero: changes (signed) show the bar's sign
    // (+0.0 / −0.0); other numbers carry no sign.
    var isZero = !/[1-9]/.test(body);
    if (isZero) neg = opts.signed ? (v < 0 || (v === 0 && opts.zeroSign < 0)) : false;
    if (!opts.noUnit && f.unit) body = f.unitPosition === 'prefix' ? f.unit + ' ' + body : body + ' ' + f.unit;
    if (neg) {
      if (f.negStyle === 'paren') return '(' + body + ')';
      return (f.negStyle === 'hyphen' ? '-' : '−') + body;
    }
    if (opts.signed && f.plusSign) return '+' + body;
    return body;
  }

  /** Dark or light text, whichever reads better on `hex`. */
  function contrastText (hex) {
    var c = rgb(hex).map(function (x) {
      x /= 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    var L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return L > 0.36 ? '#17202B' : '#FFFFFF';
  }

  /** Shades of one colour for breakdown segments: first = the colour itself. */
  function shades (hex, n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(tint(hex, n <= 1 ? 0 : (i / (n - 1)) * 0.62));
    return out;
  }

  function dashArray (style, width) {
    var w = Math.max(0.5, Number(width) || 1);
    if (style === 'dashed') return (3 * w) + ',' + (3 * w);
    if (style === 'dotted') return w + ',' + (2 * w);
    return '';
  }

  /**
   * Which settings each brand-theme key drives (see shared/theme.js). Inert data: nothing reads
   * it until the Presets tab offers "Apply theme". Only plain look settings; per-measure / per-member
   * maps are never themed.
   */
  var THEME_MAP = {
    'fonts.family': ['title.font', 'explanation.font', 'numbers.font', 'axisY.font', 'axisY2.font', 'axisX.font', 'legend.font'],
    'fonts.titleSize': ['title.size'],
    'fonts.titleWeight': ['title.weight'],
    'fonts.textSize': ['explanation.size'],
    'colors.title': ['title.color'],
    'colors.muted': ['explanation.color'],
    'colors.accent': ['icon.color'],
    'colors.background': ['card.bgColor'],
    'colors.backgroundOpacity': ['card.bgOpacity'],
    'card.padding': ['card.padding'],
    'colors.axisText': ['axisY.color', 'axisY2.color', 'axisX.color', 'legend.color'],
    'colors.axisLine': ['axisY.lineColor', 'axisY2.lineColor', 'axisX.lineColor', 'lines.zero.color'],
    'colors.accent2': ['band.color'],
    'colors.changeUp': ['seriesDefaults.change.positiveColor'],
    'colors.changeDown': ['seriesDefaults.change.negativeColor'],
    'colors.neutral': ['seriesDefaults.change.neutralColor'],
    'colors.grid': ['lines.hGrid.color', 'lines.vGrid.color'],
    'colors.divider': ['card.dividerColor'],
    'colors.series': [{ path: 'chart.paletteEdits.house', create: true }, { path: 'chart.palette', set: 'house' }],
    'numbers.scale': ['format.scale'],
    'numbers.decimals': ['format.decimals'],
    'numbers.negative': ['format.negStyle']
  };

  // ---- date labels ---------------------------------------------------------
  var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function pad2 (n) { return (n < 10 ? '0' : '') + n; }

  /**
   * A date (UTC ms at midnight, as the chart keeps them) written with a pattern:
   * yyyy yy MMMM MMM MM dd Qq q. Read in UTC so a viewer's time zone never shifts the day.
   */
  function formatDate (ms, pattern) {
    if (ms == null || !isFinite(ms)) return '';
    var d = new Date(ms);
    return String(pattern).replace(/yyyy|yy|MMMM|MMM|MM|dd|Qq|q/g, function (t) {
      switch (t) {
        case 'yyyy': return String(d.getUTCFullYear());
        case 'yy': return pad2(d.getUTCFullYear() % 100);
        case 'MMMM': return MONTHS_LONG[d.getUTCMonth()];
        case 'MMM': return MONTHS_SHORT[d.getUTCMonth()];
        case 'MM': return pad2(d.getUTCMonth() + 1);
        case 'dd': return pad2(d.getUTCDate());
        case 'Qq': return 'Q' + (Math.floor(d.getUTCMonth() / 3) + 1);
        case 'q': return String(Math.floor(d.getUTCMonth() / 3) + 1);
      }
      return t;
    });
  }

  // Same list as the Bar Chart's Dimension Axis → Date format.
  var DATE_FORMATS = [['auto', 'As Tableau writes it'], ['MMM yyyy', 'Jan 2026'], ['MMM yy', 'Jan 26'], ['MMM', 'Jan'],
    ['MMMM', 'January'], ['MMMM yyyy', 'January 2026'], ['yyyy', '2026'], ['Qq yyyy', 'Q1 2026'], ['dd MMM', '05 Jan'], ['dd MMM yyyy', '05 Jan 2026'],
    ['dd/MM/yyyy', '05/01/2026'], ['MM/dd/yyyy', '01/05/2026'], ['yyyy-MM-dd', '2026-01-05']];

  window.Lc = {
    formatDate: formatDate,
    DATE_FORMATS: DATE_FORMATS,
    STORAGE_KEY: STORAGE_KEY,
    DEFAULTS: DEFAULTS,
    THEME_MAP: THEME_MAP,
    SERIES: SERIES,
    REF: REF,
    SERIES_FORMAT: SERIES_FORMAT,
    EVENT: EVENT,
    FORMAT: FORMAT,
    PALETTES: PALETTES,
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
    seriesCfg: seriesCfg,
    refCfg: refCfg,
    seriesFormatCfg: seriesFormatCfg,
    seriesFormatIndex: seriesFormatIndex,
    seriesFormat: seriesFormat,
    paletteColor: paletteColor,
    paletteColors: paletteColors,
    pickScale: pickScale,
    fixed: fixed,
    formatScaled: formatScaled,
    formatNumber: formatNumber,
    fontStack: fontStack,
    normalizeHex: normalizeHex,
    rgba: rgba,
    tint: tint,
    shades: shades,
    contrastText: contrastText,
    dashArray: dashArray
  };
  // The icon helpers in icons.js / the KPI picker code refer to Kpi3.
  window.Kpi3 = window.Kpi3 || window.Lc;
})();
