'use strict';

/**
 * Status Cards — shared configuration.
 *
 * Loaded by both the cards (index.html) and the Format dialog (configure.html) so the two agree on
 * the settings shape, the defaults and number formatting.
 *
 * Everything is stored as one JSON string under a single settings key, which
 * Tableau persists inside the workbook.
 */
(function () {
  // Shared helpers (shared/core.js); tested in tests/core.test.js.
  const clone = ExtCore.clone, normalizeHex = ExtCore.normalizeHex, rgb = ExtCore.rgb, rgba = ExtCore.rgba,
    tint = ExtCore.tint, fontStack = ExtCore.fontStack, merge = ExtCore.merge, pickScale = ExtCore.pickScale,
    fixed = ExtCore.fixed, formatScaled = ExtCore.formatScaled;

  const STORAGE_KEY = 'statusCards1';

  /** Font families offered in the dialog. "Lato" ships with the extension. */
  const FONTS = ['Lato', 'IBM Plex Sans', 'Tableau Book', 'Tableau Medium', 'Tableau Semibold', 'Tableau Bold', 'Benton Sans',
    'Arial', 'Helvetica Neue', 'Segoe UI', 'Roboto', 'Open Sans', 'Georgia', 'Times New Roman', 'Courier New'];

  /** Number format of the big number and the comparison; a card can have its own (cards[key].format). */
  const FORMAT = {
    scale: 'auto', // auto (decimals only below 100) | none | K | M | B | dynamic | workbook | percent | percentDynamic
    decimals: 0,
    pctFromRatio: true, // percent formats: value is a 0–1 ratio (0.4523 → 45.23%)
    unit: '',
    unitPosition: 'suffix', // suffix | prefix
    plusSign: false,
    negStyle: 'minus' // minus (−201.4) | hyphen (-201.4) | paren ((201.4))
  };

  function fontDef (size, weight, color) {
    return { font: 'Lato', size: size, weight: weight, color: color, italic: false };
  }

  /**
   * Every setting, with the value a fresh sheet starts with. Stored as one JSON string under
   * STORAGE_KEY; new settings must default to the old behaviour.
   */
  const DEFAULTS = {
    // ---- Tableau parameters shown as controls in the chart (shared/params.js: DEFAULTS, ITEM) ----
    paramControls: { place: 'header', align: 'right', vAlign: 'top', gap: 10, items: [] },

    // ---- What a card shows -----------------------------------------------------
    title: Object.assign(fontDef(15, 700, '#14143F'), {
      lines: 2 // room kept for the title, so the numbers of a row of cards line up; longer titles end in …
    }),
    value: Object.assign(fontDef(31, 900, '#14143F'), {
      mode: 'latest', // latest (the last date) | month | year (to date) | sum | average (over all dates)
      combine: 'sum', // several worksheet rows for one date: sum | average
      space: 22 // between title and number, px
    }),
    format: clone(FORMAT),
    change: {
      show: true,
      kind: 'pct', // pct | diff
      decimals: 0,
      plusSign: false, // "+6%"
      lowerIsBetter: false,
      goodColor: '#0A9648',
      badColor: '#E0283E',
      neutralColor: '#68707D',
      font: 'Lato',
      size: 17,
      weight: 700,
      italic: false
    },
    compare: Object.assign(fontDef(12, 400, '#55606E'), {
      show: true,
      fallback: 'previous', // cards without a field on Compare with: previous (date) | none
      period: 'full', // big number to date: full (the whole month's / year's target) | toDate (the part so far)
      text: 'vs. {Comparison name} = {Comparison}'
    }),

    // ---- Status pill --------------------------------------------------------------
    status: {
      show: true,
      source: 'auto', // auto (a text field on Tableau's Tooltip tile when there is one, else the change) | field | change
      levels: [ // best first; from = the change (%) a level starts at, null = everything below
        { name: 'Normal', match: 'ok, good, on track, green', color: '#0A9648', from: -15 },
        { name: 'Warning', match: 'at risk, watch, amber, yellow', color: '#C77700', from: -30 },
        { name: 'Critical', match: 'bad, off track, red', color: '#E0283E', from: null }
      ],
      otherColor: '#5B6472', // a status text that is not in the list
      font: 'Lato',
      size: 11,
      weight: 700,
      dot: false,
      tint: 13 // strength of the pill's background, %
    },

    // ---- Trend line (needs a Date) ---------------------------------------------------
    trend: {
      show: true,
      colorBy: 'status', // status | change | fixed
      color: '#2F6FB8', // fixed
      thickness: 2.5,
      width: 34, // % of the card
      height: 44,
      points: 0, // latest N dates; 0 = all
      area: false,
      dot: false // on the latest date
    },

    // ---- Link row at the bottom ---------------------------------------------------------
    link: Object.assign(fontDef(12, 700, '#262B66'), {
      show: false, // on every card; a card can switch its own on or off
      text: 'Performance details',
      arrow: true,
      action: 'popup', // popup (the details window) | select (in Tableau: dashboard actions run) | url
      url: ''
    }),

    // ---- Details window (detail.html), opened by the link row ------------------------------
    detail: {
      kind: 'flow', // flow (values add up) | level (balances, rates: the latest value counts)
      target: 'date', // one value on Compare with is the target of: date | month | year
      day: true,
      month: true,
      year: true,
      forecast: true,
      chart: true,
      subtitle: '', // after date and status
      intro: 'On the card: {Value} · {Comparison name}: {Comparison}',
      note: 'Month and year to date add up the values of each date. Forecasts continue the average pace so far.',
      actualColor: '#0A9648',
      targetColor: '#F08A2C',
      forecastColor: '#2F5BD8',
      width: 560,
      height: 860
    },

    // ---- Per card, by name: { name, hide, compare, status, mode, better, text, trend, trendColor, format, link, linkText, action, url, kind, target } ----
    cards: {},
    cardOrder: [], // card names in the order chosen in the dialog; the others follow

    // ---- Look and arrangement of the cards --------------------------------------------------
    tile: {
      bgColor: '#FFFFFF',
      bgOpacity: 100,
      borderColor: '#E2E4E8',
      borderWidth: 1,
      radius: 14,
      padding: 15,
      shadow: false,
      columns: 0, // 0 = as many as fit
      minWidth: 240,
      gap: 18,
      fit: true, // share the height of the zone; false: `height`
      height: 224
    },

    // ---- The zone behind the cards -------------------------------------------------------------
    card: {
      padding: 15,
      bgColor: '#F6F7FB',
      bgOpacity: 0,
      radius: 25 // px, rounded corners of the background (only when it is visible)
    },
    data: {
      maxRows: 1000 // rows read from the worksheet; 0 = no limit (Format → Zone → Maximum rows)
    },
    interaction: {
      tooltip: true,
      tableauTooltip: false, // hover shows the tooltip designed in Tableau instead of this extension's own
      selectInTableau: true, // click a card to select it in Tableau
      rightClickMenu: true
    },
    export: {
      picture: false // button in the top-right corner that saves the cards as a PNG
    }
  };

  // -------------------------------------------------------------------------
  // Built-in icons (icons.js), for the labels of parameter controls (Format → Parameters)
  // -------------------------------------------------------------------------
  const ICONS = (window.KPI3_FIGMA_ICONS || []).map(function (ic) { return Object.assign({}, ic, { figma: true }); });
  const ICON_GROUPS = ICONS.map(function (i) { return i.group; }).filter(function (g, i, a) { return a.indexOf(g) === i; });

  function findIcon (id) { return ICONS.find(function (i) { return i.id === id; }) || ICONS[0]; }

  /** Markup of an icon in `color`, `target` px on its longer side: { html, w, h, icon }. */
  function iconHtml (id, color, target) {
    const icon = findIcon(id);
    const t = Number(target) > 0 ? Number(target) : 24;
    const w = icon.w || 24;
    const h = icon.h || 24;
    const W = w >= h ? t : Math.max(1, Math.round(t * w / h));
    const H = w >= h ? Math.max(1, Math.round(t * h / w)) : t;
    const m = 'url(' + icon.src + ') center / contain no-repeat';
    const html = icon.tint
      ? '<span style="display:block;width:' + W + 'px;height:' + H + 'px;background-color:' + color + ';-webkit-mask:' + m + ';mask:' + m + '"></span>'
      : '<img src="' + icon.src + '" alt="" width="' + W + '" height="' + H + '" style="display:block">';
    return { html: html, w: W, h: H, icon: icon };
  }

  // -------------------------------------------------------------------------
  // Settings I/O
  // -------------------------------------------------------------------------
  /** Where settings hold field names, so they follow a renamed field (see shared/fields.js). */
  const FIELD_NAMES = {
    keys: ['cards'],
    values: ['cardOrder', 'cards.*.compare', 'cards.*.status'],
    tokens: ['Card', 'Value', 'Change', 'Comparison', 'Comparison name', 'Date']
  };

  function read () {
    try {
      const raw = tableau.extensions.settings.get(STORAGE_KEY);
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

  /** A card's own settings ('constructor' is a valid card name). */
  function own (cfg, key) {
    const m = cfg.cards;
    return m && Object.prototype.hasOwnProperty.call(m, key) && m[key] && typeof m[key] === 'object' ? m[key] : {};
  }

  /** What applies to one card: its own settings where it has them, else the shared ones. */
  function forCard (cfg, key) {
    const o = own(cfg, key);
    const pick = function (v, shared) { return v == null || v === '' ? shared : v; };
    return {
      name: o.name || key,
      hide: !!o.hide,
      compare: o.compare || '', // '' (same position on the tile) | none | previous | m:<measure>
      status: o.status || '', // '' | none | change | m:<field>
      mode: pick(o.mode, cfg.value.mode),
      lowerIsBetter: o.better ? o.better === 'low' : cfg.change.lowerIsBetter,
      text: pick(o.text, cfg.compare.text),
      trend: pick(o.trend, cfg.trend.show ? cfg.trend.colorBy : 'none'), // status | change | fixed | none
      trendColor: pick(o.trendColor, cfg.trend.color),
      format: o.format ? merge(FORMAT, o.format) : cfg.format,
      link: o.link ? o.link === 'on' : cfg.link.show,
      linkText: pick(o.linkText, cfg.link.text),
      action: pick(o.action, cfg.link.action),
      url: pick(o.url, cfg.link.url),
      kind: pick(o.kind, cfg.detail.kind),
      target: pick(o.target, cfg.detail.target)
    };
  }

  // -------------------------------------------------------------------------
  // Formatting helpers
  // -------------------------------------------------------------------------
  /**
   * Formats a number with a format object (see FORMAT).
   *   opts.signed      write "+" on positive values when the format has plusSign (changes)
   *   opts.fv          Tableau's formatted value (Workbook format)
   */
  function formatNumber (v, f, opts) {
    opts = opts || {};
    f = f || FORMAT;
    if (v == null || !isFinite(v)) return '—';
    const a = Math.abs(v);
    let body;
    if (f.scale === 'percent' || f.scale === 'percentDynamic') {
      body = formatScaled(f.pctFromRatio ? a * 100 : a, f.scale === 'percentDynamic' ? 'dynamic' : 'none', f.decimals) + '%';
    } else if (f.scale === 'auto') {
      body = formatScaled(a, 'none', a >= 100 || a === Math.round(a) ? 0 : a >= 1 ? 1 : 2); // a rate of 0.04 must not show as 0
    } else if (f.scale === 'workbook' && opts.fv) {
      body = String(opts.fv).replace(/^[-−(]\s*/, '').replace(/\)$/, '');
    } else {
      body = formatScaled(a, f.scale === 'workbook' ? 'dynamic' : f.scale, f.decimals);
    }
    const zero = !/[1-9]/.test(body); // rounds to zero: no sign
    if (f.unit) body = f.unitPosition === 'prefix' ? f.unit + ' ' + body : body + ' ' + f.unit;
    if (zero) return body;
    if (v < 0) return f.negStyle === 'paren' ? '(' + body + ')' : (f.negStyle === 'hyphen' ? '-' : '−') + body;
    return opts.signed && f.plusSign ? '+' + body : body;
  }

  /** Is `hex` a dark color? */
  function isDark (hex) {
    const c = rgb(hex).map(function (x) {
      x /= 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] < 0.18;
  }

  /**
   * After a brand theme: the theme sets the cards' background, but the title, number and link colors are this
   * look's own (no theme key has them), so dark text on a now dark card, or light text on a light one, is switched.
   */
  function legible (cfg) {
    const dark = isDark(cfg.tile.bgColor);
    const to = dark ? { title: '#F2F4F8', value: '#FFFFFF', compare: '#B4BDCB', link: '#DDE3EC' }
      : { title: DEFAULTS.title.color, value: DEFAULTS.value.color, compare: DEFAULTS.compare.color, link: DEFAULTS.link.color };
    Object.keys(to).forEach(function (k) { if (isDark(cfg[k].color) === dark) cfg[k].color = to[k]; });
    return cfg;
  }

  /** Which settings each brand-theme key drives (see shared/theme.js). */
  const THEME_MAP = {
    'fonts.family': ['title.font', 'value.font', 'change.font', 'compare.font', 'status.font', 'link.font'],
    'colors.axisText': ['compare.color'],
    'colors.neutral': ['change.neutralColor'],
    'colors.background': ['tile.bgColor'],
    'colors.backgroundOpacity': ['card.bgOpacity'],
    'colors.divider': ['tile.borderColor'],
    'card.padding': ['card.padding'],
    'numbers.negative': ['format.negStyle']
  };

  window.Sc = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULTS: DEFAULTS,
    THEME_MAP: THEME_MAP,
    FORMAT: FORMAT,
    FONTS: FONTS,
    ICONS: ICONS,
    ICON_GROUPS: ICON_GROUPS,
    findIcon: findIcon,
    iconHtml: iconHtml,
    clone: clone,
    merge: merge,
    read: read,
    write: write,
    own: own,
    forCard: forCard,
    legible: legible,
    isDark: isDark,
    pickScale: pickScale,
    fixed: fixed,
    formatScaled: formatScaled,
    formatNumber: formatNumber,
    fontStack: fontStack,
    normalizeHex: normalizeHex,
    rgba: rgba,
    tint: tint
  };
})();
