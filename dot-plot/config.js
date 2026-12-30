'use strict';

/**
 * Dot Plot — shared configuration.
 *
 * Loaded by both the chart (index.html) and the Format dialog (configure.html)
 * so the two agree on the settings shape, the defaults, number formatting and
 * the built-in icon set (the same icon set as KPI Card 3, plus swap arrows).
 *
 * Everything is stored as one JSON string under a single settings key, which
 * Tableau persists inside the workbook.
 */
(function () {
  // Shared helpers (shared/core.js); tested in tests/core.test.js.
  var clone = ExtCore.clone, normalizeHex = ExtCore.normalizeHex, rgb = ExtCore.rgb, rgba = ExtCore.rgba,
    tint = ExtCore.tint, fontStack = ExtCore.fontStack, merge = ExtCore.merge, pickScale = ExtCore.pickScale,
    fixed = ExtCore.fixed, formatScaled = ExtCore.formatScaled;

  var STORAGE_KEY = 'dotPlot1';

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
   * Number format — the same options as KPI Card 3's "Big number" tab, plus
   * how signs are written. Used globally (Numbers tab) and, when the scope is
   * "each label", copied into every label that shows a number.
   */
  var FORMAT = {
    scale: 'dynamic', // none | K | M | B | dynamic | workbook | percent | percentDynamic
    decimals: 1,
    pctFromRatio: true, // percent formats: value is a 0–1 ratio (0.4523 → 45.23%)
    unit: '',
    unitPosition: 'suffix', // suffix | prefix
    plusSign: true, // "+262.1" on increases
    negStyle: 'minus' // minus (−201.4) | hyphen (-201.4) | paren ((201.4))
  };

  function fmtCopy () { return JSON.parse(JSON.stringify(FORMAT)); }


  // Font settings used by the category and value labels.
  function fontDef (size, weight, color, italic) {
    return { font: 'Lato', size: size, weight: weight, color: color, italic: !!italic };
  }

  var SORTS = [['none', 'As in the data'], ['name', 'Name'], ['value', 'Value of a dot'], ['change', 'Change of a dot against the baseline']];

  /** Colours of the dots, in order: before, during, after, then more. A dot's own colour (series) wins. */
  var PALETTE = ['#9AA1B0', '#E8563F', '#2F6FB8', '#1D8A68', '#D99A1E', '#7A5BB5', '#3BA7B8', '#B4457E'];

  /**
   * Every setting, with the value a fresh chart starts with. Stored as one JSON string under
   * STORAGE_KEY; new settings must default to the old behaviour.
   */
  var DEFAULTS = {
    // ---- Tableau parameters shown as controls in the chart (shared/params.js: DEFAULTS, ITEM) ----
    paramControls: { place: 'header', align: 'right', vAlign: 'top', gap: 10, items: [] },
    icon: {
      show: true,
      source: 'builtin', // builtin | upload | shape
      builtinId: 'dp-swap',
      size: 24,
      color: '#EB644C',
      dataUrl: '',
      name: ''
    },
    title: {
      text: '', // empty → the measure's name (one measure split into dots) or the worksheet's name
      font: 'Lato',
      size: 22,
      weight: 500,
      color: '#17202B',
      italic: false
    },
    explanation: {
      show: true,
      place: 'right', // right (on the title's line) | below
      text: '',
      font: 'Lato',
      size: 16,
      weight: 400,
      color: '#68707D',
      italic: true
    },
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
      gap: 14 // space between the header / headline and the chart
    },
    numbers: {
      font: 'Lato' // font of the tooltip
    },
    format: fmtCopy(), // number format of values (labels, tooltip) and, without its decimals, of the axis

    // ---- Dots ---------------------------------------------------------------
    dots: {
      size: 11, // diameter, px
      ring: 2, // gap around a dot that separates it from the line and from dots behind it, px
      ringColor: '#FFFFFF', // the card's background, so the ring reads as a gap
      front: 'value', // which dot is in front when they overlap: value (the largest) | order (the last one)
      values: 'none', // none | outer (the value next to the first and last dot of a row)
      palette: PALETTE.slice()
    },
    series: {}, // dot name → { name, color, hide }
    seriesOrder: [], // dot names in the order chosen in the dialog; the others follow

    connector: {
      show: true,
      color: '#C9CDD4',
      width: 2
    },

    // ---- Headline: change of each dot against the baseline, over all rows ------
    headline: {
      show: true,
      baseline: '', // dot name; empty = the first dot
      kind: 'pct', // pct | diff
      method: 'total', // total (all rows together) | mean (average of the rows' changes)
      decimals: 1,
      lowerIsBetter: false,
      goodColor: '#0E7C66',
      badColor: '#B4431E',
      neutralColor: '#68707D',
      gap: 36, // space between two headline numbers, px
      items: {}, // dot name → { label, base (the baseline the label was typed for), hide }
      label: fontDef(14, 400, '#68707D', false),
      value: fontDef(26, 900, '#0E7C66', false) // its colour follows good / bad / neutral
    },

    // ---- Rows ---------------------------------------------------------------
    rows: {
      fit: true, // share the height between the rows; false: a fixed row height
      height: 31, // fixed row height, px
      minHeight: 22, // fit: smallest row height before the chart scrolls, px
      sort: 'none', // none | name | value | change
      sortSeries: '', // dot name for value / change; empty = the first dot / the first one after the baseline
      sortDir: 'desc', // desc | asc
      topN: 0, // 0 = all rows
      combine: 'sum', // sum | average: several worksheet rows for one dot
      tooltip: true,
      rightClickMenu: true
    },

    // ---- Axis ---------------------------------------------------------------
    axis: {
      show: true,
      range: 'auto', // auto | zero (auto, starting at zero) | fixed
      min: 0,
      max: 100,
      ticks: 0, // about how many steps; 0 = by width
      grid: true,
      gridColor: '#ECEEF1',
      label: fontDef(14, 400, '#55606E', false)
    },

    labels: {
      show: true,
      align: 'right', // right | left
      category: fontDef(15, 500, '#17202B', false),
      fit: true, // as wide as the longest name, at most `width`; false: exactly `width` (dragged with the mouse)
      width: 32, // width of the label column, % of the chart
      value: fontDef(12, 600, '#17202B', false) // dots.values = outer
    },

    legend: {
      show: true,
      place: 'bottom', // bottom | top
      align: 'left', // left | center | right
      text: fontDef(15, 500, '#55606E', false)
    },

    interaction: {
      selectInTableau: true, // click a row to select it in Tableau
      resize: true, // drag the edge of the label column, or the line under a row (all rows get that height)
      tableauTooltip: false // hover shows the tooltip designed in Tableau instead of this extension's own
    },
    export: {
      picture: true // button in the top-right corner that saves the chart as a PNG
    }
  };

  // -------------------------------------------------------------------------
  // Built-in icons: the Figma "Icons for Extension" set (icons.js) plus this chart's own swap arrows.
  // -------------------------------------------------------------------------
  var ICONS = [{ id: 'dp-swap', label: 'Swap arrows', group: 'Chart icons', mode: 'stroke',
    width: 2.4,
    d: 'M3.6 9.2h16.2L15.2 4.8M20.4 14.8H4.2l4.6 4.4' }].concat((window.KPI3_FIGMA_ICONS || []).map(function (ic) {
    var o = {}; for (var k in ic) o[k] = ic[k]; o.figma = true; return o;
  }));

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
        ? 'fill="none" stroke="' + color + '" stroke-width="' + (icon.width || 1.8) + '" stroke-linecap="round" stroke-linejoin="round"'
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
    keys: ['series', 'headline.items'],
    values: ['seriesOrder', 'headline.baseline', 'headline.items.*.base', 'rows.sortSeries']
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



  /** 'During', 'Before' → 'During vs before' (acronyms and codes keep their capitals). */
  function versus (name, base) {
    return name + ' vs ' + (/^[A-Z][a-z]+$/.test(base) ? base.charAt(0).toLowerCase() + base.slice(1) : base);
  }

  /**
   * Which settings each brand-theme key drives (see shared/theme.js). Inert data: nothing reads
   * it until the Presets tab offers "Apply theme".
   */
  var THEME_MAP = {
    'fonts.family': ['title.font', 'explanation.font', 'numbers.font', 'headline.label.font', 'headline.value.font',
      'axis.label.font', 'labels.category.font', 'labels.value.font', 'legend.text.font'],
    'fonts.titleWeight': ['title.weight'],
    'colors.muted': ['explanation.color', 'headline.label.color', 'headline.neutralColor'],
    'colors.accent': ['icon.color'],
    'colors.background': ['card.bgColor', 'dots.ringColor'],
    'colors.backgroundOpacity': ['card.bgOpacity'],
    'card.padding': ['card.padding'],
    'colors.text': ['title.color', 'labels.category.color', 'labels.value.color'],
    'colors.axisText': ['axis.label.color', 'legend.text.color'],
    'colors.axisLine': ['connector.color'],
    'colors.grid': ['axis.gridColor'],
    'colors.positive': ['headline.goodColor'],
    'colors.negative': ['headline.badColor'],
    'colors.series': ['dots.palette'],
    'colors.divider': ['card.dividerColor'],
    'numbers.scale': ['format.scale'],
    'numbers.decimals': ['format.decimals'],
    'numbers.negative': ['format.negStyle']
  };

  window.Dp = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULTS: DEFAULTS,
    THEME_MAP: THEME_MAP,
    FORMAT: FORMAT,
    SORTS: SORTS,
    PALETTE: PALETTE,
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
    pickScale: pickScale,
    fixed: fixed,
    formatScaled: formatScaled,
    formatNumber: formatNumber,
    fontStack: fontStack,
    normalizeHex: normalizeHex,
    rgba: rgba,
    tint: tint,
    contrastText: contrastText,
    versus: versus
  };
  // The icon helpers in icons.js / the KPI picker code refer to Kpi3.
  window.Kpi3 = window.Kpi3 || window.Dp;
})();
