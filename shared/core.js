'use strict';

/**
 * ExtCore — helpers every extension uses, in one place.
 *
 * Loaded by every index.html and configure.html before the extension's own
 * config.js. Nothing here knows about a particular chart: no DOM ids, no
 * settings keys. A change here changes all extensions, so every function is
 * covered by tests/core.test.js — run `npm test` before committing.
 *
 *   Text / colour   esc, clone, normalizeHex, rgb, rgba, toHex, mix, tint, fontStack
 *   Settings        isMap, merge
 *   Numbers         SCALES, pickScale, fixed, formatScaled, toNumber
 *   Columns         isMN, isNumericCol, norm, nameParts, cleanName, findColumn
 *   Tableau data    readSummary (row limit, "Updating…" on slow refreshes), rowNotice, setUpdating
 *   Tableau marks   select, clearSelection, hoverTooltip
 *   Own tooltip     fitTooltip (keeps it inside the zone)
 *   Right-click     formatMenu (the only right-click menu: "Format Extension…")
 */
(function (root) {
  // ---------------------------------------------------------------------------
  // Text and colour
  // ---------------------------------------------------------------------------
  /** Escapes a value for use in HTML text or a double-quoted attribute. */
  function esc (s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function clone (o) { return JSON.parse(JSON.stringify(o)); }

  /** '#abc' / 'AABBCC' → '#AABBCC'; anything else → null. */
  function normalizeHex (value) {
    if (typeof value !== 'string') return null;
    let hex = value.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(hex)) hex = hex.replace(/(.)/g, '$1$1');
    return /^[0-9a-f]{6}$/i.test(hex) ? '#' + hex.toUpperCase() : null;
  }

  function rgb (hex) {
    const h = normalizeHex(hex) || '#000000';
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }

  function rgba (hex, alpha) {
    const c = rgb(hex);
    return 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + alpha + ')';
  }

  function toHex (c) {
    return '#' + c.map(function (x) {
      return ('0' + Math.max(0, Math.min(255, Math.round(x))).toString(16)).slice(-2);
    }).join('').toUpperCase();
  }

  /**
   * CSS border-radius of the card (Format → Card → Background → Rounded corners). Only a visible
   * background is rounded: a transparent card has no corners to see, and rounding it would only cut
   * off what is drawn there.
   */
  function cardRadius (card) {
    const r = Number(card && card.radius);
    return card && card.bgOpacity > 0 && r > 0 ? Math.min(200, r) + 'px' : '';
  }

  /** Colour between a (t = 0) and b (t = 1). */
  function mix (a, b, t) {
    const x = rgb(a);
    const y = rgb(b);
    return toHex([0, 1, 2].map(function (i) { return x[i] + (y[i] - x[i]) * t; }));
  }

  /** Lighter version of a colour: t = 0 keeps it, t = 1 is white. */
  function tint (hex, t) { return mix(hex, '#FFFFFF', t); }

  // "Saudi Riyal" (shared/fonts/fonts.css) only has the riyal sign U+20C1, which Lato and most
  // system fonts lack: first in every stack, it draws that one character and nothing else.
  const RIYAL_FONT = '"Saudi Riyal"';
  const SYSTEM_FONTS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  const FONT_STACK_FALLBACK = RIYAL_FONT + ', ' + SYSTEM_FONTS;

  function fontStack (family) {
    if (!family) return FONT_STACK_FALLBACK;
    return RIYAL_FONT + ', "' + String(family).replace(/"/g, '') + '", ' + SYSTEM_FONTS;
  }

  // ---------------------------------------------------------------------------
  // Settings: saved settings merged over DEFAULTS
  // ---------------------------------------------------------------------------
  /** An empty object in DEFAULTS is a free-form map (keyed by pill / member name). */
  function isMap (o) { return !!o && typeof o === 'object' && !Array.isArray(o) && !Object.keys(o).length; }

  /**
   * Deep merge of saved settings over defaults. Only keys that exist in the
   * defaults are kept, so settings written by a newer or older version can
   * never break loading:
   *   - free-form map ({} in the defaults): the saved object replaces it
   *   - list: the saved list replaces it (only if it is a list)
   *   - object: merged key by key
   *   - value: taken when its type matches the default (or the default is '' / null)
   */
  function merge (base, over) {
    const out = clone(base);
    if (!over || typeof over !== 'object') return out;
    Object.keys(out).forEach(function (k) {
      if (!(k in over)) return;
      if (isMap(out[k])) {
        if (over[k] && typeof over[k] === 'object' && !Array.isArray(over[k])) out[k] = clone(over[k]);
      } else if (Array.isArray(out[k])) {
        if (Array.isArray(over[k])) out[k] = clone(over[k]);
      } else if (out[k] && typeof out[k] === 'object') {
        out[k] = merge(out[k], over[k]);
      } else if (typeof over[k] === typeof out[k] || out[k] === '' || out[k] == null) {
        out[k] = over[k];
      }
    });
    return out;
  }

  // ---------------------------------------------------------------------------
  // Numbers
  // ---------------------------------------------------------------------------
  const SCALES = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

  /** The suffix for a value: 'dynamic' picks by size, 'K' / 'M' / 'B' / 'T' are fixed, anything else none. */
  function pickScale (value, scale) {
    if (scale === 'dynamic') {
      const a = Math.abs(value);
      return a >= 1e12 ? 'T' : a >= 1e9 ? 'B' : a >= 1e6 ? 'M' : a >= 1e3 ? 'K' : '';
    }
    return SCALES[scale] ? scale : '';
  }

  const NF_CACHE = {}; // Intl.NumberFormat is slow to create: one per (decimals, grouping)

  /** Fixed decimals with thousands separators (thousands === false switches them off). */
  function fixed (n, decimals, thousands) {
    const d = Math.max(0, Math.min(10, Number(decimals) || 0));
    const key = d + (thousands !== false ? 'g' : 'n');
    try {
      const nf = NF_CACHE[key] || (NF_CACHE[key] = new Intl.NumberFormat('en-US', {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
        useGrouping: thousands !== false
      }));
      return nf.format(n);
    } catch (e) {
      return n.toFixed(d);
    }
  }

  /** 1234567 → '1.23M'. forceScale ('' / 'K' / …) overrides the scale picked from `scale`. */
  function formatScaled (value, scale, decimals, forceScale, thousands) {
    if (!isFinite(value)) return '—';
    const suffix = forceScale != null ? forceScale : pickScale(value, scale);
    const divisor = SCALES[suffix] || 1;
    let text = fixed(value / divisor, decimals, thousands);
    if (/^-[0.,]+$/.test(text)) text = text.slice(1); // never "-0.00"
    return text + suffix;
  }

  /** A Tableau data cell → number (NaN for nulls and blanks). */
  function toNumber (cell) {
    if (!cell) return NaN;
    const v = cell.nativeValue != null ? cell.nativeValue : cell.value;
    if (v === null || v === '%null%' || v === '') return NaN;
    return typeof v === 'number' ? v : Number(v);
  }

  // ---------------------------------------------------------------------------
  // Columns: matching Marks card pills to summary data columns
  // ---------------------------------------------------------------------------
  function isMN (c) { return /^measure (names|values)$/i.test(String((c && c.fieldName) || '')); }

  function isNumericCol (c) { return /^(float|int|real|integer|number|double)$/i.test(String((c && c.dataType) || '')); }

  /** 'SUM(Sales)' → 'sales': the name without its aggregation, for comparing. */
  function norm (s) {
    return String(s || '').trim().replace(/^[A-Z_]+\((.*)\)$/i, '$1').trim().toLowerCase();
  }

  /** 'Field // Shown name' → both halves, normalised (the shown name first). */
  function nameParts (s) {
    const str = String(s || '');
    const i = str.indexOf('//');
    if (i < 0) return [norm(str)];
    return [norm(str.slice(i + 2)), norm(str.slice(0, i))].filter(Boolean);
  }

  const DATE_PARTS = {
    YEAR: 'Year', QUARTER: 'Quarter', MONTH: 'Month', WEEK: 'Week', DAY: 'Day', WEEKDAY: 'Weekday', HOUR: 'Hour',
    TYR: 'Year', TQR: 'Quarter', TMN: 'Month', TWK: 'Week', TDY: 'Day', MY: 'Month', QY: 'Quarter', MDY: 'Day'
  };
  const AGG = /^(SUM|AVG|MIN|MAX|CNT|CNTD|COUNT|COUNTD|MEDIAN|AGG|ATTR|STDEV|VAR)\((.*)\)$/i;

  /**
   * The name to show for a pill: 'SUM(Sales)' → 'Sales', 'MONTH(Order Date)' →
   * 'Month of Order Date'. opts.alias: 'Field // Shown name' → 'Shown name'.
   */
  function cleanName (name, opts) {
    const s = String(name || '');
    if (opts && opts.alias) {
      const i = s.indexOf('//');
      if (i >= 0 && s.slice(i + 2).trim()) return s.slice(i + 2).trim();
    }
    const m = /^([A-Z]+)\((.*)\)$/i.exec(s);
    if (m && DATE_PARTS[m[1].toUpperCase()]) return DATE_PARTS[m[1].toUpperCase()] + ' of ' + m[2];
    return s.replace(AGG, '$2');
  }

  /** "[federated.x].[sum:Sales:qk]" → "sum:sales:qk": the id without its data source. */
  function idTail (id, asWritten) {
    const s = String(id || '').trim();
    const m = /\[((?:[^\]]|\]\])*)\]\s*$/.exec(s);
    const t = (m ? m[1] : s).trim();
    return asWritten ? t : t.toLowerCase();
  }

  /** "[federated.x].[sum:Sales:qk]" → "sales": the field's own name, which a rename does not change. */
  function idBase (id, asWritten) {
    const parts = idTail(id, asWritten).split(':');
    return (parts.length >= 3 ? parts.slice(1, -1).join(':') : parts.join(':')).trim();
  }

  /**
   * The summary data column for a Marks card field: by field id (also from another
   * data source), then exact name, then name without aggregation, then either half of
   * 'a // b', then the name inside the ids (a renamed field can show its old name on one side).
   * `taken` columns are skipped. Measure Names / Measure Values columns are
   * skipped unless opts.measureNames is true.
   */
  function findColumn (table, field, taken, opts) {
    if (!field || !table || !table.columns) return null;
    const used = taken || [];
    const keepMN = !!(opts && opts.measureNames);
    const cols = table.columns.filter(function (c) { return used.indexOf(c) < 0 && (keepMN || !isMN(c)); });
    const fid = field.id || field.fieldId;
    const fn = nameParts(field.name);
    const tail = idTail(fid);
    const tails = tail ? cols.filter(function (c) { return c.fieldId && idTail(c.fieldId) === tail; }) : [];
    const base = idBase(fid);
    const name = norm(field.name);
    return cols.find(function (c) { return fid && c.fieldId && c.fieldId === fid; }) ||
      (tails.length === 1 ? tails[0] : null) ||
      cols.find(function (c) { return c.fieldName === field.name; }) ||
      cols.find(function (c) { return norm(c.fieldName) === norm(field.name); }) ||
      cols.find(function (c) {
        const cn = nameParts(c.fieldName);
        return cn.some(function (x) { return x && fn.indexOf(x) >= 0; });
      }) ||
      cols.find(function (c) {
        const cb = idBase(c.fieldId);
        return (!!base && (base === norm(c.fieldName) || base === cb)) || (!!cb && cb === name);
      }) ||
      null;
  }

  // ---------------------------------------------------------------------------
  // Tableau data: summary data with a row limit
  // ---------------------------------------------------------------------------
  const DEFAULT_MAX_ROWS = 1000;
  const SINGLE_CALL_MAX = 10000; // getSummaryDataAsync returns at most this many rows

  /** The row limit from settings: a whole number ≥ 0 (0 = no limit); bad values → the default. */
  function rowLimit (value) {
    const n = Number(value);
    if (value === '' || value == null || !isFinite(n) || n < 0) return DEFAULT_MAX_ROWS;
    return Math.floor(n);
  }

  // ---------------------------------------------------------------------------
  // "Updating…": a refresh that takes a moment (Tableau Server applying a filter)
  // fades the drawn chart and shows a small pill in the top-right corner, so the
  // chart does not look frozen or wrong. Never on the first load (boot.js shows
  // "Loading…" then) and never for quick answers (under UPDATING_DELAY ms), so
  // Tableau Desktop and fast servers look exactly as before.
  // ---------------------------------------------------------------------------
  const UPDATING_DELAY = 450;
  const updating = { reads: 0, drawn: false, timer: 0 };

  function hasDom () { return typeof document !== 'undefined' && !!document.body; }

  /** Shows or hides the pill and the fade. Safe to call any time, outside a browser too. */
  function setUpdating (on) {
    if (!hasDom()) return;
    let pill = document.getElementById('ext-updating');
    if (on && !pill) {
      if (!document.getElementById('ext-updating-style')) {
        const st = document.createElement('style');
        st.id = 'ext-updating-style';
        st.textContent =
          'body.ext-is-updating>*:not(#ext-updating):not(#ext-row-notice):not(#ext-error-badge):not(#ext-error-panel):not(#ext-format-menu):not(script):not(style)' +
          '{opacity:.5;transition:opacity .2s}' +
          '#ext-updating{position:fixed;top:6px;right:8px;z-index:9990;display:none;align-items:center;gap:6px;padding:3px 9px;' +
          'border-radius:999px;background:rgba(255,255,255,.96);border:1px solid rgba(11,11,11,.12);box-shadow:0 2px 8px rgba(0,0,0,.08);' +
          'font:500 11px/1.4 ' + FONT_STACK_FALLBACK + ';color:#52514e;pointer-events:none;white-space:nowrap}' +
          'body.ext-is-updating #ext-updating{display:inline-flex}' +
          '#ext-updating i{width:10px;height:10px;box-sizing:border-box;border-radius:50%;border:2px solid #d9d8d2;border-top-color:#2a78d6;' +
          'animation:ext-updating-spin .8s linear infinite}' +
          '@keyframes ext-updating-spin{to{transform:rotate(360deg)}}';
        (document.head || document.body).appendChild(st);
      }
      pill = document.createElement('div');
      pill.id = 'ext-updating';
      pill.setAttribute('role', 'status');
      pill.innerHTML = '<i></i>Updating…';
      document.body.appendChild(pill);
    }
    document.body.classList.toggle('ext-is-updating', !!on);
  }

  function readStarted () {
    updating.reads++;
    if (updating.reads === 1 && updating.drawn && hasDom()) {
      clearTimeout(updating.timer);
      updating.timer = setTimeout(function () { if (updating.reads > 0) setUpdating(true); }, UPDATING_DELAY);
    }
  }

  function readEnded (ok) {
    updating.reads = Math.max(0, updating.reads - 1);
    if (ok) updating.drawn = true;
    if (!updating.reads) {
      clearTimeout(updating.timer);
      setUpdating(false);
    }
  }

  /** Dev preview only: `?slow` (1500 ms) or `?slow=3000` delays every data read, to see "Updating…". */
  function devDelay () {
    try {
      const m = typeof location !== 'undefined' && /[?&]slow(?:=(\d+))?(?:&|$)/.exec(location.search);
      if (!m) return null;
      const ms = m[1] ? Number(m[1]) : 1500;
      return new Promise(function (r) { setTimeout(r, ms); });
    } catch (e) { return null; }
  }

  /**
   * Summary data with the row limit (see readSummaryNow). While a refresh after
   * the first load takes longer than UPDATING_DELAY, the chart shows "Updating…".
   */
  async function readSummary (worksheet, opts) {
    readStarted();
    let ok = false;
    try {
      const wait = devDelay();
      if (wait) await wait;
      const t = await readSummaryNow(worksheet, opts);
      ok = true;
      return t;
    } finally {
      readEnded(ok);
    }
  }

  /**
   * Reads the worksheet's summary data, at most `opts.limit` rows (0 = all).
   * Returns { columns, data, truncated, limit }. `truncated` is true when the
   * worksheet has more rows than the limit; show it with rowNotice().
   * opts.columnsToIncludeById is passed through to Tableau.
   *
   * Up to 10,000 rows this is one call to Tableau (calls are answered one at
   * a time for the whole dashboard, so fewer calls load faster); above that
   * the paged reader is used and always released.
   */
  async function readSummaryNow (worksheet, opts) {
    const o = opts || {};
    const limit = rowLimit(o.limit);
    const base = { ignoreSelection: true };
    if (o.columnsToIncludeById) base.columnsToIncludeById = o.columnsToIncludeById;

    if (limit > 0 && limit < SINGLE_CALL_MAX && worksheet.getSummaryDataAsync) {
      const t = await worksheet.getSummaryDataAsync(Object.assign({ maxRows: limit + 1 }, base));
      const rows = t.data || [];
      return { columns: t.columns, data: rows.length > limit ? rows.slice(0, limit) : rows, truncated: rows.length > limit, limit: limit };
    }

    const reader = await worksheet.getSummaryDataReaderAsync(undefined, base);
    try {
      // A sheet with no rows has no pages, and Tableau rejects getAllPagesAsync / getPageAsync(0)
      // on it ("0 is invalid value for range: [0..0)"): it simply has no data.
      if (!reader.pageCount) return { columns: reader.columns || [], data: [], truncated: false, limit: limit };
      if (!limit) {
        const all = await reader.getAllPagesAsync();
        return { columns: all.columns, data: all.data || [], truncated: false, limit: 0 };
      }
      let columns = null;
      let data = [];
      for (let p = 0; p < reader.pageCount && data.length <= limit; p++) {
        const page = await reader.getPageAsync(p);
        columns = columns || page.columns;
        data = data.concat(page.data || []);
      }
      const total = reader.totalRowCount != null ? reader.totalRowCount : data.length;
      return { columns: columns || [], data: data.slice(0, limit), truncated: total > limit || data.length > limit, limit: limit };
    } finally {
      await reader.releaseAsync();
    }
  }

  /**
   * Shows (or hides) the small "first N rows" note in the bottom-left corner.
   * Pass the result of readSummary(); anything not truncated hides the note.
   */
  function rowNotice (table) {
    if (typeof document === 'undefined' || !document.body) return;
    let n = document.getElementById('ext-row-notice');
    if (!table || !table.truncated) {
      if (n) n.hidden = true;
      return;
    }
    if (!n) {
      n = document.createElement('div');
      n.id = 'ext-row-notice';
      n.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:40;max-width:calc(100% - 12px);padding:3px 8px;border-radius:10px;' +
        'background:rgba(255,247,237,.96);border:1px solid #FDBA74;color:#9A3412;font:500 11px/1.4 ' + FONT_STACK_FALLBACK + ';' +
        'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:auto;cursor:default';
      document.body.appendChild(n);
    }
    n.textContent = 'Showing the first ' + fixed(table.limit, 0) + ' rows';
    n.title = 'This worksheet has more rows than the limit. Raise or remove it in Format Extension → Card → Maximum rows.';
    n.hidden = false;
  }

  // ---------------------------------------------------------------------------
  // Right-click menu — the one standard for every extension (decided Dec 2026):
  // a single "Format Extension…" item and nothing else. The browser's own menu
  // never shows, anywhere in the extension. Each chart calls formatMenu once at
  // start-up; the listener runs in the capture phase, before any chart code.
  // ---------------------------------------------------------------------------
  const FORMAT_MENU_LABEL = 'Format Extension…';
  let formatMenuState = null;

  /**
   * Installs the right-click menu. opts: open() opens the Format dialog;
   * enabled() → false hides the menu (the chart's "Right-click menu" setting, or
   * not loaded yet) — the browser menu stays hidden then too; before() runs
   * just before the menu shows (hide a tooltip). Installs once; later calls
   * return the same handle { el, show, hide }. Outside a browser: null.
   */
  function formatMenu (opts) {
    if (formatMenuState) return formatMenuState;
    if (!hasDom()) return null;
    opts = opts || {};
    const win = typeof window !== 'undefined' ? window : root;
    const m = document.createElement('div');
    m.id = 'ext-format-menu';
    m.setAttribute('role', 'menu');
    m.setAttribute('data-snapshot', 'skip');
    m.style.cssText = 'position:fixed;display:none;z-index:2147483000;min-width:150px;padding:4px 0;background:#ffffff;' +
      'border:1px solid rgba(11,11,11,.14);border-radius:4px;box-shadow:0 4px 14px rgba(0,0,0,.14);' +
      'font:400 12px/1.4 ' + FONT_STACK_FALLBACK + ';color:#2b2b2b;user-select:none';
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.textContent = FORMAT_MENU_LABEL;
    b.style.cssText = 'display:block;width:100%;padding:7px 14px;border:0;background:none;font:inherit;color:inherit;' +
      'text-align:left;white-space:nowrap;cursor:pointer';
    b.addEventListener('mouseenter', function () { b.style.background = '#f2f4f6'; });
    b.addEventListener('mouseleave', function () { b.style.background = 'none'; });
    m.appendChild(b);
    document.body.appendChild(m);

    function hide () { m.style.display = 'none'; b.style.background = 'none'; }
    function show (x, y) {
      m.style.display = 'block';
      const vw = document.documentElement ? document.documentElement.clientWidth : 0;
      const vh = document.documentElement ? document.documentElement.clientHeight : 0;
      m.style.left = Math.max(0, vw ? Math.min(x, vw - m.offsetWidth - 4) : x) + 'px';
      m.style.top = Math.max(0, vh ? Math.min(y, vh - m.offsetHeight - 4) : y) + 'px';
    }
    b.addEventListener('click', function () {
      hide();
      if (typeof opts.open === 'function') opts.open();
    });
    win.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      e.stopPropagation();
      let on = true;
      try { on = typeof opts.enabled === 'function' ? opts.enabled() !== false : true; } catch (err) { on = false; }
      if (!on) { hide(); return; }
      try { if (typeof opts.before === 'function') opts.before(e); } catch (err) { /* a tooltip that won't hide must not block the menu */ }
      show(e.clientX, e.clientY);
    }, true);
    document.addEventListener('mousedown', function (e) { if (!m.contains(e.target)) hide(); }, true);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
    win.addEventListener('blur', hide);
    formatMenuState = { el: m, show: show, hide: hide };
    return formatMenuState;
  }

  // ---------------------------------------------------------------------------
  // Tableau marks: selection (dashboard actions) and Tableau's own tooltip
  // ---------------------------------------------------------------------------
  /**
   * Selects marks in Tableau so dashboard filter / highlight / go-to actions
   * fire. `selections` is [{ fieldName, value: [v, …] }] (or a range value
   * { min, max }). Empty → nothing happens. Never throws: Tableau versions
   * without the call, and rejected selections, are logged and ignored.
   * Returns true when the request was sent.
   */
  function select (worksheet, selections, label) {
    try {
      const sel = (selections || []).filter(function (s) { return s && s.fieldName && s.value != null; });
      if (!worksheet || !worksheet.selectMarksByValueAsync || !sel.length) return false;
      const T = root.tableau || {};
      const type = T.SelectionUpdateType ? T.SelectionUpdateType.Replace : 'select-replace';
      worksheet.selectMarksByValueAsync(sel, type).catch(function (err) {
        console.info((label || 'Extension') + ': selection not applied', err && err.message);
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  function clearSelection (worksheet) {
    try {
      if (worksheet && worksheet.clearSelectedMarksAsync) worksheet.clearSelectedMarksAsync().catch(function () {});
    } catch (e) { /* not supported */ }
  }

  /**
   * Tableau's own tooltip (the one edited in Worksheet → Tooltip, including
   * viz-in-tooltip) for one summary data row. `rowIndex` is the row's position
   * in the summary data exactly as Tableau sent it (0-based, before any
   * reversing or sorting); null hides the tooltip. `point` is { x, y } in the
   * extension frame. Returns false when this Tableau version has no
   * hoverTupleAsync, so the caller falls back to the extension's own tooltip.
   */
  function hoverTooltip (worksheet, rowIndex, point) {
    try {
      if (!worksheet || !worksheet.hoverTupleAsync) return false;
      const show = rowIndex != null && rowIndex >= 0;
      const ctx = show && point ? { tooltipAnchorPoint: { x: Math.round(point.x), y: Math.round(point.y) } } : null;
      worksheet.hoverTupleAsync(show ? rowIndex + 1 : 0, ctx).catch(function () {}); // tuple ids are 1-based; 0 = none
      return true;
    } catch (e) {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // The extension's own tooltip, made to fit the zone
  // ---------------------------------------------------------------------------
  // Tableau shows an extension in a frame and nothing the extension draws can
  // leave it, so a tooltip bigger than the zone was cut off. (Tableau's own
  // tooltip, hoverTooltip above, is drawn by Tableau and is not bound to it.)
  const TIP_MARGIN = 4;
  const TIP_MIN_SCALE = 0.75; // smaller text cannot be read
  const TIP_SPILL_WIDTH = 480;
  const TIP_ROWS = '.tt-item, .tt-row, .tt-drow, .tt-note';

  /** The first layout that fits as is, else the one that needs the least shrinking. Sizes are { w, h }. */
  function pickTooltipLayout (sizes, availW, availH) {
    let best = { index: 0, scale: 0 };
    for (let i = 0; i < sizes.length; i++) {
      const s = Math.min(1, availW / sizes[i].w, availH / sizes[i].h);
      if (s > best.scale) best = { index: i, scale: s };
      if (s === 1) break;
    }
    return best;
  }

  /**
   * Call after filling the tooltip and setting display: block, before placing
   * it. Returns the size it takes on screen, { w, h }; use this instead of
   * offsetWidth / offsetHeight. A tooltip that fits is left as it is. One that
   * doesn't is tried without its hint line, in 2 to 4 columns and with wrapped
   * text, then shrunk a little; rows that still don't fit are replaced by
   * "+N more". A pinned tooltip (.is-pinned) scrolls, so it is only measured.
   */
  function fitTooltip (tt) {
    const st = tt.style;
    function layout (l) {
      st.columnCount = l.cols > 1 ? String(l.cols) : '';
      st.columnGap = l.cols > 1 ? '16px' : '';
      st.width = l.width ? l.width + 'px' : '';
      st.minWidth = l.wrap ? '0' : '';
      st.maxWidth = l.max ? l.max + 'px' : '';
      st.whiteSpace = l.wrap ? 'normal' : '';
      st.overflowWrap = l.wrap ? 'anywhere' : '';
      return { w: tt.offsetWidth, h: tt.offsetHeight };
    }
    /** Keeps the measured width: near the right edge the browser would narrow the box and wrap it again. */
    function done (scale) {
      st.width = Math.ceil(tt.getBoundingClientRect().width) + 'px';
      if (scale < 1) {
        st.transformOrigin = '0 0';
        st.transform = 'scale(' + scale + ')';
      }
      return { w: tt.offsetWidth * scale, h: tt.offsetHeight * scale };
    }
    st.boxSizing = 'border-box';
    st.transform = '';
    st.transformOrigin = '';
    st.left = '0px'; // the last position must not narrow the box while it is measured
    st.top = '0px';
    const availW = Math.max(40, document.documentElement.clientWidth - 2 * TIP_MARGIN);
    const availH = Math.max(30, document.documentElement.clientHeight - 2 * TIP_MARGIN);
    let base = { cols: 1 };
    let size = layout(base);
    if (tt.classList.contains('is-pinned')) return size;
    if (tt.scrollWidth > tt.clientWidth + 1) { // a long value runs out of the box
      base = { cols: 1, max: Math.min(availW, TIP_SPILL_WIDTH) };
      size = layout(base);
      if (tt.scrollWidth > tt.clientWidth + 1) { base.wrap = true; size = layout(base); }
    }
    if (size.w <= availW && size.h <= availH) return done(1);

    const hint = tt.querySelector('.tt-hint');
    if (hint) { hint.remove(); size = layout(base); }
    // A row must not be split between two columns.
    Array.prototype.forEach.call(tt.querySelectorAll('div'), function (d) {
      if (!d.querySelector('div') || d.matches(TIP_ROWS)) d.style.breakInside = 'avoid';
      const next = d.nextElementSibling;
      if (d.classList.contains('tt-path') || (next && next.classList.contains('tt-value'))) d.style.breakAfter = 'avoid'; // a label stays with its value
    });

    const wide = Math.floor(availW / TIP_MIN_SCALE);
    const layouts = [base];
    for (let n = 2; n <= 4; n++) {
      const w = n * size.w;
      if (w <= wide) layouts.push({ cols: n, width: w, max: w, wrap: base.wrap });
    }
    if (size.w > availW) layouts.push({ cols: 1, max: availW, wrap: true }, { cols: 1, max: wide, wrap: true });
    const pick = pickTooltipLayout(layouts.map(layout), availW, availH);
    size = layout(layouts[pick.index]);

    let scale = pick.scale;
    if (scale < TIP_MIN_SCALE) {
      scale = TIP_MIN_SCALE;
      const rows = Array.prototype.filter.call(tt.querySelectorAll(TIP_ROWS), function (r) {
        return !r.classList.contains('tt-total') && !r.parentNode.closest(TIP_ROWS);
      });
      const more = document.createElement('div');
      more.className = 'tt-more';
      more.style.cssText = 'color:#8c96a3;font-size:11px';
      let cut = 0;
      while (rows.length && size.h * scale > availH) {
        const r = rows.pop();
        const box = r.parentNode;
        r.remove();
        if (box !== tt && !box.querySelector(TIP_ROWS)) box.remove(); // no empty section with its line
        more.textContent = '+' + (++cut) + ' more';
        tt.appendChild(more);
        size = { w: tt.offsetWidth, h: tt.offsetHeight };
      }
    }
    return done(scale);
  }

  const api = {
    esc: esc, clone: clone, normalizeHex: normalizeHex, rgb: rgb, rgba: rgba, cardRadius: cardRadius, toHex: toHex, mix: mix, tint: tint,
    FONT_STACK_FALLBACK: FONT_STACK_FALLBACK, fontStack: fontStack,
    isMap: isMap, merge: merge,
    SCALES: SCALES, pickScale: pickScale, fixed: fixed, formatScaled: formatScaled, toNumber: toNumber,
    isMN: isMN, isNumericCol: isNumericCol, norm: norm, nameParts: nameParts, DATE_PARTS: DATE_PARTS, cleanName: cleanName, idTail: idTail, idBase: idBase, findColumn: findColumn,
    DEFAULT_MAX_ROWS: DEFAULT_MAX_ROWS, rowLimit: rowLimit, readSummary: readSummary, rowNotice: rowNotice, setUpdating: setUpdating,
    select: select, clearSelection: clearSelection, hoverTooltip: hoverTooltip, fitTooltip: fitTooltip, pickTooltipLayout: pickTooltipLayout,
    FORMAT_MENU_LABEL: FORMAT_MENU_LABEL, formatMenu: formatMenu
  };

  root.ExtCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
